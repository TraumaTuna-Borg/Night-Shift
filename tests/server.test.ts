import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { afterEach, expect, it } from 'vitest';
import type { Ack, Action, RoomView } from '../shared/types.ts';
import { createApp } from '../server/app.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });

async function start(file = ':memory:') {
  const app = createApp(file);
  await new Promise<void>((r) => app.http.listen(0, r));
  const base = `http://localhost:${(app.http.address() as AddressInfo).port}`;
  const post = async (path: string, body: object) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const connect = async (code: string, token: string) => {
    const socket: Socket = io(base, { auth: { code, token }, forceNew: true, reconnection: false });
    cleanup.push(() => socket.disconnect());
    const c = { socket, view: null as unknown as RoomView, act: (a: Action): Promise<Ack> => socket.emitWithAck('action', a) };
    await new Promise<void>((ok, no) => { socket.on('state', (v) => { c.view = v; ok(); }); socket.on('connect_error', no); });
    return c;
  };
  return { app, post, connect };
}
const settle = () => new Promise((r) => setTimeout(r, 60));
const made = (a: Ack) => { if (!a.ok || !a.id) throw new Error('not created'); return a.id; };

async function table() {
  const s = await start();
  cleanup.push(s.app.close);
  const { code, token } = await s.post('/api/rooms', { name: 'Gia', roomName: 'Test' });
  const gm = await s.connect(code, token);
  const player = await s.connect(code, (await s.post(`/api/rooms/${code}/join`, { name: 'Pat' })).token);
  const other = await s.connect(code, (await s.post(`/api/rooms/${code}/join`, { name: 'Oz' })).token);
  return { ...s, code, gm, player, other };
}

it('rejects bad tokens and duplicate names', async () => {
  const { connect, post, code } = await table();
  await expect(connect(code, 'nope')).rejects.toThrow('unauthorized');
  expect((await post(`/api/rooms/${code}/join`, { name: 'pat' })).status).toBe(409);
});

it('keeps sheets, NPCs and hidden rolls private', async () => {
  const { gm, player, other } = await table();
  const pc = made(await player.act({ type: 'char.create', kind: 'pc', name: 'Vex' }));
  const npc = made(await gm.act({ type: 'char.create', kind: 'npc', name: 'Guard' }));
  await gm.act({ type: 'char.update', id: pc, patch: { notes: 'secret' } });
  await gm.act({ type: 'roll.free', expr: '1d6', hidden: true });
  await gm.act({ type: 'roll.stat', id: npc, stat: 'REF' });
  await settle();
  expect(other.view.characters).toEqual([]);
  expect(other.view.others.map((c) => c.name)).toEqual(['Vex']);
  expect(JSON.stringify(other.view)).not.toContain('secret');
  expect(other.view.log).toHaveLength(1);
  expect(other.view.log[0]).toMatchObject({ who: 'Guard', parts: '' });
  expect(gm.view.log).toHaveLength(2);
  for (const a of [
    { type: 'char.update', id: pc, patch: { hp: 0 } }, { type: 'roll.stat', id: npc, stat: 'REF' }, { type: 'char.delete', id: pc },
    { type: 'tracker.next' }, { type: 'char.create', kind: 'npc', name: 'x' }, { type: 'bogus' },
  ] as Action[]) expect((await other.act(a)).ok).toBe(false);
});

