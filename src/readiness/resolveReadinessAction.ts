/**
 * Resolution actions for readiness issues.
 *
 * Permission prompts run only after an intentional user tap. Returning from
 * Settings is handled by capability refresh, not by starting a workout.
 */

import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import {
  requestBackgroundLocationAccess,
  requestForegroundLocationAccess,
} from '../pace/locationPermission';
import { requestBluetoothAccess, retryHeartRateConnection } from '../heartRate/hrMonitor';
import type { ReadinessAction } from './types';

export async function openAppSettings(): Promise<void> {
  if (Platform.OS === 'ios') {
    await Linking.openURL('app-settings:');
    return;
  }
  await Linking.openSettings();
}

export async function resolveReadinessAction(
  action: ReadinessAction,
  helpers: {
    enableGpsTracking?: () => Promise<void> | void;
    editWorkout?: () => void;
    openHeartRate?: () => void;
  } = {},
): Promise<'requested' | 'opened' | 'handled' | 'unavailable'> {
  switch (action) {
    case 'requestForegroundLocation': {
      const access = await requestForegroundLocationAccess();
      if (access === 'granted') return 'requested';
      if (access === 'blocked') {
        await openAppSettings();
        return 'opened';
      }
      return 'requested';
    }
    case 'requestBackgroundLocation': {
      const foreground = await Location.getForegroundPermissionsAsync();
      if (!foreground.granted) {
        const access = await requestForegroundLocationAccess();
        if (access !== 'granted') {
          if (access === 'blocked') {
            await openAppSettings();
            return 'opened';
          }
          return 'requested';
        }
      }
      const granted = await requestBackgroundLocationAccess('preRun');
      if (!granted) {
        const background = await Location.getBackgroundPermissionsAsync();
        if (!background.canAskAgain) {
          await openAppSettings();
          return 'opened';
        }
      }
      return 'requested';
    }
    case 'openAppSettings':
    case 'openLocationSettings':
    case 'openNotificationSettings':
      await openAppSettings();
      return 'opened';
    case 'requestBluetooth': {
      const status = await requestBluetoothAccess();
      if (status === 'ready') {
        await retryHeartRateConnection();
        return 'requested';
      }
      if (status === 'unauthorized' || status === 'off') {
        await openAppSettings();
        return 'opened';
      }
      return 'unavailable';
    }
    case 'connectHeartRateMonitor':
      helpers.openHeartRate?.();
      await retryHeartRateConnection();
      return 'handled';
    case 'enableGpsTracking':
      await helpers.enableGpsTracking?.();
      return 'handled';
    case 'editWorkout':
      helpers.editWorkout?.();
      return 'handled';
    default:
      return 'unavailable';
  }
}
