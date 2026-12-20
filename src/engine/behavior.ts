import { items } from '../data';
import { computeBuildStats } from './stats';
import {
  anchorDistance, defaultAnchor, defaultSquadConfig, sanitizeAnchor, sanitizeSquadId,
  squadConfigFor, squadReadyPct, unitCoreReadyPct,
} from './squad';
import type {
  AbilityKey, BehaviorAnchor, BehaviorCondition, BehaviorMetric, BehaviorMode, BehaviorOp, BehaviorPositioning,
  BehaviorProfile, BehaviorRole, BehaviorRule, BehaviorRuleAction, Build, Stance, TargetPriority,
  UnitBehaviorConfig, UnitState,
} from './types';
import type { World } from './world';

export const BEHAVIOR_ABILITY_KEYS: AbilityKey[] = ['q', 'w', 'e', 'head', 'armor', 'shoes', 'potion'];
export const BEHAVIOR_ROLES: BehaviorRole[] = ['tank', 'healer', 'ranged', 'melee', 'support'];
export const BEHAVIOR_POSITIONINGS: BehaviorPositioning[] = ['front', 'back', 'hold', 'escort'];
export const BEHAVIOR_METRICS: BehaviorMetric[] = ['always', 'selfHpPct', 'selfEnergyPct', 'lowestAllyHpPct', 'timeSec', 'enemiesInRange', 'alliesInRange', 'alliesAlivePct', 'enemiesAlivePct', 'selfCoreReadyPct', 'squadReadyPct', 'anchorDist'];
export const BEHAVIOR_OPS: BehaviorOp[] = ['<', '<=', '>', '>=', '=='];
export const STANCES: Stance[] = ['aggressive', 'defensive', 'hold'];
export const PRIORITIES: TargetPriority[] = ['nearest', 'lowestHp', 'healer', 'boss'];

export const BEHAVIOR_LABELS: Record<string, string> = {
  // Roles
  tank: 'Tanque', healer: 'Sanador', ranged: 'DPS a distancia', melee: 'DPS cuerpo a cuerpo', support: 'Soporte',
  // Posicionamiento
  front: 'Delante (vanguardia)', back: 'Detrás (retaguardia)', hold: 'Mantener posición', escort: 'Escoltar al grupo',
  // Posturas / prioridades
  aggressive: 'Agresiva', defensive: 'Defensiva', /* hold ya está arriba */
  nearest: 'Más cercano', lowestHp: 'Menos salud', healerPriority: 'Sanador enemigo', boss: 'Jefe / héroe',
  // Métricas de reglas
  always: 'Siempre', selfHpPct: 'Vida propia (%)', selfEnergyPct: 'Energía propia (%)',
  lowestAllyHpPct: 'Vida del aliado más herido (%)', timeSec: 'Tiempo de combate (s)',
  enemiesInRange: 'Enemigos en rango', alliesInRange: 'Aliados en rango',
  alliesAlivePct: 'Aliados vivos (%)', enemiesAlivePct: 'Enemigos vivos (%)',
  selfCoreReadyPct: 'Habilidades clave listas propias (%)', squadReadyPct: 'Habilidades clave listas del escuadrón (%)',
  anchorDist: 'Distancia al ancla (m)',
};

export function behaviorLabel(value: string): string {
  if (value === 'healer' && value) return 'Sanador';
  return BEHAVIOR_LABELS[value] ?? value;
}

export function priorityLabel(p: TargetPriority): string {
  if (p === 'healer') return 'Sanador enemigo';
  if (p === 'nearest') return 'Más cercano';
  if (p === 'lowestHp') return 'Menos salud';
  return 'Jefe / héroe';
}

function defaultAbilityKeys(): Record<AbilityKey, boolean> {
  return { q: true, w: true, e: true, head: true, armor: true, shoes: true, potion: true };
}

