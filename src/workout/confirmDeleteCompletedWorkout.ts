import { Alert } from 'react-native';
import { DELETE_WORKOUT_COPY } from './deleteCompletedWorkout';

export function confirmDeleteCompletedWorkout(
  onConfirm: () => void,
  onCancel?: () => void,
): void {
  Alert.alert(
    DELETE_WORKOUT_COPY.title,
    DELETE_WORKOUT_COPY.message,
    [
      { text: DELETE_WORKOUT_COPY.cancel, style: 'cancel', onPress: onCancel },
      { text: DELETE_WORKOUT_COPY.confirm, style: 'destructive', onPress: onConfirm },
    ],
    { cancelable: true, onDismiss: onCancel },
  );
}

export function showDeleteCompletedWorkoutError(onRetry: () => void): void {
  Alert.alert(DELETE_WORKOUT_COPY.errorTitle, DELETE_WORKOUT_COPY.errorMessage, [
    { text: DELETE_WORKOUT_COPY.cancel, style: 'cancel' },
    { text: DELETE_WORKOUT_COPY.retry, onPress: onRetry },
  ]);
}
