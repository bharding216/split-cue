import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout } from './workoutTypes';
import { classifySessionEnd, LIFECYCLE_EVENTS } from '../analytics/workoutLifecycle';
import { shouldDropSyncedHistory } from '../sync/historyDeletionSync';
import { shouldPersistCompletedWorkout } from './historyPersistGuard';
import {
  deleteCompletedWorkout,
  resetDeleteCompletedWorkoutLocks,
  type DeleteCompletedWorkoutDeps,
} from './deleteCompletedWorkout';
import {
  DISCARD_WORKOUT_COPY,
  applyDiscardConfirmation,
  buildWorkoutDiscardedProps,
  discardConfirmationMessage,
  discardFinishedWorkout,
  discardSuccessToast,
  discardedWorkoutReturnHref,
  resetDiscardFinishedWorkoutLocks,
  type DiscardFinishedWorkoutDeps,
} from './discardFinishedWorkout';

function entry(id: string, extra: Partial<CompletedWorkout> = {}): CompletedWorkout {
  return {
    id,
    workoutId: 'saved-1',
    workoutName: 'Easy 45',
    completedAt: 1,
    totalDurationMs: 45 * 60_000,
    ...extra,
  };
}

function memoryDiscard(opts: {
  history?: CompletedWorkout[];
  saveSucceeds?: boolean;
  exportedAfterPending?: boolean;
  deleteFails?: boolean;
}): DiscardFinishedWorkoutDeps & {
  history: CompletedWorkout[];
  prevented: string[];
  deleted: string[];
  notifications: string[];
  saveWaited: boolean;
} {
  const history = [...(opts.history ?? [])];
  const state = {
    history,
    prevented: [] as string[],
    deleted: [] as string[],
    notifications: [] as string[],
    saveWaited: false,
    async waitForHistorySave() {
      state.saveWaited = true;
      return opts.saveSucceeds ?? true;
    },
    async loadHistoryEntry(id: string) {
      return state.history.find((item) => item.id === id) ?? null;
    },
    preventSave(id: string) {
      state.prevented.push(id);
    },
    async waitForPendingExport() {
      return !!opts.exportedAfterPending;
    },
    async deleteCompletedWorkout(id: string) {
      if (opts.deleteFails) {
        return { ok: false as const, error: new Error('storage_failed') };
      }
      const deleteDeps: DeleteCompletedWorkoutDeps = {
        async deleteHistoryEntry(entryId: string) {
          const existed = state.history.some((item) => item.id === entryId);
          state.history = state.history.filter((item) => item.id !== entryId);
          state.deleted.push(entryId);
          return { history: [...state.history], existed };
        },
        async queueScheduleUnlink() {},
        async processPendingScheduleUnlinks() {},
      };
      return deleteCompletedWorkout(id, deleteDeps);
    },
    async dismissCompletionNotification(id: string) {
      state.notifications.push(id);
    },
  };
  return state;
}

describe('discard confirmation copy', () => {
  it('uses the summary confirmation wording', () => {
    assert.equal(DISCARD_WORKOUT_COPY.title, 'Discard this workout?');
    assert.equal(
      DISCARD_WORKOUT_COPY.message,
      "This workout will be removed from your history and statistics. This can't be undone.",
    );
    assert.equal(DISCARD_WORKOUT_COPY.keep, 'Keep Workout');
    assert.equal(DISCARD_WORKOUT_COPY.confirm, 'Discard Workout');
    assert.equal(DISCARD_WORKOUT_COPY.toast, 'Workout discarded');
  });

  it('warns when the workout was already exported', () => {
    assert.equal(discardConfirmationMessage(false), DISCARD_WORKOUT_COPY.message);
    assert.match(discardConfirmationMessage(true), /another app/);
    assert.match(discardSuccessToast(true), /other app/);
  });
});

