/**
 * Pure heart rate threshold alert engine.
 *
 * Detects sustained above-target heart rate and sustained recovery, using
 * hysteresis (recovery buffer) to prevent noisy oscillation around the
 * threshold. All timing is based on explicit timestamps so the engine is
 * fully deterministic and testable without real timers.
 *
 * No React, React Native, AsyncStorage, or audio imports — this module is
 * independently testable in a plain Node.js environment.
 */

// ── Tuning constants (centralised for easy adjustment) ───────────────

/** Seconds HR must stay above the ceiling before an above-target warning. */
export const HR_ALERT_ABOVE_PERSISTENCE_MS = 10_000;

/** Seconds HR must stay at or below (ceiling − buffer) before recovery is announced. */
export const HR_ALERT_RECOVERY_PERSISTENCE_MS = 10_000;

/** BPM below the ceiling that HR must reach for recovery to begin. */
export const HR_ALERT_RECOVERY_BUFFER_BPM = 3;

/** Seconds between repeated above-target reminders once the first warning has fired. */
export const HR_ALERT_REMINDER_INTERVAL_MS = 60_000;

/**
 * Maximum gap between evaluations before timing is considered unreliable.
 * Gaps larger than this (e.g. from JS being throttled in the background)
 * reset the persistence timer because we cannot prove HR remained in the
 * same zone continuously.
 */
export const HR_ALERT_MAX_EVAL_GAP_MS = 5_000;

// ── Types ────────────────────────────────────────────────────────────

export type HrAlertPhase =
  | 'within_target'
  | 'pending_above'
  | 'above_target'
  | 'pending_recovery';

export interface HrAlertState {
  phase: HrAlertPhase;
  /** The ceiling this state was computed against, or null when inactive. */
  ceilingBpm: number | null;
  /** Timestamp when the current phase began (used for persistence checks). */
  phaseEnteredAt: number;
  /** Timestamp of the most recent above-target warning or reminder. */
  lastWarningAt: number | null;
  /** Timestamp of the most recent evaluation. */
  lastEvaluatedAt: number;
  /** Whether at least one above-target warning has been emitted since entering this target. */
  hasWarned: boolean;
}

export type HrAlertEventType =
  | 'above_target'
  | 'still_above_target'
  | 'back_in_target';

export interface HrAlertEvent {
  type: HrAlertEventType;
  bpm: number;
}

export interface HrAlertInput {
  /** Current heart rate reading, or null when unavailable. */
  bpm: number | null;
  /** Effective HR ceiling for the current segment, or null when no target exists. */
  ceilingBpm: number | null;
  /** Whether HR alerts are enabled (global + per-segment). */
  enabled: boolean;
  /** Current timestamp (ms). */
  timestamp: number;
}

export interface HrAlertResult {
  state: HrAlertState;
  event: HrAlertEvent | null;
}

// ── Ceiling resolution ───────────────────────────────────────────────

/**
 * Determine the effective HR ceiling for threshold alerts from a segment's
 * target configuration.
 *
 * - `below` (default): `targetHeartRate` is the ceiling.
 * - `range`: the upper bound (`hrTargetMax`) is the ceiling.
 * - `zone`: the upper bound if explicitly set, otherwise no ceiling.
 *
 * Returns `null` when no meaningful ceiling can be determined.
 */
export function resolveHrCeiling(
  targetHeartRate?: number,
  hrTargetMode?: 'below' | 'range' | 'zone',
  hrTargetMax?: number,
): number | null {
  switch (hrTargetMode) {
    case 'range':
      return hrTargetMax ?? null;
    case 'zone':
      return hrTargetMax ?? null;
    case 'below':
    default:
      return targetHeartRate ?? null;
  }
}

// ── State factory ────────────────────────────────────────────────────

/** Create a clean initial alert state. */
export function createHrAlertState(timestamp = 0): HrAlertState {
  return {
    phase: 'within_target',
    ceilingBpm: null,
    phaseEnteredAt: timestamp,
    lastWarningAt: null,
    lastEvaluatedAt: timestamp,
    hasWarned: false,
  };
}

/**
 * Suspend the alert state for a pause. Preserves `hasWarned` and
 * `ceilingBpm` so the same target isn't re-warned, but resets
 * persistence timing so paused time doesn't count.
 */
export function suspendHrAlertState(state: HrAlertState): HrAlertState {
  return { ...state, lastEvaluatedAt: 0 };
}

/**
 * Resume the alert state after a pause. Requires fresh HR readings
 * before continuing detection — resets `phaseEnteredAt` so any pending
 * persistence timer restarts from the resume point.
 */
export function resumeHrAlertState(state: HrAlertState, timestamp: number): HrAlertState {
  return {
    ...state,
    phaseEnteredAt: timestamp,
    lastEvaluatedAt: timestamp,
    // Reset the reminder timer so a stale pause gap doesn't cause
    // an immediate reminder on resume.
    lastWarningAt: state.phase === 'above_target' ? timestamp : state.lastWarningAt,
  };
}

