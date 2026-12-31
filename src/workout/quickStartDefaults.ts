/**
 * Last-used Quick Start defaults and indoor bike preferences.
 *
 * Factory drafts live in quickStartFactory.ts so they can be tested
 * without AsyncStorage. Last-used configs are stored separately from
 * the workout library so browsing a type does not create a record.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  WorkoutDefinition,
  generateId,
  type QuickStartType,
} from './workoutTypes';
import { migrateToBlockModel } from './workoutStorage';

export {
  quickStartFactory,
  fallbackQuickStartName,
  quickStartLabel,
  firstRunWorkout,
  FIVE_K_METERS,
} from './quickStartFactory';
export type { QuickStartFactoryOpts } from './quickStartFactory';

const DEFAULTS_KEY = '@pacecue/quick_start_defaults';
const INDOOR_BIKE_DEFAULTS_KEY = '@pacecue/indoor_bike_defaults';

let defaultsLock: Promise<void> = Promise.resolve();
const memoryDefaults = new Map<QuickStartType, WorkoutDefinition>();

function withDefaultsLock<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = defaultsLock;
  defaultsLock = next;
  return prev.then(fn).finally(() => release!());
}

function freshDefault(saved: WorkoutDefinition): WorkoutDefinition {
  const migrated = migrateToBlockModel(saved);
  return { ...migrated, id: generateId(), createdAt: Date.now(), updatedAt: Date.now() };
}

/**
 * Load the last-used default for a Quick Start type.
 * Returns undefined if no previous configuration has been saved.
 * Migrates old-format saved defaults to the new block model.
 */
export async function loadQuickStartDefault(type: QuickStartType): Promise<WorkoutDefinition | undefined> {
  return withDefaultsLock(async () => {
    const cached = memoryDefaults.get(type);
    if (cached) return freshDefault(cached);

    const raw = await AsyncStorage.getItem(DEFAULTS_KEY);
    if (!raw) return undefined;
    try {
      const map: Record<string, any> = JSON.parse(raw);
      const saved = map[type];
      if (!saved) return undefined;
      memoryDefaults.set(type, saved);
      return freshDefault(saved);
    } catch {
      return undefined;
    }
  });
}

/** Persist the configuration as the last-used default for a Quick Start type. */
export async function saveQuickStartDefault(type: QuickStartType, workout: WorkoutDefinition): Promise<void> {
  memoryDefaults.set(type, workout);
  await withDefaultsLock(async () => {
    const latest = memoryDefaults.get(type) ?? workout;
    const raw = await AsyncStorage.getItem(DEFAULTS_KEY);
    let map: Record<string, WorkoutDefinition> = {};
    if (raw) {
      try { map = JSON.parse(raw); } catch {}
    }
    map[type] = latest;
    await AsyncStorage.setItem(DEFAULTS_KEY, JSON.stringify(map));
  });
}

// ── Indoor Bike ──────────────────────────────────────────────────────

// Types, pure helpers, and the workout factory are in indoorBikeHelpers.ts for testability.
export type { IndoorBikeDuration, IndoorBikeConfig } from './indoorBikeHelpers';
export { resolveIndoorBikeDuration, validateIndoorBikeConfig, resolveCyclingSettings, indoorBikeWorkout } from './indoorBikeHelpers';
import type { IndoorBikeConfig } from './indoorBikeHelpers';
import { DEFAULT_INDOOR_BIKE_CONFIG } from './indoorBikeHelpers';

/** Load persisted indoor bike preferences. */
export async function loadIndoorBikeConfig(): Promise<IndoorBikeConfig> {
  try {
    const raw = await AsyncStorage.getItem(INDOOR_BIKE_DEFAULTS_KEY);
    if (!raw) return DEFAULT_INDOOR_BIKE_CONFIG;
    return { ...DEFAULT_INDOOR_BIKE_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_INDOOR_BIKE_CONFIG;
  }
}

/** Persist indoor bike preferences (independent from running preferences). */
export async function saveIndoorBikeConfig(config: IndoorBikeConfig): Promise<void> {
  await AsyncStorage.setItem(INDOOR_BIKE_DEFAULTS_KEY, JSON.stringify(config));
}
