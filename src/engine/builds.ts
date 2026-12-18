import { items, spells } from '../data';
import type { SupportLevel } from '../data/types';
import type { Build, BuildAbilities, BuildIssue } from './types';

const BAD_SUPPORT: SupportLevel[] = ['unsupported'];

function firstSupported(list: string[] | undefined, allowNull = false): string | null {
  if (!list || list.length === 0) return allowNull ? null : null;
  return list.find((id) => spells[id] && !BAD_SUPPORT.includes(spells[id].support)) ?? list[0];
}

export function armorPassiveGroups(armorId: string): { first: string[]; second: string[]; slots: number } {
  const armor = items.armors[armorId];
  if (!armor?.crafts) return { first: [], second: [], slots: 1 };
  const groups = armor.crafts.passiveGroups ?? {};
  const first = groups['1']?.length ? groups['1'] : (armor.crafts.passive ?? []);
  const second = groups['2']?.length ? groups['2'] : [];
  const slots = armor.stats.passivespellslots ?? 1;
  return { first, second, slots };
}

export interface BuildIds {
  weapon: string;
  offhand?: string | null;
  head: string;
  armor: string;
  shoes: string;
  cape: string;
  potion: string;
  food: string;
}

export function defaultAbilities(ids: BuildIds): BuildAbilities {
  const w = items.weapons[ids.weapon];
  const head = items.heads[ids.head];
  const armor = items.armors[ids.armor];
  const shoes = items.shoes[ids.shoes];
  const groups = armorPassiveGroups(ids.armor);
  const firstArmorPassive = firstSupported(groups.first) ?? '';
  const secondArmorPassive = groups.second.length ? firstSupported(groups.second) : null;
  return {
    q: firstSupported(w?.crafts.q) ?? '',
    w: w?.crafts.w.length ? (firstSupported(w.crafts.w) ?? null) : null,
    e: firstSupported(w?.crafts.e) ?? '',
    passive: firstSupported(w?.crafts.passive) ?? '',
    headActive: firstSupported(head?.crafts?.active) ?? '',
    headPassive: firstSupported(head?.crafts?.passive) ?? '',
    armorActive: firstSupported(armor?.crafts?.active) ?? '',
    armorPassive1: firstArmorPassive,
    armorPassive2: secondArmorPassive,
    shoesActive: firstSupported(shoes?.crafts?.active) ?? '',
    shoesPassive: firstSupported(shoes?.crafts?.passive) ?? '',
  };
}

export function makeBuild(ids: BuildIds, overrides: Partial<BuildAbilities> = {}, meta: { id?: string; name?: string } = {}): Build {
  const abilities = { ...defaultAbilities(ids), ...overrides };
  const weapon = items.weapons[ids.weapon];
  const offhand = weapon?.twoHanded ? null : (ids.offhand ?? null);
  return {
    id: meta.id,
    name: meta.name,
    weapon: ids.weapon,
    offhand,
    head: ids.head,
    armor: ids.armor,
    shoes: ids.shoes,
    cape: ids.cape,
    potion: ids.potion,
    food: ids.food,
    abilities,
  };
}

export function chooseAbility(build: Build, key: keyof BuildAbilities, spellId: string | null): Build {
  return { ...build, abilities: { ...build.abilities, [key]: spellId } };
}

export function chooseItem(build: Build, slot: 'weapon' | 'offhand' | 'head' | 'armor' | 'shoes' | 'cape' | 'potion' | 'food', itemId: string | null): Build {
  if (slot === 'weapon') {
    if (!itemId || !items.weapons[itemId]) return build;
    const w = items.weapons[itemId];
    const ids: BuildIds = {
      weapon: itemId,
      offhand: w.twoHanded ? null : build.offhand,
      head: build.head, armor: build.armor, shoes: build.shoes, cape: build.cape, potion: build.potion, food: build.food,
    };
    const fresh = defaultAbilities(ids);
    const oldW = items.weapons[build.weapon];
    const sameBranch = oldW?.branch === w.branch;
    const keep = sameBranch;
    const q = w.crafts.q.includes(build.abilities.q) ? build.abilities.q : (firstSupported(w.crafts.q) ?? fresh.q);
    const wAb = build.abilities.w && w.crafts.w.includes(build.abilities.w)
      ? build.abilities.w
      : w.crafts.w.includes(build.abilities.w ?? '')
        ? build.abilities.w
        : keep && w.crafts.w[0] === undefined ? null : fresh.w;
    const passive = keep && w.crafts.passive.includes(build.abilities.passive) ? build.abilities.passive : fresh.passive;
    const e = w.crafts.e.includes(build.abilities.e) ? build.abilities.e : fresh.e;
    return {
      ...build,
      weapon: itemId,
      offhand: w.twoHanded ? null : build.offhand,
      abilities: { ...build.abilities, q, w: w.crafts.w.includes(wAb ?? '') ? wAb : fresh.w, e, passive },
    };
  }
  if (slot === 'offhand') {
    const weapon = items.weapons[build.weapon];
    if (weapon?.twoHanded) return build;
    return { ...build, offhand: itemId && items.offhands[itemId] ? itemId : null };
  }
  if (slot === 'head' && itemId) {
    const it = items.heads[itemId];
    if (!it) return build;
    const keep = it.crafts?.active?.includes(build.abilities.headActive) ? build.abilities.headActive : (firstSupported(it.crafts?.active) ?? '');
    const pa = keep && build.abilities.headActive === keep && it.crafts?.passive?.includes(build.abilities.headPassive)
      ? build.abilities.headPassive
      : (firstSupported(it.crafts?.passive) ?? '');
    return { ...build, head: itemId, abilities: { ...build.abilities, headActive: keep, headPassive: pa } };
  }
  if (slot === 'armor' && itemId) {
    const it = items.armors[itemId];
    if (!it) return build;
    const groups = armorPassiveGroups(itemId);
    const active = it.crafts?.active?.includes(build.abilities.armorActive) ? build.abilities.armorActive : (firstSupported(it.crafts?.active) ?? '');
    const p1 = groups.first.includes(build.abilities.armorPassive1) ? build.abilities.armorPassive1 : (firstShown(groups.first));
    const p2 = groups.second.length
      ? (groups.second.includes(build.abilities.armorPassive2 ?? '') ? build.abilities.armorPassive2 : firstSupported(groups.second))
      : null;
    return { ...build, armor: itemId, abilities: { ...build.abilities, armorActive: active, armorPassive1: p1, armorPassive2: p2 } };
  }
  if (slot === 'shoes' && itemId) {
    const it = items.shoes[itemId];
    if (!it) return build;
    const active = it.crafts?.active?.includes(build.abilities.shoesActive) ? build.abilities.shoesActive : (firstSupported(it.crafts?.active) ?? '');
    const passive = it.crafts?.passive?.includes(build.abilities.shoesPassive) ? build.abilities.shoesPassive : (firstSupported(it.crafts?.passive) ?? '');
    return { ...build, shoes: itemId, abilities: { ...build.abilities, shoesActive: active, shoesPassive: passive } };
  }
  if (slot === 'cape' && itemId && items.capes[itemId]) return { ...build, cape: itemId };
  if (slot === 'potion' && itemId && items.potions[itemId]) return { ...build, potion: itemId };
  if (slot === 'food' && itemId && items.foods[itemId]) return { ...build, food: itemId };
  return build;
}

