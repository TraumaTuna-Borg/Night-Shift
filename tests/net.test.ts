import { beforeEach, expect, it } from 'vitest';
import { DEEP, DIFFICULTIES, netActions, PROGRAMS, rollFloors } from '../shared/net.ts';
import { newCharacter, upgradeCharacter, type Die } from '../shared/rules.ts';
import type { Action, Member } from '../shared/types.ts';
import { act, cryptoDie, viewFor, type Room } from '../server/game.ts';

const dice = (...rolls: number[]): Die => () => { const r = rolls.shift(); if (r === undefined) throw new Error('out of dice'); return r; };
const gm: Member = { id: 'gm', name: 'Gia', isGm: true };
const pat: Member = { id: 'pat', name: 'Pat', isGm: false };
const sam: Member = { id: 'sam', name: 'Sam', isGm: false };
let room: Room;
let netId: string;
const go = (me: Member, a: object, ...rolls: number[]) => { const r = act(room, me, a as Action, dice(...rolls)); if (!r.ok) throw new Error(r.error); return r.id; };
const net = () => room.nets![0];
const run = () => net().run!;
const vex = () => room.characters[0];
const ice = () => net().floors.flatMap((f) => f.ice);
const use = (ability: string, more: object, ...rolls: number[]) => go(pat, { type: 'net.ability', netId, ability, ...more }, ...rolls);
const start = (id: string, ...rolls: number[]) => go(pat, { type: 'net.activate', netId, programId: id, iceId: ice()[0]?.id }, ...rolls);
const view = (me = pat) => viewFor(room, me, new Set());
const HOUND = { per: 6, spd: 6, atk: 6, def: 2, rezMax: 20, dice: 2, effect: 'On fire' };

beforeEach(() => {
  room = {
    code: 'ABC', name: 'T', members: [gm, pat, sam].map((m) => ({ ...m, token: m.id })), tracker: { entries: [], turn: null, round: 0 }, log: [],
    characters: [{ ...newCharacter('vex', 'pat', 'pc', 'Vex'), role: 'Netrunner', roleRank: 4, hp: 35, programs: ['armor', 'sword', 'worm', 'eraser'].map((key) => ({ id: key, key, state: 'off', rez: 0 })) }],
  } as unknown as Room;
  netId = go(gm, { type: 'net.create', name: 'Biotech', difficulty: null }) as string;
  for (const kind of ['file', 'password', 'ice', 'control']) go(gm, { type: 'net.floorAdd', netId, kind });
  const [file, pass, den, node] = net().floors;
  go(gm, { type: 'net.floorSet', netId, floorId: file.id, dv: 9, contents: 'Payroll secrets' });
  go(gm, { type: 'net.floorSet', netId, floorId: pass.id, dv: 10 });
  go(gm, { type: 'net.floorSet', netId, floorId: node.id, dv: 8, contents: 'Turret' });
  go(gm, { type: 'net.iceAdd', netId, floorId: den.id, name: 'Hound' });
});
const open = () => { go(gm, { type: 'net.iceSet', netId, iceId: ice()[0].id, stats: HOUND }); go(gm, { type: 'net.set', netId, shown: true }); };
const jackIn = () => { open(); go(pat, { type: 'net.jackIn', netId, charId: 'vex' }); };
/** Down to the ICE: break the password, then lose the speed check or not. */
const toIce = (...rolls: number[]) => { jackIn(); go(pat, { type: 'net.move', netId, by: 1 }); use('backdoor', {}, 7); go(pat, { type: 'net.move', netId, by: 1 }, ...rolls); };

it('gives NET Actions by rank', () => {
  expect([1, 3, 4, 6, 7, 9, 10].map(netActions)).toEqual([2, 2, 3, 3, 4, 4, 5]);
});

it('rolls architectures from full tables', () => {
  for (const d of DIFFICULTIES) {
    expect(DEEP[d]).toHaveLength(16);
    for (let i = 0; i < 100; i++) {
      const f = rollFloors(d, cryptoDie);
      expect(f.length).toBeGreaterThanOrEqual(3);
      expect(f.length).toBeLessThanOrEqual(18);
      for (const x of f) expect(x.kind === 'ice' ? x.ice.length > 0 : ['file', 'password', 'control'].includes(x.kind) && x.dv >= 6).toBe(true);
    }
  }
});

