/** Range bands in metres, and the DV to beat in each. A missing DV means out of range. (CPR pg. 173) */
export const BANDS = [6, 12, 25, 50, 100, 200, 400, 800];
export const bandLabel = (i: number) => `${i ? BANDS[i - 1] + 1 : 0}–${BANDS[i]}`;

export interface RangeRow { id: string; name: string; dv: number[]; autofire?: number[] }
export const RANGES: RangeRow[] = [
  { id: 'pistol', name: 'Pistol', dv: [13, 15, 20, 25, 30, 30] },
  { id: 'smg', name: 'SMG', dv: [15, 13, 15, 20, 25, 25, 30], autofire: [20, 17, 20, 25, 30] },
  { id: 'shotgun', name: 'Shotgun (slug)', dv: [13, 15, 20, 25, 30, 35] },
  { id: 'assault', name: 'Assault rifle', dv: [17, 16, 15, 13, 15, 20, 25, 30], autofire: [22, 20, 17, 20, 25] },
  { id: 'sniper', name: 'Sniper rifle', dv: [30, 25, 25, 20, 15, 16, 17, 20] },
  { id: 'bow', name: 'Bow or crossbow', dv: [15, 13, 15, 17, 20, 22] },
  { id: 'grenade', name: 'Grenade launcher', dv: [16, 15, 15, 17, 20, 22, 25] },
  { id: 'rocket', name: 'Rocket launcher', dv: [17, 16, 15, 15, 20, 20, 25, 30] },
  { id: 'thrown', name: 'Thrown', dv: [16, 15, 15] },
];

/** The DV at a distance, or null when it's out of range or has no row. */
export function rangeDv(rangeId: string, metres: number, autofire: boolean): number | null {
  const row = RANGES.find((r) => r.id === rangeId);
  const band = BANDS.findIndex((max) => metres <= max);
  return (autofire ? row?.autofire : row?.dv)?.[band] ?? null;
}

export const AUTOFIRE_ROUNDS = 10;
/** Autofire damage is 2d6 times how far the attack beat the DV, up to the weapon's limit. */
export const autofireMultiplier = (total: number, dv: number, max: number) => Math.min(max, Math.max(0, total - dv));

export interface Injury {
  key: string;
  name: string;
  location: 'head' | 'body';
  /** Result on 2d6. */
  roll: number;
  /** A reminder, not the rulebook's wording. */
  effect: string;
  quickFix: string | null;
  treatment: string;
  /** Effects the app applies by itself. */
  death?: 1;
  all?: number;
  move?: number;
  ranged?: number;
  melee?: number;
}

