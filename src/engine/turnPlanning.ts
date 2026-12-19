import type { Command, TeamId, UnitState } from './types';
import type { World } from './world';

/** Duración simulada de un turno WEGO (40 ticks × 0,05 s). */
export const TURN_DURATION_SECONDS = 2.0;

export const PRIMARY_ORDER_TYPES = new Set(['move', 'attackMove', 'attack']);

/** Distancia máxima que una unidad puede recorrer en un turno (velocidad efectiva × 2,0 s). */
export function turnMoveRange(world: World, unitIdOrUnit: string | UnitState): number {
  const unit = typeof unitIdOrUnit === 'string' ? world.get(unitIdOrUnit) : unitIdOrUnit;
  if (!unit) return 0;
  return world.getMoveSpeed(unit) * TURN_DURATION_SECONDS;
}

/**
 * Coloca/actualiza una orden en la cola de planificación de un turno.
 *
 * Reglas (una acción por unidad y turno):
 * - Cada unidad solo puede tener UNA orden por turno: mover, atacar, atacar-mover,
 *   lanzar una habilidad, parar o mantener.
 * - Cualquier orden nueva para una unidad sustituye por completo su orden anterior
 *   (incluidas habilidades ya preparadas). No se pueden encadenar dos habilidades
 *   ni combinar movimiento y lanzamiento en el mismo turno.
 * - Las órdenes de movimiento/ataque-movimiento se limitan al rango de movimiento
 *   de cada unidad en el turno y se guardan por unidad para que unidades con
 *   distinta velocidad tengan cada una su propio destino válido.
 * - Parar/mantener retiran la orden previa de esas unidades (no añaden una nueva).
 */
export function planTurnCommand(
  world: World,
  queue: Command[],
  partial: Omit<Command, 'tick' | 'player'>,
  player: TeamId,
): Command[] {
  if (partial.type === 'stance' || partial.type === 'priority') {
    return [...queue, { ...partial, tick: 0, player }];
  }
  if (partial.type === 'behavior') {
    // Las órdenes de comportamiento no consumen la acción y se aplican en orden.
    return [...queue, { ...partial, tick: 0, player }];
  }
  if (partial.type === 'stop' || partial.type === 'hold') {
    return queue.filter((c) => c.type === 'stance' || c.type === 'priority' || c.type === 'behavior' || !c.unitIds.some((id) => partial.unitIds.includes(id)));
  }
  if (!PRIMARY_ORDER_TYPES.has(partial.type) && partial.type !== 'cast') {
    return queue;
  }
  const affected = new Set(partial.unitIds);
  // Una nueva acción sustituye cualquier orden anterior de las unidades afectadas;
  // las órdenes tácticas (postura/prioridad/comportamiento) no consumen la acción del turno.
  const baseNext = queue.filter((c) => c.type === 'stance' || c.type === 'priority' || c.type === 'behavior' || !c.unitIds.some((id) => affected.has(id)));
  const liveUnits = partial.unitIds.map((id) => world.get(id)).filter((u): u is UnitState => !!u && u.alive && u.team === player);
  const formation = (partial.type === 'move' || partial.type === 'attackMove') && partial.pos && liveUnits.length > 1
    ? world.formationTargets(liveUnits, partial.pos)
    : null;
  for (const unit of liveUnits) {
    const cmd: Command = { ...partial, unitIds: [unit.id], tick: 0, player };
    if ((partial.type === 'move' || partial.type === 'attackMove') && partial.pos) {
      cmd.pos = world.clampMoveOrder(unit, formation?.get(unit.id) ?? partial.pos, turnMoveRange(world, unit));
    }
    baseNext.push(cmd);
  }
  return baseNext;
}

/**
 * Normaliza las órdenes de la IA para un turno: garantiza una sola orden por unidad
 * (la última recibida gana) y limita los destinos de movimiento al rango por turno.
 */
export function clampTurnOrders(world: World, commands: Command[]): Command[] {
  const byUnit = new Map<string, Command>();
  const nonActions: Command[] = [];
  for (const c of commands) {
    if (c.type === 'behavior' || c.type === 'stance' || c.type === 'priority') { nonActions.push({ ...c }); continue; }
    if (c.type === 'stop' || c.type === 'hold') {
      for (const id of c.unitIds) byUnit.delete(id);
      for (let i = nonActions.length - 1; i >= 0; i--) {
        if (nonActions[i].type !== 'behavior' && nonActions[i].unitIds.some((uid) => c.unitIds.includes(uid))) nonActions.splice(i, 1);
      }
      continue;
    }
    if (!PRIMARY_ORDER_TYPES.has(c.type) && c.type !== 'cast') continue;
    for (const id of c.unitIds) {
      const unit = world.get(id);
      if (!unit || !unit.alive || unit.team !== c.player) continue;
      let cmd: Command = { ...c, unitIds: [id] };
      if ((c.type === 'move' || c.type === 'attackMove') && c.pos) {
        cmd = { ...cmd, pos: world.clampMoveOrder(unit, c.pos, turnMoveRange(world, unit)) };
      }
      byUnit.set(id, cmd);
    }
  }
  return [...nonActions, ...byUnit.values()];
}

/**
 * Comprueba que una lista de órdenes de turno respeta una acción por unidad.
 * Devuelve los IDs de unidad que aparecen más de una vez (vacío si es válida).
 */
export function duplicateTurnUnits(commands: Command[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const c of commands) {
    if (c.type === 'stop' || c.type === 'hold' || c.type === 'stance' || c.type === 'priority' || c.type === 'behavior') continue;
    for (const id of c.unitIds) {
      if (seen.has(id)) dup.add(id);
      seen.add(id);
    }
  }
  return [...dup];
}
