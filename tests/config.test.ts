import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { readConfig } from '../server/config.ts';

it('saves in the project folder on a normal computer', () => {
  expect(readConfig({}, '/app')).toEqual({ port: 3000, databaseFile: '/app/data/rooms.db', mapLimitMb: 300, trustProxy: false, storageProblem: null });
});

it('saves to the Railway volume', () => {
  expect(readConfig({ PORT: '8080', RAILWAY_ENVIRONMENT_ID: 'e', RAILWAY_VOLUME_MOUNT_PATH: '/data' }, '/app'))
    .toEqual({ port: 8080, databaseFile: '/data/rooms.db', mapLimitMb: 300, trustProxy: true, storageProblem: null });
});

it('refuses new rooms on Railway without a volume', async () => {
  const { storageProblem } = readConfig({ RAILWAY_ENVIRONMENT_ID: 'e' }, '/app');
  const app = createApp(join(mkdtempSync(join(tmpdir(), 'night-shift-')), 'rooms.db'), { storageProblem });
  await new Promise<void>((r) => app.http.listen(0, r));
  const base = `http://localhost:${(app.http.address() as AddressInfo).port}`;
  const r = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'G', roomName: 'T' }) });
  expect(r.status).toBe(503);
  expect((await r.json()).error).toContain('volume');
  expect(await (await fetch(`${base}/api/health`)).json()).toEqual({ ok: true, storage: 'missing' });
  await app.close();
});

it('falls back to the normal map limit when the setting is not a number', () => {
  expect(readConfig({ MAP_LIMIT_MB: '300 MB' }, '/app').mapLimitMb).toBe(300);
});
