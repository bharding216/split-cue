import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout, IntervalSplit } from './workoutTypes';
import {
  asRunningStatsWorkout,
  runningDistanceMeters,
  runningDurationMs,
} from './runningMetrics';

function split(partial: Partial<IntervalSplit> & Pick<IntervalSplit, 'label'>): IntervalSplit {
  return {
    type: 'hard',
    plannedDurationSec: 0,
    actualDurationMs: 0,
    distanceMeters: null,
    avgPaceMinPerMile: null,
    avgPaceMinPerKm: null,
    targetPace: undefined,
    effort: undefined,
    ...partial,
  };
}

test('traditional running workouts keep existing distance totals', () => {
  const workout: CompletedWorkout = {
    id: 'r',
    workoutId: 'w',
    workoutName: 'Easy',
    completedAt: 1,
    totalDurationMs: 30 * 60_000,
    totalDistanceMeters: 5000,
  };
  assert.equal(runningDistanceMeters(workout), 5000);
  assert.equal(asRunningStatsWorkout(workout)?.totalDistanceMeters, 5000);
});

test('run/walk workouts stay running and keep combined totals', () => {
  const workout: CompletedWorkout = {
    id: 'rw',
    workoutId: 'w',
    workoutName: 'Run walk',
    completedAt: 1,
    totalDurationMs: 40 * 60_000,
    totalDistanceMeters: 6000,
    splits: [
      split({ label: 'Run', segmentType: 'run', activityType: 'running', actualDurationMs: 30 * 60_000, distanceMeters: 5000 }),
      split({ label: 'Walk', segmentType: 'walk', activityType: 'walking', actualDurationMs: 10 * 60_000, distanceMeters: 1000 }),
    ],
  };
  assert.equal(asRunningStatsWorkout(workout)?.totalDistanceMeters, 6000);
});

test('strength and cycling contribute nothing to running stats', () => {
  const strength: CompletedWorkout = {
    id: 's',
    workoutId: 'w',
    workoutName: 'Strength',
    completedAt: 1,
    totalDurationMs: 20 * 60_000,
    activityType: 'strength',
  };
  const bike: CompletedWorkout = {
    id: 'b',
    workoutId: 'w',
    workoutName: 'Ride',
    completedAt: 1,
    totalDurationMs: 30 * 60_000,
    activityType: 'indoor_cycling',
  };
  assert.equal(asRunningStatsWorkout(strength), null);
  assert.equal(asRunningStatsWorkout(bike), null);
  assert.equal(runningDistanceMeters(strength), 0);
});

test('mixed workouts contribute only eligible running distance and duration', () => {
  const workout: CompletedWorkout = {
    id: 'brick',
    workoutId: 'w',
    workoutName: 'Brick',
    completedAt: 1,
    totalDurationMs: 62 * 60_000,
    totalDistanceMeters: 2816,
    activityType: 'multisport',
    runningDistanceMeters: 2816,
    splits: [
      split({ label: 'Bike', segmentType: 'bike', activityType: 'indoor_cycling', actualDurationMs: 45 * 60_000 }),
      split({ label: 'Transition', segmentType: 'transition', purpose: 'transition', actualDurationMs: 2 * 60_000 }),
      split({ label: 'Run', segmentType: 'run', activityType: 'running', actualDurationMs: 15 * 60_000, distanceMeters: 2816 }),
    ],
  };
  assert.equal(runningDistanceMeters(workout), 2816);
  assert.equal(runningDurationMs(workout), 15 * 60_000);
  const statsWorkout = asRunningStatsWorkout(workout);
  assert.equal(statsWorkout?.totalDurationMs, 15 * 60_000);
  assert.equal(statsWorkout?.totalDistanceMeters, 2816);
});

test('early finish during bike does not create running stats', () => {
  const workout: CompletedWorkout = {
    id: 'early',
    workoutId: 'w',
    workoutName: 'Brick',
    completedAt: 1,
    totalDurationMs: 20 * 60_000,
    activityType: 'indoor_cycling',
    splits: [
      split({ label: 'Bike', segmentType: 'bike', activityType: 'indoor_cycling', actualDurationMs: 20 * 60_000 }),
    ],
  };
  assert.equal(asRunningStatsWorkout(workout), null);
});
