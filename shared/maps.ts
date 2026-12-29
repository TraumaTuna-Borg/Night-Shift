/** Map images are cut into tiles this many pixels wide, so fog changes only resend what changed. */
export const TILE = 512;
export const MAP_MAX = 4096;
export const METRES_PER_SQUARE = 2;

/** Origin is the top-left corner of square 0,0 in image pixels, at or just outside the edge. */
export interface Grid { size: number; ox: number; oy: number; cols: number; rows: number }
export interface Token { id: string; charId: string | null; name: string; x: number; y: number; size: number; hidden: boolean }
export interface GameMap {
  id: string; name: string; w: number; h: number; grid: Grid;
  /** One character per square, row by row: 1 is revealed. */
  fog: string;
  tokens: Token[];
  bytes: number;
  /** Signs tile addresses. Never sent to anyone. */
  secret: string;
}

export interface TokenView extends Token { kind: 'pc' | 'npc' | 'marker'; mine: boolean }
export interface MapView {
  id: string; name: string; w: number; h: number; grid: Grid;
  /** Address key for each tile, or null where nothing may be seen. */
  tiles: (string | null)[];
  tokens: TokenView[];
  /** Empty for players. */
  fog: string;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function makeGrid(w: number, h: number, size: number, ox = 0, oy = 0): Grid {
  const s = clamp(size, Math.max(w, h) / 100, Math.max(w, h));
  const wrap = (o: number) => { const m = ((o % s) + s) % s; return m === 0 ? 0 : m - s; };
  const x = wrap(ox);
  const y = wrap(oy);
  // The tiny allowance stops rounding from adding an empty row or column.
  return { size: s, ox: x, oy: y, cols: Math.max(1, Math.ceil((w - x) / s - 1e-6)), rows: Math.max(1, Math.ceil((h - y) / s - 1e-6)) };
}

/** Changes the grid, keeping fog and tokens over the same part of the picture. */
export function regrid(map: GameMap, grid: Grid): GameMap {
  const old = map.grid;
  const from = (i: number, o: number, oldO: number, max: number) => clamp(Math.floor((grid.size * (i + 0.5) + o - oldO) / old.size), 0, max - 1);
  let fog = '';
  for (let y = 0; y < grid.rows; y++) for (let x = 0; x < grid.cols; x++) {
    fog += map.fog[from(y, grid.oy, old.oy, old.rows) * old.cols + from(x, grid.ox, old.ox, old.cols)];
  }
  const to = (i: number, o: number, newO: number, max: number) => clamp(Math.floor((old.size * (i + 0.5) + o - newO) / grid.size), 0, max - 1);
  // A bigger square can cover several old ones. If any was hidden, it stays hidden.
  const cells = [...fog];
  for (let y = 0; y < old.rows; y++) for (let x = 0; x < old.cols; x++) {
    if (map.fog[y * old.cols + x] === '0') cells[to(y, old.oy, grid.oy, grid.rows) * grid.cols + to(x, old.ox, grid.ox, grid.cols)] = '0';
  }
  const tokens = map.tokens.map((t) => ({
    ...t, x: Math.min(to(t.x, old.ox, grid.ox, grid.cols), Math.max(0, grid.cols - t.size)), y: Math.min(to(t.y, old.oy, grid.oy, grid.rows), Math.max(0, grid.rows - t.size)),
  }));
  return { ...map, grid, fog: cells.join(''), tokens };
}

export function paintFog(map: GameMap, x0: number, y0: number, x1: number, y1: number, reveal: boolean): string {
  const { cols } = map.grid;
  const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [t, b] = [Math.min(y0, y1), Math.max(y0, y1)];
  return Array.from(map.fog, (c, i) => {
    const x = i % cols;
    const y = (i - x) / cols;
    return x >= l && x <= r && y >= t && y <= b ? (reveal ? '1' : '0') : c;
  }).join('');
}

export function tokenRevealed(map: GameMap, t: Token): boolean {
  for (let y = t.y; y < t.y + t.size; y++) for (let x = t.x; x < t.x + t.size; x++) {
    if (x < map.grid.cols && y < map.grid.rows && map.fog[y * map.grid.cols + x] === '1') return true;
  }
  return false;
}

/** Counted in squares, with a diagonal step the same as a straight one. */
export function distanceMetres(a: Pick<Token, 'x' | 'y' | 'size'>, b: Pick<Token, 'x' | 'y' | 'size'>): number {
  const gap = (p: number, ps: number, q: number, qs: number) => Math.max(0, q - (p + ps - 1), p - (q + qs - 1));
  return METRES_PER_SQUARE * Math.max(gap(a.x, a.size, b.x, b.size), gap(a.y, a.size, b.y, b.size));
}

export const tileColumns = (w: number) => Math.ceil(w / TILE);
export const tileCount = (w: number, h: number) => tileColumns(w) * Math.ceil(h / TILE);
export function tileRect(w: number, h: number, i: number) {
  const left = (i % tileColumns(w)) * TILE;
  const top = Math.floor(i / tileColumns(w)) * TILE;
  return { left, top, width: Math.min(TILE, w - left), height: Math.min(TILE, h - top) };
}

/** Hidden squares touching a tile, as rectangles in tile pixels. Rounded outward so no sliver shows. */
export function hiddenIn(map: Pick<GameMap, 'w' | 'h' | 'grid' | 'fog'>, i: number): { rects: { x: number; y: number; w: number; h: number }[]; all: boolean } {
  const t = tileRect(map.w, map.h, i);
  const g = map.grid;
  const span = (start: number, length: number, o: number, max: number) =>
    [clamp(Math.floor((start - o) / g.size), 0, max - 1), clamp(Math.ceil((start + length - o) / g.size) - 1, 0, max - 1)];
  const [x0, x1] = span(t.left, t.width, g.ox, g.cols);
  const [y0, y1] = span(t.top, t.height, g.oy, g.rows);
  const rects = [];
  let all = true;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (map.fog[y * g.cols + x] === '1') { all = false; continue; }
    const left = Math.max(0, Math.floor(g.ox + x * g.size - t.left));
    const top = Math.max(0, Math.floor(g.oy + y * g.size - t.top));
    const right = Math.min(t.width, Math.ceil(g.ox + (x + 1) * g.size - t.left));
    const bottom = Math.min(t.height, Math.ceil(g.oy + (y + 1) * g.size - t.top));
    if (right > left && bottom > top) rects.push({ x: left, y: top, w: right - left, h: bottom - top });
  }
  return { rects, all };
}