function firstShown(list: string[]): string {
  return firstSupported(list) ?? list[0] ?? '';
}

export function validateBuild(build: Build): BuildIssue[] {
  const issues: BuildIssue[] = [];
  const err = (field: string, code: string, message: string) => issues.push({ level: 'error', field, code, message });
  const warn = (field: string, code: string, message: string) => issues.push({ level: 'warning', field, code, message });

  const w = items.weapons[build.weapon];
  if (!w) {
    err('weapon', 'weapon.missing', 'Arma inexistente o no soportada.');
    return issues;
  }
  if (build.offhand) {
    if (w.twoHanded) err('offhand', 'offhand.twohanded', 'Un arma a dos manos no permite objeto en la mano secundaria.');
    else if (!items.offhands[build.offhand]) err('offhand', 'offhand.missing', 'Objeto de mano secundaria inexistente.');
  }
  const groups: Array<[string, Record<string, unknown>, string]> = [
    ['head', items.heads, build.head],
    ['armor', items.armors, build.armor],
    ['shoes', items.shoes, build.shoes],
    ['cape', items.capes, build.cape],
    ['potion', items.potions, build.potion],
    ['food', items.foods, build.food],
  ];
  for (const [slot, map, id] of groups) {
    if (!map[id]) err(slot, slot + '.missing', 'Objeto inexistente en la ranura ' + slot + '.');
  }
  const check = (field: string, spellId: string | null | undefined, allowed: string[] | undefined, required = true) => {
    if (spellId == null) {
      if (required) err(field, field + '.missing', 'Falta elegir una habilidad.');
      return;
    }
    if (!allowed || !allowed.includes(spellId)) {
      err(field, field + '.invalid', 'La habilidad ' + spellId + ' no está disponible para este objeto.');
      return;
    }
    const sp = spells[spellId];
    if (!sp) {
      err(field, field + '.nospell', 'Hechizo sin datos: ' + spellId);
      return;
    }
    if (sp.support === 'unsupported') err(field, field + '.unsupported', sp.name.es + ' no está soportado por el simulador.');
    else if (sp.support === 'limited') warn(field, field + '.limited', sp.name.es + ' tiene soporte limitado (se aproxima su mecánica).');
  };
  check('abilities.q', build.abilities.q, w.crafts.q, true);
  check('abilities.w', build.abilities.w, w.crafts.w, w.crafts.w.length > 0);
  check('abilities.e', build.abilities.e, w.crafts.e, true);
  check('abilities.passive', build.abilities.passive, w.crafts.passive, true);

  const head = items.heads[build.head];
  if (head) {
    check('abilities.headActive', build.abilities.headActive, head.crafts?.active, true);
    check('abilities.headPassive', build.abilities.headPassive, head.crafts?.passive, true);
  }
  const armor = items.armors[build.armor];
  if (armor) {
    const g = armorPassiveGroups(build.armor);
    check('abilities.armorActive', build.abilities.armorActive, armor.crafts?.active, true);
    check('abilities.armorPassive1', build.abilities.armorPassive1, g.first, true);
    check('abilities.armorPassive2', build.abilities.armorPassive2, g.second, g.slots >= 2);
    if (build.abilities.armorPassive2 && build.abilities.armorPassive1 === build.abilities.armorPassive2) {
      warn('abilities.armorPassive2', 'armor.passive.duplicate', 'Las dos pasivas de pecho son iguales.');
    }
  }
  const shoes = items.shoes[build.shoes];
  if (shoes) {
    check('abilities.shoesActive', build.abilities.shoesActive, shoes.crafts?.active, true);
    check('abilities.shoesPassive', build.abilities.shoesPassive, shoes.crafts?.passive, true);
  }
  return issues;
}

export function assertValidBuild(build: Build): void {
  const errors = validateBuild(build).filter((i) => i.level === 'error');
  if (errors.length) throw new Error('Build invalida: ' + errors.map((e) => e.field + ': ' + e.message).join('; '));
}
