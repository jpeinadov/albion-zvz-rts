import type { BattleMap, MapObstacle } from './maps';
import type { Vec2 } from './types';
import { clampNum, dist } from './util';

/**
 * Navegación ligera sobre la rejilla del mapa con A* de 8 vecinos, suavizado por
 * visibilidad y caché de celdas bloqueadas por mapa/radio. Se usa para rodear
 * pilares, rocas y ruinas sin atravesarlos; no afecta a las reglas de combate.
 */
const CELL = 0.75;
const MAX_MARGIN = 0.6;

interface GridInfo {
  cols: number;
  rows: number;
  blocked: Uint8Array;
  w: number;
  h: number;
}

const gridCache = new Map<string, GridInfo>();

function pointBlocked(p: Vec2, obstacles: MapObstacle[], clearance: number): boolean {
  for (const o of obstacles) if (dist(p, o) < o.r + clearance) return true;
  return false;
}

function buildGrid(map: BattleMap, clearance: number): GridInfo {
  const key = map.id + ':' + Math.round(clearance * 20);
  const hit = gridCache.get(key);
  if (hit) return hit;
  const cols = Math.ceil(map.width / CELL);
  const rows = Math.ceil(map.height / CELL);
  const blocked = new Uint8Array(cols * rows);
  for (let ry = 0; ry < rows; ry++) {
    for (let cx = 0; cx < cols; cx++) {
      const p = { x: (cx + 0.5) * CELL, y: (ry + 0.5) * CELL };
      if (p.x < MAX_MARGIN || p.x > map.width - MAX_MARGIN || p.y < MAX_MARGIN || p.y > map.height - MAX_MARGIN) {
        blocked[ry * cols + cx] = 1;
      } else if (pointBlocked(p, map.obstacles, clearance)) {
        blocked[ry * cols + cx] = 1;
      }
    }
  }
  const info = { cols, rows, blocked, w: map.width, h: map.height };
  gridCache.set(key, info);
  return info;
}

/** Comprueba si el segmento recto entre dos puntos está libre de obstáculos (con margen). */
export function segmentClear(from: Vec2, to: Vec2, obstacles: MapObstacle[], clearance: number): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len2 = dx * dx + dy * dy;
  for (const o of obstacles) {
    const min = o.r + clearance;
    let t = len2 > 1e-9 ? ((o.x - from.x) * dx + (o.y - from.y) * dy) / len2 : 0;
    t = clampNum(t, 0, 1);
    const px = from.x + dx * t;
    const py = from.y + dy * t;
    if (Math.hypot(px - o.x, py - o.y) < min - 1e-4) return false;
  }
  return true;
}

function nearestCell(grid: GridInfo, pos: Vec2, preferFree = true): number {
  const cx0 = clampNum(Math.floor(pos.x / CELL), 0, grid.cols - 1);
  const cy0 = clampNum(Math.floor(pos.y / CELL), 0, grid.rows - 1);
  if (!preferFree || !grid.blocked[cy0 * grid.cols + cx0]) return cy0 * grid.cols + cx0;
  let best = -1;
  let bestD = Infinity;
  for (let r = 1; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx0 + dx;
        const y = cy0 + dy;
        if (x < 0 || y < 0 || x >= grid.cols || y >= grid.rows) continue;
        if (grid.blocked[y * grid.cols + x]) continue;
        const p = { x: (x + 0.5) * CELL, y: (y + 0.5) * CELL };
        const dd = dist(p, pos);
        if (dd < bestD) { bestD = dd; best = y * grid.cols + x; }
      }
    }
    if (best >= 0) break;
  }
  return best;
}

