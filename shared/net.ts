import type { Die } from './rules.ts';

export type ProgramClass = 'booster' | 'defender' | 'antiprogram' | 'antipersonnel';
export interface ProgramDef {
  key: string; name: string; kind: ProgramClass; atk: number; rez: number; cost: number;
  /** A reminder, not the rulebook's wording. */
  effect: string;
  /** Damage in d6: to Black ICE for anti-program attackers, to a Netrunner's brain for the rest. */
  dice?: number;
  boosts?: 'cloak' | 'pathfinder' | 'backdoor' | 'speed';
}
/** Programs a Netrunner can load. Black ICE stats stay with the GM: the homebrew policy doesn't allow including them. */
export const PROGRAMS: ProgramDef[] = [
  { key: 'eraser', name: 'Eraser', kind: 'booster', atk: 0, rez: 7, cost: 20, effect: '+2 to Cloak.', boosts: 'cloak' },
  { key: 'see-ya', name: 'See Ya', kind: 'booster', atk: 0, rez: 7, cost: 20, effect: '+2 to Pathfinder.', boosts: 'pathfinder' },
  { key: 'speedy-gonzalvez', name: 'Speedy Gonzalvez', kind: 'booster', atk: 0, rez: 7, cost: 100, effect: '+2 to Speed.', boosts: 'speed' },
  { key: 'worm', name: 'Worm', kind: 'booster', atk: 0, rez: 7, cost: 50, effect: '+2 to Backdoor.', boosts: 'backdoor' },
  { key: 'armor', name: 'Armor', kind: 'defender', atk: 0, rez: 7, cost: 50, effect: 'Brain damage is 4 lower.' },
  { key: 'flak', name: 'Flak', kind: 'defender', atk: 0, rez: 7, cost: 50, effect: "Attack programs that aren't Black ICE get ATK 0 against you." },
  { key: 'shield', name: 'Shield', kind: 'defender', atk: 0, rez: 7, cost: 20, effect: "Stops the first brain damage from a program that isn't Black ICE." },
  { key: 'banhammer', name: 'Banhammer', kind: 'antiprogram', atk: 1, rez: 0, cost: 50, effect: '2d6 REZ to Black ICE, 3d6 to other programs.', dice: 2 },
  { key: 'sword', name: 'Sword', kind: 'antiprogram', atk: 1, rez: 0, cost: 50, effect: '3d6 REZ to Black ICE, 2d6 to other programs.', dice: 3 },
  { key: 'deckkrash', name: 'DeckKRASH', kind: 'antipersonnel', atk: 0, rez: 0, cost: 100, effect: 'Target is jacked out unsafely.' },
  { key: 'hellbolt', name: 'Hellbolt', kind: 'antipersonnel', atk: 2, rez: 0, cost: 100, effect: '2d6 to the brain. Uninsulated gear catches fire.', dice: 2 },
  { key: 'nervescrub', name: 'Nervescrub', kind: 'antipersonnel', atk: 0, rez: 0, cost: 100, effect: 'INT, REF and DEX drop by 1d6 for an hour, to a minimum of 1.' },
  { key: 'poison-flatline', name: 'Poison Flatline', kind: 'antipersonnel', atk: 0, rez: 0, cost: 100, effect: "Destroys a random program on their deck that isn't Black ICE." },
  { key: 'superglue', name: 'Superglue', kind: 'antipersonnel', atk: 2, rez: 0, cost: 100, effect: "For 1d6 rounds they can't go deeper or jack out safely. Once per run." },
  { key: 'vrizzbolt', name: 'Vrizzbolt', kind: 'antipersonnel', atk: 1, rez: 0, cost: 50, effect: '1d6 to the brain, and one NET Action fewer next turn, to a minimum of 2.', dice: 1 },
];
export const KIND_NAMES: Record<ProgramClass, string> = { booster: 'Booster', defender: 'Defender', antiprogram: 'Attacks programs', antipersonnel: 'Attacks Netrunners' };
export const stays = (d: ProgramDef) => d.kind === 'booster' || d.kind === 'defender';

export type ProgramState = 'off' | 'on' | 'derezzed' | 'destroyed';
export const PROGRAM_STATES: ProgramState[] = ['off', 'on', 'derezzed', 'destroyed'];
export interface Program { id: string; key: string; state: ProgramState; rez: number }

export const netActions = (rank: number) => (rank >= 10 ? 5 : rank >= 7 ? 4 : rank >= 4 ? 3 : 2);

