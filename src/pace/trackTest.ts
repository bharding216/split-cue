/**
 * Known-distance track testing utility.
 *
 * Records a run on a track (or other known-distance course) and exports
 * the results for algorithm comparison. The workflow:
 *
 * 1. Set distanceAlgorithm to 'shadow' in settings.
 * 2. Run a known distance on a measured track (e.g. 4 laps = 1600m).
 * 3. After the run, call `exportTrackTestResult` with the known distance.
 * 4. The export contains both odometers' readings, the route, and the
 *    reference distance — ready for regression comparison.
 *
 * Results can be shared via the app's standard share mechanism or saved
 * to the device for later retrieval.
 */

import type { CompletedWorkout, RoutePoint } from '../workout/workoutTypes';
import type { ShadowDiagnostics } from './paceTypes';
import { replayRoute, formatComparison } from './odometerReplay';

export interface TrackTestResult {
  /** ISO timestamp of the test. */
  timestamp: string;
  /** Known reference distance in meters. */
  referenceMeters: number;
  /** SplitCue's saved distance in meters (from the authoritative odometer). */
  savedMeters: number;
  /** Raw Haversine distance computed from the route. */
  haversineMeters: number;
  /** Positional odometer distance (from replay or shadow diagnostics). */
  positionalMeters: number | null;
  /** Shadow diagnostics if available. */
  shadow: ShadowDiagnostics | null;
  /** Replay comparison output. */
  replayComparison: string;
  /** Error percentages vs the reference. */
  errors: {
    saved: number;
    haversine: number;
    positional: number | null;
  };
  /** Route metadata. */
  meta: {
    pointCount: number;
    durationMs: number;
    hasSpeed: boolean;
    hasAccuracy: boolean;
  };
}

/** Build a track test result from a completed workout and a known distance. */
export function exportTrackTestResult(
  workout: CompletedWorkout,
  referenceMeters: number,
): TrackTestResult {
  const route = workout.route ?? [];
  const replay = replayRoute(route);
  const comparison = formatComparison(replay);

  const savedMeters = workout.totalDistanceMeters ?? 0;
  const haversineMeters = replay.rawHaversine.totalMeters;
  const positionalMeters = workout.shadowDiagnostics?.positionalMeters
    ?? replay.positional.totalMeters;

  const pctError = (actual: number) =>
    referenceMeters > 0 ? ((actual - referenceMeters) / referenceMeters) * 100 : 0;

  return {
    timestamp: new Date(workout.completedAt).toISOString(),
    referenceMeters,
    savedMeters,
    haversineMeters,
    positionalMeters,
    shadow: workout.shadowDiagnostics ?? null,
    replayComparison: comparison,
    errors: {
      saved: pctError(savedMeters),
      haversine: pctError(haversineMeters),
      positional: positionalMeters != null ? pctError(positionalMeters) : null,
    },
    meta: {
      pointCount: route.length,
      durationMs: replay.meta.durationMs,
      hasSpeed: replay.meta.hasSpeed,
      hasAccuracy: replay.meta.hasAccuracy,
    },
  };
}

/** Format a track test result as a human-readable report. */
export function formatTrackTestReport(result: TrackTestResult): string {
  const lines: string[] = [];
  const mi = (m: number) => (m / 1609.344).toFixed(3);

  lines.push('═══ SplitCue Track Test Report ═══');
  lines.push(`Date: ${result.timestamp}`);
  lines.push(`Reference: ${result.referenceMeters.toFixed(0)}m (${mi(result.referenceMeters)} mi)`);
  lines.push('');
  lines.push('Distance measurements:');
  lines.push(`  Saved (production):  ${result.savedMeters.toFixed(1)}m  (${result.errors.saved >= 0 ? '+' : ''}${result.errors.saved.toFixed(2)}%)`);
  lines.push(`  Raw Haversine:       ${result.haversineMeters.toFixed(1)}m  (${result.errors.haversine >= 0 ? '+' : ''}${result.errors.haversine.toFixed(2)}%)`);
  if (result.positionalMeters != null) {
    lines.push(`  Positional odo:      ${result.positionalMeters.toFixed(1)}m  (${result.errors.positional! >= 0 ? '+' : ''}${result.errors.positional!.toFixed(2)}%)`);
  }

  if (result.shadow) {
    lines.push('');
    lines.push('Shadow diagnostics:');
    lines.push(`  Moving points:     ${result.shadow.movingCount}`);
    lines.push(`  Stationary points: ${result.shadow.stationaryCount}`);
    if (result.shadow.speedComparisons?.length) {
      const biases = result.shadow.speedComparisons.map(c => c.bias * 100);
      const meanBias = biases.reduce((s, v) => s + v, 0) / biases.length;
      lines.push(`  Doppler speed bias: ${meanBias >= 0 ? '+' : ''}${meanBias.toFixed(1)}% (${biases.length} samples)`);
    }
  }

  lines.push('');
  lines.push(`Route: ${result.meta.pointCount} points, ${(result.meta.durationMs / 1000).toFixed(0)}s`);
  lines.push(`Speed data: ${result.meta.hasSpeed ? 'yes' : 'no'}  Accuracy data: ${result.meta.hasAccuracy ? 'yes' : 'no'}`);

  return lines.join('\n');
}

/**
 * Track testing protocol:
 *
 * 1. Find a standard 400m track or other measured course.
 * 2. In SplitCue settings, set Distance Algorithm to "Shadow".
 * 3. Create a Free Run workout.
 * 4. Run a known number of complete laps (e.g. 4 laps = 1600m).
 *    - Start and stop at the same line.
 *    - Run in lane 1 for consistent distance.
 * 5. After completing the run, go to the run details screen.
 * 6. Use the "Track test" export option (share sheet).
 * 7. Enter the known distance (e.g. 1600m for 4 laps).
 * 8. The export contains a comparison of all algorithms vs the reference.
 *
 * Best practices:
 * - Run multiple tests at different paces (easy, tempo, interval).
 * - Test on different surfaces (track, road, trail).
 * - Test in areas with varying GPS conditions (open sky, tree cover, buildings).
 * - Run at least 4 laps (1600m) for statistical significance.
 * - Use the same lane for every lap.
 * - Avoid stopping mid-test; pauses affect all algorithms differently.
 */