// ── Core evaluation ──────────────────────────────────────────────────

/**
 * Evaluate a single heart rate reading against the threshold.
 *
 * Call this on every tick (typically every 200 ms). The function is pure:
 * it returns the next state and an optional event without side effects.
 */
export function evaluateHrAlert(
  prev: HrAlertState,
  input: HrAlertInput,
): HrAlertResult {
  const { bpm, ceilingBpm, enabled, timestamp } = input;
  const noEvent = (state: HrAlertState): HrAlertResult => ({ state, event: null });

  // ── Disabled or no target: idle ──
  if (!enabled || ceilingBpm == null) {
    return noEvent({
      ...createHrAlertState(timestamp),
      lastEvaluatedAt: timestamp,
    });
  }

  // ── Target changed: reset cleanly ──
  if (prev.ceilingBpm !== ceilingBpm) {
    return noEvent({
      ...createHrAlertState(timestamp),
      ceilingBpm,
      lastEvaluatedAt: timestamp,
    });
  }

  // ── No valid reading: suspend timing, keep phase ──
  if (bpm == null || bpm <= 0) {
    return noEvent({
      ...prev,
      phaseEnteredAt: timestamp,
      lastEvaluatedAt: timestamp,
      // Reset lastWarningAt so a stale gap doesn't cause an immediate
      // reminder once the sensor reconnects.
      lastWarningAt: prev.phase === 'above_target' ? timestamp : prev.lastWarningAt,
    });
  }

  // ── Gap detection: treat large eval gaps as unreliable ──
  let state = { ...prev, ceilingBpm, lastEvaluatedAt: timestamp };
  if (timestamp - prev.lastEvaluatedAt > HR_ALERT_MAX_EVAL_GAP_MS) {
    state.phaseEnteredAt = timestamp;
    if (state.phase === 'above_target') {
      state.lastWarningAt = timestamp;
    }
  }

  const isAbove = bpm > ceilingBpm;
  const recoveryThreshold = ceilingBpm - HR_ALERT_RECOVERY_BUFFER_BPM;
  const isBelowRecovery = bpm <= recoveryThreshold;
  const elapsed = timestamp - state.phaseEnteredAt;

  switch (state.phase) {
    // ── Within target ──
    case 'within_target': {
      if (isAbove) {
        return noEvent({
          ...state,
          phase: 'pending_above',
          phaseEnteredAt: timestamp,
        });
      }
      return noEvent(state);
    }

    // ── Pending above: waiting for sustained above-target ──
    case 'pending_above': {
      if (!isAbove) {
        // Dropped back — false alarm
        return noEvent({
          ...state,
          phase: 'within_target',
          phaseEnteredAt: timestamp,
        });
      }
      if (elapsed >= HR_ALERT_ABOVE_PERSISTENCE_MS) {
        // Sustained above target — emit warning
        return {
          state: {
            ...state,
            phase: 'above_target',
            phaseEnteredAt: timestamp,
            lastWarningAt: timestamp,
            hasWarned: true,
          },
          event: { type: 'above_target', bpm },
        };
      }
      return noEvent(state);
    }

    // ── Above target: warned, waiting for reminder or recovery ──
    case 'above_target': {
      if (isBelowRecovery) {
        // Dropped below recovery threshold — start recovery window
        return noEvent({
          ...state,
          phase: 'pending_recovery',
          phaseEnteredAt: timestamp,
        });
      }
      if (!isAbove) {
        // Between ceiling and recovery buffer — in hysteresis zone.
        // Don't start recovery, don't fire reminder. Just wait.
        return noEvent(state);
      }
      // Still above ceiling — check for reminder
      const sinceLastWarning = timestamp - (state.lastWarningAt ?? 0);
      if (sinceLastWarning >= HR_ALERT_REMINDER_INTERVAL_MS) {
        return {
          state: { ...state, lastWarningAt: timestamp },
          event: { type: 'still_above_target', bpm },
        };
      }
      return noEvent(state);
    }

    // ── Pending recovery: waiting for sustained below-threshold ──
    case 'pending_recovery': {
      if (isAbove) {
        // Rose back above ceiling — cancel recovery, back to above_target
        return noEvent({
          ...state,
          phase: 'above_target',
          phaseEnteredAt: timestamp,
          // Don't reset lastWarningAt so reminders don't double-fire
        });
      }
      if (!isBelowRecovery) {
        // In the hysteresis zone (above recovery threshold but at/below ceiling).
        // Reset the recovery timer — we need sustained below-recovery readings.
        return noEvent({
          ...state,
          phaseEnteredAt: timestamp,
        });
      }
      if (elapsed >= HR_ALERT_RECOVERY_PERSISTENCE_MS) {
        // Sustained recovery — announce and return to within_target
        return {
          state: {
            ...state,
            phase: 'within_target',
            phaseEnteredAt: timestamp,
            hasWarned: false,
            lastWarningAt: null,
          },
          event: { type: 'back_in_target', bpm },
        };
      }
      return noEvent(state);
    }

    default:
      return noEvent(state);
  }
}
