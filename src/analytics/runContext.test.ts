import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gpsQuality, gpsInitialQuality, gpsGapCount5s } from './runContext';
import type { GpsSample } from '../pace/paceTypes';

function sample(ts: number, accuracy: number, speed: number | null = 2): GpsSample {
  return {
    latitude: 0,
    longitude: 0,
    altitude: 0,
    accuracy,
    speed,
    timestamp: ts,
  };
}

describe('gpsQuality', () => {
  it('returns null accuracy fields for empty track', () => {
    const result = gpsQuality([]);
    assert.equal(result.gps_sample_count, 0);
    assert.equal(result.gps_accuracy_median_m, null);
  });

  it('computes median and p90 accuracy', () => {
    const track = [sample(0, 5), sample(1000, 10), sample(2000, 15), sample(3000, 50)];
    const result = gpsQuality(track);
    assert.equal(result.gps_sample_count, 4);
    assert.ok(result.gps_accuracy_median_m! <= 15);
    assert.ok(result.gps_accuracy_p90_m! >= 15);
  });
});

describe('gpsInitialQuality', () => {
  it('returns null for empty track', () => {
    assert.equal(gpsInitialQuality([]), null);
  });

  it('computes initial accuracy from first sample', () => {
    const track = [sample(1000, 25, 1.5), sample(2000, 10, 2)];
    const result = gpsInitialQuality(track)!;
    assert.equal(result.gps_initial_accuracy_m, 25);
  });

  it('gps_first_fix_ms is zero when no workoutStartedAt is provided', () => {
    const track = [sample(1000, 10, 2), sample(2000, 8, 3)];
    const result = gpsInitialQuality(track)!;
    assert.equal(result.gps_first_fix_ms, 0); // first sample - first sample
  });

  it('gps_first_fix_ms measures from workoutStartedAt to first sample', () => {
    const track = [sample(5000, 10, 2), sample(6000, 8, 3)];
    const result = gpsInitialQuality(track, 3000)!;
    assert.equal(result.gps_first_fix_ms, 2000); // 5000 - 3000
  });

  it('gps_first_valid_speed_ms measures from workoutStartedAt', () => {
    const track = [
      sample(5000, 30, null),    // no speed
      sample(6000, 20, -1),      // invalid speed
      sample(7000, 15, 0),       // valid: speed >= 0
    ];
    const result = gpsInitialQuality(track, 3000)!;
    assert.equal(result.gps_first_valid_speed_ms, 4000); // 7000 - 3000
  });

  it('gps_first_valid_speed_ms is zero when first sample has valid speed', () => {
    const track = [sample(5000, 10, 2), sample(6000, 8, 3)];
    const result = gpsInitialQuality(track, 5000)!;
    assert.equal(result.gps_first_valid_speed_ms, 0);
  });

  it('gps_first_valid_speed_ms is null when no samples have valid speed', () => {
    const track = [sample(1000, 10, null), sample(2000, 8, -1)];
    const result = gpsInitialQuality(track)!;
    assert.equal(result.gps_first_valid_speed_ms, null);
  });

  it('gps_first_valid_speed_ms searches the entire track, not just initial window', () => {
    // First valid speed is at 15s — outside the 10s initial window —
    // but gps_first_valid_speed_ms still finds it because it searches
    // the full track (the metric is about total acquisition latency).
    const track = [
      sample(1000, 50, null),
      sample(5000, 30, null),
      sample(16000, 10, 2),
    ];
    const result = gpsInitialQuality(track, 1000)!;
    assert.equal(result.gps_first_valid_speed_ms, 15000); // 16000 - 1000
  });

  it('counts invalid speed samples in initial window', () => {
    const track = [
      sample(1000, 10, null),
      sample(2000, 10, -1),
      sample(3000, 10, 2),
      sample(4000, 10, null),
    ];
    const result = gpsInitialQuality(track)!;
    assert.equal(result.gps_initial_invalid_speed_count, 3);
  });

  it('counts gaps exceeding 5 seconds in initial window', () => {
    const track = [
      sample(1000, 10, 2),
      sample(3000, 10, 2),    // 2s gap — not counted
      sample(9000, 10, 2),    // 6s gap — counted
      sample(10000, 10, 2),   // 1s gap — not counted
    ];
    const result = gpsInitialQuality(track)!;
    assert.equal(result.gps_initial_gap_count, 1);
  });

  it('only considers samples within the first 10 seconds for initial metrics', () => {
    const track = [
      sample(1000, 50, null),     // t=0 (start)
      sample(5000, 20, 2),        // t=4s — in window
      sample(11000, 10, 3),       // t=10s — in window (<=10s)
      sample(12000, 5, 4),        // t=11s — outside window
    ];
    const result = gpsInitialQuality(track)!;
    assert.equal(result.gps_initial_sample_count, 3);
    assert.equal(result.gps_initial_accuracy_m, 50); // first sample
  });

  it('uses workoutStartedAt as the initial window reference', () => {
    // Workout starts at 1000, first fix at 3000 (2s acquisition latency).
    // Initial window is 1000..11000.
    const track = [
      sample(3000, 40, null),     // 2s after workout start
      sample(8000, 15, 2),        // 7s after workout start — in window
      sample(12000, 10, 3),       // 11s after workout start — outside window
    ];
    const result = gpsInitialQuality(track, 1000)!;
    assert.equal(result.gps_first_fix_ms, 2000);
    assert.equal(result.gps_initial_sample_count, 2); // only the first two
  });
});

describe('gpsGapCount5s', () => {
  it('returns zero for empty track', () => {
    assert.equal(gpsGapCount5s([]), 0);
  });

  it('returns zero when all gaps are under 5 seconds', () => {
    const track = [
      sample(1000, 10, 2),
      sample(3000, 10, 2),  // 2s gap
      sample(5000, 10, 2),  // 2s gap
    ];
    assert.equal(gpsGapCount5s(track), 0);
  });

  it('counts gaps exceeding 5 seconds across the entire track', () => {
    const track = [
      sample(1000, 10, 2),
      sample(3000, 10, 2),    // 2s gap — not counted
      sample(9000, 10, 2),    // 6s gap — counted
      sample(10000, 10, 2),   // 1s gap — not counted
      sample(20000, 10, 2),   // 10s gap — counted
      sample(21000, 10, 2),   // 1s gap — not counted
    ];
    assert.equal(gpsGapCount5s(track), 2);
  });

  it('does not count a gap of exactly 5 seconds', () => {
    const track = [
      sample(1000, 10, 2),
      sample(6000, 10, 2),  // exactly 5s — not counted (> 5s required)
    ];
    assert.equal(gpsGapCount5s(track), 0);
  });
});