function makeBuiltin(
  id: BehaviorRole, name: string, description: string, overrides: Partial<BehaviorProfile>,
): BehaviorProfile {
  const role = id;
  const defaults: BehaviorProfile = {
    id, name, description, builtin: true, role,
    stance: 'defensive', priority: 'nearest',
    positioning: role === 'tank' || role === 'melee' ? 'front' : role === 'support' ? 'escort' : 'back',
    useAbilities: true, abilityKeys: defaultAbilityKeys(),
    minEnemiesForAoe: 1,
    kiteRangePct: role === 'ranged' ? 45 : role === 'support' ? 38 : role === 'healer' ? 40 : 0,
    retreatHpPct: role === 'healer' ? 35 : role === 'tank' ? 30 : 25,
    potionHpPct: 45,
    healThresholdPct: role === 'healer' ? 88 : 82,
    healCriticalPct: 60,
    dodgeTelegraphs: true,
    rules: [],
  };
  return { ...defaults, ...overrides, id, name, description, builtin: true, role };
}

const BUILTIN_PROFILES: Record<BehaviorRole, BehaviorProfile> = {
  tank: makeBuiltin('tank', 'Tanque', 'Inicia el combate, prioriza sanadores enemigos y aguanta en vanguardia.', {
    stance: 'defensive', priority: 'healer', positioning: 'front', minEnemiesForAoe: 2, retreatHpPct: 30,
  }),
  healer: makeBuiltin('healer', 'Sanador', 'Mantiene retaguardia, cura al aliado más herido y usa áreas si hay varios dañados.', {
    stance: 'defensive', priority: 'nearest', positioning: 'back', minEnemiesForAoe: 2, healThresholdPct: 88, healCriticalPct: 60,
  }),
  ranged: makeBuiltin('ranged', 'DPS a distancia', 'Mantiene distancia, enfoca objetivos débiles y esquiva telegraphs.', {
    stance: 'defensive', priority: 'lowestHp', positioning: 'back', kiteRangePct: 45, minEnemiesForAoe: 1,
  }),
  melee: makeBuiltin('melee', 'DPS cuerpo a cuerpo', 'Persigue objetivos prioritarios y encadena dash/CC en vanguardia.', {
    stance: 'aggressive', priority: 'healer', positioning: 'front', kiteRangePct: 0, minEnemiesForAoe: 1,
  }),
  support: makeBuiltin('support', 'Soporte', 'Escolta al grupo, aplica buffs/escudos y controla con áreas.', {
    stance: 'defensive', priority: 'lowestHp', positioning: 'escort', minEnemiesForAoe: 2, kiteRangePct: 38,
  }),
};

export function builtinBehaviorProfiles(): BehaviorProfile[] {
  return BEHAVIOR_ROLES.map((role) => cloneBehaviorProfile(BUILTIN_PROFILES[role]));
}

export function getBuiltinBehaviorProfile(id: string | undefined): BehaviorProfile | null {
  if (!id) return null;
  const role = BEHAVIOR_ROLES.find((r) => r === id);
  return role ? cloneBehaviorProfile(BUILTIN_PROFILES[role]) : null;
}

export function cloneBehaviorProfile(profile: BehaviorProfile): BehaviorProfile {
  return JSON.parse(JSON.stringify(profile)) as BehaviorProfile;
}

export function roleOfBuild(build: Build): BehaviorRole {
  let armorClass = 'none';
  try { armorClass = computeBuildStats(build).stats.armorClass; } catch { /* build incompleta */ }
  const branch = items.weapons[build.weapon]?.branch ?? '';
  if (branch.startsWith('holy') || branch.startsWith('nature')) return 'healer';
  if ((branch === 'hammer' || branch === 'mace') && armorClass === 'plate') return 'tank';
  if (branch.startsWith('arcane')) return 'support';
  if (['bow', 'crossbow', 'firestaff', 'froststaff'].includes(branch)) return 'ranged';
  return 'melee';
}

export function roleOfUnit(unit: UnitState): BehaviorRole {
  const branch = items.weapons[unit.build.weapon]?.branch ?? '';
  if (branch.startsWith('holy') || branch.startsWith('nature')) return 'healer';
  if ((branch === 'hammer' || branch === 'mace') && unit.stats.armorClass === 'plate') return 'tank';
  if (branch.startsWith('arcane')) return 'support';
  if (['bow', 'crossbow', 'firestaff', 'froststaff'].includes(branch)) return 'ranged';
  return 'melee';
}

