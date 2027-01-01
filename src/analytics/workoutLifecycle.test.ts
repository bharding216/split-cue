import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIFECYCLE_EVENTS,
  TEST_SESSION_MAX_MS,
  beginRestartSession,
  classifySessionEnd,
  createOnceFlag,
  createPreparationId,
  createWorkoutSessionId,
  isExecutionStartEvent,
  isPreExecutionEvent,
  isTerminalLifecycleEvent,
  matchStartToTerminal,
  resolveExecutionSessionId,
  resolvePreparationId,
  runQualifies,
  sessionIdAfterFreeRunContinuation,
} from './workoutLifecycle';
import { countdownTickAt, createStartGate } from '../workout/workoutCountdown';

const MIN = 60_000;

describe('previewing without starting', () => {
  it('uses a distinct preview event that is not an execution start', () => {
    assert.equal(LIFECYCLE_EVENTS.previewed, 'workout_previewed');
    assert.equal(isExecutionStartEvent(LIFECYCLE_EVENTS.previewed), false);
    assert.equal(isPreExecutionEvent(LIFECYCLE_EVENTS.previewed), true);
  });

  it('keeps pre-workout viewing distinct from starting', () => {
    assert.equal(isExecutionStartEvent(LIFECYCLE_EVENTS.preWorkoutViewed), false);
    assert.equal(isPreExecutionEvent(LIFECYCLE_EVENTS.preWorkoutViewed), true);
  });

  it('associates a preparation id without implying execution started', () => {
    const preparationId = createPreparationId();
    const reused = resolvePreparationId(preparationId);
    assert.equal(reused, preparationId);
    assert.equal(isExecutionStartEvent(LIFECYCLE_EVENTS.preWorkoutViewed), false);
  });
});

describe('cancelling a countdown', () => {
  it('does not treat a cancelled countdown as a workout start', () => {
    assert.equal(isExecutionStartEvent(LIFECYCLE_EVENTS.countdownCancelled), false);
    assert.equal(isPreExecutionEvent(LIFECYCLE_EVENTS.countdownCancelled), true);
    assert.equal(isTerminalLifecycleEvent(LIFECYCLE_EVENTS.countdownCancelled), false);
  });

  it('lets the athlete start again after cancelling', () => {
    const gate = createStartGate();
    assert.equal(gate.tryAcquire(), true);
    gate.release();
    assert.equal(gate.tryAcquire(), true);
    assert.notEqual(countdownTickAt(0), 'done');
  });
});

describe('normal workout completion', () => {
  it('classifies a finished prescribed workout as completed and qualifying', () => {
    const result = classifySessionEnd({
      endMethod: 'timer',
      elapsedMs: 30 * MIN,
      plannedMs: 30 * MIN,
      structuredComplete: true,
    });
    assert.equal(result.outcome, 'completed');
    assert.equal(result.qualifies, true);
    assert.equal(result.prescribedComplete, true);
    assert.equal(result.partial, false);
    assert.equal(result.eventName, 'workout_completed');
    assert.equal(result.completionPct, 100);
  });
});

describe('very short test workouts', () => {
  it('does not qualify a session under the exploratory threshold', () => {
    const result = classifySessionEnd({
      endMethod: 'stop',
      elapsedMs: 19_000,
      plannedMs: 30 * MIN,
      structuredComplete: false,
    });
    assert.equal(result.qualifies, false);
    assert.equal(result.outcome, 'test_session');
    assert.equal(result.eventName, 'workout_abandoned');
    assert.equal(result.prescribedComplete, false);
  });

  it('does not qualify a skip-through completion shorter than the test window', () => {
    const result = classifySessionEnd({
      endMethod: 'skip',
      elapsedMs: 25_000,
      plannedMs: 30 * MIN,
      structuredComplete: true,
    });
    assert.equal(result.qualifies, false);
    assert.equal(result.outcome, 'test_session');
    assert.ok(25_000 < TEST_SESSION_MAX_MS);
  });

  it('still qualifies a short prescribed workout that was actually finished', () => {
    const result = classifySessionEnd({
      endMethod: 'timer',
      elapsedMs: 4 * MIN,
      plannedMs: 4 * MIN,
      structuredComplete: true,
    });
    assert.equal(result.qualifies, true);
    assert.equal(result.outcome, 'completed');
  });
});

