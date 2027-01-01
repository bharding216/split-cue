/**
 * Pure helpers for persisting a configured workout.
 *
 * Session actions never overwrite an existing reusable workout. Permanent
 * edits go through the explicit editor and keep the original identity.
 */

import {
  WorkoutDefinition,
  generateId,
  withResolvedCategory,
} from './workoutTypes';
import { classifyWorkout } from './segmentActivity';
import { sanitizeWorkoutDefinition } from './segmentConfig';
import {
  findReusableWorkout,
  isValidReusableWorkout,
  workoutConfigurationKey,
  workoutConfigurationsEqual,
} from './workoutConfiguration';

export interface PersistConfigureInput {
  workout: WorkoutDefinition;
  /** Library id of the workout the user opened, when one exists. */
  templateId?: string;
  /** When true, mark the persisted session workout as pinned. */
  pin?: boolean;
}

export interface PersistConfigureResult {
  workout: WorkoutDefinition;
  created: boolean;
  updated: boolean;
  reused: boolean;
}

export {
  findReusableWorkout as findMatchingWorkout,
  workoutConfigurationKey,
  workoutConfigurationsEqual,
  workoutExecutionKey,
  hasMeaningfulConfigurationChange,
  isValidReusableWorkout,
} from './workoutConfiguration';

function pinExisting(
  existing: WorkoutDefinition,
  pin: boolean,
  now: number,
): WorkoutDefinition {
  if (!pin) return existing;
  return {
    ...existing,
    isFavorite: true,
    pinnedAt: now,
    updatedAt: now,
  };
}

function createLibraryWorkout(
  workout: WorkoutDefinition,
  pin: boolean,
  now: number,
): WorkoutDefinition {
  const sanitized = sanitizeWorkoutDefinition(workout);
  const classification = classifyWorkout(sanitized);
  return {
    ...withResolvedCategory(sanitized),
    activityType: classification === 'running' ? undefined : classification,
    id: generateId(),
    createdAt: now,
    updatedAt: now,
    isFavorite: pin ? true : undefined,
    pinnedAt: pin ? now : undefined,
    lastUsedAt: undefined,
  };
}

function reuseOrCreate(
  library: WorkoutDefinition[],
  candidate: WorkoutDefinition,
  pin: boolean,
  now: number,
  templateId?: string,
): { library: WorkoutDefinition[]; result: PersistConfigureResult } {
  const match = findReusableWorkout(library, candidate, templateId);
  if (match) {
    if (!pin || match.isFavorite) {
      return {
        library,
        result: { workout: match, created: false, updated: false, reused: true },
      };
    }
    const saved = pinExisting(match, true, now);
    return {
      library: library.map((workout) => (workout.id === match.id ? saved : workout)),
      result: { workout: saved, created: false, updated: true, reused: true },
    };
  }

  const saved = createLibraryWorkout(candidate, pin, now);
  return {
    library: [saved, ...library],
    result: { workout: saved, created: true, updated: false, reused: false },
  };
}

/**
 * Persist a session configuration without overwriting the original reusable workout.
 */
export function resolveConfigurePersistence(
  library: WorkoutDefinition[],
  input: PersistConfigureInput,
  now = Date.now(),
): { library: WorkoutDefinition[]; result: PersistConfigureResult } {
  const pin = !!input.pin;
  const candidate = withResolvedCategory({
    ...input.workout,
    name: input.workout.name.trim(),
  });

  if (!isValidReusableWorkout(candidate)) {
    throw new Error('Workout configuration is incomplete');
  }

  const template = input.templateId
    ? library.find((workout) => workout.id === input.templateId)
    : undefined;

  if (template && workoutConfigurationsEqual(template, candidate)) {
    if (!pin || template.isFavorite) {
      return {
        library,
        result: { workout: template, created: false, updated: false, reused: true },
      };
    }
    const saved = pinExisting(template, true, now);
    return {
      library: library.map((workout) => (workout.id === template.id ? saved : workout)),
      result: { workout: saved, created: false, updated: true, reused: true },
    };
  }

  return reuseOrCreate(library, candidate, pin, now, input.templateId);
}

export interface ConfigurePinState {
  pinned: boolean;
  workoutId: string | null;
}

/**
 * Pinned state for the configure action button.
 *
 * A pinned source workout stays Unpin even after temporary session edits,
 * so Unpin can clear the original reusable workout without persisting the draft.
 */
export function resolveConfigurePinState(
  library: WorkoutDefinition[],
  current: WorkoutDefinition,
  templateId?: string,
): ConfigurePinState {
  const template = templateId
    ? library.find((workout) => workout.id === templateId)
    : undefined;
  if (template?.isFavorite) {
    return { pinned: true, workoutId: template.id };
  }

  const match = findReusableWorkout(library, current, templateId);
  if (match?.isFavorite) {
    return { pinned: true, workoutId: match.id };
  }

  return { pinned: false, workoutId: null };
}

/** Remove pinned status without deleting the workout. */
export function resolveUnpinWorkout(
  library: WorkoutDefinition[],
  workoutId: string,
  now = Date.now(),
): { library: WorkoutDefinition[]; workout: WorkoutDefinition | null; changed: boolean } {
  const existing = library.find((workout) => workout.id === workoutId);
  if (!existing) return { library, workout: null, changed: false };
  if (!existing.isFavorite) return { library, workout: existing, changed: false };
  const saved = {
    ...existing,
    isFavorite: false,
    pinnedAt: undefined,
    updatedAt: now,
  };
  return {
    library: library.map((workout) => (workout.id === workoutId ? saved : workout)),
    workout: saved,
    changed: true,
  };
}
