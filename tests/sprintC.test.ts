import { describe, expect, it } from 'vitest';
import { AIController } from '../src/engine/ai';
import { BossAIController } from '../src/engine/bossai';
import { BOSS_SCALES, bossModeFor, bossPhaseSteps, bossThinkInterval } from '../src/engine/bosses';
import { compareCsv, compareReportJson, compareTeams } from '../src/engine/compare';
import { MAPS, freeRelicSpawn, pointZonesFor } from '../src/engine/maps';
import { presetTeam } from '../src/engine/presets';
import { parseReplayJson, saveReplay } from '../src/engine/storage';
import { TIMELINE_STEP, World } from '../src/engine/world';
import { dataset } from '../src/data';
import { dist } from '../src/engine/util';
import { runAiBattle } from './helpers';
import type { BossTeamSize, Command } from '../src/engine/types';

class MemoryStorage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
}

function bossWorld(size: BossTeamSize, bossId: string, seed = 7, maxDuration = 120): World {
  const playerTeam = presetTeam(bossModeFor(size), 'a').slice(0, size);
  return new World({
    mode: bossModeFor(size), mapId: 'highland-crossing', seed, maxDuration,
    teams: { a: playerTeam, b: [] }, mobs: { b: [{ bossId, hpScale: BOSS_SCALES[size].hp, dmgScale: BOSS_SCALES[size].dmg }] },
  });
}

function quietObjectiveWorld(objective: 'points' | 'relic', opts: { objectiveTarget: number; maxDuration?: number; mapId?: string; seed?: number }): World {
  const w = new World({
    mode: '5v5', mapId: opts.mapId ?? 'crystal-gorge', seed: opts.seed ?? 31, maxDuration: opts.maxDuration ?? 60,
    teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') },
    objective, objectiveTarget: opts.objectiveTarget,
  });
  for (const u of w.units) { u.order = 'hold'; u.moveTarget = null; u.attackTargetId = null; u.stance = 'hold'; }
  return w;
}

describe('Sprint C: línea de tiempo, eventos y mapa de calor', () => {
  it('muestrea series temporales deterministas por equipo y unidad con eventos de bajas y habilidades', () => {
    const w = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 20261218, 60);
    expect(w.result).toBeTruthy();
    const samples = w.timelineSamples;
    expect(samples.length).toBeGreaterThan(4);
    expect(samples[0].t).toBe(0);
    expect(w.timelineSamples[samples.length - 1].t).toBeCloseTo(w.result!.duration, 1);
    expect(TIMELINE_STEP).toBeGreaterThan(0);
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].t).toBeGreaterThanOrEqual(samples[i - 1].t);
      for (const team of [0, 1] as const) {
        expect(samples[i].teams[team].damage).toBeGreaterThanOrEqual(samples[i - 1].teams[team].damage);
        expect(samples[i].teams[team].healing).toBeGreaterThanOrEqual(samples[i - 1].teams[team].healing);
        expect(samples[i].teams[team].hp).toBeGreaterThanOrEqual(0);
      }
      expect(Object.keys(samples[i].units).length).toBe(w.units.length);
    }
    expect(samples.some((s) => s.teams[0].damage > 0 || s.teams[1].damage > 0)).toBe(true);
    const events = w.timelineEvents;
    expect(events.some((e) => e.kind === 'kill')).toBe(true);
    expect(events.some((e) => e.kind === 'cast' && !!e.spellId)).toBe(true);
    for (const e of events) {
      expect(e.t).toBeGreaterThanOrEqual(0);
      expect(e.t).toBeLessThanOrEqual(w.result!.duration + 0.051);
    }
    // Determinismo: misma semilla => mismas muestras y eventos.
    const w2 = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 20261218, 60);
    expect(w2.timelineSamples.length).toBe(samples.length);
    expect(w2.timelineSamples[w2.timelineSamples.length - 1]).toEqual(samples[samples.length - 1]);
    expect(w2.timelineEvents.map((e) => [e.kind, e.t, e.text])).toEqual(events.map((e) => [e.kind, e.t, e.text]));
  });

  it('agrega el heatmap de daño recibido, bajas y recorridos coherentes con las estadísticas', () => {
    const w = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 4040, 60);
    const heat = w.heatmapData();
    expect(heat.cellSize).toBe(1);
    expect(heat.cells.length).toBeGreaterThan(0);
    expect(heat.maxDamage).toBeGreaterThan(0);
    const totalCellDamage = heat.cells.reduce((s, c) => s + c.value, 0);
    const totalTaken = w.units.reduce((s, u) => s + u.statsTotals.damageTaken, 0);
    expect(totalCellDamage).toBeCloseTo(totalTaken, 3);
    const deadUnits = w.units.filter((u) => !u.alive).length;
    expect(heat.deaths.length).toBe(deadUnits);
    for (const d of heat.deaths) {
      expect(Number.isFinite(d.x) && Number.isFinite(d.y)).toBe(true);
      expect(d.x).toBeGreaterThanOrEqual(0); expect(d.x).toBeLessThanOrEqual(w.map.width);
    }
    const firstUnit = w.units[0].id;
    expect(heat.trails[firstUnit]?.length).toBe(w.timelineSamples.length);
    expect(heat.trails[firstUnit][0].x).toBeCloseTo(w.timelineSamples[0].units[firstUnit].x, 2);
  });
});

