/**
 * Deterministic GPS replay with per-sample diagnostics.
 *
 * Replays recorded GPS samples through the actual production odometer and
 * any experimental algorithms, producing detailed diagnostics: cumulative
 * distance curves, component-level breakdowns (speed-integration vs
 * position-check), stationary classification, missing-speed handling, and
 * per-interval accuracy where reference boundaries are available.
 *
 * All distance logic reuses the production implementations in paceTracker.ts
 * and positionalOdometer.ts. No separate distance math lives here.
 */

import type { RoutePoint } from '../workout/workoutTypes';
import type { GpsSample, Odometer } from './paceTypes';
import { createOdometer } from './paceTypes';
import { haversineMeters, advanceOdometerDetailed } from './paceTracker';
import {
  createPositionalOdometer,
  advancePositionalOdometer,
  type PositionalOdometerState,
} from './positionalOdometer';

// ── Fixture types ────────────────────────────────────────────

export interface GpsFixture {
  name: string;
  description?: string;
  capturedAt?: string;
  /** Known reference distance in meters. */
  referenceMeters: number;
  /** Whether the reference distance has been independently verified (e.g. surveyed). */
  referenceVerified?: boolean;
  notes?: string;
  route: RoutePoint[];
}

// ── Per-sample diagnostic ────────────────────────────────────

export interface SampleDiagnostic {
  index: number;
  ts: number;
  /** Elapsed time since the first sample, in seconds. */
  elapsedS: number;
  /** Gap since the previous sample, in milliseconds. */
  gapMs: number;
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;

  // ── Production odometer breakdown ──────────────────────
  /** Total distance credited by production on this sample. */
  productionMeters: number;
  /** Distance from speed integration (trapezoidal). */
  speedMeters: number;
  /** Extra distance from position-check backstop. */
  checkExtra: number;
  /** Whether speed integration (not Haversine fallback) was used. */
  usedSpeed: boolean;
  /** Cumulative production distance after this sample. */
  productionCumulative: number;

  // ── Positional odometer ────────────────────────────────
  /** Distance from positional (Haversine) odometer on this sample. */
  positionalMeters: number;
  /** Cumulative positional distance after this sample. */
  positionalCumulative: number;

  // ── Raw Haversine ──────────────────────────────────────
  /** Straight-line Haversine from previous point. */
  haversineMeters: number;
  /** Cumulative raw Haversine distance. */
  haversineCumulative: number;

  // ── Classification ─────────────────────────────────────
  /** Whether the speed field is missing or invalid (null, negative). */
  missingSpeed: boolean;
  /** Whether the sample exceeded MAX_SPEED_GAP_MS from the previous. */
  gapExceedsSpeedThreshold: boolean;
}

// ── Replay result ────────────────────────────────────────────

export interface DiagnosticReplayResult {
  fixture: { name: string; referenceMeters: number; referenceVerified: boolean };
  samples: SampleDiagnostic[];

  // ── Summary ────────────────────────────────────────────
  production: AlgorithmSummary;
  positional: AlgorithmSummary;
  rawHaversine: AlgorithmSummary;

  // ── Distance loss investigation ────────────────────────
  /** Total distance from speed integration steps. */
  totalSpeedMeters: number;
  /** Total distance from position-check backstop (extra). */
  totalCheckExtra: number;
  /** Number of samples where speed integration was NOT used. */
  speedFallbackCount: number;
  /** Number of samples with missing/invalid speed. */
  missingSpeedCount: number;
  /** Number of inter-sample gaps exceeding the speed-gap threshold (5s). */
  longGapCount: number;
  /** Distance lost at start: cumulative distance at first sample with valid speed > 0. */
  startBoundaryLoss: number;
  /** Distance lost at end: Haversine from last production-credited sample to route end. */
  endBoundaryLoss: number;

  meta: {
    pointCount: number;
    durationMs: number;
    meanFixIntervalMs: number;
    hasSpeed: boolean;
    hasAccuracy: boolean;
    accuracyMin: number;
    accuracyMax: number;
    accuracyMean: number;
    accuracyMedian: number;
  };
}

export interface AlgorithmSummary {
  algorithm: string;
  totalMeters: number;
  errorMeters: number;
  errorPercent: number;
  movingPoints: number;
  stationaryPoints: number;
}

// ── Speed gap threshold (matches paceTracker.ts) ─────────────
const MAX_SPEED_GAP_MS = 5_000;

