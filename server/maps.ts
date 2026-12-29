import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { hiddenIn, makeGrid, MAP_MAX, tileCount, tileRect, type GameMap } from '../shared/maps.ts';

sharp.cache(false);
sharp.concurrency(1);

export class MapError extends Error {}

/** Address key for a tile. It changes with the fog over it, and can't be guessed. */
export function tileKey(map: GameMap, i: number, full: boolean): string | null {
  const { rects, all } = full ? { rects: [], all: false } : hiddenIn(map, i);
  if (all) return null;
  const mask = rects.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join(';');
  return createHmac('sha256', map.secret).update(`${i}|${mask}`).digest('base64url').slice(0, 22);
}
export const tileKeys = (map: GameMap, full: boolean) => Array.from({ length: tileCount(map.w, map.h) }, (_, i) => tileKey(map, i, full));

/** Keeps map pictures on disk next to the database, up to a total size. */
export function openMapFiles(dir: string, limitBytes: number) {
  mkdirSync(dir, { recursive: true });
  const folder = (id: string) => join(dir, id);
  let used = 0;
  for (const d of readdirSync(dir, { withFileTypes: true })) if (d.isDirectory()) for (const f of readdirSync(folder(d.name))) used += statSync(join(folder(d.name), f)).size;
  let queue: Promise<unknown> = Promise.resolve(); // one picture at a time, to keep memory low

  const cut = async (image: Buffer, name: string): Promise<GameMap> => {
    let raw;
    try {
      const picture = sharp(image, { limitInputPixels: 60_000_000 });
      const { format } = await picture.metadata();
      if (!['jpeg', 'png', 'webp'].includes(format ?? '')) throw new MapError('Use a JPEG, PNG or WebP picture.');
      raw = await picture.rotate().resize(MAP_MAX, MAP_MAX, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#10141f' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    } catch (e) {
      if (e instanceof MapError) throw e;
      throw new MapError(String(e).includes('pixel limit') ? 'That picture is too large. Keep it under 60 megapixels.' : "That picture couldn't be read.");
    }
    const { width: w, height: h, channels } = raw.info;
    if (w < 100 || h < 100) throw new MapError('That picture is too small for a map.');
    const tiles: Buffer[] = [];
    for (let i = 0; i < tileCount(w, h); i++) {
      tiles.push(await sharp(raw.data, { raw: { width: w, height: h, channels } }).extract(tileRect(w, h, i)).webp({ quality: 82 }).toBuffer());
    }
    const bytes = tiles.reduce((n, t) => n + t.length, 0);
    if (used + bytes > limitBytes) throw new MapError('The server has no room for more maps. Delete one first.');
    const id = randomUUID();
    used += bytes;
    try {
      await mkdir(folder(id));
      await Promise.all(tiles.map((t, i) => writeFile(join(folder(id), `${i}.webp`), t)));
    } catch (e) {
      used -= bytes;
      await rm(folder(id), { recursive: true, force: true });
      throw e;
    }
    const grid = makeGrid(w, h, w / 30);
    return { id, name, w, h, grid, fog: '0'.repeat(grid.cols * grid.rows), tokens: [], bytes, secret: randomBytes(24).toString('base64url') };
  };

  return {
    add(image: Buffer, name: string): Promise<GameMap> {
      const job = queue.then(() => cut(image, name));
      queue = job.catch(() => {});
      return job;
    },
    remove(map: GameMap) {
      if (!existsSync(folder(map.id))) return;
      rmSync(folder(map.id), { recursive: true, force: true });
      used -= map.bytes;
    },
    /** The tile for this key, blacked out where the fog says so. Null if the key isn't valid now. */
    async tile(map: GameMap, i: number, key: string): Promise<Buffer | null> {
      if (!Number.isInteger(i) || i < 0 || i >= tileCount(map.w, map.h)) return null;
      const full = key === tileKey(map, i, true);
      if (!full && key !== tileKey(map, i, false)) return null;
      const file = await readFile(join(folder(map.id), `${i}.webp`));
      if (full) return file;
      const { width, height } = tileRect(map.w, map.h, i);
      const boxes = hiddenIn(map, i).rects.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`).join('');
      const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" shape-rendering="crispEdges" fill="#10141f">${boxes}</svg>`);
      return sharp(file).composite([{ input: mask }]).webp({ quality: 82 }).toBuffer();
    },
  };
}
