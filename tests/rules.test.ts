import { describe, expect, it } from 'vitest';
import { rules } from '../src/data';
import { presetTeam } from '../src/engine/presets';
import {
  armorSource, ccDuration, damageFactor, effectiveCooldown, healingFactor, resistancePoints, weaponSource,
} from '../src/engine/stats';
import { World } from '../src/engine/world';

function makeWorld(aCount = 5, bCount = 5) {
  const a = presetTeam('5v5', 'a').slice(0, Math.min(5, 5));
  const b = presetTeam('5v5', 'b').slice(0, Math.min(5, 5));
  return new World({ mode: '5v5', mapId: 'highland-crossing', seed: 1234, maxDuration: 300, teams: { a: a.slice(0, aCount), b: b.slice(0, bCount) } });
}

describe('Albion formulas (ability scaling, resistance, cooldown, CC)', () => {
  it('reproduces the client scaling examples: Broadsword at 700 IP', () => {
    const source = weaponSource('T7_MAIN_SWORD', false, 138, 700);
    expect(damageFactor(source)).toBeCloseTo(1.38 * 1.0825 ** 7, 6);
    expect(40 * damageFactor(source)).toBeCloseTo(96.1, 1);
    const twoHand = weaponSource('T7_2H_AXE', true, 138, 1100);
    expect(damageFactor(twoHand)).toBeCloseTo(1.38 * 1.0918 ** 11, 6);
    // Self heal uses the 0.663445601 exponent.
    const bloodletter = weaponSource('T7_MAIN_AXE', false, 138, 700);
    expect(healingFactor(bloodletter)).toBeCloseTo((damageFactor(bloodletter)) ** 0.663445601, 6);
    expect(50 * healingFactor(bloodletter)).toBeCloseTo(89.4, 0);
  });

  it('scales resistance buffs with the 0.336554399 exponent and the documented examples', () => {
    const armor = armorSource('T7_ARMOR_CLOTH_SET1', 'armor', 100, 1100);
    expect(resistancePoints(0.25, armor)).toBeCloseTo(69, 0);
    const armor700 = armorSource('T7_ARMOR_CLOTH_SET1', 'armor', 100, 700);
    expect(resistancePoints(0.25, armor700)).toBeCloseTo(61, 0);
    expect(resistancePoints(0.3, armor700)).toBeCloseTo(73.8, 0);
  });

  it('scales CC duration with cc growth, 0.7 player factor and weapon ability power', () => {
    // Arcane Orb silence: base 1.68 on a one-handed 120 AP staff at 700 IP = 1.95 s.
    const staff = weaponSource('T7_MAIN_ARCANESTAFF', false, 120, 700);
    expect(ccDuration(1.68, staff)).toBeCloseTo(1.95, 2);
    // Spirit of Vengeance root, 100 AP armor at 1100 IP.
    const armor = armorSource('T7_ARMOR_CLOTH_SET1', 'armor', 100, 1100);
    expect(ccDuration(4.43, armor)).toBeCloseTo(5.68, 1);
  });

  it('applies cooldown rate using x/(1-x)', () => {
    expect(effectiveCooldown(20, 0.25)).toBeCloseTo(15, 5);
    expect(effectiveCooldown(20, 0)).toBeCloseTo(20, 5);
    expect(effectiveCooldown(10, 0.8)).toBeCloseTo(2, 5);
  });

  it('contains the expected tables extracted from gamedata.json', () => {
    expect(rules.focusFire.lookbackSeconds).toBe(10);
    expect(rules.focusFire.effectDurationSeconds).toBe(5);
    expect(rules.focusFire.attackers.find((a) => a.count === 2)?.melee).toBeCloseTo(0.143, 3);
    expect(rules.focusFire.attackers.find((a) => a.count === 5)?.ranged).toBeCloseTo(0.42, 3);
    expect(rules.ccDiminishing.maxReduction).toBeCloseTo(0.8, 3);
    expect(rules.ccDiminishing.types.stun.addPerSecond).toBeCloseTo(0.3, 3);
    expect(rules.ccDiminishing.types.stun.decaySeconds).toBe(5);
    expect(rules.ccDiminishing.types.knockback.addPerSecond).toBeCloseTo(0.08, 3);
    expect(rules.ccDiminishing.types.knockback.decaySeconds).toBe(10);
    expect(rules.healingSickness.buffs.HEALINGSICKNESS_2.value).toBeCloseTo(0.353, 3);
  });
});

