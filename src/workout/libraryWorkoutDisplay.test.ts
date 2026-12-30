import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutDefinition } from './workoutTypes';
import {
  libraryWorkoutConfigSummary,
  libraryWorkoutSubtitle,
  libraryWorkoutTypeLabel,
} from './libraryWorkoutDisplay';

function easy45(): WorkoutDefinition {
  return {
    id: 'easy',
    name: 'Easy 45',
    category: 'easy',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'easy',
        target: { type: 'time', durationSeconds: 45 * 60 },
      },
    ],
  };
}

function speedIntervals(): WorkoutDefinition {
  return {
    id: 'speed',
    name: 'Speed Intervals',
    category: 'intervals',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'repeat',
        blockType: 'repeat',
        repetitions: 6,
        blocks: [
          {
            id: 'hard',
            blockType: 'segment',
            segmentType: 'run',
            intensity: 'hard',
            target: { type: 'distance', distanceMeters: 800 },
          },
          {
            id: 'rec',
            blockType: 'segment',
            segmentType: 'recovery',
            target: { type: 'time', durationSeconds: 120 },
          },
        ],
      },
    ],
  };
}

function runWalk(): WorkoutDefinition {
  return {
    id: 'rw',
    name: 'Run / Walk',
    category: 'easy',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'repeat',
        blockType: 'repeat',
        repetitions: 8,
        blocks: [
          {
            id: 'run',
            blockType: 'segment',
            segmentType: 'run',
            intensity: 'easy',
            target: { type: 'time', durationSeconds: 60 },
          },
          {
            id: 'walk',
            blockType: 'segment',
            segmentType: 'walk',
            intensity: 'easy',
            target: { type: 'time', durationSeconds: 60 },
          },
        ],
      },
    ],
  };
}

describe('library workout display', () => {
  it('summarizes a timed easy run with type', () => {
    assert.equal(libraryWorkoutConfigSummary(easy45(), 'minPerKm'), '45 min');
    assert.equal(libraryWorkoutTypeLabel(easy45()), 'Easy run');
    assert.equal(libraryWorkoutSubtitle(easy45(), 'minPerKm'), '45 min \u00b7 Easy run');
  });

  it('summarizes interval structure with type', () => {
    assert.equal(libraryWorkoutConfigSummary(speedIntervals(), 'minPerKm'), '6 \u00d7 800 m');
    assert.equal(libraryWorkoutSubtitle(speedIntervals(), 'minPerKm'), '6 \u00d7 800 m \u00b7 Intervals');
  });

  it('includes a run/walk ratio', () => {
    assert.equal(libraryWorkoutTypeLabel(runWalk()), 'Run / walk');
    assert.match(libraryWorkoutSubtitle(runWalk(), 'minPerKm'), /1:1/);
  });
});
