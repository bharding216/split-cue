/**
 * Unified distance engine — single source of truth for cumulative distance.
 *
 * Wraps both the production (speed-integration) and positional odometers
 * behind a consistent interface. The active algorithm is selected by the
 * `distanceAlgorithm` setting:
 *
 * - 'speed':      Production odometer (default).
 * - 'positional':  Positional Haversine odometer.
 * - 'shadow':     Production is authoritative; positional runs in parallel
 *                 and stores lightweight comparison diagnostics.
 *
 * Live pace continues to use Doppler speed via the rolling-window estimator
 * in paceTracker.ts regardless of the distance algorithm, so pace display
 * remains responsive.
 */

import type { GpsSample, SpeedComparison } from './paceTypes';
import type { ShadowDiagnostics } from './paceTypes';
import type { DistanceAlgorithm } from '../workout/workoutTypes';
import { createOdometer, type Odometer } from './paceTypes';
import { advanceOdometer, haversineMeters } from './paceTracker';
import {
  createPositionalOdometer,
  advancePositionalOdometer,
  type PositionalOdometerState,
} from './positionalOdometer';

// ── Types ────────────────────────────────────────────────────

/** Interval between speed-comparison snapshots in shadow mode (ms of movement). */
const SPEED_COMPARISON_INTERVAL_MS = 30_000;

export interface DistanceEngineState {
  /** Active algorithm. */
  algorithm: DistanceAlgorithm;
  /** Authoritative cumulative distance (meters). */
  totalMeters: number;
  /** Production odometer state. */
  speedOdo: Odometer;
  /** Positional odometer state (used in 'positional' and 'shadow' modes). */
  positionalOdo: PositionalOdometerState | null;
  /** Shadow diagnostics (populated in 'shadow' mode). */
  shadow: ShadowDiagnostics | null;
  /** Accumulator for rolling speed comparison in shadow mode. */
  speedCompare: SpeedCompareAccumulator | null;
}

interface SpeedCompareAccumulator {
  /** Timestamp of the first sample in this comparison window. */
  windowStart: number;
  /** Sum of Doppler speeds in this window. */
  dopplerSum: number;
  /** Count of Doppler speed samples. */
  dopplerCount: number;
  /** Starting position for positional displacement. */
  startLat: number;
  startLng: number;
  /** Latest position. */
  endLat: number;
  endLng: number;
  /** Latest timestamp. */
  endTs: number;
}

// ── Create / reset ───────────────────────────────────────────

export function createDistanceEngine(algorithm: DistanceAlgorithm): DistanceEngineState {
  return {
    algorithm,
    totalMeters: 0,
    speedOdo: createOdometer(),
    positionalOdo: algorithm !== 'speed' ? createPositionalOdometer() : null,
    shadow: algorithm === 'shadow'
      ? { positionalMeters: 0, movingCount: 0, stationaryCount: 0, speedComparisons: [] }
      : null,
    speedCompare: algorithm === 'shadow' ? null : null,
  };
}

// ── Advance ──────────────────────────────────────────────────

export function advanceDistance(
  state: DistanceEngineState,
  sample: GpsSample,
): { engine: DistanceEngineState; meters: number } {
  switch (state.algorithm) {
    case 'speed':
      return advanceSpeed(state, sample);
    case 'positional':
      return advancePositional(state, sample);
    case 'shadow':
      return advanceShadow(state, sample);
  }
}

function advanceSpeed(
  state: DistanceEngineState,
  sample: GpsSample,
): { engine: DistanceEngineState; meters: number } {
  const step = advanceOdometer(state.speedOdo, sample);
  return {
    engine: {
      ...state,
      totalMeters: state.totalMeters + step.meters,
      speedOdo: step.odometer,
    },
    meters: step.meters,
  };
}

function advancePositional(
  state: DistanceEngineState,
  sample: GpsSample,
): { engine: DistanceEngineState; meters: number } {
  const step = advancePositionalOdometer(state.positionalOdo!, sample);
  return {
    engine: {
      ...state,
      totalMeters: state.totalMeters + step.meters,
      positionalOdo: step.odometer,
    },
    meters: step.meters,
  };
}

