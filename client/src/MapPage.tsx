import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { distanceMetres, tileRect, type MapView, type TokenView } from '../../shared/maps.ts';
import type { RoomView } from '../../shared/types.ts';
import { NumField, TextField } from './fields.tsx';
import type { Send } from './Room.tsx';

type Tool = 'move' | 'reveal' | 'hide';
interface Cell { x: number; y: number }
type Drag =
  | { kind: 'token'; token: TokenView; grab: Cell; start: { x: number; y: number }; at: Cell; moved: boolean }
  | { kind: 'fog'; from: Cell; to: Cell }
  | { kind: 'pan'; x: number; y: number; left: number; top: number; moved: boolean };

export function MapPage({ view, send, token, onDistance }: { view: RoomView; send: Send; token: string; onDistance: (metres: number) => void }) {
  const { map, me } = view;
  const [tool, setTool] = useState<Tool>('move');
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<() => Cell>(() => () => ({ x: 0, y: 0 }));
  return (
    <div className="map-page">
      {me.isGm && <GmBar view={view} send={send} token={token} tool={tool} setTool={setTool} center={center} />}
      {map ? <Board key={map.id} view={view} map={map} send={send} tool={me.isGm ? tool : 'move'} zoom={zoom} setZoom={setZoom} onDistance={onDistance} onCenter={setCenter} />
        : <div className="empty"><h2>No maps yet</h2><p>Upload a picture you have the right to use. JPEG, PNG or WebP, up to 25 MB.</p></div>}
    </div>
  );
}

