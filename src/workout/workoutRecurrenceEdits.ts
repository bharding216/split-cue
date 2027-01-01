/**
 * Pure helpers for recurring-series edits, cancellations, and exceptions.
 *
 * Persistence layers apply the returned state. Completed history is never
 * rewritten, and individually changed future occurrences stay mapped when
 * their original dates still exist.
 */

import type { PlanWorkout } from '../types/database';
import type { WorkoutDefinition } from './workoutTypes';
import {
  addDateKeyDays,
  compareDateKeys,
  todayDateKey,
} from './calendarDate';
import {
  DEFAULT_GENERATION_FUTURE_DAYS,
  DEFAULT_GENERATION_PAST_DAYS,
  generateOccurrenceDates,
  generateUuid,
  normalizeRecurrenceRule,
  occurrenceId,
  parseOccurrenceId,
  ruleFromRecurrence,
  snapshotWorkoutForSchedule,
  type RecurrenceRule,
  type WorkoutOccurrenceException,
  type WorkoutRecurrence,
} from './workoutRecurrence';

export interface RecurrenceState {
  recurrences: WorkoutRecurrence[];
  exceptions: WorkoutOccurrenceException[];
}

export interface UnmappedException {
  exception: WorkoutOccurrenceException;
  reason: 'missing_date';
}

export interface SeriesEditResult extends RecurrenceState {
  unmapped: UnmappedException[];
}

function nowIso(now = new Date()): string {
  return now.toISOString();
}

function cloneState(state: RecurrenceState): RecurrenceState {
  return {
    recurrences: state.recurrences.map((item) => ({ ...item })),
    exceptions: state.exceptions.map((item) => ({ ...item })),
  };
}

export function exceptionKey(recurrenceId: string, originalDate: string): string {
  return `${recurrenceId}:${originalDate}`;
}

export function findException(
  exceptions: WorkoutOccurrenceException[],
  recurrenceId: string,
  originalDate: string,
): WorkoutOccurrenceException | undefined {
  return exceptions.find(
    (item) => item.recurrenceId === recurrenceId && item.originalDate === originalDate,
  );
}

function upsertException(
  exceptions: WorkoutOccurrenceException[],
  next: WorkoutOccurrenceException,
): WorkoutOccurrenceException[] {
  const index = exceptions.findIndex(
    (item) => item.recurrenceId === next.recurrenceId && item.originalDate === next.originalDate,
  );
  if (index < 0) return [...exceptions, next];
  const copy = [...exceptions];
  copy[index] = next;
  return copy;
}

function occurrenceWorkout(
  recurrence: WorkoutRecurrence,
  exception: WorkoutOccurrenceException | undefined,
): WorkoutDefinition {
  return exception?.workoutOverrides ?? recurrence.workoutData;
}

function weekNumberFor(date: string, planStartDate: string | undefined): number {
  if (!planStartDate) return 1;
  const diff = Math.round(
    (new Date(date + 'T12:00:00').getTime() - new Date(planStartDate + 'T12:00:00').getTime()) /
      86_400_000,
  );
  return Math.max(1, Math.ceil(diff / 7) || 1);
}

