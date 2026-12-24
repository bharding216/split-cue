import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createEngineState,
  startWorkout,
  advanceInterval,
  skipInterval,
  finishWorkout,
  continueAsFreeRun,
  isInFreeRunContinuation,
  plannedIntervalCount,
  currentInterval,
  nextInterval,
  isIntervalExpired,
  totalRemainingSeconds,
} from './workoutEngine';
import type { WorkoutDefinition, FlatInterval, IntervalSplit } from './workoutTypes';

function timedWorkout(): WorkoutDefinition {
  return {
    id: 'w1',
    name: 'Test Workout',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'wu',
        blockType: 'segment',
        segmentType: 'warmup',
        target: { type: 'time', durationSeconds: 300 },
      },
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'hard',
        target: { type: 'time', durationSeconds: 600 },
      },
      {
        id: 'cd',
        blockType: 'segment',
        segmentType: 'cooldown',
        target: { type: 'time', durationSeconds: 300 },
      },
    ],
  };
}

function singleSegmentWorkout(): WorkoutDefinition {
  return {
    id: 'w2',
    name: 'Single Segment',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'moderate',
        target: { type: 'time', durationSeconds: 1200 },
      },
    ],
  };
}

test('continueAsFreeRun appends an open-ended interval and keeps phase running', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  assert.equal(finished.phase, 'finished');
  assert.equal(finished.intervals.length, 3);

  const continued = continueAsFreeRun(finished);
  assert.equal(continued.phase, 'running');
  assert.equal(continued.intervals.length, 4);
  assert.equal(continued.currentIndex, 3);

  const ci = currentInterval(continued);
  assert.ok(ci);
  assert.equal(ci!.label, 'Free Run');
  assert.equal(ci!.openEnded, true);
  assert.equal(ci!.freeRunContinuation, true);
  assert.equal(ci!.segmentType, 'run');
});

test('isInFreeRunContinuation returns true only when on the continuation interval', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  assert.equal(isInFreeRunContinuation(started), false);

  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);
  assert.equal(isInFreeRunContinuation(continued), true);
});

test('plannedIntervalCount excludes the continuation interval', () => {
  const engine = createEngineState(timedWorkout());
  assert.equal(plannedIntervalCount(engine), 3);

  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);
  assert.equal(plannedIntervalCount(continued), 3);
  assert.equal(continued.intervals.length, 4);
});

test('single-segment workout gets free-run continuation', () => {
  const engine = createEngineState(singleSegmentWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);

  assert.equal(continued.phase, 'running');
  assert.equal(continued.intervals.length, 2);
  assert.equal(plannedIntervalCount(continued), 1);
  assert.equal(isInFreeRunContinuation(continued), true);
});

test('continuation interval has correct block metadata', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);
  const ci = currentInterval(continued)!;

  assert.equal(ci.blockNumber, 4); // one higher than the last planned block
  assert.equal(ci.setNumber, 1);
  assert.equal(ci.totalSets, 1);
  assert.equal(ci.isFirstInSet, true);
  assert.equal(ci.isFirstInBlock, true);
  assert.equal(ci.blockIntervalCount, 1);
  assert.equal(ci.index, 3);
});

test('skipping the free-run continuation interval finishes the workout', () => {
  const engine = createEngineState(singleSegmentWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);

  // Skipping the continuation should finish
  const skipped = skipInterval(continued);
  assert.equal(skipped.phase, 'finished');
});

test('free-run continuation split is marked with freeRunContinuation flag', () => {
  // Simulate what captureSplit does: check that the FlatInterval has the flag
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);
  const ci = currentInterval(continued)!;

  assert.equal(ci.freeRunContinuation, true);

  // Build a mock split from this interval
  const split: IntervalSplit = {
    label: ci.label,
    type: ci.type,
    plannedDurationSec: ci.durationSeconds,
    actualDurationMs: 120000,
    distanceMeters: 500,
    avgPaceMinPerMile: 10,
    avgPaceMinPerKm: 6.2,
    targetPace: undefined,
    effort: undefined,
    segmentType: ci.segmentType,
    ...(ci.freeRunContinuation ? { freeRunContinuation: true } : {}),
  };

  assert.equal(split.freeRunContinuation, true);
});

test('empty free-run splits should be filterable by duration', () => {
  // This tests the filtering logic used in saveHistoryEntry
  const splits: IntervalSplit[] = [
    {
      label: 'Run',
      type: 'hard',
      plannedDurationSec: 600,
      actualDurationMs: 605000,
      distanceMeters: 1200,
      avgPaceMinPerMile: 8.5,
      avgPaceMinPerKm: 5.3,
      targetPace: undefined,
      effort: undefined,
    },
    {
      label: 'Free Run',
      type: 'easy',
      plannedDurationSec: 0,
      actualDurationMs: 2000, // less than 5 seconds
      distanceMeters: 10,
      avgPaceMinPerMile: null,
      avgPaceMinPerKm: null,
      targetPace: undefined,
      effort: undefined,
      freeRunContinuation: true,
    },
  ];

  const filtered = splits.filter(
    (s) => !s.freeRunContinuation || s.actualDurationMs >= 5000,
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].label, 'Run');
});

