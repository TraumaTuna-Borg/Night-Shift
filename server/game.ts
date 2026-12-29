import { randomInt, randomUUID } from 'node:crypto';
import { AUTOFIRE_ROUNDS, autofireMultiplier, rangeDv, RANGES } from '../shared/combat.ts';
import { rollEncounter, TIMES, ZONES, type Encounter } from '../shared/encounters.ts';
import { makeGrid, paintFog, regrid, tokenRevealed, type GameMap, type MapView } from '../shared/maps.ts';
import { rollMarket, type Market } from '../shared/market.ts';
import { STATS } from '../shared/data.ts';
import {
  applyDamage, attackPenalty, beatsDv, deathSavePenalty, injuryPenalty, rollInjury, effectiveStat, findSkill, freshCopy, maxHp, newCharacter, nextName, patchCharacter, rollCheck, rollDamage,
  rollDeathSave, rollExpression, ROW_LIMIT, woundPenalty, type Die,
} from '../shared/rules.ts';
import type { Ack, Action, Character, LogEntry, Member, RollOptions, RoomView, Tracker } from '../shared/types.ts';
import type { IceStats, NetArch } from '../shared/net.ts';
import { tileKeys } from './maps.ts';
import { endRun, netViews, newNetTurn, runNet, type NetAction } from './net.ts';

export interface StoredMember extends Member { tokenHash: string }
export interface Room {
  code: string;
  name: string;
  members: StoredMember[];
  characters: Character[];
  tracker: Tracker;
  log: LogEntry[];
  // Optional: rooms saved by the first version don't have these.
  locked?: boolean;
  gmNotes?: string;
  market?: Market | null;
  encounters?: Encounter[];
  maps?: GameMap[];
  gmMap?: string | null;
  shownMap?: string | null;
  nets?: NetArch[];
  iceLibrary?: IceStats[];
}

const LOG_LIMIT = 200;
const CHARACTER_LIMIT = 150;
const NOTES_LIMIT = 50_000;
const ENCOUNTER_LIMIT = 10;
export const MAP_LIMIT = 10;
const TOKEN_LIMIT = 100;
export const cryptoDie: Die = (sides) => randomInt(1, sides + 1);

class Refused extends Error {}
const refuse = (message: string): never => { throw new Refused(message); };
const small = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.trunc(v))) : 0;

/** Applies one action to `room` in place. Pass a copy, and keep it only if the result is ok. */
export function act(room: Room, me: Member, a: Action, die: Die = cryptoDie): Ack {
  try {
    const id = run(room, me, a, die);
    return id ? { ok: true, id } : { ok: true };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, error: e.message };
    throw e;
  }
}

