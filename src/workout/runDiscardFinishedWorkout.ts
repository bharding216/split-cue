import { loadHistory, preventCompletedWorkoutSave } from './workoutStorage';
import { dismissWorkoutCompleteNotification } from '../notifications/workoutComplete';
import { getPendingStravaUpload } from '../strava/stravaService';
import { runDeleteCompletedWorkout } from './runDeleteCompletedWorkout';
import {
  discardFinishedWorkout,
  historyEntryWasExported,
  type DiscardFinishedWorkoutResult,
} from './discardFinishedWorkout';

export async function runDiscardFinishedWorkout(
  entryId: string | null,
  waitForHistorySave: () => Promise<boolean>,
  userId?: string | null,
): Promise<DiscardFinishedWorkoutResult> {
  return discardFinishedWorkout(entryId, {
    waitForHistorySave,
    loadHistoryEntry: async (id) => {
      const history = await loadHistory();
      return history.find((entry) => entry.id === id) ?? null;
    },
    preventSave: preventCompletedWorkoutSave,
    waitForPendingExport: async (id) => {
      const pending = getPendingStravaUpload(id);
      if (!pending) return false;
      const result = await pending.catch(() => null);
      if (result?.success && result.activityId) return true;
      const history = await loadHistory();
      return historyEntryWasExported(history.find((entry) => entry.id === id));
    },
    deleteCompletedWorkout: (id) => runDeleteCompletedWorkout(id, userId),
    dismissCompletionNotification: dismissWorkoutCompleteNotification,
  });
}
