import { describe, expect, it } from 'vitest';
import { dataset, items, spells } from '../src/data';
import { makeBuild, validateBuild } from '../src/engine/builds';
import { BUILD_PRESETS, cloneBuild } from '../src/engine/presets';
import { World } from '../src/engine/world';
import type { Build } from '../src/engine/types';

function hold(w: World) {
  for (const u of w.units) { u.order = 'hold'; u.energy = u.stats.maxEnergy; }
  return w;
}
function team(weapon: string, ability: Record<string, string | null>, extra?: Partial<Build>): Build {
  const head = 'T7_HEAD_LEATHER_SET3', armor = 'T7_ARMOR_LEATHER_SET3', shoes = 'T7_SHOES_LEATHER_SET3';
  const b = makeBuild({ weapon, head, armor, shoes, cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON' }, ability as any, { name: 'Test ' + weapon });
  return { ...b, ...extra };
}
function duel(a: Build[], b: Build[], seed = 7) {
  const w = new World({ mode: '5v5', mapId: 'highland-crossing', seed, maxDuration: 90, teams: { a: a.map(cloneBuild), b: b.map(cloneBuild) } });
  return hold(w);
}
const ENEMY = () => [cloneBuild(BUILD_PRESETS.mace.build)];

describe('multispell / combos', () => {
  it('chains Speed Shot into its follow-up within the window and locks timeout cooldown on expiry', () => {
    const archer = team('T7_2H_LONGBOW', { w: 'SPEEDSHOT2' });
    const w = duel([archer], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: e.pos.x - 6, y: e.pos.y };
    expect(w.castAbility(u, 'w', undefined, e.id)).toBe(true);
    expect(u.abilities.w.combo?.nextSpellId).toBe('SPEEDSHOT2_MULTI');
    expect(w.currentSpellId(u, 'w')).toBe('SPEEDSHOT2_MULTI');
    w.step(0.05);
    expect(w.castAbility(u, 'w', undefined, e.id)).toBe(true);
    expect(u.abilities.w.combo).toBeFalsy();
    expect(u.abilities.w.cooldown.remaining).toBeCloseTo(15 * (1 - 0.076), 1); // 15 s con el CDR de la tortilla avaloniana (-7,6 %)
    // Si la ventana caduca sin pulsar de nuevo se aplica timeoutcooldown (6 s en SPEEDSHOT2).
    const w2 = duel([team('T7_2H_LONGBOW', { w: 'SPEEDSHOT2' })], ENEMY());
    const u2 = w2.units[0]; const e2 = w2.units[1];
    u2.pos = { x: e2.pos.x - 6, y: e2.pos.y };
    w2.castAbility(u2, 'w', undefined, e2.id);
    for (let i = 0; i < 100; i++) w2.step(0.05);
    expect(u2.abilities.w.combo).toBeFalsy();
    expect(u2.abilities.w.cooldown.total).toBeCloseTo(6 * (1 - 0.076), 1);
    expect(u2.abilities.w.cooldown.remaining).toBeGreaterThan(0.4);
  });

  it('auto-activates follow-ups flagged autoactivatenextmultispell (Hawk Shot)', () => {
    const archer = team('T7_2H_BOW_AVALON', { e: 'HAWK_SHOT_MULTI1' });
    const w = duel([archer], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: e.pos.x - 8, y: e.pos.y };
    expect(w.castAbility(u, 'e', { x: e.pos.x, y: e.pos.y })).toBe(true);
    const before = e.hp;
    for (let i = 0; i < 140; i++) w.step(0.05);
    expect(e.hp).toBeLessThan(before);
  });

  it('classifies multispell spells as full fidelity now that combos are executed', () => {
    expect(spells.SPEEDSHOT2.support).toBe('full');
    expect(spells.RENDINGCOMBO.support).toBe('full');
  });
});

describe('active event listeners (applyeffectoneventactive)', () => {
  it('registers and triggers listeners when the event occurs', () => {
    const w = duel([cloneBuild(BUILD_PRESETS.longbow.build)], ENEMY());
    const u = w.units[0];
    w.beginSpell(u, undefined, { itemId: 'TEST', slot: 'none', abilityPower: 100, itemPower: 1000, damageGrowth: 1, ccGrowth: 1 }, {
      uniquename: 'TEST_LISTENER', name: { es: 'Prueba', en: 'Test' },
      applyeffectoneventactive: { event: 'AutoAttack', target: 'self', applyeffecttarget: 'enemy', spell: 'TRIPLE_KICK_EFFECT_IMPACT_SOUND', time: 5, count: 2, applychance: 1 },
    } as any, u, u.pos, u.facing);
    expect(u.listeners.length).toBe(1);
    const target = w.units[1];
    w.triggerEventListeners(u, 'AutoAttack', { targetUnit: target });
    expect(u.listeners[0].count).toBe(1);
    // Evento distinto no consume cargas.
    w.triggerEventListeners(u, 'ReceiveDamage', { targetUnit: target });
    expect(u.listeners[0]?.count).toBe(1);
    w.triggerEventListeners(u, 'AutoAttack', { targetUnit: target });
    expect(u.listeners.length).toBe(0);
  });

  it('Burning Arrows applies its on-autoattack effect through the real spell data', () => {
    expect(items.weapons.T7_2H_LONGBOW.crafts.w).toContain('BURNINGARROWS');
    expect(spells.BURNINGARROWS.support).toBe('full');
    const archer = team('T7_2H_LONGBOW', { w: 'BURNINGARROWS' });
    const w = duel([archer], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: 8, y: 13 }; e.pos = { x: 14, y: 13 };
    expect(w.castAbility(u, 'w', undefined, u.id)).toBe(true);
    expect(u.listeners.some((l) => l.event === 'AutoAttack')).toBe(true);
    const before = u.listeners.length;
    const hp0 = e.hp;
    // Al atacar, el ataque automático dispara las Flechas explosivas (daño de área) y consume el buff.
    w.applyCommand(0, { tick: w.tick, player: 0, type: 'attack', unitIds: [u.id], targetUnitId: e.id });
    let minHp = e.hp;
    for (let i = 0; i < 30; i++) { w.step(0.05); minHp = Math.min(minHp, e.hp); }
    expect(u.statsTotals.damageDealt).toBeGreaterThan(0);
    expect(minHp).toBeLessThan(hp0);
    expect(u.listeners.length).toBeLessThanOrEqual(before);
  });
});

describe('limited abilities', () => {
  it('TRIPLE_KICK pulses three times and drags an enemy player next to the caster', () => {
    const kick = team('T7_2H_KNUCKLES_SET1', { w: 'TRIPLE_KICK' });
    const w = duel([kick], ENEMY());
    const k = w.units[0]; const e = w.units[1];
    k.pos = { x: 8, y: 13 }; e.pos = { x: 14, y: 13 };
    const hp0 = e.hp;
    expect(w.castAbility(k, 'w', { x: 16, y: 13 })).toBe(true);
    for (let i = 0; i < 20; i++) w.step(0.05);
    expect(e.hp).toBeLessThan(hp0);
    // El enemigo arrastrado queda cerca del lanzador (no a 6 m).
    expect(Math.hypot(e.pos.x - k.pos.x, e.pos.y - k.pos.y)).toBeLessThan(4.5);
  });

  it('AIR_RAID dashes, makes the caster untargetable and enables repeatable Flecha Celeste bolts', () => {
    const archer = team('T7_2H_BOW_CRYSTAL', { e: 'AIR_RAID' });
    const w = duel([archer], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: 8, y: 13 }; e.pos = { x: 12, y: 13 };
    expect(w.castAbility(u, 'e', { x: 10, y: 13 })).toBe(true);
    expect(u.pos.x).toBeCloseTo(10, 0);
    expect(u.statuses.some((s) => s.kind === 'untargetable')).toBe(true);
    expect(u.abilities.e.combo?.nextSpellId).toBe('AIR_RAID_BOLTS');
    expect(u.abilities.e.combo?.repeatable).toBe(true);
    w.step(0.05);
    expect(w.dealDamage(e, u, 500, 'magic', { ignoreResilience: true })).toBe(0);
    const hp0 = e.hp;
    expect(w.castAbility(u, 'e', { x: e.pos.x, y: e.pos.y })).toBe(true);
    // El enfriamiento repetible (0,5 s) impide spam en el mismo tick.
    expect(w.castAbility(u, 'e', { x: e.pos.x, y: e.pos.y })).toBe(false);
    for (let i = 0; i < 16; i++) w.step(0.05);
    expect(e.hp).toBeLessThan(hp0);
    // Pasado medio segundo puede repetir mientras siga la ventana de Furia del Cielo.
    expect(w.castAbility(u, 'e', { x: e.pos.x, y: e.pos.y })).toBe(true);
  });

  it('SOUL_LINK links two targets after two casts and redirects damage', () => {
    const nat = team('T7_MAIN_NATURESTAFF_AVALON', { e: 'SOUL_LINK' });
    const ally = cloneBuild(BUILD_PRESETS.brawler.build);
    const w = duel([nat, ally], [cloneBuild(BUILD_PRESETS.mace.build), cloneBuild(BUILD_PRESETS.fire.build)]);
    const c = w.units[0]; const a = w.units[1]; const e = w.units[2];
    c.pos = { x: 14, y: 10 }; a.pos = { x: 14, y: 11.5 }; e.pos = { x: 16, y: 11.5 };
    expect(w.castAbility(c, 'e', undefined, a.id)).toBe(true);
    expect(c.pendingSoulLink?.unitId).toBe(a.id);
    expect(w.links.length).toBe(0);
    w.step(0.05);
    expect(w.castAbility(c, 'e', undefined, e.id)).toBe(true);
    w.step(0.05);
    expect(w.links.length).toBe(1);
    // Aliado + enemigo: el 10 % del daño del aliado se redirige al enemigo.
    const hpA = a.hp; const hpE = e.hp;
    const dealt = w.dealDamage(null, a, 1000, 'true', { ignoreResilience: true });
    expect(dealt).toBeGreaterThan(800);
    expect(Math.round(hpA - a.hp)).toBe(dealt);
    // El enemigo recibe ~10 % del daño del aliado (redirección de Enlace de almas).
    expect(hpE - e.hp).toBeGreaterThan(dealt * 0.06);
    expect(hpE - e.hp).toBeLessThan(dealt * 0.12);
    // Y el 50 % de la curación recibida por el enemigo pasa al aliado.
    a.hp = Math.max(1, a.hp - 500); e.hp = Math.max(Math.round(w.effectiveMaxHealth(e) * 0.4), 500);
    const aBefore = a.hp;
    const healed = w.healUnit(c, e, 200, { spellId: 'TEST_HEAL', spellName: 'Curación de prueba', isAbility: false });
    expect(healed).toBeGreaterThan(100);
    expect(a.hp).toBeGreaterThan(aBefore + healed * 0.35);
  });

  it('RESURRECTION revives a knocked-down ally with 30 % health within the 10 s window', () => {
    const healer = team('T7_2H_HOLYSTAFF', { w: 'RESURRECTION' });
    const w = duel([healer, cloneBuild(BUILD_PRESETS.hammer.build)], ENEMY());
    const c = w.units[0]; const dead = w.units[1]; const enemy = w.units[2];
    dead.pos = { x: c.pos.x + 2, y: c.pos.y };
    w.dealDamage(enemy, dead, 999999, 'true', { ignoreResilience: true });
    expect(dead.alive).toBe(false);
    expect(w.castAbility(c, 'w', undefined, dead.id)).toBe(true);
    for (let i = 0; i < 40; i++) w.step(0.05);
    expect(dead.alive).toBe(true);
    expect(dead.hp / w.effectiveMaxHealth(dead)).toBeCloseTo(0.3, 1);
    expect(dead.reviveBlockedUntil).toBeGreaterThan(w.time);
    // No se puede resucitar dos veces seguidas.
    w.dealDamage(enemy, dead, 999999, 'true', { ignoreResilience: true });
    c.abilities.w.cooldown.remaining = 0;
    expect(w.castAbility(c, 'w', undefined, dead.id)).toBe(false);
  });
});

describe('shapeshifters (transformations.json)', () => {
  it('compiles the 8 T7 shapeshifter staves and their forms', () => {
    const staves = Object.values(items.weapons).filter((w) => w.transformation);
    expect(staves.length).toBe(8);
    expect(Object.keys(dataset.transformations).length).toBe(8);
    for (const s of staves) {
      const form = dataset.transformations[s.transformation!];
      expect(form, s.id).toBeTruthy();
      expect(spells[s.crafts.e[0]].support).toBe('full');
      const b = makeBuild({ weapon: s.id, head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON' });
      expect(validateBuild(b).filter((i) => i.level === 'error')).toEqual([]);
      expect(b.abilities.e).toBe(s.crafts.e[0]);
    }
  });

  it('transforms into the form (stats + abilities), attacks and reverts automatically', () => {
    const b = makeBuild({ weapon: 'T7_2H_SHAPESHIFTER_SET1', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON' }, {}, { name: 'Pantera' });
    const w = duel([b], ENEMY());
    const u = w.units[0]; const e = w.units[1];
    u.pos = { x: 7, y: 13 }; e.pos = { x: 10, y: 13 };
    const humanMax = w.effectiveMaxHealth(u);
    const humanQ = u.abilities.q.spellId;
    expect(w.castAbility(u, 'e', undefined, u.id)).toBe(true);
    expect(u.form?.type).toBe('PANTHER');
    expect(u.abilities.q.spellId).toBe('PANTHER_CLAWS');
    expect(w.effectiveMaxHealth(u)).toBe(dataset.transformations.PANTHER.stats.maxHealth);
    expect(u.stats.attackRange).toBe(dataset.transformations.PANTHER.stats.attackRange);
    expect(u.passives.some((p) => p.spellId === 'PASSIVE_SHAPE_PANTHER')).toBe(true);
    w.step(0.05);
    const hp0 = e.hp;
    expect(w.castAbility(u, 'q', undefined, e.id)).toBe(true);
    for (let i = 0; i < 10; i++) w.step(0.05);
    expect(e.hp).toBeLessThan(hp0);
    // Revertir manualmente con la E de la forma (SHAPESHIFT_HUMAN).
    u.abilities.e.cooldown.remaining = 0;
    expect(w.castAbility(u, 'e', undefined, u.id)).toBe(true);
    w.step(0.05);
    expect(u.form).toBeFalsy();
    expect(u.abilities.q.spellId).toBe(humanQ);
    expect(w.effectiveMaxHealth(u)).toBeCloseTo(humanMax, 0);
    // Y caduca sola al agotarse la duración.
    u.abilities.e.cooldown.remaining = 0;
    expect(w.castAbility(u, 'e', undefined, u.id)).toBe(true);
    expect(u.form?.type).toBe('PANTHER');
    for (let i = 0; i < 260; i++) w.step(0.05);
    expect(u.form).toBeFalsy();
  });
});
