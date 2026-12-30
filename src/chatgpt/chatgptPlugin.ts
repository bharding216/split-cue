/**
 * Official SplitCue ChatGPT plugin.
 *
 * Opening this URL is the connect path for every user. A successful
 * open does not mean the account is connected — verification still
 * comes from the mcp_connections table after the user returns.
 */

export const CHATGPT_PLUGIN_URL =
  'https://chatgpt.com/plugins/plugin_asdk_app_6b255264a8cc819181372263e050b2a9';

/**
 * True when a status refresh finds a connection that was previously
 * verified as absent. The first successful check (`previouslyVerified`
 * is null) is not treated as a new connection.
 */
export function isNewlyVerifiedConnection(
  previouslyVerified: boolean | null,
  currentlyVerified: boolean,
): boolean {
  return previouslyVerified === false && currentlyVerified;
}
