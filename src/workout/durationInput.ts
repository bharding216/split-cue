/**
 * Duration field parsing, validation, and contextual presets.
 * Workout durations stay stored as integer seconds.
 */

import type { QuickStartType, SegmentType, WorkoutCategory, WorkoutDefinition } from './workoutTypes';

export const MIN_DURATION_SECONDS = 1;
export const MAX_DURATION_MINUTES = 24 * 60;
export const MAX_DURATION_SECONDS = MAX_DURATION_MINUTES * 60;
export const MINUTES_FIELD_MAX_LENGTH = 4;
export const SECONDS_FIELD_MAX_LENGTH = 2;

export interface DurationParts {
  minutes: number;
  seconds: number;
}

export interface DurationPreset {
  label: string;
  seconds: number;
}

export interface DurationPresetOptions {
  segmentType: SegmentType;
  category?: WorkoutCategory;
  quickStartType?: QuickStartType;
}

export interface ParsedDurationFields {
  /** Committed duration in seconds, or null when the entry is invalid and should be reverted. */
  seconds: number | null;
  minutesText: string;
  secondsText: string;
}

const EASY_RUN_PRESETS: readonly DurationPreset[] = [
  { label: '20 min', seconds: 20 * 60 },
  { label: '30 min', seconds: 30 * 60 },
  { label: '45 min', seconds: 45 * 60 },
  { label: '60 min', seconds: 60 * 60 },
];

const LONG_RUN_PRESETS: readonly DurationPreset[] = [
  { label: '60 min', seconds: 60 * 60 },
  { label: '75 min', seconds: 75 * 60 },
  { label: '90 min', seconds: 90 * 60 },
  { label: '120 min', seconds: 120 * 60 },
];

const TEMPO_PRESETS: readonly DurationPreset[] = [
  { label: '10 min', seconds: 10 * 60 },
  { label: '15 min', seconds: 15 * 60 },
  { label: '20 min', seconds: 20 * 60 },
  { label: '30 min', seconds: 30 * 60 },
];

const INTERVAL_PRESETS: readonly DurationPreset[] = [
  { label: '30s', seconds: 30 },
  { label: '1 min', seconds: 60 },
  { label: '2 min', seconds: 120 },
  { label: '3 min', seconds: 180 },
];

const RECOVERY_PRESETS: readonly DurationPreset[] = [
  { label: '30s', seconds: 30 },
  { label: '60s', seconds: 60 },
  { label: '90s', seconds: 90 },
  { label: '2 min', seconds: 120 },
];

const WARMUP_PRESETS: readonly DurationPreset[] = [
  { label: '5 min', seconds: 5 * 60 },
  { label: '10 min', seconds: 10 * 60 },
  { label: '15 min', seconds: 15 * 60 },
  { label: '20 min', seconds: 20 * 60 },
];

const COOLDOWN_PRESETS: readonly DurationPreset[] = [
  { label: '5 min', seconds: 5 * 60 },
  { label: '10 min', seconds: 10 * 60 },
  { label: '15 min', seconds: 15 * 60 },
];

const DEFAULT_PRESETS: readonly DurationPreset[] = [
  { label: '10 min', seconds: 10 * 60 },
  { label: '20 min', seconds: 20 * 60 },
  { label: '30 min', seconds: 30 * 60 },
  { label: '45 min', seconds: 45 * 60 },
];

export function splitDuration(totalSeconds: number): DurationParts {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return {
    minutes: Math.floor(safe / 60),
    seconds: safe % 60,
  };
}

export function combineDuration(minutes: number, seconds: number): number {
  return minutes * 60 + seconds;
}

/** Valid in-progress duration, without rewriting the typed fields. */
export function durationSecondsFromFields(minutesText: string, secondsText: string): number | null {
  const minutesRaw = sanitizeDurationDigits(minutesText, MINUTES_FIELD_MAX_LENGTH);
  const secondsRaw = sanitizeDurationDigits(secondsText, SECONDS_FIELD_MAX_LENGTH);
  const minutes = minutesRaw === '' ? 0 : parseInt(minutesRaw, 10);
  const seconds = secondsRaw === '' ? 0 : parseInt(secondsRaw, 10);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0) return null;
  const total = combineDuration(minutes, seconds);
  if (total < MIN_DURATION_SECONDS || total > MAX_DURATION_SECONDS) return null;
  return total;
}

