import type { Die } from './rules.ts';

export const TIMES = ['day', 'evening', 'midnight'] as const;
export type Time = (typeof TIMES)[number];
export const TIME_NAMES: Record<Time, string> = { day: 'Daytime', evening: 'Evening', midnight: 'After midnight' };
export const ZONES = ['corporate', 'moderate', 'combat'] as const;
export type Zone = (typeof ZONES)[number];
export const ZONE_NAMES: Record<Zone, string> = { corporate: 'Corporate zone', moderate: 'Moderate zone', combat: 'Combat zone' };

export interface Encounter { id: string; time: Time; zone: Zone; players: number; roll: number; name: string; text: string; outcome: string; stats: string }

/**
 * Results of the encounter tables (CPR pg. 417), reduced to short summaries in
 * our own words. `stats` names the rulebook's stat block to use; the numbers
 * aren't here, because the homebrew policy doesn't allow them.
 * {N} is the number of players; {half} is half, rounded up; {N+2} and so on add.
 */
interface Row { to: number; name: string; text: string; stats: string; outcomes?: [number, string][] }
const row = (to: number, name: string, text: string, stats: string, outcomes?: [number, string][]): Row => ({ to, name, text, stats, outcomes });

const PI: [number, string][] = [[3, 'Ahead of you, squeezing an informant for a location.'], [7, 'Tailing somebody just ahead of you.'], [10, 'Stops you to ask if you have seen their target.']];
const SUITS: [number, string][] = [[4, 'Gangers, {N} of them, are following and about to rob them.'], [8, 'They take you for boosters and shoot if provoked.'], [10, 'They think you are trouble and call Corporate security.']];
const TRAUMA: [number, string][] = [[5, 'They decide you are bystanders and ignore you.'], [10, 'They decide you were in on it. Two security officers open fire.']];
const CRIME: [number, string][] = [[4, 'They have not noticed you.'], [8, 'They notice you, and one warns you off.'], [10, 'They want no witnesses, and attack.']];
const trauma = (to: number) => row(to, 'Trauma Team', 'An AV-4 lands at the scene of a fresh firefight. Medics start work on half a dozen wounded gangers.', 'Trauma Team, CPR pg. 224', TRAUMA);
const scavvers = (to: number) => row(to, 'Scavvers', '{N} ragged scavengers pick through burned-out ruins with makeshift knives and bad pistols.', 'Boosters', [[6, 'They beg for anything you can spare.'], [8, 'They ignore you.'], [10, 'They try to rob you. Up to 1d6 friends may be close by.']]);

