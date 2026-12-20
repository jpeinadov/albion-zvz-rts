import {
  cloneBehaviorProfile, defaultSlotBehavior, effectiveBehavior, getBuiltinBehaviorProfile,
  roleOfUnit, sanitizeBehaviorProfile,
} from './behavior';
import { resolveAnchor, squadConfigFor } from './squad';
import { getSpell, rangeOf, targetKind } from './spellmath';
import type { AbilityKey, BehaviorMode, BehaviorProfile, Command, TeamId, UnitState, Vec2 } from './types';
import type { World } from './world';
import { dist, norm, num, sub } from './util';

export interface AutopilotOverrides {
  /** Modos efectivos por unidad (incluye cambios de comportamiento pendientes de aplicar). */
  modes?: Record<string, BehaviorMode>;
  /** Perfiles efectivos por unidad. */
  profiles?: Record<string, BehaviorProfile>;
  /** Unidades que no deben recibir órdenes automáticas en esta pasada. */
  exclude?: Set<string> | string[];
}

export interface AutopilotCommandOverrides {
  modes: Record<string, BehaviorMode>;
  profiles: Record<string, BehaviorProfile>;
  exclude: Set<string>;
}

export interface AutopilotOptions {
  plan?: boolean;
  sink?: (cmd: Command) => void;
  thinkInterval?: number;
  startDelay?: number;
}

interface ThinkContext {
  allies: UnitState[];
  enemies: UnitState[];
  allyCenter: Vec2;
  enemyCenter: Vec2;
  escortCenter: Vec2;
  /** Centro de cada escuadrón del equipo (clave: squadId). */
  squadCenters: Record<string, Vec2>;
  /** Centro de los sanadores de cada escuadrón. */
  squadEscortCenters: Record<string, Vec2>;
}

const PRIMARY_ACTION_TYPES = new Set<Command['type']>(['move', 'attack', 'attackMove', 'cast', 'stop', 'hold']);

function centroid(points: Vec2[]): Vec2 {
  if (!points.length) return { x: 19, y: 13 };
  let x = 0; let y = 0;
  for (const p of points) { x += p.x; y += p.y; }
  return { x: x / points.length, y: y / points.length };
}

function commandProfile(cmd: Command): BehaviorProfile | null {
  if (cmd.behaviorProfile) {
    return sanitizeBehaviorProfile(cmd.behaviorProfile, cmd.behaviorProfileId);
  }
  return getBuiltinBehaviorProfile(cmd.behaviorProfileId);
}

/**
 * Deriva los cambios de modo/perfil y exclusiones de una lista de órdenes
 * pendientes (por ejemplo, las que se enviarán en la siguiente trama online).
 * Un cambio a Manual o una orden manual excluye a la unidad del autopiloto;
 * un cambio a Auto o un perfil pendiente se aplican ya en esta pasada.
 */
export function autopilotOverridesFromCommands(commands: Command[]): AutopilotCommandOverrides {
  const modes: Record<string, BehaviorMode> = {};
  const profiles: Record<string, BehaviorProfile> = {};
  const exclude = new Set<string>();
  for (const c of commands) {
    if (!c) continue;
    if (c.type === 'behavior') {
      const profile = commandProfile(c);
      for (const id of c.unitIds) {
        if (c.behaviorMode === 'auto' || c.behaviorMode === 'manual') modes[id] = c.behaviorMode;
        if (profile) profiles[id] = cloneBehaviorProfile(profile);
      }
      continue;
    }
    if (PRIMARY_ACTION_TYPES.has(c.type)) {
      for (const id of c.unitIds) exclude.add(id);
    }
  }
  return { modes, profiles, exclude };
}

/**
 * Plan de turno para unidades en modo Auto. Tiene en cuenta cambios de
 * comportamiento/acciones manuales ya preparados en `commands` (no muta el
 * mundo) y devuelve únicamente las órdenes generadas por el autopiloto.
 */
export function autopilotTurnCommands(world: World, team: TeamId, commands: Command[]): Command[] {
  if (world.result) return [];
  const overrides = autopilotOverridesFromCommands(commands);
  const controller = new AutopilotController(team, world, { plan: true });
  return controller.planTurn({ modes: overrides.modes, profiles: overrides.profiles, exclude: overrides.exclude });
}

