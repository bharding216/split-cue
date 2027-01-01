/**
 * Workout persistence layer using AsyncStorage.
 * No backend, no auth — everything stays on-device.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  WorkoutDefinition,
  WorkoutBlock,
  Segment,
  RepeatGroup,
  CompletedWorkout,
  AppSettings,
  DEFAULT_SETTINGS,
  generateId,
  type SegmentType,
  type Intensity,
  type SegmentTarget,
} from './workoutTypes';
import { PREMIUM_VOICES, DEFAULT_PREMIUM_VOICE_ID } from '../audio/voiceCatalog';
import { localeDefaultPaceUnit } from '../i18n/localeUnits';
import {
  clearAllHeartRateSamples,
  deleteHeartRateSamples,
  hasHeartRateSamples,
  saveHeartRateSamples,
} from '../heartRate/hrSampleStore';
import type { HrSample } from '../heartRate/hrTypes';
import { shouldPersistCompletedWorkout } from './historyPersistGuard';
import { sanitizeWorkoutDefinition } from './segmentConfig';
import { classifyWorkout } from './segmentActivity';

const STORAGE_KEYS = {
  WORKOUTS: '@pacecue/workouts',
  HISTORY: '@pacecue/history',
  SETTINGS: '@pacecue/settings',
} as const;

// ── Migration ────────────────────────────────────────────────────────

/**
 * Detect whether a raw workout object uses the old three-section format
 * (warmup/blocks/cooldown arrays of WorkoutRepeatBlock) and convert it
 * to the new flat WorkoutBlock[] model.
 *
 * Detection: the old format has an array-valued `warmup` property whose
 * elements have an `intervals` array. The new format has a `blocks`
 * property whose elements have a `blockType` string.
 */
export function migrateToBlockModel(raw: any): WorkoutDefinition {
  // Already new format: blocks with blockType
  if (
    Array.isArray(raw.blocks) &&
    raw.blocks.length > 0 &&
    raw.blocks[0].blockType
  ) {
    return raw as WorkoutDefinition;
  }

  // Handle very old format: warmup/cooldown as single objects instead of arrays
  let oldWarmup: any[] = [];
  let oldBlocks: any[] = [];
  let oldCooldown: any[] = [];

  if (Array.isArray(raw.warmup)) {
    oldWarmup = raw.warmup;
  } else if (raw.warmup && typeof raw.warmup === 'object') {
    oldWarmup = [{ intervals: [raw.warmup], repeatCount: 1 }];
  }

  if (Array.isArray(raw.blocks)) {
    oldBlocks = raw.blocks;
  }

  if (Array.isArray(raw.cooldown)) {
    oldCooldown = raw.cooldown;
  } else if (raw.cooldown && typeof raw.cooldown === 'object') {
    oldCooldown = [{ intervals: [raw.cooldown], repeatCount: 1 }];
  }

  const newBlocks: WorkoutBlock[] = [];

  // Convert each old section
  for (const block of oldWarmup) {
    newBlocks.push(...convertOldRepeatBlock(block, 'warmup'));
  }
  for (const block of oldBlocks) {
    newBlocks.push(...convertOldRepeatBlock(block, 'main'));
  }
  for (const block of oldCooldown) {
    newBlocks.push(...convertOldRepeatBlock(block, 'cooldown'));
  }

  const result: WorkoutDefinition = {
    id: raw.id ?? generateId(),
    name: raw.name ?? '',
    blocks: newBlocks,
    targetDistanceMeters: raw.targetDistanceMeters,
    category: raw.category,
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
  };

  return result;
}

/** Convert a single old-format RepeatBlock into new WorkoutBlock(s). */
function convertOldRepeatBlock(
  block: any,
  section: 'warmup' | 'main' | 'cooldown',
): WorkoutBlock[] {
  const intervals: any[] = block.intervals ?? [];
  if (intervals.length === 0) return [];

  const newInnerBlocks = intervals.map((int: any) =>
    convertOldInterval(int, section),
  );

  const repeatCount = block.repeatCount ?? 1;

  if (repeatCount <= 1 && newInnerBlocks.length === 1) {
    return newInnerBlocks;
  }

  if (repeatCount > 1 || newInnerBlocks.length > 1) {
    const rg: RepeatGroup = {
      id: generateId(),
      blockType: 'repeat',
      repetitions: repeatCount,
      name: block.name,
      blocks: newInnerBlocks,
    };
    return [rg];
  }

  return newInnerBlocks;
}

