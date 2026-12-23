/**
 * get_workout — Retrieve full detail for a single completed workout.
 *
 * Returns the workout summary plus interval splits (planned vs actual),
 * heart rate per interval, weather, tags, notes, and the workout structure.
 * Does not expose GPS routes or raw location traces.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';
import {
  fetchHistoryById,
  fetchWorkoutDefinition,
  fetchHrSamples,
  categorizeWorkout,
  type IntervalSplitData,
  type WorkoutBlockData,
  type CompletedWorkoutData,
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

export function registerGetWorkout(server: McpServer, env: Env, userId: string): void {
  server.tool(
    'get_workout',
    'Get full detail for a single completed workout by its ID. Returns interval splits with planned vs actual pace, heart rate data, weather, tags, notes, and the workout structure.',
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