export function defaultProfileIdForBuild(build: Build): BehaviorRole {
  return roleOfBuild(build);
}

export function defaultSlotBehavior(build: Build): UnitBehaviorConfig {
  const role = roleOfBuild(build);
  return { mode: 'auto', profileId: role, profile: cloneBehaviorProfile(BUILTIN_PROFILES[role]), squadId: '1', anchor: defaultAnchor() };
}

export function defaultSlotBehaviors(builds: Build[]): UnitBehaviorConfig[] {
  return builds.map(defaultSlotBehavior);
}

export function manualSlotBehaviors(builds: Build[]): UnitBehaviorConfig[] {
  return builds.map((b) => ({ ...defaultSlotBehavior(b), mode: 'manual' as const }));
}

export function makeSlotBehavior(mode: BehaviorMode, profile: BehaviorProfile, extra: Partial<UnitBehaviorConfig> = {}): UnitBehaviorConfig {
  return {
    mode, profileId: profile.id, profile: cloneBehaviorProfile(profile),
    squadId: sanitizeSquadId(extra.squadId), anchor: sanitizeAnchor(extra.anchor, defaultAnchor()),
  };
}

const clampNum = (value: unknown, fallback: number, min: number, max: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
};
const boolOr = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

function sanitizeCondition(raw: any): BehaviorCondition {
  const metric: BehaviorMetric = BEHAVIOR_METRICS.includes(raw?.metric) ? raw.metric : 'always';
  const op: BehaviorOp = BEHAVIOR_OPS.includes(raw?.op) ? raw.op : '>=';
  const value = Number.isFinite(Number(raw?.value)) ? Number(raw.value) : 0;
  const range = metric === 'enemiesInRange' || metric === 'alliesInRange'
    ? clampNum(raw?.range, 8, 0.5, 60) : undefined;
  return { metric, op, value, ...(range !== undefined ? { range } : {}) };
}

function sanitizeAction(raw: any): BehaviorRuleAction {
  const a: BehaviorRuleAction = {};
  if (!raw || typeof raw !== 'object') return a;
  if (STANCES.includes(raw.stance)) a.stance = raw.stance;
  if (PRIORITIES.includes(raw.priority)) a.priority = raw.priority;
  if (BEHAVIOR_POSITIONINGS.includes(raw.positioning)) a.positioning = raw.positioning;
  if (typeof raw.useAbilities === 'boolean') a.useAbilities = raw.useAbilities;
  if (typeof raw.dodgeTelegraphs === 'boolean') a.dodgeTelegraphs = raw.dodgeTelegraphs;
  if (raw.retreatHpPct !== undefined && raw.retreatHpPct !== null && raw.retreatHpPct !== '') a.retreatHpPct = clampNum(raw.retreatHpPct, 0, 0, 100);
  if (raw.potionHpPct !== undefined && raw.potionHpPct !== null && raw.potionHpPct !== '') a.potionHpPct = clampNum(raw.potionHpPct, 0, 0, 100);
  if (raw.healThresholdPct !== undefined && raw.healThresholdPct !== null && raw.healThresholdPct !== '') a.healThresholdPct = clampNum(raw.healThresholdPct, 0, 0, 100);
  if (raw.minEnemiesForAoe !== undefined && raw.minEnemiesForAoe !== null && raw.minEnemiesForAoe !== '') a.minEnemiesForAoe = clampNum(raw.minEnemiesForAoe, 1, 1, 10);
  if (raw.kiteRangePct !== undefined && raw.kiteRangePct !== null && raw.kiteRangePct !== '') a.kiteRangePct = clampNum(raw.kiteRangePct, 0, 0, 100);
  return a;
}

