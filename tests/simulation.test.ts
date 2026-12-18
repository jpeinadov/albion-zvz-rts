import { describe, expect, it } from 'vitest';
import { AIController } from '../src/engine/ai';
import { presetTeam } from '../src/engine/presets';
import { runAiBattle } from './helpers';
import { World } from '../src/engine/world';

describe('world simulation', () => {
  it('is deterministic for the same seed and build setup', () => {
    const a1 = presetTeam('5v5', 'a');
    const b1 = presetTeam('5v5', 'b');
    const w1 = runAiBattle('5v5', a1, b1, 777, 20);
    const w2 = runAiBattle('5v5', a1, b1, 777, 20);
    expect(w1.time).toBe(w2.time);
    expect(w1.playerSummaries()).toEqual(w2.playerSummaries());
    expect(w1.units.map((u) => u.pos.x.toFixed(6) + ',' + u.pos.y.toFixed(6))).toEqual(w2.units.map((u) => u.pos.x.toFixed(6) + ',' + u.pos.y.toFixed(6)));
    // Different seed or teams can change the battle state only when randomness is consumed; the baseline is deterministic either way.
    expect(w1.units.length).toBe(10);
  });

  it('a 5v5 AI battle progresses, produces damage and healing, and finishes', () => {
    const w = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 2026, 180);
    expect(w.result).toBeTruthy();
    expect(w.result!.duration).toBeLessThanOrEqual(180.25);
    const sum = w.playerSummaries();
    expect(sum.length).toBe(10);
    expect(sum.reduce((s, p) => s + p.damage, 0)).toBeGreaterThan(5000);
    expect(sum.reduce((s, p) => s + p.healing, 0)).toBeGreaterThan(500);
    expect(w.logs.some((l) => l.kind === 'kill')).toBe(true);
    const aliveTotal = w.units.filter((u) => u.alive).length;
    expect(aliveTotal + w.units.filter((u) => !u.alive).length).toBe(10);
    expect(w.result!.score[0] + w.result!.score[1]).toBe(aliveTotal);
  });

  it('runs 10v10 and 20v20 full-format AI battles without exceptions', () => {
    for (const mode of ['10v10', '20v20'] as const) {
      const w = runAiBattle(mode, presetTeam(mode, 'a'), presetTeam(mode, 'b'), 99, 120);
      expect(w.units.length).toBe(parseInt(mode, 10) * 2);
      expect(w.time).toBeGreaterThan(1);
      expect(w.logs.length).toBeGreaterThan(0);
      expect(Number.isFinite(w.playerSummaries().reduce((s, p) => s + p.damage, 0))).toBe(true);
    }
  }, 30000);

  it('potion applies its buff and respects cooldown', () => {
    const w = new World({ mode: '5v5', mapId: 'highland-crossing', seed: 5, maxDuration: 60, teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') } });
    const tank = w.units[0];
    expect(tank.abilities.potion?.spellId).toBe('POTION_RESISTANCE_P5');
    const ok = w.castAbility(tank, 'potion', tank.pos, tank.id);
    expect(ok).toBe(true);
    const potion = tank.abilities.potion!;
    expect(potion.cooldown.remaining).toBeGreaterThan(90);
    expect(tank.statuses.some((s) => s.kind === 'stat' && s.statType === 'bonusdefensevsplayers' && (s.value ?? 0) > 0.5)).toBe(true);
    const second = w.castAbility(tank, 'potion', tank.pos, tank.id);
    expect(second).toBe(false);
  });
});
