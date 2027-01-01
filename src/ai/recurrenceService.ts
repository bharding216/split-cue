/**
 * Cloud persistence for recurring scheduled workouts.
 *
 * Recurrence rules and occurrence exceptions live in Supabase beside
 * one-time plan_workouts. Occurrences themselves are generated locally.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../analytics/supabaseClient';
import { migrateToBlockModel } from '../workout/workoutStorage';
import type { WorkoutDefinition } from '../workout/workoutTypes';
import {
  generateUuid,
  normalizeRecurrenceRule,
  snapshotWorkoutForSchedule,
  type RecurrenceRule,
  type WorkoutOccurrenceException,
  type WorkoutRecurrence,
} from '../workout/workoutRecurrence';
import {
  cancelFutureOccurrences,
  cancelOccurrence,
  completeOccurrence,
  modifyOccurrence,
  splitSeriesFromOccurrence,
  uncompleteOccurrencesForHistory,
  type RecurrenceState,
  type SeriesEditResult,
} from '../workout/workoutRecurrenceEdits';

const CACHE_KEY = '@pacecue/recurrence_cache';

interface RecurrenceCache {
  userId: string;
  recurrences: WorkoutRecurrence[];
  exceptions: WorkoutOccurrenceException[];
}

interface RecurrenceRow {
  id: string;
  user_id: string;
  plan_id: string;
  workout_id: string | null;
  workout_data: unknown;
  start_date: string;
  end_date: string | null;
  frequency: 'daily' | 'weekly';
  interval: number;
  weekdays: number[] | null;
  created_at: string;
  updated_at: string;
}

interface ExceptionRow {
  id: string;
  recurrence_id: string;
  user_id: string;
  original_date: string;
  type: WorkoutOccurrenceException['type'];
  scheduled_date: string | null;
  workout_overrides: unknown | null;
  completed_workout_id: string | null;
  created_at: string;
  updated_at: string;
}

function dateOnly(value: string): string {
  return value.slice(0, 10);
}

function mapWorkout(value: unknown): WorkoutDefinition {
  return migrateToBlockModel(value);
}

function mapRecurrence(row: RecurrenceRow): WorkoutRecurrence {
  return {
    id: row.id,
    userId: row.user_id,
    planId: row.plan_id,
    workoutId: row.workout_id ?? undefined,
    workoutData: mapWorkout(row.workout_data),
    startDate: dateOnly(row.start_date),
    endDate: row.end_date ? dateOnly(row.end_date) : undefined,
    frequency: row.frequency,
    interval: row.interval,
    weekdays: row.weekdays ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapException(row: ExceptionRow): WorkoutOccurrenceException {
  return {
    id: row.id,
    recurrenceId: row.recurrence_id,
    userId: row.user_id,
    originalDate: dateOnly(row.original_date),
    type: row.type,
    scheduledDate: row.scheduled_date ? dateOnly(row.scheduled_date) : undefined,
    workoutOverrides: row.workout_overrides ? mapWorkout(row.workout_overrides) : undefined,
    completedWorkoutId: row.completed_workout_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function missingRelation(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  return (
    message.includes('workout_recurrences') ||
    message.includes('workout_occurrence_exceptions') ||
    message.includes('schema cache') ||
    message.includes('does not exist') ||
    error.code === '42P01' ||
    error.code === 'PGRST205'
  );
}

export async function readRecurrenceCache(userId: string): Promise<RecurrenceCache | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as RecurrenceCache;
    return cache.userId === userId ? cache : null;
  } catch {
    return null;
  }
}

export async function writeRecurrenceCache(
  userId: string,
  recurrences: WorkoutRecurrence[],
  exceptions: WorkoutOccurrenceException[],
): Promise<void> {
  const cache: RecurrenceCache = { userId, recurrences, exceptions };
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cache));
}

export async function clearRecurrenceCache(): Promise<void> {
  await AsyncStorage.removeItem(CACHE_KEY);
}

export async function loadRecurrenceState(userId: string): Promise<RecurrenceState> {
  const [recurrenceResult, exceptionResult] = await Promise.all([
    supabase.from('workout_recurrences').select('*').eq('user_id', userId).order('start_date'),
    supabase.from('workout_occurrence_exceptions').select('*').eq('user_id', userId),
  ]);

  if (recurrenceResult.error) {
    if (missingRelation(recurrenceResult.error)) {
      return { recurrences: [], exceptions: [] };
    }
    throw new Error(recurrenceResult.error.message);
  }
  if (exceptionResult.error) {
    if (missingRelation(exceptionResult.error)) {
      return {
        recurrences: ((recurrenceResult.data ?? []) as RecurrenceRow[]).map(mapRecurrence),
        exceptions: [],
      };
    }
    throw new Error(exceptionResult.error.message);
  }

  return {
    recurrences: ((recurrenceResult.data ?? []) as RecurrenceRow[]).map(mapRecurrence),
    exceptions: ((exceptionResult.data ?? []) as ExceptionRow[]).map(mapException),
  };
}

export async function createWorkoutRecurrence(input: {
  userId: string;
  planId: string;
  workout: WorkoutDefinition;
  rule: RecurrenceRule;
}): Promise<WorkoutRecurrence> {
  const rule = normalizeRecurrenceRule(input.rule);
  const snapshot = snapshotWorkoutForSchedule(input.workout);
  const { data, error } = await supabase
    .from('workout_recurrences')
    .insert({
      user_id: input.userId,
      plan_id: input.planId,
      workout_id: input.workout.id,
      workout_data: snapshot,
      start_date: rule.startDate,
      end_date: rule.endDate ?? null,
      frequency: rule.frequency,
      interval: rule.interval,
      weekdays: rule.weekdays ?? null,
    })
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to schedule recurring workout');
  }
  return mapRecurrence(data as RecurrenceRow);
}

async function persistRecurrence(recurrence: WorkoutRecurrence): Promise<void> {
  const { error } = await supabase
    .from('workout_recurrences')
    .update({
      workout_data: recurrence.workoutData,
      start_date: recurrence.startDate,
      end_date: recurrence.endDate ?? null,
      frequency: recurrence.frequency,
      interval: recurrence.interval,
      weekdays: recurrence.weekdays ?? null,
      updated_at: recurrence.updatedAt,
    })
    .eq('id', recurrence.id);
  if (error) throw new Error(error.message);
}

async function insertRecurrence(recurrence: WorkoutRecurrence): Promise<void> {
  const { error } = await supabase.from('workout_recurrences').insert({
    id: recurrence.id,
    user_id: recurrence.userId,
    plan_id: recurrence.planId,
    workout_id: recurrence.workoutId ?? null,
    workout_data: recurrence.workoutData,
    start_date: recurrence.startDate,
    end_date: recurrence.endDate ?? null,
    frequency: recurrence.frequency,
    interval: recurrence.interval,
    weekdays: recurrence.weekdays ?? null,
    created_at: recurrence.createdAt,
    updated_at: recurrence.updatedAt,
  });
  if (error) throw new Error(error.message);
}

async function persistException(exception: WorkoutOccurrenceException): Promise<void> {
  const { error } = await supabase.from('workout_occurrence_exceptions').upsert(
    {
      id: exception.id,
      recurrence_id: exception.recurrenceId,
      user_id: exception.userId,
      original_date: exception.originalDate,
      type: exception.type,
      scheduled_date: exception.scheduledDate ?? null,
      workout_overrides: exception.workoutOverrides ?? null,
      completed_workout_id: exception.completedWorkoutId ?? null,
      created_at: exception.createdAt,
      updated_at: exception.updatedAt,
    },
    { onConflict: 'id' },
  );
  if (error) throw new Error(error.message);
}

async function persistStateDiff(previous: RecurrenceState, next: RecurrenceState): Promise<void> {
  const previousRecurrenceIds = new Set(previous.recurrences.map((item) => item.id));
  const nextRecurrenceIds = new Set(next.recurrences.map((item) => item.id));

  for (const recurrence of next.recurrences) {
    if (previousRecurrenceIds.has(recurrence.id)) {
      const before = previous.recurrences.find((item) => item.id === recurrence.id);
      if (before && JSON.stringify(before) !== JSON.stringify(recurrence)) {
        await persistRecurrence(recurrence);
      }
    } else {
      await insertRecurrence(recurrence);
    }
  }

  const nextExceptionKeys = new Set(
    next.exceptions.map((item) => `${item.recurrenceId}:${item.originalDate}`),
  );
  for (const exception of previous.exceptions) {
    const key = `${exception.recurrenceId}:${exception.originalDate}`;
    if (!nextExceptionKeys.has(key) && nextRecurrenceIds.has(exception.recurrenceId)) {
      const { error } = await supabase
        .from('workout_occurrence_exceptions')
        .delete()
        .eq('id', exception.id);
      if (error) throw new Error(error.message);
    }
  }

  for (const exception of next.exceptions) {
    const before = previous.exceptions.find(
      (item) => item.recurrenceId === exception.recurrenceId && item.originalDate === exception.originalDate,
    );
    if (!before || JSON.stringify(before) !== JSON.stringify(exception) || before.recurrenceId !== exception.recurrenceId) {
      await persistException({
        ...exception,
        id: before && before.recurrenceId === exception.recurrenceId ? before.id : exception.id || generateUuid(),
      });
    }
  }

  for (const recurrence of previous.recurrences) {
    if (!nextRecurrenceIds.has(recurrence.id)) {
      const { error } = await supabase.from('workout_recurrences').delete().eq('id', recurrence.id);
      if (error) throw new Error(error.message);
    }
  }
}

export async function saveCancelledOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string; userId: string },
): Promise<RecurrenceState> {
  const next = cancelOccurrence(state, occurrence);
  await persistStateDiff(state, next);
  return next;
}

export async function saveCancelledFuture(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string },
): Promise<RecurrenceState> {
  const next = cancelFutureOccurrences(state, occurrence);
  await persistStateDiff(state, next);
  return next;
}

export async function saveCompletedOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string; userId: string },
  completedWorkoutId: string,
): Promise<RecurrenceState> {
  const next = completeOccurrence(state, occurrence, completedWorkoutId);
  await persistStateDiff(state, next);
  return next;
}

export async function saveUncompletedHistory(
  state: RecurrenceState,
  completedWorkoutId: string,
): Promise<RecurrenceState> {
  const next = uncompleteOccurrencesForHistory(state, completedWorkoutId);
  await persistStateDiff(state, next);
  return next;
}

export async function saveModifiedOccurrence(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string; userId: string },
  changes: { scheduledDate?: string; workout?: WorkoutDefinition },
): Promise<RecurrenceState> {
  const next = modifyOccurrence(state, occurrence, changes);
  await persistStateDiff(state, next);
  return next;
}

export async function saveSplitSeries(
  state: RecurrenceState,
  occurrence: { recurrenceId: string; originalDate: string },
  changes: {
    workout?: WorkoutDefinition;
    rule?: RecurrenceRule;
    startDate?: string;
  },
  dropUnmapped = false,
): Promise<SeriesEditResult> {
  const result = splitSeriesFromOccurrence(state, occurrence, changes, { dropUnmapped });
  if (result.unmapped.length > 0 && !dropUnmapped) return result;
  await persistStateDiff(state, result);
  return result;
}

export function findRecurrenceForOccurrence(
  recurrences: WorkoutRecurrence[],
  recurrenceId: string,
): WorkoutRecurrence | undefined {
  return recurrences.find((item) => item.id === recurrenceId);
}