function GmBar({ view, send, token, tool, setTool, center }: {
  view: RoomView; send: Send; token: string; tool: Tool; setTool: (t: Tool) => void; center: () => Cell;
}) {
  const { map, maps } = view;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [marker, setMarker] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const shown = maps.find((m) => m.id === map?.id)?.shown ?? false;
  const waiting = view.characters.filter((c) => !map?.tokens.some((t) => t.charId === c.id));

  const upload = async (f: File) => {
    setBusy(true);
    setError('');
    try {
      const name = f.name.replace(/\.[^.]+$/, '');
      const res = await fetch(`/api/rooms/${view.code}/maps?name=${encodeURIComponent(name)}`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: f,
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "The map wasn't uploaded. Try again.");
    } catch { setError("The map wasn't uploaded. Check your connection and try again."); }
    setBusy(false);
  };
  const add = (charId: string | null, name: string) => map && send({ type: 'token.add', mapId: map.id, charId, name, ...center() });
  const fogAll = (reveal: boolean) => { if (map) void send({ type: 'map.fog', id: map.id, x0: 0, y0: 0, x1: 999, y1: 999, reveal }); };

  return (
    <div className="map-bar">
      <div className="buttons">
        {maps.length > 0 && (
          <select aria-label="Open map" value={map?.id ?? ''} onChange={(e) => send({ type: 'map.open', id: e.target.value })}>
            {maps.map((m) => <option key={m.id} value={m.id}>{m.name}{m.shown ? ' (shown)' : ''}</option>)}
          </select>
        )}
        <input ref={file} type="file" hidden aria-label="Map picture" accept="image/jpeg,image/png,image/webp"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
        <button className={map ? '' : 'primary'} disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Uploading…' : 'Upload map'}</button>
        {map && <label className="tick"><input type="checkbox" checked={shown} onChange={(e) => send({ type: 'map.show', id: e.target.checked ? map.id : null })} />Show to players</label>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {map && (
        <div className="buttons">
          {(['move', 'reveal', 'hide'] as const).map((t) => (
            <button key={t} aria-pressed={tool === t} onClick={() => setTool(t)}>{t === 'move' ? 'Move' : t === 'reveal' ? 'Reveal' : 'Hide'}</button>
          ))}
          {tool !== 'move' && <button onClick={() => fogAll(tool === 'reveal')}>{tool === 'reveal' ? 'Reveal all' : 'Hide all'}</button>}
          <select aria-label="Add a character to the map" value="" onChange={(e) => add(e.target.value, '')}>
            <option value="" disabled>Add token…</option>
            {waiting.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <form className="add" onSubmit={async (e) => { e.preventDefault(); if (marker.trim() && (await add(null, marker))?.ok) setMarker(''); }}>
            <input aria-label="Marker name" placeholder="Marker, like Door" maxLength={40} value={marker} onChange={(e) => setMarker(e.target.value)} />
            <button>Add</button>
          </form>
        </div>
      )}
      {map && <MapSettings key={map.id} map={map} send={send} />}
    </div>
  );
}

function MapSettings({ map, send }: { map: MapView; send: Send }) {
  const across = map.w / map.grid.size;
  const set = (p: { across?: number; ox?: number; oy?: number }) => send({ type: 'map.grid', id: map.id, across, ox: map.grid.ox, oy: map.grid.oy, ...p });
  const text = String(Math.round(across * 100) / 100);
  return (
    <details>
      <summary>Grid and map settings</summary>
      <div className="map-settings">
        <TextField label="Map name" max={60} value={map.name} onSave={(name) => send({ type: 'map.rename', id: map.id, name })} />
        <TextField label="Squares across" max={6} value={text} onSave={(v) => { const n = Number(v); return set({ across: n > 0 ? n : across }); }} />
        <NumField label="Shift right (px)" min={-999} value={Math.round(map.grid.ox)} onSave={(ox) => set({ ox })} />
        <NumField label="Shift down (px)" min={-999} value={Math.round(map.grid.oy)} onSave={(oy) => set({ oy })} />
        <button className="danger" onClick={() => { if (confirm(`Delete the map ${map.name}? This can't be undone.`)) void send({ type: 'map.delete', id: map.id }); }}>Delete map</button>
      </div>
      <p className="muted">One square is 2 m. Match the squares to the grid drawn on your map, if it has one.</p>
    </details>
  );
}

function Board({ view, map, send, tool, zoom, setZoom, onDistance, onCenter }: {
  view: RoomView; map: MapView; send: Send; tool: Tool; zoom: number; setZoom: (z: number) => void;
  onDistance: (metres: number) => void; onCenter: (f: () => () => Cell) => void;
}) {
  const { me, tracker } = view;
  const { grid } = map;
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dropped, setDropped] = useState<{ id: string } & Cell | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [used, setUsed] = useState(false);

  useLayoutEffect(() => {
    const el = frame.current!;
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const z = ((width || 600) / map.w) * zoom;

  // New tokens land in the middle of what the GM is looking at.
  useEffect(() => {
    onCenter(() => () => {
      const el = frame.current;
      if (!el) return { x: 0, y: 0 };
      const at = (scroll: number, client: number, total: number, o: number, max: number) =>
        Math.max(0, Math.min(max - 1, Math.floor(((scroll + Math.min(client, total) / 2) / z - o) / grid.size)));
      return { x: at(el.scrollLeft, el.clientWidth, map.w * z, grid.ox, grid.cols), y: at(el.scrollTop, el.clientHeight, map.h * z, grid.oy, grid.rows) };
    });
  }, [z, grid, map.w, map.h, onCenter]);

  const cellAt = (e: PointerEvent): Cell => {
    const r = stage.current!.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / z - grid.ox) / grid.size), y: Math.floor(((e.clientY - r.top) / z - grid.oy) / grid.size) };
  };
  const inside = (c: Cell): Cell => ({ x: Math.max(0, Math.min(grid.cols - 1, c.x)), y: Math.max(0, Math.min(grid.rows - 1, c.y)) });
  const canMove = (t: TokenView) => me.isGm || t.mine;

  const tap = (id: string) => {
    setUsed(false);
    if (!from) setFrom(id);
    else if (from === id) { setFrom(to); setTo(null); }
    else setTo(to === id ? null : id);
  };
  const move = async (t: TokenView, c: Cell) => {
    const at = { x: Math.max(0, Math.min(grid.cols - t.size, c.x)), y: Math.max(0, Math.min(grid.rows - t.size, c.y)) };
    if (at.x === t.x && at.y === t.y) return;
    setUsed(false);
    setDropped({ id: t.id, ...at }); // stay put until the server confirms
    await send({ type: 'token.move', mapId: map.id, id: t.id, ...at });
    setDropped((d) => (d?.id === t.id && d.x === at.x && d.y === at.y ? null : d));
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || drag) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-token]');
    const t = el && map.tokens.find((x) => x.id === el.dataset.token);
    const cell = cellAt(e);
    if (tool !== 'move') setDrag({ kind: 'fog', from: inside(cell), to: inside(cell) });
    else if (t) setDrag({ kind: 'token', token: t, grab: { x: cell.x - t.x, y: cell.y - t.y }, start: { x: e.clientX, y: e.clientY }, at: { x: t.x, y: t.y }, moved: false });
    else if (e.pointerType === 'mouse') setDrag({ kind: 'pan', x: e.clientX, y: e.clientY, left: frame.current!.scrollLeft, top: frame.current!.scrollTop, moved: false });
    else return; // fingers scroll the map natively
    stage.current!.setPointerCapture(e.pointerId);
  };
  const motion = (e: PointerEvent) => {
    if (!drag) return;
    const cell = cellAt(e);
    if (drag.kind === 'fog') setDrag({ ...drag, to: inside(cell) });
    else if (drag.kind === 'pan') {
      frame.current!.scrollLeft = drag.left - (e.clientX - drag.x);
      frame.current!.scrollTop = drag.top - (e.clientY - drag.y);
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) setDrag({ ...drag, moved: true });
    } else {
      const moved = drag.moved || Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) > 5;
      if (moved) setDrag({ ...drag, moved, at: canMove(drag.token) ? { x: cell.x - drag.grab.x, y: cell.y - drag.grab.y } : drag.at });
    }
  };
  const up = () => {
    if (!drag) return;
    setDrag(null);
    if (drag.kind === 'fog') void send({ type: 'map.fog', id: map.id, x0: drag.from.x, y0: drag.from.y, x1: drag.to.x, y1: drag.to.y, reveal: tool === 'reveal' });
    else if (drag.kind === 'token') { if (drag.moved && canMove(drag.token)) void move(drag.token, drag.at); else if (!drag.moved) tap(drag.token.id); }
    else if (!drag.moved) { setFrom(null); setTo(null); }
  };

  const a = map.tokens.find((t) => t.id === from);
  const b = map.tokens.find((t) => t.id === to);
  const metres = a && b ? distanceMetres(a, b) : null;
  const box = (x: number, y: number, w: number, h: number) => ({ left: (grid.ox + x * grid.size) * z, top: (grid.oy + y * grid.size) * z, width: w * grid.size * z, height: h * grid.size * z });

  return (
    <>
      <div className="map-info">
        <span role="status">
          {a && b ? <><b>{a.name}</b> to <b>{b.name}</b>: {metres} m</> : a ? <><b>{a.name}</b>. Tap another token to measure.</> : me.isGm ? 'Tap a token to select it.' : 'Drag your token to move. Tap two tokens to measure.'}
        </span>
        {metres !== null && <button disabled={used} onClick={() => { onDistance(metres); setUsed(true); }}>{used ? 'Distance set' : 'Use for next attack'}</button>}
        {me.isGm && a && !b && <>
          <button onClick={() => send({ type: 'token.set', mapId: map.id, id: a.id, hidden: !a.hidden })}>{a.hidden ? 'Show token' : 'Hide token'}</button>
          <select aria-label="Token size" value={a.size} onChange={(e) => send({ type: 'token.set', mapId: map.id, id: a.id, size: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}×{n}</option>)}
          </select>
          <button onClick={() => { void send({ type: 'token.remove', mapId: map.id, id: a.id }); setFrom(null); }}>Remove token</button>
        </>}
        <span className="buttons zoom">
          <button aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(zoom / 1.5)}>−</button>
          <button onClick={() => setZoom(1)}>Fit</button>
          <button aria-label="Zoom in" disabled={zoom >= 7} onClick={() => setZoom(zoom * 1.5)}>+</button>
        </span>
      </div>
      <div className="map-frame" ref={frame}>
        <div className={`stage tool-${tool}`} ref={stage} style={{ width: map.w * z, height: map.h * z }}
          onPointerDown={down} onPointerMove={motion} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
          {map.tiles.map((key, i) => {
            if (!key) return null;
            const t = tileRect(map.w, map.h, i);
            const left = Math.round(t.left * z);
            const top = Math.round(t.top * z);
            return <img key={i} alt="" draggable={false} src={`/api/tiles/${view.code}/${map.id}/${i}/${key}`}
              style={{ left, top, width: Math.round((t.left + t.width) * z) - left, height: Math.round((t.top + t.height) * z) - top }} />;
          })}
          <div className="grid" style={{ backgroundSize: `${grid.size * z}px ${grid.size * z}px`, backgroundPosition: `${grid.ox * z}px ${grid.oy * z}px` }} />
          {map.fog && <Fog map={map} style={box(0, 0, grid.cols, grid.rows)} />}
          {map.tokens.map((t) => {
            const at = drag?.kind === 'token' && drag.moved && drag.token.id === t.id ? drag.at : dropped?.id === t.id ? dropped : t;
            const r = box(at.x, at.y, t.size, t.size);
            return (
              <button key={t.id} data-token={t.id} style={{ ...r, fontSize: Math.max(9, r.width * 0.36) }} title={t.name}
                aria-label={`${t.name}${t.hidden ? ', hidden' : ''}`} aria-pressed={t.id === from || t.id === to}
                className={['token', t.kind, t.hidden && 'ghost', t.charId && t.charId === tracker.turn && 'turn', canMove(t) && 'movable'].filter(Boolean).join(' ')}
                onClick={(e) => { if (e.detail === 0) tap(t.id); }}
                onKeyDown={(e) => {
                  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                  if (step && canMove(t)) { e.preventDefault(); void move(t, { x: at.x + step[0], y: at.y + step[1] }); }
                }}>
                <span>{short(t.name)}</span>
              </button>
            );
          })}
          {drag?.kind === 'fog' && <div className="fog-box" style={box(Math.min(drag.from.x, drag.to.x), Math.min(drag.from.y, drag.to.y), Math.abs(drag.from.x - drag.to.x) + 1, Math.abs(drag.from.y - drag.to.y) + 1)} />}
        </div>
      </div>
    </>
  );
}

/** "Ganger 3" becomes "G3", "Vex" becomes "Ve". */
function short(name: string) {
  const words = name.trim().split(/\s+/);
  const number = words.length > 1 ? words.at(-1)!.match(/^\d+$/)?.[0] : undefined;
  if (number) return words[0][0].toUpperCase() + number;
  return words.length > 1 ? (words[0][0] + words[1][0]).toUpperCase() : name.slice(0, 2);
}

/** The GM's see-through view of what players can't see, one canvas pixel per square. */
function Fog({ map, style }: { map: MapView; style: React.CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { cols, rows } = map.grid;
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const pixels = ctx.createImageData(cols, rows);
    for (let i = 0; i < map.fog.length; i++) if (map.fog[i] === '0') pixels.data.set([16, 20, 31, 165], i * 4);
    ctx.putImageData(pixels, 0, 0);
  }, [map.fog, cols, rows]);
  return <canvas className="fog" ref={canvas} width={cols} height={rows} style={style} />;
}
