import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  alignSlotBehaviors, builtinBehaviorProfiles, effectiveBehavior, makeSlotBehavior, manualSlotBehaviors,
} from '../src/engine/behavior';
import { AutopilotController } from '../src/engine/autopilot';
import {
  anchorDistance, defaultAnchor, defaultSquadConfigs, resolveAnchor, sanitizeAnchor, sanitizeKiteCycle, sanitizeSquadConfigs,
  squadAliveMembers, squadCenter, squadReadyPct, unitCoreReadyPct,
} from '../src/engine/squad';
import { squadKiteExample, SQUAD_KITEO_EXAMPLE_LABEL } from '../src/engine/exampleBattles';
import { presetTeam } from '../src/engine/presets';
import { parseReplayJson, saveReplay, saveTeamToLibrary, loadSavedTeams } from '../src/engine/storage';
import type { BehaviorProfile, SquadConfig, UnitBehaviorConfig, Vec2 } from '../src/engine/types';
import { World } from '../src/engine/world';
import { dist } from '../src/engine/util';
import { TurnLockstepSession } from '../src/net/client';

class MemoryStorage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
}

let mem: MemoryStorage;
beforeEach(() => {
  mem = new MemoryStorage();
  (globalThis as any).localStorage = mem;
});
afterEach(() => { delete (globalThis as any).localStorage; });

function customProfile(overrides: Partial<BehaviorProfile> = {}): BehaviorProfile {
  const base = builtinBehaviorProfiles().find((p) => p.id === 'ranged')!;
  return { ...base, ...overrides, id: 'custom:squad-test', builtin: false };
}

function squadCycleWorld(seed = 2026, maxDuration = 45): World {
  const example = squadKiteExample();
  return new World({
    mode: example.mode, mapId: example.mapId, seed, maxDuration,
    teams: example.teams,
    behaviors: JSON.parse(JSON.stringify(example.behaviors)),
    squads: JSON.parse(JSON.stringify(example.squads)),
    telegraph: { teams: [1], minDelay: 1.0 },
  });
}