it('runs an attack from LUCK to damage', async () => {
  const { gm, player } = await table();
  const pc = made(await player.act({ type: 'char.create', kind: 'pc', name: 'Vex' }));
  const npc = made(await gm.act({ type: 'char.create', kind: 'npc', name: 'Guard' }));
  await player.act({ type: 'char.update', id: pc, patch: { weapons: [{ id: 'w', name: 'Pistol', skill: 'handgun', dice: 3, rof: 2, ammo: 1, mag: 8, notes: '', range: '', autofire: 0 }] } });
  expect((await player.act({ type: 'roll.attack', id: pc, weaponId: 'w', luck: 6 })).ok).toBe(false);
  expect((await player.act({ type: 'roll.attack', id: pc, weaponId: 'w', luck: 2, dv: 0 })).ok).toBe(true);
  await settle();
  expect(player.view.characters[0]).toMatchObject({ luck: 3, weapons: [{ ammo: 0 }] });
  expect(await player.act({ type: 'roll.attack', id: pc, weaponId: 'w' })).toMatchObject({ ok: false });
  await player.act({ type: 'roll.damage', id: pc, weaponId: 'w' });
  await settle();
  const hit = gm.view.log.at(-1)!;
  const apply: Action = { type: 'damage.apply', logId: hit.id, targetId: npc, location: 'body', halfArmor: false, ablate: 1 };
  expect((await player.act(apply)).ok).toBe(false);
  await gm.act(apply);
  await settle();
  expect(gm.view.characters.find((c) => c.id === npc)!.hp).toBe(35 - hit.total! - (hit.sixes >= 2 ? 5 : 0));
  expect(player.view.log.at(-1)!.id).toBe(hit.id); // the NPC's HP loss stays with the GM
});

it('tracks turns and survives a restart', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'night-shift-')), 'rooms.db');
  const a = await start(file);
  const { code, token } = await a.post('/api/rooms', { name: 'Gia', roomName: 'Test' });
  const gm = await a.connect(code, token);
  const ids = [];
  for (const name of ['A', 'B']) { const id = made(await gm.act({ type: 'char.create', kind: 'npc', name })); ids.push(id); await gm.act({ type: 'roll.init', id }); }
  for (let i = 0; i < 3; i++) await gm.act({ type: 'tracker.next' });
  await settle();
  expect(gm.view.tracker).toMatchObject({ round: 2, turn: gm.view.tracker.entries[0].charId });
  await a.app.close();
  const b = await start(file);
  cleanup.push(b.app.close);
  expect((await b.connect(code, token)).view.tracker).toEqual(gm.view.tracker);
});

it('duplicates NPCs healed and reloaded, for the GM only', async () => {
  const { gm, player } = await table();
  const id = made(await gm.act({ type: 'char.create', kind: 'npc', name: 'Ganger' }));
  await gm.act({ type: 'char.update', id, patch: { body: { name: 'Vest', sp: 7, maxSp: 7 }, weapons: [{ id: 'w', name: 'SMG', skill: 'handgun', dice: 2, rof: 1, ammo: 3, mag: 30, notes: '', range: '', autofire: 0 }] } });
  await gm.act({ type: 'char.update', id, patch: { hp: 4, body: { name: 'Vest', sp: 2, maxSp: 7 } } });
  expect((await gm.act({ type: 'char.duplicate', id, count: 3 })).ok).toBe(true);
  const pc = made(await player.act({ type: 'char.create', kind: 'pc', name: 'Vex' }));
  expect((await player.act({ type: 'char.duplicate', id: pc, count: 1 })).ok).toBe(false);
  await settle();
  const npcs = gm.view.characters.filter((c) => c.kind === 'npc');
  expect(npcs.map((c) => c.name)).toEqual(['Ganger', 'Ganger 2', 'Ganger 3', 'Ganger 4']);
  expect(npcs[0]).toMatchObject({ hp: 4, body: { sp: 2 } });
  expect(npcs[3]).toMatchObject({ hp: 35, body: { sp: 7 }, weapons: [{ ammo: 30 }] });
});

