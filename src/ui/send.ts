// Signing in with Discord, and sending finished labels to RunItBack.
//
// A person signs in once, in a small window. The receiving program (receiver/)
// checks with Discord who they are and that they are in the project's server,
// and gives the page a pass: a handle, which is a code made from their Discord
// account that does not identify them, and proof of the sign-in that only the
// receiving program can make. The handle is what is written into their labels. The pass goes back with a label file when it is
// sent. The page never holds a Discord token, and it says "received" only
// when the receiving program answers that it stored the file.
import { SIGNIN_KEY } from '../core/autosave';
import { checkHandle } from '../core/handle';
import type { Problem } from '../core/importCheck';
import { DISCORD_CLIENT_ID, RECEIVER_URL, VIDEOS_URL } from '../core/project';
import { authorizeUrl, readCallback } from '../core/signin';
import { browserStore } from './storage';

/**
 * Where the receiving program is; empty when the page has none, and then nobody is asked to sign in.
 * The published page uses `RECEIVER_URL`. A page a developer serves with `npm run dev` has none, because
 * the deployed program answers only the published page; `VITE_RECEIVER_URL` points it at one running on
 * the developer's own machine. Set to nothing, the same variable turns it off in a build.
 */
const override = import.meta.env.VITE_RECEIVER_URL as string | undefined;
export const receiver: string = override ?? (import.meta.env.DEV ? '' : RECEIVER_URL);

/** Where RunItBack's list of videos not to label is. A developer can point the page at another one. */
export const videosUrl: string = (import.meta.env.VITE_VIDEOS_URL as string | undefined) || VIDEOS_URL;

/** The page's own address as registered with Discord: no query, no file name. */
export const pageAddress = (): string => location.origin + location.pathname.replace(/index\.html$/, '');

const CHANNEL = 'runitback-signin';
const SIGN_IN_MS = 5 * 60_000;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export interface Grant {
  code: string;
  verifier: string;
  redirect: string;
}

/**
 * Ask Discord, in a small window, for the one-time code that proves a sign-in. Call it straight
 * from a click, or the browser blocks the window. `cancel` lets the caller give up (the person
 * closed the window: the page is not told).
 */
function askDiscord(cancel: AbortSignal): Promise<Grant> {
  // Opened empty at once, while the click still counts; it is sent to Discord when the challenge is ready.
  const popup = window.open('', CHANNEL, 'popup,width=520,height=780');
  if (!popup) return Promise.reject(new Error('Your browser blocked the sign-in window. Allow pop-ups for this page, then press the button again.'));
  const verifier = random();
  const state = random();
  const redirect = pageAddress();
  return new Promise<Grant>((resolve, reject) => {
    // The window answers on a channel only pages of this site can use. It works even when the
    // browser cuts the link between the two windows while Discord's page is showing.
    const channel = new BroadcastChannel(CHANNEL);
    const done = (act: () => void) => {
      channel.close();
      window.clearTimeout(timer);
      cancel.removeEventListener('abort', onCancel);
      act();
    };
    const onCancel = () => done(() => {
      try { popup.close(); } catch { /* it may no longer be ours to close */ }
      reject(new Error('Sign-in was cancelled.'));
    });
    const timer = window.setTimeout(() => done(() => reject(new Error('The sign-in was not finished in time. Press the button to try again.'))), SIGN_IN_MS);
    cancel.addEventListener('abort', onCancel);
    channel.onmessage = (e: MessageEvent) => {
      const answer = readCallback(typeof e.data === 'string' ? e.data : '');
      if (!answer || answer.state !== state) return; // not the answer to this sign-in
      done(() => ('code' in answer
        ? resolve({ code: answer.code, verifier, redirect })
        : reject(new Error(`Discord did not sign you in (${answer.error}).`))));
    };
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)).then(
      (hash) => { popup.location.href = authorizeUrl(DISCORD_CLIENT_ID, redirect, state, base64url(new Uint8Array(hash))); },
      () => done(() => reject(new Error('This browser cannot prepare the sign-in.'))),
    );
  });
}

/**
 * Run in the window Discord sends the person back to. Says what Discord answered when this window
 * is that one: it has passed the answer to the labelling tab and has nothing else to do.
 */
export function answerSignIn(): 'signed' | 'refused' | null {
  // With no receiving program the page asks nobody to sign in, so no address is an answer.
  const answer = receiver === '' ? null : readCallback(location.search);
  if (!answer) return null;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(location.search);
  channel.close();
  window.setTimeout(() => window.close(), 300); // a window the page opened may close itself
  return 'code' in answer ? 'signed' : 'refused';
}