const TABLES: Record<Time, Row[]> = {
  day: [
    row(5, 'Local law', '{half} patrol officers with rifles and batons. Visible weapons or armor get you stopped for ID, and arguing brings 3 more.', 'Security Operatives'),
    row(11, 'Corporate guards', '{N} junior guards with SMGs want to know why you are on their block.', 'Security Operatives'),
    row(13, 'Techs', '{half} Techs in protective vests, shotguns within reach.', 'Bodyguards', [[2, 'Loading a crate of tools into an AV-4.'], [5, 'Repairing a City system right in your way.'], [10, 'Walking to work, straight toward you.']]),
    row(17, 'Private investigator', 'One armored PI with a very heavy pistol, working a case.', 'Security Officer', PI),
    row(20, 'Corporates', '{N} suits from a local firm, armed with small pistols, hunting for a taxi.', 'Boosters', SUITS),
    row(27, 'Locals in trouble', 'Two young people from the neighborhood.', 'Boosters', [[5, 'Being robbed by {N} Red Chrome Legion gangers.'], [10, 'Being beaten by {N} Inquisitors over their cybereyes.']]),
    row(32, 'Reclaimers', 'A reclaimer chief and {N-2} crew are wiring an abandoned building into the power grid.', 'Road Gangers and Reclaimer Chief', [[5, 'They ignore you.'], [8, 'The chief brings a friend over to check you out.'], [10, 'They blow a transformer. The block goes dark and people panic.']]),
    row(37, 'Medias', 'A camera operator and an interviewer are staking out a building.', 'Boosters', [[5, 'Their subject spots them, and you are in the middle of the fight.'], [10, 'They stay hidden and keep watching.']]),
    row(41, 'Private investigator', 'One armored PI with a very heavy pistol and little patience.', 'Security Officer', [[3, 'Beating an informant on the corner, right in your way.'], [7, "Breaking into someone's car."], [10, 'Stops you and demands to know where their target is.']]),
    trauma(46), scavvers(57),
    row(63, 'Nomads', '{N} tipsy Nomads with crossbows, knives and pistols are set on starting a fight.', 'Road Gangers'),
    row(70, 'Boostergang', '{N} Piranhas with rippers and very heavy pistols. They rough up anyone who looks rich and easy.', 'Boosters'),
    row(76, 'Street punks', '{N} Smash addicts with knives and clubs rush anyone not in Corporate or gang colors.', 'Boosters'),
    row(82, 'Culties', '{N} armed Reckoners corner you to preach the End Times, and turn violent if brushed off.', 'Boosters'),
    row(88, 'Nomad truck', '{half2} Steel Vaqueros have a dead truck. One works on the engine while the rest stare down {N} gangers.', 'Road Gangers and Boosters', [[6, 'They would accept help.'], [10, "They won't take help from strangers."]]),
    row(94, 'Boostergang', '{N} Iron Sights with SMGs, rippers and speedware are after money and a fight.', 'Boosters'),
    row(100, 'Major criminals', 'A veteran and {N-2} other Vilshenko syndicate Solos are unloading contraband from a truck.', 'Security Operatives and Security Officer', CRIME),
  ],
  evening: [
    row(5, 'City police', '{half} officers with assault rifles. Visible weapons or armor get you stopped for papers, and arguing brings 3 more.', 'Security Officers'),
    row(11, 'Corporate guards', '{N} heavily armored guards with heavy SMGs move along anyone who is not Corporate.', 'Security Operatives'),
    row(13, 'Corporate Techs', '{half} Techs with {half} well-armed bodyguards.', 'Bodyguards', [[2, 'Loading parts into an AV-4.'], [5, 'Working on a City system in your way.'], [10, 'Fixing an expensive car at the roadside.']]),
    row(17, 'Private investigator', 'One PI in light armor, with a very heavy pistol and a machete.', 'Reclaimer Chief', PI),
    row(20, 'Corporates', '{N} suits from a big firm, carrying cheap one-shot guns, heading for the train.', 'Boosters', SUITS),
    row(25, 'Rockerboys', '{half-1} Rockers on their way to a gig, with {half} Solo bodyguards and their Fixer manager.', 'Boosters and Bodyguards', [[4, 'They invite you along.'], [8, 'They send the Solos to deal with whoever is following them. You.'], [10, 'They ignore you.']]),
    row(30, 'Medias', 'A camera operator and an interviewer are staking out a building.', 'Boosters', [[5, 'Their subject spots them, and you are in the middle of the fight.'], [10, 'They stay hidden and keep watching.']]),
    row(33, 'Philharmonic Vampires', 'Three of the prankster gang are at it again. Undoing a hack takes Electronics/Security Tech, DV 14.', 'Boosters', [[2, 'Setting up a prank with odd household items, but {N} angry gangers have found them.'], [4, 'Making the streetlights flash to a pop song.'], [6, 'Data Terms warn of a missile strike, and people are panicking.'], [8, 'Raining cash from a stolen police cruiser. It is all fake.'], [10, 'Running fake news on the video boards.']]),
    row(40, 'Kid from the Beavervilles', 'One suburban teen, sneaking around the city alone.', 'Boosters or Bodyguard', [[4, 'Being robbed by {N} Piranhas.'], [8, 'Being beaten by {N} Inquisitors over their fashionware.'], [10, "Cornered by a Fixer they can't pay."]]),
    row(46, 'Netrunners', 'Two armed Netrunners are breaking into the NET Architecture of a small Corporate office.', 'Netrunner and Security Operatives', [[5, '{N} security guards spot them, and a fight breaks out.'], [10, 'They take you for security and turn 2 turrets on you.']]),
    row(52, 'Nomads', '{N} tipsy Roadrunners with assault rifles and knives are set on starting a fight.', 'Road Gangers'),
    row(58, 'Street punks', '{N} Smash addicts with knives and clubs rush anyone not in Corporate or gang colors.', 'Boosters'),
    trauma(63),
    row(69, 'Chromers', '{N} hardcore Chromatic Rock fans with chrome arms and wolvers.', 'Boosters', [[5, 'High on Smash and picking a fight.'], [7, 'They pass by with a few rude remarks.'], [10, 'They like you, and invite you to the concert.']]),
    row(72, 'Solo team', '{half} quiet Solos with swords and pistols, clearly hunting somebody.', 'Security Officers', [[5, 'They avoid you and move on.'], [10, 'They want no witnesses, and attack.']]),
    row(77, 'Boostergang', '{N} Iron Sights with heavy SMGs and cyberweapons are after money and a fight.', 'Bodyguards'),
    row(83, 'Solo team', '{half} Solos with smartgun-linked assault rifles, on a job. Rival Corporate colors catch their eye.', 'Security Officers', [[5, 'They avoid you and move on.'], [10, 'They want no witnesses, and attack.']]),
    row(90, 'Boostergang', '{N+2} low-level Piranhas with medium pistols, knives and fast reflexes, looking for easy money.', 'Boosters'),
    row(93, 'Major criminals', 'The Scagattalia Family is unloading drugs from a truck, guarded by {half} Solos and 2 officers.', 'Security Operatives and Security Officers', CRIME),
    row(100, 'Firefight', 'Maelstrom against the Red Chrome Legion: {N} fighters and a leader on each side, and you just walked into it.', 'Boosters, with Security Officers as leaders'),
  ],
  midnight: [
    row(10, 'City police', '{half} officers with smart assault rifles, looking for any excuse to arrest you. Visible weapons are enough.', 'Security Officers'),
    row(22, 'Corporate guards', "{N} guards with smart heavy SMGs, sure you can't have a good reason to be here this late.", 'Security Officers'),
    row(24, 'Private investigator', 'One PI in light armor, with a very heavy pistol and a machete.', 'Reclaimer Chief', PI),
    row(25, 'Medias', 'A camera operator and an interviewer are staking out a building.', 'Boosters', [[5, 'Their subject spots them, and you are in the middle of the fight.'], [10, 'They decide you are the story, and follow you.']]),
    row(29, 'Chromers', '{N+2} hardcore Chromatic Rock fans with chrome arms and wolvers.', 'Boosters', [[5, 'Back from a concert, high on Smash and picking a fight.'], [7, 'They stagger past with a few rude remarks.'], [10, 'They like you, and invite you to the after party.']]),
    row(39, 'Edgerunner team', 'A Netrunner, a Solo and a Nomad sit in an old car, about to hit a small Corporate office with 6 guards.', 'Netrunner, Security Officer, Reclaimer Chief, Security Operatives', [[5, 'Security spots them, and you are in the middle of the fight.'], [10, 'They spot you and offer you a cut.']]),
    trauma(42),
    row(45, 'Ranger', 'An out-of-town Lawman and their deputy have tracked a gang of 6 scavengers here. There is a bounty.', 'Outrider, Road Ganger, Boosters', [[5, 'The shooting has started and blocks your way. The Lawman calls for help.'], [10, 'The hideout is surrounded. Go in with them for a share.']]),
    row(58, 'Nomads', '{N+2} Wildman Pack Nomads with rifles are beating a Corporate couple. They ignore anyone who keeps clear of them and their bikes.', 'Road Gangers and Boosters'),
    row(63, 'Culties', '{N} Inquisitors corner you to purge your chrome. Two more hang back with acid pistols.', 'Boosters'),
    row(73, 'Street punks', "{N+2} Black Lace addicts with knives and clubs rush you, whatever your colors. Being Seriously Wounded doesn't slow them.", 'Boosters'),
    row(74, 'Major criminals', 'The Scagattalia Family is unloading drugs from a truck, guarded by {N} well-chromed Solos.', 'Security Officers', CRIME),
    row(79, 'Turf war', '{gangsA}, with {N4} fighters each, and you just walked into it.', 'Boosters'),
    row(87, 'Arsonists', 'An anarchist with a flamethrower leads {N-3} boosters burning down the block. They kill whoever gets in the way.', 'Pyro and Boosters'),
    row(92, 'Turf war', '{gangsB}, with {N4} fighters each, and you just walked into it.', 'Boosters'),
    row(99, 'Major criminals', 'The Scagattalia Family is unloading drugs from a truck, guarded by 6 well-chromed Solos.', 'Security Officers', CRIME),
    row(100, 'Cyberpsycho', 'A cyberpsycho with four cyberlimbs is tearing into a pedestrian and has just noticed you. Psycho Squad is {psycho} rounds away.', 'Cyberpsycho'),
  ],
};

