/**
 * Supabase service-role client for the MCP server.
 *
 * Uses the service-role key to bypass RLS, but enforces user_id filtering
 * in every query based on the authenticated JWT sub claim.
 */

import type { Env } from '../index';

/** Minimal row shapes matching the Supabase tables. */

export interface CloudHistoryRow {
  id: string;
  user_id: string;
  history_id: string;
  data: CompletedWorkoutData;
  completed_at: string;
  deleted_at: string | null;
}

export interface CloudWorkoutRow {
  id: string;
  user_id: string;
  workout_id: string;
  data: WorkoutDefinitionData;
  updated_at: string;
  deleted_at: string | null;
}

export interface HrSamplesRow {
  user_id: string;
  history_id: string;
  encoding_version: number;
  sample_count: number;
  samples: EncodedHeartRate;
  created_at: string;
}

/** Compact encoding stored in workout_hr_samples.samples (JSONB). */
export interface EncodedHeartRate {
  v: number;
  /** Wall-clock time of the first reading (epoch ms). */
  startTs: number;
  /** Delta workout-time (ms) since the previous reading. */
  t: number[];
  /** Delta wall-clock time (ms) since the previous reading. */
  ts: number[];
  bpm: number[];
}

/** One decoded heart rate reading. */
export interface DecodedHrSample {
  /** Workout time excluding pauses (ms). */
  t: number;
  /** Wall-clock time (epoch ms). */
  ts: number;
  bpm: number;
}

/** Decode the delta-encoded samples into absolute timestamps. */
export function decodeHeartRate(encoded: EncodedHeartRate): DecodedHrSample[] | null {
  if (encoded.v !== 1) return null;
  if (
    !Array.isArray(encoded.t) ||
    !Array.isArray(encoded.ts) ||
    !Array.isArray(encoded.bpm)
  ) return null;
  if (encoded.t.length !== encoded.bpm.length || encoded.ts.length !== encoded.bpm.length) return null;

  const samples: DecodedHrSample[] = [];
  let t = 0;
  let ts = encoded.startTs ?? 0;
  for (let i = 0; i < encoded.bpm.length; i++) {
    t += encoded.t[i];
    ts += encoded.ts[i];
    samples.push({ t, ts, bpm: encoded.bpm[i] });
  }
  return samples;
}

/** Shape of CompletedWorkout stored as JSONB in cloud_history.data */
export interface CompletedWorkoutData {
  id: string;
  workoutId: string;
  workoutName: string;
  completedAt: number;
  updatedAt?: number;
  totalDurationMs: number;
  splits?: IntervalSplitData[];
  totalDistanceMeters?: number;
  route?: unknown[];
  tags?: string[];
  notes?: string;
  stravaActivityId?: number;
  configuration?: WorkoutDefinitionData;
  templateId?: string;
  planWorkoutId?: string;
  quickStartType?: string;
  weather?: RunWeatherData;
  heartRate?: WorkoutHeartRateData;
}

export interface IntervalSplitData {
  label: string;
  type: string;
  plannedDurationSec: number;
  actualDurationMs: number;
  distanceMeters: number | null;
  avgPaceMinPerMile: number | null;
  avgPaceMinPerKm: number | null;
  targetPace?: number;
  targetHeartRate?: number;
  effort?: number;
  segmentType?: string;
  startElapsedMs?: number;
  endElapsedMs?: number;
  avgHr?: number;
  maxHr?: number;
  hrRecoveryDrop?: number;
}

export interface RunWeatherData {
  conditionCode: string;
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windSpeedKph: number;
  windGustKph?: number;
  precipitationMmPerHour: number;
  uvIndex: number;
  daylight: boolean;
  observedAt: number;
}

export interface WorkoutHeartRateData {
  avg: number;
  max: number;
  deviceName?: string;
  sampleCount?: number;
}

/** Shape of WorkoutDefinition stored as JSONB in cloud_workouts.data */
export interface WorkoutDefinitionData {
  id: string;
  name: string;
  blocks: WorkoutBlockData[];
  targetDistanceMeters?: number;
  category?: string;
  /** Where this workout came from: 'chatgpt', 'ai_voice', 'imported', etc. */
  origin?: string;
  createdAt: number;
  updatedAt: number;
}

