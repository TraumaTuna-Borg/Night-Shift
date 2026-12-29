import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { upgradeCharacter } from '../shared/rules.ts';
import type { Room } from './game.ts';

/** Each room is one JSON row, cached in memory once loaded. */
export function openStore(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)');
  const read = db.prepare('SELECT data FROM rooms WHERE code = ?');
  const write = db.prepare('INSERT INTO rooms VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET data = excluded.data, updated = excluded.updated');
  const cache = new Map<string, Room>();
  return {
    get(code: string): Room | null {
      const hit = cache.get(code);
      if (hit) return hit;
      const row = read.get(code) as { data: string } | undefined;
      if (!row) return null;
      const room = JSON.parse(row.data) as Room;
      room.characters = room.characters.map(upgradeCharacter);
      cache.set(code, room);
      return room;
    },
    save(room: Room) {
      write.run(room.code, JSON.stringify(room), Date.now());
      cache.set(room.code, room); // only once it is safely on disk
    },
    close: () => db.close(),
  };
}
