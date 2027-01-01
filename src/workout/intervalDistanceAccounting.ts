/**
 * Pause-aware GPS distance attribution for executed workout intervals.
 *
 * Live split capture normally uses the cumulative odometer. When the JS
 * timer is delayed, several intervals can expire at once and that baseline
 * is not advanced. This helper reconstructs per-interval distance from
 * timestamped GPS samples so distance is never double-counted and movement
 * during unsupported activities is not assigned to a running split.
 */

import type { GpsSample } from '../pace/paceTypes';
import type { DistanceAlgorithm } from './workoutTypes';
import { advanceDistance, createDistanceEngine } from '../pace/distanceEngine';

export interface IntervalDistanceWindow {
  /** Inclusive start of the interval, epoch ms. */
  startEpochMs: number;
  /** Exclusive? Inclusive end of the interval, epoch ms. */
  endEpochMs: number;
  /** False for strength, indoor cycling, rest, and transition. */
  supportsDistance: boolean;
}

const MIN_ATTRIBUTED_METERS = 1;

/**
 * Distance accumulated on timestamped GPS legs between two epoch bounds.
 * Distance is never counted across a leg boundary.
 */
export function distanceInEpochWindow(
  trackSegments: GpsSample[][],
  startEpochMs: number,
  endEpochMs: number,
  algorithm: DistanceAlgorithm = 'speed',
): number {
  if (!(endEpochMs > startEpochMs)) return 0;
  let meters = 0;
  for (const samples of trackSegments) {
    if (samples.length === 0) continue;
    const routeAlgorithm: DistanceAlgorithm = algorithm === 'shadow' ? 'speed' : algorithm;
    let engine = createDistanceEngine(routeAlgorithm);
    let distAtStart = 0;
    let distAtEnd = 0;
    for (const sample of samples) {
      const step = advanceDistance(engine, sample);
      engine = step.engine;
      if (sample.timestamp <= startEpochMs) distAtStart = engine.totalMeters;
      if (sample.timestamp <= endEpochMs) distAtEnd = engine.totalMeters;
    }
    meters += Math.max(0, distAtEnd - distAtStart);
  }
  return meters;
}

/**
 * Per-interval distances for a sequence of completed windows.
 * Unsupported windows always receive 0, even if GPS samples exist.
 */
export function attributeIntervalDistances(
  windows: IntervalDistanceWindow[],
  trackSegments: GpsSample[][],
  algorithm: DistanceAlgorithm = 'speed',
): number[] {
  return windows.map((window) => {
    if (!window.supportsDistance) return 0;
    const meters = distanceInEpochWindow(
      trackSegments,
      window.startEpochMs,
      window.endEpochMs,
      algorithm,
    );
    return meters > MIN_ATTRIBUTED_METERS ? meters : 0;
  });
}

/** Eligible GPS distance is the sum of attributed, supported interval distances. */
export function eligibleDistanceMeters(distances: number[]): number {
  return distances.reduce((sum, meters) => sum + meters, 0);
}

/**
 * Conservative fallback when timestamps cannot reconstruct a window:
 * assign remaining cumulative distance only to the current supported
 * interval, and never give the same cumulative total to later intervals.
 */
export function fallbackIntervalDistance(
  cumulativeMeters: number,
  previouslyAttributedMeters: number,
  supportsDistance: boolean,
): number {
  if (!supportsDistance) return 0;
  const remaining = cumulativeMeters - previouslyAttributedMeters;
  return remaining > MIN_ATTRIBUTED_METERS ? remaining : 0;
}