describe('meaningful but partially completed workouts', () => {
  it('qualifies 20 minutes of a longer plan even below 50% completion', () => {
    const elapsedMs = 20 * MIN;
    const plannedMs = 45 * MIN;
    assert.equal(Math.round((elapsedMs / plannedMs) * 100), 44);
    assert.equal(runQualifies(elapsedMs, plannedMs), true);

    const result = classifySessionEnd({
      endMethod: 'stop',
      elapsedMs,
      plannedMs,
      structuredComplete: false,
    });
    assert.equal(result.qualifies, true);
    assert.equal(result.outcome, 'early_finish');
    assert.equal(result.prescribedComplete, false);
    assert.equal(result.partial, true);
    assert.equal(result.eventName, 'workout_completed');
    assert.ok((result.completionPct ?? 0) < 50);
  });

  it('does not treat a completion event alone as meaningful exercise', () => {
    const result = classifySessionEnd({
      endMethod: 'skip',
      elapsedMs: 40_000,
      plannedMs: 40 * MIN,
      structuredComplete: true,
    });
    assert.equal(result.qualifies, false);
  });

  it('qualifies a distance workout that covered half the planned distance', () => {
    assert.equal(
      runQualifies(8 * MIN, 40 * MIN, {
        distanceMeters: 5000,
        plannedDistanceMeters: 10000,
      }),
      true,
    );
  });
});

describe('restarting a workout', () => {
  it('allocates a new session id and records the previous one', () => {
    const first = createWorkoutSessionId();
    const restarted = beginRestartSession(first);
    assert.notEqual(restarted.workoutSessionId, first);
    assert.equal(restarted.previousWorkoutSessionId, first);
    assert.equal(isExecutionStartEvent(LIFECYCLE_EVENTS.restarted), false);
  });

  it('keeps restart distinct from resume', () => {
    assert.equal(LIFECYCLE_EVENTS.restarted, 'workout_restarted');
    assert.notEqual(LIFECYCLE_EVENTS.restarted, LIFECYCLE_EVENTS.resumedAfterClose);
    assert.equal(isPreExecutionEvent(LIFECYCLE_EVENTS.resumedAfterClose), true);
    assert.equal(isExecutionStartEvent(LIFECYCLE_EVENTS.resumedAfterClose), false);
  });
});

describe('app termination and session recovery', () => {
  it('reuses the persisted execution-session id after recovery', () => {
    const original = createWorkoutSessionId();
    assert.equal(resolveExecutionSessionId(original), original);
  });

  it('creates an id for historical snapshots that never stored one', () => {
    const recovered = resolveExecutionSessionId(undefined);
    assert.ok(recovered.length > 0);
  });

  it('does not count resume-after-close as a new start', () => {
    assert.equal(isExecutionStartEvent('workout_resumed_after_close'), false);
    assert.equal(isExecutionStartEvent('workout_resume_accepted'), false);
  });

  it('classifies a declined recovery as an interrupted terminal event', () => {
    const result = classifySessionEnd({
      endMethod: 'stop',
      elapsedMs: 20 * MIN,
      plannedMs: 45 * MIN,
      structuredComplete: false,
      interrupted: true,
    });
    assert.equal(result.outcome, 'interrupted');
    assert.equal(result.qualifies, true);
    assert.equal(isTerminalLifecycleEvent(result.eventName), true);
  });
});

