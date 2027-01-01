import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIVE_K_METERS,
  firstRunWorkout,
  quickStartFactory,
  quickStartLabel,
} from './quickStartFactory';
import { DEFAULT_SETTINGS, estimatedPlannedSeconds, flattenWorkout, totalWorkoutSeconds } from './workoutTypes';
import { matchingPresetId, presetsForType } from './quickStartPresets';
import { WORKOUT_TYPE_OPTIONS } from './quickStartCatalog';
import { MORE_ACTIVITY_OPTIONS, templateAnalyticsProps } from './moreActivitiesCatalog';
import { classifyWorkout } from './segmentActivity';
import { workoutNeedsGps } from './workoutNeedsGps';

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

  it('keeps additional activities beneath the running workout types', () => {
    assert.deepEqual(
      MORE_ACTIVITY_OPTIONS.map((option) => option.type),
      ['indoor_bike', 'strength', 'circuit', 'brick'],
    );
    assert.equal(templateAnalyticsProps('timed').template_category, 'running');
    assert.equal(templateAnalyticsProps('circuit').template_category, 'more_activities');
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
    assert.equal(quickStartLabel('indoor_bike'), 'Indoor bike');
    assert.equal(quickStartLabel('strength'), 'Strength training');
    assert.equal(quickStartLabel('circuit'), 'Circuit training');
    assert.equal(quickStartLabel('brick'), 'Bike + run brick');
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
    assert.equal(matchingPresetId('indoor_bike', quickStartFactory('indoor_bike')), 'bike_open');
    assert.equal(matchingPresetId('strength', quickStartFactory('strength')), 'strength_open');
    assert.equal(matchingPresetId('circuit', quickStartFactory('circuit')), 'circuit_full');
    assert.equal(matchingPresetId('brick', quickStartFactory('brick')), 'brick_default');
  });

  it('builds indoor bike, strength, circuit, and brick templates', () => {
    const bike = quickStartFactory('indoor_bike');
    assert.equal(classifyWorkout(bike), 'indoor_cycling');
    assert.equal(flattenWorkout(bike)[0].openEnded, true);
    assert.equal(workoutNeedsGps(bike, DEFAULT_SETTINGS), false);

    const intervals = presetsForType('indoor_bike').find((preset) => preset.id === 'bike_intervals')!.build();
    assert.equal(totalWorkoutSeconds(intervals), 1800);
    assert.equal(classifyWorkout(intervals), 'indoor_cycling');
    assert.equal(workoutNeedsGps(intervals, DEFAULT_SETTINGS), false);

    const strength = quickStartFactory('strength');
    assert.equal(classifyWorkout(strength), 'strength');
    assert.equal(flattenWorkout(strength)[0].openEnded, true);
    assert.equal(workoutNeedsGps(strength, DEFAULT_SETTINGS), false);

    const circuit = quickStartFactory('circuit');
    const circuitIntervals = flattenWorkout(circuit);
    assert.equal(circuitIntervals.length, 24);
    assert.equal(circuitIntervals[0].customName, 'Push-ups');
    assert.equal(circuitIntervals[0].blockHasCustomNames, true);
    assert.equal(estimatedPlannedSeconds(circuitIntervals), 720);
    assert.equal(classifyWorkout(circuit), 'strength');

    const brick = quickStartFactory('brick');
    const brickIntervals = flattenWorkout(brick);
    assert.equal(classifyWorkout(brick), 'multisport');
    assert.equal(brickIntervals[0].activityType, 'indoor_cycling');
    assert.equal(brickIntervals[1].openEnded, true);
    assert.equal(brickIntervals[2].durationSeconds, 600);
    assert.equal(workoutNeedsGps(brick, DEFAULT_SETTINGS), true);
  });

  it('builds run / walk presets with running and walking labels', () => {
    const preset = presetsForType('run_walk').find((item) => item.id === 'run_walk_3_1')!;
    const intervals = flattenWorkout(preset.build());
    assert.equal(intervals.find((interval) => interval.segmentType === 'run' && interval.durationSeconds === 180)?.label, 'Run');
    assert.equal(intervals.find((interval) => interval.segmentType === 'walk' && interval.durationSeconds === 60)?.label, 'Walk');
  });
});
