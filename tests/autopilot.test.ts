import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import {
  alignSlotBehaviors, builtinBehaviorProfiles, cloneBehaviorProfile, defaultSlotBehavior, defaultSlotBehaviors,
  effectiveBehavior, makeSlotBehavior, manualSlotBehaviors, newCustomBehaviorProfile, sanitizeBehaviorProfile, validateBehaviorProfile,
} from '../src/engine/behavior';
import { AutopilotController, autopilotOverridesFromCommands, autopilotTurnCommands } from '../src/engine/autopilot';
import { compareTeams } from '../src/engine/compare';
import { presetTeam } from '../src/engine/presets';
import { clampTurnOrders, duplicateTurnUnits, planTurnCommand } from '../src/engine/turnPlanning';
import {
  BEHAVIOR_STORAGE_KEY, deleteCustomBehavior, loadCustomBehaviors, loadSavedTeams, parseReplayJson, saveCustomBehavior,
  saveReplay, saveTeamToLibrary, TEAM_STORAGE_KEY,
} from '../src/engine/storage';
import type { BehaviorProfile, Command, UnitBehaviorConfig } from '../src/engine/types';
import { World } from '../src/engine/world';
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

function autoWorld(seed = 7, maxDuration = 45, behaviors?: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] }): World {
  return new World({
    mode: '5v5', mapId: 'highland-crossing', seed, maxDuration,
    teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') },
    ...(behaviors ? { behaviors } : {}),
  });
}

function runAutoBattle(seed: number, maxDuration = 20): World {
  const w = autoWorld(seed, maxDuration);
  const a = new AutopilotController(0, w);
  const b = new AutopilotController(1, w);
  let guard = 0;
  while (!w.result && guard < (maxDuration + 2) * 20) {
    a.tick();
    b.tick();
    w.step(0.05);
    guard++;
  }
  return w;
}

function customProfile(overrides: Partial<BehaviorProfile> = {}): BehaviorProfile {
  const base = builtinBehaviorProfiles().find((p) => p.id === 'ranged')!;
  return { ...newCustomBehaviorProfile(base), ...overrides, id: 'custom:test-' + Math.random().toString(36).slice(2, 7), builtin: false };
}

