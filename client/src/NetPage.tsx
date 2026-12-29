import { useState } from 'react';
import { DIFFICULTIES, FLOOR_KINDS, FLOOR_NAMES, PROGRAMS, stays, type Difficulty, type FloorKind, type IceView, type NetView } from '../../shared/net.ts';
import type { Action, NetAbility, RollOptions, RoomView } from '../../shared/types.ts';
import { NumField, TextField } from './fields.tsx';
import type { Send } from './Room.tsx';

type Roll = (make: (o: RollOptions) => Action) => void;

export function NetPage({ view, send, roll }: { view: RoomView; send: Send; roll: Roll }) {
  const [picked, setPicked] = useState('');
  const { nets, me } = view;
  const net = nets.find((n) => n.id === picked) ?? nets.find((n) => n.mine && n.run) ?? nets[0];
  return (
    <div className="net-page">
      {me.isGm && <Create send={send} onCreate={setPicked} />}
      {nets.length > 1 && (
        <select aria-label="Architecture" value={net?.id} onChange={(e) => setPicked(e.target.value)}>
          {nets.map((n) => <option key={n.id} value={n.id}>{n.name}{me.isGm && n.shown ? ' (open)' : ''}</option>)}
        </select>
      )}
      {net ? <Architecture key={net.id} view={view} net={net} send={send} roll={roll} />
        : <p className="muted">Build an architecture floor by floor, or roll one.</p>}
    </div>
  );
}

function Create({ send, onCreate }: { send: Send; onCreate: (id: string) => void }) {
  const [name, setName] = useState('');
  const [how, setHow] = useState<'' | Difficulty>('');
  return (
    <form className="buttons" onSubmit={async (e) => {
      e.preventDefault();
      const r = await send({ type: 'net.create', name, difficulty: how || null });
      if (r.ok && r.id) { onCreate(r.id); setName(''); }
    }}>
      <input style={{ width: 200 }} aria-label="New architecture name" placeholder="New architecture name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <select aria-label="How to build it" value={how} onChange={(e) => setHow(e.target.value as '' | Difficulty)}>
        <option value="">Empty</option>{DIFFICULTIES.map((d) => <option key={d} value={d}>Random, {d}</option>)}
      </select>
      <button>Create</button>
    </form>
  );
}

function Architecture({ view, net, send, roll }: { view: RoomView; net: NetView; send: Send; roll: Roll }) {
  const gm = view.me.isGm;
  const netId = net.id;
  const [kind, setKind] = useState<FloorKind>('password');
  const runners = view.characters.filter((c) => c.role === 'Netrunner');
  return (
    <>
      <div className="head">
        {gm ? <TextField label="Architecture name" hideLabel max={60} value={net.name} onSave={(name) => send({ type: 'net.set', netId, name })} /> : <h2>{net.name}</h2>}
        {gm && <>
          <label className="tick"><input type="checkbox" checked={net.shown} onChange={(e) => send({ type: 'net.set', netId, shown: e.target.checked })} />Open to players</label>
          {!net.run && net.floors.some((f) => f.seen) && <button onClick={() => send({ type: 'net.forget', netId })}>Cover floors again</button>}
          <button className="danger" onClick={() => { if (confirm(`Delete ${net.name}? This can't be undone.`)) void send({ type: 'net.delete', netId }); }}>Delete</button>
        </>}
      </div>
      {net.run ? <Run view={view} net={net} send={send} roll={roll} /> : (
        <div className="buttons">
          {runners.map((c) => <button key={c.id} className="primary" onClick={() => send({ type: 'net.jackIn', netId, charId: c.id })}>Jack in {c.name}</button>)}
          {runners.length === 0 && !gm && <p className="muted">Only a Netrunner can jack in here.</p>}
        </div>
      )}
      <ol className="floors">
        {net.floors.map((f) => {
          const ice = net.ice.filter((i) => i.floorId === f.id && (gm || i.state !== 'chasing'));
          const openWord = { password: 'Broken', file: 'Identified', control: 'Under control', ice: '', empty: '' }[f.kind];
          return (
            <li key={f.id} className={`floor ${net.run?.at === f.id ? 'here' : ''}`} aria-current={net.run?.at === f.id ? 'location' : undefined}>
              <div className="floor-top">
                <b>{f.number}</b>
                <span className="who">{FLOOR_NAMES[f.kind]}{f.open && openWord && <span className="good-text"> {openWord}</span>}{gm && !f.seen && <small>Players haven't seen this floor</small>}</span>
                {gm && f.kind !== 'ice' && f.kind !== 'empty' && <label className="tick">DV<NumField label={`DV of floor ${f.number}`} hideLabel max={40} value={f.dv} onSave={(dv) => send({ type: 'net.floorSet', netId, floorId: f.id, dv })} /></label>}
                {!gm && net.mine && f.kind === 'control' && f.open && <button onClick={() => send({ type: 'net.operate', netId, floorId: f.id })}>Operate</button>}
                {gm && !net.run && <>
                  <button className="quiet" aria-label={`Move floor ${f.number} up`} disabled={f.number === 1} onClick={() => send({ type: 'net.floorMove', netId, floorId: f.id, by: -1 })}>↑</button>
                  <button className="quiet" aria-label={`Move floor ${f.number} down`} disabled={f.number === net.floors.length} onClick={() => send({ type: 'net.floorMove', netId, floorId: f.id, by: 1 })}>↓</button>
                  <button className="quiet" aria-label={`Remove floor ${f.number}`} onClick={() => send({ type: 'net.floorRemove', netId, floorId: f.id })}>✕</button>
                </>}
                {gm ? f.kind !== 'ice' && <div className="floor-note"><TextField label={f.kind === 'empty' ? 'Notes for you' : 'What they learn or control on a success'} hideLabel max={500} value={f.contents} onSave={(contents) => send({ type: 'net.floorSet', netId, floorId: f.id, contents })} /></div>
                  : f.contents && <p className="floor-note">{f.contents}</p>}
              </div>
              {ice.map((i) => (gm ? <IceEditor key={i.id} ice={i} netId={netId} send={send} />
                : <div className="foe" key={i.id}><span className="who"><b>{i.name}</b> {i.state === 'derezzed' ? 'derezzed' : 'lying in wait'}</span></div>))}
              {gm && f.kind === 'ice' && <AddIce view={view} onAdd={(name) => send({ type: 'net.iceAdd', netId, floorId: f.id, name })} />}
            </li>
          );
        })}
      </ol>
      {!gm && <p className="muted">{net.bottom ? 'That is the bottom of the architecture.' : 'There may be more floors below.'}</p>}
      {gm && <div className="buttons">
        <select aria-label="Floor type" value={kind} onChange={(e) => setKind(e.target.value as FloorKind)}>{FLOOR_KINDS.map((k) => <option key={k} value={k}>{FLOOR_NAMES[k]}</option>)}</select>
        <button onClick={() => send({ type: 'net.floorAdd', netId, kind })}>Add floor</button>
      </div>}
    </>
  );
}

function AddIce({ view, onAdd }: { view: RoomView; onAdd: (name: string) => ReturnType<Send> }) {
  const [name, setName] = useState('');
  return (
    <form className="add" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await onAdd(name)).ok) setName(''); }}>
      <input aria-label="Black ICE name" placeholder="Add Black ICE by name" list="saved-ice" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <datalist id="saved-ice">{view.savedIce.map((n) => <option key={n} value={n} />)}</datalist>
      <button>Add</button>
    </form>
  );
}

