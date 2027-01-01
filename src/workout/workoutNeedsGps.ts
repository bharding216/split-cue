/**
 * Whether this workout should use GPS, matching the active workout screen.
 */

import { distanceProgressCuesNeedGps } from '../audio/cueSchedule';
import { workoutHasDistanceTarget, workoutNeedsGpsCapability } from './segmentActivity';
import { type AppSettings, type WorkoutDefinition } from './workoutTypes';

export function workoutNeedsGps(workout: WorkoutDefinition, settings: AppSettings): boolean {
  if (!workoutNeedsGpsCapability(workout)) return false;
  return (
    settings.paceTrackingEnabled ||
    workoutHasDistanceTarget(workout) ||
    distanceProgressCuesNeedGps(settings)
  );
}