export function expandRecurrencesToPlanWorkouts(
  recurrences: WorkoutRecurrence[],
  exceptions: WorkoutOccurrenceException[],
  options?: {
    rangeStart?: string;
    rangeEnd?: string;
    planStartDates?: Record<string, string>;
    today?: string;
  },
): PlanWorkout[] {
  const today = options?.today ?? todayDateKey();
  const rangeStart = options?.rangeStart ?? addDateKeyDays(today, -DEFAULT_GENERATION_PAST_DAYS);
  const rangeEnd = options?.rangeEnd ?? addDateKeyDays(today, DEFAULT_GENERATION_FUTURE_DAYS);
  const expanded: PlanWorkout[] = [];
  const seen = new Set<string>();

  for (const recurrence of recurrences) {
    const rule = ruleFromRecurrence(recurrence);
    const originalDates = new Set(generateOccurrenceDates(rule, rangeStart, rangeEnd));

    for (const exception of exceptions) {
      if (exception.recurrenceId !== recurrence.id) continue;
      if (exception.type === 'cancelled') continue;
      const displayDate = exception.scheduledDate ?? exception.originalDate;
      if (compareDateKeys(displayDate, rangeStart) >= 0 && compareDateKeys(displayDate, rangeEnd) <= 0) {
        originalDates.add(exception.originalDate);
      }
    }

    for (const originalDate of [...originalDates].sort()) {
      const exception = findException(exceptions, recurrence.id, originalDate);
      if (exception?.type === 'cancelled') continue;
      if (!matchesOriginalOrException(rule, originalDate, exception)) continue;

      const displayDate = exception?.scheduledDate ?? originalDate;
      if (compareDateKeys(displayDate, rangeStart) < 0 || compareDateKeys(displayDate, rangeEnd) > 0) {
        continue;
      }

      const id = occurrenceId(recurrence.id, originalDate);
      if (seen.has(id)) continue;
      seen.add(id);

      const workout = occurrenceWorkout(recurrence, exception);
      const completed = exception?.type === 'completed';
      expanded.push({
        id,
        plan_id: recurrence.planId,
        user_id: recurrence.userId,
        date: displayDate,
        week_number: weekNumberFor(displayDate, options?.planStartDates?.[recurrence.planId]),
        day_label: workout.name,
        description: null,
        workout_data: workout,
        status: completed ? 'completed' : 'planned',
        completed_workout_id: exception?.completedWorkoutId ?? null,
        created_at: recurrence.createdAt,
        updated_at: exception?.updatedAt ?? recurrence.updatedAt,
        recurrence_id: recurrence.id,
        original_date: originalDate,
        is_recurring: true,
      });
    }
  }

  return expanded.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

function matchesOriginalOrException(
  rule: RecurrenceRule,
  originalDate: string,
  exception: WorkoutOccurrenceException | undefined,
): boolean {
  if (generateOccurrenceDates(rule, originalDate, originalDate).includes(originalDate)) return true;
  // A completed or individually moved occurrence stays visible even if the
  // series rule later stops generating that original date.
  return !!exception && exception.type !== 'cancelled';
}

export function mergeScheduledWorkouts(
  oneTime: PlanWorkout[],
  recurring: PlanWorkout[],
): PlanWorkout[] {
  const seen = new Set<string>();
  const merged: PlanWorkout[] = [];
  for (const workout of [...oneTime, ...recurring]) {
    if (seen.has(workout.id)) continue;
    seen.add(workout.id);
    merged.push(workout);
  }
  return merged.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function cancelOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string; userId: string },
  now = new Date(),
): RecurrenceState {
  const next = cloneState(state);
  const existing = findException(next.exceptions, occurrence.recurrenceId, occurrence.originalDate);
  if (existing?.type === 'completed') return next;
  next.exceptions = upsertException(next.exceptions, {
    id: existing?.id ?? generateUuid(),
    recurrenceId: occurrence.recurrenceId,
    userId: occurrence.userId,
    originalDate: occurrence.originalDate,
    type: 'cancelled',
    createdAt: existing?.createdAt ?? nowIso(now),
    updatedAt: nowIso(now),
  });
  return next;
}

export function completeOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string; userId: string },
  completedWorkoutId: string,
  now = new Date(),
): RecurrenceState {
  const next = cloneState(state);
  const existing = findException(next.exceptions, occurrence.recurrenceId, occurrence.originalDate);
  if (existing?.type === 'cancelled') return next;
  next.exceptions = upsertException(next.exceptions, {
    id: existing?.id ?? generateUuid(),
    recurrenceId: occurrence.recurrenceId,
    userId: occurrence.userId,
    originalDate: occurrence.originalDate,
    type: 'completed',
    scheduledDate: existing?.scheduledDate,
    workoutOverrides: existing?.workoutOverrides,
    completedWorkoutId,
    createdAt: existing?.createdAt ?? nowIso(now),
    updatedAt: nowIso(now),
  });
  return next;
}

