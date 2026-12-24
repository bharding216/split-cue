/**
 * get_workout — Retrieve full detail for a single completed workout.
 *
 * Returns the workout summary plus interval splits (planned vs actual),
 * heart rate per interval, heart rate data points (downsampled), heart rate
 * zone distribution, weather, tags, notes, and the workout structure.
 * Does not expose GPS routes or raw location traces.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';
import {
  fetchHistoryById,
  fetchWorkoutDefinition,
  fetchHrSamples,
  decodeHeartRate,
  categorizeWorkout,
  type IntervalSplitData,
  type WorkoutBlockData,
  type CompletedWorkoutData,
  type DecodedHrSample,
} from '../../data/supabase';
import {
  formatPace,
  formatPaceKm,
  formatDuration,
  metersToMiles,
  metersToKm,
  formatTimestamp,
  formatWeather,
} from '../format';

// ── Heart rate zone helpers ──────────────────────────────────

/** Standard 5-zone breakpoints as fractions of max HR. */
const ZONE_BREAKPOINTS = [0.57, 0.67, 0.77, 0.85, 0.93];

interface HrZone {
  zone: number;
  name: string;
  min_bpm: number;
  max_bpm: number;
}

function zonesFromMaxHr(maxHr: number): HrZone[] {
  const bp = ZONE_BREAKPOINTS.map((p) => Math.round(maxHr * p));
  return [
    { zone: 1, name: 'Recovery', min_bpm: bp[0], max_bpm: bp[1] - 1 },
    { zone: 2, name: 'Easy', min_bpm: bp[1], max_bpm: bp[2] - 1 },
    { zone: 3, name: 'Moderate', min_bpm: bp[2], max_bpm: bp[3] - 1 },
    { zone: 4, name: 'Hard', min_bpm: bp[3], max_bpm: bp[4] - 1 },
    { zone: 5, name: 'Maximum', min_bpm: bp[4], max_bpm: maxHr },
  ];
}

function zoneForBpm(zones: HrZone[], bpm: number): number {
  for (const z of zones) {
    if (bpm >= z.min_bpm && bpm <= z.max_bpm) return z.zone;
  }
  if (bpm < zones[0].min_bpm) return 0; // below zone 1
  return 5; // above zone 5
}

interface ZoneDistribution {
  zones: HrZone[];
  max_hr_used: number;
  time_in_zones: {
    zone: number;
    name: string;
    range_bpm: string;
    duration_ms: number;
    duration_formatted: string;
    percent: number;
  }[];
  below_zones_ms: number;
}

function computeZoneDistribution(
  samples: DecodedHrSample[],
  maxHr: number,
): ZoneDistribution {
  const zones = zonesFromMaxHr(maxHr);
  const zoneTimes = [0, 0, 0, 0, 0, 0]; // index 0 = below zones, 1-5 = zones

  for (let i = 0; i < samples.length; i++) {
    // Duration of this sample = time until next sample (or 1 second for the last)
    const dt = i < samples.length - 1
      ? samples[i + 1].t - samples[i].t
      : 1000;
    // Skip gaps longer than 10 seconds (sensor dropout)
    if (dt > 10_000) continue;
    const z = zoneForBpm(zones, samples[i].bpm);
    zoneTimes[z] += dt;
  }

  const totalTime = zoneTimes.reduce((a, b) => a + b, 0);

  return {
    zones,
    max_hr_used: maxHr,
    time_in_zones: zones.map((z) => ({
      zone: z.zone,
      name: z.name,
      range_bpm: `${z.min_bpm}–${z.max_bpm}`,
      duration_ms: zoneTimes[z.zone],
      duration_formatted: formatDuration(zoneTimes[z.zone]),
      percent: totalTime > 0 ? Math.round((zoneTimes[z.zone] / totalTime) * 1000) / 10 : 0,
    })),
    below_zones_ms: zoneTimes[0],
  };
}

// ── Downsample helpers ───────────────────────────────────────

/** Downsample HR readings to one point per `intervalMs` using averages. */
function downsampleHr(
  samples: DecodedHrSample[],
  intervalMs: number,
): { elapsed_sec: number; bpm: number }[] {
  if (samples.length === 0) return [];

  const result: { elapsed_sec: number; bpm: number }[] = [];
  let bucketStart = 0;
  let bucketSum = 0;
  let bucketCount = 0;

  for (const s of samples) {
    const bucket = Math.floor(s.t / intervalMs);
    if (bucket !== Math.floor(bucketStart / intervalMs) && bucketCount > 0) {
      result.push({
        elapsed_sec: Math.round(bucketStart / 1000),
        bpm: Math.round(bucketSum / bucketCount),
      });
      bucketStart = bucket * intervalMs;
      bucketSum = 0;
      bucketCount = 0;
    }
    if (bucketCount === 0) bucketStart = bucket * intervalMs;
    bucketSum += s.bpm;
    bucketCount++;
  }
  if (bucketCount > 0) {
    result.push({
      elapsed_sec: Math.round(bucketStart / 1000),
      bpm: Math.round(bucketSum / bucketCount),
    });
  }

  return result;
}

