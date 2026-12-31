/**
 * Pure workout readiness evaluation.
 *
 * Compares the current workout, user preferences, and a device capability
 * snapshot. Does not request permissions, start GPS, or create a session.
 */

import { getActivityCapabilities, resolveActivityType } from '../workout/activityType';
import type { AppSettings, WorkoutDefinition } from '../workout/workoutTypes';
import type {
  DeviceCapabilities,
  ReadinessIssue,
  WorkoutReadiness,
} from './types';
import {
  gpsTrackingExpected,
  heartRateIsRelevant,
  workoutRequiresDistance,
} from './workoutRequirements';

export interface ReadinessEvaluationInput {
  workout: WorkoutDefinition;
  settings: AppSettings;
  capabilities: DeviceCapabilities;
  /**
   * When a supported non-GPS distance source is available, distance workouts
   * can proceed without location. Currently unused by production activities.
   */
  alternativeDistanceSourceAvailable?: boolean;
}

const ISSUE_ORDER: Record<ReadinessIssue['severity'], number> = {
  blocking: 0,
  warning: 1,
  info: 2,
};

function locationForegroundDenied(capabilities: DeviceCapabilities): boolean {
  const fg = capabilities.location.foreground;
  return fg === 'denied' || fg === 'blocked';
}

function locationChecking(capabilities: DeviceCapabilities): boolean {
  if (capabilities.status === 'checking') return true;
  const loc = capabilities.location;
  return (
    loc.foreground === 'checking' ||
    loc.servicesEnabled == null ||
    loc.precise === 'checking' ||
    (loc.requiresAlwaysForLockedScreen && loc.background === 'checking')
  );
}

function lockedScreenTrackingAvailable(capabilities: DeviceCapabilities): boolean {
  const loc = capabilities.location;
  if (!loc.lockedScreenTrackingSupported) return false;
  if (loc.foreground !== 'granted') return false;
  if (loc.requiresAlwaysForLockedScreen) return loc.background === 'granted';
  return true;
}

function distanceSourceAvailable(input: ReadinessEvaluationInput): boolean {
  if (input.alternativeDistanceSourceAvailable) return true;
  const { workout, settings, capabilities } = input;
  const gpsExpected = gpsTrackingExpected(workout, settings);
  if (!gpsExpected) return false;
  if (capabilities.location.servicesEnabled === false) return false;
  return capabilities.location.foreground === 'granted';
}

function gpsIssues(input: ReadinessEvaluationInput): ReadinessIssue[] {
  const { workout, settings, capabilities } = input;
  const activity = getActivityCapabilities(resolveActivityType(workout.activityType));
  if (!activity.supportsGps) return [];

  const distanceRequired = workoutRequiresDistance(workout);
  const gpsOn = settings.paceTrackingEnabled;
  const trackingRelevant = gpsOn || distanceRequired;
  if (!trackingRelevant) return [];

  if (!gpsOn && distanceRequired && !input.alternativeDistanceSourceAvailable) {
    return [
      {
        id: 'location.gps_disabled_distance',
        category: 'location',
        severity: 'blocking',
        title: 'GPS tracking is off',
        description:
          'This workout uses distance to advance between intervals. Turn on GPS tracking or change the workout before starting.',
        actionLabel: 'Turn on GPS tracking',
        actionType: 'enableGpsTracking',
      },
    ];
  }

  if (!gpsOn) return [];

  if (locationChecking(capabilities)) return [];

  const loc = capabilities.location;
  const blockingIfNoDistance = distanceRequired && !input.alternativeDistanceSourceAvailable;

  if (loc.servicesEnabled === false) {
    return [
      {
        id: 'location.services_off',
        category: 'location',
        severity: blockingIfNoDistance ? 'blocking' : 'warning',
        title: 'Location services are off',
        description:
          'Turn on your device\'s location services to track your pace, distance, and route.',
        actionLabel: 'Open settings',
        actionType: 'openLocationSettings',
      },
    ];
  }

  if (locationForegroundDenied(capabilities) || loc.foreground === 'undetermined') {
    const blocked = loc.foreground === 'blocked';
    return [
      {
        id: 'location.foreground_denied',
        category: 'location',
        severity: blockingIfNoDistance ? 'blocking' : 'warning',
        title: blockingIfNoDistance ? 'Location access required' : 'Location access disabled',
        description: blockingIfNoDistance
          ? 'This workout uses distance to advance between intervals. Enable location access or change your workout configuration before starting.'
          : 'SplitCue can\'t track your pace, distance, or route without location access.',
        actionLabel: blocked ? 'Open settings' : 'Enable location access',
        actionType: blocked ? 'openAppSettings' : 'requestForegroundLocation',
      },
    ];
  }

  const issues: ReadinessIssue[] = [];

  if (!lockedScreenTrackingAvailable(capabilities)) {
    const alwaysNeeded = loc.requiresAlwaysForLockedScreen;
    const canAskAlways = loc.canAskBackground === true && loc.background !== 'blocked';
    issues.push({
      id: 'location.locked_screen',
      category: 'location',
      severity: 'warning',
      title: 'GPS will pause when your screen locks',
      description: alwaysNeeded
        ? 'SplitCue will stop tracking your pace, distance, and route when you lock your screen or switch apps. Allow Always location access so tracking can continue in your pocket.'
        : 'SplitCue will stop tracking your pace, distance, and route when you lock your screen or switch apps.',
      actionLabel: 'Fix location access',
      actionType: alwaysNeeded && canAskAlways ? 'requestBackgroundLocation' : 'openAppSettings',
    });
  }

  if (loc.precise === 'reduced') {
    issues.push({
      id: 'location.precise_off',
      category: 'location',
      severity: 'warning',
      title: 'GPS accuracy is limited',
      description:
        'Enable Precise Location for more accurate pace, distance, and route tracking.',
      actionLabel: 'Open settings',
      actionType: 'openAppSettings',
    });
  }

  return issues;
}