it('keeps building with the GM, and needs stats before opening', () => {
  expect(() => go(pat, { type: 'net.create', name: 'x', difficulty: null })).toThrow();
  expect(() => go(pat, { type: 'net.floorAdd', netId, kind: 'file' })).toThrow();
  expect(() => go(gm, { type: 'net.set', netId, shown: true })).toThrow(/Hound/);
  expect(() => go(pat, { type: 'net.jackIn', netId, charId: 'vex' })).toThrow(/gone/);
  expect(view().nets).toEqual([]);
  open();
  // The stats are remembered for the next one of that name.
  go(gm, { type: 'net.iceAdd', netId, floorId: net().floors[2].id, name: 'hound' });
  expect(ice()[1]).toMatchObject({ rezMax: 20, rez: 20, spd: 6 });
});

it('hides everything a player has not earned', () => {
  jackIn();
  const seen = JSON.stringify(view());
  expect(view().nets[0].floors).toMatchObject([{ kind: 'file', dv: 0, contents: '', number: 1 }]);
  for (const secret of ['Payroll', 'Turret', 'Hound', 'On fire']) expect(seen).not.toContain(secret);
  expect(view().nets[0].bottom).toBe(false);
  use('eyedee', {}, 6);
  expect(view().nets[0].floors[0]).toMatchObject({ open: true, contents: 'Payroll secrets', dv: 0 });
  expect(JSON.stringify(view())).not.toMatch(/DV 9/);
  expect(view(gm).nets[0].floors).toHaveLength(4);
});

it('spends NET Actions, and only the owner can act', () => {
  jackIn();
  expect(run().actions).toBe(2);
  expect(() => go(sam, { type: 'net.move', netId, by: 1 })).toThrow();
  expect(() => go(sam, { type: 'net.newTurn', netId })).toThrow();
  use('cloak', {}, 5); use('cloak', {}, 6);
  expect(run()).toMatchObject({ actions: 0, cloak: 10 });
  expect(() => use('cloak', {}, 5)).toThrow(/No NET Actions/);
  go(pat, { type: 'net.newTurn', netId });
  expect(run().actions).toBe(3);
  expect(() => go(pat, { type: 'net.setActions', netId, actions: 9 })).toThrow();
});

it('blocks the way at a password, and Pathfinder stops at a stronger one', () => {
  jackIn();
  use('pathfinder', {}, 5); // 9 fails to see past DV 10
  expect(net().floors.map((f) => f.seen)).toEqual([true, true, false, false]);
  go(pat, { type: 'net.move', netId, by: 1 });
  expect(() => go(pat, { type: 'net.move', netId, by: 1 })).toThrow(/password/);
  use('backdoor', {}, 6); // equal to the DV fails
  expect(net().floors[1].open).toBe(false);
  go(pat, { type: 'net.newTurn', netId });
  start('worm');
  use('backdoor', {}, 5); // 4 + 2 + 5 beats 10
  expect(net().floors[1].open).toBe(true);
});

it('lets faster Black ICE strike first, and Armor softens it', () => {
  jackIn(); start('armor');
  go(pat, { type: 'net.move', netId, by: 1 }); use('backdoor', {}, 7);
  room.tracker = { entries: [{ charId: 'vex', name: 'Vex', init: 12, tiebreak: 1 }], turn: 'vex', round: 1 };
  go(pat, { type: 'net.move', netId, by: 1 }, 9, 2, 5, 4); // speed 15 against 6, then 9 damage less 4
  expect(vex().hp).toBe(30);
  expect(room.tracker.entries.map((e) => e.name)).toEqual(['Hound', 'Vex']);
  expect(view().log.at(-1)).toMatchObject({ who: 'Hound', total: 5, parts: 'Armor −4' });
  go(gm, { type: 'net.iceAttack', netId, iceId: ice()[0].id }, 2, 4); // 8 against 8: the defender wins
  expect(vex().hp).toBe(30);
  expect(() => go(pat, { type: 'net.iceAttack', netId, iceId: ice()[0].id })).toThrow();
  run().actions = 0;
  go(gm, { type: 'tracker.next' }); // Hound, next round
  expect(run().actions).toBe(0);
  go(gm, { type: 'tracker.next' });
  expect([room.tracker.turn, run().actions]).toEqual(['vex', 3]);
});

