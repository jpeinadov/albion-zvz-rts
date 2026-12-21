import { items, rules, spells } from '../data';
import { Rng } from './rng';
import {
  alignSlotBehaviors, cloneBehaviorProfile, getBuiltinBehaviorProfile, resolveUnitBehaviorConfig, sanitizeBehaviorProfile,
} from './behavior';
import {
  cloneSquadConfigs, defaultAnchor, defaultSquadConfig, sanitizeAnchor, sanitizeSquadConfigs, sanitizeSquadId,
  squadAliveMembers, squadCenter, squadConfigFor, squadGroupedPct, squadLeader, squadMembers, squadReadyPct,
} from './squad';
import { bossPhaseSteps } from './bosses';
import { getMap, MAPS, pointZonesFor, freeRelicSpawn, type BattleMap, type MapObstacle } from './maps';
import {
  armorSource, ccDuration, computeBuildStats, consumableSource, damageFactor, effectiveCooldown,
  healingFactor, resistancePoints, weaponSource, type BuiltLoadout,
} from './stats';
import {
  areaShape, baseCooldown, baseEnergyCost, castTimeOf, channelTiming, getSpell, indicationRadius, maxTargetsOf, minRangeOf,
  primaryDeliveryRadius, rangeOf, targetKind, type Shape, type TargetKind,
} from './spellmath';
import type { AbilityRuntime, AbilityStatTotals, BattleSummaryRow, Build, AbilityKey, ActiveStatus, BossSpawnSpec, CombatLogEntry, Command, DerivedStats, EffectVisual, EquippedAbility, EventListenerState, GameMode, HeatmapData, MatchResult, MovingSpellState, ObjectiveKind, ObjectiveZoneState, OrderType, ProjectileVisual, QueuedOrder, RelicState, SfxCue, SfxKind, SoulLinkState, SpellSource, SquadConfig, SquadStatus, SquadTacticState, Stance, StatusKind, TargetPriority, TeamId, TelegraphZone, TimelineEvent, TimelineSample, TimelineTeamSample, UnitBehaviorConfig, UnitState, Vec2 } from './types';
import { findPath, segmentClear } from './navigation';
import type { RawSpell } from '../data/types';
import { dataset } from '../data';
import { arr, clampLen, clampNum, dist, dist2, len, norm, num, sub, add, scale, hashString } from './util';

const TICK = 0.05;
/** Intervalo de muestreo de la línea de tiempo (curvas, recorridos y heatmap). */
export const TIMELINE_STEP = 0.5;
/** Reglas del modo de objetivo. */
export const POINT_CAPTURE_SECONDS = 2.5;
export const POINT_RATE_PER_SECOND = 2;
export const DEFAULT_POINT_TARGET = 150;
export const RELIC_DEFAULT_TARGET = 3;
export const RELIC_RESPAWN_SECONDS = 6;
export const RELIC_PICKUP_RADIUS = 1.25;
export const RELIC_BASE_RADIUS = 2.8;

export interface WorldSetup {
  mode: GameMode;
  mapId?: string;
  teams: { a: Build[]; b: Build[] };
  /** Jefes/monstruos por equipo (modo PvE). */
  mobs?: { a?: BossSpawnSpec[]; b?: BossSpawnSpec[] };
  seed?: number;
  maxDuration?: number;
  /** Regla de victoria: eliminación (por defecto), puntos o reliquia. */
  objective?: ObjectiveKind;
  /** Puntuación objetivo para ganar (puntos o reliquias entregadas). */
  objectiveTarget?: number;
  /** Comportamiento por ranura de cada equipo (si se omite, todas las unidades usan Auto con su perfil de rol). */
  behaviors?: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] };
  /** Escuadrones (nombre y ciclo de kiteo por cooldowns) de cada equipo. */
  squads?: { a?: SquadConfig[]; b?: SquadConfig[] };
  /**
   * Zonas de aviso (telegráfico) para habilidades de área de los equipos indicados:
   * marcan la zona de efecto/daño y retrasan su resolución para poder reaccionar.
   */
  telegraph?: { teams?: TeamId[]; minDelay?: number };
}

interface TimerEvt { at: number; seq: number; fn: () => void; }
interface CCState { reduction: number; lastEnd: number; }
interface TelegraphInternal {
  zone: TelegraphZone;
  casterId: string;
  source: SpellSource;
  sp: RawSpell;
  targetUnitId?: string;
  targetPos: Vec2;
  dir: Vec2;
  abilityKey?: AbilityKey;
}

interface ExecCtx {
  caster: UnitState;
  source: SpellSource;
  rootSpellId: string;
  rootName: string;
  targetUnit?: UnitState;
  targetPos?: Vec2;
  dir: Vec2;
  areaTargets?: UnitState[];
  depth: number;
  abilityKey?: AbilityKey;
  ignoreCooldown?: boolean;
  /** Posición del lanzador al inicio del lanzamiento (antes de dash/teleport). */
  originPos?: Vec2;
}

interface ApplyOptesium {
  targetUnit?: UnitState;
  targetPos?: Vec2;
  dir?: Vec2;
  areaTargets?: UnitState[];
  delay?: number;
  rootSpellId?: string;
}

const MAP_MARGIN = 0.6;

/** Candidatas de objetivo ordenadas según la prioridad configurada de la unidad. */
function pickPriorityTarget(unit: UnitState, pool: UnitState[], effMaxHp: (u: UnitState) => number, ref: Vec2): UnitState | null {
  if (!pool.length) return null;
  const d = (e: UnitState) => dist(e.pos, ref);
  const isHealer = (e: UnitState) => {
    const branch = items.weapons[e.build.weapon]?.branch ?? '';
    return branch.startsWith('holy') || branch.startsWith('nature');
  };
  if (unit.targetPriority === 'healer') {
    const healers = pool.filter(isHealer);
    if (healers.length) return healers.sort((a, b) => d(a) - d(b) || a.id.localeCompare(b.id))[0];
  }
  if (unit.targetPriority === 'lowestHp') {
    return pool.slice().sort((a, b) => (a.hp / Math.max(1, effMaxHp(a))) - (b.hp / Math.max(1, effMaxHp(b))) || d(a) - d(b) || a.id.localeCompare(b.id))[0];
  }
  if (unit.targetPriority === 'boss') {
    const bosses = pool.filter((e) => e.isBoss);
    if (bosses.length) return bosses.sort((a, b) => d(a) - d(b) || a.id.localeCompare(b.id))[0];
    // Sin jefe: «héroe» = enemigo con más daño acumulado.
    return pool.slice().sort((a, b) => b.statsTotals.damageDealt - a.statsTotals.damageDealt || d(a) - d(b) || a.id.localeCompare(b.id))[0];
  }
  return pool.slice().sort((a, b) => d(a) - d(b) || a.id.localeCompare(b.id))[0];
}

