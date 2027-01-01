import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout, IntervalSplit } from './workoutTypes';
import {
  asRunningStatsWorkout,
  continuousRunningLegs,
  longestContinuousRunningMeters,
  runningDistanceMeters,
  runningDurationMs,
} from './runningMetrics';
import type { RoutePoint } from './workoutTypes';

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

function routePoint(dist: number, ts: number, activityType?: RoutePoint['activityType'], leg = 0): RoutePoint {
  return { lat: 40, lng: -74, alt: null, ts, dist, activityType, leg };
}

test('mixed running legs add to cumulative mileage but not a continuous mile', () => {
  const half = 804.672;
  const workout: CompletedWorkout = {
    id: 'hybrid',
    workoutId: 'w',
    workoutName: 'Hybrid',
    completedAt: 1,
    totalDurationMs: 20 * 60_000,
    activityType: 'multisport',
    runningDistanceMeters: half * 2,
    splits: [
      split({ label: 'Run', segmentType: 'run', activityType: 'running', actualDurationMs: 5 * 60_000, distanceMeters: half }),
      split({ label: 'Strength', segmentType: 'strength', activityType: 'strength', actualDurationMs: 10 * 60_000 }),
      split({ label: 'Run', segmentType: 'run', activityType: 'running', actualDurationMs: 5 * 60_000, distanceMeters: half }),
    ],
    route: [
      routePoint(0, 0, 'running', 0),
      routePoint(half, 300_000, 'running', 0),
      routePoint(half, 900_000, 'running', 1),
      routePoint(half * 2, 1_200_000, 'running', 1),
    ],
  };
  assert.equal(runningDistanceMeters(workout), half * 2);
  assert.equal(continuousRunningLegs(workout).length, 2);
  assert.ok(longestContinuousRunningMeters(workout) < 1609);
  assert.equal(asRunningStatsWorkout(workout)?.totalDistanceMeters, half * 2);
});

test('walking distance is not embedded in mixed running route legs', () => {
  const workout: CompletedWorkout = {
    id: 'mix',
    workoutId: 'w',
    workoutName: 'Mix',
    completedAt: 1,
    totalDurationMs: 30 * 60_000,
    activityType: 'multisport',
    runningDistanceMeters: 1609.344,
    splits: [
      split({ label: 'Run', activityType: 'running', distanceMeters: 1207, actualDurationMs: 8 * 60_000 }),
      split({ label: 'Walk', segmentType: 'walk', activityType: 'walking', distanceMeters: 805, actualDurationMs: 8 * 60_000 }),
      split({ label: 'Strength', segmentType: 'strength', activityType: 'strength', actualDurationMs: 5 * 60_000 }),
      split({ label: 'Run', activityType: 'running', distanceMeters: 402, actualDurationMs: 3 * 60_000 }),
    ],
    route: [
      routePoint(0, 0, 'running'),
      routePoint(1207, 480_000, 'running'),
      routePoint(2012, 960_000, 'walking'),
      routePoint(2012, 1_260_000, 'running', 1),
      routePoint(2414, 1_440_000, 'running', 1),
    ],
  };
  const legs = continuousRunningLegs(workout);
  assert.equal(legs.length, 2);
  assert.equal(Math.round(legs[0][legs[0].length - 1].dist), 1207);
  assert.equal(Math.round(legs[1][legs[1].length - 1].dist), 402);
  assert.ok(legs.every((leg) => leg.every((point) => !point.activityType || point.activityType === 'running')));
});
