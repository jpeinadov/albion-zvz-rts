import { items, spells } from '../data';
import { World } from './world';
import { getSpell, rangeOf, targetKind } from './spellmath';
import type { AbilityKey, Command, TeamId, UnitState, Vec2 } from './types';
import { dist, norm, num, sub } from './util';

export type AIRole = 'tank' | 'healer' | 'ranged' | 'support' | 'melee';

export function roleOf(unit: UnitState): AIRole {
  const w = items.weapons[unit.build.weapon];
  const branch = w?.branch ?? '';
  if (branch.startsWith('holy') || branch.startsWith('nature')) return 'healer';
  if ((branch === 'hammer' || branch === 'mace') && unit.stats.armorClass === 'plate') return 'tank';
  if (branch.startsWith('arcane')) return 'support';
  if (['bow', 'crossbow', 'firestaff', 'froststaff'].includes(branch)) return 'ranged';
  return 'melee';
}

function centroid(points: Vec2[]): Vec2 {
  if (!points.length) return { x: 19, y: 13 };
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

export interface AIOptions {
  /** Si es true, los comandos se acumulan en planTurn() en lugar de aplicarse. */
  plan?: boolean;
  /** 'easy' no usa habilidades, pociones ni objetos activos y reacciona más tarde. */
  difficulty?: 'normal' | 'easy';
  /** Destino alternativo para los comandos (tests, red, etc.). */
  sink?: (cmd: Command) => void;
}

export class AIController {
  readonly team: TeamId;
  private world: World;
  private nextThink = new Map<string, number>();
  private lastOrder = new Map<string, string>();
  private planMode: boolean;
  private difficulty: 'normal' | 'easy';
  private sink?: (cmd: Command) => void;
  private planBuffer: Command[] = [];
  private planCollector: Command[] | null = null;
  readonly thinkInterval: number;

  constructor(team: TeamId, world: World, opts: AIOptions = {}) {
    this.team = team;
    this.world = world;
    this.planMode = !!opts.plan;
    this.difficulty = opts.difficulty ?? 'normal';
    this.sink = opts.sink;
    this.thinkInterval = this.difficulty === 'easy' ? 0.7 : 0.24;
    const startDelay = this.difficulty === 'easy' ? 2.5 : 0.15;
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

  /** Planifica un turno completo (una orden por unidad, sin mutar el mundo). */
  planTurn(): Command[] {
    this.planBuffer = [];
    const wasPlan = this.planMode;
    this.planMode = true;
    const w = this.world;
    const allies = w.units.filter((u) => w.isTargetable(u) && u.team === this.team);
    const enemies = w.units.filter((u) => w.isTargetable(u) && u.team !== this.team);
    if (!allies.length || !enemies.length) {
      this.planMode = wasPlan;
      return [];
    }
    const allyCenter = centroid(allies.map((a) => a.pos));
    const enemyCenter = centroid(enemies.map((e) => e.pos));
    for (const unit of allies) {
      if (unit.casting) continue;
      const hpFrac = unit.hp / w.effectiveMaxHealth(unit);
      const role = roleOf(unit);
      // Primero se recopilan las acciones candidatas de la heurística y después se
      // elige UNA sola por unidad (una acción por turno).
      const cands: Command[] = [];
      const prev = this.planCollector;
      this.planCollector = cands;
      try {
        if (this.difficulty !== 'easy' && hpFrac < 0.48 && this.ready(unit, 'potion')) {
          this.cast(unit, 'potion', unit, unit.pos, enemies);
        }
        if (this.difficulty === 'easy') {
          this.thinkEasy(unit, enemies, allies, allyCenter);
        } else if (role === 'healer') {
          this.thinkHealer(unit, allies, enemies, allyCenter);
        } else {
          this.thinkFighter(unit, allies, enemies, allyCenter, enemyCenter, role, hpFrac);
        }
      } finally {
        this.planCollector = prev;
      }
      const pick = this.difficulty === 'easy' ? (cands[0] ?? null) : this.pickPlanAction(unit, role, hpFrac, cands);
      if (pick) this.planBuffer.push(pick);
    }
    const out = this.planBuffer.slice();
    this.planBuffer = [];
    this.planMode = wasPlan;
    return out;
  }

  /**
   * Elige una única acción para el turno entre las candidatas de la heurística:
   * poción si está bajo de vida, curación para sanadores, defensivas/ultimate para
   * luchadores y, si no, la orden de ataque/movimiento.
   */
  private pickPlanAction(unit: UnitState, role: AIRole, hpFrac: number, cands: Command[]): Command | null {
    if (!cands.length) return null;
    const casts = cands.filter((c) => c.type === 'cast');
    const orders = cands.filter((c) => c.type !== 'cast');
    const castKey = (...keys: AbilityKey[]) => casts.find((c) => c.abilityKey && keys.includes(c.abilityKey));
    if (hpFrac < 0.48) {
      const pot = castKey('potion');
      if (pot) return pot;
    }
    if (role === 'healer') {
      const heal = castKey('e', 'q', 'w', 'potion');
      if (heal) return heal;
      return orders[orders.length - 1] ?? casts[0] ?? null;
    }
    if (hpFrac < 0.62) {
      const def = castKey('armor', 'shoes');
      if (def) return def;
    }
    const ult = castKey('e');
    if (ult) return ult;
    const w = castKey('w');
    if (w) return w;
    const q = castKey('q');
    if (q) return q;
    return orders[orders.length - 1] ?? casts[0] ?? null;
  }

  private thinkEasy(unit: UnitState, enemies: UnitState[], allies: UnitState[], allyCenter: Vec2): void {
    const nearest = this.nearest(unit, enemies);
    if (!nearest) return;
    // La IA fácil solo se mueve y ataca: sin habilidades, sin pociones y sin objetos activos.
    this.orderAttack(unit, nearest);
  }

  tick(): void {
    const w = this.world;
    if (w.result) return;
    const allies = w.units.filter((u) => w.isTargetable(u) && u.team === this.team);
    const enemies = w.units.filter((u) => w.isTargetable(u) && u.team !== this.team);
    if (!allies.length || !enemies.length) return;
    const allyCenter = centroid(allies.map((a) => a.pos));
    const enemyCenter = centroid(enemies.map((e) => e.pos));
    for (const unit of allies) {
      const next = this.nextThink.get(unit.id) ?? 0;
      if (w.time < next) continue;
      this.nextThink.set(unit.id, w.time + this.thinkInterval);
      if (unit.casting) continue;
      const hpFrac = unit.hp / w.effectiveMaxHealth(unit);
      const role = roleOf(unit);
      if (this.difficulty === 'easy') {
        this.thinkEasy(unit, enemies, allies, allyCenter);
        continue;
      }
      if (hpFrac < 0.48 && unit.abilities.potion && this.ready(unit, 'potion')) {
        this.cast(unit, 'potion', unit, unit.pos, enemies);
      }
      if (role === 'healer') this.thinkHealer(unit, allies, enemies, allyCenter);
      else this.thinkFighter(unit, allies, enemies, allyCenter, enemyCenter, role, hpFrac);
    }
  }

  /** Hechizo actual de la ranura: el siguiente paso del combo si hay una ventana abierta. */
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

  private nearest(unit: UnitState, enemies: UnitState[]): UnitState | null {
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const e of enemies) {
      const d = dist(e.pos, unit.pos);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private lowestAlly(allies: UnitState[], maxFrac: number): UnitState | null {
    let best: UnitState | null = null;
    let bestFrac = maxFrac;
    for (const a of allies) {
      const f = a.hp / this.world.effectiveMaxHealth(a);
      if (f < bestFrac) {
        bestFrac = f;
        best = a;
      }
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
    if (tk === 'self') { this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos: unit.pos, targetUnitId: unit.id }); return true; }
    if (tk === 'ally') {
      if (!target || target.team !== unit.team || !target.alive) return false;
      this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos: target.pos, targetUnitId: target.id });
      return true;
    }
    if (tk === 'ground') {
      let pos = fallbackPos;
      if (!pos && target) pos = target.pos;
      if (!pos) pos = unit.pos;
      if (dist(pos, unit.pos) > range && target) pos = target.pos;
      if (dist(pos, unit.pos) > range + 0.5) return false;
      this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos, targetUnitId: undefined });
      return true;
    }
    if (!target) return false;
    if (dist(target.pos, unit.pos) > range + target.radius + 1.5) return false;
    this.emit({ type: 'cast', unitIds: [unit.id], abilityKey: key, pos: target.pos, targetUnitId: target.id });
    return true;
  }

  private clusterPos(unit: UnitState, enemies: UnitState[], range: number, prefer?: UnitState | null): Vec2 | null {
    let best: UnitState | null = null;
    let bestCount = -1;
    for (const e of enemies) {
      if (dist(e.pos, unit.pos) > range) continue;
      let count = 0;
      for (const o of enemies) if (dist(o.pos, e.pos) <= 4) count++;
      if (count > bestCount) {
        bestCount = count;
        best = e;
      }
    }
    if (prefer && dist(prefer.pos, unit.pos) <= range) return prefer.pos;
    return best ? best.pos : null;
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
    if (!this.planMode && this.lastOrder.get(unit.id) === key) return;
    this.lastOrder.set(unit.id, key);
    this.emit({ type: attackMove ? 'attackMove' : 'move', unitIds: [unit.id], pos: p });
  }

  private thinkFighter(unit: UnitState, allies: UnitState[], enemies: UnitState[], allyCenter: Vec2, enemyCenter: Vec2, role: AIRole, hpFrac: number): void {
    const w = this.world;
    const nearest = this.nearest(unit, enemies);
    if (!nearest) return;
    let focus = nearest;
    for (const e of enemies) {
      if (roleOf(e) === 'healer' && dist(e.pos, unit.pos) < 12) {
        focus = e;
        break;
      }
    }
    const close = enemies.filter((e) => dist(e.pos, unit.pos) <= 11);
    const inCombat = close.length > 0;

    if (inCombat && this.ready(unit, 'armor') && (hpFrac < 0.9 || role === 'tank')) {
      const sp = this.activeSpell(unit, 'armor');
      if (sp) {
        const tk = targetKind(sp);
        if (tk === 'self') this.cast(unit, 'armor', unit, unit.pos, enemies);
        else if (tk === 'enemy') this.cast(unit, 'armor', focus, focus.pos, enemies);
        else if (tk === 'ally') this.cast(unit, 'armor', unit, unit.pos, enemies);
        else this.cast(unit, 'armor', focus, focus.pos, enemies);
      }
    }
    if (inCombat && this.ready(unit, 'shoes') && (role === 'ranged' || hpFrac < 0.72)) {
      const sp = this.activeSpell(unit, 'shoes');
      if (sp) {
        const tk = targetKind(sp);
        if (tk === 'ground') this.cast(unit, 'shoes', null, unit.pos, enemies);
        else this.cast(unit, 'shoes', unit, unit.pos, enemies);
      }
    }

    if (this.ready(unit, 'e')) {
      const sp = this.activeSpell(unit, 'e');
      if (sp) {
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ground') {
          const pos = this.clusterPos(unit, enemies, range, focus);
          if (pos) this.cast(unit, 'e', focus, pos, enemies);
        } else if (tk === 'ally') {
          const low = this.lowestAlly(allies, 0.84);
          if (low) this.cast(unit, 'e', low, low.pos, enemies);
        } else if (tk === 'self') {
          if (close.length && dist(nearest.pos, unit.pos) < range + 2) this.cast(unit, 'e', unit, unit.pos, enemies);
        } else {
          this.cast(unit, 'e', focus, focus.pos, enemies);
        }
      }
    }

    if (this.ready(unit, 'w')) {
      const sp = this.activeSpell(unit, 'w');
      if (sp) {
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ground') {
          const pos = tk === 'ground' ? this.clusterPos(unit, enemies, range, focus) : focus.pos;
          if (pos) this.cast(unit, 'w', focus, pos, enemies);
        } else if (tk === 'ally') {
          const low = this.lowestAlly(allies, 0.9);
          if (low) this.cast(unit, 'w', low, low.pos, enemies);
        } else if (tk === 'self') {
          if (close.length) this.cast(unit, 'w', unit, unit.pos, enemies);
        } else {
          this.cast(unit, 'w', focus, focus.pos, enemies);
        }
      }
    }

    if (this.ready(unit, 'q')) {
      const sp = this.activeSpell(unit, 'q');
      if (sp) {
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ground') {
          const pos = this.clusterPos(unit, enemies, range, focus);
          if (pos) this.cast(unit, 'q', focus, pos, enemies);
        } else if (tk === 'ally') {
          const low = this.lowestAlly(allies, 0.92);
          if (low) this.cast(unit, 'q', low, low.pos, enemies);
        } else if (tk === 'self') {
          if (close.length) this.cast(unit, 'q', unit, unit.pos, enemies);
        } else {
          this.cast(unit, 'q', focus, focus.pos, enemies);
        }
      }
    }

    const attackRange = w.getAttackRange(unit);
    if (role === 'ranged' && dist(nearest.pos, unit.pos) < Math.max(4.5, attackRange * 0.45)) {
      const away = norm(sub(unit.pos, nearest.pos));
      this.orderMove(unit, { x: allyCenter.x + away.x * 5, y: allyCenter.y + away.y * 5 }, false);
    } else if (role === 'tank' && hpFrac < 0.35) {
      const away = norm(sub(unit.pos, nearest.pos));
      this.orderMove(unit, { x: allyCenter.x + away.x * 3, y: allyCenter.y + away.y * 3 }, false);
    } else {
      this.orderAttack(unit, focus);
    }
  }

  private thinkHealer(unit: UnitState, allies: UnitState[], enemies: UnitState[], allyCenter: Vec2): void {
    const w = this.world;
    const low = this.lowestAlly(allies, 0.86);
    const critical = this.lowestAlly(allies, 0.6);
    const nearest = this.nearest(unit, enemies);
    const close = enemies.filter((e) => dist(e.pos, unit.pos) <= 10);

    if (this.ready(unit, 'e')) {
      const sp = this.activeSpell(unit, 'e');
      if (sp) {
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ally') {
          const t = critical ?? low;
          if (t) this.cast(unit, 'e', t, t.pos, enemies);
        } else if (tk === 'ground') {
          const t = critical ?? low;
          if (t) this.cast(unit, 'e', t, t.pos, enemies);
        } else if (tk === 'self') {
          if (close.length) this.cast(unit, 'e', unit, unit.pos, enemies);
        } else if (nearest && close.length && dist(nearest.pos, unit.pos) <= range) {
          this.cast(unit, 'e', nearest, nearest.pos, enemies);
        }
      }
    }
    if (this.ready(unit, 'q')) {
      const sp = this.activeSpell(unit, 'q');
      if (sp) {
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ally') {
          if (low) this.cast(unit, 'q', low, low.pos, enemies);
        } else if (tk === 'ground') {
          if (low) this.cast(unit, 'q', low, low.pos, enemies);
        } else if (tk === 'self') {
          if (close.length) this.cast(unit, 'q', unit, unit.pos, enemies);
        } else if (nearest && close.length && dist(nearest.pos, unit.pos) <= range) {
          this.cast(unit, 'q', nearest, nearest.pos, enemies);
        }
      }
    }
    if (this.ready(unit, 'w') && close.length) {
      const sp = this.activeSpell(unit, 'w');
      if (sp) {
        const tk = targetKind(sp);
        const range = rangeOf(sp);
        if (tk === 'ally' && low) this.cast(unit, 'w', low, low.pos, enemies);
        else if (tk === 'ground') {
          if (low) this.cast(unit, 'w', low, low.pos, enemies);
          else this.cast(unit, 'w', null, unit.pos, enemies);
        } else if (tk === 'self') this.cast(unit, 'w', unit, unit.pos, enemies);
        else if (nearest && dist(nearest.pos, unit.pos) <= range) this.cast(unit, 'w', nearest, nearest.pos, enemies);
      }
    }
    let dest = { x: allyCenter.x + (this.team === 0 ? -3.2 : 3.2), y: allyCenter.y };
    if (nearest && dist(nearest.pos, unit.pos) < 5.5) {
      const away = norm(sub(unit.pos, nearest.pos));
      dest = { x: allyCenter.x + away.x * 4.8, y: allyCenter.y + away.y * 4.8 };
    }
    this.orderMove(unit, w.clampToMap(dest), false);
  }
}
