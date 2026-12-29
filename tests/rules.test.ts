import { describe, expect, it } from 'vitest';
import { SKILLS } from '../shared/data.ts';
import { applyDamage, beatsDv, effectiveStat, maxHp, newCharacter, patchCharacter, rollCheck, rollDeathSave, rollExpression, woundPenalty, type Die } from '../shared/rules.ts';

export const fixed = (...rolls: number[]): Die => () => { const r = rolls.shift(); if (r === undefined) throw new Error('out of dice'); return r; };
const char = () => newCharacter('c', 'm', 'pc', 'Vex');

describe('checks', () => {
  it('adds one extra die on a 10 and subtracts one on a 1, without chaining', () => {
    expect(rollCheck(10, fixed(5))).toMatchObject({ total: 15, crit: null });
    expect(rollCheck(10, fixed(10, 10))).toMatchObject({ total: 30, crit: 'success' });
    expect(rollCheck(10, fixed(1, 10))).toMatchObject({ total: 1, crit: 'failure' });
  });
  it('fails when it only matches the DV', () => { expect(beatsDv(13, 13)).toBe(false); expect(beatsDv(14, 13)).toBe(true); });
  it('has no duplicate skills', () => expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length));
});

describe('health', () => {
  it('derives HP and wound penalties', () => {
    const c = { ...char(), stats: { ...char().stats, BODY: 6, WILL: 7 } };
    expect(maxHp(c.stats)).toBe(45);
    expect([45, 23, 22, 1, 0].map((hp) => woundPenalty({ ...c, hp }))).toEqual([0, 0, 2, 2, 4]);
  });
  it('applies armor penalty and humanity to stats', () => {
    const c = { ...char(), armorPenalty: 2, humanity: 38 };
    expect([effectiveStat(c, 'REF'), effectiveStat(c, 'EMP'), effectiveStat(c, 'BODY')]).toEqual([3, 3, 5]);
  });
  it('saves only under BODY, and never on a 10', () => {
    expect(rollDeathSave(6, 0, fixed(5)).success).toBe(true);
    expect(rollDeathSave(6, 0, fixed(6)).success).toBe(false);
    expect(rollDeathSave(6, 1, fixed(5)).success).toBe(false);
    expect(rollDeathSave(14, 0, fixed(10)).success).toBe(false);
  });
});

describe('damage', () => {
  const t = { hp: 40, deathPenalty: 0, head: { name: '', sp: 11, maxSp: 11 }, body: { name: '', sp: 11, maxSp: 11 } };
  const hit = (total: number, sixes = 0, o = {}) => applyDamage(t, total, sixes, { location: 'body', halfArmor: false, ablate: 1, ...o });
  it('is stopped by armor, which then stays intact', () => expect(hit(11)).toMatchObject({ hp: 40, armor: { sp: 11 } }));
  it('ablates when it gets through', () => expect(hit(15)).toMatchObject({ hp: 36, armor: { sp: 10 } }));
  it('doubles what gets past head armor', () => expect(hit(15, 0, { location: 'head' })).toMatchObject({ hp: 32 }));
  it('adds 5 undoubled for a critical injury', () => {
    expect(hit(15, 2, { location: 'head' })).toMatchObject({ hp: 27, critical: true });
    expect(hit(8, 2)).toMatchObject({ hp: 35, armor: { sp: 11 } });
  });
  it('makes any wound to a mortally wounded target critical', () => {
    const down = { ...t, hp: 0, deathPenalty: 1 };
    const o = { location: 'body', halfArmor: false, ablate: 1 } as const;
    expect(applyDamage(down, 13, 0, o)).toMatchObject({ hpLost: 7, critical: true, deathPenalty: 2 });
    expect(applyDamage(down, 11, 0, o)).toMatchObject({ hpLost: 0, critical: false, deathPenalty: 1 });
    expect(hit(15).deathPenalty).toBe(0);
  });
  it('rounds halved armor up', () => expect(hit(10, 0, { halfArmor: true })).toMatchObject({ hp: 36 }));
});

describe('dice expressions', () => {
  it('reads sums', () => { expect(rollExpression('2d6 + 3', fixed(4, 5))?.total).toBe(12); expect(rollExpression('d10-1d4', fixed(9, 2))?.total).toBe(7); });
  it('rejects junk and huge rolls', () => { for (const e of ['', 'abc', '2d', '999d6', '1d6+', '0d6', '3d1']) expect(rollExpression(e, () => 1)).toBeNull(); });
});

describe('character patches', () => {
  it('ignores protected fields and clamps numbers', () => {
    const c = patchCharacter(char(), { id: 'x', ownerId: 'evil', kind: 'npc', evil: 1, hp: 9999, stats: { REF: 999, INT: 'a' }, weapons: [null] });
    expect(c).toMatchObject({ id: 'c', ownerId: 'm', kind: 'pc', hp: 35, stats: { REF: 20, INT: 5 } });
    expect(c).not.toHaveProperty('evil');
    expect(patchCharacter(char(), null)).toEqual(char());
  });
  it('keeps full pools full when their stat rises', () => {
    expect(patchCharacter(char(), { stats: { BODY: 8, WILL: 8, LUCK: 7, EMP: 8 } })).toMatchObject({ hp: 50, luck: 7, humanity: 80, humanityMax: 80 });
    expect(patchCharacter(char(), { body: { maxSp: 11 } }).body).toMatchObject({ sp: 11, maxSp: 11 });
  });
});
