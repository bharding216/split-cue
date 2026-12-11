/**
 * Experimental distance algorithm improvements.
 *
 * These candidates are evaluated independently and in combination against
 * real-world and synthetic GPS recordings. None are enabled in production
 * until comparative results are reviewed.
 *
 * Improvements explored:
 * 1. Adaptive gap handling — considers speed consistency, accuracy,
 *    displacement, and movement state rather than a hard 5-second cutoff.
 * 2. Start boundary recovery — recaptures distance lost during GPS lock
 *    delay, with safeguards against stationary jitter.
 *
 * All functions operate on the same GpsSample type as the production
 * odometer and can be replayed through the diagnostic framework.
 */

import type { GpsSample, Odometer, PositionCheck } from './paceTypes';
import { createOdometer, createPositionCheck } from './paceTypes';
import { haversineMeters } from './paceTracker';
import type { RoutePoint } from '../workout/workoutTypes';

// ── Production constants (for reference) ─────────────────────
const PRODUCTION_MAX_SPEED_GAP_MS = 5_000;
const MIN_JITTER_METERS = 5;
const MOVING_SPEED_MPS = 0.5;

// ── Experimental configuration ───────────────────────────────

export interface ExperimentalConfig {
  /** Enable adaptive gap handling instead of fixed 5s cutoff. */
  adaptiveGap: boolean;
  /** Enable start boundary recovery. */
  startRecovery: boolean;
}

export const EXPERIMENT_DEFAULTS: ExperimentalConfig = {
  adaptiveGap: false,
  startRecovery: false,
};

// ── Adaptive gap handling ────────────────────────────────────

/**
 * Decide whether to trust speed integration across a gap.
 *
 * Instead of a hard 5-second cutoff, considers:
 * - Gap duration (longer gaps are less reliable)
 * - Speed consistency (similar speeds on both sides = more trustworthy)
 * - Positional displacement vs speed-predicted distance
 * - Accuracy of both fixes
 * - Whether both sides report plausible movement
 *
 * Returns true if speed integration should be used, false for fallback.
 */
export function shouldUseSpeedAcrossGap(
  prev: GpsSample,
  curr: GpsSample,
): boolean {
  const dtMs = curr.timestamp - prev.timestamp;
  if (dtMs <= 0) return false;

  const prevSpeed = prev.speed;
  const currSpeed = curr.speed;
  if (prevSpeed == null || prevSpeed < 0 || currSpeed == null || currSpeed < 0) return false;

  // Always accept gaps ≤ 3s (well within normal GPS sampling)
  if (dtMs <= 3_000) return true;

  // Reject gaps > 15s — too much can happen in that time
  if (dtMs > 15_000) return false;

  // For 3-15s gaps, evaluate reliability
  const dtSec = dtMs / 1000;
  const avgSpeed = (prevSpeed + currSpeed) / 2;
  const predictedDist = avgSpeed * dtSec;

  // Both fixes should be moving (not standing still at a traffic light)
  if (prevSpeed < MOVING_SPEED_MPS && currSpeed < MOVING_SPEED_MPS) return false;

  // Speed consistency: ratio of slower to faster
  const minSpd = Math.min(prevSpeed, currSpeed);
  const maxSpd = Math.max(prevSpeed, currSpeed);
  const speedRatio = maxSpd > 0 ? minSpd / maxSpd : 0;

  // Positional displacement as a reality check
  const displacement = haversineMeters(prev, curr);
  const combinedAccuracy = prev.accuracy + curr.accuracy;

  // If the displacement is below the noise floor, we can't validate
  // the speed, but we can still trust it if speeds are consistent
  if (displacement < combinedAccuracy) {
    // Both speeds should be low (consistent with not really moving far)
    return avgSpeed < 1.5 && speedRatio > 0.3;
  }

  // Displacement vs predicted distance — they should roughly agree.
  // Allow 50% deviation since displacement underestimates curves.
  const distRatio = predictedDist > 0 ? displacement / predictedDist : 0;
  if (distRatio < 0.3 || distRatio > 2.0) return false;

  // For medium gaps (5-15s), require stronger evidence
  if (dtMs > PRODUCTION_MAX_SPEED_GAP_MS) {
    // Need good accuracy AND consistent speed AND reasonable displacement
    return (
      prev.accuracy < 15 &&
      curr.accuracy < 15 &&
      speedRatio > 0.5 &&
      distRatio > 0.4 &&
      distRatio < 1.8
    );
  }

  // 3-5s range: standard checks pass
  return speedRatio > 0.2 || avgSpeed < 1.0;
}

