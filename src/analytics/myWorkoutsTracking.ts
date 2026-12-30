/**
 * Lightweight My Workouts analytics.
 *
 * Distinguishes browsing the library from actually starting a run.
 * Workout content and names are not collected.
 */

let openedAt = 0;
let selectedFromLibrary = false;

/** Call when the My Workouts list is focused. */
export function markMyWorkoutsOpened(): void {
  openedAt = Date.now();
}

/** Call when the user opens a reusable workout from My Workouts. */
export function markMyWorkoutsWorkoutSelected(): void {
  selectedFromLibrary = true;
  if (!openedAt) openedAt = Date.now();
}

/** Call when configure is abandoned without starting. */
export function clearMyWorkoutsSelection(): void {
  selectedFromLibrary = false;
}

/**
 * Attach to `workout_started` only after a real start that followed
 * a My Workouts selection.
 */
export function myWorkoutsStartProps(): Record<string, unknown> {
  if (!selectedFromLibrary || !openedAt) return {};
  const props = {
    from_my_workouts: true,
    time_since_my_workouts_ms: Date.now() - openedAt,
  };
  selectedFromLibrary = false;
  return props;
}
