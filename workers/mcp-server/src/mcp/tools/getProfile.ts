/**
 * get_profile — Return the profile for the authenticated user.
 *
 * Required by OpenAI plugin submission for multi-account identification.
 * Returns a stable opaque ID (the Supabase user UUID) and optional display metadata.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Env } from '../../index';

export function registerGetProfile(server: McpServer, _env: Env, userId: string, userEmail?: string) {
  server.registerTool(
    'get_profile',
    {
      description:
        'Return the profile represented by this request\'s authenticated credentials. ' +
        'The opaque id is unique within SplitCue and remains unchanged across token refresh, ' +
        'reconnection, and display-metadata changes.',
      inputSchema: {},
      outputSchema: {
        id: z.string().describe(
          'Opaque profile identifier, unique within SplitCue and unchanged across ' +
          'token refresh, reconnection, and display-metadata changes.',
        ),
        email: z.string().optional().describe(
          'Email address for display; not used as the profile identity.',
        ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
      _meta: {
        'openai/profile': true,
      },
    },
    async () => {
      const profile: Record<string, string> = { id: userId };
      if (userEmail) {
        profile.email = userEmail;
      }

      return {
        structuredContent: profile,
        content: [
          { type: 'text' as const, text: JSON.stringify(profile) },
        ],
      };
    },
  );
}