const EASY = 'First Aid or Paramedic 13';
const FIXED = 'The quick fix heals it';
export const INJURIES: Injury[] = [
  { key: 'dismembered-arm', name: 'Dismembered Arm', location: 'body', roll: 2, effect: 'Arm gone, along with whatever it held.', quickFix: null, treatment: 'Surgery 17', death: 1 },
  { key: 'dismembered-hand', name: 'Dismembered Hand', location: 'body', roll: 3, effect: 'Hand gone, along with whatever it held.', quickFix: null, treatment: 'Surgery 17', death: 1 },
  { key: 'collapsed-lung', name: 'Collapsed Lung', location: 'body', roll: 4, effect: '−2 MOVE.', quickFix: 'Paramedic 15', treatment: 'Surgery 15', death: 1, move: -2 },
  { key: 'broken-ribs', name: 'Broken Ribs', location: 'body', roll: 5, effect: 'Going over 4 m on foot in a turn costs 5 HP when it ends.', quickFix: 'Paramedic 13', treatment: 'Paramedic 15 or Surgery 13' },
  { key: 'broken-arm', name: 'Broken Arm', location: 'body', roll: 6, effect: "Arm can't be used and drops what it held.", quickFix: 'Paramedic 13', treatment: 'Paramedic 15 or Surgery 13' },
  { key: 'foreign-object', name: 'Foreign Object', location: 'body', roll: 7, effect: 'Going over 4 m on foot in a turn costs 5 HP when it ends.', quickFix: EASY, treatment: FIXED },
  { key: 'broken-leg', name: 'Broken Leg', location: 'body', roll: 8, effect: '−4 MOVE.', quickFix: 'Paramedic 13', treatment: 'Paramedic 15 or Surgery 13', move: -4 },
  { key: 'torn-muscle', name: 'Torn Muscle', location: 'body', roll: 9, effect: '−2 to melee attacks.', quickFix: EASY, treatment: FIXED, melee: -2 },
  { key: 'spinal-injury', name: 'Spinal Injury', location: 'body', roll: 10, effect: 'Next turn: can move, but no action.', quickFix: 'Paramedic 15', treatment: 'Surgery 15', death: 1 },
  { key: 'crushed-fingers', name: 'Crushed Fingers', location: 'body', roll: 11, effect: '−4 to anything using that hand.', quickFix: 'Paramedic 13', treatment: 'Surgery 15' },
  { key: 'dismembered-leg', name: 'Dismembered Leg', location: 'body', roll: 12, effect: "Leg gone. −6 MOVE and can't dodge.", quickFix: null, treatment: 'Surgery 17', death: 1, move: -6 },
  { key: 'lost-eye', name: 'Lost Eye', location: 'head', roll: 2, effect: '−4 to ranged attacks and to Perception by sight.', quickFix: null, treatment: 'Surgery 17', death: 1, ranged: -4 },
  { key: 'brain-injury', name: 'Brain Injury', location: 'head', roll: 3, effect: '−2 to all actions.', quickFix: null, treatment: 'Surgery 17', death: 1, all: -2 },
  { key: 'damaged-eye', name: 'Damaged Eye', location: 'head', roll: 4, effect: '−2 to ranged attacks and to Perception by sight.', quickFix: 'Paramedic 15', treatment: 'Surgery 13', ranged: -2 },
  { key: 'concussion', name: 'Concussion', location: 'head', roll: 5, effect: '−2 to all actions.', quickFix: EASY, treatment: FIXED, all: -2 },
  { key: 'broken-jaw', name: 'Broken Jaw', location: 'head', roll: 6, effect: '−4 to anything involving speech.', quickFix: 'Paramedic 13', treatment: 'Paramedic or Surgery 13' },
  { key: 'foreign-object-head', name: 'Foreign Object (head)', location: 'head', roll: 7, effect: 'Going over 4 m on foot in a turn costs 5 HP when it ends.', quickFix: EASY, treatment: FIXED },
  { key: 'whiplash', name: 'Whiplash', location: 'head', roll: 8, effect: 'Only makes death saves harder.', quickFix: 'Paramedic 13', treatment: 'Paramedic or Surgery 13', death: 1 },
  { key: 'cracked-skull', name: 'Cracked Skull', location: 'head', roll: 9, effect: 'Headshots that get through armor do triple damage, not double.', quickFix: 'Paramedic 15', treatment: 'Paramedic or Surgery 15', death: 1 },
  { key: 'damaged-ear', name: 'Damaged Ear', location: 'head', roll: 10, effect: 'Going over 4 m in a turn means no moving next turn. −2 to Perception by hearing.', quickFix: 'Paramedic 13', treatment: 'Surgery 13' },
  { key: 'crushed-windpipe', name: 'Crushed Windpipe', location: 'head', roll: 11, effect: "Can't speak.", quickFix: null, treatment: 'Surgery 15', death: 1 },
  { key: 'lost-ear', name: 'Lost Ear', location: 'head', roll: 12, effect: 'Going over 4 m in a turn means no moving next turn. −4 to Perception by hearing.', quickFix: null, treatment: 'Surgery 17', death: 1 },
];
export const injuryPage = (i: Injury) => (i.location === 'body' ? 187 : 188);
