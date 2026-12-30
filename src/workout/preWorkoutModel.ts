/**
 * Copy and readiness mapping for the pre-workout screen.
 * Readiness reflects live device state. Nothing here is simulated.
 */

import type { HrConnection } from '../heartRate/hrTypes';
import type { GpsReadinessStatus } from '../hooks/useGpsReadiness';
import type { LocationAccess } from '../pace/locationPermission';
import type { PaceUnit } from '../pace/paceTypes';
import { activityIcon, activityVerbs, getActivityCapabilities, resolveActivityType } from './activityType';
import { libraryWorkoutConfigSummary, libraryWorkoutTypeLabel } from './libraryWorkoutDisplay';
import { workoutNeedsGps } from './workoutNeedsGps';
import type { AppSettings, WorkoutDefinition } from './workoutTypes';

export type GpsIndicatorStatus =
  | 'acquiring'
  | 'ready'
  | 'unavailable'
  | 'permission_required';

export type HeartRateIndicatorStatus = 'connecting' | 'connected' | 'not_connected';

export interface PreWorkoutOverview {
  title: string;
  icon: string;
  name: string;
  primaryTarget: string | null;
  typeLabel: string;
  environmentLabel: string;
  summary: string;
}

export interface GpsReadinessView {
  visible: boolean;
  status: GpsIndicatorStatus | null;
  label: string;
  detail: string | null;
  canStart: boolean;
  recovery: 'allow' | 'settings' | null;
}

export interface HeartRateReadinessView {
  visible: boolean;
  status: HeartRateIndicatorStatus;
  label: string;
}

export interface AudioReadinessView {
  visible: boolean;
  on: boolean;
  label: string;
}

export function preWorkoutTitle(workout: WorkoutDefinition): string {
  const activity = resolveActivityType(workout.activityType);
  return activity === 'indoor_cycling' ? 'Ready to ride' : 'Ready to run';
}

export function preWorkoutOverview(
  workout: WorkoutDefinition,
  unit: PaceUnit,
): PreWorkoutOverview {
  const activity = resolveActivityType(workout.activityType);
  const typeLabel = libraryWorkoutTypeLabel(workout);
  const environmentLabel = activity === 'indoor_cycling' ? 'Indoor bike' : 'Outdoor run';
  const summary = libraryWorkoutConfigSummary(workout, unit);
  const primaryTarget =
    summary && summary !== typeLabel ? summary : libraryWorkoutConfigSummary(workout, unit);

  return {
    title: preWorkoutTitle(workout),
    icon: activityIcon(activity),
    name: workout.name.trim() || activityVerbs(activity).noun,
    primaryTarget: primaryTarget || null,
    typeLabel,
    environmentLabel,
    summary: [typeLabel, environmentLabel].filter((part, index, all) => all.indexOf(part) === index).join(' · '),
  };
}

export function gpsReadinessView(input: {
  workout: WorkoutDefinition;
  settings: AppSettings;
  locationAccess: LocationAccess | null;
  gpsStatus: GpsReadinessStatus;
}): GpsReadinessView {
  if (!workoutNeedsGps(input.workout, input.settings)) {
    return {
      visible: false,
      status: null,
      label: '',
      detail: null,
      canStart: true,
      recovery: null,
    };
  }

  if (input.locationAccess == null) {
    return {
      visible: true,
      status: 'acquiring',
      label: 'Acquiring signal',
      detail: null,
      canStart: false,
      recovery: null,
    };
  }

  if (input.locationAccess === 'askable' || input.locationAccess === 'blocked') {
    return {
      visible: true,
      status: 'permission_required',
      label: 'Permission required',
      detail:
        input.locationAccess === 'blocked'
          ? 'Turn on location in Settings to record pace and distance. You can still start.'
          : 'Location is needed to record pace and distance.',
      canStart: true,
      recovery: input.locationAccess === 'blocked' ? 'settings' : 'allow',
    };
  }

  if (input.gpsStatus === 'ready') {
    return {
      visible: true,
      status: 'ready',
      label: 'Ready',
      detail: null,
      canStart: true,
      recovery: null,
    };
  }

  if (input.gpsStatus === 'off') {
    return {
      visible: true,
      status: 'unavailable',
      label: 'Unavailable',
      detail: 'GPS is not available right now. Pace and distance may be less accurate.',
      canStart: true,
      recovery: null,
    };
  }

  return {
    visible: true,
    status: 'acquiring',
    label: 'Acquiring signal',
    detail: 'You can start now. Pace may take a moment to settle.',
    canStart: true,
    recovery: null,
  };
}

export function heartRateReadinessView(input: {
  workout: WorkoutDefinition;
  devicePaired: boolean | undefined;
  connection: HrConnection;
}): HeartRateReadinessView {
  const capabilities = getActivityCapabilities(resolveActivityType(input.workout.activityType));
  if (!capabilities.supportsHeartRate) {
    return { visible: false, status: 'not_connected', label: '' };
  }

  if (input.devicePaired === undefined) {
    return { visible: true, status: 'connecting', label: 'Connecting' };
  }
  if (!input.devicePaired || input.connection === 'off') {
    return { visible: true, status: 'not_connected', label: 'Not connected' };
  }
  if (input.connection === 'connected') {
    return { visible: true, status: 'connected', label: 'Connected' };
  }
  return { visible: true, status: 'connecting', label: 'Connecting' };
}

export function audioReadinessView(settings: AppSettings): AudioReadinessView {
  const on = settings.audioCueMode !== 'silent';
  return {
    visible: true,
    on,
    label: on ? 'On' : 'Off',
  };
}

export function editWorkoutDestination(workout: WorkoutDefinition, source?: string): string | { pathname: string; params: { id: string } } {
  if (resolveActivityType(workout.activityType) === 'indoor_cycling' && source === 'quick_start') {
    return '/workout/indoor-bike';
  }
  return { pathname: '/workout/configure', params: { id: workout.id } };
}
