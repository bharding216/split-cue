-- Workout lifecycle session matching.
--
-- Historical events remain valid. This migration does not rewrite production
-- rows. New client builds attach `workout_session_id` to execution start,
-- recovery, and terminal events. Starts that lack the identifier are still
-- paired with a later terminal event for the same device and workout.
--
-- `qualifying_runs` is unchanged here: 1.14 already trusts metadata.qualifies
-- and keeps a legacy heuristic for older events.

create or replace view public.workout_lifecycle_matches
with (security_invoker = true) as
with starts as (
  select
    e.id as start_event_id,
    e.anonymous_user_id,
    e.user_id,
    e.created_at as started_at,
    e.app_version,
    e.environment,
    e.metadata,
    e.metadata->>'workout_session_id' as workout_session_id,
    e.metadata->>'workout_id' as workout_id,
    lead(e.created_at) over (
      partition by e.anonymous_user_id, coalesce(e.metadata->>'workout_id', '')
      order by e.created_at
    ) as next_started_at
  from events e
  where e.event_name = 'workout_started'
),
terminals as (
  select
    e.id as terminal_event_id,
    e.anonymous_user_id,
    e.created_at as ended_at,
    e.event_name,
    e.metadata,
    e.metadata->>'workout_session_id' as workout_session_id,
    e.metadata->>'workout_id' as workout_id
  from events e
  where e.event_name in ('workout_completed', 'workout_abandoned', 'workout_discarded')
)
select
  s.start_event_id,
  t.terminal_event_id,
  s.anonymous_user_id,
  s.user_id,
  s.started_at,
  t.ended_at,
  s.app_version,
  s.environment,
  s.workout_id,
  coalesce(s.workout_session_id, t.workout_session_id) as workout_session_id,
  case
    when t.terminal_event_id is null then null
    when s.workout_session_id is not null and t.workout_session_id is not null
      then 'session_id'
    else 'legacy_workout_window'
  end as match_method,
  t.event_name as terminal_event_name,
  t.metadata as terminal_metadata
from starts s
left join terminals t
  on t.anonymous_user_id = s.anonymous_user_id
 and (
   (
     s.workout_session_id is not null
     and t.workout_session_id = s.workout_session_id
   )
   or (
     (s.workout_session_id is null or t.workout_session_id is null)
     and t.workout_id is not distinct from s.workout_id
     and t.ended_at >= s.started_at
     and (s.next_started_at is null or t.ended_at < s.next_started_at)
   )
 );

revoke all on public.workout_lifecycle_matches from public, anon, authenticated;
grant select on public.workout_lifecycle_matches to service_role;
