-- Point workout lifecycle dashboard queries at workout_lifecycle_matches.
-- Starts are paired with terminal events by session id, with a legacy
-- workout/time-window fallback for historical rows that lack the identifier.
-- Production only, excluding analytics_excluded_devices.

drop function if exists workout_completion_stats(int);
create or replace function workout_completion_stats(num_days int default 7)
returns table(
  started_today int,
  completed_today int,
  started_period int,
  completed_period int,
  completion_rate numeric,
  unmatched_period int
) as $$
  with matched as (
    select
      m.start_event_id,
      m.started_at,
      m.ended_at,
      m.terminal_event_id,
      m.terminal_event_name
    from workout_lifecycle_matches m
    where m.environment = 'production'
      and m.anonymous_user_id not in (
        select anonymous_user_id from analytics_excluded_devices
      )
  ),
  counts as (
    select
      count(distinct start_event_id) filter (where started_at::date = current_date)::int as started_today,
      count(distinct terminal_event_id) filter (
        where ended_at::date = current_date
          and terminal_event_name = 'workout_completed'
      )::int as completed_today,
      count(distinct start_event_id) filter (
        where started_at > now() - (num_days || ' days')::interval
      )::int as started_period,
      count(distinct start_event_id) filter (
        where started_at > now() - (num_days || ' days')::interval
          and terminal_event_name = 'workout_completed'
      )::int as completed_period,
      count(distinct start_event_id) filter (
        where started_at > now() - (num_days || ' days')::interval
          and terminal_event_id is null
      )::int as unmatched_period
    from matched
  )
  select
    started_today,
    completed_today,
    started_period,
    completed_period,
    case
      when started_period = 0 then 0
      else round(completed_period::numeric / started_period::numeric * 100, 1)
    end as completion_rate,
    unmatched_period
  from counts;
$$ language sql security definer
   set search_path = public, pg_temp;

drop function if exists workouts_per_day(int);
create or replace function workouts_per_day(num_days int default 30)
returns table(date text, started int, completed int) as $$
  select
    to_char(d.day, 'YYYY-MM-DD') as date,
    (
      select count(distinct m.start_event_id)::int
      from workout_lifecycle_matches m
      where m.environment = 'production'
        and m.anonymous_user_id not in (
          select anonymous_user_id from analytics_excluded_devices
        )
        and m.started_at::date = d.day::date
    ) as started,
    (
      select count(distinct m.terminal_event_id)::int
      from workout_lifecycle_matches m
      where m.environment = 'production'
        and m.anonymous_user_id not in (
          select anonymous_user_id from analytics_excluded_devices
        )
        and m.ended_at::date = d.day::date
        and m.terminal_event_name = 'workout_completed'
    ) as completed
  from generate_series(
    current_date - (num_days - 1),
    current_date,
    '1 day'::interval
  ) as d(day)
  order by d.day;
$$ language sql security definer
   set search_path = public, pg_temp;

drop function if exists workouts_per_day_split(int);
create or replace function workouts_per_day_split(num_days int default 30)
returns table(
  date text,
  new_started int, returning_started int,
  new_completed int, returning_completed int
) as $$
  with first_open as (
    select anonymous_user_id, min(created_at)::date as first_date
    from events
    where event_name = 'app_opened'
    group by anonymous_user_id
  )
  select
    to_char(d.day, 'YYYY-MM-DD') as date,
    (
      select count(distinct m.start_event_id)::int
      from workout_lifecycle_matches m
      left join first_open fo on fo.anonymous_user_id = m.anonymous_user_id
      where m.environment = 'production'
        and m.anonymous_user_id not in (
          select anonymous_user_id from analytics_excluded_devices
        )
        and m.started_at::date = d.day::date
        and (fo.first_date = d.day::date or fo.first_date is null)
    ) as new_started,
    (
      select count(distinct m.start_event_id)::int
      from workout_lifecycle_matches m
      left join first_open fo on fo.anonymous_user_id = m.anonymous_user_id
      where m.environment = 'production'
        and m.anonymous_user_id not in (
          select anonymous_user_id from analytics_excluded_devices
        )
        and m.started_at::date = d.day::date
        and fo.first_date < d.day::date
    ) as returning_started,
    (
      select count(distinct m.terminal_event_id)::int
      from workout_lifecycle_matches m
      left join first_open fo on fo.anonymous_user_id = m.anonymous_user_id
      where m.environment = 'production'
        and m.anonymous_user_id not in (
          select anonymous_user_id from analytics_excluded_devices
        )
        and m.ended_at::date = d.day::date
        and m.terminal_event_name = 'workout_completed'
        and (fo.first_date = d.day::date or fo.first_date is null)
    ) as new_completed,
    (
      select count(distinct m.terminal_event_id)::int
      from workout_lifecycle_matches m
      left join first_open fo on fo.anonymous_user_id = m.anonymous_user_id
      where m.environment = 'production'
        and m.anonymous_user_id not in (
          select anonymous_user_id from analytics_excluded_devices
        )
        and m.ended_at::date = d.day::date
        and m.terminal_event_name = 'workout_completed'
        and fo.first_date < d.day::date
    ) as returning_completed
  from generate_series(
    current_date - (num_days - 1),
    current_date,
    '1 day'::interval
  ) as d(day)
  order by d.day;
