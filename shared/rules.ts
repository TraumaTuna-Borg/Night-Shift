import { INJURIES, RANGES, type Injury } from './combat.ts';
import { PROGRAMS, PROGRAM_STATES, type ProgramState } from './net.ts';
import { SKILLS, STATS, type Stat } from './data.ts';
import type { Armor, Character } from './types.ts';

/** Returns an integer from 1 to `sides`. Injected so tests can fix the dice. */
export type Die = (sides: number) => number;

type Vital = Pick<Character, 'stats' | 'hp' | 'humanity' | 'armorPenalty' | 'critInjuries'>;
type Hurt = Pick<Character, 'critInjuries'>;

/** Injuries still in effect. A quick fix suspends one. */
export const activeInjuries = (c: Hurt): Injury[] =>
  c.critInjuries.filter((x) => !x.quickFixed).flatMap((x) => INJURIES.find((i) => i.key === x.key) ?? []);
const sum = (c: Hurt, k: 'all' | 'move' | 'ranged' | 'melee' | 'death') => activeInjuries(c).reduce((n, i) => n + (i[k] ?? 0), 0);
export const injuryPenalty = (c: Hurt) => sum(c, 'all');
export const deathSavePenalty = (c: Hurt & Pick<Character, 'deathPenalty'>) => c.deathPenalty + sum(c, 'death');

/** Extra penalty for attacks with a given skill. Thrown weapons use Athletics and count as ranged. */
export function attackPenalty(c: Hurt, skillId: string): number {
  const ranged = skillId === 'athletics' || SKILLS.some((s) => s.id === skillId && s.group === 'Ranged Weapon');
  return sum(c, ranged ? 'ranged' : 'melee');
}

/** 2d6 on the injury table, rolling again for anything they already have. */
export function rollInjury(c: Hurt, location: 'head' | 'body', die: Die): { injury: Injury; roll: number } | null {
  const open = INJURIES.filter((i) => i.location === location && !c.critInjuries.some((x) => x.key === i.key));
  if (!open.length) return null;
  for (;;) {
    const roll = die(6) + die(6);
    const injury = open.find((i) => i.roll === roll);
    if (injury) return { injury, roll };
  }
}

export const maxHp = (stats: Record<Stat, number>) => 10 + 5 * Math.ceil((stats.BODY + stats.WILL) / 2);
export const woundThreshold = (stats: Record<Stat, number>) => Math.ceil(maxHp(stats) / 2);

export type WoundState = 'Unhurt' | 'Lightly wounded' | 'Seriously wounded' | 'Mortally wounded';
export function woundState(c: Pick<Character, 'stats' | 'hp'>): WoundState {
  if (c.hp < 1) return 'Mortally wounded';
  if (c.hp < woundThreshold(c.stats)) return 'Seriously wounded';
  return c.hp < maxHp(c.stats) ? 'Lightly wounded' : 'Unhurt';
}
export function woundPenalty(c: Pick<Character, 'stats' | 'hp'>): number {
  const s = woundState(c);
  return s === 'Mortally wounded' ? 4 : s === 'Seriously wounded' ? 2 : 0;
}

/** Stat after armor penalty, humanity loss, injuries and mortal wounds. */
export function effectiveStat(c: Vital, stat: Stat): number {
  let v = c.stats[stat];
  if (stat === 'EMP') v = Math.max(0, Math.min(v, Math.floor(c.humanity / 10)));
  if (stat === 'REF' || stat === 'DEX' || stat === 'MOVE') v = Math.max(0, v - c.armorPenalty);
  if (stat === 'MOVE') {
    const loss = (c.hp < 1 ? 6 : 0) - sum(c, 'move');
    if (loss > 0) v = Math.max(1, v - loss);
  }
  return v;
}

export function findSkill(c: Pick<Character, 'skills' | 'customSkills'>, id: string) {
  const def = SKILLS.find((s) => s.id === id);
  if (def) return { name: def.name, stat: def.stat, level: c.skills[id] ?? 0 };
  const custom = c.customSkills.find((s) => s.id === id);
  return custom ? { name: custom.name, stat: custom.stat, level: custom.level } : null;
}

export interface CheckResult { dice: number[]; total: number; crit: 'success' | 'failure' | null }

/** 1d10 + base. A 10 adds one more d10; a 1 subtracts one. The extra die never chains. */
export function rollCheck(base: number, die: Die): CheckResult {
  const first = die(10);
  if (first === 10) { const extra = die(10); return { dice: [first, extra], total: base + first + extra, crit: 'success' }; }
  if (first === 1) { const extra = die(10); return { dice: [first, extra], total: base + first - extra, crit: 'failure' }; }
  return { dice: [first], total: base + first, crit: null };
}

/** The roll has to beat the DV; matching it fails. */
export const beatsDv = (total: number, dv: number) => total > dv;

export function rollDamage(count: number, die: Die) {
  const dice = Array.from({ length: count }, () => die(6));
  return { dice, total: dice.reduce((a, b) => a + b, 0), sixes: dice.filter((d) => d === 6).length };
}

