/**
 * Local notification when a workout finishes in the background.
 *
 * Fires once per completed workout, only when the app is not in the
 * foreground. Tapping the notification opens the run details screen.
 * Silent by default — audio cues already announce completion.
 */

import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { PaceUnit } from '../pace/paceTypes';
import { formatTime, METERS_PER_MILE } from '../workout/workoutTypes';
import { formatDistance, formatPace } from '../units/format';
import { runDetailsHref } from '../navigation/runRoutes';

const CHANNEL_ID = 'workout_complete';

/** Notification identifier prefix, used by the global handler to suppress banners in the foreground. */
export const WORKOUT_COMPLETE_PREFIX = 'workout-complete-';

let channelReady = false;

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android' || channelReady) return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Workout complete',
    importance: Notifications.AndroidImportance.DEFAULT,
    description: 'Notification when a workout finishes in the background',
    sound: null,
  });
  channelReady = true;
}

/** Format "3.20 mi · 28:14 · 8:49/mi" or just "28:14" when no distance. */
function formatBody(
  totalDurationMs: number,
  totalDistanceMeters: number | undefined,
  paceUnit: PaceUnit,
): string {
  const time = formatTime(Math.round(totalDurationMs / 1000));

  if (!totalDistanceMeters || totalDistanceMeters < 10) return time;

  const dist = formatDistance(totalDistanceMeters, paceUnit);
  const speedMps = totalDistanceMeters / (totalDurationMs / 1000);
  const paceMinPerMile = speedMps > 0.3 ? METERS_PER_MILE / speedMps / 60 : null;
  const pace = paceMinPerMile != null ? formatPace(paceMinPerMile, paceUnit) : null;

  return pace ? `${dist} · ${time} · ${pace}` : `${dist} · ${time}`;
}

/** Prevent duplicate notifications for the same workout. */
const notifiedEntries = new Set<string>();

export interface WorkoutCompleteNotificationParams {
  entryId: string;
  workoutName: string;
  totalDurationMs: number;
  totalDistanceMeters?: number;
  paceUnit: PaceUnit;
}

/**
 * Send a local notification for a completed workout, unless the app is
 * in the foreground or the entry has already been notified.
 */
export async function notifyWorkoutComplete(
  params: WorkoutCompleteNotificationParams,
): Promise<void> {
  if (Platform.OS === 'web') return;
  if (AppState.currentState === 'active') return;
  if (notifiedEntries.has(params.entryId)) return;
  notifiedEntries.add(params.entryId);

  await ensureChannel();

  const body = formatBody(
    params.totalDurationMs,
    params.totalDistanceMeters,
    params.paceUnit,
  );

  const trigger = Platform.OS === 'android'
    ? {
        type: Notifications.SchedulableTriggerInputTypes.DATE as const,
        date: new Date(Date.now() + 200),
        channelId: CHANNEL_ID,
      }
    : null;

  await Notifications.scheduleNotificationAsync({
    identifier: `${WORKOUT_COMPLETE_PREFIX}${params.entryId}`,
    content: {
      title: 'Workout complete',
      body,
      data: { url: runDetailsHref(params.entryId, params.workoutName) },
      sound: false,
    },
    trigger,
  }).catch((e) => console.warn('Workout complete notification failed:', e));
}

/** Drop a completion notification after the athlete discards that workout. */
export async function dismissWorkoutCompleteNotification(entryId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const identifier = `${WORKOUT_COMPLETE_PREFIX}${entryId}`;
  await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => {});
  await Notifications.dismissNotificationAsync(identifier).catch(() => {});
}
