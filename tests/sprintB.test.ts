import { describe, expect, it } from 'vitest';
import { items } from '../src/data';
import { presetTeam } from '../src/engine/presets';
import { findPath, segmentClear, NAV_CELL } from '../src/engine/navigation';
import { World } from '../src/engine/world';
import { runAiBattle } from './helpers';
import { clampTurnOrders, planTurnCommand } from '../src/engine/turnPlanning';

function quietWorld(): World {
  const w = new World({
    mode: '5v5', mapId: 'highland-crossing', seed: 7, maxDuration: 60,
    teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') },
  });
  // Todas las unidades en hold y alejadas para pruebas de movimiento/cola.
  for (const u of w.units) { u.order = 'hold'; u.moveTarget = null; u.attackTargetId = null; }
  return w;
}

function advance(w: World, ticks: number) {
  for (let i = 0; i < ticks; i++) w.step(0.05);
}

describe('Sprint B: pathfinding, formación y cola de órdenes', () => {
  it('calcula rutas alrededor de obstáculos y una unidad rodea la roca central sin atravesarla', () => {
    const w = quietWorld();
    const hero = w.units[0];
    const enemy = w.units[5];
    hero.pos = { x: 14, y: 13 };
    enemy.pos = { x: 35, y: 24 };
    const map = w.map;
    const target = { x: 24, y: 13 };
    const path = findPath(map, hero.pos, target, hero.radius);
    expect(path).toBeTruthy();
    expect((path ?? []).length).toBeGreaterThan(1);
    let prev = hero.pos;
    for (const p of path ?? []) {
      expect(segmentClear(prev, p, map.obstacles, Math.max(0.05, hero.radius - 0.03)), 'segmento libre de obstáculos').toBe(true);
      prev = p;
    }
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: target });
    expect(hero.order).toBe('move');
    advance(w, 160);
    expect(Math.hypot(hero.pos.x - target.x, hero.pos.y - target.y)).toBeLessThan(0.4);
    for (const o of map.obstacles) expect(Math.hypot(hero.pos.x - o.x, hero.pos.y - o.y)).toBeGreaterThanOrEqual(o.r + hero.radius - 0.04);
    expect(NAV_CELL).toBeGreaterThan(0.2);
  });

  it('una orden de movimiento en grupo despliega formación con destinos distintos y válidos', () => {
    const w = quietWorld();
    const group = w.units.filter((u) => u.team === 0);
    group.forEach((u, i) => { u.pos = { x: 8, y: 9.5 + i * 1.2 }; });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: group.map((u) => u.id), pos: { x: 28, y: 22 } });
    const targets = group.map((u) => u.moveTarget!);
    expect(targets.every(Boolean)).toBe(true);
    for (let i = 0; i < targets.length; i++) {
      for (let j = i + 1; j < targets.length; j++) {
        expect(Math.hypot(targets[i].x - targets[j].x, targets[i].y - targets[j].y)).toBeGreaterThan(1.0);
      }
      for (const o of w.map.obstacles) expect(Math.hypot(targets[i].x - o.x, targets[i].y - o.y)).toBeGreaterThanOrEqual(o.r + group[i].radius - 0.02);
      expect(targets[i].x).toBeGreaterThan(0.5); expect(targets[i].x).toBeLessThan(w.map.width - 0.5);
      expect(targets[i].y).toBeGreaterThan(0.5); expect(targets[i].y).toBeLessThan(w.map.height - 0.5);
    }
    advance(w, 12);
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        expect(Math.hypot(group[i].pos.x - group[j].pos.x, group[i].pos.y - group[j].pos.y)).toBeGreaterThan(group[i].radius + group[j].radius - 0.1);
      }
    }
  });

  it('la cola con Mayús ejecuta mover → mover y mover → lanzar, y se cancela con S o una orden nueva', () => {
    const w = quietWorld();
    const hero = w.units[0];
    const enemy = w.units[5];
    hero.pos = { x: 6, y: 22 };
    enemy.pos = { x: 35, y: 23 };
    const t1 = { x: 10, y: 22 };
    const t2 = { x: 14, y: 22 };
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t1 });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t2, queue: true });
    expect(hero.orderQueue?.length).toBe(1);
    expect(hero.orderQueue![0].pos).toEqual(t2);
    advance(w, 90);
    expect(hero.orderQueue?.length ?? 0).toBe(0);
    expect(Math.hypot(hero.pos.x - t2.x, hero.pos.y - t2.y)).toBeLessThan(0.3);

    // Cancelar con stop (tecla S) vacía la cola y detiene la unidad.
    hero.pos = { x: 6, y: 22 };
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t1 });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t2, queue: true });
    expect(hero.orderQueue?.length).toBe(1);
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'stop', unitIds: [hero.id] });
    expect(hero.orderQueue?.length ?? 0).toBe(0);
    advance(w, 5);
    expect(Math.hypot(hero.pos.x - 6, hero.pos.y - 22)).toBeLessThan(0.8);

    // Una orden normal nueva sustituye a la cola pendiente.
    hero.pos = { x: 6, y: 22 };
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t1 });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t2, queue: true });
    const t3 = { x: 8, y: 24 };
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: t3 });
    expect(hero.orderQueue?.length ?? 0).toBe(0);
    expect(hero.moveTarget).toEqual(t3);

    // Encolar una habilidad después de moverse: al llegar se lanza la poción.
    hero.pos = { x: 6, y: 22 };
    hero.order = 'idle';
    hero.attackTargetId = null;
    hero.abilities.potion!.cooldown.remaining = 0;
    const beforeStatuses = hero.statuses.length;
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: { x: 8.5, y: 22 } });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'cast', unitIds: [hero.id], abilityKey: 'potion', pos: { x: 8.5, y: 22 }, targetUnitId: hero.id, queue: true });
    expect(hero.orderQueue?.length).toBe(1);
    advance(w, 55);
    expect(hero.orderQueue?.length ?? 0).toBe(0);
    expect(hero.abilities.potion!.cooldown.remaining).toBeGreaterThan(1);
    expect(hero.statuses.length).toBeGreaterThanOrEqual(beforeStatuses);
  });

  it('las órdenes tácticas de turno no consumen la acción y respetan la cola al normalizar', () => {
    const w = quietWorld();
    const hero = w.units[0];
    let q = planTurnCommand(w, [], { type: 'stance', unitIds: [hero.id], stance: 'aggressive' }, 0);
    q = planTurnCommand(w, q, { type: 'priority', unitIds: [hero.id], priority: 'healer' }, 0);
    q = planTurnCommand(w, q, { type: 'move', unitIds: [hero.id], pos: { x: 12, y: 12 } }, 0);
    q = planTurnCommand(w, q, { type: 'cast', unitIds: [hero.id], abilityKey: 'potion', pos: hero.pos, targetUnitId: hero.id }, 0);
    expect(q.filter((c) => c.type === 'stance').length).toBe(1);
    expect(q.filter((c) => c.type === 'priority').length).toBe(1);
    expect(q.filter((c) => c.type === 'move').length).toBe(0);
    expect(q.filter((c) => c.type === 'cast').length).toBe(1);
    const norm = clampTurnOrders(w, [...q, { tick: 0, player: 0, type: 'stance', unitIds: [hero.id], stance: 'hold' }]);
    expect(norm.filter((c) => c.type === 'stance').length).toBe(2);
    expect(norm.filter((c) => c.type === 'cast').length).toBe(1);
  });
});

