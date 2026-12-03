// The first screen: who may start, what is asked for, and what is refused before any work.
import { address, expect, HANDLE, LISTED, openPage, startLabelling, test, VIDEO } from './page';

test('asks for a Discord sign-in before a video can be chosen', async ({ page }) => {
  await openPage(page, { signedIn: false });
  await expect(page.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Label on YouTube' })).toHaveCount(0);
});

test('shows the code a signed-in labeller works under', async ({ page }) => {
  await openPage(page);
  await expect(page.locator('.who')).toContainText(HANDLE);
  await expect(page.getByRole('button', { name: 'Label on YouTube' })).toBeVisible();
});

test('opens the guide from its button, and Esc closes it', async ({ page }) => {
  await openPage(page);
  await page.getByRole('button', { name: 'How to label' }).click();
  await expect(page.getByRole('dialog', { name: 'How to label' })).toContainText('Reach out to me on Discord');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('wants the whole address of a video, not only its id', async ({ page }) => {
  await openPage(page);
  await page.getByPlaceholder('https://www.youtube.com/watch?v=').fill(VIDEO);
  await page.getByRole('button', { name: 'Label on YouTube' }).click();
  await expect(page.getByRole('alert')).toContainText('Paste the whole address');
  await expect(page.locator('.labeler')).toHaveCount(0);
});

test('refuses a video the project lists as not to be labelled, before the work', async ({ page }) => {
  await openPage(page);
  await page.getByPlaceholder('https://www.youtube.com/watch?v=').fill(address(LISTED));
  await page.getByRole('button', { name: 'Label on YouTube' }).click();
  await expect(page.getByRole('alert')).toContainText('This video is not to be labelled. Someone has already labelled it.');
  await expect(page.locator('.labeler')).toHaveCount(0);
});

for (const [what, videos, says] of [
  ['is in a shape this tool does not read', { list_format: 99 }, 'this tool reads list format 1 only'],
  ['cannot be fetched', null, 'the server answered 500'],
] as const) {
  test(`does not start labelling when the list of videos ${what}`, async ({ page, world }) => {
    world.videos = videos;
    await openPage(page);
    await page.getByPlaceholder('https://www.youtube.com/watch?v=').fill(address(VIDEO));
    await page.getByRole('button', { name: 'Label on YouTube' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Could not load the list of videos that are already done');
    await expect(alert).toContainText(says);
    await expect(alert).toContainText('labelling does not start');
    await expect(page.locator('.labeler')).toHaveCount(0);
  });
}

test('says so when a link names a schema that is not the project\'s, and such labels cannot be sent', async ({ page, world }) => {
  const other = 'https://schemas.test/kitchen/schema.json';
  world.otherSchemas[other] = world.schema;
  await openPage(page, { query: `?schema=${encodeURIComponent(other)}` });
  await expect(page.getByRole('note')).toContainText('not RunItBack\'s');
  await startLabelling(page);
  await expect(page.locator('.labeler header')).toContainText('Not RunItBack\'s schema');
  await expect(page.getByRole('button', { name: 'Complete' })).toHaveCount(0);
});