/**
 * Reopen occurrences completed by a deleted history entry.
 * Modified date/workout overrides stay in place; a completion-only
 * exception is removed so the occurrence returns to the series default.
 */
export function uncompleteOccurrencesForHistory(
  state: RecurrenceState,
  completedWorkoutId: string,
  now = new Date(),
): RecurrenceState {
  const next = cloneState(state);
  next.exceptions = next.exceptions.flatMap((exception) => {
    if (exception.type !== 'completed' || exception.completedWorkoutId !== completedWorkoutId) {
      return [exception];
    }
    if (exception.scheduledDate || exception.workoutOverrides) {
      return [{
        ...exception,
        type: 'modified' as const,
        completedWorkoutId: undefined,
        updatedAt: nowIso(now),
      }];
    }
    return [];
  });
  return next;
}

export function modifyOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string; userId: string },
  changes: { scheduledDate?: string; workout?: WorkoutDefinition },
  now = new Date(),
): RecurrenceState {
  const next = cloneState(state);
  const existing = findException(next.exceptions, occurrence.recurrenceId, occurrence.originalDate);
  if (existing?.type === 'completed' || existing?.type === 'cancelled') return next;
  next.exceptions = upsertException(next.exceptions, {
    id: existing?.id ?? generateUuid(),
    recurrenceId: occurrence.recurrenceId,
    userId: occurrence.userId,
    originalDate: occurrence.originalDate,
    type: 'modified',
    scheduledDate: changes.scheduledDate ?? existing?.scheduledDate,
    workoutOverrides: changes.workout
      ? snapshotWorkoutForSchedule(changes.workout)
      : existing?.workoutOverrides,
    createdAt: existing?.createdAt ?? nowIso(now),
    updatedAt: nowIso(now),
  });
  return next;
}

export function cancelFutureOccurrences(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string },
  now = new Date(),
): RecurrenceState {
  const next = cloneState(state);
  const recurrence = next.recurrences.find((item) => item.id === occurrence.recurrenceId);
  if (!recurrence) return next;
  const endDate = addDateKeyDays(occurrence.originalDate, -1);
  if (compareDateKeys(endDate, recurrence.startDate) < 0) {
    next.recurrences = next.recurrences.filter((item) => item.id !== recurrence.id);
    next.exceptions = next.exceptions.filter((item) => {
      if (item.recurrenceId !== recurrence.id) return true;
      return item.type === 'completed';
    });
    return next;
  }
  next.recurrences = next.recurrences.map((item) =>
    item.id === recurrence.id
      ? { ...item, endDate, updatedAt: nowIso(now) }
      : item,
  );
  next.exceptions = next.exceptions.filter((item) => {
    if (item.recurrenceId !== recurrence.id) return true;
    if (compareDateKeys(item.originalDate, occurrence.originalDate) < 0) return true;
    return item.type === 'completed';
  });
  return next;
}

function remapFutureExceptions(
  exceptions: WorkoutOccurrenceException[],
  fromRecurrenceId: string,
  toRecurrence: WorkoutRecurrence,
  fromOriginalDate: string,
): { exceptions: WorkoutOccurrenceException[]; unmapped: UnmappedException[] } {
  const rule = ruleFromRecurrence(toRecurrence);
  const kept: WorkoutOccurrenceException[] = [];
  const unmapped: UnmappedException[] = [];

  for (const exception of exceptions) {
    if (exception.recurrenceId !== fromRecurrenceId) {
      kept.push(exception);
      continue;
    }
    if (compareDateKeys(exception.originalDate, fromOriginalDate) < 0) {
      kept.push(exception);
      continue;
    }
    if (exception.type === 'completed') {
      kept.push(exception);
      continue;
    }
    const stillGenerated = generateOccurrenceDates(rule, exception.originalDate, exception.originalDate)
      .includes(exception.originalDate);
    if (stillGenerated) {
      kept.push({ ...exception, recurrenceId: toRecurrence.id });
      continue;
    }
    unmapped.push({ exception, reason: 'missing_date' });
  }

  return { exceptions: kept, unmapped };
}

