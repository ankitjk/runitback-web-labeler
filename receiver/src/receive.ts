// The receiving program. It does two things for the labelling page:
//
//   POST /signin  after a person signs in with Discord, checks with Discord who they are and that
//                 they are a member of the project's server, and gives the page a pass (pass.ts).
//   POST /submit  takes a label file with a pass and, if the file passes RunItBack's checks,
//                 stores it in a private repo under the sender's Discord id.
//
// It runs on Cloudflare as a Worker (worker.ts). Everything it does is in this one function, which
// takes the outside world (`fetch`, the clock) as arguments so the tests can stand in for it.
//
// It trusts nothing the page says. Who a person is comes from Discord; whether a file is
// acceptable is decided here, with the same code the page uses (src/core).

import { SCHEMA_URL } from '../../src/core/project';
import { checkHandle } from '../../src/core/handle';
import { loadSchema, SchemaError } from '../../src/core/schema';
import { checkSubmission, MAX_BYTES, SubmissionError, submissionPath } from '../../src/core/submission';
import { KEY_MIN, makePass, PASS_MS, readPass } from './pass';

export interface Env {
  /** The Discord application's client id (not a secret). */
  DISCORD_CLIENT_ID?: string;
  /** The Discord server whose members may send labels. */
  DISCORD_GUILD_ID?: string;
  /** A GitHub token that may write to the submissions repo, and nothing else. A secret. */
  GITHUB_TOKEN?: string;
  /** A long random text that signs the passes. A secret: whoever has it can pass as anyone. */
  SESSION_KEY?: string;
  /** The private repo that receives the files, as "owner/name". */
  SUBMISSIONS_REPO?: string;
  /** The page addresses Discord may send people back to, separated by commas. Only pages at these addresses may send. */
  ALLOWED_REDIRECTS?: string;
  /** The schema whose classes a file may use. RunItBack's unless set. */
  SCHEMA_URL?: string;
}

export interface Deps {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  now: () => Date;
}

const DISCORD = 'https://discord.com/api/v10';
// Discord and GitHub both refuse requests that do not say what is calling.
const AGENT = 'DiscordBot (https://github.com/ankitjk/runitback-web-labeler, 1)';
const originOf = (address: string) => /^https?:\/\/[^/\s]+/.exec(address)?.[0] ?? '';
// An entry that is not a full address is dropped: it must never come to mean "no origin".
const origins = (env: Env) => (env.ALLOWED_REDIRECTS ?? '').split(',').map((r) => r.trim()).filter((r) => originOf(r) !== '');

/** A refusal with the status the page is told. The message is shown to the labeller. */
class Refusal extends Error {
  constructor(readonly status: number, message: string, readonly problems: unknown[] = []) {
    super(message);
  }
}