it('fights Black ICE with programs and Zap until it is derezzed', () => {
  toIce(2, 5);
  expect(vex().hp).toBe(35);
  go(pat, { type: 'net.newTurn', netId });
  start('sword', 5, 8, 6, 6, 5); // DEF 7, attack 4 + 1 + 8, 17 REZ
  expect(ice()[0].rez).toBe(3);
  expect(() => start('sword', 5, 8, 6, 6, 5)).toThrow(/already activated/);
  use('zap', { iceId: ice()[0].id }, 5, 8, 4);
  expect(ice()[0]).toMatchObject({ rez: 0, state: 'derezzed' });
  expect(() => use('zap', { iceId: ice()[0].id }, 5, 8, 4)).toThrow(/fight/);
  go(pat, { type: 'net.jackOut', netId, safe: false });
  expect(vex().hp).toBe(35);
});

it('slides once a turn and leaves the ICE behind', () => {
  toIce(2, 5);
  go(pat, { type: 'net.newTurn', netId });
  const id = ice()[0].id;
  use('slide', { iceId: id, by: 1 }, 8, 2); // 14 against 6
  expect(() => use('slide', { iceId: id, by: 1 }, 1, 9)).toThrow(/once/);
  go(pat, { type: 'net.newTurn', netId });
  use('slide', { iceId: id, by: 1 }, 2, 9);
  expect(net().floors[3].id).toBe(run().at);
  expect(ice()[0].state).toBe('waiting');
  use('control', {}, 5);
  go(pat, { type: 'net.operate', netId, floorId: run().at });
  expect(run().actions).toBe(0);
  // Still counts on an unsafe way out, and the architecture resets.
  go(pat, { type: 'net.jackOut', netId, safe: false }, 3, 3);
  expect(vex().hp).toBe(29);
  expect(net()).toMatchObject({ run: null });
  expect(net().floors.map((f) => f.open)).toEqual([false, false, false, false]);
  expect(ice()[0]).toMatchObject({ rez: 20, state: 'waiting', met: false });
});

it('destroys programs with anti-program ICE', () => {
  go(gm, { type: 'net.iceSet', netId, iceId: ice()[0].id, stats: { target: 'program' } });
  jackIn(); start('eraser');
  go(pat, { type: 'net.move', netId, by: 1 }); use('backdoor', {}, 7);
  go(pat, { type: 'net.move', netId, by: 1 }, 9, 2, 5, 4, 1);
  expect(vex().programs.find((p) => p.id === 'eraser')).toMatchObject({ state: 'destroyed', rez: 0 });
  expect(vex().hp).toBe(35);
  go(pat, { type: 'net.newTurn', netId });
  go(pat, { type: 'net.jackOut', netId, safe: true });
  expect(vex().programs.map((p) => p.state)).toEqual(['off', 'off', 'off', 'destroyed']);
  expect(() => start('eraser')).toThrow();
});

it('ends the run when the character is deleted, and opens old sheets', () => {
  jackIn();
  go(pat, { type: 'char.delete', id: 'vex' });
  expect(net().run).toBeNull();
  const { programs: _p, deckSlots: _d, ...old } = newCharacter('a', 'b', 'pc', 'c');
  expect(upgradeCharacter(old as never)).toMatchObject({ programs: [], deckSlots: 7 });
  expect(new Set(PROGRAMS.map((p) => p.key)).size).toBe(PROGRAMS.length);
});

it('refills NET Actions when Black ICE leaves on its own turn', () => {
  room.tracker = { entries: [{ charId: 'vex', name: 'Vex', init: 12, tiebreak: 1 }], turn: 'vex', round: 1 };
  toIce(2, 5);
  go(gm, { type: 'tracker.next' }); // back to the top: Hound
  run().actions = 1;
  use('slide', { iceId: ice()[0].id, by: -1 }, 2, 9);
  expect(room.tracker).toMatchObject({ turn: 'vex', entries: [{ charId: 'vex' }] });
  expect(run().actions).toBe(3);
});

it('puts chasing Black ICE at the top when initiative starts later', () => {
  toIce(2, 5);
  go(pat, { type: 'roll.init', id: 'vex' }, 4, 1);
  expect(room.tracker.entries.map((e) => e.name)).toEqual(['Hound', 'Vex']);
  const fast = go(gm, { type: 'char.create', kind: 'npc', name: 'Fast' })!;
  go(gm, { type: 'roll.init', id: fast }, 10, 1);
  expect(room.tracker.entries.map((e) => [e.name, e.init])).toEqual([['Hound', 16], ['Fast', 15], ['Vex', 9]]);
});

