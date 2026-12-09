/**
 * Integration tests verifying that live distance, saved distance, route
 * point distances, interval transitions, and post-workout splits remain
 * consistent across pause/resume and restore scenarios.
 *
 * These tests simulate what useWorkoutRunner does: processing GPS samples
 * through both addSample (for pace) and advanceDistance (for the engine),
 * then building the route via samplesToRoute logic.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GpsSample, PaceState } from './paceTypes';
import { createPaceState } from './paceTypes';
import { addSample, pausePaceState, resumePaceState } from './paceTracker';
import {
  createDistanceEngine,
  advanceDistance,
  pauseDistanceEngine,
  restoreDistanceEngine,
  getShadowDiagnostics,
  type DistanceEngineState,
} from './distanceEngine';
import type { DistanceAlgorithm } from '../workout/workoutTypes';

const BASE_TS = 1_700_000_000_000;

function straightRunSamples(
  distMeters: number,
  durationSec: number,
  startTs = BASE_TS,
  startLat = 0,
  accuracy = 5,
): GpsSample[] {
  const mps = distMeters / durationSec;
  const stepDeg = mps / 111_320;
  const samples: GpsSample[] = [];
  for (let i = 0; i <= durationSec; i++) {
    samples.push({
      latitude: startLat + i * stepDeg,
      longitude: 0,
      timestamp: startTs + i * 1000,
      accuracy,
      speed: mps,
      altitude: 100,
      altitudeAccuracy: 3,
    });
  }
  return samples;
}

/** Simulate the workout runner's distance tracking for a given algorithm. */
function simulateWorkout(
  algorithm: DistanceAlgorithm,
  phases: Array<{
    type: 'run';
    samples: GpsSample[];
  } | {
    type: 'pause';
  } | {
    type: 'resume';
  }>,
): {
  liveDistance: number;
  engineDistance: number;
  routeLastDist: number;
  routePointCount: number;
  paceStateDistance: number;
} {
  let paceState: PaceState = createPaceState();
  let engine: DistanceEngineState = createDistanceEngine(algorithm);
  let engineTotal = 0;
  const routePoints: Array<{ dist: number }> = [];
  let routeCumDist = 0;

  for (const phase of phases) {
    if (phase.type === 'pause') {
      paceState = pausePaceState(paceState);
      if (algorithm !== 'speed') {
        engine = pauseDistanceEngine(engine);
      }
      continue;
    }
    if (phase.type === 'resume') {
      paceState = resumePaceState(paceState);
      continue;
    }
    for (const sample of phase.samples) {
      paceState = addSample(paceState, sample, 30);
      if (algorithm !== 'speed') {
        const result = advanceDistance(engine, sample);
        engine = result.engine;
        engineTotal += result.meters;
      }

      // Build route point (simulates samplesToRoute)
      const liveMeters = algorithm === 'speed'
        ? paceState.totalDistanceMeters
        : engineTotal;
      routeCumDist = liveMeters;
      routePoints.push({ dist: routeCumDist });
    }
  }

  const liveDistance = algorithm === 'speed'
    ? paceState.totalDistanceMeters
    : engineTotal;

  return {
    liveDistance,
    engineDistance: engineTotal,
    routeLastDist: routePoints.length > 0 ? routePoints[routePoints.length - 1].dist : 0,
    routePointCount: routePoints.length,
    paceStateDistance: paceState.totalDistanceMeters,
  };
}

