import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  flattenWorkout,
  isUntimedInterval,
  type WorkoutDefinition,
} from './workoutTypes';
import { createEngineState, startWorkout, skipInterval } from './workoutEngine';
import { workoutConfigurationsEqual } from './workoutConfiguration';
import { allowsActivityContinuation, classifyWorkout } from './segmentActivity';
import { workoutNeedsGps } from './workoutNeedsGps';
import { DEFAULT_SETTINGS } from './workoutTypes';

function thirty(activity: 'run' | 'bike' | 'strength'): WorkoutDefinition {
  return {
    id: activity,
    name: '30 min',
    createdAt: 1,
    updatedAt: 1,
    blocks: [{
      id: `${activity}-1`,
      blockType: 'segment',
      segmentType: activity,
      target: activity === 'strength' ? { type: 'time', durationSeconds: 1800 } : { type: 'time', durationSeconds: 1800 },
      ...(activity === 'run' ? {} : { activityType: activity === 'bike' ? 'indoor_cycling' as const : 'strength' as const }),
    }],
  };
}

test('open-ended strength intervals never auto-complete from a zero duration', () => {
  const workout: WorkoutDefinition = {
    id: 's',
    name: 'Strength',
    createdAt: 1,
    updatedAt: 1,
    blocks: [{
      id: 's1',
      blockType: 'segment',
      segmentType: 'strength',
      target: { type: 'manual' },
    }],
  };
  const [interval] = flattenWorkout(workout);
  assert.equal(interval.openEnded, true);
  assert.equal(isUntimedInterval(interval), true);
  let state = startWorkout(createEngineState(workout));
  assert.equal(state.phase, 'running');
  state = skipInterval(state);
  assert.equal(state.phase, 'finished');
});

test('open-ended segments work inside repeat groups', () => {
  const workout: WorkoutDefinition = {
    id: 'r',
    name: 'Repeats',
    createdAt: 1,
    updatedAt: 1,
    blocks: [{
      id: 'rg',
      blockType: 'repeat',
      repetitions: 3,
      blocks: [
        { id: 'st', blockType: 'segment', segmentType: 'strength', target: { type: 'time', durationSeconds: 45 } },
        { id: 'rest', blockType: 'segment', segmentType: 'rest', target: { type: 'time', durationSeconds: 15 } },
      ],
    }],
  };
  const flat = flattenWorkout(workout);
  assert.equal(flat.length, 6);
  assert.equal(classifyWorkout(workout), 'strength');
});

test('identical 30-minute run, bike, and strength workouts stay distinct', () => {
  assert.equal(workoutConfigurationsEqual(thirty('run'), thirty('bike')), false);
  assert.equal(workoutConfigurationsEqual(thirty('run'), thirty('strength')), false);
  assert.equal(workoutConfigurationsEqual(thirty('bike'), thirty('strength')), false);
});

test('legacy running identity is unchanged when activity metadata is absent', () => {
  const legacy = thirty('run');
  const stamped = {
    ...legacy,
    blocks: [{ ...legacy.blocks[0], activityType: 'running' as const }],
  };
  assert.equal(workoutConfigurationsEqual(legacy, stamped as WorkoutDefinition), true);
});

test('brick workouts require GPS because a later segment needs it', () => {
  const brick: WorkoutDefinition = {
    id: 'brick',
    name: 'Brick',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      { id: 'bike', blockType: 'segment', segmentType: 'bike', target: { type: 'time', durationSeconds: 1800 } },
      { id: 'tr', blockType: 'segment', segmentType: 'transition', target: { type: 'manual' } },
      { id: 'run', blockType: 'segment', segmentType: 'run', target: { type: 'time', durationSeconds: 600 } },
    ],
  };
  assert.equal(classifyWorkout(brick), 'multisport');
  assert.equal(workoutNeedsGps(brick, DEFAULT_SETTINGS), true);
});

test('free run continuation stays available after running and indoor cycling only', () => {
  assert.equal(allowsActivityContinuation('running'), true);
  assert.equal(allowsActivityContinuation('indoor_cycling'), true);
  assert.equal(allowsActivityContinuation('strength'), false);
  assert.equal(allowsActivityContinuation('walking'), false);
  assert.equal(allowsActivityContinuation('multisport'), false);
});

test('strength workouts do not require GPS', () => {
  const strength: WorkoutDefinition = {
    id: 'st',
    name: 'Strength',
    createdAt: 1,
    updatedAt: 1,
    blocks: [{ id: 's', blockType: 'segment', segmentType: 'strength', target: { type: 'manual' } }],
  };
  assert.equal(workoutNeedsGps(strength, DEFAULT_SETTINGS), false);
});
