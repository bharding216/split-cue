/**
 * History feed helpers for completed activities.
 *
 * A completed activity is one saved execution. Repeated runs of the same
 * workout stay as separate entries. Saved templates and scheduled workouts
 * are not part of this list.
 */

import type { CompletedWorkout } from './workoutTypes';
import { formatTime, METERS_PER_MILE } from './workoutTypes';
import {
  activityLabel,
  classificationLabel,
  getClassificationCapabilities,
  resolveWorkoutClassification,
  type WorkoutClassification,
} from './activityType';
import { toDateKey, addDateKeyDays, formatWeekdayLong } from './calendarDate';
import type { PaceUnit } from '../pace/paceTypes';
import { formatDistance, formatPace } from '../units/format';

export interface HistoryFeedItem {
  id: string;
  workoutName: string;
  completedAt: number;
  totalDurationMs: number;
  totalDistanceMeters?: number;
  activityType: WorkoutClassification;
  avgHeartRate: number | null;
}

export interface HistoryFeedSection {
  title: string;
  dateKey: string;
  data: HistoryFeedItem[];
}

/** Saved executions only — keep every run, including repeats and early finishes. */
export function eligibleCompletedActivities(history: CompletedWorkout[]): CompletedWorkout[] {
  const seen = new Set<string>();
  const unique: CompletedWorkout[] = [];
  for (const entry of history) {
    if (!entry?.id || seen.has(entry.id)) continue;
    seen.add(entry.id);
    unique.push(entry);
  }
  unique.sort((a, b) => b.completedAt - a.completedAt || a.id.localeCompare(b.id));
  return unique;
}

export function toHistoryFeedItem(entry: CompletedWorkout): HistoryFeedItem {
  const avg = entry.heartRate?.avg;
  return {
    id: entry.id,
    workoutName: entry.workoutName,
    completedAt: entry.completedAt,
    totalDurationMs: entry.totalDurationMs,
    totalDistanceMeters: entry.totalDistanceMeters,
    activityType: resolveWorkoutClassification(entry.activityType),
    avgHeartRate: avg != null && avg > 0 ? avg : null,
  };
}

export function historyActivityName(item: Pick<HistoryFeedItem, 'workoutName' | 'activityType'>): string {
  const name = item.workoutName?.trim();
  if (name) return name;
  return classificationLabel(item.activityType);
}

export function historyDateHeading(dateKey: string, now: Date = new Date()): string {
  const today = toDateKey(now);
  if (dateKey === today) return 'Today';
  if (dateKey === addDateKeyDays(today, -1)) return 'Yesterday';

  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  const weekday = formatWeekdayLong(dateKey);
  const monthDay = date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  if (year !== now.getFullYear()) {
    return `${weekday}, ${monthDay}, ${year}`;
  }
  return `${weekday}, ${monthDay}`;
}

export function groupHistoryByDate(
  items: HistoryFeedItem[],
  now: Date = new Date(),
): HistoryFeedSection[] {
  const groups = new Map<string, HistoryFeedItem[]>();
  for (const item of items) {
    const key = toDateKey(new Date(item.completedAt));
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  return Array.from(groups.entries()).map(([dateKey, data]) => ({
    title: historyDateHeading(dateKey, now),
    dateKey,
    data,
  }));
}

function paceMinPerMile(distanceMeters: number, durationMs: number): number | null {
  if (distanceMeters <= 0 || durationMs <= 0) return null;
  const mps = distanceMeters / (durationMs / 1000);
  if (mps < 0.3) return null;
  return METERS_PER_MILE / mps / 60;
}

/** Concise metrics line; unavailable values are omitted rather than shown as zero. */
export function historyActivityMetrics(item: HistoryFeedItem, paceUnit: PaceUnit): string {
  const parts: string[] = [];
  const capabilities = getClassificationCapabilities(item.activityType);
  const duration = formatTime(Math.floor(item.totalDurationMs / 1000));
  const distance = item.totalDistanceMeters ?? 0;

  if (capabilities.supportsDistance && distance > 0) {
    parts.push(formatDistance(distance, paceUnit));
  }
  if (item.totalDurationMs > 0) {
    parts.push(duration);
  }
  if (capabilities.supportsPace && distance > 0) {
    const pace = paceMinPerMile(distance, item.totalDurationMs);
    if (pace != null) parts.push(formatPace(pace, paceUnit));
  }
  if (!capabilities.supportsDistance && item.avgHeartRate != null) {
    parts.push(`${Math.round(item.avgHeartRate)} bpm`);
  } else if (capabilities.supportsHeartRate && distance <= 0 && item.avgHeartRate != null) {
    parts.push(`${Math.round(item.avgHeartRate)} bpm`);
  }

  return parts.join(' · ');
}

export function buildHistoryFeed(
  history: CompletedWorkout[],
  now: Date = new Date(),
): HistoryFeedSection[] {
  return groupHistoryByDate(eligibleCompletedActivities(history).map(toHistoryFeedItem), now);
}
