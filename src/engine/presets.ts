import { makeBuild, type BuildIds } from './builds';
import type { BossTeamSize, Build } from './types';
import { bossModeFor } from './bosses';

const P_STONE = 'T7_POTION_STONESKIN';
const P_CLEANSE = 'T7_POTION_CLEANSE2';
const F_OMEL = 'T7_MEAL_OMELETTE';
const F_AVAL = 'T7_MEAL_OMELETTE_AVALON';
const F_ROAST = 'T7_MEAL_ROAST';
const C_LYM = 'T7_CAPEITEM_FW_LYMHURST';
const C_THET = 'T7_CAPEITEM_FW_THETFORD';
const C_FORT = 'T7_CAPEITEM_FW_FORTSTERLING';
const C_MART = 'T7_CAPEITEM_FW_MARTLOCK';

export type BuildRole = 'tank' | 'healer' | 'ranged' | 'support' | 'melee';

const DEFS: Record<string, { role: BuildRole; label: string; ids: BuildIds; overrides?: Record<string, string> }> = {
  hammer: {
    role: 'tank', label: 'Tanque — Martillo de guerra',
    ids: { weapon: 'T7_2H_HAMMER', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: C_FORT, potion: P_STONE, food: F_ROAST },
  },
  mace: {
    role: 'tank', label: 'Tanque — Maza y escudo',
    ids: { weapon: 'T7_MAIN_MACE', offhand: 'T7_OFF_SHIELD', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: C_FORT, potion: P_CLEANSE, food: F_ROAST },
  },
  nature: {
    role: 'healer', label: 'Sanador — Bastón de naturaleza',
    ids: { weapon: 'T7_2H_WILDSTAFF', head: 'T7_HEAD_CLOTH_SET1', armor: 'T7_ARMOR_CLOTH_SET1', shoes: 'T7_SHOES_CLOTH_SET1', cape: C_LYM, potion: P_CLEANSE, food: F_OMEL },
  },
  holy: {
    role: 'healer', label: 'Sanador — Bastón sagrado',
    ids: { weapon: 'T7_2H_HOLYSTAFF', head: 'T7_HEAD_CLOTH_SET2', armor: 'T7_ARMOR_CLOTH_SET2', shoes: 'T7_SHOES_CLOTH_SET2', cape: C_LYM, potion: P_CLEANSE, food: F_OMEL },
  },
  longbow: {
    role: 'ranged', label: 'DPS a distancia — Arco largo',
    ids: { weapon: 'T7_2H_LONGBOW', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_THET, potion: P_STONE, food: F_AVAL },
  },
  badon: {
    role: 'ranged', label: 'DPS a distancia — Arco de Badon',
    ids: { weapon: 'T7_2H_LONGBOW_UNDEAD', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_THET, potion: P_STONE, food: F_OMEL },
  },
  fire: {
    role: 'ranged', label: 'DPS a distancia — Bastón de fuego',
    ids: { weapon: 'T7_2H_FIRESTAFF', head: 'T7_HEAD_CLOTH_SET3', armor: 'T7_ARMOR_CLOTH_SET3', shoes: 'T7_SHOES_CLOTH_SET2', cape: C_THET, potion: P_STONE, food: F_AVAL },
  },
  frost: {
    role: 'ranged', label: 'DPS a distancia — Bastón glacial',
    ids: { weapon: 'T7_2H_GLACIALSTAFF', head: 'T7_HEAD_CLOTH_SET1', armor: 'T7_ARMOR_CLOTH_SET1', shoes: 'T7_SHOES_CLOTH_SET1', cape: C_THET, potion: P_STONE, food: F_OMEL },
  },
  arcane: {
    role: 'support', label: 'Soporte — Bastón arcano enigmático',
    ids: { weapon: 'T7_2H_ENIGMATICSTAFF', head: 'T7_HEAD_CLOTH_SET1', armor: 'T7_ARMOR_CLOTH_SET3', shoes: 'T7_SHOES_CLOTH_SET1', cape: C_LYM, potion: P_CLEANSE, food: F_AVAL },
  },
  orb: {
    role: 'support', label: 'Soporte — Bastón arcano y libro',
    ids: { weapon: 'T7_MAIN_ARCANESTAFF', offhand: 'T7_OFF_BOOK', head: 'T7_HEAD_CLOTH_SET1', armor: 'T7_ARMOR_CLOTH_SET1', shoes: 'T7_SHOES_CLOTH_SET1', cape: C_LYM, potion: P_CLEANSE, food: F_AVAL },
  },
  cursed: {
    role: 'support', label: 'Soporte — Bastón maldito',
    ids: { weapon: 'T7_2H_CURSEDSTAFF', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET1', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_LYM, potion: P_CLEANSE, food: F_OMEL },
  },
  carving: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Espada de tajo',
    ids: { weapon: 'T7_MAIN_SCIMITAR_MORGANA', offhand: 'T7_OFF_SHIELD', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_THET, potion: P_STONE, food: F_ROAST },
  },
  realmbreaker: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Rompe-reinos',
    ids: { weapon: 'T7_2H_HALBERD_MORGANA', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: C_FORT, potion: P_STONE, food: F_ROAST },
  },
  greataxe: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Hacha grande',
    ids: { weapon: 'T7_2H_AXE', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET1', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_THET, potion: P_STONE, food: F_ROAST },
  },
  bloodletter: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Hoja de sangre',
    ids: { weapon: 'T7_MAIN_DAGGER', offhand: 'T7_OFF_TORCH', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_THET, potion: P_STONE, food: F_ROAST },
  },
  brawler: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Guantes de boxeo',
    ids: { weapon: 'T7_2H_KNUCKLES_SET1', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: C_MART, potion: P_STONE, food: F_ROAST },
  },
  quarterstaff: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Bastón de combate',
    ids: { weapon: 'T7_2H_IRONCLADEDSTAFF', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_MART, potion: P_STONE, food: F_ROAST },
  },
  panther: {
    role: 'melee', label: 'Cambiaformas — Bastón de pantera',
    ids: { weapon: 'T7_2H_SHAPESHIFTER_SET1', head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3', cape: C_LYM, potion: P_CLEANSE, food: F_ROAST },
  },
  bear: {
    role: 'tank', label: 'Cambiaformas — Bastón de oso',
    ids: { weapon: 'T7_2H_SHAPESHIFTER_SET3', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: C_FORT, potion: P_STONE, food: F_ROAST },
  },
  blade: {
    role: 'melee', label: 'DPS cuerpo a cuerpo — Espadas dobles',
    ids: { weapon: 'T7_2H_DUALSWORD', head: 'T7_HEAD_PLATE_SET1', armor: 'T7_ARMOR_PLATE_SET1', shoes: 'T7_SHOES_PLATE_SET1', cape: C_THET, potion: P_STONE, food: F_ROAST },
  },
};