it('removes a player, keeps their character and can close the room', async () => {
  const { gm, player, other, post, code } = await table();
  const pc = made(await player.act({ type: 'char.create', kind: 'pc', name: 'Vex' }));
  await settle();
  const pat = gm.view.members.find((m) => m.name === 'Pat')!.id;
  expect((await other.act({ type: 'member.remove', id: pat })).ok).toBe(false);
  expect((await other.act({ type: 'room.lock', locked: true })).ok).toBe(false);
  expect((await gm.act({ type: 'member.remove', id: gm.view.me.id })).ok).toBe(false);
  await gm.act({ type: 'room.lock', locked: true });
  await gm.act({ type: 'member.remove', id: pat });
  await settle();
  expect(player.socket.connected).toBe(false);
  expect(gm.view.members.map((m) => m.name)).toEqual(['Gia', 'Oz']);
  expect(gm.view.characters.find((c) => c.id === pc)!.ownerId).toBeNull();
  expect((await post(`/api/rooms/${code}/join`, { name: 'Pat' })).status).toBe(403);
  await gm.act({ type: 'room.lock', locked: false });
  expect((await post(`/api/rooms/${code}/join`, { name: 'Pat' })).status).toBe(201);
});

it('keeps GM notes from players', async () => {
  const { gm, player } = await table();
  await gm.act({ type: 'room.notes', text: 'the fixer did it' });
  expect((await player.act({ type: 'room.notes', text: 'x' })).ok).toBe(false);
  await settle();
  expect(gm.view.gmNotes).toBe('the fixer did it');
  expect(JSON.stringify(player.view)).not.toContain('fixer');
});

it('merges quick edits instead of losing them', async () => {
  const { player } = await table();
  const id = made(await player.act({ type: 'char.create', kind: 'pc', name: 'Vex' }));
  await player.act({ type: 'row.add', id, list: 'weapons', row: { name: '', skill: 'handgun', dice: 2, mag: 8, ammo: 8 } });
  await settle();
  const rowId = player.view.characters[0].weapons[0].id;
  await Promise.all([
    ...Array.from({ length: 5 }, () => player.act({ type: 'char.adjustHp', id, delta: -1 })),
    player.act({ type: 'row.set', id, list: 'weapons', rowId, row: { name: 'Rifle' } }),
    player.act({ type: 'roll.attack', id, weaponId: rowId }),
    player.act({ type: 'row.set', id, list: 'weapons', rowId, row: { dice: 5 } }),
  ]);
  await settle();
  expect(player.view.characters[0]).toMatchObject({ hp: 30, weapons: [{ id: rowId, name: 'Rifle', dice: 5, ammo: 7 }] });
  expect((await player.act({ type: 'row.set', id, list: 'stats' as 'weapons', rowId, row: {} })).ok).toBe(false);
  expect((await player.act({ type: 'row.remove', id, list: 'weapons', rowId: 'nope' })).ok).toBe(false);
});

it('hides a hidden death save', async () => {
  const { gm, player } = await table();
  const id = made(await gm.act({ type: 'char.create', kind: 'npc', name: 'Boss' }));
  await gm.act({ type: 'char.update', id, patch: { hp: 0 } });
  await gm.act({ type: 'roll.death', id, hidden: true });
  await settle();
  expect([gm.view.log.length, player.view.log.length]).toEqual([1, 0]);
});

it('answers malformed requests without leaking details', async () => {
  const { app } = await table();
  const base = `http://localhost:${(app.http.address() as AddressInfo).port}`;
  const r = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  expect([r.status, await r.json()]).toEqual([400, { error: 'Bad request.' }]);
});

it('drops a change that could not be written to disk', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'night-shift-')), 'rooms.db');
  const s = await start(file);
  cleanup.push(s.app.close);
  const { code, token } = await s.post('/api/rooms', { name: 'Gia', roomName: 'Test' });
  const gm = await s.connect(code, token);
  const lock = new DatabaseSync(file);
  lock.exec('BEGIN IMMEDIATE');
  expect((await gm.act({ type: 'char.create', kind: 'npc', name: 'Ghost' })).ok).toBe(false);
  lock.exec('ROLLBACK');
  lock.close();
  await gm.act({ type: 'char.create', kind: 'npc', name: 'Real' });
  await settle();
  expect(gm.view.characters.map((c) => c.name)).toEqual(['Real']);
});