it('stops Pathfinder at the password on this floor', () => {
  jackIn();
  go(pat, { type: 'net.move', netId, by: 1 });
  use('pathfinder', {}, 5);
  expect(net().floors.map((f) => f.seen)).toEqual([true, true, false, false]);
  use('pathfinder', {}, 6);
  expect(net().floors.map((f) => f.seen)).toEqual([true, true, true, true]);
});

it("keeps an NPC's private run and hidden rolls out of the players' log", () => {
  const id = go(gm, { type: 'char.create', kind: 'npc', name: 'Ghost' })!;
  go(gm, { type: 'char.update', id, patch: { role: 'Netrunner', roleRank: 4 } });
  go(gm, { type: 'row.add', id, list: 'programs', row: { key: 'sword' } });
  go(gm, { type: 'net.jackIn', netId, charId: id });
  expect(view().log).toEqual([]);
  go(gm, { type: 'net.jackOut', netId, safe: true });
  open();
  go(gm, { type: 'net.jackIn', netId, charId: id });
  net().floors[1].open = true;
  go(gm, { type: 'net.move', netId, by: 1 }); go(gm, { type: 'net.move', netId, by: 1 }, 2, 5);
  const before = view().log.length;
  go(gm, { type: 'net.ability', netId, ability: 'zap', iceId: ice()[0].id, hidden: true }, 2, 9, 3);
  expect(ice()[0].rez).toBe(17);
  expect(view().log).toHaveLength(before);
});

it('makes death saves harder when a dying Netrunner takes brain damage', () => {
  toIce(2, 5);
  room.characters[0] = { ...vex(), hp: 0 };
  go(gm, { type: 'net.iceAttack', netId, iceId: ice()[0].id }, 9, 2, 3, 3);
  expect(vex()).toMatchObject({ hp: -6, deathPenalty: 1 });
});

it('survives thousands of random actions', () => {
  open();
  const pick = <T,>(l: T[]) => l[l.length ? cryptoDie(l.length) - 1 : 0];
  const kinds = ['net.move', 'net.move', 'net.move', 'net.ability', 'net.ability', 'net.activate', 'net.deactivate', 'net.jackIn', 'net.jackOut', 'net.newTurn', 'net.newTurn', 'net.iceAttack', 'net.operate', 'net.iceSet',
    'net.floorSet', 'net.iceAdd', 'net.iceRemove', 'net.set', 'net.forget', 'tracker.next', 'tracker.clear', 'tracker.remove', 'roll.init', 'net.floorMove'];
  let ran = 0;
  for (let i = 0; i < 6000; i++) {
    if (vex().hp < 1) room.characters[0] = { ...vex(), hp: 35 };
    const type = pick(kinds);
    const a = {
      type, netId, by: pick([-1, 1, 1]), ability: pick(['backdoor', 'eyedee', 'control', 'pathfinder', 'cloak', 'virus', 'zap', 'slide']), iceId: pick(ice())?.id, charId: type === 'tracker.remove' ? pick(room.tracker.entries)?.charId : 'vex', id: 'vex',
      programId: pick(vex().programs).id, floorId: pick(net().floors).id, safe: pick([true, false]), shown: true, name: pick(['Hound', 'Wolf']), dv: 5, stats: pick<object>([HOUND, { rezMax: 3 }, { target: 'program' }]),
    };
    const next = structuredClone(room);
    if (!act(next, pick([gm, pat]), a as unknown as Action, cryptoDie).ok) continue;
    room = next; ran++;
    const t = room.tracker;
    expect(t.turn === null || t.entries.some((e) => e.charId === t.turn)).toBe(true);
    const onTracker = t.entries.filter((e) => e.charId.startsWith('ice:')).map((e) => e.charId.slice(4));
    expect(new Set(onTracker).size).toBe(onTracker.length);
    for (const x of onTracker) expect(ice().find((y) => y.id === x)?.state).toBe('chasing');
    if (net().run) expect(net().floors.find((f) => f.id === run().at)?.seen !== undefined && run().actions >= 0).toBe(true);
    else expect(ice().every((x) => x.state === 'waiting' && x.rez === x.rezMax)).toBe(true);
    for (const n of view().nets) { expect(n.floors.every((f) => f.dv === 0)).toBe(true); expect(n.ice.every((x) => x.rez === 0 && x.atk === 0 && x.effect === '')).toBe(true); }
  }
  expect(ran).toBeGreaterThan(1000);
});
