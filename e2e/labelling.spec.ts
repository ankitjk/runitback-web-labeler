// The labelling screen: the keys, the top bar, the explanations, and work that is kept.
import { expect, HANDLE, makeLabel, openPage, settled, startLabelling, test, VIDEO } from './page';

test('opens the guide by itself the first time a video is opened, and not the second', async ({ page }) => {
  await openPage(page, { guideSeen: false });
  await startLabelling(page);
  const guide = page.getByRole('dialog', { name: 'How to label' });
  await expect(guide).toBeVisible();
  // No key labels behind the guide.
  await page.keyboard.press('1');
  await guide.getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('.segments h3')).toContainText('(0)');
  await expect(page.locator('.current')).toContainText('press a class key to label');
  await page.getByRole('button', { name: 'Close video' }).click();
  await startLabelling(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('names the video by its title, highlights Complete, and does not show the labeller\'s code', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  const bar = page.locator('.labeler header');
  await expect(bar.locator('.what')).toHaveText('A made-up cooking video');
  await expect(bar).not.toContainText(HANDLE);
  await expect(bar.getByRole('button', { name: 'Complete' })).toHaveClass(/primary/);
  await expect(bar.getByRole('button', { name: 'Download current labels' })).not.toHaveClass(/primary/);
});

test('a class key starts a label, E closes it, and Ctrl+Z takes it away', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  await page.keyboard.press('1');
  await expect(page.locator('.current')).toContainText('chopping');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('ArrowRight');
    if (i === 0) await settled(page);
  }
  await page.keyboard.press('e');
  const rows = page.locator('.segments tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('chopping');
  await expect(rows.first().locator('td').nth(0)).toHaveText('0.000');
  await expect(rows.first().locator('td').nth(1)).toHaveText('0.050'); // three frames at 60 a second
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(0);
});

test('an arrow key does not start a video that has never been played', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  await page.keyboard.press('ArrowRight');
  await settled(page);
  await page.waitForTimeout(700);
  const state = await page.evaluate(() => (window as unknown as { __fakePlayers: { getPlayerState(): number; getCurrentTime(): number }[] }).__fakePlayers[0]!.getPlayerState());
  expect(state).not.toBe(1);
  await expect(page.locator('.time')).toContainText('frame 1');
});

test('the next class key ends one label and starts the next', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  await page.keyboard.press('0');
  await page.keyboard.press('ArrowRight');
  await settled(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('2');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('e');
  const rows = page.locator('.segments tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('idle');
  await expect(rows.nth(1)).toContainText('stirring');
});

test('a class opens its explanation in a window, and no key labels behind it', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  await page.locator('.classes li > button').nth(1).click();
  const window = page.getByRole('dialog', { name: 'chopping' });
  await expect(window).toContainText('A knife is cutting food.');
  await expect(window.locator('img')).toHaveCount(1);
  await page.keyboard.press('1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.current')).toContainText('press a class key to label');
  await page.getByRole('button', { name: 'How to choose' }).click();
  await expect(page.getByRole('dialog', { name: 'How to choose' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('work is kept in the browser and continued from the first screen', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  await makeLabel(page, '1');
  await expect(page.locator('.segments tbody tr')).toHaveCount(1);
  page.once('dialog', (d) => void d.accept()); // "not saved to a file yet: close the video?"
  await page.getByRole('button', { name: 'Close video' }).click();
  const kept = page.locator('.resume li');
  await expect(kept).toContainText('A made-up cooking video');
  await expect(kept).toContainText('1 label(s)');
  await kept.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.time')).toContainText('frame');
  await expect(page.locator('.segments tbody tr')).toHaveCount(1);
  await expect(page.locator('.status')).toContainText('Continuing at');
});

test('"Download current labels" downloads a file named after the video', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  await makeLabel(page, '1');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download current labels' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`${VIDEO}.json`);
  const data = JSON.parse(await (await file.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8')));
  expect(data.video_id).toBe(VIDEO);
  expect(data.games[0].labelled_by).toEqual([HANDLE]);
  expect(data.games[0].mode).toBe('youtube');
  expect(data.games[0].labels).toHaveLength(1);
});
