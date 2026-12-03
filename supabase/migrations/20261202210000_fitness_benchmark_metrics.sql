-- ── Fitness Benchmark Metrics ───────────────────────────────
-- Four key metrics for the admin dashboard: activation rate (48h),
-- week-1 & week-4 cohort retention, qualified workout completion
-- rate, and WAR (Weekly Active Runners) stickiness.

-- 1. Activation Rate (Time-to-Value)
-- % of new installs who complete at least one qualifying run within
-- 48 hours of their first app_opened event. Only counts installs
-- that are at least 48 hours old so incomplete windows are excluded.
-- Uses a pre-aggregated join instead of correlated EXISTS to avoid
-- repeated sequential scans of the events table.
drop function if exists activation_rate_48h(int);
create or replace function activation_rate_48h(num_days int default 30)
returns table(installs int, activated int, activation_pct numeric) as $$
  with new_installs as (
    select anonymous_user_id,
           min(created_at) as installed_at
    from events
    where event_name = 'app_opened'
      and environment = 'production'
      and created_at > now() - interval '90 days'
      and anonymous_user_id not in (
        select anonymous_user_id from analytics_excluded_devices
      )
    group by anonymous_user_id
    having min(created_at) > now() - (num_days || ' days')::interval
       and min(created_at) <= now() - interval '48 hours'
  ),
  first_qualifying_run as (
    select e.anonymous_user_id,
           min(e.created_at) as first_run_at
    from events e
    where e.environment = 'production'
      and e.event_name in ('workout_completed', 'workout_abandoned')
      and e.created_at > now() - (num_days || ' days')::interval
      and (
        e.event_name = 'workout_completed'
        or case
          when e.metadata ? 'qualifies' then (e.metadata->>'qualifies')::boolean
          else coalesce((e.metadata->>'completion_pct')::numeric, 0) >= 50
            or (
              coalesce((e.metadata->>'completion_pct')::numeric, 0) = 0
              and coalesce((e.metadata->>'elapsed_ms')::numeric, 0) >= 600000
            )
        end
      )
    group by e.anonymous_user_id
  )
  select
    count(*)::int as installs,
    count(fq.anonymous_user_id)::int as activated,
    case when count(*) = 0 then 0 else round(
      count(fq.anonymous_user_id)::numeric
        / count(*)::numeric * 100, 1
    ) end as activation_pct
  from new_installs ni
  left join first_qualifying_run fq
    on fq.anonymous_user_id = ni.anonymous_user_id
    and fq.first_run_at <= ni.installed_at + interval '48 hours';
$$ language sql security definer set search_path = public;

-- 2. Cohort Retention (Week-1 and Week-4)
-- Week-1 cohort: installs 8–14 days ago → started a workout days 1–7.
-- Week-4 cohort: installs 35–42 days ago → started a workout days 22–28.
-- Cohort windows are shifted back so the measurement period has fully elapsed.
drop function if exists cohort_retention_weekly();
create or replace function cohort_retention_weekly()
returns table(
  week1_cohort_size int,
  week1_active int,
  week1_pct numeric,
  week4_cohort_size int,
  week4_active int,
  week4_pct numeric
) as $$
  with first_opens as (
    select anonymous_user_id, min(created_at) as installed_at
    from events
    where event_name = 'app_opened'
      and environment = 'production'
      and anonymous_user_id not in (
        select anonymous_user_id from analytics_excluded_devices
      )
    group by anonymous_user_id
  ),
  w1 as (
    select anonymous_user_id, installed_at
    from first_opens
    where installed_at between now() - interval '14 days'
                          and now() - interval '8 days'
  ),
  w1_active as (
    select count(*)::int as n
    from w1 w
    where exists (
      select 1 from events e
      where e.anonymous_user_id = w.anonymous_user_id
        and e.event_name in ('workout_started', 'workout_completed')
        and e.environment = 'production'
        and e.created_at between w.installed_at + interval '1 day'
                              and w.installed_at + interval '8 days'
    )
  ),
  w4 as (
    select anonymous_user_id, installed_at
    from first_opens
    where installed_at between now() - interval '42 days'
                          and now() - interval '35 days'
  ),
  w4_active as (
    select count(*)::int as n
    from w4 w
    where exists (
      select 1 from events e
      where e.anonymous_user_id = w.anonymous_user_id
        and e.event_name in ('workout_started', 'workout_completed')
        and e.environment = 'production'
        and e.created_at between w.installed_at + interval '22 days'
                              and w.installed_at + interval '29 days'
    )
  )
  select
    (select count(*) from w1)::int   as week1_cohort_size,
    (select n from w1_active)        as week1_active,
    case when (select count(*) from w1) = 0 then 0 else round(
      (select n from w1_active)::numeric
        / (select count(*) from w1)::numeric * 100, 1
    ) end                            as week1_pct,
    (select count(*) from w4)::int   as week4_cohort_size,
    (select n from w4_active)        as week4_active,
    case when (select count(*) from w4) = 0 then 0 else round(
      (select n from w4_active)::numeric
        / (select count(*) from w4)::numeric * 100, 1
    ) end                            as week4_pct;
