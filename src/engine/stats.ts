import { items, spells } from '../data';
import type { EquipmentItem } from '../data/types';
import type { AbilityKey, Build, DerivedStats, EquippedAbility, SpellSource } from './types';
import { arr, num } from './util';

export const GROWTH_ONE_HAND = 1.0825;
export const GROWTH_TWO_HAND = 1.0918;
export const GROWTH_CC_ONE_HAND = 1.0474;
export const GROWTH_CC_TWO_HAND = 1.0564;
export const RESISTANCE_EXPONENT = 0.336554399;
export const HEALING_EXPONENT = 0.663445601;
export const BASE_HEALTH = 1200;
export const BASE_ENERGY = 120;
export const BASE_MOVE_SPEED = 5.5;

export function weaponSource(itemId: string, twoHanded: boolean, abilityPower: number, itemPower: number): SpellSource {
  return {
    itemId, slot: 'weapon', abilityPower, itemPower,
    damageGrowth: twoHanded ? GROWTH_TWO_HAND : GROWTH_ONE_HAND,
    ccGrowth: twoHanded ? GROWTH_CC_TWO_HAND : GROWTH_CC_ONE_HAND,
  };
}

export function armorSource(itemId: string, slot: SpellSource['slot'], abilityPower: number, itemPower: number): SpellSource {
  return { itemId, slot, abilityPower, itemPower, damageGrowth: GROWTH_TWO_HAND, ccGrowth: GROWTH_CC_TWO_HAND };
}

export function consumableSource(itemId: string, slot: 'potion' | 'food', itemPower = 1000): SpellSource {
  return { itemId, slot, abilityPower: 100, itemPower: itemPower || 1000, damageGrowth: 1, ccGrowth: 1, unscaled: true };
}

export function damageFactor(source: SpellSource): number {
  if (source.unscaled) return 1;
  return (source.abilityPower / 100) * source.damageGrowth ** (source.itemPower / 100);
}

export function resistancePoints(value: number, source: SpellSource): number {
  if (source.unscaled) return value;
  const factor = (source.abilityPower / 100) * source.damageGrowth ** (source.itemPower / 100);
  return value * 200 * factor ** RESISTANCE_EXPONENT;
}

export function healingFactor(source: SpellSource): number {
  if (source.unscaled) return 1;
  return damageFactor(source) ** HEALING_EXPONENT;
}

export function ccDuration(baseSeconds: number, source: SpellSource, ignoreScaling = false): number {
  if (source.unscaled || ignoreScaling) return baseSeconds;
  const factor = (source.abilityPower / 100) * source.ccGrowth ** (source.itemPower / 100) * 0.7;
  return baseSeconds * factor;
}

export function effectiveCooldown(baseSeconds: number, cdr: number): number {
  if (baseSeconds <= 0) return 0;
  const clamped = Math.max(0, Math.min(0.999, cdr));
  return baseSeconds / (1 + clamped / (1 - clamped));
}

