/**
 * Mid-workout editing functions for the workout engine.
 *
 * These operate on the EngineState and return a new state with the
 * requested modifications applied. All functions are pure — they don't
 * mutate inputs.
 *
 * Key design decisions:
 * - Completed intervals (index < currentIndex) are never modified.
 * - The current interval can be extended, have targets changed, or be skipped.
 * - Upcoming intervals can be freely restructured, reordered, deleted, or added.
 * - Every FlatInterval retains a stable `index` field for tracking.
 * - When the current segment's duration is shortened below elapsed time,
 *   the caller should offer to advance immediately.
 */

import {
  EngineState,
  FlatInterval,
  generateId,
  isUntimedInterval,
  DISTANCE_INTERVAL_MAX_MS,
  AudioMuteOverride,
  DEFAULT_AUDIO_MUTE,
  type MuteDuration,
  type Intensity,
} from './workoutTypes';

// ── Extend current segment ───────────────────────────────────────────

/**
 * Add or subtract time from the current segment.
 * Returns null if the new duration would be <= 0.
 */
export function extendCurrentSegment(
  state: EngineState,
  deltaSeconds: number,
): EngineState | null {
  const ci = state.intervals[state.currentIndex];
  if (!ci || isUntimedInterval(ci)) return null;

  const newDuration = ci.durationSeconds + deltaSeconds;
  if (newDuration <= 0) return null;

  const intervals = [...state.intervals];
  intervals[state.currentIndex] = { ...ci, durationSeconds: newDuration };

  // Adjust intervalEndsAt by the same delta
  const deltaMs = deltaSeconds * 1000;
  if (state.phase === 'running') {
    return {
      ...state,
      intervals,
      intervalEndsAt: state.intervalEndsAt + deltaMs,
    };
  }
  if (state.phase === 'paused') {
    return {
      ...state,
      intervals,
      pausedRemaining: Math.max(0, state.pausedRemaining + deltaMs),
    };
  }
  return { ...state, intervals };
}

// ── Update targets on current or upcoming segment ────────────────────

export interface SegmentTargetUpdate {
  targetPace?: number | null;
  targetHeartRate?: number | null;
  hrTargetMode?: 'below' | 'range' | 'zone' | null;
  hrTargetMax?: number | null;
  intensity?: Intensity;
  durationSeconds?: number;
  distanceMeters?: number;
  label?: string;
}

/**
 * Update targets on a specific interval by its position in the array.
 * Returns null if the index is in the completed range.
 */
export function updateSegmentTargets(
  state: EngineState,
  intervalIndex: number,
  update: SegmentTargetUpdate,
): EngineState | null {
  if (intervalIndex < state.currentIndex) return null;
  if (intervalIndex >= state.intervals.length) return null;

  const intervals = [...state.intervals];
  const existing = intervals[intervalIndex];
  const updated: FlatInterval = { ...existing };

  if (update.targetPace !== undefined) {
    updated.targetPace = update.targetPace ?? undefined;
  }
  if (update.targetHeartRate !== undefined) {
    updated.targetHeartRate = update.targetHeartRate ?? undefined;
  }
  if (update.hrTargetMode !== undefined) {
    updated.hrTargetMode = update.hrTargetMode ?? undefined;
  }
  if (update.hrTargetMax !== undefined) {
    updated.hrTargetMax = update.hrTargetMax ?? undefined;
  }
  if (update.intensity !== undefined) {
    updated.intensity = update.intensity;
  }
  if (update.label !== undefined) {
    updated.label = update.label;
  }

  // Duration change on current interval adjusts the timer
  if (update.durationSeconds !== undefined && intervalIndex === state.currentIndex) {
    const delta = update.durationSeconds - existing.durationSeconds;
    updated.durationSeconds = update.durationSeconds;
    if (state.phase === 'running') {
      intervals[intervalIndex] = updated;
      return {
        ...state,
        intervals,
        intervalEndsAt: state.intervalEndsAt + delta * 1000,
      };
    }
    if (state.phase === 'paused') {
      intervals[intervalIndex] = updated;
      return {
        ...state,
        intervals,
        pausedRemaining: Math.max(0, state.pausedRemaining + delta * 1000),
      };
    }
  } else if (update.durationSeconds !== undefined) {
    updated.durationSeconds = update.durationSeconds;
  }

  intervals[intervalIndex] = updated;
  return { ...state, intervals };
}

