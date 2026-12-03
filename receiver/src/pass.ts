// The pass: what the receiving program gives the page after a Discord sign-in,
// and takes back with a label file. It says who signed in and until when, and
// carries a signature made with a key only the receiving program holds, so the
// page (or anyone else) cannot make one or change one.
//
// It is not a Discord token: it lets its holder do one thing, send label files
// under that Discord identity, until it runs out.

export interface Signed {
  /** The Discord user id: stable, digits only. */
  id: string;
  /** The Discord username when they signed in. It is the handle written into their labels. */
  username: string;
  /** When the pass stops working, in milliseconds since 1970. */
  exp: number;
}

/** How long a sign-in lasts. Membership of the server is checked at sign-in, so it is at most this old. */
export const PASS_MS = 7 * 24 * 60 * 60 * 1000;

const encoder = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
const hmacKey = (secret: string, use: 'sign' | 'verify') => crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);

/** A key shorter than this is refused: a pass signed with a guessable key is worth nothing. */
export const KEY_MIN = 32;

export async function makePass(signed: Signed, secret: string): Promise<string> {
  const payload = b64(encoder.encode(JSON.stringify(signed)));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), encoder.encode(payload));
  return `${payload}.${b64(new Uint8Array(signature))}`;
}

/** Who a pass is for, or null when it is not one of ours, was changed, or has run out. */
export async function readPass(pass: string, secret: string, now: number): Promise<Signed | null> {
  try {
    const [payload, signature, more] = pass.split('.');
    if (!payload || !signature || more !== undefined) return null;
    if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), unb64(signature), encoder.encode(payload)))) return null;
    const data: unknown = JSON.parse(new TextDecoder().decode(unb64(payload)));
    if (typeof data !== 'object' || data === null) return null;
    const { id, username, exp } = data as Record<string, unknown>;
    if (typeof id !== 'string' || typeof username !== 'string' || typeof exp !== 'number' || !(exp > now)) return null;
    return { id, username, exp };
  } catch {
    return null;
  }
}
