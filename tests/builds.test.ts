import { describe, expect, it } from 'vitest';
import { dataset, items, spells } from '../src/data';
import { armorPassiveGroups, chooseItem, defaultAbilities, makeBuild, validateBuild } from '../src/engine/builds';
import { BUILD_PRESETS, PRESET_KEYS, presetTeam } from '../src/engine/presets';
import { computeBuildStats } from '../src/engine/stats';
import type { Build } from '../src/engine/types';

describe('T7 build system', () => {
  it('generates defaults for every weapon in the dataset and validates its slot rules', () => {
    for (const [weaponId, weapon] of Object.entries(items.weapons)) {
      const ids = { weapon: weaponId, offhand: weapon.twoHanded ? null : 'T7_OFF_SHIELD', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: 'T7_CAPE', potion: 'T7_POTION_STONESKIN', food: 'T7_MEAL_OMELETTE' };
      const build = makeBuild(ids);
      const errors = validateBuild(build).filter((i) => i.level === 'error');
      expect(errors, weaponId + ': ' + errors.map((e) => e.message).join('; ')).toHaveLength(0);
      const loadout = computeBuildStats(build);
      expect(loadout.stats.maxHealth).toBeGreaterThan(1200);
      expect(loadout.stats.maxEnergy).toBeGreaterThan(120);
      expect(Number.isFinite(loadout.stats.attackDamage)).toBe(true);
    }
  });

  it('all ZvZ template builds and mode compositions validate and compute finite stats', () => {
    for (const key of PRESET_KEYS) {
      const build = BUILD_PRESETS[key].build;
      const errors = validateBuild(build).filter((i) => i.level === 'error');
      expect(errors, key + ': ' + errors.map((e) => e.message).join('; ')).toHaveLength(0);
      const loadout = computeBuildStats(build);
      const s = loadout.stats;
      expect(s.maxHealth).toBeGreaterThan(2500);
      expect(s.maxEnergy).toBeGreaterThan(250);
      expect(s.armor).toBeGreaterThan(50);
      expect(s.magicResistance).toBeGreaterThan(50);
      expect(s.attackDamage).toBeGreaterThan(20);
      expect(s.averageItemPower).toBeGreaterThanOrEqual(1000);
    }
    for (const mode of ['5v5', '10v10', '20v20'] as const) {
      for (const side of ['a', 'b'] as const) {
        const team = presetTeam(mode, side);
        expect(team.length).toBe(parseInt(mode, 10));
        expect(team.map((b) => b.abilities).length).toBe(team.length);
      }
    }
  });

  it('rejects an offhand on a two-handed weapon and accepts it on a one-handed weapon', () => {
    const hammer = presetTeam('5v5', 'a')[0];
    expect(items.weapons[hammer.weapon].twoHanded).toBe(true);
    const illegal: Build = { ...hammer, offhand: 'T7_OFF_SHIELD' };
    expect(validateBuild(illegal).some((i) => i.code === 'offhand.twohanded' && i.level === 'error')).toBe(true);
    const mace = items.weapons.T7_MAIN_MACE;
    expect(mace.twoHanded).toBe(false);
    const oneHanded = makeBuild({ weapon: 'T7_MAIN_MACE', offhand: 'T7_OFF_SHIELD', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: 'T7_CAPE', potion: 'T7_POTION_STONESKIN', food: 'T7_MEAL_OMELETTE' });
    expect(validateBuild(oneHanded).filter((i) => i.level === 'error')).toHaveLength(0);
  });

  it('drops the offhand when switching to a two-handed weapon in the editor helper', () => {
    const mace = makeBuild({ weapon: 'T7_MAIN_MACE', offhand: 'T7_OFF_SHIELD', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: 'T7_CAPE', potion: 'T7_POTION_STONESKIN', food: 'T7_MEAL_OMELETTE' });
    const next = chooseItem(mace, 'weapon', 'T7_2H_HAMMER');
    expect(next.weapon).toBe('T7_2H_HAMMER');
    expect(next.offhand).toBeNull();
    expect(validateBuild(next).filter((i) => i.level === 'error')).toHaveLength(0);
  });

  it('rejects abilities that do not belong to the selected item slot', () => {
    const build = BUILD_PRESETS.hammer.build;
    const bad: Build = { ...build, abilities: { ...build.abilities, q: 'MULTISHOT2' } };
    expect(validateBuild(bad).some((i) => i.code === 'abilities.q.invalid')).toBe(true);
    const badPassive: Build = { ...build, abilities: { ...build.abilities, armorPassive2: build.abilities.headPassive } };
    expect(validateBuild(badPassive).some((i) => i.level === 'error')).toBe(true);
  });

  it('splits chest passives into their two equipped slots', () => {
    const groups = armorPassiveGroups('T7_ARMOR_PLATE_SET1');
    expect(groups.slots).toBe(2);
    expect(groups.first.length).toBeGreaterThan(0);
    expect(groups.second.length).toBeGreaterThan(0);
    expect(groups.first.some((id) => groups.second.includes(id))).toBe(false);
  });

  it('keeps all template abilities castable (not marked unsupported)', () => {
    for (const key of PRESET_KEYS) {
      const b = BUILD_PRESETS[key].build;
      const ids = [b.abilities.q, b.abilities.w, b.abilities.e, b.abilities.passive, b.abilities.headActive, b.abilities.headPassive, b.abilities.armorActive, b.abilities.armorPassive1, b.abilities.armorPassive2, b.abilities.shoesActive, b.abilities.shoesPassive].filter(Boolean) as string[];
      for (const id of ids) {
        expect(spells[id], key + ' missing ' + id).toBeTruthy();
        expect(spells[id].support, key + ' -> ' + id).not.toBe('unsupported');
      }
    }
  });

  it('has a default ability selection that avoids unsupported options where possible', () => {
    for (const weapon of Object.values(items.weapons)) {
      const ids = { weapon: weapon.id, offhand: weapon.twoHanded ? null : null, head: 'T7_HEAD_CLOTH_SET1', armor: 'T7_ARMOR_CLOTH_SET1', shoes: 'T7_SHOES_CLOTH_SET1', cape: 'T7_CAPE', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE' };
      const ab = defaultAbilities(ids);
      expect(spells[ab.q].support).not.toBe('unsupported');
      expect(spells[ab.e].support).not.toBe('unsupported');
      expect(spells[ab.w ?? ab.e].support).not.toBe('unsupported');
    }
    expect(dataset.support.spells.full).toBeGreaterThan(500);
  });
});

describe('catalog-wide default build validation', () => {
  const baseIds: { weapon: string; offhand: string | null; head: string; armor: string; shoes: string; cape: string; potion: string; food: string } = {
    weapon: 'T7_MAIN_MACE', offhand: 'T7_OFF_SHIELD', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1',
    shoes: 'T7_SHOES_PLATE_SET1', cape: 'T7_CAPE', potion: 'T7_POTION_STONESKIN', food: 'T7_MEAL_OMELETTE',
  };
  it('every selectable item can replace its slot in a default build without validation errors', () => {
    const tryIds = (ids: typeof baseIds) => {
      const build = makeBuild(ids);
      const errors = validateBuild(build).filter((i) => i.level === 'error');
      if (errors.length) throw new Error(JSON.stringify(ids) + ' -> ' + errors.map((e) => e.message).join('; '));
    };
    for (const id of Object.keys(items.offhands)) tryIds({ ...baseIds, offhand: id });
    for (const id of Object.keys(items.heads)) tryIds({ ...baseIds, head: id });
    for (const id of Object.keys(items.armors)) tryIds({ ...baseIds, armor: id });
    for (const id of Object.keys(items.shoes)) tryIds({ ...baseIds, shoes: id });
    for (const id of Object.keys(items.capes)) tryIds({ ...baseIds, cape: id });
    for (const id of Object.keys(items.potions)) tryIds({ ...baseIds, potion: id });
    for (const id of Object.keys(items.foods)) tryIds({ ...baseIds, food: id });
    for (const [id, w] of Object.entries(items.weapons)) tryIds({ ...baseIds, weapon: id, offhand: w.twoHanded ? null : 'T7_OFF_SHIELD' });
    expect(true).toBe(true);
  });
});
