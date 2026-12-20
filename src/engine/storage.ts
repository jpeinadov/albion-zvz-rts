import { MAPS } from './maps';
import { sanitizeBehaviorConfigs, sanitizeBehaviorProfile, validateBehaviorProfile } from './behavior';
import { sanitizeSquadConfigs } from './squad';
import { validateBuild } from './builds';
import type { BehaviorProfile, BossSpawnSpec, Build, Command, GameMode, GameRhythm, ObjectiveKind, SquadConfig, UnitBehaviorConfig } from './types';

/**
 * Persistencia local (localStorage) y validación de equipos, builds y replays.
 * Los datos guardados se revalidan siempre contra el dataset T7 al cargarlos:
 * una build con ranuras incoherentes o habilidades no soportadas se rechaza.
 */

export const TEAM_STORAGE_KEY = 'albion-zvz-teams-v1';
export const BUILD_STORAGE_KEY = 'albion-zvz-builds-v1';
export const REPLAY_STORAGE_KEY = 'albion-zvz-replays-v1';
export const BEHAVIOR_STORAGE_KEY = 'albion-zvz-behaviors-v1';

export interface SavedTeam {
  id: string;
  name: string;
  mode: string;
  savedAt: number;
  builds: Build[];
  behaviors?: UnitBehaviorConfig[];
  /** Configuración de escuadrones (nombres y ciclos de kiteo) del equipo. */
  squads?: SquadConfig[];
}

export interface SavedBuild {
  id: string;
  name: string;
  savedAt: number;
  build: Build;
}

export interface ReplaySetup {
  mode: GameMode;
  mapId: string;
  seed: number;
  maxDuration: number;
  teams: { a: Build[]; b: Build[] };
  mobs?: { a?: BossSpawnSpec[]; b?: BossSpawnSpec[] };
  telegraph?: { teams?: (0 | 1)[]; minDelay?: number };
  /** Regla de victoria de la partida (si se omite, eliminación). */
  objective?: ObjectiveKind;
  objectiveTarget?: number;
  /** Comportamiento inicial por ranura de cada equipo (perfiles y modo Auto/Manual). */
  behaviors?: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] };
  /** Escuadrones y ciclos de kiteo por equipo. */
  squads?: { a?: SquadConfig[]; b?: SquadConfig[] };
  rhythm: GameRhythm;
  matchLabel?: string;
  opponentLabel?: string;
}

