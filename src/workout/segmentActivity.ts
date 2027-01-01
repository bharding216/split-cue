/**
 * Central resolution of segment activity, purpose, and capabilities.
 *
 * Activity (what the athlete is doing) is separate from purpose (warm-up,
 * work, recovery, rest, transition, cool-down). Resolution is pure and
 * deterministic so configuration, execution, summaries, and stats share
 * one source of truth.
 */

import {
  getActivityCapabilities,
  NEUTRAL_CAPABILITIES,
  resolveActivityType,
  resolveWorkoutClassification,
  type ActivityCapabilities,
  type ActivityType,
  type WorkoutClassification,
} from './activityType';
import type {
  FlatInterval,
  Segment,
  SegmentType,
  WorkoutBlock,
  WorkoutDefinition,
} from './workoutTypes';

export type SegmentPurpose =
  | 'warmup'
  | 'work'
  | 'recovery'
  | 'rest'
  | 'transition'
  | 'cooldown';

export interface ResolvedSegment {
  segment: Segment;
  purpose: SegmentPurpose;
  /** Null for rest and transition — they do not count as a sport. */
  activity: ActivityType | null;
  capabilities: ActivityCapabilities;
}

const WORK_SEGMENT_TYPES: ReadonlySet<SegmentType> = new Set(['run', 'walk', 'bike', 'strength']);

export function segmentPurpose(segmentType: SegmentType): SegmentPurpose {
  switch (segmentType) {
    case 'warmup':
      return 'warmup';
    case 'recovery':
      return 'recovery';
    case 'rest':
      return 'rest';
    case 'transition':
      return 'transition';
    case 'cooldown':
      return 'cooldown';
    case 'run':
    case 'walk':
    case 'bike':
    case 'strength':
    default:
      return 'work';
  }
}

export function isNeutralPurpose(purpose: SegmentPurpose): boolean {
  return purpose === 'rest' || purpose === 'transition';
}

export function isWorkSegmentType(segmentType: SegmentType): boolean {
  return WORK_SEGMENT_TYPES.has(segmentType);
}

/** Default physical activity implied by a work segment type. */
export function activityFromWorkSegmentType(
  segmentType: SegmentType,
  workoutActivity: ActivityType,
): ActivityType {
  switch (segmentType) {
    case 'walk':
      return 'walking';
    case 'bike':
      return 'indoor_cycling';
    case 'strength':
      return 'strength';
    case 'run':
    default:
      // Legacy indoor bike workouts use segmentType 'run' with workout-level cycling.
      if (workoutActivity === 'indoor_cycling') return 'indoor_cycling';
      if (workoutActivity === 'strength') return 'strength';
      if (workoutActivity === 'walking') return 'walking';
      return 'running';
  }
}

function explicitActivity(segment: Segment): ActivityType | null {
  if (segment.activityType && isKnownActivity(segment.activityType)) {
    return segment.activityType;
  }
  return null;
}

function isKnownActivity(value: string): value is ActivityType {
  return value === 'running' || value === 'walking' || value === 'indoor_cycling' || value === 'strength';
}

/** Expand repeats so inheritance sees the executed order. */
export function collectExecutedSegments(blocks: WorkoutBlock[]): Segment[] {
  if (!Array.isArray(blocks)) return [];
  const result: Segment[] = [];
  for (const block of blocks) {
    if (block.blockType === 'segment') {
      result.push(block);
    } else {
      const inner = collectExecutedSegments(block.blocks);
      const reps = Math.max(0, Math.round(block.repetitions || 0));
      for (let i = 0; i < reps; i++) result.push(...inner);
    }
  }
  return result;
}

function nearestWorkActivity(
  resolvedWork: Array<ActivityType | null>,
  index: number,
  direction: 'preceding' | 'following',
): ActivityType | null {
  if (direction === 'preceding') {
    for (let i = index - 1; i >= 0; i--) {
      if (resolvedWork[i]) return resolvedWork[i];
    }
    return null;
  }
  for (let i = index + 1; i < resolvedWork.length; i++) {
    if (resolvedWork[i]) return resolvedWork[i];
  }
  return null;
}