function run(room: Room, me: Member, a: Action, die: Die): string | void {
  const owned = (id: string): Character => {
    const c = room.characters.find((x) => x.id === id);
    if (!c || (!me.isGm && c.ownerId !== me.id)) return refuse("You can't use that character.");
    return c;
  };
  const mapById = (id: string): GameMap => room.maps?.find((m) => m.id === id) ?? refuse('That map is gone.');
  const setMap = (m: GameMap) => { room.maps = room.maps!.map((x) => (x.id === m.id ? m : x)); };
  const gmOnly = () => { if (!me.isGm) refuse('Only the GM can do that.'); };
  const replace = (c: Character) => {
    room.characters = room.characters.map((x) => (x.id === c.id ? c : x));
    for (const t of room.tracker.entries) if (t.charId === c.id) t.name = c.name;
  };
  const log = (e: Partial<LogEntry> & Pick<LogEntry, 'kind' | 'label'>) => {
    room.log.push({
      id: randomUUID(), at: Date.now(), by: me.name, who: '', dice: [], total: null, parts: '', outcome: '',
      tone: 'neutral', npc: false, sixes: 0, ...e, hidden: me.isGm && !!e.hidden,
    });
    if (room.log.length > LOG_LIMIT) room.log.splice(0, room.log.length - LOG_LIMIT);
  };

  const check = (c: Character, label: string, bits: [string, number][], o: RollOptions, atRange = '', words?: [string, string]) => {
    const luck = small(o.luck, 0, 20);
    if (luck > c.luck) refuse(`${c.name} only has ${c.luck} LUCK left.`);
    const all: [string, number][] = [
      ...bits, ['wounds', -woundPenalty(c)], ['injuries', injuryPenalty(c)], ['LUCK', luck], ['modifier', small(o.mod, -50, 50)],
    ];
    const shown = all.filter(([n, v], i) => i < bits.length || v !== 0 || n === '');
    const r = rollCheck(all.reduce((s, [, v]) => s + v, 0), die);
    if (luck) replace({ ...c, luck: c.luck - luck });
    const dv = typeof o.dv === 'number' && Number.isFinite(o.dv) ? small(o.dv, 0, 99) : null;
    const won = dv === null ? null : beatsDv(r.total, dv);
    const crit = r.crit === 'success' ? 'Critical success' : r.crit === 'failure' ? 'Critical failure' : '';
    log({
      kind: 'check', who: c.name, label, dice: r.dice, total: r.total, npc: c.kind === 'npc', hidden: o.hidden,
      parts: shown.map(([n, v]) => `${n} ${v < 0 ? '−' : '+'}${Math.abs(v)}`).join('  '),
      outcome: [crit, won === null ? '' : words ? words[won ? 0 : 1] : `${won ? 'Beats' : 'Fails'} DV ${dv}${atRange}`].filter(Boolean).join(' · '),
      tone: won === null ? (r.crit === 'success' ? 'good' : r.crit === 'failure' ? 'bad' : 'neutral') : won ? 'good' : 'bad',
    });
    return { total: r.total, dv, won };
  };
  const skillBits = (c: Character, skillId: string) => {
    const s = findSkill(c, skillId) ?? refuse('That skill is not on this sheet.');
    return { name: s.name, bits: [[s.stat, effectiveStat(c, s.stat)], [s.name, s.level]] as [string, number][] };
  };

  if (typeof a.type === 'string' && a.type.startsWith('net.')) {
    return runNet({ room, me, die, refuse, gmOnly, owned, replace, log, check: (c, label, bits, o, words) => check(c, label, bits, o, '', words) }, a as NetAction);
  }

  switch (a.type) {
    case 'char.create': {
      if (a.kind !== 'pc') gmOnly();
      if (room.characters.length >= CHARACTER_LIMIT) refuse('This room has too many characters.');
      const name = String(a.name ?? '').trim().slice(0, 60) || refuse('Give the character a name.');
      const c = newCharacter(randomUUID(), me.id, a.kind === 'npc' ? 'npc' : 'pc', name);
      room.characters.push(c);
      return c.id;
    }
    case 'char.update': return replace(patchCharacter(owned(a.id), a.patch));
    case 'char.delete': {
      const c = owned(a.id);
      room.characters = room.characters.filter((x) => x.id !== c.id);
      for (const n of room.nets ?? []) if (n.run?.charId === c.id) endRun(room, n);
      for (const m of room.maps ?? []) m.tokens = m.tokens.filter((t) => t.charId !== c.id);
      return removeFromTracker(room.tracker, c.id);
    }
    case 'char.adjustHp': {
      const c = owned(a.id);
      return replace(patchCharacter(c, { hp: c.hp + small(a.delta, -500, 500) }));
    }
    case 'row.add': case 'row.set': case 'row.remove': {
      const c = owned(a.id);
      if (!['weapons', 'cyberware', 'customSkills', 'critInjuries', 'programs'].includes(a.list)) refuse('Unknown list.');
      const old: { id: string }[] = c[a.list];
      if (a.type === 'row.add') {
        if (old.length >= ROW_LIMIT) refuse('That list is full.');
        return replace(patchCharacter(c, { [a.list]: [...old, { ...a.row, id: randomUUID() }] }));
      }
      if (!old.some((r) => r.id === a.rowId)) refuse('That entry was already removed.');
      const next = a.type === 'row.remove' ? old.filter((r) => r.id !== a.rowId)
        : old.map((r) => (r.id === a.rowId ? { ...r, ...a.row, id: r.id } : r));
      return replace(patchCharacter(c, { [a.list]: next }));
    }
    case 'char.duplicate': {
      gmOnly();
      const c = owned(a.id);
      if (c.kind !== 'npc') refuse('Only NPCs can be duplicated.');
      const count = Math.max(1, small(a.count, 1, 10));
      if (room.characters.length + count > CHARACTER_LIMIT) refuse('This room has too many characters.');
      for (let i = 0; i < count; i++) {
        room.characters.push(freshCopy(c, randomUUID(), nextName(c.name, room.characters.map((x) => x.name))));
      }
      return;
    }
    case 'member.remove': {
      gmOnly();
      const m = room.members.find((x) => x.id === a.id) ?? refuse('That player already left.');
      if (m.isGm) refuse("The GM can't be removed.");
      room.members = room.members.filter((x) => x.id !== m.id);
      room.characters = room.characters.map((c) => (c.ownerId === m.id ? { ...c, ownerId: null } : c));
      return;
    }
    case 'room.lock': gmOnly(); room.locked = a.locked === true; return;
    case 'room.notes': {
      gmOnly();
      if (typeof a.text !== 'string' || a.text.length > NOTES_LIMIT) return refuse('Those notes are too long to save.');
      room.gmNotes = a.text;
      return;
    }
    case 'map.open': gmOnly(); room.gmMap = mapById(a.id).id; return;
    case 'map.show': gmOnly(); room.shownMap = a.id === null ? null : mapById(a.id).id; return;
    case 'map.rename': gmOnly(); { const m = mapById(a.id); m.name = String(a.name ?? '').trim().slice(0, 60) || m.name; } return;
    case 'map.delete': {
      gmOnly();
      const m = mapById(a.id);
      room.maps = room.maps!.filter((x) => x !== m);
      if (room.shownMap === m.id) room.shownMap = null;
      if (room.gmMap === m.id) room.gmMap = room.maps[0]?.id ?? null;
      return;
    }
    case 'map.grid': {
      gmOnly();
      const m = mapById(a.id);
      if (![a.across, a.ox, a.oy].every(Number.isFinite) || a.across < 1) refuse('Enter how many squares fit across the map.');
      return setMap(regrid(m, makeGrid(m.w, m.h, m.w / a.across, a.ox, a.oy)));
    }
    case 'map.fog': {
      gmOnly();
      const m = mapById(a.id);
      m.fog = paintFog(m, small(a.x0, 0, 999), small(a.y0, 0, 999), small(a.x1, 0, 999), small(a.y1, 0, 999), a.reveal === true);
      return;
    }
    case 'token.add': {
      gmOnly();
      const m = mapById(a.mapId);
      const c = a.charId === null ? null : owned(a.charId);
      if (c && m.tokens.some((t) => t.charId === c.id)) refuse(`${c.name} is already on this map.`);
      if (m.tokens.length >= TOKEN_LIMIT) refuse('This map has too many tokens.');
      const name = c?.name ?? (String(a.name ?? '').trim().slice(0, 40) || refuse('Give the marker a name.'));
      const t = { id: randomUUID(), charId: c?.id ?? null, name, x: small(a.x, 0, m.grid.cols - 1), y: small(a.y, 0, m.grid.rows - 1), size: 1, hidden: false };
      // Fog already covers it there. In the open, NPCs and markers wait until the GM shows them.
      t.hidden = c?.kind !== 'pc' && tokenRevealed(m, t);
      m.tokens.push(t);
      return t.id;
    }
    case 'token.move': case 'token.set': case 'token.remove': {
      const m = mapById(a.mapId);
      const t = m.tokens.find((x) => x.id === a.id);
      const mine = !!t?.charId && room.shownMap === m.id && room.characters.some((c) => c.id === t.charId && c.ownerId === me.id);
      if (!t || !(me.isGm || (mine && a.type === 'token.move'))) return refuse("You can't move that token.");
      if (a.type === 'token.remove') { m.tokens = m.tokens.filter((x) => x !== t); return; }
      if (a.type === 'token.set') {
        if (a.size !== undefined) t.size = small(a.size, 1, 6) || 1;
        if (a.hidden !== undefined) t.hidden = a.hidden === true;
      } else { t.x = small(a.x, 0, 999); t.y = small(a.y, 0, 999); }
      t.x = Math.min(t.x, Math.max(0, m.grid.cols - t.size));
      t.y = Math.min(t.y, Math.max(0, m.grid.rows - t.size));
      return;
    }
    case 'market.roll': gmOnly(); room.market = rollMarket(die, randomUUID); return;
    case 'market.clear': gmOnly(); room.market = null; return;
    case 'market.share': case 'market.edit': case 'market.remove': {
      gmOnly();
      const m = room.market ?? refuse('Roll a market first.');
      if (a.type === 'market.share') { m.shared = a.shared === true; return; }
      const item = m.items.find((i) => i.id === a.itemId) ?? refuse('That item is already gone.');
      if (a.type === 'market.remove') { m.items = m.items.filter((i) => i !== item); return; }
      if (typeof a.name === 'string') item.name = a.name.trim().slice(0, 80) || item.name;
      if (a.price !== undefined) item.price = a.price === null ? null : small(a.price, 0, 9_999_999);
      return;
    }
    case 'encounter.roll': {
      gmOnly();
      if (!TIMES.includes(a.time) || !ZONES.includes(a.zone)) refuse('Pick a time and an area.');
      const e = rollEncounter(a.time, a.zone, small(a.players, 1, 12) || 1, die, randomUUID());
      room.encounters = [e, ...(room.encounters ?? [])].slice(0, ENCOUNTER_LIMIT);
      return;
    }
    case 'encounter.clear': gmOnly(); room.encounters = []; return;
    case 'char.assign': {
      gmOnly();
      const c = owned(a.id);
      if (c.kind === 'npc') refuse('NPCs stay with the GM.');
      if (a.ownerId !== null && !room.members.some((m) => m.id === a.ownerId)) refuse('That player is not in this room.');
      return replace({ ...c, ownerId: a.ownerId });
    }
    case 'char.refreshLuck': { const c = owned(a.id); return replace({ ...c, luck: c.stats.LUCK }); }

    case 'roll.skill': { const c = owned(a.id); const s = skillBits(c, a.skill); check(c, s.name, s.bits, a); return; }
    case 'roll.stat': {
      const c = owned(a.id);
      if (!STATS.includes(a.stat)) refuse('Unknown stat.');
      check(c, `${a.stat} check`, [[a.stat, effectiveStat(c, a.stat)]], a);
      return;
    }
    case 'roll.attack': {
      const c = owned(a.id);
      const w = c.weapons.find((x) => x.id === a.weaponId) ?? refuse('That weapon is not on this sheet.');
      const name = w.name || 'Weapon';
      const auto = a.autofire === true;
      if (auto && w.autofire < 1) refuse(`${name} can't use autofire.`);
      const rounds = auto ? AUTOFIRE_ROUNDS : 1;
      if (w.mag > 0 && w.ammo < rounds) refuse(auto ? `Autofire needs ${rounds} rounds. ${name} has ${w.ammo}.` : `${name} is empty. Reload first.`);

      // A typed DV wins. Otherwise the distance and the weapon's range table decide.
      const skill = auto ? 'autofire' : w.skill;
      const row = RANGES.find((x) => x.id === w.range);
      let dv = typeof a.dv === 'number' ? a.dv : null;
      let atRange = '';
      if (dv === null && row && typeof a.distance === 'number' && Number.isFinite(a.distance)) {
        const metres = Math.max(0, Math.ceil(a.distance));
        dv = rangeDv(row.id, metres, auto) ?? refuse(auto && !row.autofire ? `The ${row.name} range table has no autofire DVs. Type a DV instead.` : `${metres} m is out of range for ${name}${auto ? ' on autofire' : ''}.`);
        atRange = ` at ${metres} m`;
      }
      if (auto && dv === null) refuse('Autofire damage depends on the DV. Enter a distance or a DV first.');
      const s = skillBits(c, skill);
      const hurt = attackPenalty(c, skill);
      const r = check(c, `${name} ${auto ? 'autofire' : 'attack'}`, hurt ? [...s.bits, ['injured aim', hurt]] : s.bits, { ...a, dv }, atRange);
      if (auto && r.won) {
        const multiplier = autofireMultiplier(r.total, r.dv!, w.autofire);
        const entry = room.log.at(-1)!;
        entry.autofire = { charId: c.id, weapon: name, multiplier };
        entry.outcome += ` · Damage ×${multiplier}`;
      }
      if (w.mag > 0) {
        const now = owned(a.id); // LUCK may have just been spent
        replace({ ...now, weapons: now.weapons.map((x) => (x.id === w.id ? { ...x, ammo: x.ammo - rounds } : x)) });
      }
      return;
    }
    case 'roll.damage': {
      const c = owned(a.id);
      const w = c.weapons.find((x) => x.id === a.weaponId) ?? refuse('That weapon is not on this sheet.');
      const r = rollDamage(w.dice, die);
      return log({
        kind: 'damage', who: c.name, label: `${w.name || 'Weapon'} damage`, dice: r.dice, total: r.total, sixes: r.sixes,
        npc: c.kind === 'npc', hidden: a.hidden, parts: `${w.dice}d6`,
        outcome: r.sixes >= 2 ? 'Critical injury' : '', tone: r.sixes >= 2 ? 'bad' : 'neutral',
      });
    }
    case 'roll.autofireDamage': {
      const e = room.log.find((x) => x.id === a.logId);
      const hit = e?.autofire ?? refuse('That autofire damage was already rolled.');
      const c = owned(hit.charId);
      const r = rollDamage(2, die);
      delete e!.autofire;
      return log({
        kind: 'damage', who: c.name, label: `${hit.weapon} autofire damage`, dice: r.dice, total: r.total * hit.multiplier, sixes: r.sixes,
        npc: c.kind === 'npc', hidden: e!.hidden, parts: `2d6 ×${hit.multiplier}`,
        outcome: r.sixes >= 2 ? 'Critical injury' : '', tone: r.sixes >= 2 ? 'bad' : 'neutral',
      });
    }
    case 'roll.free': {
      const expr = String(a.expr ?? '');
      const r = rollExpression(expr, die) ?? refuse('Try something like 2d6+3.');
      return log({ kind: 'roll', who: me.name, label: expr.trim(), dice: r.dice, total: r.total, hidden: a.hidden });
    }
    case 'roll.death': {
      const c = owned(a.id);
      if (c.hp > 0) refuse(`${c.name} isn't mortally wounded.`);
      const r = rollDeathSave(c.stats.BODY, deathSavePenalty(c), die);
      if (r.success) replace({ ...c, deathPenalty: c.deathPenalty + 1 });
      return log({
        kind: 'death', who: c.name, label: 'Death save', dice: [r.die], total: r.total, npc: c.kind === 'npc', hidden: a.hidden,
        parts: `under BODY ${c.stats.BODY}${deathSavePenalty(c) ? `  penalty +${deathSavePenalty(c)}` : ''}`,
        outcome: r.success ? 'Still alive' : 'Failed', tone: r.success ? 'good' : 'bad',
      });
    }
    case 'roll.init': {
      const c = owned(a.id);
      const ref = effectiveStat(c, 'REF');
      const d = die(10);
      const old = room.tracker.entries.find((t) => t.charId === c.id);
      const entry = { charId: c.id, name: c.name, init: ref + d, tiebreak: die(1000) };
      if (old) Object.assign(old, entry); else room.tracker.entries.push(entry);
      room.tracker.entries.sort((x, y) => y.init - x.init || y.tiebreak - x.tiebreak);
      return log({ kind: 'init', who: c.name, label: 'Initiative', dice: [d], total: ref + d, parts: `REF +${ref}`, npc: c.kind === 'npc', hidden: a.hidden });
    }

    case 'damage.apply': {
      const c = owned(a.targetId);
      const e = room.log.find((x) => x.id === a.logId && x.kind === 'damage' && (me.isGm || !x.hidden));
      if (!e || e.total === null) return refuse('That damage roll is gone.');
      const location = a.location === 'head' ? 'head' : 'body';
      const r = applyDamage(c, e.total, e.sixes, { location, halfArmor: !!a.halfArmor, ablate: small(a.ablate, 0, 10) });
      const got = r.critical ? rollInjury(c, location, die) : null;
      const critInjuries = got ? [...c.critInjuries, { id: randomUUID(), key: got.injury.key, quickFixed: false }] : c.critInjuries;
      replace({ ...c, hp: r.hp, deathPenalty: r.deathPenalty, critInjuries, [location]: r.armor });
      return log({
        kind: 'note', who: c.name, npc: c.kind === 'npc', hidden: c.kind === 'npc', tone: r.hpLost ? 'bad' : 'good',
        label: r.hpLost ? `loses ${r.hpLost} HP` : 'takes no damage',
        parts: `${e.total} to the ${location}  armor −${r.ablated} SP`,
        outcome: [got ? `Critical injury (rolled ${got.roll}): ${got.injury.name}. ${got.injury.effect}` : r.critical ? 'Critical injury, but every injury there is already taken' : '', r.hp < 1 ? 'Mortally wounded' : '', r.deathPenalty > c.deathPenalty ? 'Death save penalty +1' : ''].filter(Boolean).join(' · '),
      });
    }

    case 'tracker.next': {
      gmOnly();
      const t = room.tracker;
      if (!t.entries.length) return refuse('Roll initiative first.');
      const i = t.entries.findIndex((x) => x.charId === t.turn);
      if (i === -1) { t.turn = t.entries[0].charId; t.round = Math.max(1, t.round); }
      else if (i === t.entries.length - 1) { t.turn = t.entries[0].charId; t.round++; }
      else t.turn = t.entries[i + 1].charId;
      newNetTurn(room, t.turn);
      return;
    }
    case 'tracker.remove': gmOnly(); return removeFromTracker(room.tracker, a.charId);
    case 'tracker.clear': gmOnly(); room.tracker = { round: 0, turn: null, entries: [] }; return;
    default: return refuse('Unknown action.');
  }
}

