/**
 * Workout-specific measurement requirements used by readiness evaluation.
 */

import { getActivityCapabilities, resolveActivityType } from '../workout/activityType';
import {
  flattenWorkout,
  hasDistanceFeature,
  type AppSettings,
  type WorkoutDefinition,
} from '../workout/workoutTypes';

export function workoutRequiresDistance(workout: WorkoutDefinition): boolean {
  const capabilities = getActivityCapabilities(resolveActivityType(workout.activityType));
  if (!capabilities.supportsDistance) return false;
  return hasDistanceFeature(workout);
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
  const capabilities = getActivityCapabilities(resolveActivityType(workout.activityType));
  if (!capabilities.supportsHeartRate) return false;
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
  const capabilities = getActivityCapabilities(resolveActivityType(workout.activityType));
  return capabilities.supportsGps && settings.paceTrackingEnabled;
}
