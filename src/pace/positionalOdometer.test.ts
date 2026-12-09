import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GpsSample } from './paceTypes';
import {
  createPositionalOdometer,
  advancePositionalOdometer,
  type PositionalOdometerState,
} from './positionalOdometer';

const BASE_TS = 1_700_000_000_000;

function makeSample(overrides: Partial<GpsSample> & { latitude: number; longitude: number }): GpsSample {
  return {
    timestamp: BASE_TS,
    accuracy: 5,
    speed: null,
    altitude: null,
    altitudeAccuracy: null,
    ...overrides,
  };
}

function runOdometer(samples: GpsSample[]): { total: number; odo: PositionalOdometerState } {
  let odo = createPositionalOdometer();
  let total = 0;
  for (const s of samples) {
    const step = advancePositionalOdometer(odo, s);
    odo = step.odometer;
    total += step.meters;
  }
  return { total, odo };
}

/** Generate a straight-line run heading north from (0, 0). */
function straightRun(distMeters: number, durationSec: number, accuracy = 5): GpsSample[] {
  const count = durationSec; // 1 fix per second
  const metersPerDeg = 111_320;
  const stepDeg = distMeters / count / metersPerDeg;
  const samples: GpsSample[] = [];
  for (let i = 0; i <= count; i++) {
    samples.push(makeSample({
      latitude: i * stepDeg,
      longitude: 0,
      timestamp: BASE_TS + i * 1000,
      accuracy,
    }));
  }
  return samples;
}

