export const STATS = ['INT', 'REF', 'DEX', 'TECH', 'COOL', 'WILL', 'LUCK', 'MOVE', 'BODY', 'EMP'] as const;
export type Stat = (typeof STATS)[number];

export const ROLES = ['Rockerboy', 'Solo', 'Netrunner', 'Tech', 'Medtech', 'Media', 'Exec', 'Lawman', 'Fixer', 'Nomad'];

export interface SkillDef { id: string; name: string; stat: Stat; group: string }

const list = (group: string, spec: string): SkillDef[] =>
  spec.split(',').map((s) => {
    const [name, stat] = s.trim().split(':');
    return { id: name.toLowerCase().replace(/[^a-z]+/g, '-'), name, stat: stat as Stat, group };
  });

/** Names and linked stats only. Look descriptions up in the rulebook. */
export const SKILLS: SkillDef[] = [
  ...list('Awareness', 'Concentration:WILL, Conceal/Reveal Object:INT, Lip Reading:INT, Perception:INT, Tracking:INT'),
  ...list('Body', 'Athletics:DEX, Contortionist:DEX, Dance:DEX, Endurance:WILL, Resist Torture/Drugs:WILL, Stealth:DEX'),
  ...list('Control', 'Drive Land Vehicle:REF, Pilot Air Vehicle:REF, Pilot Sea Vehicle:REF, Riding:REF'),
  ...list('Education', 'Accounting:INT, Animal Handling:INT, Bureaucracy:INT, Business:INT, Composition:INT, Criminology:INT, Cryptography:INT, Deduction:INT, Education:INT, Gamble:INT, Library Search:INT, Tactics:INT, Wilderness Survival:INT'),
  ...list('Fighting', 'Brawling:DEX, Evasion:DEX, Melee Weapon:DEX'),
  ...list('Performance', 'Acting:COOL'),
  ...list('Ranged Weapon', 'Archery:REF, Autofire:REF, Handgun:REF, Heavy Weapons:REF, Shoulder Arms:REF'),
  ...list('Social', 'Bribery:COOL, Conversation:EMP, Human Perception:EMP, Interrogation:COOL, Persuasion:COOL, Personal Grooming:COOL, Streetwise:COOL, Trading:COOL, Wardrobe & Style:COOL'),
  ...list('Technique', 'Air Vehicle Tech:TECH, Basic Tech:TECH, Cybertech:TECH, Demolitions:TECH, Electronics/Security Tech:TECH, First Aid:TECH, Forgery:TECH, Land Vehicle Tech:TECH, Paint/Draw/Sculpt:TECH, Paramedic:TECH, Photography/Film:TECH, Pick Lock:TECH, Pick Pocket:TECH, Sea Vehicle Tech:TECH, Weaponstech:TECH'),
];

export const DISCLAIMER =
  'Night Shift is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by RTG. This content references materials that are the property of R. Talsorian Games and its licensees.';