$$ language sql security definer set search_path = public;

-- 3. Workout Completion Rate (Qualified)
-- workout_completed ÷ (workout_completed + workout_abandoned), excluding
-- runs that lasted under 2 minutes (120 000 ms) to filter accidental starts.
drop function if exists workout_completion_rate_qualified(int);
create or replace function workout_completion_rate_qualified(num_days int default 7)
returns table(
  qualified_ended int,
  qualified_completions int,
  completion_pct numeric
) as $$
  with ended as (
    select
      e.event_name,
      coalesce(
        (e.metadata->>'total_duration_ms')::numeric,
        (e.metadata->>'elapsed_ms')::numeric,
        0
      ) as elapsed_ms
    from events e
    where e.environment = 'production'
      and e.event_name in ('workout_completed', 'workout_abandoned')
      and e.created_at > now() - (num_days || ' days')::interval
      and e.anonymous_user_id not in (
        select anonymous_user_id from analytics_excluded_devices
      )
  ),
  qualified as (
    select event_name from ended where elapsed_ms >= 120000
  )
  select
    count(*)::int as qualified_ended,
    count(*) filter (where event_name = 'workout_completed')::int
      as qualified_completions,
    case when count(*) = 0 then 0 else round(
      count(*) filter (where event_name = 'workout_completed')::numeric
        / count(*)::numeric * 100, 1
    ) end as completion_pct
  from qualified;
$$ language sql security definer set search_path = public;

-- 4. WAR (Weekly Active Runners) Stickiness
-- % of active runners who logged 2+ qualifying runs per week.
-- Also identifies "paywall-ready" users: 2+ runs/wk for 3+ consecutive weeks.
drop function if exists war_stickiness(int);
create or replace function war_stickiness(num_weeks int default 8)
returns table(
  active_runners int,
  multi_run_runners int,
  stickiness_pct numeric,
  consecutive_3wk_runners int
) as $$
  with weekly_runs as (
    select
      q.anonymous_user_id,
      date_trunc('week', q.created_at)::date as week_start,
      count(*) as runs
    from qualifying_runs q
    where q.created_at > now() - (num_weeks || ' weeks')::interval
    group by q.anonymous_user_id, date_trunc('week', q.created_at)::date
  ),
  multi_weeks as (
    select
      anonymous_user_id,
      week_start,
      row_number() over (
        partition by anonymous_user_id order by week_start
      ) as rn
    from weekly_runs
    where runs >= 2
  ),
  streaks as (
    select anonymous_user_id, count(*) as streak_len
    from (
      select anonymous_user_id,
             (week_start - (rn * 7)::int) as grp
      from multi_weeks
    ) grouped
    group by anonymous_user_id, grp
    having count(*) >= 3
  )
  select
    (select count(distinct anonymous_user_id)
       from weekly_runs)::int              as active_runners,
    (select count(distinct anonymous_user_id)
       from weekly_runs where runs >= 2)::int as multi_run_runners,
    case when (select count(distinct anonymous_user_id) from weekly_runs) = 0
      then 0 else round(
        (select count(distinct anonymous_user_id)
           from weekly_runs where runs >= 2)::numeric
        / (select count(distinct anonymous_user_id)
             from weekly_runs)::numeric * 100, 1
      )
    end                                    as stickiness_pct,
    (select count(distinct anonymous_user_id)
       from streaks)::int                  as consecutive_3wk_runners;
$$ language sql security definer set search_path = public;

-- ── Access Control ──────────────────────────────────────────
-- Only the admin dashboard's service-role client may call these.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'activation_rate_48h(int)',
    'cohort_retention_weekly()',
    'workout_completion_rate_qualified(int)',
    'war_stickiness(int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end;
$$;