// ── Conversion ───────────────────────────────────────────────

function routePointToSample(pt: RoutePoint): GpsSample {
  return {
    latitude: pt.lat,
    longitude: pt.lng,
    altitude: pt.alt,
    altitudeAccuracy: null,
    timestamp: pt.ts,
    accuracy: pt.acc ?? 8,
    speed: pt.spd ?? null,
  };
}

// ── Core replay ──────────────────────────────────────────────

export function replayWithDiagnostics(fixture: GpsFixture): DiagnosticReplayResult {
  const { route, referenceMeters } = fixture;
  const samples: SampleDiagnostic[] = [];

  let productionOdo: Odometer = createOdometer();
  let positionalOdo: PositionalOdometerState = createPositionalOdometer();
  let productionCum = 0;
  let positionalCum = 0;
  let haversineCum = 0;
  let totalSpeedMeters = 0;
  let totalCheckExtra = 0;
  let speedFallbackCount = 0;
  let missingSpeedCount = 0;
  let longGapCount = 0;

  const firstTs = route.length > 0 ? route[0].ts : 0;
  let lastProductionCreditedIndex = -1;

  for (let i = 0; i < route.length; i++) {
    const pt = route[i];
    const sample = routePointToSample(pt);
    const prevPt = i > 0 ? route[i - 1] : null;
    const gapMs = prevPt ? pt.ts - prevPt.ts : 0;

    // Raw Haversine
    const hav = prevPt
      ? haversineMeters(
          { latitude: prevPt.lat, longitude: prevPt.lng },
          { latitude: pt.lat, longitude: pt.lng },
        )
      : 0;
    haversineCum += hav;

    // Production (detailed)
    const prodStep = advanceOdometerDetailed(productionOdo, sample);
    productionOdo = prodStep.odometer;
    productionCum += prodStep.meters;
    totalSpeedMeters += prodStep.speedMeters;
    totalCheckExtra += prodStep.checkExtra;

    if (prodStep.meters > 0) lastProductionCreditedIndex = i;

    // Positional
    const posStep = advancePositionalOdometer(positionalOdo, sample);
    positionalOdo = posStep.odometer;
    positionalCum += posStep.meters;

    // Classification
    const missingSpeed = pt.spd == null || pt.spd < 0;
    const gapExceedsSpeedThreshold = i > 0 && gapMs > MAX_SPEED_GAP_MS;

    if (missingSpeed) missingSpeedCount++;
    if (!prodStep.usedSpeed && i > 0) speedFallbackCount++;
    if (gapExceedsSpeedThreshold) longGapCount++;

    samples.push({
      index: i,
      ts: pt.ts,
      elapsedS: (pt.ts - firstTs) / 1000,
      gapMs,
      lat: pt.lat,
      lng: pt.lng,
      accuracy: pt.acc ?? 8,
      speed: pt.spd ?? null,
      productionMeters: prodStep.meters,
      speedMeters: prodStep.speedMeters,
      checkExtra: prodStep.checkExtra,
      usedSpeed: prodStep.usedSpeed,
      productionCumulative: productionCum,
      positionalMeters: posStep.meters,
      positionalCumulative: positionalCum,
      haversineMeters: hav,
      haversineCumulative: haversineCum,
      missingSpeed,
      gapExceedsSpeedThreshold,
    });
  }

  // Start boundary: distance at the first sample where speed > 0 appears
  const firstMovingIdx = samples.findIndex(
    (s) => s.speed != null && s.speed > 0,
  );
  const startBoundaryLoss =
    firstMovingIdx > 0
      ? haversineMeters(
          { latitude: route[0].lat, longitude: route[0].lng },
          { latitude: route[firstMovingIdx].lat, longitude: route[firstMovingIdx].lng },
        ) - samples[firstMovingIdx].productionCumulative
      : 0;

  // End boundary: Haversine from last credited point to route end
  const lastIdx = route.length - 1;
  const endBoundaryLoss =
    lastProductionCreditedIndex >= 0 && lastProductionCreditedIndex < lastIdx
      ? haversineMeters(
          { latitude: route[lastProductionCreditedIndex].lat, longitude: route[lastProductionCreditedIndex].lng },
          { latitude: route[lastIdx].lat, longitude: route[lastIdx].lng },
        )
      : 0;

  const accuracies = route.map((p) => p.acc ?? 8).sort((a, b) => a - b);
  const durationMs = route.length >= 2 ? route[lastIdx].ts - route[0].ts : 0;

  const mkSummary = (
    alg: string,
    total: number,
    movFn: (s: SampleDiagnostic) => boolean,
  ): AlgorithmSummary => ({
    algorithm: alg,
    totalMeters: total,
    errorMeters: total - referenceMeters,
    errorPercent:
      referenceMeters > 0 ? ((total - referenceMeters) / referenceMeters) * 100 : 0,
    movingPoints: samples.filter(movFn).length,
    stationaryPoints: samples.filter((s) => !movFn(s)).length,
  });

  return {
    fixture: {
      name: fixture.name,
      referenceMeters,
      referenceVerified: fixture.referenceVerified ?? false,
    },
    samples,
    production: mkSummary(
      'production',
      productionCum,
      (s) => s.productionMeters > 0,
    ),
    positional: mkSummary(
      'positional',
      positionalCum,
      (s) => s.positionalMeters > 0,
    ),
    rawHaversine: mkSummary(
      'rawHaversine',
      haversineCum,
      (s) => s.haversineMeters > 0,
    ),
    totalSpeedMeters,
    totalCheckExtra,
    speedFallbackCount,
    missingSpeedCount,
    longGapCount,
    startBoundaryLoss: Math.max(0, startBoundaryLoss),
    endBoundaryLoss,
    meta: {
      pointCount: route.length,
      durationMs,
      meanFixIntervalMs: route.length > 1 ? durationMs / (route.length - 1) : 0,
      hasSpeed: route.some((p) => p.spd != null && p.spd > 0),
      hasAccuracy: route.some((p) => p.acc != null),
      accuracyMin: accuracies[0] ?? 0,
      accuracyMax: accuracies[accuracies.length - 1] ?? 0,
      accuracyMean: accuracies.reduce((s, v) => s + v, 0) / (accuracies.length || 1),
      accuracyMedian: accuracies[Math.floor(accuracies.length / 2)] ?? 0,
    },
  };
}

