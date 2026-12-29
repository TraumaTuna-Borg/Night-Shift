import { useEffect, useRef, useState } from 'react';
import type { Character, LogEntry, RoomView } from '../../shared/types.ts';
import { NumField } from './fields.tsx';
import type { NextRoll, Send } from './Room.tsx';

export function Dice({ view, send, next, setNext, char }: {
  view: RoomView; send: Send; next: NextRoll; setNext: (n: NextRoll) => void; char?: Character;
}) {
  const [expr, setExpr] = useState('');
  const [applying, setApplying] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const last = view.log.at(-1)?.id;
  useEffect(() => { if (end.current) end.current.scrollTop = end.current.scrollHeight; }, [last]);
  // On phones the log is hidden behind a tab. Show the newest roll when it appears.
  useEffect(() => {
    const log = end.current!;
    const seen = new ResizeObserver(() => { log.scrollTop = log.scrollHeight; });
    seen.observe(log);
    return () => seen.disconnect();
  }, []);
  const free = (e: string) => send({ type: 'roll.free', expr: e, hidden: next.hidden });

  return (
    <aside className="dice">
      <h2>Rolls</h2>
      <div className="log" ref={end} role="log" aria-label="Roll log" tabIndex={0}>
        {view.log.length === 0 && <p className="muted">Rolls show up here for everyone. Pick a skill or weapon on a sheet to start.</p>}
        {view.log.map((e) => (
          <Entry key={e.id} e={e}>
            {e.autofire && <button className="primary" onClick={() => send({ type: 'roll.autofireDamage', logId: e.id })}>Roll damage ×{e.autofire.multiplier}</button>}
            {e.kind === 'damage' && view.characters.length > 0 && (applying === e.id
              ? <Apply e={e} view={view} send={send} onClose={() => setApplying(null)} />
              : <button className="quiet" onClick={() => setApplying(e.id)}>Apply damage…</button>)}
          </Entry>
        ))}
      </div>
      <fieldset className="next">
        <legend>Next check</legend>
        <NumField label="Modifier" min={-50} max={50} value={next.mod} onSave={(mod) => setNext({ ...next, mod })} />
        <NumField label={char ? `LUCK (${char.luck} left)` : 'LUCK'} max={char?.luck ?? 0} value={next.luck} onSave={(luck) => setNext({ ...next, luck })} />
        <label>DV
          <input className="num" inputMode="numeric" placeholder="from distance" title="For a dodge, enter the defender's Evasion total" value={next.dv ?? ''} onChange={(e) => setNext({ ...next, dv: whole(e.target.value, 99) })} />
        </label>
        <label>Distance (m)
          <input className="num" inputMode="numeric" placeholder="none" value={next.distance ?? ''} onChange={(e) => setNext({ ...next, distance: whole(e.target.value, 9999) })} />
        </label>
        {view.me.isGm && <label className="tick"><input type="checkbox" checked={next.hidden} onChange={(e) => setNext({ ...next, hidden: e.target.checked })} />Hide my rolls from players</label>}
      </fieldset>
      <form className="add" onSubmit={async (e) => { e.preventDefault(); if (expr.trim() && (await free(expr)).ok) setExpr(''); }}>
        <input aria-label="Dice to roll" placeholder="Any dice, like 3d6+2" value={expr} maxLength={60} onChange={(e) => setExpr(e.target.value)} />
        <button>Roll</button>
      </form>
      <div className="buttons">{['1d10', '1d6', '2d6', '3d6'].map((d) => <button key={d} onClick={() => free(d)}>{d}</button>)}</div>
    </aside>
  );
}

const whole = (text: string, max: number) => { const n = parseInt(text, 10); return Number.isNaN(n) ? null : Math.min(max, Math.abs(n)); };

function Entry({ e, children }: { e: LogEntry; children?: React.ReactNode }) {
  return (
    <article className={`entry ${e.tone}`}>
      <div className="entry-top">
        <span><b>{e.who}</b> {e.label}{e.hidden && <em> hidden</em>}</span>
        {e.total !== null && <strong className="total">{e.total}</strong>}
      </div>
      {(e.dice.length > 0 || e.parts) && (
        <div className="entry-dice">
          {e.dice.map((d, i) => <span key={i} className="die">{d}</span>)}
          <span className="muted">{e.parts}</span>
        </div>
      )}
      {e.outcome && <div className="outcome">{e.outcome}</div>}
      {children}
    </article>
  );
}

function Apply({ e, view, send, onClose }: { e: LogEntry; view: RoomView; send: Send; onClose: () => void }) {
  const [target, setTarget] = useState('');
  const [location, setLocation] = useState<'head' | 'body'>('body');
  const [halfArmor, setHalf] = useState(false);
  const [ablate, setAblate] = useState(1);
  return (
    <form className="apply" onSubmit={async (ev) => {
      ev.preventDefault();
      if ((await send({ type: 'damage.apply', logId: e.id, targetId: target, location, halfArmor, ablate })).ok) onClose();
    }}>
      <label>Target
        <select required value={target} onChange={(x) => setTarget(x.target.value)}>
          <option value="" disabled>Choose…</option>
          {view.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>Hits
        <select value={location} onChange={(x) => setLocation(x.target.value as 'head' | 'body')}>
          <option value="body">Body</option><option value="head">Head</option>
        </select>
      </label>
      <NumField label="Armor loses" value={ablate} max={10} onSave={setAblate} />
      <label className="tick"><input type="checkbox" checked={halfArmor} onChange={(x) => setHalf(x.target.checked)} />Halve armor (melee weapons)</label>
      <div className="buttons"><button className="primary">Apply {e.total}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form>
  );
}
