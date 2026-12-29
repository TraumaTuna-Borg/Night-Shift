import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { addCharacter, crewRow } from './table.ts';

const PORT = 3198; // its own server, so stopping it doesn't disturb the other tests

test('a server restart, like a redeploy, keeps the campaign and reconnects players', async ({ page }) => {
  const env = { ...process.env, PORT: String(PORT), DATABASE_FILE: join(mkdtempSync(join(tmpdir(), 'night-shift-e2e-')), 'rooms.db') };
  const start = async () => {
    const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: resolve(import.meta.dirname, '..'), env, stdio: ['ignore', 'pipe', 'ignore'] });
    await once(server.stdout, 'data');
    return server;
  };
  let server = await start();
  try {
    await page.goto(`http://localhost:${PORT}`);
    await page.getByLabel('Campaign name').fill('Night City');
    await page.getByLabel('Your name').fill('Gia');
    await page.getByRole('button', { name: 'Create room' }).click();
    await addCharacter(page, 'Vex');

    server.kill();
    await once(server, 'exit');
    await expect(page.getByText('Reconnecting…')).toBeVisible();
    server = await start();
    await expect(page.getByText('Reconnecting…')).toBeHidden({ timeout: 15_000 });
    await expect(crewRow(page, 'Vex')).toBeVisible();
    await addCharacter(page, 'Echo');
    await expect(crewRow(page, 'Echo')).toBeVisible();
  } finally { server.kill(); }
});
