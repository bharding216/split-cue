-- Add active_users to training_calendar_stats so the admin dashboard can show
-- calendar adoption rate (viewers / active users) and view-only rate.

drop function if exists training_calendar_stats(int);
create or replace function training_calendar_stats(num_days int default 30)
returns table(
  viewers int,
  viewers_with_action int,
  workouts_added int,
  workouts_added_picker int,
  workouts_added_voice int,
  workouts_started int,
  workouts_edited int,
  workouts_removed int,
  workouts_moved int,
  runs_viewed int,
  runs_repeated int,
  unique_adders int,
  unique_starters int,
  active_users int
) as $$
  with e as (
    select anonymous_user_id, event_name, metadata
    from events
    where event_name like 'training_%'
      and created_at > now() - (num_days || ' days')::interval
  )
  select
    (select count(distinct anonymous_user_id) from e
      where event_name = 'training_screen_viewed')::int as viewers,
    (select count(distinct anonymous_user_id) from e
      where event_name <> 'training_screen_viewed'
        and event_name <> 'training_view_mode_changed')::int as viewers_with_action,
    (select count(*) from e where event_name = 'training_workout_added')::int as workouts_added,
    (select count(*) from e where event_name = 'training_workout_added'
      and metadata->>'source' = 'picker')::int as workouts_added_picker,
    (select count(*) from e where event_name = 'training_workout_added'
      and metadata->>'source' = 'voice_builder')::int as workouts_added_voice,
    (select count(*) from e where event_name = 'training_workout_started')::int as workouts_started,
    (select count(*) from e where event_name = 'training_workout_edited')::int as workouts_edited,
    (select count(*) from e where event_name = 'training_workout_removed')::int as workouts_removed,
    (select count(*) from e where event_name = 'training_workout_moved')::int as workouts_moved,
    (select count(*) from e where event_name = 'training_run_viewed')::int as runs_viewed,
    (select count(*) from e where event_name = 'training_run_repeated')::int as runs_repeated,
    (select count(distinct anonymous_user_id) from e
      where event_name = 'training_workout_added')::int as unique_adders,
    (select count(distinct anonymous_user_id) from e
      where event_name = 'training_workout_started')::int as unique_starters,
    (select count(distinct anonymous_user_id) from events
      where event_name = 'app_opened'
        and created_at > now() - (num_days || ' days')::interval)::int as active_users;
$$ language sql security definer set search_path = public, pg_temp;

-- Lock down access
revoke execute on function training_calendar_stats(int) from public, anon, authenticated;
grant execute on function training_calendar_stats(int) to service_role;