function removeFromTracker(t: Tracker, charId: string) {
  const i = t.entries.findIndex((x) => x.charId === charId);
  if (i === -1) return;
  t.entries.splice(i, 1);
  if (t.turn !== charId) return;
  if (i < t.entries.length) t.turn = t.entries[i].charId;
  else if (t.entries.length) { t.turn = t.entries[0].charId; t.round++; }
  else { t.turn = null; t.round = 0; }
}

function mapFor(room: Room, me: Member): MapView | null {
  const m = room.maps?.find((x) => x.id === (me.isGm ? room.gmMap : room.shownMap));
  if (!m) return null;
  const tokens = m.tokens.flatMap((t) => {
    const c = room.characters.find((x) => x.id === t.charId);
    const mine = !!c && c.ownerId === me.id;
    if (!me.isGm && !mine && (t.hidden || !tokenRevealed(m, t))) return [];
    return [{ ...t, name: c?.name ?? t.name, kind: c?.kind ?? ('marker' as const), mine }];
  });
  return { id: m.id, name: m.name, w: m.w, h: m.h, grid: m.grid, tiles: tileKeys(m, me.isGm), tokens, fog: me.isGm ? m.fog : '' };
}

/** What one member is allowed to see. Secrets are removed here, not in the browser. */
export function viewFor(room: Room, me: Member, online: Set<string>): RoomView {
  const mine = (c: Character) => me.isGm || c.ownerId === me.id;
  return {
    code: room.code,
    name: room.name,
    me: { id: me.id, name: me.name, isGm: me.isGm },
    members: room.members.map(({ id, name, isGm }) => ({ id, name, isGm, online: online.has(id) })),
    characters: room.characters.filter(mine),
    others: room.characters.filter((c) => !mine(c) && c.kind === 'pc')
      .map((c) => ({ id: c.id, ownerId: c.ownerId, name: c.name, role: c.role, hp: c.hp, maxHp: maxHp(c.stats) })),
    tracker: room.tracker,
    locked: !!room.locked,
    market: room.market && (me.isGm || room.market.shared) ? room.market : null,
    encounters: me.isGm ? (room.encounters ?? []) : [],
    maps: me.isGm ? (room.maps ?? []).map((m) => ({ id: m.id, name: m.name, shown: m.id === room.shownMap })) : [],
    map: mapFor(room, me),
    nets: netViews(room, me),
    savedIce: me.isGm ? (room.iceLibrary ?? []).map((x) => x.name).sort() : [],
    gmNotes: me.isGm ? (room.gmNotes ?? '') : '',
    log: me.isGm ? room.log : room.log.filter((e) => !e.hidden).map((e) => {
      const { autofire, ...rest } = e;
      if (e.npc) return { ...rest, parts: '' };
      return autofire && room.characters.some((c) => c.id === autofire.charId && c.ownerId === me.id) ? e : rest;
    }),
  };
}
