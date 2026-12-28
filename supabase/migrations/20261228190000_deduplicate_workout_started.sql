-- Fix: deduplicate workout_started events.
--
-- Before this release, two code paths both fired workout_started:
--   1. Preview / library menu screens (lightweight, metadata has `source` key)
--   2. useWorkoutRunner.start() (authoritative, metadata has `workout_source` key)
--
-- The lightweight events are now renamed to workout_start_tapped in the app.
-- This migration renames the historical duplicates so dashboard queries that
-- count workout_started events are accurate retroactively.
--
-- Identification: the lightweight events have metadata->>'source' set to
-- 'preview' or 'library_menu' and do NOT have the 'workout_source' key that
-- the authoritative event always includes.

update events
set event_name = 'workout_start_tapped'
where event_name = 'workout_started'
  and metadata ? 'source'
  and metadata->>'source' in ('preview', 'library_menu')
  and not (metadata ? 'workout_source');
