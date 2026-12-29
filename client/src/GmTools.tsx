import { useState } from 'react';
import { TIMES, TIME_NAMES, ZONES, ZONE_NAMES, type Time, type Zone } from '../../shared/encounters.ts';
import type { Market } from '../../shared/market.ts';
import type { RoomView } from '../../shared/types.ts';
import { NumField, TextField } from './fields.tsx';
import type { Send } from './Room.tsx';

export function GmTools({ view, send }: { view: RoomView; send: Send }) {
  const [time, setTime] = useState<Time>('day');
  const [zone, setZone] = useState<Zone>('moderate');
  const [players, setPlayers] = useState(() => Math.max(1, view.members.filter((m) => !m.isGm).length));
  const { market, encounters } = view;
  return (
    <div className="sheet-inner">
      <section>
        <div className="head"><h2>Night Market</h2>
          {market && <label className="tick"><input type="checkbox" checked={market.shared} onChange={(e) => send({ type: 'market.share', shared: e.target.checked })} />Show to players</label>}
          <button className={market ? '' : 'primary'} onClick={() => { if (!market || confirm('Replace the current market?')) void send({ type: 'market.roll' }); }}>{market ? 'Roll a new market' : 'Roll a market'}</button>
          {market && <button onClick={() => send({ type: 'market.clear' })}>Close market</button>}
        </div>
        {market ? <>
          <p className="muted">Where a result leaves the choice to you, rename it and set a price before showing it.</p>
          <Stalls market={market} send={send} />
        </> : <p className="muted">Rolls two kinds of stall and what each one sells.</p>}
      </section>
      <section>
        <h2>Street encounter</h2>
        <form className="encounter-form" onSubmit={(e) => { e.preventDefault(); void send({ type: 'encounter.roll', time, zone, players }); }}>
          <label>Time<select value={time} onChange={(e) => setTime(e.target.value as Time)}>{TIMES.map((t) => <option key={t} value={t}>{TIME_NAMES[t]}</option>)}</select></label>
          <label>Area<select value={zone} onChange={(e) => setZone(e.target.value as Zone)}>{ZONES.map((z) => <option key={z} value={z}>{ZONE_NAMES[z]}</option>)}</select></label>
          <NumField label="Players" min={1} max={12} value={players} onSave={setPlayers} />
          <button className="primary">Roll encounter</button>
        </form>
        {encounters.length === 0 && <p className="muted">Results stay here, where only you can see them.</p>}
        {encounters.map((e) => (
          <article className="encounter" key={e.id}>
            <h3>{e.name}</h3>
            <p>{e.text}</p>
            {e.outcome && <p>{e.outcome}</p>}
            <small>{TIME_NAMES[e.time]}, {ZONE_NAMES[e.zone].toLowerCase()}, rolled {e.roll}. Based on the {e.stats} stats in your rulebook. Table: CPR pg. 417</small>
          </article>
        ))}
        {encounters.length > 0 && <div><button onClick={() => send({ type: 'encounter.clear' })}>Clear encounters</button></div>}
      </section>
    </div>
  );
}

export function PlayerMarket({ market }: { market: Market }) {
  return <div className="sheet-inner"><section><h2>Night Market</h2><Stalls market={market} /></section></div>;
}

/** With `send`, the GM can edit it. */
function Stalls({ market, send }: { market: Market; send?: Send }) {
  const categories = [...new Set(market.items.map((i) => i.category))];
  if (!categories.length) return <p className="muted">Everything is sold out.</p>;
  return (
    <div className="stalls">
      {categories.map((c) => (
        <div key={c}>
          <h3>{c}</h3>
          <ul className="list">
            {market.items.filter((i) => i.category === c).map((i) => (
              <li className="stock" key={i.id}>
                {send ? <>
                  <TextField label="Item" hideLabel value={i.name} onSave={(name) => send({ type: 'market.edit', itemId: i.id, name })} />
                  <TextField label="Price" hideLabel max={7} value={i.price === null ? '' : String(i.price)}
                    onSave={(p) => send({ type: 'market.edit', itemId: i.id, price: /^\d+$/.test(p.trim()) ? Number(p) : null })} />
                  <button className="quiet" aria-label={`Remove ${i.name}`} onClick={() => send({ type: 'market.remove', itemId: i.id })}>✕</button>
                </> : <><span className="who">{i.name}</span><span>{i.price === null ? 'Ask the GM' : `${i.price.toLocaleString('en-US')}eb`}</span></>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
