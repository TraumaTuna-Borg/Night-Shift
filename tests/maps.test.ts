import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { io } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { distanceMetres, hiddenIn, makeGrid, paintFog, regrid, type GameMap } from '../shared/maps.ts';
import type { Ack, Action, RoomView } from '../shared/types.ts';
import { createApp } from '../server/app.ts';

const blank = (w: number, h: number, size: number): GameMap => {
  const grid = makeGrid(w, h, size);
  return { id: 'm', name: 'M', w, h, grid, fog: '0'.repeat(grid.cols * grid.rows), tokens: [], bytes: 0, secret: 's' };
};

describe('grid', () => {
  it('covers the picture, with any shift', () => {
    expect(makeGrid(1000, 500, 100)).toEqual({ size: 100, ox: 0, oy: 0, cols: 10, rows: 5 });
    expect(makeGrid(1000, 500, 100, 30, -130)).toEqual({ size: 100, ox: -70, oy: -30, cols: 11, rows: 6 });
    expect(makeGrid(1000, 500, 1000 / 30).cols).toBe(30);
    expect(makeGrid(4000, 4000, 1).cols).toBe(100);
  });
  it('keeps fog and tokens in place when it changes', () => {
    const m = blank(1000, 1000, 100);
    m.fog = paintFog(m, 5, 5, 9, 9, true);
    m.tokens = [{ id: 't', charId: null, name: 'T', x: 7, y: 2, size: 1, hidden: false }];
    const n = regrid(m, makeGrid(1000, 1000, 50));
    expect([n.fog[9 * 20 + 9], n.fog[10 * 20 + 10], n.fog.length]).toEqual(['0', '1', 400]);
    expect(n.tokens[0]).toMatchObject({ x: 15, y: 5 });
  });
  it('never uncovers hidden ground when squares get bigger, and keeps big tokens on the map', () => {
    const m = blank(1000, 1000, 100);
    m.fog = paintFog(m, 0, 0, 9, 9, true);
    m.fog = paintFog(m, 0, 0, 0, 0, false);
    m.tokens = [{ id: 't', charId: null, name: 'T', x: 7, y: 7, size: 3, hidden: false }];
    const n = regrid(m, makeGrid(1000, 1000, 1000 / 3));
    expect(n.fog).toBe('011111111');
    expect(n.tokens[0]).toMatchObject({ x: 0, y: 0 });
    expect(regrid(m, makeGrid(1000, 1000, 100, 3, 3)).fog.replaceAll('1', '').length).toBeLessThanOrEqual(4);
  });
  it('measures in squares of 2 m', () => {
    const t = (x: number, y: number, size = 1) => ({ x, y, size });
    expect([distanceMetres(t(0, 0), t(1, 1)), distanceMetres(t(0, 0), t(3, 7)), distanceMetres(t(0, 0, 3), t(4, 0)), distanceMetres(t(2, 2), t(2, 2))]).toEqual([2, 14, 4, 0]);
  });
  it('masks every pixel of a hidden square, however it lands on tiles', () => {
    const m = blank(1100, 700, 77.7);
    m.fog = paintFog(m, 3, 2, 8, 6, true);
    for (let i = 0; i < 6; i++) {
      const { rects } = hiddenIn(m, i);
      const left = (i % 3) * 512, top = Math.floor(i / 3) * 512;
      for (let y = 5; y < Math.min(512, 700 - top); y += 23) for (let x = 5; x < Math.min(512, 1100 - left); x += 23) {
        const cell = Math.floor((top + y) / 77.7) * m.grid.cols + Math.floor((left + x) / 77.7);
        if (m.fog[cell] === '0') expect(rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)).toBe(true);
      }
    }
  });
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });
const settle = () => new Promise((r) => setTimeout(r, 60));

async function table(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'night-shift-'));
  const app = createApp(join(dir, 'rooms.db'), options);
  cleanup.push(app.close);
  await new Promise<void>((r) => app.http.listen(0, r));
  const base = `http://localhost:${(app.http.address() as AddressInfo).port}`;
  const post = async (path: string, body: object) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const { code, token } = await post('/api/rooms', { name: 'Gia', roomName: 'T' });
  const pat = await post(`/api/rooms/${code}/join`, { name: 'Pat' });
  const connect = async (t: string) => {
    const s = io(base, { auth: { code, token: t }, forceNew: true, reconnection: false });
    cleanup.push(() => s.disconnect());
    const c = { view: null as unknown as RoomView, act: (a: Action): Promise<Ack> => s.emitWithAck('action', a) };
    await new Promise<void>((ok) => s.on('state', (v) => { c.view = v; ok(); }));
    return c;
  };
  const upload = async (body: Buffer | string, t = token) => {
    const r = await fetch(`${base}/api/rooms/${code}/maps?name=Docks`, { method: 'POST', headers: { authorization: `Bearer ${t}` }, body: body as BodyInit });
    return { status: r.status, ...(await r.json()) };
  };
  const tile = (v: RoomView, i: number, key: string | null = v.map!.tiles[i]) => fetch(`${base}/api/tiles/${code}/${v.map!.id}/${i}/${key}`);
  return { dir, gm: await connect(token), player: await connect(pat.token), patToken: pat.token, upload, tile };
}
const red = (w = 600, h = 600) => sharp({ create: { width: w, height: h, channels: 3, background: '#ff0000' } }).png().toBuffer();
const pixel = async (r: Response, x: number, y: number) => {
  const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
  return data[(y * info.width + x) * info.channels];
};