/**
 * Autopiloto táctico determinista por unidad: emite los mismos comandos que un
 * jugador (mover, atacar, atacar-mover, lanzar, mantener, postura, prioridad)
 * para las unidades en modo Auto según su perfil y reglas avanzadas.
 * No usa información oculta ni aleatoriedad y registra todo en `World`.
 */
export class AutopilotController {
  readonly team: TeamId;
  private world: World;
  private planMode: boolean;
  private sink?: (cmd: Command) => void;
  private planBuffer: Command[] = [];
  private planCollector: Command[] | null = null;
  private nextThink = new Map<string, number>();
  private lastOrder = new Map<string, string>();
  readonly thinkInterval: number;

  constructor(team: TeamId, world: World, opts: AutopilotOptions = {}) {
    this.team = team;
    this.world = world;
    this.planMode = !!opts.plan;
    this.sink = opts.sink;
    this.thinkInterval = opts.thinkInterval ?? 0.24;
    const startDelay = opts.startDelay ?? 0.15;
    for (const u of world.units) {
      if (u.team === team) this.nextThink.set(u.id, startDelay);
    }
  }

  private emit(cmd: Omit<Command, 'tick' | 'player'>): void {
    const full: Command = { ...cmd, tick: this.world.tick, player: this.team };
    if (this.planMode) {
      (this.planCollector ?? this.planBuffer).push(full);
      return;
    }
    if (this.sink) {
      this.sink(full);
      return;
    }
    this.world.applyCommand(this.team, full);
  }

  private controlsUnit(unit: UnitState, opts?: AutopilotOverrides): boolean {
    if (!unit.alive || unit.isBoss) return false;
    if (opts?.exclude) {
      if (opts.exclude instanceof Set ? opts.exclude.has(unit.id) : opts.exclude.includes(unit.id)) return false;
    }
    const mode = opts?.modes?.[unit.id] ?? unit.behaviorMode;
    return mode === 'auto';
  }

  private profileFor(unit: UnitState, opts?: AutopilotOverrides): BehaviorProfile {
    return opts?.profiles?.[unit.id] ?? unit.behaviorProfile ?? defaultSlotBehavior(unit.build).profile!;
  }

  private buildContext(allies: UnitState[], enemies: UnitState[]): ThinkContext {
    const allyCenter = centroid(allies.map((a) => a.pos));
    const enemyCenter = centroid(enemies.map((e) => e.pos));
    const healers = allies.filter((a) => (a.behaviorProfile?.role ?? roleOfUnit(a)) === 'healer');
    const escortCenter = healers.length ? centroid(healers.map((a) => a.pos)) : allyCenter;
    const squads = new Map<string, UnitState[]>();
    for (const ally of allies) {
      const id = ally.squadId || '1';
      if (!squads.has(id)) squads.set(id, []);
      squads.get(id)!.push(ally);
    }
    const squadCenters: Record<string, Vec2> = {};
    const squadEscortCenters: Record<string, Vec2> = {};
    for (const [id, list] of squads) {
      const center = centroid(list.map((a) => a.pos));
      squadCenters[id] = center;
      const squadHealers = list.filter((a) => (a.behaviorProfile?.role ?? roleOfUnit(a)) === 'healer');
      squadEscortCenters[id] = squadHealers.length ? centroid(squadHealers.map((a) => a.pos)) : center;
    }
    return { allies, enemies, allyCenter, enemyCenter, escortCenter, squadCenters, squadEscortCenters };
  }

  private centerFor(unit: UnitState, ctx: ThinkContext): Vec2 {
    return ctx.squadCenters[unit.squadId] ?? ctx.allyCenter;
  }

  private escortFor(unit: UnitState, ctx: ThinkContext): Vec2 {
    return ctx.squadEscortCenters[unit.squadId] ?? ctx.escortCenter;
  }

  /** Tick en tiempo real: aplica los comandos directamente al mundo. */
  tick(opts?: AutopilotOverrides): void {
    this.runRealtime(opts);
  }

