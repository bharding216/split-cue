/**
 * Workout engagement analytics.
 *
 * Enriches the existing `workout_started` event with properties that
 * answer five key engagement questions:
 *
 *   1. How many users start a previously saved workout?
 *      → `creation_method = 'saved'` (already tracked)
 *      → `template_id` identifies the library workout
 *
 *   2. How many users save a workout and execute it on a subsequent day?
 *      → `days_since_template_created` > 0
 *      → `template_created_at` for absolute reference
 *
 *   3. How often users repeat workouts from history?
 *      → `creation_method = 'repeat'` (already tracked)
 *      → `days_since_original_run` for the gap
 *      → `original_run_completed_at` for absolute reference
 *
 *   4. How frequently calendar users execute their scheduled workouts?
 *      → `entry_point = 'calendar'` (already tracked)
 *      → `planned_date` for the scheduled date
 *      → `days_offset_from_planned` (0 = same day, negative = early)
 *
 *   5. Time from app open to starting a workout across each entry point?
 *      → `time_to_start_ms` + `entry_point` (already tracked)
 *      → `favorites` entry point now resolves correctly
 *
 * All properties are attached to the existing `workout_started` event.
 * No new events are needed — the admin dashboard queries one table.
 *
 * Example queries:
 *
 *   -- Saved-workout execution rate
 *   SELECT COUNT(DISTINCT anonymous_user_id)
 *   FROM events
 *   WHERE event_name = 'workout_started'
 *     AND metadata->>'creation_method' = 'saved';
 *
 *   -- Save-then-run-later users
 *   SELECT COUNT(DISTINCT anonymous_user_id)
 *   FROM events
 *   WHERE event_name = 'workout_started'
 *     AND metadata->>'creation_method' = 'saved'
 *     AND (metadata->>'days_since_template_created')::int > 0;
 *
 *   -- History repeat frequency
 *   SELECT COUNT(*), AVG((metadata->>'days_since_original_run')::float)
 *   FROM events
 *   WHERE event_name = 'workout_started'
 *     AND metadata->>'creation_method' = 'repeat';
 *
 *   -- Calendar execution rate (join with plan_workouts for denominator)
 *   SELECT COUNT(*)
 *   FROM events
 *   WHERE event_name = 'workout_started'
 *     AND metadata->>'entry_point' = 'calendar';
 *
 *   -- Time to start by entry point
 *   SELECT metadata->>'entry_point' AS entry_point,
 *          AVG((metadata->>'time_to_start_ms')::int) AS avg_ms,
 *          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (metadata->>'time_to_start_ms')::int) AS p50_ms
 *   FROM events
 *   WHERE event_name = 'workout_started'
 *   GROUP BY metadata->>'entry_point';
 */

import type { TempWorkoutMeta } from '../workout/tempWorkoutCache';
import type { SessionMeta } from '../hooks/useWorkoutRunner';

/** Today as YYYY-MM-DD in local time. */
function todayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Days between two epoch-ms timestamps, rounded to one decimal. */
function daysBetween(earlierMs: number, laterMs: number): number {
  return Math.round(((laterMs - earlierMs) / 86_400_000) * 10) / 10;
}

/** Days between a date string (YYYY-MM-DD) and today, as a signed integer. */
function daysOffsetFromToday(dateStr: string): number {
  const target = new Date(dateStr + 'T12:00:00');
  const today = new Date(todayDateKey() + 'T12:00:00');
  return Math.round((today.getTime() - target.getTime()) / 86_400_000);
}

/**
 * Build engagement properties to merge into `workout_started` metadata.
 *
 * Returns only the fields that are relevant for the given session's source,
 * so saved-workout fields don't appear on quick-start events, etc.
 */
export function buildEngagementProps(
  meta: SessionMeta | undefined,
  tempMeta: TempWorkoutMeta | undefined,
): Record<string, unknown> {
  const props: Record<string, unknown> = {};

  // ── Saved workout execution (metrics 1 & 2) ──
  if (tempMeta?.templateCreatedAt) {
    props.template_created_at = new Date(tempMeta.templateCreatedAt).toISOString();
    props.days_since_template_created = daysBetween(tempMeta.templateCreatedAt, Date.now());
  }

  // ── History repeat gap (metric 3) ──
  if (tempMeta?.originalRunCompletedAt) {
    props.original_run_completed_at = new Date(tempMeta.originalRunCompletedAt).toISOString();
    props.days_since_original_run = daysBetween(tempMeta.originalRunCompletedAt, Date.now());
  }

  // ── Calendar execution (metric 4) ──
  const plannedDate = tempMeta?.plannedDate ?? (meta?.planWorkoutId ? undefined : undefined);
  if (plannedDate) {
    props.planned_date = plannedDate;
    props.days_offset_from_planned = daysOffsetFromToday(plannedDate);
  }

  return props;
}
