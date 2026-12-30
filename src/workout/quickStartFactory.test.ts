import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIVE_K_METERS,
  firstRunWorkout,
  quickStartFactory,
  quickStartLabel,
} from './quickStartFactory';
import { flattenWorkout } from './workoutTypes';
import { matchingPresetId, presetsForType } from './quickStartPresets';
import { WORKOUT_TYPE_OPTIONS } from './quickStartCatalog';

function flattenBlocks(workout: ReturnType<typeof quickStartFactory>) {
  return flattenWorkout(workout);
}

describe('workout type catalog', () => {
  it('exposes the eight user-facing workout types in selection order', () => {
    assert.deepEqual(
      WORKOUT_TYPE_OPTIONS.map((option) => option.type),
      ['free_run', 'timed', 'distance', 'easy_run', 'tempo', 'intervals', 'run_walk', 'custom'],
    );
  });
});

describe('quickStartFactory', () => {
  it('builds a free run with no predetermined finish condition', () => {
    const workout = quickStartFactory('free_run');
    const intervals = flattenBlocks(workout);
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].openEnded, true);
    assert.equal(intervals[0].durationSeconds, 0);
    assert.equal(intervals[0].distanceMeters, undefined);
  });

  it('defaults timed run to 30 minutes', () => {
    const workout = quickStartFactory('timed');
    assert.equal(flattenBlocks(workout)[0].durationSeconds, 1800);
  });

  it('defaults distance run to 5 km in stored meters', () => {
    const workout = quickStartFactory('distance', { paceUnit: 'minPerMile' });
    assert.equal(workout.targetDistanceMeters, FIVE_K_METERS);
    assert.equal(flattenBlocks(workout)[0].distanceMeters, FIVE_K_METERS);
  });

  it('keeps the same 5 km distance default for kilometer units', () => {
    const workout = quickStartFactory('distance', { paceUnit: 'minPerKm' });
    assert.equal(workout.targetDistanceMeters, FIVE_K_METERS);
  });

  it('defaults run / walk to one minute of running and one minute of walking', () => {
    const workout = quickStartFactory('run_walk');
    const intervals = flattenBlocks(workout);
    const run = intervals.find((interval) => interval.segmentType === 'run');
    const walk = intervals.find((interval) => interval.label === 'Walk' && interval.segmentType === 'walk' && interval.durationSeconds === 60);
    assert.equal(run?.durationSeconds, 60);
    assert.ok(walk);
    assert.ok(intervals.some((interval) => interval.label === 'Walk'));
    assert.equal(intervals.some((interval) => interval.label === 'Easy' || interval.label === 'Recovery'), false);
  });

  it('uses sentence-case labels for every type', () => {
    assert.equal(quickStartLabel('free_run'), 'Free run');
    assert.equal(quickStartLabel('run_walk'), 'Run / walk');
    assert.equal(quickStartLabel('custom'), 'Custom');
  });

  it('shortens the first easy run for someone who has not finished a run yet', () => {
    const workout = firstRunWorkout();
    assert.equal(workout.name, 'Your First Run');
    assert.equal(flattenBlocks(workout)[0].durationSeconds, 1200);
  });
});

describe('quickStartPresets', () => {
  it('offers lightweight presets without requiring another navigation step', () => {
    assert.ok(presetsForType('timed').length >= 3);
    assert.ok(presetsForType('distance').some((preset) => preset.label === '5K'));
    assert.ok(presetsForType('run_walk').some((preset) => preset.label === '1:1'));
    assert.equal(presetsForType('free_run').length, 0);
    assert.equal(presetsForType('custom').length, 0);
  });

  it('matches the default timed, distance, easy, tempo, and 1:1 drafts', () => {
    assert.equal(matchingPresetId('timed', quickStartFactory('timed')), 'timed_30');
    assert.equal(matchingPresetId('distance', quickStartFactory('distance')), 'distance_5k');
    assert.equal(matchingPresetId('easy_run', quickStartFactory('easy_run')), 'easy_30');
    assert.equal(matchingPresetId('tempo', quickStartFactory('tempo')), 'tempo_20');
    assert.equal(matchingPresetId('run_walk', quickStartFactory('run_walk')), 'run_walk_1_1');
  });

  it('builds run / walk presets with running and walking labels', () => {
    const preset = presetsForType('run_walk').find((item) => item.id === 'run_walk_3_1')!;
    const intervals = flattenWorkout(preset.build());
    assert.equal(intervals.find((interval) => interval.segmentType === 'run' && interval.durationSeconds === 180)?.label, 'Run');
    assert.equal(intervals.find((interval) => interval.segmentType === 'walk' && interval.durationSeconds === 60)?.label, 'Walk');
  });
});
