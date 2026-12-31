/**
 * Pure workout-lifecycle analytics helpers.
 *
 * Session identifiers, qualification, and outcome classification live here
 * so they can be unit-tested without React Native, and so start / end /
 * recovery paths share one implementation.
 *
 * `workout_started` is reserved for the moment execution actually begins.
 * Preview, pre-workout, countdown, resume, and restart use distinct events.
 */

import { generateId } from '../workout/workoutTypes';

/** A stopped run counts as done once this share of its planned time is covered. */
export const QUALIFYING_PLANNED_FRACTION = 0.5;
/** A stopped run with no planned time counts as done after this long. */
export const QUALIFYING_OPEN_RUN_MS = 10 * 60 * 1000;
/** Elapsed time below which a non-qualifying session is classified as exploratory. */
export const TEST_SESSION_MAX_MS = 90_000;

/** How a workout session ended, from the athlete's perspective. */
export type WorkoutOutcome =
  | 'completed'
  | 'early_finish'
  | 'discarded'
  | 'interrupted'
  | 'test_session';

/** What triggered the end of the workout engine. */
export type EndMethod = 'timer' | 'distance' | 'stop' | 'skip' | 'discard';

export const LIFECYCLE_EVENTS = {
  previewed: 'workout_previewed',
  preWorkoutViewed: 'pre_workout_viewed',
  countdownStarted: 'countdown_started',
  countdownCancelled: 'countdown_cancelled',
  startRequested: 'workout_start_requested',
  executionStarted: 'workout_started',
  resumedAfterClose: 'workout_resumed_after_close',
  restarted: 'workout_restarted',
  completed: 'workout_completed',
  abandoned: 'workout_abandoned',
  discarded: 'workout_discarded',
  sessionOrphaned: 'workout_session_orphaned',
  resumeAccepted: 'workout_resume_accepted',
  resumeDeclined: 'workout_resume_declined',
} as const;

const TERMINAL_EVENT_NAMES = new Set<string>([
  LIFECYCLE_EVENTS.completed,
  LIFECYCLE_EVENTS.abandoned,
  LIFECYCLE_EVENTS.discarded,
]);

/** Generate a unique workout session ID that ties start → end events together. */
export function createWorkoutSessionId(): string {
  return generateId();
}

/** Generate a preparation ID for preview / pre-workout exploration. */
export function createPreparationId(): string {
  return generateId();
}

/**
 * Reuse a persisted execution-session ID when recovering a workout.
 * Historical snapshots without an ID get a new one so later events can
 * still be grouped; they will not match the original start by ID.
 */
export function resolveExecutionSessionId(persisted?: string | null): string {
  return persisted && persisted.length > 0 ? persisted : createWorkoutSessionId();
}

/** Keep a preparation ID across pre-workout screens, or create one. */
export function resolvePreparationId(existing?: string | null): string {
  return existing && existing.length > 0 ? existing : createPreparationId();
}

/** New execution attempt after a restart, optionally linked to the prior session. */
export function beginRestartSession(previousSessionId?: string | null): {
  workoutSessionId: string;
  previousWorkoutSessionId: string | null;
} {
  return {
    workoutSessionId: createWorkoutSessionId(),
    previousWorkoutSessionId: previousSessionId && previousSessionId.length > 0 ? previousSessionId : null,
  };
}

/** Free-run continuation is the same exercise session, so the ID stays put. */
export function sessionIdAfterFreeRunContinuation(sessionId: string): string {
  return sessionId;
}

export function isExecutionStartEvent(eventName: string): boolean {
  return eventName === LIFECYCLE_EVENTS.executionStarted;
}

export function isTerminalLifecycleEvent(eventName: string): boolean {
  return TERMINAL_EVENT_NAMES.has(eventName);
}

/** Preview, countdown, and resume must never be treated as an execution start. */
export function isPreExecutionEvent(eventName: string): boolean {
  return (
    eventName === LIFECYCLE_EVENTS.previewed ||
    eventName === LIFECYCLE_EVENTS.preWorkoutViewed ||
    eventName === LIFECYCLE_EVENTS.countdownStarted ||
    eventName === LIFECYCLE_EVENTS.countdownCancelled ||
    eventName === LIFECYCLE_EVENTS.startRequested ||
    eventName === LIFECYCLE_EVENTS.resumedAfterClose ||
    eventName === LIFECYCLE_EVENTS.resumeAccepted
  );
}

/** Once-only guard for start, terminal, and view analytics callbacks. */
export function createOnceFlag() {
  let fired = false;
  return {
    tryFire(): boolean {
      if (fired) return false;
      fired = true;
      return true;
    },
    reset(): void {
      fired = false;
    },
    get fired(): boolean {
      return fired;
    },
  };
}

export interface QualificationInput {
  elapsedMs: number;
  plannedMs: number;
  distanceMeters?: number;
  plannedDistanceMeters?: number | null;
}