// ── Report formatter ─────────────────────────────────────────

export function formatDiagnosticReport(r: DiagnosticReplayResult): string {
  const lines: string[] = [];
  const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
  const m = (v: number) => `${v.toFixed(1)}m`;

  lines.push(`═══ GPS Replay Diagnostics: ${r.fixture.name} ═══`);
  lines.push(
    `Reference: ${m(r.fixture.referenceMeters)}${r.fixture.referenceVerified ? '' : ' (provisional)'}`,
  );
  lines.push('');

  lines.push('── Algorithm comparison ──');
  for (const alg of [r.production, r.positional, r.rawHaversine]) {
    lines.push(
      `  ${alg.algorithm.padEnd(14)} ${m(alg.totalMeters).padStart(8)}  ${pct(alg.errorPercent).padStart(8)}  (${alg.movingPoints} moving / ${alg.stationaryPoints} stationary)`,
    );
  }
  lines.push('');

  lines.push('── Production odometer breakdown ──');
  lines.push(`  Speed integration:     ${m(r.totalSpeedMeters)}`);
  lines.push(`  Position-check extra:  ${m(r.totalCheckExtra)}`);
  lines.push(
    `  Total:                 ${m(r.totalSpeedMeters + r.totalCheckExtra)}`,
  );
  lines.push('');

  lines.push('── Distance loss analysis ──');
  lines.push(`  Missing-speed samples: ${r.missingSpeedCount}`);
  lines.push(`  Speed fallback count:  ${r.speedFallbackCount} (gap > 5s or missing speed on prev/current)`);
  lines.push(`  Long gaps (> 5s):      ${r.longGapCount}`);
  lines.push(`  Start boundary loss:   ${m(r.startBoundaryLoss)}`);
  lines.push(`  End boundary loss:     ${m(r.endBoundaryLoss)}`);
  lines.push('');

  lines.push('── GPS quality ──');
  lines.push(`  Points: ${r.meta.pointCount}  Duration: ${(r.meta.durationMs / 1000).toFixed(0)}s  Avg interval: ${(r.meta.meanFixIntervalMs / 1000).toFixed(1)}s`);
  lines.push(
    `  Accuracy — min: ${m(r.meta.accuracyMin)}  median: ${m(r.meta.accuracyMedian)}  mean: ${m(r.meta.accuracyMean)}  max: ${m(r.meta.accuracyMax)}`,
  );

  // Find samples where production counted 0 but Haversine was significant
  const lostSamples = r.samples.filter(
    (s) => s.productionMeters === 0 && s.haversineMeters > 1 && s.index > 0,
  );
  if (lostSamples.length > 0) {
    lines.push('');
    lines.push(`── Samples with 0 production distance but >1m Haversine (${lostSamples.length} total) ──`);
    for (const s of lostSamples.slice(0, 15)) {
      const reason = s.missingSpeed
        ? 'missing speed'
        : s.gapExceedsSpeedThreshold
          ? `gap ${(s.gapMs / 1000).toFixed(1)}s > 5s`
          : `Haversine ${m(s.haversineMeters)} < jitter threshold`;
      lines.push(
        `  [${s.index}] +${s.elapsedS.toFixed(1)}s  gap=${(s.gapMs / 1000).toFixed(1)}s  hav=${m(s.haversineMeters)}  spd=${s.speed?.toFixed(2) ?? 'null'}  acc=${m(s.accuracy)}  reason: ${reason}`,
      );
    }
    if (lostSamples.length > 15) {
      lines.push(`  ... and ${lostSamples.length - 15} more`);
    }
  }

  return lines.join('\n');
}

