import { describe, expect, it } from 'vitest';
import { spells } from '../src/data';
import { previewSpell, targetKind, targetingInfo } from '../src/engine/spellmath';
import { BUILD_PRESETS, cloneBuild } from '../src/engine/presets';
import { World } from '../src/engine/world';
import type { Build } from '../src/engine/types';

function hero(overrides: Record<string, string> = {}): Build {
  const b = cloneBuild(BUILD_PRESETS.brawler.build);
  if (overrides.q) b.abilities.q = overrides.q;
  if (overrides.w) b.abilities.w = overrides.w;
  return b;
}
function duelo(abilities: Record<string, string>, enemies = 3) {
  const w = new World({
    mode: '5v5', mapId: 'highland-crossing', seed: 31, maxDuration: 90,
    teams: { a: [hero(abilities)], b: Array.from({ length: enemies }, () => cloneBuild(BUILD_PRESETS.mace.build)) },
  });
  for (const u of w.units) { u.order = 'hold'; u.energy = u.stats.maxEnergy; }
  const caster = w.units.find((u) => u.team === 0)!;
  const foes = w.units.filter((u) => u.team === 1);
  caster.pos = { x: 6, y: 13 };
  foes.forEach((f, i) => { f.pos = { x: 10 + i * 4, y: 13 }; });
  return { w, caster, foes };
}

