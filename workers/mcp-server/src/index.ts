/**
 * Cloudflare Worker — mcp.splitcue.app
 *
 * SplitCue remote MCP server for ChatGPT integration.
 * Provides read-only access to a user's completed workouts
 * through OAuth 2.1-authenticated MCP tools.
 */

import { handleProtectedResource, handleOAuthMetadata } from './auth/metadata';
import { handleAuthorize } from './auth/authorize';
import { handleToken } from './auth/token';
import { handleRevoke } from './auth/revoke';
// Handoff routes kept for backward compatibility but will return 410 Gone
// import { handleHandoff, handlePrepare } from './auth/handoff';
import { handleMcp } from './mcp/server';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JWT_SIGNING_SECRET: string;
  MCP_ORIGIN: string;
  MCP_AUTH_CODES: KVNamespace;
  MCP_RATE_LIMITER?: RateLimit;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id',
};

/** Paths that should be rate-limited (token and tool calls). */
const RATE_LIMITED_PATHS = new Set(['/oauth/token', '/oauth/authorize', '/oauth/revoke', '/oauth/handoff', '/mcp']);

/** Check per-IP rate limit. Returns true if the request should be blocked. */
async function isRateLimited(request: Request, env: Env, path: string): Promise<boolean> {
  if (!env.MCP_RATE_LIMITER || !RATE_LIMITED_PATHS.has(path)) return false;
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { success } = await env.MCP_RATE_LIMITER.limit({ key: `mcp:${ip}` });
  return !success;
}

/** Sanitize a value for safe logging — never log tokens or full payloads. */
function safeLogContext(request: Request, path: string): string {
  const method = request.method;
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  return `${method} ${path} from ${ip}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    try {
      // Rate limiting
      if (await isRateLimited(request, env, path)) {
        console.warn(`Rate limited: ${safeLogContext(request, path)}`);
        return Response.json(
          { error: 'Too many requests. Please try again later.' },
          { status: 429, headers: { ...CORS_HEADERS, 'Retry-After': '60' } },
        );
      }

      let response: Response;

      // OAuth discovery (not rate-limited, cacheable)
      if (path === '/.well-known/oauth-protected-resource') {
        response = handleProtectedResource(env);
      } else if (path === '/.well-known/oauth-authorization-server') {
        response = handleOAuthMetadata(env);

      // OAuth endpoints
      } else if (path === '/oauth/authorize') {
        response = await handleAuthorize(request, env);
      } else if (path === '/oauth/token') {
        response = await handleToken(request, env);
      } else if (path === '/oauth/revoke') {
        response = await handleRevoke(request, env);
      } else if (path === '/oauth/handoff' || path === '/oauth/prepare') {
        response = Response.json(
          { error: 'Handoff flow has been removed. Use the standard OAuth flow.' },
          { status: 410 },
        );

      // MCP endpoint
      } else if (path === '/mcp') {
        response = await handleMcp(request, env);

      // OpenAI domain verification
      } else if (path === '/.well-known/openai-apps-challenge') {
        response = new Response('DJq2b2RsZumlPdP9URaXvBJw8QMXIemymqDiMkN3ZX4', {
          headers: { 'Content-Type': 'text/plain' },
        });

      // Health check
      } else if (path === '/health') {
        response = Response.json({ status: 'ok', server: 'splitcue-mcp' });

      } else {
        response = Response.json({ error: 'Not found' }, { status: 404 });
      }

      // Apply CORS headers to all responses
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        response.headers.set(key, value);
      }
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal server error';
      // Safe logging: only log the error class, not the full payload
      console.error(`Error handling ${safeLogContext(request, path)}: ${message}`);
      return Response.json(
        { error: 'Internal server error' },
        { status: 500, headers: CORS_HEADERS },
      );
    }
  },
};