/** A sign-in the page remembers. */
export interface SignedIn {
  /** The handle written into the labels: a code the receiving program made from the Discord account. */
  handle: string;
  pass: string;
  /** When the pass stops working, as an ISO date and time. */
  expires: string;
}

// A sign-in with less than this left counts as run out when the first screen is shown, so that it
// does not run out in the middle of a labelling session.
const SPARE_MS = 12 * 60 * 60 * 1000;
const NO_ANSWER = 'The receiving program did not answer. Check your connection and try again.';

async function ask(route: string, body: unknown): Promise<{ ok: boolean; body: Record<string, unknown> } | null> {
  try {
    const response = await fetch(`${receiver.replace(/\/$/, '')}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await response.json();
    return { ok: response.ok, body: typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {} };
  } catch {
    return null;
  }
}

/** The sign-in remembered in this browser, or null when there is none or it has (nearly) run out. */
export function signedIn(spare = SPARE_MS): SignedIn | null {
  try {
    const data: unknown = JSON.parse(browserStore()?.getItem(SIGNIN_KEY) ?? 'null');
    if (typeof data !== 'object' || data === null) return null;
    const { handle, pass, expires } = data as Record<string, unknown>;
    if (typeof handle !== 'string' || typeof pass !== 'string' || typeof expires !== 'string') return null;
    // It is written into label files as it is, so it must still be a handle (the store can be edited by hand).
    if (checkHandle(handle) !== handle) return null;
    return Date.parse(expires) - Date.now() > spare ? { handle, pass, expires } : null;
  } catch {
    return null;
  }
}

export function signOut(): void {
  try {
    browserStore()?.removeItem(SIGNIN_KEY);
  } catch {
    // nothing to forget
  }
}

/**
 * Sign in with Discord: the small window, then the receiving program's check that the person is a
 * member of the project's server. Call it straight from a click. The sign-in is remembered in this
 * browser. Throws an Error whose message can be shown to the person.
 */
export async function signInWithDiscord(cancel: AbortSignal): Promise<SignedIn> {
  const grant = await askDiscord(cancel);
  const out = await ask('/signin', grant);
  if (!out) throw new Error(`You signed in with Discord, but the sign-in could not be checked. ${NO_ANSWER}`);
  const { handle, pass, expires, error } = out.body;
  if (!out.ok || typeof handle !== 'string' || typeof pass !== 'string' || typeof expires !== 'string') throw new Error(typeof error === 'string' ? error : 'The sign-in could not be checked. Try again.');
  const who = { handle, pass, expires };
  try {
    browserStore()?.setItem(SIGNIN_KEY, JSON.stringify(who));
  } catch {
    // Not remembered: the sign-in lasts for this visit only.
  }
  return who;
}

/**
 * Ask the receiving program whether this person may label a video: it knows what RunItBack's list
 * does not, that someone else has already sent labels for it. Null when they may; else why not.
 */
export async function refusalFor(video: string, pass: string): Promise<string | null> {
  const out = await ask('/check', { video, pass });
  if (!out) return `Whether this video is free to label could not be checked. ${NO_ANSWER}`;
  if (out.ok && out.body.ok === true) return null;
  return typeof out.body.error === 'string' ? out.body.error : 'The receiving program would not say whether this video is free to label. Try again.';
}

export type Sent = { ok: true; receivedAt: string; labels: number; games: number } | { ok: false; error: string; problems: Problem[] };

/** Hand the file to the receiving program, with the pass. Never throws: a failure is an answer with `ok: false`. */
export async function send(name: string, text: string, pass: string): Promise<Sent> {
  const out = await ask('/submit', { name, text, pass });
  if (!out) return { ok: false, error: `The labels could not be sent, and nothing is known to be stored. ${NO_ANSWER} Save the labels to a file meanwhile.`, problems: [] };
  const { body } = out;
  if (out.ok && body.ok === true && typeof body.receivedAt === 'string') return { ok: true, receivedAt: body.receivedAt, labels: Number(body.labels), games: Number(body.games) };
  const problems = Array.isArray(body.problems) ? (body.problems as Problem[]).filter((p) => p && typeof p.message === 'string') : [];
  return { ok: false, error: typeof body.error === 'string' ? body.error : 'The receiving program refused the labels without saying why. Save them to a file and tell the project.', problems };
}