function sanitizeRule(raw: any, index: number): BehaviorRule {
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id.slice(0, 64) : 'rule:' + index + ':' + Math.random().toString(36).slice(2, 7),
    label: typeof raw?.label === 'string' ? raw.label.slice(0, 120) : 'Regla ' + (index + 1),
    enabled: raw?.enabled !== false,
    condition: sanitizeCondition(raw?.condition),
    action: sanitizeAction(raw?.action),
  };
}

/** Normaliza y valida un perfil de comportamiento (datos de localStorage, replays o UI). */
export function sanitizeBehaviorProfile(raw: any, fallbackId?: string): BehaviorProfile {
  const role: BehaviorRole = BEHAVIOR_ROLES.includes(raw?.role) ? raw.role : 'ranged';
  const base = BUILTIN_PROFILES[role];
  const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 96) : (fallbackId || 'custom:profile');
  const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 64) : base.name;
  const abilityKeys = defaultAbilityKeys();
  if (raw?.abilityKeys && typeof raw.abilityKeys === 'object') {
    for (const k of BEHAVIOR_ABILITY_KEYS) abilityKeys[k] = boolOr(raw.abilityKeys[k], abilityKeys[k]);
  }
  const rules: BehaviorRule[] = Array.isArray(raw?.rules)
    ? raw.rules.slice(0, 24).map((r: any, i: number) => sanitizeRule(r, i))
    : [];
  return {
    id, name,
    description: typeof raw?.description === 'string' ? raw.description.slice(0, 240) : undefined,
    builtin: raw?.builtin === true,
    role,
    stance: STANCES.includes(raw?.stance) ? raw.stance : base.stance,
    priority: PRIORITIES.includes(raw?.priority) ? raw.priority : base.priority,
    positioning: BEHAVIOR_POSITIONINGS.includes(raw?.positioning) ? raw.positioning : base.positioning,
    useAbilities: boolOr(raw?.useAbilities, base.useAbilities),
    abilityKeys,
    minEnemiesForAoe: clampNum(raw?.minEnemiesForAoe, base.minEnemiesForAoe, 1, 10),
    kiteRangePct: clampNum(raw?.kiteRangePct, base.kiteRangePct, 0, 100),
    retreatHpPct: clampNum(raw?.retreatHpPct, base.retreatHpPct, 0, 100),
    potionHpPct: clampNum(raw?.potionHpPct, base.potionHpPct, 0, 100),
    healThresholdPct: clampNum(raw?.healThresholdPct, base.healThresholdPct, 0, 100),
    healCriticalPct: clampNum(raw?.healCriticalPct, base.healCriticalPct, 0, 100),
    dodgeTelegraphs: boolOr(raw?.dodgeTelegraphs, base.dodgeTelegraphs),
    rules,
  };
}

/** Crea un perfil personalizado nuevo (vacío o duplicando otro). */
export function newCustomBehaviorProfile(base?: BehaviorProfile | null): BehaviorProfile {
  const source = base ? sanitizeBehaviorProfile(cloneBehaviorProfile(base)) : BUILTIN_PROFILES.ranged;
  const id = 'custom:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const profile = sanitizeBehaviorProfile({
    ...source, id, name: base ? source.name + ' (copia)' : 'Perfil personalizado',
    builtin: false, rules: source.rules.map((r) => ({ ...r, id: 'rule:' + Math.random().toString(36).slice(2, 9) })),
  });
  profile.builtin = false;
  return profile;
}

/** Resuelve el perfil y modo efectivos de una configuración de ranura. */
export function resolveUnitBehaviorConfig(config: UnitBehaviorConfig | undefined, build: Build): Required<Pick<UnitBehaviorConfig, 'mode' | 'profileId'>> & { profile: BehaviorProfile } {
  const fallback = defaultSlotBehavior(build);
  const mode: BehaviorMode = config?.mode === 'manual' ? 'manual' : 'auto';
  if (config?.profile) {
    const profile = sanitizeBehaviorProfile(config.profile, config.profileId || fallback.profileId);
    if (!profile.builtin) profile.builtin = false;
    const profileId = config.profileId || profile.id;
    profile.id = profileId;
    return { mode, profileId, profile };
  }
  const builtin = getBuiltinBehaviorProfile(config?.profileId);
  if (builtin) return { mode, profileId: builtin.id, profile: builtin };
  return { mode, profileId: fallback.profileId, profile: cloneBehaviorProfile(fallback.profile!) };
}

