/**
 * Reads current device capabilities and OS permissions.
 *
 * Never prompts. Callers refresh this snapshot on focus, preference changes,
 * and when returning to the foreground.
 */

import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { isWorkoutSessionSupported } from '../../modules/workout-session';
import {
  getBluetoothStatus,
  getCurrentBpm,
  getHrConnection,
  getPairedHrDevice,
} from '../heartRate/hrMonitor';
import type {
  BluetoothCapabilityStatus,
  DeviceCapabilities,
  PermissionState,
  PreciseLocationState,
} from './types';

function permissionState(
  granted: boolean,
  canAskAgain: boolean,
  undetermined: boolean,
): PermissionState {
  if (granted) return 'granted';
  if (undetermined) return 'undetermined';
  return canAskAgain ? 'denied' : 'blocked';
}

function preciseState(
  foreground: Location.LocationPermissionResponse,
): PreciseLocationState {
  if (!foreground.granted) return 'unknown';
  if (Platform.OS === 'ios') {
    if (foreground.ios?.accuracy === 'reduced') return 'reduced';
    if (foreground.ios?.accuracy === 'full') return 'full';
    return 'unknown';
  }
  if (Platform.OS === 'android') {
    if (foreground.android?.accuracy === 'coarse') return 'reduced';
    if (foreground.android?.accuracy === 'fine') return 'full';
    return 'unknown';
  }
  return 'unknown';
}

function notificationsGranted(
  settings: Notifications.NotificationPermissionsStatus,
): boolean {
  if (Platform.OS === 'ios') {
    const status = settings.ios?.status;
    return (
      status === Notifications.IosAuthorizationStatus.AUTHORIZED ||
      status === Notifications.IosAuthorizationStatus.PROVISIONAL ||
      status === Notifications.IosAuthorizationStatus.EPHEMERAL
    );
  }
  return settings.granted;
}

export async function readDeviceCapabilities(): Promise<DeviceCapabilities> {
  const [
    servicesEnabled,
    foreground,
    background,
    bluetooth,
    paired,
    notificationPerms,
  ] = await Promise.all([
    Location.hasServicesEnabledAsync().catch(() => null),
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync().catch(() => null),
    getBluetoothStatus().catch(() => 'unknown' as const),
    getPairedHrDevice().catch(() => null),
    Platform.OS === 'web'
      ? Promise.resolve(null)
      : Notifications.getPermissionsAsync().catch(() => null),
  ]);

  const requiresAlways = Platform.OS === 'ios';
  const lockedScreenTrackingSupported =
    Platform.OS === 'android' ? isWorkoutSessionSupported : Platform.OS === 'ios';

  const foregroundState = permissionState(
    foreground.granted,
    foreground.canAskAgain,
    foreground.status === 'undetermined',
  );

  let backgroundState: DeviceCapabilities['location']['background'] = 'notApplicable';
  if (requiresAlways) {
    if (!background) backgroundState = 'checking';
    else {
      backgroundState = permissionState(
        background.granted,
        background.canAskAgain,
        background.status === 'undetermined',
      );
    }
  }

  const bluetoothStatus: BluetoothCapabilityStatus =
    bluetooth === 'unknown' ? 'unknown' : bluetooth;

  return {
    status: 'ready',
    location: {
      servicesEnabled,
      foreground: foregroundState,
      background: backgroundState,
      precise: preciseState(foreground),
      canAskForeground: foreground.canAskAgain,
      canAskBackground: background?.canAskAgain ?? null,
      lockedScreenTrackingSupported,
      requiresAlwaysForLockedScreen: requiresAlways,
    },
    bluetooth: { status: bluetoothStatus },
    heartRate: {
      paired: !!paired,
      connection: getHrConnection(),
      bpm: getCurrentBpm(),
      noReadings: false,
    },
    notifications: {
      granted: notificationPerms ? notificationsGranted(notificationPerms) : null,
      canAskAgain: notificationPerms?.canAskAgain ?? null,
    },
  };
}