/**
 * Whether a session counts as meaningful exercise.
 *
 * Existing product rules:
 * - ≥ 50% of planned time, or
 * - ≥ 10 minutes for open-ended sessions (and, since 1.14, as an absolute
 *   floor so a long partial session still counts), or
 * - ≥ 50% of planned distance when a distance target exists.
 *
 * A short prescribed workout can qualify by finishing its plan even when
 * it lasts well under 10 minutes. A completion event alone does not qualify.
 */
export function runQualifies(
  elapsedMs: number,
  plannedMs: number,
  extra?: Pick<QualificationInput, 'distanceMeters' | 'plannedDistanceMeters'>,
): boolean {
  if (elapsedMs >= QUALIFYING_OPEN_RUN_MS) return true;
  const plannedDistance = extra?.plannedDistanceMeters;
  const distance = extra?.distanceMeters;
  if (
    plannedDistance &&
    plannedDistance > 0 &&
    distance != null &&
    distance >= plannedDistance * QUALIFYING_PLANNED_FRACTION
  ) {
    return true;
  }
  if (plannedMs > 0) return elapsedMs >= plannedMs * QUALIFYING_PLANNED_FRACTION;
  return false;
}

/**
 * Classify how a workout session ended.
 *
 * The returned outcome, together with the separate `qualifies` boolean,
 * determines the analytics event name:
 *
 *   qualifies=true  → `workout_completed`
 *   qualifies=false → `workout_abandoned`
 *   discarded       → `workout_discarded`
 */
export function resolveWorkoutOutcome(opts: {
  endMethod: EndMethod;
  elapsedMs: number;
  plannedMs: number;
  structuredComplete: boolean;
  interrupted?: boolean;
  distanceMeters?: number;
  plannedDistanceMeters?: number | null;
}): WorkoutOutcome {
  const { endMethod, elapsedMs, plannedMs, structuredComplete, interrupted } = opts;
  const qualifies = runQualifies(elapsedMs, plannedMs, opts);

  if (endMethod === 'discard') return 'discarded';

  if (structuredComplete) {
    if (!qualifies && elapsedMs < TEST_SESSION_MAX_MS) {
      return 'test_session';
    }
    return interrupted ? 'interrupted' : 'completed';
  }

  if (elapsedMs < TEST_SESSION_MAX_MS && !qualifies) {
    return 'test_session';
  }
  return interrupted ? 'interrupted' : 'early_finish';
}

/** Map an outcome to the backward-compatible analytics event name. */
export function outcomeEventName(outcome: WorkoutOutcome, qualifies: boolean): string {
  if (outcome === 'discarded') return LIFECYCLE_EVENTS.discarded;
  return qualifies ? LIFECYCLE_EVENTS.completed : LIFECYCLE_EVENTS.abandoned;
}

export interface ClassifiedSessionEnd {
  outcome: WorkoutOutcome;
  qualifies: boolean;
  completionPct: number | null;
  eventName: string;
  prescribedComplete: boolean;
  partial: boolean;
}

/** Classify an ended session into the three analytics dimensions. */
export function classifySessionEnd(opts: {
  endMethod: EndMethod;
  elapsedMs: number;
  plannedMs: number;
  structuredComplete: boolean;
  interrupted?: boolean;
  distanceMeters?: number;
  plannedDistanceMeters?: number | null;
}): ClassifiedSessionEnd {
  const outcome = resolveWorkoutOutcome(opts);
  const qualifies = outcome === 'discarded' ? false : runQualifies(opts.elapsedMs, opts.plannedMs, opts);
  const completionPct =
    opts.plannedMs > 0 ? Math.round((opts.elapsedMs / opts.plannedMs) * 100) : null;
  const prescribedComplete = outcome === 'completed';
  return {
    outcome,
    qualifies,
    completionPct,
    eventName: outcomeEventName(outcome, qualifies),
    prescribedComplete,
    partial: qualifies && !prescribedComplete && outcome !== 'discarded',
  };
}

/**
 * Historical starts without `workout_session_id` can still be paired with a
 * later terminal event for the same device and workout. New events should
 * match on the session ID.
 */
export function matchStartToTerminal(opts: {
  startSessionId?: string | null;
  terminalSessionId?: string | null;
  startWorkoutId?: string | null;
  terminalWorkoutId?: string | null;
  startUserId?: string | null;
  terminalUserId?: string | null;
  startAt: number;
  terminalAt: number;
  nextStartAt?: number | null;
}): boolean {
  if (opts.terminalAt < opts.startAt) return false;
  if (opts.nextStartAt != null && opts.terminalAt >= opts.nextStartAt) return false;
  if (opts.startSessionId && opts.terminalSessionId) {
    return opts.startSessionId === opts.terminalSessionId;
  }
  return (
    !!opts.startWorkoutId &&
    opts.startWorkoutId === opts.terminalWorkoutId &&
    !!opts.startUserId &&
    opts.startUserId === opts.terminalUserId
  );
}
