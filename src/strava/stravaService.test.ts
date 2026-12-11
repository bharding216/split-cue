/**
 * TCX serialization and upload regression tests.
 *
 * Validates that the TCX builder produces correct XML with cumulative
 * distance, GPS coordinates, heart rate, and timestamps. Also verifies
 * that the replay through the production odometer produces monotonic
 * distance that matches the workout summary.
 *
 * Run: node --import tsx --test "src/strava/stravaService.test.ts"
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildTcx, buildTcxFromHeartRate } from './tcxBuilder';
import {
  replayWithDiagnostics,
  type GpsFixture,
  syntheticStraightRun,
  syntheticPauseResume,
  syntheticStationaryJitter,
} from '../pace/replayDiagnostics';
import type { RoutePoint } from '../workout/workoutTypes';
import type { HrSample } from '../heartRate/hrTypes';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): GpsFixture {
  const path = resolve(__dirname, '..', 'pace', '__fixtures__', `${name}.json`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Minimal XML tag content extractor for testing (not a full parser). */
function xmlTag(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g');
  const matches: string[] = [];
  let m;
  while ((m = re.exec(xml)) !== null) matches.push(m[1]);
  return matches;
}

/** Extract all DistanceMeters values from Trackpoint elements. */
function trackpointDistances(xml: string): number[] {
  const tps = xml.split('<Trackpoint>').slice(1);
  return tps.map((tp) => {
    const m = tp.match(/<DistanceMeters>([^<]+)<\/DistanceMeters>/);
    return m ? parseFloat(m[1]) : NaN;
  });
}

/** Extract all HeartRateBpm values from Trackpoint elements. */
function trackpointHeartRates(xml: string): number[] {
  const tps = xml.split('<Trackpoint>').slice(1);
  return tps
    .map((tp) => {
      const m = tp.match(/<HeartRateBpm><Value>(\d+)<\/Value><\/HeartRateBpm>/);
      return m ? parseInt(m[1], 10) : -1;
    })
    .filter((v) => v > 0);
}

// ══════════════════════════════════════════════════════════════
// Route-based TCX tests
// ══════════════════════════════════════════════════════════════

describe('buildTcx — route-based', () => {
  const route: RoutePoint[] = [
    { lat: 29.484, lng: -98.474, alt: 227, ts: 1700000000000, dist: 0 },
    { lat: 29.485, lng: -98.474, alt: 228, ts: 1700000005000, dist: 11.1 },
    { lat: 29.486, lng: -98.474, alt: 229, ts: 1700000010000, dist: 22.2 },
    { lat: 29.487, lng: -98.474, alt: 230, ts: 1700000015000, dist: 55.5 },
  ];

  const tcx = buildTcx(route, 'Test Run', 1700000000000, 15000, 55.5);

  it('produces valid XML structure', () => {
    assert.ok(tcx.startsWith('<?xml version="1.0"'));
    assert.ok(tcx.includes('<TrainingCenterDatabase'));
    assert.ok(tcx.includes('<Activity Sport="Running">'));
    assert.ok(tcx.includes('</TrainingCenterDatabase>'));
  });

  it('includes lap-level total distance', () => {
    const lapDist = xmlTag(tcx, 'DistanceMeters')[0];
    assert.equal(lapDist, '55.5');
  });

  it('includes per-trackpoint cumulative distance', () => {
    const dists = trackpointDistances(tcx);
    assert.equal(dists.length, 4);
    assert.equal(dists[0], 0);
    assert.equal(dists[1], 11.1);
    assert.equal(dists[2], 22.2);
    assert.equal(dists[3], 55.5);
  });

  it('cumulative distances are monotonically non-decreasing', () => {
    const dists = trackpointDistances(tcx);
    for (let i = 1; i < dists.length; i++) {
      assert.ok(
        dists[i] >= dists[i - 1],
        `Distance decreased at trackpoint ${i}: ${dists[i]} < ${dists[i - 1]}`,
      );
    }
  });

  it('last trackpoint distance matches lap total', () => {
    const dists = trackpointDistances(tcx);
    const lapDist = parseFloat(xmlTag(tcx, 'DistanceMeters')[0]);
    assert.equal(dists[dists.length - 1], lapDist);
  });

  it('includes GPS coordinates', () => {
    assert.ok(tcx.includes('<LatitudeDegrees>29.484</LatitudeDegrees>'));
    assert.ok(tcx.includes('<LongitudeDegrees>-98.474</LongitudeDegrees>'));
  });

  it('includes altitude', () => {
    assert.ok(tcx.includes('<AltitudeMeters>227.0</AltitudeMeters>'));
  });

  it('includes timestamps on each trackpoint', () => {
    const times = xmlTag(tcx, 'Time');
    assert.ok(times.length >= 4);
  });

  it('uses totalDistanceMeters for lap when provided', () => {
    const tcxCustomDist = buildTcx(route, 'Test', 1700000000000, 15000, 100.0);
    const lapDist = xmlTag(tcxCustomDist, 'DistanceMeters')[0];
    assert.equal(lapDist, '100.0');
  });

  it('falls back to last route dist when totalDistanceMeters is undefined', () => {
    const tcxNoDist = buildTcx(route, 'Test', 1700000000000, 15000, undefined);
    const lapDist = parseFloat(xmlTag(tcxNoDist, 'DistanceMeters')[0]);
    assert.equal(lapDist, 55.5);
  });

  it('includes heart rate when provided', () => {
    const hr: HrSample[] = [
      { t: 0, ts: 1700000000000, bpm: 120 },
      { t: 5000, ts: 1700000005000, bpm: 130 },
      { t: 10000, ts: 1700000010000, bpm: 140 },
      { t: 15000, ts: 1700000015000, bpm: 150 },
    ];
    const tcxHr = buildTcx(route, 'Test HR', 1700000000000, 15000, 55.5, hr);
    const bpms = trackpointHeartRates(tcxHr);
    assert.equal(bpms.length, 4);
    assert.deepEqual(bpms, [120, 130, 140, 150]);
  });

  it('omits heart rate when no samples match', () => {
    const hr: HrSample[] = [
      { t: 0, ts: 1700000100000, bpm: 120 },
    ];
    const tcxNoMatch = buildTcx(route, 'Test', 1700000000000, 15000, 55.5, hr);
    const bpms = trackpointHeartRates(tcxNoMatch);
    assert.equal(bpms.length, 0);
  });

  it('escapes XML special characters in name', () => {
    const tcxEsc = buildTcx(route, 'Run & <"Walk">', 1700000000000, 15000);
    assert.ok(!tcxEsc.includes('Run & <'));
    assert.ok(tcxEsc.includes('SplitCue'));
  });
});

