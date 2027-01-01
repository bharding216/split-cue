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

// ── Running streak excludes cycling ──────────────────────────────────

test('four consecutive weeks of cycling alone does NOT earn a running streak', () => {
  const history = [0, 1, 2, 3].map((w) =>
    bikeRide(`b${w}`, START + w * 7 * DAY),
  );
  const stats = computeStats(history);
  assert.ok(
    !stats.awards.some((a) => a.id === 'streak_4wk'),
    '4-week running streak should not be awarded for cycling-only weeks',
  );
});

test('mixed cycling and running: streak requires running in every week', () => {
  // Weeks: run, bike, run, run — gap in running week 2
  const history = [
    run('r0', START),
    bikeRide('b1', START + 1 * 7 * DAY),
    run('r2', START + 2 * 7 * DAY),
    run('r3', START + 3 * 7 * DAY),
  ];
  const stats = computeStats(history);
  assert.ok(
    !stats.awards.some((a) => a.id === 'streak_4wk'),
    'running streak requires a run in each consecutive week',
  );
});

test('workout count awards include cycling workouts', () => {
  // 3 runs + 2 bikes = 5 total → should earn count_5
  const history = [
    run('r0', START),
    run('r1', START + DAY),
    run('r2', START + 2 * DAY),
    bikeRide('b0', START + 3 * DAY),
    bikeRide('b1', START + 4 * DAY),
  ];
  const stats = computeStats(history);
  assert.ok(
    stats.awards.some((a) => a.id === 'count_5'),
    'workout count milestones should include all activity types',
  );
});

// ── Distance milestones exclude cycling ──────────────────────────────

test('cycling distance does not count toward distance milestones', () => {
  // 10 mile cycling + 1 mile running = should NOT earn 10mi award
  const history = [
    bikeRide('b0', START, { totalDistanceMeters: 10 * MILE }),
    run('r0', START + DAY, { totalDistanceMeters: 1 * MILE }),
  ];
  const stats = computeStats(history);
  assert.ok(
    !stats.awards.some((a) => a.id === 'dist_10mi'),
    'cycling distance should not count toward running distance milestones',
  );
});

// ── Run count in computeStats ────────────────────────────────────────

test('totalWorkouts counts all activities but records are running-only', () => {
  const history = [
    run('r0', START, { totalDistanceMeters: 5 * MILE }),
    bikeRide('b0', START + DAY),
  ];
  const stats = computeStats(history);
  assert.equal(stats.totalWorkouts, 2, 'totalWorkouts includes all activity types');
  // No pace records should come from cycling
  for (const r of stats.records) {
    assert.notEqual(r.workoutId, 'bike1', `record ${r.category} should not be from cycling`);
  }
});

// ── Production repeat pattern ────────────────────────────────────────

test('production repeat pattern preserves activityType through spread', () => {
  // This matches the exact code in recent-runs.tsx: { ...run.configuration!, id, updatedAt }
  const configuration = {
    id: 'orig',
    name: '30 min ride',
    blocks: [],
    activityType: 'indoor_cycling' as const,
    createdAt: 1000,
    updatedAt: 1000,
  };
  const repeated = { ...configuration, id: 'new-id', updatedAt: Date.now() };
  assert.equal(repeated.activityType, 'indoor_cycling');
  assert.notEqual(repeated.id, configuration.id, 'repeated gets new ID');
});

// ── IndoorBikeConfig serialization ───────────────────────────────────

test('IndoorBikeConfig with custom values round-trips through JSON', () => {
  const config = {
    duration: 'custom' as const,
    customMinutes: 35,
    targetHeartRate: 145,
    customHeartRate: 145,
  };
  const parsed = JSON.parse(JSON.stringify(config));
  assert.equal(parsed.duration, 'custom');
  assert.equal(parsed.customMinutes, 35);
  assert.equal(parsed.targetHeartRate, 145);
  assert.equal(parsed.customHeartRate, 145);
});

test('split running legs do not create a continuous fastest-mile record', () => {
  const half = MILE / 2;
  const mixed: CompletedWorkout = {
    id: 'mix-mile',
    workoutId: 'hybrid',
    workoutName: 'Hybrid',
    completedAt: START,
    totalDurationMs: 20 * 60_000,
    activityType: 'multisport',
    runningDistanceMeters: MILE,
    splits: [
      { label: 'Run', type: 'hard', segmentType: 'run', activityType: 'running', plannedDurationSec: 0, actualDurationMs: 240_000, distanceMeters: half, avgPaceMinPerMile: 8, avgPaceMinPerKm: null, targetPace: undefined, effort: undefined },
      { label: 'Strength', type: 'hard', segmentType: 'strength', activityType: 'strength', plannedDurationSec: 0, actualDurationMs: 600_000, distanceMeters: null, avgPaceMinPerMile: null, avgPaceMinPerKm: null, targetPace: undefined, effort: undefined },
      { label: 'Run', type: 'hard', segmentType: 'run', activityType: 'running', plannedDurationSec: 0, actualDurationMs: 240_000, distanceMeters: half, avgPaceMinPerMile: 8, avgPaceMinPerKm: null, targetPace: undefined, effort: undefined },
    ],
    route: [
      { lat: 40, lng: -74, alt: null, ts: START, dist: 0, activityType: 'running', leg: 0 },
      { lat: 40.01, lng: -74, alt: null, ts: START + 240_000, dist: half, activityType: 'running', leg: 0 },
      { lat: 40.01, lng: -74, alt: null, ts: START + 840_000, dist: half, activityType: 'running', leg: 1 },
      { lat: 40.02, lng: -74, alt: null, ts: START + 1_080_000, dist: MILE, activityType: 'running', leg: 1 },
    ],
  };
  const stats = computeStats([mixed]);
  assert.equal(stats.totalDistanceMeters, MILE);
  assert.ok(!stats.records.some((record) => record.category === 'fastest_mile'));
  assert.ok(!stats.awards.some((award) => award.id === 'pace_sub12'));
});

test('strength and indoor cycling do not earn running distance awards', () => {
  const history: CompletedWorkout[] = [
    {
      id: 's',
      workoutId: 's',
      workoutName: 'Strength',
      completedAt: START,
      totalDurationMs: 40 * 60_000,
      activityType: 'strength',
    },
    {
      id: 'b',
      workoutId: 'b',
      workoutName: 'Ride',
      completedAt: START + DAY,
      totalDurationMs: 40 * 60_000,
      totalDistanceMeters: 20 * MILE,
      activityType: 'indoor_cycling',
    },
  ];
  const stats = computeStats(history);
  assert.equal(stats.totalDistanceMeters, 0);
  assert.ok(!stats.awards.some((award) => award.id.startsWith('dist_')));
  assert.ok(!stats.records.some((record) => record.category === 'longest_run'));
});

test('IndoorBikeConfig audioSettings are preserved through JSON', () => {
  const config = {
    duration: 'open' as const,
    audioSettings: {
      audioCueMode: 'voice' as const,
      timeCalloutEnabled: true,
      timeCalloutStep: 300,
    },
  };
  const parsed = JSON.parse(JSON.stringify(config));
  assert.equal(parsed.audioSettings.audioCueMode, 'voice');
  assert.equal(parsed.audioSettings.timeCalloutEnabled, true);
  assert.equal(parsed.audioSettings.timeCalloutStep, 300);
});
