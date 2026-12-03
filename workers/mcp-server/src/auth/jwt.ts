/**
 * JWT signing and verification for MCP access tokens.
 *
 * Access tokens are HS256 JWTs containing the Supabase user_id as `sub`,
 * the MCP server origin as `aud`, and a 1-hour expiry.
 */

import * as jose from 'jose';

export interface McpTokenPayload {
  sub: string;       // Supabase user ID
  aud: string;       // MCP resource origin
  scope: string;     // Space-separated scopes
  iat: number;
  exp: number;
}

const ACCESS_TOKEN_TTL = 60 * 60; // 1 hour

export async function signAccessToken(
  userId: string,
  audience: string,
  scopes: string[],
  secret: string,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new jose.SignJWT({
    sub: userId,
    scope: scopes.join(' '),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL}s`)
    .sign(key);
}

export async function verifyAccessToken(
  token: string,
  audience: string,
  secret: string,
): Promise<McpTokenPayload | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jose.jwtVerify(token, key, {
      audience,
      algorithms: ['HS256'],
    });
    if (!payload.sub) return null;
    return {
      sub: payload.sub,
      aud: Array.isArray(payload.aud) ? payload.aud[0] : (payload.aud ?? audience),
      scope: (payload.scope as string) ?? '',
      iat: payload.iat ?? 0,
      exp: payload.exp ?? 0,
    };
  } catch {
    return null;
  }
}