/** Convert a single old-format Interval into a new Segment. */
function convertOldInterval(int: any, section: 'warmup' | 'main' | 'cooldown'): Segment {
  const oldType: string = int.type ?? 'easy';

  let segmentType: SegmentType;
  let intensity: Intensity | undefined;

  switch (oldType) {
    case 'warmup':
      segmentType = 'warmup';
      intensity = 'easy';
      break;
    case 'cooldown':
      segmentType = 'cooldown';
      intensity = 'easy';
      break;
    case 'hard': {
      segmentType = 'run';
      const effort = int.effort as number | undefined;
      if (effort && effort <= 3) intensity = 'moderate';
      else if (effort && effort <= 6) intensity = 'tempo';
      else intensity = 'hard';
      break;
    }
    case 'easy':
    default:
      if (section === 'warmup') {
        segmentType = 'warmup';
      } else if (section === 'cooldown') {
        segmentType = 'cooldown';
      } else {
        segmentType = 'recovery';
      }
      intensity = 'easy';
      break;
  }

  const durationSeconds: number = int.durationSeconds ?? 0;
  const distanceMeters: number | undefined = int.distanceMeters;

  let target: SegmentTarget;
  if (distanceMeters && distanceMeters > 0 && !durationSeconds) {
    target = { type: 'distance', distanceMeters };
  } else {
    target = { type: 'time', durationSeconds };
  }

  const targetPace: number | undefined = typeof int.targetPace === 'number' ? int.targetPace : undefined;

  // Intensity and target pace are mutually exclusive; an explicit pace wins.
  return {
    id: generateId(),
    blockType: 'segment',
    segmentType,
    label: int.label,
    target,
    intensity: targetPace != null ? undefined : intensity,
    targetPace,
  };
}

// ── Workouts (CRUD) ──────────────────────────────────────────────────

export async function loadWorkouts(): Promise<WorkoutDefinition[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.WORKOUTS);
  if (!raw) return [];
  const parsed = JSON.parse(raw) as any[];
  return parsed.map((raw) => sanitizeWorkoutDefinition(migrateToBlockModel(raw)));
}

const workoutsSavedListeners = new Set<() => void>();
const historySavedListeners = new Set<() => void>();

/** Called after every successful saveWorkouts(). Returns an unsubscribe function. */
export function onWorkoutsSaved(listener: () => void): () => void {
  workoutsSavedListeners.add(listener);
  return () => workoutsSavedListeners.delete(listener);
}

/** Called after history is written. Returns an unsubscribe function. */
export function onHistorySaved(listener: () => void): () => void {
  historySavedListeners.add(listener);
  return () => historySavedListeners.delete(listener);
}

function notifyHistorySaved(): void {
  historySavedListeners.forEach((listener) => listener());
}

export async function saveWorkouts(
  workouts: WorkoutDefinition[]
): Promise<void> {
  await AsyncStorage.setItem(
    STORAGE_KEYS.WORKOUTS,
    JSON.stringify(workouts)
  );
  workoutsSavedListeners.forEach((listener) => listener());
}

export async function saveWorkout(
  workout: WorkoutDefinition
): Promise<void> {
  const sanitized = sanitizeWorkoutDefinition(workout);
  const classification = classifyWorkout(sanitized);
  const toSave: WorkoutDefinition = {
    ...sanitized,
    activityType: classification === 'running' ? undefined : classification,
  };
  const existing = await loadWorkouts();
  const idx = existing.findIndex((w) => w.id === toSave.id);
  if (idx >= 0) {
    existing[idx] = toSave;
  } else {
    existing.unshift(toSave);
  }
  await saveWorkouts(existing);
}

export async function deleteWorkout(id: string): Promise<void> {
  const existing = await loadWorkouts();
  await saveWorkouts(existing.filter((w) => w.id !== id));

  import('../sync/cloudSync').then(({ trackWorkoutDeletion }) => {
    trackWorkoutDeletion(id);
  }).catch(() => {});
}

export async function togglePin(id: string): Promise<boolean> {
  const existing = await loadWorkouts();
  const idx = existing.findIndex((w) => w.id === id);
  if (idx < 0) return false;
  const next = !existing[idx].isFavorite;
  const now = Date.now();
  existing[idx] = {
    ...existing[idx],
    isFavorite: next,
    pinnedAt: next ? now : undefined,
    updatedAt: now,
  };
  await saveWorkouts(existing);
  return next;
}