// ══════════════════════════════════════════════════════════════
// Indoor (HR-only) TCX tests
// ══════════════════════════════════════════════════════════════

describe('buildTcxFromHeartRate — indoor', () => {
  const hr: HrSample[] = [
    { t: 0, ts: 1700000000000, bpm: 100 },
    { t: 1000, ts: 1700000001000, bpm: 110 },
    { t: 2000, ts: 1700000002000, bpm: 120 },
  ];

  const tcx = buildTcxFromHeartRate(hr, 'Bike Trainer', 1700000000000, 2000, 500);

  it('produces valid TCX structure', () => {
    assert.ok(tcx.includes('<TrainingCenterDatabase'));
    assert.ok(tcx.includes('<Activity Sport="Running">'));
  });

  it('includes lap distance', () => {
    const lapDist = xmlTag(tcx, 'DistanceMeters')[0];
    assert.equal(lapDist, '500');
  });

  it('includes HR on each trackpoint', () => {
    const bpms = trackpointHeartRates(tcx);
    assert.deepEqual(bpms, [100, 110, 120]);
  });

  it('does NOT include Position elements', () => {
    assert.ok(!tcx.includes('<Position>'));
    assert.ok(!tcx.includes('<LatitudeDegrees>'));
  });

  it('does NOT include per-trackpoint DistanceMeters', () => {
    const tpDists = trackpointDistances(tcx);
    assert.ok(tpDists.every((d) => isNaN(d)), 'Indoor trackpoints should not have DistanceMeters');
  });
});

// ══════════════════════════════════════════════════════════════
// Replay-based integration tests
// ══════════════════════════════════════════════════════════════