// ── Start boundary recovery ──────────────────────────────────

/**
 * Determine if the first GPS fixes represent a real start-of-movement
 * or stationary GPS jitter before the athlete begins.
 *
 * Returns the distance (meters) to credit for the start boundary,
 * with safeguards:
 * - Only credits distance when displacement exceeds the accuracy radius
 *   by a margin, preventing jitter from inflating distance.
 * - Looks for the transition from stationary to moving (first fix with
 *   valid speed > MOVING_SPEED_MPS).
 * - Limits recovery to plausible start-movement distance.
 */
export function computeStartRecovery(
  samples: GpsSample[],
): { recoveryMeters: number; firstMovingIndex: number } {
  if (samples.length < 3) return { recoveryMeters: 0, firstMovingIndex: 0 };

  // Find the first sample with valid, non-zero speed
  const firstMovingIdx = samples.findIndex(
    (s) => s.speed != null && s.speed >= MOVING_SPEED_MPS,
  );

  if (firstMovingIdx <= 0) return { recoveryMeters: 0, firstMovingIndex: 0 };

  // The start samples (before firstMovingIdx) might contain real movement
  // that the production odometer can't count because speed was -1 or 0.
  const startSample = samples[0];
  const movingSample = samples[firstMovingIdx];

  const displacement = haversineMeters(startSample, movingSample);
  const combinedAccuracy = startSample.accuracy + movingSample.accuracy;
  const dtMs = movingSample.timestamp - startSample.timestamp;

  // Don't recover if the displacement is within the accuracy noise floor.
  // Use a stricter threshold than production's jitter filter to avoid
  // crediting stationary GPS wander as real movement.
  if (displacement <= combinedAccuracy * 1.5) {
    return { recoveryMeters: 0, firstMovingIndex: firstMovingIdx };
  }

  // Don't recover unreasonably large distances — if the GPS jumped
  // 50m in 2 seconds before speed was available, it's not real movement.
  if (dtMs > 0) {
    const impliedSpeed = displacement / (dtMs / 1000);
    // Max plausible start speed: fast running (~6 m/s)
    if (impliedSpeed > 6) {
      return { recoveryMeters: 0, firstMovingIndex: firstMovingIdx };
    }
  }

  // Credit the displacement minus the accuracy-based noise floor
  const recoveryMeters = Math.max(0, displacement - combinedAccuracy);

  return { recoveryMeters, firstMovingIndex: firstMovingIdx };
}

// ── Experimental odometer ────────────────────────────────────

export interface ExperimentalOdometerState {
  prev: GpsSample | null;
  anchor: GpsSample | null;
  speedReported: boolean;
  check: PositionCheck;
  config: ExperimentalConfig;
  /** Whether start recovery has been applied (once per track). */
  startRecoveryApplied: boolean;
  /** Samples buffered for start recovery analysis. */
  startBuffer: GpsSample[];
}

export function createExperimentalOdometer(
  config: ExperimentalConfig,
): ExperimentalOdometerState {
  return {
    prev: null,
    anchor: null,
    speedReported: false,
    check: createPositionCheck(),
    config,
    startRecoveryApplied: false,
    startBuffer: [],
  };
}

function hasSpeed(s: GpsSample): s is GpsSample & { speed: number } {
  return s.speed != null && s.speed >= 0;
}

/**
 * Advance the experimental odometer by one sample.
 *
 * Reuses the same position-check backstop as production. The experimental
 * improvements only affect the primary distance step (gap handling and
 * start boundary).
 */