/** Alinea la lista de comportamientos con la lista de builds (rellenando con el perfil por rol). */
export function alignSlotBehaviors(builds: Build[], existing?: UnitBehaviorConfig[] | null): UnitBehaviorConfig[] {
  const list = Array.isArray(existing) ? existing : [];
  return builds.map((build, i) => {
    const cfg = list[i];
    if (!cfg || typeof cfg !== 'object') return defaultSlotBehavior(build);
    const resolved = resolveUnitBehaviorConfig(cfg, build);
    return {
      mode: resolved.mode, profileId: resolved.profileId, profile: resolved.profile,
      squadId: sanitizeSquadId(cfg.squadId), anchor: sanitizeAnchor(cfg.anchor, defaultAnchor()),
    };
  });
}

/** Normaliza comportamientos de un replay/equipo; devuelve undefined si no venían. */
export function sanitizeBehaviorConfigs(raw: unknown, builds: Build[]): UnitBehaviorConfig[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = raw.slice(0, builds.length).map((entry: any) => {
    if (!entry || typeof entry !== 'object') return undefined;
    return {
      mode: entry.mode === 'manual' ? 'manual' : 'auto' as BehaviorMode,
      profileId: typeof entry.profileId === 'string' ? entry.profileId : 'ranged',
      profile: entry.profile && typeof entry.profile === 'object' ? sanitizeBehaviorProfile(entry.profile, entry.profileId) : undefined,
      squadId: sanitizeSquadId(entry.squadId),
      anchor: sanitizeAnchor(entry.anchor, defaultAnchor()),
    } as UnitBehaviorConfig;
  });
  return alignSlotBehaviors(builds, list.filter(Boolean) as UnitBehaviorConfig[]);
}

function compareCondition(actual: number, op: BehaviorOp, value: number): boolean {
  if (op === '<') return actual < value;
  if (op === '<=') return actual <= value;
  if (op === '>') return actual > value;
  if (op === '>=') return actual >= value;
  return Math.abs(actual - value) < 1e-9;
}

function lowestAllyHpPct(world: World, allies: UnitState[]): number {
  let best = 100;
  for (const a of allies) {
    if (!a.alive) continue;
    const max = Math.max(1, world.effectiveMaxHealth(a));
    best = Math.min(best, (a.hp / max) * 100);
  }
  return best;
}

function evalCondition(cond: BehaviorCondition, world: World, unit: UnitState, allies: UnitState[], enemies: UnitState[]): boolean {
  let actual: number;
  switch (cond.metric) {
    case 'always': return true;
    case 'selfHpPct': actual = unit.alive ? (unit.hp / Math.max(1, world.effectiveMaxHealth(unit))) * 100 : 0; break;
    case 'selfEnergyPct': actual = (unit.energy / Math.max(1, unit.stats.maxEnergy)) * 100; break;
    case 'lowestAllyHpPct': actual = lowestAllyHpPct(world, allies); break;
    case 'timeSec': actual = world.time; break;
    case 'enemiesInRange': {
      const r = cond.range ?? 8;
      actual = enemies.filter((e) => world.isTargetable(e) && Math.hypot(e.pos.x - unit.pos.x, e.pos.y - unit.pos.y) <= r).length;
      break;
    }
    case 'alliesInRange': {
      const r = cond.range ?? 8;
      actual = allies.filter((a) => a.id !== unit.id && world.isTargetable(a) && Math.hypot(a.pos.x - unit.pos.x, a.pos.y - unit.pos.y) <= r).length;
      break;
    }
    case 'alliesAlivePct': {
      const own = world.units.filter((u) => u.team === unit.team);
      actual = own.length ? (own.filter((u) => u.alive).length / own.length) * 100 : 0;
      break;
    }
    case 'enemiesAlivePct': {
      const foes = world.units.filter((u) => u.team !== unit.team);
      actual = foes.length ? (foes.filter((u) => u.alive).length / foes.length) * 100 : 0;
      break;
    }
    case 'selfCoreReadyPct': {
      const keys = squadConfigFor(world, unit.team, unit.squadId).kiteCycle.coreKeys;
      actual = unitCoreReadyPct(unit, keys, world.time);
      break;
    }
    case 'squadReadyPct': {
      const keys = squadConfigFor(world, unit.team, unit.squadId).kiteCycle.coreKeys;
      actual = squadReadyPct(world, unit.team, unit.squadId, keys);
      break;
    }
    case 'anchorDist': {
      actual = anchorDistance(world, unit);
      break;
    }
    default: return false;
  }
  return compareCondition(actual, cond.op, cond.value);
}

