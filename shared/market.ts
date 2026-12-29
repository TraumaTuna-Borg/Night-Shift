import type { Die } from './rules.ts';

/**
 * Night Market stock (CPR pg. 337-339): two different categories on 1d6, then
 * 1d10 kinds of item in each, picked on d100. Each row below covers 5 points of
 * the d100. "Name=price"; no price means it depends on what the GM picks.
 */
const table = (name: string, rows: string) => ({
  name,
  rows: rows.split('|').map((r) => { const [item, price] = r.trim().split('='); return { name: item, price: price ? Number(price) : null }; }),
});
export const MARKET = [
  table('Food and Drugs', 'Canned goods=10|Packaged goods=10|Frozen goods=10|Bag of grain=20|Kibble pack=10|Bag of prepak=20|Street drugs, 20eb or less|Poor quality alcohol=10|Alcohol=20|Excellent quality alcohol=100|MRE=10|Live chicken=50|Live fish=50|Fresh fruit=50|Fresh vegetables=50|Root vegetables=20|Live pig=100|Exotic fruit=100|Exotic vegetables=100|Street drugs=50'),
  table('Personal Electronics', 'Agent=100|Programs or hardware, 100eb or less|Audio recorder=100|Bug detector=500|Chemical analyzer=1000|Computer=50|Cyberdeck=500|Disposable cell phone=50|Electric guitar or other instrument=500|Programs or hardware=500|Medscanner=1000|Homing tracer=500|Radio communicator=100|Techscanner=1000|Smart glasses=500|Radar detector=500|Scrambler/descrambler=500|Radio scanner/music player=50|Braindance viewer=1000|Virtuality goggles=100'),
  table('Weapons and Armor', 'Medium pistol=50|Heavy or very heavy pistol=100|SMG=100|Heavy SMG=100|Shotgun=500|Assault rifle=500|Sniper rifle=500|Bow or crossbow=100|Grenade or rocket launcher=500|Ammunition, 500eb or less|One exotic weapon|Light melee weapon=50|Medium melee weapon=50|Heavy melee weapon=100|Very heavy melee weapon=100|Armor, 100eb or less|Armor=500|Heavier armor=1000|Weapon attachments, 100eb or less|Weapon attachments, 500eb or more'),
  table('Cyberware', 'Cybereye=100|Cyberaudio suite=500|Neural link=500|Cyberarm=500|Cyberleg=100|External cyberware=1000|External cyberware, 500eb or less|Internal cyberware=1000|Internal cyberware, 500eb or less|Cybereye option=1000|Cybereye option, 500eb or less|Cyberaudio option=1000|Cyberaudio option, 500eb or less|Neuralware option=1000|Neuralware option, 500eb or less|Cyberlimb option=1000|Cyberlimb option, 500eb or less|Fashionware|Borgware|Any cyberware'),
  table('Clothing and Fashionware', 'Bag Lady Chic clothing|Gang Colors clothing|Generic Chic clothing|Bohemian clothing|Leisurewear|Nomad Leathers|Asia Pop clothing|Urban Flash clothing|Businesswear|High Fashion|Biomonitor=100|Chemskin=100|EMP threading=10|Light tattoo=100|Shift tacts=100|Skinwatch=100|Techhair=100|Generic Chic clothing|Leisurewear|Gang Colors clothing'),
  table('Survival Gear', 'Anti-smog breathing mask=20|Auto level dampening ear protectors=1000|Binoculars=50|Carryall=20|Flashlight=20|Duct tape=20|Inflatable bed and sleep-bag=20|Lock picking set=20|Handcuffs=50|Medtech bag=100|Tent and camping equipment=50|Rope, 60 m=20|Techtool=100|Personal CarePak=20|Radiation suit=1000|Road flare=10|Grapple gun=100|Tech bag=500|Shovel or axe=50|Airhypo=50'),
];

export interface MarketItem { id: string; category: string; name: string; price: number | null }
export interface Market { shared: boolean; items: MarketItem[] }

export function rollMarket(die: Die, newId: () => string): Market {
  const first = die(6);
  let second = die(6);
  while (second === first) second = die(6);
  const items = [first, second].flatMap((n) => {
    const { name: category, rows } = MARKET[n - 1];
    const picked = new Map<string, MarketItem>();
    const kinds = die(10);
    while (picked.size < kinds) {
      const row = rows[Math.ceil(die(100) / 5) - 1];
      // The same item at two prices is two results, but clothing styles repeat in the table.
      const key = `${row.name}=${row.price}`;
      if (!picked.has(key)) picked.set(key, { id: newId(), category, ...row });
    }
    return [...picked.values()];
  });
  return { shared: false, items };
}
