import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { RoutePoint } from '../workout/workoutTypes';
import { replayRoute, formatComparison } from './odometerReplay';

/** A straight 5 km run at ~5:00/km pace, 1-second fixes, good accuracy. */
function syntheticRoute(distMeters: number, durationSec: number, accuracy = 5): RoutePoint[] {
  const metersPerDeg = 111_320;
  const stepDeg = distMeters / durationSec / metersPerDeg;
  const route: RoutePoint[] = [];
  let cumDist = 0;
  const baseTs = 1_700_000_000_000;
  for (let i = 0; i <= durationSec; i++) {
    const lat = i * stepDeg;
    if (i > 0) {
      const prevLat = (i - 1) * stepDeg;
      cumDist += (lat - prevLat) * metersPerDeg;
    }
    route.push({
      lat,
      lng: 0,
      alt: 100,
      ts: baseTs + i * 1000,
      dist: cumDist,
    });
  }
  return route;
}

describe('odometerReplay', () => {
  it('all algorithms agree on a clean synthetic route', () => {
    const route = syntheticRoute(5000, 1500);
    const c = replayRoute(route);

    const ref = c.rawHaversine.totalMeters;
    assert.ok(ref > 4900 && ref < 5100, `Haversine should be ~5000m, got ${ref.toFixed(0)}m`);

    const prodDiff = Math.abs(c.production.totalMeters - ref) / ref;
    assert.ok(prodDiff < 0.02, `Production should be within 2% of Haversine, diff: ${(prodDiff * 100).toFixed(1)}%`);

    const posDiff = Math.abs(c.positional.totalMeters - ref) / ref;
    assert.ok(posDiff < 0.02, `Positional should be within 2% of Haversine, diff: ${(posDiff * 100).toFixed(1)}%`);
  });

  it('reports correct metadata', () => {
    const route = syntheticRoute(3000, 900);
    const c = replayRoute(route);

    assert.equal(c.meta.pointCount, 901);
    assert.ok(c.meta.storedOdometerMeters > 2900);
    assert.ok(c.meta.durationMs > 899000);
    assert.equal(c.meta.hasSpeed, false);
    assert.equal(c.meta.hasAccuracy, false);
  });

  it('positional odometer handles route with speed/accuracy fields', () => {
    const route = syntheticRoute(2000, 600).map((p) => ({
      ...p,
      spd: 3.3,
      acc: 5,
    }));
    const c = replayRoute(route);

    assert.equal(c.meta.hasSpeed, true);
    assert.equal(c.meta.hasAccuracy, true);

    const ref = c.rawHaversine.totalMeters;
    const posDiff = Math.abs(c.positional.totalMeters - ref) / ref;
    assert.ok(posDiff < 0.02, `Positional should be within 2%, diff: ${(posDiff * 100).toFixed(1)}%`);
  });

  it('formatComparison produces readable output', () => {
    const route = syntheticRoute(1000, 300);
    const c = replayRoute(route);
    const text = formatComparison(c);
    assert.ok(text.includes('Raw Haversine'), 'Should include Haversine line');
    assert.ok(text.includes('Production odo'), 'Should include production line');
    assert.ok(text.includes('Positional odo'), 'Should include positional line');
  });
});
