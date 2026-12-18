import { describe, expect, it } from 'vitest';
import { dataset } from '../src/data';
import { presetTeam } from '../src/engine/presets';
import { runAiBattle } from './helpers';
import { World } from '../src/engine/world';

describe('resumen de batalla: DPS, HPS, DTPS y desglose por habilidad', () => {
  it('atribuye daño y curación a cada jugador y por habilidad, y calcula las métricas por segundo', () => {
    const w = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 2026, 180);
    expect(w.result).toBeTruthy();
    const elapsed = Math.max(1, w.result!.duration);
    const rows = w.battleSummary();
    expect(rows.length).toBe(w.units.length);
    expect(rows.some((r) => r.damage > 0)).toBe(true);
    expect(rows.some((r) => r.healing > 0)).toBe(true);
    expect(rows.some((r) => r.damageTaken > 0)).toBe(true);

    for (const row of rows) {
      expect(row.dps).toBeCloseTo(row.damage / elapsed, 5);
      expect(row.hps).toBeCloseTo(row.healing / elapsed, 5);
      expect(row.dtps).toBeCloseTo(row.damageTaken / elapsed, 5);
      // La suma del desglose por habilidad coincide con el total (tolerancia de redondeo por tick).
      const sumDamage = row.abilities.reduce((s, a) => s + a.damage, 0);
      const sumHealing = row.abilities.reduce((s, a) => s + a.healing, 0);
      expect(Math.abs(sumDamage - row.damage)).toBeLessThanOrEqual(rows.length);
      expect(Math.abs(sumHealing - row.healing)).toBeLessThanOrEqual(rows.length);
      // Ordenado por daño + curación descendente.
      for (let i = 1; i < row.abilities.length; i++) {
        const prev = row.abilities[i - 1];
        const cur = row.abilities[i];
        expect(prev.damage + prev.healing + prev.shieldAbsorbed).toBeGreaterThanOrEqual(cur.damage + cur.healing + cur.shieldAbsorbed);
      }
    }

    // Hay habilidades reales del dataset con lanzamientos registrados y daño/curación asociados.
    const abilityRows = rows.flatMap((r) => r.abilities);
    expect(abilityRows.some((a) => !!dataset.spells[a.spellId] && a.casts > 0)).toBe(true);
    expect(abilityRows.some((a) => !!dataset.spells[a.spellId] && a.damage > 0)).toBe(true);
    expect(abilityRows.some((a) => !!dataset.spells[a.spellId] && a.healing > 0)).toBe(true);
    // Los totales por jugador siguen coincidiendo con playerSummaries().
    const legacy = w.playerSummaries();
    for (const row of rows) {
      const l = legacy.find((p) => p.name === row.name && p.team === row.team)!;
      expect(row.damage).toBe(l.damage);
      expect(row.healing).toBe(l.healing);
      expect(row.damageTaken).toBe(l.damageTaken);
      expect(row.kills).toBe(l.kills);
    }
  });

  it('el resumen es determinista para la misma semilla y se actualiza en vivo', () => {
    const a = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 777, 20);
    const b = runAiBattle('5v5', presetTeam('5v5', 'a'), presetTeam('5v5', 'b'), 777, 20);
    expect(a.battleSummary()).toEqual(b.battleSummary());
    // Durante la batalla (sin resultado) las métricas usan el tiempo transcurrido.
    const live = a.battleSummary();
    const elapsed = Math.max(1, a.time);
    for (const row of live) expect(row.dps).toBeCloseTo(row.damage / elapsed, 5);
  });

  it('registra overheal y daño absorbido por escudos en el jugador y en la habilidad', () => {
    const w = new World({ mode: '5v5', mapId: 'highland-crossing', seed: 3, maxDuration: 60, teams: { a: presetTeam('5v5', 'a'), b: presetTeam('5v5', 'b') } });
    const healer = w.units[1];
    const target = w.units[0];
    target.hp = w.effectiveMaxHealth(target);
    const beforeHeal = w.battleSummary().find((r) => r.unitId === healer.id)!;
    const returned = w.healUnit(healer, target, 500, { spellId: 'TEST_OVERHEAL', spellName: 'Curación de prueba' });
    expect(returned).toBe(0);
    const row = w.battleSummary().find((r) => r.unitId === healer.id)!;
    expect(row.healing).toBe(beforeHeal.healing);
    expect(row.overheal).toBeGreaterThan(0);
    const ability = row.abilities.find((a) => a.spellId === 'TEST_OVERHEAL')!;
    expect(ability).toBeTruthy();
    expect(ability.healing).toBe(0);
    expect(ability.overheal).toBe(row.overheal);
    expect(ability.casts).toBe(0);

    const attacker = w.units[0];
    const victim = w.units.find((u) => u.team === 1)!;
    victim.statuses.push({
      uid: 9001, kind: 'shield', spellId: 'SHIELD_COMMUNITY_TEST', spellName: 'Escudo de prueba', category: 'buff',
      sourceUnitId: attacker.id, sourceTeam: 0, sourceItemId: 'TEST', appliedAt: 0, duration: 10, remaining: 10,
      shield: { initial: 1000, remaining: 1000 },
    });
    const beforeRow = w.battleSummary().find((r) => r.unitId === attacker.id)!;
    const beforeAbility = beforeRow.abilities.find((a) => a.spellId === 'SHIELD_COMMUNITY_TEST')?.shieldAbsorbed ?? 0;
    const dealt = w.dealDamage(attacker, victim, 300, 'true', { spellId: 'HIT_TEST', spellName: 'Golpe de prueba' });
    const afterRow = w.battleSummary().find((r) => r.unitId === attacker.id)!;
    const afterAbility = afterRow.abilities.find((a) => a.spellId === 'SHIELD_COMMUNITY_TEST')!.shieldAbsorbed;
    expect(dealt).toBeGreaterThan(0);
    expect(afterAbility - beforeAbility).toBe(dealt);
    expect(afterRow.shieldAbsorbed - beforeRow.shieldAbsorbed).toBe(dealt);
  });
});