function heartRateIssues(input: ReadinessEvaluationInput): ReadinessIssue[] {
  const { workout, settings, capabilities } = input;
  if (!heartRateIsRelevant(workout, settings)) return [];

  const bt = capabilities.bluetooth.status;
  const hr = capabilities.heartRate;
  if (bt === 'checking' || hr.paired == null || hr.connection === 'checking') return [];

  if (bt === 'unauthorized') {
    return [
      {
        id: 'bluetooth.unauthorized',
        category: 'bluetooth',
        severity: 'warning',
        title: 'Bluetooth access is off',
        description:
          'SplitCue needs Bluetooth to connect to your heart rate monitor. Heart rate guidance will be unavailable until access is allowed.',
        actionLabel: 'Allow Bluetooth',
        actionType: 'requestBluetooth',
      },
    ];
  }

  if (bt === 'off') {
    return [
      {
        id: 'bluetooth.off',
        category: 'bluetooth',
        severity: 'warning',
        title: 'Bluetooth is off',
        description:
          'Turn on Bluetooth to connect your heart rate monitor for this workout.',
        actionLabel: 'Connect monitor',
        actionType: 'connectHeartRateMonitor',
      },
    ];
  }

  if (bt === 'unsupported') {
    return [
      {
        id: 'bluetooth.unsupported',
        category: 'bluetooth',
        severity: 'warning',
        title: 'Bluetooth is unavailable',
        description:
          'This device can\'t connect to a heart rate monitor. The workout can still run without heart rate guidance.',
      },
    ];
  }

  if (hr.connection === 'connecting') return [];

  if (!hr.paired || hr.connection === 'off' || hr.connection === 'lost') {
    return [
      {
        id: 'heartRate.disconnected',
        category: 'heartRate',
        severity: 'warning',
        title: 'Heart rate monitor disconnected',
        description:
          'Connect your heart rate monitor to receive heart rate guidance during this workout.',
        actionLabel: 'Connect monitor',
        actionType: 'connectHeartRateMonitor',
      },
    ];
  }

  if (hr.connection === 'connected' && hr.noReadings) {
    return [
      {
        id: 'heartRate.no_readings',
        category: 'heartRate',
        severity: 'warning',
        title: 'Heart rate data unavailable',
        description:
          'The monitor is connected, but SplitCue isn\'t receiving heart rate readings yet. Check the strap fit or reconnect.',
        actionLabel: 'Connect monitor',
        actionType: 'connectHeartRateMonitor',
      },
    ];
  }

  return [];
}

