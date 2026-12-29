import { randomUUID } from 'node:crypto';
import {
  DIFFICULTIES, FLOOR_KINDS, netActions, PROGRAMS, rollFloors, stays,
  type Floor, type Ice, type IceStats, type NetArch, type NetView,
} from '../shared/net.ts';
import { injuryPenalty, rollCheck, rollDamage, woundPenalty, type Die } from '../shared/rules.ts';
import type { Action, Character, LogEntry, Member, RollOptions } from '../shared/types.ts';
import type { Room } from './game.ts';

export type NetAction = Extract<Action, { type: `net.${string}` }>;
export interface NetContext {
  room: Room; me: Member; die: Die;
  refuse: (message: string) => never;
  gmOnly: () => void;
  owned: (id: string) => Character;
  replace: (c: Character) => void;
  log: (e: Partial<LogEntry> & Pick<LogEntry, 'kind' | 'label'>) => void;
  check: (c: Character, label: string, bits: [string, number][], o: RollOptions, words?: [string, string]) => { total: number; won: boolean | null };
}

const NET_LIMIT = 10;
const FLOOR_LIMIT = 30;
const ICE_LIMIT = 5;
const int = (v: unknown, lo: number, hi: number, old: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.trunc(v))) : old);
const str = (v: unknown, max: number, old: string) => (typeof v === 'string' ? v.slice(0, max) : old);
const trackerId = (ice: Ice) => `ice:${ice.id}`;
const blankStats = (name: string): IceStats => ({ name, per: 0, spd: 0, atk: 0, def: 0, rezMax: 0, target: 'netrunner', dice: 0, effect: '' });

const allIce = (n: NetArch) => n.floors.flatMap((f) => f.ice);
const newIce = (room: Room, name: string): Ice => {
  const saved = room.iceLibrary?.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? blankStats(name);
  return { ...saved, id: randomUUID(), rez: saved.rezMax, state: 'waiting', met: false, leftAt: null };
};
const dropFromTracker = (room: Room, ice: Ice) => removeFromTracker(room, trackerId(ice));

/** If it was their turn, the next one in line goes. */
export function removeFromTracker(room: Room, charId: string) {
  const t = room.tracker;
  const i = t.entries.findIndex((x) => x.charId === charId);
  if (i === -1) return;
  t.entries.splice(i, 1);
  if (t.turn !== charId) return;
  if (!t.entries.length) { t.turn = null; t.round = 0; return; }
  if (i === t.entries.length) t.round++;
  t.turn = t.entries[i % t.entries.length].charId;
  newNetTurn(room, t.turn);
}

/** Highest first, with Black ICE above everyone. */
export function sortTracker(room: Room) {
  const isIce = (x: { charId: string }) => x.charId.startsWith('ice:');
  const { entries } = room.tracker;
  const top = Math.max(0, ...entries.filter((x) => !isIce(x)).map((x) => x.init)) + 1;
  for (const x of entries) if (isIce(x)) x.init = top;
  entries.sort((x, y) => Number(isIce(y)) - Number(isIce(x)) || y.init - x.init || y.tiebreak - x.tiebreak);
}

/** Adds Black ICE that was already chasing someone when initiative starts. */
export function joinTracker(room: Room) {
  for (const ice of (room.nets ?? []).flatMap(allIce)) {
    if (ice.state === 'chasing') room.tracker.entries.push({ charId: trackerId(ice), name: ice.name, init: 0, tiebreak: 1001 });
  }
}

/** Ends the run. The architecture resets, but players keep the map they uncovered. */
export function endRun(room: Room, n: NetArch) {
  const id = n.run?.charId;
  n.run = null;
  for (const f of n.floors) if (f.kind !== 'file') f.open = false;
  for (const ice of allIce(n)) { dropFromTracker(room, ice); Object.assign(ice, { rez: ice.rezMax, state: 'waiting', met: false, leftAt: null }); }
  room.characters = room.characters.map((c) => (c.id !== id ? c
    : { ...c, programs: c.programs.map((p) => (p.state === 'destroyed' ? p : { ...p, state: 'off' as const, rez: 0 })) }));
}

