import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout, WorkoutDefinition } from './workoutTypes';
import { computeStats } from '../stats/personalRecords';
import { lastUsedFromHistory } from './libraryRecency';
import { shouldDropSyncedHistory } from '../sync/historyDeletionSync';
import {
  DELETE_WORKOUT_COPY,
  applyDeleteConfirmation,
  deleteCompletedWorkout,
  preservedLibraryAfterDeletion,
  recentCompletionsAfterDeletion,
  removeHistoryEntry,
  resetDeleteCompletedWorkoutLocks,
  type DeleteCompletedWorkoutDeps,
} from './deleteCompletedWorkout';

const MILE = 1609.344;
const DAY = 86_400_000;
const START = new Date(2026, 0, 7, 12).getTime();

function run(
  id: string,
  completedAt: number,
  extra: Partial<CompletedWorkout> = {},
): CompletedWorkout {
  return {
    id,
    workoutId: extra.workoutId ?? 'saved-1',
    workoutName: extra.workoutName ?? 'Easy 45',
    completedAt,
    totalDurationMs: extra.totalDurationMs ?? 45 * 60_000,
    totalDistanceMeters: extra.totalDistanceMeters ?? 5 * MILE,
    templateId: extra.templateId ?? 'saved-1',
    ...extra,
  };
}

function savedWorkout(overrides: Partial<WorkoutDefinition> = {}): WorkoutDefinition {
  return {
    id: 'saved-1',
    name: 'Easy 45',
    blocks: [
      {
        id: 'seg-1',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'time', durationSeconds: 2700 },
        intensity: 'easy',
      },
    ],
    createdAt: 1,
    updatedAt: 1,
    isFavorite: true,
    pinnedAt: 2,
    ...overrides,
  };
}

function memoryDeps(initial: CompletedWorkout[]): DeleteCompletedWorkoutDeps & {
  history: CompletedWorkout[];
  tombstones: string[];
  unlinked: string[];
  failNext?: boolean;
} {
  const state = {
    history: [...initial],
    tombstones: [] as string[],
    unlinked: [] as string[],
    failNext: false,
    async deleteHistoryEntry(id: string) {
      if (state.failNext) {
        state.failNext = false;
        throw new Error('storage_failed');
      }
      const existed = state.history.some((entry) => entry.id === id);
      state.history = state.history.filter((entry) => entry.id !== id);
      if (!state.tombstones.includes(id)) state.tombstones.push(id);
      return { history: [...state.history], existed };
    },
    async queueScheduleUnlink(id: string) {
      if (!state.unlinked.includes(id)) state.unlinked.push(id);
    },
    async processPendingScheduleUnlinks() {},
  };
  return state;
}

