import { describe, expect, it } from 'vitest';
import { SKILLS } from '../shared/data.ts';
import { BANDS, INJURIES, RANGES, autofireMultiplier, rangeDv } from '../shared/combat.ts';
import { applyDamage, attackPenalty, deathSavePenalty, injuryPenalty, rollInjury, upgradeCharacter, beatsDv, effectiveStat, maxHp, newCharacter, patchCharacter, rollCheck, rollDeathSave, rollExpression, woundPenalty, type Die } from '../shared/rules.ts';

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
  const t = { hp: 40, deathPenalty: 0, critInjuries: [], head: { name: '', sp: 11, maxSp: 11 }, body: { name: '', sp: 11, maxSp: 11 } };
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

describe('range tables', () => {
  it('finds the DV at band edges', () => {
    expect([0, 6, 7, 25, 26, 800].map((m) => rangeDv('assault', m, false))).toEqual([17, 17, 16, 15, 13, 30]);
    expect([14, 100, 101].map((m) => rangeDv('assault', m, true))).toEqual([17, 25, null]);
    expect([rangeDv('pistol', 201, false), rangeDv('pistol', 5, true), rangeDv('', 5, false), rangeDv('sniper', 801, false)]).toEqual([null, null, null, null]);
    for (const r of RANGES) expect(r.dv.length).toBeLessThanOrEqual(BANDS.length);
  });
  it('caps the autofire multiplier', () => expect([18, 20, 30].map((t) => autofireMultiplier(t, 17, 3))).toEqual([1, 3, 3]));
});

describe('critical injuries', () => {
  const hurt = (...keys: string[]) => ({ ...char(), critInjuries: keys.map((key) => ({ id: key, key, quickFixed: false })) });
  it('has one injury per 2d6 result in each location', () => {
    for (const loc of ['head', 'body']) expect(INJURIES.filter((i) => i.location === loc).map((i) => i.roll).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
  it('rolls again for an injury they already have', () => {
    expect(rollInjury(hurt('broken-ribs'), 'body', fixed(2, 3, 4, 4))).toMatchObject({ roll: 8, injury: { key: 'broken-leg' } });
    expect(rollInjury(hurt(...INJURIES.map((i) => i.key)), 'body', fixed())).toBeNull();
  });
  it('applies effects until quick-fixed', () => {
    const c = hurt('concussion', 'broken-leg', 'lost-eye', 'torn-muscle');
    expect([injuryPenalty(c), effectiveStat(c, 'MOVE'), attackPenalty(c, 'handgun'), attackPenalty(c, 'brawling'), deathSavePenalty(c)]).toEqual([-2, 1, -4, -2, 1]);
    const fixedUp = { ...c, critInjuries: c.critInjuries.map((x) => ({ ...x, quickFixed: true })) };
    expect([injuryPenalty(fixedUp), effectiveStat(fixedUp, 'MOVE'), deathSavePenalty(fixedUp)]).toEqual([0, 5, 0]);
  });
  it('triples headshots on a cracked skull', () => {
    const c = { ...hurt('cracked-skull'), hp: 35 };
    expect(applyDamage(c, 4, 0, { location: 'head', halfArmor: false, ablate: 1 }).hpLost).toBe(12);
    expect(applyDamage(c, 4, 0, { location: 'body', halfArmor: false, ablate: 1 }).hpLost).toBe(4);
  });
  it('keeps only real injuries, once each', () => {
    const c = patchCharacter(char(), { critInjuries: [{ id: '1', key: 'whiplash' }, { id: '2', key: 'whiplash' }, { id: '3', key: 'nope' }] });
    expect(c.critInjuries).toEqual([{ id: '1', key: 'whiplash', quickFixed: false }]);
  });
  it('resets the running death save penalty on stabilizing', () => {
    expect(patchCharacter({ ...char(), hp: 0, deathPenalty: 3 }, { hp: 1 }).deathPenalty).toBe(0);
    expect(patchCharacter({ ...char(), hp: 0, deathPenalty: 3 }, { name: 'V' }).deathPenalty).toBe(3);
  });
  it('upgrades characters saved before these fields existed', () => {
    const { critInjuries: _, ...old } = char();
    const c = upgradeCharacter({ ...old, weapons: [{ id: 'w', name: 'Gun', skill: 'handgun', dice: 2, rof: 1, ammo: 0, mag: 0, notes: '' }] } as never);
    expect(c).toMatchObject({ critInjuries: [], weapons: [{ range: '', autofire: 0 }] });
  });
});