function applyRuleAction(eff: BehaviorProfile, action: BehaviorRuleAction): void {
  if (action.stance) eff.stance = action.stance;
  if (action.priority) eff.priority = action.priority;
  if (action.positioning) eff.positioning = action.positioning;
  if (typeof action.useAbilities === 'boolean') eff.useAbilities = action.useAbilities;
  if (typeof action.dodgeTelegraphs === 'boolean') eff.dodgeTelegraphs = action.dodgeTelegraphs;
  if (action.retreatHpPct !== undefined) eff.retreatHpPct = Math.max(0, Math.min(100, action.retreatHpPct));
  if (action.potionHpPct !== undefined) eff.potionHpPct = Math.max(0, Math.min(100, action.potionHpPct));
  if (action.healThresholdPct !== undefined) eff.healThresholdPct = Math.max(0, Math.min(100, action.healThresholdPct));
  if (action.minEnemiesForAoe !== undefined) eff.minEnemiesForAoe = Math.max(1, Math.min(10, action.minEnemiesForAoe));
  if (action.kiteRangePct !== undefined) eff.kiteRangePct = Math.max(0, Math.min(100, action.kiteRangePct));
}

/** Evalúa las reglas avanzadas del perfil sobre el estado actual y devuelve el comportamiento efectivo. */
export function effectiveBehavior(
  profile: BehaviorProfile, world: World, unit: UnitState, allies: UnitState[], enemies: UnitState[],
): BehaviorProfile {
  const eff: BehaviorProfile = {
    ...profile, abilityKeys: { ...profile.abilityKeys }, rules: profile.rules,
  };
  if (!profile.rules || !profile.rules.length) return eff;
  for (const rule of profile.rules) {
    if (!rule || !rule.enabled) continue;
    if (evalCondition(rule.condition, world, unit, allies, enemies)) applyRuleAction(eff, rule.action);
  }
  return eff;
}

/** Valida si un perfil personalizado es coherente para guardarse. */
export function validateBehaviorProfile(profile: BehaviorProfile): string[] {
  const errors: string[] = [];
  if (!profile.name || !profile.name.trim()) errors.push('El perfil necesita un nombre.');
  if (profile.name.length > 64) errors.push('El nombre no puede superar 64 caracteres.');
  if (profile.builtin) errors.push('Los perfiles integrados no se pueden sobrescribir; duplícalos como personalizados.');
  if (!BEHAVIOR_ROLES.includes(profile.role)) errors.push('Rol no válido.');
  for (const rule of profile.rules) {
    if (!rule.label || !rule.label.trim()) errors.push('Cada regla necesita una etiqueta.');
    if (!BEHAVIOR_METRICS.includes(rule.condition.metric)) errors.push('Métrica de regla no válida.');
    if (!BEHAVIOR_OPS.includes(rule.condition.op)) errors.push('Operador de regla no válido.');
    if (rule.condition.metric === 'enemiesInRange' || rule.condition.metric === 'alliesInRange') {
      if (!(Number(rule.condition.range ?? 8) > 0)) errors.push('El radio de la regla debe ser mayor que 0.');
    }
    const keys = Object.keys(rule.action);
    if (!keys.length) errors.push('La regla «' + rule.label + '» no define ninguna acción.');
  }
  return errors;
}