describe('continuing as a free run', () => {
  it('keeps the same execution-session id through continuation', () => {
    const sessionId = createWorkoutSessionId();
    assert.equal(sessionIdAfterFreeRunContinuation(sessionId), sessionId);
  });

  it('treats a finish after free-run continuation as prescribed completion', () => {
    const result = classifySessionEnd({
      endMethod: 'stop',
      elapsedMs: 35 * MIN,
      plannedMs: 30 * MIN,
      structuredComplete: true,
    });
    assert.equal(result.outcome, 'completed');
    assert.equal(result.prescribedComplete, true);
    assert.ok((result.completionPct ?? 0) > 100);
  });
});

describe('duplicate analytics callback prevention', () => {
  it('fires a start or terminal callback only once', () => {
    const start = createOnceFlag();
    assert.equal(start.tryFire(), true);
    assert.equal(start.tryFire(), false);
    assert.equal(start.tryFire(), false);

    const terminal = createOnceFlag();
    assert.equal(terminal.tryFire(), true);
    assert.equal(terminal.fired, true);
    assert.equal(terminal.tryFire(), false);
  });

  it('can reset the start guard for a genuine new attempt', () => {
    const start = createOnceFlag();
    assert.equal(start.tryFire(), true);
    start.reset();
    assert.equal(start.tryFire(), true);
  });
});

describe('multiple executions of the same saved workout', () => {
  it('gives each execution its own session id while keeping the workout id', () => {
    const workoutId = 'saved-workout-1';
    const first = {
      workout_id: workoutId,
      workout_session_id: createWorkoutSessionId(),
    };
    const second = {
      workout_id: workoutId,
      workout_session_id: createWorkoutSessionId(),
    };
    assert.equal(first.workout_id, second.workout_id);
    assert.notEqual(first.workout_session_id, second.workout_session_id);
  });
});

describe('matching starts to terminal events', () => {
  it('matches new events by session id', () => {
    assert.equal(
      matchStartToTerminal({
        startSessionId: 'sess-a',
        terminalSessionId: 'sess-a',
        startWorkoutId: 'w1',
        terminalWorkoutId: 'w1',
        startUserId: 'u1',
        terminalUserId: 'u1',
        startAt: 100,
        terminalAt: 200,
      }),
      true,
    );
  });

  it('does not match a later execution of the same workout by session id', () => {
    assert.equal(
      matchStartToTerminal({
        startSessionId: 'sess-a',
        terminalSessionId: 'sess-b',
        startWorkoutId: 'w1',
        terminalWorkoutId: 'w1',
        startUserId: 'u1',
        terminalUserId: 'u1',
        startAt: 100,
        terminalAt: 400,
      }),
      false,
    );
  });

  it('falls back to workout and user for historical events without a session id', () => {
    assert.equal(
      matchStartToTerminal({
        startWorkoutId: 'w1',
        terminalWorkoutId: 'w1',
        startUserId: 'u1',
        terminalUserId: 'u1',
        startAt: 100,
        terminalAt: 250,
        nextStartAt: 300,
      }),
      true,
    );
  });
});

describe('discarding a finished workout', () => {
  it('keeps the original in-run discard event name for summary discards', () => {
    const result = classifySessionEnd({
      endMethod: 'discard',
      elapsedMs: 45_000,
      plannedMs: 30 * MIN,
      structuredComplete: false,
    });
    assert.equal(result.outcome, 'discarded');
    assert.equal(result.eventName, 'workout_discarded');
    assert.equal(result.qualifies, false);
  });
});

describe('indoor cycling and free runs', () => {
  it('qualifies a 20-minute indoor ride stopped halfway through a long plan', () => {
    const result = classifySessionEnd({
      endMethod: 'stop',
      elapsedMs: 20 * MIN,
      plannedMs: 50 * MIN,
      structuredComplete: false,
    });
    assert.equal(result.qualifies, true);
    assert.equal(result.partial, true);
  });

  it('qualifies an open-ended free run after the existing 10-minute rule', () => {
    assert.equal(runQualifies(10 * MIN, 0), true);
    assert.equal(runQualifies(9 * MIN, 0), false);
  });
});
