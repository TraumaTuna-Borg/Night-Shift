import { addCharacter, crewRow, expect, fill, lastRoll, show, test } from './table.ts';

test('creating a room, inviting a player and sharing a character live', async ({ browser, page }) => {
  await page.goto('/');
  await page.getByLabel('Campaign name').fill('Watson After Dark');
  await page.getByLabel('Your name').fill('Gia');
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.getByRole('heading', { name: 'Watson After Dark' })).toBeVisible();

  const player = await (await browser.newContext()).newPage();
  await player.goto(page.url());
  await player.getByLabel('Your name').fill('gia');
  await player.getByRole('button', { name: 'Join game' }).click();
  await expect(player.getByRole('alert')).toContainText('already uses that name');
  await player.getByLabel('Your name').fill('Pat');
  await player.getByRole('button', { name: 'Join game' }).click();
  await addCharacter(player, 'Vex');
  await expect(crewRow(page, 'Vex')).toContainText('35/35 HP');
  await player.getByRole('button', { name: 'Lose 1 HP' }).click();
  await expect(crewRow(page, 'Vex')).toContainText('34/35 HP');
  await expect(player.getByText('GM tools')).toHaveCount(0);

  await player.reload();
  await expect(crewRow(player, 'Vex')).toContainText('34/35 HP');
});

test("a hidden roll never reaches the players' page", async ({ table }) => {
  const pat = await table.join('Pat');
  await addCharacter(table.gm, 'Ganger', 'NPC');
  await table.gm.getByLabel('Hide my rolls from players').check();
  await table.gm.getByRole('button', { name: 'Roll REF' }).click();
  await expect(lastRoll(table.gm)).toContainText('hidden');
  await table.gm.getByLabel('Hide my rolls from players').uncheck();
  await table.gm.getByRole('button', { name: '2d6', exact: true }).click();
  await expect(lastRoll(pat)).toContainText('2d6');
  await expect(pat.locator('.log .entry')).toHaveCount(1);
  await expect(pat.getByText('Ganger')).toHaveCount(0);
});

test('weapon damage comes off the target', async ({ table: { gm } }) => {
  await addCharacter(gm, 'Ganger', 'NPC');
  await gm.getByRole('button', { name: 'Add weapon' }).click();
  await fill(gm, 'Damage d6', 1); // one die can't cause a critical injury
  await expect(gm.getByLabel('Damage d6')).toHaveValue('1');
  await gm.getByRole('button', { name: 'Damage', exact: true }).click();
  await expect(lastRoll(gm)).toContainText('damage');
  const total = Number(await lastRoll(gm).locator('.total').innerText());
  await gm.getByRole('button', { name: 'Apply damage…' }).click();
  await gm.getByLabel('Target').selectOption('Ganger');
  await gm.getByRole('button', { name: `Apply ${total}` }).click();
  await expect(crewRow(gm, 'Ganger')).toContainText(`${35 - total}/35 HP`);
});

test('initiative tells a player when it is their turn', async ({ table }) => {
  const pat = await table.join('Pat');
  await addCharacter(pat, 'Vex');
  await pat.getByLabel('Roll initiative for').selectOption('Vex');
  await expect(pat.locator('.turn')).toContainText('Vex');
  await table.gm.getByRole('button', { name: 'Start combat' }).click();
  await expect(pat.getByText("It's your turn.")).toBeVisible();
  await table.gm.getByRole('button', { name: 'Next turn' }).click();
  await expect(pat.getByText('Round 2')).toBeVisible();
});

test('GM notes are saved, and a market stays private until shared', async ({ table }) => {
  const pat = await table.join('Pat');
  await crewRow(table.gm, 'GM notes').click();
  await table.gm.getByRole('textbox', { name: 'GM notes' }).fill('The fixer is lying');
  await expect(table.gm.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await table.gm.reload();
  await crewRow(table.gm, 'GM notes').click();
  await expect(table.gm.getByRole('textbox', { name: 'GM notes' })).toHaveValue('The fixer is lying');

  await crewRow(table.gm, 'Night Market').click();
  await table.gm.getByRole('button', { name: 'Roll a market' }).click();
  await expect(table.gm.locator('.stock').first()).toBeVisible();
  await expect(crewRow(pat, 'Night Market is open')).toHaveCount(0);
  await show(table.gm, 'Show to players');
  await crewRow(pat, 'Night Market is open').click();
  await expect(pat.locator('.stock')).toHaveCount(await table.gm.locator('.stock').count());
});

test('a removed player is shown out', async ({ table }) => {
  const pat = await table.join('Pat');
  await table.gm.getByRole('button', { name: 'Remove Pat from the room' }).click();
  await expect(pat.getByText("You're out of this room")).toBeVisible();
});