describe('TCX from replay — 499m fixture', () => {
  const fixture = loadFixture('499m-loop');
  const result = replayWithDiagnostics(fixture);

  // Reconstruct route with production cumulative distances
  const routeWithDist: RoutePoint[] = fixture.route.map((pt, i) => ({
    ...pt,
    dist: result.samples[i].productionCumulative,
  }));

  const startTime = fixture.route[0].ts;
  const durationMs = fixture.route[fixture.route.length - 1].ts - startTime;
  const totalDist = result.production.totalMeters;
  const tcx = buildTcx(routeWithDist, '499m Test Loop', startTime, durationMs, totalDist);

  it('lap distance matches production odometer total', () => {
    const lapDist = parseFloat(xmlTag(tcx, 'DistanceMeters')[0]);
    assert.ok(
      Math.abs(lapDist - totalDist) < 0.1,
      `Lap distance ${lapDist} should match production total ${totalDist.toFixed(1)}`,
    );
  });

  it('trackpoint distances are monotonically non-decreasing', () => {
    const dists = trackpointDistances(tcx);
    for (let i = 1; i < dists.length; i++) {
      assert.ok(
        dists[i] >= dists[i - 1],
        `Distance decreased at trackpoint ${i}: ${dists[i]} < ${dists[i - 1]}`,
      );
    }
  });

  it('last trackpoint distance equals lap distance', () => {
    const dists = trackpointDistances(tcx);
    const lapDist = parseFloat(xmlTag(tcx, 'DistanceMeters')[0]);
    assert.ok(
      Math.abs(dists[dists.length - 1] - lapDist) < 0.1,
      `Last trackpoint dist ${dists[dists.length - 1]} should match lap ${lapDist}`,
    );
  });

  it('first trackpoint distance is 0', () => {
    const dists = trackpointDistances(tcx);
    assert.equal(dists[0], 0);
  });

  it('includes all route points as trackpoints', () => {
    const dists = trackpointDistances(tcx);
    assert.equal(dists.length, fixture.route.length);
  });

  it('production distance matches stored baseline (~488.4m)', () => {
    assert.ok(
      Math.abs(totalDist - 488.4) < 0.5,
      `Production total should be ~488.4m, got ${totalDist.toFixed(1)}m`,
    );
  });
});

describe('TCX from replay — synthetic pause/resume', () => {
  const route = syntheticPauseResume(60, 30, { trueMps: 3.0, accuracy: 5 });
  const fixture: GpsFixture = {
    name: 'pause-resume',
    referenceMeters: 360,
    referenceVerified: true,
    route,
  };
  const result = replayWithDiagnostics(fixture);

  const routeWithDist: RoutePoint[] = route.map((pt, i) => ({
    ...pt,
    dist: result.samples[i].productionCumulative,
  }));

  const startTime = route[0].ts;
  const durationMs = route[route.length - 1].ts - startTime;
  const tcx = buildTcx(routeWithDist, 'Pause Resume', startTime, durationMs, result.production.totalMeters);

  it('cumulative distances are monotonically non-decreasing across pause', () => {
    const dists = trackpointDistances(tcx);
    for (let i = 1; i < dists.length; i++) {
      assert.ok(
        dists[i] >= dists[i - 1],
        `Distance decreased at trackpoint ${i}: ${dists[i]} < ${dists[i - 1]}`,
      );
    }
  });

  it('distance does not double-count across pause gap', () => {
    const dists = trackpointDistances(tcx);
    const finalDist = dists[dists.length - 1];
    assert.ok(
      finalDist < 400,
      `Final distance ${finalDist.toFixed(1)} should be < 400m (no double-counting)`,
    );
  });
});

describe('TCX from replay — stationary GPS jitter', () => {
  const route = syntheticStationaryJitter(60, { accuracy: 5, jitterMeters: 2 });
  const fixture: GpsFixture = {
    name: 'stationary',
    referenceMeters: 0,
    referenceVerified: true,
    route,
  };
  const result = replayWithDiagnostics(fixture);

  const routeWithDist: RoutePoint[] = route.map((pt, i) => ({
    ...pt,
    dist: result.samples[i].productionCumulative,
  }));

  const startTime = route[0].ts;
  const durationMs = route[route.length - 1].ts - startTime;
  const tcx = buildTcx(routeWithDist, 'Stationary', startTime, durationMs, result.production.totalMeters);

  it('cumulative distance stays near zero while stationary', () => {
    const dists = trackpointDistances(tcx);
    const maxDist = Math.max(...dists);
    assert.ok(
      maxDist < 10,
      `Stationary max distance ${maxDist.toFixed(1)} should be < 10m`,
    );
  });
});

// ══════════════════════════════════════════════════════════════
// 499m fixture TCX export (for manual Strava validation)
// ══════════════════════════════════════════════════════════════

describe('499m fixture TCX export', () => {
  it('generates valid 499m-loop.tcx for Strava upload', () => {
    const fixture = loadFixture('499m-loop');
    const result = replayWithDiagnostics(fixture);

    const routeWithDist: RoutePoint[] = fixture.route.map((pt, i) => ({
      ...pt,
      dist: result.samples[i].productionCumulative,
    }));

    const startTime = fixture.route[0].ts;
    const durationMs = fixture.route[fixture.route.length - 1].ts - startTime;
    const tcx = buildTcx(
      routeWithDist,
      '499m Test Loop',
      startTime,
      durationMs,
      result.production.totalMeters,
    );

    // Validate in memory — no tracked fixture files are modified.
    assert.ok(tcx.includes('<TrainingCenterDatabase'));
    assert.ok(tcx.includes('488.')); // ~488.4m

    // Write to a temp directory so CI never dirties tracked files.
    // For local manual uploads, copy from the printed path.
    const outDir = join(tmpdir(), 'pace-cue-tcx');
    mkdirSync(outDir, { recursive: true });
    const outPath = join(outDir, '499m-loop.tcx');
    writeFileSync(outPath, tcx, 'utf8');

    console.log(`\n  TCX exported to: ${outPath}`);
    console.log(`  Production distance: ${result.production.totalMeters.toFixed(1)}m`);
    console.log(`  Trackpoints: ${fixture.route.length}`);
    console.log(`  Upload this file to Strava to verify distance is preserved.\n`);
  });
});

