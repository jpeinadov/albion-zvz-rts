import { describe, expect, it } from 'vitest';
import { dataset, items, spells } from '../src/data';
import { makeBuild } from '../src/engine/builds';
import { BUILD_PRESETS, cloneBuild } from '../src/engine/presets';
import type { Build, SpellSource, UnitState } from '../src/engine/types';
import { World } from '../src/engine/world';

function testBuild(weapon: string, ability: Record<string, string | null>, extra?: Partial<Build>): Build {
  const head = 'T7_HEAD_LEATHER_SET3', armor = 'T7_ARMOR_LEATHER_SET3', shoes = 'T7_SHOES_LEATHER_SET3';
  const b = makeBuild({ weapon, head, armor, shoes, cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON' }, ability as any, { name: 'Test ' + weapon });
  return { ...b, ...extra };
}
function enemyOf(w: World) {
  return w.units.find((u) => u.team === 1)!;
}
function duel(a: Build[], b: Build[], seed = 7) {
  const w = new World({ mode: '5v5', mapId: 'highland-crossing', seed, maxDuration: 90, teams: { a: a.map(cloneBuild), b: b.map(cloneBuild) } });
  for (const u of w.units) { u.order = 'hold'; u.energy = u.stats.maxEnergy; }
  return w;
}
const ENEMY = () => [cloneBuild(BUILD_PRESETS.mace.build)];
function moveUnit(w: World, unit: UnitState, pos: { x: number; y: number }) {
  w.applyCommand(unit.team, { tick: w.tick, player: unit.team, type: 'move', unitIds: [unit.id], pos });
}
function source(ap = 100): SpellSource {
  return { itemId: 'TEST', slot: 'weapon', abilityPower: ap, itemPower: 1100, damageGrowth: 1.0918, ccGrowth: 1.0564, unscaled: true };
}

describe('Auditoría de habilidades: mecánicas del cliente verificadas', () => {
  it('resetcooldowns reinicia la habilidad de la ranura indicada (Disparo rápido → Q, Destello de perspicacia → armadura)', () => {
    const archer = testBuild('T7_2H_LONGBOW', { q: 'MULTISHOT2', w: 'SPEEDSHOT2' });
    const w = duel([archer], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: e.pos.x - 6, y: e.pos.y };
    expect(w.castAbility(u, 'q', { x: e.pos.x, y: e.pos.y })).toBe(true);
    expect(u.abilities.q.cooldown.remaining).toBeGreaterThan(1);
    w.step(0.05);
    expect(w.castAbility(u, 'w', undefined, e.id)).toBe(true);
    for (let i = 0; i < 3; i++) w.step(0.05);
    expect(u.abilities.q.cooldown.remaining).toBeCloseTo(0, 5);

    const w2 = duel([testBuild('T7_2H_HAMMER', {})], ENEMY());
    const u2 = w2.units[0];
    u2.abilities.head = { key: 'head', spellId: 'ARMOR_CD_RESET', source: source(100), cooldown: { remaining: 0, total: 1 } };
    expect(u2.abilities.armor).toBeTruthy();
    u2.abilities.armor.cooldown.remaining = 40;
    u2.abilities.armor.cooldown.total = 40;
    expect(w2.castAbility(u2, 'head', undefined, u2.id)).toBe(true);
    for (let i = 0; i < 14; i++) w2.step(0.05);
    expect(u2.abilities.armor.cooldown.remaining).toBeCloseTo(0, 5);
  });

  it('respeta castablewhenstunned / castablewhensilenced (poción de limpieza, Purificación) y bloquea el resto', () => {
    const build = testBuild('T7_2H_HAMMER', {});
    const w = duel([build], ENEMY());
    const u = w.units[0]; const e = enemyOf(w);
    u.abilities.head = { key: 'head', spellId: 'SELF_CLEANSE', source: source(100), cooldown: { remaining: 0, total: 1 } };
    e.pos = { x: u.pos.x + 2, y: u.pos.y };
    expect(w.applyCC(e, u, 'stun', 1.5, 'TEST_STUN', 'Prueba', 'crowdcontrol')).toBe(true);
    u.abilities.q.cooldown.remaining = 0;
    // Q normal no se puede lanzar aturdido.
    expect(w.castAbility(u, 'q', undefined, e.id)).toBe(false);
    // Purificación (head) sí puede usarse mientras estás aturdido y limpia el CC.
    expect(w.castAbility(u, 'head', undefined, u.id)).toBe(true);
    w.step(0.05);
    expect(w.hasCC(u, 'stun')).toBe(false);

    // Poción de limpieza mientras estás silenciado.
    const w2 = duel([build], ENEMY());
    const u2 = w2.units[0]; const e2 = enemyOf(w2);
    e2.pos = { x: u2.pos.x + 2, y: u2.pos.y };
    expect(w2.applyCC(e2, u2, 'silence', 1.5, 'TEST_SILENCE', 'Prueba', 'crowdcontrol')).toBe(true);
    expect(w2.castAbility(u2, 'potion', undefined, u2.id)).toBe(true);
    w2.step(0.05);
    expect(w2.hasCC(u2, 'silence')).toBe(false);
  });

  it('cannotreceivehealing bloquea la curación recibida (Corte prohibido)', () => {
    const w = duel([testBuild('T7_MAIN_DAGGER', { w: 'DEEPCUTS' }), cloneBuild(BUILD_PRESETS.nature.build)], ENEMY());
    const rogue = w.units[0]; const healer = w.units[1]; const enemy = enemyOf(w);
    rogue.pos = { x: 10, y: 13 }; healer.pos = { x: 9, y: 13 }; enemy.pos = { x: 11, y: 13 };
    expect(w.castAbility(rogue, 'w', undefined, enemy.id)).toBe(true);
    expect(enemy.alive).toBe(true);
    expect(w.healUnit(healer, enemy, 100, { spellName: 'Prueba', isAbility: true })).toBe(0);
    for (let i = 0; i < 36; i++) w.step(0.05);
    expect(w.healUnit(healer, enemy, 100, { spellName: 'Prueba', isAbility: true })).toBeGreaterThan(0);
  });

  it('flags de CC (ignorar resistencia, bonos y DR) y sueño que se rompe con daño (K.O.)', () => {
    const w = duel([cloneBuild(BUILD_PRESETS.realmbreaker.build)], ENEMY());
    const caster = w.units[0]; const target = enemyOf(w);
    target.pos = { x: caster.pos.x + 1.2, y: caster.pos.y };
    target.stats.ccResistance = 500;
    // Lisiar aplica slow de 4 s ignorando resistencia a CC, bonos y DR (datos del cliente).
    w.beginSpell(caster, undefined, source(), spells.LEGBREAKER, target, target.pos, { x: 1, y: 0 });
    for (let i = 0; i < 3; i++) w.step(0.05);
    const slow = target.statuses.find((s) => s.kind === 'cc' && s.ccType === 'slow')!;
    expect(slow).toBeTruthy();
    expect(slow.duration).toBeCloseTo(4, 2);

    // K.O. duerme (stun con damagebreakseffect) y el daño posterior lo despierta.
    const w2 = duel([cloneBuild(BUILD_PRESETS.hammer.build)], ENEMY());
    const c2 = w2.units[0]; const t2 = enemyOf(w2);
    t2.passives = [];
    t2.pos = { x: c2.pos.x + 1.2, y: c2.pos.y };
    w2.beginSpell(c2, undefined, source(), spells.KNOCKOUT, t2, t2.pos, { x: 1, y: 0 });
    for (let i = 0; i < 6; i++) w2.step(0.05);
    const sleep = t2.statuses.find((s) => s.kind === 'cc' && s.ccType === 'stun');
    expect(sleep).toBeTruthy();
    expect(sleep!.breakOnDamage).toBe(true);
    w2.dealDamage(c2, t2, 10, 'true', { ignoreResilience: true });
    expect(t2.statuses.some((s) => s.kind === 'cc' && s.ccType === 'stun')).toBe(false);
  });

  it('pasivas CastFinished/GotStunned (báculo arcano y capa Fort Sterling) y drenaje de vida en autoataques', () => {
    // Báculo arcano: tras lanzar cualquier hechizo obtiene +33 % alcance y velocidad de ataque.
    const arcane = cloneBuild(BUILD_PRESETS.arcane.build);
    const w = duel([arcane], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: e.pos.x - 3, y: e.pos.y };
    const baseRange = w.getAttackRange(u);
    expect(u.passives.some((p) => p.spellId === 'PASSIVE_ATTACKBUFF_ARCANESTAFF')).toBe(true);
    expect(w.castAbility(u, 'q', { x: e.pos.x, y: e.pos.y })).toBe(true);
    for (let i = 0; i < 30 && !u.statuses.some((s) => s.statType === 'attackrangebonus'); i++) w.step(0.05);
    expect(u.statuses.some((s) => s.statType === 'attackrangebonus')).toBe(true);
    expect(w.getAttackRange(u)).toBeGreaterThan(baseRange * 1.2);
    // La pasiva CastFinished de reinicio de Q también acumula cargas y reinicia Q.
    expect(u.statuses.some((s) => s.spellId === 'PASSIVE_ARCANE_ATTACKBUFF_STACK') || u.spellCharges['PASSIVE_ARCANE_ATTACKBUFF_STACK']).toBeTruthy();

    // Capa Fort Sterling: al ser aturdido limpia el CC y activa su cooldown (no vuelve a activarse).
    const w2 = duel([ENEMY()[0]], [cloneBuild(BUILD_PRESETS.longbow.build)]);
    const victim = w2.units[0]; const smiter = enemyOf(w2);
    expect(victim.passives.some((p) => p.spellId === 'PASSIVE_CAPE_FORTSTERLING')).toBe(true);
    expect(w2.applyCC(smiter, victim, 'stun', 2, 'TEST_STUN', 'Prueba', 'crowdcontrol')).toBe(true);
    expect(w2.hasCC(victim, 'stun')).toBe(false);
    expect(victim.statuses.some((s) => s.spellId === 'PASSIVE_CAPE_FORTSTERLING_COOLDOWN')).toBe(true);
    expect(victim.statuses.some((s) => s.category === 'cape_cooldown' || spells[s.spellId]?.category === 'cape_cooldown')).toBe(true);
    // CLEANSE_EFFECT otorga 1 s de inmunidad a CC: el segundo aturdimiento inmediato se bloquea…
    expect(w2.applyCC(smiter, victim, 'stun', 2, 'TEST_STUN_2', 'Prueba 2', 'crowdcontrol')).toBe(false);
    // …pero pasado ese segundo, el cooldown de la capa impide que vuelva a limpiarlo.
    for (let i = 0; i < 25; i++) w2.step(0.05);
    expect(w2.applyCC(smiter, victim, 'stun', 2, 'TEST_STUN_3', 'Prueba 3', 'crowdcontrol')).toBe(true);
    expect(w2.hasCC(victim, 'stun')).toBe(true);

    // Drenar sangre (pasiva de daga): cada autoataque cura un % del daño infligido.
    const w3 = duel([testBuild('T7_MAIN_DAGGER', {})], ENEMY());
    const rogue = w3.units[0]; const dummy = enemyOf(w3);
    rogue.pos = { x: 10, y: 13 }; dummy.pos = { x: 10.8, y: 13 };
    rogue.passives = [{ spellId: 'PASSIVE_HEALTHCHANCE_DAGGER', source: source() }];
    rogue.hp = w3.effectiveMaxHealth(rogue) * 0.5;
    const hp0 = rogue.hp;
    w3.applyCommand(0, { tick: w3.tick, player: 0, type: 'attack', unitIds: [rogue.id], targetUnitId: dummy.id });
    for (let i = 0; i < 30; i++) w3.step(0.05);
    expect(rogue.statsTotals.healingDone).toBeGreaterThan(0);
    expect(rogue.hp).toBeGreaterThan(hp0);
  });

  it('aplica auras (Enfebelecer) e invisibilidad con ruptura al lanzar (Emboscada)', () => {
    const w = duel([cloneBuild(BUILD_PRESETS.hammer.build)], [cloneBuild(BUILD_PRESETS.longbow.build)]);
    const caster = w.units[0]; const enemy = enemyOf(w);
    caster.pos = { x: 12, y: 13 }; enemy.pos = { x: 15, y: 13 };
    w.beginSpell(caster, undefined, source(), spells.ENFEEBLEAURA, caster, caster.pos, { x: 1, y: 0 });
    for (let i = 0; i < 10; i++) w.step(0.05);
    expect(enemy.statuses.some((s) => s.spellId === 'ENFEEBLEAURA_EFFECT')).toBe(true);
    expect(enemy.statuses.some((s) => s.kind === 'cc' && s.ccType === 'slow')).toBe(true);

    const w2 = duel([cloneBuild(BUILD_PRESETS.bloodletter.build)], ENEMY());
    const stealth = w2.units[0]; const foe = enemyOf(w2);
    stealth.pos = { x: 10, y: 13 }; foe.pos = { x: 20, y: 13 };
    stealth.passives = [];
    w2.beginSpell(stealth, undefined, source(), spells.AMBUSH, stealth, stealth.pos, { x: 1, y: 0 });
    for (let i = 0; i < 5; i++) w2.step(0.05);
    expect(stealth.statuses.some((s) => s.kind === 'invisibility')).toBe(true);
    expect(w2.isTargetable(stealth)).toBe(false);
    stealth.abilities.q.cooldown.remaining = 0;
    expect(w2.castAbility(stealth, 'q', undefined, foe.id)).toBe(true);
    expect(stealth.statuses.some((s) => s.kind === 'invisibility')).toBe(false);
    expect(w2.isTargetable(stealth)).toBe(true);
  });

  it('cadenas (Materia oscura), objetivos guardados (Obelisco glacial), robo de vida de comida y knockback por distancia', () => {
    // Materia oscura rebota hasta 7 enemigos dentro de 9 m del último impactado.
    const w = duel([testBuild('T7_2H_CURSEDSTAFF', { w: 'DARKMATTER' })], [cloneBuild(BUILD_PRESETS.mace.build), cloneBuild(BUILD_PRESETS.holy.build), cloneBuild(BUILD_PRESETS.fire.build)]);
    const caster = w.units[0];
    const enemies = w.units.filter((u) => u.team === 1);
    caster.pos = { x: 7, y: 13 };
    enemies[0].pos = { x: 12, y: 13 }; enemies[1].pos = { x: 15, y: 13 }; enemies[2].pos = { x: 18, y: 13 };
    for (const e of enemies) { e.passives = []; }
    const hpBefore = enemies.map((e) => e.hp);
    expect(w.castAbility(caster, 'w', undefined, enemies[0].id)).toBe(true);
    for (let i = 0; i < 30; i++) w.step(0.05);
    const hitCount = enemies.filter((e, i) => e.hp < hpBefore[i]).length;
    expect(hitCount).toBeGreaterThanOrEqual(2);

    // Obelisco glacial: el segundo lanzamiento usa la posición guardada del primero.
    const w2 = duel([testBuild('T7_2H_GLACIALSTAFF', { w: 'ICE_SCULPTURE' })], ENEMY());
    const ice = w2.units[0]; const foe = enemyOf(w2);
    ice.pos = { x: 8, y: 13 }; foe.pos = { x: 14, y: 13 }; foe.passives = [];
    expect(w2.castAbility(ice, 'w', { x: 14, y: 13 })).toBe(true);
    for (let i = 0; i < 20 && !ice.storedTargets?.SCULP; i++) w2.step(0.05);
    expect(ice.storedTargets?.SCULP).toBeTruthy();
    expect(w2.castAbility(ice, 'w', { x: 2, y: 2 })).toBe(true);
    const foeHp = foe.hp;
    for (let i = 0; i < 50; i++) w2.step(0.05);
    expect(foe.hp).toBeLessThan(foeHp);

    // Comida de robo de vida: aplica el estado healonhit y cura al infligir daño.
    const w3 = duel([testBuild('T7_2H_LONGBOW', {}, { food: 'T7_MEAL_ROAST' })], ENEMY());
    const archer = w3.units[0]; const target3 = enemyOf(w3);
    archer.pos = { x: 10, y: 13 }; target3.pos = { x: 12, y: 13 };
    archer.passives = []; target3.passives = [];
    expect(archer.statuses.some((s) => s.kind === 'healonhit')).toBe(true);
    archer.hp = w3.effectiveMaxHealth(archer) * 0.5;
    const hp0 = archer.hp;
    w3.applyCommand(0, { tick: w3.tick, player: 0, type: 'attack', unitIds: [archer.id], targetUnitId: target3.id });
    for (let i = 0; i < 30; i++) w3.step(0.05);
    expect(archer.statsTotals.healingDone).toBeGreaterThan(0);
    expect(archer.hp).toBeGreaterThan(hp0);

    // Knockback usa la distancia del cliente (BACK_SLASH: 8 m hacia atrás).
    const w4 = duel([cloneBuild(BUILD_PRESETS.bloodletter.build)], ENEMY());
    const back = w4.units[0];
    back.pos = { x: 24, y: 13 };
    w4.beginSpell(back, undefined, source(), spells.BACK_SLASH, undefined, { x: 26, y: 13 }, { x: 1, y: 0 });
    for (let i = 0; i < 10; i++) w4.step(0.05);
    expect(back.pos.x).toBeCloseTo(16, 0);
  });

  it('arma de Caballero/Martlock: la capa de Martlock solo salta al bajar del 25 % de vida', () => {
    const w = duel([ENEMY()[0]], [cloneBuild(BUILD_PRESETS.fire.build)]);
    const victim = w.units[0]; const foe = enemyOf(w);
    victim.passives = [{ spellId: 'PASSIVE_CAPE_MARTLOCK', source: source() }];
    victim.hp = w.effectiveMaxHealth(victim);
    w.dealDamage(foe, victim, 50, 'true', { ignoreResilience: true });
    expect(victim.statuses.some((s) => s.spellId === 'PASSIVE_CAPE_MARTLOCK_EFFECT')).toBe(false);
    victim.hp = w.effectiveMaxHealth(victim) * 0.2;
    w.dealDamage(foe, victim, 50, 'true', { ignoreResilience: true });
    expect(victim.statuses.some((s) => s.spellId === 'PASSIVE_CAPE_MARTLOCK_EFFECT')).toBe(true);
    expect(victim.statuses.some((s) => s.category === 'cape_cooldown' || spells[s.spellId]?.category === 'cape_cooldown')).toBe(true);
  });

  it('attackrangebonus es multiplicativo y los bonus vs monstruos se aplican a jefes', () => {
    const w = duel([cloneBuild(BUILD_PRESETS.fire.build)], [cloneBuild(BUILD_PRESETS.mace.build)]);
    const u = w.units[0];
    const base = w.getAttackRange(u);
    u.statuses.push({ uid: 900, kind: 'stat', spellId: 'TEST_RANGE', spellName: 'Alcance', category: 'buff', sourceUnitId: u.id, sourceTeam: u.team, sourceItemId: '', appliedAt: 0, duration: 5, remaining: 5, statType: 'attackrangebonus', value: 0.5 });
    expect(w.getAttackRange(u)).toBeCloseTo(base * 1.5, 5);

    const bossWorld = new World({
      mode: '20v20', mapId: 'highland-crossing', seed: 3, maxDuration: 30, teams: { a: [cloneBuild(BUILD_PRESETS.fire.build)], b: [] },
      mobs: { b: [{ bossId: dataset.bosses.azaryon ? 'azaryon' : Object.keys(dataset.bosses)[0], hpScale: 10, dmgScale: 0.01 }] },
    });
    const mob = bossWorld.units.find((x: UnitState) => x.isBoss)!;
    expect(bossWorld.getBonusDefense(mob, false)).toBeGreaterThanOrEqual(0);
    expect(bossWorld.getBonusDefense(mob, true)).toBeGreaterThanOrEqual(0);
    void items;
  });

  it('canalizaciones: allowmovement, coste por pulso, cancelación al moverse y endeffect (Torbellino, Lluvia de flechas, Descarga ártica)', () => {
    // Torbellino (hacha): permite moverse mientras canaliza, gasta 4 de energía por pulso y
    // AXEWHIRLWIND_CLEANUP (endeffect) elimina el buff de velocidad al terminar.
    const w = duel([testBuild('T7_2H_AXE', { e: 'AXEWHIRLWIND2' })], ENEMY());
    const u = w.units[0]; const e = enemyOf(w);
    u.passives = []; e.passives = [];
    u.pos = { x: 20, y: 13 }; e.pos = { x: 22, y: 13 };
    const energy0 = u.energy;
    const tickCost = 4 * (1 - w.getEnergyCostReduction(u));
    expect(w.castAbility(u, 'e')).toBe(true);
    expect(u.casting).toBeTruthy();
    expect(u.energy).toBeCloseTo(energy0 - tickCost, 1); // initialeffectinterval = 0: primer pulso inmediato
    w.step(0.05);
    moveUnit(w, u, { x: 24, y: 13 });
    for (let i = 0; i < 10; i++) w.step(0.05);
    expect(u.casting).toBeTruthy(); // sigue canalizando mientras se desplaza
    expect(u.pos.x).toBeGreaterThan(22);
    for (let i = 0; i < 70; i++) w.step(0.05);
    expect(u.casting).toBeFalsy();
    expect(u.statuses.some((s) => s.spellId === 'AXEWHIRLWIND_MOVESPEEDBUFF')).toBe(false);

    // Lluvia de flechas no permite movimiento: mover cancela la canalización.
    const w2 = duel([testBuild('T7_2H_LONGBOW', { e: 'ARROWRAIN' })], ENEMY());
    const u2 = w2.units[0]; const e2 = enemyOf(w2);
    u2.passives = []; e2.passives = [];
    u2.pos = { x: 10, y: 13 }; e2.pos = { x: 17, y: 13 };
    expect(w2.castAbility(u2, 'e', { x: 17, y: 13 })).toBe(true);
    w2.step(0.05);
    expect(u2.casting).toBeTruthy();
    moveUnit(w2, u2, { x: 9, y: 13 });
    expect(u2.casting).toBeFalsy();

    // Descarga ártica: cada descarga cuesta 2 de energía; sin energía la canalización se detiene.
    const w3 = duel([testBuild('T7_2H_FROSTSTAFF_CRYSTAL', { e: 'FROST_TARGETED_CHANNEL' })], ENEMY());
    const u3 = w3.units[0];
    u3.passives = [];
    u3.stats.energyRegen = 0;
    const rootCost = 3 * (1 - w3.getEnergyCostReduction(u3));
    const volleyCost = 2 * (1 - w3.getEnergyCostReduction(u3));
    u3.energy = rootCost + volleyCost + 0.2;
    expect(w3.castAbility(u3, 'e', { x: u3.pos.x + 4, y: u3.pos.y })).toBe(true);
    for (let i = 0; i < 20; i++) w3.step(0.05);
    expect(u3.casting).toBeFalsy();
    expect(u3.energy).toBeLessThan(0.3);
  });

  it('castspellafterdistancemoved: rastros de Paseo congelado al instante y rastro de Combustión del objetivo', () => {
    const itemIds = { head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON' };
    const boots = makeBuild({ ...itemIds, weapon: 'T7_2H_LONGBOW', shoes: 'T7_SHOES_CLOTH_KEEPER' }, { shoesActive: 'FROSTWALK' }, { name: 'Botas' });
    const w = duel([boots], ENEMY());
    const u = w.units[0]; const e = enemyOf(w);
    u.passives = []; e.passives = [];
    u.pos = { x: 20, y: 13 }; e.pos = { x: 21.2, y: 13 };
    expect(w.castAbility(u, 'shoes')).toBe(true);
    expect(u.movingSpells?.length).toBe(1);
    for (let i = 0; i < 2; i++) w.step(0.05);
    expect(e.statuses.some((s) => s.kind === 'cc' && s.ccType === 'slow' && s.spellId === 'FROSTWALK_EFFECT')).toBe(true);
    moveUnit(w, u, { x: 24, y: 13 });
    for (let i = 0; i < 8; i++) w.step(0.05);
    expect(u.pos.x).toBeGreaterThan(22.6);
    // Al recorrer 3 m se lanza otro pulso de rastro y el contador de distancia se reinicia.
    expect(u.movingSpells![0].moved).toBeLessThan(3);
    expect(u.statuses.some((s) => s.spellId === 'FROSTWALK' && s.statType === 'movespeedbonus')).toBe(true);

    // Combustión: el enemigo quemado deja un rastro de fuego al moverse (HUMAN_TORCH_AREA).
    const w2 = duel([testBuild('T7_2H_INFERNOSTAFF', { e: 'HUMAN_TORCH' })], ENEMY());
    const u2 = w2.units[0]; const e2 = enemyOf(w2);
    u2.passives = []; e2.passives = [];
    u2.pos = { x: 20, y: 13 }; e2.pos = { x: 26, y: 13 };
    expect(w2.castAbility(u2, 'e', undefined, e2.id)).toBe(true);
    for (let i = 0; i < 18; i++) w2.step(0.05); // 0,9 s: casteo 0,7 s + hitdelay 0,1 s
    expect(e2.movingSpells?.length).toBe(1);
    expect(e2.statuses.some((s) => s.spellId === 'HUMAN_TORCH')).toBe(true);
    moveUnit(w2, e2, { x: 31, y: 13 });
    for (let i = 0; i < 25; i++) w2.step(0.05);
    expect(e2.statuses.some((s) => s.spellId === 'HUMAN_TORCH_AREA' && s.dot)).toBe(true);
  });

  it('Protección arcana retira su inmunidad al romperse el escudo y las limpiezas normalizan el DR', () => {
    const w = duel([testBuild('T7_2H_ARCANESTAFF', { q: 'SHIELDFRIENDLY' }), testBuild('T7_2H_ARCANESTAFF', { q: 'SHIELDFRIENDLY' })], ENEMY());
    const caster = w.units[0]; const ally = w.units[1]; const foe = enemyOf(w);
    for (const x of [caster, ally, foe]) x.passives = [];
    caster.pos = { x: 20, y: 13 }; ally.pos = { x: 21, y: 13 }; foe.pos = { x: 26, y: 13 };
    expect(w.castAbility(caster, 'q', undefined, ally.id)).toBe(true);
    const shield = ally.statuses.find((s) => s.kind === 'shield' && s.effectName === 'SHIELD');
    expect(shield).toBeTruthy();
    expect(ally.statuses.some((s) => s.kind === 'ccimmunity' && s.effectName === 'CCIMMUNITY')).toBe(true);
    w.dealDamage(foe, ally, shield!.shield!.remaining + 40, 'true', { spellId: 'TEST_HIT', spellName: 'Golpe', isAuto: false, ignoreResilience: true });
    expect(ally.alive).toBe(true);
    expect(ally.statuses.some((s) => s.kind === 'shield' && s.effectName === 'SHIELD')).toBe(false);
    expect(ally.statuses.some((s) => s.kind === 'ccimmunity' && s.effectName === 'CCIMMUNITY')).toBe(false);

    // CLEANSE (usado por pociones/limpiezas): tras limpiar un aturdimiento, el DR de stun vuelve a 0,3.
    const w2 = duel([ENEMY()[0], cloneBuild(BUILD_PRESETS.holy.build)], [ENEMY()[0]]);
    const victim = w2.units[0]; const healer = w2.units[1]; const attacker = enemyOf(w2);
    for (const x of w2.units) x.passives = [];
    victim.pos = { x: 20, y: 13 }; healer.pos = { x: 21, y: 13 }; attacker.pos = { x: 26, y: 13 };
    expect(w2.applyCC(attacker, victim, 'stun', 2, 'T_STUN_1', 'Prueba', 'crowdcontrol', { ignoreCCResistance: true, ignoreBonusDuration: true })).toBe(true);
    w2.beginSpell(healer, undefined, source(), spells.CLEANSE, victim, victim.pos, { x: -1, y: 0 });
    expect(w2.hasCC(victim, 'stun')).toBe(false);
    for (let i = 0; i < 25; i++) w2.step(0.05); // caduca la inmunidad de 1 s de CLEANSE_EFFECT
    expect(w2.applyCC(attacker, victim, 'stun', 1, 'T_STUN_2', 'Prueba', 'crowdcontrol', { ignoreCCResistance: true, ignoreBonusDuration: true })).toBe(true);
    const stun = victim.statuses.find((s) => s.kind === 'cc' && s.ccType === 'stun');
    expect(stun).toBeTruthy();
    expect(stun!.duration).toBeCloseTo(0.9, 1); // DR 0,3 tras CLEANSE menos 0,2 de decaimiento en 1,25 s
  });
});
