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
  const map = await readDraftMap();
  return map[sessionKey];
}

export async function saveConfigureDraft(draft: ConfigureDraft): Promise<void> {
  const map = await readDraftMap();
  map[draft.sessionKey] = draft;
  await writeDraftMap(map);
}

export async function clearConfigureDraft(sessionKey: string): Promise<void> {
  const map = await readDraftMap();
  if (!(sessionKey in map)) return;
  delete map[sessionKey];
  await writeDraftMap(map);
}

export async function clearAllConfigureDrafts(): Promise<void> {
  await AsyncStorage.removeItem(DRAFTS_KEY);
}

export const CONFIGURE_DRAFTS_KEY = DRAFTS_KEY;
