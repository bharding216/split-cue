/**
 * Discard a workout from the post-workout summary.
 *
 * Persistence still happens when the workout ends, so crash recovery stays
 * intact. Discard waits for that write, then reuses the shared completed-
 * workout deletion service. If the write never landed, the save is blocked
 * so recovery, retries, and cloud sync cannot restore it.
 */

import type { CompletedWorkout } from './workoutTypes';
import type { DeleteCompletedWorkoutResult } from './deleteCompletedWorkout';

export const DISCARD_WORKOUT_COPY = {
  action: 'Discard workout',
  title: 'Discard this workout?',
  message:
    "This workout will be removed from your history and statistics. This can't be undone.",
  exportedSuffix:
    ' If this workout was already sent to another app, you may need to remove it there separately.',
  keep: 'Keep Workout',
  confirm: 'Discard Workout',
  toast: 'Workout discarded',
  exportedToast:
    'Workout discarded. You may need to remove it from the other app separately.',
  errorTitle: "Couldn't discard this workout",
  errorMessage: 'Your workout is still here. Try again.',
  retry: 'Try again',
  cancel: 'Keep Workout',
} as const;

export const DISCARD_FROM_SUMMARY = 'post_workout_summary';

export function discardConfirmationMessage(alreadyExported: boolean): string {
  return alreadyExported
    ? `${DISCARD_WORKOUT_COPY.message}${DISCARD_WORKOUT_COPY.exportedSuffix}`
    : DISCARD_WORKOUT_COPY.message;
}

export function discardSuccessToast(alreadyExported: boolean): string {
  return alreadyExported ? DISCARD_WORKOUT_COPY.exportedToast : DISCARD_WORKOUT_COPY.toast;
}

/** Run tab after the workout stack is cleared. */
export function discardedWorkoutReturnHref(): string {
  return '/';
}

export function historyEntryWasExported(
  entry: Pick<CompletedWorkout, 'stravaActivityId'> | null | undefined,
): boolean {
  return entry?.stravaActivityId != null;
}

export interface WorkoutDiscardedAnalyticsInput {
  workoutSessionId?: string | null;
  workoutType?: string | null;
  activityType?: string | null;
  durationMs: number;
  workoutSource?: string | null;
  prescribedComplete: boolean;
  endedEarly: boolean;
  alreadyPersisted: boolean;
  alreadyExported: boolean;
}

export function buildWorkoutDiscardedProps(
  input: WorkoutDiscardedAnalyticsInput,
): Record<string, unknown> {
  return {
    workout_session_id: input.workoutSessionId ?? null,
    workout_type: input.workoutType ?? null,
    activity_type: input.activityType ?? null,
    total_duration_ms: input.durationMs,
    workout_source: input.workoutSource ?? null,
    prescribed_complete: input.prescribedComplete,
    ended_early: input.endedEarly,
    already_persisted: input.alreadyPersisted,
    already_exported: input.alreadyExported,
    discarded: true,
    retained: false,
    discard_from: DISCARD_FROM_SUMMARY,
  };
}

export interface DiscardFinishedWorkoutDeps {
  waitForHistorySave: () => Promise<boolean>;
  loadHistoryEntry: (id: string) => Promise<CompletedWorkout | null>;
  preventSave: (id: string) => void;
  waitForPendingExport: (id: string) => Promise<boolean>;
  deleteCompletedWorkout: (id: string) => Promise<DeleteCompletedWorkoutResult>;
  dismissCompletionNotification: (id: string) => Promise<void>;
}

export type DiscardFinishedWorkoutResult =
  | { ok: true; alreadyPersisted: boolean; alreadyExported: boolean }
  | { ok: false; error: unknown };

const inFlight = new Set<string>();

export async function discardFinishedWorkout(
  entryId: string | null,
  deps: DiscardFinishedWorkoutDeps,
): Promise<DiscardFinishedWorkoutResult> {
  if (!entryId) {
    return { ok: true, alreadyPersisted: false, alreadyExported: false };
  }
  if (inFlight.has(entryId)) {
    return { ok: false, error: new Error('discard_in_progress') };
  }

  inFlight.add(entryId);
  try {
    const saveSucceeded = await deps.waitForHistorySave();
    const saved = await deps.loadHistoryEntry(entryId);
    const alreadyPersisted = !!saved;
    const alreadyExported =
      historyEntryWasExported(saved) || (await deps.waitForPendingExport(entryId));

    if (!saveSucceeded || !alreadyPersisted) {
      deps.preventSave(entryId);
    }

    const deleted = await deps.deleteCompletedWorkout(entryId);
    if (!deleted.ok) {
      return {
        ok: false,
        error: 'duplicate' in deleted && deleted.duplicate
          ? new Error('discard_in_progress')
          : deleted.error,
      };
    }

    await deps.dismissCompletionNotification(entryId).catch(() => {});
    return { ok: true, alreadyPersisted, alreadyExported };
  } catch (error) {
    return { ok: false, error };
  } finally {
    inFlight.delete(entryId);
  }
}

export function resetDiscardFinishedWorkoutLocks(): void {
  inFlight.clear();
}

export async function applyDiscardConfirmation(
  choice: 'keep' | 'discard',
  entryId: string | null,
  deps: DiscardFinishedWorkoutDeps,
): Promise<DiscardFinishedWorkoutResult | { cancelled: true }> {
  if (choice === 'keep') return { cancelled: true };
  return discardFinishedWorkout(entryId, deps);
}
