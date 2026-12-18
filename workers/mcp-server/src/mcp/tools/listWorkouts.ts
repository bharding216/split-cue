/**
 * list_workouts — List recent completed workouts with filtering.
 *
 * Returns workout summaries with pagination. Distinguishes missing
 * data from zero: fields not recorded are null, never 0.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';
import { fetchHistory, categorizeWorkout, type CompletedWorkoutData } from '../../data/supabase';
import { formatPace, formatPaceKm, formatDuration, metersToMiles, metersToKm, formatTimestamp } from '../format';

const WORKOUT_TYPES = ['easy', 'tempo', 'intervals', 'long_run', 'race', 'other'] as const;

function summarizeWorkout(data: CompletedWorkoutData, historyId: string) {
  const paceSplits = (data.splits ?? []).filter((s) => s.avgPaceMinPerMile != null);
  const avgPace = paceSplits.length > 0
    ? paceSplits.reduce((sum, s) => sum + s.avgPaceMinPerMile!, 0) / paceSplits.length
    : null;

  const paceKmSplits = (data.splits ?? []).filter((s) => s.avgPaceMinPerKm != null);
  const avgPaceKm = paceKmSplits.length > 0
    ? paceKmSplits.reduce((sum, s) => sum + s.avgPaceMinPerKm!, 0) / paceKmSplits.length
    : null;

  // Active time is the sum of split durations (excludes pauses).
  // Elapsed time (totalDurationMs) includes paused time.
  const activeTimeMs = data.splits?.length
    ? data.splits.reduce((sum, s) => sum + s.actualDurationMs, 0)
    : null;

  return {
    id: historyId,
    workout_id: data.workoutId,
    name: data.workoutName,
    completed_at: formatTimestamp(data.completedAt),
    type: categorizeWorkout(data),
    elapsed_time_ms: data.totalDurationMs,
    elapsed_time_formatted: formatDuration(data.totalDurationMs),
    active_time_ms: activeTimeMs,
    active_time_formatted: activeTimeMs != null ? formatDuration(activeTimeMs) : null,
    distance_miles: metersToMiles(data.totalDistanceMeters),
    distance_km: metersToKm(data.totalDistanceMeters),
    average_pace_per_mile: isFinite(avgPace ?? NaN) ? formatPace(avgPace) : null,
    average_pace_per_km: isFinite(avgPaceKm ?? NaN) ? formatPaceKm(avgPaceKm) : null,
    average_pace_min_per_mile: isFinite(avgPace ?? NaN) ? Math.round((avgPace ?? 0) * 100) / 100 : null,
    heart_rate: data.heartRate
      ? { average_bpm: data.heartRate.avg, max_bpm: data.heartRate.max }
      : null,
    tags: data.tags?.length ? data.tags : null,
    quick_start_type: data.quickStartType ?? null,
  };
}

export function registerListWorkouts(server: McpServer, env: Env, userId: string): void {
  server.tool(
    'list_workouts',
    'List recent completed workouts. Returns summaries with pace, distance, duration, and optional heart rate. Supports filtering by date range, workout type, and pagination.',
    {
      date_from: z.string().optional().describe('ISO 8601 date (e.g. 2026-11-01). Only workouts on or after this date.'),
      date_to: z.string().optional().describe('ISO 8601 date (e.g. 2026-12-01). Only workouts on or before this date.'),
      workout_type: z.enum(WORKOUT_TYPES).optional().describe('Filter by workout category.'),
      limit: z.number().int().min(1).max(50).optional().describe('Number of workouts to return (default 10, max 50).'),
      cursor: z.number().int().min(0).optional().describe('Offset for pagination. Pass the next_cursor value from a previous response.'),
    },
    { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    async ({ date_from, date_to, workout_type, limit, cursor }) => {
      const pageSize = limit ?? 10;
      const offset = cursor ?? 0;

      try {
        // Fetch one extra to detect if there are more results
        const rows = await fetchHistory(env, userId, {
          limit: pageSize + 1,
          offset,
          dateFrom: date_from,
          dateTo: date_to,
          workoutType: workout_type,
        });

        const hasMore = rows.length > pageSize;
        const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

        const workouts = pageRows.map((row) => summarizeWorkout(row.data, row.history_id));

        if (workouts.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: JSON.stringify({
                workouts: [],
                total_returned: 0,
                next_cursor: null,
                message: 'Every running story starts somewhere. No completed workouts found for the given filters.',
              }, null, 2),
            }],
          };
        }

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              workouts,
              total_returned: workouts.length,
              next_cursor: hasMore ? offset + pageSize : null,
            }, null, 2),
          }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return {
          content: [{ type: 'text' as const, text: `Error fetching workouts: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
