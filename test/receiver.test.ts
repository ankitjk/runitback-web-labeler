// The receiving program, with the outside world (Discord, GitHub, the schema's host) played by a
// stand-in `fetch`. Nothing here touches the network. The schema is the made-up one.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { handleFor, makePass, PASS_MS, readPass, type Signed } from '../receiver/src/pass';
import { receive, type Env } from '../receiver/src/receive';
import { checkHandle } from '../src/core/handle';
import { checkForImport } from '../src/core/importCheck';
import { authorizeUrl, readCallback } from '../src/core/signin';
import { checkSubmission, MAX_BYTES, SubmissionError, submissionPath } from '../src/core/submission';
import { benchmarkVideoIds, blockedReasons, loadVideoList, VideoListError } from '../src/core/videos';

const schemaText = readFileSync(new URL('./fixtures/schema.json', import.meta.url), 'utf8');
const classes = (JSON.parse(schemaText) as { classes: { id: string }[] }).classes.map((c) => c.id);
const ID = 'abcDEF12345';
const NAME = `${ID}.json`;
const PAGE = 'https://labeller.example/app/';
const file = (extra: Record<string, unknown> = {}, labels: unknown[] = [{ start_sec: 0, end_sec: 20, class: 'idle', source: 'human' }]) => ({
  video_id: ID, video_path: `https://www.youtube.com/watch?v=${ID}`, format: 1, duration_sec: 100, ...extra,
  games: [{ game_number: 1, start_sec: 0, end_sec: 100, labels, course: 'main', mode: 'youtube', labelled_by: ['ada'] }],
});
const text = (f: unknown = file()) => `${JSON.stringify(f, null, 2)}\n`;

// The made-up schema's one group field, as the schema gives it and as it is when the schema requires it.
const course = { id: 'course', name: 'Course', default: 'unknown', values: [{ id: 'unknown' }, { id: 'starter' }, { id: 'main' }, { id: 'dessert' }] };
const required = [{ ...course, required: true }];
const withCourse = (value: unknown, labels?: unknown[]) => {
  const f = file({}, labels);
  if (value === undefined) delete (f.games[0] as Record<string, unknown>).course;
  else f.games[0]!.course = value as string;
  return text(f);
};

describe('a required group field in a file that was sent', () => {
  const refusal = (sent: string, fields: unknown[] = required): SubmissionError | null => {
    try {
      checkSubmission(NAME, sent, classes, 'ada', [], fields as never);
      return null;
    } catch (e) {
      if (e instanceof SubmissionError) return e;
      throw e;
    }
  };

  it('takes a file whose labelled game has it set', () => {
    expect(refusal(withCourse('main'))).toBeNull();
  });

  it('refuses a labelled game that has it at the default, or not at all, and names the game and the field', () => {
    for (const value of ['unknown', undefined]) {
      const e = refusal(withCourse(value));
      expect(e?.problems).toEqual([{ code: 'required_field_not_set', message: 'game 1: Course is not set' }]);
    }
  });

  it('only reminds, and refuses nothing, when the schema does not require the field', () => {
    expect(refusal(withCourse('unknown'), [course])).toBeNull();
    expect(refusal(withCourse('unknown'), [])).toBeNull();
  });

  it('does not check a game that has no labels, and checks each game that has', () => {
    const two = file();
    const first = two.games[0]!;
    two.games = [{ ...first, end_sec: 50, course: 'main' }, { ...first, game_number: 2, start_sec: 50, labels: [], course: 'unknown' }];
    expect(refusal(text(two))).toBeNull();
    two.games[1]!.labels = [{ start_sec: 50, end_sec: 60, class: 'idle', source: 'human' }];
    expect(refusal(text(two))?.problems).toEqual([{ code: 'required_field_not_set', message: 'game 2: Course is not set' }]);
  });

  it('applies to a gold file as well', () => {
    const gold = { ...file({ role: 'gold', fps: 60, resolution: [1920, 1080] }) };
    gold.games[0]!.course = 'unknown';
    gold.games[0]!.mode = 'local';
    expect(checkForImport(gold, NAME, 'gold', null, classes, [], required).map((p) => p.code)).toContain('required_field_not_set');
    gold.games[0]!.course = 'main';
    expect(checkForImport(gold, NAME, 'gold', null, classes, [], required).map((p) => p.code)).not.toContain('required_field_not_set');
  });

  it('refuses a value the schema does not list, required or not', () => {
    for (const fields of [required, [course]]) {
      expect(refusal(withCourse('soup'), fields)?.problems.map((p) => p.code)).toEqual(['field_value_not_in_schema']);
    }
  });
});

