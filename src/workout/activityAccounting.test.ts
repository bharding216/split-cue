import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IntervalSplit } from './workoutTypes';
import { activityBreakdown, activityDurationsFromSplits, distanceForActivity } from './activityAccounting';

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

test('chronological breakdown merges consecutive splits of the same activity', () => {
  const legs = activityBreakdown([
    split({ label: 'Bike', activityType: 'indoor_cycling', segmentType: 'bike', actualDurationMs: 10_000, avgHr: 120 }),
    split({ label: 'Bike 2', activityType: 'indoor_cycling', segmentType: 'bike', actualDurationMs: 10_000, avgHr: 140 }),
    split({ label: 'Transition', purpose: 'transition', segmentType: 'transition', actualDurationMs: 5_000 }),
    split({ label: 'Run', activityType: 'running', segmentType: 'run', actualDurationMs: 8_000, distanceMeters: 1000, avgHr: 160 }),
  ]);
  assert.equal(legs.length, 3);
  assert.equal(legs[0].activity, 'indoor_cycling');
  assert.equal(legs[0].durationMs, 20_000);
  assert.equal(legs[0].avgHr, 130);
  assert.equal(legs[1].activity, 'transition');
  assert.equal(legs[2].distanceMeters, 1000);
});

test('repeated hybrid splits keep running distance without strength distance', () => {
  const splits = [
    split({ label: 'Run', activityType: 'running', actualDurationMs: 240_000, distanceMeters: 804 }),
    split({ label: 'Strength', activityType: 'strength', actualDurationMs: 120_000, distanceMeters: 50 }),
    split({ label: 'Run', activityType: 'running', actualDurationMs: 240_000, distanceMeters: 804 }),
    split({ label: 'Strength', activityType: 'strength', actualDurationMs: 120_000 }),
    split({ label: 'Run', activityType: 'running', actualDurationMs: 240_000, distanceMeters: 804 }),
    split({ label: 'Strength', activityType: 'strength', actualDurationMs: 120_000 }),
  ];
  assert.equal(distanceForActivity(splits, 'running'), 2412);
  assert.equal(distanceForActivity(splits, 'strength'), 50);
  const durations = activityDurationsFromSplits(splits);
  assert.equal(durations.running, 720_000);
  assert.equal(durations.strength, 360_000);
});