export function advanceExperimentalOdometer(
  odo: ExperimentalOdometerState,
  sample: GpsSample,
): { odometer: ExperimentalOdometerState; meters: number } {
  const speedReported = odo.speedReported || (sample.speed != null && sample.speed > 0);
  const { prev } = odo;

  // Buffer early samples for start recovery
  let startBuffer = odo.startBuffer;
  let startRecoveryApplied = odo.startRecoveryApplied;
  let extraStartMeters = 0;

  if (odo.config.startRecovery && !startRecoveryApplied) {
    startBuffer = [...startBuffer, sample];

    // Apply start recovery once we see the first moving sample
    if (sample.speed != null && sample.speed >= MOVING_SPEED_MPS) {
      const { recoveryMeters } = computeStartRecovery(startBuffer);
      extraStartMeters = recoveryMeters;
      startRecoveryApplied = true;
    }
  }

  if (!prev) {
    return {
      odometer: {
        ...odo,
        prev: sample,
        anchor: sample,
        speedReported,
        startBuffer,
        startRecoveryApplied,
      },
      meters: extraStartMeters,
    };
  }

  const dtMs = sample.timestamp - prev.timestamp;

  // Primary distance step
  let stepMeters = 0;
  let newAnchor = odo.anchor ?? prev;

  if (odo.config.adaptiveGap) {
    // Adaptive gap handling
    if (
      speedReported &&
      dtMs > 0 &&
      hasSpeed(prev) &&
      hasSpeed(sample) &&
      shouldUseSpeedAcrossGap(prev, sample)
    ) {
      stepMeters = ((prev.speed + sample.speed) / 2) * (dtMs / 1000);
      newAnchor = sample;
    } else {
      // Haversine fallback (same as production)
      const straight = haversineMeters(newAnchor, sample);
      if (straight > Math.max(newAnchor.accuracy + sample.accuracy, MIN_JITTER_METERS)) {
        stepMeters = straight;
        newAnchor = sample;
      }
    }
  } else {
    // Production-equivalent gap handling (hard 5s cutoff)
    if (
      speedReported &&
      dtMs > 0 &&
      dtMs <= PRODUCTION_MAX_SPEED_GAP_MS &&
      hasSpeed(prev) &&
      hasSpeed(sample)
    ) {
      stepMeters = ((prev.speed + sample.speed) / 2) * (dtMs / 1000);
      newAnchor = sample;
    } else {
      const straight = haversineMeters(newAnchor, sample);
      if (straight > Math.max(newAnchor.accuracy + sample.accuracy, MIN_JITTER_METERS)) {
        stepMeters = straight;
        newAnchor = sample;
      }
    }
  }

  // Position-check backstop (same as production)
  const { check, extra } = advancePositionCheck(odo.check, sample, stepMeters);

  return {
    odometer: {
      prev: sample,
      anchor: newAnchor,
      speedReported,
      check,
      config: odo.config,
      startRecoveryApplied,
      startBuffer: startRecoveryApplied ? [] : startBuffer,
    },
    meters: stepMeters + extra + extraStartMeters,
  };
}

// ── Position check (copied from paceTracker for self-containment) ────

const CHECK_SPAN_MS = 10_000;
const CHECK_JITTER_METERS = 3;

function advancePositionCheck(
  check: PositionCheck,
  sample: GpsSample,
  meters: number,
): { check: PositionCheck; extra: number } {
  if (check.startedAt == null || sample.timestamp - check.startedAt < CHECK_SPAN_MS) {
    return {
      check: {
        startedAt: check.startedAt ?? sample.timestamp,
        latSum: check.latSum + sample.latitude,
        lngSum: check.lngSum + sample.longitude,
        count: check.count + 1,
        meters: check.meters + meters,
        prevCentroid: check.prevCentroid,
      },
      extra: 0,
    };
  }

  const centroid = { latitude: check.latSum / check.count, longitude: check.lngSum / check.count };
  const extra = check.prevCentroid
    ? Math.max(0, haversineMeters(check.prevCentroid, centroid) - CHECK_JITTER_METERS - check.meters)
    : 0;
  return {
    check: {
      startedAt: sample.timestamp,
      latSum: sample.latitude,
      lngSum: sample.longitude,
      count: 1,
      meters,
      prevCentroid: centroid,
    },
    extra,
  };
}

// ── Replay helper ────────────────────────────────────────────

export interface ExperimentalReplayResult {
  config: ExperimentalConfig;
  totalMeters: number;
  perSample: { meters: number; cumulative: number }[];
}

/** Replay a route through the experimental odometer with a given config. */
export function replayExperimental(
  route: RoutePoint[],
  config: ExperimentalConfig,
): ExperimentalReplayResult {
  let odo = createExperimentalOdometer(config);
  let cumulative = 0;
  const perSample: { meters: number; cumulative: number }[] = [];

  for (const pt of route) {
    const sample: GpsSample = {
      latitude: pt.lat,
      longitude: pt.lng,
      altitude: pt.alt,
      altitudeAccuracy: null,
      timestamp: pt.ts,
      accuracy: pt.acc ?? 8,
      speed: pt.spd ?? null,
    };
    const step = advanceExperimentalOdometer(odo, sample);
    odo = step.odometer;
    cumulative += step.meters;
    perSample.push({ meters: step.meters, cumulative });
  }

  return { config, totalMeters: cumulative, perSample };
}
