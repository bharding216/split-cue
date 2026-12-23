/**
 * OAuth 2.1 discovery endpoints for MCP authorization.
 *
 * GET /.well-known/oauth-protected-resource
 *   RFC 9728 protected resource metadata — tells ChatGPT where to authorize.
 *
 * GET /.well-known/oauth-authorization-server
 *   RFC 8414 OAuth server metadata — tells ChatGPT how to run the auth flow.
 */

import type { Env } from '../index';

/** Protected resource metadata (RFC 9728). */
export function handleProtectedResource(env: Env): Response {
  const origin = env.MCP_ORIGIN;
  return Response.json({
    resource: origin,
    authorization_servers: [origin],
    scopes_supported: ['workouts:read', 'workouts:write'],
    resource_documentation: 'https://splitcue.app',
    resource_policy_uri: 'https://splitcue.app/privacy',
  }, {
    headers: { 'Cache-Control': 'public, max-age=3600' },
  });
}

/** OAuth authorization server metadata (RFC 8414). */
export function handleOAuthMetadata(env: Env): Response {
  const origin = env.MCP_ORIGIN;
  return Response.json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    scopes_supported: ['workouts:read', 'workouts:write'],
    authorization_response_iss_parameter_supported: true,
  }, {
    headers: { 'Cache-Control': 'public, max-age=3600' },
  });
}
