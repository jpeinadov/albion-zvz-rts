import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AIController } from '../src/engine/ai';
import { BossAIController } from '../src/engine/bossai';
import { compareTeams } from '../src/engine/compare';
import { BOSS_SIZES, BOSS_SCALES, bossModeFor } from '../src/engine/bosses';
import { BUILD_PRESETS, bossPresetTeam, cloneBuild, presetTeam } from '../src/engine/presets';
import {
  BUILD_STORAGE_KEY, REPLAY_STORAGE_KEY, TEAM_STORAGE_KEY, deleteSavedBuild, deleteSavedTeam, fitSavedTeam,
  loadSavedBuilds, loadSavedReplays, loadSavedTeams, parseReplayJson, saveBuildToLibrary, saveReplay, saveTeamToLibrary,
} from '../src/engine/storage';
import type { Command } from '../src/engine/types';
import { World } from '../src/engine/world';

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

describe('biblioteca de equipos y builds', () => {
  it('guarda, valida, carga y elimina equipos y builds', () => {
    const team = presetTeam('5v5', 'a');
    const saved = saveTeamToLibrary('Mi ZvZ', '5v5', team);
    expect(saved).toBeTruthy();
    expect(JSON.parse(mem.getItem(TEAM_STORAGE_KEY) || '[]').length).toBe(1);
    const teams = loadSavedTeams();
    expect(teams.length).toBe(1);
    expect(teams[0].name).toBe('Mi ZvZ');
    expect(teams[0].builds.length).toBe(5);
    // Rechaza equipos con builds manipuladas.
    const bad = cloneBuild(BUILD_PRESETS.longbow.build); bad.weapon = 'T7_WEAPON_INEXISTENTE';
    expect(saveTeamToLibrary('Malo', '5v5', [bad])).toBeNull();
    // Ajuste a otro número de ranuras.
    const fitted = fitSavedTeam(saved!, 3, presetTeam('10v10', 'a'));
    expect(fitted.builds.length).toBe(3);
    expect(fitted.notice).toContain('recortado');
    const bigger = fitSavedTeam(saved!, 10, presetTeam('10v10', 'a'));
    expect(bigger.builds.length).toBe(10);
    expect(bigger.notice).toContain('completado');
    deleteSavedTeam(saved!.id);
    expect(loadSavedTeams().length).toBe(0);

    const b = cloneBuild(BUILD_PRESETS.fire.build);
    const sb = saveBuildToLibrary('Fuego T7', b);
    expect(sb).toBeTruthy();
    expect(JSON.parse(mem.getItem(BUILD_STORAGE_KEY) || '[]').length).toBe(1);
    expect(loadSavedBuilds()[0].name).toBe('Fuego T7');
    deleteSavedBuild(sb!.id);
    expect(loadSavedBuilds().length).toBe(0);
  });

  it('tolera almacenamiento corrupto sin lanzar errores', () => {
    mem.setItem(TEAM_STORAGE_KEY, '{no-json');
    expect(loadSavedTeams()).toEqual([]);
    mem.setItem(BUILD_STORAGE_KEY, JSON.stringify([{ id: 'x', name: 'Rota', savedAt: 1, build: { weapon: 'X' } }]));
    expect(loadSavedBuilds()).toEqual([]);
    mem.setItem(REPLAY_STORAGE_KEY, 'null');
    expect(loadSavedReplays()).toEqual([]);
    delete (globalThis as any).localStorage;
    expect(loadSavedTeams()).toEqual([]);
    expect(saveTeamToLibrary('Sin storage', '5v5', presetTeam('5v5', 'a'))).toBeNull();
  });
});