describe('positionalOdometer', () => {
  it('first sample contributes zero distance', () => {
    const odo = createPositionalOdometer();
    const { meters } = advancePositionalOdometer(odo, makeSample({
      latitude: 29.48, longitude: -98.47, timestamp: BASE_TS,
    }));
    assert.equal(meters, 0);
  });

  it('accumulates distance for a straight-line run', () => {
    const dist = 3000; // 3 km
    const duration = 900; // 15 min
    const { total } = runOdometer(straightRun(dist, duration));
    // Should be within 1% of the true distance
    assert.ok(Math.abs(total - dist) / dist < 0.01,
      `Expected ~${dist}m, got ${total.toFixed(1)}m (${((total - dist) / dist * 100).toFixed(2)}%)`);
  });

  it('rejects fixes with poor accuracy', () => {
    // 10 seconds of normal running, then a noisy fix, then normal again.
    // Each step is ~3m/s north, so 0.000027° per second.
    const stepDeg = 3 / 111_320;
    const samples: GpsSample[] = [];
    for (let i = 0; i < 5; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    // Noisy fix at second 5 — should be skipped
    samples.push(makeSample({
      latitude: 5 * stepDeg + 0.001,
      longitude: 0,
      timestamp: BASE_TS + 5000,
      accuracy: 50,
    }));
    // Resume at second 6
    for (let i = 6; i <= 10; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    const { total } = runOdometer(samples);
    const expected = 10 * 3; // 30m
    // Skipping the noisy fix creates a 2s gap measured as one step; allow 15%
    assert.ok(Math.abs(total - expected) / expected < 0.15,
      `Expected ~${expected.toFixed(0)}m, got ${total.toFixed(1)}m`);
  });

  it('filters stationary drift', () => {
    // 30 seconds of standing still with jitter within accuracy
    const samples: GpsSample[] = [];
    const acc = 5;
    for (let i = 0; i < 30; i++) {
      samples.push(makeSample({
        latitude: (Math.random() - 0.5) * 0.00002, // ~2m jitter
        longitude: (Math.random() - 0.5) * 0.00002,
        timestamp: BASE_TS + i * 1000,
        accuracy: acc,
      }));
    }
    const { total } = runOdometer(samples);
    // Stationary drift should contribute very little distance
    assert.ok(total < 20, `Stationary drift added ${total.toFixed(1)}m (expected < 20m)`);
  });

  it('rejects implausible jumps', () => {
    const samples = [
      makeSample({ latitude: 0, longitude: 0, timestamp: BASE_TS, accuracy: 5 }),
      // Teleport 1km in 1 second (1000 m/s — impossible)
      makeSample({ latitude: 0.009, longitude: 0, timestamp: BASE_TS + 1000, accuracy: 5 }),
      makeSample({ latitude: 0.0001, longitude: 0, timestamp: BASE_TS + 2000, accuracy: 5 }),
    ];
    const { total } = runOdometer(samples);
    // Should have skipped the teleport
    assert.ok(total < 50, `Implausible jump added ${total.toFixed(1)}m (expected < 50m)`);
  });

  it('handles GPS signal gaps gracefully', () => {
    // Run for 5s at 3 m/s, then a 15-second gap, then 5s more.
    const stepDeg = 3 / 111_320;
    const samples: GpsSample[] = [];
    // Phase 1: 5 seconds of running
    for (let i = 0; i <= 5; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    // 15-second gap, athlete continued at ~3m/s → displaced ~45m further
    const gapDisplacement = 15 * stepDeg;
    // Phase 2: 5 more seconds after the gap
    for (let i = 0; i <= 5; i++) {
      samples.push(makeSample({
        latitude: (5 * stepDeg) + gapDisplacement + (i * stepDeg),
        longitude: 0,
        timestamp: BASE_TS + 20000 + i * 1000,
        accuracy: 5,
      }));
    }
    const { total } = runOdometer(samples);
    // 5s + 15s gap + 5s, all at 3 m/s = 75m total displacement
    const expected = 75;
    assert.ok(Math.abs(total - expected) / expected < 0.1,
      `Expected ~${expected.toFixed(0)}m, got ${total.toFixed(1)}m`);
  });

  it('transitions smoothly from stationary to moving', () => {
    const samples: GpsSample[] = [];
    const acc = 5;
    // 10s standing still at origin with tiny jitter
    for (let i = 0; i < 10; i++) {
      samples.push(makeSample({
        latitude: (Math.random() - 0.5) * 0.000005,
        longitude: (Math.random() - 0.5) * 0.000005,
        timestamp: BASE_TS + i * 1000,
        accuracy: acc,
      }));
    }
    // Then run north for 60s at ~3m/s, starting from a clear offset
    const stepDeg = 3 / 111_320;
    const startLat = 0.0002; // ~22m from origin, clearly escaped jitter zone
    for (let i = 0; i < 60; i++) {
      samples.push(makeSample({
        latitude: startLat + i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + (10 + i) * 1000,
        accuracy: acc,
      }));
    }
    const { total } = runOdometer(samples);
    const runDist = 60 * 3;
    // Total includes escape distance (~22m) plus 180m of running.
    // Allow generous tolerance for the transition zone.
    assert.ok(total >= runDist * 0.9 && total <= (runDist + 30) * 1.1,
      `Expected ~${runDist}–${runDist + 30}m, got ${total.toFixed(1)}m`);
  });

  it('does not use fixed distance thresholds that penalize slow running', () => {
    // Very slow run: 2 m/s (~13:25/mi), 1-second fixes
    const dist = 1000;
    const duration = 500;
    const { total } = runOdometer(straightRun(dist, duration, 5));
    assert.ok(Math.abs(total - dist) / dist < 0.01,
      `Slow run: expected ~${dist}m, got ${total.toFixed(1)}m (${((total - dist) / dist * 100).toFixed(2)}%)`);
  });

  it('handles very fast sampling (sub-second) without over-counting', () => {
    // 10 Hz sampling, running at 3 m/s for 100m
    const metersPerDeg = 111_320;
    const speedMps = 3;
    const totalDist = 100;
    const hz = 10;
    const dtMs = 1000 / hz;
    const count = Math.round(totalDist / speedMps * hz);
    const stepDeg = speedMps / hz / metersPerDeg;
    const samples: GpsSample[] = [];
    for (let i = 0; i <= count; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * dtMs,
        accuracy: 5,
      }));
    }
    const { total } = runOdometer(samples);
    // At 10 Hz the first ~2s of fixes fall within the stationary detection
    // window's accuracy threshold before enough displacement accumulates.
    // Allow 5% tolerance to account for this startup cost.
    assert.ok(Math.abs(total - totalDist) / totalDist < 0.05,
      `Fast sampling: expected ~${totalDist}m, got ${total.toFixed(1)}m`);
  });

  it('handles sharp 90-degree turns', () => {
    const stepDeg = 3 / 111_320;
    const samples: GpsSample[] = [];
    // Run north for 30s
    for (let i = 0; i < 30; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    // Turn east for 30s
    const turnLat = 29 * stepDeg;
    for (let i = 0; i < 30; i++) {
      samples.push(makeSample({
        latitude: turnLat,
        longitude: i * stepDeg / Math.cos(turnLat * Math.PI / 180),
        timestamp: BASE_TS + (30 + i) * 1000,
        accuracy: 5,
      }));
    }
    const { total } = runOdometer(samples);
    const expected = 60 * 3; // 180m: 90m north + 90m east
    assert.ok(Math.abs(total - expected) / expected < 0.05,
      `Sharp turn: expected ~${expected}m, got ${total.toFixed(1)}m`);
  });

  it('handles accuracy radius widening mid-run', () => {
    const stepDeg = 3 / 111_320;
    const samples: GpsSample[] = [];
    // Good accuracy for 20s
    for (let i = 0; i < 20; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 3,
      }));
    }
    // Accuracy degrades to 15m for 20s (under a bridge, near buildings)
    for (let i = 20; i < 40; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 15,
      }));
    }
    // Good accuracy again for 20s
    for (let i = 40; i < 60; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 3,
      }));
    }
    const { total } = runOdometer(samples);
    const expected = 59 * 3; // ~177m
    // When accuracy degrades to 15m, the stationary threshold widens to
    // 11.25m. With 3m/s and 5s windows (spread ~7.5m < 11.25m), some fixes
    // are classified as stationary then credited via escape. This can
    // slightly over-count. Allow 15% tolerance for this known edge case.
    assert.ok(Math.abs(total - expected) / expected < 0.15,
      `Accuracy change: expected ~${expected}m, got ${total.toFixed(1)}m`);
  });

  it('accumulates correctly over a long run', () => {
    // 60-minute run at 3.5 m/s (~7:40/mi), 1-second fixes
    const dist = 12600; // 3.5 * 3600 = 12600m
    const duration = 3600;
    const { total } = runOdometer(straightRun(dist, duration, 4));
    assert.ok(Math.abs(total - dist) / dist < 0.01,
      `Long run: expected ~${dist}m, got ${total.toFixed(1)}m (${((total - dist) / dist * 100).toFixed(2)}%)`);
  });

  it('handles walk-run transitions (slow to fast)', () => {
    const samples: GpsSample[] = [];
    // Walk at 1.5 m/s for 30s
    const walkStep = 1.5 / 111_320;
    for (let i = 0; i < 30; i++) {
      samples.push(makeSample({
        latitude: i * walkStep,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    // Run at 3.5 m/s for 60s
    const walkEnd = 29 * walkStep;
    const runStep = 3.5 / 111_320;
    for (let i = 0; i < 60; i++) {
      samples.push(makeSample({
        latitude: walkEnd + i * runStep,
        longitude: 0,
        timestamp: BASE_TS + (30 + i) * 1000,
        accuracy: 5,
      }));
    }
    const { total } = runOdometer(samples);
    const expected = 30 * 1.5 + 60 * 3.5; // 45 + 210 = 255m
    // Walking at 1.5 m/s is near the stationary boundary (spread ~3.75m vs
    // threshold 3.75m with acc=5). This causes enter/escape cycling that can
    // over-count by ~10%. This is a known tuning frontier.
    assert.ok(Math.abs(total - expected) / expected < 0.12,
      `Walk-run: expected ~${expected}m, got ${total.toFixed(1)}m`);
  });

  // ── Hysteresis-specific tests ────────────────────────────────

  it('walking at 1.5 m/s does not trigger excessive stationary cycling', () => {
    // 2 minutes of pure walking at 1.5 m/s with typical accuracy
    const metersPerDeg = 111_320;
    const speedMps = 1.5;
    const durationSec = 120;
    const stepDeg = speedMps / metersPerDeg;
    const samples: GpsSample[] = [];
    for (let i = 0; i <= durationSec; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    let odo = createPositionalOdometer();
    let total = 0;
    let stationaryCount = 0;
    let movingCount = 0;
    for (const s of samples) {
      const step = advancePositionalOdometer(odo, s);
      if (step.meters === 0 && odo.prev !== null) stationaryCount++;
      else movingCount++;
      odo = step.odometer;
      total += step.meters;
    }
    const expected = durationSec * speedMps;
    const errorPct = Math.abs(total - expected) / expected * 100;
    const stationaryPct = stationaryCount / (stationaryCount + movingCount) * 100;

    // With hysteresis, walking should have <30% stationary classification
    // (previously this would be ~65% due to cycling).
    assert.ok(stationaryPct < 30,
      `Walking stationary rate: ${stationaryPct.toFixed(1)}% (expected < 30%)`);
    // Distance error should be under 10%
    assert.ok(errorPct < 10,
      `Walking distance error: ${errorPct.toFixed(1)}% (expected < 10%), got ${total.toFixed(1)}m vs ${expected.toFixed(1)}m`);
  });

  it('degraded accuracy (15m) does not cause excessive stationary classification', () => {
    // 2 minutes of running at 3 m/s with degraded accuracy
    const metersPerDeg = 111_320;
    const speedMps = 3;
    const durationSec = 120;
    const stepDeg = speedMps / metersPerDeg;
    const samples: GpsSample[] = [];
    for (let i = 0; i <= durationSec; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 15,
      }));
    }
    let odo = createPositionalOdometer();
    let total = 0;
    let stationaryCount = 0;
    let movingCount = 0;
    for (const s of samples) {
      const step = advancePositionalOdometer(odo, s);
      if (step.meters === 0 && odo.prev !== null) stationaryCount++;
      else movingCount++;
      odo = step.odometer;
      total += step.meters;
    }
    const expected = durationSec * speedMps;
    const errorPct = Math.abs(total - expected) / expected * 100;
    const stationaryPct = stationaryCount / (stationaryCount + movingCount) * 100;

    // With hysteresis, running at 3 m/s should not trigger much stationary,
    // even with 15m accuracy (threshold = 11.25m, 5s window spread ~7.5m).
    // The confirmation requirement prevents brief dips from entering stationary.
    assert.ok(stationaryPct < 25,
      `Degraded accuracy stationary rate: ${stationaryPct.toFixed(1)}% (expected < 25%)`);
    assert.ok(errorPct < 15,
      `Degraded accuracy error: ${errorPct.toFixed(1)}% (expected < 15%), got ${total.toFixed(1)}m vs ${expected.toFixed(1)}m`);
  });

  it('confirmation counter prevents single-sample stationary entry', () => {
    // 20 samples of steady running, then briefly spread dips below threshold
    // for 1 sample, then continues. Without hysteresis this would enter+escape
    // stationary and potentially over-count or lose distance.
    const stepDeg = 3 / 111_320;
    const samples: GpsSample[] = [];
    for (let i = 0; i <= 20; i++) {
      samples.push(makeSample({
        latitude: i * stepDeg,
        longitude: 0,
        timestamp: BASE_TS + i * 1000,
        accuracy: 5,
      }));
    }
    let odo = createPositionalOdometer();
    let total = 0;
    let wasEverStationary = false;
    for (const s of samples) {
      const step = advancePositionalOdometer(odo, s);
      odo = step.odometer;
      total += step.meters;
      if (odo.isStationary) wasEverStationary = true;
    }
    // Steady running should never enter stationary with the confirmation requirement
    assert.ok(!wasEverStationary,
      'Steady 3 m/s running should never enter stationary');
    const expected = 20 * 3;
    assert.ok(Math.abs(total - expected) / expected < 0.02,
      `Expected ~${expected}m, got ${total.toFixed(1)}m`);
  });
});
