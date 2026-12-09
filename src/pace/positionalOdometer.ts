/**
 * Position-first odometer — accuracy-aware, Haversine-based cumulative
 * distance measurement.
 *
 * Design goals:
 * - Use positional (Haversine) distance as the primary distance source.
 * - Use horizontal accuracy to distinguish real movement from GPS jitter,
 *   rather than fixed per-sample distance thresholds.
 * - Handle stationary drift, implausible jumps, pauses, and signal gaps.
 * - Avoid discarding legitimate movement at slow speeds or high sampling rates.
 *
 * This module is a *candidate replacement* for the speed-integration path in
 * paceTracker.ts. It is intentionally separate so both algorithms can run
 * side-by-side during validation.
 */

import type { GpsSample } from './paceTypes';
import { haversineMeters } from './paceTracker';

// ── Constants ────────────────────────────────────────────────

/** Fixes with reported accuracy worse than this are silently ignored. */
const MAX_ACCURACY_METERS = 20;

/**
 * Fastest plausible running speed (m/s). ~2:14/mi, faster than any human
 * mile ever run. Leaves headroom for GPS coordinate noise on top of real speed.
 */
const MAX_PLAUSIBLE_MPS = 12;

/**
 * When consecutive fixes are farther apart in time than this, treat the gap
 * as a signal interruption or pause. Distance across the gap is credited
 * only if the straight-line displacement is plausible.
 */
const GAP_THRESHOLD_MS = 10_000;

/**
 * Time window (ms) over which recent fixes are evaluated for stationary
 * detection. Using a time-based window rather than a sample count avoids
 * false positives at high sampling rates (e.g. 10 Hz) where a count-based
 * window covers too little displacement.
 */
const STATIONARY_WINDOW_MS = 5_000;

/**
 * When the spread of recent fixes (max distance from their centroid) is less
 * than the mean accuracy multiplied by this factor, the athlete is considered
 * stationary and position jitter is not counted as distance.
 */
const STATIONARY_SPREAD_FACTOR = 0.75;

/**
 * After a stationary period, displacement from the stationary anchor must
 * exceed the mean accuracy of recent fixes multiplied by this factor before
 * movement is credited again. Prevents post-stop jitter from registering.
 */
const ESCAPE_ACCURACY_FACTOR = 1.0;

/**
 * Number of consecutive samples whose spread falls below the stationary
 * threshold before the athlete is classified as stationary. Prevents
 * momentary dips (sharp turns, brief slow patches) from triggering
 * false stationary classifications and the enter/escape cycling that
 * follows.
 */
const STATIONARY_CONFIRM_COUNT = 3;

/**
 * Even when the cluster spread is small, sustained net movement across
 * the window suppresses stationary entry. If the displacement between
 * the oldest and newest fix in the window exceeds `meanAccuracy * factor`,
 * the athlete is treated as moving regardless of spread. This prevents
 * the sliding-window problem where a steady walk produces tight clusters
 * that drift forward.
 */
const SUSTAINED_MOVEMENT_FACTOR = 0.6;

// ── Types ────────────────────────────────────────────────────

interface RecentFix {
  lat: number;
  lng: number;
  ts: number;
  acc: number;
}

export interface PositionalOdometerState {
  /** Previous accepted fix. */
  prev: GpsSample | null;
  /** Recent fixes for stationary detection. */
  recentFixes: RecentFix[];
  /** Whether the athlete is currently considered stationary. */
  isStationary: boolean;
  /** Mean position during the most recent stationary period. */
  stationaryAnchor: { lat: number; lng: number } | null;
  /** Mean accuracy during the most recent stationary period. */
  stationaryAccuracy: number;
  /**
   * Consecutive samples where the spread fell below the stationary threshold.
   * Must reach STATIONARY_CONFIRM_COUNT before entering stationary mode.
   * Resets to 0 on any sample where spread is above threshold.
   */
  stationaryConfirm: number;
}

export function createPositionalOdometer(): PositionalOdometerState {
  return {
    prev: null,
    recentFixes: [],
    isStationary: false,
    stationaryAnchor: null,
    stationaryAccuracy: 10,
    stationaryConfirm: 0,
  };
}

// ── Core ─────────────────────────────────────────────────────