  /**
   * Pasada de frame online: devuelve los comandos generados sin aplicarlos al
   * mundo (LockstepSession los añade a la trama del turno local).
   */
  collect(opts?: AutopilotOverrides): Command[] {
    const collected: Command[] = [];
    const prevSink = this.sink;
    const prevPlan = this.planMode;
    this.sink = (cmd) => collected.push(cmd);
    this.planMode = false;
    try {
      this.runRealtime(opts);
    } finally {
      this.sink = prevSink;
      this.planMode = prevPlan;
    }
    return collected.map((c) => ({ ...c, tick: this.world.tick, player: this.team }));
  }

  private runRealtime(opts?: AutopilotOverrides): void {
    const w = this.world;
    if (w.result) return;
    const allies = w.units.filter((u) => u.alive && u.team === this.team);
    const enemies = w.units.filter((u) => w.isTargetable(u) && u.team !== this.team);
    if (!allies.length || !enemies.length) return;
    const ctx = this.buildContext(allies, enemies);
    for (const unit of allies) {
      if (!this.controlsUnit(unit, opts)) continue;
      const next = this.nextThink.get(unit.id) ?? 0;
      if (w.time < next) continue;
      this.nextThink.set(unit.id, w.time + this.thinkInterval);
      if (unit.casting) continue;
      const profile = this.profileFor(unit, opts);
      const eff = effectiveBehavior(profile, w, unit, allies, enemies);
      this.thinkUnit(unit, eff, ctx);
    }
  }

  /** Planifica un turno completo (una acción por unidad Auto, sin mutar el mundo). */
  planTurn(overrides?: AutopilotOverrides): Command[] {
    this.planBuffer = [];
    const wasPlan = this.planMode;
    this.planMode = true;
    const w = this.world;
    if (w.result) { this.planMode = wasPlan; return []; }
    const allies = w.units.filter((u) => u.alive && u.team === this.team);
    const enemies = w.units.filter((u) => w.isTargetable(u) && u.team !== this.team);
    if (!allies.length || !enemies.length) { this.planMode = wasPlan; return []; }
    const ctx = this.buildContext(allies, enemies);
    for (const unit of allies) {
      if (!this.controlsUnit(unit, overrides)) continue;
      if (unit.casting) continue;
      const profile = this.profileFor(unit, overrides);
      const eff = effectiveBehavior(profile, w, unit, allies, enemies);
      const cands: Command[] = [];
      const prev = this.planCollector;
      this.planCollector = cands;
      try {
        this.thinkUnit(unit, eff, ctx);
      } finally {
        this.planCollector = prev;
      }
      for (const c of cands) this.planBuffer.push(c);
    }
    const out = this.planBuffer.slice();
    this.planBuffer = [];
    this.planMode = wasPlan;
    return out;
  }

  private ensureTactics(unit: UnitState, eff: BehaviorProfile): void {
    if (eff.stance !== unit.stance) this.emit({ type: 'stance', unitIds: [unit.id], stance: eff.stance });
    if (eff.priority !== unit.targetPriority) this.emit({ type: 'priority', unitIds: [unit.id], priority: eff.priority });
  }

