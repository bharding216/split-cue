/** Whether a completed workout write should land in history. */
export function shouldPersistCompletedWorkout(
  opts: { prevented?: boolean; deleted?: boolean; alreadySaved?: boolean },
): boolean {
  if (opts.prevented || opts.deleted || opts.alreadySaved) return false;
  return true;
}
