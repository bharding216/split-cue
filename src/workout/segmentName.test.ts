import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  customNameCounts,
  intervalDisplayName,
  normalizeCustomName,
  segmentDisplayName,
  segmentSpokenName,
} from './segmentName';
import { flattenWorkout, type WorkoutDefinition } from './workoutTypes';
import { workoutExecutionKey } from './workoutConfiguration';

describe('custom segment names', () => {
  it('treats missing, empty, and whitespace-only names as absent', () => {
    assert.equal(normalizeCustomName(undefined), undefined);
    assert.equal(normalizeCustomName(''), undefined);
    assert.equal(normalizeCustomName('   '), undefined);
    assert.equal(normalizeCustomName('  Push-ups  '), 'Push-ups');
  });

  it('falls back to the existing label and default name', () => {
    assert.equal(segmentDisplayName({ segmentType: 'strength' }), 'Strength');
    assert.equal(segmentDisplayName({ segmentType: 'run', label: 'Hard' }), 'Hard');
    assert.equal(
      segmentDisplayName({ segmentType: 'strength', label: 'Strength', customName: 'Goblet Squats' }),
      'Goblet Squats',
    );
  });

  it('keeps spoken names as plain text', () => {
    assert.equal(
      segmentSpokenName({ segmentType: 'strength', customName: '<b>Plank</b>' }),
      'Plank',
    );
  });

  it('survives flattening and legacy unnamed workouts', () => {
    const named: WorkoutDefinition = {
      id: 'c',
      name: 'Circuit',
      createdAt: 1,
      updatedAt: 1,
      blocks: [
        {
          id: 'r',
          blockType: 'repeat',
          repetitions: 2,
          blocks: [
            {
              id: 's1',
              blockType: 'segment',
              segmentType: 'strength',
              customName: 'Push-ups',
              target: { type: 'time', durationSeconds: 45 },
            },
          ],
        },
      ],
    };
    const intervals = flattenWorkout(named);
    assert.equal(intervals.length, 2);
    assert.equal(intervals[0].customName, 'Push-ups');
    assert.equal(intervalDisplayName(intervals[0]), 'Push-ups');

    const legacy: WorkoutDefinition = {
      id: 'l',
      name: 'Easy',
      createdAt: 1,
      updatedAt: 1,
      blocks: [{ id: 's', blockType: 'segment', segmentType: 'run', target: { type: 'time', durationSeconds: 600 } }],
    };
    assert.equal(flattenWorkout(legacy)[0].label, 'Run');
    assert.equal(flattenWorkout(legacy)[0].customName, undefined);
  });

  it('treats absent and empty custom names as the same workout identity', () => {
    const base: WorkoutDefinition = {
      id: 'a',
      name: 'Strength',
      createdAt: 1,
      updatedAt: 1,
      blocks: [{ id: 's', blockType: 'segment', segmentType: 'strength', target: { type: 'manual' } }],
    };
    const empty = {
      ...base,
      blocks: [{ ...base.blocks[0], customName: '   ' }],
    } as WorkoutDefinition;
    const named = {
      ...base,
      blocks: [{ ...base.blocks[0], customName: 'Push-ups' }],
    } as WorkoutDefinition;
    const renamed = {
      ...base,
      blocks: [{ ...base.blocks[0], customName: 'Squats' }],
    } as WorkoutDefinition;
    assert.equal(workoutExecutionKey(base), workoutExecutionKey(empty));
    assert.notEqual(workoutExecutionKey(named), workoutExecutionKey(renamed));
  });

  it('keeps completed split names even if the saved template is later renamed', () => {
    const workout: WorkoutDefinition = {
      id: 'c',
      name: 'Circuit',
      createdAt: 1,
      updatedAt: 1,
      blocks: [{
        id: 's',
        blockType: 'segment',
        segmentType: 'strength',
        customName: 'Push-ups',
        target: { type: 'time', durationSeconds: 45 },
      }],
    };
    const snapshot = flattenWorkout(workout)[0];
    const renamed = {
      ...workout,
      blocks: [{ ...workout.blocks[0], customName: 'Shoulder Press' }],
    } as WorkoutDefinition;
    assert.equal(snapshot.customName, 'Push-ups');
    assert.equal(flattenWorkout(renamed)[0].customName, 'Shoulder Press');
  });

  it('counts custom names without exposing the user-entered text', () => {
    assert.deepEqual(
      customNameCounts([{ customName: 'Push-ups' }, { customName: '  ' }, {}]),
      { usesCustomNames: true, customNamedSegmentCount: 1 },
    );
  });
});
