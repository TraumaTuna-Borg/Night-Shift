import type { Stat } from './data.ts';
import type { Encounter, Time, Zone } from './encounters.ts';
import type { MapView } from './maps.ts';
import type { Market } from './market.ts';

export interface Armor { name: string; sp: number; maxSp: number }
export interface Weapon { id: string; name: string; skill: string; dice: number; rof: number; ammo: number; mag: number; notes: string;
  /** A RANGES id, or empty to type DVs by hand. */
  range: string;
  /** Highest autofire multiplier. 0 means no autofire. */
  autofire: number;
}
export interface CritInjury { id: string; key: string; quickFixed: boolean }
export interface Cyberware { id: string; name: string; summary: string; humanityLoss: number }
export interface CustomSkill { id: string; name: string; stat: Stat; level: number }

export interface Character {
  id: string;
  ownerId: string | null;
  kind: 'pc' | 'npc';
  name: string;
  role: string;
  roleRank: number;
  stats: Record<Stat, number>;
  skills: Record<string, number>;
  customSkills: CustomSkill[];
  hp: number;
  luck: number;
  humanity: number;
  humanityMax: number;
  deathPenalty: number;
  critInjuries: CritInjury[];
  injuries: string;
  head: Armor;
  body: Armor;
  armorPenalty: number;
  weapons: Weapon[];
  cyberware: Cyberware[];
  gear: string;
  notes: string;
  money: number;
  ip: number;
}

/** What other players may see of someone else's character. */
export interface CharacterSummary { id: string; ownerId: string | null; name: string; role: string; hp: number; maxHp: number }

export interface LogEntry {
  id: string;
  at: number;
  by: string;
  who: string;
  kind: 'check' | 'damage' | 'roll' | 'death' | 'init' | 'note';
  label: string;
  dice: number[];
  total: number | null;
  parts: string;
  outcome: string;
  tone: 'good' | 'bad' | 'neutral';
  hidden: boolean;
  npc: boolean;
  sixes: number;
  /** An autofire hit whose damage hasn't been rolled. Only its owner and the GM see this. */
  autofire?: { charId: string; weapon: string; multiplier: number };
}

export interface TrackerEntry { charId: string; name: string; init: number; tiebreak: number }
export interface Tracker { round: number; turn: string | null; entries: TrackerEntry[] }
export interface Member { id: string; name: string; isGm: boolean }

export interface RoomView {
  code: string;
  name: string;
  me: Member;
  members: (Member & { online: boolean })[];
  characters: Character[];
  others: CharacterSummary[];
  tracker: Tracker;
  log: LogEntry[];
  locked: boolean;
  /** Empty for players. */
  gmNotes: string;
  /** Null for players until the GM shares it. */
  market: Market | null;
  /** Empty for players. Newest first. */
  encounters: Encounter[];
  /** Every map, for the GM. Empty for players. */
  maps: { id: string; name: string; shown: boolean }[];
  /** The map the GM has open, or for players the one being shown. */
  map: MapView | null;
}

export interface RollOptions { mod?: number; luck?: number; dv?: number | null; hidden?: boolean; distance?: number | null }

/** Every message a client can send. The server decides all dice results. */
export type Action =
  | { type: 'char.create'; kind: 'pc' | 'npc'; name: string }
  | { type: 'char.update'; id: string; patch: Partial<Character> }
  | { type: 'char.adjustHp'; id: string; delta: number }
  | { type: 'row.add'; id: string; list: RowList; row: RowPatch }
  | { type: 'row.set'; id: string; list: RowList; rowId: string; row: RowPatch }
  | { type: 'row.remove'; id: string; list: RowList; rowId: string }
  | { type: 'char.delete'; id: string }
  | { type: 'char.duplicate'; id: string; count: number }
  | { type: 'member.remove'; id: string }
  | { type: 'room.lock'; locked: boolean }
  | { type: 'room.notes'; text: string }
  | { type: 'map.open'; id: string }
  | { type: 'map.show'; id: string | null }
  | { type: 'map.rename'; id: string; name: string }
  | { type: 'map.delete'; id: string }
  | { type: 'map.grid'; id: string; across: number; ox: number; oy: number }
  | { type: 'map.fog'; id: string; x0: number; y0: number; x1: number; y1: number; reveal: boolean }
  | { type: 'token.add'; mapId: string; charId: string | null; name: string; x: number; y: number }
  | { type: 'token.move'; mapId: string; id: string; x: number; y: number }
  | { type: 'token.set'; mapId: string; id: string; size?: number; hidden?: boolean }
  | { type: 'token.remove'; mapId: string; id: string }
  | { type: 'market.roll' }
  | { type: 'market.share'; shared: boolean }
  | { type: 'market.edit'; itemId: string; name?: string; price?: number | null }
  | { type: 'market.remove'; itemId: string }
  | { type: 'market.clear' }
  | { type: 'encounter.roll'; time: Time; zone: Zone; players: number }
  | { type: 'encounter.clear' }
  | { type: 'char.assign'; id: string; ownerId: string | null }
  | { type: 'char.refreshLuck'; id: string }
  | ({ type: 'roll.skill'; id: string; skill: string } & RollOptions)
  | ({ type: 'roll.stat'; id: string; stat: Stat } & RollOptions)
  | ({ type: 'roll.attack'; id: string; weaponId: string; autofire?: boolean } & RollOptions)
  | { type: 'roll.autofireDamage'; logId: string }
  | { type: 'roll.damage'; id: string; weaponId: string; hidden?: boolean }
  | { type: 'roll.free'; expr: string; hidden?: boolean }
  | { type: 'roll.death'; id: string; hidden?: boolean }
  | { type: 'roll.init'; id: string; hidden?: boolean }
  | { type: 'damage.apply'; logId: string; targetId: string; location: 'head' | 'body'; halfArmor: boolean; ablate: number }
  | { type: 'tracker.next' }
  | { type: 'tracker.remove'; charId: string }
  | { type: 'tracker.clear' };

export type RowList = 'weapons' | 'cyberware' | 'customSkills' | 'critInjuries';
export type RowPatch = Partial<Omit<Weapon, 'id'>> | Partial<Omit<Cyberware, 'id'>> | Partial<Omit<CustomSkill, 'id'>> | Partial<Omit<CritInjury, 'id'>>;

export type Ack = { ok: true; id?: string } | { ok: false; error: string };
