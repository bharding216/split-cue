import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GpsSample } from '../pace/paceTypes';
import {
  attributeIntervalDistances,
  distanceInEpochWindow,
  eligibleDistanceMeters,
  fallbackIntervalDistance,
} from './intervalDistanceAccounting';

function sample(ts: number, lat: number, lng: number, activityType?: GpsSample['activityType']): GpsSample {
  return {
    latitude: lat,
    longitude: lng,
    timestamp: ts,
    accuracy: 5,
    speed: 3,
    altitude: null,
    altitudeAccuracy: null,
    ...(activityType ? { activityType } : {}),
  };
}

/** ~111 m per 0.001 degree of latitude. */
function northbound(startTs: number, count: number, startLat = 40): GpsSample[] {
  return Array.from({ length: count }, (_, i) =>
    sample(startTs + i * 1000, startLat + i * 0.001, -74, 'running'),
  );
}

describe('interval distance accounting', () => {
  it('does not assign the same cumulative distance to consecutive expired intervals', () => {
    const run1 = northbound(0, 6);
    const strength: GpsSample[] = [];
    const run2 = northbound(12_000, 6, 40.01);
    const windows = [
      { startEpochMs: 0, endEpochMs: 5_000, supportsDistance: true },
      { startEpochMs: 5_000, endEpochMs: 11_000, supportsDistance: false },
      { startEpochMs: 11_000, endEpochMs: 17_000, supportsDistance: true },
    ];
    const distances = attributeIntervalDistances(windows, [run1, strength, run2]);
    assert.ok(distances[0] > 1);
    assert.equal(distances[1], 0);
    assert.ok(distances[2] > 1);
    assert.notEqual(distances[0], distances[0] + distances[2]);
    assert.ok(Math.abs(eligibleDistanceMeters(distances) - (distances[0] + distances[2])) < 0.001);
  });

  it('does not attribute rest movement to a surrounding run', () => {
    const run1 = northbound(0, 5);
    const rest = northbound(6_000, 4, 40.02).map((s) => ({ ...s, activityType: undefined }));
    const run2 = northbound(12_000, 5, 40.04);
    const distances = attributeIntervalDistances(
      [
        { startEpochMs: 0, endEpochMs: 5_000, supportsDistance: true },
        { startEpochMs: 5_000, endEpochMs: 11_000, supportsDistance: false },
        { startEpochMs: 11_000, endEpochMs: 17_000, supportsDistance: true },
      ],
      [run1, rest, run2],
    );
    assert.equal(distances[1], 0);
    assert.ok(distances[0] > 0);
    assert.ok(distances[2] > 0);
  });

  it('does not invent distance across GPS legs after a bike-to-run transition', () => {
    const run = northbound(20_000, 5, 41);
    const distances = attributeIntervalDistances(
      [
        { startEpochMs: 0, endEpochMs: 10_000, supportsDistance: false },
        { startEpochMs: 10_000, endEpochMs: 19_000, supportsDistance: false },
        { startEpochMs: 19_000, endEpochMs: 25_000, supportsDistance: true },
      ],
      [run],
    );
    assert.equal(distances[0], 0);
    assert.equal(distances[1], 0);
    assert.ok(distances[2] > 1);
  });

  it('keeps repeated hybrid intervals independent', () => {
    const legs = [
      northbound(0, 4, 40),
      northbound(8_000, 4, 40.02),
      northbound(16_000, 4, 40.04),
    ];
    const windows = [0, 1, 2].flatMap((round) => {
      const base = round * 8_000;
      return [
        { startEpochMs: base, endEpochMs: base + 4_000, supportsDistance: true },
        { startEpochMs: base + 4_000, endEpochMs: base + 8_000, supportsDistance: false },
      ];
    });
    const distances = attributeIntervalDistances(windows, legs);
    assert.deepEqual(
      distances.filter((_, i) => i % 2 === 1),
      [0, 0, 0],
    );
    for (const meters of distances.filter((_, i) => i % 2 === 0)) {
      assert.ok(meters > 1);
    }
  });

  it('does not add distance while a window has no samples after a pause', () => {
    const beforePause = northbound(0, 4);
    const afterPause = northbound(20_000, 4, 40.01);
    const meters = distanceInEpochWindow([beforePause, afterPause], 5_000, 19_000);
    assert.equal(meters, 0);
  });

  it('preserves ordinary running distance across consecutive running intervals', () => {
    const samples = northbound(0, 12);
    const distances = attributeIntervalDistances(
      [
        { startEpochMs: 0, endEpochMs: 5_000, supportsDistance: true },
        { startEpochMs: 5_000, endEpochMs: 11_000, supportsDistance: true },
      ],
      [samples],
    );
    const total = distanceInEpochWindow([samples], 0, 11_000);
    assert.ok(distances[0] > 0);
    assert.ok(distances[1] > 0);
    assert.ok(Math.abs(distances[0] + distances[1] - total) < 1);
  });

  it('uses a conservative fallback that never duplicates cumulative distance', () => {
    const first = fallbackIntervalDistance(500, 0, true);
    const second = fallbackIntervalDistance(500, first, true);
    const strength = fallbackIntervalDistance(500, first, false);
    assert.equal(first, 500);
    assert.equal(second, 0);
    assert.equal(strength, 0);
  });
});
