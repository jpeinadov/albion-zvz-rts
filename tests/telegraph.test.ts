import { describe, expect, it } from 'vitest';
import { BUILD_PRESETS, cloneBuild, presetTeam } from '../src/engine/presets';
import type { Build } from '../src/engine/types';
import { World } from '../src/engine/world';

function archmageWorld(telegraphTeams: (0 | 1)[] = [1], minDelay = 1.0) {
  const player = cloneBuild(BUILD_PRESETS.brawler.build);
  const w = new World({
    mode: '5v5', mapId: 'highland-crossing', seed: 77, maxDuration: 120,
    teams: { a: [player], b: [] },
    mobs: { b: [{ bossId: 'archmage', hpScale: 0.05, dmgScale: 0.5 }] },
    telegraph: { teams: telegraphTeams, minDelay },
  });
  const boss = w.units.find((u) => u.isBoss)!;
  const hero = w.units.find((u) => u.team === 0)!;
  boss.pos = { x: 25, y: 13 };
  hero.pos = { x: 10, y: 13 };
  hero.order = 'hold';
  hero.energy = hero.stats.maxEnergy;
  return { w, boss, hero };
}

function constructWorld() {
  const w = new World({
    mode: '5v5', mapId: 'highland-crossing', seed: 78, maxDuration: 120,
    teams: { a: [cloneBuild(BUILD_PRESETS.brawler.build)], b: [] },
    mobs: { b: [{ bossId: 'construct', hpScale: 0.05, dmgScale: 0.5 }] },
    telegraph: { teams: [1], minDelay: 1.0 },
  });
  const boss = w.units.find((u) => u.isBoss)!;
  const hero = w.units.find((u) => u.team === 0)!;
  boss.pos = { x: 25, y: 13 };
  hero.pos = { x: 10, y: 13 };
  hero.order = 'hold';
  return { w, boss, hero };
}

describe('zonas de aviso (telegráfico) de habilidades enemigas', () => {
  it('marks the damage zone before resolving it and lets a unit dodge by moving out', () => {
    const { w, boss, hero } = archmageWorld();
    const hp0 = hero.hp;
    // El jefe lanza Rayo del cielo (círculo de 2,5 m) sobre el jugador.
    expect(w.castAbility(boss, 'q', { x: hero.pos.x, y: hero.pos.y })).toBe(true);
    expect(w.telegraphs.length).toBe(1);
    const zone = w.telegraphs[0];
    expect(zone.kind).toBe('circle');
    expect(zone.spellId).toBe('MOB_AVALON_ARCHMAGE_SKYBEAM');
    expect(zone.sourceTeam).toBe(1);
    expect(zone.radius).toBeCloseTo(2.5, 3);
    expect(zone.center.x).toBeCloseTo(hero.pos.x, 3);
    expect(zone.center.y).toBeCloseTo(hero.pos.y, 3);
    // hitdelay 1,6 s del hechizo: el aviso da aún más margen (1,7 s).
    expect(zone.impactAt - zone.startAt).toBeGreaterThanOrEqual(1.7 - 1e-6);
    // Antes del impacto no se ha aplicado daño.
    for (let i = 0; i < 14; i++) w.step(0.05);
    expect(hero.hp).toBe(hp0);
    expect(w.telegraphs.length).toBe(1);
    // El jugador reacciona y se aleja de la zona marcada antes del impacto.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: { x: 2, y: 13 } });
    for (let i = 0; i < 26; i++) w.step(0.05);
    expect(w.telegraphs.length).toBe(0);
    expect(hero.hp).toBe(hp0);
  });

  it('applies the effect at impact to units that remain inside the zone', () => {
    const { w, boss, hero } = archmageWorld();
    const hp0 = hero.hp;
    expect(w.castAbility(boss, 'q', { x: hero.pos.x, y: hero.pos.y })).toBe(true);
    expect(w.telegraphs.length).toBe(1);
    for (let i = 0; i < 42; i++) w.step(0.05);
    expect(hero.hp).toBeLessThan(hp0);
    expect(w.telegraphs.length).toBe(0);
  });

  it('telegraphs cone and line areas with the same geometry used by the effect', () => {
    // Construct: Q = barrido en cono (30°, 9 m), E = rayo lineal (3 × 36 m).
    const cone = constructWorld();
    expect(cone.w.castAbility(cone.boss, 'q', { x: 18, y: 13 })).toBe(true);
    // El barrido tiene 1,2 s de lanzamiento: la zona aparece al completarse el casteo.
    for (let i = 0; i < 26; i++) cone.w.step(0.05);
    expect(cone.w.telegraphs.length).toBe(1);
    expect(cone.w.telegraphs[0].kind).toBe('cone');
    expect(cone.w.telegraphs[0].length).toBeCloseTo(9, 3);
    expect(cone.w.telegraphs[0].width).toBeCloseTo((30 * Math.PI) / 180, 3);
    const line = constructWorld();
    expect(line.w.castAbility(line.boss, 'e', { x: 12, y: 13 })).toBe(true);
    for (let i = 0; i < 27; i++) line.w.step(0.05);
    expect(line.w.telegraphs.length).toBe(1);
    expect(line.w.telegraphs[0].kind).toBe('line');
    expect(line.w.telegraphs[0].length).toBeCloseTo(36, 3);
    expect(line.w.telegraphs[0].width).toBeCloseTo(3, 3);
  });

  it('only telegraphs teams configured as enemies (not the player side)', () => {
    const { w, boss, hero } = archmageWorld([1]);
    // El jugador usa el mismo hechizo de área: no se marca zona de aviso porque no es equipo enemigo.
    hero.abilities.q!.spellId = 'MOB_AVALON_ARCHMAGE_SKYBEAM';
    const hpBoss = boss.hp;
    expect(w.castAbility(hero, 'q', { x: boss.pos.x, y: boss.pos.y })).toBe(true);
    expect(w.telegraphs.length).toBe(0);
    for (let i = 0; i < 42; i++) w.step(0.05);
    expect(boss.hp).toBeLessThan(hpBoss);
  });

  it('without telegraph configuration enemy abilities resolve as before (no zones)', () => {
    const { w, boss, hero } = archmageWorld([]);
    expect(w.castAbility(boss, 'q', { x: hero.pos.x, y: hero.pos.y })).toBe(true);
    expect(w.telegraphs.length).toBe(0);
  });

  it('telegraphs also work during turn resolution and the effect can be dodged in that turn', () => {
    const { w, boss, hero } = archmageWorld([1]);
    const hp0 = hero.hp;
    w.beginTurnResolution();
    // El jefe lanza el área al inicio de la resolución (su única acción del turno).
    expect(w.castAbility(boss, 'q', { x: hero.pos.x, y: hero.pos.y })).toBe(true);
    expect(w.telegraphs.length).toBe(1);
    // El jugador tenía preparada una orden de movimiento: sale de la zona durante los 2,0 s.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [hero.id], pos: { x: 2, y: 13 } });
    for (let i = 0; i < 40; i++) w.step(0.05);
    w.endTurnResolution();
    expect(w.telegraphs.length).toBe(0);
    expect(hero.hp).toBe(hp0);
  });
});