export function advancePositionalOdometer(
  odo: PositionalOdometerState,
  sample: GpsSample,
): { odometer: PositionalOdometerState; meters: number } {
  // Reject noisy fixes entirely
  if (sample.accuracy > MAX_ACCURACY_METERS) {
    return { odometer: odo, meters: 0 };
  }

  const fix: RecentFix = {
    lat: sample.latitude,
    lng: sample.longitude,
    ts: sample.timestamp,
    acc: sample.accuracy,
  };

  // First fix
  if (!odo.prev) {
    return {
      odometer: {
        ...odo,
        prev: sample,
        recentFixes: [fix],
      },
      meters: 0,
    };
  }

  const straight = haversineMeters(odo.prev, sample);
  const dtMs = sample.timestamp - odo.prev.timestamp;

  // ── Gap handling ───────────────────────────────────────────
  // After a long gap (pause or signal loss), only credit distance if
  // the displacement is physically plausible.
  if (dtMs > GAP_THRESHOLD_MS) {
    const maxPlausible = MAX_PLAUSIBLE_MPS * (dtMs / 1000);
    if (straight > maxPlausible) {
      // Teleport: the athlete didn't run here, skip entirely.
      return {
        odometer: {
          prev: sample,
          recentFixes: [fix],
          isStationary: false,
          stationaryAnchor: null,
          stationaryAccuracy: sample.accuracy,
          stationaryConfirm: 0,
        },
        meters: 0,
      };
    }
    // Plausible gap: credit the straight-line distance, reset stationary state.
    return {
      odometer: {
        prev: sample,
        recentFixes: [fix],
        isStationary: false,
        stationaryAnchor: null,
        stationaryAccuracy: sample.accuracy,
        stationaryConfirm: 0,
      },
      meters: straight,
    };
  }

  // ── Implausible jump ───────────────────────────────────────
  // A single fix that implies impossible speed is likely a multi-path error.
  // Don't count it and don't update `prev` so the next fix is measured from
  // the last good position.
  if (dtMs > 0) {
    const impliedMps = straight / (dtMs / 1000);
    if (impliedMps > MAX_PLAUSIBLE_MPS) {
      return { odometer: odo, meters: 0 };
    }
  }

  // ── Stationary detection ───────────────────────────────────
  // Keep fixes within the time window, not a fixed count.
  const cutoff = sample.timestamp - STATIONARY_WINDOW_MS;
  const recentFixes = [...odo.recentFixes, fix].filter((f) => f.ts >= cutoff);
  const { centroid, spread, meanAccuracy, windowDisplacement } =
    analyzeCluster(recentFixes);

  // ── Already stationary: check escape ────────────────────────
  // This must come BEFORE the spread check so that once the runner is
  // classified as stationary, we only exit via the escape condition —
  // not by the spread happening to widen momentarily.
  if (odo.isStationary && odo.stationaryAnchor) {
    const escape = haversineMeters(
      { latitude: odo.stationaryAnchor.lat, longitude: odo.stationaryAnchor.lng },
      sample,
    );
    const escapeThreshold = odo.stationaryAccuracy * ESCAPE_ACCURACY_FACTOR;
    if (escape <= escapeThreshold) {
      // Still within jitter zone — don't count distance, don't update anchor.
      return {
        odometer: { ...odo, prev: sample, recentFixes },
        meters: 0,
      };
    }
    // Clear of jitter zone: credit displacement from anchor, not from prev.
    return {
      odometer: {
        prev: sample,
        recentFixes,
        isStationary: false,
        stationaryAnchor: null,
        stationaryAccuracy: sample.accuracy,
        stationaryConfirm: 0,
      },
      meters: escape,
    };
  }

  // ── Enter stationary (with hysteresis + sustained movement) ─
  // Two conditions must BOTH be true to enter stationary:
  //   1. Spread below threshold for STATIONARY_CONFIRM_COUNT consecutive samples
  //   2. Net displacement across the window is small (no sustained drift)
  // The displacement check catches the sliding-window problem where a
  // steady walk produces tight clusters that drift forward.
  const belowThreshold = spread < meanAccuracy * STATIONARY_SPREAD_FACTOR;
  const sustainedMovement =
    windowDisplacement > meanAccuracy * SUSTAINED_MOVEMENT_FACTOR;
  const qualifies = belowThreshold && !sustainedMovement;
  const confirmCount = qualifies ? odo.stationaryConfirm + 1 : 0;

  if (qualifies && confirmCount >= STATIONARY_CONFIRM_COUNT) {
    return {
      odometer: {
        prev: sample,
        recentFixes,
        isStationary: true,
        stationaryAnchor: centroid,
        stationaryAccuracy: meanAccuracy,
        stationaryConfirm: confirmCount,
      },
      meters: 0,
    };
  }

  if (qualifies) {
    // Below threshold but not yet confirmed — count the fix as moving
    // while incrementing the confirmation counter. This avoids discarding
    // distance during the confirmation period.
    return {
      odometer: {
        prev: sample,
        recentFixes,
        isStationary: false,
        stationaryAnchor: null,
        stationaryAccuracy: sample.accuracy,
        stationaryConfirm: confirmCount,
      },
      meters: straight,
    };
  }

  // ── Normal movement ────────────────────────────────────────
  return {
    odometer: {
      prev: sample,
      recentFixes,
      isStationary: false,
      stationaryAnchor: null,
      stationaryAccuracy: sample.accuracy,
      stationaryConfirm: 0,
    },
    meters: straight,
  };
}

// ── Helpers ──────────────────────────────────────────────────

function analyzeCluster(fixes: RecentFix[]): {
  centroid: { lat: number; lng: number };
  spread: number;
  meanAccuracy: number;
  /** Straight-line distance between the oldest and newest fix in the window. */
  windowDisplacement: number;
} {
  const n = fixes.length;
  const centroid = {
    lat: fixes.reduce((s, f) => s + f.lat, 0) / n,
    lng: fixes.reduce((s, f) => s + f.lng, 0) / n,
  };

  let maxDist = 0;
  for (const f of fixes) {
    const d = haversineMeters(
      { latitude: centroid.lat, longitude: centroid.lng },
      { latitude: f.lat, longitude: f.lng },
    );
    if (d > maxDist) maxDist = d;
  }

  const meanAccuracy = fixes.reduce((s, f) => s + f.acc, 0) / n;

  const first = fixes[0];
  const last = fixes[n - 1];
  const windowDisplacement =
    n >= 2
      ? haversineMeters(
          { latitude: first.lat, longitude: first.lng },
          { latitude: last.lat, longitude: last.lng },
        )
      : 0;

  return { centroid, spread: maxDist, meanAccuracy, windowDisplacement };
}

/** Reset for a paused/resumed workout. */
export function resetPositionalOdometer(): PositionalOdometerState {
  return createPositionalOdometer();
}
