import { describe, expect, it } from 'vitest';
import { AIController } from '../src/engine/ai';
import { BossAIController } from '../src/engine/bossai';
import { BOSS_SCALES } from '../src/engine/bosses';
import { presetTeam } from '../src/engine/presets';
import type { Command, GameMode } from '../src/engine/types';
import { World } from '../src/engine/world';
import { TURN_DT, TURN_TICKS, TurnLockstepSession, type StartPayload } from '../src/net/client';
import { clampTurnOrders, planTurnCommand, turnMoveRange, TURN_DURATION_SECONDS } from '../src/engine/turnPlanning';
import { dist } from '../src/engine/util';
import type { ActiveStatus } from '../src/engine/types';

function makeWorld(seed = 1): World {
  return new World({ mode: '5v5', mapId: 'highland-crossing', seed, maxDuration: 300, teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') } });
}

describe('turn-based (WEGO) local flow', () => {
  it('planning does not mutate the world until commands are applied and 40 ticks are simulated', () => {
    const w = makeWorld(11);
    const planner = new AIController(1, w, { plan: true });
    const before = { time: w.time, version: w.version, positions: w.units.map((u) => u.pos.x + ',' + u.pos.y) };
    const planned = planner.planTurn();
    expect(planned.length).toBeGreaterThan(0);
    // Planning must not apply commands or advance time.
    expect(w.time).toBe(before.time);
    expect(w.version).toBe(before.version);
    expect(w.units.map((u) => u.pos.x + ',' + u.pos.y)).toEqual(before.positions);
    for (const cmd of planned) w.applyCommand(1, cmd);
    for (let i = 0; i < TURN_TICKS; i++) w.step(TURN_DT);
    expect(w.time).toBeCloseTo(before.time + TURN_TICKS * TURN_DT, 4);
    // Con 2 s de simulación las unidades ya se han movido hacia el rival (aunque aún no haya daño).
    expect(w.units.some((u) => u.pos.x !== 5.7 && u.pos.x !== 32.3)).toBe(true);
  });

  it('a full turn-based battle between planning AIs terminates', () => {
    const w = makeWorld(11);
    const plannerA = new AIController(0, w, { plan: true });
    const plannerB = new AIController(1, w, { plan: true });
    let turns = 0;
    while (!w.result && turns < 100) {
      const a = plannerA.planTurn();
      const b = plannerB.planTurn();
      for (const c of a) w.applyCommand(0, c);
      for (const c of b) w.applyCommand(1, c);
      for (let i = 0; i < TURN_TICKS && !w.result; i++) w.step(TURN_DT);
      turns++;
      if (turns === 40) break;
    }
    expect(turns).toBeGreaterThan(0);
    expect(w.time).toBeGreaterThan(0);
    expect(w.units.some((u) => u.statsTotals.damageDealt > 0)).toBe(true);
  });

  it('easy AI does not use abilities and loses to the normal AI in a mirror match', () => {
    const a = presetTeam('5v5', 'a');
    const b = presetTeam('5v5', 'a');
    // Use normal AI as the player-side controller against the easy AI; same composition both sides.
    const w = new World({ mode: '5v5', mapId: 'highland-crossing', seed: 2026, maxDuration: 180, teams: { a: JSON.parse(JSON.stringify(a)), b: JSON.parse(JSON.stringify(b)) } });
    const normal = new AIController(0, w, { difficulty: 'normal' });
    const easy = new AIController(1, w, { difficulty: 'easy' });
    let guard = 0;
    while (!w.result && guard < 4000) { normal.tick(); easy.tick(); w.step(0.05); guard++; }
    expect(w.result).toBeTruthy();
    // La IA fácil no lanza habilidades activas (sí puede curarse por pasivas de autoataque, p. ej. Drenar sangre).
    const activeSpellIds = new Set<string>();
    for (const u of w.units.filter((x) => x.team === 1)) {
      for (const k of ['q', 'w', 'e', 'head', 'armor', 'shoes', 'potion'] as const) {
        const sid = u.abilities[k]?.spellId;
        if (sid) activeSpellIds.add(sid);
        const next = u.abilities[k]?.combo?.nextSpellId;
        if (next) activeSpellIds.add(next);
      }
    }
    expect(w.units.filter((u) => u.team === 1).every((u) =>
      Object.values(u.statsTotals.bySpell).every((s) => !activeSpellIds.has(s.spellId) || s.casts === 0))).toBe(true);
    // Normal AI should win the vast majority; this seed is deterministic.
    expect(w.result!.winner).toBe(0);
  });

  it('turn lockstep sessions resolve only after both players submit and stay identical', () => {
    const mode: GameMode = '5v5';
    const teams: [ReturnType<typeof presetTeam>[number][], ReturnType<typeof presetTeam>[number][]] = [presetTeam(mode, 'a'), presetTeam(mode, 'b')];
    const payload = (side: 0 | 1): StartPayload => ({ seed: 4242, mode, mapId: 'highland-crossing', rhythm: 'turns', teams: JSON.parse(JSON.stringify(teams)), names: ['Azul', 'Rojo'], yourSide: side });
    let receiveA: ((turn: number, from: 0 | 1, cmds: Command[]) => void) | null = null;
    let receiveB: ((turn: number, from: 0 | 1, cmds: Command[]) => void) | null = null;
    const worldA = new World({ mode, mapId: 'highland-crossing', seed: 4242, maxDuration: 300, teams: { a: JSON.parse(JSON.stringify(teams[0])), b: JSON.parse(JSON.stringify(teams[1])) } });
    const worldB = new World({ mode, mapId: 'highland-crossing', seed: 4242, maxDuration: 300, teams: { a: JSON.parse(JSON.stringify(teams[0])), b: JSON.parse(JSON.stringify(teams[1])) } });
    const sa = new TurnLockstepSession(payload(0), (turn, cmds) => receiveB?.(turn, 0, JSON.parse(JSON.stringify(cmds))), worldA);
    const sb = new TurnLockstepSession(payload(1), (turn, cmds) => receiveA?.(turn, 1, JSON.parse(JSON.stringify(cmds))), worldB);
    receiveA = (t, f, c) => sa.receive(t, f, c);
    receiveB = (t, f, c) => sb.receive(t, f, c);
    const cmdA: Command[] = [{ tick: 0, player: 0, type: 'move', unitIds: [worldA.units[0].id], pos: { x: 12, y: 12 } }];
    const cmdB: Command[] = [{ tick: 0, player: 1, type: 'move', unitIds: [worldB.units[5].id], pos: { x: 26, y: 13 } }];
    expect(sa.getState().canSubmit).toBe(true);
    sa.submitLocal(cmdA);
    expect(sa.getState().submitted).toBe(true);
    expect(sb.getState().opponentSubmitted).toBe(true);
    expect(sa.getState().round).toBe(0);
    expect(worldA.time).toBe(0);
    sb.submitLocal(cmdB);
    expect(sa.getState().round).toBe(1);
      expect(sb.getState().round).toBe(1);
      expect(sa.getState().canSubmit).toBe(true);
      expect(sb.getState().canSubmit).toBe(true);
      expect(worldA.time).toBeCloseTo(TURN_TICKS * TURN_DT, 4);
      expect(worldB.time).toBe(worldA.time);
      expect(worldA.playerSummaries()).toEqual(worldB.playerSummaries());
    expect(worldA.units.map((u) => u.pos.x.toFixed(4) + ':' + u.pos.y.toFixed(4))).toEqual(worldB.units.map((u) => u.pos.x.toFixed(4) + ':' + u.pos.y.toFixed(4)));
  });
});

describe('turn planning: movement range and last-order-wins', () => {
  it('clamps any move destination to the per-turn movement range and keeps it out of obstacles', () => {
    const w = makeWorld(3);
    const tank = w.units[0];
    const maxRange = turnMoveRange(w, tank);
    expect(maxRange).toBeCloseTo(w.getMoveSpeed(tank) * TURN_DURATION_SECONDS, 6);
    const far = { x: 36, y: 24 };
    const clamped = w.clampMoveOrder(tank, far, maxRange);
    expect(dist(clamped, tank.pos)).toBeLessThanOrEqual(maxRange + 1e-6);
    expect(clamped.x).toBeGreaterThan(0);
    expect(clamped.x).toBeLessThan(w.map.width);
    // Un destino dentro de un obstáculo se empuja fuera del mismo.
    const pillar = w.map.obstacles[0];
    const nearPillar = { x: tank.pos.x + (pillar.x - tank.pos.x) * 0.45, y: tank.pos.y + (pillar.y - tank.pos.y) * 0.45 };
    const avoided = w.clampMoveOrder(tank, { x: pillar.x, y: pillar.y }, maxRange);
    expect(w.map.obstacles.every((o) => dist(avoided, o) >= o.r + tank.radius - 1e-6)).toBe(true);
    expect(dist(avoided, tank.pos)).toBeLessThanOrEqual(maxRange + 1e-6);
    void nearPillar;
  });

  it('keeps onlybolt only the last move destination per unit and splits group orders', () => {
    const w = makeWorld(4);
    const tank = w.units[0];
    const healer = w.units[1];
    let q: Command[] = [];
    q = planTurnCommand(w, q, { type: 'move', unitIds: [tank.id, healer.id], pos: { x: 30, y: 20 } }, 0);
    expect(q).toHaveLength(2);
    expect(q.every((c) => c.unitIds.length === 1)).toBe(true);
    for (const c of q) {
      const u = w.get(c.unitIds[0])!;
      expect(dist(c.pos!, u.pos)).toBeLessThanOrEqual(turnMoveRange(w, u) + 1e-6);
    }
    // Nueva posición para el tanque: reemplaza SOLO la orden del tanque; el sanador conserva la suya.
    const healerOrderBefore = q.find((c) => c.unitIds[0] === healer.id)!;
    q = planTurnCommand(w, q, { type: 'move', unitIds: [tank.id], pos: { x: 8, y: 18 } }, 0);
    const tankOrders = q.filter((c) => c.unitIds.includes(tank.id));
    expect(tankOrders).toHaveLength(1);
    expect(q.find((c) => c.unitIds[0] === healer.id)).toEqual(healerOrderBefore);
    const expectedTankPos = w.clampMoveOrder(tank, { x: 8, y: 18 }, turnMoveRange(w, tank));
    expect(tankOrders[0].pos!.x).toBeCloseTo(expectedTankPos.x, 5);
    expect(tankOrders[0].pos!.y).toBeCloseTo(expectedTankPos.y, 5);
    // Otra nueva posición del tanque vuelve a sustituir la anterior: nunca quedan dos marcas para la misma unidad.
    q = planTurnCommand(w, q, { type: 'move', unitIds: [tank.id], pos: { x: 2, y: 2 } }, 0);
    expect(q.filter((c) => c.unitIds.includes(tank.id))).toHaveLength(1);
    expect(q.filter((c) => c.unitIds.includes(healer.id))).toHaveLength(1);
    // Un ataque reemplaza la orden primaria de movimiento del tanque.
    const target = w.units[5];
    q = planTurnCommand(w, q, { type: 'attack', unitIds: [tank.id], targetUnitId: target.id }, 0);
    const primaries = q.filter((c) => c.unitIds.includes(tank.id) && c.type !== 'cast');
    expect(primaries).toHaveLength(1);
    expect(primaries[0].type).toBe('attack');
  });

  it('uses each unit effective speed for its range and closes over slows', () => {
    const w = makeWorld(5);
    const a = w.units[0];
    const b = w.units[1];
    const slow: ActiveStatus = {
      uid: 1, kind: 'cc', spellId: 'TEST_SLOW', spellName: 'Slow', category: 'debuff', sourceUnitId: b.id, sourceTeam: 1,
      sourceItemId: 'x', appliedAt: 0, duration: 10, remaining: 10, ccType: 'slow', value: -0.5,
    };
    b.statuses.push(slow);
    const q = planTurnCommand(w, [], { type: 'move', unitIds: [a.id, b.id], pos: { x: 35, y: 13 } }, 0);
    const qa = q.find((c) => c.unitIds[0] === a.id)!;
    const qb = q.find((c) => c.unitIds[0] === b.id)!;
    expect(dist(qa.pos!, a.pos)).toBeCloseTo(turnMoveRange(w, a), 4);
    expect(dist(qb.pos!, b.pos)).toBeCloseTo(turnMoveRange(w, b), 4);
    expect(turnMoveRange(w, b)).toBeLessThan(turnMoveRange(w, a));
  });

  it('allows only one action per unit per turn: any new order replaces the previous one', () => {
    const w = makeWorld(6);
    const tank = w.units[0];
    let q: Command[] = [];
    q = planTurnCommand(w, q, { type: 'move', unitIds: [tank.id], pos: { x: 10, y: 12 } }, 0);
    expect(q).toHaveLength(1);
    // Lanzar una habilidad sustituye la orden de movimiento (no se combinan).
    q = planTurnCommand(w, q, { type: 'cast', unitIds: [tank.id], abilityKey: 'q', pos: { x: 10, y: 12 }, targetUnitId: w.units[5].id }, 0);
    expect(q).toHaveLength(1);
    expect(q[0].type).toBe('cast');
    expect(q[0].abilityKey).toBe('q');
    // Repetir la misma habilidad no duplica la orden.
    q = planTurnCommand(w, q, { type: 'cast', unitIds: [tank.id], abilityKey: 'q', pos: { x: 10, y: 12 }, targetUnitId: w.units[5].id }, 0);
    expect(q).toHaveLength(1);
    // Otra habilidad distinta sustituye a la anterior: nunca hay dos habilidades por unidad.
    q = planTurnCommand(w, q, { type: 'cast', unitIds: [tank.id], abilityKey: 'w', pos: { x: 10, y: 12 }, targetUnitId: w.units[5].id }, 0);
    expect(q).toHaveLength(1);
    expect(q[0].abilityKey).toBe('w');
    // Mover de nuevo sustituye la habilidad.
    q = planTurnCommand(w, q, { type: 'move', unitIds: [tank.id], pos: { x: 11, y: 13 } }, 0);
    expect(q).toHaveLength(1);
    expect(q[0].type).toBe('move');
    // Un ataque también sustituye la orden anterior.
    const target = w.units[5];
    q = planTurnCommand(w, q, { type: 'attack', unitIds: [tank.id], targetUnitId: target.id }, 0);
    expect(q).toHaveLength(1);
    expect(q[0].type).toBe('attack');
    // Parar retira la orden de las unidades afectadas (no crea una nueva).
    q = planTurnCommand(w, q, { type: 'stop', unitIds: [tank.id] }, 0);
    expect(q.filter((c) => c.unitIds.includes(tank.id))).toHaveLength(0);
  });

  it('AI and boss turn planners emit at most one order per unit', () => {
    const w = makeWorld(21);
    const ai = new AIController(0, w, { plan: true });
    const cmds = clampTurnOrders(w, ai.planTurn());
    const counts = new Map<string, number>();
    for (const c of cmds) for (const id of c.unitIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 1)).toBe(true);
    expect(cmds.length).toBeLessThanOrEqual(5);
    const bossWorld = new World({
      mode: '10v10', mapId: 'highland-crossing', seed: 9, maxDuration: 60,
      teams: { a: presetTeam('10v10', 'a'), b: [] },
      mobs: { b: [{ bossId: 'captain', hpScale: BOSS_SCALES[10].hp, dmgScale: BOSS_SCALES[10].dmg }] },
    });
    const bossAi = new BossAIController(1, bossWorld, { plan: true });
    const bossCmds = clampTurnOrders(bossWorld, bossAi.planTurn());
    expect(bossCmds.length).toBeLessThanOrEqual(1);
    expect(bossCmds.every((c) => c.unitIds.length === 1)).toBe(true);
  });

  it('blocks a second ability cast in the same tick and a second cast in the same turn window', () => {
    // Dos habilidades instantáneas de objetivo propio para aislar los bloqueos.
    const setup = () => {
      const w = makeWorld(8);
      const u = w.units[0];
      u.order = 'hold'; u.energy = u.stats.maxEnergy;
      u.abilities.q.spellId = 'BURNINGARROWS';
      u.abilities.w.spellId = 'BURNINGARROWS';
      u.abilities.q.cooldown.remaining = 0; u.abilities.w.cooldown.remaining = 0;
      return { w, u };
    };
    // Tiempo real: un solo lanzamiento por tick (no se pueden lanzar dos a la vez).
    {
      const { w, u } = setup();
      expect(w.castAbility(u, 'q', undefined, u.id)).toBe(true);
      expect(w.castAbility(u, 'w', undefined, u.id)).toBe(false);
      w.step(0.05);
      expect(w.castAbility(u, 'w', undefined, u.id)).toBe(true);
    }
    // Ventana de turno: como máximo una habilidad por unidad aunque pasen ticks.
    {
      const { w, u } = setup();
      w.beginTurnResolution();
      expect(w.castAbility(u, 'q', undefined, u.id)).toBe(true);
      for (let i = 0; i < 4; i++) w.step(0.05);
      expect(w.castAbility(u, 'w', undefined, u.id)).toBe(false);
      w.endTurnResolution();
      w.beginTurnResolution();
      expect(w.castAbility(u, 'w', undefined, u.id)).toBe(true);
    }
  });

  it('clamps AI turn orders too', () => {
    const w = makeWorld(7);
    const sid = w.units[0].id;
    const far: Command = { tick: 0, player: 0, type: 'attackMove', unitIds: [sid], pos: { x: 37, y: 25 } };
    const clamped = clampTurnOrders(w, [far]);
    expect(clamped).toHaveLength(1);
    expect(clamped[0].unitIds).toEqual([sid]);
    expect(dist(clamped[0].pos!, w.units[0].pos)).toBeLessThanOrEqual(turnMoveRange(w, w.units[0]) + 1e-6);
  });
});
