/**
 * Compact History summary stats.
 *
 * Period windows are calendar-based (this week / month / year / all time).
 * Distance, duration, and workout-count rules match the existing Stats
 * calculations: running distance only, duration and workout count from
 * every saved activity.
 */

import type { CompletedWorkout } from '../workout/workoutTypes';
import { resolveActivityType } from '../workout/activityType';
import { toDateKey } from '../workout/calendarDate';

export type HistoryPeriod = 'week' | 'month' | 'year' | 'allTime';
export type StatsPeriod = '7D' | '4W' | '3M' | '1Y';

export const HISTORY_PERIODS: { key: HistoryPeriod; label: string }[] = [
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'year', label: 'This year' },
  { key: 'allTime', label: 'All time' },
];

export interface HistorySummary {
  distanceMeters: number;
  durationMs: number;
  workoutCount: number;
}

export interface VolumeBucket {
  key: string;
  label: string;
  durationMs: number;
}

export interface PeriodBounds {
  startMs: number | null;
  endMs: number | null;
}

const ALL_TIME_YEARLY_MONTHS = 24;

/** Monday-start week, matching the existing Stats weekly chart. */
export function startOfLocalWeek(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

export function startOfLocalMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

export function startOfLocalYear(date: Date): Date {
  return new Date(date.getFullYear(), 0, 1, 0, 0, 0, 0);
}

export function periodBounds(period: HistoryPeriod, now: Date = new Date()): PeriodBounds {
  if (period === 'allTime') return { startMs: null, endMs: null };
  if (period === 'week') {
    const start = startOfLocalWeek(now);
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    return { startMs: start.getTime(), endMs: end.getTime() };
  }
  if (period === 'month') {
    const start = startOfLocalMonth(now);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0);
    return { startMs: start.getTime(), endMs: end.getTime() };
  }
  const start = startOfLocalYear(now);
  const end = new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
  return { startMs: start.getTime(), endMs: end.getTime() };
}

export function entriesInPeriod(
  history: CompletedWorkout[],
  period: HistoryPeriod,
  now: Date = new Date(),
): CompletedWorkout[] {
  const { startMs, endMs } = periodBounds(period, now);
  if (startMs == null || endMs == null) return history;
  return history.filter((entry) => entry.completedAt >= startMs && entry.completedAt < endMs);
}

/**
 * Same inclusion rules as Stats: running mileage only, duration and
 * workout count from every saved activity (including indoor cycling).
 */
export function computeHistorySummary(entries: CompletedWorkout[]): HistorySummary {
  let distanceMeters = 0;
  let durationMs = 0;
  for (const entry of entries) {
    durationMs += entry.totalDurationMs;
    if (resolveActivityType(entry.activityType) === 'running') {
      distanceMeters += entry.totalDistanceMeters ?? 0;
    }
  }
  return { distanceMeters, durationMs, workoutCount: entries.length };
}

export function formatSummaryDuration(ms: number): string {
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function periodEmptyLabel(period: HistoryPeriod): string {
  switch (period) {
    case 'week':
      return 'No workouts this week';
    case 'month':
      return 'No workouts this month';
    case 'year':
      return 'No workouts this year';
    case 'allTime':
    default:
      return 'No workouts yet';
  }
}

/** Closest existing Stats period for a History summary selection. */
export function statsPeriodForHistory(period: HistoryPeriod | string | undefined): StatsPeriod {
  switch (period) {
    case 'week':
      return '7D';
    case 'month':
      return '4W';
    case 'year':
    case 'allTime':
      return '1Y';
    default:
      return '7D';
  }
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 0, 0, 0, 0);
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short' }).replace(/\.$/, '');
}

function yearLabel(date: Date): string {
  return String(date.getFullYear());
}

function weekdayShort(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'narrow' });
}

export function buildVolumeChart(
  history: CompletedWorkout[],
  period: HistoryPeriod,
  now: Date = new Date(),
): VolumeBucket[] {
  const inPeriod = entriesInPeriod(history, period, now);

  if (period === 'week') {
    const start = startOfLocalWeek(now);
    const buckets: VolumeBucket[] = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);
      const key = toDateKey(day);
      buckets.push({ key, label: weekdayShort(day), durationMs: 0 });
    }
    const index = new Map(buckets.map((bucket, i) => [bucket.key, i]));
    for (const entry of inPeriod) {
      const key = toDateKey(new Date(entry.completedAt));
      const slot = index.get(key);
      if (slot != null) buckets[slot].durationMs += entry.totalDurationMs;
    }
    return buckets;
  }

  if (period === 'month') {
    const monthStart = startOfLocalMonth(now);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0);
    const buckets: VolumeBucket[] = [];
    let cursor = startOfLocalWeek(monthStart);
    while (cursor < monthEnd) {
      const weekEnd = new Date(cursor);
      weekEnd.setDate(cursor.getDate() + 7);
      const labelDate = cursor < monthStart ? monthStart : cursor;
      buckets.push({
        key: toDateKey(cursor),
        label: String(labelDate.getDate()),
        durationMs: 0,
      });
      cursor = weekEnd;
    }
    for (const entry of inPeriod) {
      const weekStart = startOfLocalWeek(new Date(entry.completedAt));
      const bucket = buckets.find((item) => item.key === toDateKey(weekStart));
      if (bucket) bucket.durationMs += entry.totalDurationMs;
    }
    return buckets;
  }

  if (period === 'year') {
    const year = now.getFullYear();
    const buckets: VolumeBucket[] = [];
    for (let month = 0; month < 12; month++) {
      const date = new Date(year, month, 1);
      buckets.push({
        key: `${year}-${String(month + 1).padStart(2, '0')}`,
        label: monthLabel(date),
        durationMs: 0,
      });
    }
    for (const entry of inPeriod) {
      const date = new Date(entry.completedAt);
      buckets[date.getMonth()].durationMs += entry.totalDurationMs;
    }
    return buckets;
  }

  if (inPeriod.length === 0) return [];

  let earliest = inPeriod[0].completedAt;
  for (const entry of inPeriod) {
    if (entry.completedAt < earliest) earliest = entry.completedAt;
  }
  const first = new Date(earliest);
  const monthSpan =
    (now.getFullYear() - first.getFullYear()) * 12 + (now.getMonth() - first.getMonth()) + 1;

  if (monthSpan > ALL_TIME_YEARLY_MONTHS) {
    const buckets: VolumeBucket[] = [];
    for (let year = first.getFullYear(); year <= now.getFullYear(); year++) {
      buckets.push({
        key: String(year),
        label: yearLabel(new Date(year, 0, 1)),
        durationMs: 0,
      });
    }
    const index = new Map(buckets.map((bucket, i) => [bucket.key, i]));
    for (const entry of inPeriod) {
      const slot = index.get(String(new Date(entry.completedAt).getFullYear()));
      if (slot != null) buckets[slot].durationMs += entry.totalDurationMs;
    }
    return buckets;
  }

  const buckets: VolumeBucket[] = [];
  let cursor = startOfLocalMonth(first);
  const last = startOfLocalMonth(now);
  while (cursor.getTime() <= last.getTime()) {
    buckets.push({
      key: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`,
      label: monthLabel(cursor),
      durationMs: 0,
    });
    cursor = addMonths(cursor, 1);
  }
  const index = new Map(buckets.map((bucket, i) => [bucket.key, i]));
  for (const entry of inPeriod) {
    const date = new Date(entry.completedAt);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const slot = index.get(key);
    if (slot != null) buckets[slot].durationMs += entry.totalDurationMs;
  }
  return buckets;
}