const GANGS = {
  A: ['Tyger Claws', '6th Street', 'Piranhas', 'Iron Sights', 'NCPD patrol officers'],
  B: ['Bozos', 'Maelstrom', 'Primetime Players', 'Voodoo Boys', 'Red Chrome Legion'],
};

export const encounterTables = TABLES;

/** Corporate zones only use the calmer results (1-49), combat zones the dangerous ones (50-100). */
export function rollEncounter(time: Time, zone: Zone, players: number, die: Die, id: string): Encounter {
  const roll = zone === 'corporate' ? die(49) : zone === 'combat' ? 49 + die(51) : die(100);
  const hit = TABLES[time].find((r) => roll <= r.to)!;
  const half = Math.ceil(players / 2);
  const gangs = (list: string[]) => {
    const a = die(5);
    let b = die(5);
    while (b === a) b = die(5);
    return `${list[a - 1]} against ${list[b - 1]}`;
  };
  const fill = (text: string) => text.replace(/\{([^}]+)\}/g, (_, k: string) => {
    if (k === 'gangsA') return gangs(GANGS.A);
    if (k === 'gangsB') return gangs(GANGS.B);
    if (k === 'psycho') return String(die(6) + 1);
    if (k === 'half') return String(half);
    if (k === 'half2') return String(Math.max(2, half));
    if (k === 'half-1') return String(Math.max(1, half - 1));
    if (k === 'N4') return String(Math.max(4, players));
    if (k === 'N-3') return String(Math.max(2, players - 3));
    return String(Math.max(1, players + Number(k.slice(1) || 0)));
  });
  const text = fill(hit.text);
  let outcome = '';
  if (hit.outcomes) { const d = die(10); outcome = fill(hit.outcomes.find(([to]) => d <= to)![1]); }
  return { id, time, zone, players, roll, name: hit.name, text, outcome, stats: hit.stats };
}
