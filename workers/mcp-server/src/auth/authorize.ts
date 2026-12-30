/**
 * OAuth 2.1 authorization endpoint.
 *
 * GET  /oauth/authorize — Renders the consent page (email entry form).
 * POST /oauth/authorize — Handles OTP send, OTP verify, and consent grant.
 *
 * The user authenticates via Supabase email OTP. On success, an authorization
 * code is stored in KV and the user is redirected back to ChatGPT.
 */

import type { Env } from '../index';
import { sendOtp, verifyOtp, signInWithPassword } from '../data/supabase';
import { generateToken, sha256Hex, computeS256Challenge } from './pkce';

/**
 * Exact registered redirect URIs. Reject anything not in this set.
 *
 * ChatGPT uses the stable redirect when the server advertises
 * authorization_response_iss_parameter_supported: true (which we do).
 * The callback-ID pattern is kept as a fallback in case ChatGPT
 * uses it during initial connection setup.
 */
const REGISTERED_REDIRECT_URIS = new Set([
  // Stable redirect (RFC 9207 issuer identification)
  'https://chatgpt.com/connector_platform_oauth_redirect',
]);

/** Callback-ID redirect pattern: /connector/oauth/{callback_id} */
const CALLBACK_ID_RE = /^https:\/\/chatgpt\.com\/connector\/oauth\/[a-zA-Z0-9_-]+$/;

/** Returns true when the redirect_uri is an exact registered URI. */
function isRedirectAllowed(uri: string): boolean {
  if (REGISTERED_REDIRECT_URIS.has(uri)) return true;
  return CALLBACK_ID_RE.test(uri);
}

interface AuthParams {
  client_id: string;
  redirect_uri: string;
  state: string;
  code_challenge: string;
  code_challenge_method: string;
  scope: string;
  resource: string;
  response_type: string;
}

function parseAuthParams(url: URL): AuthParams {
  return {
    client_id: url.searchParams.get('client_id') ?? '',
    redirect_uri: url.searchParams.get('redirect_uri') ?? '',
    state: url.searchParams.get('state') ?? '',
    code_challenge: url.searchParams.get('code_challenge') ?? '',
    code_challenge_method: url.searchParams.get('code_challenge_method') ?? 'S256',
    scope: url.searchParams.get('scope') ?? 'workouts:read workouts:write',
    resource: url.searchParams.get('resource') ?? '',
    response_type: url.searchParams.get('response_type') ?? 'code',
  };
}

/** Brand colors from the SplitCue style guide. */
const COLORS = {
  forest: '#17251F',
  energy: '#BFEA72',
  chalk: '#F5F5EF',
  slate: '#75817B',
};

function scopeIncludes(scope: string, target: string): boolean {
  return scope.split(' ').includes(target);
}