export function splitSeriesFromOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string },
  changes: {
    workout?: WorkoutDefinition;
    rule?: RecurrenceRule;
    startDate?: string;
  },
  options?: { dropUnmapped?: boolean; now?: Date },
): SeriesEditResult {
  const now = options?.now ?? new Date();
  const next = cloneState(state);
  const current = next.recurrences.find((item) => item.id === occurrence.recurrenceId);
  if (!current) return { ...next, unmapped: [] };

  const previousEnd = addDateKeyDays(occurrence.originalDate, -1);
  const selectedException = findException(next.exceptions, current.id, occurrence.originalDate);
  const startDate = changes.startDate ?? occurrence.originalDate;
  const rule = normalizeRecurrenceRule(
    changes.rule ?? {
      ...ruleFromRecurrence(current),
      startDate,
    },
  );
  const workout = snapshotWorkoutForSchedule(changes.workout ?? occurrenceWorkout(current, selectedException));

  if (compareDateKeys(previousEnd, current.startDate) < 0) {
    const updated: WorkoutRecurrence = {
      ...current,
      workoutData: workout,
      startDate: rule.startDate,
      endDate: rule.endDate,
      frequency: rule.frequency,
      interval: rule.interval,
      weekdays: rule.weekdays,
      updatedAt: nowIso(now),
    };
    next.recurrences = next.recurrences.map((item) => (item.id === current.id ? updated : item));
    const remapped = remapFutureExceptions(next.exceptions, current.id, updated, occurrence.originalDate);
    if (remapped.unmapped.length > 0 && !options?.dropUnmapped) {
      return { ...next, unmapped: remapped.unmapped };
    }
    next.exceptions = remapped.exceptions.filter((item) => {
      if (item.recurrenceId !== current.id) return true;
      return item.originalDate !== occurrence.originalDate || item.type === 'completed';
    });
    return { ...next, unmapped: remapped.unmapped };
  }

  next.recurrences = next.recurrences.map((item) =>
    item.id === current.id ? { ...item, endDate: previousEnd, updatedAt: nowIso(now) } : item,
  );

  const created: WorkoutRecurrence = {
    id: generateUuid(),
    userId: current.userId,
    planId: current.planId,
    workoutId: current.workoutId,
    workoutData: workout,
    startDate: rule.startDate,
    endDate: rule.endDate ?? current.endDate,
    frequency: rule.frequency,
    interval: rule.interval,
    weekdays: rule.weekdays,
    createdAt: nowIso(now),
    updatedAt: nowIso(now),
  };
  next.recurrences.push(created);

  const remapped = remapFutureExceptions(next.exceptions, current.id, created, occurrence.originalDate);
  if (remapped.unmapped.length > 0 && !options?.dropUnmapped) {
    return { recurrences: state.recurrences, exceptions: state.exceptions, unmapped: remapped.unmapped };
  }
  next.exceptions = remapped.exceptions.filter((item) => {
    if (item.recurrenceId !== created.id && item.recurrenceId !== current.id) return true;
    if (item.originalDate === occurrence.originalDate && item.type !== 'completed') return false;
    return true;
  });
  return { ...next, unmapped: remapped.unmapped };
}

export function occurrenceFromPlanWorkout(workout: PlanWorkout): {
  recurrenceId: string;
  originalDate: string;
} | null {
  if (workout.recurrence_id && workout.original_date) {
    return { recurrenceId: workout.recurrence_id, originalDate: workout.original_date };
  }
  return parseOccurrenceId(workout.id);
}