// ── Synthetic fixture generators ─────────────────────────────

const METERS_PER_DEG = 111_320;
const BASE_TS = 1_700_000_000_000;

/** Straight run heading north with consistent speed and accuracy. */
export function syntheticStraightRun(
  distMeters: number,
  durationSec: number,
  opts: { accuracy?: number; speed?: number | null; fixIntervalMs?: number; startLat?: number } = {},
): RoutePoint[] {
  const mps = opts.speed !== undefined ? (opts.speed ?? 0) : distMeters / durationSec;
  const interval = opts.fixIntervalMs ?? 1000;
  const count = Math.floor((durationSec * 1000) / interval);
  const stepDeg = (mps * (interval / 1000)) / METERS_PER_DEG;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  for (let i = 0; i <= count; i++) {
    const lat = (opts.startLat ?? 0) + i * stepDeg;
    if (i > 0) cumDist += stepDeg * METERS_PER_DEG;
    route.push({
      lat,
      lng: 0,
      alt: 100,
      ts: BASE_TS + i * interval,
      dist: cumDist,
      spd: opts.speed === undefined ? mps : opts.speed,
      acc: opts.accuracy ?? 5,
    });
  }
  return route;
}

/** Deterministic pseudo-random noise in [-1, 1]. */
function noise(i: number, salt: number): number {
  return Math.sin(i * 12.9898 + salt * 78.233) * 0.999;
}

/** Stationary GPS jitter: position wanders within accuracy radius. */
export function syntheticStationaryJitter(
  durationSec: number,
  opts: { accuracy?: number; jitterMeters?: number } = {},
): RoutePoint[] {
  const acc = opts.accuracy ?? 5;
  const jitter = opts.jitterMeters ?? acc * 0.4;
  const route: RoutePoint[] = [];
  for (let i = 0; i <= durationSec; i++) {
    route.push({
      lat: (jitter * noise(i, 1)) / METERS_PER_DEG,
      lng: (jitter * noise(i, 2)) / METERS_PER_DEG,
      alt: 100,
      ts: BASE_TS + i * 1000,
      dist: 0,
      spd: 0,
      acc,
    });
  }
  return route;
}

/** Acceleration from walking (1.5 m/s) to running (3.5 m/s) over `rampSec`. */
export function syntheticAcceleration(
  rampSec: number,
  holdSec: number,
  opts: { accuracy?: number } = {},
): RoutePoint[] {
  const acc = opts.accuracy ?? 5;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  let lat = 0;
  for (let i = 0; i <= rampSec + holdSec; i++) {
    const t = Math.min(i / rampSec, 1);
    const spd = 1.5 + t * 2.0; // 1.5 → 3.5 m/s
    if (i > 0) {
      const step = spd / METERS_PER_DEG;
      lat += step;
      cumDist += spd;
    }
    route.push({
      lat,
      lng: 0,
      alt: 100,
      ts: BASE_TS + i * 1000,
      dist: cumDist,
      spd,
      acc,
    });
  }
  return route;
}

