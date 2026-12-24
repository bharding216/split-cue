-- ── Pre-Workout UX Metrics ───────────────────────────────────
-- Dashboard cards for usability analytics: time-to-start, screens
-- visited, config abandonment, screen errors, and new-user first
-- workout completion rate.

-- 1. Time from app open to workout start
-- Uses the time_to_start_ms field that the app now attaches to
-- workout_started events. Returns median and p75/p90 for the period.
drop function if exists time_to_start_stats(int);
create or replace function time_to_start_stats(num_days int default 30)
returns table(
  median_ms numeric,
  p75_ms numeric,
  p90_ms numeric,
  sample_count int
) as $$
  with starts as (
    select (e.metadata->>'time_to_start_ms')::numeric as ms
    from events e
    where e.environment = 'production'
      and e.event_name = 'workout_started'
      and e.metadata ? 'time_to_start_ms'
      and (e.metadata->>'time_to_start_ms')::numeric > 0
      and (e.metadata->>'time_to_start_ms')::numeric < 3600000
      and e.created_at > now() - (num_days || ' days')::interval
      and not exists (
        select 1 from analytics_excluded_devices x
        where x.anonymous_user_id = e.anonymous_user_id
      )
  )
  select
    round(percentile_cont(0.5) within group (order by ms)::numeric, 0) as median_ms,
    round(percentile_cont(0.75) within group (order by ms)::numeric, 0) as p75_ms,
    round(percentile_cont(0.9) within group (order by ms)::numeric, 0) as p90_ms,
    count(*)::int as sample_count
  from starts;
$$ language sql security definer set search_path = public;

-- 2. Screens visited before starting a workout
-- Uses the screens_before_start field on workout_started events.
drop function if exists screens_before_start_stats(int);
create or replace function screens_before_start_stats(num_days int default 30)
returns table(
  median_screens numeric,
  p75_screens numeric,
  p90_screens numeric,
  sample_count int
) as $$
  with starts as (
    select (e.metadata->>'screens_before_start')::numeric as n
    from events e
    where e.environment = 'production'
      and e.event_name = 'workout_started'
      and e.metadata ? 'screens_before_start'
      and e.created_at > now() - (num_days || ' days')::interval
      and not exists (
        select 1 from analytics_excluded_devices x
        where x.anonymous_user_id = e.anonymous_user_id
      )
  )
  select
    round(percentile_cont(0.5) within group (order by n)::numeric, 1) as median_screens,
    round(percentile_cont(0.75) within group (order by n)::numeric, 1) as p75_screens,
    round(percentile_cont(0.9) within group (order by n)::numeric, 1) as p90_screens,
    count(*)::int as sample_count
  from starts;
$$ language sql security definer set search_path = public;

-- 3. Workout configuration abandonment rate
-- Users who entered configure but left without starting, over total
-- configure entries. Uses the workout_config_abandoned event.
drop function if exists config_abandonment_stats(int);
create or replace function config_abandonment_stats(num_days int default 30)
returns table(
  config_entries int,
  config_starts int,
  config_abandons int,
  abandonment_rate numeric,
  median_time_in_config_ms numeric
) as $$
  with period_events as (
    select
      e.anonymous_user_id,
      e.event_name,
      e.metadata,
      e.created_at
    from events e
    where e.environment = 'production'
      and e.event_name in ('workout_started', 'workout_config_abandoned')
      and e.created_at > now() - (num_days || ' days')::interval
      and not exists (
        select 1 from analytics_excluded_devices x
        where x.anonymous_user_id = e.anonymous_user_id
      )
  ),
  counts as (
    select
      (select count(*) from period_events
        where event_name = 'workout_started')::int
        + (select count(*) from period_events
           where event_name = 'workout_config_abandoned')::int
        as entries,
      (select count(*) from period_events
        where event_name = 'workout_started')::int as starts,
      (select count(*) from period_events
        where event_name = 'workout_config_abandoned')::int as abandons
  ),
  dwell as (
    select percentile_cont(0.5) within group (
      order by (metadata->>'time_in_config_ms')::numeric
    ) as median_ms
    from period_events
    where event_name = 'workout_config_abandoned'
      and metadata ? 'time_in_config_ms'
  )
  select
    c.entries,
    c.starts,
    c.abandons,
    case when c.entries = 0 then 0
      else round(c.abandons::numeric / c.entries * 100, 1) end,
    coalesce(d.median_ms, 0)
  from counts c, dwell d;