describe('distinción entre habilidades de suelo y de objetivo', () => {
  it('clasifica correctamente el tipo de objetivo según los datos del cliente', () => {
    // Suelo (se apuntan a un punto y afectan en área).
    for (const id of ['MULTISHOT2', 'GROUNDARROW', 'ARROWRAIN', 'BLACKHOLE', 'CURSED_SPLAT']) {
      expect(targetKind(spells[id]), id).toBe('ground');
      expect(targetingInfo(spells[id])!.isGround, id).toBe(true);
      expect(targetingInfo(spells[id])!.deliverance, id).toBe('ground');
    }
    // Objetivo enemigo, aliado, propia, cualquier unidad y aliado derribado.
    expect(targetKind(spells.AXESMASH)).toBe('enemy');
    expect(targetKind(spells.GENEROUSHEAL)).toBe('ally');
    expect(targetKind(spells.BURNINGARROWS)).toBe('self');
    // Objetivos que permiten apuntar a enemigo, aliado o uno mismo en los datos.
    for (const id of ['SHAPE_W_TETHERBEAM', 'DEATHMARK', 'SWAP', 'CHARGE_SHIELD', 'DYNAMIC_CURSE', 'MIMIC', 'DYNAMIC_DEFENSE', 'SOUL_LINK', 'FROZEN_CRYSTAL', 'FIRESTAFFIGNITE2_SPREAD']) {
      expect(targetKind(spells[id]), id).toBe('any');
    }
    expect(targetKind(spells.RESURRECTION)).toBe('corpse');
    expect(targetingInfo(spells.AXESMASH)!.isUnitTarget).toBe(true);
    expect(targetingInfo(spells.AXESMASH)!.isGround).toBe(false);
    expect(targetingInfo(spells.RESURRECTION)!.targetDescriptionEs).toContain('derribado');
  });

  it('expone etiquetas de objetivo y de ejecución (instantánea, casteo, canalización)', () => {
    const groundCircle = targetingInfo(spells.CURSED_SPLAT)!;
    expect(groundCircle.isGround).toBe(true);
    expect(groundCircle.areaRadius).toBeGreaterThanOrEqual(3);
    expect(groundCircle.targetDescriptionEs).toMatch(/^Suelo · área/);
    const anyCircle = targetingInfo(spells.FROZEN_CRYSTAL)!;
    expect(anyCircle.kind).toBe('any');
    expect(anyCircle.areaRadius).toBeGreaterThanOrEqual(5);
    expect(anyCircle.targetDescriptionEs).toBe('Cualquier unidad');
    const bowRain = targetingInfo(spells.ARROWRAIN)!; // canalización sobre suelo
    expect(bowRain.isGround).toBe(true);
    expect(bowRain.hasChannel).toBe(true);
    expect(bowRain.hasCastTime).toBe(false);
    expect(bowRain.channel?.ticks).toBe(4);
    expect(bowRain.actionLabelEs).toContain('Canalización');
    expect(bowRain.interruptedByMovement).toBe(true);
    const artillery = targetingInfo(spells.FIREARTILLERY)!; // casteo + canalización sobre objetivo
    expect(artillery.isGround).toBe(false);
    expect(artillery.hasCastTime).toBe(true);
    expect(artillery.hasChannel).toBe(true);
    expect(artillery.actionLabelEs).toContain('Casteo');
    expect(artillery.actionLabelEs).toContain('Canalización');
    const smash = targetingInfo(spells.AXESMASH)!; // casteo puro sobre objetivo
    expect(smash.hasCastTime).toBe(true);
    expect(smash.hasChannel).toBe(false);
    expect(smash.actionLabelEs).toMatch(/^Casteo/);
    expect(smash.interruptedByMovement).toBe(true);
    const instant = targetingInfo(spells.BURNINGARROWS)!; // instantánea propia
    expect(instant.hasCastTime).toBe(false);
    expect(instant.hasChannel).toBe(false);
    expect(instant.actionLabelEs).toBe('Instantánea');
    expect(instant.interruptedByMovement).toBe(false);
    const preview = previewSpell('ARROWRAIN', { itemId: 'T', slot: 'weapon', abilityPower: 120, itemPower: 1000, damageGrowth: 1.0918, ccGrowth: 1.0564 });
    expect(preview.targetDescriptionEs).toContain('Suelo');
    expect(preview.actionLabelEs).toContain('Canalización');
    expect(preview.hasChannel).toBe(true);
    expect(preview.interruptedByMovement).toBe(true);
  });

  it('las habilidades de objetivo «cualquiera» aceptan aliados y enemigos como objetivo', () => {
    const w = new World({
      mode: '5v5', mapId: 'highland-crossing', seed: 33, maxDuration: 45,
      teams: { a: [cloneBuild(BUILD_PRESETS.panther.build), cloneBuild(BUILD_PRESETS.hammer.build)], b: [cloneBuild(BUILD_PRESETS.mace.build)] },
    });
    for (const u of w.units) { u.order = 'hold'; u.energy = u.stats.maxEnergy; }
    const caster = w.units[0]; const ally = w.units[1]; const foe = w.units[2];
    caster.pos = { x: 8, y: 13 }; ally.pos = { x: 9, y: 13 }; foe.pos = { x: 12, y: 13 };
    expect(targetingInfo(spells.SHAPE_W_TETHERBEAM)!.kind).toBe('any');
    caster.abilities.w!.spellId = 'SHAPE_W_TETHERBEAM';
    caster.abilities.w!.cooldown.remaining = 0;
    // Atadura sobre un aliado: le aplica el escudo (target 'other' en los datos).
    expect(w.castAbility(caster, 'w', undefined, ally.id)).toBe(true);
    for (let i = 0; i < 6; i++) w.step(0.05);
    expect(ally.statuses.some((s) => s.kind === 'shield' && s.spellId === 'SHAPE_W_TETHERBEAM')).toBe(true);
    expect(targetingInfo(spells.AXESMASH)!.kind).toBe('enemy');
    void foe;
  });

  it('una habilidad de suelo afecta en área a todos los enemigos dentro del radio y no al resto', () => {
    const { w, caster, foes } = duelo({ q: 'MOB_AVALON_ARCHMAGE_SKYBEAM' });
    const [f1, f2, f3] = foes;
    f1.pos = { x: 10, y: 13 };
    f2.pos = { x: 11, y: 13 }; // dentro del radio 2,5 m del punto (10,13)
    f3.pos = { x: 16, y: 13 }; // fuera del área
    const hp = foes.map((f) => f.hp);
    // Se lanza sobre el SUELO (sin targetUnitId) en (10,13).
    expect(w.castAbility(caster, 'q', { x: 10, y: 13 })).toBe(true);
    for (let i = 0; i < 45; i++) w.step(0.05);
    expect(f1.hp).toBeLessThan(hp[0]);
    expect(f2.hp).toBeLessThan(hp[1]);
    expect(Math.round(f3.hp)).toBe(Math.round(hp[2]));
  });

  it('una habilidad de objetivo solo golpea a la unidad seleccionada', () => {
    const { w, caster, foes } = duelo({ q: 'AXESMASH' }, 2);
    const [f1, f2] = foes;
    f1.pos = { x: 8, y: 13 }; f2.pos = { x: 8.4, y: 13 }; // ambas en rango 3 y adyacentes
    const hp = foes.map((f) => f.hp);
    // Se lanza sobre el OBJETIVO f1 (targetUnitId), no sobre el suelo.
    expect(w.castAbility(caster, 'q', undefined, f1.id)).toBe(true);
    for (let i = 0; i < 20; i++) w.step(0.05);
    expect(f1.hp).toBeLessThan(hp[0]);
    expect(Math.round(f2.hp)).toBe(Math.round(hp[1]));
  });
});