function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function json(response: Response): Promise<Record<string, unknown>> {
  try {
    const data: unknown = await response.json();
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function receive(request: Request, env: Env, deps: Deps): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = origin !== '' && origins(env).map(originOf).includes(origin);
  const cors: Record<string, string> = allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  const answer = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });

  try {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowed ? 204 : 403, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' } });
    }
    const route = new URL(request.url).pathname;
    if (route !== '/signin' && route !== '/submit') throw new Refusal(404, 'There is nothing at this address.');
    if (request.method !== 'POST') throw new Refusal(405, 'This address takes POST only.');
    if (!allowed) throw new Refusal(403, 'This program only answers the labelling page.');
    const { DISCORD_CLIENT_ID: client, DISCORD_GUILD_ID: guild, GITHUB_TOKEN: token, SUBMISSIONS_REPO: repo, SESSION_KEY: key } = env;
    if (!client || !guild || !token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !key || key.length < KEY_MIN) {
      throw new Refusal(500, 'The receiving program is not set up yet. Tell the project.');
    }

    // A file's text is written inside JSON, which can double its length. The exact limit is checked on the text itself.
    const most = 2 * MAX_BYTES + 10_000;
    if (Number(request.headers.get('Content-Length') ?? 0) > most) throw new Refusal(413, 'That is too large to be a label file.');
    const raw = await request.text();
    if (raw.length > most) throw new Refusal(413, 'That is too large to be a label file.');
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object');
      body = parsed as Record<string, unknown>;
    } catch {
      throw new Refusal(400, 'The page sent something this program cannot read.');
    }

    // ---- Signing in ----
    if (route === '/signin') {
      const { code, verifier, redirect } = body;
      if (typeof code !== 'string' || typeof verifier !== 'string' || typeof redirect !== 'string') throw new Refusal(400, 'The page sent something this program cannot read.');
      if (!origins(env).includes(redirect)) throw new Refusal(403, 'This program only answers the labelling page.');

      // The one-time code is traded with Discord; the verifier proves it was this page that asked.
      const traded = await deps.fetch(`${DISCORD}/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': AGENT },
        body: new URLSearchParams({ client_id: client, grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier }).toString(),
      });
      const access = traded.ok ? (await json(traded)).access_token : null;
      if (typeof access !== 'string' || !access) throw new Refusal(401, 'Discord did not accept the sign-in. Sign in again.');
      const asUser = { headers: { Authorization: `Bearer ${access}`, 'User-Agent': AGENT } };

      const who = await deps.fetch(`${DISCORD}/users/@me`, asUser);
      const user = who.ok ? await json(who) : {};
      const id = user.id;
      if (typeof id !== 'string' || !/^\d{5,25}$/.test(id) || typeof user.username !== 'string') throw new Refusal(502, 'Discord did not say who you are. Try again in a minute.');

      const member = await deps.fetch(`${DISCORD}/users/@me/guilds/${encodeURIComponent(guild)}/member`, asUser);
      if (member.status === 429 || member.status >= 500) throw new Refusal(503, 'Discord is busy. Try again in a minute.');
      if (!member.ok) throw new Refusal(403, 'Only members of the project\'s Discord server can label. Join the server, then sign in again.');

      // The username is written into public label files as the handle, so it must be one.
      let username: string;
      try {
        username = checkHandle(user.username);
      } catch {
        throw new Refusal(422, `Your Discord username, ${JSON.stringify(user.username.slice(0, 60))}, cannot be written into a label file: a handle may hold letters, digits, "_", "-" and "." only. Change your username in Discord, then sign in again.`);
      }
      const exp = deps.now().getTime() + PASS_MS;
      return answer(200, { ok: true, username, expires: new Date(exp).toISOString(), pass: await makePass({ id, username, exp }, key) });
    }

    // ---- A label file ----
    const { name, text, pass } = body;
    if (typeof name !== 'string' || typeof text !== 'string' || typeof pass !== 'string') throw new Refusal(400, 'The page sent something this program cannot read.');
    const sender = await readPass(pass, key, deps.now().getTime());
    if (!sender) throw new Refusal(401, 'Your sign-in has run out or is not valid. Nothing was stored. Close the video (your labels are kept in this browser), sign in again on the first screen, continue the video, and press Complete again.');

    // Is it a label file RunItBack would take?
    const schemaUrl = env.SCHEMA_URL || SCHEMA_URL;
    let classes: string[];
    try {
      const response = await deps.fetch(schemaUrl, { headers: { 'User-Agent': AGENT } });
      if (!response.ok) throw new Error(`status ${response.status}`);
      classes = loadSchema(await response.json(), schemaUrl).classes.map((c) => c.id);
    } catch (e) {
      throw new Refusal(502, `The list of classes could not be loaded${e instanceof SchemaError ? ` (${e.message})` : ''}. Nothing was stored: try again in a minute.`);
    }
    let checked;
    try {
      checked = checkSubmission(name, text, classes, sender.username);
    } catch (e) {
      if (e instanceof SubmissionError) throw new Refusal(422, e.message, e.problems);
      throw e;
    }

    // Store it. Every send is a new path, so nothing is ever replaced.
    const path = submissionPath(checked.videoId, deps.now(), sender.id);
    const handles = `, handle(s) ${checked.handles.slice(0, 5).join(', ')}${checked.handles.length > 5 ? ` and ${checked.handles.length - 5} more` : ''}`;
    const stored = await deps.fetch(`https://api.github.com/repos/${repo}/contents/${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': AGENT, 'X-GitHub-Api-Version': '2022-11-28' },
      body: JSON.stringify({ message: `Labels for ${checked.videoId} from Discord user ${sender.username} (${sender.id})${handles}: ${checked.labels} label(s) in ${checked.games} game(s)`, content: base64(text) }),
    });
    if (stored.status !== 201) throw new Refusal(502, 'The file passed the checks but could not be stored. Nothing was kept: send it again in a minute, and save it to a file meanwhile.');

    return answer(200, { ok: true, video: checked.videoId, labels: checked.labels, games: checked.games, receivedAt: deps.now().toISOString() });
  } catch (e) {
    if (e instanceof Refusal) return answer(e.status, { ok: false, error: e.message, problems: e.problems });
    return answer(500, { ok: false, error: 'The receiving program failed. Nothing was stored: tell the project.' });
  }
}