function formatSplit(split: IntervalSplitData, index: number) {
  return {
    index: index + 1,
    label: split.label,
    type: split.type,
    segment_type: split.segmentType ?? null,
    planned_duration_sec: split.plannedDurationSec,
    actual_duration_ms: split.actualDurationMs,
    actual_duration_formatted: formatDuration(split.actualDurationMs),
    distance_miles: metersToMiles(split.distanceMeters),
    distance_km: metersToKm(split.distanceMeters),
    pace_per_mile: formatPace(split.avgPaceMinPerMile),
    pace_per_km: formatPaceKm(split.avgPaceMinPerKm),
    pace_min_per_mile: split.avgPaceMinPerMile != null ? Math.round(split.avgPaceMinPerMile * 100) / 100 : null,
    target_pace_per_mile: split.targetPace != null ? formatPace(split.targetPace) : null,
    target_pace_min_per_mile: split.targetPace ?? null,
    target_heart_rate_bpm: split.targetHeartRate ?? null,
    effort: split.effort ?? null,
    heart_rate: (split.avgHr != null || split.maxHr != null)
      ? {
          average_bpm: split.avgHr ?? null,
          max_bpm: split.maxHr ?? null,
          recovery_drop_bpm: split.hrRecoveryDrop ?? null,
        }
      : null,
  };
}

function describeBlock(block: WorkoutBlockData, depth = 0): string {
  if (block.blockType === 'repeat') {
    const inner = (block.blocks ?? []).map((b) => describeBlock(b, depth + 1)).join(', ');
    return `${block.repetitions}x [${inner}]${block.name ? ` (${block.name})` : ''}`;
  }
  const parts: string[] = [];
  if (block.segmentType) parts.push(block.segmentType);
  if (block.target?.type === 'time' && block.target.durationSeconds) {
    parts.push(`${block.target.durationSeconds}s`);
  } else if (block.target?.type === 'distance' && block.target.distanceMeters) {
    parts.push(`${block.target.distanceMeters}m`);
  } else if (block.target?.type === 'manual') {
    parts.push('manual');
  }
  if (block.intensity) parts.push(`@${block.intensity}`);
  if (block.targetPace) parts.push(`target ${formatPace(block.targetPace)}`);
  if (block.label) parts.push(`"${block.label}"`);
  return parts.join(' ');
}

/** Default downsample interval: one data point every 15 seconds. */
const DOWNSAMPLE_INTERVAL_MS = 15_000;