$$ language sql security definer set search_path = public;

-- 4. New-user first workout completion rate
-- Of new users (first app_opened in the last N days), how many
-- successfully completed their first workout (not just started it).
drop function if exists new_user_first_completion(int);
create or replace function new_user_first_completion(num_days int default 30)
returns table(
  new_users int,
  started_first int,
  completed_first int,
  start_rate numeric,
  completion_rate numeric
) as $$
  with new_installs as (
    select anonymous_user_id,
           min(created_at) as installed_at
    from events
    where event_name = 'app_opened'
      and environment = 'production'
      and anonymous_user_id not in (
        select anonymous_user_id from analytics_excluded_devices
      )
    group by anonymous_user_id
    having min(created_at) > now() - (num_days || ' days')::interval
       and min(created_at) <= now() - interval '24 hours'
  ),
  first_start as (
    select distinct ni.anonymous_user_id
    from new_installs ni
    where exists (
      select 1 from events e
      where e.anonymous_user_id = ni.anonymous_user_id
        and e.event_name = 'workout_started'
        and e.environment = 'production'
    )
  ),
  first_complete as (
    select distinct ni.anonymous_user_id
    from new_installs ni
    where exists (
      select 1 from qualifying_runs q
      where q.anonymous_user_id = ni.anonymous_user_id
    )
  )
  select
    (select count(*) from new_installs)::int as new_users,
    (select count(*) from first_start)::int as started_first,
    (select count(*) from first_complete)::int as completed_first,
    case when (select count(*) from new_installs) = 0 then 0
      else round(
        (select count(*) from first_start)::numeric
          / (select count(*) from new_installs)::numeric * 100, 1
      ) end as start_rate,
    case when (select count(*) from new_installs) = 0 then 0
      else round(
        (select count(*) from first_complete)::numeric
          / (select count(*) from new_installs)::numeric * 100, 1
      ) end as completion_rate;
$$ language sql security definer set search_path = public;

-- 5. Screen error rate
-- Counts app_error events (if tracked) for dashboard awareness.
-- Falls back to workout_session_orphaned + edge_function_retry as
-- a proxy for errors the user experienced.
drop function if exists screen_error_stats(int);
create or replace function screen_error_stats(num_days int default 30)
returns table(
  total_errors int,
  unique_devices int,
  errors_per_dau numeric,
  edge_retries int,
  orphaned_sessions int
) as $$
  with period as (
    select
      e.anonymous_user_id,
      e.event_name
    from events e
    where e.environment = 'production'
      and e.event_name in ('app_error', 'edge_function_retry', 'workout_session_orphaned')
      and e.created_at > now() - (num_days || ' days')::interval
      and not exists (
        select 1 from analytics_excluded_devices x
        where x.anonymous_user_id = e.anonymous_user_id
      )
  ),
  dau as (
    select count(distinct anonymous_user_id)::numeric as n
    from events
    where event_name = 'app_opened'
      and environment = 'production'
      and created_at > now() - (num_days || ' days')::interval
  )
  select
    count(*)::int as total_errors,
    count(distinct anonymous_user_id)::int as unique_devices,
    case when (select n from dau) = 0 then 0
      else round(count(*)::numeric / (select n from dau), 2) end,
    count(*) filter (where event_name = 'edge_function_retry')::int,
    count(*) filter (where event_name = 'workout_session_orphaned')::int
  from period;
$$ language sql security definer set search_path = public;

-- ── Access Control ──────────────────────────────────────────
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'time_to_start_stats(int)',
    'screens_before_start_stats(int)',
    'config_abandonment_stats(int)',
    'new_user_first_completion(int)',
    'screen_error_stats(int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end;
$$;