function IceEditor({ ice, netId, send }: { ice: IceView; netId: string; send: Send }) {
  const set = (stats: object) => send({ type: 'net.iceSet', netId, iceId: ice.id, stats });
  return (
    <div className="ice" role="group" aria-label={ice.name}>
      <span className="ice-name"><b>{ice.name}</b> {ice.rezMax < 1 ? 'needs stats from your rulebook' : `${ice.state === 'waiting' ? 'waiting' : ice.state}, ${ice.rez} of ${ice.rezMax} REZ`}</span>
      {(['per', 'spd', 'atk', 'def'] as const).map((k) => <NumField key={k} label={k.toUpperCase()} max={20} value={ice[k]} onSave={(v) => set({ [k]: v })} />)}
      <NumField label="REZ" max={99} value={ice.rezMax} onSave={(rezMax) => set({ rezMax })} />
      <NumField label="d6" max={10} value={ice.dice} onSave={(dice) => set({ dice })} />
      <label>Attacks<select value={ice.target} onChange={(e) => set({ target: e.target.value })}><option value="netrunner">Netrunner</option><option value="program">Programs</option></select></label>
      <div className="ice-effect"><TextField label="Other effect" max={300} value={ice.effect} onSave={(effect) => set({ effect })} /></div>
      <button className="quiet" aria-label={`Remove ${ice.name}`} onClick={() => send({ type: 'net.iceRemove', netId, iceId: ice.id })}>✕</button>
    </div>
  );
}

