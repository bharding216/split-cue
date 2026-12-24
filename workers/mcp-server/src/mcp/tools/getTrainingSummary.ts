/**
 * get_training_summary — Aggregate stats over a date range.
 *
 * Returns total workouts, distance, duration, weekly mileage breakdown,
 * average pace, workout type distribution, consistency score, and
 * heart rate trends when available.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';
import { fetchHistory, categorizeWorkout, type CompletedWorkoutData } from '../../data/supabase';
import { formatPace, formatDuration, metersToMiles, metersToKm, formatTimestamp } from '../format';

/** Get the ISO week string (YYYY-Www) for a date. */
function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${weekNo.toString().padStart(2, '0')}`;
}

/** Count distinct calendar days in a list of epoch-ms timestamps. */
function countDistinctDays(timestamps: number[]): number {
  const days = new Set(timestamps.map((ts) => new Date(ts).toISOString().slice(0, 10)));
  return days.size;
}

/** Count total calendar days between two ISO date strings, inclusive. */
function totalDaysInRange(from: string, to: string): number {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  return Math.max(1, Math.round((end - start) / 86400000) + 1);
}

export function registerGetTrainingSummary(server: McpServer, env: Env, userId: string): void {
  server.tool(
    'get_training_summary',
    'Get aggregate training stats over a date range. Returns total workouts, distance, duration, weekly mileage breakdown, average pace, workout type distribution, consistency score, and heart rate trends.',
    {
      date_from: z.string().describe('Start date, ISO 8601 (e.g. 2026-11-01). Required.'),
      date_to: z.string().describe('End date, ISO 8601 (e.g. 2026-12-01). Required.'),
    },
    { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    async ({ date_from, date_to }) => {
      try {
        const rows = await fetchHistory(env, userId, {
          limit: 200,
          dateFrom: date_from,
          dateTo: date_to,
        });

        if (rows.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: JSON.stringify({
                date_range: { from: date_from, to: date_to },
                total_workouts: 0,
                message: 'No completed workouts in this date range.',
              }, null, 2),
            }],
          };
        }

        const workouts = rows.map((r) => r.data);

        // Totals
        const totalDurationMs = workouts.reduce((sum, w) => sum + w.totalDurationMs, 0);
        const totalDistanceMeters = workouts.reduce((sum, w) => sum + (w.totalDistanceMeters ?? 0), 0);
        const workoutsWithDistance = workouts.filter((w) => w.totalDistanceMeters != null && w.totalDistanceMeters > 0);

        // Average pace from aggregate distance and duration (not an arithmetic
        // mean of split paces, which overweights slow recovery/warmup splits).
        const METERS_PER_MILE = 1609.344;
        let avgPace: number | null = null;
        if (totalDistanceMeters >= 100 && totalDurationMs > 0) {
          avgPace = (totalDurationMs / 60_000) / (totalDistanceMeters / METERS_PER_MILE);
        }

        // Weekly mileage breakdown
        const weeklyMap = new Map<string, { distance_meters: number; workouts: number; duration_ms: number }>();
        for (const w of workouts) {
          const week = isoWeek(new Date(w.completedAt));
          const existing = weeklyMap.get(week) ?? { distance_meters: 0, workouts: 0, duration_ms: 0 };
          existing.distance_meters += w.totalDistanceMeters ?? 0;
          existing.workouts += 1;
          existing.duration_ms += w.totalDurationMs;
          weeklyMap.set(week, existing);
        }
        const weeklyBreakdown = Array.from(weeklyMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([week, data]) => ({
            week,
            workouts: data.workouts,
            distance_miles: metersToMiles(data.distance_meters),
            distance_km: metersToKm(data.distance_meters),
            duration_formatted: formatDuration(data.duration_ms),
          }));

        // Workout type distribution
        const typeMap = new Map<string, number>();
        for (const w of workouts) {
          const type = categorizeWorkout(w);
          typeMap.set(type, (typeMap.get(type) ?? 0) + 1);
        }
        const typeDistribution = Object.fromEntries(
          Array.from(typeMap.entries()).sort(([, a], [, b]) => b - a),
        );

        // Consistency: days with workouts / total days in range
        const activeDays = countDistinctDays(workouts.map((w) => w.completedAt));
        const totalDays = totalDaysInRange(date_from, date_to);
        const consistencyScore = Math.round((activeDays / totalDays) * 100);

        // Heart rate trends
        let heartRateSummary: { average_bpm: number; max_bpm: number; workouts_with_hr: number } | null = null;
        const hrWorkouts = workouts.filter((w) => w.heartRate != null);
        if (hrWorkouts.length > 0) {
          const avgHr = hrWorkouts.reduce((sum, w) => sum + w.heartRate!.avg, 0) / hrWorkouts.length;
          const maxHr = Math.max(...hrWorkouts.map((w) => w.heartRate!.max));
          heartRateSummary = {
            average_bpm: Math.round(avgHr),
            max_bpm: maxHr,
            workouts_with_hr: hrWorkouts.length,
          };
        }

        const result = {
          date_range: { from: date_from, to: date_to },
          total_workouts: workouts.length,
          total_duration_ms: totalDurationMs,
          total_duration_formatted: formatDuration(totalDurationMs),
          total_distance_miles: metersToMiles(totalDistanceMeters),
          total_distance_km: metersToKm(totalDistanceMeters),
          workouts_with_distance: workoutsWithDistance.length,

          average_pace_per_mile: avgPace != null ? formatPace(avgPace) : null,
          average_pace_min_per_mile: avgPace != null ? Math.round(avgPace * 100) / 100 : null,

          weekly_breakdown: weeklyBreakdown,
          workout_type_distribution: typeDistribution,

          consistency: {
            active_days: activeDays,
            total_days: totalDays,
            score_percent: consistencyScore,
          },

          heart_rate: heartRateSummary,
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
          content: [{ type: 'text' as const, text: `Error generating training summary: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