/** Run with speed data missing (null) for a portion in the middle. */
export function syntheticMissingSpeed(
  totalSec: number,
  missingStartSec: number,
  missingEndSec: number,
  opts: { trueMps?: number; accuracy?: number } = {},
): RoutePoint[] {
  const mps = opts.trueMps ?? 3.0;
  const acc = opts.accuracy ?? 5;
  const stepDeg = mps / METERS_PER_DEG;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  for (let i = 0; i <= totalSec; i++) {
    const lat = i * stepDeg;
    if (i > 0) cumDist += mps;
    const inMissingRange = i >= missingStartSec && i < missingEndSec;
    route.push({
      lat,
      lng: 0,
      alt: 100,
      ts: BASE_TS + i * 1000,
      dist: cumDist,
      spd: inMissingRange ? null : mps,
      acc,
    });
  }
  return route;
}

/** Irregular sampling: some gaps of 2-8 seconds mixed in. */
export function syntheticIrregularSampling(
  durationSec: number,
  opts: { trueMps?: number; accuracy?: number } = {},
): RoutePoint[] {
  const mps = opts.trueMps ?? 2.5;
  const acc = opts.accuracy ?? 5;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  let t = 0;
  let idx = 0;
  while (t <= durationSec) {
    const lat = (mps * t) / METERS_PER_DEG;
    cumDist = mps * t;
    route.push({
      lat,
      lng: 0,
      alt: 100,
      ts: BASE_TS + t * 1000,
      dist: cumDist,
      spd: mps,
      acc,
    });
    // Irregular gaps: 1s, 2s, 1s, 1s, 6s, 1s, 1s, 3s, repeat
    const gaps = [1, 2, 1, 1, 6, 1, 1, 3];
    t += gaps[idx % gaps.length];
    idx++;
  }
  return route;
}

/** Pause/resume: run, stop (no samples), run from same position. */
export function syntheticPauseResume(
  runSec: number,
  pauseSec: number,
  opts: { trueMps?: number; accuracy?: number } = {},
): RoutePoint[] {
  const mps = opts.trueMps ?? 3.0;
  const acc = opts.accuracy ?? 5;
  const stepDeg = mps / METERS_PER_DEG;

  // Phase 1: run
  const phase1: RoutePoint[] = [];
  let cumDist = 0;
  for (let i = 0; i <= runSec; i++) {
    const lat = i * stepDeg;
    if (i > 0) cumDist += mps;
    phase1.push({
      lat,
      lng: 0,
      alt: 100,
      ts: BASE_TS + i * 1000,
      dist: cumDist,
      spd: i === 0 ? 0 : mps,
      acc,
    });
  }

  // Phase 2: resume from where phase 1 ended
  const resumeTs = BASE_TS + (runSec + pauseSec) * 1000;
  const startLat = runSec * stepDeg;
  const phase2: RoutePoint[] = [];
  for (let i = 0; i <= runSec; i++) {
    const lat = startLat + i * stepDeg;
    if (i > 0) cumDist += mps;
    phase2.push({
      lat,
      lng: 0,
      alt: 100,
      ts: resumeTs + i * 1000,
      dist: cumDist,
      spd: i === 0 ? 0 : mps,
      acc,
    });
  }

  return [...phase1, ...phase2];
}

/** Start/stop boundary test: first few and last few samples have no/low speed. */
export function syntheticStartStopBoundary(
  runSec: number,
  opts: { startDelaySamples?: number; endDelaySamples?: number; trueMps?: number; accuracy?: number } = {},
): RoutePoint[] {
  const mps = opts.trueMps ?? 3.0;
  const acc = opts.accuracy ?? 5;
  const startDelay = opts.startDelaySamples ?? 3;
  const endDelay = opts.endDelaySamples ?? 2;
  const totalSamples = startDelay + runSec + endDelay;
  const stepDeg = mps / METERS_PER_DEG;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  let lat = 0;

  for (let i = 0; i <= totalSamples; i++) {
    const inStart = i < startDelay;
    const inEnd = i > startDelay + runSec;
    const spd = inStart ? (i === 0 ? -1 : 0.2) : inEnd ? 0.3 : mps;
    const actualMps = inStart || inEnd ? 0.5 : mps;

    if (i > 0) {
      const step = actualMps / METERS_PER_DEG;
      lat += step;
      cumDist += actualMps;
    }

    route.push({
      lat,
      lng: 0,
      alt: 100,
      ts: BASE_TS + i * 1000,
      dist: cumDist,
      spd,
      acc: inStart ? acc * 2 : acc,
    });
  }
  return route;
}