export function newNetTurn(room: Room, charId: string) {
  const c = room.characters.find((x) => x.id === charId);
  for (const n of room.nets ?? []) if (c && n.run?.charId === charId) Object.assign(n.run, { actions: netActions(c.roleRank), slid: false, activated: [] });
}

export function runNet(ctx: NetContext, a: NetAction): string | void {
  const { room, die, refuse, gmOnly, owned, replace } = ctx;
  const net = (): NetArch => room.nets?.find((n) => n.id === a.netId && (ctx.me.isGm || n.shown)) ?? refuse('That architecture is gone.');
  const floorOf = (n: NetArch, id: string) => n.floors.find((f) => f.id === id) ?? refuse('That floor is gone.');
  const iceOf = (n: NetArch, id: string) => allIce(n).find((i) => i.id === id) ?? refuse('That Black ICE is gone.');

  switch (a.type) {
    // ---- GM: building ----
    case 'net.create': {
      gmOnly();
      if ((room.nets?.length ?? 0) >= NET_LIMIT) refuse(`A room can hold ${NET_LIMIT} architectures. Delete one first.`);
      const rolled = a.difficulty === null ? [] : DIFFICULTIES.includes(a.difficulty) ? rollFloors(a.difficulty, die) : refuse('Pick a difficulty.');
      const n: NetArch = {
        id: randomUUID(), name: str(a.name, 60, '').trim() || 'NET Architecture', shown: false, run: null,
        floors: rolled.map((f) => ({ id: randomUUID(), kind: f.kind, dv: f.dv, contents: '', seen: false, open: false, ice: f.ice.map((name) => newIce(room, name)) })),
      };
      room.nets = [...(room.nets ?? []), n];
      return n.id;
    }
    case 'net.delete': { gmOnly(); const n = net(); endRun(room, n); room.nets = room.nets!.filter((x) => x !== n); return; }
    case 'net.set': {
      gmOnly();
      const n = net();
      if (a.name !== undefined) n.name = str(a.name, 60, n.name).trim() || n.name;
      if (a.shown !== undefined) {
        const missing = allIce(n).find((i) => i.rezMax < 1);
        if (a.shown && !n.floors.length) refuse('Add a floor first.');
        if (a.shown && missing) refuse(`Fill in the stats for ${missing!.name} first. REZ has to be at least 1.`);
        n.shown = a.shown === true;
      }
      return;
    }
    case 'net.forget': { gmOnly(); const n = net(); if (n.run) refuse('Someone is still jacked in.'); for (const f of n.floors) f.seen = f.open = false; return; }
    case 'net.floorAdd': {
      gmOnly();
      const n = net();
      if (n.floors.length >= FLOOR_LIMIT) refuse('That architecture is tall enough.');
      if (!FLOOR_KINDS.includes(a.kind)) refuse('Pick what is on the floor.');
      n.floors.push({ id: randomUUID(), kind: a.kind, dv: 8, contents: '', seen: false, open: false, ice: [] });
      return;
    }
    case 'net.floorSet': {
      gmOnly();
      const f = floorOf(net(), a.floorId);
      f.dv = int(a.dv, 0, 40, f.dv);
      f.contents = str(a.contents, 500, f.contents);
      if (a.seen !== undefined) f.seen = a.seen === true;
      if (a.open !== undefined) f.open = a.open === true;
      return;
    }
    case 'net.floorMove': case 'net.floorRemove': {
      gmOnly();
      const n = net();
      if (n.run) refuse('Wait until nobody is jacked in.');
      const i = n.floors.indexOf(floorOf(n, a.floorId));
      const [f] = n.floors.splice(i, 1);
      if (a.type === 'net.floorMove') n.floors.splice(Math.max(0, i + (a.by < 0 ? -1 : 1)), 0, f);
      return;
    }
    case 'net.iceAdd': {
      gmOnly();
      const f = floorOf(net(), a.floorId);
      if (f.ice.length >= ICE_LIMIT) refuse('That floor is full.');
      f.ice.push(newIce(room, str(a.name, 40, '').trim() || refuse('Name the Black ICE.')));
      return;
    }
    case 'net.iceSet': {
      gmOnly();
      const ice = iceOf(net(), a.iceId);
      const s = a.stats ?? {};
      const full = ice.rez === ice.rezMax;
      Object.assign(ice, {
        name: str(s.name, 40, ice.name).trim() || ice.name, per: int(s.per, 0, 20, ice.per), spd: int(s.spd, 0, 20, ice.spd), atk: int(s.atk, 0, 20, ice.atk),
        def: int(s.def, 0, 20, ice.def), rezMax: int(s.rezMax, 0, 99, ice.rezMax), dice: int(s.dice, 0, 10, ice.dice),
        target: s.target === 'program' ? 'program' : s.target === 'netrunner' ? 'netrunner' : ice.target, effect: str(s.effect, 300, ice.effect),
      });
      ice.rez = full ? ice.rezMax : Math.min(ice.rez, ice.rezMax);
      // Remember the stats, and fill in blank copies elsewhere.
      const { name, per, spd, atk, def, rezMax, target, dice, effect } = ice;
      const stats: IceStats = { name, per, spd, atk, def, rezMax, target, dice, effect };
      const same = (x: { name: string }) => x.name.toLowerCase() === name.toLowerCase();
      if (rezMax > 0) {
        room.iceLibrary = [...(room.iceLibrary ?? []).filter((x) => !same(x)), stats].slice(-60);
        for (const x of (room.nets ?? []).flatMap(allIce)) if (same(x) && x.rezMax < 1) Object.assign(x, stats, { rez: rezMax });
      }
      return;
    }
    case 'net.iceRemove': {
      gmOnly();
      const n = net();
      const ice = iceOf(n, a.iceId);
      dropFromTracker(room, ice);
      for (const f of n.floors) f.ice = f.ice.filter((x) => x !== ice);
      return;
    }
  }

  // ---- The run ----
  const n = net();
  // Players shouldn't hear about an NPC's run in an architecture they can't see.
  const secret = (id = n.run?.charId) => !n.shown && room.characters.find((x) => x.id === id)?.kind === 'npc';
  const log: NetContext['log'] = (e) => ctx.log({ ...e, hidden: e.hidden || secret() });
  const check: NetContext['check'] = (c, label, bits, o, words) => ctx.check(c, label, bits, { ...o, hidden: o.hidden || secret() }, words);
  const where = (ice: Ice) => ice.leftAt ?? n.floors.find((f) => f.ice.includes(ice))!.id;

  if (a.type === 'net.jackIn') {
    const c = owned(a.charId);
    if (c.role !== 'Netrunner' || c.roleRank < 1) refuse(`${c.name} needs the Netrunner role and at least rank 1.`);
    if (n.run) refuse('Someone is already jacked in here.');
    if (room.nets!.some((x) => x.run?.charId === c.id)) refuse(`${c.name} is already jacked in somewhere else.`);
    if (!n.floors.length) refuse('There is nothing in this architecture yet.');
    n.run = { charId: c.id, at: n.floors[0].id, actions: netActions(c.roleRank) - 1, slid: false, activated: [], used: [], cloak: null };
    log({ kind: 'note', who: c.name, label: `jacks in to ${n.name}`, npc: c.kind === 'npc' });
    return arrive(n.floors[0]);
  }

  const run = n.run ?? refuse('Nobody is jacked in.');
  const runner = () => room.characters.find((x) => x.id === run.charId)!;
  const here = () => floorOf(n, run.at);

  if (a.type === 'net.iceAttack') { gmOnly(); const ice = iceOf(n, a.iceId); if (ice.state !== 'chasing') refuse(`${ice.name} isn't chasing anyone.`); return iceAttack(ice); }
  if (a.type === 'net.setActions') { gmOnly(); run.actions = int(a.actions, 0, 10, run.actions); return; }

  owned(run.charId);
  if (a.type === 'net.newTurn') return newNetTurn(room, run.charId);

  const spend = () => { if (run.actions < 1) refuse('No NET Actions left this turn.'); run.actions--; };
  const program = (id: string) => {
    const p = runner().programs.find((x) => x.id === id) ?? refuse('That program is not on this deck.');
    return { p, def: PROGRAMS.find((d) => d.key === p.key)! };
  };
  const setProgram = (id: string, patch: object) => { const c = runner(); replace({ ...c, programs: c.programs.map((p) => (p.id === id ? { ...p, ...patch } : p)) }); };
  const boost = (what: string): [string, number][] => runner().programs.filter((p) => p.state === 'on')
    .flatMap((p) => { const d = PROGRAMS.find((x) => x.key === p.key)!; return d.boosts === what ? [[d.name, 2] as [string, number]] : []; });
  const interfaceBits = (): [string, number][] => [['Interface', runner().roleRank]];
  const roll = (label: string, bits: [string, number][], dv: number | null, o: RollOptions) => check(runner(), label, [...interfaceBits(), ...bits], { ...o, dv }, ['Success', 'Failure']);
  const target = (id: string | undefined) => {
    const ice = iceOf(n, id ?? '');
    if (ice.state !== 'chasing') refuse(`${ice.name} isn't in this fight.`);
    return ice;
  };
  const hurtIce = (ice: Ice, dice: number, what: string, hidden?: boolean) => {
    const r = rollDamage(dice, die);
    ice.rez = Math.max(0, ice.rez - r.total);
    if (!ice.rez) { ice.state = 'derezzed'; dropFromTracker(room, ice); }
    log({ kind: 'roll', who: what, label: `hits ${ice.name}`, dice: r.dice, total: r.total, parts: 'REZ', outcome: ice.rez ? '' : `${ice.name} is derezzed`, tone: 'good', hidden });
  };
  const blocked = (f: Floor) => f.kind === 'password' && !f.open;

  switch (a.type) {
    case 'net.move': {
      const i = n.floors.indexOf(here());
      const next = n.floors[i + (a.by < 0 ? -1 : 1)];
      if (!next) return refuse(a.by < 0 ? 'This is the top floor.' : 'This is the bottom of the architecture.');
      if (a.by > 0 && blocked(here())) refuse('The password blocks the way down. Break it with Backdoor.');
      return arrive(next);
    }
    case 'net.jackOut': {
      if (a.safe) spend();
      const c = runner();
      log({ kind: 'note', who: c.name, label: a.safe ? 'jacks out safely' : 'is jacked out unsafely', tone: a.safe ? 'good' : 'bad', npc: c.kind === 'npc' });
      if (!a.safe) for (const ice of allIce(n).filter((x) => x.met && x.state !== 'derezzed')) iceEffect(ice);
      return endRun(room, n);
    }
    case 'net.ability': {
      const f = here();
      const o: RollOptions = { mod: a.mod, luck: a.luck, hidden: a.hidden };
      switch (a.ability) {
        case 'backdoor': case 'eyedee': case 'control': {
          const [kind, label, extra] = { backdoor: ['password', 'Backdoor', boost('backdoor')], eyedee: ['file', 'Eye-Dee', []], control: ['control', 'Control', []] }[a.ability] as [string, string, [string, number][]];
          if (f.kind !== kind) refuse(`${label} needs a ${kind === 'control' ? 'control node' : kind} on this floor.`);
          if (f.open) refuse('You already have that.');
          spend();
          if (roll(label, extra, f.dv, o).won) f.open = true;
          return;
        }
        case 'pathfinder': {
          spend();
          const { total } = roll('Pathfinder', boost('pathfinder'), null, o);
          const from = n.floors.indexOf(f);
          // It stops at the first password it can't see past, starting with this floor's.
          const stops = (x: Floor) => blocked(x) && x.dv > total;
          for (let i = from + 1; i < n.floors.length && i <= from + total && !stops(n.floors[i - 1]); i++) n.floors[i].seen = true;
          return;
        }
        case 'cloak': spend(); run.cloak = roll('Cloak', boost('cloak'), null, o).total; return;
        case 'virus': if (f !== n.floors.at(-1)) refuse('A virus can only be left on the bottom floor.'); spend(); roll('Virus', [], null, o); return;
        case 'zap': case 'slide': {
          const ice = target(a.iceId);
          const slide = a.ability === 'slide';
          const next = slide ? n.floors[n.floors.indexOf(f) + ((a.by ?? 1) < 0 ? -1 : 1)] : undefined;
          if (slide) {
            if (run.slid) refuse('You can only Slide once a turn.');
            if (!next) refuse('There is no floor that way.');
            if ((a.by ?? 1) > 0 && blocked(f)) refuse('You can\'t Slide past a password.');
          }
          spend();
          if (slide) run.slid = true;
          const d = rollCheck(slide ? ice.per : ice.def, die);
          const r = roll(slide ? `Slide from ${ice.name}` : `Zap at ${ice.name}`, [], d.total, o);
          if (!r.won) return;
          if (!slide) return hurtIce(ice, 1, 'Zap', a.hidden);
          Object.assign(ice, { state: 'waiting', leftAt: f.id });
          dropFromTracker(room, ice);
          return arrive(next!);
        }
        default: return refuse('Unknown ability.');
      }
    }
    case 'net.operate': {
      const f = floorOf(n, a.floorId);
      if (f.kind !== 'control' || !f.open) refuse("You don't control that node.");
      spend();
      const c = runner();
      return log({ kind: 'note', who: c.name, label: `operates the control node on floor ${n.floors.indexOf(f) + 1}`, parts: f.contents, npc: c.kind === 'npc' });
    }
    case 'net.activate': {
      const { p, def } = program(a.programId);
      const c = runner();
      if (p.state === 'destroyed') refuse(`${def.name} was destroyed.`);
      if (p.state !== 'off') refuse(p.state === 'on' ? `${def.name} is already running.` : `Deactivate ${def.name} first, then start it again.`);
      if (run.activated.includes(p.id)) refuse(`${def.name} was already activated this turn.`);
      if (def.kind === 'defender') {
        if (c.programs.some((x) => x.key === p.key && x.state === 'on')) refuse(`Only one ${def.name} can run at a time.`);
        if (run.used.includes(p.id)) refuse(`This copy of ${def.name} was already used on this run.`);
      }
      const ice = def.kind === 'antiprogram' ? target(a.iceId) : null;
      spend();
      run.activated.push(p.id);
      if (stays(def)) {
        run.used.push(p.id);
        setProgram(p.id, { state: 'on', rez: def.rez });
        return log({ kind: 'note', who: c.name, label: `activates ${def.name}`, parts: def.effect, tone: 'good', npc: c.kind === 'npc' });
      }
      const o: RollOptions = { mod: a.mod, luck: a.luck, hidden: a.hidden };
      if (ice) {
        if (roll(`${def.name} at ${ice.name}`, [['ATK', def.atk]], rollCheck(ice.def, die).total, o).won) hurtIce(ice, def.dice!, def.name, a.hidden);
        return;
      }
      // Enemy Netrunners aren't tracked here, so the GM compares the roll and applies the effect.
      roll(def.name, [['ATK', def.atk]], null, o);
      const r = def.dice ? rollDamage(def.dice, die) : null;
      return log({ kind: 'roll', who: def.name, label: r ? 'brain damage if it hits' : 'if it hits', dice: r?.dice ?? [], total: r?.total ?? null, outcome: def.effect, hidden: a.hidden });
    }
    case 'net.deactivate': {
      const { p, def } = program(a.programId);
      if (p.state !== 'on' && p.state !== 'derezzed') refuse(`${def.name} isn't running.`);
      spend();
      return setProgram(p.id, { state: 'off', rez: 0 });
    }
    default: return refuse('Unknown action.');
  }

  /** Moves the runner to a floor. Black ICE waiting there attacks if it is faster. */
  function arrive(f: Floor) {
    const r = n.run!;
    r.at = f.id;
    f.seen = true;
    for (const ice of allIce(n).filter((x) => x.state === 'waiting' && where(x) === f.id)) {
      const c = room.characters.find((x) => x.id === r.charId)!;
      Object.assign(ice, { state: 'chasing', met: true, leftAt: null });
      const t = room.tracker;
      if (t.entries.length) { t.entries.push({ charId: trackerId(ice), name: ice.name, init: 0, tiebreak: 1001 }); sortTracker(room); }
      const speed = c.programs.filter((p) => p.state === 'on' && PROGRAMS.find((d) => d.key === p.key)?.boosts === 'speed').length * 2;
      const theirs = rollCheck(ice.spd, die);
      const mine = rollCheck(c.roleRank + speed - woundPenalty(c) + injuryPenalty(c), die);
      const faster = theirs.total > mine.total;
      log({
        kind: 'check', who: ice.name, label: `meets ${c.name}: speed`, dice: theirs.dice, total: theirs.total, npc: true, parts: `SPD +${ice.spd}`,
        outcome: `${c.name} rolls ${mine.total}. ${faster ? `${ice.name} strikes first` : `${c.name} is fast enough`}`, tone: faster ? 'bad' : 'good',
      });
      if (faster) iceEffect(ice);
    }
  }

  function iceAttack(ice: Ice) {
    const c = runner();
    const theirs = rollCheck(ice.atk, die);
    const mine = rollCheck(c.roleRank - woundPenalty(c) + injuryPenalty(c), die);
    const hit = theirs.total > mine.total;
    log({
      kind: 'check', who: ice.name, label: `attacks ${c.name}`, dice: theirs.dice, total: theirs.total, npc: true, parts: `ATK +${ice.atk}`,
      outcome: `${c.name} rolls ${mine.total}. ${hit ? 'It hits' : 'It misses'}`, tone: hit ? 'bad' : 'good',
    });
    if (hit) iceEffect(ice);
  }

  /** Brain damage skips armor. Anti-program ICE destroys a random running program at 0 REZ. */
  function iceEffect(ice: Ice) {
    const c = room.characters.find((x) => x.id === n.run!.charId)!;
    const r = ice.dice ? rollDamage(ice.dice, die) : { dice: [], total: 0 };
    if (ice.target === 'program') {
      const on = c.programs.filter((p) => p.state === 'on');
      if (!on.length) return log({ kind: 'note', who: ice.name, label: 'finds no running program to hit' });
      const p = on[die(on.length) - 1];
      const rez = Math.max(0, p.rez - r.total);
      const name = PROGRAMS.find((d) => d.key === p.key)!.name;
      replace({ ...c, programs: c.programs.map((x) => (x.id === p.id ? { ...x, rez, state: rez ? 'on' : 'destroyed' } : x)) });
      return log({ kind: 'roll', who: ice.name, label: `hits ${name}`, dice: r.dice, total: r.total, outcome: [rez ? `${name} has ${rez} REZ left` : `${name} is destroyed`, ice.effect].filter(Boolean).join('. '), tone: 'bad' });
    }
    const armor = c.programs.some((p) => p.key === 'armor' && p.state === 'on') ? 4 : 0;
    const lost = Math.max(0, r.total - armor);
    const dying = c.hp < 1 && lost > 0;
    if (lost) replace({ ...c, hp: c.hp - lost, deathPenalty: c.deathPenalty + (dying ? 1 : 0) });
    log({
      kind: 'roll', who: ice.name, label: r.dice.length ? `burns ${c.name}'s brain` : `hits ${c.name}`, dice: r.dice, total: r.dice.length ? lost : null, tone: 'bad',
      parts: armor && r.dice.length ? 'Armor −4' : '', outcome: [ice.effect, dying ? 'Death save penalty +1. Add a critical injury too' : c.hp - lost < 1 ? 'Mortally wounded' : ''].filter(Boolean).join('. '),
    });
  }
}