  private thinkUnit(unit: UnitState, eff: BehaviorProfile, ctx: ThinkContext): void {
    this.ensureTactics(unit, eff);
    const hpFrac = unit.hp / Math.max(1, this.world.effectiveMaxHealth(unit));
    const center = this.centerFor(unit, ctx);

    // Esquivar zonas de aviso enemigas (telegraphs) tiene prioridad.
    if (eff.dodgeTelegraphs) {
      const fallback = dist(center, unit.pos) > 0.1 ? norm(sub(center, unit.pos)) : { x: unit.team === 0 ? 1 : -1, y: 0 };
      const escape = this.findTelegraphEscape(unit, fallback);
      if (escape) {
        this.orderMove(unit, escape, false);
        return;
      }
    }

    // Poción automática.
    if (eff.useAbilities && eff.abilityKeys.potion && eff.potionHpPct > 0 && hpFrac * 100 <= eff.potionHpPct && this.ready(unit, 'potion')) {
      if (this.cast(unit, 'potion', unit, unit.pos, ctx.enemies)) return;
    }

    // Ciclo de kiteo del escuadrón: en reagrupamiento todo el escuadrón se retira
    // junto hasta un punto fijo cercano detrás del centro (para no alejarse en
    // exceso y poder volver a cargar rápido) y espera sin lanzar habilidades.
    const cycle = squadConfigFor(this.world, unit.team, unit.squadId).kiteCycle;
    if (cycle.enabled && this.world.getSquadTacticState(unit.team, unit.squadId) === 'regroup') {
      const rallyPoint = this.world.getSquadRallyPoint(unit.team, unit.squadId);
      if (rallyPoint) {
        if (dist(unit.pos, rallyPoint) > 0.45) {
          this.orderMove(unit, rallyPoint, false);
        } else if (unit.order !== 'hold') {
          this.emit({ type: 'hold', unitIds: [unit.id] });
        }
        return;
      }
      const nearest = this.nearestEnemy(unit, ctx.enemies);
      const step = Math.min(3, Math.max(2, cycle.rallyRadius * 0.35));
      const dest = this.retreatPos(unit, ctx, nearest, center, step);
      this.orderMove(unit, dest, false);
      return;
    }

    // Anclaje «mantenerse cerca de X»: fuera del radio, volver al ancla tiene prioridad.
    const anchor = resolveAnchor(this.world, unit);
    if (anchor && dist(unit.pos, anchor.pos) > unit.anchor.radius + 1e-6) {
      this.orderMove(unit, anchor.pos, false);
      return;
    }

    if (eff.role === 'healer') this.thinkHealer(unit, eff, ctx, hpFrac);
    else this.thinkFighter(unit, eff, ctx, hpFrac);
  }

  /** Hechizo actual de una ranura (siguiente paso del combo si la ventana está abierta). */
  private activeSpell(unit: UnitState, key: AbilityKey) {
    const ab = unit.abilities[key];
    if (!ab) return undefined;
    const combo = ab.combo && this.world.time + 1e-6 <= ab.combo.expiresAt ? ab.combo : null;
    return getSpell(combo ? combo.nextSpellId : ab.spellId) ?? getSpell(ab.spellId);
  }

  private ready(unit: UnitState, key: AbilityKey): boolean {
    const ab = unit.abilities[key];
    if (!ab || !ab.spellId) return false;
    if (unit.casting) return false;
    const combo = ab.combo && this.world.time + 1e-6 <= ab.combo.expiresAt ? ab.combo : null;
    if (!combo && ab.cooldown.remaining > 0.05) return false;
    const sp = this.activeSpell(unit, key);
    if (!sp) return false;
    const cost = num(sp.energyusage, 0);
    return unit.energy > cost * (1 - this.world.getEnergyCostReduction(unit)) + 0.5;
  }