describe('comparador A/B', () => {
  it('enfrenta dos composiciones con IA y agrega resultados', () => {
    const a = presetTeam('5v5', 'a');
    const b = presetTeam('5v5', 'b');
    const seed = 12345;
    const res = compareTeams({ mode: '5v5', mapId: 'highland-crossing', teams: { a, b }, iterations: 2, maxDuration: 30, baseSeed: seed });
    expect(res.iterations).toBe(2);
    expect(res.matches.length).toBe(2);
    expect(res.matches[0].seed).toBe(seed);
    expect(res.matches[1].seed).toBe(seed + 7919);
    expect(res.a.wins + res.b.wins + res.a.draws).toBe(2);
    expect(res.a.draws).toBe(res.b.draws);
    expect(res.a.avgDamage).toBeGreaterThanOrEqual(0);
    expect(res.b.avgAlive).toBeGreaterThanOrEqual(0);
    expect(res.matches.every((m) => m.score[0] >= 0 && m.score[1] >= 0)).toBe(true);
  });

  it('es determinista con la misma semilla base', () => {
    const teams = { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') };
    const r1 = compareTeams({ mode: '5v5', mapId: 'sunken-ruins', teams, iterations: 1, maxDuration: 25, baseSeed: 77 });
    const r2 = compareTeams({ mode: '5v5', mapId: 'sunken-ruins', teams, iterations: 1, maxDuration: 25, baseSeed: 77 });
    expect(r1.matches[0]).toEqual(r2.matches[0]);
  });
});

describe('replays deterministas y exportación', () => {
  function runAiBattle(maxDuration = 40) {
    const w = new World({
      mode: '5v5', mapId: 'highland-crossing', seed: 4242, maxDuration,
      teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') },
    });
    const ai0 = new AIController(0, w, { difficulty: 'normal' });
    const ai1 = new AIController(1, w, { difficulty: 'normal' });
    let steps = 0;
    while (!w.result && steps < (maxDuration + 2) * 20) {
      ai0.tick(); ai1.tick(); w.step(0.05); steps++;
    }
    return w;
  }
  function replay(original: World): World {
    const s = original.initialSetup;
    const w = new World({
      mode: s.mode, mapId: s.mapId, seed: s.seed, maxDuration: s.maxDuration,
      teams: { a: s.teams.a, b: s.teams.b }, mobs: s.mobs,
    });
    const queue = original.recordedCommands.slice().sort((a, b) => a.tick - b.tick);
    let i = 0;
    const applyDue = () => {
      while (i < queue.length && queue[i].tick <= w.tick) {
        const c = queue[i++];
        w.applyCommand(c.player, c);
      }
    };
    let steps = 0;
    while (!w.result && steps < 2000) {
      applyDue();
      w.step(0.05);
      steps++;
    }
    return w;
  }

  it('graba las órdenes aplicadas (incluidas las de la IA) y reproduce la misma partida', () => {
    const original = runAiBattle(40);
    expect(original.recordedCommands.length).toBeGreaterThan(10);
    expect(original.recordedCommands.some((c) => c.player === 0)).toBe(true);
    expect(original.recordedCommands.some((c) => c.player === 1)).toBe(true);
    const copy = replay(original);
    expect(copy.result?.winner).toBe(original.result?.winner);
    expect(copy.result?.duration).toBeCloseTo(original.result?.duration ?? 0, 5);
    expect(copy.result?.score).toEqual(original.result?.score);
    expect(copy.time).toBeCloseTo(original.time, 5);
    for (const u of original.units) {
      const cu = copy.get(u.id)!;
      expect(cu.alive).toBe(u.alive);
      expect(cu.hp).toBeCloseTo(u.hp, 4);
      expect(cu.pos.x).toBeCloseTo(u.pos.x, 5);
      expect(cu.pos.y).toBeCloseTo(u.pos.y, 5);
    }
    expect(copy.recordedCommands.length).toBe(original.recordedCommands.length);
  });

  it('serializa, valida e importa un replay JSON', () => {
    const w = runAiBattle(20);
    const saved = saveReplay({ ...w.initialSetup, rhythm: 'turns', matchLabel: 'Test turns', opponentLabel: 'IA' }, w.recordedCommands, 'Mi replay');
    expect(saved).toBeTruthy();
    expect(loadSavedReplays().length).toBe(1);
    const exported = JSON.stringify({ format: 'albion-zvz-replay', version: 1, name: saved!.name, setup: saved!.setup, commands: saved!.commands, result: w.result });
    const parsed = parseReplayJson(exported);
    expect(parsed.setup.rhythm).toBe('turns');
    expect(parsed.setup.mode).toBe('5v5');
    expect(parsed.commands.length).toBe(w.recordedCommands.length);
    expect(parsed.setup.teams.a.length).toBe(5);
    expect(parsed.result?.winner).toBe(w.result?.winner ?? null);
    // Rechaza archivos inválidos.
    expect(() => parseReplayJson('no es json')).toThrow();
    expect(() => parseReplayJson(JSON.stringify({ hola: 1 }))).toThrow();
    expect(() => parseReplayJson(JSON.stringify({ setup: { mode: '5v5', seed: 1, teams: { a: [{ weapon: 'NOPE' }], b: [] }, rhythm: 'realtime' }, commands: [] }))).toThrow();
  });
});

describe('encuentros PvE', () => {
  it('ofrece plantillas y escalas progresivas para 1vBoss, 5vBoss, 10vBoss y 20vBoss', () => {
    expect(BOSS_SIZES).toEqual([1, 5, 10, 20]);
    for (const s of BOSS_SIZES) {
      expect(bossPresetTeam(s).length).toBe(s);
      expect(bossModeFor(s)).toBe(s <= 5 ? '5v5' : s === 10 ? '10v10' : '20v20');
    }
    expect(BOSS_SCALES[1].hp).toBeLessThan(BOSS_SCALES[5].hp);
    expect(BOSS_SCALES[5].hp).toBeLessThan(BOSS_SCALES[10].hp);
    expect(BOSS_SCALES[10].hp).toBeLessThan(BOSS_SCALES[20].hp);
    expect(BOSS_SCALES[1].dmg).toBeLessThan(BOSS_SCALES[20].dmg);
  });

  it('un 1vBoss y un 10vBoss se resuelven sin errores con las órdenes grabadas', () => {
    const w = new World({
      mode: '5v5', mapId: 'highland-crossing', seed: 11, maxDuration: 40,
      teams: { a: bossPresetTeam(1), b: [] }, mobs: { b: [{ bossId: 'captain', hpScale: BOSS_SCALES[1].hp, dmgScale: BOSS_SCALES[1].dmg }] },
    });
    expect(w.units.filter((u) => u.team === 0).length).toBe(1);
    expect(w.units.filter((u) => u.isBoss && u.bossId === 'captain').length).toBe(1);
    const ai = new AIController(0, w, { difficulty: 'normal' });
    const bossAi = new BossAIController(1, w);
    for (let i = 0; i < 120; i++) { ai.tick(); bossAi.tick(); w.step(0.05); }
    expect(w.units.find((u) => u.isBoss)!.statsTotals.damageDealt).toBeGreaterThan(0);
    const big = new World({
      mode: '10v10', mapId: 'sunken-ruins', seed: 12, maxDuration: 20,
      teams: { a: bossPresetTeam(10), b: [] }, mobs: { b: [{ bossId: 'basilisk', hpScale: BOSS_SCALES[10].hp, dmgScale: BOSS_SCALES[10].dmg }] },
    });
    expect(big.units.filter((u) => u.team === 0).length).toBe(10);
    const aiBig = new AIController(0, big, { difficulty: 'normal' });
    const cmds: Command[] = aiBig.planTurn();
    expect(cmds.length).toBeGreaterThan(0);
  });
});
