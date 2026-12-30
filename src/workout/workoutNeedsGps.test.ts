import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, type WorkoutDefinition } from './workoutTypes';
import { workoutNeedsGps } from './workoutNeedsGps';

function run(): WorkoutDefinition {
  return {
    id: 'r',
    name: 'Run',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 's',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'time', durationSeconds: 600 },
      },
    ],
  };
}

function ride(): WorkoutDefinition {
  return { ...run(), id: 'b', activityType: 'indoor_cycling' };
}

describe('workoutNeedsGps', () => {
  it('needs GPS for outdoor runs with pace tracking on', () => {
    assert.equal(workoutNeedsGps(run(), DEFAULT_SETTINGS), true);
  });

  it('never needs GPS for indoor cycling', () => {
    assert.equal(workoutNeedsGps(ride(), DEFAULT_SETTINGS), false);
  });

  it('does not require GPS when pace tracking and distance cues are off', () => {
    assert.equal(
      workoutNeedsGps(run(), {
        ...DEFAULT_SETTINGS,
        paceTrackingEnabled: false,
        progressCueBasis: 'time',
      }),
      false,
    );
  });
});
