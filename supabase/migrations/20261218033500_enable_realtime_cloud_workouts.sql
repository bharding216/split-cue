-- Enable Supabase Realtime for cloud_workouts so the app receives
-- live notifications when ChatGPT (or any external source) creates
-- a workout via the MCP server.
ALTER PUBLICATION supabase_realtime ADD TABLE cloud_workouts;
