import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Segment, WorkoutDefinition } from './workoutTypes';
import { flattenWorkout } from './workoutTypes';
import {
  classifyExecutedActivities,
  classifyWorkout,
  resolveWorkoutSegments,
  workoutNeedsGpsCapability,
} from './segmentActivity';
import { indoorBikeWorkout } from './indoorBikeHelpers';

function seg(
  id: string,
  segmentType: Segment['segmentType'],
  extra: Partial<Segment> = {},
): Segment {
  return {
    id,
    blockType: 'segment',
    segmentType,
    target: extra.target ?? { type: 'time', durationSeconds: 300 },
    ...extra,
  };
}

function workout(blocks: WorkoutDefinition['blocks'], extra: Partial<WorkoutDefinition> = {}): WorkoutDefinition {
  return {
    id: extra.id ?? 'w',
    name: extra.name ?? 'Workout',
    blocks,
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

test('legacy running segments resolve as running work', () => {
  const resolved = resolveWorkoutSegments(workout([seg('a', 'run')]));
  assert.equal(resolved[0].activity, 'running');
  assert.equal(resolved[0].purpose, 'work');
  assert.equal(resolved[0].capabilities.supportsGps, true);
});

test('legacy indoor bike run segments inherit indoor cycling', () => {
  const ride = indoorBikeWorkout({ duration: 30 });
  const resolved = resolveWorkoutSegments(ride);
  assert.equal(resolved[0].activity, 'indoor_cycling');
  assert.equal(resolved[0].capabilities.supportsGps, false);
  assert.equal(classifyWorkout(ride), 'indoor_cycling');
});

test('walk segments stay walking and run/walk stays running classification', () => {
  const def = workout([
    seg('run', 'run'),
    seg('walk', 'walk'),
    seg('run2', 'run'),
  ]);
  const resolved = resolveWorkoutSegments(def);
  assert.equal(resolved[1].activity, 'walking');
  assert.equal(classifyWorkout(def), 'running');
});

test('standalone walking workouts classify as walking', () => {
  const def = workout([seg('w', 'walk')]);
  assert.equal(classifyWorkout(def), 'walking');
});

test('warmup inherits the following work activity', () => {
  const def = workout([
    seg('wu', 'warmup'),
    seg('bike', 'bike'),
    seg('cd', 'cooldown'),
  ]);
  const resolved = resolveWorkoutSegments(def);
  assert.deepEqual(resolved.map((item) => item.activity), ['indoor_cycling', 'indoor_cycling', 'indoor_cycling']);
  assert.equal(classifyWorkout(def), 'indoor_cycling');
});

test('cooldown after a brick uses the preceding run', () => {
  const def = workout([
    seg('bike', 'bike'),
    seg('tr', 'transition', { target: { type: 'manual' } }),
    seg('run', 'run'),
    seg('cd', 'cooldown'),
  ]);
  const resolved = resolveWorkoutSegments(def);
  assert.equal(resolved[0].activity, 'indoor_cycling');
  assert.equal(resolved[1].activity, null);
  assert.equal(resolved[1].purpose, 'transition');
  assert.equal(resolved[2].activity, 'running');
  assert.equal(resolved[3].activity, 'running');
  assert.equal(classifyWorkout(def), 'multisport');
});

test('explicit activity override wins over inheritance', () => {
  const def = workout([
    seg('wu', 'warmup', { activityType: 'walking' }),
    seg('run', 'run'),
  ]);
  assert.equal(resolveWorkoutSegments(def)[0].activity, 'walking');
  assert.equal(classifyWorkout(def), 'running');
});

test('rest and transition do not independently create multisport', () => {
  const def = workout([
    seg('run', 'run'),
    seg('rest', 'rest'),
    seg('run2', 'run'),
  ]);
  assert.equal(classifyWorkout(def), 'running');
});

test('bike plus run classifies as multisport', () => {
  const def = workout([seg('bike', 'bike'), seg('run', 'run')]);
  assert.equal(classifyWorkout(def), 'multisport');
  assert.equal(workoutNeedsGpsCapability(def), true);
});

test('strength-only workouts do not need GPS', () => {
  const def = workout([seg('s', 'strength', { target: { type: 'manual' } })]);
  assert.equal(classifyWorkout(def), 'strength');
  assert.equal(workoutNeedsGpsCapability(def), false);
});

test('nested repeats preserve resolved activity on flattened intervals', () => {
  const def = workout([
    {
      id: 'rg',
      blockType: 'repeat',
      repetitions: 3,
      blocks: [
        seg('run', 'run', { target: { type: 'distance', distanceMeters: 804.672 } }),
        seg('str', 'strength', { target: { type: 'time', durationSeconds: 120 } }),
      ],
    },
  ]);
  const flat = flattenWorkout(def);
  assert.equal(flat.length, 6);
  assert.equal(flat[0].activityType, 'running');
  assert.equal(flat[1].activityType, 'strength');
  assert.equal(flat[1].capabilities?.supportsDistance, false);
  assert.equal(flat[1].distanceMeters, undefined);
  assert.equal(classifyWorkout(def), 'multisport');
});

test('executed classification ignores planned legs that were never performed', () => {
  assert.equal(classifyExecutedActivities(['indoor_cycling'], 'multisport'), 'indoor_cycling');
  assert.equal(classifyExecutedActivities(['indoor_cycling', 'running'], 'indoor_cycling'), 'multisport');
});

test('legacy workouts without segment activity metadata still resolve', () => {
  const def = workout([
    seg('wu', 'warmup'),
    seg('run', 'run'),
    seg('rec', 'recovery'),
    seg('cd', 'cooldown'),
  ]);
  const resolved = resolveWorkoutSegments(def);
  assert.ok(resolved.every((item) => item.activity === 'running'));
});