export const FLOOR_KINDS = ['password', 'file', 'control', 'ice', 'empty'] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number];
export const FLOOR_NAMES: Record<FloorKind, string> = { password: 'Password', file: 'File', control: 'Control node', ice: 'Black ICE', empty: 'Empty floor' };

export interface IceStats { name: string; per: number; spd: number; atk: number; def: number; rezMax: number; target: 'netrunner' | 'program'; dice: number; effect: string }
export interface Ice extends IceStats {
  id: string; rez: number;
  state: 'waiting' | 'chasing' | 'derezzed';
  /** Met during this run, so it counts against an unsafe jack out. */
  met: boolean;
  /** Where it was left by a Slide. Null means the floor it belongs to. */
  leftAt: string | null;
}
export interface Floor {
  id: string; kind: FloorKind; dv: number;
  /** What players read once they get past the DV. */
  contents: string;
  seen: boolean;
  /** Password broken, file identified or node held. */
  open: boolean;
  ice: Ice[];
}
export interface NetRun { charId: string; at: string; actions: number; slid: boolean; activated: string[]; used: string[]; cloak: number | null }
export interface NetArch { id: string; name: string; shown: boolean; floors: Floor[]; run: NetRun | null }

/** For players, floors they haven't seen are left out, and DVs, contents and stats are blank until earned. */
export interface IceView extends Ice { floorId: string }
export interface NetView extends Omit<NetArch, 'floors'> { floors: (Omit<Floor, 'ice'> & { number: number })[]; ice: IceView[]; bottom: boolean; runner: string; mine: boolean; max: number }

/** Random architectures: the first two floors use the lobby table on 1d6, the rest the difficulty's table on 3d6. */
const LOBBY = ['File 6', 'Password 6', 'Password 8', 'Skunk', 'Wisp', 'Killer'];
export const DIFFICULTIES = ['basic', 'standard', 'uncommon', 'advanced'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
const mid = (dv: number) => [`Password ${dv}`, `File ${dv}`, `Control ${dv}`, `Password ${dv}`];
export const DEEP: Record<Difficulty, string[]> = {
  basic: ['Hellhound', 'Sabertooth', 'Raven,Raven', 'Hellhound', 'Wisp', 'Raven', ...mid(6), 'Skunk', 'Asp', 'Scorpion', 'Killer,Skunk', 'Wisp,Wisp,Wisp', 'Liche'],
  standard: ['Hellhound,Hellhound', 'Hellhound,Killer', 'Skunk,Skunk', 'Sabertooth', 'Scorpion', 'Hellhound', ...mid(8), 'Asp', 'Killer', 'Liche', 'Asp', 'Raven,Raven,Raven', 'Liche,Raven'],
  uncommon: ['Kraken', 'Hellhound,Scorpion', 'Hellhound,Killer', 'Raven,Raven', 'Sabertooth', 'Hellhound', ...mid(10), 'Killer', 'Liche', 'Dragon', 'Asp,Raven', 'Dragon,Wisp', 'Giant'],
  advanced: ['Hellhound,Hellhound,Hellhound', 'Asp,Asp', 'Hellhound,Liche', 'Wisp,Wisp,Wisp', 'Hellhound,Sabertooth', 'Kraken', ...mid(12), 'Giant', 'Dragon', 'Killer,Scorpion', 'Kraken', 'Raven,Wisp,Hellhound', 'Dragon,Dragon'],
};

/** Floors as kind, DV and the names of any Black ICE. The GM's saved stats are filled in later. */
export function rollFloors(difficulty: Difficulty, die: Die): { kind: FloorKind; dv: number; ice: string[] }[] {
  const three = () => die(6) + die(6) + die(6);
  const count = three();
  const used = new Set<string>();
  return Array.from({ length: count }, (_, i) => {
    let row = '';
    // Skip repeats while the table still has something new. Tall architectures may run out.
    for (let tries = 0; tries < 30; tries++) {
      row = i < 2 ? LOBBY[die(6) - 1] : DEEP[difficulty][three() - 3];
      if (!used.has(row)) break;
    }
    used.add(row);
    const [word, dv] = row.split(' ');
    if (dv) return { kind: word.toLowerCase() as FloorKind, dv: Number(dv), ice: [] };
    return { kind: 'ice' as const, dv: 0, ice: row.split(',') };
  });
}
