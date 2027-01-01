/**
 * Reopen scheduled and recurring workouts after a completed run is deleted.
 *
 * The scheduled workout stays on the calendar. Only the completion link
 * to the deleted history entry is cleared. Failed cloud updates are kept
 * and retried on the next refresh or sync.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const PENDING_UNLINKS_KEY = '@pacecue/pending_schedule_unlinks';

async function readPending(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(PENDING_UNLINKS_KEY);
  return raw ? (JSON.parse(raw) as string[]) : [];
}

async function writePending(ids: string[]): Promise<void> {
  if (ids.length === 0) {
    await AsyncStorage.removeItem(PENDING_UNLINKS_KEY);
    return;
  }
  await AsyncStorage.setItem(PENDING_UNLINKS_KEY, JSON.stringify(ids));
}

export async function queueScheduleUnlink(historyId: string): Promise<void> {
  const ids = await readPending();
  if (!ids.includes(historyId)) {
    ids.push(historyId);
    await writePending(ids);
  }
}

export async function processPendingScheduleUnlinks(userId: string | null | undefined): Promise<void> {
  const pending = await readPending();
  if (pending.length === 0) return;
  if (!userId) {
    await writePending([]);
    return;
  }

  const remaining: string[] = [];
  const { uncompletePlanWorkoutsForHistory } = await import('../ai/planService');
  const { loadRecurrenceState, saveUncompletedHistory, writeRecurrenceCache } = await import(
    '../ai/recurrenceService'
  );

  for (const historyId of pending) {
    try {
      await uncompletePlanWorkoutsForHistory(userId, historyId);
      const state = await loadRecurrenceState(userId);
      const next = await saveUncompletedHistory(state, historyId);
      await writeRecurrenceCache(userId, next.recurrences, next.exceptions);
    } catch (err) {
      console.warn('Failed to reopen scheduled workout after deletion:', err);
      remaining.push(historyId);
    }
  }

  await writePending(remaining);
}