/** Players get only the floors they have seen, without DVs, stats or anything they haven't earned. */
export function netViews(room: Room, me: Member): NetView[] {
  return (room.nets ?? []).filter((n) => me.isGm || n.shown).map((n) => {
    const c = room.characters.find((x) => x.id === n.run?.charId);
    const floors = n.floors.map(({ ice: _, ...f }, i) => ({ ...f, number: i + 1 }));
    const ice = n.floors.flatMap((f) => f.ice.map((x) => ({ ...x, floorId: x.state === 'chasing' && n.run ? n.run.at : x.leftAt ?? f.id })));
    const base = { id: n.id, name: n.name, shown: n.shown, run: n.run, runner: c?.name ?? '', mine: !!c && (me.isGm || c.ownerId === me.id), max: c ? netActions(c.roleRank) : 0 };
    if (me.isGm) return { ...base, floors, ice, bottom: true };
    const seen = new Set(floors.filter((f) => f.seen).map((f) => f.id));
    return {
      ...base,
      floors: floors.filter((f) => f.seen).map((f) => ({ ...f, dv: 0, contents: f.open ? f.contents : '' })),
      ice: ice.filter((x) => seen.has(x.floorId)).map((x) => ({ ...blankStats(x.name), id: x.id, rez: 0, state: x.state, met: x.met, leftAt: null, floorId: x.floorId })),
      bottom: !!floors.at(-1)?.seen,
    };
  });
}
