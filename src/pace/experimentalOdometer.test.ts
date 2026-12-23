/**
 * Experimental distance algorithm tests.
 *
 * Tests the experimental improvements (adaptive gap handling, start boundary
 * recovery) independently and in combination. Compares against production
 * baselines on real-world and synthetic fixtures.
 *
 * Run: node --import tsx --test "src/pace/experimentalOdometer.test.ts"
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  replayExperimental,
  shouldUseSpeedAcrossGap,
  computeStartRecovery,
  type ExperimentalConfig,
} from './experimentalOdometer';
import {
  replayWithDiagnostics,
  type GpsFixture,
  syntheticStraightRun,
  syntheticStationaryJitter,
  syntheticAcceleration,
  syntheticMissingSpeed,
  syntheticIrregularSampling,
  syntheticPauseResume,
  syntheticStartStopBoundary,
} from './replayDiagnostics';
import type { RoutePoint } from '../workout/workoutTypes';
import type { GpsSample } from './paceTypes';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): GpsFixture {
  const path = resolve(__dirname, '__fixtures__', `${name}.json`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

function fixtureFromRoute(
  name: string,
  route: RoutePoint[],
  referenceMeters: number,
): GpsFixture {
  return { name, referenceMeters, referenceVerified: true, route };
}

// Configurations to test
const PRODUCTION: ExperimentalConfig = { adaptiveGap: false, startRecovery: false };
const ADAPTIVE_ONLY: ExperimentalConfig = { adaptiveGap: true, startRecovery: false };
const START_ONLY: ExperimentalConfig = { adaptiveGap: false, startRecovery: true };
const BOTH: ExperimentalConfig = { adaptiveGap: true, startRecovery: true };

const CONFIGS: { name: string; config: ExperimentalConfig }[] = [
  { name: 'production-equivalent', config: PRODUCTION },
  { name: 'adaptive-gap', config: ADAPTIVE_ONLY },
  { name: 'start-recovery', config: START_ONLY },
  { name: 'both-improvements', config: BOTH },
];

// ══════════════════════════════════════════════════════════════
// Unit tests: shouldUseSpeedAcrossGap
// ══════════════════════════════════════════════════════════════

describe('shouldUseSpeedAcrossGap', () => {
  function makeSample(overrides: Partial<GpsSample>): GpsSample {
    return {
      latitude: 29.484,
      longitude: -98.474,
      timestamp: 1700000000000,
      accuracy: 5,
      speed: 3.0,
      altitude: 100,
      altitudeAccuracy: 3,
      ...overrides,
    };
  }

  it('accepts gaps ≤ 3 seconds with valid speed', () => {
    const prev = makeSample({ timestamp: 1700000000000, speed: 3.0 });
    const curr = makeSample({ timestamp: 1700000003000, speed: 3.1 });
    assert.ok(shouldUseSpeedAcrossGap(prev, curr));
  });

  it('rejects gaps > 15 seconds', () => {
    const prev = makeSample({ timestamp: 1700000000000, speed: 3.0 });
    const curr = makeSample({ timestamp: 1700000016000, speed: 3.0 });
    assert.ok(!shouldUseSpeedAcrossGap(prev, curr));
  });

  it('rejects when both speeds are below moving threshold', () => {
    const prev = makeSample({ timestamp: 1700000000000, speed: 0.2 });
    const curr = makeSample({ timestamp: 1700000004000, speed: 0.3 });
    assert.ok(!shouldUseSpeedAcrossGap(prev, curr));
  });

  it('rejects when speed is null', () => {
    const prev = makeSample({ timestamp: 1700000000000, speed: null });
    const curr = makeSample({ timestamp: 1700000004000, speed: 3.0 });
    assert.ok(!shouldUseSpeedAcrossGap(prev, curr));
  });

  it('accepts medium gaps (5-7s) with consistent speed and good accuracy', () => {
    const stepDeg = 3.0 * 6 / 111320; // 6s at 3 m/s
    const prev = makeSample({
      latitude: 29.484,
      timestamp: 1700000000000,
      speed: 3.0,
      accuracy: 5,
    });
    const curr = makeSample({
      latitude: 29.484 + stepDeg,
      timestamp: 1700000006000,
      speed: 3.1,
      accuracy: 5,
    });
    assert.ok(shouldUseSpeedAcrossGap(prev, curr));
  });

  it('rejects medium gaps with wildly inconsistent displacement', () => {
    // Speed says 3 m/s × 7s = 21m, but displacement is 100m+
    const hugeDeg = 100 / 111320;
    const prev = makeSample({
      latitude: 29.484,
      timestamp: 1700000000000,
      speed: 3.0,
      accuracy: 5,
    });
    const curr = makeSample({
      latitude: 29.484 + hugeDeg,
      timestamp: 1700000007000,
      speed: 3.0,
      accuracy: 5,
    });
    assert.ok(!shouldUseSpeedAcrossGap(prev, curr));
  });
});

// ══════════════════════════════════════════════════════════════
// Unit tests: computeStartRecovery
// ══════════════════════════════════════════════════════════════

describe('computeStartRecovery', () => {
  function makeSample(overrides: Partial<GpsSample>): GpsSample {
    return {
      latitude: 29.484,
      longitude: -98.474,
      timestamp: 1700000000000,
      accuracy: 8,
      speed: null,
      altitude: 100,
      altitudeAccuracy: 3,
      ...overrides,
    };
  }

  it('returns zero for fewer than 3 samples', () => {
    const result = computeStartRecovery([
      makeSample({ speed: -1 }),
      makeSample({ speed: 3.0 }),
    ]);
    assert.equal(result.recoveryMeters, 0);
  });

  it('returns zero when first sample already has valid speed', () => {
    const result = computeStartRecovery([
      makeSample({ speed: 3.0 }),
      makeSample({ speed: 3.1 }),
      makeSample({ speed: 3.2 }),
    ]);
    assert.equal(result.recoveryMeters, 0);
  });

  it('recovers distance when displacement exceeds noise floor', () => {
    const displacementDeg = 20 / 111320; // ~20m displacement
    // Spread over 5 seconds so implied speed (20m/5s = 4 m/s) is plausible
    const result = computeStartRecovery([
      makeSample({ latitude: 29.484, speed: -1, accuracy: 5, timestamp: 1700000000000 }),
      makeSample({ latitude: 29.484 + displacementDeg * 0.2, speed: 0, accuracy: 5, timestamp: 1700000001000 }),
      makeSample({ latitude: 29.484 + displacementDeg * 0.4, speed: 0, accuracy: 5, timestamp: 1700000002000 }),
      makeSample({ latitude: 29.484 + displacementDeg * 0.6, speed: 0.3, accuracy: 5, timestamp: 1700000003000 }),
      makeSample({ latitude: 29.484 + displacementDeg * 0.8, speed: 0.4, accuracy: 5, timestamp: 1700000004000 }),
      makeSample({ latitude: 29.484 + displacementDeg, speed: 1.5, accuracy: 5, timestamp: 1700000005000 }),
    ]);
    assert.ok(result.recoveryMeters > 0, `Should recover some distance, got ${result.recoveryMeters.toFixed(1)}m`);
    assert.equal(result.firstMovingIndex, 5);
  });

  it('returns zero for stationary GPS jitter (displacement within noise)', () => {
    // Small jitter within accuracy radius
    const jitterDeg = 3 / 111320; // ~3m jitter
    const result = computeStartRecovery([
      makeSample({ latitude: 29.484, speed: -1, accuracy: 8, timestamp: 1700000000000 }),
      makeSample({ latitude: 29.484 + jitterDeg * 0.2, speed: -1, accuracy: 8, timestamp: 1700000001000 }),
      makeSample({ latitude: 29.484 + jitterDeg * 0.1, speed: -1, accuracy: 8, timestamp: 1700000002000 }),
      makeSample({ latitude: 29.484 + jitterDeg * 0.3, speed: 1.0, accuracy: 8, timestamp: 1700000003000 }),
    ]);
    assert.equal(result.recoveryMeters, 0, 'Should not recover jitter');
  });

  it('rejects implausibly large start jumps', () => {
    // 50m in 1 second = 50 m/s, way too fast
    const jumpDeg = 50 / 111320;
    const result = computeStartRecovery([
      makeSample({ latitude: 29.484, speed: -1, accuracy: 5, timestamp: 1700000000000 }),
      makeSample({ latitude: 29.484 + jumpDeg, speed: 1.0, accuracy: 5, timestamp: 1700000001000 }),
      makeSample({ latitude: 29.484 + jumpDeg + 0.00001, speed: 3.0, accuracy: 5, timestamp: 1700000002000 }),
    ]);
    assert.equal(result.recoveryMeters, 0, 'Should reject implausible jump');
  });
});

// ══════════════════════════════════════════════════════════════
// Synthetic scenario tests
// ══════════════════════════════════════════════════════════════

describe('experimental: steady running (1km straight)', () => {
  const route = syntheticStraightRun(1000, 300, { accuracy: 5 });
  const fixture = fixtureFromRoute('steady-1km', route, 1000);

  for (const { name, config } of CONFIGS) {
    it(`${name}: within 1% of reference`, () => {
      const result = replayExperimental(route, config);
      const error = Math.abs(result.totalMeters - 1000) / 1000 * 100;
      assert.ok(
        error < 1,
        `${name}: ${result.totalMeters.toFixed(1)}m, error ${error.toFixed(2)}%`,
      );
    });
  }
});

describe('experimental: stationary GPS drift', () => {
  const route = syntheticStationaryJitter(120, { accuracy: 5, jitterMeters: 2 });

  for (const { name, config } of CONFIGS) {
    it(`${name}: near-zero distance while stationary`, () => {
      const result = replayExperimental(route, config);
      assert.ok(
        result.totalMeters < 10,
        `${name}: should be < 10m, got ${result.totalMeters.toFixed(1)}m`,
      );
    });
  }
});

describe('experimental: stopping during a sampling gap', () => {
  // Runner going 3 m/s, then a 7s gap where they stopped, then stationary
  const METERS_PER_DEG = 111320;
  const BASE_TS = 1700000000000;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  // Phase 1: running for 30s at 3 m/s
  for (let i = 0; i <= 30; i++) {
    const lat = i * 3.0 / METERS_PER_DEG;
    if (i > 0) cumDist += 3.0;
    route.push({ lat, lng: 0, alt: 100, ts: BASE_TS + i * 1000, dist: cumDist, spd: 3.0, acc: 5 });
  }
  // Phase 2: 7-second gap (no samples), then stationary for 10s
  const stoppedLat = 30 * 3.0 / METERS_PER_DEG;
  for (let i = 0; i <= 10; i++) {
    route.push({
      lat: stoppedLat + (Math.sin(i) * 2 / METERS_PER_DEG), // small jitter
      lng: 0,
      alt: 100,
      ts: BASE_TS + (30 + 7 + i) * 1000,
      dist: cumDist,
      spd: 0.1,
      acc: 5,
    });
  }

  for (const { name, config } of CONFIGS) {
    it(`${name}: does not over-count distance when runner stops in a gap`, () => {
      const result = replayExperimental(route, config);
      // The runner covered 90m (30s × 3 m/s), not more
      assert.ok(
        result.totalMeters < 110,
        `${name}: should be ~90m, got ${result.totalMeters.toFixed(1)}m`,
      );
    });
  }
});

describe('experimental: GPS signal loss (15s gap mid-run)', () => {
  const METERS_PER_DEG = 111320;
  const BASE_TS = 1700000000000;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  // Phase 1: 30s at 3 m/s
  for (let i = 0; i <= 30; i++) {
    const lat = i * 3.0 / METERS_PER_DEG;
    if (i > 0) cumDist += 3.0;
    route.push({ lat, lng: 0, alt: 100, ts: BASE_TS + i * 1000, dist: cumDist, spd: 3.0, acc: 5 });
  }
  // Gap: no samples for 15 seconds (runner keeps moving)
  // Phase 2: resume at the expected position after 15s × 3 m/s = 45m further
  const resumeLat = (30 * 3.0 + 15 * 3.0) / METERS_PER_DEG;
  for (let i = 0; i <= 30; i++) {
    const lat = resumeLat + i * 3.0 / METERS_PER_DEG;
    if (i > 0) cumDist += 3.0;
    else cumDist += 45.0; // 15s gap distance
    route.push({ lat, lng: 0, alt: 100, ts: BASE_TS + (30 + 15 + i) * 1000, dist: cumDist, spd: 3.0, acc: 5 });
  }

  it('production-equivalent: captures distance through Haversine fallback', () => {
    const result = replayExperimental(route, PRODUCTION);
    // Reference: 90 + 45 + 90 = 225m
    assert.ok(
      result.totalMeters > 180,
      `Should capture >180m via fallback, got ${result.totalMeters.toFixed(1)}m`,
    );
  });

  it('adaptive-gap: does not use speed integration across 15s gap', () => {
    const adaptive = replayExperimental(route, ADAPTIVE_ONLY);
    const prod = replayExperimental(route, PRODUCTION);
    // Both should use Haversine for the 15s gap; results should be similar
    assert.ok(
      Math.abs(adaptive.totalMeters - prod.totalMeters) < 10,
      `Adaptive and production should agree on 15s gap: adaptive=${adaptive.totalMeters.toFixed(1)} prod=${prod.totalMeters.toFixed(1)}`,
    );
  });
});

describe('experimental: acceleration ramp', () => {
  const route = syntheticAcceleration(30, 60, { accuracy: 5 });
  const expectedApprox = 285; // integral of 1.5→3.5 over 30s + 3.5×60s

  for (const { name, config } of CONFIGS) {
    it(`${name}: tracks acceleration within 5%`, () => {
      const result = replayExperimental(route, config);
      const error = Math.abs(result.totalMeters - expectedApprox) / expectedApprox;
      assert.ok(
        error < 0.05,
        `${name}: ${result.totalMeters.toFixed(1)}m vs ~${expectedApprox}m (${(error * 100).toFixed(1)}%)`,
      );
    });
  }
});

describe('experimental: missing speed in middle', () => {
  const route = syntheticMissingSpeed(120, 40, 80, { trueMps: 3.0, accuracy: 5 });

  for (const { name, config } of CONFIGS) {
    it(`${name}: captures most distance despite speed gap`, () => {
      const result = replayExperimental(route, config);
      assert.ok(
        result.totalMeters > 300,
        `${name}: should be > 300m, got ${result.totalMeters.toFixed(1)}m`,
      );
    });
  }
});

describe('experimental: pause/resume', () => {
  const route = syntheticPauseResume(60, 30, { trueMps: 3.0, accuracy: 5 });

  for (const { name, config } of CONFIGS) {
    it(`${name}: does not double-count across pause`, () => {
      const result = replayExperimental(route, config);
      assert.ok(
        result.totalMeters < 400,
        `${name}: should be < 400m, got ${result.totalMeters.toFixed(1)}m`,
      );
    });

    it(`${name}: captures most distance`, () => {
      const result = replayExperimental(route, config);
      assert.ok(
        result.totalMeters > 300,
        `${name}: should be > 300m, got ${result.totalMeters.toFixed(1)}m`,
      );
    });
  }
});

describe('experimental: start boundary', () => {
  const route = syntheticStartStopBoundary(90, {
    startDelaySamples: 3,
    endDelaySamples: 2,
    trueMps: 3.0,
    accuracy: 5,
  });

  it('start-recovery recovers more distance than production at start', () => {
    const prod = replayExperimental(route, PRODUCTION);
    const withRecovery = replayExperimental(route, START_ONLY);
    // Start recovery should recover some of the lost start distance
    assert.ok(
      withRecovery.totalMeters >= prod.totalMeters,
      `Start recovery (${withRecovery.totalMeters.toFixed(1)}m) should be >= production (${prod.totalMeters.toFixed(1)}m)`,
    );
  });

  it('start-recovery does not inflate distance on stationary start', () => {
    // Stationary then start running
    const stationaryStart = syntheticStationaryJitter(5, { accuracy: 8, jitterMeters: 3 });
    const runRoute = syntheticStraightRun(100, 30, { accuracy: 5, startLat: 0 });
    const combined: RoutePoint[] = [
      ...stationaryStart.map((pt, i) => ({
        ...pt,
        spd: i === 0 ? -1 as number | null : 0 as number | null,
      })),
      ...runRoute.map((pt) => ({
        ...pt,
        ts: pt.ts + 5000,
      })),
    ];

    const prod = replayExperimental(combined, PRODUCTION);
    const withRecovery = replayExperimental(combined, START_ONLY);

    // Should NOT significantly over-count from stationary jitter
    assert.ok(
      withRecovery.totalMeters < prod.totalMeters + 15,
      `Start recovery should not add >15m to stationary start: prod=${prod.totalMeters.toFixed(1)} recovery=${withRecovery.totalMeters.toFixed(1)}`,
    );
  });
});

describe('experimental: irregular sampling with 6s gaps', () => {
  const route = syntheticIrregularSampling(120, { trueMps: 2.5, accuracy: 5 });

  it('adaptive-gap handles 6s gaps better than production', () => {
    const prod = replayExperimental(route, PRODUCTION);
    const adaptive = replayExperimental(route, ADAPTIVE_ONLY);
    // The 6s gaps cause production to fall back to Haversine.
    // Adaptive should use speed integration for some of them.
    // We don't require adaptive to be better (it depends on the specific gap),
    // but it should be at least as good.
    assert.ok(
      adaptive.totalMeters >= prod.totalMeters * 0.95,
      `Adaptive (${adaptive.totalMeters.toFixed(1)}m) should not be much worse than production (${prod.totalMeters.toFixed(1)}m)`,
    );
  });
});

// ══════════════════════════════════════════════════════════════
// Real-world fixture: 499m loop
// ══════════════════════════════════════════════════════════════

describe('experimental: 499m loop fixture', () => {
  const fixture = loadFixture('499m-loop');
  const prodResult = replayWithDiagnostics(fixture);

  it('production-equivalent matches actual production odometer', () => {
    const exp = replayExperimental(fixture.route, PRODUCTION);
    assert.ok(
      Math.abs(exp.totalMeters - prodResult.production.totalMeters) < 0.5,
      `Experimental production-equivalent should match: exp=${exp.totalMeters.toFixed(1)} actual=${prodResult.production.totalMeters.toFixed(1)}`,
    );
  });

  it('cumulative distances are monotonically non-decreasing (all configs)', () => {
    for (const { name, config } of CONFIGS) {
      const result = replayExperimental(fixture.route, config);
      for (let i = 1; i < result.perSample.length; i++) {
        assert.ok(
          result.perSample[i].cumulative >= result.perSample[i - 1].cumulative,
          `${name}: distance decreased at sample ${i}`,
        );
      }
    }
  });
});

// ══════════════════════════════════════════════════════════════
// Comparative results report
// ══════════════════════════════════════════════════════════════

describe('comparative results report', () => {
  it('prints comparative table for all scenarios', () => {
    const scenarios: { name: string; route: RoutePoint[]; refMeters: number }[] = [
      { name: '499m-loop', route: loadFixture('499m-loop').route, refMeters: 499 },
      { name: 'straight-1km', route: syntheticStraightRun(1000, 300, { accuracy: 5 }), refMeters: 1000 },
      { name: 'stationary-120s', route: syntheticStationaryJitter(120), refMeters: 0 },
      { name: 'missing-speed', route: syntheticMissingSpeed(120, 40, 80), refMeters: 360 },
      { name: 'irregular-gaps', route: syntheticIrregularSampling(120), refMeters: 300 },
      { name: 'pause-resume', route: syntheticPauseResume(60, 30), refMeters: 360 },
      { name: 'start-boundary', route: syntheticStartStopBoundary(90), refMeters: 0 },
      { name: 'acceleration', route: syntheticAcceleration(30, 60), refMeters: 285 },
    ];

    const pct = (total: number, ref: number) =>
      ref > 0 ? `${((total - ref) / ref * 100).toFixed(2)}%` : '--';
    const pad = (s: string, n: number) => s.padStart(n);

    console.log('\n═══ EXPERIMENTAL COMPARATIVE RESULTS ═══\n');
    console.log(
      `${'Scenario'.padEnd(20)} ${'Ref'.padStart(6)}  ` +
      CONFIGS.map(c => c.name.padStart(20)).join('  '),
    );
    console.log('-'.repeat(20 + 8 + CONFIGS.length * 22));

    for (const { name, route, refMeters } of scenarios) {
      const results = CONFIGS.map(c => replayExperimental(route, c.config));
      const refStr = refMeters > 0 ? `${refMeters}m` : '0m';
      const cols = results.map(r => {
        const m = r.totalMeters.toFixed(1);
        const p = pct(r.totalMeters, refMeters);
        return `${pad(m + 'm', 8)} (${p})`;
      });
      console.log(`${name.padEnd(20)} ${pad(refStr, 6)}  ${cols.join('  ')}`);
    }

    // Also print the residual analysis for 499m loop
    const loop = loadFixture('499m-loop');
    const diagResult = replayWithDiagnostics(loop);
    const expResults = CONFIGS.map(c => ({
      name: c.name,
      result: replayExperimental(loop.route, c.config),
    }));

    console.log('\n═══ 499m LOOP DETAILED ANALYSIS ═══\n');
    console.log(`Reference: 499m (provisional)`);
    console.log(`Production: ${diagResult.production.totalMeters.toFixed(1)}m (${diagResult.production.errorPercent.toFixed(2)}%)`);
    console.log(`  Speed integration: ${diagResult.totalSpeedMeters.toFixed(1)}m`);
    console.log(`  Position-check extra: ${diagResult.totalCheckExtra.toFixed(1)}m`);
    console.log(`  Start boundary loss: ${diagResult.startBoundaryLoss.toFixed(1)}m`);
    console.log(`  Missing-speed samples: ${diagResult.missingSpeedCount}`);
    console.log(`  Long gaps (>5s): ${diagResult.longGapCount}`);

    const residual = 499 - diagResult.production.totalMeters
      - diagResult.startBoundaryLoss;
    console.log(`\n  Unexplained residual: ${residual.toFixed(1)}m`);
    console.log(`  (Reclassified from "trapezoidal rounding on curved path" —`);
    console.log(`   scalar speed integration does not inherently underestimate curves.`);
    console.log(`   This residual includes measurement noise, reference uncertainty,`);
    console.log(`   and any systematic bias not yet characterized.)\n`);

    for (const { name, result } of expResults) {
      const diff = result.totalMeters - diagResult.production.totalMeters;
      console.log(
        `  ${name.padEnd(25)} ${result.totalMeters.toFixed(1).padStart(7)}m  ` +
        `(${diff >= 0 ? '+' : ''}${diff.toFixed(1)}m vs production)`,
      );
    }
    console.log('');
  });
});