export interface DamageOptions { location: 'head' | 'body'; halfArmor: boolean; ablate: number }
export interface DamageOutcome { hp: number; armor: Armor; hpLost: number; through: number; critical: boolean; ablated: number; deathPenalty: number }

/**
 * Armor stops up to its SP. If anything gets through, the armor loses SP and
 * headshot damage doubles. Two or more 6s add 5 damage straight to HP, which
 * armor and hit location don't change. Anyone already mortally wounded takes a
 * critical injury from any damage, and their death saves get harder.
 */
export function applyDamage(c: Pick<Character, 'hp' | 'head' | 'body' | 'deathPenalty' | 'critInjuries'>, total: number, sixes: number, o: DamageOptions): DamageOutcome {
  const armor = c[o.location];
  const sp = o.halfArmor ? Math.ceil(armor.sp / 2) : armor.sp;
  const past = Math.max(0, total - sp);
  const through = past * (o.location === 'body' ? 1 : activeInjuries(c).some((i) => i.key === 'cracked-skull') ? 3 : 2);
  const ablated = past > 0 ? Math.min(armor.sp, o.ablate) : 0;
  const mortal = c.hp < 1;
  const critical = sixes >= 2 || (mortal && through > 0);
  const hpLost = through + (critical ? 5 : 0);
  return { hp: c.hp - hpLost, armor: { ...armor, sp: armor.sp - ablated }, hpLost, through, critical, ablated, deathPenalty: c.deathPenalty + (mortal && hpLost > 0 ? 1 : 0) };
}

/** A death save succeeds when d10 + penalty is under BODY. A natural 10 always fails. */
export function rollDeathSave(body: number, penalty: number, die: Die) {
  const d = die(10);
  return { die: d, total: d + penalty, success: d !== 10 && d + penalty < body };
}

/** Parses things like "3d6+2" or "1d10 - 1d4". Returns null if it can't be read. */
export function rollExpression(expr: string, die: Die): { dice: number[]; total: number } | null {
  const text = expr.replace(/\s+/g, '').toLowerCase();
  if (text.length > 60 || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(text)) return null;
  const dice: number[] = [];
  let total = 0;
  for (const term of text.match(/[+-]?[^+-]+/g)!) {
    const sign = term.startsWith('-') ? -1 : 1;
    const body = term.replace(/^[+-]/, '');
    if (body.includes('d')) {
      const [n, s] = body.split('d');
      const count = n === '' ? 1 : Number(n);
      const sides = Number(s);
      if (count < 1 || sides < 2 || sides > 1000 || dice.length + count > 100) return null;
      for (let i = 0; i < count; i++) { const r = die(sides); dice.push(r); total += sign * r; }
    } else {
      if (Number(body) > 100000) return null;
      total += sign * Number(body);
    }
  }
  return { dice, total };
}

/** Fills in fields added since a character was saved. */
export function upgradeCharacter(c: Character): Character {
  return { ...c, critInjuries: c.critInjuries ?? [], programs: c.programs ?? [], deckSlots: c.deckSlots ?? 7, weapons: c.weapons.map((w) => ({ ...w, range: w.range ?? '', autofire: w.autofire ?? 0 })) };
}

export function newCharacter(id: string, ownerId: string | null, kind: 'pc' | 'npc', name: string): Character {
  const stats = Object.fromEntries(STATS.map((s) => [s, 5])) as Record<Stat, number>;
  return {
    id, ownerId, kind, name, role: '', roleRank: kind === 'pc' ? 4 : 0, stats, skills: {}, customSkills: [],
    hp: maxHp(stats), luck: stats.LUCK, humanity: 50, humanityMax: 50, deathPenalty: 0, critInjuries: [], programs: [], deckSlots: 7, injuries: '',
    head: { name: '', sp: 0, maxSp: 0 }, body: { name: '', sp: 0, maxSp: 0 }, armorPenalty: 0,
    weapons: [], cyberware: [], gear: '', notes: '', money: 0, ip: 0,
  };
}

/** A fresh copy: same sheet, but healed, reloaded and with its armor repaired. */
export function freshCopy(c: Character, id: string, name: string): Character {
  return {
    ...structuredClone(c), id, name, hp: maxHp(c.stats), luck: c.stats.LUCK, deathPenalty: 0, critInjuries: [], injuries: '',
    head: { ...c.head, sp: c.head.maxSp }, body: { ...c.body, sp: c.body.maxSp },
    programs: c.programs.map((p) => ({ ...p, state: 'off', rez: 0 })),
    weapons: c.weapons.map((w) => ({ ...w, ammo: w.mag > 0 ? w.mag : w.ammo })),
  };
}

