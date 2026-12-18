export type SupportLevel = 'full' | 'adapted' | 'limited' | 'unsupported';
export type Slot = 'mainhand' | 'offhand' | 'head' | 'armor' | 'shoes' | 'cape' | 'potion' | 'food';

export interface Localized {
  en: string;
  es: string;
}

export interface ItemStats {
  itempower?: number;
  tier?: number;
  abilitypower?: number;
  attackdamage?: number;
  attackspeed?: number;
  attackrange?: number;
  attacktype?: string;
  twohanded?: boolean;
  slottype?: string;
  shopsubcategory1?: string;
  shopcategory?: string;
  maxqualitylevel?: number;
  activespellslots?: number;
  passivespellslots?: number;
  hitpointsmax?: number;
  hitpointsregenerationbonus?: number;
  energymax?: number;
  energyregenerationbonus?: number;
  physicalarmor?: number;
  magicresistance?: number;
  crowdcontrolresistance?: number;
  physicalattackdamagebonus?: number;
  magicattackdamagebonus?: number;
  physicalspelldamagebonus?: number;
  magicspelldamagebonus?: number;
  healbonus?: number;
  bonusccdurationvsplayers?: number;
  bonusdefensevsplayers?: number;
  attackspeedbonus?: number;
  movespeedbonus?: number;
  magiccooldownreduction?: number;
  magiccasttimereduction?: number;
  energycostreduction?: number;
  healmodifier?: number;
  focusfireprotectionpenetration?: number;
  [key: string]: number | string | boolean | undefined;
}

/** Hechizo compilado desde spells.json (atributos XML sin '@'; los números son strings). */
export interface RawSpell {
  uniquename: string;
  name: Localized;
  desc?: Localized;
  support: SupportLevel;
  supportIssues: string[];
  target?: string;
  castingtime?: string;
  [key: string]: any;
}

export interface SupportChoice {
  id: string;
  support: SupportLevel;
}

export interface WeaponItem {
  id: string;
  names: Localized;
  tier: number;
  slot: 'mainhand';
  stats: ItemStats;
  artifact: boolean;
  twoHanded: boolean;
  attackType: string;
  branch: string;
  transformation?: string;
  crafts: { q: string[]; w: string[]; e: string[]; passive: string[] };
  allSpells: string[];
  support: {
    q: SupportChoice[];
    w: SupportChoice[];
    e: SupportChoice[];
    passive: SupportChoice[];
    level: SupportLevel;
  };
}

export interface EquipmentItem {
  id: string;
  names: Localized;
  tier: number;
  slot: 'offhand' | 'head' | 'armor' | 'shoes' | 'cape';
  stats: ItemStats;
  artifact: boolean;
  poolShares: Partial<Record<'physicalarmor' | 'magicresistance' | 'crowdcontrolresistance' | 'health' | 'energy', number>>;
  subtype?: string;
  armorClass?: string;
  crafts?: { active?: string[]; passive?: string[]; passiveGroups?: Record<string, string[]> };
  allSpells?: string[];
}

export interface ConsumableItem {
  id: string;
  names: Localized;
  tier: number;
  slot: 'potion' | 'food';
  stats: ItemStats;
  artifact: boolean;
  consumespell: string;
  allSpells: string[];
}

export interface RulesData {
  focusFire: {
    lookbackSeconds: number;
    effectDurationSeconds: number;
    attackers: { count: number; melee: number; ranged: number; mounted: number }[];
  };
  ccDiminishing: {
    maxReduction: number;
    breaksOnDamageFactor: number;
    types: Record<string, { addPerSecond: number; decaySeconds: number }>;
  };
  healingSickness: {
    lookbackSeconds: number;
    thresholds: { count: number }[];
    buffs: Record<string, { value: number; time: number }>;
  };
  buffScaling: { name: string; min: number | null; max: number | null; absMin: number | null }[];
  aoeEscalation: { perExtraTarget: number; maxExtraTargets: number; source: string };
  resistancePenetrationClothArmor: number;
  baseMoveSpeed: number;
  baseHealth: number;
  baseEnergy: number;
  healthRegenPerSecond: number;
  energyRegenPerSecond: number;
  maxLevel: number;
}


export interface BossAbility {
  key: 'q' | 'w' | 'e' | 'armor' | 'head' | 'shoes' | 'potion';
  spellId: string;
  cooldown: number;
  name: Localized;
  label?: Localized;
  support: SupportLevel;
  supportIssues?: string[];
}

/** Jefe PvE compilado desde mobs.json + spells.json. */
export interface BossData {
  id: string;
  mobId: string;
  icon: string;
  name: Localized;
  role: Localized;
  tier: number;
  dangerState: string;
  hp: number;
  abilityPower: number;
  attackDamage: number;
  attackSpeed: number;
  attackRange: number;
  attackType: string;
  armor: number;
  magicResistance: number;
  ccResistance: number;
  moveSpeed: number;
  collisionRadius: number;
  healthRegen: number;
  energyMax: number;
  abilities: BossAbility[];
}

/** Estadísticas y habilidades de una forma de cambiaformas (transformations.json). */
export interface TransformationData {
  type: string;
  name: Localized;
  prefab: string;
  icon: string;
  stats: {
    attackType: string; attackRange: number; abilityPower: number; attackDamage: number; attackSpeed: number; moveSpeed: number;
    maxHealth: number; healthRegen: number; maxEnergy: number; energyRegen: number; armor: number; magicResistance: number; ccResistance: number;
    physicalSpellBonus: number; magicSpellBonus: number; physicalAttackBonus: number; magicAttackBonus: number;
    healBonus: number; ccDurationBonus: number; threatBonus: number; collisionRadius: number;
  };
  crafts: { q: string[]; w: string[]; e: string[]; passive: string[] };
  allSpells: string[];
}

export interface Dataset {
  meta: {
    schemaVersion: number;
    generatedAt: string;
    tier: number;
    enchantment: number;
    quality: string;
    source: {
      repository: string;
      commit: string;
      commitDate: string | null;
      commitMessage: string;
      files: Record<string, { sha256: string; bytes: number }>;
    };
  };
  counts: Record<string, number>;
  support: {
    spells: Record<SupportLevel, number>;
    issues: { level: string; id: string; reason: string }[];
  };
  rules: RulesData;
  items: {
    weapons: Record<string, WeaponItem>;
    offhands: Record<string, EquipmentItem>;
    heads: Record<string, EquipmentItem>;
    armors: Record<string, EquipmentItem>;
    shoes: Record<string, EquipmentItem>;
    capes: Record<string, EquipmentItem>;
    potions: Record<string, ConsumableItem>;
    foods: Record<string, ConsumableItem>;
  };
  bosses: Record<string, BossData>;
  transformations: Record<string, TransformationData>;
  spells: Record<string, RawSpell>;
}