function consentPage(
  params: AuthParams,
  step: 'email' | 'otp',
  email?: string,
  error?: string,
  showPassword = false,
): string {
  const rawQuery = new URLSearchParams();
  rawQuery.set('client_id', params.client_id);
  rawQuery.set('redirect_uri', params.redirect_uri);
  rawQuery.set('state', params.state);
  rawQuery.set('code_challenge', params.code_challenge);
  rawQuery.set('code_challenge_method', params.code_challenge_method);
  rawQuery.set('scope', params.scope);
  rawQuery.set('resource', params.resource);
  rawQuery.set('response_type', params.response_type);
  if (email) rawQuery.set('email', email);
  if (step === 'otp') rawQuery.set('step', 'otp');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>Connect SplitCue</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: ${COLORS.chalk};
      color: ${COLORS.forest};
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      padding: 1rem;
    }
    .card {
      background: white;
      border-radius: 12px;
      padding: 2rem;
      max-width: 400px;
      width: 100%;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: ${COLORS.slate};
      text-transform: uppercase;
      margin-bottom: 1rem;
    }
    .brand img { width: 28px; height: 28px; border-radius: 6px; }
    h1 { font-size: 1.25rem; margin-bottom: 0.5rem; }
    p { color: ${COLORS.slate}; font-size: 0.9rem; line-height: 1.5; margin-bottom: 1.25rem; }
    label { display: block; font-size: 0.85rem; font-weight: 500; margin-bottom: 0.375rem; }
    input[type="email"], input[type="text"], input[type="password"] {
      width: 100%;
      padding: 0.625rem 0.75rem;
      border: 1px solid #ddd;
      border-radius: 8px;
      font-size: 1rem;
      margin-bottom: 1rem;
      outline: none;
    }
    input:focus { border-color: ${COLORS.forest}; }
    button {
      width: 100%;
      padding: 0.75rem;
      background: ${COLORS.forest};
      color: ${COLORS.energy};
      border: none;
      border-radius: 8px;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { opacity: 0.9; }
    .error { color: #c33; font-size: 0.85rem; margin-bottom: 1rem; }
    .scope-list { list-style: none; margin-bottom: 1.25rem; }
    .scope-list li {
      padding: 0.5rem 0;
      border-bottom: 1px solid #eee;
      font-size: 0.9rem;
    }
    .scope-list li::before { content: "\\2713 "; color: ${COLORS.slate}; margin-right: 0.375rem; }
    .privacy { font-size: 0.75rem; color: ${COLORS.slate}; text-align: center; margin-top: 1.25rem; }
    .privacy a { color: ${COLORS.forest}; }
    .password-option { margin: -0.25rem 0 1rem; }
    .password-option summary {
      color: ${COLORS.forest};
      font-size: 0.85rem;
      cursor: pointer;
      width: fit-content;
      text-decoration: underline;
    }
    .password-option[open] summary { margin-bottom: 0.75rem; }
    .password-option input[type="password"] { margin-bottom: 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand"><img src="https://splitcue.app/icon.png" alt="">SplitCue</div>
    <h1>Connect to ChatGPT</h1>
    <p>ChatGPT is requesting access to your workout data.</p>
    <ul class="scope-list">
      <li>View your completed workouts</li>
      <li>Read workout details, pace, and heart rate</li>
      ${scopeIncludes(params.scope, 'workouts:write') ? `
      <li>Create new workouts in your library</li>
      ` : `
      <li>No ability to create, modify, or delete data</li>
      `}
    </ul>
    ${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
    ${step === 'email' ? `
    <form method="POST" action="/oauth/authorize?${escapeHtml(rawQuery.toString())}">
      <input type="hidden" name="action" value="send_otp">
      <label for="email">SplitCue account email</label>
      <input type="email" id="email" name="email" placeholder="you@example.com" value="${escapeHtml(email ?? '')}" required${showPassword ? '' : ' autofocus'}>
      <details class="password-option" id="password-option"${showPassword ? ' open' : ''}>
        <summary>Include a password</summary>
        <label for="password">Password</label>
        <input type="password" id="password" name="password" autocomplete="current-password"${showPassword ? ' autofocus' : ' disabled'}>
      </details>
      <noscript>
        <label for="password-fallback">Password</label>
        <input type="password" id="password-fallback" name="password" autocomplete="current-password">
      </noscript>
      <button type="submit">Continue</button>
    </form>
    <script>
      (function () {
        var option = document.getElementById('password-option');
        var field = document.getElementById('password');
        if (!option || !field) return;
        function syncPasswordField() {
          field.disabled = !option.open;
          if (option.open) field.focus();
          else field.value = '';
        }
        option.addEventListener('toggle', syncPasswordField);
        field.disabled = !option.open;
      })();
    </script>
    ` : `
    <form method="POST" action="/oauth/authorize?${escapeHtml(rawQuery.toString())}">
      <input type="hidden" name="action" value="verify_otp">
      <input type="hidden" name="email" value="${escapeHtml(email ?? '')}">
      <p>We sent a code to <strong>${escapeHtml(email ?? '')}</strong>.</p>
      <label for="token">Verification code</label>
      <input type="text" id="token" name="token" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" required autofocus>
      <button type="submit">Verify and connect</button>
    </form>
    `}
    <p class="privacy">By connecting, you agree to the SplitCue <a href="https://splitcue.app/privacy">privacy policy</a>.</p>
  </div>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
};

export async function handleAuthorize(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const params = parseAuthParams(url);

  // Validate required params
  if (!params.redirect_uri || !params.code_challenge || params.response_type !== 'code') {
    return new Response(consentPage(params, 'email', undefined, 'Invalid authorization request. Missing required parameters.'), {
      status: 400,
      headers: HTML_HEADERS,
    });
  }

  // Validate redirect_uri against allowlist to prevent open-redirect attacks
  if (!isRedirectAllowed(params.redirect_uri)) {
    console.warn(`Rejected redirect_uri: ${params.redirect_uri}`);
    return new Response(consentPage(params, 'email', undefined, 'Invalid redirect destination.'), {
      status: 400,
      headers: HTML_HEADERS,
    });
  }

  if (params.code_challenge_method !== 'S256') {
    return new Response(consentPage(params, 'email', undefined, 'Only S256 code challenge method is supported.'), {
      status: 400,
      headers: HTML_HEADERS,
    });
  }

  // GET: show the consent page
  if (request.method === 'GET') {
    const step = url.searchParams.get('step') === 'otp' ? 'otp' : 'email';
    const email = url.searchParams.get('email') ?? undefined;
    return new Response(consentPage(params, step, email), {
      headers: HTML_HEADERS,
    });
  }

  // POST: handle form submission
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const formData = await request.formData();
  const action = formData.get('action') as string;
  const email = (formData.get('email') as string)?.trim().toLowerCase();

  if (action === 'send_otp') {
    if (!email) {
      return new Response(consentPage(params, 'email', undefined, 'Please enter your email.'), {
        headers: HTML_HEADERS,
      });
    }

    // If a password was provided, try password-based sign-in directly.
    // This path exists for the OpenAI reviewer account which cannot use email OTP.
    const password = (formData.get('password') as string) ?? '';
    if (password) {
      const result = await signInWithPassword(env, email, password);
      if (!result) {
        return new Response(consentPage(params, 'email', email, 'Invalid email or password.', true), {
          headers: HTML_HEADERS,
        });
      }

      // Password verified — issue authorization code directly
      try {
        const code = generateToken(32);
        const codeData = JSON.stringify({
          user_id: result.user.id,
          client_id: params.client_id,
          redirect_uri: params.redirect_uri,
          code_challenge: params.code_challenge,
          code_challenge_method: params.code_challenge_method,
          scope: params.scope,
          resource: params.resource,
          created_at: Date.now(),
        });

        await env.MCP_AUTH_CODES.put(`code:${code}`, codeData, { expirationTtl: 600 });

        const redirectUrl = new URL(params.redirect_uri);
        redirectUrl.searchParams.set('code', code);
        redirectUrl.searchParams.set('state', params.state);
        redirectUrl.searchParams.set('iss', env.MCP_ORIGIN);

        return new Response(null, {
          status: 302,
          headers: { Location: redirectUrl.toString() },
        });
      } catch (err) {
        console.error('Password auth post-verify error:', err instanceof Error ? err.message : err);
        return new Response(consentPage(params, 'email', email, 'Something went wrong. Please try again.', true), {
          headers: HTML_HEADERS,
        });
      }
    }

    // No password — send OTP as usual
    const sent = await sendOtp(env, email);
    if (!sent) {
      return new Response(consentPage(params, 'email', email, 'Could not send verification code. Make sure this email has a SplitCue account.'), {
        headers: HTML_HEADERS,
      });
    }
    return new Response(consentPage(params, 'otp', email), {
      headers: HTML_HEADERS,
    });
  }

  if (action === 'verify_otp') {
    const token = (formData.get('token') as string)?.trim();
    if (!email || !token) {
      return new Response(consentPage(params, 'otp', email, 'Please enter the verification code.'), {
        headers: HTML_HEADERS,
      });
    }

    let result: Awaited<ReturnType<typeof verifyOtp>>;
    try {
      result = await verifyOtp(env, email, token);
    } catch (err) {
      console.error('OTP verification threw:', err instanceof Error ? err.message : err);
      return new Response(consentPage(params, 'otp', email, 'Verification failed. Please try again.'), {
        headers: HTML_HEADERS,
      });
    }

    if (!result) {
      return new Response(consentPage(params, 'otp', email, 'Invalid or expired code. Please try again.'), {
        headers: HTML_HEADERS,
      });
    }

    // OTP verified — issue authorization code
    try {
      const code = generateToken(32);
      const codeData = JSON.stringify({
        user_id: result.user.id,
        client_id: params.client_id,
        redirect_uri: params.redirect_uri,
        code_challenge: params.code_challenge,
        code_challenge_method: params.code_challenge_method,
        scope: params.scope,
        resource: params.resource,
        created_at: Date.now(),
      });

      // Store in KV with 10-minute TTL
      await env.MCP_AUTH_CODES.put(`code:${code}`, codeData, { expirationTtl: 600 });

      // Redirect back to ChatGPT with the code
      const redirectUrl = new URL(params.redirect_uri);
      redirectUrl.searchParams.set('code', code);
      redirectUrl.searchParams.set('state', params.state);
      redirectUrl.searchParams.set('iss', env.MCP_ORIGIN);

      return new Response(null, {
        status: 302,
        headers: { Location: redirectUrl.toString() },
      });
    } catch (err) {
      console.error('Post-OTP error:', err instanceof Error ? err.message : err);
      return new Response(consentPage(params, 'otp', email, 'Something went wrong after verification. Please try again.'), {
        headers: HTML_HEADERS,
      });
    }
  }

  return new Response(consentPage(params, 'email', undefined, 'Unknown action.'), {
    headers: HTML_HEADERS,
  });
}

