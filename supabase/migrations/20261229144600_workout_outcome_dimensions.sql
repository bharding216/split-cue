-- ── Workout outcome: three independent dimensions ───────────────────
--
-- Previously, workout_completed vs workout_abandoned was overloaded for
-- three concerns: how the session ended, whether the athlete actually
-- exercised, and how much of the plan was covered.
--
-- The client now emits three separate metadata fields:
--   outcome        – how the session ended (completed | early_finish |
--                    discarded | interrupted | test_session)
--   qualifies      – boolean; did the athlete actually exercise?
--   completion_pct – 0-100+; how much of the prescribed plan was covered
--
-- The qualifying_runs view is updated to:
--   1. Trust the explicit `qualifies` boolean when present (new events).
--   2. Apply an absolute floor (≥ 10 min) alongside the relative
--      threshold (≥ 50 %) so long workouts stopped early still count.
--   3. Stop unconditionally trusting workout_completed events, which
--      previously let 19-second skip-throughs inflate retention metrics.

create or replace view public.qualifying_runs
with (security_invoker = true) as
with runs as (
  select
    e.id,
    e.anonymous_user_id,
    e.user_id,
    e.created_at,
    e.event_name,
    e.metadata,
    e.platform,
    e.country,
    e.app_version
  from events e
  where e.environment = 'production'
    and e.event_name in ('workout_completed', 'workout_abandoned')
    and not exists (
      select 1 from analytics_excluded_devices x
      where x.anonymous_user_id = e.anonymous_user_id
    )
    and case
      -- New events (v1.14+): trust the explicit qualifies boolean
      when e.metadata ? 'qualifies'
        then (e.metadata->>'qualifies')::boolean
      -- Legacy events without qualifies metadata: heuristic
      else
        e.event_name = 'workout_completed'
        or coalesce(
             (e.metadata->>'elapsed_ms')::numeric,
             coalesce((e.metadata->>'total_duration_ms')::numeric, 0)
           ) >= 600000
        or coalesce((e.metadata->>'completion_pct')::numeric, 0) >= 50
    end
)
select
  runs.*,
  row_number() over (partition by anonymous_user_id order by created_at)::int as run_number
from runs;
