/**
 * Normalized workout configuration identity.
 *
 * Execution identity ignores library metadata, block ids, and equivalent
 * default values so browsing or rebuilding a preset is not treated as a
 * new workout. Names participate in identity only when they express a
 * deliberate distinction.
 */

import { classifyWorkout } from './segmentActivity';
import { sanitizeWorkoutDefinition } from './segmentConfig';
import type {
  RepeatGroup,
  Segment,
  SegmentAudioOverrides,
  SegmentTarget,
  WorkoutBlock,
  WorkoutDefinition,
} from './workoutTypes';

const AUTO_WORKOUT_NAMES = new Set(
  [
    '',
    'custom workout',
    'easy run',
    'easy 45',
    'long easy 60',
    'your first run',
    'tempo run',
    'progressive tempo',
    'timed run',
    '15-minute run',
    '60-minute run',
    'distance run',
    '10k',
    'half marathon',
    'intervals',
    '6 × 400m',
    '4 × 800m',
    '10 × 1 min',
    'run / walk',
    '3:1 run / walk',
    '5:1 run / walk',
    'free run',
    'indoor bike',
    'open ride',
    '30-minute ride',
    '45-minute ride',
    'bike intervals',
    'strength training',
    '30-minute strength',
    '45-minute strength',
    '60-minute strength',
    'full body circuit',
    'quick circuit',
    'custom circuit',
    'bike + run brick',
  ].map((name) => name.toLowerCase()),
);

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) {
      if (input[key] === undefined) continue;
      output[key] = canonicalize(input[key]);
    }
    return output;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value * 1000) / 1000;
  }
  if (typeof value === 'string') return value.trim();
  return value;
}

function normalizeNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.round(value * 1000) / 1000;
}

function normalizePositiveNumber(value: unknown): number | undefined {
  const next = normalizeNumber(value);
  if (next == null || next <= 0) return undefined;
  return next;
}

function normalizeTarget(target: SegmentTarget | undefined): SegmentTarget {
  if (!target || target.type === 'manual') return { type: 'manual' };
  if (target.type === 'distance') {
    return {
      type: 'distance',
      distanceMeters: Math.round((target.distanceMeters ?? 0) * 1000) / 1000,
    };
  }
  return {
    type: 'time',
    durationSeconds: Math.round(target.durationSeconds ?? 0),
  };
}

function isEmptyOverrides(overrides: SegmentAudioOverrides | undefined): boolean {
  if (!overrides) return true;
  return Object.values(overrides).every((value) => value == null);
}

function normalizeSegment(segment: Segment): Record<string, unknown> {
  const normalized: Record<string, unknown> = {
    blockType: 'segment',
    segmentType: segment.segmentType,
    target: normalizeTarget(segment.target),
  };
  if (segment.activityType && segment.activityType !== 'running') {
    normalized.activityType = segment.activityType;
  }
  const label = segment.label?.trim();
  if (label) normalized.label = label;
  const customName = segment.customName?.replace(/\s+/g, ' ').trim();
  if (customName) normalized.customName = customName.slice(0, 50);
  if (segment.intensity) normalized.intensity = segment.intensity;
  const effort = normalizeNumber(segment.effort);
  if (effort != null) normalized.effort = effort;
  const targetPace = normalizePositiveNumber(segment.targetPace);
  if (targetPace != null) normalized.targetPace = targetPace;
  const paceVariation = normalizePositiveNumber(segment.paceVariationSeconds);
  if (paceVariation != null) normalized.paceVariationSeconds = paceVariation;
  const targetHeartRate = normalizePositiveNumber(segment.targetHeartRate);
  if (targetHeartRate != null) normalized.targetHeartRate = targetHeartRate;
  if (segment.hrTargetMode) normalized.hrTargetMode = segment.hrTargetMode;
  const hrTargetMax = normalizePositiveNumber(segment.hrTargetMax);
  if (hrTargetMax != null) normalized.hrTargetMax = hrTargetMax;
  const hrTargetZone = normalizePositiveNumber(segment.hrTargetZone);
  if (hrTargetZone != null) normalized.hrTargetZone = hrTargetZone;
  if (!isEmptyOverrides(segment.audioOverrides)) {
    normalized.audioOverrides = segment.audioOverrides;
  }
  return normalized;
}

function normalizeBlock(block: WorkoutBlock): Record<string, unknown> {
  if (block.blockType === 'repeat') {
    const group = block as RepeatGroup;
    const normalized: Record<string, unknown> = {
      blockType: 'repeat',
      repetitions: Math.max(0, Math.round(group.repetitions || 0)),
      blocks: (group.blocks ?? []).map(normalizeBlock),
    };
    const name = group.name?.trim();
    if (name) normalized.name = name;
    return normalized;
  }
  return normalizeSegment(block as Segment);
}