/** "Ganger" gives "Ganger 2", then "Ganger 3", skipping names in use. */
export function nextName(name: string, taken: string[]): string {
  const base = name.replace(/\s+\d+$/, '').slice(0, 55);
  let n = 2;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

const int = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = typeof v === 'number' ? Math.trunc(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const str = (v: unknown, max: number, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const isStat = (v: unknown): v is Stat => STATS.includes(v as Stat);
export const ROW_LIMIT = 60;
const rows = <T,>(v: unknown, old: T[], map: (r: Record<string, unknown>) => T): T[] =>
  Array.isArray(v) ? v.slice(0, ROW_LIMIT).map((r) => map(obj(r))) : old;

/**
 * Merges an untrusted patch into a character, keeping only known fields and
 * sane ranges. Identity and ownership can't be changed this way. HP, LUCK and
 * Humanity follow along when the stat behind them changes.
 */
export function patchCharacter(c: Character, raw: unknown): Character {
  const p = obj(raw);
  const has = (k: string) => Object.hasOwn(p, k);

  const stats = { ...c.stats };
  const ps = obj(p.stats);
  for (const s of STATS) stats[s] = int(ps[s], 0, 20, stats[s]);

  const skills = { ...c.skills };
  const pk = obj(p.skills);
  for (const s of SKILLS) if (Object.hasOwn(pk, s.id)) skills[s.id] = int(pk[s.id], 0, 20, skills[s.id] ?? 0);

  const oldMax = maxHp(c.stats);
  const newMax = maxHp(stats);
  const empDelta = (stats.EMP - c.stats.EMP) * 10;
  const humanityMax = int(p.humanityMax, 0, 200, Math.max(0, c.humanityMax + empDelta));
  const armor = (v: unknown, old: Armor): Armor => {
    const a = obj(v);
    const maxSp = int(a.maxSp, 0, 99, old.maxSp);
    // Setting new armor on an undamaged slot fills it.
    const sp = int(a.sp, 0, 99, old.sp === old.maxSp ? maxSp : old.sp);
    return { name: str(a.name, 80, old.name), maxSp, sp: Math.min(sp, maxSp) };
  };

  const hp = has('hp') ? int(p.hp, -200, newMax, c.hp) : c.hp === oldMax ? newMax : Math.min(c.hp, newMax);
  return {
    ...c,
    name: str(p.name, 60, c.name).trim() || c.name,
    role: str(p.role, 40, c.role),
    roleRank: int(p.roleRank, 0, 10, c.roleRank),
    stats, skills,
    customSkills: rows(p.customSkills, c.customSkills, (r) => ({
      id: str(r.id, 40), name: str(r.name, 60), stat: isStat(r.stat) ? r.stat : 'INT', level: int(r.level, 0, 20, 0),
    })),
    hp,
    luck: has('luck') ? int(p.luck, 0, stats.LUCK, c.luck) : c.luck === c.stats.LUCK ? stats.LUCK : Math.min(c.luck, stats.LUCK),
    humanityMax,
    humanity: Math.min(humanityMax, int(p.humanity, -200, 200, c.humanity + empDelta)),
    deathPenalty: int(p.deathPenalty, 0, 20, c.hp < 1 && hp >= 1 ? 0 : c.deathPenalty), // stabilized
    deckSlots: int(p.deckSlots, 0, 30, c.deckSlots),
    programs: rows(p.programs, c.programs, (r) => ({
      id: str(r.id, 40), key: str(r.key, 40), rez: int(r.rez, 0, 99, 0), state: PROGRAM_STATES.includes(r.state as ProgramState) ? (r.state as ProgramState) : 'off',
    })).filter((x) => PROGRAMS.some((d) => d.key === x.key)),
    critInjuries: rows(p.critInjuries, c.critInjuries, (r) => ({ id: str(r.id, 40), key: str(r.key, 40), quickFixed: r.quickFixed === true }))
      .filter((x, i, all) => INJURIES.some((d) => d.key === x.key) && all.findIndex((y) => y.key === x.key) === i),
    injuries: str(p.injuries, 2000, c.injuries),
    head: armor(p.head, c.head),
    body: armor(p.body, c.body),
    armorPenalty: int(p.armorPenalty, 0, 10, c.armorPenalty),
    weapons: rows(p.weapons, c.weapons, (r) => ({
      id: str(r.id, 40), name: str(r.name, 80), skill: str(r.skill, 60, 'handgun'), dice: int(r.dice, 1, 20, 1),
      rof: int(r.rof, 0, 10, 1), ammo: int(r.ammo, 0, 999, 0), mag: int(r.mag, 0, 999, 0), notes: str(r.notes, 300),
      range: RANGES.some((x) => x.id === r.range) ? (r.range as string) : '', autofire: int(r.autofire, 0, 10, 0),
    })),
    cyberware: rows(p.cyberware, c.cyberware, (r) => ({
      id: str(r.id, 40), name: str(r.name, 80), summary: str(r.summary, 300), humanityLoss: int(r.humanityLoss, 0, 99, 0),
    })),
    gear: str(p.gear, 10000, c.gear),
    notes: str(p.notes, 10000, c.notes),
    money: int(p.money, -1e9, 1e9, c.money),
    ip: int(p.ip, 0, 1e6, c.ip),
  };
}
