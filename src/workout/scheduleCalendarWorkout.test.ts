import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfigurePersistence } from './configurePersistence';
import { snapshotWorkoutForSchedule } from './workoutRecurrence';
import type { WorkoutDefinition } from './workoutTypes';

function workout(id: string, minutes: number): WorkoutDefinition {
  return {
    id,
    name: 'Easy Run',
    blocks: [
      {
        id: 'seg-1',
        blockType: 'segment',
        segmentType: 'run',
        label: 'Easy Run',
        target: { type: 'time', durationSeconds: minutes * 60 },
        intensity: 'easy',
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('scheduled workout snapshots', () => {
  it('keeps the scheduled configuration independent from later library edits', () => {
    const libraryWorkout = workout('lib-1', 30);
    const snapshot = snapshotWorkoutForSchedule(libraryWorkout);
    const editedLibrary = workout('lib-1', 45);
    assert.equal(
      (snapshot.blocks[0].blockType === 'segment' ? snapshot.blocks[0].target.durationSeconds : 0),
      1800,
    );
    assert.equal(
      (editedLibrary.blocks[0].blockType === 'segment' ? editedLibrary.blocks[0].target.durationSeconds : 0),
      2700,
    );
  });

  it('does not create a second library workout when the scheduled snapshot matches', () => {
    const library = [workout('lib-1', 30)];
    const { result } = resolveConfigurePersistence(library, {
      workout: snapshotWorkoutForSchedule(library[0]),
      templateId: 'lib-1',
    });
    assert.equal(result.created, false);
    assert.equal(result.reused, true);
    assert.equal(result.workout.id, 'lib-1');
  });
});
