import { expect, it } from 'vitest';
import { newCharacter, type Die } from '../shared/rules.ts';
import type { Action, Member } from '../shared/types.ts';
import { act, viewFor, type Room } from '../server/game.ts';

const gm: Member = { id: 'g', name: 'Gia', isGm: true };
const pat: Member = { id: 'p', name: 'Pat', isGm: false };
const oz: Member = { id: 'o', name: 'Oz', isGm: false };
const dice = (...rolls: number[]): Die => () => { const r = rolls.shift(); if (r === undefined) throw new Error('out of dice'); return r; };

function setup() {
  const vex = newCharacter('vex', 'p', 'pc', 'Vex');
  vex.stats.REF = 8;
  vex.skills = { autofire: 6, 'shoulder-arms': 4 };
  vex.weapons = [{ id: 'w', name: 'Rifle', skill: 'shoulder-arms', dice: 5, rof: 1, ammo: 25, mag: 25, notes: '', range: 'assault', autofire: 4 }];
  const room: Room = {
    code: 'X', name: 'T', characters: [vex, newCharacter('npc', 'g', 'npc', 'Ganger')], log: [], tracker: { round: 0, turn: null, entries: [] },
    members: [gm, pat, oz].map((m) => ({ ...m, tokenHash: '' })),
  };
  const go = (me: Member, a: Action, ...rolls: number[]) => act(room, me, a, dice(...rolls));
  return { room, go, char: (id: string) => room.characters.find((c) => c.id === id)! };
}
const fire = { type: 'roll.attack', id: 'vex', weaponId: 'w' } as const;

it('takes the DV from the distance, unless one is typed', () => {
  const { room, go } = setup();
  go(pat, { ...fire, distance: 30 }, 5);
  expect(room.log.at(-1)).toMatchObject({ total: 17, outcome: 'Beats DV 13 at 30 m' });
  go(pat, { ...fire, distance: 30, dv: 20 }, 5);
  expect(room.log.at(-1)!.outcome).toBe('Fails DV 20');
  expect(go(pat, { ...fire, distance: 900 })).toMatchObject({ ok: false, error: '900 m is out of range for Rifle.' });
});

it('runs autofire from the attack to a critical injury', () => {
  const { room, go, char } = setup();
  expect(go(pat, { ...fire, autofire: true })).toMatchObject({ ok: false }); // no DV
  expect(go(pat, { ...fire, autofire: true, distance: 14 }, 6)).toEqual({ ok: true }); // 8 + 6 + 6 = 20 against 17
  expect(room.log.at(-1)).toMatchObject({ outcome: 'Beats DV 17 at 14 m · Damage ×3', autofire: { multiplier: 3 } });
  expect(char('vex').weapons[0].ammo).toBe(15);
  const logId = room.log.at(-1)!.id;
  expect(viewFor(room, pat, new Set()).log[0].autofire).toBeDefined();
  expect(viewFor(room, oz, new Set()).log[0].autofire).toBeUndefined();
  expect(go(oz, { type: 'roll.autofireDamage', logId }).ok).toBe(false);
  go(pat, { type: 'roll.autofireDamage', logId }, 6, 6);
  expect(room.log.at(-1)).toMatchObject({ total: 36, sixes: 2, parts: '2d6 ×3' });
  expect(go(pat, { type: 'roll.autofireDamage', logId }).ok).toBe(false); // only once
  go(gm, { type: 'damage.apply', logId: room.log.at(-1)!.id, targetId: 'npc', location: 'body', halfArmor: false, ablate: 1 }, 2, 2);
  expect(char('npc')).toMatchObject({ hp: 35 - 41, critInjuries: [{ key: 'collapsed-lung' }] });
  expect(room.log.at(-1)).toMatchObject({ hidden: true });
  expect(room.log.at(-1)!.outcome).toContain('Collapsed Lung');
});

it('refuses autofire without the rounds, and a miss does no damage', () => {
  const { room, go, char } = setup();
  go(pat, { ...fire, autofire: true, distance: 14 }, 2);
  expect(room.log.at(-1)!.autofire).toBeUndefined();
  go(pat, { ...fire, autofire: true, distance: 14 }, 2);
  expect(char('vex').weapons[0].ammo).toBe(5);
  expect(go(pat, { ...fire, autofire: true, distance: 14 })).toMatchObject({ ok: false, error: 'Autofire needs 10 rounds. Rifle has 5.' });
});

it('counts injuries in attacks and death saves', () => {
  const { room, go, char } = setup();
  for (const key of ['lost-eye', 'concussion']) go(pat, { type: 'row.add', id: 'vex', list: 'critInjuries', row: { key } });
  go(pat, { ...fire, distance: 30 }, 5); // 17 − 2 − 4
  expect(room.log.at(-1)).toMatchObject({ total: 11, tone: 'bad' });
  go(pat, { type: 'char.update', id: 'vex', patch: { hp: 0 } });
  go(pat, { type: 'roll.death', id: 'vex' }, 4); // 4 + 1 is not under BODY 5
  expect(room.log.at(-1)).toMatchObject({ total: 5, outcome: 'Failed' });
  expect(char('vex').deathPenalty).toBe(0);
});