function applyBuffList(stats: DerivedStats, buffs: any[], source: SpellSource): void {
  let healthPct = 0;
  let energyPct = 0;
  let movePct = 0;
  let haste = 0;
  let rangePct = 0;
  let energyRegenPct = 0;
  for (const b of buffs) {
    if (!b || typeof b !== 'object') continue;
    const type = String(b.type ?? '');
    const value = num(b.value, 0);
    if (type === 'physicalarmor') stats.armor += resistancePoints(value, source);
    else if (type === 'magicresistance') stats.magicResistance += resistancePoints(value, source);
    else if (type === 'crowdcontrolresistance') {
      const pts = resistancePoints(value, source);
      stats.ccResistance += pts;
      stats.ccResistanceFromPassives += pts;
    }
    else if (type === 'movespeedbonus') movePct += value;
    else if (type === 'physicalattackdamagebonus') stats.physicalAttackBonus += value;
    else if (type === 'magicattackdamagebonus') stats.magicAttackBonus += value;
    else if (type === 'physicalspelldamagebonus') stats.physicalAbilityBonus += value;
    else if (type === 'magicspelldamagebonus') stats.magicAbilityBonus += value;
    else if (type === 'bonusdefensevsplayers') stats.bonusDefensePvP += value;
    else if (type === 'bonusdefensevsmobs') stats.bonusDefensePvE += value;
    else if (type === 'bonusdamagevsplayers') stats.bonusDamagePvP += value;
    else if (type === 'bonusdamagevsmobs') stats.bonusDamagePvE += value;
    else if (type === 'bonusccdurationvsplayers') stats.bonusCcDurationPvP += value;
    else if (type === 'bonusccdurationvsmobs') stats.bonusCcDurationPvE += value;
    else if (type === 'bonusccrvsplayers') stats.bonusCcResistancePvP += value;
    else if (type === 'bonusccrvsmobs') stats.bonusCcResistancePvE += value;
    else if (type === 'healbonus') stats.healingDealtBonus += value;
    else if (type === 'healmodifier') stats.healingReceivedBonus += value;
    else if (type === 'hitpointsmaxbonus') healthPct += value;
    else if (type === 'energymaxbonus') energyPct += value;
    else if (type === 'attackspeedbonus') haste += value;
    else if (type === 'attackrangebonus') rangePct += value;
    else if (type === 'energyregenerationbonus') energyRegenPct += value;
    else if (type === 'magiccooldownreduction') stats.cooldownReduction += value;
    else if (type === 'magiccasttimereduction') stats.castTimeReduction += value;
    else if (type === 'energycostreduction') stats.energyCostReduction += value;
  }
  if (healthPct) stats.maxHealth *= 1 + healthPct;
  if (energyPct) stats.maxEnergy *= 1 + energyPct;
  stats.moveSpeed *= 1 + movePct;
  stats.attackSpeed *= 1 + Math.max(-0.95, haste);
  if (rangePct) stats.attackRange *= Math.max(0.1, 1 + rangePct);
  if (energyRegenPct) stats.energyRegen *= Math.max(0, 1 + energyRegenPct);
}

function emptyStats(): DerivedStats {
  return {
    maxHealth: BASE_HEALTH, maxEnergy: BASE_ENERGY, armor: 0, magicResistance: 0, ccResistance: 0,
    ccResistanceFromPassives: 0, healthRegen: 0, energyRegen: 0, attackDamage: 0, attackSpeed: 0,
    attackRange: 0, attackType: 'melee', moveSpeed: BASE_MOVE_SPEED, cooldownReduction: 0,
    castTimeReduction: 0, energyCostReduction: 0, healingDealtBonus: 0, healingReceivedBonus: 0,
    physicalAttackBonus: 0, magicAttackBonus: 0, physicalAbilityBonus: 0, magicAbilityBonus: 0,
    bonusDefensePvP: 0, bonusDamagePvP: 0, bonusCcDurationPvP: 0,
    bonusDefensePvE: 0, bonusDamagePvE: 0, bonusCcDurationPvE: 0, bonusCcResistancePvP: 0, bonusCcResistancePvE: 0,
    focusFirePenetration: 0,
    clothPenetration: 0, armorClass: 'none', averageItemPower: 0, itemPowerWeapon: 1000,
    abilityPowerWeapon: 100,
  };
}

const POOL_GROWTH: Record<string, number> = {
  physicalarmor: 1.03, magicresistance: 1.03, crowdcontrolresistance: 1.0564, health: 1.06, energy: 1.0918,
};
const POOL_SIZE: Record<string, number> = { physicalarmor: 100, magicresistance: 100, crowdcontrolresistance: 100, health: 1200, energy: 120 };
const POOL_RAW: Record<string, string> = { physicalarmor: 'physicalarmor', magicresistance: 'magicresistance', crowdcontrolresistance: 'crowdcontrolresistance', health: 'hitpointsmax', energy: 'energymax' };

export interface PassiveRuntime { spellId: string; source: SpellSource }
export interface BuiltLoadout {
  stats: DerivedStats;
  abilities: Record<AbilityKey, EquippedAbility | null>;
  passives: PassiveRuntime[];
}