export class World {
  readonly map: BattleMap;
  readonly mode: GameMode;
  readonly maxDuration: number;
  readonly objective: ObjectiveKind;
  readonly objectiveTarget: number;
  readonly rng: Rng;
  readonly units: UnitState[] = [];
  readonly unitById = new Map<string, UnitState>();
  readonly projectiles: ProjectileVisual[] = [];
  readonly effects: EffectVisual[] = [];
  readonly logs: CombatLogEntry[] = [];
  readonly timers: TimerEvt[] = [];
  time = 0;
  tick = 0;
  version = 0;
  result: MatchResult | null = null;
  private seq = 1;
  private timerSeq = 1;
  private nextStatus = 1;
  private nextVisual = 1;
  private ccStates = new Map<string, CCState>();
  private built = new Map<string, BuiltLoadout>();
  private eliminated = [false, false];
  private eventDepth = 0;
  private passiveDepth = 0;
  private listenerUid = 1;
  /** Número de pulso (1-based) durante la ejecución de un tick de canalización. */
  private channelTick = 0;
  private linkDepth = 0;
  private linkUid = 1;
  /** Enlaces de almas activos (SOUL_LINK). */
  links: SoulLinkState[] = [];
  /** Zonas de aviso activas (telegráfico de habilidades enemigas). */
  readonly telegraphs: TelegraphZone[] = [];
  private telegraphQueue: TelegraphInternal[] = [];
  private telegraphTeams: Set<TeamId>;
  readonly telegraphMinDelay: number;
  /** Número total de zonas de aviso creadas durante la batalla. */
  telegraphCount = 0;
  private telegraphSeq = 1;
  /** true mientras se resuelven los ticks de un turno WEGO. */
  inTurnResolution = false;
  /** Configuración inicial (para guardar y reproducir replays deterministas). */
  readonly initialSetup: { mode: GameMode; mapId: string; seed: number; maxDuration: number; teams: { a: Build[]; b: Build[] }; mobs?: { a?: BossSpawnSpec[]; b?: BossSpawnSpec[] }; telegraph?: { teams?: TeamId[]; minDelay?: number }; objective?: ObjectiveKind; objectiveTarget?: number; behaviors?: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] }; squads?: { a?: SquadConfig[]; b?: SquadConfig[] } };
  /** Escuadrones configurados por equipo (siempre 4: '1'..'4'). */
  readonly squadConfigs: [SquadConfig[], SquadConfig[]];
  private squadTactics = new Map<string, { state: SquadTacticState; since: number; rallyPoint?: Vec2 }>();
  /** Órdenes aplicadas durante la partida, en orden (incluye IA). */
  recordedCommands: Command[] = [];
  /** Señales de audio procedural (solo visual/UI; no afectan a la simulación). */
  readonly sfx: SfxCue[] = [];
  private sfxSeq = 1;
  // ── Análisis: línea de tiempo, eventos y mapa de calor ──────────────────
  /** Muestras periódicas deterministas para gráficas, repeticiones y heatmap. */
  readonly timelineSamples: TimelineSample[] = [];
  /** Eventos marcables en la línea de tiempo (bajas, lanzamientos, fases de jefe, objetivo). */
  readonly timelineEvents: TimelineEvent[] = [];
  private timelineEventSeq = 1;
  private nextTimelineAt = TIMELINE_STEP;
  private heatCols = 0;
  private heatRows = 0;
  private damageHeat: number[] = [];
  private heatDeaths: Array<{ x: number; y: number; team: TeamId; t: number }> = [];
  // ── Objetivo: captura de puntos y reliquia ───────────────────────────────
  objectiveZones: ObjectiveZoneState[] = [];
  points: [number, number] = [0, 0];
  relic: RelicState | null = null;

  constructor(setup: WorldSetup) {
    this.map = getMap(setup.mapId ?? MAPS[0].id);
    this.mode = setup.mode;
    this.maxDuration = setup.maxDuration ?? 300;
    this.objective = setup.objective === 'points' || setup.objective === 'relic' ? setup.objective : 'elimination';
    this.objectiveTarget = Math.max(1, Math.round(
      setup.objectiveTarget ?? (this.objective === 'points' ? DEFAULT_POINT_TARGET : this.objective === 'relic' ? RELIC_DEFAULT_TARGET : 0),
    ));
    const seed = setup.seed ?? hashString(setup.mode + ':' + (setup.mapId ?? ''));
    this.rng = new Rng(seed);
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    this.telegraphTeams = new Set(setup.telegraph?.teams ?? []);
    this.telegraphMinDelay = Math.max(0, setup.telegraph?.minDelay ?? 1.0);
    const resolvedBehaviors = {
      a: alignSlotBehaviors(setup.teams.a, setup.behaviors?.a),
      b: alignSlotBehaviors(setup.teams.b, setup.behaviors?.b),
    };
    const resolvedSquads = {
      a: sanitizeSquadConfigs(setup.squads?.a),
      b: sanitizeSquadConfigs(setup.squads?.b),
    };
    this.squadConfigs = [cloneSquadConfigs(resolvedSquads.a), cloneSquadConfigs(resolvedSquads.b)];
    this.initialSetup = {
      mode: setup.mode, mapId: this.map.id, seed, maxDuration: this.maxDuration,
      teams: { a: clone(setup.teams.a), b: clone(setup.teams.b) },
      mobs: setup.mobs ? clone(setup.mobs) : undefined,
      telegraph: setup.telegraph ? { teams: setup.telegraph.teams ? [...setup.telegraph.teams] : undefined, minDelay: setup.telegraph.minDelay } : undefined,
      ...(this.objective !== 'elimination' ? { objective: this.objective, objectiveTarget: this.objectiveTarget } : {}),
      behaviors: clone(resolvedBehaviors),
      squads: clone(resolvedSquads),
    };
    // Rejilla de calor de daño recibido (celdas de 1 m).
    this.heatCols = Math.max(1, Math.ceil(this.map.width));
    this.heatRows = Math.max(1, Math.ceil(this.map.height));
    this.damageHeat = new Array(this.heatCols * this.heatRows).fill(0);
    if (this.objective === 'points') {
      this.objectiveZones = pointZonesFor(this.map).map((z, i) => ({
        id: 'zone-' + (i + 1), name: z.name, pos: { x: z.x, y: z.y }, radius: z.r,
        owner: null, progress: 0, progressTeam: null, contested: false, present: [0, 0],
      }));
    } else if (this.objective === 'relic') {
      const home = freeRelicSpawn(this.map);
      this.relic = {
        pos: { ...home }, home: { ...home }, carrierId: null, state: 'ready',
        respawnAt: 0, canPickupAt: 0, captures: [0, 0], target: this.objectiveTarget,
      };
    }
    const teams: Build[][] = [setup.teams.a, setup.teams.b];
    for (const t of [0, 1] as TeamId[]) {
      const builds = teams[t];
      const mobs = (t === 0 ? setup.mobs?.a : setup.mobs?.b) ?? [];
      if (builds.length) {
        const out = this.spawnPositions(t, builds.length);
        const sideBehaviors = t === 0 ? resolvedBehaviors.a : resolvedBehaviors.b;
        builds.forEach((build, i) => {
          const id = (t === 0 ? 'A' : 'B') + (i + 1);
          const unit = this.createUnit(id, t, i, build, out[i], sideBehaviors[i]);
          this.units.push(unit);
          this.unitById.set(id, unit);
          this.built.set(id, computeBuildStats(build));
        });
      }
      if (mobs.length) {
        const W = this.map.width;
        const H = this.map.height;
        const baseX = t === 1 ? W * 0.66 : W * 0.34;
        mobs.forEach((spec, i) => {
          const id = (t === 0 ? 'M' : 'MB') + (i + 1);
          const pos = this.clampToMap({ x: baseX + (t === 1 ? 1.2 : -1.2) * (i % 2), y: H / 2 + (i - (mobs.length - 1) / 2) * 2.6 });
          const unit = this.createBossUnit(id, t, i, spec, pos);
          if (!unit) return;
          this.units.push(unit);
          this.unitById.set(id, unit);
        });
      }
    }
    for (const unit of this.units) this.applyFood(unit);
    this.log('Comenzo la batalla ' + this.mode + ' en ' + this.map.name + '.', undefined, 'system');
    if (this.objective === 'points') this.log('Objetivo: capturar y mantener las zonas de control hasta ' + this.objectiveTarget + ' puntos.', undefined, 'system');
    else if (this.objective === 'relic') this.log('Objetivo: llevar la reliquia a tu base ' + this.objectiveTarget + ' veces.', undefined, 'system');
    this.recordTimelineSample();
    this.nextTimelineAt = TIMELINE_STEP;
  }

  private spawnPositions(team: TeamId, n: number): Vec2[] {
    const H = this.map.height;
    const W = this.map.width;
    const spacing = Math.min(1.2, (H - 3) / Math.max(1, n - 1));
    const total = (n - 1) * spacing;
    const baseX = team === 0 ? W * 0.15 : W * 0.85;
    const out: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const y = H / 2 - total / 2 + i * spacing;
      const col = (n >= 12 && i % 2 === 1) ? (team === 0 ? -1.35 : 1.35) : 0;
      out.push({ x: baseX + col, y });
    }
    return out;
  }

  private createUnit(id: string, team: TeamId, index: number, build: Build, pos: Vec2, behaviorConfig?: UnitBehaviorConfig): UnitState {
    const load = computeBuildStats(build);
    const abilities = {} as Record<AbilityKey, EquippedAbility>;
    const keys: AbilityKey[] = ['q', 'w', 'e', 'head', 'armor', 'shoes', 'potion'];
    for (const k of keys) {
      const ab = load.abilities[k];
      if (ab) abilities[k] = { ...ab, cooldown: { remaining: 0, total: 1 } } as any;
    }
    const weapon = items.weapons[build.weapon];
    const food = items.foods[build.food];
    const behavior = resolveUnitBehaviorConfig(behaviorConfig, build);
    return {
      id, team, displayName: (team === 0 ? 'Azul · ' : 'Rojo · ') + (build.name ?? weapon.names.es) + ' #' + (index + 1), build, stats: load.stats,
      hp: load.stats.maxHealth, energy: load.stats.maxEnergy, alive: true, pos: { ...pos },
      facing: { x: team === 0 ? 1 : -1, y: 0 }, radius: 0.48, order: 'idle', moveTarget: null,
      stance: 'defensive', targetPriority: 'nearest',
      behaviorMode: behavior.mode, behaviorProfileId: behavior.profileId,
      behaviorProfileName: behavior.profile.name, behaviorProfile: cloneBehaviorProfile(behavior.profile),
      storedTargets: {},
      squadId: sanitizeSquadId(behaviorConfig?.squadId),
      anchor: sanitizeAnchor(behaviorConfig?.anchor, defaultAnchor()),
      attackTargetId: null, pendingTarget: null, autoAttackCooldown: 0, abilities: abilities as any,
      foodSource: food ? consumableSource(food.id, 'food') : null, passives: load.passives, listeners: [],
      statuses: [], casting: null, damageLog: [], healLog: [], spellCharges: {},
      statsTotals: { damageDealt: 0, damageTaken: 0, healingDone: 0, overheal: 0, shieldAbsorbed: 0, kills: 0, ccAppliedSeconds: 0, bySpell: {} },
    };
  }

  get(id: string | null | undefined): UnitState | undefined {
    return id ? this.unitById.get(id) : undefined;
  }

  /** Una unidad es objetivo válido si está viva y no es indetectable/intocable (p. ej. Furia del Cielo o invisible). */
  isTargetable(unit: UnitState | undefined): unit is UnitState {
    return !!unit && unit.alive && !this.hasStatus(unit, (s) => s.kind === 'untargetable' || s.kind === 'invisibility');
  }

  enemiesOf(unit: UnitState): UnitState[] {
    return this.units.filter((u) => this.isTargetable(u) && u.team !== unit.team);
  }

  alliesOf(unit: UnitState): UnitState[] {
    return this.units.filter((u) => this.isTargetable(u) && u.team === unit.team);
  }

  private emitSfx(kind: SfxKind, opts: { team?: TeamId; power?: number } = {}): void {
    this.sfx.push({ id: this.sfxSeq++, kind, team: opts.team, power: opts.power });
    if (this.sfx.length > 160) this.sfx.splice(0, this.sfx.length - 160);
  }

  private spellSfxKind(sp: RawSpell, caster: UnitState): SfxKind {
    const txt = [sp.name?.en ?? '', sp.uniquename ?? '', items.weapons[caster.build.weapon]?.names?.en ?? ''].join(' ').toLowerCase();
    if (/fire|flame|ignite|inferno|magma|burn|meteor/.test(txt)) return 'cast_fire';
    if (/frost|ice|frozen|snow|blizzard|cold|glacial/.test(txt)) return 'cast_frost';
    if (/holy|divine|smite|sacred|judic|celestial|radiance|resurrect/.test(txt)) return 'cast_holy';
    if (/nature|thorn|root|leaf|entangl|rejuven|wild|spirit/.test(txt)) return 'cast_nature';
    if (/arcane|void|orb|time|mimic|spatial|enigma/.test(txt)) return 'cast_arcane';
    if (/curse|death|demon|shadow|hellfire|soul|morg/.test(txt)) return 'cast_curse';
    return 'cast_physical';
  }

  private pushLog(text: string, team?: TeamId, kind: CombatLogEntry['kind'] = 'system'): void {
    this.logs.push({ id: this.seq++, t: this.time, text, team, kind });
    if (this.logs.length > 300) this.logs.splice(0, this.logs.length - 300);
  }

  log(text: string, team?: TeamId, kind: CombatLogEntry['kind'] = 'system'): void {
    this.pushLog(text, team, kind);
  }

  private after(delay: number, fn: () => void): void {
    const at = this.time + Math.max(0, delay);
    this.timers.push({ at, seq: this.timerSeq++, fn });
  }

  private oval(kind: EffectVisual['kind'], pos: Vec2, ttl: number, extra: Partial<EffectVisual> = {}): void {
    this.effects.push({ id: this.nextVisual++, kind, pos: { ...pos }, ttl, maxTtl: ttl, ...extra });
    if (this.effects.length > 200) this.effects.splice(0, this.effects.length - 200);
  }

  /** Texto flotante de daño/curación (solo visual; no altera la simulación). */
  private floatingText(pos: Vec2, label: string, color: string): void {
    const id = this.nextVisual++;
    this.effects.push({
      id, kind: 'text', pos: { x: pos.x + ((id % 5) - 2) * 0.1, y: pos.y - 1.05 }, ttl: 0.7, maxTtl: 0.7, label, color,
    });
    if (this.effects.length > 260) this.effects.splice(0, this.effects.length - 260);
  }

  statSum(unit: UnitState, type: string): number {
    let s = 0;
    for (const st of unit.statuses) if (st.kind === 'stat' && st.statType === type) s += (st.value ?? 0) * (st.stacks ?? 1);
    return s;
  }

  ccSlowValue(unit: UnitState): number {
    let s = 0;
    for (const st of unit.statuses) if (st.kind === 'cc' && st.ccType === 'slow') s += st.value ?? 0;
    return Math.max(-0.85, s);
  }

  effectiveMaxHealth(unit: UnitState): number {
    return unit.stats.maxHealth * (1 + this.statSum(unit, 'hitpointsmaxbonus'));
  }

  getArmor(unit: UnitState): number {
    return Math.max(0, unit.stats.armor + this.statSum(unit, 'physicalarmor'));
  }

  getMR(unit: UnitState): number {
    return Math.max(0, unit.stats.magicResistance + this.statSum(unit, 'magicresistance'));
  }

  getCCRes(unit: UnitState): number {
    return Math.max(0, unit.stats.ccResistance + this.statSum(unit, 'crowdcontrolresistance'));
  }

  getAttackSpeed(unit: UnitState): number {
    return Math.max(0.1, unit.stats.attackSpeed * (1 + this.statSum(unit, 'attackspeedbonus')));
  }

  getAttackRange(unit: UnitState): number {
    return Math.max(0.5, unit.stats.attackRange * Math.max(0.1, 1 + this.statSum(unit, 'attackrangebonus')));
  }

  getMoveSpeed(unit: UnitState): number {
    if (unit.stats.moveSpeed <= 0) return 0;
    const mult = 1 + this.statSum(unit, 'movespeedbonus') + this.ccSlowValue(unit);
    return Math.max(0.8, unit.stats.moveSpeed * Math.min(2.5, Math.max(0.15, mult)));
  }

  getCooldownRate(unit: UnitState): number {
    return Math.max(-0.8, unit.stats.cooldownReduction + this.statSum(unit, 'magiccooldownreduction'));
  }

  getCastReduction(unit: UnitState): number {
    return clampNum(unit.stats.castTimeReduction + this.statSum(unit, 'magiccasttimereduction'), 0, 0.9);
  }

  getEnergyCostReduction(unit: UnitState): number {
    return clampNum(unit.stats.energyCostReduction + this.statSum(unit, 'energycostreduction'), 0, 0.9);
  }

  getBonusDefense(unit: UnitState, vsMob = false): number {
    const raw = vsMob
      ? unit.stats.bonusDefensePvE + this.statSum(unit, 'bonusdefensevsmobs')
      : unit.stats.bonusDefensePvP + this.statSum(unit, 'bonusdefensevsplayers');
    return raw > -0.95 ? raw / (1 + Math.abs(raw)) : 0;
  }

  getBonusDamage(unit: UnitState, vsMob = false): number {
    const raw = vsMob
      ? unit.stats.bonusDamagePvE + this.statSum(unit, 'bonusdamagevsmobs')
      : unit.stats.bonusDamagePvP + this.statSum(unit, 'bonusdamagevsplayers');
    return Math.max(-0.8, raw);
  }

  getBonusDamagePvP(unit: UnitState): number {
    return this.getBonusDamage(unit, false);
  }

  hasStatus(unit: UnitState, pred: (s: ActiveStatus) => boolean): boolean {
    return unit.statuses.some(pred);
  }

  isInvincible(unit: UnitState): boolean {
    return this.hasStatus(unit, (s) => s.kind === 'invincibility');
  }

  hasCC(unit: UnitState, type: string): boolean {
    return unit.statuses.some((s) => s.kind === 'cc' && s.ccType === type);
  }

  isStunned(unit: UnitState): boolean {
    return this.hasCC(unit, 'stun') || this.hasCC(unit, 'forcedmovement');
  }

  isRooted(unit: UnitState): boolean {
    return this.hasCC(unit, 'root');
  }

  isSilenced(unit: UnitState): boolean {
    return this.hasCC(unit, 'silence');
  }

  cannotAttack(unit: UnitState): boolean {
    return this.hasCC(unit, 'cannotattack');
  }

  canCastNow(unit: UnitState): boolean {
    return unit.alive && !this.isStunned(unit) && !this.isSilenced(unit);
  }

  /** Respeta los flags del cliente `castablewhenstunned` / `castablewhensilenced`. */
  private spellFlag(sp: RawSpell | undefined, flag: 'castablewhenstunned' | 'castablewhensilenced'): boolean {
    return !!sp && (sp[flag] === 'true' || sp[flag] === true);
  }

  canCastSpellNow(unit: UnitState, sp: RawSpell | undefined): boolean {
    if (!unit.alive) return false;
    if (this.isStunned(unit) && !this.spellFlag(sp, 'castablewhenstunned')) return false;
    if (this.isSilenced(unit) && !this.spellFlag(sp, 'castablewhensilenced')) return false;
    return true;
  }

  /** Elimina estados que se rompen con una acción (invisibilidad al atacar/lanzar). */
  private breakStatusesOnAction(unit: UnitState, flag: 'breakOnAttack' | 'breakOnCast'): void {
    const broken = unit.statuses.filter((s) => s[flag]);
    if (!broken.length) return;
    unit.statuses = unit.statuses.filter((s) => !broken.includes(s));
    for (const s of broken) this.notifySpellRemoved(unit, s.spellId, true);
  }

  /** Energía efectiva por segundo incluyendo `energyregenerationbonus` de buffs activos. */
  getEnergyRegen(unit: UnitState): number {
    const pct = this.statSum(unit, 'energyregenerationbonus');
    return Math.max(0, unit.stats.energyRegen * Math.max(0, 1 + pct));
  }

  canMoveNow(unit: UnitState): boolean {
    return unit.alive && !this.isStunned(unit) && !this.isRooted(unit);
  }

  addStatus(target: UnitState, caster: UnitState, source: SpellSource, data: Partial<ActiveStatus> & { kind: StatusKind; spellId: string; spellName: string; category: string; duration: number }): ActiveStatus {
    const existing = target.statuses.find((s) =>
      s.kind === data.kind && s.spellId === data.spellId && s.sourceUnitId === caster.id &&
      s.statType === data.statType && s.ccType === data.ccType,
    );
    if (existing && (data.kind === 'stat' || data.kind === 'cc' || data.kind === 'ccimmunity' || data.kind === 'spellimmunity' || data.kind === 'dummy')) {
      existing.remaining = Math.max(existing.remaining, data.duration);
      existing.duration = Math.max(existing.duration, data.duration);
      existing.value = data.value ?? existing.value;
      if (data.maxStacks && data.maxStacks > 1) existing.stacks = Math.min(data.maxStacks, (existing.stacks ?? 1) + (data.stacks ?? 1));
      else existing.stacks = Math.max(existing.stacks ?? 1, data.stacks ?? 1);
      return existing;
    }
    const st: ActiveStatus = {
      uid: this.nextStatus++, sourceUnitId: caster.id, sourceTeam: caster.team, sourceItemId: source.itemId,
      appliedAt: this.time, remaining: data.duration, stacks: data.stacks ?? 1, ...data,
    } as ActiveStatus;
    target.statuses.push(st);
    if (data.kind === 'shield') this.emitSfx('shield', { team: caster.team, power: 0.6 });
    return st;
  }

  applyCC(caster: UnitState, target: UnitState, ccType: ActiveStatus['ccType'], duration: number, spellId: string, spellName: string, category: string, opts: {
    value?: number; ignoreResist?: boolean; ignoreCCResistance?: boolean; ignoreBonusDuration?: boolean;
    ignoreDR?: boolean; addDR?: boolean; breakOnDamage?: boolean; breakOnAttack?: boolean; breakOnCast?: boolean;
  } = {}): boolean {
    if (!target.alive || !ccType) return false;
    if (this.isInvincible(target)) return false;
    if (ccType !== 'slow' && ccType !== 'cannotattack') {
      const immune = target.statuses.some((s) => s.kind === 'ccimmunity' && (!s.immunityTypes || s.immunityTypes.includes(ccType) || s.immunityTypes.includes('all')));
      if (immune) return false;
    }
    if (target.statuses.some((s) => s.kind === 'spellimmunity')) return false;
    let finalDur = Math.max(0, duration);
    const skipResist = opts.ignoreResist || opts.ignoreCCResistance;
    if (!skipResist) {
      finalDur *= 100 / (100 + this.getCCRes(target));
      const ccResRaw = target.isBoss
        ? target.stats.bonusCcResistancePvE + this.statSum(target, 'bonusccrvsmobs')
        : target.stats.bonusCcResistancePvP + this.statSum(target, 'bonusccrvsplayers');
      if (ccResRaw > 0) finalDur *= 1 / (1 + Math.min(10, ccResRaw));
    }
    let st: CCState | null = null;
    let ccRule: { addPerSecond: number; decaySeconds: number } | null = null;
    if (!opts.ignoreResist && !opts.ignoreDR) {
      const key = target.id + ':' + ccType;
      st = this.ccStates.get(key) ?? { reduction: 0, lastEnd: 0 };
      ccRule = rules.ccDiminishing.types[ccType] ?? { addPerSecond: 0.3, decaySeconds: 5 };
      if (this.time > st.lastEnd) {
        const decay = (rules.ccDiminishing.maxReduction / Math.max(0.1, ccRule.decaySeconds)) * (this.time - st.lastEnd);
        st.reduction = Math.max(0, st.reduction - decay);
      }
      finalDur *= 1 - st.reduction;
    }
    if (!opts.ignoreResist && opts.ignoreBonusDuration !== true) {
      const bonusRaw = target.isBoss
        ? caster.stats.bonusCcDurationPvE + this.statSum(caster, 'bonusccdurationvsmobs')
        : caster.stats.bonusCcDurationPvP + this.statSum(caster, 'bonusccdurationvsplayers');
      finalDur *= 1 + Math.max(-0.5, bonusRaw);
    }
    if (!opts.ignoreResist) finalDur = Math.max(0.05, finalDur);
    if (st && ccRule && opts.addDR !== false) {
      st.reduction = Math.min(rules.ccDiminishing.maxReduction, st.reduction + finalDur * ccRule.addPerSecond);
      st.lastEnd = this.time + finalDur;
      this.ccStates.set(target.id + ':' + ccType, st);
    }
    const dur = Math.max(0.05, finalDur);
    this.addStatus(target, caster, { itemId: '', slot: 'none', abilityPower: 100, itemPower: 1000, damageGrowth: 1, ccGrowth: 1 }, {
      kind: 'cc', spellId, spellName, category, duration: dur, ccType, value: opts.value ?? 0,
      ...(opts.breakOnDamage ? { breakOnDamage: true } : {}),
      ...(opts.breakOnAttack ? { breakOnAttack: true } : {}),
      ...(opts.breakOnCast ? { breakOnCast: true } : {}),
    });
    target.statsTotals.ccAppliedSeconds += dur;
    if (ccType === 'stun') {
      this.triggerEventListeners(target, 'GotStunned', { targetUnit: caster, caster });
      this.triggerEventPassives(target, 'GotStunned', caster);
    } else if (ccType === 'root') {
      this.triggerEventListeners(target, 'GotRooted', { targetUnit: caster, caster });
      this.triggerEventPassives(target, 'GotRooted', caster);
    } else if (ccType === 'silence') {
      this.triggerEventPassives(target, 'GotSilenced', caster);
    } else if (ccType === 'transformed') {
      this.triggerEventPassives(target, 'GotTransformedByCC', caster);
    } else if (ccType === 'slow') {
      this.triggerEventListeners(target, 'GotSlowed', { targetUnit: caster, caster });
      this.triggerEventPassives(target, 'GotSlowed', caster);
    }
    return true;
  }

  private ccState(key: string): CCState {
    let st = this.ccStates.get(key);
    if (!st) { st = { reduction: 0, lastEnd: 0 }; this.ccStates.set(key, st); }
    return st;
  }

  private cleanDamageLog(target: UnitState): void {
    const cutoff = this.time - rules.focusFire.lookbackSeconds;
    while (target.damageLog.length && target.damageLog[0].at < cutoff) target.damageLog.shift();
  }

  private resilienceFor(attacker: UnitState, target: UnitState): number {
    this.cleanDamageLog(target);
    const ids = new Set<string>();
    for (const e of target.damageLog) ids.add(e.sourceUnitId);
    ids.add(attacker.id);
    const count = ids.size;
    if (count < 2) return 0;
    const table = rules.focusFire.attackers;
    let row = table[0];
    for (const r of table) if (r.count <= count) row = r;
    if (!row) return 0;
    const isMelee = attacker.stats.attackType === 'melee';
    const base = isMelee ? row.melee : row.ranged;
    const pen = clampNum(attacker.stats.clothPenetration + attacker.stats.focusFirePenetration, 0, 0.9);
    return Math.max(0, base * (1 - pen));
  }

  /** Devuelve (creando si hace falta) el acumulador de estadísticas de una habilidad para una unidad. */
  private abilityStat(unit: UnitState, spellId: string, name: string): AbilityStatTotals {
    const key = spellId || 'name:' + (name || 'Otros');
    let rec = unit.statsTotals.bySpell[key];
    if (!rec) {
      rec = { spellId: spellId || key, name: name || 'Otros', damage: 0, healing: 0, overheal: 0, shieldAbsorbed: 0, casts: 0, hits: 0 };
      unit.statsTotals.bySpell[key] = rec;
    } else if (name && (!rec.name || rec.name === rec.spellId)) {
      rec.name = name;
    }
    return rec;
  }

  dealDamage(attacker: UnitState | null, target: UnitState, rawAmount: number, dtype: 'physical' | 'magic' | 'true', opts: { spellId?: string; spellName?: string; isAuto?: boolean; isDot?: boolean; isReflect?: boolean; ignoreResilience?: boolean; isLink?: boolean; ignoreBonus?: boolean } = {}): number {
    if (!target.alive || !Number.isFinite(rawAmount) || rawAmount <= 0) return 0;
    if (this.isInvincible(target)) return 0;
    if (!opts.isLink && attacker && attacker.id !== target.id && this.hasStatus(target, (s) => s.kind === 'untargetable')) return 0;
    const vsMob = target.isBoss === true;
    let dmg = rawAmount;
    if (dtype === 'physical') dmg *= 100 / (100 + this.getArmor(target));
    else if (dtype === 'magic') dmg *= 100 / (100 + this.getMR(target));
    if (attacker && !opts.ignoreBonus) {
      const bonusKey = opts.isAuto
        ? (dtype === 'magic' ? 'magicattackdamagebonus' : 'physicalattackdamagebonus')
        : (dtype === 'magic' ? 'magicspelldamagebonus' : 'physicalspelldamagebonus');
      const baseBonus = opts.isAuto
        ? (dtype === 'magic' ? attacker.stats.magicAttackBonus : attacker.stats.physicalAttackBonus)
        : (dtype === 'magic' ? attacker.stats.magicAbilityBonus : attacker.stats.physicalAbilityBonus);
      const bonus = clampNum(baseBonus + this.statSum(attacker, bonusKey) + this.getBonusDamage(attacker, vsMob), -0.8, 3);
      dmg *= Math.max(0.2, 1 + bonus);
    }
    const def = this.getBonusDefense(target, vsMob);
    if (def > 0) dmg *= 1 - Math.min(0.9, def);
    if (attacker && attacker.id !== target.id && !opts.isReflect && !opts.ignoreResilience) {
      const res = this.resilienceFor(attacker, target);
      if (res > 0) dmg *= 1 - res;
    }
    dmg = Math.floor(dmg);
    if (dmg <= 0) return 0;
    if (attacker && attacker.id !== target.id && !opts.isReflect && !opts.ignoreResilience) {
      target.damageLog.push({ sourceUnitId: attacker.id, at: this.time, melee: attacker.stats.attackType === 'melee' });
    }
    let remaining = dmg;
    for (const sh of target.statuses) {
      if (sh.kind !== 'shield' || !sh.shield || sh.shield.remaining <= 0) continue;
      const take = Math.min(sh.shield.remaining, remaining);
      sh.shield.remaining -= take;
      remaining -= take;
      if (take > 0 && sh.sourceUnitId) {
        const shieldOwner = this.get(sh.sourceUnitId);
        if (shieldOwner) {
          shieldOwner.statsTotals.shieldAbsorbed += take;
          this.abilityStat(shieldOwner, sh.spellId || '', sh.spellName || 'Escudo').shieldAbsorbed += take;
        }
      }
      if (remaining <= 0) break;
    }
    const depleted = target.statuses.filter((s) => s.kind === 'shield' && s.shield && s.shield.remaining <= 0);
    if (depleted.length) {
      target.statuses = target.statuses.filter((s) => s.kind !== 'shield' || (s.shield && s.shield.remaining > 0));
      const breakRemoves = new Set<string>();
      for (const d of depleted) {
        for (const name of d.breakRemovesEffects ?? []) breakRemoves.add(name);
      }
      if (breakRemoves.size) {
        target.statuses = target.statuses.filter((s) => !(s.effectName && breakRemoves.has(s.effectName)));
      }
      for (const d of depleted) this.notifySpellRemoved(target, d.spellId, false);
    }
    const hpLoss = Math.min(target.hp, remaining);
    target.hp -= hpLoss;
    const dealt = dmg - Math.max(0, remaining - hpLoss);
    if (attacker) attacker.statsTotals.damageDealt += dealt;
    target.statsTotals.damageTaken += dealt;
    if (dealt > 0) {
      const cellX = Math.max(0, Math.min(this.heatCols - 1, Math.floor(target.pos.x)));
      const cellY = Math.max(0, Math.min(this.heatRows - 1, Math.floor(target.pos.y)));
      this.damageHeat[cellY * this.heatCols + cellX] += dealt;
    }
    if (attacker && dealt > 0) {
      const statId = opts.isAuto ? 'AUTO' : (opts.spellId ?? '');
      const statName = opts.isAuto ? 'Ataque básico' : (opts.spellName ?? (opts.isReflect ? 'Reflejo' : 'Otros'));
      const stat = this.abilityStat(attacker, statId, statName);
      stat.damage += dealt;
      stat.hits += 1;
      this.emitSfx('hit', { team: attacker.team, power: Math.max(0.15, Math.min(1, dealt / 220)) });
    }
    if (dealt > 0 && !opts.isDot) {
      const dmgColor = dtype === 'magic' ? '#9fcbff' : dtype === 'physical' ? '#ffe0b0' : '#ffffff';
      this.floatingText(target.pos, String(Math.round(dealt)), dmgColor);
    }

    if (dealt > 0 && target.alive && !opts.isLink) this.applyLinksOnDamage(target, dealt);
    if (dealt > 0 && target.alive) {
      if (attacker) {
        this.triggerEventListeners(attacker, 'DoDirectDamage', { targetUnit: target });
        this.triggerEventListeners(attacker, 'DoDamage', { targetUnit: target });
        this.triggerEventPassives(attacker, 'DoDirectDamage', target);
        this.triggerEventPassives(attacker, 'DoDamage', target);
      }
      this.triggerEventListeners(target, 'ReceiveDirectDamage', { targetUnit: attacker ?? undefined, caster: attacker ?? undefined });
      this.triggerEventListeners(target, 'ReceiveDamage', { targetUnit: attacker ?? undefined, caster: attacker ?? undefined });
      this.triggerEventPassives(target, 'ReceiveDirectDamage', attacker ?? undefined);
      this.triggerEventPassives(target, 'ReceiveDamage', attacker ?? undefined);
      if (attacker && attacker.team !== target.team) {
        this.triggerEventListeners(target, 'ReceiveEnemyDamage', { targetUnit: attacker, caster: attacker });
      }
      // Efectos que se rompen al recibir daño (p. ej. sueño de K.O. o invisibilidad).
      const broken = target.statuses.filter((s) => s.breakOnDamage && (s.kind === 'cc' || s.kind === 'invisibility'));
      if (broken.length) {
        target.statuses = target.statuses.filter((s) => !broken.includes(s));
        for (const s of broken) {
          this.notifySpellRemoved(target, s.spellId, true);
          if (s.kind === 'cc') this.log(target.displayName + ' se despertó al recibir daño.', target.team, 'cc');
        }
      }
    }
    if (attacker && attacker.alive && !opts.isReflect) {
      for (const h of attacker.statuses) {
        if (h.kind !== 'healonhit' || !h.healOnHit) continue;
        if (h.healOnHit.chance !== undefined && h.healOnHit.chance < 1 && !this.rng.chance(h.healOnHit.chance)) continue;
        const interval = Math.max(0.1, h.healOnHit.interval ?? 1);
        if (this.time - h.healOnHit.lastReset >= interval) {
          h.healOnHit.lastReset = this.time;
          h.healOnHit.accumulatedHeal = 0;
        }
        let healRaw = dealt * h.healOnHit.percent;
        if (h.healOnHit.maxHealPercent > 0) {
          const cap = Math.max(0, this.effectiveMaxHealth(attacker) * h.healOnHit.maxHealPercent - h.healOnHit.accumulatedHeal);
          healRaw = Math.min(healRaw, cap);
        }
        if (healRaw > 0) {
          h.healOnHit.accumulatedHeal += healRaw;
          this.healUnit(attacker, attacker, healRaw, { spellName: h.spellName, isAbility: false, skipModifiers: h.healOnHit.skipModifiers });
        }
      }
    }
    if (attacker && attacker.alive && !opts.isReflect) {
      const reflects = target.statuses.filter((s) => s.kind === 'reflect' && s.reflect && s.sourceUnitId !== attacker.id);
      for (const r of reflects) {
        const amount = dealt * (r.reflect?.percent ?? 0);
        if (amount > 0) this.dealDamage(target, attacker, amount, r.reflect?.dtype ?? 'magic', { isReflect: true, ignoreResilience: true, spellName: r.spellName });
      }
    }
    if (target.hp <= 0) this.killUnit(target, attacker);
    return dealt;
  }

  // ── Cambiaformas (transformations.json) ──────────────────────────────────
  /** Transforma a la unidad en la forma indicada durante `duration` segundos. */
  applyTransformation(unit: UnitState, type: string, duration: number): void {
    const tf = dataset.transformations[type];
    if (!tf || unit.isBoss || !unit.alive) return;
    if (unit.form) this.revertTransformation(unit, true);
    const savedStats = unit.stats;
    const savedAbilities = unit.abilities;
    const savedPassives = unit.passives;
    const savedRadius = unit.radius;
    const humanMax = Math.max(1, this.effectiveMaxHealth(unit));
    const hpFrac = Math.min(1, Math.max(0.01, unit.hp / humanMax));
    const enFrac = Math.min(1, Math.max(0, unit.energy / Math.max(1, savedStats.maxEnergy)));
    const s = tf.stats;
    const formStats: DerivedStats = {
      ...savedStats,
      maxHealth: s.maxHealth, maxEnergy: s.maxEnergy, armor: s.armor, magicResistance: s.magicResistance,
      ccResistance: s.ccResistance, healthRegen: s.healthRegen, energyRegen: s.energyRegen,
      attackDamage: s.attackDamage, attackSpeed: Math.max(0.05, s.attackSpeed), attackRange: s.attackRange,
      attackType: s.attackType === 'ranged' || s.attackType === 'magic' ? s.attackType : 'melee',
      moveSpeed: s.moveSpeed, physicalAbilityBonus: s.physicalSpellBonus, magicAbilityBonus: s.magicSpellBonus,
      physicalAttackBonus: s.physicalAttackBonus, magicAttackBonus: s.magicAttackBonus,
      healingDealtBonus: s.healBonus, bonusCcDurationPvP: s.ccDurationBonus, abilityPowerWeapon: s.abilityPower,
    };
    const source: SpellSource = {
      itemId: savedStats ? 'FORM:' + type : 'FORM:' + type, slot: 'weapon', abilityPower: s.abilityPower,
      itemPower: savedStats.itemPowerWeapon, damageGrowth: 1.0918, ccGrowth: 1.0564,
    };
    const formAbilities = { ...savedAbilities } as Record<AbilityKey, AbilityRuntime>;
    const put = (key: AbilityKey, sid: string | undefined) => {
      if (!sid || !spells[sid]) { delete formAbilities[key]; return; }
      formAbilities[key] = { key, spellId: sid, source, cooldown: { remaining: 0, total: 1 } };
    };
    put('q', tf.crafts.q[0]); put('w', tf.crafts.w[0]); put('e', tf.crafts.e[0]);
    const formPassives = [...savedPassives];
    for (const pid of tf.crafts.passive) {
      if (spells[pid] && !formPassives.some((p) => p.spellId === pid)) formPassives.push({ spellId: pid, source });
    }
    unit.form = { type, name: tf.name, until: this.time + duration, saved: { stats: savedStats, abilities: savedAbilities, passives: savedPassives, radius: savedRadius } };
    unit.stats = formStats;
    unit.abilities = formAbilities;
    unit.passives = formPassives;
    unit.radius = Math.max(savedRadius, s.collisionRadius);
    unit.casting = null;
    for (const ab of Object.values(formAbilities)) if (ab) ab.combo = null;
    unit.hp = Math.max(1, Math.min(formStats.maxHealth, Math.round(formStats.maxHealth * hpFrac)));
    unit.energy = Math.min(formStats.maxEnergy, Math.round(formStats.maxEnergy * enFrac));
    this.oval('ring', unit.pos, 0.6, { radius: 1.3, color: '#d6a6ff' });
    this.oval('burst', unit.pos, 0.5, { radius: 1.0, color: '#d6a6ff' });
    this.floatingText(unit.pos, tf.name.es, '#e3c4ff');
    this.log(unit.displayName + ' se transformó en ' + tf.name.es + ' (' + duration.toFixed(0) + ' s).', unit.team, 'cast');
  }

  /** Revierte la transformación y restaura estadísticas, habilidades y pasivas humanas. */
  revertTransformation(unit: UnitState, silent = false): void {
    const form = unit.form;
    if (!form) return;
    const formMax = Math.max(1, this.effectiveMaxHealth(unit));
    const hpFrac = Math.min(1, Math.max(0, unit.hp / formMax));
    const saved = form.saved;
    unit.stats = saved.stats;
    unit.abilities = saved.abilities;
    unit.passives = saved.passives;
    unit.radius = saved.radius;
    unit.form = undefined;
    unit.casting = null;
    for (const ab of Object.values(unit.abilities)) if (ab) ab.combo = null;
    if (unit.alive) {
      unit.hp = Math.max(1, Math.min(this.effectiveMaxHealth(unit), Math.round(this.effectiveMaxHealth(unit) * hpFrac)));
      unit.energy = Math.min(unit.stats.maxEnergy, unit.energy);
    }
    if (!silent) {
      this.oval('ring', unit.pos, 0.5, { radius: 1.1, color: '#d6a6ff' });
      this.log(unit.displayName + ' volvió a su forma humana.', unit.team, 'cast');
    }
  }

  /** Devuelve a la vida a un aliado derribado (RESURRECTION). */
  resurrectUnit(healer: UnitState, target: UnitState, restoration: number): void {
    const maxHp = this.effectiveMaxHealth(target);
    target.alive = true;
    target.hp = Math.max(1, Math.round(maxHp * restoration));
    target.energy = Math.min(target.stats.maxEnergy, Math.max(target.energy, target.stats.maxEnergy * 0.3));
    target.statuses = [];
    target.listeners = [];
    target.casting = null;
    target.order = 'idle';
    target.moveTarget = null;
    target.attackTargetId = null;
    target.damageLog = [];
    target.healLog = [];
    target.deathAt = undefined;
    target.reviveBlockedUntil = this.time + 180;
    target.pendingSoulLink = undefined;
    for (const ab of Object.values(target.abilities)) if (ab) ab.combo = null;
    this.oval('ring', target.pos, 0.7, { radius: 1.4, color: '#ffe08a' });
    this.oval('burst', target.pos, 0.6, { radius: 1.0, color: '#ffe08a' });
    this.floatingText(target.pos, '¡Resucitado!', '#ffe08a');
    this.log(healer.displayName + ' resucitó a ' + target.displayName + ' con ' + Math.round(restoration * 100) + ' % de salud.', healer.team, 'heal');
  }

  killUnit(target: UnitState, killer: UnitState | null): void {
    if (!target.alive) return;
    if (target.form) this.revertTransformation(target, true);
    target.alive = false;
    target.hp = 0;
    target.casting = null;
    target.movingSpells = [];
    target.statuses = [];
    target.listeners = [];
    target.pendingSoulLink = undefined;
    for (const ab of Object.values(target.abilities)) if (ab) ab.combo = null;
    target.deathAt = this.time;
    this.heatDeaths.push({ x: target.pos.x, y: target.pos.y, team: target.team, t: this.time });
    if (this.relic?.carrierId === target.id) this.dropRelic(target.pos);
    this.emitSfx('death', { team: target.team, power: target.isBoss ? 1 : 0.6 });
    if (killer) killer.statsTotals.kills += 1;
    const killText = (killer ? killer.displayName : 'El entorno') + ' eliminó a ' + target.displayName + '.';
    this.log(killText, killer?.team, 'kill');
    this.recordTimelineEvent({ kind: 'kill', team: killer?.team, unitId: target.id, text: killText, pos: { ...target.pos } });
    this.oval('burst', target.pos, 0.7, { radius: 1.2, color: target.team === 0 ? this.map.theme.teamA : this.map.theme.teamB });
    this.checkElimination();
  }

  private isHealerWeapon(unit: UnitState): boolean {
    const branch = items.weapons[unit.build.weapon]?.branch ?? '';
    return branch.startsWith('holy') || branch.startsWith('nature');
  }

  healingSicknessValue(target: UnitState, extraHealerId: string | null): number {
    const cutoff = this.time - rules.healingSickness.lookbackSeconds;
    target.healLog = target.healLog.filter((e) => e.at >= cutoff);
    const ids = new Set<string>(target.healLog.map((e) => e.sourceUnitId));
    if (extraHealerId) ids.add(extraHealerId);
    const n = ids.size;
    if (n < 2) return 0;
    let best = 0;
    for (let c = 2; c <= n; c++) {
      const buff = rules.healingSickness.buffs['HEALINGSICKNESS_' + c];
      if (buff) best = buff.value;
    }
    return Math.max(0, Math.min(0.7, best));
  }

  healUnit(healer: UnitState, target: UnitState, scaledAmount: number, opts: { spellId?: string; spellName?: string; isAbility?: boolean; skipLink?: boolean; skipModifiers?: boolean } = {}): number {
    if (!target.alive || !Number.isFinite(scaledAmount) || scaledAmount <= 0) return 0;
    if (this.hasStatus(target, (s) => s.kind === 'cannotheal' || (s.kind === 'cc' && s.ccType === 'cannotattack' && s.spellId === 'CANNOTRECEIVEHEALING'))) return 0;
    let amount = scaledAmount;
    if (!opts.skipModifiers) {
      const healerBonus = clampNum(healer.stats.healingDealtBonus + this.statSum(healer, 'healbonus'), -0.7, 5);
      amount *= Math.max(0.3, 1 + healerBonus);
      const received = clampNum(target.stats.healingReceivedBonus + this.statSum(target, 'healmodifier'), -0.7, 5);
      amount *= Math.max(0, 1 + received);
      const counts = !!opts.isAbility && opts.spellName !== ' ' && this.isHealerWeapon(healer);
      const sick = this.healingSicknessValue(target, counts ? healer.id : null);
      if (sick > 0) amount *= 1 - sick;
      amount = Math.max(0, Math.round(amount));
    } else {
      amount = Math.max(0, Math.round(amount));
    }
    if (amount <= 0) return 0;
    const counts = !opts.skipModifiers && !!opts.isAbility && opts.spellName !== ' ' && this.isHealerWeapon(healer);
    if (counts) target.healLog.push({ sourceUnitId: healer.id, at: this.time });
    const maxHp = this.effectiveMaxHealth(target);
    const actual = Math.min(amount, maxHp - target.hp);
    const overhealAmount = Math.max(0, amount - actual);
    const healStat = this.abilityStat(healer, opts.spellId ?? '', opts.spellName && opts.spellName !== ' ' ? opts.spellName : 'Curación');
    if (amount > 0) healStat.hits += 1;
    if (overhealAmount > 0) {
      healer.statsTotals.overheal += overhealAmount;
      healStat.overheal += overhealAmount;
    }
    if (actual > 0) {
      target.hp += actual;
      healer.statsTotals.healingDone += actual;
      healStat.healing += actual;
      this.emitSfx('heal', { team: healer.team, power: Math.max(0.15, Math.min(1, actual / 160)) });
      this.floatingText(target.pos, '+' + Math.round(actual), '#8ef0b0');
      if (actual >= 15 && Math.abs(target.pos.x - healer.pos.x) + Math.abs(target.pos.y - healer.pos.y) < 30) {
        this.oval('burst', target.pos, 0.45, { radius: 0.9, color: '#6fe39a' });
      }
      if (!opts.skipLink) this.applyLinksOnHeal(healer, target, actual);
    }
    return actual;
  }

  // ── Enlace de almas (SOUL_LINK) ────────────────────────────────────────────
  private linkedPartner(target: UnitState): { other: UnitState; link: SoulLinkState } | null {
    for (const link of this.links) {
      if (this.time > link.expiresAt) continue;
      const otherId = link.aId === target.id ? link.bId : link.bId === target.id ? link.aId : null;
      if (!otherId) continue;
      const other = this.get(otherId);
      if (other && other.alive) return { other, link };
    }
    return null;
  }

  /**
   * Redirección de daño de Enlace de almas:
   * - dos aliados: 50 % del daño recibido por uno se reparte con el otro;
   * - aliado + enemigo: el 10 % del daño recibido por el aliado se redirige al enemigo;
   * - dos enemigos: el 10 % del daño recibido por uno se inflige al otro.
   */
  private applyLinksOnDamage(target: UnitState, dealt: number): void {
    if (this.linkDepth >= 2) return;
    const pair = this.linkedPartner(target);
    if (!pair) return;
    const { other, link } = pair;
    const bothAllies = target.team === link.team && other.team === link.team;
    const bothEnemies = target.team !== link.team && other.team !== link.team;
    this.linkDepth += 1;
    try {
      if (bothAllies) {
        const share = Math.floor(dealt * 0.5);
        if (share > 0) {
          target.hp = Math.min(this.effectiveMaxHealth(target), target.hp + share);
          this.dealDamage(null, other, share, 'true', { isLink: true, ignoreResilience: true, spellName: 'Enlace de almas' });
        }
      } else if (bothEnemies) {
        const share = Math.floor(dealt * 0.1);
        if (share > 0) this.dealDamage(null, other, share, 'true', { isLink: true, ignoreResilience: true, spellName: 'Enlace de almas' });
      } else if (target.team === link.team) {
        const share = Math.floor(dealt * 0.1);
        if (share > 0) this.dealDamage(null, other, share, 'true', { isLink: true, ignoreResilience: true, spellName: 'Enlace de almas' });
      }
      this.oval('line', target.pos, 0.3, { pos: target.pos, length: dist(target.pos, other.pos), angle: Math.atan2(other.pos.y - target.pos.y, other.pos.x - target.pos.x), width: 0.32, color: '#8fd0ff' });
    } finally {
      this.linkDepth -= 1;
    }
  }

  /**
   * Redirección de curación de Enlace de almas:
   * - dos aliados: el otro aliado recibe además el 75 % de la curación;
   * - enemigo + aliado: el 50 % de la curación recibida por el enemigo pasa al aliado.
   */
  private applyLinksOnHeal(healer: UnitState, target: UnitState, actual: number): void {
    if (this.linkDepth >= 2 || actual <= 0) return;
    const pair = this.linkedPartner(target);
    if (!pair) return;
    const { other, link } = pair;
    const bothAllies = target.team === link.team && other.team === link.team;
    this.linkDepth += 1;
    try {
      if (bothAllies) {
        this.healUnit(healer, other, actual * 0.75, { spellName: 'Enlace de almas', isAbility: false, skipLink: true });
      } else if (target.team !== link.team && other.team === link.team) {
        this.healUnit(healer, other, actual * 0.5, { spellName: 'Enlace de almas', isAbility: false, skipLink: true });
      }
    } finally {
      this.linkDepth -= 1;
    }
  }

  /** Registra el primer objetivo o cierra el enlace con el segundo (SOUL_LINK). */
  private handleSoulLink(caster: UnitState, sp: RawSpell, targetUnit: UnitState | undefined): void {
    if (!arr(sp.link).length || !targetUnit) return;
    const pending = caster.pendingSoulLink;
    if (pending && pending.expiresAt >= this.time) {
      caster.pendingSoulLink = undefined;
      const first = this.get(pending.unitId);
      if (!first || !first.alive || first.id === targetUnit.id || dist(first.pos, targetUnit.pos) > 15) {
        this.log(caster.displayName + ' no pudo completar Enlace de almas.', caster.team, 'system');
        return;
      }
      this.links = this.links.filter((l) => !((l.aId === first.id && l.bId === targetUnit.id) || (l.aId === targetUnit.id && l.bId === first.id)));
      this.links.push({ id: this.linkUid++, aId: first.id, bId: targetUnit.id, team: caster.team, casterId: caster.id, expiresAt: this.time + 5 });
      this.oval('line', first.pos, 0.6, { pos: first.pos, length: dist(first.pos, targetUnit.pos), angle: Math.atan2(targetUnit.pos.y - first.pos.y, targetUnit.pos.x - first.pos.x), width: 0.4, color: '#8fd0ff' });
      this.oval('ring', first.pos, 0.5, { radius: 1.0, color: '#8fd0ff' });
      this.oval('ring', targetUnit.pos, 0.5, { radius: 1.0, color: '#8fd0ff' });
      this.log(caster.displayName + ' enlazó las almas de ' + first.displayName + ' y ' + targetUnit.displayName + '.', caster.team, 'cast');
    } else {
      caster.pendingSoulLink = { unitId: targetUnit.id, expiresAt: this.time + 8.2 };
      this.oval('ring', targetUnit.pos, 0.5, { radius: 1.0, color: '#8fd0ff' });
    }
  }

  /** Marca el inicio de la resolución de un turno WEGO: cada unidad podrá lanzar como máximo una habilidad. */
  beginTurnResolution(): void {
    this.inTurnResolution = true;
    for (const u of this.units) u.turnCasts = 0;
  }

  /** Cierra la ventana de resolución del turno (vuelve la planificación congelada). */
  endTurnResolution(): void {
    this.inTurnResolution = false;
  }

  applyCommand(player: TeamId, cmd: Command): void {
    const ids = cmd.unitIds.filter((id) => this.unitById.get(id)?.team === player && this.unitById.get(id)?.alive);
    if (!ids.length) return;
    if (this.recordedCommands.length < 20000) {
      this.recordedCommands.push({
        ...cmd, player, unitIds: ids.slice(),
        pos: cmd.pos ? { x: cmd.pos.x, y: cmd.pos.y } : undefined,
      });
    }
    const units = ids.map((id) => this.unitById.get(id)!);
    const color = this.teamColor(player);
    if (cmd.type === 'stance') {
      const stance = cmd.stance;
      if (stance !== 'aggressive' && stance !== 'defensive' && stance !== 'hold') return;
      for (const u of units) {
        u.stance = stance;
        if (u.order !== 'attack') u.attackTargetId = null;
        this.oval('ring', u.pos, 0.5, { radius: 0.7, color: stance === 'aggressive' ? '#ff9d6e' : stance === 'hold' ? '#ffd166' : '#8fd0ff' });
      }
      return;
    }
    if (cmd.type === 'priority') {
      const priority = cmd.priority;
      if (priority !== 'nearest' && priority !== 'lowestHp' && priority !== 'healer' && priority !== 'boss') return;
      for (const u of units) {
        u.targetPriority = priority;
        if (u.order !== 'attack') u.attackTargetId = null;
      }
      this.oval('ring', units[0].pos, 0.45, { radius: 0.6, color: '#d6a6ff' });
      return;
    }
    if (cmd.type === 'behavior') {
      const one = (mode: unknown) => mode === 'auto' || mode === 'manual';
      let nextProfile: ReturnType<typeof sanitizeBehaviorProfile> | null = null;
      if (cmd.behaviorMode !== undefined && !one(cmd.behaviorMode)) return;
      if (cmd.behaviorProfile) nextProfile = sanitizeBehaviorProfile(cmd.behaviorProfile, cmd.behaviorProfileId);
      else if (cmd.behaviorProfileId) {
        const builtin = getBuiltinBehaviorProfile(cmd.behaviorProfileId);
        if (builtin) nextProfile = builtin;
      }
      const hasSquad = cmd.squadId !== undefined;
      const hasAnchor = cmd.anchor !== undefined || cmd.anchorRadius !== undefined;
      if (cmd.behaviorMode === undefined && !nextProfile && !hasSquad && !hasAnchor) return;
      for (const u of units) {
        if (cmd.behaviorMode === 'auto' || cmd.behaviorMode === 'manual') u.behaviorMode = cmd.behaviorMode;
        if (nextProfile) {
          const prof = cloneBehaviorProfile(nextProfile);
          u.behaviorProfile = cloneBehaviorProfile(prof);
          u.behaviorProfileId = prof.id;
          u.behaviorProfileName = prof.name;
          u.stance = prof.stance;
          u.targetPriority = prof.priority;
          if (u.order !== 'attack') u.attackTargetId = null;
        }
        if (hasSquad) u.squadId = sanitizeSquadId(cmd.squadId);
        if (cmd.anchor !== undefined) {
          const normalized = sanitizeAnchor(cmd.anchor, defaultAnchor());
          u.anchor = cmd.anchorRadius !== undefined ? sanitizeAnchor({ ...normalized, radius: cmd.anchorRadius }, normalized) : normalized;
        } else if (cmd.anchorRadius !== undefined) {
          u.anchor = sanitizeAnchor({ ...u.anchor, radius: cmd.anchorRadius }, u.anchor);
        }
      }
      const colorMode = cmd.behaviorMode === 'manual' ? '#ffd166' : cmd.behaviorMode === 'auto' ? '#8fd0ff' : this.teamColor(player);
      for (const u of units) this.oval('ring', u.pos, 0.5, { radius: 0.72, color: colorMode });
      const pieces: string[] = [];
      if (cmd.behaviorMode) pieces.push('control ' + (cmd.behaviorMode === 'manual' ? 'manual' : 'automático'));
      if (nextProfile) pieces.push((pieces.length ? 'perfil ' : 'perfil ') + nextProfile.name);
      if (hasSquad) pieces.push('escuadrón ' + sanitizeSquadId(cmd.squadId));
      if (hasAnchor) pieces.push('ancla actualizada');
      const names = nextProfile ? ' · ' + nextProfile.name : '';
      const modeTxt = cmd.behaviorMode === 'manual' ? 'manual' : cmd.behaviorMode === 'auto' ? 'automático' : 'comportamiento';
      const text = (units.length === 1 ? units[0].displayName : units.length + ' unidades') + ': ' + (pieces.length ? pieces.join(' · ') : 'control ' + modeTxt + names) + '.';
      this.log(text, player, 'system');
      const evBits: string[] = [];
      if (cmd.behaviorMode) evBits.push(cmd.behaviorMode === 'manual' ? '✋ Manual' : '🤖 Auto');
      if (nextProfile) evBits.push((evBits.length ? '⚙ Perfil · ' : '⚙ Perfil · ') + nextProfile.name);
      if (hasSquad) evBits.push('🛡 Escuadrón ' + sanitizeSquadId(cmd.squadId));
      if (hasAnchor) evBits.push('⚓ Ancla');
      if (!evBits.length) evBits.push('⚙ ' + modeTxt + names);
      this.recordTimelineEvent({
        kind: 'behavior', team: player, unitId: units[0].id, text: evBits.join(' · '),
        pos: { ...units[0].pos },
      });
      return;
    }
    const queued = !!cmd.queue && (cmd.type === 'move' || cmd.type === 'attack' || cmd.type === 'attackMove' || cmd.type === 'cast');
    if (!queued) {
      for (const u of units) {
        u.orderQueue = [];
        u.queuedCastPending = false;
        u.navPath = null;
        u.navTarget = null;
        u.navIndex = 0;
      }
    }
    const formation = (cmd.type === 'move' || cmd.type === 'attackMove') && cmd.pos && units.length > 1
      ? this.formationTargets(units, cmd.pos)
      : null;
    const enqueue = (u: UnitState, q: QueuedOrder) => {
      if (!u.orderQueue) u.orderQueue = [];
      if (u.orderQueue.length >= 8) return;
      u.orderQueue.push(q);
      const idle = !u.casting && !u.queuedCastPending && !u.moveTarget && !u.attackTargetId && (u.order === 'idle' || u.order === 'hold');
      if (idle) this.advanceOrderQueue(u);
    };
    if (cmd.type === 'stop') {
      units.forEach((u) => this.stopUnit(u));
      for (const u of units) this.oval('ring', u.pos, 0.35, { radius: 0.55, color });
      return;
    }
    if (cmd.type === 'hold') {
      units.forEach((u) => { this.stopUnit(u); u.order = 'hold'; });
      for (const u of units) this.oval('ring', u.pos, 0.45, { radius: 0.62, color: '#ffd166' });
      return;
    }
    if (cmd.type === 'move' && cmd.pos) {
      for (const u of units) {
        const target = formation?.get(u.id) ?? cmd.pos;
        if (queued) enqueue(u, { type: 'move', pos: { x: target.x, y: target.y } });
        else this.orderMove(u, target);
      }
      // Confirmación visual de la orden en el centro de la formación / destino.
      const dest = this.clampToMap(cmd.pos);
      this.oval('ring', dest, 0.55, { radius: 0.42, color });
      this.oval('circle', dest, 0.4, { radius: 0.22, color });
      return;
    }
    if (cmd.type === 'attack' && cmd.targetUnitId) {
      const target = this.unitById.get(cmd.targetUnitId);
      if (!target || target.team === player) return;
      for (const u of units) {
        if (queued) enqueue(u, { type: 'attack', targetUnitId: target.id });
        else this.orderAttack(u, target);
      }
      this.oval('ring', target.pos, 0.5, { radius: target.radius + 0.38, color: '#ff8f84' });
      return;
    }
    if (cmd.type === 'attackMove' && cmd.pos) {
      for (const u of units) {
        const target = formation?.get(u.id) ?? cmd.pos;
        if (queued) enqueue(u, { type: 'attackMove', pos: { x: target.x, y: target.y } });
        else this.orderAttackMove(u, target);
      }
      const dest = this.clampToMap(cmd.pos);
      this.oval('ring', dest, 0.55, { radius: 0.46, color: '#ffd166' });
      this.oval('circle', dest, 0.4, { radius: 0.24, color: '#ffd166' });
      return;
    }
    if (cmd.type === 'cast' && cmd.abilityKey) {
      for (const u of units) {
        if (queued) enqueue(u, { type: 'cast', abilityKey: cmd.abilityKey, pos: cmd.pos ? { x: cmd.pos.x, y: cmd.pos.y } : undefined, targetUnitId: cmd.targetUnitId });
        else this.castAbility(u, cmd.abilityKey, cmd.pos, cmd.targetUnitId);
      }
    }
  }

  /** Escuadrón configurado de un equipo (siempre existe; usa el predeterminado si no). */
  getSquadConfig(team: TeamId, squadId: string): SquadConfig {
    const id = sanitizeSquadId(squadId);
    return this.squadConfigs[team].find((s) => s.id === id) ?? defaultSquadConfig(id);
  }

  /** Estado táctico actual del escuadrón (engage = cargar; regroup = retirarse y reagrupar). */
  getSquadTacticState(team: TeamId, squadId: string): SquadTacticState {
    const id = sanitizeSquadId(squadId);
    return this.squadTactics.get(team + ':' + id)?.state ?? 'engage';
  }

  /**
   * Punto fijo de reagrupamiento del escuadrón mientras está en `regroup`.
   * Se calcula una sola vez al iniciar el repliegue (unos metros detrás del
   * centro, lejos del enemigo) para que las unidades no sigan retrocediendo
   * indefinidamente mientras se reagrupan.
   */
  getSquadRallyPoint(team: TeamId, squadId: string): Vec2 | null {
    const id = sanitizeSquadId(squadId);
    const info = this.squadTactics.get(team + ':' + id);
    if (!info || info.state !== 'regroup' || !info.rallyPoint) return null;
    return { x: info.rallyPoint.x, y: info.rallyPoint.y };
  }

  private computeSquadRallyPoint(team: TeamId, config: SquadConfig): Vec2 {
    const center = squadCenter(this, team, config.id);
    const foes = this.units.filter((u) => u.team !== team && this.isTargetable(u));
    let away: Vec2;
    if (foes.length) {
      let ex = 0; let ey = 0;
      for (const f of foes) { ex += f.pos.x; ey += f.pos.y; }
      ex /= foes.length; ey /= foes.length;
      const dx = center.x - ex; const dy = center.y - ey;
      const dl = Math.hypot(dx, dy);
      away = dl > 0.05 ? { x: dx / dl, y: dy / dl } : { x: team === 0 ? -1 : 1, y: 0 };
    } else {
      away = { x: team === 0 ? -1 : 1, y: 0 };
    }
    // Repliegue corto: entre 1,5 y 3,5 m (35 % del radio de reagrupamiento).
    const step = Math.max(1.5, Math.min(3.5, config.kiteCycle.rallyRadius * 0.35));
    return this.clampToMap({ x: center.x + away.x * step, y: center.y + away.y * step });
  }

  private squadStatusFrom(team: TeamId, config: SquadConfig): SquadStatus {
    const members = squadMembers(this, team, config.id).filter((u) => !u.isBoss);
    const alive = members.filter((u) => u.alive);
    const leader = alive[0];
    const cycle = config.kiteCycle;
    let hp = 0; let maxHp = 0;
    for (const u of members) {
      maxHp += Math.max(1, this.effectiveMaxHealth(u));
      if (u.alive) hp += Math.max(0, u.hp);
    }
    const hpPct = maxHp > 0 ? Math.round((hp / maxHp) * 1000) / 10 : 0;
    const readyPct = alive.length ? Math.round(squadReadyPct(this, team, config.id, cycle.coreKeys) * 10) / 10 : 100;
    const groupedPct = alive.length ? Math.round(squadGroupedPct(this, team, config.id, cycle.rallyRadius, leader?.pos) * 10) / 10 : 0;
    return {
      id: config.id, name: config.name, enabled: cycle.enabled,
      state: this.getSquadTacticState(team, config.id),
      hpPct, readyPct, groupedPct, alive: alive.length, total: members.length,
      ...(leader ? { leaderId: leader.id } : {}),
      retreatBelowPct: cycle.retreatBelowPct, engageAbovePct: cycle.engageAbovePct, rallyRadius: cycle.rallyRadius,
    };
  }

  squadStatusFor(team: TeamId, squadId: string): SquadStatus {
    return this.squadStatusFrom(team, this.getSquadConfig(team, squadId));
  }

  squadStatuses(team: TeamId): SquadStatus[] {
    return this.squadConfigs[team].map((cfg) => this.squadStatusFrom(team, cfg));
  }

  /**
   * Director determinista de escuadrones: revisa una vez por tick el ciclo de
   * kiteo (listas por cooldowns y agrupamiento) y cambia el estado compartido
   * `engage`/`regroup` de todo el escuadrón a la vez.
   */
  private updateSquadTactics(): void {
    for (const team of [0, 1] as TeamId[]) {
      for (const config of this.squadConfigs[team]) {
        const key = team + ':' + config.id;
        const prev = this.squadTactics.get(key) ?? { state: 'engage' as SquadTacticState, since: 0 };
        const prefix = config.kiteCycle;
        const alive = squadAliveMembers(this, team, config.id).filter((u) => !u.isBoss);
        if (!prefix.enabled || alive.length === 0) {
          if (prev.state !== 'engage') this.squadTactics.set(key, { state: 'engage', since: this.time });
          continue;
        }
        const status = this.squadStatusFrom(team, config);
        let next: SquadTacticState = prev.state;
        if (prev.state === 'engage') {
          if (status.readyPct < prefix.retreatBelowPct - 1e-9) next = 'regroup';
        } else {
          const timedOut = prefix.maxRetreatSec > 0 && this.time - prev.since >= prefix.maxRetreatSec - 1e-9;
          const rallied = status.readyPct >= prefix.engageAbovePct - 1e-9 && status.groupedPct >= prefix.regroupPct - 1e-9;
          if (rallied || timedOut) next = 'engage';
        }
        if (next === prev.state) {
          if (!this.squadTactics.has(key)) this.squadTactics.set(key, prev);
          continue;
        }
        const nextInfo: { state: SquadTacticState; since: number; rallyPoint?: Vec2 } = { state: next, since: this.time };
        if (next === 'regroup') nextInfo.rallyPoint = this.computeSquadRallyPoint(team, config);
        this.squadTactics.set(key, nextInfo);
        const leader = alive[0];
        const center = squadCenter(this, team, config.id);
        const detail = next === 'regroup'
          ? 'listas ' + Math.round(status.readyPct) + ' % < ' + prefix.retreatBelowPct + ' %'
          : 'listas ' + Math.round(status.readyPct) + ' %, agrupados ' + Math.round(status.groupedPct) + ' %';
        const text = (next === 'regroup' ? '🛡 ' : '⚔ ') + config.name + (next === 'regroup' ? ' se retira a reagrupar' : ' vuelve a cargar') + ' (' + detail + ').';
        this.log(text, team, 'system');
        this.recordTimelineEvent({
          kind: 'squad', team, unitId: leader?.id, text,
          pos: leader ? { ...leader.pos } : { ...center },
        });
      }
    }
  }

  /** Interrumpe un casteo o canalización en curso (movimiento, aturdimiento, silencio u otra orden). */
  interruptCasting(unit: UnitState, reason: string, mode: 'cancel' | 'interrupt' = 'interrupt'): void {
    const c = unit.casting;
    if (!c) return;
    const kindLabel = c.channel ? 'canalización' : 'casteo';
    const spellNm = unit.abilities[c.abilityKey]?.label?.es ?? spells[c.spellId]?.name.es ?? c.spellId;
    unit.casting = null;
    if (c.channel) this.finishChannel(unit, c, mode);
    this.log('Se interrumpió la ' + kindLabel + ' de ' + spellNm + ' (' + unit.displayName + '): ' + reason + '.', unit.team, 'cast');
    this.oval('burst', unit.pos, 0.35, { radius: 0.6, color: '#ffb46b' });
  }

  /** Completa una canalización y ejecuta su `endeffect` si la forma de terminar no lo impide. */
  private finishChannel(unit: UnitState, casting: NonNullable<UnitState['casting']>, mode: 'complete' | 'cancel' | 'interrupt'): void {
    const endSpellId = casting.channelEndSpellId;
    if (!endSpellId) return;
    if (mode === 'cancel' && casting.cancelPreventsEnd) return;
    if (mode === 'interrupt' && casting.interruptPreventsEnd) return;
    const endSpell = spells[endSpellId];
    if (!endSpell) return;
    const targetUnit = this.get(casting.channel?.targetUnitId ?? casting.targetUnitId);
    const targetPos = casting.channel?.targetPos ?? casting.targetPos ?? unit.pos;
    const dir = casting.channel?.dir ?? casting.dir ?? unit.facing;
    this.beginSpell(unit, undefined, casting.source, endSpell, targetUnit, targetPos, dir, { triggerPassives: false });
  }

  stopUnit(unit: UnitState): void {
    if (unit.casting) this.interruptCasting(unit, 'orden de detención', 'cancel');
    unit.order = 'idle';
    unit.moveTarget = null;
    unit.attackTargetId = null;
    unit.orderQueue = [];
    unit.queuedCastPending = false;
    unit.navPath = null;
    unit.navTarget = null;
    unit.navIndex = 0;
  }

  /** Ejecuta una orden encolada; si la siguiente no es válida se salta a la siguiente. */
  private executeQueuedOrder(unit: UnitState, q: QueuedOrder): boolean {
    if (!unit.alive) return false;
    if (q.type === 'move' && q.pos) { this.orderMove(unit, q.pos); return true; }
    if (q.type === 'attackMove' && q.pos) { this.orderAttackMove(unit, q.pos); return true; }
    if (q.type === 'attack' && q.targetUnitId) {
      const target = this.get(q.targetUnitId);
      if (!target || !target.alive || target.team === unit.team) return false;
      this.orderAttack(unit, target);
      return true;
    }
    if (q.type === 'cast' && q.abilityKey) {
      const ok = this.castAbility(unit, q.abilityKey, q.pos, q.targetUnitId);
      if (ok) unit.queuedCastPending = true;
      return ok;
    }
    return false;
  }

  /** Saca y ejecuta la siguiente orden de la cola de la unidad. Devuelve true si ejecutó alguna. */
  private advanceOrderQueue(unit: UnitState): boolean {
    if (!unit.orderQueue || !unit.orderQueue.length || unit.casting) return false;
    let guard = 0;
    while (unit.orderQueue.length && guard++ < 9) {
      const q = unit.orderQueue.shift()!;
      if (this.executeQueuedOrder(unit, q)) return true;
    }
    return false;
  }

  private orderMove(unit: UnitState, pos: Vec2): void {
    // Mover cancela los casteos y canalizaciones que no permiten movimiento; las que sí lo permiten siguen activas.
    if (unit.casting && !unit.casting.allowMovement) this.interruptCasting(unit, 'movimiento', 'cancel');
    unit.order = 'move';
    unit.moveTarget = this.clampToMap(pos);
    unit.attackTargetId = null;
  }

  private orderAttack(unit: UnitState, target: UnitState): void {
    if (unit.casting) this.interruptCasting(unit, 'orden de ataque', 'cancel');
    unit.order = 'attack';
    unit.attackTargetId = target.id;
    unit.moveTarget = null;
  }

  private orderAttackMove(unit: UnitState, pos: Vec2): void {
    if (unit.casting && !unit.casting.allowMovement) this.interruptCasting(unit, 'movimiento', 'cancel');
    unit.order = 'attackMove';
    unit.moveTarget = this.clampToMap(pos);
    unit.attackTargetId = null;
  }

  clampToMap(pos: Vec2): Vec2 {
    const r = MAP_MARGIN;
    return { x: clampNum(pos.x, r, this.map.width - r), y: clampNum(pos.y, r, this.map.height - r) };
  }

  /**
   * Calcula destinos de formación para un grupo que se mueve al punto `center`:
   * rejilla en bloque orientada hacia la dirección de avance, con separación entre
   * unidades y respetando mapa y obstáculos. El orden es determinista (distancia
   * al destino y luego id).
   */
  formationTargets(units: UnitState[], center: Vec2): Map<string, Vec2> {
    const out = new Map<string, Vec2>();
    const live = units.filter((u) => u.alive);
    if (!live.length) return out;
    if (live.length === 1) {
      out.set(live[0].id, this.clampToMap(center));
      return out;
    }
    let cx = 0;
    let cy = 0;
    for (const u of live) { cx += u.pos.x; cy += u.pos.y; }
    cx /= live.length;
    cy /= live.length;
    let dir = { x: center.x - cx, y: center.y - cy };
    const dl = Math.hypot(dir.x, dir.y);
    dir = dl > 0.08 ? { x: dir.x / dl, y: dir.y / dl } : { x: 1, y: 0 };
    const right = { x: -dir.y, y: dir.x };
    const cols = Math.ceil(Math.sqrt(live.length));
    const rows = Math.ceil(live.length / cols);
    const spacing = Math.max(1.2, ...live.map((u) => u.radius * 2.1));
    const ordered = live.slice().sort((a, b) => dist(a.pos, center) - dist(b.pos, center) || a.id.localeCompare(b.id));
    for (let i = 0; i < ordered.length; i++) {
      const u = ordered[i];
      const row = Math.floor(i / cols);
      const col = i % cols;
      const forward = ((rows - 1) / 2 - row) * spacing;
      const side = (col - (cols - 1) / 2) * spacing;
      const raw = { x: center.x + dir.x * forward + right.x * side, y: center.y + dir.y * forward + right.y * side };
      out.set(u.id, this.clampMoveOrder(u, raw, Infinity));
    }
    return out;
  }

  /**
   * Limita un destino de movimiento a maxDistance desde la posición actual de la
   * unidad, lo mantiene dentro del mapa y lo saca de obstáculos si cae dentro.
   * Se usa en el modo por turnos (rango = velocidad × duración del turno) y para
   * mantener las marcas de destino dentro del alcance permitido.
   */
  clampMoveOrder(unit: UnitState, pos: Vec2, maxDistance = Infinity): Vec2 {
    if (!Number.isFinite(maxDistance)) maxDistance = Infinity;
    let target = { x: pos.x, y: pos.y };
    let delta = sub(target, unit.pos);
    let d = len(delta);
    if (Number.isFinite(maxDistance) && d > maxDistance && d > 1e-6) {
      target = add(unit.pos, scale(norm(delta), maxDistance));
    }
    target = this.clampToMap(target);
    // Si el destino cae dentro de un obstáculo, se empuja hacia fuera por el borde más cercano.
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const o of this.map.obstacles) {
        const od = dist(target, o);
        const min = o.r + unit.radius + 0.05;
        if (od < min) {
          const n = od > 1e-4 ? norm(sub(target, o)) : norm(sub(unit.pos, o));
          target = add({ x: o.x, y: o.y }, scale(n, min));
          moved = true;
        }
      }
      target = this.clampToMap(target);
      if (!moved) break;
    }
    // El empuje puede haber aumentado la distancia; se vuelve a proyectar al presupuesto.
    d = dist(unit.pos, target);
    if (Number.isFinite(maxDistance) && d > maxDistance && d > 1e-6) {
      const before = { ...target };
      target = add(unit.pos, scale(norm(sub(target, unit.pos)), maxDistance));
      // Si la proyección vuelve a meter el destino en un obstáculo, se busca un punto libre sobre el arco de rango.
      if (this.collidesObstacle(target, unit.radius + 0.02) || this.map.obstacles.some((o) => dist(target, o) < o.r + unit.radius)) {
        const baseAngle = Math.atan2(before.y - unit.pos.y, before.x - unit.pos.x);
        for (const off of [0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1, 1.5, -1.5, Math.PI]) {
          const cand = this.clampToMap(add(unit.pos, { x: Math.cos(baseAngle + off) * maxDistance, y: Math.sin(baseAngle + off) * maxDistance }));
          if (!this.map.obstacles.some((o) => dist(cand, o) < o.r + unit.radius + 0.02)) return cand;
        }
      }
    }
    return target;
  }

  private autoTarget(unit: UnitState, key: AbilityKey, targetPos?: Vec2, targetUnitId?: string, overrideSpell?: RawSpell): { unit?: UnitState; pos?: Vec2 } | null {
    const ab = unit.abilities[key];
    const sp = overrideSpell ?? (ab ? spells[ab.spellId] : undefined);
    if (!ab || !sp) return null;
    const tk = targetKind(sp);
    const range = rangeOf(sp) || 20;
    if (tk === 'self') return { unit, pos: unit.pos };
    if (tk === 'ground') {
      const pos = targetPos ? this.clampToMap(targetPos) : (unit.pos);
      return { pos: this.clampCastPoint(unit, pos, range, minRangeOf(sp)) };
    }
    if (tk === 'corpse') {
      // Resurrección: solo aliados derribados dentro de la ventana de 10 s y sin penalización activa.
      const valid = (u: UnitState | undefined): u is UnitState =>
        !!u && !u.alive && u.team === unit.team && u.deathAt !== undefined && this.time - u.deathAt <= 10
        && !(u.reviveBlockedUntil !== undefined && u.reviveBlockedUntil > this.time) && dist(u.pos, unit.pos) <= range + 0.5;
      const cand = valid(this.get(targetUnitId)) ? this.get(targetUnitId)! : null;
      if (cand) return { unit: cand, pos: cand.pos };
      const dead = this.units.filter((u) => valid(u) && (!targetPos || dist(u.pos, targetPos) <= 2.5));
      dead.sort((a, b) => dist(a.pos, targetPos ?? unit.pos) - dist(b.pos, targetPos ?? unit.pos));
      if (dead[0]) return { unit: dead[0], pos: dead[0].pos };
      return null;
    }
    if (tk === 'any') {
      const cand = this.get(targetUnitId);
      if (cand && cand.alive && dist(cand.pos, unit.pos) <= range + 1.5) return { unit: cand, pos: cand.pos };
      const pool = this.units.filter((u) => this.isTargetable(u) && dist(u.pos, unit.pos) <= range + 0.5 && (!targetPos || dist(u.pos, targetPos) <= 2.5 || u.id === targetUnitId));
      pool.sort((a, b) => dist(a.pos, targetPos ?? unit.pos) - dist(b.pos, targetPos ?? unit.pos));
      if (pool[0]) return { unit: pool[0], pos: pool[0].pos };
      const enemies = this.enemiesOf(unit).filter((e) => dist(e.pos, unit.pos) <= range + 1.2);
      if (enemies[0]) return { unit: enemies[0], pos: enemies[0].pos };
      return null;
    }
    if (tk === 'ally') {
      const cand = this.get(targetUnitId);
      if (cand && cand.alive && cand.team === unit.team && dist(cand.pos, unit.pos) <= range + 0.5) return { unit: cand, pos: cand.pos };
      if (!targetPos) return { unit, pos: unit.pos };
      const allies = this.alliesOf(unit).filter((a) => dist(unit.pos, a.pos) <= range + 0.5 && dist(a.pos, targetPos) <= 2.2);
      allies.sort((a, b) => a.hp / a.stats.maxHealth - b.hp / b.stats.maxHealth);
      const pick = allies[0];
      if (pick) return { unit: pick, pos: pick.pos };
      return null;
    }
    const cand = this.get(targetUnitId);
    if (cand && cand.alive && cand.team !== unit.team) return { unit: cand, pos: cand.pos };
    const anchored = targetPos ?? unit.pos;
    const enemies = this.enemiesOf(unit).filter((e) => dist(e.pos, unit.pos) <= range + 1.2);
    const inArea = targetPos ? enemies.filter((e) => dist(e.pos, anchored) <= 3) : enemies;
    const pool = inArea.length ? inArea : enemies;
    pool.sort((a, b) => dist(a.pos, anchored) - dist(b.pos, anchored));
    if (pool[0]) return { unit: pool[0], pos: pool[0].pos };
    return null;
  }

  clampCastPoint(unit: UnitState, pos: Vec2, range: number, minRange: number): Vec2 {
    let d = sub(pos, unit.pos);
    let l = len(d);
    if (range > 0 && l > range) { d = scale(norm(d), range); l = range; }
    if (minRange > 0 && l < minRange) { d = scale(l > 0.001 ? norm(d) : unit.facing, minRange); }
    return this.clampToMap(add(unit.pos, d));
  }

  /** Abre la ventana de combinación de un nodo `multispell` tras un lanzamiento correcto. */
  private openCombo(ab: AbilityRuntime, sp: RawSpell, node: any): void {
    const nextId = String(node?.spell ?? '');
    if (!nextId || !spells[nextId]) { ab.combo = null; return; }
    const timeWindow = Math.max(0.2, num(node.timewindow, 3) || 3);
    const timeoutRaw = num(node.timeoutcooldown, NaN);
    const auto = node.autoactivatenextmultispell === 'true' || node.autoactivatenextmultispell === true;
    const expiresAt = this.time + timeWindow;
    ab.combo = {
      nextSpellId: nextId,
      expiresAt,
      autoAt: auto ? Math.max(this.time + 0.05, expiresAt - 0.05) : undefined,
      timeoutCooldown: Number.isFinite(timeoutRaw) ? timeoutRaw : baseCooldown(sp),
      extend: Math.max(0, num(node.extendtimewindowaftersuccessfulcastbyseconds, 0)),
      castableOnlyOnce: node.castableonlyonce === 'true' || node.castableonlyonce === true,
      repeatable: node.castableonlyonce === 'false' || node.castableonlyonce === false,
    };
  }

  /** Caduca una ventana de combinación sin completarla y aplica su enfriamiento de castigo. */
  private expireCombo(ab: AbilityRuntime, unit: UnitState | null): void {
    const combo = ab.combo;
    if (!combo) return;
    ab.combo = null;
    const rate = unit ? this.getCooldownRate(unit) : 0;
    const cd = effectiveCooldown(combo.timeoutCooldown, rate);
    ab.cooldown.total = cd;
    ab.cooldown.remaining = cd;
  }

  /** Hechizo que ejecutaría ahora mismo una ranura (siguiente paso del combo si está abierto). */
  currentSpellId(unit: UnitState, key: AbilityKey): string | undefined {
    const ab = unit.abilities[key];
    if (!ab) return undefined;
    if (ab.combo && this.time + 1e-6 <= ab.combo.expiresAt) return ab.combo.nextSpellId;
    return ab.spellId;
  }

  castAbility(unit: UnitState, key: AbilityKey, targetPos?: Vec2, targetUnitId?: string, opts: { free?: boolean } = {}): boolean {
    const ab = unit.abilities[key];
    if (!ab || !ab.spellId) return false;
    if (!unit.alive) return false;
    const comboActive = !opts.free && !!ab.combo && this.time + 1e-6 <= ab.combo.expiresAt;
    const prevCombo = comboActive ? ab.combo! : null;
    let sp: RawSpell | undefined = spells[comboActive ? ab.combo!.nextSpellId : ab.spellId];
    if (!sp) {
      if (comboActive) { ab.combo = null; sp = spells[ab.spellId]; }
      if (!sp) return false;
    }
    let spent = 0;
    if (!opts.free) {
      if (unit.casting) return false;
      if (!this.canCastSpellNow(unit, sp)) return false;
      // Requisito de cargas del cliente (p. ej. formas de cambiaformas: SHAPE_FEROCITY_STACK).
      const chargeReq = Math.max(0, Math.floor(num(sp.spellchargesrequired, 0)));
      const chargeSpell = String(sp.spellchargesspell ?? '');
      if (chargeReq > 0 && chargeSpell && this.spellStacks(unit, chargeSpell, unit.id) < chargeReq) return false;
      // Una sola habilidad por tick (no se pueden lanzar dos habilidades al mismo tiempo)
      // y una sola habilidad por unidad en la ventana de resolución de un turno.
      if (unit.lastCastTick === this.tick) return false;
      if (this.inTurnResolution && (unit.turnCasts ?? 0) >= 1) return false;
      if (!comboActive) {
        if (ab.cooldown.remaining > 0.001) {
          if (ab.combo) this.expireCombo(ab, unit);
          return false;
        }
      } else if (prevCombo!.repeatable && prevCombo!.nextSpellId === sp.uniquename && ab.cooldown.remaining > 0.001) {
        return false;
      }
      const cost = baseEnergyCost(sp);
      const realCost = (cost.relative ? unit.stats.maxEnergy * cost.amount : cost.amount) * (1 - this.getEnergyCostReduction(unit));
      if (unit.energy + 1e-6 < realCost) return false;
      spent = realCost;
      unit.energy = Math.max(0, unit.energy - realCost);
    }
    let target: { unit?: UnitState; pos?: Vec2 } | null;
    if (String(sp.target ?? '') === 'storedtarget') {
      const tag = String(sp.storedtargettag ?? '');
      const storedMap = unit.storedTargets ?? {};
      const stored = storedMap[tag] ?? Object.values(storedMap).filter((x) => x.expiresAt >= this.time).sort((a, b) => b.expiresAt - a.expiresAt)[0];
      if (stored && stored.expiresAt >= this.time) {
        if (stored.unitId) {
          const su = this.get(stored.unitId);
          target = su && su.alive ? { unit: su, pos: { ...su.pos } } : null;
        } else {
          target = { pos: { ...stored.pos } };
        }
      } else {
        target = null;
      }
    } else {
      target = this.autoTarget(unit, key, targetPos, targetUnitId, sp);
    }
    if (!target) {
      if (!opts.free) unit.energy = Math.min(unit.stats.maxEnergy, unit.energy + spent);
      return false;
    }
    if (!opts.free) {
      unit.lastCastTick = this.tick;
      if (this.inTurnResolution) unit.turnCasts = (unit.turnCasts ?? 0) + 1;
      const chargeReq = Math.max(0, Math.floor(num(sp.spellchargesrequired, 0)));
      const chargeSpell = String(sp.spellchargesspell ?? '');
      if (chargeReq > 0 && chargeSpell) this.consumeSpellStacks(unit, chargeSpell, chargeReq, unit.id);
      if (comboActive) ab.combo = null;
      const multiNode = arr(sp.multispell).find((m) => m && m.spell && spells[m.spell]);
      if (multiNode) {
        // La ventana de combinación sustituye al enfriamiento mientras está abierta.
        ab.cooldown.total = 0;
        ab.cooldown.remaining = 0;
        this.openCombo(ab, sp, multiNode);
      } else if (prevCombo && prevCombo.repeatable && prevCombo.nextSpellId === sp.uniquename && this.time + 1e-6 <= prevCombo.expiresAt) {
        // Seguimiento repetible dentro de la misma ventana (Flecha Celeste, Golpe sísmico…).
        ab.combo = { ...prevCombo };
        const repeatCd = effectiveCooldown(Math.max(0.5, num(sp.recastdelay, 0) || 0.5), this.getCooldownRate(unit));
        ab.cooldown.total = repeatCd;
        ab.cooldown.remaining = repeatCd;
      } else {
        const cd = effectiveCooldown(ab.cooldownOverride ?? baseCooldown(sp), this.getCooldownRate(unit));
        ab.cooldown.total = cd;
        ab.cooldown.remaining = cd;
      }
    }
    const dest = target.pos ?? unit.pos;
    const dir = len(sub(dest, unit.pos)) > 0.05 ? norm(sub(dest, unit.pos)) : unit.facing;
    if (!opts.free) {
      this.breakStatusesOnAction(unit, 'breakOnCast');
      this.triggerEventListeners(unit, 'CastStarted', { targetUnit: target.unit, caster: unit });
      this.triggerEventPassives(unit, 'CastStarted', target.unit, { abilityKey: key, spell: sp });
    }
    const ct = opts.free ? 0 : castTimeOf(sp) * (1 - this.getCastReduction(unit));
    if (ct > 0.02) {
      unit.casting = {
        abilityKey: key, spellId: sp.uniquename, source: ab.source, remaining: ct, total: ct,
        targetUnitId: target.unit?.id, targetPos: dest, dir, startPos: { ...unit.pos },
        castWhileStunned: this.spellFlag(sp, 'castablewhenstunned'),
        castWhileSilenced: this.spellFlag(sp, 'castablewhensilenced'),
      };
      this.oval('ring', unit.pos, ct, { radius: 1.0, color: '#f4d06f' });
      return true;
    }
    this.beginSpell(unit, key, ab.source, sp, target.unit, dest, dir);
    return true;
  }

  private dashDestination(sp: RawSpell, caster: UnitState, targetUnit: UnitState | undefined, targetPos: Vec2, dir: Vec2, tk: TargetKind): Vec2 {
    const node = arr(sp.dash)[0];
    if (!node) return caster.pos;
    if (targetUnit && (tk === 'enemy' || tk === 'any')) {
      const stop = targetUnit.radius + caster.radius + 0.15;
      return { x: targetUnit.pos.x - dir.x * stop, y: targetUnit.pos.y - dir.y * stop };
    }
    if (tk === 'ground') return targetPos;
    const md = num(node.maxdistance, num(sp.castrange, 0)) || 3;
    return add(caster.pos, scale(dir, md));
  }

  private teleportDestination(sp: RawSpell, caster: UnitState, targetUnit: UnitState | undefined, targetPos: Vec2, dir: Vec2, tk: TargetKind): Vec2 {
    if (tk === 'ground') return targetPos;
    if (targetUnit) {
      const stop = targetUnit.radius + caster.radius + 0.2;
      return { x: targetUnit.pos.x - dir.x * stop, y: targetUnit.pos.y - dir.y * stop };
    }
    const range = rangeOf(sp) || 6;
    return add(caster.pos, scale(dir, range));
  }

  beginSpell(caster: UnitState, abilityKey: AbilityKey | undefined, source: SpellSource, sp: RawSpell, targetUnit: UnitState | undefined, targetPos: Vec2, dir: Vec2, opts: { free?: boolean; triggerPassives?: boolean } = {}): void {
    this.abilityStat(caster, sp.uniquename, sp.name.es).casts += 1;
    this.emitSfx(this.spellSfxKind(sp, caster), { team: caster.team, power: 0.65 });
    if (abilityKey) {
      this.recordTimelineEvent({
        kind: 'cast', team: caster.team, unitId: caster.id, spellId: sp.uniquename,
        text: caster.displayName + ' lanzó ' + (caster.abilities[abilityKey]?.label?.es ?? sp.name.es) + '.',
        pos: { ...caster.pos },
      });
    }
    const tk = targetKind(sp);
    const ctx: ExecCtx = {
      caster, source, rootSpellId: sp.uniquename, rootName: sp.name.es, targetUnit, targetPos, dir, depth: 0, abilityKey,
      originPos: { ...caster.pos },
    };
    this.triggerEventListeners(caster, 'CastFinished', { targetUnit, caster });
    if (opts.triggerPassives !== false) this.triggerEventPassives(caster, 'CastFinished', targetUnit, { abilityKey, spell: sp });
    // Una ventana de combinación puede abrirla el hechizo raíz (castAbility) o un hechizo
    // desencadenado internamente (p. ej. AIR_RAID_SELF_ROOT tras aterrizar Furia del Cielo).
    if (sp.multispell && abilityKey) {
      const multi = arr(sp.multispell).find((m) => m && m.spell && spells[m.spell]);
      const ab = caster.abilities[abilityKey];
      if (multi && ab && ab.combo?.nextSpellId !== multi.spell) {
        ab.cooldown.total = 0;
        ab.cooldown.remaining = 0;
        this.openCombo(ab, sp, multi);
      }
    }
    if (sp.link) this.handleSoulLink(caster, sp, targetUnit);
    // Zonas de aviso para habilidades de área de equipos configurados (enemigos):
    // se marca la zona y el efecto/daño se resuelve tras un tiempo de reacción.
    if (this.tryBeginTelegraph(caster, abilityKey, source, sp, targetUnit, targetPos, dir, tk)) return;
    const seaList = arr(sp.spelleffectarea).filter((x) => x && typeof x === 'object');
    if (!seaList.length && !sp.channelingspell) {
      let radius = 0;
      let side: 'enemy' | 'ally' = String(sp.target ?? '').startsWith('friend') ? 'ally' : 'enemy';
      for (const dc of arr(sp.directattributechange)) {
        radius = Math.max(radius, num(dc.effectarearadius, 0));
        if (String(dc.attribute) === 'health' && num(dc.change, 0) > 0) side = 'ally';
      }
      for (const dc of arr(sp.attributechangeovertime)) radius = Math.max(radius, num(dc.effectarearadius, 0));
      for (const bb of arr(sp.buffovertime)) radius = Math.max(radius, num(bb.effectarearadius, 0));
      if (radius > 0) {
        const center = tk === 'ground' ? targetPos : tk === 'self' ? (targetUnit?.pos ?? targetPos ?? caster.pos) : (targetUnit?.pos ?? targetPos);
        ctx.targetPos = center;
        ctx.areaTargets = this.circleTargets(center, radius, side, caster);
        this.oval('circle', center, 0.45, { radius, color: side === 'ally' ? '#7be3a1' : this.teamColor(caster.team) });
      }
    }
    if (sp.drag) {
      const dnode = arr(sp.drag)[0];
      const from = { ...caster.pos };
      let dest: Vec2;
      if (tk === 'ground') dest = this.clampToMap(targetPos);
      else if (targetUnit) dest = { x: targetUnit.pos.x - dir.x * (targetUnit.radius + caster.radius + 0.15), y: targetUnit.pos.y - dir.y * (targetUnit.radius + caster.radius + 0.15) };
      else dest = add(caster.pos, scale(dir, Math.max(1, num(dnode.mindistance, 5) || 5)));
      const minD = Math.max(0, num(dnode.mindistance, 0));
      const rawD = dist(from, dest);
      if (minD > 0 && rawD < minD) dest = this.clampToMap(add(from, scale(dir, minD)));
      caster.pos = this.clampToMap(dest);
      caster.facing = len(sub(caster.pos, from)) > 0.05 ? norm(sub(caster.pos, from)) : dir;
      this.oval('line', from, 0.4, { pos: from, length: dist(from, caster.pos), angle: Math.atan2(caster.pos.y - from.y, caster.pos.x - from.x), width: 0.95, color: this.teamColor(caster.team) });
      const maxT = Math.max(1, num(dnode.maxeffectareatargets, 1) || 1);
      const radius = Math.max(1, num(dnode.effectarearadius, 4) || 4);
      const offset = num(dnode.dragpositionoffset, 2.5) || 2.5;
      const movedDir = caster.facing;
      const dragged = this.units
        .filter((u) => u.alive && u.team !== caster.team && !u.isBoss && this.isTargetable(u) && dist(u.pos, caster.pos) <= radius + u.radius)
        .sort((a, b) => dist(a.pos, caster.pos) - dist(b.pos, caster.pos))
        .slice(0, maxT);
      for (const t of dragged) {
        const immunity = t.statuses.some((st) => st.kind === 'ccimmunity' && (!st.immunityTypes || st.immunityTypes.includes('forcedmovement') || st.immunityTypes.includes('all')));
        if (this.isInvincible(t) || t.statuses.some((st) => st.kind === 'spellimmunity') || immunity) continue;
        t.pos = this.clampToMap(sub(caster.pos, scale(movedDir, offset + t.radius + caster.radius)));
        t.facing = norm(sub(caster.pos, t.pos));
        this.oval('ring', t.pos, 0.6, { radius: 1.1, color: '#ffd166' });
        this.log(caster.displayName + ' arrastró a ' + t.displayName + '.', caster.team, 'cc');
      }
    }
    if (sp.dash) {
      const from = { ...caster.pos };
      const dest = this.dashDestination(sp, caster, targetUnit, targetPos, dir, tk);
      caster.pos = this.clampToMap(dest);
      caster.facing = norm(sub(caster.pos, from));
      this.oval('line', from, 0.25, { pos: from, length: dist(from, caster.pos), angle: Math.atan2(caster.pos.y - from.y, caster.pos.x - from.x), width: 0.5, color: this.teamColor(caster.team) });
      const dashNode = arr(sp.dash)[0];
      const endSp = dashNode?.endeffect ? spells[String(dashNode.endeffect)] : undefined;
      if (endSp) {
        this.beginSpell(caster, abilityKey, source, endSp, caster, caster.pos, caster.facing, { triggerPassives: false });
      }
    }
    if (sp.teleport) {
      const from = { ...caster.pos };
      const dest = this.teleportDestination(sp, caster, targetUnit, targetPos, dir, tk);
      caster.pos = this.clampToMap(dest);
      this.oval('ring', from, 0.35, { radius: 1.1, color: this.teamColor(caster.team) });
      this.oval('ring', caster.pos, 0.35, { radius: 1.1, color: this.teamColor(caster.team) });
    }
    if (sp.projectile) {
      const pKind = this.projectileKindFor(sp, caster);
      const proj: ProjectileVisual = {
        id: this.nextVisual++, from: { ...caster.pos }, to: { ...(targetUnit?.pos ?? targetPos) }, t: 0,
        speed: 1 / Math.max(0.05, num(sp.hitdelay, 0.15)), kind: pKind, sourceTeam: caster.team,
        targetUnitId: targetUnit?.id, color: this.teamColor(caster.team),
      };
      this.projectiles.push(proj);
    }
    // An enemy-targeted ranged spell without projectile still gets a small tracer.
    if (!sp.projectile && targetUnit && (tk === 'enemy' || tk === 'any') && dist(caster.pos, targetUnit.pos) > 3) {
      this.oval('line', caster.pos, 0.16, { length: dist(caster.pos, targetUnit.pos), angle: Math.atan2(targetUnit.pos.y - caster.pos.y, targetUnit.pos.x - caster.pos.x), width: 0.12, color: this.teamColor(caster.team) });
    }
    for (const sea of arr(sp.spelleffectarea)) {
      if (sea && sea.effect) this.scheduleSea(sea, ctx, num(sp.hitdelay, 0) + (opts.free ? 0 : 0));
    }
    if (sp.channelingspell) {
      this.startChannel(caster, abilityKey, source, sp, ctx);
      return;
    }
    const delay = num(sp.hitdelay, 0);
    const fire = () => {
      if (!caster.alive) return;
      this.executeNodeEffects(sp, ctx, 0, { skipDelivery: true });
    };
    if (delay > 0.011) this.after(delay, fire);
    else fire();
  }

  private startChannel(caster: UnitState, abilityKey: AbilityKey | undefined, source: SpellSource, sp: RawSpell, ctx: ExecCtx): void {
    const node = sp.channelingspell;
    if (!node) return;
    const timing = channelTiming(sp);
    if (!timing) return;
    const { ticks: count, interval, initial, duration: total } = timing;
    caster.casting = {
      abilityKey: abilityKey ?? 'e', spellId: sp.uniquename, source, remaining: total, total,
      targetUnitId: ctx.targetUnit?.id, targetPos: ctx.targetPos, dir: ctx.dir, startPos: { ...caster.pos },
      castWhileStunned: this.spellFlag(sp, 'castablewhenstunned'),
      castWhileSilenced: this.spellFlag(sp, 'castablewhensilenced'),
      allowMovement: node.allowmovement === 'true' || node.allowmovement === true,
      channelEndSpellId: node.endeffect ? String(node.endeffect) : undefined,
      channelEndTargetMode: String(node.endeffecttarget ?? 'caster'),
      cancelPreventsEnd: node.cancelpreventsendeffects === 'true' || node.cancelpreventsendeffects === true,
      interruptPreventsEnd: node.interruptpreventsendeffects === 'true' || node.interruptpreventsendeffects === true,
      channel: {
        spellId: sp.uniquename, remainingTicks: count, interval, initial, startedAt: this.time, timer: initial,
        targetUnitId: ctx.targetUnit?.id, targetPos: ctx.targetPos, dir: ctx.dir, tickIndex: 0,
      },
      channelingSpellNode: node,
    };
    const casting = caster.casting;
    this.oval('ring', ctx.targetPos ?? caster.pos, 0.6, { radius: primaryDeliveryRadius(sp) || 2, color: '#7fd8ff' });
    // Las áreas persistentes ligadas a la canalización (linktochanneling: Muro de viento,
    // El vacío, Cien puñetazos…) se crean una sola vez al iniciar la canalización; sus
    // propios nodos (pulsingspell, buffos, etc.) gestionan la repetición.
    const seaCtx: ExecCtx = {
      caster, source, rootSpellId: sp.uniquename, rootName: sp.name.es, targetUnit: ctx.targetUnit,
      targetPos: ctx.targetPos, dir: ctx.dir, depth: 0, abilityKey,
    };
    for (const sea of arr(node.spelleffectarea)) {
      if (sea && sea.effect && sea.effect !== 'none') this.scheduleSea(sea, seaCtx, 0, 0);
    }
    // Si el primer pulso está programado en el instante inicial (initial = 0) se ejecuta
    // ya, sin esperar al primer tick de simulación; la duración total es
    // initial + (pulsos − 1) × intervalo (fórmula del cliente).
    if (initial <= 1e-6 && casting.channel && casting.channel.remainingTicks > 0) {
      this.scheduleChannelTick(caster, casting, 1);
      if (caster.casting !== casting) return;
      casting.channel.remainingTicks -= 1;
      casting.channel.tickIndex += 1;
      if (casting.channel.remainingTicks <= 0 || casting.remaining <= 1e-6) {
        if (caster.casting === casting) caster.casting = null;
        this.finishChannel(caster, casting, 'complete');
      }
    }
  }

  /** Coste de energía de un pulso de canalización (`channelingspell.energyusage`, absoluto o relativo). */
  private consumeChannelEnergy(unit: UnitState, casting: NonNullable<UnitState['casting']>): boolean {
    const node = casting.channelingSpellNode;
    const raw = num(node?.energyusage, 0);
    if (raw <= 0) return true;
    const relative = node?.energyusageisrelative === 'true' || node?.energyusageisrelative === true;
    const cost = (relative ? unit.stats.maxEnergy * raw : raw) * (1 - this.getEnergyCostReduction(unit));
    if (cost <= 0) return true;
    if (unit.energy + 1e-6 < cost) return false;
    unit.energy = Math.max(0, unit.energy - cost);
    return true;
  }

  /** Lanza (o programa con el hitdelay del nodo) un pulso de canalización. */
  private scheduleChannelTick(unit: UnitState, casting: NonNullable<UnitState['casting']>, tickNo: number): void {
    const node = casting.channelingSpellNode;
    if (!this.consumeChannelEnergy(unit, casting)) {
      if (unit.casting === casting) this.interruptCasting(unit, 'sin energía', 'interrupt');
      return;
    }
    const hitDelay = node ? Math.max(0, num(node.hitdelay, 0)) : 0;
    if (hitDelay > 0.011) {
      // Copia del estado del canal en el momento del disparo (los pulsos ya lanzados
      // siguen su cuenta atrás aunque la canalización termine o se interrumpa).
      const snapshot: NonNullable<UnitState['casting']> = { ...casting, channel: casting.channel ? { ...casting.channel } : undefined };
      this.after(hitDelay, () => {
        if (!unit.alive) return;
        this.fireChannelTick(unit, snapshot, tickNo);
      });
    } else {
      this.fireChannelTick(unit, casting, tickNo);
    }
  }

  teamColor(team: TeamId): string {
    return team === 0 ? this.map.theme.teamA : this.map.theme.teamB;
  }

  private chargeState(unit: UnitState, spellId: string): { charges: number; updatedAt: number; max: number } {
    const cur = unit.spellCharges[spellId];
    if (cur && this.time - cur.updatedAt > 15) { cur.charges = 0; cur.updatedAt = this.time; }
    return cur ?? { charges: 0, updatedAt: this.time, max: 99 };
  }

  spellStacks(unit: UnitState, spellId: string, casterId: string | null): number {
    let n = 0;
    for (const s of unit.statuses) if (s.spellId === spellId && (casterId === null || s.sourceUnitId === casterId)) n += s.stacks ?? 1;
    n += this.chargeState(unit, spellId).charges;
    return n;
  }

  consumeSpellStacks(unit: UnitState, spellId: string, count: number, casterId: string | null): boolean {
    if (this.spellStacks(unit, spellId, casterId) < count) return false;
    const cs = unit.spellCharges[spellId];
    if (cs && cs.charges > 0) { cs.charges = Math.max(0, cs.charges - count); cs.updatedAt = this.time; count = 0; }
    for (let i = unit.statuses.length - 1; i >= 0 && count > 0; i--) {
      const s = unit.statuses[i];
      if (s.spellId !== spellId || (casterId !== null && s.sourceUnitId !== casterId)) continue;
      const take = Math.min(count, s.stacks ?? 1);
      s.stacks = (s.stacks ?? 1) - take;
      count -= take;
      if ((s.stacks ?? 0) <= 0) unit.statuses.splice(i, 1);
    }
    return true;
  }

  private compareFraction(cond: any, current: number, max: number): boolean {
    const op = String(cond.op ?? cond.operator ?? 'less');
    let value = num(cond.value ?? cond.percent ?? cond.percentage, NaN);
    if (!Number.isFinite(value)) return false;
    if (value > 1) value /= 100;
    const frac = max > 0 ? current / max : 0;
    if (op === 'less' || op === 'lt' || op === '<') return frac < value;
    if (op === 'greater' || op === 'gt' || op === '>') return frac > value;
    if (op === 'lessorequal' || op === 'le') return frac <= value;
    if (op === 'greaterorequal' || op === 'ge') return frac >= value;
    return false;
  }

  evalCondValue(cond: any, ctx: ExecCtx, target?: UnitState): boolean {
    if (!cond || typeof cond !== 'object') return true;
    // Un mismo objeto condición puede combinar varias claves (p. ej. `and`, `not`,
    // `IfOwnHealthPercentage`…): todas deben cumplirse (AND lógico).
    let evaluatedAny = false;
    if (cond.not != null) {
      evaluatedAny = true;
      // `not` con una lista de condiciones niega el OR de la lista (ninguna puede cumplirse).
      const negated = Array.isArray(cond.not)
        ? arr(cond.not).some((c) => this.evalCondValue(c, ctx, target))
        : this.evalCondValue(cond.not, ctx, target);
      if (negated) return false;
    }
    if (cond.or != null) {
      evaluatedAny = true;
      if (!arr(cond.or).some((c) => this.evalCondValue(c, ctx, target))) return false;
    }
    if (cond.and != null) {
      evaluatedAny = true;
      if (!arr(cond.and).every((c) => this.evalCondValue(c, ctx, target))) return false;
    }
    for (const key of Object.keys(cond)) {
      if (key === 'not' || key === 'or' || key === 'and' || !key.startsWith('If')) continue;
      evaluatedAny = true;
      if (!this.evalIfCondition(key, cond[key], ctx, target)) return false;
    }
    return evaluatedAny ? true : false;
  }

  private evalIfCondition(key: string, value: any, ctx: ExecCtx, target?: UnitState): boolean {
    if (key === 'IfSpellActive') {
      const list = Array.isArray(value) ? value : [value];
      return list.some((c) => {
        if (!c || typeof c !== 'object') return false;
        const who = String(c.who ?? 'Caster');
        const unit = who === 'Caster' ? ctx.caster : (target ?? ctx.targetUnit ?? ctx.caster);
        const spellId = String(c.spell ?? '');
        const need = Math.max(1, num(c.atleastcharges, 1));
        const onlyCaster = c.casterchargesonly === 'true' || c.casterchargesonly === true;
        return this.spellStacks(unit, spellId, onlyCaster || who === 'Caster' ? unit.id : null) >= need;
      });
    }
    if (key === 'IfConsumeCharges') {
      const list = Array.isArray(value) ? value : [value];
      return list.some((c) => {
        if (!c || typeof c !== 'object') return false;
        const who = String(c.who ?? '');
        const unit = (c.casterchargesonly === 'true' || c.casterchargesonly === true || who === 'Caster') ? ctx.caster : (target ?? ctx.targetUnit ?? ctx.caster);
        const need = Math.max(1, num(c.charges, 1));
        return this.consumeSpellStacks(unit, String(c.spell ?? ''), need, (c.casterchargesonly === 'true' || who === 'Caster') ? unit.id : null);
      });
    }
    if (key === 'IfTargetHealthPercentage') {
      const t = target ?? ctx.targetUnit ?? ctx.caster;
      return this.compareFraction(value, t.hp, this.effectiveMaxHealth(t));
    }
    if (key === 'IfOwnHealthPercentage') return this.compareFraction(value, ctx.caster.hp, this.effectiveMaxHealth(ctx.caster));
    if (key === 'IfOwnEnergyPercentage') return this.compareFraction(value, ctx.caster.energy, ctx.caster.stats.maxEnergy);
    if (key === 'IfTargetEnergyPercentage') {
      const t = target ?? ctx.targetUnit ?? ctx.caster;
      return this.compareFraction(value, t.energy, t.stats.maxEnergy);
    }
    if (key === 'IfChance') {
      const p = num(value.chance ?? value.value, 1);
      return this.rng.chance(p);
    }
    if (key === 'IfTargetRange') {
      const c = value;
      const t = target ?? ctx.targetUnit;
      if (!t) return false;
      const v = num(c.value ?? c.range ?? c.distance, 0);
      return dist(t.pos, ctx.caster.pos) <= v;
    }
    if (key === 'IfTargetCCEffect') {
      const c = value;
      const t = target ?? ctx.targetUnit;
      if (!t) return false;
      const type = String(c.type ?? c.cc ?? 'stun');
      return this.hasCC(t, type);
    }
    if (key === 'IfTargetType') {
      const t = target ?? ctx.targetUnit;
      if (!t) return false;
      const actual = t.isBoss ? 'mob' : 'player';
      const list = Array.isArray(value) ? value : [value];
      return list.some((entry: any) => {
        const type = typeof entry === 'string' ? entry : String(entry?.type ?? '');
        return type === actual || (actual === 'mob' && type.startsWith('mob')) || (actual === 'player' && type.startsWith('player'));
      });
    }
    if (key === 'IfChannelTick') {
      const list = Array.isArray(value) ? value : [value];
      const cur = this.channelTick || 0;
      return list.some((c: any) => {
        if (!c || typeof c !== 'object') return false;
        const op = String(c.op ?? 'equals');
        const v = num(c.value, 0);
        const modulo = num(c.modulo, 0);
        const n = modulo > 0 ? cur % modulo : cur;
        if (op === 'equals' || op === 'equal') return n === v;
        if (op === 'greaterOrEqual' || op === 'ge') return n >= v;
        if (op === 'greater' || op === 'gt') return n > v;
        if (op === 'lessOrEqual' || op === 'le') return n <= v;
        if (op === 'less' || op === 'lt') return n < v;
        return false;
      });
    }
    if (key === 'IfIsTargetChanneling') return !!(target ?? ctx.targetUnit)?.casting;
    if (key === 'IfTargetItemTypeEquipped') {
      const c = value;
      const t = target ?? ctx.targetUnit;
      if (!t || t.isBoss) return false;
      const slot = String(c.slottype ?? '');
      const sub = String(c.shopsubcategory1 ?? '');
      const item = slot === 'armor' ? items.armors[t.build.armor] : slot === 'head' ? items.heads[t.build.head] : slot === 'shoes' ? items.shoes[t.build.shoes] : undefined;
      if (!item) return false;
      const itemSub = String((item as any).subtype ?? (item as any).stats?.shopsubcategory1 ?? '');
      return !sub || itemSub === sub || itemSub.startsWith(sub);
    }
    if (key === 'IfTargetWeaponTypeEquipped') {
      const t = target ?? ctx.targetUnit;
      if (!t || t.isBoss) return false;
      const list = Array.isArray(value) ? value : [value];
      const branch = items.weapons[t.build.weapon]?.branch ?? '';
      const isMagicWeapon = t.stats.attackType === 'magic' || /staff|fire|cursed|holy|nature|arcane|frost/i.test(branch);
      return list.some((entry: any) => {
        const type = String(typeof entry === 'string' ? entry : entry?.type ?? '').toLowerCase();
        if (type === 'magic') return isMagicWeapon;
        if (type === 'physical') return !isMagicWeapon;
        return false;
      });
    }
    if (key === 'IfSpellCategoryActive') {
      const list = Array.isArray(value) ? value : [value];
      return list.some((entry: any) => {
        const cat = String(entry?.category ?? '');
        if (!cat) return false;
        const who = String(entry?.who ?? 'Caster');
        const unit = who === 'Caster' ? ctx.caster : (target ?? ctx.targetUnit ?? ctx.caster);
        return unit.statuses.some((s) => s.category === cat || (s.spellId && (spells[s.spellId]?.category === cat || spells[s.spellId]?.category === cat)));
      });
    }
    if (key === 'IfOwnLoadPercent') {
      // En el simulador no hay carga de inventario en combate: carga 0 %.
      const c = value;
      const op = String(c.op ?? 'less');
      const v = num(c.value, 0);
      const actual = 0;
      if (op === 'less' || op === 'lt') return actual < v;
      if (op === 'greater' || op === 'gt') return actual > v;
      if (op === 'lessOrEqual' || op === 'le') return actual <= v;
      if (op === 'greaterOrEqual' || op === 'ge') return actual >= v;
      if (op === 'equals' || op === 'equal') return actual === v;
      return false;
    }
    if (key === 'IfCharge') {
      const c = value;
      const who = String(c.who ?? 'Caster');
      const unit = who === 'Caster' ? ctx.caster : (target ?? ctx.targetUnit ?? ctx.caster);
      return this.spellStacks(unit, String(c.chargespell ?? c.spell ?? ''), who === 'Caster' ? unit.id : null) > 0;
    }
    if (key === 'IfTargetIsTransformed') return !!(target ?? ctx.targetUnit)?.form;
    // Condiciones de entorno/PvE/gathering no aplicables en la arena del simulador.
    return false;
  }

  evalNodeConditions(entry: any, ctx: ExecCtx, target?: UnitState): boolean {
    if (!entry || typeof entry !== 'object') return true;
    if (entry.not != null && !this.evalCondValue({ not: entry.not }, ctx, target)) return false;
    if (entry.or != null && !this.evalCondValue({ or: entry.or }, ctx, target)) return false;
    if (entry.and != null && !this.evalCondValue({ and: entry.and }, ctx, target)) return false;
    for (const k of Object.keys(entry)) {
      if (k === 'not' || k === 'or' || k === 'and' || !k.startsWith('If')) continue;
      if (!this.evalCondValue({ [k]: entry[k] }, ctx, target)) return false;
    }
    return true;
  }

  /** Dispara las escuchas de evento activo de una unidad. */
  triggerEventListeners(owner: UnitState, eventName: string, payload: { targetUnit?: UnitState; caster?: UnitState; removedSpell?: string } = {}): void {
    if (!owner.alive || this.eventDepth >= 3) return;
    const matching = owner.listeners.filter((l) => l.event === eventName && l.count > 0 && l.remaining > 0);
    if (!matching.length) return;
    this.eventDepth += 1;
    try {
      for (const l of matching) {
        if (l.removedSpell && l.removedSpell !== payload.removedSpell) continue;
        if (l.chance < 1 && !this.rng.chance(l.chance)) continue;
        const child = spells[l.spellId];
        if (!child) continue;
        l.count -= 1;
        let caster = this.get(l.casterId) ?? owner;
        if (!caster.alive) caster = owner;
        if (l.castAsEventTarget) caster = owner;
        let targetUnit: UnitState | undefined;
        let targetPos: Vec2 | undefined;
        const mode = l.targetMode;
        if (mode === 'enemy' || mode === 'eventtarget' || mode === 'target') {
          targetUnit = payload.targetUnit && payload.targetUnit.alive ? payload.targetUnit : undefined;
          if (!targetUnit) continue;
          targetPos = targetUnit.pos;
        } else if (mode === 'groundatenemy') {
          targetPos = payload.targetUnit ? { ...payload.targetUnit.pos } : undefined;
          if (!targetPos) continue;
          targetUnit = payload.targetUnit && payload.targetUnit.alive ? payload.targetUnit : undefined;
        } else if (mode === 'originalcaster') {
          targetUnit = caster;
          targetPos = caster.pos;
        } else {
          targetUnit = owner;
          targetPos = owner.pos;
        }
        const dirSource = targetPos ?? targetUnit?.pos ?? owner.pos;
        const d = sub(dirSource, caster.pos);
        const dir = len(d) > 0.05 ? norm(d) : caster.facing;
        this.beginSpell(caster, undefined, l.source, child, targetUnit, targetPos ?? owner.pos, dir);
      }
    } finally {
      this.eventDepth -= 1;
    }
    owner.listeners = owner.listeners.filter((l) => l.count > 0 && l.remaining > 0);
  }

  /** Notifica que un hechizo/estado ha dejado de estar activo en una unidad. */
  private notifySpellRemoved(unit: UnitState, spellId: string, terminated: boolean): void {
    const listeners = unit.listeners.length > 0;
    const passives = unit.passives.length > 0;
    if (!listeners && !passives) return;
    if (listeners) {
      this.triggerEventListeners(unit, 'SpellRemoved', { removedSpell: spellId });
      if (terminated) this.triggerEventListeners(unit, 'SpellRemoved_TerminatedPrematurely', { removedSpell: spellId });
    }
    if (terminated) {
      this.triggerEventPassives(unit, 'SpellRemoved_TerminatedPrematurely', undefined);
      this.triggerEventPassives(unit, 'EffectRemoved_TerminatedPrematurely', undefined);
    }
    this.triggerEventPassives(unit, 'SpellRemoved', undefined);
  }

  resolveTargets(rawTarget: string | undefined, ctx: ExecCtx, node?: any): UnitState[] {
    const caster = ctx.caster;
    const t = String(rawTarget ?? node?.target ?? 'self');
    const area = ctx.areaTargets;
    const within = (u: UnitState) => !area || area.includes(u);
    const pool = area ?? this.units.filter((u) => u.alive);
    const enemyArea = () => pool.filter((u) => u.alive && u.team !== caster.team && within(u));
    const allyArea = () => pool.filter((u) => u.alive && u.team === caster.team && within(u));
    if (t === 'self' || t === 'Caster' || t === 'caster' || t === 'factionself') return [caster];
    if (t === 'knockeddownfriendplayer' || t === 'knockeddownplayer' || t === 'knockeddownfriend') {
      const tu = ctx.targetUnit;
      if (tu && !tu.alive && tu.team === caster.team) return [tu];
      return [];
    }
    // Objetivo 'other': la unidad elegida, sea aliada o enemiga (Atadura, Marca de sacrificio, Intercambio…).
    if (t === 'other') {
      if (area && area.length) return area.filter((u) => u.alive);
      const tu = ctx.targetUnit;
      return tu && tu.alive ? [tu] : [];
    }
    if (t.startsWith('enemy') || t === 'SpellTarget' || t === 'target' || t === 'target_notCaster') {
      if (area && area.length) {
        const list = enemyArea();
        if (t === 'enemyplayers') return list.filter((u) => !u.isBoss);
        if (t === 'enemymobs' || t === 'enemymob') return list.filter((u) => u.isBoss);
        return list;
      }
      const tu = ctx.targetUnit;
      if (tu && tu.alive && tu.team !== caster.team) {
        if (t === 'enemyplayers' && tu.isBoss) return [];
        if ((t === 'enemymobs' || t === 'enemymob') && !tu.isBoss) return [];
        return [tu];
      }
      return [];
    }
    if (t.startsWith('friend') || t === 'ally' || t === 'friendfaction') {
      if (area && area.length) {
        let list = allyArea();
        if (t === 'friendother' || t === 'friendotherplayers' || t === 'friendothermobs') list = list.filter((u) => u.id !== caster.id);
        if (t === 'friendallplayers' || t === 'friendotherplayers' || t === 'friendplayers') return list.filter((u) => !u.isBoss);
        if (t === 'friendmobs' || t === 'friendothermobs') return list.filter((u) => u.isBoss);
        return list;
      }
      const tu = ctx.targetUnit;
      if (tu && tu.alive && tu.team === caster.team) {
        if ((t === 'friendother' || t === 'friendotherplayers') && tu.id === caster.id) return [];
        return [tu];
      }
      return [];
    }
    if (t === 'allplayers' || t === 'all' || t === 'allunmounted' || t === 'allmobs') {
      if (area && area.length) {
        if (t === 'allplayers') return area.filter((u) => u.alive && !u.isBoss);
        if (t === 'allmobs') return area.filter((u) => u.alive && u.isBoss);
        return area.filter((u) => u.alive);
      }
      if (ctx.targetUnit && ctx.targetUnit.alive) return [ctx.targetUnit];
      return [caster];
    }
    if (t === 'ground') return [];
    return [caster];
  }

  private circleTargets(center: Vec2, radius: number, side: 'enemy' | 'ally' | 'all', caster: UnitState, excludeCaster = false): UnitState[] {
    const out: UnitState[] = [];
    for (const u of this.units) {
      if (!u.alive) continue;
      if (excludeCaster && u.id === caster.id) continue;
      if (side === 'enemy' && u.team === caster.team) continue;
      if (side === 'ally' && u.team !== caster.team) continue;
      if (dist(u.pos, center) <= radius + u.radius) out.push(u);
    }
    out.sort((a, b) => dist(a.pos, center) - dist(b.pos, center));
    return out;
  }

  private shapeTargets(shape: Shape, origin: Vec2, dir: Vec2, side: 'enemy' | 'ally' | 'all', caster: UnitState): UnitState[] {
    const out: UnitState[] = [];
    const d = norm(dir);
    for (const u of this.units) {
      if (!u.alive) continue;
      if (side === 'enemy' && u.team === caster.team) continue;
      if (side === 'ally' && u.team !== caster.team) continue;
      const rel = sub(u.pos, origin);
      const along = rel.x * d.x + rel.y * d.y;
      const perp = Math.abs(rel.x * -d.y + rel.y * d.x);
      if (shape.kind === 'cone') {
        const outer = shape.outer ?? 6;
        if (along < -0.2 || Math.hypot(rel.x, rel.y) > outer + u.radius) continue;
        const ang = Math.acos(clampNum(along / Math.max(0.001, Math.hypot(rel.x, rel.y)), -1, 1));
        if (ang <= ((shape.angle ?? 30) * Math.PI / 180) / 2) out.push(u);
      } else {
        const width = shape.width ?? 1;
        const length = shape.length ?? 6;
        if (along >= -u.radius && along <= length + u.radius && perp <= width / 2 + u.radius) out.push(u);
      }
    }
    out.sort((a, b) => dist(a.pos, origin) - dist(b.pos, origin));
    return out;
  }

  private sideFromTarget(t: string | undefined): 'enemy' | 'ally' | 'all' {
    const s = String(t ?? 'enemy');
    if (s.startsWith('friend')) return 'ally';
    if (s === 'all' || s === 'allplayers') return 'all';
    return 'enemy';
  }

  private scheduleSea(sea: any, ctx: ExecCtx, baseDelay: number, forcedDelay?: number): void {
    const effectId = sea.effect;
    const effect = effectId ? spells[effectId] : undefined;
    const shape = areaShape(sea);
    const tkRoot = targetKind(spells[ctx.rootSpellId]);
    const visible = sea.visible === 'true' || sea.visible === true;
    const delay = forcedDelay !== undefined ? Math.max(0, forcedDelay) : baseDelay + (visible ? Math.min(0.45, Math.max(0, num(sea.time, 0) * 0.2)) : 0);
    this.after(delay, () => {
      const caster = ctx.caster;
      if (!caster.alive) return;
      const side = this.sideFromTarget(sea.target);
      let targets: UnitState[] = [];
      let origin = { ...caster.pos };
      let dir = ctx.dir;
      let center = { ...(ctx.targetPos ?? caster.pos) };
      if (shape?.kind === 'circle') {
        const r = shape.radius ?? 3;
        if (tkRoot === 'ground') center = { ...(ctx.targetPos ?? caster.pos) };
        else if (tkRoot === 'self') center = { ...caster.pos };
        else center = { ...(ctx.targetUnit?.pos ?? ctx.targetPos ?? caster.pos) };
        targets = this.circleTargets(center, r, side, caster);
        this.oval('circle', center, 0.5, { radius: r, color: side === 'ally' ? '#7be3a1' : this.teamColor(caster.team) });
      } else if (shape && (shape.kind === 'line' || shape.kind === 'cone')) {
        origin = { ...caster.pos };
        dir = ctx.dir;
        targets = this.shapeTargets(shape, origin, dir, side, caster);
        const angle = Math.atan2(dir.y, dir.x);
        if (shape.kind === 'line') this.oval('line', origin, 0.4, { length: shape.length ?? 5, width: shape.width ?? 1, angle, color: this.teamColor(caster.team) });
        else this.oval('cone', origin, 0.45, { length: shape.outer ?? 6, angle, width: (shape.angle ?? 30) * Math.PI / 180, color: this.teamColor(caster.team) });
      } else {
        targets = this.resolveTargets(sea.target, ctx, sea);
      }
      const maxT = maxTargetsOf(sea);
      if (maxT < targets.length) targets = targets.slice(0, maxT);
      if (!effect) return;
      const childCtx: ExecCtx = {
        ...ctx, depth: ctx.depth + 1, targetUnit: targets[0] ?? ctx.targetUnit, targetPos: center,
        areaTargets: targets.length ? targets : undefined,
      };
      this.executeNodeEffects(effect, childCtx, ctx.depth + 1, { skipDelivery: false });
    });
  }

  // ── Zonas de aviso (telegráfico) ──────────────────────────────────────────
  /** ¿El hechizo puede causar daño o control (directo o mediante efectos hijos)? */
  private isHarmfulSpell(sp: RawSpell | undefined, depth = 0): boolean {
    if (!sp || depth > 3) return false;
    for (const d of arr(sp.directattributechange)) if (String(d.attribute ?? 'health') === 'health' && num(d.change, 0) < 0) return true;
    for (const d of arr(sp.attributechangeovertime)) if (String(d.attribute ?? 'health') === 'health' && num(d.change, 0) < 0) return true;
    for (const cc of arr(sp.stun).concat(arr(sp.root), arr(sp.silence), arr(sp.forcedmovement), arr(sp.knockback), arr(sp.pull), arr(sp.cannotattack))) {
      if (cc && typeof cc === 'object' && num(cc.time, 0) > 0) return true;
    }
    for (const tf of arr(sp.transformation)) if (tf && typeof tf === 'object' && (tf.cceffect === 'true' || tf.cceffect === true)) return true;
    for (const sea of arr(sp.spelleffectarea)) {
      if (sea && sea.effect && sea.effect !== 'none') {
        const child = spells[String(sea.effect)];
        if (child && this.isHarmfulSpell(child, depth + 1)) return true;
      }
    }
    for (const ap of arr(sp.applyspell)) {
      if (ap && ap.spell) {
        const child = spells[String(ap.spell)];
        if (child && this.isHarmfulSpell(child, depth + 1)) return true;
      }
    }
    return false;
  }

  /** Geometría de la zona de aviso (coincide con el área que usará el efecto al resolverse). */
  private telegraphGeometry(sp: RawSpell, caster: UnitState, targetUnit: UnitState | undefined, targetPos: Vec2, dir: Vec2, tk: TargetKind): Partial<TelegraphZone> & { kind: 'circle' | 'cone' | 'line'; center: Vec2 } | null {
    const centerFor = (): Vec2 => tk === 'ground' ? { ...targetPos } : tk === 'self' ? { ...caster.pos } : { ...(targetUnit?.pos ?? targetPos ?? caster.pos) };
    // 1) Áreas de spelleffectarea con geometría numérica utilizable.
    for (const sea of arr(sp.spelleffectarea)) {
      if (!sea || !sea.effect || sea.effect === 'none') continue;
      const shape = areaShape(sea);
      if (!shape) continue;
      if (shape.kind === 'circle') {
        const r = shape.radius ?? 0;
        if (r < 2 || r > 16) continue;
        const center = centerFor();
        return { kind: 'circle', center, radius: r };
      }
      if (shape.kind === 'cone') {
        const outer = shape.outer ?? 0;
        const inner = shape.inner ?? 0;
        if (outer < 2 || outer > 36 || inner > outer - 1) continue;
        const dirN = norm(dir);
        const origin = { ...caster.pos };
        return {
          kind: 'cone', center: add(origin, scale(dirN, outer * 0.55)), origin, radius: outer,
          angle: Math.atan2(dirN.y, dirN.x), width: (shape.angle ?? 30) * Math.PI / 180, length: outer, inner,
        };
      }
      if (shape.kind === 'line') {
        const length = shape.length ?? 0;
        const width = shape.width ?? 1;
        if (length < 2 || length > 40 || width < 0.5 || width > 8) continue;
        const dirN = norm(dir);
        const origin = { ...caster.pos };
        return {
          kind: 'line', center: add(origin, scale(dirN, length * 0.5)), origin, radius: width,
          angle: Math.atan2(dirN.y, dirN.x), width, length,
        };
      }
    }
    // 2) Área circular definida en los nodos raíz (directattributechange / buffs / DoT).
    let radius = 0;
    for (const d of arr(sp.directattributechange)) radius = Math.max(radius, num(d.effectarearadius, 0));
    for (const d of arr(sp.attributechangeovertime)) radius = Math.max(radius, num(d.effectarearadius, 0));
    for (const b of arr(sp.buffovertime)) radius = Math.max(radius, num(b.effectarearadius, 0));
    if (radius >= 2 && radius <= 12) {
      const center = centerFor();
      return { kind: 'circle', center, radius };
    }
    return null;
  }

  /** Registra una zona de aviso si el hechizo y el equipo son telegrafiables. Devuelve true si se difirió. */
  private tryBeginTelegraph(caster: UnitState, abilityKey: AbilityKey | undefined, source: SpellSource, sp: RawSpell, targetUnit: UnitState | undefined, targetPos: Vec2, dir: Vec2, tk: TargetKind): boolean {
    if (!this.telegraphTeams.has(caster.team) || this.telegraphMinDelay <= 0) return false;
    if (sp.channelingspell || sp.dash || sp.drag || sp.teleport || sp.projectile || sp.link || sp.multispell || sp.transformation || sp.endtransformation) return false;
    if (!this.isHarmfulSpell(sp)) return false;
    const geom = this.telegraphGeometry(sp, caster, targetUnit, targetPos, dir, tk);
    if (!geom) return false;
    const hit = Math.max(0, num(sp.hitdelay, 0));
    const delay = Math.max(this.telegraphMinDelay, hit + 0.1);
    this.telegraphCount += 1;
    const zone: TelegraphZone = {
      id: this.telegraphSeq++, spellId: sp.uniquename, spellName: sp.name, sourceUnitId: caster.id, sourceTeam: caster.team,
      kind: geom.kind, center: { ...geom.center }, radius: geom.radius, origin: geom.origin ? { ...geom.origin } : undefined,
      angle: geom.angle, width: geom.width, length: geom.length, inner: geom.inner,
      startAt: this.time, impactAt: this.time + delay,
    };
    this.telegraphs.push(zone);
    this.emitSfx('telegraph', { team: caster.team, power: 0.8 });
    this.telegraphQueue.push({
      zone, casterId: caster.id, source, sp, targetUnitId: targetUnit?.id, targetPos: { ...targetPos }, dir: { ...dir }, abilityKey,
    });
    this.telegraphQueue.sort((a, b) => a.zone.impactAt - b.zone.impactAt || a.zone.id - b.zone.id);
    return true;
  }

  private updateTelegraphs(): void {
    if (!this.telegraphQueue.length) return;
    while (this.telegraphQueue.length && this.telegraphQueue[0].zone.impactAt <= this.time + 1e-6) {
      const entry = this.telegraphQueue.shift()!;
      const i = this.telegraphs.indexOf(entry.zone);
      if (i >= 0) this.telegraphs.splice(i, 1);
      this.executeTelegraph(entry);
    }
  }

  /** Resuelve el efecto de una zona de aviso en el momento del impacto con los objetivos actuales. */
  private executeTelegraph(entry: TelegraphInternal): void {
    const zone = entry.zone;
    const caster = this.get(entry.casterId);
    const sp = entry.sp;
    if (!caster || !caster.alive || !sp) {
      this.log('La zona de ' + zone.spellName.es + ' se desvaneció antes de impactar.', caster?.team, 'cast');
      return;
    }
    const targetUnit = entry.targetUnitId ? this.get(entry.targetUnitId) : undefined;
    const ctx: ExecCtx = {
      caster, source: entry.source, rootSpellId: sp.uniquename, rootName: sp.name.es, targetUnit,
      targetPos: { ...entry.targetPos }, dir: entry.dir, depth: 0, abilityKey: entry.abilityKey,
    };
    const tk = targetKind(sp);
    // Áreas raíz (daño/buff/CC con effectarearadius): se recalcula quién sigue dentro al impactar.
    let radius = 0;
    let side: 'enemy' | 'ally' = String(sp.target ?? '').startsWith('friend') ? 'ally' : 'enemy';
    for (const dc of arr(sp.directattributechange)) {
      radius = Math.max(radius, num(dc.effectarearadius, 0));
      if (String(dc.attribute) === 'health' && num(dc.change, 0) > 0) side = 'ally';
    }
    for (const dc of arr(sp.attributechangeovertime)) radius = Math.max(radius, num(dc.effectarearadius, 0));
    for (const bb of arr(sp.buffovertime)) radius = Math.max(radius, num(bb.effectarearadius, 0));
    if (radius > 0) {
      const center = zone.kind === 'circle' ? { ...zone.center } : (tk === 'ground' ? { ...entry.targetPos } : tk === 'self' ? { ...caster.pos } : { ...(targetUnit?.pos ?? entry.targetPos) });
      ctx.targetPos = center;
      ctx.areaTargets = this.circleTargets(center, radius, side, caster);
      this.oval('circle', center, 0.5, { radius, color: side === 'ally' ? '#7be3a1' : this.teamColor(caster.team) });
    }
    for (const sea of arr(sp.spelleffectarea)) {
      if (sea && sea.effect) this.scheduleSea(sea, ctx, 0, 0);
    }
    this.executeNodeEffects(sp, ctx, 0, { skipDelivery: true });
  }

  private channelArea(node: any, ctx: ExecCtx): { targets: UnitState[]; center: Vec2 } {
    const caster = ctx.caster;
    const tkRoot = targetKind(spells[ctx.rootSpellId]);
    const targetUnit = ctx.targetUnit;
    const followUnit = tkRoot === 'enemy' || tkRoot === 'any' || tkRoot === 'ally' || tkRoot === 'corpse';
    const center = (followUnit && targetUnit) ? { ...targetUnit.pos } : { ...(ctx.targetPos ?? caster.pos) };
    const ind = node.spellindicationarea;
    const sea = arr(node.spelleffectarea)[0];
    const sideTarget = String(ind?.target ?? sea?.target ?? 'enemy');
    const side = this.sideFromTarget(sideTarget);
    if (sea) {
      const shape = areaShape(sea);
      if (shape?.kind === 'circle') {
        const r = shape.radius ?? 5;
        return { targets: this.circleTargets(center, r, side === 'all' ? 'enemy' : side, caster), center };
      }
      if (shape) return { targets: this.shapeTargets(shape, caster.pos, ctx.dir, side, caster), center };
    }
    let radius = indicationRadius(node);
    if (radius <= 0) {
      for (const d of arr(node.directattributechange)) radius = Math.max(radius, num(d.effectarearadius, 0));
      for (const b of arr(node.buffovertime)) radius = Math.max(radius, num(b.effectarearadius, 0));
    }
    if (radius > 0) {
      const actualSide = side === 'all' ? 'enemy' : side;
      return { targets: this.circleTargets(center, radius, actualSide, caster), center };
    }
    return { targets: this.resolveTargets(node.target, ctx, node), center };
  }

  private applyBuffNode(b: any, node: any, ctx: ExecCtx, category: string): void {
    const caster = ctx.caster;
    const { source } = ctx;
    const defaultTarget = b.target ?? node.target ?? 'self';
    const targets = this.resolveTargets(defaultTarget, ctx, node);
    if (!targets.length) return;
    const raw = num(b.value, 0);
    const type = String(b.type ?? '');
    const duration = num(b.time, 0) > 0 ? num(b.time, 0) : 30;
    const statusSpellId = node.uniquename ?? ctx.rootSpellId;
    const spellName = node.name?.es ?? ctx.rootName;
    const maxStacks = Math.max(1, num(node.maxcharges, 1) || num(b.maxcharges, 1) || 1);
    for (const target of targets) {
      if (type === 'movespeedbonus' && raw < 0) {
        const slowDur = num(b.time, 0) > 0 ? num(b.time, 0) : 2;
        const flag = (key: string) => b[key] === 'true' || b[key] === true || node[key] === 'true' || node[key] === true;
        const ok = this.applyCC(caster, target, 'slow', slowDur, statusSpellId, spellName, 'debuff', {
          value: raw,
          ignoreCCResistance: flag('ignorecrowdcontrolresistance'),
          ignoreBonusDuration: flag('ignorebonusccdurationscaling'),
          ignoreDR: flag('ignorediminishingreturns'),
          addDR: !flag('donttriggerdiminishingreturns'),
          breakOnDamage: flag('damagebreakseffect'),
        });
        if (!ok && !this.hasCC(target, 'slow')) continue;
        continue;
      }
      let value = raw;
      if (type === 'physicalarmor' || type === 'magicresistance' || type === 'crowdcontrolresistance') {
        value = resistancePoints(raw, source);
      }
      this.addStatus(target, caster, source, {
        kind: 'stat', spellId: statusSpellId, spellName, category, duration, statType: type, value,
        maxStacks, stacks: Math.max(1, num(b.stacks, 1)),
      });
    }
  }

  private addPeriodic(d: any, ctx: ExecCtx, negative: boolean): void {
    const { caster, source } = ctx;
    const targets = this.resolveTargets(d.target ?? d.target, ctx, d);
    if (!targets.length) return;
    const interval = Math.max(0.1, num(d.interval, 1));
    const count = Math.max(1, num(d.count, 0) || Math.max(1, Math.floor(num(d.time, interval) / interval)));
    const initial = Math.max(0, num(d.initialinterval, 0));
    const totalDur = initial + interval * count;
    const raw = Math.abs(num(d.change, 0));
    const relativeMax = String(d.changetype ?? '') === 'relativemax';
    const ignoreArmor = d.ignorearmor === 'true' || d.ignorearmor === true;
    const ignoreAbility = d.ignoreabilitypowerscaling === 'true' || d.ignoreabilitypowerscaling === true;
    const ignoreBonus = d.ignorebonusdamagescaling === 'true' || d.ignorebonusdamagescaling === true;
    const rawEt = String(d.effecttype ?? d.damagetype ?? '').toLowerCase();
    const dtype: 'physical' | 'magic' | 'true' = rawEt === 'physical' ? 'physical' : rawEt === 'magic' ? 'magic' : rawEt === 'true' ? 'true' : (ignoreArmor ? 'true' : 'magic');
    const statusSpellId = ctx.rootSpellId;
    const rootCat = spells[ctx.rootSpellId]?.category;
    const periodicCategory = !negative ? 'buff' : (rootCat && rootCat !== 'instant' ? String(rootCat) : 'debuff');
    for (const target of targets) {
      const existing = target.statuses.find((s) => {
        return s.kind === (negative ? 'dot' : 'hot') && s.spellId === statusSpellId && s.sourceUnitId === caster.id;
      });
      const tickBase = relativeMax ? raw * Math.max(1, this.effectiveMaxHealth(target)) : raw;
      const spec = negative
        ? {
            dtype, amount: (relativeMax || ignoreAbility ? tickBase : tickBase * damageFactor(source)),
            interval, initialDelay: initial, remainingTicks: count, nextTick: this.time + initial,
            sourceTeam: caster.team, sourceUnitId: caster.id, sourceSpellName: ctx.rootName, sourceSpellId: ctx.rootSpellId,
            ignoreBonus,
          }
        : { amount: raw * healingFactor(source), interval, initialDelay: initial, remainingTicks: count, nextTick: this.time + initial, sourceUnitId: caster.id, sourceSpellName: ctx.rootName, sourceSpellId: ctx.rootSpellId };
      if (existing) {
        if (negative) existing.dot = spec as any; else existing.hot = spec as any;
        existing.remaining = totalDur; existing.duration = totalDur;
        continue;
      }
      const st = this.addStatus(target, caster, source, {
        kind: negative ? 'dot' : 'hot', spellId: statusSpellId, spellName: ctx.rootName, category: periodicCategory, duration: totalDur,
      });
      if (negative) st.dot = spec as any; else st.hot = spec as any;
    }
  }

  private flattenEntries(raw: any): any[] {
    if (Array.isArray(raw)) return raw.flatMap((v) => this.flattenEntries(v));
    return raw && typeof raw === 'object' ? [raw] : [];
  }

  private executeAura(aura: any, ctx: ExecCtx, depth: number): void {
    const effectId = String(aura.spell ?? '');
    const effect = spells[effectId];
    if (!effect) return;
    const radius = Math.max(0.5, num(aura.auraradius, 3));
    const time = Math.max(0, num(aura.time, 0));
    const link = aura.linktochanneling === 'true' || aura.linktochanneling === true;
    const maxT = Math.max(1, num(aura.maxauratargets, 0) || maxTargetsOf(aura));
    const side = this.sideFromTarget(effect.target ?? aura.target);
    const applyPulse = () => {
      const caster = ctx.caster;
      if (!caster.alive) return;
      let targets = this.circleTargets(caster.pos, radius, side === 'all' ? 'all' : side, caster);
      if (maxT < targets.length) targets = targets.slice(0, maxT);
      for (const t of targets) {
        if (!t.alive) continue;
        // No refrescar/reapilar el mismo efecto sobre el mismo objetivo.
        if (t.statuses.some((s) => s.spellId === effect.uniquename && s.sourceUnitId === caster.id)) continue;
        const childCtx: ExecCtx = {
          ...ctx, caster, depth: depth + 1, targetUnit: t, targetPos: { ...t.pos }, areaTargets: [t], dir: norm(sub(t.pos, caster.pos)),
        };
        this.executeNodeEffects(effect, childCtx, depth + 1, { skipDelivery: false });
      }
    };
    applyPulse();
    if (!link && time > 0.5) {
      const interval = 0.5;
      const pulses = Math.floor(time / interval);
      const startedAt = this.time;
      for (let i = 1; i <= pulses; i++) {
        this.after(i * interval, () => {
          if (!ctx.caster.alive || this.time > startedAt + time + 0.1) return;
          applyPulse();
        });
      }
    }
  }

  private executeChain(chain: any, ctx: ExecCtx, depth: number): void {
    const effectId = String(chain.spell ?? '');
    const effect = spells[effectId];
    if (!effect) return;
    const caster = ctx.caster;
    const chainTarget = String(chain.chaintarget ?? chain.target ?? effect.target ?? 'enemy');
    const ally = chainTarget.startsWith('friend');
    const maxCount = Math.max(1, num(chain.maxcount, 3) || 3);
    const maxDistance = Math.max(0, num(chain.maxdistance, 6));
    const interval = Math.max(0.05, num(chain.interval, 0.3) || 0.3);
    const onlyUnique = chain.onlyuniquetargets === 'true' || chain.onlyuniquetargets === true;
    const matches = (u: UnitState) => u.alive && this.isTargetable(u) && (ally ? u.team === caster.team : u.team !== caster.team);
    let initial = ctx.targetUnit && matches(ctx.targetUnit) ? ctx.targetUnit : undefined;
    if (!initial) {
      const ref = ctx.targetPos ?? caster.pos;
      const pool = this.units.filter(matches).sort((a, b) => dist(a.pos, ref) - dist(b.pos, ref) || a.id.localeCompare(b.id));
      initial = pool[0];
    }
    if (!initial) return;
    const visited = new Set<string>();
    const hop = (target: UnitState, step: number) => {
      const casterNow = this.get(caster.id);
      if (!casterNow || !casterNow.alive || !target.alive) return;
      visited.add(target.id);
      const childCtx: ExecCtx = {
        ...ctx, caster: casterNow, targetUnit: target, targetPos: { ...target.pos }, areaTargets: [target], depth: depth + 1,
        dir: dist(target.pos, casterNow.pos) > 0.05 ? norm(sub(target.pos, casterNow.pos)) : casterNow.facing,
      };
      if (step > 0) {
        this.oval('line', casterNow.pos, 0.22, { length: dist(casterNow.pos, target.pos), angle: Math.atan2(target.pos.y - casterNow.pos.y, target.pos.x - casterNow.pos.x), width: 0.16, color: this.teamColor(casterNow.team) });
      }
      this.executeNodeEffects(effect, childCtx, depth + 1, { skipDelivery: false });
      if (step + 1 >= maxCount || !casterNow.alive) return;
      const nextPool = this.units.filter((u) => u.id !== target.id && matches(u) && dist(u.pos, target.pos) <= maxDistance && (!onlyUnique || !visited.has(u.id)));
      nextPool.sort((a, b) => dist(a.pos, target.pos) - dist(b.pos, target.pos) || a.id.localeCompare(b.id));
      const next = nextPool[0];
      if (!next) return;
      this.after(interval, () => hop(next, step + 1));
    };
    hop(initial, 0);
  }

  private abilityKeyForSlot(slot: string): AbilityKey | null {
    if (slot === 'mainhand1' || slot === 'transformationmainhand1' || slot === 'offhandormainhand1') return 'q';
    if (slot === 'mainhand2' || slot === 'transformationmainhand2' || slot === 'offhandormainhand2') return 'w';
    if (slot === 'offhandormainhand3' || slot === 'mainhand3' || slot === 'transformationmainhand3') return 'e';
    if (slot === 'head' || slot === 'helmet') return 'head';
    if (slot === 'armor' || slot === 'chest') return 'armor';
    if (slot === 'shoes' || slot === 'boots') return 'shoes';
    if (slot === 'potion' || slot === 'consumable') return 'potion';
    return null;
  }

  executeNodeEffects(node: any, ctx: ExecCtx, depth: number, opts: { skipDelivery?: boolean } = {}): void {
    if (!node || typeof node !== 'object' || depth > 10) return;
    if (!this.evalNodeConditions(node, ctx)) return;
    const caster = ctx.caster;
    const source = ctx.source;
    const spellLabel = node.uniquename ? (node.name?.es ?? ctx.rootName) : ctx.rootName;
    if (!caster.alive) return;

    // Resurrección: revive a un aliado derribado dentro de la ventana de 10 s.
    for (const res of arr(node.resurrect)) {
      if (!res || typeof res !== 'object') continue;
      const dead = ctx.targetUnit;
      if (!dead || dead.alive || dead.team !== caster.team) continue;
      if (dead.deathAt === undefined || this.time - dead.deathAt > 10) continue;
      if (dead.reviveBlockedUntil !== undefined && dead.reviveBlockedUntil > this.time) continue;
      const restoration = clampNum(num(res.restoration, 0.3), 0.05, 1);
      this.resurrectUnit(caster, dead, restoration);
    }
    // Cambiaformas: transformación propia o metamorfosis ofensiva (polimorfo).
    for (const tf of arr(node.transformation)) {
      if (!tf || typeof tf !== 'object') continue;
      if (!this.evalNodeConditions(tf, ctx)) continue;
      const type = String(tf.type ?? '');
      const dur = Math.max(0.1, num(tf.time, 0) || 10);
      const targets = this.resolveTargets(tf.target ?? node.target ?? 'self', ctx, node);
      const isCC = tf.cceffect === 'true' || tf.cceffect === true;
      for (const t of targets) {
        if (!t.alive) continue;
        if (isCC) {
          // Polimorfo: el objetivo no puede atacar ni lanzar hechizos y se ralentiza.
          const ok = this.applyCC(caster, t, 'transformed', dur, ctx.rootSpellId, spellLabel, 'crowdcontrol', { ignoreResist: true });
          if (ok) {
            this.applyCC(caster, t, 'silence', dur, ctx.rootSpellId + '_SILENCE', spellLabel, 'crowdcontrol', { ignoreResist: true });
            this.applyCC(caster, t, 'slow', dur, ctx.rootSpellId + '_SLOW', spellLabel, 'crowdcontrol', { value: -0.3, ignoreResist: true });
            this.oval('ring', t.pos, 0.6, { radius: 1.1, color: '#c59bff' });
          }
        } else if (t === caster || t.team === caster.team) {
          this.applyTransformation(t, type, dur);
        }
      }
    }
    for (const et of arr(node.endtransformation)) {
      if (!et || typeof et !== 'object') continue;
      const targets = this.resolveTargets(et.target ?? node.target ?? 'self', ctx, node);
      for (const t of targets) if (t.form) this.revertTransformation(t);
    }
    // Inmunidad a objetivos (levitación de Furia del Cielo / indetectable).
    for (const ut of [...arr(node.nothittablebyothers), ...arr(node.notselectable)]) {
      if (!ut || typeof ut !== 'object') continue;
      const dur = num(ut.time, 0) || 0;
      if (dur <= 0) continue;
      const targets = this.resolveTargets(ut.target ?? node.target ?? 'self', ctx, node);
      for (const t of targets) {
        if (!t.alive) continue;
        this.addStatus(t, caster, source, { kind: 'untargetable', spellId: ctx.rootSpellId, spellName: spellLabel, category: 'buff', duration: dur });
      }
    }

    // Objetivos guardados para combinaciones (Imagen posterior, Obelisco glacial, Escudo divino…).
    for (const st of arr(node.storetargets)) {
      if (!st || typeof st !== 'object') continue;
      if (!this.evalNodeConditions(st, ctx)) continue;
      const tag = String(st.tag ?? 'default');
      const dur = Math.max(0.1, num(st.time, 0) || 5);
      const targetType = String(st.targettype ?? '');
      let pos: Vec2 | undefined;
      let unitId: string | undefined;
      if (targetType === 'spelltarget' || String(st.target ?? '').startsWith('friend') || String(st.target ?? '').startsWith('enemy')) {
        const tu = ctx.targetUnit;
        if (tu) { pos = { ...tu.pos }; unitId = tu.id; }
      }
      if (!pos) {
        // Las áreas ancladas al lanzador (p. ej. Imagen posterior) guardan la posición original.
        const firstSea = arr(node.spelleffectarea)[0];
        const posAtCaster = firstSea && String(firstSea.position ?? '') === 'atcaster';
        pos = posAtCaster && ctx.originPos && arr(node.dash).length ? { ...ctx.originPos } : { ...(ctx.targetPos ?? ctx.originPos ?? ctx.caster.pos) };
      }
      const map = ctx.caster.storedTargets ?? (ctx.caster.storedTargets = {});
      map[tag] = { pos, ...(unitId ? { unitId } : {}), expiresAt: this.time + dur };
    }
    for (const rs of arr(node.removestoredtargets)) {
      if (!rs || typeof rs !== 'object') continue;
      const tag = String(rs.tag ?? '');
      if (!tag) continue;
      const map = ctx.caster.storedTargets;
      if (map) delete map[tag];
    }
    // Invisibilidad (Emboscada, Punto ciego, Carrera espectral…): oculta como objetivo
    // y se rompe al atacar/lanzar/recibir daño según los flags del cliente.
    for (const inv of arr(node.invisibility)) {
      if (!inv || typeof inv !== 'object') continue;
      if (!this.evalNodeConditions(inv, ctx)) continue;
      const targets = this.resolveTargets(inv.target ?? node.target ?? 'self', ctx, node);
      const rawTime = num(inv.time, 0);
      const dur = rawTime > 0 ? rawTime : (inv.linktochanneling === 'true' || inv.linktochanneling === true ? 0.2 : 1);
      const to = String(inv.to ?? 'everyone');
      const breakOnDamage = inv.damagebreakseffect === 'true' || inv.damagebreakseffect === true;
      const breakOnAttack = inv.attackingbreakseffect === 'true' || inv.attackingbreakseffect === true;
      const breakOnCast = inv.castingbreakseffect === 'true' || inv.castingbreakseffect === true;
      for (const t of targets) {
        if (!t.alive) continue;
        this.addStatus(t, caster, source, {
          kind: 'invisibility', spellId: ctx.rootSpellId, spellName: spellLabel, category: String(node.category ?? 'invisibility'),
          duration: dur, invisibilityTo: to, ...(breakOnDamage ? { breakOnDamage: true } : {}),
          ...(breakOnAttack ? { breakOnAttack: true } : {}), ...(breakOnCast ? { breakOnCast: true } : {}),
        });
      }
    }
    // Efectos dummy: marcan un hechizo/estado activo sin efecto mecánico directo
    // (p. ej. cooldown de capa o ventanas de tiempo usadas por condiciones).
    for (const dm of arr(node.dummy)) {
      if (!dm || typeof dm !== 'object') continue;
      if (!this.evalNodeConditions(dm, ctx)) continue;
      const targets = this.resolveTargets(dm.target ?? node.target ?? 'self', ctx, node);
      const dur = Math.max(0.05, num(dm.time, 0) || 30);
      for (const t of targets) {
        if (!t.alive) continue;
        this.addStatus(t, caster, source, {
          kind: 'dummy', spellId: node.uniquename ?? ctx.rootSpellId, spellName: spellLabel,
          category: String(node.category ?? 'buff'), duration: dur,
        });
      }
    }
    for (const d of arr(node.directattributechange)) {
      if (!d || typeof d !== 'object') continue;
      if (!this.evalNodeConditions(d, ctx)) continue;
      const targets = this.resolveTargets(d.target ?? node.target, ctx, node);
      if (!targets.length) continue;
      const attr = String(d.attribute ?? 'health');
      let rawChange = num(d.change, 0);
      if (d.valueoverride && typeof d.valueoverride === 'object') {
        const ovs = Array.isArray(d.valueoverride) ? d.valueoverride : [d.valueoverride];
        for (const ov of ovs) {
          if (!ov || typeof ov !== 'object' || !ov.IfCharge) continue;
          const c = ov.IfCharge;
          const unit = String(c.who ?? 'Caster') === 'Caster' ? caster : (ctx.targetUnit ?? caster);
          const charges = this.spellStacks(unit, String(c.chargespell ?? c.spell ?? ''), String(c.who ?? 'Caster') === 'Caster' ? unit.id : null);
          const picks = arr(c.change).slice().sort((a, b) => num(b.mincharges, 0) - num(a.mincharges, 0));
          const pick = picks.find((o) => charges >= num(o.mincharges, 0));
          if (pick) rawChange = num(pick.value, rawChange);
        }
      }
      const rawEt = String(d.effecttype ?? d.damagetype ?? '').toLowerCase();
      const dtype: 'physical' | 'magic' | 'true' = rawEt === 'physical' ? 'physical' : rawEt === 'true' ? 'true' : 'magic';
      let escalation = 1;
      if (targets.length > 1) {
        const factor = num(d.targetcountvaluebonusfactor, ctx.areaTargets ? 0.08 : 0);
        if (factor > 0) escalation = 1 + factor * Math.min(rules.aoeEscalation.maxExtraTargets, targets.length - 1);
      }
      let anyHit = false;
      for (const target of targets) {
        if (!target.alive) continue;
        if (attr === 'health') {
          if (rawChange < 0) {
            const amount = Math.abs(rawChange) * damageFactor(source) * escalation;
            const dealt = this.dealDamage(caster, target, amount, dtype, { spellId: ctx.rootSpellId, spellName: ctx.rootName, isAuto: false });
            if (dealt > 0) anyHit = true;
          } else if (rawChange > 0) {
            this.healUnit(caster, target, rawChange * healingFactor(source) * escalation, { spellId: ctx.rootSpellId, spellName: ctx.rootName, isAbility: true });
          }
        } else if (attr === 'energy') {
          const delta = rawChange * damageFactor(source) * escalation;
          target.energy = clampNum(target.energy + delta, 0, target.stats.maxEnergy);
        }
      }
      // Eventos ligados al golpe (p. ej. Torbellino da velocidad al golpear, Pilar llameante reduce CD).
      if (anyHit && d.Event && typeof d.Event === 'object') {
        const eventDef = d.Event;
        const evSpellName = eventDef.Spell?.name ?? eventDef.Spell?.spell ?? eventDef.spell;
        const evTarget = String(eventDef.Spell?.target ?? 'Caster');
        const evSpell = evSpellName ? spells[String(evSpellName)] : undefined;
        if (evSpell) {
          const targetUnit = evTarget === 'Caster' || evTarget === 'self' ? caster : (ctx.targetUnit ?? caster);
          const eventCtx: ExecCtx = { ...ctx, targetUnit, targetPos: targetUnit.pos, dir: caster.facing };
          this.executeNodeEffects(evSpell, eventCtx, depth + 1, { skipDelivery: false });
        }
      }
    }

    for (const d of arr(node.attributechangeovertime)) {
      if (!d || typeof d !== 'object') continue;
      if (!this.evalNodeConditions(d, ctx)) continue;
      const attr = String(d.attribute ?? 'health');
      if (attr !== 'health') continue;
      this.addPeriodic(d, ctx, num(d.change, 0) < 0);
    }

    for (const chain of arr(node.chainspell)) {
      if (!chain || typeof chain !== 'object') continue;
      if (!this.evalNodeConditions(chain, ctx)) continue;
      this.executeChain(chain, ctx, depth);
    }
    for (const aura of arr(node.aura)) {
      if (!aura || typeof aura !== 'object') continue;
      if (!this.evalNodeConditions(aura, ctx)) continue;
      this.executeAura(aura, ctx, depth);
    }
    for (const b of arr(node.buffovertime)) {
      if (!b || typeof b !== 'object') continue;
      if (!this.evalNodeConditions(b, ctx)) continue;
      this.applyBuffNode(b, node, ctx, String(node.category ?? 'buff'));
    }

    const ccKeys: Array<['stun' | 'root' | 'silence' | 'forcedmovement' | 'knockback' | 'pull' | 'cannotattack', string]> = [
      ['stun', 'aturdir'], ['root', 'inmovilizar'], ['silence', 'silenciar'], ['cannotattack', 'impedir ataque'],
      ['forcedmovement', 'movimiento forzado'], ['knockback', 'empujar'], ['pull', 'atraer'],
    ];
    for (const [key, label] of ccKeys) {
      for (const cc of arr(node[key])) {
        if (!cc || typeof cc !== 'object') continue;
        const conds = this.evalNodeConditions(cc, ctx) && this.evalNodeConditions(node, ctx, undefined);
        if (!conds) continue;
        const targets = this.resolveTargets(cc.target ?? node.target, ctx, node);
        const base = num(cc.time, 0);
        const isMove = key === 'knockback' || key === 'pull';
        if (base <= 0 && !isMove) continue;
        const flag = (key: string) => cc[key] === 'true' || cc[key] === true || node[key] === 'true' || node[key] === true;
        const ignoreScale = flag('ignoreabilitypowerscaling');
        const dur = base > 0 ? ccDuration(base, source, ignoreScale) : 0;
        const ccOpts = {
          ignoreCCResistance: flag('ignorecrowdcontrolresistance'),
          ignoreBonusDuration: flag('ignorebonusccdurationscaling'),
          ignoreDR: flag('ignorediminishingreturns'),
          addDR: !flag('donttriggerdiminishingreturns'),
          breakOnDamage: flag('damagebreakseffect'),
          breakOnAttack: flag('attackingbreakseffect'),
          breakOnCast: flag('castingbreakseffect'),
        };
        for (const target of targets) {
          if (!target.alive) continue;
          if (isMove) {
            if (base > 0 && target.id !== caster.id) {
              const ok = this.applyCC(caster, target, key, dur, ctx.rootSpellId, spellLabel, String(cc.category ?? node.category ?? 'crowdcontrol'), ccOpts);
              if (!ok) continue;
            }
            if (key === 'knockback') {
              let dir: Vec2;
              if (target.id === caster.id) dir = scale(caster.facing, -1);
              else {
                const ref = String(cc.fromwhere ?? 'FromCaster') === 'FromCollisionPoint' ? (ctx.targetPos ?? caster.pos) : caster.pos;
                const delta = sub(target.pos, ref);
                dir = len(delta) > 0.05 ? norm(delta) : norm(sub(target.pos, caster.pos));
                if (len(dir) < 0.05) dir = norm(caster.facing);
              }
              const rawDist = num(cc.distance, NaN);
              const move = Number.isFinite(rawDist) && rawDist > 0 ? rawDist : 0.6 + Math.min(1.8, (dur || 0.3) * 1.6);
              target.pos = this.clampToMap(add(target.pos, scale(dir, Math.min(20, move))));
            } else {
              if (target.id === caster.id) {
                const dest = ctx.targetUnit?.pos ?? ctx.targetPos;
                if (dest) {
                  const d = dist(caster.pos, dest);
                  const endRaw = num(cc.enddistance, 0);
                  const stop = Math.max(0.6, endRaw < 0 ? Math.abs(endRaw) : Math.min(d, Math.max(0, d - Math.max(1, num(cc.distance, d)))));
                  if (d > stop + 0.05) caster.pos = this.clampToMap(add(dest, scale(norm(sub(caster.pos, dest)), stop)));
                }
              } else {
                const dest = String(cc.pullwhere ?? '') === 'ToOriginalCasterPosition' ? (ctx.originPos ?? caster.pos) : caster.pos;
                const endDist = Math.max(0, num(cc.enddistance, 0));
                const d = dist(target.pos, dest);
                if (d > endDist + 0.05) {
                  const move = Math.max(0.05, num(cc.distance, d - endDist));
                  const targetDist = Math.max(0, d - move);
                  const useDist = Math.max(endDist, targetDist);
                  target.pos = this.clampToMap(add(dest, scale(norm(sub(target.pos, dest)), useDist)));
                }
              }
            }
            this.oval('ring', target.pos, 0.45, { radius: 0.9, color: '#8fb7ff' });
            continue;
          }
          const ok = this.applyCC(caster, target, key, dur, ctx.rootSpellId, spellLabel, String(cc.category ?? node.category ?? 'crowdcontrol'), ccOpts);
          if (!ok) continue;
          this.oval('ring', target.pos, 0.45, { radius: 0.9, color: key === 'stun' ? '#ffd166' : '#8fb7ff' });
        }
      }
    }

      const remEffectsEvt = arr(node.removeeffectoneventactive).find((e: any) => e && String(e.event ?? '') === 'EffectRemoved_TerminatedPrematurely');
      for (const sh of arr(node.damageshield)) {
      if (!sh || typeof sh !== 'object') continue;
      if (!this.evalNodeConditions(sh, ctx)) continue;
      const targets = this.resolveTargets(sh.target ?? node.target, ctx, node);
      const amount = Math.max(0, num(sh.damageabsorbed, 0) * damageFactor(source));
      const duration = num(sh.time, 0) || 3;
      if (amount <= 0) continue;
      const shieldEffectName = sh.effectname ? String(sh.effectname) : undefined;
      const matchesRemoval = remEffectsEvt && (!remEffectsEvt.eventtriggereffectname || String(remEffectsEvt.eventtriggereffectname) === shieldEffectName);
      const breakRemoves = matchesRemoval
        ? String(remEffectsEvt.removespelleffectnames ?? '').split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];
      for (const target of targets) {
        const existing = target.statuses.find((s) => s.kind === 'shield' && s.spellId === ctx.rootSpellId && s.sourceUnitId === caster.id);
        if (existing) {
          existing.remaining = duration; existing.duration = duration; existing.shield = { initial: amount, remaining: amount };
          if (shieldEffectName) existing.effectName = shieldEffectName;
          if (breakRemoves.length) existing.breakRemovesEffects = breakRemoves;
          continue;
        }
        this.addStatus(target, caster, source, {
          kind: 'shield', spellId: ctx.rootSpellId, spellName: ctx.rootName, category: String(node.category ?? 'buff'),
          duration, shield: { initial: amount, remaining: amount },
          ...(shieldEffectName ? { effectName: shieldEffectName } : {}),
          ...(breakRemoves.length ? { breakRemovesEffects: breakRemoves } : {}),
        });
      }
    }

    for (const h of arr(node.healonhit)) {
      if (!h || typeof h !== 'object') continue;
      if (!this.evalNodeConditions(h, ctx)) continue;
      const targets = this.resolveTargets(h.target ?? node.target, ctx, node);
      const duration = num(h.time, 0) || 60;
      const percent = num(h.percentage, 0);
      if (percent <= 0) continue;
      let rawCap = num(h.maxhealpercentageperinterval, 0);
      if (rawCap > 1) rawCap /= 100;
      const interval = Math.max(0.1, num(h.updateinterval, 1) || 1);
      const chance = num(h.chance, 1);
      const skipModifiers = h.usehealingmodifiers === 'false' || h.usehealingmodifiers === false;
      for (const target of targets) {
        if (!target.alive) continue;
        this.addStatus(target, caster, source, {
          kind: 'healonhit', spellId: ctx.rootSpellId, spellName: ctx.rootName, category: String(node.category ?? 'buff'),
          duration, healOnHit: { percent, dtype: 'true', maxHealPercent: rawCap, accumulatedHeal: 0, lastReset: this.time, interval, chance, skipModifiers },
        });
      }
    }
    // Anula la curación recibida (Corte prohibido, Rocas místicas, Bloque de hielo…).
    for (const ch of arr(node.cannotreceivehealing)) {
      if (!ch || typeof ch !== 'object' || typeof ch === 'string') continue;
      if (!this.evalNodeConditions(ch, ctx)) continue;
      const targets = this.resolveTargets(ch.target ?? node.target, ctx, node);
      const duration = Math.max(0.05, num(ch.time, 0) || 1);
      for (const target of targets) {
        if (!target.alive) continue;
        this.addStatus(target, caster, source, {
          kind: 'cannotheal', spellId: ctx.rootSpellId, spellName: spellLabel, category: 'debuff', duration,
        });
      }
    }
    // Reinicio/reducción de enfriamientos (Disparo rápido, Destello de perspicacia, Rebanacuellos…).
    for (const rc of this.flattenEntries(node.resetcooldowns)) {
      if (!rc || typeof rc !== 'object') continue;
      if (!this.evalNodeConditions(rc, ctx, ctx.targetUnit)) continue;
      const slot = String(rc.slot ?? '');
      const key = this.abilityKeyForSlot(slot);
      if (!key) continue;
      const amount = Math.max(0, num(rc.amount, 1));
      const relative = !(rc.relative === 'false' || rc.relative === false);
      const targets = this.resolveTargets(rc.target ?? 'self', ctx, node);
      for (const t of targets) {
        const ab = t.abilities[key];
        if (!ab) continue;
        const cut = relative ? amount * Math.max(ab.cooldown.total, 0) : amount;
        ab.cooldown.remaining = Math.max(0, ab.cooldown.remaining - cut);
        if (ab.cooldown.remaining <= 1e-9) ab.cooldown.remaining = 0;
      }
    }

    for (const r of arr(node.reflectdamageactive)) {
      if (!r || typeof r !== 'object') continue;
      const targets = this.resolveTargets(r.target ?? node.target, ctx, node);
      const duration = num(r.time, 0) || 4;
      const percent = num(r.amountpercent, 0);
      if (percent <= 0) continue;
      const dtype = String(r.astype ?? 'magic') === 'physical' ? 'physical' : String(r.astype ?? 'magic') === 'true' ? 'true' : 'magic';
      for (const target of targets) {
        this.addStatus(target, caster, source, {
          kind: 'reflect', spellId: ctx.rootSpellId, spellName: ctx.rootName, category: 'buff', duration,
          reflect: { percent, dtype },
        });
      }
    }

    for (const inv of arr(node.invincibility)) {
      if (!inv || typeof inv !== 'object') continue;
      const targets = this.resolveTargets(inv.target ?? node.target, ctx, node);
      const duration = num(inv.time, 0) || 1;
      for (const target of targets) this.addStatus(target, caster, source, { kind: 'invincibility', spellId: ctx.rootSpellId, spellName: spellLabel, category: 'buff', duration });
    }

    for (const imm of arr(node.cceffectimmunity)) {
      if (!imm || typeof imm !== 'object') continue;
      const targets = this.resolveTargets(imm.target ?? node.target, ctx, node);
      const duration = num(imm.time, 0) || 1;
      const type = String(imm.type ?? 'all');
      const effectName = imm.effectname ? String(imm.effectname) : undefined;
      for (const target of targets) {
        this.addStatus(target, caster, source, {
          kind: 'ccimmunity', spellId: ctx.rootSpellId, spellName: spellLabel, category: 'buff', duration, immunityTypes: [type],
          ...(effectName ? { effectName } : {}),
        });
      }
    }

    for (const imm of arr(node.spellimmunity)) {
      if (!imm || typeof imm !== 'object') continue;
      const targets = this.resolveTargets(imm.target ?? node.target, ctx, node);
      const duration = num(imm.time, 0) || 1;
      for (const target of targets) this.addStatus(target, caster, source, { kind: 'spellimmunity', spellId: ctx.rootSpellId, spellName: spellLabel, category: 'buff', duration });
    }

    for (const rem of arr(node.removeactivespell)) {
      if (!rem || typeof rem !== 'object') continue;
      if (!this.evalNodeConditions(rem, ctx)) continue;
      const targets = this.resolveTargets(rem.target ?? node.target, ctx, node);
      const spellId = String(rem.spell ?? '');
      for (const target of targets) {
        const removed = target.statuses.filter((s) => s.spellId === spellId || s.chargeSpell === spellId);
        target.statuses = target.statuses.filter((s) => s.spellId !== spellId && s.chargeSpell !== spellId);
        target.listeners = target.listeners.filter((l) => l.rootSpellId !== spellId && l.spellId !== spellId);
        if (target.spellCharges[spellId]) { target.spellCharges[spellId].charges = 0; target.spellCharges[spellId].updatedAt = this.time; }
        if (removed.length) this.notifySpellRemoved(target, spellId, true);
      }
    }

    for (const rem of arr(node.removeactiveeffects)) {
      if (!rem || typeof rem !== 'object') continue;
      const targets = this.resolveTargets(rem.target ?? node.target, ctx, node);
      const category = rem.category ? String(rem.category) : '';
      const spellId = rem.spell ? String(rem.spell) : '';
      for (const target of targets) {
        const removedIds = new Set<string>();
        target.statuses = target.statuses.filter((s) => {
          if (s.spellId === ctx.rootSpellId) return true;
          const hit = (category && s.category === category) || (spellId && s.spellId === spellId);
          if (hit) removedIds.add(s.spellId);
          return !hit;
        });
        for (const id of removedIds) this.notifySpellRemoved(target, id, true);
      }
    }

    for (const ic of arr(node.interruptcast)) {
      if (!ic || typeof ic !== 'object') continue;
      const targets = this.resolveTargets(ic.target ?? node.target, ctx, node);
      for (const target of targets) {
        if (target.casting) this.interruptCasting(target, 'interrupción enemiga');
      }
    }

    // Escuchas de eventos activos: se registran en las unidades objetivo y se disparan
    // cuando ocurre el evento indicado (ataque automático, daño recibido, hechizo retirado…).
    for (const ev of arr(node.applyeffectoneventactive)) {
      if (!ev || typeof ev !== 'object' || !ev.spell) continue;
      if (!this.evalNodeConditions(ev, ctx)) continue;
      const evName = String(ev.event ?? '');
      const evSpell = String(ev.spell ?? '');
      if (!evName || !spells[evSpell]) continue;
      const recipients = this.resolveTargets(ev.target ?? node.target ?? 'self', ctx, node);
      if (!recipients.length) continue;
      const duration = Math.max(0.1, num(ev.time, 0) || 10);
      const count = Math.max(1, num(ev.count, 1) || 1);
      const chance = num(ev.applychance, 1);
      const targetMode = String(ev.applyeffecttarget ?? 'self');
      const removedSpell = ev.removedspell ? String(ev.removedspell) : undefined;
      for (const recipient of recipients) {
        if (!recipient.alive) continue;
        const existing = recipient.listeners.find((l) => l.event === evName && l.spellId === evSpell && l.removedSpell === removedSpell && l.casterId === caster.id);
        if (existing) {
          existing.remaining = Math.max(existing.remaining, duration);
          existing.count = Math.max(existing.count, count);
          continue;
        }
        recipient.listeners.push({
          uid: this.listenerUid++, event: evName, spellId: evSpell, targetMode,
          rootSpellId: ctx.rootSpellId, rootName: ctx.rootName, source: ctx.source,
          casterId: caster.id, casterTeam: caster.team,
          castAsEventTarget: ev.castspellas === 'eventtarget' || ev.castspellas === 'EventTarget',
          remaining: duration, count, chance, removedSpell,
        });
      }
    }

    // Rastros/efectos que se desencadenan tras moverse cierta distancia (`castspellafterdistancemoved`):
    // Combustión (rastro de fuego del objetivo), Paseo congelado y Suelo putrefacto (rastros del lanzador)
    // e Imagen posterior (cancelación al alejarse más de la distancia límite).
    for (const csa of arr(node.castspellafterdistancemoved)) {
      if (!csa || typeof csa !== 'object') continue;
      if (!this.evalNodeConditions(csa, ctx, ctx.targetUnit)) continue;
      const childId = String(csa.spell ?? '');
      const child = spells[childId];
      if (!child) continue;
      const totalTime = num(csa.time, 0);
      if (totalTime <= 0) continue;
      const threshold = Math.max(0, num(csa.castafterdistancemoved, 0));
      const fallback = Math.max(0, num(csa.castspellintervalnotenoughmovement, 0));
      if (threshold <= 0 && fallback <= 0) continue;
      const first = csa.firstcastonapply === 'true' || csa.firstcastonapply === true;
      const owners = this.resolveTargets(csa.target ?? node.target ?? 'self', ctx, node);
      for (const owner of owners) {
        if (!owner.alive) continue;
        const list = owner.movingSpells ?? (owner.movingSpells = []);
        const state: MovingSpellState = {
          spellId: childId, source, casterId: caster.id, ownerId: owner.id,
          rootSpellId: ctx.rootSpellId, rootName: ctx.rootName,
          remaining: totalTime, threshold, fallback,
          lastPos: { ...owner.pos }, moved: 0, sinceLast: 0,
        };
        const idx = list.findIndex((m) => m.rootSpellId === ctx.rootSpellId && m.spellId === childId && m.casterId === caster.id);
        if (idx >= 0) list[idx] = state; else list.push(state);
        if (first) {
          const dir = len(owner.facing) > 0.01 ? owner.facing : caster.facing;
          this.beginSpell(caster, undefined, source, child, owner, { ...owner.pos }, dir, { triggerPassives: false });
        }
      }
    }

    // setcrowdcontroldiminishingreturns: normaliza el contador de DR del tipo indicado
    // cuando el objetivo tiene activo ese CC (limpiezas como CLEANSE, usado por pociones y hechizos de limpieza).
    for (const sdr of arr(node.setcrowdcontroldiminishingreturns)) {
      if (!sdr || typeof sdr !== 'object') continue;
      const drType = String(sdr.type ?? '');
      const map: Record<string, ActiveStatus['ccType']> = {
        DRStun: 'stun', DRRoot: 'root', DRSilence: 'silence', DRSlow: 'slow',
        DRTransformationCC: 'transformed', DRKnockback: 'knockback', DRForcedMovement: 'forcedmovement',
      };
      const ccType = map[drType];
      if (!ccType) continue;
      const value = clampNum(num(sdr.value, 0.3), 0, rules.ccDiminishing.maxReduction);
      const targets = this.resolveTargets(sdr.target ?? node.target ?? 'friendall', ctx, node);
      for (const target of targets) {
        if (!target.alive) continue;
        if (!this.evalNodeConditions(sdr, ctx, target)) continue;
        const st = this.ccState(target.id + ':' + ccType);
        st.reduction = value;
        st.lastEnd = this.time;
      }
    }

    for (const entry of arr(node.applyspell)) {
      if (!entry || typeof entry !== 'object' || !entry.spell) continue;
      const child = spells[entry.spell];
      if (!child) continue;
      const et = String(entry.target ?? 'self');
      const side = this.sideFromTarget(et);
      const radius = num(entry.effectarearadius, 0);
      const hasCond = Object.keys(entry).some((k) => k.startsWith('If') || k === 'not' || k === 'or' || k === 'and');
      if (radius <= 0 && !this.evalNodeConditions(entry, ctx)) continue;
      let areaTargets: UnitState[] | undefined;
      let center = ctx.targetPos ?? caster.pos;
      if (radius > 0) {
        if (et === 'self' || et === 'Caster') center = caster.pos;
        else if (ctx.targetUnit && (et.includes('target') || et.startsWith('friend') || et.startsWith('enemy'))) center = ctx.targetUnit.pos;
        const realSide: 'enemy' | 'ally' | 'all' = side;
        areaTargets = this.circleTargets(center, radius, realSide, caster);
        if (hasCond) {
          areaTargets = areaTargets.filter((cand) => this.evalNodeConditions(entry, { ...ctx, targetUnit: cand, targetPos: cand.pos }, cand));
        }
        const mt = maxTargetsOf(entry);
        if (areaTargets.length > mt) areaTargets = areaTargets.slice(0, mt);
        if (!areaTargets.length) continue;
      } else if (et !== 'self' && et !== 'Caster') {
        areaTargets = ctx.areaTargets;
      } else {
        areaTargets = undefined;
      }
      let childTarget: UnitState | undefined = ctx.targetUnit;
      if (et === 'self' || et === 'Caster') childTarget = caster;
      else if (et.startsWith('friend')) childTarget = (areaTargets && areaTargets.length) ? areaTargets[0] : (ctx.targetUnit && ctx.targetUnit.team === caster.team ? ctx.targetUnit : caster);
      else if (areaTargets && areaTargets.length) childTarget = areaTargets.find((u) => u.team !== caster.team) ?? ctx.targetUnit;
      else if (!ctx.targetUnit || ctx.targetUnit.team === caster.team) {
        const primary = radius > 0 ? center : (ctx.targetPos ?? caster.pos);
        const pool = this.enemiesOf(caster);
        pool.sort((a, b) => dist(a.pos, primary) - dist(b.pos, primary));
        childTarget = pool[0] ?? ctx.targetUnit;
      }
      const childCtx: ExecCtx = {
        ...ctx, depth: depth + 1, targetUnit: childTarget, areaTargets, targetPos: radius > 0 ? center : (ctx.targetPos ?? caster.pos),
      };
      this.executeNodeEffects(child, childCtx, depth + 1, { skipDelivery: false });
    }

    for (const pulse of arr(node.pulsingspell)) {
      if (!pulse || typeof pulse !== 'object' || !pulse.spell) continue;
      const count = Math.max(1, num(pulse.count, 1));
      const initial = Math.max(0, num(pulse.initialinterval, 0));
      const interval = Math.max(0.05, num(pulse.interval, 1));
      const pTarget = String(pulse.target ?? node.target ?? 'self');
      for (let i = 0; i < count; i++) {
        const delay = initial + interval * i;
        this.after(delay, () => {
          const casterNow = ctx.caster;
          if (!casterNow.alive) return;
          const child = spells[pulse.spell];
          if (!child) return;
          let childTarget: UnitState | undefined = ctx.targetUnit;
          let areaTargets: UnitState[] | undefined = ctx.areaTargets;
          let center = ctx.targetPos ?? casterNow.pos;
          if (pTarget === 'self' || pTarget === 'Caster') {
            childTarget = casterNow;
            const sea = arr(child.spelleffectarea)[0];
            let radius = sea ? 0 : 0;
            for (const dc of arr(child.directattributechange)) radius = Math.max(radius, num(dc.effectarearadius, 0));
            for (const b of arr(child.buffovertime)) radius = Math.max(radius, num(b.effectarearadius, 0));
            if (radius > 0) { center = casterNow.pos; areaTargets = this.circleTargets(center, radius, this.sideFromTarget(pTarget === 'self' ? 'enemy' : pTarget), casterNow); }
            else areaTargets = undefined;
          } else if (pTarget.startsWith('enemy')) {
            childTarget = (areaTargets && areaTargets.find((u) => u.team !== casterNow.team)) ?? ctx.targetUnit ?? casterNow;
          }
          const childCtx: ExecCtx = { ...ctx, caster: casterNow, depth: depth + 1, targetUnit: childTarget, areaTargets, targetPos: center };
          this.executeNodeEffects(child, childCtx, depth + 1, { skipDelivery: false });
        });
      }
    }

    if (!opts.skipDelivery) {
      for (const sea of arr(node.spelleffectarea)) {
        if (sea && sea.effect) this.scheduleSea(sea, ctx, num(node.hitdelay, 0));
      }
    }
  }

  private createBossUnit(id: string, team: TeamId, index: number, spec: BossSpawnSpec, pos: Vec2): UnitState | null {
    const boss = dataset.bosses[spec.bossId];
    if (!boss) return null;
    const hp = Math.max(1, Math.round(boss.hp * spec.hpScale));
    const stats = {
      maxHealth: hp, maxEnergy: 99999, armor: boss.armor, magicResistance: boss.magicResistance,
      ccResistance: boss.ccResistance, ccResistanceFromPassives: 0,
      healthRegen: Math.min(boss.healthRegen * 0.1, hp * 0.01), energyRegen: 100,
      attackDamage: boss.attackType !== 'none' ? boss.attackDamage * spec.dmgScale : 0, attackSpeed: Math.max(0.05, boss.attackSpeed),
      attackRange: boss.attackRange, attackType: boss.attackType !== 'none' && boss.attackDamage > 0 ? (boss.attackType as 'melee' | 'ranged' | 'magic') : 'magic',
      moveSpeed: boss.moveSpeed, cooldownReduction: 0, castTimeReduction: 0, energyCostReduction: 0,
      healingDealtBonus: 0, healingReceivedBonus: 0, physicalAttackBonus: 0, magicAttackBonus: 0,
      physicalAbilityBonus: 0, magicAbilityBonus: 0, bonusDefensePvP: 0, bonusDamagePvP: 0,
      bonusDefensePvE: 0, bonusDamagePvE: 0, bonusCcDurationPvE: 0, bonusCcResistancePvP: 0, bonusCcResistancePvE: 0,
      bonusCcDurationPvP: 0, focusFirePenetration: 0, clothPenetration: 0, armorClass: 'none' as const,
      averageItemPower: boss.tier * 100, itemPowerWeapon: boss.tier * 100, abilityPowerWeapon: boss.abilityPower,
    };
    const source: SpellSource = {
      itemId: 'BOSS:' + boss.id, slot: 'none', abilityPower: boss.abilityPower * spec.dmgScale,
      itemPower: 0, damageGrowth: 1, ccGrowth: 1, unscaled: false,
    };
    const abilities = {} as Record<AbilityKey, EquippedAbility>;
    for (const ab of boss.abilities) {
      const sp = spells[ab.spellId];
      if (!sp) continue;
      const key = ab.key as AbilityKey;
      abilities[key] = {
        key, spellId: ab.spellId, source, cooldown: { remaining: 0, total: 1 }, cooldownOverride: ab.cooldown, label: ab.label ?? ab.name,
      } as EquippedAbility;
    }
    const syntheticBuild = {
      id: 'boss:' + boss.id, name: boss.name.es, weapon: '', offhand: null, head: '', armor: '', shoes: '', cape: '', potion: '', food: '',
      abilities: { q: '', w: null, e: '', passive: '', headActive: '', headPassive: '', armorActive: '', armorPassive1: '', armorPassive2: null, shoesActive: '', shoesPassive: '' },
    } as unknown as Build;
    return {
      id, team, isBoss: true, bossId: boss.id, bossScale: { hp: spec.hpScale, dmg: spec.dmgScale },
      bossPhase: 1, bossPhaseName: 'Fase inicial',
      behaviorMode: 'manual', behaviorProfileId: 'boss', behaviorProfileName: 'Jefe',
      storedTargets: {},
      squadId: '1', anchor: defaultAnchor(),
      displayName: (team === 0 ? 'Azul · ' : 'Rojo · ') + boss.name.es,
      build: syntheticBuild, stats: stats as any, hp, energy: 99999, alive: true, pos: { ...pos },
      facing: { x: team === 0 ? 1 : -1, y: 0 }, radius: Math.max(0.75, boss.collisionRadius),
      stance: 'defensive', targetPriority: 'nearest',
      order: 'idle', moveTarget: null, attackTargetId: null, pendingTarget: null, autoAttackCooldown: 0,
      abilities: abilities as any, foodSource: null, passives: [], listeners: [], statuses: [], casting: null, damageLog: [], healLog: [],
      spellCharges: {}, statsTotals: { damageDealt: 0, damageTaken: 0, healingDone: 0, overheal: 0, shieldAbsorbed: 0, kills: 0, ccAppliedSeconds: 0, bySpell: {} },
    };
  }

  private applyFood(unit: UnitState): void {
    const food = items.foods[unit.build.food];
    if (!food || !unit.foodSource) return;
    const sp = spells[food.consumespell];
    if (!sp) return;
    const ctx: ExecCtx = {
      caster: unit, source: unit.foodSource, rootSpellId: sp.uniquename, rootName: sp.name.es,
      targetUnit: unit, targetPos: unit.pos, dir: unit.facing, depth: 0,
    };
    this.executeNodeEffects(sp, ctx, 0, { skipDelivery: true });
  }

  private runTimers(): void {
    let fired = true;
    while (fired) {
      fired = false;
      const due: TimerEvt[] = [];
      const rest: TimerEvt[] = [];
      for (const t of this.timers) (t.at <= this.time + 1e-9 ? due : rest).push(t);
      if (!due.length) break;
      due.sort((a, b) => a.at - b.at || a.seq - b.seq);
      this.timers.length = 0;
      this.timers.push(...rest);
      fired = true;
      for (const t of due) {
        if (this.result) return;
        try { t.fn(); } catch (err) { console.error('timer error', err); }
      }
    }
  }

  private updateStatuses(unit: UnitState, dt: number): void {
    const attackerFor = (id: string) => this.unitById.get(id) ?? null;
    for (const st of unit.statuses) {
      st.remaining -= dt;
      if (st.kind === 'dot' && st.dot && unit.alive) {
        while (st.dot.remainingTicks > 0 && this.time + 1e-6 >= st.dot.nextTick) {
          const attacker = attackerFor(st.dot.sourceUnitId);
          this.dealDamage(attacker, unit, st.dot.amount, st.dot.dtype, { spellId: st.dot.sourceSpellId, spellName: st.dot.sourceSpellName, isDot: true, ignoreBonus: (st.dot as any).ignoreBonus === true });
          st.dot.remainingTicks -= 1;
          st.dot.nextTick += st.dot.interval;
          if (!unit.alive) break;
        }
      } else if (st.kind === 'hot' && st.hot && unit.alive) {
        while (st.hot.remainingTicks > 0 && this.time + 1e-6 >= st.hot.nextTick) {
          const healer = attackerFor(st.hot.sourceUnitId);
          if (healer) this.healUnit(healer, unit, st.hot.amount, { spellId: st.hot.sourceSpellId, spellName: st.hot.sourceSpellName || st.spellName, isAbility: true });
          st.hot.remainingTicks -= 1;
          st.hot.nextTick += st.hot.interval;
          if (!unit.alive) break;
        }
      }
    }
    const expired: ActiveStatus[] = [];
    const keepStatus = (s: ActiveStatus) => {
      if (s.kind === 'dot') return (s.dot?.remainingTicks ?? 0) > 0 && s.remaining > -0.1;
      if (s.kind === 'hot') return (s.hot?.remainingTicks ?? 0) > 0 && s.remaining > -0.1;
      return s.remaining > 0;
    };
    for (const s of unit.statuses) if (!keepStatus(s)) expired.push(s);
    unit.statuses = unit.statuses.filter(keepStatus);
    if (unit.listeners.length) {
      const dead: EventListenerState[] = [];
      for (const l of unit.listeners) { l.remaining -= dt; if (l.remaining <= 0 || l.count <= 0) dead.push(l); }
      if (dead.length) unit.listeners = unit.listeners.filter((l) => l.remaining > 0 && l.count > 0);
    }
    for (const s of expired) this.notifySpellRemoved(unit, s.spellId, false);
    unit.hp = Math.min(unit.hp, this.effectiveMaxHealth(unit));
  }

  private fireChannelTick(unit: UnitState, casting: NonNullable<UnitState['casting']>, tickNo?: number): void {
    const ch = casting.channel;
    const node = casting.channelingSpellNode;
    if (!ch || !node) return;
    const tick = tickNo ?? ch.tickIndex + 1;
    const ctx: ExecCtx = {
      caster: unit, source: casting.source, rootSpellId: ch.spellId, rootName: spells[ch.spellId]?.name.es ?? ch.spellId,
      targetUnit: this.get(ch.targetUnitId), targetPos: ch.targetPos ?? unit.pos, dir: ch.dir ?? unit.facing, depth: 0, abilityKey: casting.abilityKey,
    };
    const area = this.channelArea(node, ctx);
    ctx.areaTargets = area.targets;
    ctx.targetPos = area.center;
    const radius = indicationRadius(node) || primaryDeliveryRadius(spells[ch.spellId]) || 3;
    this.oval('circle', area.center, 0.3, { radius, color: '#7fd8ff' });
    const prevTick = this.channelTick;
    this.channelTick = tick;
    try {
      this.executeNodeEffects(node, ctx, 0, { skipDelivery: true });
    } finally {
      this.channelTick = prevTick;
    }
  }

  private updateCasting(unit: UnitState, dt: number): boolean {
    const casting = unit.casting;
    if (!casting) return false;
    // Si la unidad se desplaza (empuje, tirón, arrastre, teletransporte…) durante un
    // casteo o una canalización sin movimiento permitido, la habilidad se interrumpe igual que al moverse.
    if (!(casting.channel && casting.allowMovement) && casting.startPos && dist(unit.pos, casting.startPos) > 0.08) {
      this.interruptCasting(unit, 'movimiento', 'interrupt');
      return false;
    }
    if (this.isStunned(unit) && !casting.castWhileStunned) {
      this.interruptCasting(unit, 'aturdimiento', 'interrupt');
      return false;
    }
    if (this.isSilenced(unit) && !casting.castWhileSilenced) {
      this.interruptCasting(unit, 'silencio', 'interrupt');
      return false;
    }
    if (casting.channel) {
      const ch = casting.channel;
      casting.remaining = Math.max(0, casting.remaining - dt);
      const startedAt = ch.startedAt ?? (this.time - (casting.total - casting.remaining));
      // Pulsos programados en instantes absolutos: initial + (n − 1) × interval,
      // evitando la deriva que produce acumular intervalos sobre el reloj de ticks.
      while (ch.remainingTicks > 0 && unit.casting === casting && this.time + 1e-6 >= startedAt + ch.initial + ch.tickIndex * ch.interval) {
        const tickNo = ch.tickIndex + 1;
        this.scheduleChannelTick(unit, casting, tickNo);
        ch.remainingTicks -= 1;
        ch.tickIndex += 1;
        if (!unit.alive) return false;
      }
      ch.timer = Math.max(0, startedAt + ch.initial + ch.tickIndex * ch.interval - this.time);
      if (unit.casting === casting && (ch.remainingTicks <= 0 || casting.remaining <= 1e-6)) {
        unit.casting = null;
        this.finishChannel(unit, casting, 'complete');
      }
      return unit.casting === casting;
    }
    casting.remaining -= dt;
    if (casting.remaining <= 1e-6) {
      const c = casting;
      unit.casting = null;
      const sp = spells[c.spellId];
      const target = this.get(c.targetUnitId);
      if (sp) this.beginSpell(unit, c.abilityKey, c.source, sp, target, c.targetPos ?? unit.pos, c.dir ?? unit.facing);
    }
    return true;
  }

  /** Avanza los seguimientos `castspellafterdistancemoved`: rastros de Combustión/Paseo congelado/Suelo putrefacto
   *  y el disparo de Imagen posterior al alejarse demasiado. */
  private updateMovingSpells(dt: number): void {
    for (const owner of this.units) {
      const list = owner.movingSpells;
      if (!list || !list.length) continue;
      if (!owner.alive) { owner.movingSpells = []; continue; }
      const keep: MovingSpellState[] = [];
      for (const tr of list) {
        tr.remaining -= dt;
        if (tr.remaining <= 0) continue;
        const caster = this.get(tr.casterId);
        if (!caster || !caster.alive) continue;
        const stepDist = dist(owner.pos, tr.lastPos);
        tr.lastPos = { x: owner.pos.x, y: owner.pos.y };
        tr.moved += stepDist;
        tr.sinceLast += dt;
        const byDistance = tr.threshold > 0 && tr.moved >= tr.threshold - 1e-6;
        const byFallback = tr.fallback > 0 && tr.sinceLast >= tr.fallback - 1e-6;
        if (byDistance || byFallback) {
          tr.moved = 0;
          tr.sinceLast = 0;
          const child = spells[tr.spellId];
          if (child && owner.alive && caster.alive) {
            const dir = len(owner.facing) > 0.01 ? owner.facing : caster.facing;
            this.beginSpell(caster, undefined, tr.source, child, owner, { ...owner.pos }, dir, { triggerPassives: false });
          }
        }
        if (tr.remaining > 0) keep.push(tr);
      }
      owner.movingSpells = keep;
    }
  }

  // ── Análisis: línea de tiempo, eventos y mapa de calor ──────────────────
  private recordTimelineEvent(ev: Omit<TimelineEvent, 'id' | 't' | 'tick'>): void {
    if (ev.kind === 'cast' && this.timelineEvents.length >= 3500) return;
    if (this.timelineEvents.length >= 6000) return;
    this.timelineEvents.push({
      id: this.timelineEventSeq++, t: Math.round(this.time * 1000) / 1000, tick: this.tick, ...ev,
    });
  }

  private teamTimelineSample(team: TeamId): TimelineTeamSample {
    let hp = 0, maxHp = 0, alive = 0, damage = 0, healing = 0, damageTaken = 0, overheal = 0, shieldAbsorbed = 0;
    for (const u of this.units) {
      if (u.team !== team) continue;
      maxHp += this.effectiveMaxHealth(u);
      if (u.alive) { hp += u.hp; alive += 1; }
      damage += u.statsTotals.damageDealt;
      healing += u.statsTotals.healingDone;
      damageTaken += u.statsTotals.damageTaken;
      overheal += u.statsTotals.overheal;
      shieldAbsorbed += u.statsTotals.shieldAbsorbed;
    }
    const objective = this.objective === 'points' ? this.points[team] : this.objective === 'relic' ? (this.relic?.captures[team] ?? 0) : 0;
    return {
      hp: Math.round(hp), maxHp: Math.round(maxHp), alive, damage: Math.round(damage), healing: Math.round(healing),
      damageTaken: Math.round(damageTaken), overheal: Math.round(overheal), shieldAbsorbed: Math.round(shieldAbsorbed),
      objective: Math.round(objective * 10) / 10,
    };
  }

  private buildTimelineSample(): TimelineSample {
    const teams: [TimelineTeamSample, TimelineTeamSample] = [this.teamTimelineSample(0), this.teamTimelineSample(1)];
    const units: TimelineSample['units'] = {};
    for (const u of this.units) {
      units[u.id] = { x: Math.round(u.pos.x * 100) / 100, y: Math.round(u.pos.y * 100) / 100, hp: Math.round(u.hp), alive: u.alive };
    }
    const sample: TimelineSample = { t: Math.round(this.time * 1000) / 1000, tick: this.tick, teams, units };
    if (this.objective === 'points') {
      sample.objective = {
        points: [Math.round(this.points[0] * 10) / 10, Math.round(this.points[1] * 10) / 10],
        zones: this.objectiveZones.map((z) => ({ owner: z.owner, progress: Math.round(z.progress * 100) / 100 })),
      };
    } else if (this.objective === 'relic' && this.relic) {
      sample.objective = {
        relic: {
          x: Math.round(this.relic.pos.x * 100) / 100, y: Math.round(this.relic.pos.y * 100) / 100,
          state: this.relic.state, carrierId: this.relic.carrierId,
        },
      };
    }
    return sample;
  }

  private recordTimelineSample(): void {
    const sample = this.buildTimelineSample();
    const last = this.timelineSamples[this.timelineSamples.length - 1];
    if (last && Math.abs(last.t - sample.t) < 1e-6) this.timelineSamples[this.timelineSamples.length - 1] = sample;
    else this.timelineSamples.push(sample);
  }

  private recordTimelineIfDue(): void {
    while (this.time + 1e-9 >= this.nextTimelineAt) {
      this.recordTimelineSample();
      this.nextTimelineAt += TIMELINE_STEP;
    }
  }

  /** Datos agregados del mapa de calor posicional: daño recibido, bajas y recorridos. */
  heatmapData(): HeatmapData {
    const cells: HeatmapData['cells'] = [];
    let maxDamage = 0;
    for (let y = 0; y < this.heatRows; y++) {
      for (let x = 0; x < this.heatCols; x++) {
        const value = this.damageHeat[y * this.heatCols + x];
        if (value <= 0) continue;
        maxDamage = Math.max(maxDamage, value);
        cells.push({ x: x + 0.5, y: y + 0.5, value, damage: Math.round(value) });
      }
    }
    const trails: Record<string, Vec2[]> = {};
    for (const s of this.timelineSamples) {
      for (const [id, u] of Object.entries(s.units)) {
        (trails[id] ??= []).push({ x: u.x, y: u.y });
      }
    }
    return {
      cellSize: 1, cols: this.heatCols, rows: this.heatRows, maxDamage, cells,
      deaths: this.heatDeaths.map((d) => ({ ...d })), trails,
    };
  }

  // ── Objetivo: puntos y reliquia ─────────────────────────────────────────
  private teamBase(team: TeamId): Vec2 {
    return { x: team === 0 ? 4.2 : this.map.width - 4.2, y: this.map.height / 2 };
  }

  private dropRelic(pos: Vec2): void {
    const r = this.relic;
    if (!r) return;
    r.carrierId = null;
    r.state = 'dropped';
    r.pos = this.clampToMap({ x: pos.x, y: pos.y });
    r.canPickupAt = this.time + 1.0;
    r.respawnAt = 0;
    const text = 'La reliquia cayó al suelo.';
    this.log(text, undefined, 'system');
    this.recordTimelineEvent({ kind: 'objective', text: text + ' Queda libre para quien la recoja.', pos: { ...r.pos } });
  }

  private updateObjective(dt: number): void {
    if (this.result || this.objective === 'elimination') return;
    if (this.objective === 'points') {
      for (const zone of this.objectiveZones) {
        let c0 = 0; let c1 = 0;
        for (const u of this.units) {
          if (!u.alive) continue;
          if (dist(u.pos, zone.pos) <= zone.radius) { if (u.team === 0) c0++; else c1++; }
        }
        zone.present = [c0, c1];
        zone.contested = c0 > 0 && c1 > 0;
        if (zone.contested) {
          zone.progress = Math.max(0, zone.progress - dt * 0.5);
          if (zone.progress <= 0) zone.progressTeam = null;
          continue;
        }
        const presentTeam: TeamId | null = c0 > 0 ? 0 : c1 > 0 ? 1 : null;
        if (presentTeam === null) {
          zone.progress = Math.max(0, zone.progress - dt * 0.5);
          if (zone.progress <= 0) zone.progressTeam = null;
          continue;
        }
        if (zone.owner === presentTeam) {
          zone.progress = 0; zone.progressTeam = null;
          continue;
        }
        if (zone.progressTeam !== presentTeam) { zone.progressTeam = presentTeam; zone.progress = 0; }
        zone.progress = Math.min(1, zone.progress + dt / POINT_CAPTURE_SECONDS);
        if (zone.progress >= 1 - 1e-9) {
          zone.owner = presentTeam;
          zone.progress = 0;
          zone.progressTeam = null;
          const text = (presentTeam === 0 ? 'Azul' : 'Rojo') + ' capturó ' + zone.name + '.';
          this.log(text, presentTeam, 'system');
          this.recordTimelineEvent({ kind: 'objective', team: presentTeam, text, pos: { ...zone.pos } });
          this.oval('ring', zone.pos, 0.8, { radius: zone.radius, color: this.teamColor(presentTeam) });
          this.oval('burst', zone.pos, 0.6, { radius: zone.radius * 0.5, color: this.teamColor(presentTeam) });
          this.floatingText(zone.pos, '¡Capturado!', this.teamColor(presentTeam));
          this.emitSfx('telegraph', { team: presentTeam, power: 0.55 });
        }
      }
      const gain: [number, number] = [0, 0];
      for (const zone of this.objectiveZones) {
        if (zone.owner !== null && !zone.contested) gain[zone.owner] += dt * POINT_RATE_PER_SECOND;
      }
      this.points[0] += gain[0];
      this.points[1] += gain[1];
      const t = this.objectiveTarget;
      if (this.points[0] >= t - 1e-9 || this.points[1] >= t - 1e-9) {
        const a = this.points[0]; const b = this.points[1];
        const winner: TeamId | null = a === b ? null : a > b ? 0 : 1;
        this.finish(winner, 'points');
      }
      return;
    }
    // ── Reliquia ──
    const r = this.relic;
    if (!r) return;
    if (r.state === 'respawning') {
      if (this.time + 1e-9 >= r.respawnAt) {
        r.state = 'ready';
        r.pos = { ...r.home };
        r.canPickupAt = this.time;
        r.respawnAt = 0;
        const text = 'La reliquia reaparece en el centro del mapa.';
        this.log(text, undefined, 'system');
        this.recordTimelineEvent({ kind: 'objective', text, pos: { ...r.pos } });
        this.oval('ring', r.pos, 0.6, { radius: 1.4, color: '#ffd166' });
      }
      return;
    }
    if (r.state === 'carried') {
      const carrier = this.get(r.carrierId);
      if (!carrier || !carrier.alive) { this.dropRelic(r.pos); return; }
      r.pos = { ...carrier.pos };
      const base = this.teamBase(carrier.team);
      if (dist(carrier.pos, base) <= RELIC_BASE_RADIUS) {
        r.captures[carrier.team] += 1;
        const capture = r.captures[carrier.team];
        const text = carrier.displayName + ' entregó la reliquia en la base (' + r.captures[0] + '–' + r.captures[1] + ').';
        this.log(text, carrier.team, 'system');
        this.recordTimelineEvent({ kind: 'objective', team: carrier.team, unitId: carrier.id, text, pos: { ...base } });
        this.oval('ring', base, 0.9, { radius: RELIC_BASE_RADIUS, color: this.teamColor(carrier.team) });
        this.oval('burst', base, 0.7, { radius: 1.5, color: this.teamColor(carrier.team) });
        this.floatingText(base, '¡Reliquia entregada!', '#ffd166');
        this.emitSfx('telegraph', { team: carrier.team, power: 0.95 });
        if (capture >= r.target) {
          this.finish(carrier.team, 'relic');
          return;
        }
        r.carrierId = null;
        r.state = 'respawning';
        r.pos = { ...r.home };
        r.respawnAt = this.time + RELIC_RESPAWN_SECONDS;
        r.canPickupAt = r.respawnAt;
      }
      return;
    }
    if (this.time + 1e-9 < r.canPickupAt) return;
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const u of this.units) {
      if (!u.alive) continue;
      const d = dist(u.pos, r.pos);
      if (d > RELIC_PICKUP_RADIUS) continue;
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && best && u.id < best.id)) { best = u; bestD = d; }
    }
    if (best) {
      r.carrierId = best.id;
      r.state = 'carried';
      r.pos = { ...best.pos };
      const text = best.displayName + ' tomó la reliquia.';
      this.log(text, best.team, 'system');
      this.recordTimelineEvent({ kind: 'objective', team: best.team, unitId: best.id, text, pos: { ...r.pos } });
      this.oval('ring', r.pos, 0.6, { radius: 1.2, color: '#ffd166' });
      this.floatingText(best.pos, '¡Reliquia!', '#ffd166');
      this.emitSfx('telegraph', { team: best.team, power: 0.7 });
    }
  }

  /** Puntuación actual de objetivo (puntos o reliquias), o undefined en eliminación. */
  objectiveScore(): [number, number] | undefined {
    if (this.objective === 'points') return [Math.round(this.points[0]), Math.round(this.points[1])];
    if (this.objective === 'relic') return this.relic ? [this.relic.captures[0], this.relic.captures[1]] : [0, 0];
    return undefined;
  }

  objectiveLabel(): string {
    if (this.objective === 'points') return 'Captura de puntos';
    if (this.objective === 'relic') return 'Reliquia';
    return 'Eliminación';
  }

  /** Comprueba umbrales de vida de los jefes y aplica sus cambios de fase. */
  private checkBossPhases(): void {
    for (const unit of this.units) {
      if (!unit.isBoss || !unit.alive || !unit.bossId) continue;
      const frac = unit.hp / Math.max(1, this.effectiveMaxHealth(unit));
      let phase = unit.bossPhase ?? 1;
      const steps = bossPhaseSteps(unit.bossId);
      while (phase < 3) {
        const next = steps.find((s) => s.phase === phase + 1);
        if (!next || frac > next.threshold + 1e-9) break;
        phase = next.phase;
        unit.bossPhase = phase;
        unit.bossPhaseName = next.name;
        unit.stats.attackDamage *= next.damageMult;
        unit.stats.abilityPowerWeapon *= next.damageMult;
        unit.stats.cooldownReduction = Math.min(0.8, unit.stats.cooldownReduction + next.cooldownRateAdd);
        unit.stats.moveSpeed *= next.speedMult;
        const boostedSources = new Set<SpellSource>();
        for (const ab of Object.values(unit.abilities)) {
          if (!ab) continue;
          ab.cooldown.remaining *= 0.4;
          // Las habilidades del jefe comparten un mismo SpellSource: se refuerza una sola vez.
          if (!boostedSources.has(ab.source)) { boostedSources.add(ab.source); ab.source.abilityPower *= next.damageMult; }
        }
        const shieldAmt = Math.max(1, Math.round(this.effectiveMaxHealth(unit) * next.shieldFraction));
        unit.statuses.push({
          uid: this.nextStatus++, kind: 'shield', spellId: 'BOSS_PHASE_' + phase,
          spellName: 'Fase ' + phase + ' · ' + next.name, category: 'buff', sourceUnitId: unit.id, sourceTeam: unit.team,
          sourceItemId: 'BOSS', appliedAt: this.time, duration: 12, remaining: 12,
          shield: { initial: shieldAmt, remaining: shieldAmt },
        });
        this.oval('ring', unit.pos, 0.9, { radius: Math.max(1.4, unit.radius * 2), color: '#ff9a6a' });
        this.oval('burst', unit.pos, 0.7, { radius: Math.max(1, unit.radius), color: '#ffd08a' });
        this.floatingText(unit.pos, 'Fase ' + phase + ' · ' + next.name, '#ffbd7a');
        this.emitSfx('telegraph', { team: unit.team, power: 1 });
        const text = unit.displayName + ' entra en la fase ' + phase + ' · ' + next.name + '.';
        this.log(text, unit.team, 'cast');
        this.recordTimelineEvent({ kind: 'bossPhase', team: unit.team, unitId: unit.id, text: 'Fase ' + phase + ' · ' + next.name, pos: { ...unit.pos } });
      }
    }
  }

  step(dt = TICK): void {
    if (this.result) return;
    this.time += dt;
    this.tick += 1;
    this.version += 1;
    this.runTimers();
    this.updateTelegraphs();
    for (const unit of this.units) {
      if (!unit.alive) continue;
      for (const key of Object.keys(unit.abilities) as AbilityKey[]) {
        const ab = unit.abilities[key];
        if (!ab) continue;
        if (ab.cooldown.remaining > 0) ab.cooldown.remaining = Math.max(0, ab.cooldown.remaining - dt);
        if (ab.combo) {
          const cb = ab.combo;
          if (cb.autoAt !== undefined && this.time >= cb.autoAt - 1e-6) {
            // Auto-lanzamiento del siguiente paso del combo (p. ej. Hawk Shot / Dive Punch).
            if (!unit.casting) {
              const before = ab.combo;
              const ok = this.castAbility(unit, key);
              if (ok) continue;
              if (ab.combo === before) {
                if (this.time > cb.expiresAt + 0.05) this.expireCombo(ab, unit);
                else cb.autoAt = this.time + 0.12;
              }
            }
          } else if (this.time > cb.expiresAt + 1e-6) {
            this.expireCombo(ab, unit);
          }
        }
      }
      if (unit.form) {
        for (const ab of Object.values(unit.form.saved.abilities)) {
          if (ab?.cooldown.remaining > 0) ab.cooldown.remaining = Math.max(0, ab.cooldown.remaining - dt);
          if (ab?.combo && this.time > ab.combo.expiresAt + 1e-6) this.expireCombo(ab, null);
        }
        if (this.time >= unit.form.until - 1e-6) this.revertTransformation(unit);
      }
      if (unit.autoAttackCooldown > 0) unit.autoAttackCooldown = Math.max(0, unit.autoAttackCooldown - dt);
      unit.energy = Math.min(unit.stats.maxEnergy, unit.energy + this.getEnergyRegen(unit) * dt);
      if (!this.hasStatus(unit, (s) => s.kind === 'dot')) unit.hp = Math.min(this.effectiveMaxHealth(unit), unit.hp + unit.stats.healthRegen * dt);
      this.updateStatuses(unit, dt);
      if (!unit.alive) continue;
      const busy = this.updateCasting(unit, dt);
      if (!busy || !!(unit.casting && unit.casting.channel && unit.casting.allowMovement)) this.updateOrders(unit, dt);
    }
    this.updateMovingSpells(dt);
    this.updateSquadTactics();
    if (this.links.length) {
      this.links = this.links.filter((l) => this.time <= l.expiresAt && this.get(l.aId)?.alive && this.get(l.bId)?.alive);
    }
    this.separateUnits();
    this.checkBossPhases();
    if (!this.result) this.updateObjective(dt);
    this.updateVisuals(dt);
    this.recordTimelineIfDue();
    this.checkTimeout();
  }

  private collidesObstacle(p: Vec2, radius: number, ignore?: MapObstacle): boolean {
    for (const o of this.map.obstacles) {
      if (o === ignore) continue;
      if (dist(p, o) < o.r + radius - 0.02) return true;
    }
    return false;
  }

  private steerMove(unit: UnitState, dx: number, dy: number): void {
    const step = Math.hypot(dx, dy);
    if (step <= 1e-6) return;
    const base = Math.atan2(dy, dx);
    const offsets = [0, 0.55, -0.55, 1.05, -1.05, 1.6, -1.6, 2.2, -2.2, Math.PI];
    for (const off of offsets) {
      const a = base + off;
      const cand = this.clampToMap({ x: unit.pos.x + Math.cos(a) * step, y: unit.pos.y + Math.sin(a) * step });
      if (!this.collidesObstacle(cand, unit.radius)) { unit.pos = cand; return; }
    }
  }

  private moveToward(unit: UnitState, dest: Vec2, stopAt = 0.05): boolean {
    const d = dist(unit.pos, dest);
    if (d <= stopAt) return true;
    const speed = this.getMoveSpeed(unit);
    const clearance = Math.max(0.05, unit.radius - 0.03);
    const direct = segmentClear(unit.pos, dest, this.map.obstacles, clearance);
    let path = unit.navPath ?? null;
    const targetChanged = !unit.navTarget || dist(unit.navTarget, dest) > 0.35;
    if (direct) {
      if (unit.navPath || unit.navTarget) { unit.navPath = null; unit.navTarget = null; unit.navIndex = 0; }
      path = null;
    } else if (!path || targetChanged) {
      path = findPath(this.map, unit.pos, dest, unit.radius);
      unit.navPath = path;
      unit.navTarget = { x: dest.x, y: dest.y };
      unit.navIndex = 0;
    }
    let aim = dest;
    if (path && path.length) {
      let idx = unit.navIndex ?? 0;
      while (idx < path.length - 1 && dist(unit.pos, path[idx]) <= 0.25) idx++;
      unit.navIndex = idx;
      const wp = path[idx];
      if (wp && dist(unit.pos, wp) > 0.05 && (idx < path.length - 1 || d > stopAt)) aim = wp;
    }
    const dd = dist(unit.pos, aim);
    if (dd <= 1e-6) return dist(unit.pos, dest) <= stopAt;
    const isFinal = aim.x === dest.x && aim.y === dest.y;
    const step = isFinal ? Math.min(Math.max(0, d - stopAt), speed * TICK) : Math.min(dd, speed * TICK);
    if (step > 1e-6) {
      const dir = norm(sub(aim, unit.pos));
      unit.facing = dir;
      this.steerMove(unit, dir.x * step, dir.y * step);
    }
    return dist(unit.pos, dest) <= stopAt + 1e-4;
  }

  private priorityTarget(unit: UnitState, maxDist: number, anchor?: Vec2): UnitState | null {
    const ref = anchor ?? unit.pos;
    const pool = this.units.filter((e) => e.alive && e.team !== unit.team && dist(e.pos, ref) <= maxDist);
    return pickPriorityTarget(unit, pool, (u) => this.effectiveMaxHealth(u), ref);
  }

  private hasActiveOrder(unit: UnitState): boolean {
    return unit.order === 'attack' || unit.order === 'attackMove' || unit.order === 'move' || !!unit.casting || !!unit.queuedCastPending;
  }

  private updateOrders(unit: UnitState, dt: number): void {
    // Canalización con movimiento permitido (showmustgoon, Torbellino, Rayo sagrado…):
    // solo se permite desplazarse; no ataca ni lanza otras habilidades hasta terminarla.
    if (unit.casting) {
      if (unit.casting.allowMovement && unit.casting.channel && (unit.order === 'move' || unit.order === 'attackMove') && unit.moveTarget) {
        if (this.isStunned(unit) || !this.canMoveNow(unit)) return;
        const dest = unit.moveTarget;
        if (this.moveToward(unit, dest, 0.12)) {
          unit.moveTarget = null;
          unit.order = 'idle';
          unit.navPath = null;
          unit.navTarget = null;
          unit.navIndex = 0;
        }
      }
      return;
    }
    // Si terminó (o se interrumpió) un lanzamiento encolado, continúa con la cola.
    if (unit.queuedCastPending && !unit.casting) {
      unit.queuedCastPending = false;
      this.advanceOrderQueue(unit);
      if (unit.casting || unit.queuedCastPending) return;
    }
    if (this.isStunned(unit)) return;
    const range = this.getAttackRange(unit);
    let target: UnitState | undefined;
    if (unit.order === 'attack') {
      target = this.get(unit.attackTargetId);
      if (!target || !target.alive) {
        unit.attackTargetId = null;
        unit.order = 'idle';
        target = undefined;
        this.advanceOrderQueue(unit);
        if (this.hasActiveOrder(unit)) return;
      }
    } else if (unit.order === 'attackMove' || unit.order === 'hold' || unit.order === 'idle') {
      target = this.get(unit.attackTargetId);
      if (!target || !target.alive) {
        let acquire = range + 1.0;
        if (unit.order === 'attackMove') acquire = range + 6.5;
        else if (unit.order === 'idle') {
          if (unit.stance === 'aggressive') acquire = range + 6.5;
          else if (unit.stance === 'hold') acquire = range + 0.15;
        }
        target = this.priorityTarget(unit, acquire, unit.pos) ?? undefined;
        unit.attackTargetId = target?.id ?? null;
      }
    }
    if (target) {
      const d = dist(unit.pos, target.pos);
      const reach = range + target.radius + unit.radius * 0.5;
      const canChase = unit.order === 'attack' || unit.order === 'attackMove' || (unit.order === 'idle' && unit.stance === 'aggressive');
      if (!canChase && unit.order !== 'attack' && d > reach + 1.2) {
        // Objetivo automático fuera de alcance: se olvida para poder elegir otro.
        unit.attackTargetId = null;
        target = undefined;
      } else {
        unit.facing = norm(sub(target.pos, unit.pos));
        if (d <= reach) {
          if (unit.autoAttackCooldown <= 0 && !this.cannotAttack(unit)) this.performAutoAttack(unit, target);
          return;
        }
        if (canChase && this.canMoveNow(unit)) this.moveToward(unit, target.pos, Math.max(0, reach * 0.9));
        return;
      }
    }

    if ((unit.order === 'move' || unit.order === 'attackMove') && unit.moveTarget) {
      if (!this.canMoveNow(unit)) return;
      if (this.moveToward(unit, unit.moveTarget, 0.12)) {
        unit.moveTarget = null;
        unit.order = 'idle';
        unit.navPath = null;
        unit.navTarget = null;
        unit.navIndex = 0;
        this.advanceOrderQueue(unit);
      }
    }
  }

  /** Elige un tipo visual de proyectil según el nombre/escuela del hechizo (no afecta a la simulación). */
  private projectileKindFor(sp: RawSpell, caster: UnitState): ProjectileVisual['kind'] {
    const txt = [sp.name?.en ?? '', sp.uniquename ?? '', items.weapons[caster.build.weapon]?.names?.en ?? ''].join(' ').toLowerCase();
    if (/fire|flame|ignite|inferno|magma|burn|meteor/.test(txt)) return 'fire';
    if (/frost|ice|frozen|snow|blizzard|cold|glacial/.test(txt)) return 'frost';
    if (/holy|divine|smite|sacred|judic|celestial|radiance|resurrect/.test(txt)) return 'holy';
    if (/nature|thorn|root|leaf|entangl|rejuven|wild|spirit/.test(txt)) return 'nature';
    if (/arcane|void|orb|time|mimic|spatial|enigma/.test(txt)) return 'arcane';
    if (/curse|death|demon|shadow|hellfire|soul|morg/.test(txt)) return 'magic';
    if (caster.stats.attackType === 'magic') return 'magic';
    const branch = items.weapons[caster.build.weapon]?.branch ?? '';
    if (branch === 'bow' || branch === 'crossbow') return 'arrow';
    return 'physical';
  }

  private performAutoAttack(unit: UnitState, target: UnitState): void {
    const dtype = unit.stats.attackType === 'magic' ? 'magic' : 'physical';
    const amount = unit.stats.attackDamage;
    unit.autoAttackCooldown = 1 / this.getAttackSpeed(unit);
    const from = { ...unit.pos };
    // Atacar rompe la invisibilidad si el efecto lo indica (attackingbreakseffect).
    this.breakStatusesOnAction(unit, 'breakOnAttack');
    const dealt = this.dealDamage(unit, target, amount, dtype, { isAuto: true, spellId: 'AUTO', spellName: 'ataque básico' });
    if (dealt > 0 && unit.alive) {
      // Pasivas de robo de vida en autoataque (Drenar sangre de armas): curan un % del daño hecho.
      for (const passive of unit.passives) {
        const pspell = spells[passive.spellId];
        const nodes = arr(pspell?.healonhitpassive);
        for (const h of nodes) {
          if (!h || typeof h !== 'object') continue;
          const dtypeFilter = String(h.damagetype ?? 'autoattack');
          if (dtypeFilter !== 'autoattack' && dtypeFilter !== 'any') continue;
          const chance = num(h.chance, 1);
          if (chance < 1 && !this.rng.chance(chance)) continue;
          const percent = Math.max(0, num(h.percentage, 0));
          if (percent <= 0) continue;
          this.healUnit(unit, unit, dealt * percent, { spellName: pspell?.name.es ?? 'Drenar sangre', isAbility: false, skipModifiers: h.usehealingmodifiers === 'false' || h.usehealingmodifiers === false });
        }
      }
    }
    if (target.alive) {
      if (unit.stats.attackType === 'melee') {
        this.oval('line', from, 0.14, { length: dist(from, target.pos), angle: Math.atan2(target.pos.y - from.y, target.pos.x - from.x), width: 0.22, color: this.teamColor(unit.team) });
      } else {
        this.projectiles.push({
          id: this.nextVisual++, from, to: { ...target.pos }, t: 0, speed: 1 / 0.16, kind: dtype === 'magic' ? 'magic' : 'arrow', sourceTeam: unit.team, targetUnitId: target.id, color: this.teamColor(unit.team) });
      }
    }
    this.triggerEventPassives(unit, 'AutoAttack', target);
    this.triggerEventListeners(unit, 'AutoAttack', { targetUnit: target });
  }

  addCharge(unit: UnitState, spellId: string, n: number, max: number): void {
    const cur = this.chargeState(unit, spellId);
    cur.charges = Math.min(max, cur.charges + n);
    cur.max = max;
    cur.updatedAt = this.time;
    unit.spellCharges[spellId] = cur;
  }

  triggerEventPassives(owner: UnitState, eventName: string, target?: UnitState, meta?: { abilityKey?: AbilityKey; spell?: RawSpell }): void {
    if (!owner.alive || this.passiveDepth >= 3) return;
    const slotFor = (key: AbilityKey | undefined): string => {
      if (key === 'q') return 'mainhand1';
      if (key === 'w') return 'mainhand2';
      if (key === 'e') return 'offhandormainhand3';
      return key ?? '';
    };
    this.passiveDepth += 1;
    try {
      for (const passive of owner.passives) {
        const pspell = spells[passive.spellId];
        if (!pspell) continue;
        for (const ev of arr(pspell.applyeffectoneventpassive)) {
          if (!ev || typeof ev !== 'object') continue;
          if (String(ev.event ?? '') !== eventName) continue;
          if (ev.castfinishedslot && slotFor(meta?.abilityKey) !== String(ev.castfinishedslot)) continue;
          const chance = num(ev.chance, 1);
          const child = spells[ev.spell];
          if (!child) continue;
          const childTargetInitial = target && target.alive ? target : owner;
          const ctx: ExecCtx = {
            caster: owner, source: passive.source, rootSpellId: passive.spellId, rootName: pspell.name.es,
            targetUnit: childTargetInitial, targetPos: childTargetInitial.pos,
            dir: norm(sub(childTargetInitial.pos, owner.pos)), depth: 0, abilityKey: meta?.abilityKey,
          };
          if (!this.evalNodeConditions(ev, ctx, childTargetInitial)) continue;
          if (chance < 1 && !this.rng.chance(chance)) continue;
          const ate = String(ev.applyeffecttarget ?? ev.target ?? 'self');
          if (ate === 'self' && child.dummy && !child.applyspell && !child.directattributechange && !child.buffovertime && !child.attributechangeovertime && !arr(child.stun).length && !arr(child.knockback).length) {
            const max = Math.max(1, num(child.maxcharges, 20) || 20);
            const dur = Math.max(0.1, num(child.dummy?.time, 15) || 15);
            this.addStatus(owner, owner, passive.source, {
              kind: 'dummy', spellId: child.uniquename, spellName: child.name?.es ?? child.uniquename,
              category: String(child.category ?? 'instant'), duration: dur, maxStacks: max, stacks: num(ev.count, 1) || 1,
            });
            continue;
          }
          let childTarget: UnitState | undefined;
          let childPos: Vec2 | undefined;
          if (ate === 'self' || ate === 'originalcaster') childTarget = owner;
          else if (ate === 'enemy' || ate === 'target' || ate === 'eventtarget' || ate === 'groundatenemy') childTarget = target && target.alive ? target : undefined;
          else if (ate === 'SpellTarget') childTarget = target && target.alive ? target : owner;
          else childTarget = target && target.alive ? target : owner;
          if (!childTarget) continue;
          childPos = childTarget.pos;
          const childCtx: ExecCtx = {
            caster: owner, source: passive.source, rootSpellId: passive.spellId, rootName: pspell.name.es,
            targetUnit: childTarget, targetPos: { ...childPos }, dir: norm(sub(childTarget.pos, owner.pos)), depth: 0,
            abilityKey: meta?.abilityKey,
          };
          this.executeNodeEffects(child, childCtx, 0, { skipDelivery: false });
        }
      }
    } finally {
      this.passiveDepth -= 1;
    }
  }

  private separateUnits(): void {
    const alive = this.units.filter((u) => u.alive);
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i];
        const b = alive[j];
        let delta = sub(b.pos, a.pos);
        let d = len(delta);
        const min = a.radius + b.radius;
        if (d >= min) continue;
        if (d < 1e-4) {
          const ang = ((i * 131 + j * 17) % 360) * Math.PI / 180;
          delta = { x: Math.cos(ang), y: Math.sin(ang) };
          d = 1;
        }
        const aMoves = !a.casting || !!(a.casting.channel && a.casting.allowMovement);
        const bMoves = !b.casting || !!(b.casting.channel && b.casting.allowMovement);
        if (!aMoves && !bMoves) continue;
        const push = (min - d) * (aMoves && bMoves ? 0.5 : 1);
        const n = { x: delta.x / (Math.hypot(delta.x, delta.y) || 1), y: delta.y / (Math.hypot(delta.x, delta.y) || 1) };
        if (aMoves) a.pos = this.clampToMap({ x: a.pos.x - n.x * push, y: a.pos.y - n.y * push });
        if (bMoves) b.pos = this.clampToMap({ x: b.pos.x + n.x * push, y: b.pos.y + n.y * push });
      }
    }
    for (const u of alive) {
      if (u.casting && !(u.casting.channel && u.casting.allowMovement)) continue; // casteo/canalización estática: no se desplaza por separación
      let p = u.pos;
      for (const o of this.map.obstacles) {
        const d = dist(p, o);
        const min = o.r + u.radius;
        if (d < min) {
          const n = d > 1e-4 ? norm(sub(p, o)) : { x: 1, y: 0 };
          p = this.clampToMap({ x: o.x + n.x * min, y: o.y + n.y * min });
        }
      }
      u.pos = p;
    }
  }

  private updateVisuals(dt: number): void {
    for (const p of this.projectiles) {
      if (p.targetUnitId) {
        const t = this.get(p.targetUnitId);
        if (t) p.to = { ...t.pos };
      }
      p.t += dt * p.speed;
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (this.projectiles[i].t >= 1) this.projectiles.splice(i, 1);
    for (const e of this.effects) e.ttl -= dt;
    for (let i = this.effects.length - 1; i >= 0; i--) if (this.effects[i].ttl <= 0) this.effects.splice(i, 1);
  }

  aliveOn(team: TeamId): number {
    let n = 0;
    for (const u of this.units) if (u.alive && u.team === team) n++;
    return n;
  }

  private teamHealthFraction(team: TeamId): number {
    let s = 0;
    for (const u of this.units) if (u.alive && u.team === team) s += u.hp / this.effectiveMaxHealth(u);
    return s;
  }

  private finish(winner: TeamId | null, reason: MatchResult['reason']): void {
    if (this.result) return;
    const score: [number, number] = [this.aliveOn(0), this.aliveOn(1)];
    const objectiveScore = this.objective !== 'elimination' ? this.objectiveScore() : undefined;
    this.result = { winner, reason, score, duration: this.time, ...(objectiveScore ? { objectiveScore } : {}) };
    this.emitSfx('finish', { team: winner ?? undefined, power: reason === 'timeout' ? 0.6 : 1 });
    const scoreText = objectiveScore ? ' · objetivo ' + objectiveScore[0] + '-' + objectiveScore[1] : '';
    this.log(winner === null ? 'Empate.' : 'Victoria del equipo ' + (winner === 0 ? 'Azul' : 'Rojo') + ' (' + score[0] + '-' + score[1] + scoreText + ').', winner ?? undefined, 'system');
    this.recordTimelineSample();
  }

  private checkElimination(): void {
    if (this.result) return;
    const a = this.aliveOn(0);
    const b = this.aliveOn(1);
    if (a === 0 || b === 0) {
      const winner: TeamId | null = a === 0 && b === 0 ? null : (a === 0 ? 1 : 0);
      this.finish(winner, 'elimination');
    }
  }

  private checkTimeout(): void {
    if (this.result || this.time < this.maxDuration) return;
    const a = this.aliveOn(0);
    const b = this.aliveOn(1);
    let winner: TeamId | null = null;
    const obj = this.objective !== 'elimination' ? this.objectiveScore() : undefined;
    if (obj && obj[0] !== obj[1]) {
      // En modos de objetivo, al agotarse el tiempo gana quien más puntos/reliquias tenga.
      winner = obj[0] > obj[1] ? 0 : 1;
    } else if (a !== b) winner = a > b ? 0 : 1;
    else {
      const ha = this.teamHealthFraction(0);
      const hb = this.teamHealthFraction(1);
      winner = Math.abs(ha - hb) < 1e-6 ? null : (ha > hb ? 0 : 1);
    }
    this.finish(winner, 'timeout');
  }

  playerSummaries(): { team: TeamId; name: string; damage: number; healing: number; damageTaken: number; kills: number; alive: boolean; hp: number; maxHp: number }[] {
    return this.units.map((u) => ({
      team: u.team, name: u.displayName, damage: Math.round(u.statsTotals.damageDealt), healing: Math.round(u.statsTotals.healingDone),
      damageTaken: Math.round(u.statsTotals.damageTaken), kills: u.statsTotals.kills, alive: u.alive,
      hp: Math.round(u.hp), maxHp: Math.round(this.effectiveMaxHealth(u)),
    }));
  }

  /**
   * Resumen en vivo de la batalla por jugador: daño, curación, daño recibido,
   * DPS/HPS/DTPS (sobre el tiempo de combate transcurrido), bajas, CC aplicado
   * y desglose por habilidad (daño/curación, lanzamientos e impactos).
   */
  battleSummary(): BattleSummaryRow[] {
    const elapsed = Math.max(1, this.result?.duration ?? this.time);
    return this.units.map((u) => {
      const damage = Math.round(u.statsTotals.damageDealt);
      const healing = Math.round(u.statsTotals.healingDone);
      const damageTaken = Math.round(u.statsTotals.damageTaken);
      const abilities: AbilityStatTotals[] = Object.values(u.statsTotals.bySpell)
        .map((a) => ({
          spellId: a.spellId, name: a.name, damage: Math.round(a.damage), healing: Math.round(a.healing),
          overheal: Math.round(a.overheal), shieldAbsorbed: Math.round(a.shieldAbsorbed), casts: a.casts, hits: a.hits,
        }))
        .filter((a) => a.damage > 0 || a.healing > 0 || a.overheal > 0 || a.shieldAbsorbed > 0 || a.casts > 0)
        .sort((a, b) => (b.damage + b.healing + b.shieldAbsorbed) - (a.damage + a.healing + a.shieldAbsorbed) || b.casts - a.casts || a.name.localeCompare(b.name));
      return {
        unitId: u.id, team: u.team, name: u.displayName, weapon: u.build.weapon, isBoss: !!u.isBoss,
        alive: u.alive, hp: Math.round(u.hp), maxHp: Math.round(this.effectiveMaxHealth(u)),
        damage, healing, damageTaken, kills: u.statsTotals.kills,
        overheal: Math.round(u.statsTotals.overheal), shieldAbsorbed: Math.round(u.statsTotals.shieldAbsorbed),
        ccSeconds: Math.round(u.statsTotals.ccAppliedSeconds * 10) / 10,
        dps: damage / elapsed, hps: healing / elapsed, dtps: damageTaken / elapsed,
        abilities,
      };
    });
  }
}

export { TICK };
