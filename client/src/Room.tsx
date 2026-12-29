import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, Action, RollOptions, RoomView } from '../../shared/types.ts';
import { Dice } from './Dice.tsx';
import { Crew } from './Crew.tsx';
import { api, forgetToken, loadToken, saveToken } from './session.ts';
import { Sheet } from './Sheet.tsx';
import { NetPage } from './NetPage.tsx';
import { MapPage } from './MapPage.tsx';
import { GmTools, PlayerMarket } from './GmTools.tsx';
import { GmNotes } from './GmNotes.tsx';

export type Send = (a: Action) => Promise<Ack>;

export function RoomPage({ code }: { code: string }) {
  const [token, setToken] = useState(() => loadToken(code));
  const [view, setView] = useState<RoomView | null>(null);
  const [live, setLive] = useState(true);
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState(false);
  const socket = useRef<Socket | null>(null);

  useEffect(() => {
    if (!token) return;
    const s = io({ auth: { code, token } });
    socket.current = s;
    s.on('state', setView);
    s.on('removed', () => { forgetToken(code); setRemoved(true); setToken(null); setView(null); });
    s.on('connect', () => setLive(true));
    s.on('disconnect', () => setLive(false));
    s.on('connect_error', (e) => {
      if (e.message === 'unauthorized') { forgetToken(code); setToken(null); setView(null); } else setLive(false);
    });
    return () => { s.disconnect(); };
  }, [code, token]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 6000);
    return () => clearTimeout(t);
  }, [error]);

  const send = useCallback<Send>(async (action) => {
    let ack: Ack;
    try {
      if (!socket.current?.connected) throw new Error();
      ack = await socket.current.timeout(8000).emitWithAck('action', action);
    } catch {
      ack = { ok: false, error: "You're offline, so that wasn't saved. Try again once you reconnect." };
    }
    if (!ack.ok) setError(ack.error);
    return ack;
  }, []);

  if (removed) return <main className="landing"><h1>You're out of this room</h1><p>The GM removed you from the game.</p><p><a href="/">Back to start</a></p></main>;
  if (!token) return <JoinRoom code={code} onJoin={(t) => { saveToken(code, t); setToken(t); }} />;
  if (!view) return <main className="landing"><p role="status">Connecting to the room…</p></main>;
  return (
    <>
      <Table view={view} send={send} token={token} live={live} />
      {error && <div className="toast" role="alert">{error}</div>}
    </>
  );
}

function JoinRoom({ code, onJoin }: { code: string; onJoin: (token: string) => void }) {
  const [room, setRoom] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ name: string }>(`/api/rooms/${code}`).then((r) => setRoom(r.name), (e) => setError(e.message));
  }, [code]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('name');
    setBusy(true);
    setError('');
    try { onJoin((await api<{ token: string }>(`/api/rooms/${code}/join`, { name })).token); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <main className="landing">
      <h1>{room ?? 'Night Shift'}</h1>
      {room && (
        <form className="panel stack narrow" onSubmit={submit}>
          <label>Your name<input name="name" required maxLength={40} autoComplete="nickname" /></label>
          <button className="primary" disabled={busy}>Join game</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p><a href="/">Back to start</a></p>
    </main>
  );
}

export interface NextRoll { mod: number; luck: number; dv: number | null; distance: number | null; hidden: boolean }
const CLEAR: NextRoll = { mod: 0, luck: 0, dv: null, distance: null, hidden: false };

function Table({ view, send, token, live }: { view: RoomView; send: Send; token: string; live: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [tab, setTab] = useState<'crew' | 'sheet' | 'dice'>('sheet');
  const [next, setNext] = useState<NextRoll>(CLEAR);
  const [copied, setCopied] = useState('');
  const showNotes = view.me.isGm && picked === 'notes';
  const showMap = picked === 'map' && (view.me.isGm || !!view.map);
  const showNet = picked === 'net' && (view.me.isGm || view.nets.length > 0);
  const showTools = view.me.isGm && picked === 'tools';
  const market = !view.me.isGm && picked === 'market' ? view.market : null;
  const char = view.characters.find((c) => c.id === picked) ?? view.characters.find((c) => c.ownerId === view.me.id) ?? view.characters[0];

  /** On phones, a roll made from the sheet switches to the Dice tab to show the result. */
  const sendFromSheet: Send = async (action) => {
    const ack = await send(action);
    if (ack.ok && action.type.startsWith('roll.')) setTab('dice'); // the NET page shows its own results
    return ack;
  };
  /** Sends a check with the "next roll" settings, then clears them. Hidden and distance stay. */
  const roll = async (make: (o: RollOptions) => Action) => {
    const ack = await sendFromSheet(make(next));
    if (ack.ok) setNext((n) => ({ ...CLEAR, hidden: n.hidden, distance: n.distance }));
  };
  const copy = async (what: string, url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied(what); setTimeout(() => setCopied(''), 2500); }
    catch { window.prompt('Copy this link:', url); }
  };
  const room = `${location.origin}/r/${view.code}`;

  return (
    <div className="table" data-tab={tab}>
      <header className="bar">
        <h1>{view.name}</h1>
        {!live && <span className="offline" role="status">Reconnecting…</span>}
        <span className="muted">{view.me.name}{view.me.isGm ? ', GM' : ''}</span>
        <button onClick={() => copy('invite', room)}>{copied === 'invite' ? 'Invite copied' : 'Copy invite link'}</button>
        <button title="Opens this room as you on another device. Don't share it." onClick={() => copy('mine', `${room}#key=${token}`)}>
          {copied === 'mine' ? 'Private link copied' : 'Copy my private link'}
        </button>
      </header>
      <Crew view={view} send={send} selected={showNet ? 'net' : showMap ? 'map' : showNotes ? 'notes' : showTools ? 'tools' : market ? 'market' : char?.id} hidden={next.hidden}
        onSelect={(id) => { setPicked(id); setTab('sheet'); }} />
      <main className="sheet">
        {showNet ? <NetPage view={view} send={send} roll={roll} />
          : showMap ? <MapPage view={view} send={send} token={token} onDistance={(distance) => setNext((n) => ({ ...n, distance }))} />
          : showNotes ? <GmNotes text={view.gmNotes} send={send} />
          : showTools ? <GmTools view={view} send={send} />
          : market ? <PlayerMarket market={market} />
          : char ? <Sheet key={char.id} c={char} view={view} send={sendFromSheet} roll={roll} hidden={next.hidden} />
          : <div className="empty"><h2>No character yet</h2><p>Name one under Crew to get a blank sheet.</p></div>}
      </main>
      <Dice view={view} send={send} next={next} setNext={setNext} char={char} />
      <nav className="tabs" aria-label="Sections">
        {(['crew', 'sheet', 'dice'] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'crew' ? 'Crew' : t === 'sheet' ? 'Sheet' : 'Dice'}</button>
        ))}
      </nav>
    </div>
  );
}
