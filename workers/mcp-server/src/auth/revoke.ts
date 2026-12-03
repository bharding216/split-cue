/**
 * OAuth 2.1 token revocation endpoint.
 *
 * POST /oauth/revoke
 *   Revokes a refresh token, disabling future token refreshes.
 *   Active access tokens expire naturally within 1 hour.
 */

import type { Env } from '../index';
import { findConnectionByRefresh, revokeConnection } from '../data/supabase';
import { sha256Hex } from './pkce';

export async function handleRevoke(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }

  const contentType = request.headers.get('Content-Type') ?? '';
  let params: URLSearchParams;
  if (contentType.includes('application/json')) {
    const body = await request.json() as Record<string, string>;
    params = new URLSearchParams(body);
  } else {
    params = new URLSearchParams(await request.text());
  }

  const token = params.get('token');
  const tokenTypeHint = params.get('token_type_hint') ?? 'refresh_token';

  if (!token) {
    // Per RFC 7009, return 200 even if token is missing
    return new Response(null, { status: 200 });
  }

  // Only refresh tokens are revocable; access tokens are self-contained JWTs
  if (tokenTypeHint === 'access_token') {
    // Access tokens can't be revoked (they're JWTs). Return 200 per spec.
    return new Response(null, { status: 200 });
  }

  try {
    const refreshHash = await sha256Hex(token);
    const connection = await findConnectionByRefresh(env, refreshHash);
    if (connection) {
      await revokeConnection(env, connection.id);
    }
  } catch (err) {
    console.error('Revocation error:', err);
    // Per RFC 7009, the server responds with 200 even on internal errors
  }

  return new Response(null, { status: 200 });
}