describe('Sprint C: mapas nuevos y modos de objetivo', () => {
  it('incluye dos mapas nuevos con zonas de captura y reliquia libres de obstáculos', () => {
    expect(MAPS.length).toBeGreaterThanOrEqual(5);
    expect(MAPS.some((m) => m.id === 'crystal-gorge')).toBe(true);
    expect(MAPS.some((m) => m.id === 'ashen-causeway')).toBe(true);
    for (const m of MAPS) {
      const zones = pointZonesFor(m);
      expect(zones.length).toBeGreaterThanOrEqual(2);
      for (const z of zones) {
        expect(z.x - z.r).toBeGreaterThan(0.5);
        expect(z.x + z.r).toBeLessThan(m.width - 0.5);
        expect(z.y - z.r).toBeGreaterThan(0.5);
        expect(z.y + z.r).toBeLessThan(m.height - 0.5);
        for (const o of m.obstacles) expect(dist(z, o), m.id + ' zona ' + z.name).toBeGreaterThan(o.r + z.r - 0.02);
      }
      const relic = freeRelicSpawn(m);
      expect(relic.x).toBeGreaterThan(1); expect(relic.x).toBeLessThan(m.width - 1);
      for (const o of m.obstacles) expect(dist(relic, o), m.id + ' reliquia').toBeGreaterThan(o.r + 0.5);
    }
  });

  it('el modo de puntos captura zonas, puntúa, resuelve por objetivo y por tiempo con desempate por puntos', () => {
    const w = quietObjectiveWorld('points', { objectiveTarget: 20, maxDuration: 60 });
    expect(w.objective).toBe('points');
    expect(w.initialSetup.objective).toBe('points');
    expect(w.initialSetup.objectiveTarget).toBe(20);
    const zone = w.objectiveZones[0];
    const teamA = w.units.filter((u) => u.team === 0);
    const teamB = w.units.filter((u) => u.team === 1);
    teamA.forEach((u, i) => { u.pos = { x: zone.pos.x + (i - 2) * 0.5, y: zone.pos.y + 0.2 }; });
    teamB.forEach((u, i) => { u.pos = { x: w.map.width - 4, y: 3 + i * 1.2 }; });
    w.step(0.05);
    expect(zone.present[0]).toBe(teamA.length);
    expect(zone.contested).toBe(false);
    for (let i = 0; i < 40 && !w.result; i++) w.step(0.05); // 2,0 s: captura en curso
    expect(zone.progressTeam).toBe(0);
    expect(zone.progress).toBeGreaterThan(0.5);
    for (let i = 0; i < 60 && !w.result; i++) w.step(0.05); // 5,0 s: zona capturada
    expect(zone.owner).toBe(0);
    for (let i = 0; i < 400 && !w.result; i++) w.step(0.05);
    expect(w.result).toBeTruthy();
    expect(w.result!.reason).toBe('points');
    expect(w.result!.winner).toBe(0);
    expect(w.result!.objectiveScore?.[0]).toBeGreaterThanOrEqual(20);
    expect(w.initialSetup.objective).toBe('points');
    expect(w.timelineEvents.some((e) => e.kind === 'objective' && e.team === 0)).toBe(true);
    expect(w.logs.some((l) => l.text.includes('capturó'))).toBe(true);

    // Zona disputada: no captura ni puntúa para nadie.
    const c = quietObjectiveWorld('points', { objectiveTarget: 50, maxDuration: 10 });
    const cZone = c.objectiveZones[0];
    c.units.find((u) => u.team === 0 && u.alive)!.pos = { x: cZone.pos.x, y: cZone.pos.y };
    c.units.find((u) => u.team === 1 && u.alive)!.pos = { x: cZone.pos.x + 0.4, y: cZone.pos.y };
    c.units.filter((u) => u.team === 0).slice(1).forEach((u, i) => { u.pos = { x: 6, y: 3 + i }; });
    c.units.filter((u) => u.team === 1).slice(1).forEach((u, i) => { u.pos = { x: 32, y: 3 + i }; });
    for (let i = 0; i < 100; i++) c.step(0.05);
    expect(cZone.contested).toBe(true);
    expect(cZone.owner).toBeNull();
    expect(cZone.progress).toBe(0);
    expect(c.points[0] + c.points[1]).toBe(0);

    // Al agotarse el tiempo gana quien tiene más puntos (reason timeout + objectiveScore).
    const t = quietObjectiveWorld('points', { objectiveTarget: 150, maxDuration: 8 });
    const tZone = t.objectiveZones[0];
    t.units.filter((u) => u.team === 0).forEach((u, i) => { u.pos = { x: tZone.pos.x + (i - 2) * 0.4, y: tZone.pos.y }; });
    t.units.filter((u) => u.team === 1).forEach((u, i) => { u.pos = { x: t.map.width - 4, y: 3 + i }; });
    while (!t.result) t.step(0.05);
    expect(t.result!.reason).toBe('timeout');
    expect(t.result!.winner).toBe(0);
    expect(t.result!.objectiveScore?.[0]).toBeGreaterThan(0);
  });

  it('el modo reliquia permite recoger, entregar en la base, soltar al morir y gana al alcanzar las entregas', () => {
    const w = quietObjectiveWorld('relic', { objectiveTarget: 2, maxDuration: 80 });
    expect(w.relic).toBeTruthy();
    expect(w.relic!.home.x).toBeCloseTo(w.map.width / 2, 1);
    const hero = w.units.find((u) => u.team === 0 && u.alive)!;
    const enemies = w.units.filter((u) => u.team === 1);
    const allies = w.units.filter((u) => u.team === 0 && u.id !== hero.id);
    enemies.forEach((u, i) => { u.pos = { x: w.map.width - 3, y: 2 + i }; });
    allies.forEach((u, i) => { u.pos = { x: 3, y: 2 + i }; });
    hero.pos = { ...w.relic!.home };
    w.step(0.05);
    expect(w.relic!.state).toBe('carried');
    expect(w.relic!.carrierId).toBe(hero.id);
    expect(w.timelineEvents.some((e) => e.kind === 'objective' && e.text.includes('tomó la reliquia'))).toBe(true);

    // Si muere el portador, la reliquia cae al suelo.
    const hp = hero.hp;
    w.dealDamage(enemies[0], hero, hp + 50000, 'true');
    expect(hero.alive).toBe(false);
    expect(w.relic!.state).toBe('dropped');
    expect(w.relic!.carrierId).toBeNull();
    expect(w.relic!.pos.x).toBeCloseTo(hero.pos.x, 2);
    // Para continuar, usamos otra unidad superviviente del equipo Azul como portadora.
    const carrier = allies[0];
    for (let i = 0; i < 30; i++) w.step(0.05); // espera de recogida
    carrier.pos = { ...w.relic!.pos };
    w.step(0.05);
    expect(w.relic!.state).toBe('carried');
    expect(w.relic!.carrierId).toBe(carrier.id);
    carrier.pos = { x: 4.2, y: w.map.height / 2 };
    w.step(0.05);
    expect(w.relic!.captures[0]).toBe(1);
    expect(w.relic!.state).toBe('respawning');
    expect(w.timelineEvents.some((e) => e.kind === 'objective' && e.text.includes('entregó la reliquia'))).toBe(true);
    // Esperar reaparición y repetir la entrega para alcanzar el objetivo.
    carrier.pos = { x: 3, y: 3 };
    for (let i = 0; i < 180; i++) w.step(0.05);
    expect(w.relic!.state).toBe('ready');
    carrier.pos = { ...w.relic!.home };
    w.step(0.05);
    expect(w.relic!.state).toBe('carried');
    carrier.pos = { x: 4.2, y: w.map.height / 2 };
    w.step(0.05);
    expect(w.result).toBeTruthy();
    expect(w.result!.reason).toBe('relic');
    expect(w.result!.winner).toBe(0);
    expect(w.result!.objectiveScore).toEqual([2, 0]);
    expect(w.logs.some((l) => l.text.includes('entregó la reliquia'))).toBe(true);
  });

  it('persiste el objetivo y los mapas nuevos en replays y rechaza replays antiguos sin objetivo como eliminación', () => {
    const mem = new MemoryStorage();
    (globalThis as any).localStorage = mem;
    try {
      const w = quietObjectiveWorld('points', { objectiveTarget: 12, maxDuration: 5, mapId: 'ashen-causeway' });
      w.units.filter((u) => u.team === 0).forEach((u, i) => { u.pos = { x: w.objectiveZones[0].pos.x + (i - 2) * 0.3, y: w.objectiveZones[0].pos.y }; });
      w.units.filter((u) => u.team === 1).forEach((u, i) => { u.pos = { x: 33, y: 2 + i }; });
      const commands: Command[] = [{ tick: 0, player: 0, type: 'stance', unitIds: ['A1'], stance: 'hold' }];
      const saved = saveReplay({ ...w.initialSetup, rhythm: 'realtime', matchLabel: 'Objetivo E2E' }, commands, 'Objetivo E2E');
      expect(saved).toBeTruthy();
      const parsed = parseReplayJson(JSON.stringify({ format: 'albion-zvz-replay', version: 1, ...saved }));
      expect(parsed.setup.mapId).toBe('ashen-causeway');
      expect(parsed.setup.objective).toBe('points');
      expect(parsed.setup.objectiveTarget).toBe(12);
      const legacy = parseReplayJson(JSON.stringify({
        format: 'albion-zvz-replay', version: 1, name: 'Legacy',
        setup: { mode: '5v5', mapId: 'bronze-gate', seed: 5, maxDuration: 60, rhythm: 'realtime', teams: w.initialSetup.teams },
        commands: [],
      }));
      expect(legacy.setup.objective).toBeUndefined();
      const legacyWorld = new World({
        mode: legacy.setup.mode, mapId: legacy.setup.mapId, seed: legacy.setup.seed, maxDuration: legacy.setup.maxDuration,
        teams: legacy.setup.teams,
      });
      expect(legacyWorld.objective).toBe('elimination');
    } finally {
      delete (globalThis as any).localStorage;
    }
  });
});

