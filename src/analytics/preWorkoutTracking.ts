/**
 * Analytics for the pre-workout readiness flow.
 *
 * `workout_started` still fires only when the session actually begins.
 * These events measure whether people start, cancel, or leave before that.
 */

import { resolveWorkoutSource } from './workoutContext';
import type { SessionMeta } from '../hooks/useWorkoutRunner';
import type { WorkoutDefinition } from '../workout/workoutTypes';
import { resolveActivityType } from '../workout/activityType';

export function preWorkoutEventProps(
  workout: WorkoutDefinition,
  meta?: SessionMeta,
): Record<string, unknown> {
  return {
    workout_id: workout.id,
    workout_name: workout.name,
    workout_source: resolveWorkoutSource(meta),
    template_id: meta?.templateId ?? null,
    plan_workout_id: meta?.planWorkoutId ?? null,
    quick_start_type: meta?.quickStartType ?? null,
    activity_type: resolveActivityType(workout.activityType),
    preparation_id: meta?.preparationId ?? null,
  };
}