export interface SavedReplay {
  id: string;
  name: string;
  savedAt: number;
  setup: ReplaySetup;
  commands: Command[];
  result?: { winner: 0 | 1 | null; reason: string; duration: number; score?: [number, number]; objectiveScore?: [number, number] };
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readList<T>(key: string): T[] {
  const ls = storage();
  if (!ls) return [];
  try {
    const raw = JSON.parse(ls.getItem(key) || '[]');
    return Array.isArray(raw) ? (raw as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, list: T[]): boolean {
  const ls = storage();
  if (!ls) return false;
  try {
    ls.setItem(key, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function isValidBuild(raw: unknown): raw is Build {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Partial<Build>;
  if (!b.weapon || !b.head || !b.armor || !b.shoes || !b.cape || !b.potion || !b.food) return false;
  if (!b.abilities || typeof b.abilities !== 'object') return false;
  try {
    const issues = validateBuild(b as Build);
    return !issues.some((i) => i.level === 'error');
  } catch {
    return false;
  }
}

export function cloneBuildSafe(build: Build): Build {
  return JSON.parse(JSON.stringify(build)) as Build;
}

function sanitizeBuilds(raw: unknown): Build[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out: Build[] = [];
  for (const b of raw) {
    if (!isValidBuild(b)) return null;
    out.push(cloneBuildSafe(b));
  }
  return out;
}

// ── Equipos ──────────────────────────────────────────────────────────────────
export function loadSavedTeams(): SavedTeam[] {
  return readList<SavedTeam>(TEAM_STORAGE_KEY)
    .filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string' && Array.isArray(t.builds))
    .map((t) => {
      const builds = t.builds.filter(isValidBuild).map(cloneBuildSafe);
      const behaviors = sanitizeBehaviorConfigs(t.behaviors, builds);
      const squads = Array.isArray(t.squads) ? sanitizeSquadConfigs(t.squads) : undefined;
      return { ...t, builds, ...(behaviors ? { behaviors } : {}), ...(squads ? { squads } : {}) };
    })
    .filter((t) => t.builds.length > 0)
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function saveTeamToLibrary(name: string, mode: string, builds: Build[], behaviors?: UnitBehaviorConfig[], squads?: SquadConfig[]): SavedTeam | null {
  const clean = sanitizeBuilds(builds);
  if (!clean) return null;
  const teams = loadSavedTeams();
  const cleanBehaviors = behaviors ? sanitizeBehaviorConfigs(behaviors, clean) : undefined;
  const cleanSquads = squads ? sanitizeSquadConfigs(squads) : undefined;
  const entry: SavedTeam = {
    id: 'team_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim().slice(0, 48) || 'Equipo sin nombre',
    mode, savedAt: Date.now(), builds: clean.map((b) => ({ ...b, id: undefined })),
    ...(cleanBehaviors ? { behaviors: cleanBehaviors } : {}),
    ...(cleanSquads ? { squads: cleanSquads } : {}),
  };
  const next = [entry, ...teams.filter((t) => t.name.toLowerCase() !== entry.name.toLowerCase())].slice(0, 24);
  return writeList(TEAM_STORAGE_KEY, next) ? entry : null;
}

export function deleteSavedTeam(id: string): void {
  writeList(TEAM_STORAGE_KEY, loadSavedTeams().filter((t) => t.id !== id));
}

/** Ajusta un equipo guardado al número de ranuras actual: recorta o completa con las builds actuales. */
export function fitSavedTeam(saved: SavedTeam, count: number, current: Build[]): { builds: Build[]; notice: string | null } {
  const builds = saved.builds.map(cloneBuildSafe);
  if (builds.length === count) return { builds, notice: null };
  if (builds.length > count) return { builds: builds.slice(0, count), notice: 'Equipo recortado a ' + count + ' ranuras.' };
  const out = builds.slice();
  for (let i = out.length; i < count; i++) {
    const fallback = current[i % Math.max(1, current.length)] ?? builds[i % builds.length];
    out.push(cloneBuildSafe(fallback));
  }
  return { builds: out, notice: 'Equipo completado con ' + (count - builds.length) + ' build(s) de la plantilla actual.' };
}

// ── Builds ───────────────────────────────────────────────────────────────────
export function loadSavedBuilds(): SavedBuild[] {
  return readList<SavedBuild>(BUILD_STORAGE_KEY)
    .filter((b) => b && typeof b.id === 'string' && isValidBuild(b.build))
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function saveBuildToLibrary(name: string, build: Build): SavedBuild | null {
  if (!isValidBuild(build)) return null;
  const list = loadSavedBuilds();
  const entry: SavedBuild = {
    id: 'build_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim().slice(0, 48) || build.name || 'Build sin nombre',
    savedAt: Date.now(), build: cloneBuildSafe(build),
  };
  entry.build.name = entry.name;
  const next = [entry, ...list.filter((b) => b.name.toLowerCase() !== entry.name.toLowerCase())].slice(0, 60);
  return writeList(BUILD_STORAGE_KEY, next) ? entry : null;
}

export function deleteSavedBuild(id: string): void {
  writeList(BUILD_STORAGE_KEY, loadSavedBuilds().filter((b) => b.id !== id));
}

// ── Perfiles de comportamiento ───────────────────────────────────────────────
export function loadCustomBehaviors(): BehaviorProfile[] {
  return readList<any>(BEHAVIOR_STORAGE_KEY)
    .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && p.id.startsWith('custom:'))
    .map((p) => {
      const clean = sanitizeBehaviorProfile(p, p.id);
      clean.id = p.id;
      clean.builtin = false;
      return clean;
    })
    .slice(0, 60);
}

export function saveCustomBehavior(profile: BehaviorProfile): BehaviorProfile | null {
  const clean = sanitizeBehaviorProfile(profile, profile.id);
  clean.builtin = false;
  if (!clean.id.startsWith('custom:')) clean.id = 'custom:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (validateBehaviorProfile(clean).length) return null;
  const list = loadCustomBehaviors().filter((p) => p.id !== clean.id);
  const next = [clean, ...list].slice(0, 60);
  return writeList(BEHAVIOR_STORAGE_KEY, next) ? clean : null;
}

export function deleteCustomBehavior(id: string): void {
  writeList(BEHAVIOR_STORAGE_KEY, loadCustomBehaviors().filter((p) => p.id !== id));
}

// ── Replays ──────────────────────────────────────────────────────────────────
export function loadSavedReplays(): SavedReplay[] {
  return readList<SavedReplay>(REPLAY_STORAGE_KEY)
    .filter((r) => r && typeof r.id === 'string' && r.setup && Array.isArray(r.commands) && sanitizeBuilds(r.setup.teams?.a) && sanitizeBuilds(r.setup.teams?.b))
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function saveReplay(setup: ReplaySetup, commands: Command[], name?: string): SavedReplay | null {
  if (!Array.isArray(commands) || !sanitizeBuilds(setup.teams.a)) return null;
  const entry: SavedReplay = {
    id: 'rep_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: (name || (setup.matchLabel ?? setup.mode) + ' · ' + new Date(setup.seed).toLocaleString('es-ES')).slice(0, 64),
    savedAt: Date.now(), setup: cloneReplaySetup(setup), commands: commands.map((c) => JSON.parse(JSON.stringify(c)) as Command),
  };
  const next = [entry, ...loadSavedReplays().slice(0, 11)];
  return writeList(REPLAY_STORAGE_KEY, next) ? entry : null;
}

export function deleteSavedReplay(id: string): void {
  writeList(REPLAY_STORAGE_KEY, loadSavedReplays().filter((r) => r.id !== id));
}

export function cloneReplaySetup(setup: ReplaySetup): ReplaySetup {
  return JSON.parse(JSON.stringify(setup)) as ReplaySetup;
}

/** Valida y normaliza un replay importado desde JSON. */
export function parseReplayJson(text: string): SavedReplay {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error('El archivo no es un JSON válido.'); }
  const candidate = raw?.setup ? raw : raw?.replay?.setup ? raw.replay : null;
  if (!candidate) throw new Error('El JSON no contiene un replay de Albion ZvZ RTS.');
  const s = candidate.setup;
  const mode = s?.mode === '5v5' || s?.mode === '10v10' || s?.mode === '20v20' ? s.mode : null;
  const rhythm = s?.rhythm === 'turns' ? 'turns' : 'realtime';
  const MAP_IDS = new Set(MAPS.map((m) => m.id));
  const mapId = MAP_IDS.has(s?.mapId) ? s.mapId : 'highland-crossing';
  const objective: ObjectiveKind = s?.objective === 'points' || s?.objective === 'relic' ? s.objective : 'elimination';
  const objectiveTarget = objective === 'elimination' ? undefined
    : Math.max(1, Math.min(1000, Math.round(Number(s?.objectiveTarget) || (objective === 'points' ? 150 : 3))));
  const a = sanitizeBuilds(s?.teams?.a);
  const b = s?.teams?.b === undefined || (Array.isArray(s.teams.b) && s.teams.b.length === 0) ? [] : sanitizeBuilds(s.teams.b);
  if (!mode || !a || !b) throw new Error('El replay tiene un modo o equipos inválidos para el dataset T7 actual.');
  if (!Number.isFinite(Number(s.seed))) throw new Error('Semilla de replay inválida.');
  const maxDuration = Math.max(30, Math.min(600, Number(s.maxDuration) || 300));
  const commands: Command[] = Array.isArray(candidate.commands)
    ? candidate.commands.filter((c: any) => c && typeof c.tick === 'number' && (c.player === 0 || c.player === 1) && Array.isArray(c.unitIds) && typeof c.type === 'string').map((c: any) => ({ ...c }))
    : [];
  const behaviorsA = s?.behaviors && typeof s.behaviors === 'object' ? sanitizeBehaviorConfigs(s.behaviors.a, a) : undefined;
  const behaviorsB = s?.behaviors && typeof s.behaviors === 'object' ? sanitizeBehaviorConfigs(s.behaviors.b, b) : undefined;
  const squadsA = s?.squads && typeof s.squads === 'object' && Array.isArray(s.squads.a) ? sanitizeSquadConfigs(s.squads.a) : undefined;
  const squadsB = s?.squads && typeof s.squads === 'object' && Array.isArray(s.squads.b) ? sanitizeSquadConfigs(s.squads.b) : undefined;
  return {
    id: typeof raw.id === 'string' ? raw.id : 'rep_' + Date.now().toString(36),
    name: typeof raw.name === 'string' ? raw.name.slice(0, 64) : 'Replay importado',
    savedAt: Number(raw.savedAt) || Date.now(),
    setup: {
      mode, mapId, seed: Math.floor(Number(s.seed)) || 1, maxDuration, rhythm,
      teams: { a, b },
      mobs: s.mobs && typeof s.mobs === 'object' ? s.mobs : undefined,
      telegraph: s.telegraph && typeof s.telegraph === 'object' && Array.isArray(s.telegraph.teams) ? { teams: s.telegraph.teams.filter((t: any) => t === 0 || t === 1), minDelay: Math.max(0, Math.min(5, Number(s.telegraph.minDelay) || 1)) } : undefined,
      ...(objective !== 'elimination' ? { objective, objectiveTarget } : {}),
      ...(behaviorsA || behaviorsB ? { behaviors: { ...(behaviorsA ? { a: behaviorsA } : {}), ...(behaviorsB ? { b: behaviorsB } : {}) } } : {}),
      ...(squadsA || squadsB ? { squads: { ...(squadsA ? { a: squadsA } : {}), ...(squadsB ? { b: squadsB } : {}) } } : {}),
      matchLabel: typeof s.matchLabel === 'string' ? s.matchLabel : undefined,
      opponentLabel: typeof s.opponentLabel === 'string' ? s.opponentLabel : undefined,
    },
    commands,
    result: candidate.result ?? undefined,
  };
}
