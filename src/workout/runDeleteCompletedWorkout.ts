import { deleteHistoryEntryDetailed } from './workoutStorage';
import {
  deleteCompletedWorkout,
  type DeleteCompletedWorkoutResult,
} from './deleteCompletedWorkout';
import {
  processPendingScheduleUnlinks,
  queueScheduleUnlink,
} from './scheduleCompletionCleanup';

export async function runDeleteCompletedWorkout(
  id: string,
  userId?: string | null,
): Promise<DeleteCompletedWorkoutResult> {
  return deleteCompletedWorkout(id, {
    deleteHistoryEntry: deleteHistoryEntryDetailed,
    queueScheduleUnlink,
    processPendingScheduleUnlinks,
    userId,
  });
}
