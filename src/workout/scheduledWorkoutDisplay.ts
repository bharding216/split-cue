/**
 * Compact copy for a scheduled workout.
 *
 * Duration is added only when the workout label does not already say it,
 * so names like "Easy 35-Minute Run" stay a single identity.
 */

import type { PlanWorkout } from '../types/database';
import { totalWorkoutSeconds, type WorkoutDefinition } from './workoutTypes';

const DURATION_UNIT =
  '(?:min(?:ute)?s?|mins?|minutos?|minuten|分)';

function workoutDataOf(planWorkout: PlanWorkout): WorkoutDefinition | null {
  const data = planWorkout.workout_data as WorkoutDefinition | null;
  return data ?? null;
}

/** Primary name shown for a scheduled workout. */
export function scheduledWorkoutLabel(planWorkout: PlanWorkout): string {
  const data = workoutDataOf(planWorkout);
  return planWorkout.day_label?.trim() || data?.name?.trim() || 'Training';
}

/** Planned duration in whole minutes, or null when unknown. */
export function scheduledWorkoutDurationMinutes(planWorkout: PlanWorkout): number | null {
  const data = workoutDataOf(planWorkout);
  if (!data) return null;
  const seconds = totalWorkoutSeconds(data);
  if (seconds <= 0) return null;
  return Math.round(seconds / 60);
}

/**
 * True when `label` already communicates `minutes`, including phrases like
 * "35 min", "35-minute", "35 Minutos", and compact names like "Easy 45".
 */
export function labelAlreadyHasDuration(label: string, minutes: number): boolean {
  if (!label || minutes <= 0) return false;
  const n = String(Math.round(minutes));
  const durationPhrase = new RegExp(
    `(?:^|[^\\d])${n}\\s*[-–]?\\s*${DURATION_UNIT}`,
    'i',
  );
  if (durationPhrase.test(label)) return true;

  const compactName = new RegExp(`\\b(?:easy|long easy|tempo)\\s+${n}\\b`, 'i');
  return compactName.test(label);
}

/** Label with duration, omitting a second copy of the same minutes. */
export function scheduledWorkoutDetail(planWorkout: PlanWorkout): string {
  const label = scheduledWorkoutLabel(planWorkout);
  const minutes = scheduledWorkoutDurationMinutes(planWorkout);
  if (minutes == null || labelAlreadyHasDuration(label, minutes)) return label;
  return `${minutes} min · ${label}`;
}

/** True when two labels refer to the same workout identity. */
export function sameScheduledWorkoutLabel(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = a?.trim().toLowerCase() ?? '';
  const right = b?.trim().toLowerCase() ?? '';
  return left.length > 0 && left === right;
}
