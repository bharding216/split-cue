/**
 * Local recoverable drafts for the configure screen.
 *
 * Drafts are an interruption safety net. They are not library workouts
 * and never appear in My Workouts.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WorkoutDefinition } from './workoutTypes';

const DRAFTS_KEY = '@pacecue/configure_drafts';

export interface ConfigureDraft {
  sessionKey: string;
  workout: WorkoutDefinition;
  baseline: WorkoutDefinition;
  updatedAt: number;
}

let draftLock: Promise<void> = Promise.resolve();
const draftEpoch = new Map<string, number>();

function withDraftLock<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = draftLock;
  draftLock = next;
  return prev.then(fn).finally(() => release!());
}

function currentEpoch(sessionKey: string): number {
  return draftEpoch.get(sessionKey) ?? 0;
}

function bumpEpoch(sessionKey: string): void {
  draftEpoch.set(sessionKey, currentEpoch(sessionKey) + 1);
}

async function readDraftMap(): Promise<Record<string, ConfigureDraft>> {
  const raw = await AsyncStorage.getItem(DRAFTS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, ConfigureDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeDraftMap(map: Record<string, ConfigureDraft>): Promise<void> {
  await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(map));
}

export async function loadConfigureDraft(sessionKey: string): Promise<ConfigureDraft | undefined> {
  return withDraftLock(async () => {
    const map = await readDraftMap();
    return map[sessionKey];
  });
}

export async function saveConfigureDraft(draft: ConfigureDraft): Promise<void> {
  const epoch = currentEpoch(draft.sessionKey);
  await withDraftLock(async () => {
    if (currentEpoch(draft.sessionKey) !== epoch) return;
    const map = await readDraftMap();
    map[draft.sessionKey] = draft;
    await writeDraftMap(map);
  });
}

export async function clearConfigureDraft(sessionKey: string): Promise<void> {
  bumpEpoch(sessionKey);
  await withDraftLock(async () => {
    const map = await readDraftMap();
    if (!(sessionKey in map)) return;
    delete map[sessionKey];
    await writeDraftMap(map);
  });
}

export async function clearAllConfigureDrafts(): Promise<void> {
  for (const key of draftEpoch.keys()) bumpEpoch(key);
  await withDraftLock(async () => {
    await AsyncStorage.removeItem(DRAFTS_KEY);
  });
}

export const CONFIGURE_DRAFTS_KEY = DRAFTS_KEY;
