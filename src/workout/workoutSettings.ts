/**
 * Settings used when preparing or running a workout.
 * Indoor cycling keeps its own audio preferences.
 */

import { resolveActivityType } from './activityType';
import { loadIndoorBikeConfig, resolveCyclingSettings } from './quickStartDefaults';
import { loadSettings } from './workoutStorage';
import type { AppSettings, WorkoutDefinition } from './workoutTypes';

export async function loadSettingsForWorkout(workout: WorkoutDefinition): Promise<AppSettings> {
  const globalSettings = await loadSettings();
  if (resolveActivityType(workout.activityType) !== 'indoor_cycling') return globalSettings;
  const bike = await loadIndoorBikeConfig();
  return resolveCyclingSettings(globalSettings, bike);
}
