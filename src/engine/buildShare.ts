import { validateBuild } from './builds';
import type { Build } from './types';

/**
 * Códigos de build compartibles: texto corto con prefijo `AZR1.` y base64url.
 * Incluye todos los objetos y habilidades de la build; al importarlo se valida
 * contra el dataset T7 actual antes de devolverlo.
 */
const PREFIX = 'AZR1.';
const VERSION = 1;

interface CompactBuild {
  v: number;
  n?: string;
  w: string;
  o: string | null;
  h: string;
  a: string;
  s: string;
  c: string;
  p: string;
  f: string;
  /** Habilidades en orden: q,w,e,passive,headActive,headPassive,armorActive,armorPassive1,armorPassive2,shoesActive,shoesPassive */
  ab: Array<string | null>;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function encodeBuildCode(build: Build): string {
  const a = build.abilities;
  const compact: CompactBuild = {
    v: VERSION,
    ...(build.name ? { n: build.name.slice(0, 64) } : {}),
    w: build.weapon,
    o: build.offhand ?? null,
    h: build.head,
    a: build.armor,
    s: build.shoes,
    c: build.cape,
    p: build.potion,
    f: build.food,
    ab: [a.q, a.w, a.e, a.passive, a.headActive, a.headPassive, a.armorActive, a.armorPassive1, a.armorPassive2, a.shoesActive, a.shoesPassive],
  };
  return PREFIX + toBase64Url(JSON.stringify(compact));
}

export function decodeBuildCode(raw: string): Build {
  const cleaned = String(raw || '').replace(/\s+/g, '');
  const idx = cleaned.indexOf(PREFIX);
  if (idx < 0) throw new Error('El código no tiene el formato AZR1. (debe empezar por AZR1.).');
  const payload = cleaned.slice(idx + PREFIX.length);
  if (!payload) throw new Error('El código de build está vacío.');
  let compact: CompactBuild;
  try {
    compact = JSON.parse(fromBase64Url(payload)) as CompactBuild;
  } catch {
    throw new Error('El código de build está corrupto o incompleto.');
  }
  if (!compact || compact.v !== VERSION || !Array.isArray(compact.ab) || compact.ab.length !== 11) {
    throw new Error('El código usa una versión o formato no compatible.');
  }
  const keys = ['q', 'w', 'e', 'passive', 'headActive', 'headPassive', 'armorActive', 'armorPassive1', 'armorPassive2', 'shoesActive', 'shoesPassive'] as const;
  const abilities = {} as Build['abilities'];
  for (let i = 0; i < keys.length; i++) {
    const v = compact.ab[i];
    (abilities as unknown as Record<string, string | null>)[keys[i]] = typeof v === 'string' && v ? v : null;
  }
  const build: Build = {
    name: typeof compact.n === 'string' && compact.n.trim() ? compact.n.trim().slice(0, 64) : 'Build importada',
    weapon: String(compact.w || ''),
    offhand: compact.o ? String(compact.o) : null,
    head: String(compact.h || ''),
    armor: String(compact.a || ''),
    shoes: String(compact.s || ''),
    cape: String(compact.c || ''),
    potion: String(compact.p || ''),
    food: String(compact.f || ''),
    abilities,
  };
  const errors = validateBuild(build).filter((i) => i.level === 'error');
  if (errors.length) throw new Error('La build del código no es válida: ' + errors[0].message);
  return build;
}