export async function duplicateWorkout(id: string): Promise<WorkoutDefinition | null> {
  const existing = await loadWorkouts();
  const source = existing.find((w) => w.id === id);
  if (!source) return null;
  const now = Date.now();
  const copy: WorkoutDefinition = {
    ...source,
    id: generateId(),
    name: `${source.name} (copy)`,
    isFavorite: false,
    lastUsedAt: undefined,
    createdAt: now,
    updatedAt: now,
  };
  existing.unshift(copy);
  await saveWorkouts(existing);
  return copy;
}

export async function markWorkoutUsed(id: string): Promise<void> {
  const existing = await loadWorkouts();
  const idx = existing.findIndex((w) => w.id === id);
  if (idx < 0) return;
  const now = Date.now();
  existing[idx] = { ...existing[idx], lastUsedAt: now, updatedAt: now };
  await saveWorkouts(existing);
}

// ── History ──────────────────────────────────────────────────────────

let _historyLock: Promise<void> = Promise.resolve();

export function withHistoryLock<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = _historyLock;
  _historyLock = next;
  return prev.then(fn).finally(() => release!());
}

/**
 * Early 1.10.0 builds kept heart rate readings inside the history entry.
 * Move them to the run's sample file and keep only the summary.
 */
export function moveInlineHeartRate(entry: CompletedWorkout): CompletedWorkout {
  const hr = entry.heartRate as (CompletedWorkout['heartRate'] & { samples?: HrSample[] }) | undefined;
  if (!hr?.samples) return entry;
  const { samples, ...summary } = hr;
  if (!hasHeartRateSamples(entry.id)) saveHeartRateSamples(entry.id, samples);
  return { ...entry, heartRate: { ...summary, sampleCount: samples.length } };
}

export async function loadHistory(): Promise<CompletedWorkout[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.HISTORY);
  if (!raw) return [];
  const parsed = JSON.parse(raw) as CompletedWorkout[];
  return parsed.map((entry) => {
    if (entry.configuration) {
      entry.configuration = migrateToBlockModel(entry.configuration);
    }
    return moveInlineHeartRate(entry);
  });
}

/** In-memory guard so a discard can block a save that has not started yet. */
const preventedHistorySaves = new Set<string>();

/** Stop a completed workout from being written, including a save still in flight. */
export function preventCompletedWorkoutSave(id: string): void {
  preventedHistorySaves.add(id);
}

export function isCompletedWorkoutSavePrevented(id: string): boolean {
  return preventedHistorySaves.has(id);
}

export async function saveCompletedWorkout(
  entry: CompletedWorkout
): Promise<void> {
  return withHistoryLock(async () => {
    const { isHistoryIdDeleted } = await import('../sync/cloudSync');
    const deleted = await isHistoryIdDeleted(entry.id).catch(() => false);
    const history = await loadHistory();
    const alreadySaved = history.some((item) => item.id === entry.id);
    if (
      !shouldPersistCompletedWorkout({
        prevented: preventedHistorySaves.has(entry.id),
        deleted,
        alreadySaved,
      })
    ) {
      return;
    }
    history.unshift(entry);
    if (history.length > 200) history.length = 200;
    await AsyncStorage.setItem(
      STORAGE_KEYS.HISTORY,
      JSON.stringify(history)
    );
    notifyHistorySaved();
  });
}

export async function updateHistoryEntry(
  id: string,
  updater: (entry: CompletedWorkout) => CompletedWorkout,
): Promise<CompletedWorkout[]> {
  return withHistoryLock(async () => {
    const history = await loadHistory();
    const idx = history.findIndex((h) => h.id === id);
    if (idx >= 0) {
      history[idx] = { ...updater(history[idx]), updatedAt: Date.now() };
      await AsyncStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
      notifyHistorySaved();
    }
    return history;
  });
}

export async function deleteHistoryEntry(id: string): Promise<CompletedWorkout[]> {
  const result = await deleteHistoryEntryDetailed(id);
  return result.history;
}

export async function deleteHistoryEntryDetailed(
  id: string,
): Promise<{ history: CompletedWorkout[]; existed: boolean }> {
  return withHistoryLock(async () => {
    const history = await loadHistory();
    const updated = history.filter((h) => h.id !== id);
    const existed = updated.length !== history.length;
    if (existed) {
      await AsyncStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(updated));
    }
    deleteHeartRateSamples(id);

    // Record the tombstone even when the entry is already gone so a later
    // sync cannot restore a run the athlete already deleted.
    const { trackHistoryDeletion } = await import('../sync/cloudSync');
    await trackHistoryDeletion(id);

    if (existed) notifyHistorySaved();
    return { history: updated, existed };
  });
}