describe('casteo y canalización: ambos se interrumpen al moverse', () => {
  it('mover cancela un casteo con tiempo de lanzamiento y evita su efecto', () => {
    const { w, caster, foes } = duelo({ q: 'AXESMASH' }, 1);
    const f = foes[0];
    f.pos = { x: 8, y: 13 };
    const hp0 = f.hp;
    expect(targetingInfo(spells.AXESMASH)!.hasCastTime).toBe(true);
    expect(w.castAbility(caster, 'q', undefined, f.id)).toBe(true);
    expect(caster.casting).toBeTruthy();
    expect(caster.casting!.channel).toBeFalsy();
    for (let i = 0; i < 2; i++) w.step(0.05);
    // Orden de movimiento durante el casteo: se interrumpe inmediatamente.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [caster.id], pos: { x: 2, y: 13 } });
    expect(caster.casting).toBeNull();
    for (let i = 0; i < 25; i++) w.step(0.05);
    expect(f.hp).toBe(hp0);
    expect(caster.statsTotals.damageDealt).toBe(0);
  });

  it('mover cancela una canalización y detiene sus pulsos (igual que el casteo)', () => {
    const { w, caster, foes } = duelo({ q: 'FROSTBEAM' }, 1);
    const f = foes[0];
    f.pos = { x: 8, y: 13 };
    const info = targetingInfo(spells.FROSTBEAM)!;
    expect(info.hasChannel).toBe(true);
    expect(info.hasCastTime).toBe(false);
    expect(w.castAbility(caster, 'q', undefined, f.id)).toBe(true);
    expect(caster.casting?.channel).toBeTruthy();
    for (let i = 0; i < 4; i++) w.step(0.05); // varios pulsos iniciales
    const dmgAfterTicks = caster.statsTotals.damageDealt;
    expect(dmgAfterTicks).toBeGreaterThan(0);
    // Al moverse la canalización termina y no se aplican más pulsos.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'move', unitIds: [caster.id], pos: { x: 2, y: 13 } });
    expect(caster.casting).toBeNull();
    for (let i = 0; i < 30; i++) w.step(0.05);
    expect(caster.statsTotals.damageDealt).toBe(dmgAfterTicks);
    // Control: sin moverse, la canalización sigue aplicando pulsos.
    const ctl = duelo({ q: 'FROSTBEAM' }, 1);
    ctl.foes[0].pos = { x: 8, y: 13 };
    expect(ctl.w.castAbility(ctl.caster, 'q', undefined, ctl.foes[0].id)).toBe(true);
    for (let i = 0; i < 34; i++) ctl.w.step(0.05);
    expect(ctl.caster.statsTotals.damageDealt).toBeGreaterThan(dmgAfterTicks);
  });

  it('también se interrumpe si la unidad es desplazada (empuje) o aturdida mientras canaliza', () => {
    // Empuje/desplazamiento forzado: la posición cambia sin orden de movimiento.
    const a = duelo({ q: 'FROSTBEAM' }, 1);
    a.foes[0].pos = { x: 8, y: 13 };
    expect(a.w.castAbility(a.caster, 'q', undefined, a.foes[0].id)).toBe(true);
    a.w.step(0.05);
    expect(a.caster.casting?.channel).toBeTruthy();
    a.caster.pos = { x: a.caster.pos.x + 1.2, y: a.caster.pos.y }; // desplazamiento externo (empuje/tirón)
    a.w.step(0.05);
    expect(a.caster.casting).toBeNull();
    // Aturdimiento durante una canalización: se interrumpe igualmente.
    const b = duelo({ q: 'FROSTBEAM' }, 1);
    b.foes[0].pos = { x: 8, y: 13 };
    expect(b.w.castAbility(b.caster, 'q', undefined, b.foes[0].id)).toBe(true);
    b.w.step(0.05);
    b.w.applyCC(b.foes[0], b.caster, 'stun', 1.5, 'TEST_STUN', 'Prueba', 'crowdcontrol', { ignoreResist: true });
    b.w.step(0.05);
    expect(b.caster.casting).toBeNull();
  });

  it('un aliado que roza al lanzador no interrumpe su casteo (la separación no cuenta como movimiento)', () => {
    const w = new World({
      mode: '5v5', mapId: 'highland-crossing', seed: 32, maxDuration: 60,
      teams: { a: [hero({ q: 'AXESMASH' }), cloneBuild(BUILD_PRESETS.hammer.build)], b: [cloneBuild(BUILD_PRESETS.mace.build)] },
    });
    for (const u of w.units) { u.order = 'hold'; u.energy = u.stats.maxEnergy; }
    const caster = w.units[0]; const ally = w.units[1]; const foe = w.units[2];
    caster.pos = { x: 8, y: 13 }; ally.pos = { x: 8.2, y: 13 }; foe.pos = { x: 10, y: 13 };
    const hp0 = foe.hp;
    expect(w.castAbility(caster, 'q', undefined, foe.id)).toBe(true);
    for (let i = 0; i < 14; i++) w.step(0.05);
    expect(caster.casting).toBeNull();
    expect(foe.hp).toBeLessThan(hp0);
  });
});
