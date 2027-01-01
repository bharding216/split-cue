/**
 * External export support for completed workouts.
 *
 * Mixed-activity workouts cannot be faithfully represented as a single
 * Strava/TCX sport, so export is withheld rather than mislabeled.
 */

import { resolveWorkoutClassification, type WorkoutClassification } from './activityType';
import type { CompletedWorkout } from './workoutTypes';

export function exportClassification(workout: CompletedWorkout): WorkoutClassification {
  return resolveWorkoutClassification(workout.activityType);
}

export function canExportCompletedWorkout(workout: CompletedWorkout): boolean {
  const classification = exportClassification(workout);
  return classification !== 'multisport' && classification !== 'strength';
}

export function exportUnsupportedReason(workout: CompletedWorkout): string | null {
  if (canExportCompletedWorkout(workout)) return null;
  const classification = exportClassification(workout);
  if (classification === 'strength') {
    return 'Strength workouts cannot be exported as a run or ride.';
  }
  return 'This mixed-activity workout cannot be exported as a single sport.';
}

export function tcxSportForClassification(classification: WorkoutClassification): string | null {
  switch (classification) {
    case 'indoor_cycling':
      return 'Biking';
    case 'walking':
      return 'Other';
    case 'strength':
      return null;
    case 'multisport':
      return null;
    case 'running':
    default:
      return 'Running';
  }
}

export function stravaSportForClassification(
  classification: WorkoutClassification,
): { sportType: string; type: string; trainer: boolean } | null {
  switch (classification) {
    case 'indoor_cycling':
      return { sportType: 'Ride', type: 'Ride', trainer: true };
    case 'walking':
      return { sportType: 'Walk', type: 'Walk', trainer: false };
    case 'running':
      return { sportType: 'Run', type: 'Run', trainer: false };
    case 'strength':
    case 'multisport':
    default:
      return null;
  }
}
