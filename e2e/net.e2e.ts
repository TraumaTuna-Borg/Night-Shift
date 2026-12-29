import type { Page } from '@playwright/test';
import { addCharacter, crewRow, expect, fill, lastRoll, show, test } from './table.ts';

const act = (page: Page, name: string | RegExp) => page.locator('.net-run').getByRole('button', { name });

/** Rank 10 with DV 0 can't fail, so the dice never decide whether a test passes. */
async function netrunner(page: Page, programs: string[]) {
  await addCharacter(page, 'Vex');
  await page.getByLabel('Role').selectOption('Netrunner');
  await fill(page, 'Rank', 10);
  for (const [i, p] of programs.entries()) {
    await page.getByLabel('Add a program').selectOption(p);
    await expect(page.locator('.program')).toHaveCount(i + 1);
  }
}
async function build(gm: Page, floors: string[]) {
  await crewRow(gm, 'NET Architectures').click();
  await gm.getByLabel('New architecture name').fill('Biotechnica');
  await gm.getByRole('button', { name: 'Create', exact: true }).click();
  for (const [i, kind] of floors.entries()) {
    await gm.getByLabel('Floor type').selectOption(kind);
    await gm.getByRole('button', { name: 'Add floor' }).click();
    await expect(gm.locator('.floors > li')).toHaveCount(i + 1);
  }
}

test('a run through a password, Black ICE and a control node', async ({ table }) => {
  const { gm } = table;
  const pat = await table.join('Pat');
  await netrunner(pat, ['sword']);
  await build(gm, ['password', 'ice', 'control']);
  await fill(gm, 'DV of floor 1', 0);
  await fill(gm, 'DV of floor 3', 0);
  const contents = gm.getByLabel('What they learn or control on a success').nth(1);
  await contents.fill('Ceiling turret');
  await contents.press('Tab');
  await gm.getByLabel('Black ICE name').fill('Test Hound');
  await gm.getByLabel('Black ICE name').press('Enter');
  await expect(gm.getByRole('group', { name: 'Test Hound' })).toBeVisible();

  // It can't open until the GM has typed in stats.
  await gm.getByLabel('Open to players').click();
  await expect(gm.getByRole('alert')).toContainText('Fill in the stats for Test Hound');
  await fill(gm, 'REZ', 1);
  await expect(gm.getByText('waiting, 1 of 1 REZ')).toBeVisible();
  await show(gm, 'Open to players');

  await crewRow(pat, 'NET access point').click();
  await pat.getByRole('button', { name: 'Jack in Vex' }).click();
  await expect(pat.locator('.floors > li')).toHaveCount(1);
  await act(pat, 'Go down').click();
  await expect(pat.getByRole('alert')).toContainText('password blocks the way');
  await act(pat, 'Backdoor').click();
  await expect(pat.locator('.floors')).toContainText('Broken');
  await act(pat, 'Go down').click();
  await expect(pat.locator('.net-run .foe')).toContainText('Test Hound');
  await expect(pat.getByText('Ceiling turret')).toHaveCount(0);

  // Black ICE defends with its own dice, so this may take a few tries.
  await expect(async () => {
    if (await pat.locator('.net-run .foe').count()) {
      await act(pat, 'New turn').click();
      await act(pat, 'Sword at Test Hound').click({ timeout: 1_000 });
    }
    await expect(pat.locator('.net-run .foe')).toHaveCount(0, { timeout: 300 });
  }).toPass({ timeout: 20_000 });

  await act(pat, 'New turn').click();
  await act(pat, 'Go down').click();
  await act(pat, 'Control').click();
  await expect(pat.getByText('Ceiling turret').first()).toBeVisible();
  await act(pat, /^Jack out$/).click();
  await expect(pat.getByRole('button', { name: 'Jack in Vex' })).toBeVisible();
});

test("starting a program keeps the next check's modifier and LUCK", async ({ table: { gm } }) => {
  await netrunner(gm, ['armor', 'worm', 'hellbolt']);
  await build(gm, ['file']);
  await gm.getByRole('button', { name: 'Jack in Vex' }).click();
  const modifier = gm.getByLabel('Modifier');
  const luck = gm.getByLabel(/^LUCK \(/);
  const type = async () => { await modifier.fill('3'); await modifier.press('Tab'); await luck.fill('1'); await luck.press('Tab'); };

  await type();
  for (const name of ['Armor', 'Worm']) {
    await act(gm, `Run ${name}`).click();
    await expect(act(gm, `Stop ${name}`)).toBeVisible();
    await gm.waitForTimeout(200); // time for a wrong reset to show
    await expect(modifier).toHaveValue('3');
    await expect(luck).toHaveValue('1');
  }
  // Real rolls use them once.
  await act(gm, 'Cloak').click();
  await expect(lastRoll(gm)).toContainText('LUCK +1 modifier +3');
  await expect(modifier).toHaveValue('0');
  await expect(luck).toHaveValue('0');
  await type();
  await act(gm, 'Hellbolt').click();
  await expect(modifier).toHaveValue('0');
  await expect(gm.getByLabel('LUCK (3 left)')).toHaveValue('0');
});
