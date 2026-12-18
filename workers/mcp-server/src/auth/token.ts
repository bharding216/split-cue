/**
 * OAuth 2.1 token endpoint.
 *
 * POST /oauth/token
 *   grant_type=authorization_code — Exchanges an auth code for access + refresh tokens.
 *   grant_type=refresh_token       — Exchanges a refresh token for a new access token.
 */

import type { Env } from '../index';
import { signAccessToken } from './jwt';
import { verifyPkce, generateToken, sha256Hex } from './pkce';
import { upsertConnection, findConnectionByRefresh } from '../data/supabase';

interface AuthCodeData {
  user_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  scope: string;
  resource: string;
  created_at: number;
}

export async function handleToken(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }

  const contentType = request.headers.get('Content-Type') ?? '';
  let params: URLSearchParams;
  if (contentType.includes('application/x-www-form-urlencoded')) {
    params = new URLSearchParams(await request.text());
  } else if (contentType.includes('application/json')) {
    const body = await request.json() as Record<string, string>;
    params = new URLSearchParams(body);
  } else {
    params = new URLSearchParams(await request.text());
  }

  const grantType = params.get('grant_type');

  if (grantType === 'authorization_code') {
    return handleAuthorizationCode(params, env);
  }
  if (grantType === 'refresh_token') {
    return handleRefreshToken(params, env);
  }

  return Response.json(
    { error: 'unsupported_grant_type', error_description: 'Supported: authorization_code, refresh_token' },
    { status: 400 },
  );
}

async function handleAuthorizationCode(params: URLSearchParams, env: Env): Promise<Response> {
  const code = params.get('code');
  const codeVerifier = params.get('code_verifier');
  const redirectUri = params.get('redirect_uri');
  const clientId = params.get('client_id') ?? '';

  if (!code || !codeVerifier) {
    return Response.json(
      { error: 'invalid_request', error_description: 'Missing code or code_verifier' },
      { status: 400 },
    );
  }

  // Retrieve and consume the authorization code (single-use)
  const codeKey = `code:${code}`;
  const raw = await env.MCP_AUTH_CODES.get(codeKey);
  if (!raw) {
    return Response.json(
      { error: 'invalid_grant', error_description: 'Authorization code is invalid or expired' },
      { status: 400 },
    );
  }
  // Delete immediately to prevent replay
  await env.MCP_AUTH_CODES.delete(codeKey);

  let codeData: AuthCodeData;
  try {
    codeData = JSON.parse(raw);
  } catch {
    return Response.json(
      { error: 'invalid_grant', error_description: 'Corrupted authorization code' },
      { status: 400 },
    );
  }

  // Validate redirect_uri — required per RFC 6749 §4.1.3 when it was
  // included in the authorization request (which it always is for us).
  if (!redirectUri || redirectUri !== codeData.redirect_uri) {
    return Response.json(
      { error: 'invalid_grant', error_description: 'redirect_uri mismatch' },
      { status: 400 },
    );
  }

  // Verify PKCE
  const pkceValid = await verifyPkce(codeVerifier, codeData.code_challenge, codeData.code_challenge_method);
  if (!pkceValid) {
    return Response.json(
      { error: 'invalid_grant', error_description: 'PKCE verification failed' },
      { status: 400 },
    );
  }

  // Check code age (10 minute max, enforced by KV TTL but double-check)
  if (Date.now() - codeData.created_at > 10 * 60 * 1000) {
    return Response.json(
      { error: 'invalid_grant', error_description: 'Authorization code expired' },
      { status: 400 },
    );
  }

  // Issue tokens
  const scopes = (codeData.scope || 'workouts:read workouts:write').split(' ').filter(Boolean);
  const accessToken = await signAccessToken(codeData.user_id, env.MCP_ORIGIN, scopes, env.JWT_SIGNING_SECRET);
  const refreshToken = generateToken(48);
  const refreshHash = await sha256Hex(refreshToken);

  // Store refresh token in Supabase
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  try {
    await upsertConnection(env, {
      user_id: codeData.user_id,
      refresh_token_hash: refreshHash,
      client_id: clientId || codeData.client_id,
      scopes,
      expires_at: expiresAt,
    });
  } catch (err) {
    console.error('Failed to store refresh token:', err);
    // Still return the access token even if refresh storage fails
  }

  return Response.json({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: refreshToken,
    scope: scopes.join(' '),
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function handleRefreshToken(params: URLSearchParams, env: Env): Promise<Response> {
  const refreshToken = params.get('refresh_token');
  if (!refreshToken) {
    return Response.json(
      { error: 'invalid_request', error_description: 'Missing refresh_token' },
      { status: 400 },
    );
  }

  const refreshHash = await sha256Hex(refreshToken);
  const connection = await findConnectionByRefresh(env, refreshHash);
  if (!connection) {
    return Response.json(
      { error: 'invalid_grant', error_description: 'Refresh token is invalid or revoked' },
      { status: 400 },
    );
  }

  // Check expiration
  if (new Date(connection.expires_at) < new Date()) {
    return Response.json(
      { error: 'invalid_grant', error_description: 'Refresh token expired' },
      { status: 400 },
    );
  }

  // Issue a new access token
  const accessToken = await signAccessToken(connection.user_id, env.MCP_ORIGIN, connection.scopes, env.JWT_SIGNING_SECRET);

  return Response.json({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: 3600,
    scope: connection.scopes.join(' '),
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
