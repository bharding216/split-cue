import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanWorkout } from '../types/database';
import type { WorkoutDefinition } from './workoutTypes';
import {
  labelAlreadyHasDuration,
  sameScheduledWorkoutLabel,
  scheduledWorkoutDetail,
} from './scheduledWorkoutDisplay';

function timedWorkout(name: string, minutes: number): WorkoutDefinition {
  return {
    id: 'w1',
    name,
    category: 'easy',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'easy',
        target: { type: 'time', durationSeconds: minutes * 60 },
      },
    ],
  };
}

function planWorkout(label: string, workout: WorkoutDefinition | null): PlanWorkout {
  return {
    id: 'pw1',
    plan_id: 'plan',
    user_id: 'user',
    date: '2026-12-30',
    week_number: 1,
    day_label: label,
    description: null,
    workout_data: workout,
    status: 'planned',
    completed_workout_id: null,
    created_at: '2026-12-30T00:00:00Z',
    updated_at: '2026-12-30T00:00:00Z',
  };
}

describe('scheduled workout display', () => {
  it('does not repeat duration already in an easy-run name', () => {
    const workout = timedWorkout('Easy 35-Minute Run', 35);
    assert.equal(
      scheduledWorkoutDetail(planWorkout('Easy 35-Minute Run', workout)),
      'Easy 35-Minute Run',
    );
  });

  it('does not repeat duration already in a timed-run name', () => {
    const workout = timedWorkout('15-minute run', 15);
    assert.equal(scheduledWorkoutDetail(planWorkout('15-minute run', workout)), '15-minute run');
  });

  it('does not repeat duration already in a compact preset name', () => {
    const workout = timedWorkout('Easy 45', 45);
    assert.equal(scheduledWorkoutDetail(planWorkout('Easy 45', workout)), 'Easy 45');
  });

  it('adds duration when the label does not include it', () => {
    const workout = timedWorkout('Easy Run', 35);
    assert.equal(scheduledWorkoutDetail(planWorkout('Easy Run', workout)), '35 min · Easy Run');
  });

  it('still adds total duration when the label only names an interval length', () => {
    const workout: WorkoutDefinition = {
      ...timedWorkout('10 × 1 min', 25),
      category: 'intervals',
      blocks: [
        {
          id: 'repeat',
          blockType: 'repeat',
          repetitions: 10,
          blocks: [
            {
              id: 'hard',
              blockType: 'segment',
              segmentType: 'run',
              intensity: 'hard',
              target: { type: 'time', durationSeconds: 60 },
            },
            {
              id: 'easy',
              blockType: 'segment',
              segmentType: 'recovery',
              target: { type: 'time', durationSeconds: 90 },
            },
          ],
        },
      ],
    };
    assert.equal(scheduledWorkoutDetail(planWorkout('10 × 1 min', workout)), '25 min · 10 × 1 min');
  });

  it('recognizes localized duration phrases', () => {
    assert.equal(labelAlreadyHasDuration('Corrida Leve de 35 Minutos', 35), true);
    assert.equal(labelAlreadyHasDuration('Easy Run', 35), false);
  });

  it('treats matching labels as the same identity', () => {
    assert.equal(sameScheduledWorkoutLabel('Easy Run', 'easy run'), true);
    assert.equal(sameScheduledWorkoutLabel('Easy Run', 'Tempo'), false);
  });
});
