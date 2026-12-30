/**
 * Workout context attached to run analytics events, so the admin dashboard
 * can see what kind of run someone did and how they got to it.
 *
 * The `workout_started` event follows a standardized schema that separates
 * *where* the user came from (entry_point) from *what* the user is doing
 * (activity_type, completion_type, segment_count, target_type).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  type AppSettings,
  type CompletedWorkout,
  type WorkoutDefinition,
  categorizeWorkout,
  estimatedPlannedSeconds,
  flattenWorkout,
  totalWorkoutDistanceMeters,
  generateId,
} from '../workout/workoutTypes';
import { loadHistory } from '../workout/workoutStorage';
import type { SessionMeta } from '../hooks/useWorkoutRunner';
import type { ActiveSessionSnapshot } from '../workout/activeSession';
import type { WorkoutSource } from '../workout/tempWorkoutCache';
import { resolveActivityType, activityLabel } from '../workout/activityType';

/** A stopped run counts as done once this share of its planned time is covered. */
export const QUALIFYING_PLANNED_FRACTION = 0.5;
/** A stopped run with no planned time counts as done after this long. */
export const QUALIFYING_OPEN_RUN_MS = 10 * 60 * 1000;

const FIRST_RUN_TRACKED_KEY = '@pacecue/first_run_tracked';

// ── Entry point: where in the app the user launched from ─────────────

export type EntryPoint =
  | 'home'
  | 'calendar'
  | 'history'
  | 'favorites'
  | 'library'
  | 'preview'
  | 'templates'
  | 'reminder'
  | 'share_link'
  | 'unknown';

/** Map a WorkoutSource (how the run was started) to an entry point (where in the UI). */
export function resolveEntryPoint(meta?: SessionMeta): EntryPoint {
  const source = resolveWorkoutSource(meta);
  switch (source) {
    case 'quick_start':
    case 'home_next_run':
    case 'first_run_card':
      return 'home';
    case 'calendar':
    case 'ai_plan':
      return 'calendar';
    case 'history_repeat':
      return 'history';
    case 'favorites':
      return 'favorites';
    case 'saved_template':
      return 'library';
    case 'recent_repeat':
    case 'recent_edit':
      return 'home';
    case 'reminder':
      return 'reminder';
    default:
      return 'unknown';
  }
}

// ── Creation method: how this workout config was produced ─────────────

export type CreationMethod =
  | 'new'
  | 'repeat'
  | 'modified_repeat'
  | 'saved'
  | 'quick_start'
  | 'ai_generated'
  | 'imported';

export function resolveCreationMethod(meta?: SessionMeta, workout?: WorkoutDefinition): CreationMethod {
  const source = resolveWorkoutSource(meta);
  if (workout?.origin === 'ai_voice') return 'ai_generated';
  if (workout?.origin === 'imported') return 'imported';
  if (workout?.sharedFrom) return 'imported';
  switch (source) {
    case 'quick_start':
      return 'quick_start';
    case 'recent_repeat':
    case 'history_repeat':
      return 'repeat';
    case 'recent_edit':
      return 'modified_repeat';
    case 'saved_template':
    case 'favorites':
      return 'saved';
    case 'calendar':
    case 'ai_plan':
      return 'ai_generated';
    default:
      return 'new';
  }
}

// ── Completion type: how this workout ends ───────────────────────────

export type CompletionType = 'time' | 'distance' | 'open_ended' | 'mixed';

export function resolveCompletionType(workout: WorkoutDefinition): CompletionType {
  const intervals = flattenWorkout(workout);
  if (intervals.length === 0) return 'open_ended';

  let hasTime = false;
  let hasDistance = false;
  let hasOpen = false;

  for (const i of intervals) {
    if (i.openEnded) hasOpen = true;
    else if (i.distanceMeters && i.distanceMeters > 0 && !i.durationSeconds) hasDistance = true;
    else if (i.durationSeconds > 0) hasTime = true;
    else hasOpen = true;
  }

  const kinds = [hasTime, hasDistance, hasOpen].filter(Boolean).length;
  if (kinds > 1) return 'mixed';
  if (hasDistance) return 'distance';
  if (hasOpen) return 'open_ended';
  return 'time';
}

// ── Target type: what the athlete is aiming at ───────────────────────

export type WorkoutTargetType = 'none' | 'pace' | 'heart_rate' | 'pace_and_hr';

export function resolveTargetType(workout: WorkoutDefinition): WorkoutTargetType {
  const intervals = flattenWorkout(workout);
  const hasPace = intervals.some((i) => i.targetPace != null);
  const hasHr = intervals.some((i) => i.targetHeartRate != null);
  if (hasPace && hasHr) return 'pace_and_hr';
  if (hasPace) return 'pace';
  if (hasHr) return 'heart_rate';
  return 'none';
}

// ── Workout session ID ───────────────────────────────────────────────

/** Generate a unique workout session ID that ties start → end events together. */
export function createWorkoutSessionId(): string {
  return generateId();
}

// ── Legacy source resolution (still used by other analytics events) ──