$$ language sql security definer
   set search_path = public, pg_temp;

drop function if exists workout_new_returning_stats(int);
create or replace function workout_new_returning_stats(num_days int default 7)
returns table(
  new_started_today int, returning_started_today int,
  new_completed_today int, returning_completed_today int,
  new_started_period int, returning_started_period int,
  new_completed_period int, returning_completed_period int
) as $$
  with first_open as (
    select anonymous_user_id, min(created_at)::date as first_date
    from events
    where event_name = 'app_opened'
    group by anonymous_user_id
  ),
  matched as (
    select
      m.anonymous_user_id,
      m.started_at,
      m.ended_at,
      m.terminal_event_name,
      fo.first_date
    from workout_lifecycle_matches m
    left join first_open fo on fo.anonymous_user_id = m.anonymous_user_id
    where m.environment = 'production'
      and m.anonymous_user_id not in (
        select anonymous_user_id from analytics_excluded_devices
      )
      and (
        m.started_at > now() - (num_days || ' days')::interval
        or m.ended_at > now() - (num_days || ' days')::interval
      )
  )
  select
    count(*) filter (
      where started_at::date = current_date
        and (first_date = current_date or first_date is null)
    )::int as new_started_today,
    count(*) filter (
      where started_at::date = current_date
        and first_date < current_date
    )::int as returning_started_today,
    count(*) filter (
      where ended_at::date = current_date
        and terminal_event_name = 'workout_completed'
        and (first_date = current_date or first_date is null)
    )::int as new_completed_today,
    count(*) filter (
      where ended_at::date = current_date
        and terminal_event_name = 'workout_completed'
        and first_date < current_date
    )::int as returning_completed_today,
    count(*) filter (
      where started_at > now() - (num_days || ' days')::interval
        and (first_date = started_at::date or first_date is null)
    )::int as new_started_period,
    count(*) filter (
      where started_at > now() - (num_days || ' days')::interval
        and first_date < started_at::date
    )::int as returning_started_period,
    count(*) filter (
      where started_at > now() - (num_days || ' days')::interval
        and terminal_event_name = 'workout_completed'
        and (first_date = started_at::date or first_date is null)
    )::int as new_completed_period,
    count(*) filter (
      where started_at > now() - (num_days || ' days')::interval
        and terminal_event_name = 'workout_completed'
        and first_date < started_at::date
    )::int as returning_completed_period
  from matched;
$$ language sql security definer
   set search_path = public, pg_temp;

revoke execute on function workout_completion_stats(int) from public, anon, authenticated;
revoke execute on function workouts_per_day(int) from public, anon, authenticated;
revoke execute on function workouts_per_day_split(int) from public, anon, authenticated;
revoke execute on function workout_new_returning_stats(int) from public, anon, authenticated;

grant execute on function workout_completion_stats(int) to service_role;
grant execute on function workouts_per_day(int) to service_role;
grant execute on function workouts_per_day_split(int) to service_role;
grant execute on function workout_new_returning_stats(int) to service_role;
