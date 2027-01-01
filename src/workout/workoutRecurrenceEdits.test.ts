import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutDefinition } from './workoutTypes';
import { occurrenceId } from './workoutRecurrence';
import type { WorkoutOccurrenceException, WorkoutRecurrence } from './workoutRecurrence';
import {
  cancelFutureOccurrences,
  cancelOccurrence,
  completeOccurrence,
  expandRecurrencesToPlanWorkouts,
  mergeScheduledWorkouts,
  modifyOccurrence,
  splitSeriesFromOccurrence,
  uncompleteOccurrencesForHistory,
  type RecurrenceState,
} from './workoutRecurrenceEdits';
import type { PlanWorkout } from '../types/database';

function workout(name: string, minutes: number): WorkoutDefinition {
  return {
    id: 'lib-1',
    name,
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

function series(overrides: Partial<WorkoutRecurrence> = {}): WorkoutRecurrence {
  return {
    id: 'series-1',
    userId: 'user-1',
    planId: 'plan-1',
    workoutId: 'lib-1',
    workoutData: workout('Easy Run', 30),
    startDate: '2026-01-05',
    frequency: 'weekly',
    interval: 1,
    weekdays: [1],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function state(overrides: Partial<RecurrenceState> = {}): RecurrenceState {
  return {
    recurrences: overrides.recurrences ?? [series()],
    exceptions: overrides.exceptions ?? [],
  };
}

function minutesOf(planWorkout: PlanWorkout | undefined): number {
  const data = planWorkout?.workout_data as WorkoutDefinition;
  const segment = data.blocks[0];
  return segment.blockType === 'segment' ? (segment.target.durationSeconds ?? 0) / 60 : 0;
}

describe('expandRecurrencesToPlanWorkouts', () => {
  it('gives each occurrence a stable identity and avoids duplicates', () => {
    const expanded = expandRecurrencesToPlanWorkouts([series()], [], {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
      today: '2026-01-05',
    });
    const again = expandRecurrencesToPlanWorkouts([series()], [], {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
      today: '2026-01-12',
    });
    assert.deepEqual(
      expanded.map((item) => item.id),
      again.map((item) => item.id),
    );
    assert.equal(new Set(expanded.map((item) => item.id)).size, expanded.length);
    assert.equal(expanded[0].id, occurrenceId('series-1', '2026-01-05'));
  });

  it('supports multiple independently scheduled workouts on the same day', () => {
    const other = series({
      id: 'series-2',
      workoutData: workout('Intervals', 40),
      weekdays: [1],
    });
    const expanded = expandRecurrencesToPlanWorkouts([series(), other], [], {
      rangeStart: '2026-01-05',
      rangeEnd: '2026-01-05',
    });
    assert.equal(expanded.length, 2);
  });

  it('keeps a rescheduled occurrence on its new date without changing identity', () => {
    const exceptions: WorkoutOccurrenceException[] = [
      {
        id: 'ex-1',
        recurrenceId: 'series-1',
        userId: 'user-1',
        originalDate: '2026-01-12',
        type: 'modified',
        scheduledDate: '2026-01-17',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const expanded = expandRecurrencesToPlanWorkouts([series()], exceptions, {
      rangeStart: '2026-01-12',
      rangeEnd: '2026-01-18',
    });
    const moved = expanded.find((item) => item.original_date === '2026-01-12');
    assert.equal(moved?.id, occurrenceId('series-1', '2026-01-12'));
    assert.equal(moved?.date, '2026-01-17');
    assert.equal(expanded.some((item) => item.date === '2026-01-12'), false);
  });

  it('does not recreate a cancelled occurrence', () => {
    const cancelled = cancelOccurrence(state(), {
      recurrenceId: 'series-1',
      originalDate: '2026-01-12',
      userId: 'user-1',
    });
    const expanded = expandRecurrencesToPlanWorkouts(cancelled.recurrences, cancelled.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
    });
    assert.equal(expanded.some((item) => item.original_date === '2026-01-12'), false);
    assert.equal(expanded.some((item) => item.original_date === '2026-01-19'), true);
  });
});

describe('occurrence and series edits', () => {
  it('edits a single occurrence without changing the series snapshot', () => {
    const next = modifyOccurrence(
      state(),
      { recurrenceId: 'series-1', originalDate: '2026-01-12', userId: 'user-1' },
      { workout: workout('Easy Run', 45) },
    );
    const expanded = expandRecurrencesToPlanWorkouts(next.recurrences, next.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
    });
    assert.equal(minutesOf(expanded.find((item) => item.original_date === '2026-01-05')), 30);
    assert.equal(minutesOf(expanded.find((item) => item.original_date === '2026-01-12')), 45);
    assert.equal(minutesOf(expanded.find((item) => item.original_date === '2026-01-19')), 30);
    assert.equal(minutesOf({ workout_data: next.recurrences[0].workoutData } as PlanWorkout), 30);
  });

  it('splits the series when editing this and all future workouts', () => {
    const result = splitSeriesFromOccurrence(
      state({ recurrences: [series({ startDate: '2026-01-04', weekdays: [0] })] }),
      { recurrenceId: 'series-1', originalDate: '2026-01-18' },
      { workout: workout('Easy Run', 45) },
    );
    assert.equal(result.unmapped.length, 0);
    assert.equal(result.recurrences.length, 2);
    const expanded = expandRecurrencesToPlanWorkouts(result.recurrences, result.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-02-02',
    });
    assert.equal(minutesOf(expanded.find((item) => item.date === '2026-01-04')), 30);
    assert.equal(minutesOf(expanded.find((item) => item.date === '2026-01-11')), 30);
    assert.equal(minutesOf(expanded.find((item) => item.date === '2026-01-18')), 45);
    assert.equal(minutesOf(expanded.find((item) => item.date === '2026-01-25')), 45);
    assert.equal(minutesOf(expanded.find((item) => item.date === '2026-02-01')), 45);
  });

  it('preserves completed history and future exceptions after a pattern change', () => {
    const completed = completeOccurrence(
      state(),
      { recurrenceId: 'series-1', originalDate: '2026-01-05', userId: 'user-1' },
      'run-1',
    );
    const modified = modifyOccurrence(
      completed,
      { recurrenceId: 'series-1', originalDate: '2026-01-19', userId: 'user-1' },
      { workout: workout('Easy Run', 50) },
    );
    const result = splitSeriesFromOccurrence(
      modified,
      { recurrenceId: 'series-1', originalDate: '2026-01-12' },
      {
        rule: {
          frequency: 'weekly',
          interval: 1,
          weekdays: [1],
          startDate: '2026-01-12',
        },
        workout: workout('Easy Run', 40),
      },
    );
    assert.equal(result.unmapped.length, 0);
    const expanded = expandRecurrencesToPlanWorkouts(result.recurrences, result.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
    });
    const first = expanded.find((item) => item.original_date === '2026-01-05');
    assert.equal(first?.status, 'completed');
    assert.equal(first?.completed_workout_id, 'run-1');
    assert.equal(minutesOf(expanded.find((item) => item.original_date === '2026-01-19')), 50);
    assert.equal(minutesOf(expanded.find((item) => item.original_date === '2026-01-12')), 40);
  });

  it('reports future exceptions that no longer match a new pattern', () => {
    const modified = modifyOccurrence(
      state(),
      { recurrenceId: 'series-1', originalDate: '2026-01-19', userId: 'user-1' },
      { workout: workout('Easy Run', 50) },
    );
    const result = splitSeriesFromOccurrence(
      modified,
      { recurrenceId: 'series-1', originalDate: '2026-01-12' },
      {
        rule: {
          frequency: 'weekly',
          interval: 1,
          weekdays: [3],
          startDate: '2026-01-14',
        },
      },
    );
    assert.equal(result.unmapped.length, 1);
    assert.equal(result.unmapped[0].exception.originalDate, '2026-01-19');
    assert.equal(result.recurrences.length, 1);
  });

  it('ends the series when cancelling this and all future workouts', () => {
    const next = cancelFutureOccurrences(state(), {
      recurrenceId: 'series-1',
      originalDate: '2026-01-19',
    });
    const expanded = expandRecurrencesToPlanWorkouts(next.recurrences, next.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-02-15',
    });
    assert.deepEqual(
      expanded.map((item) => item.date),
      ['2026-01-05', '2026-01-12'],
    );
  });

  it('marks only the completed occurrence', () => {
    const next = completeOccurrence(
      state(),
      { recurrenceId: 'series-1', originalDate: '2026-01-12', userId: 'user-1' },
      'run-9',
    );
    const expanded = expandRecurrencesToPlanWorkouts(next.recurrences, next.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
    });
    assert.equal(expanded.find((item) => item.original_date === '2026-01-12')?.status, 'completed');
    assert.equal(expanded.find((item) => item.original_date === '2026-01-19')?.status, 'planned');
    assert.equal(next.recurrences[0].endDate, undefined);
  });

  it('reopens a recurring occurrence after its completed run is deleted', () => {
    const completed = completeOccurrence(
      state(),
      { recurrenceId: 'series-1', originalDate: '2026-01-12', userId: 'user-1' },
      'run-9',
    );
    const next = uncompleteOccurrencesForHistory(completed, 'run-9');
    const expanded = expandRecurrencesToPlanWorkouts(next.recurrences, next.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
    });
    assert.equal(expanded.find((item) => item.original_date === '2026-01-12')?.status, 'planned');
    assert.equal(expanded.find((item) => item.original_date === '2026-01-12')?.completed_workout_id, null);
    assert.equal(next.recurrences[0].id, 'series-1');
    assert.equal(expanded.find((item) => item.original_date === '2026-01-19')?.status, 'planned');
  });

  it('keeps a modified recurring occurrence after its completed run is deleted', () => {
    const modified = modifyOccurrence(
      state(),
      { recurrenceId: 'series-1', originalDate: '2026-01-12', userId: 'user-1' },
      { workout: workout('Easy Run', 50) },
    );
    const completed = completeOccurrence(
      modified,
      { recurrenceId: 'series-1', originalDate: '2026-01-12', userId: 'user-1' },
      'run-9',
    );
    const next = uncompleteOccurrencesForHistory(completed, 'run-9');
    assert.equal(next.exceptions[0]?.type, 'modified');
    assert.equal(next.exceptions[0]?.completedWorkoutId, undefined);
    const expanded = expandRecurrencesToPlanWorkouts(next.recurrences, next.exceptions, {
      rangeStart: '2026-01-01',
      rangeEnd: '2026-01-31',
    });
    assert.equal(minutesOf(expanded.find((item) => item.original_date === '2026-01-12')), 50);
    assert.equal(expanded.find((item) => item.original_date === '2026-01-12')?.status, 'planned');
  });
});

describe('mergeScheduledWorkouts', () => {
  it('keeps one-time scheduled workouts and prevents duplicate ids', () => {
    const oneTime: PlanWorkout = {
      id: 'one-time',
      plan_id: 'plan-1',
      user_id: 'user-1',
      date: '2026-01-06',
      week_number: 1,
      day_label: 'Tempo',
      description: null,
      workout_data: workout('Tempo', 35),
      status: 'planned',
      completed_workout_id: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    };
    const recurring = expandRecurrencesToPlanWorkouts([series()], [], {
      rangeStart: '2026-01-05',
      rangeEnd: '2026-01-06',
    });
    const merged = mergeScheduledWorkouts([oneTime], [...recurring, recurring[0]]);
    assert.equal(merged.filter((item) => item.id === 'one-time').length, 1);
    assert.equal(merged.some((item) => item.date === '2026-01-06'), true);
    assert.equal(merged.some((item) => item.is_recurring), true);
  });
});