/**
 * Apply the same target update to all upcoming intervals that match a
 * given segment type. Useful for "apply to all remaining intervals of
 * this type."
 */
export function updateMatchingUpcomingTargets(
  state: EngineState,
  segmentType: string,
  update: SegmentTargetUpdate,
): EngineState {
  const intervals = [...state.intervals];
  for (let i = state.currentIndex + 1; i < intervals.length; i++) {
    if (intervals[i].segmentType === segmentType) {
      const existing = intervals[i];
      const patched: FlatInterval = { ...existing };
      if (update.targetPace !== undefined) patched.targetPace = update.targetPace ?? undefined;
      if (update.targetHeartRate !== undefined) patched.targetHeartRate = update.targetHeartRate ?? undefined;
      if (update.hrTargetMode !== undefined) patched.hrTargetMode = update.hrTargetMode ?? undefined;
      if (update.hrTargetMax !== undefined) patched.hrTargetMax = update.hrTargetMax ?? undefined;
      if (update.intensity !== undefined) patched.intensity = update.intensity;
      if (update.durationSeconds !== undefined) patched.durationSeconds = update.durationSeconds;
      if (update.label !== undefined) patched.label = update.label;
      intervals[i] = patched;
    }
  }
  return { ...state, intervals };
}

// ── Replace upcoming segments ────────────────────────────────────────

/**
 * Replace all intervals after `currentIndex` with a new set.
 * Must be called while paused. Re-indexes the new intervals.
 */
export function replaceUpcomingSegments(
  state: EngineState,
  newUpcoming: FlatInterval[],
): EngineState {
  const completed = state.intervals.slice(0, state.currentIndex);
  const current = state.intervals[state.currentIndex];
  const reindexed = newUpcoming.map((interval, i) => ({
    ...interval,
    index: state.currentIndex + 1 + i,
  }));
  return {
    ...state,
    intervals: current
      ? [...completed, current, ...reindexed]
      : [...completed, ...reindexed],
  };
}

// ── Delete an upcoming segment ───────────────────────────────────────

/**
 * Remove an upcoming interval by its position.
 * Cannot delete the current or completed intervals.
 */
export function deleteUpcomingSegment(
  state: EngineState,
  intervalIndex: number,
): EngineState | null {
  if (intervalIndex <= state.currentIndex) return null;
  if (intervalIndex >= state.intervals.length) return null;

  const intervals = state.intervals.filter((_, i) => i !== intervalIndex);
  // Re-index everything after the deletion point
  for (let i = intervalIndex; i < intervals.length; i++) {
    intervals[i] = { ...intervals[i], index: i };
  }
  return { ...state, intervals };
}

// ── Reorder upcoming segments ────────────────────────────────────────

/**
 * Move an upcoming interval from one position to another.
 * Both positions must be after currentIndex.
 */
export function reorderUpcomingSegment(
  state: EngineState,
  fromIndex: number,
  toIndex: number,
): EngineState | null {
  const minEditable = state.currentIndex + 1;
  if (fromIndex < minEditable || toIndex < minEditable) return null;
  if (fromIndex >= state.intervals.length || toIndex >= state.intervals.length) return null;
  if (fromIndex === toIndex) return state;

  const intervals = [...state.intervals];
  const [moved] = intervals.splice(fromIndex, 1);
  intervals.splice(toIndex, 0, moved);

  // Re-index from the earliest affected position
  const start = Math.min(fromIndex, toIndex);
  for (let i = start; i < intervals.length; i++) {
    intervals[i] = { ...intervals[i], index: i };
  }
  return { ...state, intervals };
}

