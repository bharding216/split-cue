/**
 * Decisions for the configure-session lifecycle.
 *
 * Browsing presets updates the comparison baseline. Meaningful customization
 * is measured against that baseline, not against interaction history.
 */

import type { WorkoutDefinition } from './workoutTypes';
import {
  hasMeaningfulConfigurationChange,
  isValidReusableWorkout,
} from './workoutConfiguration';

export type DismissDisposition = 'leave' | 'retain' | 'draft';

export type PersistReason = 'dismiss' | 'start' | 'pin' | 'schedule';

/** What to do with the working configuration when the user leaves configure. */
export function dismissDisposition(
  current: WorkoutDefinition | null | undefined,
  baseline: WorkoutDefinition | null | undefined,
): DismissDisposition {
  if (!current || !baseline) return 'leave';
  if (!hasMeaningfulConfigurationChange(current, baseline)) return 'leave';
  if (!isValidReusableWorkout(current)) return 'draft';
  return 'retain';
}

/**
 * Recurring calendar edits need a scope choice before the sheet can close.
 * Every other dismiss can follow the native swipe immediately.
 */
export function dismissRequiresConfirmation(input: {
  current: WorkoutDefinition | null | undefined;
  baseline: WorkoutDefinition | null | undefined;
  isRecurringOccurrence: boolean;
  planWorkoutId?: string;
}): boolean {
  if (!input.isRecurringOccurrence || !input.planWorkoutId) return false;
  return dismissDisposition(input.current, input.baseline) === 'retain';
}

export function configureSessionKey(input: {
  quickStart?: string;
  templateId?: string;
  workoutId?: string;
}): string | null {
  if (input.quickStart) return `quick:${input.quickStart}`;
  if (input.templateId) return `template:${input.templateId}`;
  if (input.workoutId) return `workout:${input.workoutId}`;
  return null;
}

/**
 * Restore a recoverable draft without replacing an unchanged baseline.
 *
 * If the loaded last-used workout has already moved past the draft's
 * baseline, the draft is stale and the loaded configuration wins.
 */
export function restoreConfigureDraft(
  loaded: WorkoutDefinition,
  draft?: { workout: WorkoutDefinition; baseline: WorkoutDefinition } | null,
): { workout: WorkoutDefinition; baseline: WorkoutDefinition } {
  if (!draft) return { workout: loaded, baseline: loaded };
  const baseline = draft.baseline ?? loaded;
  if (hasMeaningfulConfigurationChange(loaded, baseline)) {
    return { workout: loaded, baseline: loaded };
  }
  if (!hasMeaningfulConfigurationChange(draft.workout, baseline)) {
    return { workout: loaded, baseline: loaded };
  }
  return { workout: draft.workout, baseline };
}

/** Applying a preset after edits would discard the current configuration. */
export function shouldConfirmPresetReplace(
  current: WorkoutDefinition | null | undefined,
  baseline: WorkoutDefinition | null | undefined,
): boolean {
  if (!current || !baseline) return false;
  return hasMeaningfulConfigurationChange(current, baseline);
}