export function computeBuildStats(build: Build): BuiltLoadout {
  const stats = emptyStats();
  const weapon = items.weapons[build.weapon];
  if (!weapon) throw new Error('Unknown weapon: ' + build.weapon);
  const offhand = build.offhand ? items.offhands[build.offhand] : undefined;
  const head = items.heads[build.head];
  const armor = items.armors[build.armor];
  const shoes = items.shoes[build.shoes];
  const cape = items.capes[build.cape];
  let healthPool = 0, energyPool = 0, hpRegenPct = 0, enRegenPct = 0, flatHealth = 0, flatEnergy = 0;
  let ipSum = 0, ipCount = 0;
  const addPoolItem = (item: EquipmentItem | undefined): void => {
    if (!item) return;
    const ip = num(item.stats.itempower, 1000);
    const shares = (item.poolShares ?? {}) as Record<string, number>;
    for (const key of ['physicalarmor', 'magicresistance', 'crowdcontrolresistance', 'health', 'energy']) {
      const share = shares[key];
      if (!share) continue;
      const base = num(item.stats[POOL_RAW[key]], 0);
      const g = POOL_GROWTH[key];
      const scaled = (base + POOL_SIZE[key] * share) * g ** (ip / 100);
      if (key === 'physicalarmor') stats.armor += scaled - POOL_SIZE[key] * share;
      else if (key === 'magicresistance') stats.magicResistance += scaled - POOL_SIZE[key] * share;
      else if (key === 'crowdcontrolresistance') stats.ccResistance += scaled - POOL_SIZE[key] * share;
      else if (key === 'health') healthPool += base + POOL_SIZE[key] * share * g ** (ip / 100);
      else energyPool += base + POOL_SIZE[key] * share * g ** (ip / 100);
    }
    hpRegenPct += num(item.stats.hitpointsregenerationbonus, 0);
    enRegenPct += num(item.stats.energyregenerationbonus, 0);
    stats.physicalAttackBonus += num(item.stats.physicalattackdamagebonus, 0);
    stats.magicAttackBonus += num(item.stats.magicattackdamagebonus, 0);
    stats.physicalAbilityBonus += num(item.stats.physicalspelldamagebonus, 0);
    stats.magicAbilityBonus += num(item.stats.magicspelldamagebonus, 0);
    stats.healingDealtBonus += num(item.stats.healbonus, 0);
    stats.bonusCcDurationPvP += num(item.stats.bonusccdurationvsplayers, 0);
    stats.cooldownReduction += num(item.stats.magiccooldownreduction, 0);
    stats.castTimeReduction += num(item.stats.magiccasttimereduction, 0);
    stats.energyCostReduction += num(item.stats.energycostreduction, 0);
    stats.healingReceivedBonus += num(item.stats.healmodifier, 0);
    stats.focusFirePenetration += num(item.stats.focusfireprotectionpenetration, 0);
    stats.moveSpeed *= 1 + num(item.stats.movespeedbonus, 0);
    stats.attackSpeed *= 1 + num(item.stats.attackspeedbonus, 0);
    ipSum += ip;
    ipCount += 1;
  };
  const wip = num(weapon.stats.itempower, 1000);
  const weaponAP = num(weapon.stats.abilitypower, 100);
  const weaponTwoHanded = weapon.twoHanded;
  const wdmg = num(weapon.stats.attackdamage, 0) * (weaponTwoHanded ? GROWTH_TWO_HAND : GROWTH_ONE_HAND) ** (wip / 100);
  stats.attackDamage = wdmg;
  stats.attackSpeed = num(weapon.stats.attackspeed, 1);
  stats.attackRange = num(weapon.stats.attackrange, 2);
  stats.attackType = (weapon.stats.attacktype as DerivedStats['attackType']) || weapon.attackType || 'melee';
  stats.abilityPowerWeapon = weaponAP;
  stats.itemPowerWeapon = wip;
  flatHealth += num(weapon.stats.hitpointsmax, 0);
  flatEnergy += num(weapon.stats.energymax, 0);
  hpRegenPct += num(weapon.stats.hitpointsregenerationbonus, 0);
  stats.physicalAttackBonus += num(weapon.stats.physicalattackdamagebonus, 0);
  stats.magicAttackBonus += num(weapon.stats.magicattackdamagebonus, 0);
  stats.physicalAbilityBonus += num(weapon.stats.physicalspelldamagebonus, 0);
  stats.magicAbilityBonus += num(weapon.stats.magicspelldamagebonus, 0);
  stats.cooldownReduction += num(weapon.stats.magiccooldownreduction, 0);
  stats.castTimeReduction += num(weapon.stats.magiccasttimereduction, 0);
  stats.energyCostReduction += num(weapon.stats.energycostreduction, 0);
  stats.focusFirePenetration += num(weapon.stats.focusfireprotectionpenetration, 0);
  ipSum += wip;
  ipCount += 1;

  addPoolItem(offhand);
  addPoolItem(head);
  addPoolItem(armor);
  addPoolItem(shoes);
  addPoolItem(cape);

  stats.maxHealth = BASE_HEALTH + healthPool + flatHealth;
  stats.maxEnergy = BASE_ENERGY + energyPool + flatEnergy;
  stats.armorClass = (armor?.armorClass as DerivedStats['armorClass']) || 'none';
  stats.clothPenetration = stats.armorClass === 'cloth' ? 0.15 : 0;
  stats.averageItemPower = ipCount ? ipSum / ipCount : wip;
  const baseHpForRegen = stats.maxHealth;
  const baseEnForRegen = stats.maxEnergy;
  stats.healthRegen = baseHpForRegen * 0.01 * (1 + hpRegenPct);
  stats.energyRegen = baseEnForRegen * 0.0125 * (1 + enRegenPct);

  const sourceFor = (item: { id: string; stats: { itempower?: number; abilitypower?: number } }, slot: SpellSource['slot']): SpellSource => {
    const ip = num(item.stats.itempower, 1000);
    if (slot === 'weapon') return weaponSource(weapon.id, weaponTwoHanded, weaponAP, wip);
    return armorSource(item.id, slot, num(item.stats.abilitypower, 100), ip);
  };
  const weaponSrc = weaponSource(weapon.id, weaponTwoHanded, weaponAP, wip);
  const abilities: Record<AbilityKey, EquippedAbility | null> = {
    q: null, w: null, e: null, head: null, armor: null, shoes: null, potion: null,
  };
  const addAbility = (key: AbilityKey, spellId: string | null | undefined, src: SpellSource): void => {
    if (spellId && spells[spellId]) abilities[key] = { key, spellId, source: src };
  };
  addAbility('q', build.abilities.q, weaponSrc);
  addAbility('w', build.abilities.w, weaponSrc);
  addAbility('e', build.abilities.e, weaponSrc);
  if (head) addAbility('head', build.abilities.headActive, sourceFor(head, 'head'));
  if (armor) addAbility('armor', build.abilities.armorActive, sourceFor(armor, 'armor'));
  if (shoes) addAbility('shoes', build.abilities.shoesActive, sourceFor(shoes, 'shoes'));
  const potion = items.potions[build.potion];
  if (potion) abilities.potion = { key: 'potion', spellId: potion.consumespell, source: consumableSource(potion.id, 'potion') };
  const food = items.foods[build.food];
  const foodSource = food ? consumableSource(food.id, 'food') : null;

  const passives: PassiveRuntime[] = [];
  const addPassive = (spellId: string | null | undefined, source: SpellSource): void => {
    if (!spellId) return;
    const sp = spells[spellId];
    if (!sp) return;
    passives.push({ spellId, source });
    applyBuffList(stats, arr(sp.buff), source);
  };
  addPassive(build.abilities.passive, weaponSrc);
  if (head) addPassive(build.abilities.headPassive, sourceFor(head, 'head'));
  if (armor) {
    addPassive(build.abilities.armorPassive1, sourceFor(armor, 'armor'));
    addPassive(build.abilities.armorPassive2 ?? null, sourceFor(armor, 'armor'));
  }
  if (shoes) addPassive(build.abilities.shoesPassive, sourceFor(shoes, 'shoes'));
  if (cape) addPassive(cape.crafts?.passive?.[0], sourceFor(cape, 'shoes'));

  stats.cooldownReduction = Math.max(-0.9, Math.min(0.95, stats.cooldownReduction));
  stats.castTimeReduction = Math.max(0, Math.min(0.95, stats.castTimeReduction));
  stats.energyCostReduction = Math.max(0, Math.min(0.95, stats.energyCostReduction));
  return { stats, abilities, passives };
}
