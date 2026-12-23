/**
 * Mobile-to-browser auth handoff.
 *
 * POST /oauth/handoff
 *   Called by the SplitCue mobile app with the user's Supabase access token.
 *   Returns a short-lived, single-use opaque handoff code that the OAuth
 *   consent page can redeem to skip the email OTP step.
 *
 * Security properties:
 *   - Code is 32 bytes of crypto-random, stored in KV with a 5-minute TTL.
 *   - Bound to the authenticated user_id — cannot be reused for another user.
 *   - Single-use: consumed (deleted) on first redemption in handleAuthorize.
 *   - Never contains tokens, emails, or other sensitive data in the code value.
 *   - The handoff code is passed to the consent page via a query parameter
 *     on a same-origin page (mcp.splitcue.app), not via deep link.
 */

import type { Env } from '../index';
import { generateToken } from './pkce';

interface HandoffRequest {
  supabase_token: string;
}

/** Verify a Supabase access token and return the user. */
async function verifySupabaseToken(
  env: Env,
  accessToken: string,
): Promise<{ id: string; email: string } | null> {
  const url = `${env.SUPABASE_URL}/auth/v1/user`;
  const res = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as Record<string, unknown>;
  const id = data.id as string | undefined;
  const email = data.email as string | undefined;
  if (!id) return null;
  return { id, email: email ?? '' };
}

export async function handleHandoff(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }

  let body: HandoffRequest;
  try {
    body = (await request.json()) as HandoffRequest;
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  if (!body.supabase_token) {
    return Response.json({ error: 'missing_token' }, { status: 400 });
  }

  // Verify the Supabase token to get the user
  const user = await verifySupabaseToken(env, body.supabase_token);
  if (!user) {
    return Response.json({ error: 'invalid_token' }, { status: 401 });
  }

  // Generate a handoff code and store it in KV
  const code = generateToken(32);
  const handoffData = JSON.stringify({
    user_id: user.id,
    user_email: user.email,
    created_at: Date.now(),
  });

  await env.MCP_AUTH_CODES.put(`handoff:${code}`, handoffData, {
    expirationTtl: 300, // 5 minutes
  });

  return Response.json({
    handoff_code: code,
    expires_in: 300,
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * GET /oauth/prepare?code=<handoff_code>
 *
 * Sets a short-lived SameSite=Lax cookie on the mcp.splitcue.app domain
 * containing the handoff code. When ChatGPT later redirects the user to
 * /oauth/authorize, the consent page reads this cookie to skip OTP.
 *
 * The mobile app opens this URL in a system browser (via Linking.openURL
 * or WebBrowser) right before the user switches to ChatGPT.
 */
export function handlePrepare(request: Request, env: Env): Response {
  if (request.method !== 'GET') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }

  const url = new URL(request.url);
  const code = url.searchParams.get('code');

  if (!code) {
    return Response.json({ error: 'missing_code' }, { status: 400 });
  }

  // Set the handoff cookie and render a small confirmation page
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SplitCue — Ready</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #F5F5EF; color: #17251F;
      display: flex; justify-content: center; align-items: center;
      min-height: 100vh; margin: 0; padding: 1rem; text-align: center;
    }
    .card { background: white; border-radius: 12px; padding: 2rem; max-width: 360px; width: 100%; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
    h1 { font-size: 1.25rem; margin-bottom: 0.5rem; }
    p { color: #75817B; font-size: 0.9rem; line-height: 1.5; margin: 0; }
    .check { font-size: 2.5rem; margin-bottom: 0.75rem; }
  </style>
</head>
<body>
  <div class="card">
    <div class="check">\u2705</div>
    <h1>Ready to connect</h1>
    <p>Now go to ChatGPT, add SplitCue as a connected app, and approve the connection. You won't need a verification code.</p>
  </div>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': `splitcue_handoff=${code}; Path=/; Max-Age=300; SameSite=Lax; Secure; HttpOnly`,
      'Cache-Control': 'no-store',
    },
  });
}
