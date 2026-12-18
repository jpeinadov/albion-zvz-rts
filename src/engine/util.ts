import type { Vec2 } from './types';

export const arr = <T = any>(v: T | T[] | null | undefined): T[] =>
  v == null ? [] : Array.isArray(v) ? (v as T[]) : [v as T];

export function num(v: unknown, fallback = 0): number {
  if (v == null || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function baseNum(obj: any, key: string, fallback = 0): number {
  if (!obj) return fallback;
  return num(obj[key], fallback);
}

export function baseBool(obj: any, key: string, fallback = false): boolean {
  if (!obj) return fallback;
  const v = obj[key];
  if (v == null) return fallback;
  return v === true || v === 'true' || v === 'True' || v === '1';
}

export const dist2 = (a: Vec2, b: Vec2): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};
export const dist = (a: Vec2, b: Vec2): number => Math.sqrt(dist2(a, b));

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}
export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}
export function scale(a: Vec2, s: number): Vec2 {
  return { x: a.x * s, y: a.y * s };
}
export function len(a: Vec2): number {
  return Math.hypot(a.x, a.y);
}
export function norm(a: Vec2): Vec2 {
  const l = Math.hypot(a.x, a.y);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 1, y: 0 };
}
export function clampLen(a: Vec2, maxLen: number): Vec2 {
  const l = Math.hypot(a.x, a.y);
  if (l <= maxLen || l < 1e-9) return { x: a.x, y: a.y };
  return { x: (a.x / l) * maxLen, y: (a.y / l) * maxLen };
}
export function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}
export function angleOf(v: Vec2): number {
  return Math.atan2(v.y, v.x);
}
export function round(v: number, digits = 2): number {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

/** FNV-1a de 32 bits para semillas deterministas a partir de texto. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
