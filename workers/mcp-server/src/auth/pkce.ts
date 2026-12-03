/**
 * PKCE S256 helpers for OAuth 2.1.
 *
 * Verifies that the code_verifier presented at the token endpoint matches
 * the code_challenge stored during authorization.
 */

/** Compute the S256 code challenge from a code verifier. */
export async function computeS256Challenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64urlEncode(digest);
}

/** Verify a PKCE code verifier against a stored code challenge. */
export async function verifyPkce(
  codeVerifier: string,
  codeChallenge: string,
  codeChallengeMethod: string,
): Promise<boolean> {
  if (codeChallengeMethod !== 'S256') return false;
  const computed = await computeS256Challenge(codeVerifier);
  return computed === codeChallenge;
}

function base64urlEncode(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Generate a cryptographically random string for tokens. */
export function generateToken(length = 48): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64urlEncode(bytes.buffer);
}

/** SHA-256 hash a string and return hex. */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(hash);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}
