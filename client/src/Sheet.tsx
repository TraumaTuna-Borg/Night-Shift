import { useState } from 'react';
import { BANDS, INJURIES, RANGES, bandLabel, injuryPage } from '../../shared/combat.ts';
import { KIND_NAMES, PROGRAMS } from '../../shared/net.ts';
import { ROLES, SKILLS, STATS, type Stat } from '../../shared/data.ts';
import { deathSavePenalty, effectiveStat, injuryPenalty, maxHp, woundPenalty, woundState } from '../../shared/rules.ts';
import type { Ack, Action, Armor, Character, CustomSkill, Cyberware, RollOptions, RoomView, RowList, RowPatch, Weapon } from '../../shared/types.ts';
import { NumField, TextField } from './fields.tsx';
import type { Send } from './Room.tsx';

type Roll = (make: (o: RollOptions) => Action) => void;

export function Sheet({ c, view, send, roll, hidden }: { c: Character; view: RoomView; send: Send; roll: Roll; hidden: boolean }) {
  const save = (patch: Partial<Character>) => send({ type: 'char.update', id: c.id, patch });
  const rows: Rows = {
    add: (list, row) => { void send({ type: 'row.add', id: c.id, list, row }); },
    set: (list, rowId, row) => send({ type: 'row.set', id: c.id, list, rowId, row }),
    remove: (list, rowId) => { void send({ type: 'row.remove', id: c.id, list, rowId }); },
  };
  const id = c.id;
  const max = maxHp(c.stats);
  const penalty = woundPenalty(c);
  const [copies, setCopies] = useState(1);

  return (
    <div className="sheet-inner">
      <section className="identity">
        <div className="grow"><TextField label="Name" value={c.name} max={60} onSave={(name) => save({ name })} /></div>
        <label>Role
          <select value={c.role} onChange={(e) => save({ role: e.target.value })}>
            <option value="">None</option>{ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <NumField label="Rank" value={c.roleRank} max={10} onSave={(roleRank) => save({ roleRank })} />
        {c.kind === 'npc' && (
          <div className="pool"><NumField label="Copies" min={1} max={10} value={copies} onSave={setCopies} />
            <button title="Copies start healed, reloaded and with full armor" onClick={() => send({ type: 'char.duplicate', id, count: copies })}>Duplicate</button></div>
        )}
        {view.me.isGm && c.kind === 'pc' && (
          <label>Player
            <select value={c.ownerId ?? ''} onChange={(e) => send({ type: 'char.assign', id, ownerId: e.target.value || null })}>
              <option value="">Nobody</option>{view.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        )}
      </section>

      <section className="vitals">
        <div className={`health ${penalty ? 'hurt' : ''}`}>
          <div className="head"><h2>Hit points</h2><span>{woundState(c)}{penalty ? `, −${penalty} to checks` : ''}</span></div>
          <div className="counter">
            <button aria-label="Lose 1 HP" onClick={() => send({ type: 'char.adjustHp', id, delta: -1 })}>−</button>
            <NumField label="Current HP" hideLabel min={-200} max={max} value={c.hp} onSave={(hp) => save({ hp })} />
            <span className="of">of {max}</span>
            <button aria-label="Gain 1 HP" onClick={() => send({ type: 'char.adjustHp', id, delta: 1 })}>+</button>
          </div>
          <div className="meter"><i style={{ width: `${Math.max(0, Math.min(100, (c.hp / max) * 100))}%` }} /></div>
          {c.hp < 1 && <button className="danger" onClick={() => send({ type: 'roll.death', id, hidden })}>Roll death save</button>}
        </div>
        <ArmorBox label="Head armor" a={c.head} onSave={(head) => save({ head })} />
        <ArmorBox label="Body armor" a={c.body} onSave={(body) => save({ body })} />
        <div className="pools">
          <div className="pool"><NumField label={`LUCK of ${c.stats.LUCK}`} value={c.luck} max={c.stats.LUCK} onSave={(luck) => save({ luck })} />
            <button onClick={() => send({ type: 'char.refreshLuck', id })}>Refill</button></div>
          <div className="pool"><NumField label="Humanity" min={-200} value={c.humanity} max={c.humanityMax} onSave={(humanity) => save({ humanity })} />
            <NumField label="Max" value={c.humanityMax} max={200} onSave={(humanityMax) => save({ humanityMax })} /></div>
          <div className="pool"><NumField label="Armor penalty" value={c.armorPenalty} max={10} onSave={(armorPenalty) => save({ armorPenalty })} />
            <NumField label="Death save penalty" value={c.deathPenalty} max={20} onSave={(deathPenalty) => save({ deathPenalty })} /></div>
        </div>
      </section>

      <section>
        <h2>Stats</h2>
        <div className="stats">
          {STATS.map((s) => {
            const now = effectiveStat(c, s);
            return (
              <div className="stat" key={s}>
                <button onClick={() => roll((o) => ({ type: 'roll.stat', id, stat: s, ...o }))} aria-label={`Roll ${s}`}>{s}</button>
                <NumField label={s} hideLabel value={c.stats[s]} max={20} onSave={(v) => save({ stats: { [s]: v } as Character['stats'] })} />
                <small>{now !== c.stats[s] ? `now ${now}` : ''}</small>
              </div>
            );
          })}
        </div>
      </section>

      <Injuries c={c} rows={rows} />
      <Weapons c={c} rows={rows} roll={roll} send={send} hidden={hidden} />
      <Skills c={c} save={save} rows={rows} roll={roll} />
      {(c.role === 'Netrunner' || c.programs.length > 0) && <Deck c={c} save={save} rows={rows} />}
      <Chrome c={c} rows={rows} />

      <section className="notes">
        <TextField label="Other injuries and conditions" multiline max={2000} value={c.injuries} onSave={(injuries) => save({ injuries })} />
        <TextField label="Gear" multiline max={10000} value={c.gear} onSave={(gear) => save({ gear })} />
        <TextField label="Notes" multiline max={10000} value={c.notes} onSave={(notes) => save({ notes })} />
        <div className="stack">
          <NumField label="Eurobucks" min={-1e9} max={1e9} value={c.money} onSave={(money) => save({ money })} />
          <NumField label="Improvement points" max={1e6} value={c.ip} onSave={(ip) => save({ ip })} />
        </div>
      </section>
      <button className="danger" onClick={() => { if (confirm(`Delete ${c.name}? This can't be undone.`)) void send({ type: 'char.delete', id }); }}>Delete {c.name}</button>
    </div>
  );
}

type Save = (p: Partial<Character>) => Promise<Ack>;
/** One-row edits, so two quick changes can't overwrite each other. */
interface Rows {
  add: (list: RowList, row: RowPatch) => void;
  set: (list: RowList, rowId: string, row: RowPatch) => Promise<Ack>;
  remove: (list: RowList, rowId: string) => void;
}

function ArmorBox({ label, a, onSave }: { label: string; a: Armor; onSave: (a: Armor) => Promise<Ack> }) {
  const patch = (p: Partial<Armor>) => onSave(p as Armor); // the server merges missing fields
  return (
    <div className="armor">
      <TextField label={label} value={a.name} onSave={(name) => patch({ name })} />
      <div className="pool"><NumField label="SP" value={a.sp} max={a.maxSp} onSave={(sp) => patch({ sp })} />
        <NumField label="Full SP" value={a.maxSp} max={99} onSave={(maxSp) => patch({ maxSp })} /></div>
    </div>
  );
}

function Weapons({ c, rows, roll, send, hidden }: { c: Character; rows: Rows; roll: Roll; send: Send; hidden: boolean }) {
  const set = (id: string, p: Partial<Weapon>) => rows.set('weapons', id, p);
  const options = [...SKILLS.filter((s) => s.group === 'Ranged Weapon' || s.group === 'Fighting'), ...c.customSkills, ...SKILLS.filter((s) => s.id === 'athletics')];
  return (
    <section>
      <div className="head"><h2>Weapons</h2>
        <button onClick={() => rows.add('weapons', { name: '', skill: 'handgun', dice: 2, rof: 2, ammo: 0, mag: 0, notes: '', range: 'pistol', autofire: 0 })}>Add weapon</button></div>
      {c.weapons.length === 0 && <p className="muted">Add a weapon to roll attacks and damage from here.</p>}
      {c.weapons.map((w) => (
        <div className="weapon" key={w.id} role="group" aria-label={w.name || 'Unnamed weapon'}>
          <div className="weapon-name"><TextField label="Weapon" value={w.name} onSave={(name) => set(w.id, { name })} /></div>
          <label>Skill<select value={w.skill} onChange={(e) => set(w.id, { skill: e.target.value })}>
            {!options.some((s) => s.id === w.skill) && <option value={w.skill} disabled>Choose…</option>}
            {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Range<select value={w.range} onChange={(e) => set(w.id, { range: e.target.value })}><option value="">None (melee)</option>{RANGES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <NumField label="Damage d6" min={1} max={20} value={w.dice} onSave={(dice) => set(w.id, { dice })} />
          <NumField label="ROF" max={10} value={w.rof} onSave={(rof) => set(w.id, { rof })} />
          <NumField label="Ammo" value={w.ammo} onSave={(ammo) => set(w.id, { ammo })} />
          <NumField label="Magazine" value={w.mag} onSave={(mag) => set(w.id, { mag, ammo: w.ammo === w.mag ? mag : Math.min(w.ammo, mag) })} />
          <NumField label="Autofire max ×" max={10} value={w.autofire} onSave={(autofire) => set(w.id, { autofire })} />
          <div className="buttons">
            <button className="primary" onClick={() => roll((o) => ({ type: 'roll.attack', id: c.id, weaponId: w.id, ...o }))}>Attack</button>
            {w.autofire > 0 && <button onClick={() => roll((o) => ({ type: 'roll.attack', id: c.id, weaponId: w.id, autofire: true, ...o }))}>Autofire</button>}
            <button onClick={() => send({ type: 'roll.damage', id: c.id, weaponId: w.id, hidden })}>Damage</button>
            {w.mag > 0 && <button disabled={w.ammo === w.mag} onClick={() => set(w.id, { ammo: w.mag })}>Reload</button>}
            <button className="quiet" aria-label={`Remove ${w.name || 'weapon'}`} onClick={() => rows.remove('weapons', w.id)}>✕</button>
          </div>
          <RangeTable range={w.range} auto={w.autofire > 0} />
        </div>
      ))}
    </section>
  );
}

function Deck({ c, save, rows }: { c: Character; save: Save; rows: Rows }) {
  return (
    <section>
      <div className="head"><h2>Cyberdeck</h2>
        <span className={c.programs.length > c.deckSlots ? 'error' : 'muted'}>{c.programs.length} of {c.deckSlots} slots used</span>
        <select className="find" aria-label="Add a program" value="" onChange={(e) => rows.add('programs', { key: e.target.value })}>
          <option value="" disabled>Add program…</option>
          {PROGRAMS.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.cost}eb)</option>)}
        </select></div>
      <div className="deck-slots"><NumField label="Deck slots" max={30} value={c.deckSlots} onSave={(deckSlots) => save({ deckSlots })} /></div>
      {c.programs.length === 0 && <p className="muted">Load programs here. You run them from the NET page once the GM opens an access point.</p>}
      {c.programs.map((p) => {
        const d = PROGRAMS.find((x) => x.key === p.key);
        return d && (
          <div className="injury program" key={p.id}>
            <div className="who"><b>{d.name}</b> {d.effect}<small>{KIND_NAMES[d.kind]}{d.rez ? `, REZ ${d.rez}` : `, ATK ${d.atk}`}</small></div>
            {p.state !== 'off' && <span className={p.state === 'on' ? 'good-text' : 'error'}>{p.state === 'on' ? `Running, ${p.rez} REZ` : p.state === 'derezzed' ? 'Derezzed' : 'Destroyed'}</span>}
            <button className="quiet" aria-label={`Remove ${d.name}`} onClick={() => rows.remove('programs', p.id)}>✕</button>
          </div>
        );
      })}
    </section>
  );
}

function RangeTable({ range, auto }: { range: string; auto: boolean }) {
  const row = RANGES.find((r) => r.id === range);
  if (!row) return null;
  const cells = (dv: number[]) => row.dv.map((_, i) => <td key={i}>{dv[i] ?? '–'}</td>);
  return (
    <div className="ranges">
      <table>
        <thead><tr><th scope="row">Metres</th>{row.dv.map((_, i) => <th scope="col" key={BANDS[i]}>{bandLabel(i)}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">DV</th>{cells(row.dv)}</tr>
          {auto && row.autofire && <tr><th scope="row">Autofire</th>{cells(row.autofire)}</tr>}
        </tbody>
      </table>
    </div>
  );
}

function Injuries({ c, rows }: { c: Character; rows: Rows }) {
  const has = (key: string) => c.critInjuries.some((x) => x.key === key);
  const death = deathSavePenalty(c);
  const all = injuryPenalty(c);
  return (
    <section>
      <div className="head"><h2>Critical injuries</h2>
        {(death > 0 || all < 0) && <span className="error">{[death ? `Death saves +${death}` : '', all ? `−${-all} to checks` : ''].filter(Boolean).join(', ')}</span>}
        <select className="find" aria-label="Add a critical injury" value="" onChange={(e) => rows.add('critInjuries', { key: e.target.value, quickFixed: false })}>
          <option value="" disabled>Add injury…</option>
          {(['body', 'head'] as const).map((loc) => (
            <optgroup key={loc} label={loc === 'body' ? 'Body' : 'Head'}>
              {INJURIES.filter((i) => i.location === loc).map((i) => <option key={i.key} value={i.key} disabled={has(i.key)}>{i.roll}. {i.name}</option>)}
            </optgroup>
          ))}
        </select></div>
      {c.critInjuries.length === 0 && <p className="muted">None. Applying damage that causes one rolls it and adds it here.</p>}
      {c.critInjuries.map((x) => {
        const i = INJURIES.find((d) => d.key === x.key);
        if (!i) return null;
        return (
          <div className={`injury ${x.quickFixed ? 'fixed' : ''}`} key={x.id}>
            <div className="who"><b>{i.name}</b> {i.effect}{i.death ? ' Death saves +1.' : ''}
              <small>{i.quickFix ? `Quick fix: ${i.quickFix}. ` : 'No quick fix. '}Treatment: {i.treatment}. See CPR pg. {injuryPage(i)}</small></div>
            {i.quickFix && <label className="tick"><input type="checkbox" checked={x.quickFixed} onChange={(e) => rows.set('critInjuries', x.id, { quickFixed: e.target.checked })} />Quick-fixed</label>}
            <button onClick={() => rows.remove('critInjuries', x.id)} aria-label={`${i.name} healed`}>Healed</button>
          </div>
        );
      })}
    </section>
  );
}

function Skills({ c, save, rows, roll }: { c: Character; save: Save; rows: Rows; roll: Roll }) {
  const [find, setFind] = useState('');
  const [trained, setTrained] = useState(false);
  const show = (name: string, level: number) => name.toLowerCase().includes(find.trim().toLowerCase()) && (!trained || level > 0);
  const groups = [...new Set(SKILLS.map((s) => s.group))]
    .map((g) => ({ g, skills: SKILLS.filter((s) => s.group === g && show(s.name, c.skills[s.id] ?? 0)) })).filter((x) => x.skills.length);
  const custom = c.customSkills.filter((s) => show(s.name, s.level) || !s.name);
  const total = (stat: Stat, level: number) => effectiveStat(c, stat) + level;
  const setCustom = (id: string, p: Partial<CustomSkill>) => rows.set('customSkills', id, p);
  const go = (skill: string) => roll((o) => ({ type: 'roll.skill', id: c.id, skill, ...o }));
  return (
    <section>
      <div className="head"><h2>Skills</h2>
        <input className="find" type="search" aria-label="Find a skill" placeholder="Find a skill" value={find} onChange={(e) => setFind(e.target.value)} />
        <label className="tick"><input type="checkbox" checked={trained} onChange={(e) => setTrained(e.target.checked)} />Trained only</label></div>
      <div className="skills">
        {groups.map(({ g, skills }) => (
          <div className="group" key={g}><h3>{g}</h3>
            {skills.map((s) => (
              <div className="skill" key={s.id}>
                <button onClick={() => go(s.id)}><span>{s.name}</span><small>{s.stat}</small><b>{total(s.stat, c.skills[s.id] ?? 0)}</b></button>
                <NumField label={`${s.name} level`} hideLabel max={20} value={c.skills[s.id] ?? 0} onSave={(v) => save({ skills: { [s.id]: v } })} />
              </div>
            ))}
          </div>
        ))}
        {groups.length === 0 && custom.length === 0 && <p className="muted">No skills match.</p>}
      </div>
      <div className="head"><h3>Languages, martial arts and other skills</h3>
        <button onClick={() => rows.add('customSkills', { name: '', stat: 'INT', level: 0 })}>Add skill</button></div>
      {custom.map((s) => (
        <div className="custom" key={s.id}>
          <TextField label="Skill name" hideLabel max={60} value={s.name} onSave={(name) => setCustom(s.id, { name })} />
          <select aria-label="Linked stat" value={s.stat} onChange={(e) => setCustom(s.id, { stat: e.target.value as Stat })}>{STATS.map((x) => <option key={x}>{x}</option>)}</select>
          <NumField label="Level" hideLabel max={20} value={s.level} onSave={(level) => setCustom(s.id, { level })} />
          <button onClick={() => go(s.id)}>Roll {total(s.stat, s.level)}</button>
          <button className="quiet" aria-label={`Remove ${s.name || 'skill'}`} onClick={() => rows.remove('customSkills', s.id)}>✕</button>
        </div>
      ))}
    </section>
  );
}

function Chrome({ c, rows }: { c: Character; rows: Rows }) {
  const set = (id: string, p: Partial<Cyberware>) => rows.set('cyberware', id, p);
  return (
    <section>
      <div className="head"><h2>Cyberware</h2>
        <button onClick={() => rows.add('cyberware', { name: '', summary: '', humanityLoss: 0 })}>Add cyberware</button></div>
      {c.cyberware.length === 0 ? <p className="muted">Nothing installed.</p>
        : <p className="muted">Humanity loss here is a record. Lower Humanity and its max yourself when you install something.</p>}
      {c.cyberware.map((w) => (
        <div className="ware" key={w.id}>
          <TextField label="Name" value={w.name} onSave={(name) => set(w.id, { name })} />
          <TextField label="Short summary and page" max={300} value={w.summary} onSave={(summary) => set(w.id, { summary })} />
          <NumField label="Humanity loss" max={99} value={w.humanityLoss} onSave={(humanityLoss) => set(w.id, { humanityLoss })} />
          <button className="quiet" aria-label={`Remove ${w.name || 'cyberware'}`} onClick={() => rows.remove('cyberware', w.id)}>✕</button>
        </div>
      ))}
    </section>
  );
}
