import { expect, it } from 'vitest';
import { encounterTables, rollEncounter, TIMES } from '../shared/encounters.ts';
import { MARKET, rollMarket } from '../shared/market.ts';
import type { Die } from '../shared/rules.ts';
import type { Action, Member } from '../shared/types.ts';
import { act, cryptoDie, viewFor, type Room } from '../server/game.ts';

const dice = (...rolls: number[]): Die => () => { const r = rolls.shift(); if (r === undefined) throw new Error('out of dice'); return r; };
const id = () => 'id';

it('has 20 results in every market category', () => {
  expect(MARKET).toHaveLength(6);
  for (const c of MARKET) { expect(c.rows).toHaveLength(20); for (const r of c.rows) expect(r.price === null || r.price >= 10).toBe(true); }
});

it('rolls two different categories without repeats', () => {
  // 1 and 1 again, then 3. One food item (d100 5), then two weapons, rolling again for a repeat.
  expect(rollMarket(dice(1, 1, 3, 1, 5, 2, 6, 10, 100), id)).toEqual({ shared: false, items: [
    { id: 'id', category: 'Food and Drugs', name: 'Canned goods', price: 10 },
    { id: 'id', category: 'Weapons and Armor', name: 'Heavy or very heavy pistol', price: 100 },
    { id: 'id', category: 'Weapons and Armor', name: 'Weapon attachments, 500eb or more', price: null },
  ] });
  for (let i = 0; i < 300; i++) {
    const m = rollMarket(cryptoDie, id);
    expect(new Set(m.items.map((x) => x.category)).size).toBe(2);
    expect(new Set(m.items.map((x) => x.category + x.name + x.price)).size).toBe(m.items.length);
  }
});

it('covers 1 to 100 at every time, and fills in every number', () => {
  for (const time of TIMES) {
    const ends = encounterTables[time].map((r) => r.to);
    expect(ends).toEqual([...ends].sort((a, b) => a - b));
    expect(ends.at(-1)).toBe(100);
    for (const r of encounterTables[time]) if (r.outcomes) expect(r.outcomes.at(-1)![0]).toBe(10);
    for (let n = 1; n <= 100; n++) for (const players of [1, 5]) {
      const e = rollEncounter(time, 'moderate', players, (s) => (s === 100 ? n : cryptoDie(s)), 'x');
      expect(e.roll).toBe(n);
      expect(`${e.text} ${e.outcome}`).not.toMatch(/[{}]|NaN|undefined/);
    }
  }
});

it('scales with the group and the area', () => {
  expect(rollEncounter('midnight', 'moderate', 5, dice(29, 6), 'x')).toMatchObject({ name: 'Chromers', text: expect.stringMatching(/^7 /), outcome: expect.stringContaining('stagger') });
  for (let i = 0; i < 300; i++) {
    expect(rollEncounter('day', 'corporate', 4, cryptoDie, 'x').roll).toBeLessThan(50);
    expect(rollEncounter('day', 'combat', 4, cryptoDie, 'x').roll).toBeGreaterThan(49);
  }
});

it('keeps both with the GM until a market is shared', () => {
  const gm: Member = { id: 'g', name: 'Gia', isGm: true };
  const pat: Member = { id: 'p', name: 'Pat', isGm: false };
  const room: Room = { code: 'X', name: 'T', characters: [], log: [], tracker: { round: 0, turn: null, entries: [] }, members: [gm, pat].map((m) => ({ ...m, tokenHash: '' })) };
  const seen = () => viewFor(room, pat, new Set());
  expect(act(room, gm, { type: 'market.share', shared: true }).ok).toBe(false);
  for (const a of [{ type: 'market.roll' }, { type: 'encounter.roll', time: 'day', zone: 'combat', players: 4 }] as Action[]) {
    expect(act(room, pat, a).ok).toBe(false);
    expect(act(room, gm, a).ok).toBe(true);
  }
  expect(seen()).toMatchObject({ market: null, encounters: [] });
  const itemId = room.market!.items[0].id;
  act(room, gm, { type: 'market.edit', itemId, name: 'Malorian', price: 5000 });
  act(room, gm, { type: 'market.share', shared: true });
  expect(seen().market!.items[0]).toMatchObject({ name: 'Malorian', price: 5000 });
  expect(act(room, pat, { type: 'market.remove', itemId }).ok).toBe(false);
  act(room, gm, { type: 'market.edit', itemId, price: null });
  expect(seen().market!.items[0].price).toBeNull();
  for (let i = 0; i < 15; i++) act(room, gm, { type: 'encounter.roll', time: 'day', zone: 'moderate', players: 4 });
  expect(room.encounters).toHaveLength(10);
  act(room, gm, { type: 'market.clear' });
  expect(seen().market).toBeNull();
});
