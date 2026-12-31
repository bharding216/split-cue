/**
 * Workout readiness types.
 *
 * Device capability snapshots stay separate from workout evaluation and UI.
 * Unknown, unavailable, checking, and denied are distinct states.
 */

export type ReadinessSeverity = 'info' | 'warning' | 'blocking';

export type ReadinessCategory =
  | 'location'
  | 'bluetooth'
  | 'heartRate'
  | 'audio'
  | 'notifications';

export type ReadinessAction =
  | 'requestForegroundLocation'
  | 'requestBackgroundLocation'
  | 'openAppSettings'
  | 'openLocationSettings'
  | 'requestBluetooth'
  | 'connectHeartRateMonitor'
  | 'enableGpsTracking'
  | 'editWorkout'
  | 'openNotificationSettings';

export type PermissionState =
  | 'checking'
  | 'undetermined'
  | 'granted'
  | 'denied'
  | 'blocked';

export type PreciseLocationState = 'checking' | 'unknown' | 'full' | 'reduced';

export type BluetoothCapabilityStatus =
  | 'checking'
  | 'unknown'
  | 'ready'
  | 'off'
  | 'unauthorized'
  | 'unsupported';

export type HeartRateConnectionState =
  | 'checking'
  | 'off'
  | 'connecting'
  | 'connected'
  | 'lost';

export interface LocationCapabilities {
  servicesEnabled: boolean | null;
  foreground: PermissionState;
  background: PermissionState | 'notApplicable';
  precise: PreciseLocationState;
  canAskForeground: boolean | null;
  canAskBackground: boolean | null;
  /** True when this build can keep GPS running with the screen locked. */
  lockedScreenTrackingSupported: boolean;
  /** iOS Always is required by the current tracking implementation. */
  requiresAlwaysForLockedScreen: boolean;
}

export interface BluetoothCapabilities {
  status: BluetoothCapabilityStatus;
}

export interface HeartRateCapabilities {
  paired: boolean | null;
  connection: HeartRateConnectionState;
  bpm: number | null;
  noReadings: boolean;
}

export interface NotificationCapabilities {
  granted: boolean | null;
  canAskAgain: boolean | null;
}

export interface DeviceCapabilities {
  status: 'checking' | 'ready';
  location: LocationCapabilities;
  bluetooth: BluetoothCapabilities;
  heartRate: HeartRateCapabilities;
  notifications: NotificationCapabilities;
}

export interface ReadinessIssue {
  id: string;
  category: ReadinessCategory;
  severity: ReadinessSeverity;
  title: string;
  description: string;
  actionLabel?: string;
  actionType?: ReadinessAction;
}

export interface WorkoutReadiness {
  status: 'checking' | 'ready' | 'warning' | 'blocked';
  issues: ReadinessIssue[];
  canStart: boolean;
}

export const CHECKING_LOCATION: LocationCapabilities = {
  servicesEnabled: null,
  foreground: 'checking',
  background: 'checking',
  precise: 'checking',
  canAskForeground: null,
  canAskBackground: null,
  lockedScreenTrackingSupported: false,
  requiresAlwaysForLockedScreen: false,
};

export const CHECKING_CAPABILITIES: DeviceCapabilities = {
  status: 'checking',
  location: CHECKING_LOCATION,
  bluetooth: { status: 'checking' },
  heartRate: {
    paired: null,
    connection: 'checking',
    bpm: null,
    noReadings: false,
  },
  notifications: {
    granted: null,
    canAskAgain: null,
  },
};
