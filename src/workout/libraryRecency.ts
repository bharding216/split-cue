/**
 * Recency helpers for the My Workouts list.
 *
 * A reusable workout's place in the list is the most recent of:
 *   - when the configuration was created
 *   - when the workout was last actually started
 *
 * Pinning, previewing, editing, or scheduling must not change last-used.
 */

import type { CompletedWorkout, WorkoutDefinition } from './workoutTypes';

export type LibraryFilter = 'all' | 'pinned';

/** Last time this configuration was started, preferring the stored timestamp. */
export function resolveLastUsedAt(
  workout: WorkoutDefinition,
  historyLastUsed?: number,
): number | undefined {
  const stored = workout.lastUsedAt;
  if (stored && historyLastUsed) return Math.max(stored, historyLastUsed);
  return stored ?? historyLastUsed;
}

/**
 * Sort key: newest of created and last started.
 * Falls back to createdAt so never-run workouts still order by creation.
 */
export function workoutRecencyAt(
  workout: WorkoutDefinition,
  historyLastUsed?: number,
): number {
  const lastUsed = resolveLastUsedAt(workout, historyLastUsed);
  return Math.max(workout.createdAt, lastUsed ?? 0);
}

/** Map library workout ids to the latest matching history completion. */
export function lastUsedFromHistory(
  history: CompletedWorkout[],
  libraryIds: Iterable<string>,
): Map<string, number> {
  const ids = libraryIds instanceof Set ? libraryIds : new Set(libraryIds);
  const lastUsed = new Map<string, number>();

  for (const run of history) {
    const candidates = [run.templateId, run.workoutId].filter(
      (id): id is string => !!id && ids.has(id),
    );
    for (const id of candidates) {
      const previous = lastUsed.get(id) ?? 0;
      if (run.completedAt > previous) lastUsed.set(id, run.completedAt);
    }
  }

  return lastUsed;
}

export function applyResolvedLastUsed(
  workouts: WorkoutDefinition[],
  history: CompletedWorkout[],
): WorkoutDefinition[] {
  const historyLastUsed = lastUsedFromHistory(
    history,
    workouts.map((workout) => workout.id),
  );
  return workouts.map((workout) => {
    const lastUsedAt = resolveLastUsedAt(workout, historyLastUsed.get(workout.id));
    return lastUsedAt === workout.lastUsedAt ? workout : { ...workout, lastUsedAt };
  });
}

export function filterLibraryWorkouts(
  workouts: WorkoutDefinition[],
  filter: LibraryFilter,
): WorkoutDefinition[] {
  if (filter === 'pinned') return workouts.filter((workout) => workout.isFavorite);
  return workouts;
}

export function sortWorkoutsByRecency(
  workouts: WorkoutDefinition[],
  historyLastUsed?: Map<string, number>,
): WorkoutDefinition[] {
  return [...workouts].sort((a, b) => {
    const recency =
      workoutRecencyAt(b, historyLastUsed?.get(b.id)) -
      workoutRecencyAt(a, historyLastUsed?.get(a.id));
    if (recency !== 0) return recency;
    return b.createdAt - a.createdAt;
  });
}

function startOfDay(epoch: number): number {
  return new Date(epoch).setHours(0, 0, 0, 0);
}

/** Relative phrase used after "Last used" or "Created". */
export function formatRelativeLibraryDate(epoch: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(epoch)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return '1 week ago';
  if (weeks < 5) return `${weeks} weeks ago`;
  return new Date(epoch).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Recency line for a list row: last used when performed, otherwise created. */
export function formatLibraryRecencyLabel(
  workout: WorkoutDefinition,
  now = Date.now(),
): string {
  if (workout.lastUsedAt) {
    return `Last used ${formatRelativeLibraryDate(workout.lastUsedAt, now)}`;
  }
  return `Created ${formatRelativeLibraryDate(workout.createdAt, now)}`;
}