export interface BuildPreset {
  key: string;
  role: BuildRole;
  label: string;
  build: Build;
}

export const BUILD_PRESETS: Record<string, BuildPreset> = Object.fromEntries(
  Object.entries(DEFS).map(([key, def]) => [
    key,
    {
      key,
      role: def.role,
      label: def.label,
      build: makeBuild(def.ids, def.overrides ?? {}, { id: 'preset:' + key, name: def.label }),
    },
  ]),
);

export const PRESET_KEYS = Object.keys(DEFS);

export type GameMode = '5v5' | '10v10' | '20v20';

export const MODE_SIZES: Record<GameMode, number> = { '5v5': 5, '10v10': 10, '20v20': 20 };

const COMPOSITIONS: Record<GameMode, { a: string[]; b: string[] }> = {
  '5v5': {
    a: ['hammer', 'nature', 'longbow', 'fire', 'arcane'],
    b: ['mace', 'holy', 'badon', 'frost', 'cursed'],
  },
  '10v10': {
    a: ['hammer', 'mace', 'nature', 'holy', 'longbow', 'fire', 'frost', 'arcane', 'carving', 'realmbreaker'],
    b: ['hammer', 'mace', 'nature', 'holy', 'badon', 'fire', 'frost', 'orb', 'cursed', 'greataxe'],
  },
  '20v20': {
    a: ['hammer', 'mace', 'hammer', 'nature', 'holy', 'nature', 'longbow', 'fire', 'frost', 'longbow', 'fire', 'badon', 'arcane', 'orb', 'cursed', 'carving', 'realmbreaker', 'greataxe', 'bloodletter', 'quarterstaff'],
    b: ['hammer', 'mace', 'mace', 'nature', 'holy', 'holy', 'longbow', 'fire', 'badon', 'frost', 'badon', 'fire', 'arcane', 'orb', 'cursed', 'carving', 'realmbreaker', 'brawler', 'blade', 'bloodletter'],
  },
};

export function cloneBuild(build: Build): Build {
  return JSON.parse(JSON.stringify(build)) as Build;
}

export function presetTeam(mode: GameMode, side: 'a' | 'b'): Build[] {
  return COMPOSITIONS[mode][side].map((key) => cloneBuild(BUILD_PRESETS[key].build));
}

export function compositionKeys(mode: GameMode, side: 'a' | 'b'): string[] {
  return COMPOSITIONS[mode][side].slice();
}

export const TEAM_COLUMNS: Record<GameMode, number> = { '5v5': 3, '10v10': 4, '20v20': 5 };

/** Plantilla recomendada del equipo jugador en un encuentro contra jefe. */
export function bossPresetTeam(size: BossTeamSize): Build[] {
  if (size === 1) return [cloneBuild(BUILD_PRESETS.fire.build)];
  return presetTeam(bossModeFor(size), 'a').slice(0, size).map(cloneBuild);
}
