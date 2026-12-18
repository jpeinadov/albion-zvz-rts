import { describe, expect, it } from 'vitest';
import { dataset, spells } from '../src/data';
import { AIController } from '../src/engine/ai';
import { BossAIController } from '../src/engine/bossai';
import { BOSS_SCALES, BOSS_SIZES, bossModeFor } from '../src/engine/bosses';
import { presetTeam } from '../src/engine/presets';
import type { BossTeamSize } from '../src/engine/types';
import { World } from '../src/engine/world';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

function bossWorld(size: BossTeamSize, bossId: string, seed = 7, maxDuration = 180): World {
  const playerTeam = presetTeam(bossModeFor(size), 'a').slice(0, size);
  return new World({
    mode: bossModeFor(size), mapId: 'highland-crossing', seed, maxDuration,
    teams: { a: playerTeam, b: [] }, mobs: { b: [{ bossId, hpScale: BOSS_SCALES[size].hp, dmgScale: BOSS_SCALES[size].dmg }] },
  });
}

describe('boss dataset', () => {
  it('compiles the curated tier-8 bosses with abilities and local icons', () => {
    const bosses = Object.values(dataset.bosses);
    expect(bosses.length).toBeGreaterThanOrEqual(8);
    for (const b of bosses) {
      expect(b.tier).toBe(8);
      expect(b.hp).toBeGreaterThan(100000);
      expect(b.abilities.length).toBeGreaterThanOrEqual(4);
      for (const ab of b.abilities) {
        expect(spells[ab.spellId], b.id + ' -> ' + ab.spellId).toBeTruthy();
        expect(ab.cooldown).toBeGreaterThan(0);
      }
      const iconPath = path.join(process.cwd(), 'public', 'bosses', b.icon);
      expect(existsSync(iconPath), b.icon).toBe(true);
      expect(readFileSync(iconPath).length).toBeGreaterThan(500);
    }
    expect(dataset.bosses.azaryon.name.es).toContain('Azaryon');
    expect(dataset.bosses.construct.hp).toBeGreaterThan(300000);
  });
});

describe('boss encounters', () => {
  it('creates boss units with scaled stats and spells', () => {
    for (const size of BOSS_SIZES) {
      const w = bossWorld(size, 'construct');
      expect(w.units.filter((u) => u.team === 0).length).toBe(size);
      const boss = w.units.find((u) => u.isBoss)!;
      expect(boss).toBeTruthy();
      expect(boss.bossId).toBe('construct');
      expect(boss.hp).toBe(Math.round(dataset.bosses.construct.hp * BOSS_SCALES[size].hp));
      expect(boss.abilities.q?.spellId).toBe(dataset.bosses.construct.abilities[0].spellId);
    }
  });

  it('a 5vBoss AI battle exercises boss abilities without errors', () => {
    const w = bossWorld(5, 'construct', 11, 120);
    const player = new AIController(0, w, { difficulty: 'normal' });
    const boss = new BossAIController(1, w);
    let guard = 0;
    while (!w.result && guard < 2400) { player.tick(); boss.tick(); w.step(0.05); guard++; }
    const sum = w.playerSummaries();
    const bossUnit = w.units.find((u) => u.isBoss)!;
    console.log('construct 5v:', w.time.toFixed(1), 'result', w.result?.winner, w.result?.score, 'boss dmg', Math.round(bossUnit.statsTotals.damageDealt), 'taken', Math.round(bossUnit.statsTotals.damageTaken), 'alive?', bossUnit.alive);
    expect(bossUnit.statsTotals.damageDealt).toBeGreaterThan(500);
    expect(sum.reduce((s, x) => s + x.damage, 0)).toBeGreaterThan(1000);
  });

  it('every boss casts something in a short 20vBoss smoke battle', () => {
    for (const id of Object.keys(dataset.bosses)) {
      const w = bossWorld(20, id, 3, 30);
      const player = new AIController(0, w, { difficulty: 'normal' });
      const boss = new BossAIController(1, w);
      let guard = 0;
      while (!w.result && guard < 400) { player.tick(); boss.tick(); w.step(0.05); guard++; }
      const bossUnit = w.units.find((u) => u.isBoss)!;
      console.log(id, 'dmg', Math.round(bossUnit.statsTotals.damageDealt), 'taken', Math.round(bossUnit.statsTotals.damageTaken), 'hp', Math.round(bossUnit.hp));
      expect(bossUnit.statsTotals.damageDealt, id + ' no hizo daño').toBeGreaterThan(100);
    }
  });
});