class MinHeap {
  private f: number[] = [];
  private v: number[] = [];
  get size(): number { return this.v.length; }
  push(f: number, v: number): void {
    this.f.push(f);
    this.v.push(v);
    let i = this.v.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[p] <= this.f[i]) break;
      [this.f[p], this.f[i]] = [this.f[i], this.f[p]];
      [this.v[p], this.v[i]] = [this.v[i], this.v[p]];
      i = p;
    }
  }
  pop(): number {
    const top = this.v[0];
    const lf = this.f.pop()!;
    const lv = this.v.pop()!;
    if (this.v.length) {
      this.f[0] = lf;
      this.v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.v.length && this.f[l] < this.f[m]) m = l;
        if (r < this.v.length && this.f[r] < this.f[m]) m = r;
        if (m === i) break;
        [this.f[m], this.f[i]] = [this.f[i], this.f[m]];
        [this.v[m], this.v[i]] = [this.v[i], this.v[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Calcula una ruta desde `from` hasta `to` rodeando obstáculos. Devuelve los
 * waypoints (sin incluir `from`, incluyendo el destino o el punto libre más
 * cercano), o `null` si no hay ruta. Si la línea recta está libre devuelve [to].
 */
export function findPath(map: BattleMap, from: Vec2, to: Vec2, unitRadius: number): Vec2[] | null {
  const clearance = Math.max(0.05, unitRadius - 0.03);
  const budget = 2500;
  const out: Vec2[] = [];

  // 1) Salida directa si no hay obstáculos intermedios.
  if (segmentClear(from, to, map.obstacles, clearance)) {
    return [{ x: to.x, y: to.y }];
  }

  const grid = buildGrid(map, clearance);
  const start = nearestCell(grid, from, true);
  const goal = nearestCell(grid, to, true);
  if (start < 0 || goal < 0) return null;
  const { cols, rows, blocked } = grid;
  const n = cols * rows;
  const gScore = new Float32Array(n);
  gScore.fill(Infinity);
  const came = new Int32Array(n);
  came.fill(-1);
  const closed = new Uint8Array(n);
  const heap = new MinHeap();
  const cellPos = (idx: number): Vec2 => ({ x: (idx % cols + 0.5) * CELL, y: (Math.floor(idx / cols) + 0.5) * CELL });
  const h = (idx: number): number => {
    const p = cellPos(idx);
    return Math.hypot(p.x - to.x, p.y - to.y);
  };
  gScore[start] = 0;
  heap.push(h(start), start);
  let expanded = 0;
  let found = false;
  while (heap.size && expanded < budget) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;
    if (cur === goal) { found = true; break; }
    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (blocked[ni] || closed[ni]) continue;
        // Evita atravesar esquinas en diagonal.
        if (dx && dy && (blocked[cy * cols + nx] || blocked[ny * cols + cx])) continue;
        const stepCost = dx && dy ? Math.SQRT2 : 1;
        const ng = gScore[cur] + stepCost;
        if (ng < gScore[ni] - 1e-6) {
          gScore[ni] = ng;
          came[ni] = cur;
          heap.push(ng + h(ni), ni);
        }
      }
    }
  }
  if (!found) return null;

  // 2) Reconstruir celdas y convertir a puntos del mundo.
  const cells: Vec2[] = [];
  let cur = goal;
  let guard = 0;
  while (cur >= 0 && guard++ < 500) {
    cells.push(cellPos(cur));
    if (cur === start) break;
    cur = came[cur];
  }
  cells.reverse();
  // Si el destino exacto es alcanzable desde la última celda, se añade.
  const last = cells[cells.length - 1];
  if (segmentClear(last, to, map.obstacles, clearance) && !pointBlocked(to, map.obstacles, clearance)) cells.push({ x: to.x, y: to.y });

  // 3) Suavizado por visibilidad: saltar waypoints intermedios si hay línea libre.
  let anchor: Vec2 = from;
  let i = 0;
  while (i < cells.length) {
    let far = i;
    for (let j = cells.length - 1; j > i; j--) {
      if (segmentClear(anchor, cells[j], map.obstacles, clearance)) { far = j; break; }
    }
    const next = cells[far];
    if (out.length && dist(out[out.length - 1], next) < 0.05) { anchor = next; i = far + 1; continue; }
    out.push({ ...next });
    anchor = next;
    i = far + 1;
    if (out.length > 60) break;
  }
  return out.length ? out : null;
}

export { CELL as NAV_CELL };
