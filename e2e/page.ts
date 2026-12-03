// What every test of the page starts from: the built page in a real browser,
// with each outside place the page talks to played by a stand-in.
//
//   RunItBack's schema      -> the made-up schema in test/fixtures (a test may change it first)
//   RunItBack's video list  -> a made-up list with one listed video
//   YouTube's player script -> e2e/fake-youtube.js: a clock, no video
//   the receiving program   -> answers written here; what was sent is kept for the test to read
//   Discord                 -> never reached: a test that needs a sign-in puts one in the browser's storage
//
// Any other request fails the test, so a new outside request cannot arrive unseen.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { GUIDE_SEEN_KEY, SIGNIN_KEY } from '../src/core/autosave';
import { SCHEMA_URL, VIDEOS_URL } from '../src/core/project';
import { RECEIVER } from './addresses';

const here = import.meta.dirname;
const fixtureSchema = JSON.parse(fs.readFileSync(path.join(here, '..', 'test', 'fixtures', 'schema.json'), 'utf8'));
const fakeYouTube = fs.readFileSync(path.join(here, 'fake-youtube.js'), 'utf8');
/** A one-pixel picture, for the example images beside a schema. Made here, so no picture is kept in the repo. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==', 'base64');

/** Made-up video ids: one free to label, one the list says not to label. */
export const VIDEO = 'abcDEF12345';
export const LISTED = 'zzzLISTED01';
export const address = (id: string) => `https://www.youtube.com/watch?v=${id}`;
/** The code a sign-in gives. Made up, in the shape of a real one. */
export const HANDLE = 'rib-abcdefghij';

/** The outside world as the page sees it. A test changes it before the page asks. */
export interface World {
  /** The schema served as RunItBack's. */
  schema: any;
  /** Other schemas, by address, for a link that names one with `?schema=`. */
  otherSchemas: Record<string, unknown>;
  /** The list of videos not to label; null makes the request for it fail. */
  videos: unknown;
  /** Every file handed to the receiving program. */
  sent: { name: string; text: string; pass: string }[];
  /** What the receiving program answers to a send; the default takes the file. */
  submitAnswer: { status: number; body: unknown } | null;
  /** Requests to places the page has no business talking to. */
  unexpected: string[];
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };

export const test = base.extend<{ world: World }>({
  world: [async ({ context, baseURL }, use) => {
    const world: World = {
      schema: structuredClone(fixtureSchema),
      otherSchemas: {},
      videos: { list_format: 1, reasons: { taken: 'Someone has already labelled it.' }, videos: [{ video_id: LISTED, reasons: ['taken'] }] },
      sent: [],
      submitAnswer: null,
      unexpected: [],
    };
    const schemaFolder = SCHEMA_URL.slice(0, SCHEMA_URL.lastIndexOf('/') + 1);
    // On the whole browser context, so a window the page opens is covered too.
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = request.url();
      const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (url.startsWith(baseURL ?? 'http://localhost')) return route.continue();
      if (url === SCHEMA_URL) return json(world.schema);
      if (url in world.otherSchemas) return json(world.otherSchemas[url]);
      if (url === VIDEOS_URL) return world.videos === null ? json({ error: 'made-up failure' }, 500) : json(world.videos);
      if (url === 'https://www.youtube.com/iframe_api') return route.fulfill({ contentType: 'text/javascript', body: fakeYouTube });
      if (url.startsWith(schemaFolder) && /\.(jpg|png)$/.test(url)) return route.fulfill({ contentType: 'image/png', body: PIXEL });
      if (url === `${RECEIVER}/check`) return json({ ok: true });
      if (url === `${RECEIVER}/submit`) {
        const body = request.postDataJSON() as World['sent'][number];
        world.sent.push(body);
        if (world.submitAnswer) return json(world.submitAnswer.body, world.submitAnswer.status);
        const file = JSON.parse(body.text) as { games: { labels: unknown[] }[] };
        return json({ ok: true, receivedAt: '2026-01-02T03:04:05.000Z', games: file.games.length, labels: file.games.reduce((n, g) => n + g.labels.length, 0) });
      }
      world.unexpected.push(`${request.method()} ${url}`);
      return route.abort();
    });
    await use(world);
    expect(world.unexpected, 'the page asked for something outside the places it may talk to').toEqual([]);
  }, { auto: true }],
});
export { expect };

/**
 * Open the first screen in a browser that has nothing kept. `signedIn` puts a made-up sign-in in the
 * browser's storage, as a finished Discord sign-in would; `guideSeen` says the guide has been shown before.
 */
export async function openPage(page: Page, { signedIn = true, guideSeen = true, query = '' } = {}): Promise<void> {
  await page.goto(`./${query}`);
  await page.evaluate(([guideKey, signKey, sign, seen, handle]) => {
    localStorage.clear();
    if (seen) localStorage.setItem(guideKey as string, 'yes');
    if (sign) localStorage.setItem(signKey as string, JSON.stringify({ handle, pass: 'a-made-up-pass', expires: new Date(Date.now() + 6 * 86_400_000).toISOString() }));
  }, [GUIDE_SEEN_KEY, SIGNIN_KEY, signedIn, guideSeen, HANDLE] as const);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** Paste a video's address on the first screen and start labelling it. Waits until the labelling screen is ready. */
export async function startLabelling(page: Page, id = VIDEO): Promise<void> {
  await page.getByPlaceholder('https://www.youtube.com/watch?v=').fill(address(id));
  await page.getByRole('button', { name: 'Label on YouTube' }).click();
  await expect(page.locator('.time')).toContainText('frame');
}

/** Wait until the stand-in player is not playing: after the page has settled a first move, or after a pause. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const p = (window as unknown as { __fakePlayers: { getPlayerState(): number }[] }).__fakePlayers[0];
    return p !== undefined && p.getPlayerState() !== 1;
  });
  // The page looks at the player five times a second: let it look once more.
  await page.waitForTimeout(300);
}

/** Make one closed label: the class key, a few frames forward, then E. */
export async function makeLabel(page: Page, classKey: string, frames = 3): Promise<void> {
  await page.keyboard.press(classKey);
  for (let i = 0; i < frames; i++) {
    await page.keyboard.press('ArrowRight');
    if (i === 0) await settled(page);
  }
  await page.keyboard.press('e');
}
