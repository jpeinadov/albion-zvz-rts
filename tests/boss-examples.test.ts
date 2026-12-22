import { describe, expect, it } from 'vitest';
import { dataset } from '../src/data';
import { runBattleTest } from '../src/engine/balance';
import { BOSS_EXAMPLES, bossExampleById } from '../src/engine/exampleBattles';
import { bossModeFor } from '../src/engine/bosses';

describe('batallas de ejemplo contra jefes', () => {
  it('define ejemplos válidos para los jefes reales en 5vBoss, 10vBoss y 20vBoss', () => {
    expect(BOSS_EXAMPLES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(BOSS_EXAMPLES.map((e) => e.id)).size).toBe(BOSS_EXAMPLES.length);
    expect(new Set(BOSS_EXAMPLES.map((e) => e.size))).toEqual(new Set([5, 10, 20]));
    for (const ex of BOSS_EXAMPLES) {
      expect(dataset.bosses[ex.bossId], ex.id).toBeTruthy();
      expect(ex.mode).toBe(bossModeFor(ex.size));
      expect(ex.teams.a).toHaveLength(ex.size);
      expect(ex.teams.b).toHaveLength(0);
      expect(ex.behaviors.a).toHaveLength(ex.size);
      expect(ex.mobs.b).toHaveLength(1);
      expect(ex.mobs.b[0].bossId).toBe(ex.bossId);
      expect(ex.hpScale).toBeGreaterThan(0);
      expect(ex.dmgScale).toBeGreaterThan(0);
      expect(ex.subtitle).toContain('escala de ejemplo');
      expect(ex.maxDuration).toBeGreaterThanOrEqual(120);
      expect(bossExampleById(ex.id)).toBe(ex);
    }
    expect(bossExampleById('no-existe')).toBeUndefined();
  });

  it('los ejemplos son jugables y el equipo con autopiloto derrota al jefe con su semilla fija', () => {
    for (const ex of BOSS_EXAMPLES) {
      const rep = runBattleTest({
        label: ex.label, kind: 'boss', mode: ex.mode, mapId: ex.mapId, seed: ex.seed,
        maxDuration: ex.maxDuration, rhythm: 'realtime',
        teams: { a: ex.teams.a, b: ex.teams.b }, mobs: ex.mobs,
        telegraphed: [1], minDelay: 1.0, playerController: 'autopilot',
      });
      expect(rep.ok, ex.id + ': ' + rep.errors.join('; ')).toBe(true);
      expect(rep.reason, ex.id).toBe('elimination');
      expect(rep.winner, ex.id).toBe(0);
      expect(rep.bossAlive, ex.id).toBe(false);
      expect(rep.bossHpPct, ex.id).toBe(0);
      expect(rep.duration, ex.id).toBeLessThan(ex.maxDuration);
    }
  });
});