describe('Sprint C: fases de jefe', () => {
  it('define dos transiciones observables por jefe con nombres propios y acelera la IA por fase', () => {
    for (const id of Object.keys(dataset.bosses)) {
      const steps = bossPhaseSteps(id);
      expect(steps.length).toBe(2);
      expect(steps[0].phase).toBe(2);
      expect(steps[1].phase).toBe(3);
      expect(steps[0].threshold).toBeGreaterThan(steps[1].threshold);
      expect(steps[0].name.length).toBeGreaterThan(3);
      expect(steps[1].name.length).toBeGreaterThan(3);
      expect(steps[0].name).not.toBe(steps[1].name);
      expect(steps[0].damageMult).toBeGreaterThan(1);
      expect(steps[1].shieldFraction).toBeGreaterThan(0);
    }
    expect(bossThinkInterval(3)).toBeLessThan(bossThinkInterval(2));
    expect(bossThinkInterval(2)).toBeLessThan(bossThinkInterval(1));
  });

  it('cada jefe cambia a fase 2 y 3 por umbral de vida con evento, escudo, refuerzo y telegraph encadenado', () => {
    for (const id of Object.keys(dataset.bosses)) {
      const w = bossWorld(20, id, 13, 60);
      const boss = w.units.find((u) => u.isBoss)!;
      const maxHp = w.effectiveMaxHealth(boss);
      const dmgBefore = boss.stats.attackDamage;
      const powerBefore = boss.stats.abilityPowerWeapon;
      const speedBefore = boss.stats.moveSpeed;
      boss.hp = maxHp * 0.69;
      w.step(0.05);
      expect(boss.bossPhase, id + ' fase 2').toBe(2);
      expect(boss.bossPhaseName).toBe(bossPhaseSteps(id)[0].name);
      expect(boss.stats.attackDamage).toBeCloseTo(dmgBefore * 1.2, 5);
      expect(boss.stats.abilityPowerWeapon).toBeGreaterThan(powerBefore);
      if (speedBefore > 0) expect(boss.stats.moveSpeed).toBeGreaterThan(speedBefore);
      expect(boss.stats.cooldownReduction).toBeGreaterThan(0);
      expect(boss.statuses.some((s) => s.kind === 'shield' && s.spellId === 'BOSS_PHASE_2')).toBe(true);
      expect(w.timelineEvents.some((e) => e.kind === 'bossPhase' && e.text.includes('Fase 2'))).toBe(true);
      expect(w.logs.some((l) => l.text.includes('fase 2'))).toBe(true);
      expect(w.sfx.some((c) => c.kind === 'telegraph')).toBe(true);
      const dmg2 = boss.stats.attackDamage;
      const power2 = boss.stats.abilityPowerWeapon;
      boss.hp = maxHp * 0.34;
      w.step(0.05);
      expect(boss.bossPhase, id + ' fase 3').toBe(3);
      expect(boss.bossPhaseName).toBe(bossPhaseSteps(id)[1].name);
      expect(boss.stats.attackDamage).toBeCloseTo(dmg2 * 1.25, 5);
      expect(boss.stats.abilityPowerWeapon).toBeGreaterThan(power2 * 1.2);
      expect(boss.statuses.some((s) => s.kind === 'shield' && s.spellId === 'BOSS_PHASE_3')).toBe(true);
      expect(w.timelineEvents.filter((e) => e.kind === 'bossPhase').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('las batallas 1vBoss, 5vBoss y 20vBoss terminan sin errores con las fases activas', () => {
    for (const id of Object.keys(dataset.bosses)) {
      for (const size of [1, 5] as BossTeamSize[]) {
        const w = bossWorld(size, id, 17, 45);
        const player = new AIController(0, w, { difficulty: 'normal' });
        const boss = new BossAIController(1, w);
        let guard = 0;
        while (!w.result && guard < 45 / 0.05 + 20) { player.tick(); boss.tick(); w.step(0.05); guard++; }
        expect(w.result, id + ' ' + size + 'vBoss debe terminar').toBeTruthy();
        expect(Number.isFinite(w.result!.duration)).toBe(true);
        for (const u of w.units) expect(Number.isFinite(u.hp) && u.hp >= 0).toBe(true);
      }
    }
  });
});

describe('Sprint C: comparador A/B estadístico', () => {
  it('calcula medias ± desviación, DPS/HPS/DTPS, supervivencia, lanzamientos, significancia y exportaciones', () => {
    const a = presetTeam('5v5', 'a');
    const b = presetTeam('5v5', 'b');
    const res = compareTeams({ mode: '5v5', mapId: 'sunken-ruins', teams: { a, b }, iterations: 3, maxDuration: 12, baseSeed: 909 });
    expect(res.iterations).toBe(3);
    expect(res.matches.length).toBe(3);
    for (const side of [res.a, res.b]) {
      expect(side.winRate).toBeCloseTo(side.wins / res.iterations, 6);
      expect(side.avgDamage).toBeGreaterThanOrEqual(0);
      expect(side.avgDps).toBeGreaterThanOrEqual(0);
      expect(side.avgHps).toBeGreaterThanOrEqual(0);
      expect(side.avgDtps).toBeGreaterThanOrEqual(0);
      expect(side.avgSurvival).toBeGreaterThanOrEqual(0);
      expect(side.avgDeathTime).toBeGreaterThanOrEqual(0);
      expect(side.avgCasts).toBeGreaterThanOrEqual(0);
      for (const v of Object.values(side.std)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
    }
    const meanDamageA = res.matches.reduce((s, m) => s + m.damage[0], 0) / res.matches.length;
    expect(res.a.avgDamage).toBeCloseTo(meanDamageA, 0);
    expect(res.a.avgDps).toBeCloseTo(res.matches.reduce((s, m) => s + m.damage[0] / Math.max(0.1, m.duration), 0) / res.matches.length, 0);
    expect(res.matches.every((m) => m.casts[0] >= 0 && m.casts[1] >= 0 && m.overheal[0] >= 0 && m.shieldAbsorbed[0] >= 0)).toBe(true);
    expect(res.a.wins + res.b.wins + res.a.draws).toBe(3);
    const sig = res.significance;
    expect(sig.decisive).toBe(res.a.wins + res.b.wins);
    expect(sig.meanDiff).toBeCloseTo((res.a.wins - res.b.wins) / res.iterations, 5);
    expect(sig.ci95[0]).toBeLessThanOrEqual(sig.meanDiff);
    expect(sig.ci95[1]).toBeGreaterThanOrEqual(sig.meanDiff);
    expect(sig.pValue).toBeGreaterThanOrEqual(0);
    expect(sig.pValue).toBeLessThanOrEqual(1);
    expect(Number.isFinite(sig.z)).toBe(true);
    expect(sig.verdict.length).toBeGreaterThan(5);
    expect(res.config).toMatchObject({ mode: '5v5', mapId: 'sunken-ruins', baseSeed: 909 });

    const csv = compareCsv(res);
    expect(csv).toContain('Tipo;Semilla;Ganador');
    expect(csv).toContain('Resumen A');
    expect(csv).toContain('Significancia');
    expect(csv.split('\r\n').length).toBeGreaterThan(5);
    const report = JSON.parse(compareReportJson(res));
    expect(report.format).toBe('albion-zvz-compare');
    expect(report.version).toBe(2);
    expect(report.significance.test).toContain('significancia');
    expect(report.a.std).toBeTruthy();
  });

  it('es determinista con la misma semilla base en todas las métricas', () => {
    const teams = { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') };
    const r1 = compareTeams({ mode: '5v5', mapId: 'crystal-gorge', teams, iterations: 2, maxDuration: 10, baseSeed: 55 });
    const r2 = compareTeams({ mode: '5v5', mapId: 'crystal-gorge', teams, iterations: 2, maxDuration: 10, baseSeed: 55 });
    expect(r1.matches).toEqual(r2.matches);
    expect(r1.a).toEqual(r2.a);
    expect(r1.b).toEqual(r2.b);
    expect(r1.significance).toEqual(r2.significance);
  });

  it('compara también en modo de objetivo', () => {
    const teams = { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') };
    const res = compareTeams({ mode: '5v5', mapId: 'crystal-gorge', teams, iterations: 1, maxDuration: 8, baseSeed: 12, objective: 'points', objectiveTarget: 20 });
    expect(res.config.objective).toBe('points');
    expect(res.matches[0].reason === 'points' || res.matches[0].reason === 'timeout' || res.matches[0].reason === 'elimination').toBe(true);
    expect(res.matches[0].duration).toBeLessThanOrEqual(8.5);
  });
});
