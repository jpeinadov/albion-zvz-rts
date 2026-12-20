import { items } from '../data';
import type {
  AbilityKey, BehaviorAnchor, BehaviorAnchorKind, SquadConfig, SquadKiteCycle, TeamId, UnitState, Vec2,
} from './types';
import type { World } from './world';
import { dist } from './util';

export const SQUAD_IDS = ['1', '2', '3', '4'] as const;
export const SQUAD_LABELS: Record<string, string> = { '1': 'Escuadrón 1', '2': 'Escuadrón 2', '3': 'Escuadrón 3', '4': 'Escuadrón 4' };
export const ANCHOR_KIND_LABELS: Record<BehaviorAnchorKind, string> = {
  none: 'Sin ancla', squad: 'Centro del escuadrón', unit: 'Seguir unidad', point: 'Punto fijo',
};
export const DEFAULT_CORE_KEYS: AbilityKey[] = ['q', 'w', 'e'];
const ABILITY_KEYS: AbilityKey[] = ['q', 'w', 'e', 'head', 'armor', 'shoes', 'potion'];
const ANCHOR_KINDS: BehaviorAnchorKind[] = ['none', 'squad', 'unit', 'point'];

const clamp = (value: unknown, fallback: number, min: number, max: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
};

export function sanitizeSquadId(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) raw = String(Math.round(raw));
  if (typeof raw === 'string' && (SQUAD_IDS as readonly string[]).includes(raw)) return raw;
  return '1';
}

export function defaultAnchor(): BehaviorAnchor {
  return { kind: 'none', radius: 8 };
}

export function sanitizeAnchor(raw: any, fallback: BehaviorAnchor = defaultAnchor()): BehaviorAnchor {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const kind: BehaviorAnchorKind = ANCHOR_KINDS.includes(raw.kind) ? raw.kind : fallback.kind;
  const radius = clamp(raw.radius, fallback.radius, 0.5, 60);
  if (kind === 'unit') {
    const slot = Number.isFinite(Number(raw.slot)) ? Math.max(0, Math.min(199, Math.round(Number(raw.slot)))) : 0;
    return { kind, radius, slot };
  }
  if (kind === 'point') {
    const x = Number.isFinite(Number(raw.x)) ? Math.round(Number(raw.x) * 10) / 10 : 0;
    const y = Number.isFinite(Number(raw.y)) ? Math.round(Number(raw.y) * 10) / 10 : 0;
    return { kind, radius, x, y };
  }
  return { kind, radius };
}

export function defaultKiteCycle(): SquadKiteCycle {
  return {
    enabled: false,
    retreatBelowPct: 50,
    engageAbovePct: 85,
    regroupPct: 80,
    rallyRadius: 6,
    maxRetreatSec: 0,
    coreKeys: DEFAULT_CORE_KEYS.slice(),
  };
}

export function sanitizeKiteCycle(raw: any): SquadKiteCycle {
  const base = defaultKiteCycle();
  if (!raw || typeof raw !== 'object') return base;
  const retreatBelowPct = clamp(raw.retreatBelowPct, base.retreatBelowPct, 0, 100);
  const engageAbovePct = Math.max(retreatBelowPct, clamp(raw.engageAbovePct, base.engageAbovePct, 0, 100));
  const rawKeys: unknown[] = Array.isArray(raw.coreKeys) ? raw.coreKeys : base.coreKeys;
  const coreKeys: AbilityKey[] = [];
  for (const k of rawKeys) {
    if (typeof k === 'string' && (ABILITY_KEYS as string[]).includes(k) && !coreKeys.includes(k as AbilityKey)) coreKeys.push(k as AbilityKey);
  }
  return {
    enabled: raw.enabled === true,
    retreatBelowPct,
    engageAbovePct,
    regroupPct: clamp(raw.regroupPct, base.regroupPct, 0, 100),
    rallyRadius: clamp(raw.rallyRadius, base.rallyRadius, 1, 30),
    maxRetreatSec: clamp(raw.maxRetreatSec, base.maxRetreatSec, 0, 180),
    coreKeys: coreKeys.length ? coreKeys : base.coreKeys.slice(),
  };
}

export function defaultSquadConfig(id: string): SquadConfig {
  return { id: sanitizeSquadId(id), name: SQUAD_LABELS[sanitizeSquadId(id)], kiteCycle: defaultKiteCycle() };
}

export function defaultSquadConfigs(): SquadConfig[] {
  return SQUAD_IDS.map((id) => defaultSquadConfig(id));
}

export function cloneSquadConfig(config: SquadConfig): SquadConfig {
  return JSON.parse(JSON.stringify(config)) as SquadConfig;
}

export function cloneSquadConfigs(list: SquadConfig[]): SquadConfig[] {
  return list.map(cloneSquadConfig);
}

export function sanitizeSquadConfig(raw: any, index = 0): SquadConfig {
  const fallback = defaultSquadConfig(SQUAD_IDS[index] ?? '1');
  const id = typeof raw?.id === 'string' && (SQUAD_IDS as readonly string[]).includes(raw.id)
    ? raw.id : fallback.id;
  const defaultForId = defaultSquadConfig(id);
  const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 48) : defaultForId.name;
  return { id, name, kiteCycle: sanitizeKiteCycle(raw?.kiteCycle) };
}

/** Devuelve siempre los 4 escuadrones, fusionando los datos guardados por id. */
export function sanitizeSquadConfigs(raw: unknown): SquadConfig[] {
  const out = defaultSquadConfigs();
  if (!Array.isArray(raw)) return out;
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const id = typeof (entry as any).id === 'string' ? (entry as any).id : '';
    const idx = (SQUAD_IDS as readonly string[]).indexOf(id);
    if (idx >= 0) out[idx] = sanitizeSquadConfig(entry, idx);
  }
  return out;
}