/** How the run was launched, inferred from the session when the caller didn't say. */
export function resolveWorkoutSource(meta?: SessionMeta): WorkoutSource | 'unknown' {
  if (meta?.source) return meta.source;
  if (meta?.planWorkoutId) return 'calendar';
  if (meta?.quickStartType) return 'quick_start';
  if (meta?.templateId) return 'saved_template';
  return 'unknown';
}

/** Source for a calendar workout: AI training plans vs. the runner's own calendar. */
export function planWorkoutSource(plan?: { race_type: string } | null): WorkoutSource {
  return plan && plan.race_type !== 'custom' ? 'ai_plan' : 'calendar';
}

// ── Full workout context (attached to all run analytics events) ──────

export function buildWorkoutContext(
  workout: WorkoutDefinition,
  settings: AppSettings,
  meta?: SessionMeta,
): Record<string, unknown> {
  const intervals = flattenWorkout(workout);
  const plannedSeconds = estimatedPlannedSeconds(intervals);
  const runSegments = intervals.filter((i) => i.segmentType === 'run');
  return {
    activity_type: resolveActivityType(workout.activityType),
    workout_source: resolveWorkoutSource(meta),
    workout_origin: workout.origin ?? 'manual',
    workout_category: categorizeWorkout(workout),
    quick_start_type: meta?.quickStartType,
    interval_count: intervals.length,
    planned_duration_s: plannedSeconds,
    planned_distance_m: totalWorkoutDistanceMeters(workout),
    has_target_pace: intervals.some((i) => i.targetPace != null),
    is_structured: runSegments.length > 1 || intervals.length > 3,
    audio_cue_mode: settings.audioCueMode,
    voice_engine: settings.voiceEngine,
    pace_tracking_enabled: settings.paceTrackingEnabled,
  };
}

// ── Standardized workout_started properties ──────────────────────────

/**
 * Build the standardized `workout_started` event properties.
 *
 * | Property             | Example                                    |
 * |----------------------|--------------------------------------------|
 * | entry_point          | home, calendar, history, favorites, library |
 * | creation_method      | new, repeat, modified_repeat, saved        |
 * | activity_type        | Outdoor run, Indoor bike                   |
 * | completion_type      | time, distance, open_ended, mixed          |
 * | segment_count        | 8                                          |
 * | target_type          | none, pace, heart_rate, pace_and_hr        |
 * | configuration_changed| true / false                               |
 * | time_to_start_ms     | 4200                                      |
 * | workout_session_id   | unique execution identifier                |
 */
export function buildWorkoutStartedProps(
  workout: WorkoutDefinition,
  settings: AppSettings,
  meta: SessionMeta | undefined,
  opts: {
    configurationChanged: boolean;
    timeToStartMs: number;
    workoutSessionId: string;
  },
): Record<string, unknown> {
  const intervals = flattenWorkout(workout);
  const activity = resolveActivityType(workout.activityType);
  return {
    // Standardized properties
    entry_point: resolveEntryPoint(meta),
    creation_method: resolveCreationMethod(meta, workout),
    activity_type: activityLabel(activity),
    completion_type: resolveCompletionType(workout),
    segment_count: intervals.length,
    target_type: resolveTargetType(workout),
    configuration_changed: opts.configurationChanged,
    time_to_start_ms: opts.timeToStartMs,
    workout_session_id: opts.workoutSessionId,

    // Existing context (kept for backward compat and richer detail)
    ...buildWorkoutContext(workout, settings, meta),
    workout_id: workout.id,
    workout_name: workout.name,
  };
}

export interface RunHistoryContext {
  prior_run_count: number;
  is_first_run: boolean;
  days_since_last_run: number | null;
}

/**
 * Whether a saved history entry counts as a real run. History doesn't record
 * whether a run was stopped early, so this uses how much of the plan was covered.
 */
export function historyEntryQualifies(entry: CompletedWorkout): boolean {
  const config = entry.configuration;
  const plannedDistance = config ? totalWorkoutDistanceMeters(config) : null;
  if (
    plannedDistance &&
    entry.totalDistanceMeters &&
    entry.totalDistanceMeters >= plannedDistance * QUALIFYING_PLANNED_FRACTION
  ) {
    return true;
  }
  const plannedMs = config ? estimatedPlannedSeconds(flattenWorkout(config)) * 1000 : 0;
  return runQualifies(entry.totalDurationMs, plannedMs);
}

/** Qualifying runs saved on this device, newest first. */
export async function loadQualifyingHistory(): Promise<CompletedWorkout[]> {
  try {
    const history = await loadHistory();
    return history.filter(historyEntryQualifies);
  } catch {
    return [];
  }
}

export async function getRunHistoryContext(): Promise<RunHistoryContext> {
  const runs = await loadQualifyingHistory();
  const last = runs[0];
  return {
    prior_run_count: runs.length,
    is_first_run: runs.length === 0,
    days_since_last_run: last
      ? Math.round(((Date.now() - last.completedAt) / 86_400_000) * 10) / 10
      : null,
  };
}