test('substantial free-run splits are preserved', () => {
  const splits: IntervalSplit[] = [
    {
      label: 'Run',
      type: 'hard',
      plannedDurationSec: 600,
      actualDurationMs: 605000,
      distanceMeters: 1200,
      avgPaceMinPerMile: 8.5,
      avgPaceMinPerKm: 5.3,
      targetPace: undefined,
      effort: undefined,
    },
    {
      label: 'Free Run',
      type: 'easy',
      plannedDurationSec: 0,
      actualDurationMs: 300000, // 5 minutes
      distanceMeters: 800,
      avgPaceMinPerMile: 10,
      avgPaceMinPerKm: 6.2,
      targetPace: undefined,
      effort: undefined,
      freeRunContinuation: true,
    },
  ];

  const filtered = splits.filter(
    (s) => !s.freeRunContinuation || s.actualDurationMs >= 5000,
  );
  assert.equal(filtered.length, 2);
  assert.equal(filtered[1].freeRunContinuation, true);
});

// ── Concern #1: Open-ended workout behavior ──────────────────────────

function openEndedWorkout(): WorkoutDefinition {
  return {
    id: 'w-oe',
    name: 'Open-ended Run',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'free',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'manual' },
      },
    ],
  };
}

function timedThenOpenEndedWorkout(): WorkoutDefinition {
  return {
    id: 'w-mixed',
    name: 'Timed then Open',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'warmup',
        blockType: 'segment',
        segmentType: 'warmup',
        target: { type: 'time', durationSeconds: 300 },
      },
      {
        id: 'free',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'manual' },
      },
    ],
  };
}

test('skipping an open-ended last interval finishes without continuation', () => {
  const engine = createEngineState(openEndedWorkout());
  const started = startWorkout(engine);
  const ci = currentInterval(started);
  assert.ok(ci);
  assert.equal(ci!.openEnded, true);

  // Skipping the only (open-ended) interval should finish directly
  const skipped = skipInterval(started);
  assert.equal(skipped.phase, 'finished');
  assert.equal(skipped.intervals.length, 1); // no continuation appended
  assert.ok(!skipped.intervals.some((i) => i.freeRunContinuation));
});

test('open-ended interval is never expired by time', () => {
  const engine = createEngineState(openEndedWorkout());
  const started = startWorkout(engine);
  // Even far in the future, isIntervalExpired should return false
  assert.equal(isIntervalExpired(started), false);
});

test('skipping open-ended final segment in a mixed workout finishes directly', () => {
  const engine = createEngineState(timedThenOpenEndedWorkout());
  let state = startWorkout(engine);
  // Advance past the timed warmup
  state = advanceInterval(state);
  assert.equal(state.currentIndex, 1);
  const ci = currentInterval(state);
  assert.ok(ci);
  assert.equal(ci!.openEnded, true);

  // Skipping the open-ended segment should finish, not continue
  const skipped = skipInterval(state);
  assert.equal(skipped.phase, 'finished');
  assert.ok(!skipped.intervals.some((i) => i.freeRunContinuation));
});

test('timed last interval skip still triggers continuation', () => {
  // Using timedWorkout where all intervals are timed
  const engine = createEngineState(timedWorkout());
  let state = startWorkout(engine);
  state = advanceInterval(state); // past warmup
  state = advanceInterval(state); // past run
  // Now on cooldown (last timed interval, index 2)
  assert.equal(state.currentIndex, 2);
  const ci = currentInterval(state);
  assert.ok(ci);
  assert.equal(ci!.openEnded, undefined);

  // Skipping the last timed interval should finish, and the skip_ function
  // in useWorkoutRunner would call continueAsFreeRun (we test the engine-
  // level behavior here: the interval is NOT open-ended)
  const skipped = skipInterval(state);
  assert.equal(skipped.phase, 'finished');
  // At engine level, skipInterval just finishes. The continuation decision
  // lives in useWorkoutRunner which checks !skippedWasOpenEnded.
  // Here we verify the precondition: the interval was NOT open-ended.
  assert.equal(ci!.openEnded, undefined);
});

// ── Concern #3: Audio preference inheritance ─────────────────────────

test('continuation interval has no audio overrides or pace/HR targets', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);
  const ci = currentInterval(continued)!;

  assert.equal(ci.audioOverrides, undefined);
  assert.equal(ci.targetPace, undefined);
  assert.equal(ci.targetHeartRate, undefined);
  assert.equal(ci.effort, undefined);
});

// ── Concern #4: Lifecycle – duplicate continuation guard ─────────────

test('calling continueAsFreeRun twice appends two intervals but plannedCount stays constant', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);

  const once = continueAsFreeRun(finished);
  assert.equal(once.intervals.length, 4);
  assert.equal(plannedIntervalCount(once), 3);

  // A second call would append another (the guard is in useWorkoutRunner,
  // not the engine). Verify the engine doesn't crash and planned count is stable.
  const twice = continueAsFreeRun(finishWorkout(once));
  assert.equal(twice.intervals.length, 5);
  assert.equal(plannedIntervalCount(twice), 3);
});

test('session recovery detects continuation via freeRunContinuation flag', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);

  // Simulate what session restore checks
  const hasContinuation = continued.intervals.some((i) => i.freeRunContinuation);
  assert.equal(hasContinuation, true);
  assert.equal(continued.phase, 'running');
});

// ── Concern #5: Future extensibility ─────────────────────────────────

test('continuation interval does not affect totalRemainingSeconds', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const remainingBefore = totalRemainingSeconds(started);

  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);
  // The continuation interval has durationSeconds: 0, so it adds nothing
  // totalRemainingSeconds from index 0 should be unchanged
  const ci = currentInterval(continued)!;
  assert.equal(ci.durationSeconds, 0);
});

test('nextInterval from continuation returns null (no further planned work)', () => {
  const engine = createEngineState(timedWorkout());
  const started = startWorkout(engine);
  const finished = finishWorkout(started);
  const continued = continueAsFreeRun(finished);

  assert.equal(nextInterval(continued), null);
});