function audioIssues(input: ReadinessEvaluationInput): ReadinessIssue[] {
  // Media volume and silent-switch state cannot be read reliably with the
  // current audio stack. Silent mode is an intentional user choice.
  if (input.settings.audioCueMode === 'silent') return [];
  return [];
}

export function evaluateWorkoutReadiness(input: ReadinessEvaluationInput): WorkoutReadiness {
  const { workout, settings, capabilities } = input;
  const activity = getActivityCapabilities(resolveActivityType(workout.activityType));
  const needsLocationCheck =
    activity.supportsGps &&
    (settings.paceTrackingEnabled || workoutRequiresDistance(workout));
  const needsHeartRateCheck = heartRateIsRelevant(workout, settings);

  if (capabilities.status === 'checking') {
    return { status: 'checking', issues: [], canStart: false };
  }
  if (needsLocationCheck && locationChecking(capabilities) && settings.paceTrackingEnabled) {
    return { status: 'checking', issues: [], canStart: false };
  }
  if (needsHeartRateCheck && (capabilities.bluetooth.status === 'checking' || capabilities.heartRate.paired == null)) {
    return { status: 'checking', issues: [], canStart: false };
  }

  const issues = [
    ...gpsIssues(input),
    ...heartRateIssues(input),
    ...audioIssues(input),
  ].sort((a, b) => ISSUE_ORDER[a.severity] - ISSUE_ORDER[b.severity]);

  const blocked = issues.some((issue) => issue.severity === 'blocking');
  const warned = issues.some((issue) => issue.severity === 'warning');

  if (blocked) return { status: 'blocked', issues, canStart: false };
  if (warned) return { status: 'warning', issues, canStart: true };
  return { status: 'ready', issues, canStart: true };
}

export function settingsLocationStatus(
  capabilities: DeviceCapabilities,
  gpsEnabled: boolean,
): {
  kind: 'off' | 'checking' | 'healthy' | 'limited' | 'unavailable';
  title?: string;
  description?: string;
  actionLabel?: string;
  actionType?: ReadinessIssue['actionType'];
} {
  if (!gpsEnabled) return { kind: 'off' };
  if (capabilities.status === 'checking' || locationChecking(capabilities)) {
    return { kind: 'checking' };
  }

  const loc = capabilities.location;
  if (loc.servicesEnabled === false) {
    return {
      kind: 'unavailable',
      title: 'Location services are off',
      description: 'Turn on your device\'s location services to track your pace, distance, and route.',
      actionLabel: 'Open settings',
      actionType: 'openLocationSettings',
    };
  }
  if (loc.foreground !== 'granted') {
    const blocked = loc.foreground === 'blocked' || loc.canAskForeground === false;
    return {
      kind: 'unavailable',
      title: 'Location access disabled',
      description: 'SplitCue can\'t track your pace, distance, or route.',
      actionLabel: blocked ? 'Open device settings' : 'Enable location access',
      actionType: blocked ? 'openAppSettings' : 'requestForegroundLocation',
    };
  }
  if (!lockedScreenTrackingAvailable(capabilities) || loc.precise === 'reduced') {
    if (!lockedScreenTrackingAvailable(capabilities)) {
      return {
        kind: 'limited',
        title: 'Limited GPS tracking',
        description:
          'Pace and distance tracking will pause when you lock your screen or switch apps.',
        actionLabel: 'Fix location access',
        actionType:
          loc.requiresAlwaysForLockedScreen && loc.canAskBackground
            ? 'requestBackgroundLocation'
            : 'openAppSettings',
      };
    }
    return {
      kind: 'limited',
      title: 'GPS accuracy is limited',
      description: 'Enable Precise Location for more accurate pace, distance, and route tracking.',
      actionLabel: 'Open settings',
      actionType: 'openAppSettings',
    };
  }
  return {
    kind: 'healthy',
    title: 'Tracking available with screen locked',
  };
}

export function unacknowledgedIssues(
  issues: ReadinessIssue[],
  acknowledgedIds: ReadonlySet<string>,
): ReadinessIssue[] {
  return issues.filter(
    (issue) => issue.severity === 'blocking' || !acknowledgedIds.has(issue.id),
  );
}

export function distanceSourceReady(input: ReadinessEvaluationInput): boolean {
  if (!workoutRequiresDistance(input.workout)) return true;
  return distanceSourceAvailable(input);
}