// ══════════════════════════════════════════════════════════════
// Edge function backward compatibility
// ══════════════════════════════════════════════════════════════
//
// The strava-push edge function must accept TCX (new app), GPX (legacy app),
// and manual (no file) requests. These tests read the actual edge function
// source to verify the branching structure, and also test the request shapes
// the mobile app sends for each path.

describe('strava-push backward compatibility', () => {
  // Read the actual edge function source once, so tests verify real code,
  // not a duplicated copy of the routing logic.
  const edgeFnSource = readFileSync(
    resolve(__dirname, '..', '..', 'supabase', 'functions', 'strava-push', 'index.ts'),
    'utf8',
  );

  it('edge function accepts gpx in PushRequest interface', () => {
    assert.ok(
      edgeFnSource.includes('gpx?: string'),
      'PushRequest must include optional gpx field',
    );
  });

  it('edge function destructures gpx from request body', () => {
    assert.ok(
      edgeFnSource.includes('tcx, gpx'),
      'Handler must destructure gpx alongside tcx from the request body',
    );
  });

  it('edge function routes TCX before GPX before manual', () => {
    // The routing must be: if (tcx) → else if (gpx) → else { createManualActivity }
    const tcxIdx = edgeFnSource.indexOf('if (tcx)');
    const gpxIdx = edgeFnSource.indexOf('else if (gpx)');
    // The manual fallback is in the else branch after the GPX branch.
    // Skip the function *definition* of createManualActivity and find
    // the routing-level call that follows after `else if (gpx)`.
    const manualCallIdx = edgeFnSource.indexOf('createManualActivity(', gpxIdx);
    assert.ok(tcxIdx > 0, 'Must have TCX routing branch');
    assert.ok(gpxIdx > 0, 'Must have GPX routing branch');
    assert.ok(manualCallIdx > 0, 'Must have manual activity fallback after GPX branch');
    assert.ok(tcxIdx < gpxIdx, 'TCX must be checked before GPX');
    assert.ok(gpxIdx < manualCallIdx, 'GPX must be checked before manual');
  });

  it('edge function GPX branch calls uploadActivityFile, not createManualActivity', () => {
    // Extract the else-if (gpx) block to verify it calls uploadActivityFile
    const gpxBranchStart = edgeFnSource.indexOf('else if (gpx)');
    const gpxBranchEnd = edgeFnSource.indexOf('} else {', gpxBranchStart);
    const gpxBranch = edgeFnSource.slice(gpxBranchStart, gpxBranchEnd);
    assert.ok(
      gpxBranch.includes('uploadActivityFile'),
      'GPX branch must call uploadActivityFile, not createManualActivity',
    );
    assert.ok(
      gpxBranch.includes('"gpx"'),
      'GPX branch must pass "gpx" as the data type',
    );
  });

  it('upload errors throw and cannot fall through to manual activity', () => {
    // uploadActivityFile throws on failure — verify it has throw statements
    const uploadFnStart = edgeFnSource.indexOf('async function uploadActivityFile');
    const uploadFnEnd = edgeFnSource.indexOf('async function createManualActivity');
    const uploadFn = edgeFnSource.slice(uploadFnStart, uploadFnEnd);
    assert.ok(
      uploadFn.includes('throw new Error'),
      'uploadActivityFile must throw on failure (errors must not silently fall to manual)',
    );
  });

  // Client-side request shape tests: verify what the mobile app sends
  it('new app sends tcx field (no gpx)', () => {
    // Verify stravaService sends tcx, not gpx
    const clientSource = readFileSync(
      resolve(__dirname, 'stravaService.ts'),
      'utf8',
    );
    // The uploadWorkout function sends tcx to the edge function
    assert.ok(clientSource.includes('tcx,'), 'Client must send tcx field');
    // The new app should NOT send gpx
    assert.ok(
      !clientSource.includes("gpx:") && !clientSource.includes("gpx,"),
      'New app must not send gpx field — only legacy app versions do',
    );
  });
});