describe('World combat rules', () => {
  it('mitigates physical damage with armor and magical damage with magic resistance using 100/(100+x)', () => {
    const w = makeWorld(2, 1);
    const attacker = w.units[0];
    const target = w.units[2];
    const armor = w.getArmor(target);
    const mr = w.getMR(target);
    const def = w.getBonusDefense(target);
    target.hp = w.effectiveMaxHealth(target);
    target.damageLog = [];
    const before = target.hp;
    w.dealDamage(null, target, 1000, 'physical', { ignoreResilience: true });
    const expectedPhys = Math.floor(1000 * (100 / (100 + armor)) * (1 - def));
    expect(before - target.hp).toBe(expectedPhys);
    target.hp = w.effectiveMaxHealth(target);
    target.damageLog = [];
    const before2 = target.hp;
    w.dealDamage(null, target, 1000, 'magic', { ignoreResilience: true });
    const expectedMagic = Math.floor(1000 * (100 / (100 + mr)) * (1 - def));
    expect(before2 - target.hp).toBe(expectedMagic);
  });

  it('applies focus fire resilience once two distinct attackers hit within the window', () => {
    const w = makeWorld(2, 1);
    const a1 = w.units[0];
    const a2 = w.units[1];
    const target = w.units[2];
    target.hp = w.effectiveMaxHealth(target);
    target.damageLog = [];
    // First attacker: no resilience yet.
    const before1 = target.hp;
    w.dealDamage(a1, target, 200, 'physical', { ignoreResilience: false });
    const armor = w.getArmor(target);
    const def = w.getBonusDefense(target);
    const bonus1 = Math.max(0.2, 1 + Math.max(-0.8, Math.min(3, a1.stats.physicalAbilityBonus + w.getBonusDamagePvP(a1))));
    const baseHit = Math.floor(200 * (100 / (100 + armor)) * (1 - def) * bonus1);
    expect(before1 - target.hp).toBe(baseHit);
    // Second attacker: 2 attackers -> resilience row (0.143) adjusted by cloth/focus penetration.
    const row = rules.focusFire.attackers.find((a) => a.count === 2)!;
    const isMelee = a2.stats.attackType === 'melee';
    const pen = Math.max(0, Math.min(0.9, a2.stats.clothPenetration + a2.stats.focusFirePenetration));
    const bonus2 = Math.max(0.2, 1 + Math.max(-0.8, Math.min(3, a2.stats.physicalAbilityBonus + w.getBonusDamagePvP(a2))));
    const expected2 = Math.floor(200 * (100 / (100 + armor)) * (1 - def) * bonus2 * (1 - (isMelee ? row.melee : row.ranged) * (1 - pen)));
    const before2 = target.hp;
    w.dealDamage(a2, target, 200, 'physical', { ignoreResilience: false });
    expect(before2 - target.hp).toBe(expected2);
  });

  it('applies crowd control resistance and diminishing returns per type', () => {
    const w = makeWorld();
    const caster = w.units[0];
    const target = w.units[5];
    // Esta prueba aísla la fórmula de CC: se desactiva la pasiva de capa Fort Sterling
    // (que limpia el CC al recibirlo y se prueba aparte).
    target.passives = [];
    const firstOk = w.applyCC(caster, target, 'stun', 2, 'TEST_STUN', 'Prueba', 'crowdcontrol');
    expect(firstOk).toBe(true);
    const first = target.statuses.find((s) => s.kind === 'cc' && s.ccType === 'stun')!;
    const ccr = w.getCCRes(target);
    const bonus = 1 + Math.max(-0.5, caster.stats.bonusCcDurationPvP);
    const expectedFirst = 2 * (100 / (100 + ccr)) * bonus;
    expect(first.duration).toBeCloseTo(expectedFirst, 2);
    const firstDuration = first.duration;
    const statusCount = target.statuses.length;
    w.applyCC(caster, target, 'stun', 2, 'TEST_STUN_2', 'Prueba 2', 'crowdcontrol');
    expect(target.statuses.length).toBeGreaterThan(statusCount);
    const stuns = target.statuses.filter((s) => s.kind === 'cc' && s.ccType === 'stun');
    const second = stuns[stuns.length - 1];
    // Second stun in a row meets 2s * 0.3 = 60% reduction.
    expect(second.duration).toBeLessThan(firstDuration);
    expect(second.duration).toBeCloseTo(firstDuration * (1 - firstDuration * 0.3), 2);
    // A different type keeps its own (zero) reduction and lasts like the first one.
    w.applyCC(caster, target, 'root', 2, 'TEST_ROOT', 'Prueba root', 'crowdcontrol');
    const root = target.statuses.find((s) => s.kind === 'cc' && s.ccType === 'root')!;
    expect(root.duration).toBeCloseTo(firstDuration, 2);
  });

  it('applies shields before health and removes depleted shields', () => {
    const w = makeWorld(1, 1);
    const target = w.units[1];
    const hp0 = target.hp;
    target.statuses.push({
      uid: 999, kind: 'shield', spellId: 'SHIELD_TEST', spellName: 'Escudo', category: 'buff', sourceUnitId: target.id, sourceTeam: target.team,
      sourceItemId: 'x', appliedAt: 0, duration: 5, remaining: 5, shield: { initial: 500, remaining: 500 },
    });
    const def = w.getBonusDefense(target);
    w.dealDamage(null, target, 150, 'true', { ignoreResilience: true });
    expect(target.statuses.some((s) => s.kind === 'shield')).toBe(true);
    expect(target.hp).toBe(hp0);
    const second = Math.floor(500 * (1 - def));
    void second;
    w.dealDamage(null, target, 500, 'true', { ignoreResilience: true });
    expect(target.statuses.some((s) => s.kind === 'shield')).toBe(false);
    expect(hp0 - target.hp).toBeGreaterThan(0);
    expect(hp0 - target.hp).toBeLessThanOrEqual(151);
  });

  it('kills a unit at 0 health, logs it and counts the kill', () => {
    const w = makeWorld(1, 1);
    const attacker = w.units[0];
    const target = w.units[1];
    w.dealDamage(attacker, target, 999999, 'true', { ignoreResilience: true });
    expect(target.alive).toBe(false);
    expect(target.hp).toBe(0);
    expect(attacker.statsTotals.kills).toBe(1);
    expect(w.result?.winner).toBe(0);
    expect(w.result?.reason).toBe('elimination');
  });
});
