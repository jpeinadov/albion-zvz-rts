import raw from '../../data/generated/albion.json';
import type { ConsumableItem, Dataset, EquipmentItem, RawSpell, Slot, SupportLevel, WeaponItem } from './types';

export const dataset = raw as unknown as Dataset;
export const data = dataset;

export const rules = dataset.rules;
export const items = dataset.items;
export const spells = dataset.spells;

export function spell(id: string): RawSpell | undefined {
  return dataset.spells[id];
}

export function weapon(id: string): WeaponItem | undefined {
  return dataset.items.weapons[id];
}

export type AnyItem = WeaponItem | EquipmentItem | ConsumableItem;

export function getItem(id: string | null | undefined): AnyItem | undefined {
  if (!id) return undefined;
  const i = dataset.items;
  return (
    i.weapons[id] ??
    i.offhands[id] ??
    i.heads[id] ??
    i.armors[id] ??
    i.shoes[id] ??
    i.capes[id] ??
    i.potions[id] ??
    i.foods[id]
  );
}

export function itemName(id: string | null | undefined, lang: 'es' | 'en' = 'es'): string {
  const it = getItem(id);
  if (!it) return '—';
  const n = it.names[lang] || it.names.en || id || '—';
  return n;
}

export function spellName(id: string, lang: 'es' | 'en' = 'es'): string {
  const s = dataset.spells[id];
  if (!s) return id;
  return s.name[lang] || s.name.en || id;
}

export function iconUrl(id: string, size = 64): string {
  return `https://render.albiononline.com/v1/item/${encodeURIComponent(id)}.png?size=${size}&quality=1`;
}

/**
 * URLs candidatas para el icono de una habilidad, en orden de preferencia:
 * 1) API oficial de render de Albion Online con el `uisprite` del hechizo;
 * 2) API oficial de render con el identificador del hechizo (algunos hechizos
 *    como PUNCHCOMBO solo están publicados con su uniquename);
 * 3) proyecto All Things Albion (`icons.allthingsalbion.com`);
 * 4) icono del objeto asociado (p. ej. la poción), también desde la API oficial.
 * El componente SpellIcon prueba las URLs en orden hasta que una cargue.
 */
export function spellIconCandidates(spellId: string | undefined, uisprite?: string, size = 64, itemId?: string | null): string[] {
  if (!spellId) return [];
  const id = String(spellId).toUpperCase();
  const ui = uisprite ? String(uisprite).toUpperCase() : '';
  const out: string[] = [];
  if (ui) out.push(`https://render.albiononline.com/v1/spell/${encodeURIComponent(ui)}.png?size=${size}`);
  out.push(`https://render.albiononline.com/v1/spell/${encodeURIComponent(id)}.png?size=${size}`);
  out.push(`https://icons.allthingsalbion.com/spell/${encodeURIComponent(id)}.webp`);
  if (itemId) out.push(iconUrl(itemId, size));
  return out.filter((u, i) => out.indexOf(u) === i);
}

export function spellIconUrl(spellId: string | undefined, size = 64, uisprite?: string): string | null {
  return spellIconCandidates(spellId, uisprite, size)[0] ?? null;
}

export const SUPPORT_LABEL: Record<SupportLevel, string> = {
  full: 'Fiel',
  adapted: 'Adaptado',
  limited: 'Limitado',
  unsupported: 'No soportado',
};

export const SUPPORT_COLOR: Record<SupportLevel, string> = {
  full: '#5fd18c',
  adapted: '#e9b949',
  limited: '#f08a4b',
  unsupported: '#e05d5d',
};

export function branchLabel(branch: string): string {
  const map: Record<string, string> = {
    sword: 'Espada', bow: 'Arco', crossbow: 'Ballesta', cursestaff: 'Bastón maldito',
    firestaff: 'Bastón de fuego', froststaff: 'Bastón de escarcha', arcanestaff: 'Bastón arcano',
    holystaff: 'Bastón sagrado', naturestaff: 'Bastón de naturaleza', dagger: 'Daga',
    spear: 'Lanza', axe: 'Hacha', quarterstaff: 'Bastón de combate', hammer: 'Martillo',
    mace: 'Maza', knuckles: 'Guantes de boxeo', shapeshifterstaff: 'Bastón de cambiaformas',
  };
  return map[branch] ?? branch;
}

export function slotLabel(slot: Slot): string {
  const map: Record<Slot, string> = {
    mainhand: 'Arma', offhand: 'Mano secundaria', head: 'Cabeza', armor: 'Pecho',
    shoes: 'Botas', cape: 'Capa', potion: 'Poción', food: 'Comida',
  };
  return map[slot];
}

export { dataset as albionData };
