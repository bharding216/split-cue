/**
 * Activity type system for SplitCue.
 *
 * Activity type describes what the athlete is doing (running, walking,
 * indoor cycling, strength). Workout structure describes how the workout
 * is organized (intervals, timed, open-ended).
 *
 * These are orthogonal: an indoor cycling workout can be open-ended or timed,
 * just like a run can. Multisport is an overall workout classification, not a
 * physical activity a segment can perform.
 */

// ── Activity types ───────────────────────────────────────────────────

export type ActivityType = 'running' | 'walking' | 'indoor_cycling' | 'strength';

/** Overall workout classification, including mixed-activity workouts. */
export type WorkoutClassification = ActivityType | 'multisport';

/** All recognized physical activity types, ordered for UI display. */
export const ACTIVITY_TYPES: readonly ActivityType[] = [
  'running',
  'walking',
  'indoor_cycling',
  'strength',
];

export const WORKOUT_CLASSIFICATIONS: readonly WorkoutClassification[] = [
  ...ACTIVITY_TYPES,
  'multisport',
];

// ── Capabilities ─────────────────────────────────────────────────────

export interface ActivityCapabilities {
  supportsGps: boolean;
  supportsPace: boolean;
  supportsDistance: boolean;
  supportsHeartRate: boolean;
  supportsTime: boolean;
  /** Whether weather should be fetched at workout end. */
  supportsWeather: boolean;
}

const CAPABILITY_MAP: Record<ActivityType, ActivityCapabilities> = {
  running: {
    supportsGps: true,
    supportsPace: true,
    supportsDistance: true,
    supportsHeartRate: true,
    supportsTime: true,
    supportsWeather: true,
  },
  walking: {
    supportsGps: true,
    supportsPace: true,
    supportsDistance: true,
    supportsHeartRate: true,
    supportsTime: true,
    supportsWeather: true,
  },
  indoor_cycling: {
    supportsGps: false,
    supportsPace: false,
    supportsDistance: false,
    supportsHeartRate: true,
    supportsTime: true,
    supportsWeather: false,
  },
  strength: {
    supportsGps: false,
    supportsPace: false,
    supportsDistance: false,
    supportsHeartRate: true,
    supportsTime: true,
    supportsWeather: false,
  },
};

/** Neutral segments (rest, transition) track time and heart rate only. */
export const NEUTRAL_CAPABILITIES: ActivityCapabilities = {
  supportsGps: false,
  supportsPace: false,
  supportsDistance: false,
  supportsHeartRate: true,
  supportsTime: true,
  supportsWeather: false,
};

export function getActivityCapabilities(activityType: ActivityType): ActivityCapabilities {
  return CAPABILITY_MAP[activityType] ?? CAPABILITY_MAP.running;
}

/**
 * Capabilities used for history/summary display of a completed workout.
 * Multisport may include GPS legs, so distance is shown when recorded.
 */
export function getClassificationCapabilities(
  classification: WorkoutClassification,
): ActivityCapabilities {
  if (classification === 'multisport') {
    return {
      supportsGps: true,
      supportsPace: false,
      supportsDistance: true,
      supportsHeartRate: true,
      supportsTime: true,
      supportsWeather: true,
    };
  }
  return getActivityCapabilities(classification);
}

// ── Display helpers ──────────────────────────────────────────────────

/** Human-readable label for an activity type. */
export function activityLabel(activityType: ActivityType): string {
  switch (activityType) {
    case 'indoor_cycling':
      return 'Indoor bike';
    case 'walking':
      return 'Walk';
    case 'strength':
      return 'Strength';
    case 'running':
    default:
      return 'Run';
  }
}

export function classificationLabel(classification: WorkoutClassification): string {
  if (classification === 'multisport') return 'Multisport';
  return activityLabel(classification);
}

/** Activity-appropriate verb forms. */
export function activityVerbs(activityType: ActivityType): {
  noun: string;
  nounPlural: string;
  start: string;
  pause: string;
  resume: string;
  finish: string;
  discard: string;
  complete: string;
} {
  switch (activityType) {
    case 'indoor_cycling':
      return {
        noun: 'ride',
        nounPlural: 'rides',
        start: 'Start ride',
        pause: 'Pause ride',
        resume: 'Resume ride',
        finish: 'Finish ride',
        discard: 'Discard ride',
        complete: 'Ride complete',
      };
    case 'walking':
      return {
        noun: 'walk',
        nounPlural: 'walks',
        start: 'Start walk',
        pause: 'Pause walk',
        resume: 'Resume walk',
        finish: 'Finish walk',
        discard: 'Discard walk',
        complete: 'Walk complete',
      };
    case 'strength':
      return {
        noun: 'workout',
        nounPlural: 'workouts',
        start: 'Start workout',
        pause: 'Pause workout',
        resume: 'Resume workout',
        finish: 'Finish workout',
        discard: 'Discard workout',
        complete: 'Workout complete',
      };
    case 'running':
    default:
      return {
        noun: 'run',
        nounPlural: 'runs',
        start: 'Start run',
        pause: 'Pause run',
        resume: 'Resume run',
        finish: 'Finish run',
        discard: 'Discard run',
        complete: 'Run complete',
      };
  }
}

export function classificationVerbs(classification: WorkoutClassification): ReturnType<typeof activityVerbs> {
  if (classification === 'multisport') {
    return {
      noun: 'workout',
      nounPlural: 'workouts',
      start: 'Start workout',
      pause: 'Pause workout',
      resume: 'Resume workout',
      finish: 'Finish workout',
      discard: 'Discard workout',
      complete: 'Workout complete',
    };
  }
  return activityVerbs(classification);
}

/** Ionicons icon name for an activity type. */
export function activityIcon(activityType: ActivityType): string {
  switch (activityType) {
    case 'indoor_cycling':
      return 'bicycle-outline';
    case 'walking':
      return 'walk-outline';
    case 'strength':
      return 'barbell-outline';
    case 'running':
    default:
      return 'footsteps-outline';
  }
}

export function classificationIcon(classification: WorkoutClassification): string {
  if (classification === 'multisport') return 'swap-horizontal-outline';
  return activityIcon(classification);
}

/**
 * Resolve the activity type from a value that may be undefined or unrecognized.
 * All existing workouts without an activityType default to 'running'.
 * Multisport is not a physical activity — callers that need classification
 * should use resolveWorkoutClassification instead.
 */
export function resolveActivityType(value: string | undefined | null): ActivityType {
  if (value === 'indoor_cycling') return 'indoor_cycling';
  if (value === 'walking') return 'walking';
  if (value === 'strength') return 'strength';
  return 'running';
}

export function resolveWorkoutClassification(
  value: string | undefined | null,
): WorkoutClassification {
  if (value === 'multisport') return 'multisport';
  return resolveActivityType(value);
}

export function isActivityType(value: unknown): value is ActivityType {
  return value === 'running' || value === 'walking' || value === 'indoor_cycling' || value === 'strength';
}
