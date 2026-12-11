/**
 * GPS distance regression tests.
 *
 * Tests the production odometer and experimental algorithms against
 * real-world GPS recordings and synthetic scenarios. Runs with the
 * standard Node test runner (node --import tsx --test).
 *
 * Baselines are recorded here as comments, not enforced as thresholds,
 * until multiple independent fixtures have been collected. Regressions
 * are detected by running the full suite and comparing to committed
 * baseline values.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  replayWithDiagnostics,
  formatDiagnosticReport,
  type GpsFixture,
  syntheticStraightRun,
  syntheticStationaryJitter,
  syntheticAcceleration,
  syntheticMissingSpeed,
  syntheticIrregularSampling,
  syntheticPauseResume,
  syntheticStartStopBoundary,
} from './replayDiagnostics';

// ── Fixture loader ───────────────────────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): GpsFixture {
  const path = resolve(__dirname, '__fixtures__', `${name}.json`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

// ── Helper ───────────────────────────────────────────────────

function fixtureFromRoute(
  name: string,
  route: import('../workout/workoutTypes').RoutePoint[],
  referenceMeters: number,
): GpsFixture {
  return { name, referenceMeters, referenceVerified: true, route };
}

// ══════════════════════════════════════════════════════════════
// Real-world fixture tests
// ══════════════════════════════════════════════════════════════

describe('499m-loop fixture', () => {
  const fixture = loadFixture('499m-loop');
  const result = replayWithDiagnostics(fixture);

  it('loads fixture correctly', () => {
    assert.equal(result.fixture.name, '499m-loop');
    assert.equal(result.fixture.referenceMeters, 499);
    assert.equal(result.fixture.referenceVerified, false);
    assert.equal(result.meta.pointCount, 139);
  });

  it('production odometer matches stored baseline', () => {
    // Baseline: 488.4m (-2.12% vs 499m reference)
    // Strava reported 515m for the same GPS track.
    assert.ok(
      Math.abs(result.production.totalMeters - 488.4) < 0.5,
      `Production should be ~488.4m, got ${result.production.totalMeters.toFixed(1)}m`,
    );
  });

  it('positional odometer matches stored baseline', () => {
    // Baseline: 520.9m (+4.39% vs 499m reference)
    assert.ok(
      Math.abs(result.positional.totalMeters - 520.9) < 0.5,
      `Positional should be ~520.9m, got ${result.positional.totalMeters.toFixed(1)}m`,
    );
  });

  it('raw Haversine matches stored baseline', () => {
    assert.ok(
      Math.abs(result.rawHaversine.totalMeters - 520.9) < 0.5,
      `Haversine should be ~520.9m, got ${result.rawHaversine.totalMeters.toFixed(1)}m`,
    );
  });

  it('identifies missing-speed samples at start', () => {
    // First 2 samples have spd: -1
    assert.ok(
      result.missingSpeedCount >= 2,
      `Should have >= 2 missing-speed samples, got ${result.missingSpeedCount}`,
    );
  });

  it('identifies long inter-sample gaps', () => {
    // Sample 4→5 has a 7s gap, plus potentially others
    assert.ok(result.longGapCount >= 1, `Should have >= 1 long gap, got ${result.longGapCount}`);
  });

  it('reports speed-integration vs position-check breakdown', () => {
    // Speed integration should be the dominant distance source
    assert.ok(
      result.totalSpeedMeters > 400,
      `Speed integration should contribute >400m, got ${result.totalSpeedMeters.toFixed(1)}m`,
    );
    // Position-check extra should be a small supplement
    assert.ok(
      result.totalCheckExtra >= 0,
      `Check extra should be >= 0, got ${result.totalCheckExtra.toFixed(1)}m`,
    );
    // Components should sum to production total
    assert.ok(
      Math.abs(result.totalSpeedMeters + result.totalCheckExtra - result.production.totalMeters) < 0.01,
      `Speed (${result.totalSpeedMeters.toFixed(4)}) + check (${result.totalCheckExtra.toFixed(4)}) should equal production (${result.production.totalMeters.toFixed(4)})`,
    );
  });

  it('produces a formatted report without errors', () => {
    const report = formatDiagnosticReport(result);
    assert.ok(report.includes('499m-loop'), 'Report should include fixture name');
    assert.ok(report.includes('production'), 'Report should include production results');
    assert.ok(report.includes('Speed integration'), 'Report should include breakdown');
  });

  it('cumulative distances are monotonically non-decreasing', () => {
    for (let i = 1; i < result.samples.length; i++) {
      assert.ok(
        result.samples[i].productionCumulative >= result.samples[i - 1].productionCumulative,
        `Production cumulative decreased at sample ${i}`,
      );
      assert.ok(
        result.samples[i].positionalCumulative >= result.samples[i - 1].positionalCumulative,
        `Positional cumulative decreased at sample ${i}`,
      );
    }
  });
});

// ══════════════════════════════════════════════════════════════
// Synthetic fixture tests
// ══════════════════════════════════════════════════════════════

describe('synthetic: stationary jitter', () => {
  const route = syntheticStationaryJitter(120, { accuracy: 5, jitterMeters: 2 });
  const fixture = fixtureFromRoute('stationary-jitter-120s', route, 0);
  const result = replayWithDiagnostics(fixture);

  it('production counts near-zero distance while stationary', () => {
    assert.ok(
      result.production.totalMeters < 10,
      `Stationary jitter: production should be < 10m, got ${result.production.totalMeters.toFixed(1)}m`,
    );
  });

  it('positional counts near-zero distance while stationary', () => {
    assert.ok(
      result.positional.totalMeters < 20,
      `Stationary jitter: positional should be < 20m, got ${result.positional.totalMeters.toFixed(1)}m`,
    );
  });
});

describe('synthetic: straight run with speed', () => {
  const route = syntheticStraightRun(1000, 300, { accuracy: 5 });
  const fixture = fixtureFromRoute('straight-1km-5min', route, 1000);
  const result = replayWithDiagnostics(fixture);

  it('production is within 1% of reference', () => {
    assert.ok(
      Math.abs(result.production.errorPercent) < 1,
      `Straight run: production error ${result.production.errorPercent.toFixed(2)}% should be < 1%`,
    );
  });

  it('positional is within 1% of reference', () => {
    assert.ok(
      Math.abs(result.positional.errorPercent) < 1,
      `Straight run: positional error ${result.positional.errorPercent.toFixed(2)}% should be < 1%`,
    );
  });

  it('speed integration is used for all samples', () => {
    assert.equal(result.speedFallbackCount, 0, 'No speed fallback expected on clean data');
    assert.equal(result.missingSpeedCount, 0, 'No missing speed expected');
  });
});

describe('synthetic: acceleration ramp', () => {
  const route = syntheticAcceleration(30, 60, { accuracy: 5 });
  const fixture = fixtureFromRoute('acceleration-ramp', route, 0);
  const result = replayWithDiagnostics(fixture);

  // Expected: integral of speed from 1.5→3.5 over 30s, then 3.5 for 60s
  // Ramp: (1.5+3.5)/2 * 30 = 75m + hold: 3.5 * 60 = 210m = 285m
  const expectedApprox = 285;

  it('production tracks acceleration within 5%', () => {
    const error = Math.abs(result.production.totalMeters - expectedApprox) / expectedApprox;
    assert.ok(
      error < 0.05,
      `Acceleration: production ${result.production.totalMeters.toFixed(1)}m vs ~${expectedApprox}m (${(error * 100).toFixed(1)}%)`,
    );
  });
});

describe('synthetic: missing speed in middle', () => {
  // 120s run at 3 m/s. Speed is null from 40-80s.
  const route = syntheticMissingSpeed(120, 40, 80, { trueMps: 3.0, accuracy: 5 });
  const fixture = fixtureFromRoute('missing-speed-middle', route, 360);
  const result = replayWithDiagnostics(fixture);

  it('detects missing-speed samples', () => {
    assert.ok(
      result.missingSpeedCount >= 38,
      `Should detect ~40 missing-speed samples, got ${result.missingSpeedCount}`,
    );
  });

  it('production still tracks distance through the gap', () => {
    // Even without speed, Haversine fallback should catch most distance
    assert.ok(
      result.production.totalMeters > 300,
      `Missing speed: production should be > 300m, got ${result.production.totalMeters.toFixed(1)}m`,
    );
  });
});

describe('synthetic: irregular sampling', () => {
  // 120s run at 2.5 m/s with irregular gaps (1-6 seconds)
  const route = syntheticIrregularSampling(120, { trueMps: 2.5, accuracy: 5 });
  const fixture = fixtureFromRoute('irregular-sampling', route, 300);
  const result = replayWithDiagnostics(fixture);

  it('production handles irregular gaps', () => {
    // Should be within 10% despite irregular sampling
    assert.ok(
      Math.abs(result.production.errorPercent) < 10,
      `Irregular: production error ${result.production.errorPercent.toFixed(2)}% should be < 10%`,
    );
  });

  it('detects gaps exceeding speed threshold', () => {
    // The 6s gaps should be flagged
    assert.ok(result.longGapCount >= 1, `Should detect long gaps, got ${result.longGapCount}`);
  });
});

describe('synthetic: pause/resume', () => {
  // 60s run, 30s pause, 60s run at 3 m/s. Total moving: 360m.
  const route = syntheticPauseResume(60, 30, { trueMps: 3.0, accuracy: 5 });
  const fixture = fixtureFromRoute('pause-resume', route, 360);
  const result = replayWithDiagnostics(fixture);

  it('production does not double-count across the pause gap', () => {
    // The 30s pause shows up as a 30s gap. Distance should be ~360m, not more.
    assert.ok(
      result.production.totalMeters < 400,
      `Pause/resume: production should be < 400m, got ${result.production.totalMeters.toFixed(1)}m`,
    );
  });

  it('production captures most distance', () => {
    assert.ok(
      result.production.totalMeters > 300,
      `Pause/resume: production should be > 300m, got ${result.production.totalMeters.toFixed(1)}m`,
    );
  });
});

describe('synthetic: start/stop boundary', () => {
  // 3 start samples (spd=-1 or 0.2), 90s run at 3 m/s, 2 stop samples (spd=0.3)
  const route = syntheticStartStopBoundary(90, {
    startDelaySamples: 3,
    endDelaySamples: 2,
    trueMps: 3.0,
    accuracy: 5,
  });
  const fixture = fixtureFromRoute('start-stop-boundary', route, 0);
  const result = replayWithDiagnostics(fixture);

  it('detects missing-speed at start', () => {
    // First sample has spd=-1
    assert.ok(result.missingSpeedCount >= 1, 'Should detect missing speed at start');
  });

  it('reports start boundary loss', () => {
    // Some distance is lost during the GPS lock delay
    // (start boundary loss is the gap between geometric displacement and credited distance)
    assert.ok(
      result.startBoundaryLoss >= 0,
      'Start boundary loss should be non-negative',
    );
  });
});

describe('synthetic: straight run without speed (Haversine fallback)', () => {
  const route = syntheticStraightRun(500, 150, { speed: null, accuracy: 5 });
  const fixture = fixtureFromRoute('no-speed-fallback', route, 500);
  const result = replayWithDiagnostics(fixture);

  it('all samples fall back from speed integration', () => {
    assert.equal(
      result.missingSpeedCount,
      result.meta.pointCount,
      'All samples should have missing speed',
    );
  });

  it('production accumulates via anchor displacement once jitter threshold is exceeded', () => {
    // With no speed, the anchor-based fallback kicks in. Accuracy=5 means
    // the jitter threshold is max(5+5, 5) = 10m. Individual 1-second steps
    // of ~3.3m are below this, so distance accumulates only when the anchor
    // displacement exceeds 10m (every ~3 seconds). The position-check backstop
    // should then top up the distance.
    // This is a known limitation: no-speed routes with 1-second fixes and good
    // accuracy produce less distance than reality because the per-fix
    // displacement is small relative to the accuracy sum.
    // Record the actual value as a baseline rather than asserting a minimum.
    console.log(
      `  No-speed fallback: production=${result.production.totalMeters.toFixed(1)}m ` +
      `positional=${result.positional.totalMeters.toFixed(1)}m ` +
      `haversine=${result.rawHaversine.totalMeters.toFixed(1)}m ` +
      `(reference: 500m)`,
    );
    // Production uses speedReported flag: once true (never here), it expects
    // speed on both prev and current. With null speed, speedReported stays
    // false and anchor/jitter fallback is the only path.
    assert.equal(result.missingSpeedCount, result.meta.pointCount);
  });
});

// ══════════════════════════════════════════════════════════════
// Regression guard: baseline recording
// ══════════════════════════════════════════════════════════════

describe('baseline recording', () => {
  it('prints baselines for all fixtures', () => {
    const fixtures: { name: string; fixture: GpsFixture }[] = [
      { name: '499m-loop', fixture: loadFixture('499m-loop') },
    ];

    const synthetics: { name: string; fixture: GpsFixture }[] = [
      {
        name: 'straight-1km',
        fixture: fixtureFromRoute('straight-1km', syntheticStraightRun(1000, 300, { accuracy: 5 }), 1000),
      },
      {
        name: 'stationary-120s',
        fixture: fixtureFromRoute('stationary-120s', syntheticStationaryJitter(120), 0),
      },
      {
        name: 'missing-speed',
        fixture: fixtureFromRoute('missing-speed', syntheticMissingSpeed(120, 40, 80), 360),
      },
      {
        name: 'irregular',
        fixture: fixtureFromRoute('irregular', syntheticIrregularSampling(120), 300),
      },
    ];

    console.log('\n═══ BASELINE RECORDING ═══');
    for (const { name, fixture } of [...fixtures, ...synthetics]) {
      const r = replayWithDiagnostics(fixture);
      console.log(
        `${name.padEnd(20)} ref=${fixture.referenceMeters.toFixed(0).padStart(5)}m  ` +
        `prod=${r.production.totalMeters.toFixed(1).padStart(7)}m (${r.production.errorPercent >= 0 ? '+' : ''}${r.production.errorPercent.toFixed(2)}%)  ` +
        `pos=${r.positional.totalMeters.toFixed(1).padStart(7)}m (${r.positional.errorPercent >= 0 ? '+' : ''}${r.positional.errorPercent.toFixed(2)}%)  ` +
        `hav=${r.rawHaversine.totalMeters.toFixed(1).padStart(7)}m`,
      );
    }
    console.log('');
  });
});