export async function clearHistory(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEYS.HISTORY);
  clearAllHeartRateSamples();
  notifyHistorySaved();
}

export async function clearAllUserData(): Promise<void> {
  await AsyncStorage.multiRemove([
    STORAGE_KEYS.WORKOUTS,
    STORAGE_KEYS.HISTORY,
    '@pacecue/last_sync',
    '@pacecue/deleted_workout_ids',
    '@pacecue/deleted_history_ids',
    '@pacecue/pending_schedule_unlinks',
    '@pacecue/plan_cache',
    '@pacecue/recurrence_cache',
    '@pacecue/configure_drafts',
  ]);
  clearAllHeartRateSamples();
  await import('../heartRate/hrConsent')
    .then(({ clearHrCloudConsent }) => clearHrCloudConsent())
    .catch(() => {});
}

// ── Settings ─────────────────────────────────────────────────────────

const PROGRESS_CUE_BASES = new Set(['time', 'distance', 'auto']);
const CUE_DISTANCE_PRESETS = new Set(['off', 'quarter', 'half', 'full']);
const SPLIT_DISTANCE_PRESETS = new Set(['quarter', 'half', 'full']);
const AUDIO_CUE_MODES = new Set(['voice', 'beeps', 'both', 'silent']);
const DATA_MODES = new Set(['off', 'record', 'announce']);
const HR_ANNOUNCEMENT_FREQUENCIES = new Set([60, 120, 180, 300]);
const HR_ANNOUNCEMENT_FORMATS = new Set(['short', 'long']);
const DISTANCE_ALGORITHMS = new Set(['speed', 'positional', 'shadow']);
const TIME_CALLOUT_STEPS = new Set([60, 120, 300, 600]);

