/**
 * Workout-specific readiness derived from preferences, configuration, and
 * the shared device capability snapshot.
 */

import { useMemo } from 'react';
import type { AppSettings, WorkoutDefinition } from '../workout/workoutTypes';
import { evaluateWorkoutReadiness } from '../readiness/evaluateWorkoutReadiness';
import type { WorkoutReadiness } from '../readiness/types';
import { useDeviceCapabilities } from './useDeviceCapabilities';
import { heartRateIsRelevant } from '../readiness/workoutRequirements';

export function useWorkoutReadiness(
  workout: WorkoutDefinition | null,
  settings: AppSettings,
): {
  readiness: WorkoutReadiness;
  capabilities: ReturnType<typeof useDeviceCapabilities>['capabilities'];
  refresh: () => Promise<ReturnType<typeof useDeviceCapabilities>['capabilities']>;
} {
  const connectHeartRate = workout ? heartRateIsRelevant(workout, settings) : false;
  const { capabilities, refresh } = useDeviceCapabilities({ connectHeartRate });

  const readiness = useMemo(() => {
    if (!workout) {
      return { status: 'checking' as const, issues: [], canStart: false };
    }
    return evaluateWorkoutReadiness({ workout, settings, capabilities });
  }, [workout, settings, capabilities]);

  return { readiness, capabilities, refresh };
}