/** Execution fields that affect how a workout is performed or guided. */
export function normalizeWorkoutExecution(workout: WorkoutDefinition): Record<string, unknown> {
  const sanitized = sanitizeWorkoutDefinition(workout);
  return canonicalize({
    activityType: classifyWorkout(sanitized),
    blocks: (sanitized.blocks ?? []).map(normalizeBlock),
    targetDistanceMeters: normalizePositiveNumber(sanitized.targetDistanceMeters),
  }) as Record<string, unknown>;
}

export function normalizeWorkoutName(name: string | undefined): string {
  return (name ?? '').trim();
}

export function isAutoWorkoutName(name: string | undefined): boolean {
  const normalized = normalizeWorkoutName(name).toLowerCase();
  if (/\s\(copy\)$/i.test(normalized)) return false;
  return AUTO_WORKOUT_NAMES.has(normalized);
}

export function namesAreEquivalent(a: string | undefined, b: string | undefined): boolean {
  return normalizeWorkoutName(a).toLowerCase() === normalizeWorkoutName(b).toLowerCase();
}

/** Fingerprint of how the workout runs, ignoring name and library metadata. */
export function workoutExecutionKey(workout: WorkoutDefinition): string {
  return JSON.stringify(normalizeWorkoutExecution(workout));
}

/**
 * Fingerprint of a reusable configuration.
 * Includes the name so deliberately distinct named copies stay distinct.
 */
export function workoutConfigurationKey(workout: WorkoutDefinition): string {
  return JSON.stringify(
    canonicalize({
      name: normalizeWorkoutName(workout.name),
      execution: normalizeWorkoutExecution(workout),
    }),
  );
}

export function workoutExecutionsEqual(
  a: WorkoutDefinition,
  b: WorkoutDefinition,
): boolean {
  return workoutExecutionKey(a) === workoutExecutionKey(b);
}

export function workoutConfigurationsEqual(
  a: WorkoutDefinition,
  b: WorkoutDefinition,
): boolean {
  return workoutConfigurationKey(a) === workoutConfigurationKey(b);
}

/** True when the user changed how the workout is performed, guided, or named. */
export function hasMeaningfulConfigurationChange(
  current: WorkoutDefinition,
  baseline: WorkoutDefinition | null | undefined,
): boolean {
  if (!baseline) return false;
  return !workoutConfigurationsEqual(current, baseline);
}

function isValidTarget(target: SegmentTarget | undefined): boolean {
  if (!target) return false;
  if (target.type === 'manual') return true;
  if (target.type === 'time') return (target.durationSeconds ?? 0) > 0;
  if (target.type === 'distance') return (target.distanceMeters ?? 0) > 0;
  return false;
}

function isValidBlock(block: WorkoutBlock | undefined): boolean {
  if (!block) return false;
  if (block.blockType === 'repeat') {
    return (
      Number.isFinite(block.repetitions) &&
      block.repetitions >= 1 &&
      Array.isArray(block.blocks) &&
      block.blocks.length > 0 &&
      block.blocks.every(isValidBlock)
    );
  }
  if (block.blockType !== 'segment' || !isValidTarget(block.target)) return false;
  if (block.target.type === 'distance') {
    const type = block.segmentType;
    if (type === 'bike' || type === 'strength' || type === 'transition' || type === 'rest') return false;
    if (block.activityType === 'indoor_cycling' || block.activityType === 'strength') return false;
  }
  return true;
}

/** Incomplete or unusable configurations must not become library records. */
export function isValidReusableWorkout(workout: WorkoutDefinition | null | undefined): boolean {
  if (!workout) return false;
  if (!Array.isArray(workout.blocks) || workout.blocks.length === 0) return false;
  return workout.blocks.every(isValidBlock);
}

function executionMatches(
  library: WorkoutDefinition[],
  candidate: WorkoutDefinition,
): WorkoutDefinition[] {
  const key = workoutExecutionKey(candidate);
  return library.filter((workout) => workoutExecutionKey(workout) === key);
}

/**
 * Find an existing reusable workout for automatic save/reuse.
 *
 * Prefers the opened template, then a same-name equivalent, then an
 * auto-named equivalent when the candidate itself has no deliberate name.
 * Explicitly named workouts are not silently merged into a different name.
 */
export function findReusableWorkout(
  library: WorkoutDefinition[],
  candidate: WorkoutDefinition,
  templateId?: string,
): WorkoutDefinition | undefined {
  const template = templateId
    ? library.find((workout) => workout.id === templateId)
    : undefined;
  if (template && workoutConfigurationsEqual(template, candidate)) {
    return template;
  }

  const matches = executionMatches(library, candidate);
  const sameName = matches.find((workout) => namesAreEquivalent(workout.name, candidate.name));
  if (sameName) return sameName;

  if (!isAutoWorkoutName(candidate.name)) return undefined;
  return matches.find((workout) => isAutoWorkoutName(workout.name));
}