/** Fill defaults and drop unknown cue-schedule values from older saves. */
export function normalizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const parsed: AppSettings = { ...DEFAULT_SETTINGS, ...raw };
  if (typeof (parsed.countdownWarningSeconds as unknown) === 'number') {
    parsed.countdownWarningSeconds = [parsed.countdownWarningSeconds as unknown as number];
  }
  if (!PROGRESS_CUE_BASES.has(parsed.progressCueBasis)) parsed.progressCueBasis = 'time';
  if (!PROGRESS_CUE_BASES.has(parsed.paceCueBasis)) parsed.paceCueBasis = 'time';
  if (!CUE_DISTANCE_PRESETS.has(parsed.progressCueDistance)) parsed.progressCueDistance = 'full';
  if (!CUE_DISTANCE_PRESETS.has(parsed.paceCueDistance)) parsed.paceCueDistance = 'half';
  if (!SPLIT_DISTANCE_PRESETS.has(parsed.splitDistance)) parsed.splitDistance = DEFAULT_SETTINGS.splitDistance;
  if (!AUDIO_CUE_MODES.has(parsed.audioCueMode)) parsed.audioCueMode = DEFAULT_SETTINGS.audioCueMode;
  if (parsed.voiceEngine !== 'device' && parsed.voiceEngine !== 'premium') parsed.voiceEngine = 'premium';
  if (!PREMIUM_VOICES.some((v) => v.id === parsed.premiumVoiceId)) {
    parsed.premiumVoiceId = DEFAULT_PREMIUM_VOICE_ID;
  }
  if (!raw?.paceUnit) {
    parsed.paceUnit = localeDefaultPaceUnit();
  }

  // ── Migrate legacy paceMode / hrMode → independent booleans ──
  // Saves written before the decoupled model only have paceMode / hrMode.
  // Detect that by checking for the new boolean fields in the raw payload.
  const rawObj = raw as Record<string, unknown> | null | undefined;

  if (rawObj && !('paceAnnounceEnabled' in rawObj)) {
    // Legacy save — derive booleans from the old DataMode fields.
    const legacyPace = DATA_MODES.has(rawObj.paceMode as string)
      ? (rawObj.paceMode as string)
      : (rawObj.paceTrackingEnabled === false ? 'off' : DEFAULT_SETTINGS.paceMode);
    parsed.paceTrackingEnabled = legacyPace !== 'off';
    parsed.paceAnnounceEnabled = legacyPace === 'announce';
  }

  if (rawObj && !('hrRecordEnabled' in rawObj)) {
    const legacyHr = DATA_MODES.has(rawObj.hrMode as string)
      ? (rawObj.hrMode as string)
      : DEFAULT_SETTINGS.hrMode;
    parsed.hrRecordEnabled = legacyHr !== 'off';
    parsed.hrAnnounceEnabled = legacyHr === 'announce';
  }

  // New boolean field defaults
  if (typeof parsed.transitionCueEnabled !== 'boolean') parsed.transitionCueEnabled = true;
  if (typeof parsed.paceAlertEnabled !== 'boolean') parsed.paceAlertEnabled = true;
  if (typeof parsed.hrAlertEnabled !== 'boolean') parsed.hrAlertEnabled = true;

  // ── Derive legacy paceMode / hrMode from booleans ──
  // These derived fields keep the workout runner and cue engine working unchanged.
  parsed.paceMode = !parsed.paceTrackingEnabled ? 'off'
    : parsed.paceAnnounceEnabled ? 'announce'
    : 'record';
  parsed.hrMode = !parsed.hrRecordEnabled ? 'off'
    : parsed.hrAnnounceEnabled ? 'announce'
    : 'record';

  // ── Migrate duckOtherAudio → audioInterruptionMode ──
  const INTERRUPTION_MODES = new Set(['mix', 'duck', 'pause']);
  if (rawObj && !('audioInterruptionMode' in rawObj)) {
    parsed.audioInterruptionMode = parsed.duckOtherAudio ? 'duck' : 'mix';
  }
  if (!INTERRUPTION_MODES.has(parsed.audioInterruptionMode)) {
    parsed.audioInterruptionMode = DEFAULT_SETTINGS.audioInterruptionMode;
  }
  // Keep duckOtherAudio in sync for any code that still reads it
  parsed.duckOtherAudio = parsed.audioInterruptionMode !== 'mix';

  // Validate remaining fields
  if (!HR_ANNOUNCEMENT_FREQUENCIES.has(parsed.hrAnnouncementFrequency)) {
    parsed.hrAnnouncementFrequency = DEFAULT_SETTINGS.hrAnnouncementFrequency;
  }
  if (!HR_ANNOUNCEMENT_FORMATS.has(parsed.hrAnnouncementFormat)) {
    parsed.hrAnnouncementFormat = DEFAULT_SETTINGS.hrAnnouncementFormat;
  }
  if (typeof parsed.distanceCalloutEnabled !== 'boolean') {
    parsed.distanceCalloutEnabled = DEFAULT_SETTINGS.distanceCalloutEnabled;
  }
  if (!CUE_DISTANCE_PRESETS.has(parsed.distanceCalloutStep) || parsed.distanceCalloutStep === 'off') {
    parsed.distanceCalloutStep = DEFAULT_SETTINGS.distanceCalloutStep;
  }

  if (typeof parsed.timeCalloutEnabled !== 'boolean') {
    parsed.timeCalloutEnabled = DEFAULT_SETTINGS.timeCalloutEnabled;
  }
  if (!TIME_CALLOUT_STEPS.has(parsed.timeCalloutStep)) {
    parsed.timeCalloutStep = DEFAULT_SETTINGS.timeCalloutStep;
  }

  if (!DISTANCE_ALGORITHMS.has(parsed.distanceAlgorithm)) {
    parsed.distanceAlgorithm = DEFAULT_SETTINGS.distanceAlgorithm;
  }

  if (typeof parsed.workoutCompleteNotification !== 'boolean') {
    parsed.workoutCompleteNotification = DEFAULT_SETTINGS.workoutCompleteNotification;
  }

  return parsed;
}

export async function loadSettings(): Promise<AppSettings> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.SETTINGS);
  if (!raw) {
    return { ...DEFAULT_SETTINGS, paceUnit: localeDefaultPaceUnit() };
  }
  return normalizeSettings(JSON.parse(raw));
}

const settingsSavedListeners = new Set<() => void>();

/** Called after every successful saveSettings(). Returns an unsubscribe function. */
export function onSettingsSaved(listener: () => void): () => void {
  settingsSavedListeners.add(listener);
  return () => settingsSavedListeners.delete(listener);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(
    STORAGE_KEYS.SETTINGS,
    JSON.stringify(normalizeSettings(settings))
  );
  settingsSavedListeners.forEach((listener) => listener());
}
