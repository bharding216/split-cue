/**
 * GPS quality summary attached to workout analytics events.
 */

import type { GpsSample } from '../pace/paceTypes';

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return Math.round(sorted[index] * 10) / 10;
}

export interface GpsSampleCounts {
  foreground: number;
  background: number;
}

/**
 * Accuracy stats for the kept GPS track. Samples worse than
 * MAX_ACCURACY_METERS are already dropped from the track, so a low
 * sample count is the signal for poor reception.
 *
 * When `sampleCounts` is supplied the foreground/background breakdown and
 * an expected-sample estimate are included so the admin dashboard can flag
 * runs with anomalously low sample ratios.
 */
export function gpsQuality(
  track: GpsSample[],
  elapsedMs?: number,
  sampleCounts?: GpsSampleCounts,
): Record<string, number | null> {
  if (track.length === 0) {
    return {
      gps_sample_count: 0,
      gps_accuracy_median_m: null,
      gps_accuracy_p90_m: null,
      gps_foreground_samples: sampleCounts?.foreground ?? null,
      gps_background_samples: sampleCounts?.background ?? null,
      gps_expected_samples: elapsedMs != null ? Math.round(elapsedMs / 1000) : null,
    };
  }
  const sorted = track.map((s) => s.accuracy).sort((a, b) => a - b);
  return {
    gps_sample_count: track.length,
    gps_accuracy_median_m: percentile(sorted, 0.5),
    gps_accuracy_p90_m: percentile(sorted, 0.9),
    gps_foreground_samples: sampleCounts?.foreground ?? null,
    gps_background_samples: sampleCounts?.background ?? null,
    gps_expected_samples: elapsedMs != null ? Math.round(elapsedMs / 1000) : null,
  };
}

// ── Initial GPS quality (first 10 seconds) ───────────────────

/** Gap threshold for counting short GPS gaps (5 s). */
const GAP_THRESHOLD_5S_MS = 5_000;
/** How many seconds of samples to consider as "initial". */
const INITIAL_WINDOW_S = 10;

/**
 * Summarize GPS acquisition and early quality relative to workout start.
 * Used to compare workouts started with GPS ready vs still acquiring.
 *
 * All `_ms` fields are measured from `workoutStartedAt` (epoch ms) so they
 * include GPS acquisition latency after the workout begins. When
 * `workoutStartedAt` is 0 or omitted, the first sample timestamp is used as
 * the reference — still useful but excludes pre-first-fix latency.
 *
 * `gps_first_valid_pace_ms` is not included: reliably observing the first
 * *calculated* pace would require replaying the pace engine. The closest
 * proxy is `gps_first_valid_speed_ms` — Doppler speed is the input to the
 * pace computation and arrives on the same or next sample.
 *
 * Returns null when no samples are available.
 */
export function gpsInitialQuality(
  track: GpsSample[],
  workoutStartedAt?: number,
): Record<string, number | null> | null {
  if (track.length === 0) return null;

  const refTs = workoutStartedAt && workoutStartedAt > 0
    ? workoutStartedAt
    : track[0].timestamp;

  const cutoff = refTs + INITIAL_WINDOW_S * 1000;
  const initial = track.filter((s) => s.timestamp <= cutoff);
  if (initial.length === 0) return null;

  // Time from workout start to first GPS fix
  const firstFixMs = track[0].timestamp - refTs;

  // Time from workout start to first sample with valid Doppler speed
  const firstValidSpeed = track.find((s) => s.speed != null && s.speed >= 0);
  const firstValidSpeedMs = firstValidSpeed
    ? firstValidSpeed.timestamp - refTs
    : null;

  // Accuracy of the very first sample
  const initialAccuracyM = Math.round(initial[0].accuracy);

  // Count samples in the initial window with invalid speed (null or -1)
  const invalidSpeedCount = initial.filter(
    (s) => s.speed == null || s.speed < 0,
  ).length;

  // Count gaps > 5 s in the initial window
  let gapCount = 0;
  for (let i = 1; i < initial.length; i++) {
    if (initial[i].timestamp - initial[i - 1].timestamp > GAP_THRESHOLD_5S_MS) {
      gapCount += 1;
    }
  }

  return {
    gps_first_fix_ms: firstFixMs,
    gps_first_valid_speed_ms: firstValidSpeedMs,
    gps_initial_accuracy_m: initialAccuracyM,
    gps_initial_invalid_speed_count: invalidSpeedCount,
    gps_initial_gap_count: gapCount,
    gps_initial_sample_count: initial.length,
  };
}

// ── Full-workout GPS gap count (5 s threshold) ──────────────

/**
 * Count GPS gaps exceeding 5 seconds across the entire workout track.
 * Complements the pace tracker's built-in 30 s gap counter with a tighter
 * threshold for acquisition-quality analysis.
 */
export function gpsGapCount5s(track: GpsSample[]): number {
  let count = 0;
  for (let i = 1; i < track.length; i++) {
    if (track[i].timestamp - track[i - 1].timestamp > GAP_THRESHOLD_5S_MS) {
      count += 1;
    }
  }
  return count;
}
