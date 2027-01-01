/**
 * TCX (Training Center XML) serialization.
 *
 * Pure functions — no React Native or Expo dependencies — so they can be
 * tested in Node.js directly.
 *
 * Two entry points:
 * - `buildTcx()` — route-based workouts with GPS, cumulative distance, and
 *   optional HR. Strava respects per-trackpoint `<DistanceMeters>`, so the
 *   production odometer's measurement is preserved.
 * - `buildTcxFromHeartRate()` — indoor/no-GPS workouts with HR data only.
 */

import type { RoutePoint } from '../workout/workoutTypes';
import type { HrSample } from '../heartRate/hrTypes';
import { heartRateAtTime } from '../heartRate/hrStats';
import type { WorkoutClassification } from '../workout/activityType';
import { tcxSportForClassification } from '../workout/activityExport';

/** Map SplitCue activity types to TCX sport values. */
export function tcxSport(activityType?: WorkoutClassification): string {
  return tcxSportForClassification(activityType ?? 'running') ?? 'Running';
}

/** A track point only gets a heart rate from a reading this close in time. */
const HR_TOLERANCE_MS = 5000;

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build a TCX string from route points.
 *
 * Each `<Trackpoint>` carries the cumulative `<DistanceMeters>` from the
 * route's `dist` field (populated by the production odometer in
 * `samplesToRoute`). The `<Lap>` total distance uses `totalDistanceMeters`
 * from the workout summary, falling back to the last route point's `dist`.
 */
export function buildTcx(
  route: RoutePoint[],
  name: string,
  startTime: number,
  durationMs: number,
  totalDistanceMeters?: number,
  heartRate?: HrSample[],
  activityType?: WorkoutClassification,
): string {
  const startIso = new Date(startTime).toISOString();
  const sport = tcxSport(activityType);

  const lapDistance =
    totalDistanceMeters ??
    (route.length > 0 ? route[route.length - 1].dist : 0);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">',
    '  <Activities>',
    `    <Activity Sport="${sport}">`,
    `      <Id>${startIso}</Id>`,
    `      <Lap StartTime="${startIso}">`,
    `        <TotalTimeSeconds>${Math.round(durationMs / 1000)}</TotalTimeSeconds>`,
    `        <DistanceMeters>${lapDistance.toFixed(1)}</DistanceMeters>`,
    '        <Calories>0</Calories>',
    '        <Intensity>Active</Intensity>',
    '        <TriggerMethod>Manual</TriggerMethod>',
    '        <Track>',
  ];

  for (const pt of route) {
    lines.push('          <Trackpoint>');
    lines.push(`            <Time>${new Date(pt.ts).toISOString()}</Time>`);
    lines.push('            <Position>');
    lines.push(`              <LatitudeDegrees>${pt.lat}</LatitudeDegrees>`);
    lines.push(`              <LongitudeDegrees>${pt.lng}</LongitudeDegrees>`);
    lines.push('            </Position>');
    if (pt.alt != null) {
      lines.push(`            <AltitudeMeters>${pt.alt.toFixed(1)}</AltitudeMeters>`);
    }
    lines.push(`            <DistanceMeters>${pt.dist.toFixed(1)}</DistanceMeters>`);
    const bpm = heartRate ? heartRateAtTime(heartRate, pt.ts, HR_TOLERANCE_MS) : null;
    if (bpm != null) {
      lines.push(`            <HeartRateBpm><Value>${bpm}</Value></HeartRateBpm>`);
    }
    lines.push('          </Trackpoint>');
  }

  lines.push('        </Track>');
  lines.push('      </Lap>');
  lines.push('      <Creator>');
  lines.push(`        <Name>${escapeXml('SplitCue')}</Name>`);
  lines.push('      </Creator>');
  lines.push('    </Activity>');
  lines.push('  </Activities>');
  lines.push('</TrainingCenterDatabase>');
  return lines.join('\n');
}

/**
 * Build a TCX string for indoor/no-GPS workouts with heart rate data.
 *
 * Trackpoints have `<Time>` and `<HeartRateBpm>` only — no position or
 * per-trackpoint distance.
 */
export function buildTcxFromHeartRate(
  heartRate: HrSample[],
  name: string,
  startTime: number,
  durationMs: number,
  distanceMeters?: number,
  activityType?: WorkoutClassification,
): string {
  const startIso = new Date(startTime).toISOString();
  const sport = tcxSport(activityType);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">',
    '  <Activities>',
    `    <Activity Sport="${sport}">`,
    `      <Id>${startIso}</Id>`,
    `      <Lap StartTime="${startIso}">`,
    `        <TotalTimeSeconds>${Math.round(durationMs / 1000)}</TotalTimeSeconds>`,
    `        <DistanceMeters>${distanceMeters ?? 0}</DistanceMeters>`,
    '        <Calories>0</Calories>',
    '        <Intensity>Active</Intensity>',
    '        <TriggerMethod>Manual</TriggerMethod>',
    '        <Track>',
  ];

  for (const s of heartRate) {
    lines.push('          <Trackpoint>');
    lines.push(`            <Time>${new Date(s.ts).toISOString()}</Time>`);
    lines.push(`            <HeartRateBpm><Value>${s.bpm}</Value></HeartRateBpm>`);
    lines.push('          </Trackpoint>');
  }

  lines.push('        </Track>');
  lines.push('      </Lap>');
  lines.push('      <Creator>');
  lines.push(`        <Name>${escapeXml('SplitCue')}</Name>`);
  lines.push('      </Creator>');
  lines.push('    </Activity>');
  lines.push('  </Activities>');
  lines.push('</TrainingCenterDatabase>');
  return lines.join('\n');
}
