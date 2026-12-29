import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server } from 'socket.io';
import type { Action } from '../shared/types.ts';
import { act, MAP_LIMIT, viewFor, type Room } from './game.ts';
import { MapError, openMapFiles } from './maps.ts';
import { openStore } from './store.ts';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const MEMBER_LIMIT = 20;

/** Allows `max` hits per key in each window. */
function limiter(max: number, windowMs: number) {
  let hits = new Map<string, number>();
  setInterval(() => { hits = new Map(); }, windowMs).unref();
  return (key: string) => { const n = (hits.get(key) ?? 0) + 1; hits.set(key, n); return n <= max; };
}

export interface AppOptions { staticDir?: string; trustProxy?: boolean; storageProblem?: string | null; mapLimitMb?: number }

export function createApp(dbFile: string, { staticDir, trustProxy, storageProblem, mapLimitMb = 300 }: AppOptions = {}) {
  const store = openStore(dbFile);
  const files = openMapFiles(dbFile === ':memory:' ? mkdtempSync(join(tmpdir(), 'night-shift-maps-')) : join(dirname(dbFile), 'maps'), mapLimitMb * 1024 * 1024);
  const app = express();
  const http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 250_000 });

  if (trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    next();
  });
  // Tile addresses are long, unguessable and change with the fog, so they need no sign-in and can be cached.
  app.get('/api/tiles/:code/:map/:tile/:key', async (req, res) => {
    const map = store.get(req.params.code)?.maps?.find((m) => m.id === req.params.map);
    const image = map && (await files.tile(map, Number(req.params.tile), req.params.key));
    if (!image) return void res.status(404).json({ error: 'Not found.' });
    res.set('Cache-Control', 'private, max-age=31536000, immutable').type('webp').send(image);
  });

  const mayUpload = limiter(10, 60_000);
  app.post('/api/rooms/:code/maps', (req, res, next) => {
    const token = req.get('authorization')?.replace(/^Bearer /, '') ?? '';
    const room = store.get(req.params.code);
    if (!room?.members.some((m) => m.isGm && m.tokenHash === hash(token))) return void res.status(403).json({ error: 'Only the GM can add maps.' });
    if ((room.maps?.length ?? 0) >= MAP_LIMIT) return void res.status(409).json({ error: `A room can hold ${MAP_LIMIT} maps. Delete one first.` });
    if (!mayUpload(room.code)) return void res.status(429).json({ error: 'Too many uploads. Wait a minute.' });
    next();
  }, express.raw({ type: () => true, limit: '25mb' }), async (req, res) => {
    const name = clean(req.query.name, 60) || 'Map';
    if (!Buffer.isBuffer(req.body)) return void res.status(400).json({ error: "That picture couldn't be read." });
    let map;
    try { map = await files.add(req.body, name); } catch (e) {
      if (e instanceof MapError) return void res.status(400).json({ error: e.message });
      throw e;
    }
    // The room may have changed while the picture was being cut.
    const room = store.get(String(req.params.code))!;
    if ((room.maps?.length ?? 0) >= MAP_LIMIT) { files.remove(map); return void res.status(409).json({ error: 'This room is full of maps.' }); }
    const next = { ...room, maps: [...(room.maps ?? []), map], gmMap: map.id };
    try { store.save(next); } catch (e) { files.remove(map); throw e; }
    broadcast(next);
    res.status(201).json({ id: map.id });
  });
  app.use(express.json({ limit: '10kb' }));

  const addMember = (room: Room, name: string, isGm: boolean) => {
    const token = randomBytes(24).toString('base64url');
    const next = { ...room, members: [...room.members, { id: randomUUID(), name, isGm, tokenHash: hash(token) }] };
    store.save(next);
    broadcast(next);
    return token;
  };

  const allowed = limiter(120, 60_000);
  app.use('/api', (req, res, next) => {
    if (allowed(req.ip ?? '')) next(); else res.status(429).json({ error: 'Too many requests. Wait a minute.' });
  });
  const mayCreate = limiter(20, 60_000);
  app.get('/api/health', (_req, res) => void res.json({ ok: true, storage: storageProblem ? 'missing' : 'ready' }));
  app.post('/api/rooms', (req, res) => {
    if (storageProblem) return void res.status(503).json({ error: storageProblem });
    if (!mayCreate(req.ip ?? '')) return void res.status(429).json({ error: 'Too many new rooms. Wait a minute.' });
    const name = clean(req.body?.name, 40);
    const roomName = clean(req.body?.roomName, 60);
    if (!name || !roomName) return void res.status(400).json({ error: 'Enter your name and a campaign name.' });
    let code = newCode();
    while (store.get(code)) code = newCode();
    const room: Room = { code, name: roomName, members: [], characters: [], tracker: { round: 0, turn: null, entries: [] }, log: [] };
    res.status(201).json({ code, token: addMember(room, name, true) });
  });
  app.get('/api/rooms/:code', (req, res) => {
    const room = store.get(req.params.code.toUpperCase());
    if (!room) return void res.status(404).json({ error: 'No room has that code.' });
    res.json({ code: room.code, name: room.name });
  });
  app.post('/api/rooms/:code/join', (req, res) => {
    const room = store.get(req.params.code.toUpperCase());
    const name = clean(req.body?.name, 40);
    if (!room) return void res.status(404).json({ error: 'No room has that code.' });
    if (!name) return void res.status(400).json({ error: 'Enter your name.' });
    if (room.locked) return void res.status(403).json({ error: "This room isn't taking new players. Ask the GM to open it." });
    if (room.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
      return void res.status(409).json({ error: 'Someone in this room already uses that name. If it was you, open your personal link.' });
    }
    if (room.members.length >= MEMBER_LIMIT) return void res.status(409).json({ error: 'This room is full.' });
    const token = addMember(room, name, false);
    res.status(201).json({ code: room.code, token });
  });
  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found.' }));

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.use((_req, res) => res.sendFile(join(staticDir, 'index.html')));
  }

  // Four arguments mark this as Express's error handler.
  app.use((err: { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('Request failed', err);
    if (status === 413) return void res.status(413).json({ error: 'That file is too large. Keep it under 25 MB.' });
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : 'Bad request.' });
  });

  const socketsIn = (code: string) => [...io.sockets.sockets.values()].filter((s) => s.data.code === code && s.connected);
  function broadcast(room: Room) {
    const sockets = socketsIn(room.code);
    const online = new Set(sockets.map((s) => s.data.memberId as string));
    for (const s of sockets) {
      const me = room.members.find((m) => m.id === s.data.memberId);
      if (me) s.emit('state', viewFor(room, me, online));
      else { s.emit('removed'); s.disconnect(); }
    }
  }

  io.use((socket, next) => {
    const { code, token } = socket.handshake.auth as { code?: unknown; token?: unknown };
    const room = typeof code === 'string' ? store.get(code) : null;
    const me = typeof token === 'string' ? room?.members.find((m) => m.tokenHash === hash(token)) : undefined;
    if (!room || !me) return next(new Error('unauthorized'));
    socket.data.code = room.code;
    socket.data.memberId = me.id;
    next();
  });
  const actionAllowed = limiter(150, 10_000);
  io.on('connection', (socket) => {
    const code: string = socket.data.code;
    broadcast(store.get(code)!);
    socket.on('action', (action: Action, ack: unknown) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!actionAllowed(socket.data.memberId)) return reply({ ok: false, error: 'Slow down a moment.' });
      if (!action || typeof action !== 'object') return reply({ ok: false, error: 'Bad request.' });
      const before = store.get(code)!;
      const next = structuredClone(before);
      const me = next.members.find((m) => m.id === socket.data.memberId);
      if (!me) return reply({ ok: false, error: "You're no longer in this room." });
      try {
        const result = act(next, me, action);
        if (result.ok) {
          store.save(next);
          broadcast(next);
          if (action.type === 'map.delete') for (const m of before.maps ?? []) if (!next.maps?.some((x) => x.id === m.id)) files.remove(m);
        }
        reply(result);
      } catch (e) {
        console.error('Action failed', e);
        reply({ ok: false, error: 'Something went wrong on the server.' });
      }
    });
    socket.on('disconnect', () => broadcast(store.get(code)!));
  });

  return { http, close: async () => { await io.close(); store.close(); } };
}
