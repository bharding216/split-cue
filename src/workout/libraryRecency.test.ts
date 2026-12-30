import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout, WorkoutDefinition } from './workoutTypes';
import {
  applyResolvedLastUsed,
  filterLibraryWorkouts,
  formatLibraryRecencyLabel,
  formatRelativeLibraryDate,
  lastUsedFromHistory,
  sortWorkoutsByRecency,
  workoutRecencyAt,
} from './libraryRecency';

function workout(overrides: Partial<WorkoutDefinition> = {}): WorkoutDefinition {
  return {
    id: overrides.id ?? 'w1',
    name: overrides.name ?? 'Easy 45',
    blocks: overrides.blocks ?? [
      {
        id: 'seg-1',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'time', durationSeconds: 2700 },
        intensity: 'easy',
      },
    ],
    createdAt: overrides.createdAt ?? 1_000,
    updatedAt: overrides.updatedAt ?? 1_000,
    ...overrides,
  };
}

describe('workoutRecencyAt', () => {
  it('uses createdAt when the workout has never been started', () => {
    assert.equal(workoutRecencyAt(workout({ createdAt: 50 })), 50);
  });

  it('uses lastUsedAt when it is newer than createdAt', () => {
    assert.equal(workoutRecencyAt(workout({ createdAt: 50, lastUsedAt: 80 })), 80);
  });

  it('keeps createdAt when lastUsedAt is older', () => {
    assert.equal(workoutRecencyAt(workout({ createdAt: 90, lastUsedAt: 40 })), 90);
  });
});

describe('sortWorkoutsByRecency', () => {
  it('puts newly created and recently started workouts first', () => {
    const older = workout({ id: 'old', createdAt: 10, lastUsedAt: 20 });
    const created = workout({ id: 'new', createdAt: 40 });
    const started = workout({ id: 'used', createdAt: 5, lastUsedAt: 50 });
    const sorted = sortWorkoutsByRecency([older, created, started]);
    assert.deepEqual(sorted.map((item) => item.id), ['used', 'new', 'old']);
  });

  it('does not treat updatedAt as recency', () => {
    const edited = workout({ id: 'edited', createdAt: 10, updatedAt: 90, lastUsedAt: 20 });
    const started = workout({ id: 'started', createdAt: 15, lastUsedAt: 30 });
    const sorted = sortWorkoutsByRecency([edited, started]);
    assert.deepEqual(sorted.map((item) => item.id), ['started', 'edited']);
  });
});

describe('filterLibraryWorkouts', () => {
  it('keeps every reusable configuration on All', () => {
    const list = [
      workout({ id: 'a', isFavorite: true }),
      workout({ id: 'b' }),
    ];
    assert.equal(filterLibraryWorkouts(list, 'all').length, 2);
  });

  it('keeps only pinned workouts on Pinned', () => {
    const list = [
      workout({ id: 'a', isFavorite: true }),
      workout({ id: 'b' }),
    ];
    assert.deepEqual(filterLibraryWorkouts(list, 'pinned').map((item) => item.id), ['a']);
  });
});

describe('lastUsedFromHistory', () => {
  it('matches history through templateId without writing a new record', () => {
    const history: CompletedWorkout[] = [
      {
        id: 'run-2',
        workoutId: 'draft',
        workoutName: 'Easy 45',
        completedAt: 200,
        totalDurationMs: 1000,
        templateId: 'saved',
      },
      {
        id: 'run-1',
        workoutId: 'saved',
        workoutName: 'Easy 45',
        completedAt: 100,
        totalDurationMs: 1000,
      },
    ];
    const map = lastUsedFromHistory(history, ['saved']);
    assert.equal(map.get('saved'), 200);
  });
});

describe('applyResolvedLastUsed', () => {
  it('fills lastUsedAt from history when the stored timestamp is missing', () => {
    const history: CompletedWorkout[] = [
      {
        id: 'run-1',
        workoutId: 'saved',
        workoutName: 'Easy 45',
        completedAt: 300,
        totalDurationMs: 1000,
        templateId: 'saved',
      },
    ];
    const [resolved] = applyResolvedLastUsed([workout({ id: 'saved' })], history);
    assert.equal(resolved.lastUsedAt, 300);
  });
});

describe('formatLibraryRecencyLabel', () => {
  const now = new Date('2026-12-30T15:00:00').getTime();

  it('shows last used when the workout has been started', () => {
    const yesterday = new Date('2026-12-29T08:00:00').getTime();
    assert.equal(
      formatLibraryRecencyLabel(workout({ lastUsedAt: yesterday, createdAt: 1 }), now),
      'Last used yesterday',
    );
  });

  it('shows created when the workout has never been started', () => {
    const weekAgo = new Date('2026-12-23T08:00:00').getTime();
    assert.equal(
      formatLibraryRecencyLabel(workout({ createdAt: weekAgo }), now),
      'Created 1 week ago',
    );
  });

  it('formats a three-day gap the same way for created and used dates', () => {
    const threeDaysAgo = new Date('2026-12-27T08:00:00').getTime();
    assert.equal(formatRelativeLibraryDate(threeDaysAgo, now), '3 days ago');
  });
});
