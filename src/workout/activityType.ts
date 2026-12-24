/**
 * Activity type system for SplitCue.
 *
 * Activity type describes what the athlete is doing (running, indoor cycling).
 * Workout structure describes how the workout is organized (intervals, timed, open-ended).
 *
 * These are orthogonal: an indoor cycling workout can be open-ended or timed,
 * just like a run can.
 */

// ── Activity types ───────────────────────────────────────────────────

export type ActivityType = 'running' | 'indoor_cycling';

/** All recognized activity types, ordered for UI display. */
export const ACTIVITY_TYPES: readonly ActivityType[] = ['running', 'indoor_cycling'];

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
  indoor_cycling: {
    supportsGps: false,
    supportsPace: false,
    supportsDistance: false,
    supportsHeartRate: true,
    supportsTime: true,
    supportsWeather: false,
  },
};

export function getActivityCapabilities(activityType: ActivityType): ActivityCapabilities {
  return CAPABILITY_MAP[activityType] ?? CAPABILITY_MAP.running;
}

// ── Display helpers ──────────────────────────────────────────────────

/** Human-readable label for an activity type. */
export function activityLabel(activityType: ActivityType): string {
  switch (activityType) {
    case 'indoor_cycling':
      return 'Indoor bike';
    case 'running':
    default:
      return 'Run';
  }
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

/** Ionicons icon name for an activity type. */
export function activityIcon(activityType: ActivityType): string {
  switch (activityType) {
    case 'indoor_cycling':
      return 'bicycle-outline';
    case 'running':
    default:
      return 'footsteps-outline';
  }
}

/**
 * Resolve the activity type from a value that may be undefined or unrecognized.
 * All existing workouts without an activityType default to 'running'.
 */
export function resolveActivityType(value: string | undefined | null): ActivityType {
  if (value === 'indoor_cycling') return 'indoor_cycling';
  return 'running';
}
