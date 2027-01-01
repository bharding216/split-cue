/**
 * Workout-specific measurement requirements used by readiness evaluation.
 */

import {
  resolveWorkoutSegments,
  workoutHasDistanceTarget,
  workoutNeedsGpsCapability,
} from '../workout/segmentActivity';
import {
  flattenWorkout,
  type AppSettings,
  type WorkoutDefinition,
} from '../workout/workoutTypes';

export function workoutRequiresDistance(workout: WorkoutDefinition): boolean {
  return workoutHasDistanceTarget(workout);
}

export function workoutHasHeartRateTarget(workout: WorkoutDefinition): boolean {
  return flattenWorkout(workout).some(
    (interval) => interval.targetHeartRate != null && interval.targetHeartRate > 0,
  );
}

export function heartRateIsRelevant(
  workout: WorkoutDefinition,
  settings: AppSettings,
): boolean {
  const anyHr = resolveWorkoutSegments(workout).some((item) => item.capabilities.supportsHeartRate);
  if (!anyHr) return false;
  return (
    settings.hrRecordEnabled ||
    settings.hrAnnounceEnabled ||
    settings.hrAlertEnabled ||
    workoutHasHeartRateTarget(workout)
  );
}

export function gpsTrackingExpected(
  workout: WorkoutDefinition,
  settings: AppSettings,
): boolean {
  return workoutNeedsGpsCapability(workout) && settings.paceTrackingEnabled;
}
