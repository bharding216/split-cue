/**
 * Pure helper functions for the Indoor Bike feature.
 *
 * These are testable without React Native or AsyncStorage — they contain
 * no side effects and no native module imports.
 */

import type { AppSettings, WorkoutDefinition, Segment, SegmentTarget, SegmentType, Intensity, WorkoutBlock } from './workoutTypes';
import { generateId } from './workoutTypes';

// ── Types (re-exported from quickStartDefaults) ──────────────────────

export type IndoorBikeDuration = 'open' | 'custom' | 20 | 30 | 45 | 60;

export interface IndoorBikeConfig {
  duration: IndoorBikeDuration;
  /** Custom duration in minutes (used when duration is 'custom'). */
  customMinutes?: number;
  /**
   * The active heart-rate target in bpm. This is the sole authority for
   * whether the workout segment receives a targetHeartRate.
   * `undefined` means no target.
   */
  targetHeartRate?: number;
  /** Remembers the last custom HR input text for the UI. Not used by the factory. */
  customHeartRate?: number;
  /**
   * Audio settings overrides for indoor cycling, persisted independently
   * from global running settings. When undefined, global settings are used
   * as the initial value on the first ride.
   */
  audioSettings?: Partial<AppSettings>;
}

// ── Duration resolver ────────────────────────────────────────────────

/**
 * Resolve the effective ride duration in minutes.
 * Returns `undefined` for open-ended rides.
 */
export function resolveIndoorBikeDuration(config: IndoorBikeConfig): number | undefined {
  if (config.duration === 'open') return undefined;
  if (config.duration === 'custom') return config.customMinutes;
  return config.duration;
}

// ── Validation ───────────────────────────────────────────────────────

export interface IndoorBikeValidation {
  valid: boolean;
  /** Non-empty only when `config.duration === 'custom'` and the value is bad. */
  durationError?: string;
  /** Non-empty only when the HR selection is 'custom' and the value is bad. */
  hrError?: string;
}

/**
 * Validate the indoor bike configuration.
 *
 * `hrSelectionIsCustom` indicates the UI is in "Custom" HR mode.
 * When true, `config.targetHeartRate` must be a valid bpm; when false
 * the value is either a preset or undefined (None) and needs no validation.
 */
export function validateIndoorBikeConfig(
  config: IndoorBikeConfig,
  hrSelectionIsCustom: boolean,
): IndoorBikeValidation {
  let durationError: string | undefined;
  let hrError: string | undefined;

  if (config.duration === 'custom') {
    const mins = config.customMinutes;
    if (mins == null || mins < 1 || mins > 600 || !Number.isFinite(mins)) {
      durationError = 'Enter 1–600 minutes.';
    }
  }

  if (hrSelectionIsCustom) {
    const bpm = config.targetHeartRate;
    if (bpm == null || bpm < 60 || bpm > 220 || !Number.isFinite(bpm)) {
      hrError = 'Enter 60–220 bpm.';
    }
  }

  return {
    valid: !durationError && !hrError,
    durationError,
    hrError,
  };
}

// ── Cycling settings resolver ────────────────────────────────────────

/**
 * Build the effective AppSettings for an indoor cycling workout by overlaying
 * any cycling-specific audio preferences on top of global settings.
 *
 * Used by both the config screen (audio summary preview) and the
 * execution screen (actual audio behaviour).
 */
export function resolveCyclingSettings(
  globalSettings: AppSettings,
  bikeConfig: IndoorBikeConfig,
): AppSettings {
  if (!bikeConfig.audioSettings) return globalSettings;
  const merged = { ...globalSettings, ...bikeConfig.audioSettings };
  // Recompute derived legacy fields so they stay in sync with the
  // authoritative Booleans after the overlay.
  merged.hrMode = !merged.hrRecordEnabled ? 'off'
    : merged.hrAnnounceEnabled ? 'announce'
    : 'record';
  merged.paceMode = !merged.paceTrackingEnabled ? 'off'
    : merged.paceAnnounceEnabled ? 'announce'
    : 'record';
  return merged;
}

// ── Workout factory ──────────────────────────────────────────────────

function bikeSeg(
  segmentType: SegmentType,
  target: SegmentTarget,
  opts?: { label?: string; intensity?: Intensity; targetHeartRate?: number },
): Segment {
  return {
    id: generateId(),
    blockType: 'segment',
    segmentType,
    target,
    label: opts?.label,
    intensity: opts?.intensity,
    ...(opts?.targetHeartRate != null ? { targetHeartRate: opts.targetHeartRate } : {}),
  };
}

function timeTarget(seconds: number): SegmentTarget {
  return { type: 'time', durationSeconds: seconds };
}

export const DEFAULT_INDOOR_BIKE_CONFIG: IndoorBikeConfig = {
  duration: 'open',
};

/** Build a WorkoutDefinition for an indoor cycling session. */
export function indoorBikeWorkout(config: IndoorBikeConfig = DEFAULT_INDOOR_BIKE_CONFIG): WorkoutDefinition {
  const now = Date.now();
  const durationMinutes = resolveIndoorBikeDuration(config);

  // targetHeartRate is the sole authority. customHeartRate only
  // remembers the UI text field and is never used by the factory.
  const segOpts: { label: string; intensity: Intensity; targetHeartRate?: number } = {
    label: 'Ride',
    intensity: 'easy',
    ...(config.targetHeartRate != null ? { targetHeartRate: config.targetHeartRate } : {}),
  };

  const blocks: WorkoutBlock[] = durationMinutes
    ? [bikeSeg('run', timeTarget(durationMinutes * 60), segOpts)]
    : [bikeSeg('run', { type: 'manual' }, segOpts)];

  return {
    id: generateId(),
    name: durationMinutes ? `${durationMinutes} min ride` : 'Indoor bike',
    blocks,
    createdAt: now,
    updatedAt: now,
    activityType: 'indoor_cycling',
  };
}
