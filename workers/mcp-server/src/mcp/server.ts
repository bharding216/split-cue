/**
 * MCP server setup with Streamable HTTP transport.
 *
 * Creates a stateless McpServer with read tools (list, get, compare,
 * summary) and an optional write tool (create_workout, gated by the
 * workouts:write scope). Each request gets a fresh server instance.
 * JWT auth is verified before any tool call executes.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Env } from '../index';
import { verifyAccessToken, type McpTokenPayload } from '../auth/jwt';
import { registerListWorkouts } from './tools/listWorkouts';
import { registerGetWorkout } from './tools/getWorkout';
import { registerCompareWorkouts } from './tools/compareWorkouts';
import { registerGetTrainingSummary } from './tools/getTrainingSummary';
import { registerCreateWorkout } from './tools/createWorkout';
import { registerGetProfile } from './tools/getProfile';
import { touchConnectionUsage } from '../data/supabase';

/** Extract and verify the Bearer token from the Authorization header. */
async function authenticate(request: Request, env: Env): Promise<McpTokenPayload | null> {
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice(7);
  return verifyAccessToken(token, env.MCP_ORIGIN, env.JWT_SIGNING_SECRET);
}

/** Handle incoming MCP requests at /mcp. */
export async function handleMcp(request: Request, env: Env): Promise<Response> {
  // Verify authentication
  const tokenPayload = await authenticate(request, env);
  if (!tokenPayload) {
    return new Response(
      JSON.stringify({ error: 'Unauthorized' }),
      {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer resource_metadata="${env.MCP_ORIGIN}/.well-known/oauth-protected-resource", scope="workouts:read workouts:write"`,
        },
      },
    );
  }

  // Create a fresh McpServer and transport per request (stateless)
  const server = new McpServer(
    { name: 'splitcue', version: '1.0.0' },
    {
      capabilities: {
        tools: {},
      },
      instructions: [
        'SplitCue MCP server provides access to a runner\'s workout data.',
        'Use list_workouts to browse recent runs, get_workout for full detail on a single run,',
        'compare_workouts to analyze trends across multiple runs, and get_training_summary',
        'for aggregate stats over a date range.',
        'If the user has granted workouts:write scope, use create_workout to build a new',
        'structured workout in their SplitCue library. The workout syncs to their app automatically.',
        'All data comes from the authenticated user\'s SplitCue account.',
        'IMPORTANT: Each workout has two time values.',
        'elapsed_time is the total wall-clock time from start to finish, including any pauses.',
        'active_time is the sum of interval split durations, excluding paused time.',
        'Average pace is calculated from active running time only.',
        'Use active_time (not elapsed_time) when computing or verifying pace from duration and distance.',
        'Pace is reported in minutes per mile and minutes per km.',
        'Distance is reported in both miles and kilometers.',
        'Missing data is returned as null, never as zero.',
        'HEART RATE DATA: get_workout returns three layers of heart rate information when a monitor was used.',
        'heart_rate_summary has overall average and max BPM.',
        'heart_rate_zones has time spent in each of five training zones (Recovery, Easy, Moderate, Hard, Maximum)',
        'with durations and percentages; zones are computed from the standard 5-zone model using the workout\'s',
        'observed max HR — the athlete may have custom zone boundaries in SplitCue that differ slightly.',
        'heart_rate_data has actual BPM readings sampled every 15 seconds throughout the workout,',
        'useful for analyzing effort patterns, cardiac drift, warmup/cooldown behavior, and interval response.',
        'Each split also includes per-interval average and max heart rate.',
      ].join(' '),
    },
  );

  // Register all tools, passing env and the authenticated user ID
  const userId = tokenPayload.sub;
  const scopes = tokenPayload.scope.split(' ').filter(Boolean);
  registerGetProfile(server, env, userId);
  registerListWorkouts(server, env, userId);
  registerGetWorkout(server, env, userId);
  registerCompareWorkouts(server, env, userId);
  registerGetTrainingSummary(server, env, userId);
  registerCreateWorkout(server, env, userId, scopes);

  // Create stateless transport with JSON responses (no SSE streaming)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode
    enableJsonResponse: true,
  });

  await server.connect(transport);

  // Handle the request
  const response = await transport.handleRequest(request, {
    authInfo: {
      token: tokenPayload.sub,
      clientId: 'chatgpt',
      scopes: tokenPayload.scope.split(' '),
    },
  });

  // Update last_used_at on the user's connection (fire-and-forget).
  // Uses user_id to find the active connection rather than the refresh hash.
  touchConnectionUsage(env, userId).catch((err) => {
    console.warn('Failed to update last_used_at:', err);
  });

  // Clean up
  await server.close();

  return response;
}
