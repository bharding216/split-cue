/**
 * create_workout — Create a new workout in the user's SplitCue library.
 *
 * Accepts a structured workout definition from ChatGPT and saves it
 * to the user's cloud_workouts table. The workout syncs to the app
 * the next time the user opens SplitCue.
 *
 * Requires the `workouts:write` scope.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';
import { insertWorkout, type WorkoutDefinitionData, type WorkoutBlockData } from '../../data/supabase';

const SegmentTargetSchema = z.object({
  type: z.enum(['time', 'distance']),
  durationSeconds: z.number().int().positive().optional().describe('Duration in seconds (for time-based targets).'),
  distanceMeters: z.number().positive().optional().describe('Distance in meters (for distance-based targets). 1 mile = 1609.344 m, 1 km = 1000 m.'),
}).describe('How the segment ends: time-based or distance-based.');

/**
 * Input block schemas — `id` is omitted because it's assigned server-side.
 * We use a loose base type to avoid recursive Omit gymnastics with Zod.
 */
interface BlockInput {
  blockType: 'segment' | 'repeat';
  [key: string]: unknown;
}

const SegmentSchema = z.object({
  blockType: z.literal('segment'),
  segmentType: z.enum(['warmup', 'run', 'recovery', 'rest', 'cooldown']).describe(
    'Purpose of this segment: warmup, run (main effort), recovery (active rest), rest (complete stop), cooldown.',
  ),
  label: z.string().max(40).optional().describe('Short label, e.g. "Sprint", "Easy Jog". 1-4 words.'),
  target: SegmentTargetSchema,
  intensity: z.enum(['recovery', 'easy', 'moderate', 'tempo', 'hard', 'sprint']).optional().describe(
    'Named intensity. Mutually exclusive with targetPace — use one or the other.',
  ),
  targetPace: z.number().positive().optional().describe(
    'Target pace in min/mile (e.g. 8.5 = 8:30/mi). Mutually exclusive with intensity.',
  ),
  targetHeartRate: z.number().int().positive().optional().describe('Target heart rate in bpm.'),
});

const RepeatGroupSchema: z.ZodTypeAny = z.lazy(() =>
  z.object({
    blockType: z.literal('repeat'),
    repetitions: z.number().int().min(2).max(50).describe('How many times to repeat the inner blocks.'),
    name: z.string().max(40).optional().describe('Optional name, e.g. "Speed set".'),
    blocks: z.array(z.union([SegmentSchema, RepeatGroupSchema])).min(1).max(20).describe('Inner blocks to repeat.'),
  }),
);

const WorkoutBlockSchema = z.union([SegmentSchema, RepeatGroupSchema]);

const CATEGORIES = ['easy', 'tempo', 'intervals', 'long_run', 'race', 'other'] as const;

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Assign IDs to all blocks, enforce mutual exclusivity of intensity/targetPace. */
function sanitizeBlocks(blocks: BlockInput[]): WorkoutBlockData[] {
  return blocks.map((block): WorkoutBlockData => {
    const raw = block as Record<string, unknown>;
    if (raw.blockType === 'segment') {
      const seg: WorkoutBlockData = { ...(raw as unknown as WorkoutBlockData), id: generateId() };
      if (seg.intensity && seg.targetPace != null) {
        delete seg.targetPace;
      }
      return seg;
    }
    const rg = raw as unknown as { blockType: 'repeat'; repetitions: number; name?: string; blocks: BlockInput[] };
    return {
      id: generateId(),
      blockType: 'repeat',
      repetitions: rg.repetitions,
      name: rg.name,
      blocks: sanitizeBlocks(rg.blocks),
    };
  });
}

export function registerCreateWorkout(server: McpServer, env: Env, userId: string, _scopes: string[]): void {
  server.tool(
    'create_workout',
    'Create a new structured workout in the user\'s SplitCue library. The workout will sync to their app automatically. Use this to build interval workouts, tempo runs, easy runs, or any structured session. The workout appears in the user\'s workout list ready to run.',
    {
      name: z.string().min(1).max(80).describe('Workout name, e.g. "Tempo Run" or "Hill Repeats".'),
      category: z.enum(CATEGORIES).describe('Workout category: easy, tempo, intervals, long_run, race, or other.'),
      blocks: z.array(WorkoutBlockSchema).min(1).max(30).describe(
        'Ordered list of workout blocks. Put warmup at the start, cooldown at the end. Use RepeatGroups for interval sets (e.g. 6x [3 min run + 2 min recovery]).',
      ),
      targetDistanceMeters: z.number().positive().optional().describe(
        'Total workout auto-finish distance in meters. Only for race-distance workouts (e.g. 5000 for 5K).',
      ),
    },
    { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    async ({ name, category, blocks, targetDistanceMeters }) => {
      try {
        const now = Date.now();
        const workout: WorkoutDefinitionData = {
          id: generateId(),
          name,
          category,
          origin: 'chatgpt',
          blocks: sanitizeBlocks(blocks as unknown as BlockInput[]),
          targetDistanceMeters: targetDistanceMeters ?? undefined,
          createdAt: now,
          updatedAt: now,
        };

        await insertWorkout(env, userId, workout);

        // Build a human-readable summary
        const summary = describeSummary(workout);

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              workout_id: workout.id,
              name: workout.name,
              category: workout.category,
              summary,
              message: `"${workout.name}" has been added to your SplitCue library. Open the app to run it.`,
            }, null, 2),
          }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return {
          content: [{ type: 'text' as const, text: `Error creating workout: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

function describeSummary(workout: WorkoutDefinitionData): string {
  const parts: string[] = [];
  for (const block of workout.blocks) {
    parts.push(describeBlock(block));
  }
  return parts.join(' → ');
}

function describeBlock(block: WorkoutBlockData): string {
  if (block.blockType === 'repeat') {
    const inner = (block.blocks ?? []).map(describeBlock).join(' + ');
    return `${block.repetitions}× [${inner}]`;
  }
  const seg = block;
  const label = seg.label || seg.segmentType || 'segment';
  if (seg.target?.type === 'time' && seg.target.durationSeconds) {
    const m = Math.floor(seg.target.durationSeconds / 60);
    const s = seg.target.durationSeconds % 60;
    const time = s > 0 ? `${m}:${s.toString().padStart(2, '0')}` : `${m} min`;
    return `${label} (${time})`;
  }
  if (seg.target?.type === 'distance' && seg.target.distanceMeters) {
    const meters = seg.target.distanceMeters;
    if (meters >= 1609.344) {
      const miles = Math.round((meters / 1609.344) * 100) / 100;
      return `${label} (${miles} mi)`;
    }
    return `${label} (${Math.round(meters)}m)`;
  }
  return label;
}
