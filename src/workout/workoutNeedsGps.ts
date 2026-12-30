/**
 * Whether this workout should use GPS, matching the active workout screen.
 */

import { distanceProgressCuesNeedGps } from '../audio/cueSchedule';
import { getActivityCapabilities, resolveActivityType } from './activityType';
import { hasDistanceFeature, type AppSettings, type WorkoutDefinition } from './workoutTypes';

export function workoutNeedsGps(workout: WorkoutDefinition, settings: AppSettings): boolean {
  const capabilities = getActivityCapabilities(resolveActivityType(workout.activityType));
  return (
    capabilities.supportsGps &&
    (settings.paceTrackingEnabled ||
      hasDistanceFeature(workout) ||
      distanceProgressCuesNeedGps(settings))
  );
}
