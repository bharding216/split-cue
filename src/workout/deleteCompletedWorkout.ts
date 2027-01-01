/**
 * Delete one completed workout instance by its history ID.
 *
 * Saved configurations, pins, templates, other completions, and future
 * scheduled workouts are left in place. Cloud tombstones keep a deleted
 * run from coming back after sync.
 */

import type { CompletedWorkout, WorkoutDefinition } from './workoutTypes';
import { getRecentWorkouts } from './recentWorkouts';

export const DELETE_WORKOUT_COPY = {
  title: 'Delete this workout?',
  message:
    "This workout will be permanently removed from your history and statistics. This can't be undone.",
  cancel: 'Cancel',
  confirm: 'Delete Workout',
  success: 'Workout deleted',
  errorTitle: "Couldn't delete this workout",
  errorMessage: 'Try again in a moment.',
  retry: 'Try again',
  missing: 'This workout is no longer in your history.',
  deleting: 'Deleting workout…',
} as const;

export type DeleteCompletedWorkoutResult =
  | { ok: true; history: CompletedWorkout[]; alreadyDeleted: boolean }
  | { ok: false; duplicate: true }
  | { ok: false; duplicate?: false; error: unknown };

export interface DeleteCompletedWorkoutDeps {
  deleteHistoryEntry: (
    id: string,
  ) => Promise<{ history: CompletedWorkout[]; existed: boolean }>;
  queueScheduleUnlink: (id: string) => Promise<void>;
  processPendingScheduleUnlinks: (userId: string | null | undefined) => Promise<void>;
  userId?: string | null;
}

const inFlight = new Set<string>();

export function removeHistoryEntry(
  history: CompletedWorkout[],
  id: string,
): CompletedWorkout[] {
  return history.filter((entry) => entry.id !== id);
}

export function preservedLibraryAfterDeletion(
  workouts: WorkoutDefinition[],
): WorkoutDefinition[] {
  return workouts;
}

export function recentCompletionsAfterDeletion(
  history: CompletedWorkout[],
  deletedId: string,
): CompletedWorkout[] {
  return getRecentWorkouts(removeHistoryEntry(history, deletedId));
}

export async function deleteCompletedWorkout(
  id: string,
  deps: DeleteCompletedWorkoutDeps,
): Promise<DeleteCompletedWorkoutResult> {
  if (inFlight.has(id)) {
    return { ok: false, duplicate: true };
  }

  inFlight.add(id);
  try {
    const { history, existed } = await deps.deleteHistoryEntry(id);
    await deps.queueScheduleUnlink(id);
    // Local deletion is the success condition. Reopening scheduled workouts
    // can finish in the background without holding the details screen.
    void deps.processPendingScheduleUnlinks(deps.userId).catch(() => {});
    return { ok: true, history, alreadyDeleted: !existed };
  } catch (error) {
    return { ok: false, error };
  } finally {
    inFlight.delete(id);
  }
}

export async function applyDeleteConfirmation(
  choice: 'cancel' | 'delete',
  id: string,
  deps: DeleteCompletedWorkoutDeps,
): Promise<DeleteCompletedWorkoutResult | { cancelled: true }> {
  if (choice === 'cancel') return { cancelled: true };
  return deleteCompletedWorkout(id, deps);
}

export function resetDeleteCompletedWorkoutLocks(): void {
  inFlight.clear();
}