/**
 * Whether a session counts as meaningful exercise.
 *
 * A session qualifies when it meets **either** a relative threshold
 * (≥ 50 % of planned time) **or** an absolute floor (≥ 10 minutes of
 * actual activity).  The absolute floor prevents long workouts from being
 * dismissed just because the runner stopped before the halfway mark — 50
 * minutes of a 120-minute plan is unquestionably real exercise.
 */
export function runQualifies(elapsedMs: number, plannedMs: number): boolean {
  if (elapsedMs >= QUALIFYING_OPEN_RUN_MS) return true;
  if (plannedMs > 0) return elapsedMs >= plannedMs * QUALIFYING_PLANNED_FRACTION;
  return false;
}

// ── Workout outcome classification ──────────────────────────────────
//
// Three independent dimensions describe every ended session:
//
//   outcome        – how the session ended (the user's action)
//   qualifies      – did the athlete actually exercise?  (boolean)
//   completion_pct – how much of the prescribed plan was covered (0-100+)
//
// Earlier versions overloaded the event name (`workout_completed` vs
// `workout_abandoned`) for all three.  Separating them gives cleaner
// product analytics and better post-workout insights.

/** How a workout session ended, from the athlete's perspective. */
export type WorkoutOutcome =
  | 'completed'       // Finished the prescribed workout
  | 'early_finish'    // Stopped before all intervals finished
  | 'discarded'       // User intentionally discarded without saving
  | 'interrupted'     // Session ended unexpectedly (app killed)
  | 'test_session';   // Brief exploratory activity

/** What triggered the end of the workout engine. */
export type EndMethod = 'timer' | 'distance' | 'stop' | 'skip' | 'discard';

/** Elapsed time below which a non-qualifying session is classified as exploratory. */
const TEST_SESSION_MAX_MS = 90_000;

/**
 * Classify how a workout session ended.
 *
 * The returned outcome, together with the separate `qualifies` boolean,
 * determines the analytics event name:
 *
 *   qualifies=true  → `workout_completed`
 *   qualifies=false → `workout_abandoned`
 *   discarded       → `workout_discarded`
 */
export function resolveWorkoutOutcome(opts: {
  endMethod: EndMethod;
  elapsedMs: number;
  plannedMs: number;
  /** True when the structured workout finished before the user acted. */
  structuredComplete: boolean;
}): WorkoutOutcome {
  const { endMethod, elapsedMs, plannedMs, structuredComplete } = opts;

  if (endMethod === 'discard') return 'discarded';

  // Structured workout finished (natural expiration, skip-to-end, or stop during free-run)
  if (structuredComplete) {
    // Skipped through faster than a test session threshold → exploratory
    if (!runQualifies(elapsedMs, plannedMs) && elapsedMs < TEST_SESSION_MAX_MS) {
      return 'test_session';
    }
    return 'completed';
  }

  // User ended the workout before all planned intervals finished
  if (elapsedMs < TEST_SESSION_MAX_MS && !runQualifies(elapsedMs, plannedMs)) {
    return 'test_session';
  }
  return 'early_finish';
}

/** Map an outcome to the backward-compatible analytics event name. */
export function outcomeEventName(outcome: WorkoutOutcome, qualifies: boolean): string {
  if (outcome === 'discarded') return 'workout_discarded';
  return qualifies ? 'workout_completed' : 'workout_abandoned';
}

/**
 * Describes a workout the app closed during, from the snapshot left behind.
 * `seconds_since_save` bounds when the app died: snapshots are written every
 * few seconds while running and on every move to the background.
 */
export function orphanedSessionProps(
  snapshot: ActiveSessionSnapshot,
  now = Date.now(),
): Record<string, unknown> {
  const { engine, workout } = snapshot;
  const endedAt = engine.phase === 'paused' && snapshot.pausedAt != null ? snapshot.pausedAt : snapshot.savedAt;
  const elapsedMs = engine.startedAt > 0 ? Math.max(0, endedAt - engine.startedAt - snapshot.pausedMs) : 0;
  const plannedMs = estimatedPlannedSeconds(engine.intervals) * 1000;
  return {
    activity_type: resolveActivityType(snapshot.activityType ?? workout.activityType),
    workout_id: workout.id,
    workout_name: workout.name,
    workout_source: resolveWorkoutSource(snapshot.sessionMeta),
    phase_at_save: engine.phase,
    app_state_at_save: snapshot.appState ?? 'unknown',
    elapsed_ms: elapsedMs,
    completion_pct: plannedMs > 0 ? Math.round((elapsedMs / plannedMs) * 100) : 0,
    interval_index: engine.currentIndex,
    interval_count: engine.intervals.length,
    distance_m: Math.round(snapshot.totalDistanceMeters),
    uses_gps: snapshot.usesGps,
    seconds_since_save: Math.round(Math.max(0, now - snapshot.savedAt) / 1000),
  };
}

/** Returns true the first time it's called on this device, so first_run_completed fires once. */
export async function markFirstRunTracked(): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(FIRST_RUN_TRACKED_KEY)) return false;
    await AsyncStorage.setItem(FIRST_RUN_TRACKED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}
