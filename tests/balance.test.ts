import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BALANCE_OPTIONS, formatBalanceReport, runBalanceSuite, runBattleTest,
} from '../src/engine/balance';
import { bossPresetTeam, presetTeam } from '../src/engine/presets';

describe('pruebas automáticas de batallas y balance', () => {
  it('ejecuta una batería mixta (PvP, jefes y turnos) sin anomalías', () => {
    const report = runBalanceSuite({
      battlesPerMatchup: 1, pvpModes: ['5v5', '10v10'], pvpMaps: ['highland-crossing'],
      bossSizes: [20], bossIds: ['construct', 'archmage'], bossBattles: 1,
      pvpDuration: 25, bossDuration: 25, includeTurns: true, turnBattles: 1, turnDuration: 25,
    });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.totals.battles).toBe(6);
    expect(report.matchups.map((m) => m.kind).sort()).toEqual(['boss', 'boss', 'pvp', 'pvp', 'turns', 'turns']);
    for (const b of report.battles) {
      expect(b.ok, b.label + ' ' + b.errors.join('; ')).toBe(true);
      expect(b.errors).toEqual([]);
      expect(Number.isFinite(b.duration)).toBe(true);
      expect(b.duration).toBeLessThanOrEqual(b.maxDuration + 0.25);
      expect(b.commands).toBeGreaterThan(0);
      expect(b.damage.every((d) => Number.isFinite(d) && d >= 0)).toBe(true);
    }
    // Los jefes con habilidades de área numéricas generan zonas de aviso.
    const bossBattles = report.battles.filter((b) => b.kind === 'boss');
    expect(bossBattles.every((b) => b.telegraphs > 0)).toBe(true);
    // Las batallas por turnos registran turnos WEGO y no duplican acciones por unidad.
    const turnBattles = report.battles.filter((b) => b.kind === 'turn');
    expect(turnBattles.every((b) => b.turns > 0)).toBe(true);
    const text = formatBalanceReport(report);
    expect(text).toContain('Simulación automática de batallas');
    expect(text).toContain('Totales: 6 batallas');
  });

  it('es determinista: la misma configuración y semilla produce el mismo informe', () => {
    const opts = {
      battlesPerMatchup: 1, pvpModes: ['5v5' as const], pvpMaps: ['sunken-ruins'],
      bossSizes: [20 as const], bossIds: ['captain'], bossBattles: 1,
      pvpDuration: 20, bossDuration: 20, includeTurns: true, turnBattles: 1, turnDuration: 20,
    };
    const r1 = runBalanceSuite(opts);
    const r2 = runBalanceSuite(opts);
    expect(r1.battles).toEqual(r2.battles);
    expect(r1.matchups).toEqual(r2.matchups);
    expect(r1.totals).toEqual(r2.totals);
  });

  it('detecta y reporta los resultados de un enfrentamiento individual (PvP) y de un jefe', () => {
    const pvp = runBattleTest({
      label: 'test pvp', kind: 'pvp', mode: '5v5', mapId: 'highland-crossing', seed: DEFAULT_BALANCE_OPTIONS.baseSeed,
      maxDuration: 30, rhythm: 'realtime', teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') },
      telegraphed: [0, 1],
    });
    expect(pvp.ok).toBe(true);
    expect(pvp.turns).toBe(0);
    expect(pvp.rhythm).toBe('realtime');
    expect(pvp.score[0] + pvp.score[1]).toBeGreaterThanOrEqual(0);
    expect(pvp.reason === 'elimination' || pvp.reason === 'timeout').toBe(true);
    const boss = runBattleTest({
      label: 'test boss', kind: 'boss', mode: '20v20', mapId: 'highland-crossing', seed: 7,
      maxDuration: 30, rhythm: 'realtime', teams: { a: bossPresetTeam(20), b: [] },
      mobs: { b: [{ bossId: 'construct', hpScale: 1, dmgScale: 1 }] },
      telegraphed: [1],
    });
    expect(boss.ok).toBe(true);
    expect(boss.telegraphs).toBeGreaterThan(0);
    expect(boss.damage[0]).toBeGreaterThan(0);
    expect(boss.damage[1]).toBeGreaterThan(0);
  });

  it('las órdenes por turnos de la simulación respetan una acción por unidad', () => {
    const turn = runBattleTest({
      label: 'test turns', kind: 'turn', mode: '5v5', mapId: 'highland-crossing', seed: 3,
      maxDuration: 30, rhythm: 'turns', teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') },
      telegraphed: [0, 1],
    });
    expect(turn.ok, turn.errors.join('; ')).toBe(true);
    expect(turn.turns).toBeGreaterThan(0);
    expect(turn.warnings.filter((w) => w.includes('más de una acción'))).toEqual([]);
  });
});