  private nearestEnemy(unit: UnitState, enemies: UnitState[]): UnitState | null {
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const e of enemies) {
      if (!this.world.isTargetable(e)) continue;
      const d = dist(e.pos, unit.pos);
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && best && e.id < best.id)) {
        bestD = d; best = e;
      }
    }
    return best;
  }

  private lowestAlly(allies: UnitState[], maxFrac: number): UnitState | null {
    let best: UnitState | null = null;
    let bestFrac = maxFrac;
    for (const a of allies) {
      if (!a.alive) continue;
      const f = a.hp / Math.max(1, this.world.effectiveMaxHealth(a));
      if (f < bestFrac - 1e-9 || (Math.abs(f - bestFrac) <= 1e-9 && best && a.id < best.id && f < maxFrac)) {
        bestFrac = f; best = a;
      }
    }
    return best;
  }

  private pickTarget(unit: UnitState, eff: BehaviorProfile, enemies: UnitState[]): UnitState | null {
    const pool = enemies.filter((e) => this.world.isTargetable(e));
    if (!pool.length) return null;
    const tie = (a: UnitState, b: UnitState) => a.id.localeCompare(b.id);
    const d = (e: UnitState) => dist(e.pos, unit.pos);
    if (eff.priority === 'healer') {
      const healers = pool.filter((e) => (e.behaviorProfile?.role ?? roleOfUnit(e)) === 'healer');
      if (healers.length) return healers.sort((a, b) => d(a) - d(b) || tie(a, b))[0];
      return pool.slice().sort((a, b) => d(a) - d(b) || tie(a, b))[0];
    }
    if (eff.priority === 'lowestHp') {
      return pool.slice().sort((a, b) => {
        const fa = a.hp / Math.max(1, this.world.effectiveMaxHealth(a));
        const fb = b.hp / Math.max(1, this.world.effectiveMaxHealth(b));
        return fa - fb || d(a) - d(b) || tie(a, b);
      })[0];
    }
    if (eff.priority === 'boss') {
      const bosses = pool.filter((e) => e.isBoss);
      if (bosses.length) return bosses.sort((a, b) => d(a) - d(b) || tie(a, b))[0];
      return pool.slice().sort((a, b) => b.statsTotals.damageDealt - a.statsTotals.damageDealt || d(a) - d(b) || tie(a, b))[0];
    }
    return pool.slice().sort((a, b) => d(a) - d(b) || tie(a, b))[0];
  }

  private clusterPos(unit: UnitState, enemies: UnitState[], range: number, prefer: UnitState | null): { pos: Vec2; count: number } | null {
    let best: UnitState | null = null;
    let bestCount = -1;
    for (const e of enemies) {
      if (!this.world.isTargetable(e)) continue;
      if (range > 0 && dist(e.pos, unit.pos) > range) continue;
      let count = 0;
      for (const o of enemies) if (this.world.isTargetable(o) && dist(o.pos, e.pos) <= 4) count++;
      if (count > bestCount) { bestCount = count; best = e; }
    }
    if (prefer && (range <= 0 || dist(prefer.pos, unit.pos) <= range)) {
      const count = enemies.filter((o) => this.world.isTargetable(o) && dist(o.pos, prefer.pos) <= 4).length;
      if (!best || count >= bestCount) return { pos: { ...prefer.pos }, count };
    }
    return best ? { pos: { ...best.pos }, count: bestCount } : null;
  }

  private findResurrectTarget(unit: UnitState, range: number): UnitState | null {
    const w = this.world;
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const u of w.units) {
      if (u.team !== unit.team || u.alive) continue;
      if (u.deathAt === undefined || w.time - u.deathAt > 10) continue;
      if (u.reviveBlockedUntil !== undefined && w.time < u.reviveBlockedUntil) continue;
      const d = dist(u.pos, unit.pos);
      if (range > 0 && d > range + u.radius + 1.5) continue;
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && best && u.id < best.id)) { bestD = d; best = u; }
    }
    return best;
  }

  private cast(unit: UnitState, key: AbilityKey, target: UnitState | null, fallbackPos: Vec2 | undefined, enemies: UnitState[]): boolean {
    const ab = unit.abilities[key];
    if (!ab || !this.ready(unit, key)) return false;
    const sp = this.activeSpell(unit, key);
    if (!sp) return false;
    const tk = targetKind(sp);
    const range = rangeOf(sp);
    if (tk === 'self') {
      this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos: { ...unit.pos }, targetUnitId: unit.id });
      return true;
    }
    if (tk === 'ally' || tk === 'corpse') {
      if (!target || target.team !== unit.team) return false;
      if (tk === 'ally' && !target.alive) return false;
      if (tk === 'corpse' && target.alive) return false;
      if (range > 0 && dist(target.pos, unit.pos) > range + target.radius + 1.5) return false;
      this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos: { ...target.pos }, targetUnitId: target.id });
      return true;
    }
    if (tk === 'ground') {
      let pos = fallbackPos ? { ...fallbackPos } : target ? { ...target.pos } : { ...unit.pos };
      if (range > 0 && dist(pos, unit.pos) > range && target) pos = { ...target.pos };
      if (range > 0 && dist(pos, unit.pos) > range + 0.5) return false;
      this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos, targetUnitId: undefined });
      return true;
    }
    // enemy / any
    if (!target) return false;
    if (range > 0 && dist(target.pos, unit.pos) > range + target.radius + 1.5) return false;
    this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos: { ...target.pos }, targetUnitId: target.id });
    return true;
  }

  private tryCastKey(
    unit: UnitState, key: AbilityKey, eff: BehaviorProfile, focus: UnitState | null, ctx: ThinkContext, close: UnitState[], hpFrac: number,
  ): boolean {
    if (!eff.useAbilities || !eff.abilityKeys[key] || !this.ready(unit, key)) return false;
    const sp = this.activeSpell(unit, key);
    if (!sp) return false;
    const tk = targetKind(sp);
    const range = rangeOf(sp);
    if (tk === 'self') {
      if (!(close.length > 0 || hpFrac < 0.82 || key === 'armor' || key === 'shoes' || key === 'head')) return false;
      return this.cast(unit, key, unit, unit.pos, ctx.enemies);
    }
    if (tk === 'ally') {
      const low = this.lowestAlly(ctx.allies, eff.healThresholdPct / 100);
      if (!low) return false;
      return this.cast(unit, key, low, low.pos, ctx.enemies);
    }
    if (tk === 'corpse') {
      const dead = this.findResurrectTarget(unit, range);
      if (!dead) return false;
      return this.cast(unit, key, dead, dead.pos, ctx.enemies);
    }
    if (tk === 'ground') {
      const cluster = this.clusterPos(unit, ctx.enemies, range, focus);
      if (!cluster) return false;
      if (eff.minEnemiesForAoe > 1 && cluster.count < eff.minEnemiesForAoe) return false;
      return this.cast(unit, key, focus, cluster.pos, ctx.enemies);
    }
    if (!focus) return false;
    return this.cast(unit, key, focus, focus.pos, ctx.enemies);
  }

  private retreatPos(unit: UnitState, ctx: ThinkContext, nearest: UnitState | null, center?: Vec2, spread = 4.5): Vec2 {
    const ref = center ?? this.centerFor(unit, ctx);
    const away = dist(ctx.enemyCenter, ref) > 0.05
      ? norm(sub(ref, ctx.enemyCenter))
      : nearest && dist(unit.pos, nearest.pos) > 0.05
        ? norm(sub(unit.pos, nearest.pos))
        : dist(ref, unit.pos) > 0.05 ? norm(sub(unit.pos, ref)) : { x: unit.team === 0 ? -1 : 1, y: 0 };
    const dest = { x: ref.x + away.x * spread, y: ref.y + away.y * spread };
    return this.world.clampToMap(dest);
  }

  private thinkHealer(unit: UnitState, eff: BehaviorProfile, ctx: ThinkContext, hpFrac: number): void {
    const low = this.lowestAlly(ctx.allies, eff.healThresholdPct / 100);
    const critical = this.lowestAlly(ctx.allies, eff.healCriticalPct / 100);
    const nearest = this.nearestEnemy(unit, ctx.enemies);
    const close = ctx.enemies.filter((e) => this.world.isTargetable(e) && dist(e.pos, unit.pos) <= 10);
    const center = this.centerFor(unit, ctx);
    const escortCenter = this.escortFor(unit, ctx);

    if (eff.useAbilities) {
      const keys: AbilityKey[] = ['e', 'w', 'q', 'head', 'armor', 'shoes'];
      for (const key of keys) {
        if (!eff.abilityKeys[key] || !this.ready(unit, key)) continue;
        const sp = this.activeSpell(unit, key);
        if (!sp) continue;
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ally') {
          const t = critical ?? low;
          if (t && this.cast(unit, key, t, t.pos, ctx.enemies)) return;
        } else if (tk === 'ground') {
          const t = critical ?? low;
          if (t) {
            if (eff.minEnemiesForAoe <= 1 || close.length > 0 || hpFrac < 0.95) {
              if (this.cast(unit, key, t, t.pos, ctx.enemies)) return;
            }
          } else if (nearest && close.length > 0) {
            const cluster = this.clusterPos(unit, ctx.enemies, range, nearest);
            if (cluster && (cluster.count >= eff.minEnemiesForAoe || eff.minEnemiesForAoe <= 1)) {
              if (this.cast(unit, key, nearest, cluster.pos, ctx.enemies)) return;
            }
          }
        } else if (tk === 'self') {
          if (close.length > 0 || hpFrac < 0.8) {
            if (this.cast(unit, key, unit, unit.pos, ctx.enemies)) return;
          }
        } else if (tk === 'enemy' || tk === 'any') {
          if (nearest && close.length > 0 && dist(nearest.pos, unit.pos) <= range + nearest.radius + 1.5) {
            if (this.cast(unit, key, nearest, nearest.pos, ctx.enemies)) return;
          }
        } else if (tk === 'corpse') {
          const dead = this.findResurrectTarget(unit, range);
          if (dead && this.cast(unit, key, dead, dead.pos, ctx.enemies)) return;
        }
      }
    }

    if (eff.positioning === 'hold') {
      if (unit.order !== 'hold') this.emit({ type: 'hold', unitIds: [unit.id] });
      return;
    }
    if (eff.retreatHpPct > 0 && hpFrac * 100 < eff.retreatHpPct && nearest && close.length > 0) {
      this.orderMove(unit, this.retreatPos(unit, ctx, nearest), false);
      return;
    }
    let dest: Vec2 = { x: center.x + (this.team === 0 ? -3.2 : 3.2), y: center.y };
    if (eff.positioning === 'escort') dest = { x: escortCenter.x + (this.team === 0 ? -2.2 : 2.2), y: escortCenter.y + 1.5 };
    if (nearest && dist(nearest.pos, unit.pos) < 5.5) {
      const away = norm(sub(unit.pos, nearest.pos));
      dest = { x: center.x + away.x * 4.8, y: center.y + away.y * 4.8 };
    }
    this.orderMove(unit, this.world.clampToMap(dest), false);
  }

  private thinkFighter(unit: UnitState, eff: BehaviorProfile, ctx: ThinkContext, hpFrac: number): void {
    const nearest = this.nearestEnemy(unit, ctx.enemies);
    const focus = this.pickTarget(unit, eff, ctx.enemies);
    if (!focus) return;
    const close = ctx.enemies.filter((e) => this.world.isTargetable(e) && dist(e.pos, unit.pos) <= 11);

    if (eff.retreatHpPct > 0 && hpFrac * 100 < eff.retreatHpPct && nearest && close.length > 0) {
      if (eff.positioning === 'hold') {
        if (unit.order !== 'hold') this.emit({ type: 'hold', unitIds: [unit.id] });
      } else {
        this.orderMove(unit, this.retreatPos(unit, ctx, nearest), false);
      }
      return;
    }

    if (eff.useAbilities) {
      const keys: AbilityKey[] = ['e', 'w', 'q', 'head', 'armor', 'shoes'];
      for (const key of keys) {
        if (!eff.abilityKeys[key] || !this.ready(unit, key)) continue;
        if ((key === 'armor' || key === 'shoes' || key === 'head') && !(close.length > 0 || (eff.role === 'tank' && dist(focus.pos, unit.pos) < 12))) continue;
        if (this.tryCastKey(unit, key, eff, focus, ctx, close, hpFrac)) return;
      }
    }

    if (eff.positioning === 'hold') {
      if (unit.order !== 'hold') this.emit({ type: 'hold', unitIds: [unit.id] });
      return;
    }

    const attackRange = this.world.getAttackRange(unit);
    const center = this.centerFor(unit, ctx);
    const escortCenter = this.escortFor(unit, ctx);
    if ((eff.positioning === 'back' || eff.positioning === 'escort') && eff.kiteRangePct > 0 && nearest) {
      if (dist(nearest.pos, unit.pos) < Math.max(3.5, attackRange * (eff.kiteRangePct / 100))) {
        const away = norm(sub(unit.pos, nearest.pos));
        const ref = eff.positioning === 'escort' ? escortCenter : center;
        const dest = this.world.clampToMap({ x: ref.x + away.x * 5, y: ref.y + away.y * 5 });
        this.orderMove(unit, dest, false);
        return;
      }
    }
    if (eff.positioning === 'escort') {
      if (dist(unit.pos, escortCenter) > 4.5) {
        const dir = dist(escortCenter, unit.pos) > 0.05 ? norm(sub(escortCenter, unit.pos)) : { x: 0, y: 0 };
        const dest = this.world.clampToMap({ x: escortCenter.x - dir.x * 2.5, y: escortCenter.y - dir.y * 2.5 });
        this.orderMove(unit, dest, false);
        return;
      }
    }
    this.orderAttack(unit, focus);
  }

  private orderAttack(unit: UnitState, target: UnitState): void {
    const key = 'atk:' + target.id;
    if (!this.planMode && this.lastOrder.get(unit.id) === key && unit.order === 'attack' && unit.attackTargetId === target.id) return;
    this.lastOrder.set(unit.id, key);
    this.emit({ type: 'attack', unitIds: [unit.id], targetUnitId: target.id });
  }

  private orderMove(unit: UnitState, pos: Vec2, attackMove = false): void {
    const p = this.world.clampToMap(pos);
    const key = (attackMove ? 'am:' : 'mv:') + Math.round(p.x * 2) + ':' + Math.round(p.y * 2);
    if (!this.planMode && this.lastOrder.get(unit.id) === key && unit.order === (attackMove ? 'attackMove' : 'move') && unit.moveTarget && dist(unit.moveTarget, p) <= 0.3) return;
    this.lastOrder.set(unit.id, key);
    this.emit({ type: attackMove ? 'attackMove' : 'move', unitIds: [unit.id], pos: p });
  }

  /** Busca una zona de aviso enemiga que vaya a impactar sobre la unidad y devuelve un punto de escape. */
  private findTelegraphEscape(unit: UnitState, fallbackDir: Vec2): Vec2 | null {
    const w = this.world;
    let threat: { escape: Vec2; impactAt: number } | null = null;
    for (const z of w.telegraphs) {
      if (z.sourceTeam === unit.team) continue;
      if (z.impactAt + 0.05 < w.time) continue;
      let escape: Vec2 | null = null;
      if (z.kind === 'circle') {
        const radius = z.radius ?? 0;
        if (dist(unit.pos, z.center) <= radius + unit.radius * 0.15) {
          let dir = dist(unit.pos, z.center) > 0.05 ? norm(sub(unit.pos, z.center)) : fallbackDir;
          if (lenOf(dir) < 0.1) dir = { x: unit.team === 0 ? -1 : 1, y: 0 };
          escape = { x: z.center.x + dir.x * (radius + 1.35), y: z.center.y + dir.y * (radius + 1.35) };
        }
      } else if (z.kind === 'line') {
        const origin = z.origin ?? z.center;
        const angle = z.angle ?? 0;
        const length = z.length ?? 0;
        const width = z.width ?? 0;
        const dx = unit.pos.x - origin.x; const dy = unit.pos.y - origin.y;
        const cos = Math.cos(angle); const sin = Math.sin(angle);
        const along = dx * cos + dy * sin;
        const perp = -dx * sin + dy * cos;
        if (along >= -unit.radius && along <= length + unit.radius && Math.abs(perp) <= width / 2 + unit.radius * 0.5) {
          const side = perp >= 0 ? 1 : -1;
          const nx = -sin * side; const ny = cos * side;
          const px = origin.x + cos * Math.max(0, Math.min(length, along));
          const py = origin.y + sin * Math.max(0, Math.min(length, along));
          escape = { x: px + nx * (width / 2 + 1.4), y: py + ny * (width / 2 + 1.4) };
        }
      } else if (z.kind === 'cone') {
        const origin = z.origin ?? z.center;
        const angle = z.angle ?? 0;
        const length = z.length ?? 0;
        const half = (z.width ?? Math.PI / 3) / 2;
        const dx = unit.pos.x - origin.x; const dy = unit.pos.y - origin.y;
        const d = Math.hypot(dx, dy);
        if (d <= length + unit.radius * 0.5) {
          const diffRaw = Math.atan2(dy, dx) - angle;
          const diff = Math.atan2(Math.sin(diffRaw), Math.cos(diffRaw));
          const pad = d > 0.01 ? Math.asin(Math.min(1, unit.radius / Math.max(d, unit.radius))) : Math.PI;
          if (Math.abs(diff) <= half + pad) {
            const dir = d > 0.05 ? { x: dx / d, y: dy / d } : fallbackDir;
            escape = { x: origin.x + dir.x * (length + 1.35), y: origin.y + dir.y * (length + 1.35) };
          }
        }
      }
      if (escape) {
        const p = w.clampToMap(escape);
        if (dist(p, unit.pos) < 0.25) continue;
        if (!threat || z.impactAt < threat.impactAt) threat = { escape: p, impactAt: z.impactAt };
      }
    }
    return threat ? threat.escape : null;
  }
}

function lenOf(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}