/**
 * Resolve activity for every executed segment.
 *
 * Rules:
 * - Rest and transition are neutral (no sport).
 * - Explicit segment.activityType wins.
 * - Work segments use their type (walk/bike/strength/run) and workout default.
 * - Warm-up inherits the following work activity, then preceding.
 * - Recovery and cool-down inherit the preceding work activity, then following.
 * - If nothing surrounds them, they use the workout default activity.
 */
export function resolveWorkoutSegments(workout: WorkoutDefinition): ResolvedSegment[] {
  const workoutActivity = resolveActivityType(
    workout.activityType === 'multisport' ? undefined : workout.activityType,
  );
  const segments = collectExecutedSegments(workout.blocks);
  const workActivities: Array<ActivityType | null> = segments.map((segment) => {
    const purpose = segmentPurpose(segment.segmentType);
    if (isNeutralPurpose(purpose) || purpose !== 'work') return null;
    return explicitActivity(segment) ?? activityFromWorkSegmentType(segment.segmentType, workoutActivity);
  });

  return segments.map((segment, index) => {
    const purpose = segmentPurpose(segment.segmentType);
    if (isNeutralPurpose(purpose)) {
      return {
        segment,
        purpose,
        activity: null,
        capabilities: NEUTRAL_CAPABILITIES,
      };
    }

    const override = explicitActivity(segment);
    let activity: ActivityType;
    if (override) {
      activity = override;
    } else if (purpose === 'work') {
      activity = workActivities[index] ?? workoutActivity;
    } else if (purpose === 'warmup') {
      activity =
        nearestWorkActivity(workActivities, index, 'following') ??
        nearestWorkActivity(workActivities, index, 'preceding') ??
        workoutActivity;
    } else {
      // recovery and cooldown
      activity =
        nearestWorkActivity(workActivities, index, 'preceding') ??
        nearestWorkActivity(workActivities, index, 'following') ??
        workoutActivity;
    }

    return {
      segment,
      purpose,
      activity,
      capabilities: getActivityCapabilities(activity),
    };
  });
}

export function resolveSegmentAt(
  workout: WorkoutDefinition,
  executedIndex: number,
): ResolvedSegment | null {
  const resolved = resolveWorkoutSegments(workout);
  return resolved[executedIndex] ?? null;
}

export function resolveFlatIntervalCapabilities(
  interval: Pick<FlatInterval, 'activityType' | 'purpose' | 'segmentType'>,
  fallbackActivity: ActivityType = 'running',
): ActivityCapabilities {
  if (interval.purpose === 'rest' || interval.purpose === 'transition' || interval.segmentType === 'rest' || interval.segmentType === 'transition') {
    return NEUTRAL_CAPABILITIES;
  }
  if (interval.activityType) return getActivityCapabilities(interval.activityType);
  return getActivityCapabilities(fallbackActivity);
}

/**
 * Overall workout classification from resolved activities.
 * Run + walk stays running. Rest/transition/warm-up/recovery/cool-down do not
 * independently create a sport.
 */
/** Classification from activities that were actually executed. */
export function classifyExecutedActivities(
  activities: Array<ActivityType | null | undefined>,
  fallback: WorkoutClassification = 'running',
): WorkoutClassification {
  let hasRunning = false;
  let hasWalking = false;
  let hasBike = false;
  let hasStrength = false;
  for (const activity of activities) {
    if (activity === 'running') hasRunning = true;
    else if (activity === 'walking') hasWalking = true;
    else if (activity === 'indoor_cycling') hasBike = true;
    else if (activity === 'strength') hasStrength = true;
  }
  const sportCount =
    (hasRunning || hasWalking ? 1 : 0) + (hasBike ? 1 : 0) + (hasStrength ? 1 : 0);
  if (sportCount > 1) return 'multisport';
  if (hasBike) return 'indoor_cycling';
  if (hasStrength) return 'strength';
  if (hasRunning) return 'running';
  if (hasWalking) return 'walking';
  return fallback;
}

