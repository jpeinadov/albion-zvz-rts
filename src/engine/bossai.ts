import { bossThinkInterval } from './bosses';
import { getSpell, rangeOf, targetKind, type TargetKind } from './spellmath';
import type { AbilityKey, Command, TeamId, UnitState, Vec2 } from './types';
import type { World } from './world';
import { dist, num } from './util';

const BOSS_KEYS: AbilityKey[] = ['q', 'w', 'e', 'armor', 'head', 'shoes', 'potion'];

interface BossBrain {
  nextCast: number;
  nextOrder: number;
}

/**
 * IA de jefes y monstruos PvE:
 * - elige objetivos enemigos dentro del alcance de cada habilidad;
 * - para habilidades de suelo agrupa objetivos alrededor del jugador con más aliados cercanos;
 * - las de objetivo propio/aliado se lanzan sobre el jefe;
 * - mantiene la orden de ataque para que el autoataque funcione si el jefe tiene ataque físico/mágico.
 *
 * Funciona en tiempo real (tick) y en modo por turnos (planTurn), devolviendo
 * comandos que el mundo aplica igual que los de cualquier unidad.
 */
export class BossAIController {
  readonly team: TeamId;
  private world: World;
  private planMode: boolean;
  private buffer: Command[] = [];
  private brains = new Map<string, BossBrain>();
  readonly thinkInterval = 0.4;

  constructor(team: TeamId, world: World, opts: { plan?: boolean } = {}) {
    this.team = team;
    this.world = world;
    this.planMode = !!opts.plan;
  }

  private emit(cmd: Omit<Command, 'tick' | 'player'>): void {
    const full: Command = { ...cmd, tick: this.world.tick, player: this.team };
    if (this.planMode) {
      this.buffer.push(full);
      return;
    }
    this.world.applyCommand(this.team, full);
  }

  private bosses(): UnitState[] {
    return this.world.units.filter((u) => u.alive && u.team === this.team && u.isBoss);
  }

  private enemies(team: TeamId): UnitState[] {
    return this.world.units.filter((u) => this.world.isTargetable(u) && u.team !== team && !u.isBoss);
  }