export function registerGetWorkout(server: McpServer, env: Env, userId: string): void {
  server.tool(
    'get_workout',
    'Get full detail for a single completed workout by its ID. Returns interval splits with planned vs actual pace, heart rate data points (sampled every 15 seconds), heart rate zone distribution, weather, tags, notes, and the workout structure. Heart rate zones are computed using standard 5-zone model from the workout\'s max HR.',
    {
      workout_id: z.string().describe('The workout history ID (from list_workouts results).'),
    },
    { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    async ({ workout_id }) => {
      try {
        const row = await fetchHistoryById(env, userId, workout_id);
        if (!row) {
          return {
            content: [{ type: 'text' as const, text: 'Workout not found. The ID may be incorrect or the workout may have been deleted.' }],
            isError: true,
          };
        }

        const data: CompletedWorkoutData = row.data;

        // Fetch the workout definition for structure details
        let structure: string[] | null = null;
        if (data.workoutId) {
          const defRow = await fetchWorkoutDefinition(env, userId, data.workoutId);
          if (defRow?.data?.blocks) {
            structure = defRow.data.blocks.map((b) => describeBlock(b));
          }
        }

        // Also check inline configuration
        if (!structure && data.configuration?.blocks) {
          structure = data.configuration.blocks.map((b) => describeBlock(b));
        }

        // Average pace across all splits
        const paceValues = (data.splits ?? []).filter((s) => s.avgPaceMinPerMile != null).map((s) => s.avgPaceMinPerMile!);
        const avgPace = paceValues.length > 0 ? paceValues.reduce((a, b) => a + b, 0) / paceValues.length : null;

        const paceKmValues = (data.splits ?? []).filter((s) => s.avgPaceMinPerKm != null).map((s) => s.avgPaceMinPerKm!);
        const avgPaceKm = paceKmValues.length > 0 ? paceKmValues.reduce((a, b) => a + b, 0) / paceKmValues.length : null;

        // Active time is the sum of split durations (excludes pauses).
        // Elapsed time (totalDurationMs) includes paused time.
        const activeTimeMs = data.splits?.length
          ? data.splits.reduce((sum, s) => sum + s.actualDurationMs, 0)
          : null;

        // ── Heart rate samples & zone analysis ──────────────────
        let hrDataPoints: { elapsed_sec: number; bpm: number }[] | null = null;
        let hrZoneDistribution: ZoneDistribution | null = null;

        if (data.heartRate) {
          const hrRow = await fetchHrSamples(env, userId, row.history_id);
          if (hrRow?.samples) {
            const decoded = decodeHeartRate(hrRow.samples);
            if (decoded && decoded.length > 0) {
              // Downsample to one point per 15 seconds
              hrDataPoints = downsampleHr(decoded, DOWNSAMPLE_INTERVAL_MS);

              // Compute zone distribution using the workout's observed max HR
              const maxHr = data.heartRate.max;
              if (maxHr > 0) {
                hrZoneDistribution = computeZoneDistribution(decoded, maxHr);
              }
            }
          }
        }

        const result: Record<string, unknown> = {
          id: row.history_id,
          workout_id: data.workoutId,
          name: data.workoutName,
          completed_at: formatTimestamp(data.completedAt),
          type: categorizeWorkout(data),
          quick_start_type: data.quickStartType ?? null,

          elapsed_time_ms: data.totalDurationMs,
          elapsed_time_formatted: formatDuration(data.totalDurationMs),
          active_time_ms: activeTimeMs,
          active_time_formatted: activeTimeMs != null ? formatDuration(activeTimeMs) : null,
          distance_miles: metersToMiles(data.totalDistanceMeters),
          distance_km: metersToKm(data.totalDistanceMeters),
          average_pace_per_mile: isFinite(avgPace ?? NaN) ? formatPace(avgPace) : null,
          average_pace_per_km: isFinite(avgPaceKm ?? NaN) ? formatPaceKm(avgPaceKm) : null,

          heart_rate_summary: data.heartRate
            ? {
                average_bpm: data.heartRate.avg,
                max_bpm: data.heartRate.max,
                device: data.heartRate.deviceName ?? null,
                sample_count: data.heartRate.sampleCount ?? null,
              }
            : null,

          heart_rate_zones: hrZoneDistribution
            ? {
                note: 'Zones computed from standard 5-zone model using this workout\'s observed max HR. The athlete may have custom zone boundaries configured in SplitCue.',
                max_hr_used: hrZoneDistribution.max_hr_used,
                zone_definitions: hrZoneDistribution.zones.map((z) => ({
                  zone: z.zone,
                  name: z.name,
                  range_bpm: `${z.min_bpm}–${z.max_bpm}`,
                })),
                time_in_zones: hrZoneDistribution.time_in_zones,
                below_zone_1_ms: hrZoneDistribution.below_zones_ms,
              }
            : null,

          heart_rate_data: hrDataPoints
            ? {
                interval_seconds: DOWNSAMPLE_INTERVAL_MS / 1000,
                total_points: hrDataPoints.length,
                readings: hrDataPoints,
              }
            : null,

          splits: data.splits?.length
            ? data.splits.map((s, i) => formatSplit(s, i))
            : null,

          workout_structure: structure,

          weather: data.weather ? {
            summary: formatWeather(data.weather),
            condition: data.weather.conditionCode,
            temperature_f: Math.round(data.weather.temperatureC * 9 / 5 + 32),
            temperature_c: Math.round(data.weather.temperatureC),
            feels_like_f: Math.round(data.weather.feelsLikeC * 9 / 5 + 32),
            feels_like_c: Math.round(data.weather.feelsLikeC),
            humidity_percent: Math.round(data.weather.humidity * 100),
            wind_mph: Math.round(data.weather.windSpeedKph * 0.621371),
            wind_kph: Math.round(data.weather.windSpeedKph),
            daylight: data.weather.daylight,
          } : null,

          tags: data.tags?.length ? data.tags : null,
          notes: data.notes ?? null,
        };

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return {
          content: [{ type: 'text' as const, text: `Error fetching workout detail: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
