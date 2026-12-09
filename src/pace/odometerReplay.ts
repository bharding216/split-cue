/**
 * Odometer replay utility.
 *
 * Replays a saved route through any odometer algorithm and reports cumulative
 * distance. Used for regression testing and algorithm comparison against
 * historical workouts.
 *
 * RoutePoints recorded before 1.14.0 lack `spd` and `acc`. When replaying
 * through the production odometer, absent speed causes a fallback to
 * Haversine, so old routes don't demonstrate the speed-integration behavior.
 * The positional odometer uses accuracy only for jitter thresholds and falls
 * back to a default when accuracy is missing.
 */

import type { RoutePoint } from '../workout/workoutTypes';
import type { GpsSample, Odometer } from './paceTypes';
import { createOdometer } from './paceTypes';
import { haversineMeters, advanceOdometer } from './paceTracker';
import {
  createPositionalOdometer,
  advancePositionalOdometer,
  type PositionalOdometerState,
} from './positionalOdometer';

// ── Types ────────────────────────────────────────────────────

export interface ReplayResult {
  /** Name of the algorithm. */
  algorithm: string;
  /** Cumulative distance in meters. */
  totalMeters: number;
  /** Number of points that contributed distance. */
  movingPoints: number;
  /** Number of points that contributed zero distance. */
  stationaryPoints: number;
}

export interface ReplayComparison {
  /** Raw point-to-point Haversine (reference upper bound). */
  rawHaversine: ReplayResult;
  /** Current production odometer (speed-integration-first). */
  production: ReplayResult;
  /** New positional odometer (candidate). */
  positional: ReplayResult;
  /** Route metadata. */
  meta: {
    pointCount: number;
    storedOdometerMeters: number;
    durationMs: number;
    hasSpeed: boolean;
    hasAccuracy: boolean;
  };
}

/** Default accuracy when the route point doesn't carry it. */
const DEFAULT_ACCURACY = 8;
/** Default speed (null means unknown, triggering haversine fallback in production odo). */
const DEFAULT_SPEED: number | null = null;

// ── Conversion ───────────────────────────────────────────────

function routePointToSample(pt: RoutePoint): GpsSample {
  return {
    latitude: pt.lat,
    longitude: pt.lng,
    altitude: pt.alt,
    altitudeAccuracy: null,
    timestamp: pt.ts,
    accuracy: pt.acc ?? DEFAULT_ACCURACY,
    speed: pt.spd ?? DEFAULT_SPEED,
  };
}

// ── Algorithms ───────────────────────────────────────────────

function replayRawHaversine(route: RoutePoint[]): ReplayResult {
  let total = 0;
  let moving = 0;
  for (let i = 1; i < route.length; i++) {
    const d = haversineMeters(
      { latitude: route[i - 1].lat, longitude: route[i - 1].lng },
      { latitude: route[i].lat, longitude: route[i].lng },
    );
    total += d;
    if (d > 0) moving++;
  }
  return {
    algorithm: 'rawHaversine',
    totalMeters: total,
    movingPoints: moving,
    stationaryPoints: route.length - 1 - moving,
  };
}

function replayProduction(route: RoutePoint[]): ReplayResult {
  let odo: Odometer = createOdometer();
  let total = 0;
  let moving = 0;
  for (const pt of route) {
    const sample = routePointToSample(pt);
    const step = advanceOdometer(odo, sample);
    odo = step.odometer;
    total += step.meters;
    if (step.meters > 0) moving++;
  }
  return {
    algorithm: 'production',
    totalMeters: total,
    movingPoints: moving,
    stationaryPoints: route.length - moving,
  };
}

function replayPositional(route: RoutePoint[]): ReplayResult {
  let odo: PositionalOdometerState = createPositionalOdometer();
  let total = 0;
  let moving = 0;
  for (const pt of route) {
    const sample = routePointToSample(pt);
    const step = advancePositionalOdometer(odo, sample);
    odo = step.odometer;
    total += step.meters;
    if (step.meters > 0) moving++;
  }
  return {
    algorithm: 'positional',
    totalMeters: total,
    movingPoints: moving,
    stationaryPoints: route.length - moving,
  };
}

// ── Public API ───────────────────────────────────────────────

/** Replay a route through all three algorithms and return a comparison. */
export function replayRoute(route: RoutePoint[]): ReplayComparison {
  const stored = route.length > 0 ? route[route.length - 1].dist : 0;
  const duration =
    route.length >= 2 ? route[route.length - 1].ts - route[0].ts : 0;
  const hasSpeed = route.some((p) => p.spd != null && p.spd > 0);
  const hasAccuracy = route.some((p) => p.acc != null);

  return {
    rawHaversine: replayRawHaversine(route),
    production: replayProduction(route),
    positional: replayPositional(route),
    meta: {
      pointCount: route.length,
      storedOdometerMeters: stored,
      durationMs: duration,
      hasSpeed,
      hasAccuracy,
    },
  };
}

/** Format a ReplayComparison as a human-readable string. */
export function formatComparison(c: ReplayComparison): string {
  const lines: string[] = [];
  const mi = (m: number) => (m / 1609.344).toFixed(3);
  const pct = (m: number, ref: number) =>
    ref > 0 ? ((m - ref) / ref * 100).toFixed(2) + '%' : 'N/A';

  const ref = c.rawHaversine.totalMeters;
  lines.push(`Points: ${c.meta.pointCount}  Duration: ${(c.meta.durationMs / 1000).toFixed(0)}s  Speed: ${c.meta.hasSpeed ? 'yes' : 'no'}  Accuracy: ${c.meta.hasAccuracy ? 'yes' : 'no'}`);
  lines.push(`Stored odometer:  ${c.meta.storedOdometerMeters.toFixed(1)} m  (${mi(c.meta.storedOdometerMeters)} mi)  ${pct(c.meta.storedOdometerMeters, ref)} vs Haversine`);
  lines.push(`Raw Haversine:    ${ref.toFixed(1)} m  (${mi(ref)} mi)  [reference]`);
  lines.push(`Production odo:   ${c.production.totalMeters.toFixed(1)} m  (${mi(c.production.totalMeters)} mi)  ${pct(c.production.totalMeters, ref)} vs Haversine  (${c.production.movingPoints} moving / ${c.production.stationaryPoints} stationary)`);
  lines.push(`Positional odo:   ${c.positional.totalMeters.toFixed(1)} m  (${mi(c.positional.totalMeters)} mi)  ${pct(c.positional.totalMeters, ref)} vs Haversine  (${c.positional.movingPoints} moving / ${c.positional.stationaryPoints} stationary)`);
  return lines.join('\n');
}