it('sends players only the revealed part of a picture', async () => {
  const { gm, player, upload, tile } = await table();
  expect((await upload(await red())).status).toBe(201);
  await settle();
  const id = gm.view.map!.id;
  expect(player.view.map).toBeNull();
  await gm.act({ type: 'map.show', id });
  await settle();
  expect(player.view.map!.tiles).toEqual([null, null, null, null]);
  await gm.act({ type: 'map.fog', id, x0: 0, y0: 0, x1: 4, y1: 4, reveal: true }); // 5 of 30 squares: 100 px
  await settle();
  expect(player.view.map!.tiles.slice(1)).toEqual([null, null, null]);
  const r = await tile(player.view, 0);
  expect(r.headers.get('content-type')).toBe('image/webp');
  const copy = r.clone();
  expect(await pixel(r, 50, 50)).toBeGreaterThan(200);
  expect(await pixel(copy, 150, 50)).toBeLessThan(40);
  expect(await pixel(await tile(gm.view, 0), 150, 50)).toBeGreaterThan(200);
  expect((await tile(gm.view, 0, 'guess')).status).toBe(404);
  expect(JSON.stringify(player.view)).not.toContain(gm.view.map!.tiles[0]);
  expect(JSON.stringify(gm.view)).not.toContain('secret');
  expect(player.view.map!.fog).toBe('');
});

it('hides tokens under fog, and lets players move only their own', async () => {
  const { gm, player, upload } = await table();
  await upload(await red());
  await settle();
  const mapId = gm.view.map!.id;
  const make = async (who: typeof gm, a: Action) => { const r = await who.act(a); return r.ok ? r.id! : ''; };
  const vex = await make(player, { type: 'char.create', kind: 'pc', name: 'Vex' });
  const npc = await make(gm, { type: 'char.create', kind: 'npc', name: 'Boss' });
  const tv = await make(gm, { type: 'token.add', mapId, charId: vex, name: '', x: 1, y: 1 });
  const tn = await make(gm, { type: 'token.add', mapId, charId: npc, name: '', x: 10, y: 10 });
  expect((await player.act({ type: 'token.move', mapId, id: tv, x: 2, y: 2 })).ok).toBe(false); // map not shown yet
  await gm.act({ type: 'map.show', id: mapId });
  await settle();
  expect(player.view.map!.tokens.map((t) => t.name)).toEqual(['Vex']);
  expect((await player.act({ type: 'token.move', mapId, id: tv, x: 999, y: 3 })).ok).toBe(true);
  expect((await player.act({ type: 'token.move', mapId, id: tn, x: 0, y: 0 })).ok).toBe(false);
  expect((await player.act({ type: 'token.remove', mapId, id: tv })).ok).toBe(false);
  expect((await player.act({ type: 'map.fog', id: mapId, x0: 0, y0: 0, x1: 9, y1: 9, reveal: true })).ok).toBe(false);
  await gm.act({ type: 'map.fog', id: mapId, x0: 0, y0: 0, x1: 99, y1: 99, reveal: true });
  await settle();
  expect(player.view.map!.tokens).toMatchObject([{ name: 'Vex', x: 29, y: 3 }, { name: 'Boss' }]);
  await gm.act({ type: 'token.set', mapId, id: tn, hidden: true });
  await settle();
  expect(JSON.stringify(player.view.map)).not.toContain('Boss');
  await gm.act({ type: 'char.delete', id: vex });
  await settle();
  expect(gm.view.map!.tokens.map((t) => t.name)).toEqual(['Boss']);
});

it('refuses bad uploads and cleans up deleted maps', async () => {
  const { dir, gm, upload, patToken } = await table({ mapLimitMb: 0.004 });
  expect((await upload(await red(), patToken)).status).toBe(403);
  expect(await upload('not a picture')).toMatchObject({ status: 400, error: "That picture couldn't be read." });
  expect((await upload('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"/>')).status).toBe(400);
  expect((await upload(Buffer.alloc(26 * 1024 * 1024))).status).toBe(413);
  expect((await upload(await red())).status).toBe(201);
  const noise = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).png().toBuffer();
  expect(await upload(noise)).toMatchObject({ status: 400, error: expect.stringContaining('no room') });
  await settle();
  const id = gm.view.map!.id;
  expect(readdirSync(join(dir, 'maps'))).toEqual([id]);
  await gm.act({ type: 'map.delete', id });
  await settle();
  expect(existsSync(join(dir, 'maps', id))).toBe(false);
  expect(gm.view).toMatchObject({ map: null, maps: [] });
});

it('starts even with a stray file in the maps folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'night-shift-'));
  mkdirSync(join(dir, 'maps'));
  writeFileSync(join(dir, 'maps', '.DS_Store'), 'x');
  const app = createApp(join(dir, 'rooms.db'));
  await app.close();
});
