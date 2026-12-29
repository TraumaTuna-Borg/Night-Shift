import { useState } from 'react';
import { maxHp } from '../../shared/rules.ts';
import type { RoomView } from '../../shared/types.ts';
import type { Send } from './Room.tsx';

export function Crew({ view, send, selected, hidden, onSelect }: {
  view: RoomView; send: Send; selected?: string; hidden: boolean; onSelect: (id: string) => void;
}) {
  const { tracker, me } = view;
  const pcs = [
    ...view.characters.filter((c) => c.kind === 'pc').map((c) => ({ ...c, maxHp: maxHp(c.stats), open: true })),
    ...view.others.map((c) => ({ ...c, open: false })),
  ];
  const npcs = view.characters.filter((c) => c.kind === 'npc').map((c) => ({ ...c, maxHp: maxHp(c.stats), open: true }));
  const mine = new Set(view.characters.map((c) => c.id));
  const waiting = view.characters.filter((c) => !tracker.entries.some((t) => t.charId === c.id));
  const player = (id: string | null) => view.members.find((m) => m.id === id);

  const row = (c: (typeof pcs)[number] | (typeof npcs)[number]) => {
    const inner = (
      <>
        <span className="who">{c.name}<small>{[c.role, player(c.ownerId)?.name].filter(Boolean).join(', ')}</small></span>
        <span className={`hp ${c.hp < c.maxHp / 2 ? 'hurt' : ''}`}>{c.hp}<small>/{c.maxHp} HP</small></span>
      </>
    );
    return (
      <li key={c.id}>
        {c.open ? <button className="row" aria-pressed={selected === c.id} onClick={() => onSelect(c.id)}>{inner}</button>
          : <div className="row">{inner}</div>}
      </li>
    );
  };

  return (
    <aside className="crew">
      <section>
        <div className="head">
          <h2>Initiative</h2>
          {tracker.round > 0 && <span className="muted">Round {tracker.round}</span>}
        </div>
        {tracker.entries.length ? (
          <ol className="list">
            {tracker.entries.map((t) => (
              <li key={t.charId} className="turn" aria-current={tracker.turn === t.charId ? 'step' : undefined}>
                <b>{t.init}</b><span className="who">{t.name}</span>
                {me.isGm && <button className="quiet" aria-label={`Remove ${t.name} from initiative`} onClick={() => send({ type: 'tracker.remove', charId: t.charId })}>✕</button>}
              </li>
            ))}
          </ol>
        ) : <p className="muted">Nobody has rolled yet.</p>}
        {waiting.length > 0 && (
          <select aria-label="Roll initiative for" value="" onChange={(e) => send({ type: 'roll.init', id: e.target.value, hidden })}>
            <option value="" disabled>Roll initiative for…</option>
            {waiting.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {me.isGm && tracker.entries.length > 0 && (
          <div className="buttons">
            <button className="primary" onClick={() => send({ type: 'tracker.next' })}>{tracker.turn ? 'Next turn' : 'Start combat'}</button>
            <button onClick={() => send({ type: 'tracker.clear' })}>End combat</button>
          </div>
        )}
        {!me.isGm && tracker.turn && mine.has(tracker.turn) && <p className="yourturn" role="status">It's your turn.</p>}
      </section>
      {!me.isGm && view.map && (
        <section><button aria-pressed={selected === 'map'} className="row" onClick={() => onSelect('map')}>Map: {view.map.name}</button></section>
      )}
      {!me.isGm && view.nets.length > 0 && (
        <section><button aria-pressed={selected === 'net'} className="row" onClick={() => onSelect('net')}>NET access point</button></section>
      )}
      {!me.isGm && view.market && (
        <section><button aria-pressed={selected === 'market'} className="row" onClick={() => onSelect('market')}>Night Market is open</button></section>
      )}
      <section>
        <h2>Crew</h2>
        {pcs.length > 0 && <ul className="list">{pcs.map(row)}</ul>}
        <Add label="New character" onAdd={async (name) => {
          const r = await send({ type: 'char.create', kind: 'pc', name });
          if (r.ok && r.id) onSelect(r.id);
          return r.ok;
        }} />
      </section>
      {me.isGm && (
        <section>
          <h2>GM tools</h2>
          <div className="list">
            <button aria-pressed={selected === 'map'} className="row" onClick={() => onSelect('map')}>Maps</button>
            <button aria-pressed={selected === 'net'} className="row" onClick={() => onSelect('net')}>NET Architectures</button>
            <button aria-pressed={selected === 'notes'} className="row" onClick={() => onSelect('notes')}>GM notes</button>
            <button aria-pressed={selected === 'tools'} className="row" onClick={() => onSelect('tools')}>Night Market and encounters</button>
          </div>
        </section>
      )}
      {me.isGm && (
        <section>
          <h2>NPCs</h2>
          {npcs.length > 0 ? <ul className="list">{npcs.map(row)}</ul> : <p className="muted">Only you can see these sheets.</p>}
          <Add label="New NPC" onAdd={async (name) => {
            const r = await send({ type: 'char.create', kind: 'npc', name });
            if (r.ok && r.id) onSelect(r.id);
            return r.ok;
          }} />
        </section>
      )}
      <section>
        <h2>Players</h2>
        <ul className="players">
          {view.members.map((m) => <li key={m.id} className={m.online ? '' : 'away'}>{m.name}{m.isGm ? ', GM' : ''}{m.online ? '' : ' (away)'}
            {me.isGm && !m.isGm && <button className="quiet" aria-label={`Remove ${m.name} from the room`} onClick={() => {
              if (confirm(`Remove ${m.name}? You keep their characters and can give them to someone else.`)) void send({ type: 'member.remove', id: m.id });
            }}>✕</button>}
          </li>)}
        </ul>
        {me.isGm ? <label className="tick"><input type="checkbox" checked={!view.locked} onChange={(e) => send({ type: 'room.lock', locked: !e.target.checked })} />Let new players join</label>
          : view.locked && <p className="muted">Closed to new players.</p>}
      </section>
    </aside>
  );
}

function Add({ label, onAdd }: { label: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  return (
    <form className="add" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await onAdd(name))) setName(''); }}>
      <input aria-label={`${label} name`} placeholder={`${label} name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <button>Add</button>
    </form>
  );
}