export function squadConfigFor(world: World, team: TeamId, squadId: string): SquadConfig {
  const id = sanitizeSquadId(squadId);
  const list = world.squadConfigs?.[team];
  return list?.find((s) => s.id === id) ?? defaultSquadConfig(id);
}

export function squadMembers(world: World, team: TeamId, squadId: string): UnitState[] {
  const id = sanitizeSquadId(squadId);
  return world.units.filter((u) => u.team === team && u.squadId === id);
}

export function squadAliveMembers(world: World, team: TeamId, squadId: string): UnitState[] {
  return squadMembers(world, team, squadId).filter((u) => u.alive);
}

/** Líder del escuadrón: primera unidad viva en orden de ranura (determinista). */
export function squadLeader(world: World, team: TeamId, squadId: string): UnitState | undefined {
  return squadAliveMembers(world, team, squadId)[0];
}

export function centroidOf(units: UnitState[]): Vec2 | null {
  if (!units.length) return null;
  let x = 0; let y = 0;
  for (const u of units) { x += u.pos.x; y += u.pos.y; }
  return { x: x / units.length, y: y / units.length };
}

export function squadCenter(world: World, team: TeamId, squadId: string): Vec2 {
  const own = centroidOf(squadAliveMembers(world, team, squadId));
  if (own) return own;
  const teamAlive = centroidOf(world.units.filter((u) => u.team === team && u.alive));
  return teamAlive ?? { x: world.map.width / 2, y: world.map.height / 2 };
}

/** Unidad con rol sanador (por arma) dentro de un escuadrón; usada para escolta y anclas de reserva. */
function isHealerUnit(unit: UnitState): boolean {
  const branch = items.weapons[unit.build.weapon]?.branch ?? '';
  return branch.startsWith('holy') || branch.startsWith('nature');
}

function isTankUnit(unit: UnitState): boolean {
  const branch = items.weapons[unit.build.weapon]?.branch ?? '';
  return (branch === 'hammer' || branch === 'mace') && unit.stats.armorClass === 'plate';
}

/** % de habilidades clave listas de una unidad (0..100). Sin habilidades clave equipadas cuenta como 100 %. */
export function unitCoreReadyPct(unit: UnitState, keys: AbilityKey[], now = 0): number {
  let ready = 0; let total = 0;
  for (const key of keys) {
    const ab = unit.abilities?.[key];
    if (!ab || !ab.spellId) continue;
    total++;
    const combo = ab.combo && now + 1e-6 <= ab.combo.expiresAt ? ab.combo : null;
    const cooling = !combo && ab.cooldown.remaining > 0.05;
    if (!cooling && !unit.casting) ready++;
  }
  return total ? (ready / total) * 100 : 100;
}

/** % agregado de habilidades clave listas del escuadrón (media ponderada por habilidades disponibles). */
export function squadReadyPct(world: World, team: TeamId, squadId: string, keys: AbilityKey[]): number {
  let ready = 0; let total = 0;
  for (const unit of squadAliveMembers(world, team, squadId)) {
    for (const key of keys) {
      const ab = unit.abilities?.[key];
      if (!ab || !ab.spellId) continue;
      total++;
      const cooling = !(ab.combo && ab.combo.expiresAt > world.time) && ab.cooldown.remaining > 0.05;
      if (!cooling && !unit.casting) ready++;
    }
  }
  return total ? (ready / total) * 100 : 100;
}

/** % de unidades vivas del escuadrón dentro del radio de reagrupamiento respecto al líder. */
export function squadGroupedPct(world: World, team: TeamId, squadId: string, radius: number, center?: Vec2): number {
  const alive = squadAliveMembers(world, team, squadId);
  if (!alive.length) return 0;
  const leader = alive[0];
  const ref = center ?? leader.pos;
  let grouped = 0;
  for (const u of alive) {
    if (u.id === leader.id || dist(u.pos, ref) <= radius + 0.25) grouped++;
  }
  return (grouped / alive.length) * 100;
}

export interface ResolvedAnchor {
  pos: Vec2;
  /** Unidad seguida cuando kind === 'unit' y sigue viva. */
  targetId?: string;
  /** true si se usó la reserva (siguiente tanque/sanador del escuadrón o centro). */
  fallback: boolean;
}

export function resolveAnchor(world: World, unit: UnitState): ResolvedAnchor | null {
  const a = unit.anchor;
  if (!a || a.kind === 'none') return null;
  if (a.kind === 'squad') return { pos: squadCenter(world, unit.team, unit.squadId), fallback: false };
  if (a.kind === 'point') {
    return { pos: world.clampToMap({ x: a.x ?? 0, y: a.y ?? 0 }), fallback: false };
  }
  if (a.kind === 'unit') {
    const own = world.units.filter((u) => u.team === unit.team);
    const target = own[a.slot ?? 0];
    if (target && target.alive && target.id !== unit.id) {
      return { pos: { ...target.pos }, targetId: target.id, fallback: false };
    }
    const siblings = squadAliveMembers(world, unit.team, unit.squadId).filter((u) => u.id !== unit.id);
    const tank = siblings.find(isTankUnit);
    if (tank) return { pos: { ...tank.pos }, targetId: tank.id, fallback: true };
    const healer = siblings.find(isHealerUnit);
    if (healer) return { pos: { ...healer.pos }, targetId: healer.id, fallback: true };
    return { pos: squadCenter(world, unit.team, unit.squadId), fallback: true };
  }
  return null;
}

export function anchorDistance(world: World, unit: UnitState): number {
  const resolved = resolveAnchor(world, unit);
  if (!resolved) return 0;
  return dist(unit.pos, resolved.pos);
}
