import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GpsSample } from './paceTypes';
import {
  createDistanceEngine,
  advanceDistance,
  pauseDistanceEngine,
  restoreDistanceEngine,
  getShadowDiagnostics,
} from './distanceEngine';

/** Generate a straight-line run of GPS samples. */
function straightRun(
  distMeters: number,
  durationSec: number,
  opts: { accuracy?: number; speed?: number } = {},
): GpsSample[] {
  const metersPerDeg = 111_320;
  const mps = distMeters / durationSec;
  const stepDeg = mps / metersPerDeg;
  const baseTs = 1_700_000_000_000;
  const samples: GpsSample[] = [];
  for (let i = 0; i <= durationSec; i++) {
    samples.push({
      latitude: i * stepDeg,
      longitude: 0,
      timestamp: baseTs + i * 1000,
      accuracy: opts.accuracy ?? 5,
      speed: opts.speed ?? mps,
      altitude: 100,
      altitudeAccuracy: 3,
    });
  }
  return samples;
}

describe('distanceEngine', () => {
  it('speed mode produces distance from production odometer', () => {
    let engine = createDistanceEngine('speed');
    let total = 0;
    for (const sample of straightRun(1000, 300)) {
      const result = advanceDistance(engine, sample);
      engine = result.engine;
      total += result.meters;
    }
    assert.ok(total > 950, `Expected > 950m, got ${total.toFixed(1)}m`);
    assert.ok(total < 1050, `Expected < 1050m, got ${total.toFixed(1)}m`);
    assert.equal(getShadowDiagnostics(engine), undefined);
  });

  it('positional mode produces distance from positional odometer', () => {
    let engine = createDistanceEngine('positional');
    let total = 0;
    for (const sample of straightRun(1000, 300)) {
      const result = advanceDistance(engine, sample);
      engine = result.engine;
      total += result.meters;
    }
    assert.ok(total > 950, `Expected > 950m, got ${total.toFixed(1)}m`);
    assert.ok(total < 1050, `Expected < 1050m, got ${total.toFixed(1)}m`);
    assert.equal(getShadowDiagnostics(engine), undefined);
  });

  it('shadow mode authoritative distance equals speed mode exactly', () => {
    const samples = straightRun(2000, 600);

    // Run through speed mode
    let speedEngine = createDistanceEngine('speed');
    let speedTotal = 0;
    for (const sample of samples) {
      const result = advanceDistance(speedEngine, sample);
      speedEngine = result.engine;
      speedTotal += result.meters;
    }

    // Run through shadow mode
    let shadowEngine = createDistanceEngine('shadow');
    let shadowTotal = 0;
    for (const sample of samples) {
      const result = advanceDistance(shadowEngine, sample);
      shadowEngine = result.engine;
      shadowTotal += result.meters;
    }

    // The authoritative distance from shadow must be IDENTICAL to speed-only
    assert.equal(
      shadowTotal,
      speedTotal,
      `Shadow authoritative (${shadowTotal.toFixed(4)}m) must exactly equal speed (${speedTotal.toFixed(4)}m)`,
    );
  });

  it('shadow mode records positional diagnostics in parallel', () => {
    const samples = straightRun(1000, 300);
    let engine = createDistanceEngine('shadow');
    for (const sample of samples) {
      const result = advanceDistance(engine, sample);
      engine = result.engine;
    }

    const diag = getShadowDiagnostics(engine);
    assert.ok(diag, 'Shadow diagnostics should be present');
    assert.ok(diag.positionalMeters > 900, `Positional should be > 900m, got ${diag.positionalMeters.toFixed(1)}m`);
    assert.ok(diag.movingCount > 0, 'Should have moving samples');
    // May or may not have stationary counts depending on initial samples
  });

  it('shadow mode does not influence authoritative distance even with pauses', () => {
    const run1 = straightRun(500, 150);
    const run2 = straightRun(500, 150).map((s) => ({
      ...s,
      latitude: s.latitude + 0.005,
      timestamp: s.timestamp + 300_000,
    }));

    // Speed mode with pause
    let speedEngine = createDistanceEngine('speed');
    let speedTotal = 0;
    for (const sample of run1) {
      const result = advanceDistance(speedEngine, sample);
      speedEngine = result.engine;
      speedTotal += result.meters;
    }
    speedEngine = pauseDistanceEngine(speedEngine);
    for (const sample of run2) {
      const result = advanceDistance(speedEngine, sample);
      speedEngine = result.engine;
      speedTotal += result.meters;
    }

    // Shadow mode with same pause
    let shadowEngine = createDistanceEngine('shadow');
    let shadowTotal = 0;
    for (const sample of run1) {
      const result = advanceDistance(shadowEngine, sample);
      shadowEngine = result.engine;
      shadowTotal += result.meters;
    }
    shadowEngine = pauseDistanceEngine(shadowEngine);
    for (const sample of run2) {
      const result = advanceDistance(shadowEngine, sample);
      shadowEngine = result.engine;
      shadowTotal += result.meters;
    }

    assert.equal(
      shadowTotal,
      speedTotal,
      `Shadow with pause (${shadowTotal.toFixed(4)}m) must equal speed with pause (${speedTotal.toFixed(4)}m)`,
    );
  });

  it('restore preserves cumulative distance', () => {
    const engine = restoreDistanceEngine('shadow', 5000);
    assert.equal(engine.totalMeters, 5000);
    assert.equal(engine.algorithm, 'shadow');
  });
});
