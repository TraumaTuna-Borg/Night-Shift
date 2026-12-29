import { devices, type Page } from '@playwright/test';
import sharp from 'sharp';
import { addCharacter, crewRow, expect, show, test } from './table.ts';

const ACROSS = 30; // squares on a new map
const token = (page: Page, name: string) => page.locator(`.token[title="${name}"]`);

/** The square a token stands on. */
async function square(page: Page, name: string) {
  const stage = (await page.locator('.stage').boundingBox())!;
  const t = (await token(page, name).boundingBox())!;
  const size = stage.width / ACROSS;
  return [Math.floor((t.x + t.width / 2 - stage.x) / size), Math.floor((t.y + t.height / 2 - stage.y) / size)];
}
async function drag(page: Page, from: number[], to: number[]) {
  const stage = (await page.locator('.stage').boundingBox())!;
  const at = ([x, y]: number[]) => [stage.x + ((x + 0.5) * stage.width) / ACROSS, stage.y + ((y + 0.5) * stage.width) / ACROSS] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 5 });
  await page.mouse.up();
}
async function upload(gm: Page) {
  await crewRow(gm, /^Maps$/).click();
  const buffer = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#887755' } }).png().toBuffer();
  await gm.getByLabel('Map picture').setInputFiles({ name: 'Docks.png', mimeType: 'image/png', buffer });
  await expect(gm.locator('.stage img').first()).toBeVisible();
}
async function place(gm: Page, name: string, to: number[]) {
  await gm.getByLabel('Add a character to the map').selectOption(name);
  await expect(token(gm, name)).toBeVisible();
  await drag(gm, await square(gm, name), to);
  await expect.poll(() => square(gm, name)).toEqual(to);
}

test('fog hides enemies, and players move only their own token', async ({ table }) => {
  const { gm } = table;
  const pat = await table.join('Pat');
  await addCharacter(pat, 'Vex');
  await addCharacter(gm, 'Ganger', 'NPC');
  await addCharacter(gm, 'Sniper', 'NPC');
  await upload(gm);
  await place(gm, 'Vex', [4, 4]);
  await place(gm, 'Ganger', [9, 4]);
  await place(gm, 'Sniper', [25, 15]);
  await gm.getByRole('button', { name: 'Reveal', exact: true }).click();
  await drag(gm, [2, 2], [11, 8]);
  await expect(crewRow(pat, 'Map: Docks')).toHaveCount(0);
  await show(gm, 'Show to players');

  await crewRow(pat, 'Map: Docks').click();
  await expect(token(pat, 'Vex')).toBeVisible();
  await expect(token(pat, 'Ganger')).toBeVisible();
  await expect(pat.locator('.token')).toHaveCount(2);
  // 1200×800 is cut in 6 tiles. The revealed corner touches only the first.
  await expect(pat.locator('.stage img')).toHaveCount(1);

  await drag(pat, [4, 4], [6, 5]);
  await expect.poll(() => square(gm, 'Vex')).toEqual([6, 5]);
  await drag(pat, [9, 4], [3, 3]);
  await token(pat, 'Vex').press('ArrowLeft'); // a later move that does arrive
  await expect.poll(() => square(gm, 'Vex')).toEqual([5, 5]);
  expect(await square(gm, 'Ganger')).toEqual([9, 4]);

  await token(pat, 'Vex').click();
  await token(pat, 'Ganger').click();
  await expect(pat.locator('.map-info')).toContainText('Vex to Ganger: 8 m');
  await pat.getByRole('button', { name: 'Use for next attack' }).click();
  await expect(pat.getByLabel('Distance (m)')).toHaveValue('8');
});

test('the map works on a phone', async ({ table }) => {
  const { gm } = table;
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
  const pat = await table.join('Pat', phone);
  await pat.getByRole('button', { name: 'Crew', exact: true }).tap();
  await addCharacter(pat, 'Vex');
  await upload(gm);
  await place(gm, 'Vex', [5, 5]);
  await show(gm, 'Show to players');
  await pat.getByRole('button', { name: 'Crew', exact: true }).tap();
  await crewRow(pat, 'Map: Docks').tap();
  await token(pat, 'Vex').tap();
  await expect(pat.locator('.map-info')).toContainText('Vex. Tap another token to measure.');
  expect(await pat.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