  private targetCluster(boss: UnitState, enemies: UnitState[], range: number): UnitState | null {
    let best: UnitState | null = null;
    let bestScore = -Infinity;
    for (const e of enemies) {
      if (dist(e.pos, boss.pos) > range + 1.5) continue;
      let neighbors = 0;
      for (const o of enemies) if (dist(o.pos, e.pos) <= 5) neighbors++;
      const score = neighbors * 10 - (e.hp / this.world.effectiveMaxHealth(e));
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (best) return best;
    // Si nadie está en rango, usar el más cercano para que el comando se recorte/alinee al alcance.
    let near: UnitState | null = null;
    let nearD = Infinity;
    for (const e of enemies) {
      const d = dist(e.pos, boss.pos);
      if (d < nearD) { nearD = d; near = e; }
    }
    return near;
  }

  private pickTarget(boss: UnitState, tk: TargetKind, range: number, enemies: UnitState[]): UnitState | null {
    if (tk === 'self' || tk === 'ally') return boss;
    if (tk === 'ground') return this.targetCluster(boss, enemies, Math.max(range, 1));
    // Objetivo enemigo: preferir el que esté en rango y con menos salud relativa.
    let best: UnitState | null = null;
    let bestScore = Infinity;
    for (const e of enemies) {
      const d = dist(e.pos, boss.pos);
      if (range > 0 && d > range + e.radius + 1.5) continue;
      const frac = e.hp / this.world.effectiveMaxHealth(e);
      const score = frac * 100 + d * 0.15;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    if (best) return best;
    // Fuera de rango: el más cercano (el lanzamiento fallará sin coste si no llega).
    let near: UnitState | null = null;
    let nearD = Infinity;
    for (const e of enemies) {
      const d = dist(e.pos, boss.pos);
      if (d < nearD) { nearD = d; near = e; }
    }
    return near;
  }

  private tryCastAbility(boss: UnitState, key: AbilityKey, enemies: UnitState[]): boolean {
    const ab = boss.abilities[key];
    if (!ab || !ab.spellId) return false;
    if (ab.cooldown.remaining > 0.05) return false;
    const sp = getSpell(ab.spellId);
    if (!sp) return false;
    if (boss.casting) return false;
    const cost = num(sp.energyusage, 0) * (1 - this.world.getEnergyCostReduction(boss));
    if (boss.energy + 1 < cost) return false;
    const tk = targetKind(sp);
    const range = rangeOf(sp);
    const target = this.pickTarget(boss, tk, range, enemies);
    if (!target) return false;
    // Validación local de rango para no enviar órdenes que se cancelarían solas.
    if (tk === 'enemy') {
      if (range > 0 && dist(target.pos, boss.pos) > range + target.radius + 1.5) return false;
    }
    if (tk === 'ground') {
      const desired = range <= 1.2 ? boss.pos : target.pos;
      if (range > 1.2 && dist(desired, boss.pos) > range + 1.0) return false;
    }
    const pos: Vec2 = tk === 'self' || tk === 'ally' ? boss.pos : (range <= 1.2 && tk === 'ground' ? boss.pos : target.pos);
    this.emit({
      type: 'cast', unitIds: [boss.id], abilityKey: key, pos,
      targetUnitId: tk === 'enemy' || tk === 'ally' || tk === 'self' ? target.id : undefined,
    });
    return true;
  }

  private orderAutoAttack(boss: UnitState, enemies: UnitState[]): void {
    if (boss.stats.attackDamage <= 0) return;
    let nearest: UnitState | null = null;
    let nearestD = Infinity;
    for (const e of enemies) {
      const d = dist(e.pos, boss.pos);
      if (d < nearestD) { nearestD = d; nearest = e; }
    }
    if (!nearest) return;
    this.emit({ type: 'attack', unitIds: [boss.id], targetUnitId: nearest.id });
  }

  tick(): void {
    const w = this.world;
    if (w.result) return;
    for (const boss of this.bosses()) {
      let brain = this.brains.get(boss.id);
      if (!brain) { brain = { nextCast: w.time + 0.45, nextOrder: w.time + 0.25 }; this.brains.set(boss.id, brain); }
      const enemies = this.enemies(boss.team);
      if (!enemies.length) continue;
      if (w.time >= brain.nextCast) {
        brain.nextCast = w.time + bossThinkInterval(boss.bossPhase ?? 1);
        if (!boss.casting) {
          // Como máximo una habilidad por tick de decisión (el Mundo además bloquea
          // dos lanzamientos de la misma unidad en el mismo tick).
          for (const key of BOSS_KEYS) {
            if (this.tryCastAbility(boss, key, enemies)) break;
          }
        }
      }
      if (w.time >= brain.nextOrder) {
        brain.nextOrder = w.time + 0.9;
        if (!boss.casting) this.orderAutoAttack(boss, enemies);
      }
    }
  }

  planTurn(): Command[] {
    this.buffer = [];
    const w = this.world;
    if (w.result) return [];
    const wasPlan = this.planMode;
    this.planMode = true;
    for (const boss of this.bosses()) {
      const enemies = this.enemies(boss.team);
      if (!enemies.length) continue;
      // Si sigue casteando/canalizando desde el turno anterior, no prepara una nueva
      // acción (emitir una orden de ataque/movimiento cancelaría su casteo).
      if (boss.casting) continue;
      // Una sola acción por turno: o una habilidad, o la orden de ataque.
      let acted = false;
      for (const key of BOSS_KEYS) {
        if (this.tryCastAbility(boss, key, enemies)) { acted = true; break; }
      }
      if (!acted) this.orderAutoAttack(boss, enemies);
    }
    const out = this.buffer.slice();
    this.buffer = [];
    this.planMode = wasPlan;
    return out;
  }
}