describe('Escuadrones, anclas y ciclo de kiteo por cooldowns', () => {
  it('normaliza escuadrones, anclas y conserva la configuración al alinear ranuras', () => {
    const defaults = defaultSquadConfigs();
    expect(defaults).toHaveLength(4);
    expect(defaults.map((s) => s.id)).toEqual(['1', '2', '3', '4']);
    expect(defaults.every((s) => !s.kiteCycle.enabled)).toBe(true);
    expect(sanitizeKiteCycle({ enabled: true, retreatBelowPct: 70, engageAbovePct: 40, regroupPct: 150, rallyRadius: 0, maxRetreatSec: -3, coreKeys: ['q', 'inventada', 'q'] })).toMatchObject({
      enabled: true, retreatBelowPct: 70, engageAbovePct: 70, regroupPct: 100, rallyRadius: 1, maxRetreatSec: 0, coreKeys: ['q'],
    });
    const squads = sanitizeSquadConfigs([
      { id: '1', name: '  Alfa  ', kiteCycle: { enabled: true, retreatBelowPct: 66, engageAbovePct: 95, regroupPct: 80, rallyRadius: 7, maxRetreatSec: 10, coreKeys: ['q', 'w', 'e'] } },
      { id: '2', name: 'Bravo', kiteCycle: { enabled: true } },
      { id: '9', name: 'Ignorado' },
    ]);
    expect(squads[0].name).toBe('Alfa');
    expect(squads[0].kiteCycle.enabled).toBe(true);
    expect(squads[1].name).toBe('Bravo');
    expect(squads[1].kiteCycle.coreKeys).toEqual(['q', 'w', 'e']);
    expect(sanitizeAnchor({ kind: 'unit', slot: 5, radius: 100 }, defaultAnchor())).toMatchObject({ kind: 'unit', slot: 5, radius: 60 });
    expect(sanitizeAnchor({ kind: 'point', x: '12.34', y: 8, radius: 0 }, defaultAnchor())).toMatchObject({ kind: 'point', x: 12.3, y: 8, radius: 0.5 });

    const builds = presetTeam('5v5', 'a');
    const aligned = alignSlotBehaviors(builds, builds.map((_, i) => ({
      mode: 'auto', profileId: 'ranged',
      squadId: i < 3 ? '2' : '1',
      anchor: i === 0 ? { kind: 'squad', radius: 6 } : { kind: 'unit', slot: 0, radius: 7 },
    })));
    expect(aligned[0].squadId).toBe('2');
    expect(aligned[0].anchor).toEqual({ kind: 'squad', radius: 6 });
    expect(aligned[4].anchor).toMatchObject({ kind: 'unit', slot: 0, radius: 7 });
    const legacy = alignSlotBehaviors(builds, undefined);
    expect(legacy.every((b) => b.squadId === '1' && b.anchor?.kind === 'none')).toBe(true);
  });

  it('aplica comandos deterministas de escuadrón y ancla en caliente', () => {
    const w = squadCycleWorld(11, 20);
    const unit = w.get('A7')!;
    expect(unit.squadId).toBe('1');
    expect(unit.anchor).toEqual({ kind: 'unit', slot: 0, radius: 7 });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [unit.id], squadId: '2', anchor: { kind: 'point', x: 12, y: 9, radius: 4 } });
    expect(unit.squadId).toBe('2');
    expect(unit.anchor).toEqual({ kind: 'point', x: 12, y: 9, radius: 4 });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [unit.id], anchorRadius: 11 });
    expect(unit.anchor).toEqual({ kind: 'point', x: 12, y: 9, radius: 11 });
    expect(w.timelineEvents.some((e) => e.kind === 'behavior' && e.text.includes('Escuadrón 2') && e.text.includes('Ancla'))).toBe(true);
    expect(w.recordedCommands.some((c) => c.type === 'behavior' && c.squadId === '2')).toBe(true);
  });

  it('resuelve anclas a centro del escuadrón, unidad o punto y usa reservas si el ancla muere', () => {
    const w = squadCycleWorld(12, 20);
    const a1 = w.get('A1')!;
    const a2 = w.get('A2')!;
    const a7 = w.get('A7')!;
    a1.anchor = { kind: 'squad', radius: 6 };
    expect(resolveAnchor(w, a1)!.pos).toEqual(squadCenter(w, 0, '1'));
    a7.anchor = { kind: 'unit', slot: 0, radius: 7 };
    const resolved = resolveAnchor(w, a7)!;
    expect(resolved.pos).toEqual(a1.pos);
    expect(resolved.targetId).toBe(a1.id);
    // Al morir el ancla, usa el siguiente tanque del escuadrón (A3, martillo) o sanador/centro.
    a1.alive = false; a1.hp = 0;
    const fallback = resolveAnchor(w, a7)!;
    expect(fallback.fallback).toBe(true);
    expect(w.get(fallback.targetId!)?.alive).toBe(true);
    expect(squadAliveMembers(w, 0, '1').some((u) => u.id === fallback.targetId)).toBe(true);
    // Punto fijo limitado al mapa.
    a7.anchor = { kind: 'point', x: -50, y: 999, radius: 3 };
    expect(resolveAnchor(w, a7)!.pos.x).toBeGreaterThan(0);
    expect(resolveAnchor(w, a7)!.pos.y).toBeLessThan(w.map.height);
    // Sin ancla no hay distancia.
    a7.anchor = { kind: 'none', radius: 8 };
    expect(resolveAnchor(w, a7)).toBeNull();
    expect(anchorDistance(w, a7)).toBe(0);
    expect(a2.alive).toBe(true);
  });

  it('expone métricas de cooldowns y distancia al ancla en las reglas avanzadas', () => {
    const w = squadCycleWorld(13, 20);
    const a7 = w.get('A7')!;
    const keys = w.getSquadConfig(0, '1').kiteCycle.coreKeys;
    expect(keys).toEqual(['q', 'w', 'e']);
    // Recién creado: todas las habilidades clave están listas.
    expect(unitCoreReadyPct(a7, keys, w.time)).toBe(100);
    expect(squadReadyPct(w, 0, '1', keys)).toBe(100);
    for (const u of squadAliveMembers(w, 0, '1')) {
      for (const k of keys) if (u.abilities[k]?.spellId) u.abilities[k].cooldown.remaining = 10;
    }
    expect(unitCoreReadyPct(a7, keys, w.time)).toBe(0);
    expect(squadReadyPct(w, 0, '1', keys)).toBe(0);
    // El escuadrón 2 no se ve afectado.
    expect(squadReadyPct(w, 0, '2', keys)).toBe(100);

    const profile = customProfile({
      rules: [
        { id: 'r1', label: 'Sin cooldowns: kiteo extremo', enabled: true, condition: { metric: 'selfCoreReadyPct', op: '<=', value: 0 }, action: { kiteRangePct: 80, retreatHpPct: 70 } },
        { id: 'r2', label: 'Escuadrón recargando', enabled: true, condition: { metric: 'squadReadyPct', op: '<', value: 50 }, action: { positioning: 'back', stance: 'hold' } },
      ],
    });
    const eff = effectiveBehavior(profile, w, a7, squadAliveMembers(w, 0, '1'), w.units.filter((u) => u.team === 1 && u.alive));
    expect(eff.kiteRangePct).toBe(80);
    expect(eff.retreatHpPct).toBe(70);
    expect(eff.positioning).toBe('back');
    expect(eff.stance).toBe('hold');

    a7.anchor = { kind: 'point', x: a7.pos.x + 20, y: a7.pos.y, radius: 4 };
    const anchorProfile = customProfile({
      rules: [{ id: 'r3', label: 'Lejos del ancla', enabled: true, condition: { metric: 'anchorDist', op: '>', value: 10 }, action: { stance: 'defensive' } }],
    });
    expect(effectiveBehavior(anchorProfile, w, a7, [], []).stance).toBe('defensive');
  });

  it('el ancla prioriza volver cuando la unidad sale del radio y el ciclo de escuadrón se coordina por cooldowns', () => {
    const w = squadCycleWorld(14, 30);
    // Ancla de punto: una unidad fuera de radio recibe una orden de movimiento hacia el ancla.
    const a7 = w.get('A7')!;
    a7.anchor = { kind: 'point', x: 5, y: 5, radius: 3 };
    // Resto del escuadrón y enemigos lejos para aislar la comprobación.
    a7.pos = { x: 20, y: 13 };
    for (const u of w.units) {
      if (u.team === 0 && u.id !== a7.id) w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [u.id], behaviorMode: 'manual' });
    }
    const ctrl = new AutopilotController(0, w, { startDelay: 0 });
    const before = w.recordedCommands.length;
    ctrl.tick();
    const move = w.recordedCommands.slice(before).find((c) => c.type === 'move' && c.unitIds.includes(a7.id));
    expect(move).toBeTruthy();
    expect(move!.pos!.y).toBeCloseTo(5, 0);
    expect(move!.pos!.x).toBeCloseTo(5, 0);

    // Ciclo de kiteo del ejemplo: los escuadrones pasan por reagrupar y vuelven a cargar.
    const battle = squadCycleWorld(202620, 30);
    const aiA = new AutopilotController(0, battle);
    const aiB = new AutopilotController(1, battle);
    let guard = 0;
    while (!battle.result && guard < 600) {
      aiA.tick(); aiB.tick(); battle.step(0.05); guard++;
    }
    const events = battle.timelineEvents.filter((e) => e.kind === 'squad' && e.team === 0);
    const regroupIdx = events.findIndex((e) => e.text.includes('se retira'));
    expect(regroupIdx).toBeGreaterThanOrEqual(0);
    expect(events.slice(regroupIdx + 1).some((e) => e.text.includes('vuelve a cargar'))).toBe(true);
    const statuses = battle.squadStatuses(0);
    expect(statuses.filter((s) => s.total > 0)).toHaveLength(2);
    expect(statuses[0].enabled).toBe(true);
    expect(statuses[1].leaderId).toBe('A11');
    expect(statuses[0].leaderId).toBe('A1');
    expect(statuses[0].hpPct).toBeGreaterThan(0);
    expect(statuses[0].hpPct).toBeLessThanOrEqual(100);

    // Vida del escuadrón para el HUD: 100 % al inicio y baja proporcionalmente al daño.
    const fresh = squadCycleWorld(15, 20);
    expect(fresh.squadStatuses(0)[0].hpPct).toBe(100);
    const a1 = fresh.get('A1')!;
    a1.hp = fresh.effectiveMaxHealth(a1) * 0.5;
    expect(fresh.squadStatuses(0)[0].hpPct).toBeLessThan(100);
    expect(fresh.squadStatuses(0)[0].hpPct).toBeGreaterThan(50);

    // El repliegue usa un punto fijo cercano (≈2–3,5 m) y no sigue retrocediendo mientras dura el reagrupamiento.
    const probe = squadCycleWorld(202620, 25);
    const pa = new AutopilotController(0, probe);
    const pb = new AutopilotController(1, probe);
    let sawRegroup = false;
    let firstEnded = false;
    let rallyAtStart: Vec2 | null = null;
    let centerAtStart: Vec2 | null = null;
    let maxCenterDrift = 0;
    for (let i = 0; i < 500 && !probe.result; i++) {
      pa.tick(); pb.tick(); probe.step(0.05);
      const st = probe.getSquadTacticState(0, '1');
      if (!sawRegroup && st === 'regroup') {
        sawRegroup = true;
        rallyAtStart = probe.getSquadRallyPoint(0, '1');
        centerAtStart = squadCenter(probe, 0, '1');
        expect(rallyAtStart).toBeTruthy();
        expect(centerAtStart).toBeTruthy();
        expect(dist(centerAtStart!, rallyAtStart!)).toBeLessThanOrEqual(4);
      } else if (sawRegroup && !firstEnded) {
        if (st === 'regroup') {
          expect(probe.getSquadRallyPoint(0, '1')).toEqual(rallyAtStart);
          maxCenterDrift = Math.max(maxCenterDrift, dist(squadCenter(probe, 0, '1'), centerAtStart!));
        } else {
          firstEnded = true;
        }
      }
    }
    expect(sawRegroup).toBe(true);
    expect(firstEnded).toBe(true);
    expect(maxCenterDrift).toBeLessThanOrEqual(5.5);
  });

  it('el ejemplo 20v20 de kiteo en escuadrones está bien formado y es determinista', () => {
    const ex = squadKiteExample();
    expect(SQUAD_KITEO_EXAMPLE_LABEL).toContain('Kiteo');
    expect(ex.mode).toBe('20v20');
    expect(ex.teams.a).toHaveLength(20);
    expect(ex.teams.b).toHaveLength(20);
    expect(ex.behaviors.a.length).toBe(20);
    expect(ex.squads.a.filter((s) => s.kiteCycle.enabled)).toHaveLength(2);
    expect(new Set(ex.behaviors.a.map((b) => b.squadId))).toEqual(new Set(['1', '2']));
    expect(ex.behaviors.a[0].anchor).toEqual({ kind: 'squad', radius: 6 });
    expect(ex.behaviors.a[6].anchor).toEqual({ kind: 'unit', slot: 0, radius: 7 });
    expect(ex.behaviors.a[10].anchor).toEqual({ kind: 'squad', radius: 6 });
    expect(ex.behaviors.a[16].anchor).toEqual({ kind: 'unit', slot: 10, radius: 7 });

    const run = (seed: number) => {
      const w = new World({
        mode: ex.mode, mapId: ex.mapId, seed, maxDuration: 20, objective: ex.objective,
        teams: JSON.parse(JSON.stringify(ex.teams)),
        behaviors: JSON.parse(JSON.stringify(ex.behaviors)),
        squads: JSON.parse(JSON.stringify(ex.squads)),
      });
      const a = new AutopilotController(0, w);
      const b = new AutopilotController(1, w);
      for (let i = 0; i < 260 && !w.result; i++) { a.tick(); b.tick(); w.step(0.05); }
      return w;
    };
    const w1 = run(202620);
    const w2 = run(202620);
    expect(JSON.stringify(w1.recordedCommands)).toBe(JSON.stringify(w2.recordedCommands));
    expect(w1.result).toEqual(w2.result);
    expect(w1.timelineEvents.some((e) => e.kind === 'squad' && e.text.includes('se retira'))).toBe(true);
  });

  it('guarda escuadrones y anclas con equipos, replays y salas online', () => {
    const team = presetTeam('5v5', 'a');
    const behaviors: UnitBehaviorConfig[] = team.map((_, i) => makeSlotBehavior('auto', builtinBehaviorProfiles()[2], {
      squadId: i < 2 ? '1' : '2',
      anchor: i === 0 ? { kind: 'squad', radius: 5 } : { kind: 'unit', slot: 0, radius: 7 },
    }));
    const squads: SquadConfig[] = sanitizeSquadConfigs([
      { id: '1', name: 'Alfa', kiteCycle: { enabled: true, retreatBelowPct: 60, engageAbovePct: 90, regroupPct: 75, rallyRadius: 6, maxRetreatSec: 8, coreKeys: ['q', 'w', 'e'] } },
    ]);
    const saved = saveTeamToLibrary('Equipo Escuadrones', '5v5', team, behaviors, squads);
    expect(saved?.squads?.[0].name).toBe('Alfa');
    const loaded = loadSavedTeams();
    expect(loaded[0].squads?.[0].kiteCycle.enabled).toBe(true);
    expect(loaded[0].behaviors?.[3].squadId).toBe('2');
    expect(loaded[0].behaviors?.[0].anchor).toEqual({ kind: 'squad', radius: 5 });

    const w = new World({
      mode: '5v5', mapId: 'highland-crossing', seed: 42, maxDuration: 20,
      teams: { a: team, b: presetTeam('5v5', 'b') },
      behaviors: { a: behaviors, b: manualSlotBehaviors(presetTeam('5v5', 'b')) },
      squads: { a: squads, b: squads },
    });
    const replay = saveReplay({ ...w.initialSetup, rhythm: 'realtime' }, w.recordedCommands, 'Escuadrones replay');
    const parsed = parseReplayJson(JSON.stringify({ format: 'albion-zvz-replay', version: 1, ...replay }));
    expect(parsed.setup.squads?.a?.[0].name).toBe('Alfa');
    expect(parsed.setup.behaviors?.a?.[0].anchor?.kind).toBe('squad');
    expect(parsed.setup.behaviors?.a?.[1].squadId).toBe('1');

    let sentCmds: any[] = [];
    const session = new TurnLockstepSession({
      seed: 5, mode: '5v5', mapId: 'highland-crossing', rhythm: 'turns',
      teams: [team, presetTeam('5v5', 'b')], names: ['A', 'B'], yourSide: 0,
      behaviors: [behaviors, manualSlotBehaviors(presetTeam('5v5', 'b'))],
      squads: [squads, squads],
    }, (_turn, cmds) => { sentCmds = cmds; });
    expect(session.world.getSquadConfig(0, '1').name).toBe('Alfa');
    expect(session.world.getSquadConfig(0, '1').kiteCycle.enabled).toBe(true);
    expect(() => session.submitLocal([])).not.toThrow();
    expect(sentCmds.length).toBeGreaterThan(0);
  });

  it('los ejemplos de escuadrones de docs/examples son válidos para el motor', () => {
    const file = path.join(process.cwd(), 'docs', 'examples', 'squads-example.json');
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { format: string; version: number; squads: any[]; slots: any[] };
    expect(raw.format).toBe('albion-zvz-squad-example');
    expect(raw.version).toBe(1);
    const squads = sanitizeSquadConfigs(raw.squads);
    expect(squads.filter((s) => s.kiteCycle.enabled)).toHaveLength(2);
    expect(squads[0].name).toBe('Escuadrón Alfa (kiteo)');
    expect(squads[0].kiteCycle.retreatBelowPct).toBe(66);
    expect(squads[1].kiteCycle.engageAbovePct).toBe(90);
    expect(raw.slots).toHaveLength(20);
    for (const slot of raw.slots) {
      expect(['1', '2']).toContain(slot.squadId);
      const anchor = sanitizeAnchor(slot.anchor, defaultAnchor());
      expect(anchor.kind === 'unit' || anchor.kind === 'squad').toBe(true);
      expect(anchor.radius).toBeGreaterThan(0);
    }
    expect(raw.slots[0].anchor).toEqual({ kind: 'squad', radius: 6 });
    expect(raw.slots[1].anchor).toEqual({ kind: 'unit', slot: 0, radius: 7 });
    expect(raw.slots[10].anchor).toEqual({ kind: 'squad', radius: 6 });
    expect(raw.slots[11].anchor).toEqual({ kind: 'unit', slot: 10, radius: 7 });
  });
});