function Run({ view, net, send, roll }: { view: RoomView; net: NetView; send: Send; roll: Roll }) {
  const run = net.run!;
  const netId = net.id;
  const gm = view.me.isGm;
  const c = view.characters.find((x) => x.id === run.charId);
  const foes = net.ice.filter((i) => i.state === 'chasing');
  const [aim, setAim] = useState('');
  const target = foes.find((f) => f.id === aim) ?? foes[0];
  const i = net.floors.findIndex((f) => f.id === run.at);
  const here = net.floors[i];
  const spent = run.actions < 1;
  const use = (ability: NetAbility, more: { iceId?: string; by?: number } = {}) => roll((o) => ({ type: 'net.ability', netId, ability, ...more, mod: o.mod, luck: o.luck, hidden: o.hidden }));
  const last = view.log.filter((e) => !e.label.startsWith('Initiative')).slice(-3);

  if (!net.mine || !c) return <div className="net-run"><p><b>{net.runner || 'Someone'}</b> is jacked in on floor {here?.number ?? '?'}.</p></div>;
  const main = here?.kind === 'password' ? ['backdoor', 'Backdoor'] : here?.kind === 'file' ? ['eyedee', 'Eye-Dee'] : here?.kind === 'control' ? ['control', 'Control'] : null;
  return (
    <div className="net-run">
      <div className="head">
        <h2>{c.name} on floor {here?.number}</h2>
        <span className="pips" role="img" aria-label={`${run.actions} NET Actions left`}>{Array.from({ length: Math.max(net.max, run.actions) }, (_, k) => <i key={k} className={k < run.actions ? 'full' : ''} />)}</span>
        <span>{run.actions} NET {run.actions === 1 ? 'Action' : 'Actions'}</span>
        {gm && <label className="tick set-actions">Set to <NumField label="NET Actions left" hideLabel max={10} value={run.actions} onSave={(actions) => send({ type: 'net.setActions', netId, actions })} /></label>}
        <button className={spent ? 'primary' : ''} onClick={() => send({ type: 'net.newTurn', netId })}>New turn</button>
      </div>
      <div className="buttons">
        <button disabled={here?.number === 1} onClick={() => send({ type: 'net.move', netId, by: -1 })}>Go up</button>
        <button disabled={net.bottom && i === net.floors.length - 1} onClick={() => send({ type: 'net.move', netId, by: 1 })}>Go down</button>
        {main && !here.open && <button className="primary" disabled={spent} onClick={() => use(main[0] as NetAbility)}>{main[1]}</button>}
        <button disabled={spent} onClick={() => use('pathfinder')}>Pathfinder</button>
        <button disabled={spent} onClick={() => use('cloak')}>Cloak{run.cloak !== null ? ` (${run.cloak})` : ''}</button>
        {net.bottom && i === net.floors.length - 1 && <button disabled={spent} onClick={() => use('virus')}>Virus</button>}
      </div>
      {foes.length > 0 && (
        <div>
          <h3>Black ICE in the fight</h3>
          {foes.map((f) => (
            <div className="foe" key={f.id}>
              <label className="tick who"><input type="radio" name="foe" checked={target?.id === f.id} onChange={() => setAim(f.id)} /><b>{f.name}</b>{gm && `${f.rez} of ${f.rezMax} REZ`}</label>
              <button disabled={spent} onClick={() => use('zap', { iceId: f.id })}>Zap</button>
              <button disabled={spent || run.slid || here?.number === 1} onClick={() => use('slide', { iceId: f.id, by: -1 })}>Slide up</button>
              <button disabled={spent || run.slid} onClick={() => use('slide', { iceId: f.id, by: 1 })}>Slide down</button>
              {gm && <button className="danger" onClick={() => send({ type: 'net.iceAttack', netId, iceId: f.id })}>{f.name} attacks</button>}
            </div>
          ))}
        </div>
      )}
      <div>
        <h3>Programs</h3>
        {c.programs.length === 0 && <p className="muted">No programs on this deck. Add them on the character sheet.</p>}
        <div className="buttons">
          {c.programs.map((p) => {
            const d = PROGRAMS.find((x) => x.key === p.key)!;
            const on = p.state === 'on';
            if (p.state === 'destroyed') return <button key={p.id} disabled>{d.name}, destroyed</button>;
            if (on || p.state === 'derezzed') return <button key={p.id} aria-pressed={on} disabled={spent} title={d.effect} onClick={() => send({ type: 'net.deactivate', netId, programId: p.id })}>Stop {d.name}, {on ? `${p.rez} REZ` : 'derezzed'}</button>;
            const needs = d.kind === 'antiprogram' && !target;
            return <button key={p.id} disabled={spent || needs || run.activated.includes(p.id) || (d.kind === 'defender' && run.used.includes(p.id))} title={d.effect}
              onClick={() => (stays(d) ? void send({ type: 'net.activate', netId, programId: p.id }) // no roll, so keep the next check's settings
                : roll((o) => ({ type: 'net.activate', netId, programId: p.id, iceId: target?.id, mod: o.mod, luck: o.luck, hidden: o.hidden })))}>
              {stays(d) ? `Run ${d.name}` : d.kind === 'antiprogram' && target ? `${d.name} at ${target.name}` : d.name}</button>;
          })}
        </div>
      </div>
      <div role="status" className="net-log">
        {last.map((e) => <p key={e.id} className={e.tone === 'good' ? 'good-text' : e.tone === 'bad' ? 'error' : 'muted'}>{e.who} {e.label}{e.total !== null ? `: ${e.total}` : ''}{e.outcome ? `. ${e.outcome}` : ''}</p>)}
      </div>
      <div className="buttons">
        <button disabled={spent} onClick={() => send({ type: 'net.jackOut', netId, safe: true })}>Jack out</button>
        <button className="danger" onClick={() => { if (confirm('Jack out unsafely? Every Black ICE you met and didn\'t derez hits you on the way out.')) void send({ type: 'net.jackOut', netId, safe: false }); }}>Jack out unsafely</button>
        {gm && net.floors.filter((f) => f.kind === 'control' && f.open).map((f) => <button key={f.id} disabled={spent} onClick={() => send({ type: 'net.operate', netId, floorId: f.id })}>Operate floor {f.number}</button>)}
      </div>
    </div>
  );
}