describe('discard confirmation flow', () => {
  beforeEach(() => {
    resetDiscardFinishedWorkoutLocks();
    resetDeleteCompletedWorkoutLocks();
  });

  it('leaves the workout unchanged when the athlete keeps it', async () => {
    const deps = memoryDiscard({ history: [entry('run-1')] });
    const result = await applyDiscardConfirmation('keep', 'run-1', deps);
    assert.deepEqual(result, { cancelled: true });
    assert.equal(deps.history.length, 1);
    assert.equal(deps.deleted.length, 0);
    assert.equal(deps.saveWaited, false);
  });

  it('deletes a persisted workout through the shared deletion service', async () => {
    const deps = memoryDiscard({ history: [entry('run-1'), entry('run-0')] });
    const result = await applyDiscardConfirmation('discard', 'run-1', deps);
    assert.equal('ok' in result && result.ok, true);
    if ('ok' in result && result.ok) {
      assert.equal(result.alreadyPersisted, true);
    }
    assert.deepEqual(deps.history.map((item) => item.id), ['run-0']);
    assert.deepEqual(deps.deleted, ['run-1']);
    assert.equal(deps.prevented.length, 0);
    assert.deepEqual(deps.notifications, ['run-1']);
  });

  it('blocks a save that never landed and still runs shared cleanup', async () => {
    const deps = memoryDiscard({ history: [], saveSucceeds: false });
    const result = await discardFinishedWorkout('run-1', deps);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.alreadyPersisted, false);
    assert.deepEqual(deps.prevented, ['run-1']);
    assert.deepEqual(deps.deleted, ['run-1']);
  });

  it('keeps the workout when deletion fails', async () => {
    const deps = memoryDiscard({ history: [entry('run-1')], deleteFails: true });
    const result = await discardFinishedWorkout('run-1', deps);
    assert.equal(result.ok, false);
    assert.equal(deps.history[0]?.id, 'run-1');
    assert.equal(deps.prevented.length, 0);
  });

  it('ignores a second discard while the first is in flight', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const deps = memoryDiscard({ history: [entry('run-1')] });
    const originalWait = deps.waitForHistorySave;
    deps.waitForHistorySave = async () => {
      await gate;
      return originalWait();
    };

    const first = discardFinishedWorkout('run-1', deps);
    const second = await discardFinishedWorkout('run-1', deps);
    assert.equal(second.ok, false);
    release();
    const finished = await first;
    assert.equal(finished.ok, true);
  });
});

describe('discard persistence and sync guards', () => {
  it('does not rewrite a completed workout after discard or a duplicate save', () => {
    assert.equal(shouldPersistCompletedWorkout({}), true);
    assert.equal(shouldPersistCompletedWorkout({ prevented: true }), false);
    assert.equal(shouldPersistCompletedWorkout({ deleted: true }), false);
    assert.equal(shouldPersistCompletedWorkout({ alreadySaved: true }), false);
  });

  it('does not restore a discarded workout from cloud sync', () => {
    assert.equal(shouldDropSyncedHistory('run-1', ['run-1'], null), true);
    assert.equal(shouldDropSyncedHistory('run-1', [], '2026-01-01T00:00:00.000Z'), true);
    assert.equal(shouldDropSyncedHistory('run-1', [], null), false);
  });
});

describe('discard analytics', () => {
  it('marks a retained completion separately from a later summary discard', () => {
    const completed = classifySessionEnd({
      endMethod: 'timer',
      elapsedMs: 30 * 60_000,
      plannedMs: 30 * 60_000,
      structuredComplete: true,
    });
    assert.equal(completed.eventName, LIFECYCLE_EVENTS.completed);

    const props = buildWorkoutDiscardedProps({
      workoutSessionId: 'sess-1',
      workoutType: 'easy',
      activityType: 'running',
      durationMs: 30 * 60_000,
      workoutSource: 'quick_start',
      prescribedComplete: true,
      endedEarly: false,
      alreadyPersisted: true,
      alreadyExported: false,
    });
    assert.equal(props.workout_session_id, 'sess-1');
    assert.equal(props.already_persisted, true);
    assert.equal(props.discarded, true);
    assert.equal(props.retained, false);
    assert.equal(props.discard_from, 'post_workout_summary');
    assert.equal(LIFECYCLE_EVENTS.discarded, 'workout_discarded');
  });

  it('does not auto-discard short or zero-distance workouts', () => {
    const short = classifySessionEnd({
      endMethod: 'stop',
      elapsedMs: 19_000,
      plannedMs: 30 * 60_000,
      structuredComplete: false,
    });
    assert.equal(short.eventName, 'workout_abandoned');
    const props = buildWorkoutDiscardedProps({
      durationMs: 19_000,
      prescribedComplete: false,
      endedEarly: true,
      alreadyPersisted: true,
      alreadyExported: false,
    });
    assert.equal(props.already_persisted, true);
  });
});

describe('discard navigation', () => {
  it('returns to the Run tab after clearing the workout stack', () => {
    assert.equal(discardedWorkoutReturnHref(), '/');
  });
});
