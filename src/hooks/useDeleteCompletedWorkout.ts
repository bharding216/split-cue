import { useCallback, useRef } from 'react';
import { showAppToast } from '../components/AppToast';
import { useAuth } from '../contexts/AuthContext';
import { useTrainingPlan } from '../contexts/TrainingPlanContext';
import { DELETE_WORKOUT_COPY } from '../workout/deleteCompletedWorkout';
import {
  confirmDeleteCompletedWorkout,
  showDeleteCompletedWorkoutError,
} from '../workout/confirmDeleteCompletedWorkout';
import { runDeleteCompletedWorkout } from '../workout/runDeleteCompletedWorkout';

interface DeleteCompletedWorkoutOptions {
  onDeleted?: () => void;
  onCancel?: () => void;
}

export function useDeleteCompletedWorkout() {
  const { user } = useAuth();
  const { refresh } = useTrainingPlan();
  const busyRef = useRef(false);

  const executeDelete = useCallback(
    async (id: string, onDeleted?: () => void) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const result = await runDeleteCompletedWorkout(id, user?.id);
        if (!result.ok) {
          if (result.duplicate) return;
          showDeleteCompletedWorkoutError(() => {
            executeDelete(id, onDeleted).catch(() => {});
          });
          return;
        }
        await refresh().catch(() => {});
        showAppToast(DELETE_WORKOUT_COPY.success);
        onDeleted?.();
      } finally {
        busyRef.current = false;
      }
    },
    [refresh, user?.id],
  );

  const requestDelete = useCallback(
    (id: string, options?: DeleteCompletedWorkoutOptions) => {
      confirmDeleteCompletedWorkout(
        () => {
          executeDelete(id, options?.onDeleted).catch(() => {});
        },
        options?.onCancel,
      );
    },
    [executeDelete],
  );

  return { requestDelete };
}