function advanceShadow(
  state: DistanceEngineState,
  sample: GpsSample,
): { engine: DistanceEngineState; meters: number } {
  // Production is authoritative
  const speedStep = advanceOdometer(state.speedOdo, sample);
  // Positional runs in parallel
  const posStep = advancePositionalOdometer(state.positionalOdo!, sample);
  const shadow = state.shadow!;

  // Rolling speed comparison: accumulate Doppler and positional data
  let speedCompare = state.speedCompare;
  const comparisons = shadow.speedComparisons ? [...shadow.speedComparisons] : [];

  if (sample.speed != null && sample.speed >= 0) {
    if (!speedCompare) {
      speedCompare = {
        windowStart: sample.timestamp,
        dopplerSum: sample.speed,
        dopplerCount: 1,
        startLat: sample.latitude,
        startLng: sample.longitude,
        endLat: sample.latitude,
        endLng: sample.longitude,
        endTs: sample.timestamp,
      };
    } else {
      speedCompare = {
        ...speedCompare,
        dopplerSum: speedCompare.dopplerSum + sample.speed,
        dopplerCount: speedCompare.dopplerCount + 1,
        endLat: sample.latitude,
        endLng: sample.longitude,
        endTs: sample.timestamp,
      };

      const elapsed = sample.timestamp - speedCompare.windowStart;
      if (elapsed >= SPEED_COMPARISON_INTERVAL_MS && speedCompare.dopplerCount >= 10) {
        const dopplerMps = speedCompare.dopplerSum / speedCompare.dopplerCount;
        const displacement = haversineMeters(
          { latitude: speedCompare.startLat, longitude: speedCompare.startLng },
          { latitude: speedCompare.endLat, longitude: speedCompare.endLng },
        );
        const seconds = elapsed / 1000;
        const positionalMps = seconds > 0 ? displacement / seconds : 0;

        if (positionalMps > 0.5) {
          comparisons.push({
            ts: sample.timestamp,
            dopplerMps,
            positionalMps,
            bias: (dopplerMps - positionalMps) / positionalMps,
          });
        }

        speedCompare = {
          windowStart: sample.timestamp,
          dopplerSum: 0,
          dopplerCount: 0,
          startLat: sample.latitude,
          startLng: sample.longitude,
          endLat: sample.latitude,
          endLng: sample.longitude,
          endTs: sample.timestamp,
        };
      }
    }
  }

  return {
    engine: {
      ...state,
      totalMeters: state.totalMeters + speedStep.meters,
      speedOdo: speedStep.odometer,
      positionalOdo: posStep.odometer,
      shadow: {
        positionalMeters: shadow.positionalMeters + posStep.meters,
        movingCount: shadow.movingCount + (posStep.meters > 0 ? 1 : 0),
        stationaryCount: shadow.stationaryCount + (posStep.meters === 0 ? 1 : 0),
        speedComparisons: comparisons,
      },
      speedCompare,
    },
    meters: speedStep.meters,
  };
}

// ── Pause / resume ───────────────────────────────────────────

/** Reset odometers on pause so post-pause fixes don't count distance from the pause location. */
export function pauseDistanceEngine(state: DistanceEngineState): DistanceEngineState {
  return {
    ...state,
    speedOdo: { ...createOdometer(), speedReported: state.speedOdo.speedReported },
    positionalOdo: state.positionalOdo ? createPositionalOdometer() : null,
  };
}

/** Restore from a saved session, preserving cumulative distance. */
export function restoreDistanceEngine(
  algorithm: DistanceAlgorithm,
  totalMeters: number,
): DistanceEngineState {
  return {
    ...createDistanceEngine(algorithm),
    totalMeters,
  };
}

// ── Diagnostics ──────────────────────────────────────────────

/** Extract shadow diagnostics for saving with a completed workout. */
export function getShadowDiagnostics(state: DistanceEngineState): ShadowDiagnostics | undefined {
  if (!state.shadow) return undefined;
  return { ...state.shadow };
}
