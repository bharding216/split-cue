import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Colors } from '../constants/theme';
import type { WorkoutDefinition } from './workoutTypes';
import { summaryRepetitions, workoutSummaryModel } from './workoutSummary';

function intervalsWorkout(): WorkoutDefinition {
  return {
    id: 'w1',
    name: 'Intervals',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'wu',
        blockType: 'segment',
        segmentType: 'warmup',
        target: { type: 'time', durationSeconds: 300 },
      },
      {
        id: 'rg',
        blockType: 'repeat',
        repetitions: 3,
        blocks: [
          {
            id: 'hard',
            blockType: 'segment',
            segmentType: 'run',
            intensity: 'hard',
            target: { type: 'time', durationSeconds: 180 },
          },
          {
            id: 'easy',
            blockType: 'segment',
            segmentType: 'recovery',
            target: { type: 'time', durationSeconds: 120 },
          },
        ],
      },
      {
        id: 'cd',
        blockType: 'segment',
        segmentType: 'cooldown',
        target: { type: 'time', durationSeconds: 300 },
      },
    ],
  };
}

test('interval summary uses planned duration, repeat count, and one bar per flattened segment', () => {
  const summary = workoutSummaryModel(intervalsWorkout());
  // 5 min warmup + 3×(3 min hard + 2 min easy) + 5 min cooldown = 25 min
  assert.equal(summary.durationSeconds, 25 * 60);
  assert.equal(summary.repetitions, 3);
  assert.equal(summary.bars.length, 8);
  assert.equal(summary.bars[0].color, Colors.warmup);
  assert.equal(summary.bars[1].color, Colors.hard);
  assert.equal(summary.bars[2].color, Colors.easy);
  assert.equal(summary.bars[7].color, Colors.cooldown);
  assert.ok(summary.bars[1].height > summary.bars[2].height);
  assert.ok(summary.bars[1].weight > summary.bars[2].weight);
});

test('easy runs have duration and no repetition count', () => {
  const easy: WorkoutDefinition = {
    id: 'e1',
    name: 'Easy Run',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'easy',
        target: { type: 'time', durationSeconds: 1800 },
      },
    ],
  };
  const summary = workoutSummaryModel(easy);
  assert.equal(summary.durationSeconds, 1800);
  assert.equal(summary.repetitions, null);
  assert.equal(summary.bars.length, 1);
  assert.equal(summary.bars[0].color, Colors.easy);
});

test('a single flattened segment is not enough structure for a PacePrint', () => {
  const easy: WorkoutDefinition = {
    id: 'e2',
    name: 'Easy Run',
    createdAt: 0,
    updatedAt: 0,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'easy',
        target: { type: 'time', durationSeconds: 1800 },
      },
    ],
  };
  assert.equal(workoutSummaryModel(easy).bars.length > 1, false);
  assert.equal(workoutSummaryModel(intervalsWorkout()).bars.length > 1, true);
});

test('summaryRepetitions is null when every block runs once', () => {
  assert.equal(summaryRepetitions(intervalsWorkout().blocks.filter((b) => b.blockType === 'segment')), null);
});