describe('Sprint B: posturas, prioridades de objetivo y audio procedural', () => {
  function tacticalWorld() {
    const w = quietWorld();
    const a = w.units[0];
    const teamB = w.units.filter((u) => u.team === 1);
    const nearest = teamB[0];
    const healer = teamB.find((u) => items.weapons[u.build.weapon]?.branch === 'holystaff')!;
    const low = teamB.find((u) => u !== nearest && u !== healer)!;
    a.pos = { x: 9, y: 23 };
    nearest.pos = { x: 13.2, y: 23 };
    healer.pos = { x: 16, y: 23 };
    low.pos = { x: 14, y: 22.4 };
    low.hp = low.stats.maxHealth * 0.2;
    for (const u of teamB) { u.order = 'hold'; u.moveTarget = null; u.attackTargetId = null; u.autoAttackCooldown = 999; }
    a.order = 'idle'; a.moveTarget = null; a.attackTargetId = null; a.stance = 'defensive'; a.targetPriority = 'nearest';
    return { w, a, nearest, healer, low };
  }

  it('la postura defensiva no persigue fuera de rango y la agresiva adquiere y persigue', () => {
    const { w, a, nearest } = tacticalWorld();
    w.step(0.05);
    expect(a.attackTargetId).toBeNull();
    const before = { ...a.pos };
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'stance', unitIds: [a.id], stance: 'aggressive' });
    expect(a.stance).toBe('aggressive');
    advance(w, 10);
    expect(a.attackTargetId).toBe(nearest.id);
    const d0 = Math.hypot(before.x - nearest.pos.x, before.y - nearest.pos.y);
    const d1 = Math.hypot(a.pos.x - nearest.pos.x, a.pos.y - nearest.pos.y);
    expect(d1).toBeLessThan(d0);
    // Volver a defensiva olvida el objetivo automático.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'stance', unitIds: [a.id], stance: 'hold' });
    w.step(0.05);
    expect(a.attackTargetId).toBeNull();
  });

  it('las prioridades eligen más cercano, menos salud, sanador y jefe/héroe', () => {
    const { w, a, nearest, healer, low } = tacticalWorld();
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'stance', unitIds: [a.id], stance: 'aggressive' });
    w.step(0.05);
    expect(a.attackTargetId).toBe(nearest.id);
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'priority', unitIds: [a.id], priority: 'healer' });
    w.step(0.05);
    expect(a.attackTargetId).toBe(healer.id);
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'priority', unitIds: [a.id], priority: 'lowestHp' });
    w.step(0.05);
    expect(a.attackTargetId).toBe(low.id);
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'priority', unitIds: [a.id], priority: 'nearest' });
    w.step(0.05);
    // Tras los mini-movimientos, el más cercano sigue siendo el inicial.
    expect(a.attackTargetId).toBe(nearest.id);
    healer.isBoss = true;
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'priority', unitIds: [a.id], priority: 'boss' });
    w.step(0.05);
    expect(a.attackTargetId).toBe(healer.id);
    healer.isBoss = false;
    nearest.statsTotals.damageDealt = 99999;
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'priority', unitIds: [a.id], priority: 'boss' });
    w.step(0.05);
    expect(a.attackTargetId).toBe(nearest.id);
    // La prioridad queda registrada en las órdenes (replays/online).
    expect(w.recordedCommands.some((c) => c.type === 'priority' && c.priority === 'boss')).toBe(true);
  });

  it('emite señales de audio procedural coherentes sin alterar la simulación', () => {
    const w = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 2026, 30);
    const kinds = new Set(w.sfx.map((c) => c.kind));
    expect(w.sfx.length).toBeGreaterThan(0);
    expect(kinds.has('hit')).toBe(true);
    expect([...kinds].some((k) => k.startsWith('cast_'))).toBe(true);
    expect(kinds.has('finish')).toBe(true);
    // Las señales son solo de UI: dos mundos con la misma semilla tienen el mismo estado de combate.
    const w2 = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 2026, 30);
    expect(w.playerSummaries()).toEqual(w2.playerSummaries());
    expect(w.sfx.length).toBe(w2.sfx.length);
  });
});
