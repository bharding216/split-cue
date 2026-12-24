import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout, IntervalSplit } from '../workout/workoutTypes';
import { computeStats, detectNewAwards, detectNewRecords } from './personalRecords';

const MILE = 1609.344;
const DAY = 86_400_000;
// A Wednesday at local noon, so week math isn't near a boundary.
const START = new Date(2026, 0, 7, 12).getTime();

function rep(paceMin: number): IntervalSplit {
  return {
    label: 'Rep',
    type: 'hard',
    segmentType: 'run',
    plannedDurationSec: 0,
    actualDurationMs: paceMin * 60_000 * 0.25,
    distanceMeters: MILE / 4,
    avgPaceMinPerMile: paceMin,
    avgPaceMinPerKm: null,
    targetPace: undefined,
    effort: undefined,
  };
}

function run(id: string, completedAt: number, extra: Partial<CompletedWorkout> = {}): CompletedWorkout {
  return {
    id,
    workoutId: 'w1',
    workoutName: 'Session',
    completedAt,
    totalDurationMs: 30 * 60_000,
    totalDistanceMeters: 3 * MILE,
    ...extra,
  };
}

const ids = (list: { id: string }[]) => list.map((a) => a.id);

test('20 workouts earns the silver count award', () => {
  const history = Array.from({ length: 20 }, (_, i) => run(`r${i}`, START + i * DAY));
  assert.ok(ids(detectNewAwards(history, 'r19')).includes('count_20'));
  assert.ok(!ids(detectNewAwards(history.slice(0, 19), 'r18')).includes('count_20'));
});

test('first interval workout needs two work reps', () => {
  const single = [run('a', START, { splits: [rep(7)] })];
  assert.ok(!ids(computeStats(single).awards).includes('first_interval'));
  const history = [...single, run('b', START + DAY, { splits: [rep(7), rep(7)] })];
  assert.deepEqual(ids(detectNewAwards(history, 'b')), ['first_interval']);
});

test('four consecutive weeks earns the streak on the fourth week', () => {
  const history = [0, 1, 2, 3].map((w) => run(`r${w}`, START + w * 7 * DAY));
  assert.ok(ids(detectNewAwards(history, 'r3')).includes('streak_4wk'));
  assert.ok(!ids(computeStats(history.slice(0, 3)).awards).includes('streak_4wk'));
});

test('a gap week resets the streak', () => {
  const history = [0, 1, 3, 4].map((w) => run(`r${w}`, START + w * 7 * DAY));
  assert.ok(!ids(computeStats(history).awards).includes('streak_4wk'));
});

test('two runs in one week count as one week', () => {
  const history = [0, 1, 1.2, 2].map((w, i) => run(`r${i}`, START + w * 7 * DAY));
  assert.ok(!ids(computeStats(history).awards).includes('streak_4wk'));
});

test('a steadier interval session sets the consistency record', () => {
  const ragged = run('a', START, { splits: [rep(6.5), rep(7.5), rep(7)] });
  const steady = run('b', START + DAY, { splits: [rep(7), rep(7), rep(7.02)] });
  const records = detectNewRecords([ragged, steady], 'b');
  const record = records.find((r) => r.category === 'most_consistent_intervals');
  assert.ok(record);
  assert.equal(record.unit, '/100');
  assert.ok(record.value > 90);
});

test('a less consistent session does not set the consistency record', () => {
  const steady = run('a', START, { splits: [rep(7), rep(7), rep(7)] });
  const ragged = run('b', START + DAY, { splits: [rep(6.5), rep(7.5), rep(7)] });
  assert.ok(!detectNewRecords([steady, ragged], 'b').some((r) => r.category === 'most_consistent_intervals'));
});

test('biggest improvement compares with the previous run of the same workout', () => {
  const first = run('a', START, { totalDurationMs: 27 * 60_000 }); // 9:00/mi
  const second = run('b', START + DAY, { totalDurationMs: 26 * 60_000 }); // 8:40/mi
  const records = detectNewRecords([first, second], 'b');
  const record = records.find((r) => r.category === 'biggest_improvement');
  assert.ok(record);
  assert.equal(record.displayValue, '0:20');
  assert.equal(record.unit, '/mi faster');
});

test('improvement ignores runs of different workouts', () => {
  const first = run('a', START, { totalDurationMs: 27 * 60_000 });
  const other = run('b', START + DAY, { workoutId: 'w2', totalDurationMs: 24 * 60_000 });
  assert.ok(!computeStats([first, other]).records.some((r) => r.category === 'biggest_improvement'));
});

// ── Cycling exclusion from running metrics ───────────────────────────

function bikeRide(id: string, completedAt: number, extra: Partial<CompletedWorkout> = {}): CompletedWorkout {
  return {
    id,
    workoutId: 'bike1',
    workoutName: 'Indoor Bike',
    completedAt,
    totalDurationMs: 30 * 60_000,
    activityType: 'indoor_cycling',
    ...extra,
  };
}

test('cycling workouts do not inflate total running distance', () => {
  const history = [
    run('r1', START, { totalDistanceMeters: 5000 }),
    bikeRide('b1', START + DAY, { totalDistanceMeters: 10000 }),
  ];
  const stats = computeStats(history);
  assert.equal(stats.totalDistanceMeters, 5000, 'only running distance should be counted');
});

test('cycling workouts contribute to total duration', () => {
  const history = [
    run('r1', START, { totalDurationMs: 20 * 60_000 }),
    bikeRide('b1', START + DAY, { totalDurationMs: 30 * 60_000 }),
  ];
  const stats = computeStats(history);
  assert.equal(stats.totalDurationMs, 50 * 60_000, 'duration should include all activities');
});

test('cycling workouts contribute to total workout count', () => {
  const history = [run('r1', START), bikeRide('b1', START + DAY)];
  const stats = computeStats(history);
  assert.equal(stats.totalWorkouts, 2);
});

test('cycling workouts do not appear in pace records', () => {
  const history = [
    bikeRide('b1', START, { totalDistanceMeters: 5 * MILE, totalDurationMs: 20 * 60_000 }),
  ];
  const stats = computeStats(history);
  assert.ok(!stats.records.some((r) => r.category === 'best_avg_pace'));
});

test('cycling workouts do not appear in longest run record', () => {
  const history = [
    run('r1', START, { totalDistanceMeters: 3 * MILE }),
    bikeRide('b1', START + DAY, { totalDistanceMeters: 50 * MILE }),
  ];
  const stats = computeStats(history);
  const longest = stats.records.find((r) => r.category === 'longest_run');
  assert.ok(longest);
  assert.equal(longest.workoutId, 'w1', 'longest run should be from the running workout');
});

test('workouts without activityType default to running in stats', () => {
  const history = [run('r1', START)];
  // run() helper doesn't set activityType, so it's undefined → defaults to running
  const stats = computeStats(history);
  assert.ok(stats.totalDistanceMeters > 0, 'undefined activityType should be counted as running');
});
