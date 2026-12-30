/**
 * Recurrence rules, occurrence generation, and human-readable summaries.
 *
 * A saved workout is what the athlete wants to do. A recurrence is when
 * they intend to do it. Occurrences are generated for a requested date
 * range instead of stored as individual future records.
 */

import type { WorkoutDefinition } from './workoutTypes';
import {
  addDateKeyDays,
  compareDateKeys,
  daysBetweenDateKeys,
  formatMonthDay,
  formatWeekdayLong,
  formatWeekdayShort,
  isDateKey,
  startOfWeekSunday,
  weekdayFromDateKey,
} from './calendarDate';

export type RecurrenceFrequency = 'daily' | 'weekly';
export type RecurrencePreset = 'never' | 'daily' | 'weekly' | 'biweekly' | 'custom';
export type OccurrenceExceptionType = 'modified' | 'cancelled' | 'completed';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  /** Sunday = 0 … Saturday = 6. Required for weekly schedules. */
  weekdays?: number[];
  startDate: string;
  endDate?: string;
}

export interface WorkoutRecurrence {
  id: string;
  userId: string;
  planId: string;
  workoutId?: string;
  workoutData: WorkoutDefinition;
  startDate: string;
  endDate?: string;
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays?: number[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkoutOccurrenceException {
  id: string;
  recurrenceId: string;
  userId: string;
  originalDate: string;
  type: OccurrenceExceptionType;
  scheduledDate?: string;
  workoutOverrides?: WorkoutDefinition;
  completedWorkoutId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecurrenceDraft {
  preset: RecurrencePreset;
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays: number[];
  startDate: string;
  endDate?: string;
}

export const OCCURRENCE_ID_PREFIX = 'rec:';
export const WEEKDAY_ORDER = [0, 1, 2, 3, 4, 5, 6] as const;
export const DEFAULT_GENERATION_PAST_DAYS = 400;
export const DEFAULT_GENERATION_FUTURE_DAYS = 800;

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function generateUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function occurrenceId(recurrenceId: string, originalDate: string): string {
  return `${OCCURRENCE_ID_PREFIX}${recurrenceId}:${originalDate}`;
}

export function parseOccurrenceId(
  id: string,
): { recurrenceId: string; originalDate: string } | null {
  if (!id.startsWith(OCCURRENCE_ID_PREFIX)) return null;
  const rest = id.slice(OCCURRENCE_ID_PREFIX.length);
  if (rest.length < 12) return null;
  const originalDate = rest.slice(-10);
  const separator = rest.slice(-11, -10);
  if (separator !== ':' || !isDateKey(originalDate)) return null;
  const recurrenceId = rest.slice(0, -11);
  if (!recurrenceId) return null;
  return { recurrenceId, originalDate };
}

export function isRecurringOccurrenceId(id: string | null | undefined): boolean {
  return !!id && parseOccurrenceId(id) != null;
}

export function snapshotWorkoutForSchedule(workout: WorkoutDefinition): WorkoutDefinition {
  return {
    id: workout.id,
    name: workout.name,
    category: workout.category,
    origin: workout.origin,
    blocks: workout.blocks ?? [],
    targetDistanceMeters: workout.targetDistanceMeters,
    activityType: workout.activityType,
    createdAt: workout.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  };
}

export function uniqueSortedWeekdays(weekdays: number[] | undefined): number[] {
  return [...new Set((weekdays ?? []).filter((day) => day >= 0 && day <= 6))].sort((a, b) => a - b);
}

export function normalizeRecurrenceRule(rule: RecurrenceRule): RecurrenceRule {
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  if (rule.frequency === 'daily') {
    return {
      frequency: 'daily',
      interval,
      startDate: rule.startDate,
      endDate: rule.endDate,
    };
  }
  const weekdays = uniqueSortedWeekdays(
    rule.weekdays?.length ? rule.weekdays : [weekdayFromDateKey(rule.startDate)],
  );
  return {
    frequency: 'weekly',
    interval,
    weekdays,
    startDate: rule.startDate,
    endDate: rule.endDate,
  };
}

export function ruleFromRecurrence(recurrence: WorkoutRecurrence): RecurrenceRule {
  return normalizeRecurrenceRule({
    frequency: recurrence.frequency,
    interval: recurrence.interval,
    weekdays: recurrence.weekdays,
    startDate: recurrence.startDate,
    endDate: recurrence.endDate,
  });
}

export function defaultDraft(startDate: string): RecurrenceDraft {
  return {
    preset: 'never',
    frequency: 'weekly',
    interval: 1,
    weekdays: [weekdayFromDateKey(startDate)],
    startDate,
  };
}

export function draftFromRule(rule: RecurrenceRule | null | undefined, startDate: string): RecurrenceDraft {
  if (!rule) return defaultDraft(startDate);
  const normalized = normalizeRecurrenceRule({ ...rule, startDate: rule.startDate || startDate });
  return {
    preset: presetFromRule(normalized),
    frequency: normalized.frequency,
    interval: normalized.interval,
    weekdays: normalized.weekdays ?? [weekdayFromDateKey(normalized.startDate)],
    startDate: normalized.startDate,
    endDate: normalized.endDate,
  };
}

export function presetFromRule(rule: RecurrenceRule): RecurrencePreset {
  const normalized = normalizeRecurrenceRule(rule);
  if (normalized.frequency === 'daily' && normalized.interval === 1) return 'daily';
  if (normalized.frequency === 'weekly' && normalized.interval === 1 && (normalized.weekdays?.length ?? 0) <= 1) {
    return 'weekly';
  }
  if (
    normalized.frequency === 'weekly' &&
    normalized.interval === 2 &&
    (normalized.weekdays?.length ?? 0) <= 1
  ) {
    return 'biweekly';
  }
  return 'custom';
}

export function ruleFromDraft(draft: RecurrenceDraft): RecurrenceRule | null {
  if (draft.preset === 'never') return null;
  if (draft.preset === 'daily') {
    return normalizeRecurrenceRule({
      frequency: 'daily',
      interval: 1,
      startDate: draft.startDate,
      endDate: draft.endDate,
    });
  }
  if (draft.preset === 'weekly') {
    return normalizeRecurrenceRule({
      frequency: 'weekly',
      interval: 1,
      weekdays: draft.weekdays.length ? draft.weekdays : [weekdayFromDateKey(draft.startDate)],
      startDate: draft.startDate,
      endDate: draft.endDate,
    });
  }
  if (draft.preset === 'biweekly') {
    return normalizeRecurrenceRule({
      frequency: 'weekly',
      interval: 2,
      weekdays: draft.weekdays.length ? draft.weekdays : [weekdayFromDateKey(draft.startDate)],
      startDate: draft.startDate,
      endDate: draft.endDate,
    });
  }
  return normalizeRecurrenceRule({
    frequency: draft.frequency,
    interval: draft.interval,
    weekdays: draft.frequency === 'weekly' ? draft.weekdays : undefined,
    startDate: draft.startDate,
    endDate: draft.endDate,
  });
}

export function applyPreset(draft: RecurrenceDraft, preset: RecurrencePreset): RecurrenceDraft {
  const startWeekday = weekdayFromDateKey(draft.startDate);
  if (preset === 'never') {
    return { ...draft, preset, weekdays: [startWeekday] };
  }
  if (preset === 'daily') {
    return { ...draft, preset, frequency: 'daily', interval: 1 };
  }
  if (preset === 'weekly') {
    return {
      ...draft,
      preset,
      frequency: 'weekly',
      interval: 1,
      weekdays: draft.weekdays.length ? draft.weekdays : [startWeekday],
    };
  }
  if (preset === 'biweekly') {
    return {
      ...draft,
      preset,
      frequency: 'weekly',
      interval: 2,
      weekdays: draft.weekdays.length ? draft.weekdays : [startWeekday],
    };
  }
  return {
    ...draft,
    preset: 'custom',
    frequency: draft.frequency || 'weekly',
    interval: Math.max(1, draft.interval || 1),
    weekdays: draft.weekdays.length ? draft.weekdays : [startWeekday],
  };
}

export function draftValidationError(draft: RecurrenceDraft): string | null {
  if (draft.preset === 'never') return null;
  const weekly =
    draft.preset === 'weekly' ||
    draft.preset === 'biweekly' ||
    (draft.preset === 'custom' && draft.frequency === 'weekly');
  if (weekly && uniqueSortedWeekdays(draft.weekdays).length === 0) {
    return 'Select at least one day.';
  }
  const rule = ruleFromDraft(draft);
  if (!rule) return null;
  if (rule.endDate && compareDateKeys(rule.endDate, rule.startDate) < 0) {
    return 'The end date must be on or after the start date.';
  }
  if (rule.interval < 1) return 'Repeat at least every 1 day or week.';
  return null;
}

function dateInSeriesBounds(dateKey: string, rule: RecurrenceRule): boolean {
  if (compareDateKeys(dateKey, rule.startDate) < 0) return false;
  if (rule.endDate && compareDateKeys(dateKey, rule.endDate) > 0) return false;
  return true;
}

export function matchesRecurrence(dateKey: string, rule: RecurrenceRule): boolean {
  const normalized = normalizeRecurrenceRule(rule);
  if (!dateInSeriesBounds(dateKey, normalized)) return false;
  if (normalized.frequency === 'daily') {
    return daysBetweenDateKeys(normalized.startDate, dateKey) % normalized.interval === 0;
  }
  const weekdays = normalized.weekdays ?? [];
  if (!weekdays.includes(weekdayFromDateKey(dateKey))) return false;
  const startWeek = startOfWeekSunday(normalized.startDate);
  const dateWeek = startOfWeekSunday(dateKey);
  const weekIndex = daysBetweenDateKeys(startWeek, dateWeek) / 7;
  return weekIndex % normalized.interval === 0;
}

export function firstOccurrenceDate(rule: RecurrenceRule): string | null {
  const normalized = normalizeRecurrenceRule(rule);
  let cursor = normalized.startDate;
  const limit = normalized.endDate ?? addDateKeyDays(normalized.startDate, 370);
  while (compareDateKeys(cursor, limit) <= 0) {
    if (matchesRecurrence(cursor, normalized)) return cursor;
    cursor = addDateKeyDays(cursor, 1);
  }
  return null;
}

export function generateOccurrenceDates(
  rule: RecurrenceRule,
  rangeStart: string,
  rangeEnd: string,
): string[] {
  const normalized = normalizeRecurrenceRule(rule);
  const start = compareDateKeys(rangeStart, normalized.startDate) > 0 ? rangeStart : normalized.startDate;
  const endCandidates = [rangeEnd];
  if (normalized.endDate) endCandidates.push(normalized.endDate);
  const end = endCandidates.reduce((min, value) => (value < min ? value : min));
  if (compareDateKeys(start, end) > 0) return [];

  const dates: string[] = [];
  let cursor = start;
  while (compareDateKeys(cursor, end) <= 0) {
    if (matchesRecurrence(cursor, normalized)) dates.push(cursor);
    cursor = addDateKeyDays(cursor, 1);
  }
  return dates;
}

export function joinWeekdayNames(weekdays: number[]): string {
  const names = uniqueSortedWeekdays(weekdays).map((day) => WEEKDAY_NAMES[day]);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function formatRecurrenceSummary(rule: RecurrenceRule | null): string {
  if (!rule) return 'Never';
  const normalized = normalizeRecurrenceRule(rule);
  let summary: string;

  if (normalized.frequency === 'daily') {
    summary = normalized.interval === 1 ? 'Every day' : `Every ${normalized.interval} days`;
  } else {
    const days = joinWeekdayNames(normalized.weekdays ?? []);
    if (normalized.interval === 1) {
      summary = days ? `Every ${days}` : 'Every week';
    } else if (normalized.interval === 2) {
      summary = days ? `Every 2 weeks on ${days}` : 'Every 2 weeks';
    } else {
      summary = days ? `Every ${normalized.interval} weeks on ${days}` : `Every ${normalized.interval} weeks`;
    }
  }

  if (normalized.endDate) {
    summary += ` until ${formatMonthDay(normalized.endDate)}`;
  }
  return summary;
}

export function formatRepeatValue(draft: RecurrenceDraft): string {
  if (draft.preset === 'never') return 'Never';
  if (draft.preset === 'daily') return 'Every day';
  if (draft.preset === 'weekly') return 'Every week';
  if (draft.preset === 'biweekly') return 'Every 2 weeks';
  return 'Custom';
}

export function formatRepeatOnValue(weekdays: number[]): string {
  const shorts = uniqueSortedWeekdays(weekdays).map((day) => formatWeekdayShort(day));
  return shorts.join(', ') || 'None';
}

export function firstOccurrenceHint(draft: RecurrenceDraft): string | null {
  const rule = ruleFromDraft(draft);
  if (!rule) return null;
  const first = firstOccurrenceDate(rule);
  if (!first || first === draft.startDate) return null;
  return `First occurrence: ${formatWeekdayLong(first)}, ${formatMonthDay(first)}`;
}

export function recurrenceAnalyticsProps(rule: RecurrenceRule | null | undefined) {
  if (!rule) {
    return {
      frequency: null,
      interval: null,
      weekday_count: 0,
      has_end_date: false,
    };
  }
  const normalized = normalizeRecurrenceRule(rule);
  return {
    frequency: normalized.frequency,
    interval: normalized.interval,
    weekday_count: normalized.weekdays?.length ?? 0,
    has_end_date: !!normalized.endDate,
  };
}

export function snapshotFromUnknown(value: unknown): WorkoutDefinition | null {
  if (!value || typeof value !== 'object') return null;
  const workout = value as WorkoutDefinition;
  if (!workout.name && !Array.isArray(workout.blocks)) return null;
  return workout;
}
