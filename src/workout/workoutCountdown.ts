/**
 * Pre-workout countdown timing.
 *
 * Ticks are derived from elapsed wall-clock time so the countdown stays
 * accurate even if an animation frame is dropped.
 */

export const COUNTDOWN_STEP_MS = 1000;
export const COUNTDOWN_SECONDS = 3;
export const COUNTDOWN_TOTAL_MS = COUNTDOWN_SECONDS * COUNTDOWN_STEP_MS;
export const GO_HOLD_MS = 450;

export type CountdownTick = 3 | 2 | 1 | 'go' | 'done';

/** Tick showing at `elapsedMs` after the countdown began. */
export function countdownTickAt(elapsedMs: number): CountdownTick {
  if (elapsedMs < COUNTDOWN_STEP_MS) return 3;
  if (elapsedMs < COUNTDOWN_STEP_MS * 2) return 2;
  if (elapsedMs < COUNTDOWN_TOTAL_MS) return 1;
  if (elapsedMs < COUNTDOWN_TOTAL_MS + GO_HOLD_MS) return 'go';
  return 'done';
}

/** Workout start timestamp is the moment the countdown completes. */
export function workoutStartTimestamp(countdownCompletedAt: number): number {
  return countdownCompletedAt;
}

/** Prevents repeated Start presses from launching more than one countdown. */
export function createStartGate() {
  let locked = false;
  return {
    tryAcquire(): boolean {
      if (locked) return false;
      locked = true;
      return true;
    },
    release(): void {
      locked = false;
    },
    get locked(): boolean {
      return locked;
    },
  };
}
