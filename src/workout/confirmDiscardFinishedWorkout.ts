import { Alert } from 'react-native';
import {
  DISCARD_WORKOUT_COPY,
  discardConfirmationMessage,
} from './discardFinishedWorkout';

export function confirmDiscardFinishedWorkout(
  alreadyExported: boolean,
  onConfirm: () => void,
  onCancel?: () => void,
): void {
  Alert.alert(
    DISCARD_WORKOUT_COPY.title,
    discardConfirmationMessage(alreadyExported),
    [
      { text: DISCARD_WORKOUT_COPY.keep, style: 'cancel', onPress: onCancel },
      { text: DISCARD_WORKOUT_COPY.confirm, style: 'destructive', onPress: onConfirm },
    ],
    { cancelable: true, onDismiss: onCancel },
  );
}

export function showDiscardFinishedWorkoutError(onRetry: () => void): void {
  Alert.alert(DISCARD_WORKOUT_COPY.errorTitle, DISCARD_WORKOUT_COPY.errorMessage, [
    { text: DISCARD_WORKOUT_COPY.cancel, style: 'cancel' },
    { text: DISCARD_WORKOUT_COPY.retry, onPress: onRetry },
  ]);
}