export function formatDurationMinutesField(minutes: number): string {
  return String(Math.max(0, Math.floor(minutes)));
}

export function formatDurationSecondsField(seconds: number): string {
  const clamped = Math.max(0, Math.min(59, Math.floor(seconds)));
  return String(clamped).padStart(2, '0');
}

export function displayDurationFields(totalSeconds: number): { minutesText: string; secondsText: string } {
  const parts = splitDuration(Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return {
    minutesText: formatDurationMinutesField(parts.minutes),
    secondsText: formatDurationSecondsField(parts.seconds),
  };
}

export function sanitizeDurationDigits(text: string, maxLength: number): string {
  return text.replace(/\D/g, '').slice(0, maxLength);
}

/**
 * Parse minutes and seconds text into stored seconds.
 * Minutes may be greater than 59. Seconds above 59 carry into minutes.
 * Empty fields count as 0. A total of 0 is invalid.
 */
export function parseDurationFields(
  minutesText: string,
  secondsText: string,
  fallbackSeconds: number,
): ParsedDurationFields {
  const minutesRaw = sanitizeDurationDigits(minutesText, MINUTES_FIELD_MAX_LENGTH);
  const secondsRaw = sanitizeDurationDigits(secondsText, SECONDS_FIELD_MAX_LENGTH);
  const minutes = minutesRaw === '' ? 0 : parseInt(minutesRaw, 10);
  const seconds = secondsRaw === '' ? 0 : parseInt(secondsRaw, 10);

  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0) {
    return revertedFields(fallbackSeconds);
  }

  let total = combineDuration(minutes, seconds);
  if (total > MAX_DURATION_SECONDS) total = MAX_DURATION_SECONDS;
  if (total < MIN_DURATION_SECONDS) return revertedFields(fallbackSeconds);

  return {
    seconds: total,
    ...displayDurationFields(total),
  };
}

function revertedFields(fallbackSeconds: number): ParsedDurationFields {
  return {
    seconds: null,
    ...displayDurationFields(fallbackSeconds),
  };
}

function workoutHasWalkRepeat(workout: WorkoutDefinition | null | undefined): boolean {
  if (!workout?.blocks?.length) return false;
  let hasWalk = false;
  let hasRepeat = false;
  const visit = (blocks: WorkoutDefinition['blocks']) => {
    for (const block of blocks) {
      if (block.blockType === 'repeat') {
        hasRepeat = true;
        visit(block.blocks);
      } else if (block.segmentType === 'walk') {
        hasWalk = true;
      }
    }
  };
  visit(workout.blocks);
  return hasWalk && hasRepeat;
}

/** Prefer an explicit Quick Start type; otherwise infer run/walk from structure. */
export function resolveDurationQuickStartType(
  workout: WorkoutDefinition | null | undefined,
  quickStartType?: QuickStartType,
): QuickStartType | undefined {
  if (quickStartType) return quickStartType;
  if (workoutHasWalkRepeat(workout)) return 'run_walk';
  return undefined;
}

export function durationPresetsFor(options: DurationPresetOptions): readonly DurationPreset[] {
  const { segmentType, category, quickStartType } = options;

  if (segmentType === 'recovery' || segmentType === 'rest') return RECOVERY_PRESETS;
  if (segmentType === 'warmup') return WARMUP_PRESETS;
  if (segmentType === 'cooldown') return COOLDOWN_PRESETS;
  if (segmentType === 'walk' || segmentType === 'bike' || segmentType === 'strength' || segmentType === 'transition') {
    return INTERVAL_PRESETS;
  }

  if (quickStartType === 'intervals' || quickStartType === 'run_walk' || category === 'intervals') {
    return INTERVAL_PRESETS;
  }
  if (quickStartType === 'tempo' || category === 'tempo') return TEMPO_PRESETS;
  if (category === 'long_run') return LONG_RUN_PRESETS;
  if (
    quickStartType === 'easy_run' ||
    quickStartType === 'timed' ||
    quickStartType === 'distance' ||
    quickStartType === 'free_run' ||
    category === 'easy'
  ) {
    return EASY_RUN_PRESETS;
  }

  return DEFAULT_PRESETS;
}