export function classifyWorkout(workout: WorkoutDefinition): WorkoutClassification {
  const resolved = resolveWorkoutSegments(workout);
  let hasRunning = false;
  let hasWalking = false;
  let hasBike = false;
  let hasStrength = false;

  for (const item of resolved) {
    if (!item.activity) continue;
    if (item.activity === 'running') hasRunning = true;
    else if (item.activity === 'walking') hasWalking = true;
    else if (item.activity === 'indoor_cycling') hasBike = true;
    else if (item.activity === 'strength') hasStrength = true;
  }

  const sportCount =
    (hasRunning || hasWalking ? 1 : 0) + (hasBike ? 1 : 0) + (hasStrength ? 1 : 0);

  if (sportCount > 1) return 'multisport';
  if (hasBike) return 'indoor_cycling';
  if (hasStrength) return 'strength';
  if (hasRunning) return 'running';
  if (hasWalking) return 'walking';

  return resolveWorkoutClassification(workout.activityType);
}

/** Free-run / open-ride continuation is only offered after running or indoor cycling. */
export function allowsActivityContinuation(classification: WorkoutClassification): boolean {
  return classification === 'running' || classification === 'indoor_cycling';
}

export function workoutHasActivity(workout: WorkoutDefinition, activity: ActivityType): boolean {
  return resolveWorkoutSegments(workout).some((item) => item.activity === activity);
}

export function workoutNeedsGpsCapability(workout: WorkoutDefinition): boolean {
  return resolveWorkoutSegments(workout).some((item) => item.capabilities.supportsGps);
}

export function workoutHasDistanceTarget(workout: WorkoutDefinition): boolean {
  if (workout.targetDistanceMeters && workout.targetDistanceMeters > 0) {
    return workoutNeedsGpsCapability(workout);
  }
  return resolveWorkoutSegments(workout).some(
    (item) =>
      item.capabilities.supportsDistance &&
      item.segment.target.type === 'distance' &&
      (item.segment.target.distanceMeters ?? 0) > 0,
  );
}

/** Capabilities for a flattened interval, using stored resolution when present. */
export function capabilitiesForInterval(
  interval: FlatInterval,
  workout?: WorkoutDefinition,
): ActivityCapabilities {
  if (interval.capabilities) return interval.capabilities;
  if (interval.purpose === 'rest' || interval.purpose === 'transition') return NEUTRAL_CAPABILITIES;
  if (interval.activityType) return getActivityCapabilities(interval.activityType);
  if (workout) {
    const resolved = resolveWorkoutSegments(workout)[interval.index];
    if (resolved) return resolved.capabilities;
  }
  return getActivityCapabilities('running');
}

export function activityForInterval(
  interval: FlatInterval,
  workout?: WorkoutDefinition,
): ActivityType | null {
  if (interval.purpose === 'rest' || interval.purpose === 'transition') return null;
  if (interval.activityType) return interval.activityType;
  if (workout) {
    const resolved = resolveWorkoutSegments(workout)[interval.index];
    if (resolved) return resolved.activity;
  }
  return 'running';
}

/** Attach resolved activity, purpose, and capabilities to flattened intervals. */
export function applyResolvedActivityToIntervals(
  workout: WorkoutDefinition,
  items: FlatInterval[],
): FlatInterval[] {
  const resolved = resolveWorkoutSegments(workout);
  return items.map((item, index) => {
    const info = resolved[index];
    if (!info) return item;
    const capabilities = info.capabilities;
    const stripPace = !capabilities.supportsPace;
    const stripDistance = !capabilities.supportsDistance;
    return {
      ...item,
      activityType: info.activity,
      purpose: info.purpose,
      capabilities,
      targetPace: stripPace ? undefined : item.targetPace,
      distanceMeters: stripDistance ? undefined : item.distanceMeters,
      // Neutral and non-HR-target segments must not inherit a previous HR target
      // through flattening; stored targets stay only when the segment has them.
      targetHeartRate: info.purpose === 'transition' ? undefined : item.targetHeartRate,
      hrTargetMode: info.purpose === 'transition' ? undefined : item.hrTargetMode,
      hrTargetMax: info.purpose === 'transition' ? undefined : item.hrTargetMax,
    };
  });
}