export interface WorkoutBlockData {
  id: string;
  blockType: 'segment' | 'repeat';
  segmentType?: string;
  label?: string;
  target?: { type: string; durationSeconds?: number; distanceMeters?: number };
  intensity?: string;
  effort?: number;
  targetPace?: number;
  targetHeartRate?: number;
  repetitions?: number;
  name?: string;
  blocks?: WorkoutBlockData[];
}

/** PostgREST query helper. */
async function query<T>(
  env: Env,
  table: string,
  params: URLSearchParams,
): Promise<T[]> {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase query failed (${res.status}): ${text}`);
  }
  return res.json() as Promise<T[]>;
}

/** Fetch completed workouts for a user, ordered by completed_at desc. */
export async function fetchHistory(
  env: Env,
  userId: string,
  opts: {
    limit?: number;
    offset?: number;
    dateFrom?: string;
    dateTo?: string;
    workoutType?: string;
  } = {},
): Promise<CloudHistoryRow[]> {
  const params = new URLSearchParams();
  params.set('user_id', `eq.${userId}`);
  params.set('deleted_at', 'is.null');
  params.set('order', 'completed_at.desc');
  params.set('limit', String(opts.limit ?? 10));
  if (opts.offset) params.set('offset', String(opts.offset));
  if (opts.dateFrom) params.set('completed_at', `gte.${opts.dateFrom}`);
  if (opts.dateTo) {
    const key = opts.dateFrom ? 'completed_at@2' : 'completed_at';
    // PostgREST supports multiple filters via `and` syntax
    if (opts.dateFrom) {
      params.delete('completed_at');
      params.set('and', `(completed_at.gte.${opts.dateFrom},completed_at.lte.${opts.dateTo})`);
    } else {
      params.set('completed_at', `lte.${opts.dateTo}`);
    }
  }
  params.set('select', 'id,user_id,history_id,data,completed_at,deleted_at');

  const rows = await query<CloudHistoryRow>(env, 'cloud_history', params);

  if (opts.workoutType) {
    return rows.filter((r) => categorizeWorkout(r.data) === opts.workoutType);
  }
  return rows;
}

/** Fetch a single completed workout by history_id. */
export async function fetchHistoryById(
  env: Env,
  userId: string,
  historyId: string,
): Promise<CloudHistoryRow | null> {
  const params = new URLSearchParams();
  params.set('user_id', `eq.${userId}`);
  params.set('history_id', `eq.${historyId}`);
  params.set('deleted_at', 'is.null');
  params.set('select', 'id,user_id,history_id,data,completed_at,deleted_at');
  params.set('limit', '1');

  const rows = await query<CloudHistoryRow>(env, 'cloud_history', params);
  return rows[0] ?? null;
}

/** Fetch the workout definition for a given workout_id. */
export async function fetchWorkoutDefinition(
  env: Env,
  userId: string,
  workoutId: string,
): Promise<CloudWorkoutRow | null> {
  const params = new URLSearchParams();
  params.set('user_id', `eq.${userId}`);
  params.set('workout_id', `eq.${workoutId}`);
  params.set('deleted_at', 'is.null');
  params.set('select', 'id,user_id,workout_id,data,updated_at,deleted_at');
  params.set('limit', '1');

  const rows = await query<CloudWorkoutRow>(env, 'cloud_workouts', params);
  return rows[0] ?? null;
}

/** Fetch heart rate samples for a completed workout. */
export async function fetchHrSamples(
  env: Env,
  userId: string,
  historyId: string,
): Promise<HrSamplesRow | null> {
  const params = new URLSearchParams();
  params.set('user_id', `eq.${userId}`);
  params.set('history_id', `eq.${historyId}`);
  params.set('select', 'user_id,history_id,encoding_version,sample_count,samples,created_at');
  params.set('limit', '1');

  const rows = await query<HrSamplesRow>(env, 'workout_hr_samples', params);
  return rows[0] ?? null;
}

/** Categorize a workout based on its data. */
export function categorizeWorkout(data: CompletedWorkoutData): string {
  const config = data.configuration;
  if (config?.category) return config.category;

  const name = (data.workoutName ?? '').toLowerCase();
  if (name.includes('easy') || name.includes('recovery')) return 'easy';
  if (name.includes('tempo') || name.includes('threshold')) return 'tempo';
  if (name.includes('interval') || name.includes('speed') || name.includes('fartlek')) return 'intervals';
  if (name.includes('long')) return 'long_run';
  if (name.includes('race')) return 'race';
  return 'other';
}

/** RPC call helper for Supabase. */
export async function rpc<T>(
  env: Env,
  fnName: string,
  body: Record<string, unknown>,
): Promise<T> {
  const url = `${env.SUPABASE_URL}/rest/v1/rpc/${fnName}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase RPC failed (${res.status}): ${text}`);
  }
  return res.json() as Promise<T>;
}

/** Insert or update an mcp_connections row. */
export async function upsertConnection(
  env: Env,
  row: {
    user_id: string;
    refresh_token_hash: string;
    client_id: string;
    scopes: string[];
    expires_at: string;
  },
): Promise<void> {
  const url = `${env.SUPABASE_URL}/rest/v1/mcp_connections`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify(row),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to upsert mcp_connection: ${text}`);
  }
}