describe('checking a file that was sent', () => {
  it('takes a labelled file and says what is in it', () => {
    expect(checkSubmission(NAME, text(), classes, 'ada')).toEqual({ videoId: ID, games: 1, labels: 1, handles: ['ada'] });
  });

  it.each([
    ['a name that is not the video id', () => checkSubmission('labels.json', text(), classes, 'ada'), /named after its video/],
    ['a path in the name', () => checkSubmission(`../${NAME}`, text(), classes, 'ada'), /named after its video/],
    ['text that is not JSON', () => checkSubmission(NAME, 'hello', classes, 'ada'), /not JSON/],
    ['something that is not a label file', () => checkSubmission(NAME, '{"video_id": 5}', classes, 'ada'), /abcDEF12345\.json/],
    ['a gold file', () => checkSubmission(NAME, text(file({ role: 'gold', fps: 60, resolution: [1920, 1080] })), classes, 'ada'), /gold/],
    ['a file with no labels', () => checkSubmission(NAME, text(file({}, [])), classes, 'ada'), /no labels/],
    ['text too long to be a label file', () => checkSubmission(NAME, text(file({ note: 'é'.repeat(MAX_BYTES / 2 + 1) })), classes, 'ada'), /larger than/],
  ])('refuses %s', (_what, send, message) => {
    expect(send).toThrow(SubmissionError);
    expect(send).toThrow(message);
  });

  it('refuses what RunItBack would refuse, and lists the reasons', () => {
    const bad = file({ video_id: 'zzzzzzzzzzz' }, [{ start_sec: 0, end_sec: 20, class: 'flying' }, { start_sec: 10, end_sec: 30, class: 'idle' }]);
    try {
      checkSubmission(NAME, text(bad), classes, 'ada');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SubmissionError);
      expect((e as SubmissionError).problems.map((p) => p.code).sort()).toEqual(['class_not_in_schema', 'overlap', 'video_id_not_file_name']);
    }
  });

  it('refuses a file that does not carry the sender\'s handle, or carries something that is not a handle', () => {
    expect(() => checkSubmission(NAME, text(), classes, 'grace')).toThrow(/no game in it carries your code \(grace\)/);
    const withBy = (by: unknown[]) => text({ ...file(), games: [{ ...file().games[0], labelled_by: by }] });
    expect(() => checkSubmission(NAME, withBy([]), classes, 'ada')).toThrow(/carries your code/);
    for (const bad of ['ada\ncloses someone/repo#1', 'a b', 'x'.repeat(41), 5, '']) {
      expect(() => checkSubmission(NAME, withBy(['ada', bad]), classes, 'ada')).toThrow(/is not a handle/);
    }
    expect(checkSubmission(NAME, withBy(['grace', 'ada']), classes, 'ada').handles).toEqual(['grace', 'ada']);
  });

  it('stores each send at its own path, under the video, the time and the sender', () => {
    expect(submissionPath(ID, new Date('2026-12-03T09:45:07.123Z'), '123456789012345678')).toBe(`submissions/${ID}/20261203T094507Z-123456789012345678/${NAME}`);
    expect(() => submissionPath('../../etc', new Date(), '123456789012345678')).toThrow(SubmissionError);
    expect(() => submissionPath(ID, new Date(), '12/../34')).toThrow(SubmissionError);
  });
});

describe('the list of videos not to label', () => {
  const data = {
    list_format: 1, project: 'Kitchen',
    reasons: { gold: 'Kept for testing.', labelled: 'Already labelled.', benchmark: 'Used to measure.' },
    videos: [{ video_id: 'goldGOLD001', reasons: ['gold'] }, { video_id: 'bothBOTH001', reasons: ['labelled', 'gold', 'benchmark'] }, { video_id: 'oddODD00001', reasons: ['quarantined'] }],
  };
  const list = loadVideoList(data, 'videos.json');

  it('gives the list\'s own sentences, in the list\'s order, and nothing for a video that is not on it', () => {
    expect(blockedReasons(list, 'goldGOLD001')).toEqual(['Kept for testing.']);
    expect(blockedReasons(list, 'bothBOTH001')).toEqual(['Kept for testing.', 'Already labelled.', 'Used to measure.']);
    expect(blockedReasons(list, ID)).toEqual([]);
    expect(blockedReasons(list, 'GOLDgold001')).toEqual([]); // the whole id, case included
    expect(benchmarkVideoIds(list)).toEqual(['bothBOTH001']);
  });

  it('stops a video for a reason it has never heard of', () => {
    expect(blockedReasons(list, 'oddODD00001')).toEqual(['RunItBack lists it as not to be labelled (quarantined).']);
    expect(blockedReasons(list, 'oddODD00001', true)).toHaveLength(1);
  });

  it('does not stop a gold file on a video kept for testing or measured on, but does on one already labelled', () => {
    expect(blockedReasons(list, 'goldGOLD001', true)).toEqual([]);
    expect(blockedReasons(list, 'bothBOTH001', true)).toEqual(['Already labelled.']);
  });

  it.each([
    ['not an object', []], ['another format', { ...data, list_format: 2 }], ['no reasons', { ...data, reasons: undefined }], ['a reason with no sentence', { ...data, reasons: { gold: '' } }],
    ['videos that are not a list', { ...data, videos: {} }], ['a video with no id', { ...data, videos: [{ reasons: ['gold'] }] }],
    ['a video with no reason', { ...data, videos: [{ video_id: 'goldGOLD001', reasons: [] }] }], ['a video listed twice', { ...data, videos: [data.videos[0], data.videos[0]] }],
  ])('refuses a list with %s, so a broken list never reads as nothing blocked', (_what, bad) => {
    expect(() => loadVideoList(bad, 'videos.json')).toThrow(VideoListError);
    expect(() => loadVideoList(bad, 'videos.json')).toThrow(/^videos\.json: /);
  });

  it('reads RunItBack\'s published list', () => {
    const real = loadVideoList(JSON.parse(readFileSync(new URL('./label_format/schemas/runitback/videos.json', import.meta.url), 'utf8')));
    expect(real.videos.size).toBeGreaterThan(0);
    for (const [id] of real.videos) expect(blockedReasons(real, id).length).toBeGreaterThan(0);
  });
});