// ── Duplicate a segment ──────────────────────────────────────────────

/**
 * Duplicate a segment and insert the copy immediately after it.
 * Works on current and upcoming intervals.
 */
export function duplicateSegment(
  state: EngineState,
  intervalIndex: number,
): EngineState | null {
  if (intervalIndex < state.currentIndex) return null;
  if (intervalIndex >= state.intervals.length) return null;

  const original = state.intervals[intervalIndex];
  const copy: FlatInterval = {
    ...original,
    index: intervalIndex + 1,
  };

  const intervals = [...state.intervals];
  intervals.splice(intervalIndex + 1, 0, copy);

  // Re-index from the insertion point
  for (let i = intervalIndex + 1; i < intervals.length; i++) {
    intervals[i] = { ...intervals[i], index: i };
  }
  return { ...state, intervals };
}

// ── Add a new segment ────────────────────────────────────────────────

/**
 * Append a new interval at the end of the workout.
 */
export function appendSegment(
  state: EngineState,
  interval: Omit<FlatInterval, 'index'>,
): EngineState {
  const idx = state.intervals.length;
  const newInterval: FlatInterval = { ...interval, index: idx } as FlatInterval;
  return {
    ...state,
    intervals: [...state.intervals, newInterval],
  };
}

// ── Audio mute management ────────────────────────────────────────────

/** Create a mute override from a chosen duration. */
export function createMuteOverride(
  duration: MuteDuration,
  now = Date.now(),
): AudioMuteOverride {
  let expiresAt: number | null = null;
  if (duration.type === 'minutes') {
    expiresAt = now + duration.minutes * 60 * 1000;
  }
  return {
    allMuted: true,
    expiresAt,
    muteDuration: duration,
    categoryMutes: {},
  };
}

/** Clear any active mute, restoring normal audio. */
export function clearMuteOverride(): AudioMuteOverride {
  return { ...DEFAULT_AUDIO_MUTE };
}

/** Toggle an individual category mute independently of the global mute. */
export function toggleCategoryMute(
  current: AudioMuteOverride,
  category: keyof AudioMuteOverride['categoryMutes'],
  muted: boolean,
): AudioMuteOverride {
  return {
    ...current,
    categoryMutes: {
      ...current.categoryMutes,
      [category]: muted,
    },
  };
}

/**
 * Check if the timed mute has expired and should be cleared.
 * Returns the same override if still active, or a cleared one if expired.
 */
export function checkMuteExpiry(
  mute: AudioMuteOverride,
  now = Date.now(),
): AudioMuteOverride {
  if (!mute.allMuted) return mute;
  if (mute.expiresAt != null && now >= mute.expiresAt) {
    return clearMuteOverride();
  }
  return mute;
}

/**
 * Clear "mute until next segment" when the interval advances.
 * Called from the workout runner on segment transitions.
 */
export function clearSegmentMute(mute: AudioMuteOverride): AudioMuteOverride {
  if (mute.muteDuration?.type === 'next_segment') {
    return clearMuteOverride();
  }
  return mute;
}

/**
 * Whether audio should be suppressed for a specific category,
 * considering both the global mute and per-category mutes.
 */
export function isAudioSuppressed(
  mute: AudioMuteOverride,
  category?: keyof AudioMuteOverride['categoryMutes'],
): boolean {
  if (mute.allMuted) return true;
  if (category && mute.categoryMutes[category]) return true;
  return false;
}

// ── Current segment elapsed check ────────────────────────────────────

/**
 * When a segment's duration is shortened below the already-elapsed time,
 * returns `true` to signal that the caller should offer to advance.
 */
export function isCurrentSegmentOverrun(
  state: EngineState,
  now = Date.now(),
): boolean {
  if (state.phase !== 'running' && state.phase !== 'paused') return false;
  const ci = state.intervals[state.currentIndex];
  if (!ci || isUntimedInterval(ci)) return false;

  if (state.phase === 'paused') {
    return state.pausedRemaining <= 0;
  }
  return now >= state.intervalEndsAt;
}