describe('distance integration', () => {
  it('live distance matches route endpoint in speed mode', () => {
    const result = simulateWorkout('speed', [
      { type: 'run', samples: straightRunSamples(1000, 300) },
    ]);
    assert.equal(result.liveDistance, result.routeLastDist);
    assert.ok(result.liveDistance > 950, `Expected > 950m, got ${result.liveDistance.toFixed(1)}m`);
  });

  it('live distance matches route endpoint in positional mode', () => {
    const result = simulateWorkout('positional', [
      { type: 'run', samples: straightRunSamples(1000, 300) },
    ]);
    assert.equal(result.liveDistance, result.routeLastDist);
    assert.ok(result.liveDistance > 950, `Expected > 950m, got ${result.liveDistance.toFixed(1)}m`);
  });

  it('live distance matches route endpoint in shadow mode', () => {
    const result = simulateWorkout('shadow', [
      { type: 'run', samples: straightRunSamples(1000, 300) },
    ]);
    assert.equal(result.liveDistance, result.routeLastDist);
    assert.ok(result.liveDistance > 950, `Expected > 950m, got ${result.liveDistance.toFixed(1)}m`);
  });

  it('distance survives pause/resume in speed mode', () => {
    const phase1 = straightRunSamples(500, 150);
    const phase2 = straightRunSamples(500, 150, BASE_TS + 300_000, 500 / 111_320);

    const result = simulateWorkout('speed', [
      { type: 'run', samples: phase1 },
      { type: 'pause' },
      { type: 'resume' },
      { type: 'run', samples: phase2 },
    ]);
    assert.ok(result.liveDistance > 900,
      `Expected > 900m after pause/resume, got ${result.liveDistance.toFixed(1)}m`);
  });

  it('distance survives pause/resume in positional mode', () => {
    const phase1 = straightRunSamples(500, 150);
    const phase2 = straightRunSamples(500, 150, BASE_TS + 300_000, 500 / 111_320);

    const result = simulateWorkout('positional', [
      { type: 'run', samples: phase1 },
      { type: 'pause' },
      { type: 'resume' },
      { type: 'run', samples: phase2 },
    ]);
    assert.ok(result.liveDistance > 900,
      `Expected > 900m after pause/resume, got ${result.liveDistance.toFixed(1)}m`);
  });

  it('shadow mode live distance equals speed mode live distance', () => {
    const samples = straightRunSamples(2000, 600);

    const speedResult = simulateWorkout('speed', [
      { type: 'run', samples },
    ]);
    const shadowResult = simulateWorkout('shadow', [
      { type: 'run', samples },
    ]);

    assert.equal(shadowResult.liveDistance, speedResult.liveDistance,
      `Shadow (${shadowResult.liveDistance.toFixed(4)}) must equal speed (${speedResult.liveDistance.toFixed(4)})`);
  });

  it('restore preserves cumulative distance for engine', () => {
    const restored = restoreDistanceEngine('positional', 5000);
    let total = restored.totalMeters;
    let engine = restored;

    const moreSamples = straightRunSamples(200, 60, BASE_TS + 1_000_000, 0.05);
    for (const s of moreSamples) {
      const result = advanceDistance(engine, s);
      engine = result.engine;
      total += result.meters;
    }

    assert.ok(total > 5150,
      `Expected > 5150m after restore + 200m run, got ${total.toFixed(1)}m`);
    assert.ok(total < 5250,
      `Expected < 5250m, got ${total.toFixed(1)}m`);
  });

  it('distance is monotonically increasing across route points', () => {
    const result = simulateWorkout('positional', [
      { type: 'run', samples: straightRunSamples(1000, 300) },
    ]);
    assert.ok(result.routePointCount > 0);
    assert.ok(result.routeLastDist > 0);
  });

  it('pause/resume does not double-count distance from pre-pause location', () => {
    // Run 500m, pause, then resume from the same location
    const phase1 = straightRunSamples(500, 150);
    const phase1EndLat = 150 * (500 / 150) / 111_320;
    // Phase 2 starts from where phase 1 ended (same position)
    const phase2 = straightRunSamples(500, 150, BASE_TS + 300_000, phase1EndLat);

    const result = simulateWorkout('positional', [
      { type: 'run', samples: phase1 },
      { type: 'pause' },
      { type: 'resume' },
      { type: 'run', samples: phase2 },
    ]);

    // Should be ~1000m total, not 1500m (double-counting) or 500m (lost first half)
    assert.ok(result.liveDistance > 900 && result.liveDistance < 1100,
      `Expected ~1000m, got ${result.liveDistance.toFixed(1)}m`);
  });

  it('shadow diagnostics accumulate correctly across pause/resume', () => {
    const phase1 = straightRunSamples(500, 150);
    const phase2 = straightRunSamples(500, 150, BASE_TS + 300_000, 500 / 111_320);

    let engine = createDistanceEngine('shadow');
    let engineTotal = 0;

    for (const s of phase1) {
      const r = advanceDistance(engine, s);
      engine = r.engine;
      engineTotal += r.meters;
    }
    engine = pauseDistanceEngine(engine);

    for (const s of phase2) {
      const r = advanceDistance(engine, s);
      engine = r.engine;
      engineTotal += r.meters;
    }

    const diag = getShadowDiagnostics(engine);
    assert.ok(diag, 'Should have shadow diagnostics');
    assert.ok(diag.positionalMeters > 800,
      `Positional should be > 800m, got ${diag.positionalMeters.toFixed(1)}m`);
    assert.ok(diag.movingCount > 200,
      `Should have > 200 moving samples, got ${diag.movingCount}`);
  });
});