describe('the sign-in address', () => {
  it('asks Discord for a code, with the challenge, and for nothing more than identity and membership', () => {
    const url = new URL(authorizeUrl('42', PAGE, 'st4te', 'ch4llenge'));
    expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code', client_id: '42', scope: 'identify guilds.members.read', state: 'st4te', redirect_uri: PAGE,
      code_challenge: 'ch4llenge', code_challenge_method: 'S256', prompt: 'none',
    });
  });

  it('reads the answer, and does not mistake the page\'s own links for one', () => {
    expect(readCallback('?code=abc%2F1&state=st4te')).toEqual({ code: 'abc/1', state: 'st4te' });
    expect(readCallback('?error=access_denied&error_description=The+user+said+no&state=s')).toEqual({ error: 'The user said no', state: 's' });
    expect(readCallback('?error=access_denied')).toEqual({ error: 'access_denied', state: null });
    for (const own of ['', '?v=abcDEF12345&fps=60', '?code=abc', '?state=s', '?schema=%E0%A4%A']) expect(readCallback(own)).toBeNull();
  });
});

describe('the receiving program', () => {
  const KEY = 'k'.repeat(40);
  const HKEY = 'h'.repeat(40);
  const DISCORD_ID = '123456789012345678';
  const env: Env = {
    DISCORD_CLIENT_ID: '42', DISCORD_GUILD_ID: '777', GITHUB_TOKEN: 'gh-secret', SUBMISSIONS_REPO: 'someone/submissions', SESSION_KEY: KEY, HANDLE_KEY: HKEY,
    ALLOWED_REDIRECTS: `${PAGE}, http://localhost:5173/, not an address`, SCHEMA_URL: 'https://schema.example/schema.json', VIDEOS_URL: 'https://videos.example/videos.json',
  };
  const NOW = Date.parse('2026-12-03T09:45:07.000Z');
  type Call = { url: string; init?: RequestInit };
  const LIST = {
    list_format: 1, project: 'Kitchen',
    reasons: { gold: 'Kept for testing.', labelled: 'Already labelled.', benchmark: 'Used to measure.' },
    videos: [{ video_id: 'goldGOLD001', reasons: ['gold'] }, { video_id: 'doneDONE001', reasons: ['labelled'] }, { video_id: 'markMARK001', reasons: ['benchmark'] }],
  };
  /** The outside world. `over` replaces the answer of any address that contains the key. `at` moves the clock. */
  const world = (over: Record<string, (init?: RequestInit) => Response> = {}, at = NOW) => {
    const calls: Call[] = [];
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    const answers: Record<string, (init?: RequestInit) => Response> = {
      'schema.example': () => new Response(schemaText),
      'videos.example': () => reply(200, LIST),
      // Nobody has sent this video, and nothing is reopened, unless a test says otherwise.
      '/contents/submissions/': (init) => (init?.method === 'PUT' ? reply(201, { content: { path: 'x' }, commit: { sha: 'abc' } }) : reply(404, {})),
      '/contents/reopen/': () => reply(404, {}),
      '/oauth2/token': () => reply(200, { access_token: 'user-token', token_type: 'Bearer', expires_in: 604800 }),
      '/users/@me/guilds/777/member': () => reply(200, { roles: [], joined_at: '2026-01-01T00:00:00Z' }),
      '/users/@me': () => reply(200, { id: '123456789012345678', username: 'ada.l', global_name: 'Ada' }),
      'api.github.com': () => reply(201, { content: { path: 'x' }, commit: { sha: 'abc' } }),
      ...over,
    };
    const fetch = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const key = Object.keys(answers).sort((a, b) => b.length - a.length).find((k) => url.includes(k));
      if (!key) throw new Error(`unexpected request to ${url}`);
      return answers[key]!(init);
    };
    return { calls, deps: { fetch, now: () => new Date(at) } };
  };
  const post = (path: string, body: unknown, init: { origin?: string; method?: string } = {}) =>
    new Request(`https://receiver.example${path}`, {
      method: init.method ?? 'POST',
      headers: { 'Content-Type': 'application/json', ...(init.origin === '' ? {} : { Origin: init.origin ?? 'https://labeller.example' }) },
      body: init.method === 'OPTIONS' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
  const run = async (request: Request, w = world(), e: Env = env) => {
    const response = await receive(request, e, w.deps);
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> | null, headers: response.headers, calls: w.calls };
  };
  const grant = { code: 'one-time', verifier: 'v3rifier', redirect: PAGE };
  const signIn = (body: Record<string, unknown> = {}, w = world(), init = {}) => run(post('/signin', { ...grant, ...body }, init), w);
  const aPass = async (who: Partial<Signed> = {}) => makePass({ id: DISCORD_ID, handle: await handleFor(DISCORD_ID, HKEY), exp: NOW + PASS_MS, ...who }, KEY);
  /** A file labelled by the signed-in person: their handle is on it. */
  const mine = async (f: Record<string, unknown> = file()) => text({ ...f, games: [{ ...(f.games as Record<string, unknown>[])[0], labelled_by: ['ada', await handleFor(DISCORD_ID, HKEY)] }] });
  const submit = async (body: Record<string, unknown> = {}, w = world(), init = {}) => run(post('/submit', { name: NAME, text: await mine(), pass: await aPass(), ...body }, init), w);

  describe('signing in', () => {
    it('gives a member a pass for a week, under a code that is not their name', async () => {
      const { status, body, headers, calls } = await signIn();
      const handle = await handleFor(DISCORD_ID, HKEY);
      expect(status).toBe(200);
      expect(body).toMatchObject({ ok: true, handle, expires: new Date(NOW + PASS_MS).toISOString() });
      expect(PASS_MS).toBe(7 * 24 * 60 * 60 * 1000);
      expect(headers.get('Access-Control-Allow-Origin')).toBe('https://labeller.example');
      expect(await readPass(String(body?.pass), KEY, NOW)).toEqual({ id: DISCORD_ID, handle, exp: NOW + PASS_MS });
      // The username Discord sent is nowhere in the answer, readable or inside the pass.
      const inside = Buffer.from(String(body?.pass).split('.')[0]!, 'base64url').toString('utf8');
      expect(JSON.stringify(body) + inside).not.toMatch(/ada\.l|Ada/);
      // The code is traded with the verifier and no secret; the token goes only to Discord and is not in the answer.
      const trade = calls.find((c) => c.url.endsWith('/oauth2/token'))!;
      expect(Object.fromEntries(new URLSearchParams(String(trade.init?.body)))).toEqual({ client_id: '42', grant_type: 'authorization_code', code: 'one-time', redirect_uri: PAGE, code_verifier: 'v3rifier' });
      for (const c of calls.filter((x) => x.url.includes('discord.com/api/v10/users'))) expect((c.init?.headers as Record<string, string>).Authorization).toBe('Bearer user-token');
      expect(calls.map((c) => c.url)).toEqual(['https://discord.com/api/v10/oauth2/token', 'https://discord.com/api/v10/users/@me', 'https://discord.com/api/v10/users/@me/guilds/777/member']);
      expect(JSON.stringify(body)).not.toMatch(/user-token|gh-secret|kkkk|hhhh/);
    });

    it.each([
      ['someone who is not in the server', { '/users/@me/guilds/777/member': () => new Response('{"code":10004}', { status: 404 }) }, 403, /need to be a member of the project's Discord server/],
      ['a code Discord does not accept', { '/oauth2/token': () => new Response('{"error":"invalid_grant"}', { status: 400 }) }, 401, /did not accept the sign-in/],
      ['an answer from Discord with no user in it', { '/users/@me': () => new Response('{}', { status: 200 }) }, 502, /did not say who you are/],
      ['Discord being busy', { '/users/@me/guilds/777/member': () => new Response('{}', { status: 429 }) }, 503, /busy/],
    ])('gives no pass to %s', async (_what, over, status, message) => {
      const out = await signIn({}, world(over as Record<string, () => Response>));
      expect(out.status).toBe(status);
      expect(String(out.body?.error)).toMatch(message);
      expect(out.body?.pass).toBeUndefined();
    });

    it('answers only the page, and only for an address Discord was given', async () => {
      for (const out of [await signIn({}, world(), { origin: 'https://evil.example' }), await signIn({}, world(), { origin: '' }), await signIn({ redirect: 'https://labeller.example/other/' })]) {
        expect(out.status).toBe(403);
        expect(out.calls).toHaveLength(0);
      }
      expect((await signIn({ code: 5 })).status).toBe(400);
    });
  });

  describe('the handle', () => {
    it('is a code: the same for the same account, different for another, and a handle', async () => {
      const handle = await handleFor(DISCORD_ID, HKEY);
      expect(handle).toMatch(/^rib-[a-z2-7]{10}$/);
      expect(checkHandle(handle)).toBe(handle);
      expect(await handleFor(DISCORD_ID, HKEY)).toBe(handle);
      expect(await handleFor('123456789012345679', HKEY)).not.toBe(handle);
      // Without the key it cannot be made, so it cannot be matched to an account by trying ids.
      expect(await handleFor(DISCORD_ID, 'x'.repeat(40))).not.toBe(handle);
      expect(handle).not.toContain(DISCORD_ID.slice(0, 6));
    });

    it('does not depend on the username, which may be anything', async () => {
      const odd = await signIn({}, world({ '/users/@me': () => new Response(JSON.stringify({ id: DISCORD_ID, username: 'Ada Lovelace@example.com' }), { status: 200 }) }));
      expect(odd.status).toBe(200);
      expect(odd.body?.handle).toBe(await handleFor(DISCORD_ID, HKEY));
      const none = await signIn({}, world({ '/users/@me': () => new Response(JSON.stringify({ id: DISCORD_ID }), { status: 200 }) }));
      expect(none.body?.handle).toBe(await handleFor(DISCORD_ID, HKEY));
    });
  });

  describe('a pass', () => {
    it('is refused when it has run out, was changed, or was signed with another key', async () => {
      const pass = await aPass();
      expect(await readPass(pass, KEY, NOW + PASS_MS - 1)).not.toBeNull();
      expect(await readPass(pass, KEY, NOW + PASS_MS)).toBeNull();
      expect(await readPass(pass, 'x'.repeat(40), NOW)).toBeNull();
      const [payload, signature] = pass.split('.') as [string, string];
      const forged = Buffer.from(JSON.stringify({ id: '999999999999999999', handle: 'rib-aaaaaaaaaa', exp: NOW + PASS_MS })).toString('base64url');
      expect(await readPass(`${forged}.${signature}`, KEY, NOW)).toBeNull();
      expect(await readPass(`${payload}.${signature.slice(0, -2)}AA`, KEY, NOW)).toBeNull();
      for (const junk of ['', 'a.b.c', 'no-dot', `${payload}.`, '!!!.???']) expect(await readPass(junk, KEY, NOW)).toBeNull();
    });
  });

  describe('a label file', () => {
    it('is stored exactly as sent, at its own path under the sender\'s Discord id, without asking Discord again', async () => {
      const { status, body, calls } = await submit();
      expect(status).toBe(200);
      expect(body).toEqual({ ok: true, video: ID, labels: 1, games: 1, receivedAt: '2026-12-03T09:45:07.000Z' });
      expect(calls.map((c) => `${c.init?.method ?? 'GET'} ${new URL(c.url).host}`)).toEqual(['GET schema.example', 'GET videos.example', 'GET api.github.com', 'PUT api.github.com']);
      const put = calls.find((c) => c.init?.method === 'PUT')!;
      expect(put.url).toBe(`https://api.github.com/repos/someone/submissions/contents/submissions/${ID}/20261203T094507Z-123456789012345678/${NAME}`);
      expect(put.init?.method).toBe('PUT');
      expect((put.init?.headers as Record<string, string>).Authorization).toBe('Bearer gh-secret');
      const stored = JSON.parse(String(put.init?.body)) as { message: string; content: string };
      const handle = await handleFor(DISCORD_ID, HKEY);
      expect(Buffer.from(stored.content, 'base64').toString('utf8')).toBe(await mine());
      expect(stored.message).toBe(`Labels for ${ID} from Discord id ${DISCORD_ID} (${handle}), handle(s) ada, ${handle}: 1 label(s) in 1 game(s)`);
      expect(JSON.stringify(body)).not.toMatch(/gh-secret|submissions\//);
    });

    describe('telling the owner', () => {
      const HOOK = 'https://discord.com/api/webhooks/1234567890/aB-c_D';
      const hooked = (answer: () => Response = () => new Response(null, { status: 204 })) => world({ 'discord.com/api/webhooks/': answer });
      const told = (calls: Call[]) => calls.filter((c) => c.url.includes('/webhooks/'));

      it('posts one message to the channel after the file is stored, with the handle and never the Discord id', async () => {
        const out = await run(post('/submit', { name: NAME, text: await mine(), pass: await aPass() }), hooked(), { ...env, NOTIFY_WEBHOOK: HOOK });
        expect(out.status).toBe(200);
        expect(out.calls.map((c) => `${c.init?.method ?? 'GET'} ${new URL(c.url).host}`)).toEqual(['GET schema.example', 'GET videos.example', 'GET api.github.com', 'PUT api.github.com', 'POST discord.com']);
        const [message] = told(out.calls);
        expect(message!.url).toBe(HOOK);
        const sent = JSON.parse(String(message!.init?.body)) as { content: string; allowed_mentions: unknown };
        const handle = await handleFor(DISCORD_ID, HKEY);
        expect(sent.content).toBe(`Labels received: 1 label(s) in 1 game(s), from ${handle}.\nVideo: https://www.youtube.com/watch?v=${ID}\nStored in: <https://github.com/someone/submissions/tree/HEAD/submissions/${ID}>`);
        expect(sent.allowed_mentions).toEqual({ parse: [] });
        // It carries a time limit, since the labeller is waiting for the answer.
        expect(message!.init?.signal).toBeInstanceOf(AbortSignal);
        expect(String(message!.init?.body)).not.toContain(DISCORD_ID);
        expect(String(message!.init?.body)).not.toContain('gh-secret');
        expect(JSON.stringify(out.body)).not.toContain('webhooks');
      });

      it('posts nothing when no address is set, or the address is not a Discord webhook', async () => {
        for (const address of [undefined, '', 'https://example.com/api/webhooks/1/a', 'https://discord.com.example/api/webhooks/1/a', 'http://discord.com/api/webhooks/1/a', `${HOOK}/slack?x=1`]) {
          const out = await run(post('/submit', { name: NAME, text: await mine(), pass: await aPass() }), hooked(), { ...env, NOTIFY_WEBHOOK: address });
          expect(out.status).toBe(200);
          expect(told(out.calls)).toHaveLength(0);
        }
      });

      it('still says the file was received when the message cannot be posted', async () => {
        for (const answer of [() => new Response('{}', { status: 404 }), () => new Response('{}', { status: 429 }), () => { throw new Error('no network'); }]) {
          const out = await run(post('/submit', { name: NAME, text: await mine(), pass: await aPass() }), hooked(answer), { ...env, NOTIFY_WEBHOOK: HOOK });
          expect(out.status).toBe(200);
          expect(out.body?.ok).toBe(true);
          expect(told(out.calls)).toHaveLength(1);
        }
      });

      it('posts nothing for a file that was refused or could not be stored', async () => {
        const hookEnv = { ...env, NOTIFY_WEBHOOK: HOOK };
        const bad = await mine(file({}, [{ start_sec: 0, end_sec: 20, class: 'flying' }]));
        const refused = await run(post('/submit', { name: NAME, text: bad, pass: await aPass() }), hooked(), hookEnv);
        expect(refused.status).toBe(422);
        const unstored = world({ 'discord.com/api/webhooks/': () => new Response(null, { status: 204 }), '/contents/submissions/': (init) => new Response('{}', { status: init?.method === 'PUT' ? 409 : 404 }) });
        const failed = await run(post('/submit', { name: NAME, text: await mine(), pass: await aPass() }), unstored, hookEnv);
        expect(failed.status).toBe(502);
        const check = await run(post('/check', { video: ID, pass: await aPass() }), hooked(), hookEnv);
        expect(check.status).toBe(200);
        for (const out of [refused, failed, check]) expect(told(out.calls)).toHaveLength(0);
      });
    });

    it('is not stored without a good pass', async () => {
      for (const pass of ['', 'made.up', await makePass({ id: DISCORD_ID, handle: 'rib-aaaaaaaaaa', exp: NOW - 1 }, KEY), await makePass({ id: '1', handle: 'x', exp: NOW + 1000 }, 'another key, long enough to be one')]) {
        const out = await submit({ pass });
        expect(out.status).toBe(401);
        expect(String(out.body?.error)).toMatch(/sign in again/i);
        expect(out.calls).toHaveLength(0);
      }
      expect((await submit({ pass: 5 })).status).toBe(400);
    });

    it('is not stored when RunItBack would refuse it, and the reasons are given', async () => {
      const bad = await mine(file({}, [{ start_sec: 0, end_sec: 20, class: 'flying' }]));
      const { status, body, calls } = await submit({ text: bad });
      expect(status).toBe(422);
      expect((body?.problems as { code: string }[]).map((p) => p.code)).toEqual(['class_not_in_schema']);
      expect(calls.map((c) => c.url)).toEqual(['https://schema.example/schema.json', 'https://videos.example/videos.json']);
    });

    it('says so when it could not be stored, or the classes could not be loaded', async () => {
      const unstored = await submit({}, world({ '/contents/submissions/': (init) => new Response('{}', { status: init?.method === 'PUT' ? 409 : 404 }) }));
      expect(unstored.status).toBe(502);
      expect(String(unstored.body?.error)).toMatch(/could not be stored/);
      const noClasses = await submit({}, world({ 'schema.example': () => new Response('nope', { status: 500 }) }));
      expect(noClasses.status).toBe(502);
      expect(noClasses.calls).toHaveLength(1);
      const noList = await submit({}, world({ 'videos.example': () => new Response('nope', { status: 404 }) }));
      expect(noList.status).toBe(502);
      expect(String(noList.body?.error)).toMatch(/list of videos/);
      expect(noList.calls.some((c) => c.url.includes('api.github.com'))).toBe(false);
    });

    it('is taken from the page only', async () => {
      for (const init of [{ origin: 'https://evil.example' }, { origin: '' }]) {
        const out = await submit({}, world(), init);
        expect(out.status).toBe(403);
        expect(out.calls).toHaveLength(0);
      }
      // Far too large is refused before it is read as a file; a little too large, when the text is measured.
      expect((await submit({ text: 'x'.repeat(2 * MAX_BYTES + 20_000) })).status).toBe(413);
      const over = await submit({ text: 'x'.repeat(MAX_BYTES + 20_000) });
      expect(over.status).toBe(422);
      expect(String(over.body?.error)).toMatch(/larger than/);
      expect((await run(post('/submit', 'not json'))).status).toBe(400);
    });
  });

  it('does not take a file that does not carry the sender\'s code', async () => {
    const out = await submit({ pass: await aPass({ handle: 'rib-someoneelse' }) });
    expect(out.status).toBe(422);
    expect(String(out.body?.error)).toMatch(/carries your code \(rib-someoneelse\)/);
    expect((await submit({ text: text() })).status).toBe(422); // a file with only a typed handle on it
    expect(out.calls.some((c) => c.url.includes('api.github.com'))).toBe(false);
  });

  it('never takes a request with no origin, even when its list of pages is badly written', async () => {
    const out = await run(post('/submit', {}, { origin: '' }), world(), { ...env, ALLOWED_REDIRECTS: 'not an address, ,' });
    expect(out.status).toBe(403);
    expect((await receive(post('/submit', {}, { method: 'OPTIONS', origin: '' }), { ...env, ALLOWED_REDIRECTS: 'junk' }, world().deps)).status).toBe(403);
  });

  describe('videos that are not to be labelled', () => {
    const sentBy = (...ids: string[]) => () => new Response(JSON.stringify(ids.map((id, i) => ({ name: `2026120${i + 1}T000000Z-${id}`, type: 'dir' }))), { status: 200 });
    const check = async (video: string, w = world()) => run(post('/check', { video, pass: await aPass() }), w);
    /** A file for another video, labelled by the signed-in person. */
    const fileFor = async (video: string) => ({ name: `${video}.json`, text: await mine({ ...file(), video_id: video, video_path: `https://www.youtube.com/watch?v=${video}` }) });

    it('lets a free video be started and sent', async () => {
      const out = await check(ID);
      expect(out.status).toBe(200);
      expect(out.body).toEqual({ ok: true });
      expect(out.calls.map((c) => c.url)).toEqual(['https://videos.example/videos.json', `https://api.github.com/repos/someone/submissions/contents/submissions/${ID}`]);
    });

    it.each([['goldGOLD001', /Kept for testing\./], ['doneDONE001', /Already labelled\./], ['markMARK001', /Used to measure\./]])('refuses %s, with the list\'s own sentence, before the work and when a file arrives', async (video, sentence) => {
      const before = await check(video);
      expect(before.status).toBe(409);
      expect(String(before.body?.error)).toMatch(sentence);
      const after = await submit(await fileFor(video));
      expect([409, 422]).toContain(after.status); // a benchmark video is also one of RunItBack's own refusals
      expect(after.calls.some((c) => c.init?.method === 'PUT')).toBe(false);
    });

    it('refuses a benchmark video by RunItBack\'s own check too', async () => {
      const out = await submit(await fileFor('markMARK001'));
      expect(out.status).toBe(422);
      expect((out.body?.problems as { code: string }[]).map((p) => p.code)).toEqual(['benchmark_video']);
    });

    it('compares the whole video id', async () => {
      expect((await check('goldGOLD002')).status).toBe(200);
      expect((await check('GOLDgold001')).status).toBe(200);
    });

    it('refuses a video someone else has already sent, unless the owner reopened it', async () => {
      const other = world({ [`/contents/submissions/${ID}`]: sentBy('999999999999999999') });
      const before = await check(ID, other);
      expect(before.status).toBe(409);
      expect(String(before.body?.error)).toMatch(/Someone else has already sent labels/);
      const after = await submit({}, world({ [`/contents/submissions/${ID}`]: (init) => (init?.method === 'PUT' ? new Response('{}', { status: 201 }) : sentBy('999999999999999999')()) }));
      expect(after.status).toBe(409);
      expect(after.calls.some((c) => c.init?.method === 'PUT')).toBe(false);

      const reopened = world({ [`/contents/submissions/${ID}`]: sentBy('999999999999999999'), [`/contents/reopen/${ID}`]: () => new Response('{"type":"file"}', { status: 200 }) });
      expect((await check(ID, reopened)).status).toBe(200);
      // Reopening one video opens no other.
      expect((await check(ID, world({ [`/contents/submissions/${ID}`]: sentBy('999999999999999999'), '/contents/reopen/zzzzzzzzzzz': () => new Response('{}', { status: 200 }) }))).status).toBe(409);
    });

    it('lets a person send their own video again, but not once someone else has too', async () => {
      expect((await check(ID, world({ [`/contents/submissions/${ID}`]: sentBy(DISCORD_ID, DISCORD_ID) }))).status).toBe(200);
      const again = await submit({}, world({ [`/contents/submissions/${ID}`]: (init) => (init?.method === 'PUT' ? new Response('{}', { status: 201 }) : sentBy(DISCORD_ID)()) }));
      expect(again.status).toBe(200);
      expect((await check(ID, world({ [`/contents/submissions/${ID}`]: sentBy(DISCORD_ID, '999999999999999999') }))).status).toBe(409);
      // An id that only ends like the sender's is someone else.
      expect((await check(ID, world({ [`/contents/submissions/${ID}`]: sentBy(`9${DISCORD_ID}`) }))).status).toBe(409);
    });

    it('lets nothing through when it cannot tell', async () => {
      const cases: Record<string, () => Response>[] = [
        { 'videos.example': () => new Response('nope', { status: 500 }) },
        { 'videos.example': () => new Response(JSON.stringify({ ...LIST, list_format: 2 }), { status: 200 }) },
        { 'videos.example': () => new Response(JSON.stringify({ ...LIST, videos: 'none' }), { status: 200 }) },
        { [`/contents/submissions/${ID}`]: () => new Response('{}', { status: 500 }) },
        { [`/contents/submissions/${ID}`]: () => new Response('{"not":"a list"}', { status: 200 }) },
        { [`/contents/submissions/${ID}`]: sentBy('999999999999999999'), [`/contents/reopen/${ID}`]: () => new Response('{}', { status: 500 }) },
      ];
      for (const over of cases) {
        const out = await check(ID, world(over));
        expect(out.status).toBe(502);
      }
    });

    it('answers only someone who is signed in, about something that is a video id', async () => {
      expect((await run(post('/check', { video: ID, pass: 'made.up' }))).status).toBe(401);
      expect((await run(post('/check', { video: '../../etc', pass: await aPass() }))).status).toBe(400);
      expect((await run(post('/check', { video: ID, pass: await aPass() }, { origin: 'https://evil.example' }))).status).toBe(403);
    });
  });

  it('has nothing at other addresses or for other methods', async () => {
    expect((await run(post('/', {}))).status).toBe(404);
    expect((await run(post('/submit', {}, { method: 'PUT' }))).status).toBe(405);
    expect((await run(post('/signin', {}, { method: 'PUT' }))).status).toBe(405);
  });

  it('answers the browser\'s question before a request, for the page only', async () => {
    const ok = await receive(post('/submit', {}, { method: 'OPTIONS' }), env, world().deps);
    expect(ok.status).toBe(204);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://labeller.example');
    expect((await receive(post('/signin', {}, { method: 'OPTIONS', origin: 'https://evil.example' }), env, world().deps)).status).toBe(403);
    expect((await receive(post('/signin', {}, { method: 'OPTIONS', origin: 'http://localhost:5173' }), env, world().deps)).status).toBe(204);
  });

  it('refuses to work until it is set up, and hides its own failures', async () => {
    for (const missing of ['DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID', 'GITHUB_TOKEN', 'SUBMISSIONS_REPO', 'SESSION_KEY', 'HANDLE_KEY'] as const) {
      for (const out of [await run(post('/signin', grant), world(), { ...env, [missing]: '' }), await run(post('/submit', { name: NAME, text: await mine(), pass: await aPass() }), world(), { ...env, [missing]: '' })]) {
        expect(out.status).toBe(500);
        expect(out.calls).toHaveLength(0);
      }
    }
    expect((await run(post('/signin', grant), world(), { ...env, SESSION_KEY: 'too short' })).status).toBe(500);
    expect((await run(post('/signin', grant), world(), { ...env, HANDLE_KEY: 'too short' })).status).toBe(500);
    expect((await run(post('/signin', grant), world(), { ...env, HANDLE_KEY: KEY })).status).toBe(500); // the two keys must differ
    const broken = world();
    broken.deps.fetch = async () => { throw new Error('secret detail gh-secret'); };
    const out = await run(post('/signin', grant), broken);
    expect(out.status).toBe(500);
    expect(JSON.stringify(out.body)).not.toContain('gh-secret');
  });
});