describe('Autopiloto táctico: perfiles, reglas y comandos de comportamiento', () => {
  it('activa Auto por defecto en todas las unidades con perfil de su rol y permite cambiar a Manual/perfil', () => {
    const w = autoWorld(11);
    for (const u of w.units) {
      expect(u.behaviorMode).toBe('auto');
      expect(u.behaviorProfile).toBeTruthy();
      expect(u.behaviorProfileId).toBe(defaultSlotBehavior(u.build).profileId);
      expect(u.behaviorProfileName.length).toBeGreaterThan(2);
    }
    const unit = w.units[0];
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [unit.id], behaviorMode: 'manual' });
    expect(unit.behaviorMode).toBe('manual');
    expect(w.recordedCommands[w.recordedCommands.length - 1].type).toBe('behavior');
    expect(w.timelineEvents.some((e) => e.kind === 'behavior' && e.text.includes('Manual'))).toBe(true);

    const custom = customProfile({ name: 'Hostigador', priority: 'lowestHp' });
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [unit.id], behaviorMode: 'auto', behaviorProfileId: custom.id, behaviorProfile: custom });
    expect(unit.behaviorMode).toBe('auto');
    expect(unit.behaviorProfileId).toBe(custom.id);
    expect(unit.behaviorProfileName).toBe('Hostigador');
    expect(unit.behaviorProfile?.priority).toBe('lowestHp');
    expect(unit.targetPriority).toBe('lowestHp');
    // Cambiar solo el perfil sin indicar modo conserva el modo actual.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [unit.id], behaviorProfileId: 'tank', behaviorProfile: builtinBehaviorProfiles().find((p) => p.id === 'tank')! });
    expect(unit.behaviorMode).toBe('auto');
    expect(unit.behaviorProfileId).toBe('tank');
  });

  it('evalúa reglas avanzadas por vida, tiempo y enemigos en rango', () => {
    const w = autoWorld(5);
    const unit = w.units[0];
    const allies = w.units.filter((u) => u.team === 0);
    const enemies = w.units.filter((u) => u.team === 1);
    const base = builtinBehaviorProfiles().find((p) => p.id === 'melee')!;
    const profile: BehaviorProfile = {
      ...base, id: 'custom:rules', builtin: false,
      rules: [
        { id: 'r1', label: 'Retirada', enabled: true, condition: { metric: 'selfHpPct', op: '<', value: 50 }, action: { stance: 'hold', positioning: 'hold', retreatHpPct: 80, useAbilities: false } },
        { id: 'r2', label: 'Fase tardía', enabled: true, condition: { metric: 'timeSec', op: '>=', value: 10 }, action: { priority: 'healer', stance: 'aggressive' } },
        { id: 'r3', label: 'Grupo enemigo', enabled: true, condition: { metric: 'enemiesInRange', op: '>=', value: 2, range: 6 }, action: { minEnemiesForAoe: 3 } },
        { id: 'r4', label: 'Desactivada', enabled: false, condition: { metric: 'always', op: '==', value: 0 }, action: { priority: 'boss' } },
      ],
    };
    unit.hp = w.effectiveMaxHealth(unit) * 0.4;
    let eff = effectiveBehavior(profile, w, unit, allies, enemies);
    expect(eff.stance).toBe('hold');
    expect(eff.positioning).toBe('hold');
    expect(eff.retreatHpPct).toBe(80);
    expect(eff.useAbilities).toBe(false);
    expect(eff.priority).toBe(base.priority); // r2 aún no aplica
    expect(eff.minEnemiesForAoe).toBe(base.minEnemiesForAoe);
    // Dos enemigos cerca del primero: se cumple enemiesInRange >= 2
    enemies[0].pos = { x: unit.pos.x + 2, y: unit.pos.y };
    enemies[1].pos = { x: unit.pos.x + 3, y: unit.pos.y };
    eff = effectiveBehavior(profile, w, unit, allies, enemies);
    expect(eff.minEnemiesForAoe).toBe(3);
    // Con vida llena y tiempo >= 10 se aplican r2/r3 pero no r1
    unit.hp = w.effectiveMaxHealth(unit);
    w.time = 12;
    eff = effectiveBehavior(profile, w, unit, allies, enemies);
    expect(eff.stance).toBe('aggressive');
    expect(eff.priority).toBe('healer');
    expect(eff.retreatHpPct).toBe(base.retreatHpPct);
    expect(eff.useAbilities).toBe(true);
  });

  it('el controlador emite órdenes solo para unidades Auto, respeta Manual y las batallas terminan de forma determinista', () => {
    const a = runAutoBattle(1234, 20);
    const b = runAutoBattle(1234, 20);
    expect(a.result).toBeTruthy();
    expect(a.result!.duration).toBeLessThanOrEqual(20.01);
    expect(a.recordedCommands.length).toBeGreaterThan(5);
    expect(a.recordedCommands.some((c) => c.player === 0 && (c.type === 'move' || c.type === 'attack' || c.type === 'attackMove' || c.type === 'cast'))).toBe(true);
    expect(a.recordedCommands.some((c) => c.player === 1 && (c.type === 'move' || c.type === 'attack' || c.type === 'attackMove' || c.type === 'cast'))).toBe(true);
    expect(JSON.stringify(a.recordedCommands)).toBe(JSON.stringify(b.recordedCommands));
    expect(a.result).toEqual(b.result);
    expect(a.timelineEvents.filter((e) => e.kind === 'cast').length).toBeGreaterThan(0);

    // Todas las unidades del equipo Azul en Manual: el autopiloto no emite nada para ellas.
    const w = autoWorld(77, 30);
    const manual = manualSlotBehaviors(presetTeam('5v5', 'a'));
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: w.units.filter((u) => u.team === 0).map((u) => u.id), behaviorMode: 'manual', behaviorProfileId: 'ranged', behaviorProfile: builtinBehaviorProfiles().find((p) => p.id === 'ranged')! });
    const ctrlA = new AutopilotController(0, w);
    const before = w.recordedCommands.length;
    const playerBefore = w.recordedCommands.filter((c) => c.player === 0).length;
    for (let i = 0; i < 80 && !w.result; i++) { ctrlA.tick(); w.step(0.05); }
    expect(w.recordedCommands.filter((c) => c.player === 0).length).toBe(playerBefore);
    expect(before).toBeGreaterThan(0);
    // Devolver una unidad a Auto hace que el controlador vuelva a emitir para ella.
    const unit = w.units.find((u) => u.team === 0 && u.alive)!;
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [unit.id], behaviorMode: 'auto', behaviorProfileId: 'ranged', behaviorProfile: builtinBehaviorProfiles().find((p) => p.id === 'ranged')! });
    const afterSwitch = w.recordedCommands.length;
    for (let i = 0; i < 80 && !w.result; i++) { ctrlA.tick(); w.step(0.05); }
    const newCmds = w.recordedCommands.slice(afterSwitch).filter((c) => c.player === 0 && c.unitIds.every((id) => id === unit.id));
    expect(newCmds.length).toBeGreaterThan(0);
    expect(manual.length).toBe(5);
  });

  it('gestiona sin errores una batalla 20v20 con autopiloto en ambos bandos', () => {
    const w = new World({
      mode: '20v20', mapId: 'crystal-gorge', seed: 909, maxDuration: 15,
      teams: { a: presetTeam('20v20', 'a'), b: presetTeam('20v20', 'b') },
    });
    const a = new AutopilotController(0, w);
    const b = new AutopilotController(1, w);
    let guard = 0;
    while (!w.result && guard < 600) { a.tick(); b.tick(); w.step(0.05); guard++; }
    expect(w.result).toBeTruthy();
    expect(w.result!.duration).toBeLessThanOrEqual(15.01);
    expect(w.units.length).toBe(40);
    for (const u of w.units) {
      expect(Number.isFinite(u.hp) && u.hp >= 0).toBe(true);
      expect(Number.isFinite(u.pos.x) && Number.isFinite(u.pos.y)).toBe(true);
    }
    expect(w.recordedCommands.length).toBeGreaterThan(20);
    expect(w.timelineSamples.length).toBeGreaterThan(10);
  });

  it('esquiva zonas de aviso enemigas (telegraphs) cuando la regla está activa', () => {
    const w = autoWorld(19, 20);
    const unit = w.units.find((u) => u.team === 0)!;
    const others = w.units.filter((u) => u.team === 0 && u.id !== unit.id);
    for (const u of others) w.applyCommand(0, { tick: w.tick, player: 0, type: 'behavior', unitIds: [u.id], behaviorMode: 'manual' });
    unit.pos = { x: 8, y: 13 };
    const ctrl = new AutopilotController(0, w, { startDelay: 0 });
    w.telegraphs.push({
      id: 1, spellId: 'TEST_TELEGRAPH', spellName: { es: 'Aviso de prueba', en: 'Test telegraph' },
      sourceUnitId: w.units.find((u) => u.team === 1)!.id, sourceTeam: 1, kind: 'circle',
      center: { x: 8, y: 13 }, radius: 2, startAt: w.time, impactAt: w.time + 1.0,
    });
    const before = w.recordedCommands.length;
    ctrl.tick();
    const escaped = w.recordedCommands.slice(before).find((c) => c.type === 'move' && c.unitIds.includes(unit.id));
    expect(escaped).toBeTruthy();
    expect(Math.hypot(escaped!.pos!.x - 8, escaped!.pos!.y - 13)).toBeGreaterThan(2);
    for (let i = 0; i < 12; i++) w.step(0.05);
    expect(Math.hypot(unit.pos.x - 8, unit.pos.y - 13)).toBeGreaterThan(2);
  });
});

