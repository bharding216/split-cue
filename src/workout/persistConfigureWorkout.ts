/**
 * Persist a configured workout when the user commits a meaningful configuration.
 *
 * Browsing or dismissing an unchanged preset does not write to the library.
 * Session changes never overwrite an existing reusable workout.
 */

import { loadWorkouts, saveWorkouts } from './workoutStorage';
import {
  resolveConfigurePersistence,
  resolveUnpinWorkout,
  type PersistConfigureInput,
  type PersistConfigureResult,
} from './configurePersistence';
import type { WorkoutDefinition } from './workoutTypes';

export type { PersistConfigureInput, PersistConfigureResult };
export {
  findMatchingWorkout,
  resolveConfigurePersistence,
  resolveConfigurePinState,
  resolveUnpinWorkout,
  workoutConfigurationKey,
  workoutConfigurationsEqual,
  workoutExecutionKey,
  hasMeaningfulConfigurationChange,
  isValidReusableWorkout,
} from './configurePersistence';
export type { ConfigurePinState } from './configurePersistence';

let persistLock: Promise<void> = Promise.resolve();

function withPersistLock<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = persistLock;
  persistLock = next;
  return prev.then(fn).finally(() => release!());
}

export async function persistConfigureWorkout(
  input: PersistConfigureInput,
): Promise<PersistConfigureResult> {
  return withPersistLock(async () => {
    const library = await loadWorkouts();
    const { library: nextLibrary, result } = resolveConfigurePersistence(library, input);
    if (result.created || result.updated) {
      await saveWorkouts(nextLibrary);
    }
    return result;
  });
}

export async function unpinConfigureWorkout(
  workoutId: string,
): Promise<{ workout: WorkoutDefinition; changed: boolean } | null> {
  return withPersistLock(async () => {
    const library = await loadWorkouts();
    const { library: nextLibrary, workout, changed } = resolveUnpinWorkout(library, workoutId);
    if (!workout) return null;
    if (changed) {
      await saveWorkouts(nextLibrary);
    }
    return { workout, changed };
  });
}