describe('deleteCompletedWorkout', () => {
  beforeEach(() => {
    resetDeleteCompletedWorkoutLocks();
  });

  it('uses the shared confirmation copy', () => {
    assert.equal(DELETE_WORKOUT_COPY.title, 'Delete this workout?');
    assert.equal(
      DELETE_WORKOUT_COPY.message,
      "This workout will be permanently removed from your history and statistics. This can't be undone.",
    );
    assert.equal(DELETE_WORKOUT_COPY.cancel, 'Cancel');
    assert.equal(DELETE_WORKOUT_COPY.confirm, 'Delete Workout');
    assert.equal(DELETE_WORKOUT_COPY.deleting, 'Deleting workout…');
  });

  it('deletes only the selected completed workout', async () => {
    const deps = memoryDeps([
      run('keep', START + DAY),
      run('gone', START),
    ]);
    const result = await deleteCompletedWorkout('gone', deps);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.history.map((entry) => entry.id), ['keep']);
    assert.deepEqual(deps.tombstones, ['gone']);
  });

  it('does not delete when the athlete cancels', async () => {
    const deps = memoryDeps([run('keep', START)]);
    const result = await applyDeleteConfirmation('cancel', 'keep', deps);
    assert.equal('cancelled' in result && result.cancelled, true);
    assert.equal(deps.history.length, 1);
    assert.deepEqual(deps.tombstones, []);
  });

  it('keeps other completions of the same workout', () => {
    const history = [
      run('later', START + DAY, { templateId: 'saved-1' }),
      run('earlier', START, { templateId: 'saved-1' }),
    ];
    const remaining = removeHistoryEntry(history, 'later');
    assert.deepEqual(remaining.map((entry) => entry.id), ['earlier']);
    assert.equal(remaining[0].templateId, 'saved-1');
  });

  it('preserves saved and pinned configurations', () => {
    const library = [savedWorkout(), savedWorkout({ id: 'saved-2', isFavorite: false, pinnedAt: undefined })];
    const preserved = preservedLibraryAfterDeletion(library);
    assert.equal(preserved.length, 2);
    assert.equal(preserved[0].isFavorite, true);
    assert.equal(preserved[1].id, 'saved-2');
  });

  it('recalculates statistics and personal records after deletion', () => {
    const slower = run('slow', START, {
      totalDistanceMeters: 5 * MILE,
      totalDurationMs: 50 * 60_000,
    });
    const faster = run('fast', START + DAY, {
      totalDistanceMeters: 5 * MILE,
      totalDurationMs: 40 * 60_000,
    });
    const before = computeStats([slower, faster]);
    const after = computeStats(removeHistoryEntry([slower, faster], 'fast'));
    assert.equal(before.totalWorkouts, 2);
    assert.equal(after.totalWorkouts, 1);
    assert.ok(after.totalDistanceMeters < before.totalDistanceMeters);
    const beforeBest = before.records.find((record) => record.category === 'best_avg_pace');
    const afterBest = after.records.find((record) => record.category === 'best_avg_pace');
    assert.equal(beforeBest?.completedAt, START + DAY);
    assert.equal(afterBest?.completedAt, START);
  });

  it('clears derived stats when the only completed workout is deleted', () => {
    const remaining = removeHistoryEntry([run('only', START)], 'only');
    const stats = computeStats(remaining);
    assert.equal(remaining.length, 0);
    assert.equal(stats.totalWorkouts, 0);
    assert.equal(stats.records.length, 0);
    assert.equal(stats.awards.length, 0);
  });

  it('falls back to the previous completion of a configuration', () => {
    const configuration = savedWorkout();
    const history = [
      run('latest', START + DAY, { configuration, templateId: 'saved-1' }),
      run('previous', START, { configuration, templateId: 'saved-1' }),
    ];
    const recent = recentCompletionsAfterDeletion(history, 'latest');
    assert.equal(recent.length, 1);
    assert.equal(recent[0].id, 'previous');
    const lastUsed = lastUsedFromHistory(removeHistoryEntry(history, 'latest'), ['saved-1']);
    assert.equal(lastUsed.get('saved-1'), START);
  });

  it('records a tombstone for offline deletion before the next sync', async () => {
    const deps = memoryDeps([run('offline', START)]);
    const result = await deleteCompletedWorkout('offline', deps);
    assert.equal(result.ok, true);
    assert.equal(shouldDropSyncedHistory('offline', deps.tombstones, null), true);
    assert.equal(shouldDropSyncedHistory('offline', [], '2026-12-01T00:00:00.000Z'), true);
    assert.equal(shouldDropSyncedHistory('other', deps.tombstones, null), false);
  });

  it('does not report success when local storage fails', async () => {
    const deps = memoryDeps([run('keep', START)]);
    deps.failNext = true;
    const result = await deleteCompletedWorkout('keep', deps);
    assert.equal(result.ok, false);
    if (result.ok || result.duplicate) return;
    assert.equal(deps.history.length, 1);
    assert.deepEqual(deps.tombstones, []);
  });

  it('treats an already deleted workout as a successful no-op', async () => {
    const deps = memoryDeps([run('keep', START)]);
    const result = await deleteCompletedWorkout('missing', deps);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.alreadyDeleted, true);
    assert.deepEqual(result.history.map((entry) => entry.id), ['keep']);
  });

  it('prevents duplicate deletion requests', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const deps = memoryDeps([run('slow', START)]);
    const original = deps.deleteHistoryEntry.bind(deps);
    deps.deleteHistoryEntry = async (id: string) => {
      await gate;
      return original(id);
    };

    const first = deleteCompletedWorkout('slow', deps);
    const second = await deleteCompletedWorkout('slow', deps);
    assert.equal(second.ok, false);
    if (second.ok) return;
    assert.equal(second.duplicate, true);
    release();
    const finished = await first;
    assert.equal(finished.ok, true);
  });

  it('queues scheduled and recurring completion cleanup', async () => {
    const deps = memoryDeps([run('planned-run', START)]);
    const result = await deleteCompletedWorkout('planned-run', deps);
    assert.equal(result.ok, true);
    assert.deepEqual(deps.unlinked, ['planned-run']);
  });
});
