/**
 * compare_workouts — Compare workouts and analyze trends.
 *
 * Supports comparing specific workouts by ID or all workouts in a date range.
 * Returns per-workout metrics with computed trend direction and percentage change.
 * Uses deterministic calculations only — no invented estimates.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';
import {
  fetchHistory,
  fetchHistoryById,
  categorizeWorkout,
  type CloudHistoryRow,
  type CompletedWorkoutData,
} from '../../data/supabase';
import { formatPace, formatDuration, metersToMiles, formatTimestamp } from '../format';

type Metric = 'pace' | 'distance' | 'duration' | 'consistency' | 'heart_rate';

const METERS_PER_MILE = 1609.344;

function extractMetric(data: CompletedWorkoutData, metric: Metric): number | null {
  switch (metric) {
    case 'pace': {
      const dist = data.totalDistanceMeters;
      const dur = data.totalDurationMs;
      if (!dist || dist < 100 || dur <= 0) return null;
      return (dur / 60_000) / (dist / METERS_PER_MILE);
    }
    case 'distance':
      return data.totalDistanceMeters != null ? data.totalDistanceMeters : null;
    case 'duration':
      return data.totalDurationMs;
    case 'heart_rate':
      return data.heartRate?.avg ?? null;
    case 'consistency': {
      // Interval consistency: how close actual paces are to target paces
      const targetedSplits = (data.splits ?? []).filter(
        (s) => s.targetPace != null && s.avgPaceMinPerMile != null && s.type !== 'warmup' && s.type !== 'cooldown',
      );
      if (targetedSplits.length === 0) return null;
      const deviations = targetedSplits.map((s) => Math.abs(s.avgPaceMinPerMile! - s.targetPace!));
      const avgDeviation = deviations.reduce((a, b) => a + b, 0) / deviations.length;
      // Convert to a 0-100 score where 0 deviation = 100
      return Math.max(0, Math.round(100 - avgDeviation * 50));
    }
  }
}

function formatMetricValue(value: number | null, metric: Metric): string | null {
  if (value == null) return null;
  switch (metric) {
    case 'pace': return formatPace(value);
    case 'distance': return `${metersToMiles(value)} mi`;
    case 'duration': return formatDuration(value);
    case 'heart_rate': return `${Math.round(value)} bpm`;
    case 'consistency': return `${Math.round(value)}/100`;
  }
}

function computeTrend(values: (number | null)[], metric: Metric): { direction: string; change_percent: number | null } {
  const valid = values.filter((v): v is number => v != null);
  if (valid.length < 2) return { direction: 'insufficient_data', change_percent: null };

  const first = valid[0];
  const last = valid[valid.length - 1];
  if (first === 0) return { direction: 'stable', change_percent: null };

  const changePct = Math.round(((last - first) / Math.abs(first)) * 100);

  // For pace, lower is better (faster)
  if (metric === 'pace') {
    if (changePct < -3) return { direction: 'improving', change_percent: changePct };
    if (changePct > 3) return { direction: 'declining', change_percent: changePct };
    return { direction: 'stable', change_percent: changePct };
  }

  // For distance, duration, consistency, heart_rate — higher can be "more" but not always "better"
  if (metric === 'consistency') {
    if (changePct > 3) return { direction: 'improving', change_percent: changePct };
    if (changePct < -3) return { direction: 'declining', change_percent: changePct };
    return { direction: 'stable', change_percent: changePct };
  }

  // For distance and duration, just report the change direction
  if (changePct > 3) return { direction: 'increasing', change_percent: changePct };
  if (changePct < -3) return { direction: 'decreasing', change_percent: changePct };
  return { direction: 'stable', change_percent: changePct };
}

export function registerCompareWorkouts(server: McpServer, env: Env, userId: string): void {
  server.tool(
    'compare_workouts',
    'Compare workouts and analyze trends across runs. Provide specific workout IDs or a date range. Returns per-workout metric values with trend analysis. Uses deterministic calculations only.',
    {
      workout_ids: z.array(z.string()).optional().describe('Specific workout IDs to compare (from list_workouts). If omitted, uses date range.'),
      date_from: z.string().optional().describe('ISO 8601 date. Used when workout_ids is not provided.'),
      date_to: z.string().optional().describe('ISO 8601 date. Used when workout_ids is not provided.'),
      metric: z.enum(['pace', 'distance', 'duration', 'consistency', 'heart_rate']).optional()
        .describe('Metric to compare. Default: pace.'),
    },
    { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    async ({ workout_ids, date_from, date_to, metric: metricInput }) => {
      const metric: Metric = metricInput ?? 'pace';

      try {
        let rows: CloudHistoryRow[];

        if (workout_ids?.length) {
          // Fetch specific workouts by ID
          const fetched = await Promise.all(
            workout_ids.map((id) => fetchHistoryById(env, userId, id)),
          );
          rows = fetched.filter((r): r is CloudHistoryRow => r != null);
          // Sort chronologically
          rows.sort((a, b) => new Date(a.completed_at).getTime() - new Date(b.completed_at).getTime());
        } else if (date_from || date_to) {
          rows = await fetchHistory(env, userId, {
            limit: 50,
            dateFrom: date_from,
            dateTo: date_to,
          });
          rows.sort((a, b) => new Date(a.completed_at).getTime() - new Date(b.completed_at).getTime());
        } else {
          return {
            content: [{
              type: 'text' as const,
              text: 'Please provide either workout_ids or a date range (date_from/date_to) to compare workouts.',
            }],
            isError: true,
          };
        }

        if (rows.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: JSON.stringify({
                comparison: [],
                metric,
                trend: { direction: 'insufficient_data', change_percent: null },
                message: 'No workouts found for comparison.',
              }, null, 2),
            }],
          };
        }

        if (rows.length === 1) {
          const data = rows[0].data;
          const value = extractMetric(data, metric);
          return {
            content: [{
              type: 'text' as const,
              text: JSON.stringify({
                comparison: [{
                  id: rows[0].history_id,
                  name: data.workoutName,
                  date: formatTimestamp(data.completedAt),
                  type: categorizeWorkout(data),
                  [metric]: { value, formatted: formatMetricValue(value, metric) },
                }],
                metric,
                trend: { direction: 'insufficient_data', change_percent: null },
                message: 'Only one workout found. At least two workouts are needed for trend analysis.',
              }, null, 2),
            }],
          };
        }

        const metricValues = rows.map((r) => extractMetric(r.data, metric));
        const trend = computeTrend(metricValues, metric);

        const comparison = rows.map((row, i) => {
          const data = row.data;
          const value = metricValues[i];
          return {
            id: row.history_id,
            name: data.workoutName,
            date: formatTimestamp(data.completedAt),
            type: categorizeWorkout(data),
            [metric]: { value, formatted: formatMetricValue(value, metric) },
          };
        });

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              comparison,
              metric,
              total_workouts: rows.length,
              trend,
            }, null, 2),
          }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return {
          content: [{ type: 'text' as const, text: `Error comparing workouts: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