/** Find a connection by refresh token hash. */
export async function findConnectionByRefresh(
  env: Env,
  refreshTokenHash: string,
): Promise<{ id: string; user_id: string; scopes: string[]; expires_at: string; revoked_at: string | null } | null> {
  const params = new URLSearchParams();
  params.set('refresh_token_hash', `eq.${refreshTokenHash}`);
  params.set('revoked_at', 'is.null');
  params.set('select', 'id,user_id,scopes,expires_at,revoked_at');
  params.set('limit', '1');

  const rows = await query<{ id: string; user_id: string; scopes: string[]; expires_at: string; revoked_at: string | null }>(
    env, 'mcp_connections', params,
  );
  return rows[0] ?? null;
}

/** Update last_used_at on the user's active connection (fire-and-forget after MCP tool execution). */
export async function touchConnectionUsage(
  env: Env,
  userId: string,
): Promise<void> {
  const url = `${env.SUPABASE_URL}/rest/v1/mcp_connections?user_id=eq.${userId}&revoked_at=is.null`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ last_used_at: new Date().toISOString() }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to touch connection usage: ${text}`);
  }
}

/** Revoke a connection. */
export async function revokeConnection(
  env: Env,
  connectionId: string,
): Promise<void> {
  const url = `${env.SUPABASE_URL}/rest/v1/mcp_connections?id=eq.${connectionId}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ revoked_at: new Date().toISOString() }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to revoke connection: ${text}`);
  }
}

/** Verify a Supabase OTP and return the user. */
export async function verifyOtp(
  env: Env,
  email: string,
  token: string,
): Promise<{ user: { id: string; email: string } } | null> {
  const url = `${env.SUPABASE_URL}/auth/v1/verify`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ type: 'email', email, token }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`Supabase OTP verify failed (${res.status}): ${errText}`);
    return null;
  }
  const text = await res.text();
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    console.error('Supabase OTP verify returned non-JSON:', text.slice(0, 200));
    return null;
  }
  // Supabase returns the user at the top level or nested under a session
  const user = (data.user ?? data) as Record<string, unknown>;
  const id = user.id as string | undefined;
  const userEmail = (user.email as string | undefined) ?? email;
  if (!id) {
    console.error('Supabase OTP verify: no user ID in response:', JSON.stringify(data).slice(0, 300));
    return null;
  }
  return { user: { id, email: userEmail } };
}

/** Insert a new workout definition for a user. */
export async function insertWorkout(
  env: Env,
  userId: string,
  workout: WorkoutDefinitionData,
): Promise<void> {
  const url = `${env.SUPABASE_URL}/rest/v1/cloud_workouts`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify({
      user_id: userId,
      workout_id: workout.id,
      data: workout,
      updated_at: new Date(workout.updatedAt).toISOString(),
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to insert workout: ${text}`);
  }
}

/** Send an OTP to an email address. */
export async function sendOtp(env: Env, email: string): Promise<boolean> {
  const url = `${env.SUPABASE_URL}/auth/v1/otp`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email }),
  });
  return res.ok;
}

/**
 * Sign in with email + password. Used only for the OpenAI reviewer
 * account which cannot use email OTP during plugin review.
 */
export async function signInWithPassword(
  env: Env,
  email: string,
  password: string,
): Promise<{ user: { id: string; email: string } } | null> {
  const url = `${env.SUPABASE_URL}/auth/v1/token?grant_type=password`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) return null;
  const data = await res.json() as Record<string, unknown>;
  const user = data.user as Record<string, unknown> | undefined;
  if (!user?.id) return null;
  return { user: { id: user.id as string, email: (user.email as string) ?? email } };
}
