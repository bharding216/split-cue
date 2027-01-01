import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSegment, type Segment } from './workoutTypes';
import {
  applyPickerChoice,
  iconForSegment,
  iconForSegmentType,
  pickerChoiceFromSegment,
  sanitizeSegmentForCapabilities,
  sanitizeWorkoutDefinition,
} from './segmentConfig';
import { getActivityCapabilities } from './activityType';
import { flattenWorkout } from './workoutTypes';

function runSegment(): Segment {
  return {
    id: 's1',
    blockType: 'segment',
    segmentType: 'run',
    target: { type: 'distance', distanceMeters: 1609 },
    targetPace: 8,
    targetHeartRate: 150,
    intensity: 'moderate',
  };
}

test('switching a distance run to strength removes distance and pace', () => {
  const next = applyPickerChoice(runSegment(), { kind: 'activity', activity: 'strength' });
  assert.equal(next.segmentType, 'strength');
  assert.equal(next.target.type, 'manual');
  assert.equal(next.targetPace, undefined);
  assert.equal(next.targetHeartRate, 150);
});

test('switching a run to bike keeps a compatible time target and HR', () => {
  const timed: Segment = {
    ...runSegment(),
    target: { type: 'time', durationSeconds: 1800 },
  };
  const next = applyPickerChoice(timed, { kind: 'activity', activity: 'indoor_cycling' });
  assert.equal(next.segmentType, 'bike');
  assert.deepEqual(next.target, { type: 'time', durationSeconds: 1800 });
  assert.equal(next.targetPace, undefined);
  assert.equal(next.targetHeartRate, 150);
});

test('new strength and transition segments default to open-ended', () => {
  assert.equal(createDefaultSegment('strength').target.type, 'manual');
  assert.equal(createDefaultSegment('transition').target.type, 'manual');
});

test('legacy indoor bike run segments appear as Bike in the picker', () => {
  const choice = pickerChoiceFromSegment(
    { id: 'r', blockType: 'segment', segmentType: 'run', target: { type: 'manual' } },
    'indoor_cycling',
  );
  assert.deepEqual(choice, { kind: 'activity', activity: 'indoor_cycling' });
});

test('sanitize removes hidden distance targets from imported bike segments', () => {
  const dirty: Segment = {
    id: 'b',
    blockType: 'segment',
    segmentType: 'bike',
    target: { type: 'distance', distanceMeters: 5000 },
    targetPace: 7,
  };
  const clean = sanitizeSegmentForCapabilities(dirty, getActivityCapabilities('indoor_cycling'));
  assert.notEqual(clean.target.type, 'distance');
  assert.equal(clean.targetPace, undefined);
});

test('sanitizeWorkoutDefinition keeps flattened bike intervals free of distance', () => {
  const clean = sanitizeWorkoutDefinition({
    id: 'w',
    name: 'Ride',
    createdAt: 1,
    updatedAt: 1,
    activityType: 'indoor_cycling',
    blocks: [{
      id: 'b',
      blockType: 'segment',
      segmentType: 'run',
      target: { type: 'distance', distanceMeters: 5000 },
      targetPace: 8,
    }],
  });
  const flat = flattenWorkout(clean);
  assert.equal(flat[0].distanceMeters, undefined);
  assert.equal(flat[0].targetPace, undefined);
});

test('segment icons match activity and purpose', () => {
  assert.equal(iconForSegment(runSegment()), 'footsteps-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'walk' }), 'walk-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'bike' }), 'bicycle-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'strength' }), 'barbell-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'warmup' }), 'sunny-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'recovery' }), 'leaf-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'rest' }), 'pause-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'transition' }), 'swap-horizontal-outline');
  assert.equal(iconForSegment({ ...runSegment(), segmentType: 'cooldown' }), 'snow-outline');
});

test('legacy indoor bike run segments use the bike icon', () => {
  assert.equal(
    iconForSegment(
      { id: 'r', blockType: 'segment', segmentType: 'run', target: { type: 'manual' } },
      'indoor_cycling',
    ),
    'bicycle-outline',
  );
});

test('segment type icons stay aligned with picker choices', () => {
  assert.equal(iconForSegmentType('run'), 'footsteps-outline');
  assert.equal(iconForSegmentType('walk'), 'walk-outline');
  assert.equal(iconForSegmentType('bike'), 'bicycle-outline');
  assert.equal(iconForSegmentType('strength'), 'barbell-outline');
  assert.equal(iconForSegmentType('warmup'), 'sunny-outline');
});
