// What the schema sets once for each group: the panel, the reminder, the chooser,
// and the refusal to send while a required one is not set.
import { expect, makeLabel, openPage, startLabelling, test, VIDEO } from './page';

/** Eighty made-up names, for a list too long to read through. */
const cooks = ['Ba', 'Ro', 'Mi', 'Ta', 'Lu', 'Ke', 'So', 'Vi'].flatMap((a) => ['rin', 'dal', 'mo', 'xa', 'pel', 'tun', 'gi', 'sor', 'ne', 'lak'].map((b) => a + b));
const cookField = (required: boolean) => ({
  id: 'cook', name: 'Cook', key: 'Y', default: 'unknown', ...(required ? { required: true } : {}),
  values: [{ id: 'unknown', name: 'Unknown' }, ...cooks.map((name) => ({ id: name.toLowerCase(), name }))],
});

test('a value still at its default is outlined with a reminder, until it is set', async ({ page }) => {
  await openPage(page);
  await startLabelling(page);
  const panel = page.locator('.right .group');
  await expect(panel.locator('h3')).toHaveText(/recipe 1 of 1/i);
  await expect(panel.locator('.field.unset')).toHaveCount(1);
  await expect(panel.locator('.remind')).toHaveText('Remember to set the course of this recipe.');
  await page.keyboard.press('t');
  const chooser = page.locator('.chooser');
  await expect(chooser.locator('input')).toHaveCount(0); // a short list has no box to type in
  await chooser.getByRole('button', { name: 'Main' }).click();
  await expect(panel.locator('.field')).toContainText('Main');
  await expect(panel.locator('.field.unset')).toHaveCount(0);
  await expect(panel.locator('.remind')).toHaveCount(0);
});

test('a long list is narrowed by typing, and Enter takes the first one left', async ({ page, world }) => {
  world.schema.group_fields.push(cookField(false));
  await openPage(page);
  await startLabelling(page);
  await page.keyboard.press('y');
  const chooser = page.locator('.chooser');
  await expect(chooser.locator('.values button')).toHaveCount(81);
  await expect(chooser.locator('input')).toBeFocused();
  await page.keyboard.type('ro');
  await expect(chooser.locator('.values button')).toHaveCount(10);
  await page.keyboard.type('x');
  await expect(chooser.locator('.values button')).toHaveText(['Roxa']);
  await page.keyboard.press('Enter');
  await expect(chooser).toHaveCount(0);
  await expect(page.locator('.right .group')).toContainText('Roxa');
});

test('a value that is not required only reminds: the labels can still be sent', async ({ page, world }) => {
  await openPage(page);
  await startLabelling(page);
  await makeLabel(page, '1');
  await page.getByRole('button', { name: 'Complete' }).click();
  const dialog = page.locator('.dialog .check');
  await expect(dialog).toContainText('Recipe 1: course is still Unknown');
  await dialog.getByRole('button', { name: 'Send as it is' }).click();
  await expect(dialog).toContainText('Received by RunItBack');
  expect(world.sent).toHaveLength(1);
  expect(world.sent[0]!.name).toBe(`${VIDEO}.json`);
  expect(world.sent[0]!.pass).toBe('a-made-up-pass');
  expect(JSON.parse(world.sent[0]!.text).games[0].labels).toHaveLength(1);
});

test('a required value stops Complete, never the download, and Send comes back once it is set', async ({ page, world }) => {
  world.schema.group_fields[0].required = true;
  world.schema.group_fields.push(cookField(true));
  await openPage(page);
  await startLabelling(page);
  await expect(page.locator('.right .group .remind')).toContainText('RunItBack takes no recipe that has labels without them.');
  await makeLabel(page, '1');

  await page.getByRole('button', { name: 'Complete' }).click();
  const dialog = page.locator('.dialog .check');
  await expect(dialog).toContainText('1: Course is not set');
  await expect(dialog).toContainText('1: Cook is not set');
  await expect(dialog.getByRole('button', { name: /^Send/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(world.sent).toHaveLength(0);

  // Work in progress is never blocked.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download current labels' }).click();
  expect((await download).suggestedFilename()).toBe(`${VIDEO}.json`);

  await page.keyboard.press('t');
  await page.locator('.chooser').getByRole('button', { name: 'Dessert' }).click();
  await page.keyboard.press('y');
  // The box takes the keyboard a moment after the list opens. A test types sooner than a person can.
  await expect(page.locator('.chooser input')).toBeFocused();
  await page.keyboard.type('mipel');
  await expect(page.locator('.chooser .values button')).toHaveText(['Mipel']);
  await page.keyboard.press('Enter');
  await expect(page.locator('.right .group .field.unset')).toHaveCount(0);
  // "mipel" holds a class key (P) and a command key (E): typed into the box, neither made or ended a label.
  await expect(page.locator('.segments h3')).toContainText('(1)');
  await expect(page.locator('.current')).toContainText('press a class key to label');

  await page.getByRole('button', { name: 'Complete' }).click();
  await dialog.getByRole('button', { name: /^Send/ }).click();
  await expect(dialog).toContainText('Received by RunItBack');
  const sent = JSON.parse(world.sent[0]!.text);
  expect(sent.games[0].course).toBe('dessert');
  expect(sent.games[0].cook).toBe('mipel');
});

test('shows what the receiving program says when it refuses a file', async ({ page, world }) => {
  world.submitAnswer = { status: 409, body: { ok: false, error: 'Someone else has already sent labels for this video.' } };
  await openPage(page);
  await startLabelling(page);
  await makeLabel(page, '1');
  await page.getByRole('button', { name: 'Complete' }).click();
  const dialog = page.locator('.dialog .check');
  await dialog.getByRole('button', { name: /^Send/ }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Someone else has already sent labels for this video.');
});