describe('Autopiloto en turnos, online, perfiles guardados y replays', () => {
  it('planifica una acción por unidad Auto, excluye manuales y conserva las órdenes de comportamiento', () => {
    const w = autoWorld(31, 60);
    const unitA1 = w.units.find((u) => u.id === 'A1')!;
    const unitA2 = w.units.find((u) => u.id === 'A2')!;
    unitA2.behaviorMode = 'manual';
    const autoCmds = autopilotTurnCommands(w, 0, []);
    expect(autoCmds.length).toBeGreaterThan(0);
    expect(autoCmds.some((c) => c.unitIds.includes(unitA2.id))).toBe(false);
    expect(duplicateTurnUnits(autoCmds)).toEqual([]);
    const nonTactics = autoCmds.filter((c) => c.type !== 'stance' && c.type !== 'priority' && c.type !== 'behavior');
    expect(new Set(nonTactics.flatMap((c) => c.unitIds)).size).toBe(new Set(nonTactics.flatMap((c) => c.unitIds)).size);
    expect(nonTactics.filter((c) => c.unitIds.length > 1)).toEqual([]);

    // Un cambio a Auto pendiente en la cola del turno permite planificar para la unidad manual.
    const profile = builtinBehaviorProfiles().find((p) => p.id === 'ranged')!;
    const switchAuto: Command = { tick: 0, player: 0, type: 'behavior', unitIds: [unitA2.id], behaviorMode: 'auto', behaviorProfileId: profile.id, behaviorProfile: profile };
    const withOverride = autopilotTurnCommands(w, 0, [switchAuto]);
    expect(withOverride.some((c) => c.unitIds.includes(unitA2.id))).toBe(true);
    // Una orden manual en cola excluye a la unidad aunque siga en Auto.
    const manualMove: Command = { tick: 0, player: 0, type: 'move', unitIds: [unitA1.id], pos: { x: 10, y: 13 } };
    const excluded = autopilotTurnCommands(w, 0, [manualMove]);
    expect(excluded.some((c) => c.unitIds.includes(unitA1.id) && c.type !== 'stance' && c.type !== 'priority')).toBe(false);

    // La planificación no muta el mundo congelado.
    const t0 = w.time; const tick0 = w.tick; const v0 = w.version;
    autopilotTurnCommands(w, 0, []);
    expect(w.time).toBe(t0); expect(w.tick).toBe(tick0); expect(w.version).toBe(v0);

    // clampTurnOrders conserva comportamiento y una sola acción por unidad.
    let q = planTurnCommand(w, [], switchAuto, 0);
    q = planTurnCommand(w, q, { type: 'move', unitIds: [unitA2.id], pos: { x: 12, y: 13 } }, 0);
    q = planTurnCommand(w, q, { type: 'behavior', unitIds: [unitA2.id], behaviorMode: 'manual' }, 0);
    const clamped = clampTurnOrders(w, [{ tick: 0, player: 0, type: 'behavior', unitIds: [unitA2.id], behaviorMode: 'manual' }, ...q]);
    const a2Actions = clamped.filter((c) => c.unitIds.includes(unitA2.id) && c.type !== 'behavior' && c.type !== 'stance' && c.type !== 'priority');
    expect(a2Actions.length).toBe(1);
    expect(clamped.some((c) => c.type === 'behavior')).toBe(true);
    expect(duplicateTurnUnits(clamped)).toEqual([]);
    const overrides = autopilotOverridesFromCommands(w.recordedCommands);
    expect(overrides.modes).toBeTruthy();
  });

  it('el online por turnos añade el plan del autopiloto local a la trama enviada', () => {
    let sent: Command[] = [];
    const session = new TurnLockstepSession({
      seed: 5, mode: '5v5', mapId: 'highland-crossing', rhythm: 'turns',
      teams: [presetTeam('5v5', 'a'), presetTeam('5v5', 'b')], names: ['A', 'B'], yourSide: 0,
    }, (_turn, cmds) => { sent = cmds; });
    expect(session.submitLocal([])).toBe(true);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.some((c) => c.player === 0 && (c.type === 'attack' || c.type === 'move' || c.type === 'attackMove' || c.type === 'cast'))).toBe(true);
    // Llega la trama rival vacía: se resuelve el turno y avanza 2,0 s.
    session.receive(0, 1, []);
    expect(session.world.time).toBeCloseTo(2.0, 5);
    expect(session.getState().round).toBe(1);
    expect(session.getState().canSubmit).toBe(true);
  });

  it('guarda y carga perfiles personalizados y equipos con sus comportamientos', () => {
    const custom = customProfile({ name: 'Retaguardia', rules: [{ id: 'r1', label: 'Pánico', enabled: true, condition: { metric: 'selfHpPct', op: '<', value: 25 }, action: { stance: 'hold', retreatHpPct: 70 } }] });
    const savedProfile = saveCustomBehavior(custom);
    expect(savedProfile).toBeTruthy();
    const loaded = loadCustomBehaviors();
    expect(loaded.length).toBe(1);
    expect(loaded[0].name).toBe('Retaguardia');
    expect(loaded[0].rules.length).toBe(1);
    expect(loaded[0].rules[0].condition.metric).toBe('selfHpPct');
    expect(mem.getItem(BEHAVIOR_STORAGE_KEY)).toContain('Retaguardia');

    const team = presetTeam('5v5', 'a');
    const behaviors: UnitBehaviorConfig[] = defaultSlotBehaviors(team);
    behaviors[0] = makeSlotBehavior('manual', loaded[0]);
    behaviors[1] = { ...behaviors[1], mode: 'manual' };
    const savedTeam = saveTeamToLibrary('Equipo Auto', '5v5', team, behaviors);
    expect(savedTeam).toBeTruthy();
    const teams = loadSavedTeams();
    expect(teams.length).toBe(1);
    expect(teams[0].behaviors?.length).toBe(5);
    expect(teams[0].behaviors![0].mode).toBe('manual');
    expect(teams[0].behaviors![0].profile?.name).toBe('Retaguardia');
    expect(teams[0].behaviors![1].mode).toBe('manual');
    expect(teams[0].behaviors![2].mode).toBe('auto');
    expect(mem.getItem(TEAM_STORAGE_KEY)).toContain('Retaguardia');

    deleteCustomBehavior(loaded[0].id);
    expect(loadCustomBehaviors().length).toBe(0);
    // Un equipo antiguo sin comportamientos se alinea con los perfiles por rol.
    const legacy = alignSlotBehaviors(team, undefined);
    expect(legacy.length).toBe(5);
    expect(legacy.every((b) => b.mode === 'auto' && b.profile)).toBe(true);
  });

  it('conserva los comportamientos en replays, admite perfiles personalizados y reproduce igual', () => {
    const custom = customProfile({ name: 'Replay Custom' });
    const teams = { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') };
    const behaviors = { a: defaultSlotBehaviors(teams.a), b: defaultSlotBehaviors(teams.b) };
    behaviors.a[0] = makeSlotBehavior('auto', custom);
    behaviors.a[1] = { ...behaviors.a[1], mode: 'manual' };
    const w = runAutoBattle(4242, 20);
    const setupBehaviors = { a: behaviors.a, b: behaviors.b };
    const worldA = new World({ mode: '5v5', mapId: 'highland-crossing', seed: 4242, maxDuration: 20, teams, behaviors: setupBehaviors });
    const aiA = new AutopilotController(0, worldA);
    const aiB = new AutopilotController(1, worldA);
    let guard = 0;
    while (!worldA.result && guard < 4000) { aiA.tick(); aiB.tick(); worldA.step(0.05); guard++; }
    expect(worldA.result).toBeTruthy();
    expect(worldA.initialSetup.behaviors?.a?.[0].profileId).toBe(custom.id);
    expect(worldA.initialSetup.behaviors?.a?.[1].mode).toBe('manual');

    const saved = saveReplay({ ...worldA.initialSetup, rhythm: 'realtime' }, worldA.recordedCommands, 'Auto Replay');
    expect(saved).toBeTruthy();
    const parsed = parseReplayJson(JSON.stringify({ format: 'albion-zvz-replay', version: 1, ...saved }));
    expect(parsed.setup.behaviors?.a?.[0].profile?.name).toBe('Replay Custom');
    expect(parsed.setup.behaviors?.a?.[1].mode).toBe('manual');
    expect(parsed.commands.length).toBe(worldA.recordedCommands.length);

    // Replay determinista: mismas órdenes en el mismo tick => mismo resultado.
    const replayWorld = new World({
      mode: '5v5', mapId: 'highland-crossing', seed: 4242, maxDuration: 20, teams,
      behaviors: parsed.setup.behaviors,
    });
    const sorted = parsed.commands.slice().sort((a, b) => a.tick - b.tick);
    let idx = 0; let steps = 0;
    while (!replayWorld.result && steps < 4000) {
      while (idx < sorted.length && sorted[idx].tick <= replayWorld.tick) {
        const c = sorted[idx++];
        replayWorld.applyCommand(c.player, c);
      }
      replayWorld.step(0.05);
      steps++;
    }
    expect(replayWorld.result).toEqual(worldA.result);
  });

  it('los perfiles de ejemplo de docs/examples respetan el esquema y son válidos para el editor', () => {
    const file = path.join(process.cwd(), 'docs', 'examples', 'autopilot-profiles.json');
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { format: string; version: number; profiles: any[] };
    expect(raw.format).toBe('albion-zvz-autopilot-examples');
    expect(raw.version).toBe(1);
    expect(Array.isArray(raw.profiles)).toBe(true);
    expect(raw.profiles.length).toBeGreaterThanOrEqual(6);
    const names = new Set<string>();
    for (const entry of raw.profiles) {
      const clean = sanitizeBehaviorProfile(entry);
      expect(clean.id.startsWith('custom:'), clean.id).toBe(true);
      expect(clean.builtin).toBe(false);
      expect(clean.name.length).toBeGreaterThan(3);
      expect(names.has(clean.name), 'nombre duplicado: ' + clean.name).toBe(false);
      names.add(clean.name);
      expect(clean.rules.length, clean.name + ' sin reglas').toBeGreaterThan(0);
      expect(validateBehaviorProfile(clean), clean.name + ': ' + validateBehaviorProfile(clean).join('; ')).toEqual([]);
      expect(Object.values(clean.abilityKeys).every((v) => v === true)).toBe(true);
      for (const rule of clean.rules) {
        expect(rule.label.length).toBeGreaterThan(3);
        expect(Object.keys(rule.action).length).toBeGreaterThan(0);
      }
      // El perfil resultante se puede asignar a una unidad y resolver sin errores.
      expect(clean.role).toBe(entry.role);
      const slot = makeSlotBehavior('auto', clean);
      const resolved = alignSlotBehaviors(presetTeam('5v5', 'a'), [slot])[0];
      expect(resolved.profileId).toBe(clean.id);
      expect(resolved.profile?.name).toBe(clean.name);
    }
    expect([...names]).toEqual(expect.arrayContaining([
      'Tanque iniciador', 'Sanador de escuadrón', 'Hostigador', 'Asesino de sanadores', 'Escolta de sanadores', 'Tanque con espera',
      'Kiter de escuadrón', 'Tanque anclado al escuadrón',
    ]));
  });

  it('el comparador A/B usa el autopiloto táctico cuando recibe comportamientos', () => {
    const teams = { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') };
    const behaviors = { a: defaultSlotBehaviors(teams.a), b: defaultSlotBehaviors(teams.b) };
    const res = compareTeams({ mode: '5v5', mapId: 'highland-crossing', teams, iterations: 1, maxDuration: 8, baseSeed: 55, behaviors });
    expect(res.config.autopilot).toBe(true);
    expect(res.matches.length).toBe(1);
    expect(res.matches[0].duration).toBeLessThanOrEqual(8.5);
    const res2 = compareTeams({ mode: '5v5', mapId: 'highland-crossing', teams, iterations: 1, maxDuration: 8, baseSeed: 55, behaviors });
    expect(res2.matches[0]).toEqual(res.matches[0]);
    // Sin comportamientos mantiene la IA clásica (compatibilidad con pruebas anteriores).
    const classic = compareTeams({ mode: '5v5', mapId: 'highland-crossing', teams, iterations: 1, maxDuration: 8, baseSeed: 55 });
    expect(classic.config.autopilot).toBeUndefined();
  });
});
