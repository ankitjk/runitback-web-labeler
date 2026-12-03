// "Sign in with Discord", the parts that are plain text handling. The flow
// Discord's documentation describes for an application with no secret (a
// made-up code was refused as it should be; a real one is not yet tried): the authorization code
// grant with PKCE. The page sends the person to Discord with a one-time
// challenge; Discord sends them back with a one-time code; the receiving
// program trades the code, together with the secret half of the challenge
// (the verifier), for proof of who they are. The page never holds a token.
//
// Making the verifier and its challenge needs the browser's random numbers
// and hashing, so that part is in ui/send.ts.

export const DISCORD_AUTHORIZE = 'https://discord.com/oauth2/authorize';
/** Who the person is, and whether they are a member of a server. Nothing else is asked for: not the email address. */
export const DISCORD_SCOPES = ['identify', 'guilds.members.read'];

/** The address that asks Discord to sign the person in. `redirect` must be registered with the application, character for character. */
export function authorizeUrl(clientId: string, redirect: string, state: string, challenge: string): string {
  const q = [
    ['response_type', 'code'], ['client_id', clientId], ['scope', DISCORD_SCOPES.join(' ')], ['state', state],
    ['redirect_uri', redirect], ['code_challenge', challenge], ['code_challenge_method', 'S256'],
    ['prompt', 'none'], // no approval screen for someone who approved before
  ] as const;
  return `${DISCORD_AUTHORIZE}?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

export type Callback = { code: string; state: string } | { error: string; state: string | null };

/**
 * What Discord sent back in the address's query (`?code=...&state=...`, or `?error=...`).
 * Null when the address is not an answer from Discord: the page's own links use other names (`v`, `fps`, `schema`).
 */
export function readCallback(search: string): Callback | null {
  const pairs = new Map<string, string>();
  for (const part of search.replace(/^\?/, '').split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      pairs.set(decodeURIComponent(part.slice(0, i)), decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' ')));
    } catch {
      // A badly written pair is not an answer from Discord.
    }
  }
  const state = pairs.get('state') ?? null;
  const error = pairs.get('error');
  if (error) return { error: pairs.get('error_description') || error, state };
  const code = pairs.get('code');
  if (code && state) return { code, state };
  return null;
}
