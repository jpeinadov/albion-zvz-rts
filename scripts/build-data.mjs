#!/usr/bin/env node
/**
 * Compila los volcados XML->JSON de ao-bin-dumps en un dataset compacto y
 * validado para el simulador: objetos T7 utilizables, hechizos alcanzables y
 * reglas de combate extraídas de gamedata.json.
 *
 * Uso: node scripts/build-data.mjs [--allow-stale]
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const OUT_DIR = path.join(ROOT, 'data', 'generated');
const TIER = 7;

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const num = (v, fallback = 0) => {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const bool = (v) => v === 'true' || v === true;
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// ─────────────────────────── normalización XML ───────────────────────────
const STRIP_SPELL_KEYS = new Set([
  'spellvfx', 'spellvfxoverride', 'AudioInfo', 'locareferences', 'spelleffectfx', 'tintfx',
  'screenshakeinfo', 'beamvfx', 'castanimation', 'animmode', 'uiatlas', 'fofIndicator',
  'displaytextonexpirylocatag', 'displaytextonremovallocatag', 'descriptionlocatag',
  'namelocatag', 'spelleffectlocatag', 'mainhandanimationtype', 'offhandanimationtype',
  'AssetVfxPreset', 'statemapping', 'castanimation', 'spellstartanimation',
]);

function stripSpell(node) {
  if (Array.isArray(node)) return node.map(stripSpell);
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const nk = k.startsWith('@') ? k.slice(1) : k;
      if (nk === 'xmlns:xsi' || nk === 'xsi:noNamespaceSchemaLocation') continue;
      if (STRIP_SPELL_KEYS.has(nk)) continue;
      out[nk] = stripSpell(v);
    }
    return out;
  }
  return node;
}

// ─────────────────────────── carga de datos ───────────────────────────
async function loadJson(file) {
  const text = await readFile(path.join(RAW_DIR, file), 'utf8');
  return { data: JSON.parse(text), sha256: sha256(Buffer.from(text)) };
}

const lock = JSON.parse(await readFile(path.join(ROOT, 'data', 'lock.json'), 'utf8'));
const loaded = {
  'items.json': await loadJson('items.json'),
  'spells.json': await loadJson('spells.json'),
  'localization.json': await loadJson('localization.json'),
  'gamedata.json': await loadJson('gamedata.json'),
  'mobs.json': await loadJson('mobs.json'),
  'transformations.json': await loadJson('transformations.json'),
};
for (const [name, entry] of Object.entries(loaded)) {
  if (lock.files?.[name]?.sha256 && lock.files[name].sha256 !== entry.sha256) {
    if (!process.argv.includes('--allow-stale')) {
      throw new Error(`${name} no coincide con data/lock.json. Ejecuta npm run data:sync antes de compilar.`);
    }
    console.warn(`AVISO: ${name} no coincide con data/lock.json (--allow-stale).`);
  }
}

const itemsRoot = loaded['items.json'].data.items;
const spellsRoot = loaded['spells.json'].data.spells;
const locDoc = loaded['localization.json'].data;
const game = loaded['gamedata.json'].data['AO-GameData'];
const mobsRoot = asArray(loaded['mobs.json'].data.Mobs?.Mob);
const transformationsRoot = asArray(loaded['transformations.json'].data.transformations?.transformation);
const mobIndex = new Map(mobsRoot.map((m) => [m['@uniquename'], m]));
const serverSettings = game.ServerSettings ?? {};

// Localización EN-US / ES-ES
const loc = { EN: new Map(), ES: new Map() };
for (const tu of asArray(locDoc.tmx?.body?.tu)) {
  const tag = tu['@tuid'];
  if (!tag) continue;
  for (const tuv of asArray(tu.tuv)) {
    const lang = tuv['@xml:lang'];
    const text = typeof tuv.seg === 'string' ? tuv.seg : '';
    if (lang === 'EN-US') loc.EN.set(tag, text);
    else if (lang === 'ES-ES') loc.ES.set(tag, text);
  }
}
const locText = (tag, lang) => {
  if (!tag) return '';
  const key = tag.startsWith('@') ? tag : '@' + tag;
  return loc[lang].get(key) ?? '';
};

// ─────────────────────────── índices ───────────────────────────
const spellIndex = new Map();
for (const kind of ['activespell', 'passivespell', 'togglespell']) {
  for (const s of asArray(spellsRoot[kind])) {
    if (s && s['@uniquename']) spellIndex.set(s['@uniquename'], { kind, raw: s });
  }
}

const itemIndex = new Map();
for (const [cat, list] of Object.entries(itemsRoot)) {
  if (cat.startsWith('@') || !Array.isArray(list)) continue;
  for (const it of list) {
    if (it && it['@uniquename']) itemIndex.set(it['@uniquename'], { cat, raw: it });
  }
}

const cspCache = new Map();
function resolveCraftSpells(uid, stack = new Set()) {
  if (cspCache.has(uid)) return cspCache.get(uid);
  if (stack.has(uid)) return [];
  stack.add(uid);
  const it = itemIndex.get(uid)?.raw;
  const csp = it?.craftingspelllist;
  if (!csp) {
    cspCache.set(uid, []);
    return [];
  }
  let base = [];
  if (csp['@reference']) base = resolveCraftSpells(csp['@reference'], stack);
  const removed = new Set(asArray(csp.removespell).map((x) => x?.['@uniquename']).filter(Boolean));
  const added = asArray(csp.craftspell).filter((x) => x && x['@uniquename']).map((x) => ({ ...x }));
  const addedNames = new Set(added.map((x) => x['@uniquename']));
  const merged = [
    ...base.filter((x) => !removed.has(x['@uniquename']) && !addedNames.has(x['@uniquename'])),
    ...added,
  ];
  cspCache.set(uid, merged);
  return merged;
}

function nameOf(uid) {
  return {
    en: locText(`@ITEMS_${uid}`, 'EN') || uid,
    es: locText(`@ITEMS_${uid}`, 'ES') || uid,
  };
}

// ─────────────────────────── estadísticas de objetos ───────────────────────────
const STAT_ATTRS = [
  'itempower', 'tier', 'abilitypower', 'attackdamage', 'attackspeed', 'attackrange', 'attacktype',
  'twohanded', 'slottype', 'shopsubcategory1', 'shopcategory', 'maxqualitylevel', 'activespellslots',
  'passivespellslots', 'hitpointsmax', 'hitpointsregenerationbonus', 'energymax', 'energyregenerationbonus',
  'physicalarmor', 'magicresistance', 'crowdcontrolresistance', 'physicalattackdamagebonus',
  'magicattackdamagebonus', 'physicalspelldamagebonus', 'magicspelldamagebonus', 'healbonus',
  'bonusccdurationvsplayers', 'bonusccdurationvsmobs', 'bonusdefensevsplayers', 'bonusdefensevsmobs',
  'attackspeedbonus', 'movespeedbonus', 'magiccooldownreduction', 'magiccasttimereduction',
  'energycostreduction', 'healmodifier', 'focusfireprotectionpenetration', 'threatbonus',
  'itempowerprogressiontype', 'nutrition', 'weight', 'durability',
];
const STRING_STATS = new Set(['attacktype', 'slottype', 'shopsubcategory1', 'shopcategory', 'itempowerprogressiontype']);
const BOOL_STATS = new Set(['twohanded']);
function itemStats(raw) {
  const stats = {};
  for (const k of STAT_ATTRS) {
    const v = raw['@' + k];
    if (v == null) continue;
    if (STRING_STATS.has(k)) {
      const s = String(v);
      if (s !== '' && s !== 'None') stats[k] = s;
    } else if (BOOL_STATS.has(k)) {
      stats[k] = bool(v);
    } else {
      stats[k] = num(v, 0);
    }
  }
  return stats;
}

// Participaciones de pool del cliente (ver docs/FIDELITY.md). Solo el peto
// aporta armadura/resistencia mágica/CCR; cabeza, peto y botas aportan salud y
// energía; la capa aporta energía; ciertos offhands tienen pools propios.
const ARMOR_POOL = { physicalarmor: 1.0, magicresistance: 1.0, crowdcontrolresistance: 1.0, health: 0.5, energy: 0.25 };
const HEAD_POOL = { health: 0.25, energy: 0.5 };
const SHOES_POOL = { health: 0.25, energy: 0.15 };
const CAPE_POOL = { energy: 0.10 };
const OFFHAND_POOLS = {
  T7_OFF_SHIELD: { crowdcontrolresistance: 0.6 },
  T7_OFF_TOWERSHIELD_UNDEAD: { crowdcontrolresistance: 0.6 },
  T7_OFF_SHIELD_HELL: { crowdcontrolresistance: 0.6 },
  T7_OFF_SPIKEDSHIELD_MORGANA: { crowdcontrolresistance: 0.6 },
  T7_OFF_SHIELD_AVALON: { crowdcontrolresistance: 0.6 },
  T7_OFF_SHIELD_CRYSTAL: { crowdcontrolresistance: 0.6, energy: 0.125 },
  T7_OFF_BOOK: { energy: 0.15 },
  T7_OFF_ORB_MORGANA: { energy: 0.5 },
  T7_OFF_TOTEM_KEEPER: { health: 0.25 },
  T7_OFF_TALISMAN_AVALON: { crowdcontrolresistance: 1.8 },
  T7_OFF_TORCH_CRYSTAL: { crowdcontrolresistance: -1.2 },
};

const ARTIFACT_RE = /_(HELL|MORGANA|KEEPER|UNDEAD|AVALON|CRYSTAL)(_|$)/;
function isArtifactItem(uid, raw) {
  return num(raw['@itempower'], 1000) > 1000 || ARTIFACT_RE.test(uid.replace(/^T\d+_/, ''));
}

// ─────────────────────────── selección de objetos T7 ───────────────────────────
const items = { weapons: {}, offhands: {}, heads: {}, armors: {}, shoes: {}, capes: {}, potions: {}, foods: {} };
const issues = [];
const seeds = new Set();

function classifyCsp(uid, isWeapon = false) {
  const cs = resolveCraftSpells(uid).filter((x) => spellIndex.has(x['@uniquename']));
  const q = [], w = [], e = [], actives = [], passives = [], passivesBySlot = new Map();
  for (const x of cs) {
    const name = x['@uniquename'];
    const kind = spellIndex.get(name).kind;
    const slot = x['@slots'];
    if (isWeapon && slot === '1') q.push(name);
    else if (isWeapon && slot === '2') w.push(name);
    else if (isWeapon && slot === '3') e.push(name);
    else if (kind === 'passivespell') {
      passives.push(name);
      const pslot = x['@slots'];
      if (pslot) {
        if (!passivesBySlot.has(pslot)) passivesBySlot.set(pslot, []);
        passivesBySlot.get(pslot).push(name);
      }
    } else if (kind === 'activespell' || kind === 'togglespell') {
      if (name === 'OUTOFCOMBATHEAL') continue;
      actives.push(name);
    }
  }
  return { q, w, e, actives, passives, passivesBySlot, all: [...new Set(cs.map((x) => x['@uniquename']))] };
}

const unique = (arr) => [...new Set(arr)];

for (const { cat, raw } of itemIndex.values()) {
  const uid = raw['@uniquename'];
  if (!uid.startsWith(`T${TIER}_`)) continue;
  if (num(raw['@tier']) !== TIER) continue;
  const slot = raw['@slottype'];
  const stats = itemStats(raw);
  const base = { id: uid, names: nameOf(uid), tier: TIER, slot, stats, artifact: isArtifactItem(uid, raw) };

  if ((cat === 'weapon' || cat === 'transformationweapon') && slot === 'mainhand' && raw['@shopcategory'] === 'weapons') {
    const cs = classifyCsp(uid, true);
    cs.q = unique(cs.q); cs.w = unique(cs.w); cs.e = unique(cs.e); cs.passive = unique(cs.passives);
    if (!cs.q.length || !cs.e.length) {
      issues.push({ level: 'error', id: uid, reason: 'Arma sin hechizos Q/E resolubles.' });
      continue;
    }
    const branch = raw['@shopsubcategory1'] ?? 'weapon';
    items.weapons[uid] = {
      ...base, twoHanded: bool(raw['@twohanded']), attackType: raw['@attacktype'] ?? 'melee',
      branch, crafts: { q: cs.q, w: cs.w, e: cs.e, passive: cs.passive },
      allSpells: cs.all,
      ...(raw['@transformation'] ? { transformation: raw['@transformation'] } : {}),
    };
    cs.all.forEach((s) => seeds.add(s));
  } else if (cat === 'equipmentitem' && slot === 'offhand' && raw['@shopcategory'] === 'offhands') {
    items.offhands[uid] = { ...base, poolShares: OFFHAND_POOLS[uid] ?? {}, subtype: raw['@shopsubcategory1'] ?? 'offhand' };
  } else if ((slot === 'head' || slot === 'armor' || slot === 'shoes') && !uid.includes('GATHERER')) {
    const cs = classifyCsp(uid);
    const poolShares = slot === 'armor' ? ARMOR_POOL : slot === 'head' ? HEAD_POOL : SHOES_POOL;
    const key = slot === 'head' ? 'heads' : slot === 'armor' ? 'armors' : 'shoes';
    items[key][uid] = {
      ...base, poolShares, subtype: raw['@shopsubcategory1'] ?? slot,
      armorClass: slot === 'armor' ? String(raw['@shopsubcategory1'] ?? '').split('_')[0] : undefined,
      crafts: { active: unique(cs.actives), passive: unique(cs.passives), passiveGroups: Object.fromEntries(cs.passivesBySlot) },
      allSpells: cs.all,
    };
    cs.all.forEach((s) => seeds.add(s));
  } else if (slot === 'cape' && !uid.includes('BACKPACK')) {
    const cs = classifyCsp(uid);
    items.capes[uid] = { ...base, poolShares: CAPE_POOL, crafts: { passive: unique(cs.passives) }, allSpells: cs.all };
    cs.all.forEach((s) => seeds.add(s));
  } else if (slot === 'potion' && uid.startsWith('T7_POTION_')) {
    if (uid === 'T7_POTION_MOB_RESET') continue;
    const spell = raw['@consumespell'];
    if (!spell || !spellIndex.has(spell)) {
      issues.push({ level: 'error', id: uid, reason: 'Poción sin consumespell válido.' });
      continue;
    }
    items.potions[uid] = { ...base, consumespell: spell, allSpells: [spell] };
    seeds.add(spell);
  } else if (slot === 'food' && uid.startsWith('T7_MEAL_')) {
    const spell = raw['@consumespell'];
    if (!spell || !spellIndex.has(spell)) {
      issues.push({ level: 'error', id: uid, reason: 'Comida sin consumespell válido.' });
      continue;
    }
    items.foods[uid] = { ...base, consumespell: spell, allSpells: [spell] };
    seeds.add(spell);
  }
}


// ─────────────────────────── jefes PvE curados ───────────────────────────
// Enemigos duros de Albion (tier 8, dangerstate elite) con un conjunto de
// habilidades representativo extraído de su IA en mobs.json. Los hechizos se
// añaden al cierre para que el intérprete pueda ejecutarlos.
const BOSS_DEFS = [
  {
    id: 'azaryon', mobId: 'T8_MOB_RD_DRAGON_FIRE_ELITE_BOSS', icon: 'azaryon.webp',
    role: { es: 'Dragón de fuego', en: 'Fire Dragon' },
    spells: [
      ['MOB_DRAGON_FIRE_BREATH_ATTACK_LEFT', 10], ['MOB_DRAGON_FIRE_GREATER_STOMP_OUT', 14],
      ['MOB_DRAGON_GENERAL_TAIL_STRIKE', 8], ['MOB_DRAGON_FIRE_MELEEATTACK_FRONT_SHORT_DASH', 9],
      ['MOB_DRAGON_FIRE_FIRE_CHANNEL', 28], ['MOB_DRAGON_FIRE_GREATER_STOMP_IN2', 14],
    ],
  },
  {
    id: 'construct', mobId: 'T8_MOB_RD_AVALON_CONSTRUCT_ELITE_BOSS', icon: 'construct.webp',
    role: { es: 'Coloso avaloniano', en: 'Avalonian Colossus' },
    spells: [
      ['MOB_AVALON_CONSTRUCT_SWIPE_RL', 14], ['MOB_AVALON_CONSTRUCT_SWIPE_LR', 14],
      ['MOB_AVALON_CONSTRUCT_BEAM_SHOT', 8], ['MOB_AVALON_CONSTRUCT_ENERGY_OVERFLOW', 6],
      ['MOB_AVALON_CONSTRUCT_ADAPT', 40], ['MOB_AVALON_CONSTRUCT_WARD_MODE', 35],
    ],
    labels: {
      MOB_AVALON_CONSTRUCT_SWIPE_RL: { es: 'Barrido devastador', en: 'Devastating Sweep' },
      MOB_AVALON_CONSTRUCT_SWIPE_LR: { es: 'Barrido inverso', en: 'Reverse Sweep' },
      MOB_AVALON_CONSTRUCT_ADAPT: { es: 'Adaptación', en: 'Adaptation' },
      MOB_AVALON_CONSTRUCT_WARD_MODE: { es: 'Modo guardián', en: 'Ward Mode' },
    },
  },
  {
    id: 'captain', mobId: 'T8_MOB_RD_AVALON_CAPTAIN_ELITE_BOSS', icon: 'captain.webp',
    role: { es: 'Caballero avaloniano', en: 'Avalonian Knight' },
    spells: [
      ['MOB_AVALON_KNIGHTBOSS_TWOHANDEDSWING', 6], ['MOB_AVALON_KNIGHTBOSS_LEAP', 12],
      ['MOB_AVALON_KNIGHTBOSS_TRIAL_NOVA', 18], ['MOB_AVALON_KNIGHTBOSS_SHIELD', 25],
    ],
  },
  {
    id: 'war-chief', mobId: 'T8_MOB_KEEPER_FANATIC_BERSERK_ELITE_BOSS', icon: 'war-chief.webp',
    role: { es: 'Berserker guardián', en: 'Keeper Berserker' },
    spells: [
      ['KEEPER_BERSERKER_WHIRLWIND', 12], ['KEEPER_BERSERKER_DASH_SLOW', 17],
      ['KEEPER_BERSERKER_SMASH', 6], ['BERSERKER_SUNDER', 15],
      ['BERSERKER_ENRAGE', 30], ['BERSERKER_INTERRUPT', 21],
    ],
    labels: {
      KEEPER_BERSERKER_WHIRLWIND: { es: 'Torbellino del berserker', en: 'Berserker Whirlwind' },
      KEEPER_BERSERKER_DASH_SLOW: { es: 'Embestida ralentizadora', en: 'Dashing Slow' },
      BERSERKER_ENRAGE: { es: 'Furia del berserker', en: 'Berserker Enrage' },
    },
  },
  {
    id: 'morgana-knight', mobId: 'T8_MOB_MORGANA_KNIGHT_ELITE_BOSS', icon: 'morgana-knight.webp',
    nameOverride: { es: 'Caballero de Morgana', en: 'Morgana Knight' },
    role: { es: 'Campeón de Morgana', en: 'Morgana Champion' },
    spells: [
      ['MOB_MORGANA_CHAMPION_PULL', 11], ['MOB_MORGANA_CHAMPION_FIRENOVA_A', 9],
      ['MOB_MORGANA_CHAMPION_FIRENOVA_B', 9], ['MOB_MORGANA_CHAMPION_FIRENOVA_C', 9],
      ['MOB_MORGANA_CHAMPION_SPIKES', 6], ['MOB_MORGANA_KNIGHT_ENRAGE', 22],
    ],
    labels: {
      MOB_MORGANA_CHAMPION_FIRENOVA_A: { es: 'Artillería infernal A', en: 'Hellfire Artillery A' },
      MOB_MORGANA_CHAMPION_FIRENOVA_B: { es: 'Artillería infernal B', en: 'Hellfire Artillery B' },
      MOB_MORGANA_CHAMPION_FIRENOVA_C: { es: 'Artillería infernal C', en: 'Hellfire Artillery C' },
      MOB_MORGANA_KNIGHT_ENRAGE: { es: 'Furia de Morgana', en: 'Morgana Enrage' },
    },
  },
  {
    id: 'basilisk', mobId: 'T8_MOB_RD_AVALON_BASILISK_ELITE_BOSS', icon: 'basilisk.webp',
    role: { es: 'Bestia de cristal', en: 'Crystal Beast' },
    spells: [
      ['MOB_AVALON_BASILISK_TAILSMASH', 5], ['MOB_AVALON_BASILISK_PETRIFY', 17],
      ['MOB_AVALON_BASILISK_RESONANCE', 15], ['MOB_AVALON_BASILISK_CLEANSE', 16],
      ['MOB_AVALON_BASILISK_CLEANSINGFIRE', 30], ['MOB_AVALON_BASILISK_RIDER_PUSH', 15],
      ['MOB_AVALON_BASILISK_AUTOATTACK', 4],
    ],
    labels: {
      MOB_AVALON_BASILISK_CLEANSE: { es: 'Purga de cristal', en: 'Crystal Cleanse' },
      MOB_AVALON_BASILISK_RIDER_PUSH: { es: 'Muro de viento', en: 'Wind Wall' },
      MOB_AVALON_BASILISK_AUTOATTACK: { es: 'Mordida petrificante', en: 'Petrifying Bite' },
    },
  },
  {
    id: 'bedivere', mobId: 'T8_MOB_RD_AVALON_WOUNDED_KING_ELITE_BOSS', icon: 'bedivere.webp',
    role: { es: 'Rey herido de Avalon', en: 'Wounded King' },
    spells: [
      ['MOB_AVALON_WOUNDED_KING_AUTOATTACK', 3], ['MOB_AVALON_WOUNDED_KING_ROTATING_BLADES', 20],
      ['MOB_AVALON_WOUNDED_KING_SPLITTING_STRIKE', 10], ['MOB_AVALON_WOUNDED_KING_GRAPPLE', 15],
      ['MOB_AVALON_WOUNDED_KING_SHIELD', 25], ['MOB_AVALON_WOUNDED_KING_ROTATING_BLADES2', 10],
      ['MOB_AVALON_WOUNDED_KING_SPLITTING_STRIKE2', 10],
    ],
    labels: {
      MOB_AVALON_WOUNDED_KING_AUTOATTACK: { es: 'Corte del rey herido', en: 'Wounded King Slash' },
      MOB_AVALON_WOUNDED_KING_ROTATING_BLADES: { es: 'Tormenta de espadas', en: 'Blade Storm' },
      MOB_AVALON_WOUNDED_KING_ROTATING_BLADES2: { es: 'Tormenta de espadas II', en: 'Blade Storm II' },
      MOB_AVALON_WOUNDED_KING_SPLITTING_STRIKE: { es: 'Sacudida terrestre', en: 'Earth Shatter' },
      MOB_AVALON_WOUNDED_KING_SPLITTING_STRIKE2: { es: 'Sacudida terrestre II', en: 'Earth Shatter II' },
      MOB_AVALON_WOUNDED_KING_SHIELD: { es: 'Poder avaloniano', en: 'Avalonian Power' },
    },
  },
  {
    id: 'archmage', mobId: 'T8_MOB_RD_AVALON_MAGE_ELITE_BOSS', icon: 'archmage.webp',
    role: { es: 'Archimago avaloniano', en: 'Avalonian Archmage' },
    spells: [
      ['MOB_AVALON_ARCHMAGE_SKYBEAM', 7], ['MOB_AVALON_ARCHMAGE_LASER_EFFECT_DAMAGE', 9],
      ['MOB_AVALON_ARCHMAGE_STORMMILL_1', 14], ['MOB_AVALON_ARCHMAGE_WINDMILL_CW', 16],
      ['MOB_AVALON_ARCHMAGE_ORBSTORM_CW', 22], ['MOB_AVALON_ARCHMAGE_LASER_EFFECT', 11],
    ],
    labels: {
      MOB_AVALON_ARCHMAGE_LASER_EFFECT_DAMAGE: { es: 'Resplandor avaloniano', en: 'Avalonian Glow' },
      MOB_AVALON_ARCHMAGE_LASER_EFFECT: { es: 'Láser arcano', en: 'Arcane Laser' },
      MOB_AVALON_ARCHMAGE_STORMMILL_1: { es: 'Tormenta de orbes', en: 'Orb Storm' },
      MOB_AVALON_ARCHMAGE_WINDMILL_CW: { es: 'Molino de viento', en: 'Windmill' },
      MOB_AVALON_ARCHMAGE_ORBSTORM_CW: { es: 'Marea de orbes', en: 'Orb Tide' },
      MOB_AVALON_ARCHMAGE_SKYBEAM: { es: 'Rayo del cielo', en: 'Skybeam' },
    },
  },
];
// ─────────────────────────── cambiaformas (transformaciones) ───────────────────────────
// Estadísticas y hechizos de cada forma extraídos de transformations.json del
// mismo commit. Los hechizos de forma se añaden como semillas para que entren
// en el cierre del intérprete.
const FORM_NAMES = {
  PANTHER: { es: 'Pantera', en: 'Panther' },
  ENT: { es: 'Ent', en: 'Ent' },
  BEAR: { es: 'Oso temible', en: 'Direbear' },
  WEREWOLF: { es: 'Hombre lobo', en: 'Werewolf' },
  IMP: { es: 'Diablillo', en: 'Imp' },
  ROCK_ELEMENTAL: { es: 'Elemental de roca', en: 'Rock Elemental' },
  AVALONIAN_EAGLE: { es: 'Águila avaloniana', en: 'Avalonian Eagle' },
  CRYSTAL_COBRA: { es: 'Cobra de cristal', en: 'Crystal Cobra' },
};
const transformations = {};
for (const tf of transformationsRoot) {
  const type = tf['@uniquename'];
  const spellEntries = asArray(tf.spells?.spell).filter((x) => x && spellIndex.has(x['@uniquename']));
  const passiveEntries = asArray(tf.passivespells?.passivespell).map((x) => x?.['@uniquename']).filter((n) => n && spellIndex.has(n));
  for (const e of spellEntries) seeds.add(e['@uniquename']);
  for (const n of passiveEntries) seeds.add(n);
  const slotKey = (slot) => slot === 'mainhand1' ? 'q' : slot === 'mainhand2' ? 'w' : 'e';
  const crafts = { q: [], w: [], e: [], passive: passiveEntries };
  for (const e of spellEntries) crafts[slotKey(e['@slot'])].push(e['@uniquename']);
  if (!crafts.q.length || !crafts.e.length) {
    issues.push({ level: 'error', id: 'form:' + type, reason: 'Transformación sin hechizos Q/E.' });
    continue;
  }
  const n = (k, fb = 0) => num(tf['@' + k], fb);
  transformations[type] = {
    type,
    name: FORM_NAMES[type] ?? { es: type, en: type },
    prefab: tf['@prefab'] ?? '',
    icon: tf['@avatarname'] ?? '',
    stats: {
      attackType: tf['@attacktype'] ?? 'melee', attackRange: n('attackrange', 3), abilityPower: n('abilitypowerscaled', 120),
      attackDamage: n('attackdamagescaled', 20), attackSpeed: n('attackspeed', 1), moveSpeed: n('movespeed', 5.5),
      maxHealth: n('hitpointsmaxscaled', 1200), healthRegen: n('hitpointsregenerationscaled', 10),
      maxEnergy: n('energymaxscaled', 120), energyRegen: n('energyregenerationscaled', 3),
      armor: n('physicalarmorscaled', 0), magicResistance: n('magicresistancescaled', 0), ccResistance: n('crowdcontrolresistancescaled', 0),
      physicalSpellBonus: n('physicalspelldamagebonus', 0), magicSpellBonus: n('magicspelldamagebonus', 0),
      physicalAttackBonus: n('physicalattackdamagebonusscaled', 0), magicAttackBonus: n('magicattackdamagebonusscaled', 0),
      healBonus: n('healbonus', 0), ccDurationBonus: n('bonusccdurationvsplayers', 0), threatBonus: n('threatbonus', 0),
      collisionRadius: n('attackcollisionradius', 0.75),
    },
    crafts: { q: unique(crafts.q), w: unique(crafts.w), e: unique(crafts.e), passive: unique(crafts.passive) },
    allSpells: [...new Set([...spellEntries.map((e) => e['@uniquename']), ...passiveEntries])],
  };
}

const BOSS_KEYS = ['q', 'w', 'e', 'armor', 'head', 'shoes', 'potion'];
for (const def of BOSS_DEFS) {
  for (const [sid] of def.spells) {
    if (!spellIndex.has(sid)) issues.push({ level: 'warning', id: def.id, reason: 'Hechizo de jefe ausente en spells.json: ' + sid });
    else seeds.add(sid);
  }
}

// Reglas: hechizos de healing sickness
for (const kind of ['activespell', 'passivespell']) {
  for (const s of asArray(spellsRoot[kind])) {
    if (s?.['@uniquename']?.startsWith('HEALINGSICKNESS_')) seeds.add(s['@uniquename']);
  }
}

// ─────────────────────────── cierre de hechizos ───────────────────────────
const NON_SPELL_KEYS = new Set([
  'statblock', 'castanimation', 'uisprite', 'itempowerprogressiontype', 'shopsubcategory1',
  'shopcategory', 'attacktype', 'slottype', 'stat', 'statname', 'descriptionlocatag',
]);
function scanReferencedSpells(node, out, key = null) {
  if (Array.isArray(node)) {
    for (const v of node) scanReferencedSpells(v, out, key);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) scanReferencedSpells(v, out, k);
  } else if (typeof node === 'string' && !NON_SPELL_KEYS.has(key) && spellIndex.has(node)) {
    out.add(node);
  }
}

const reachable = new Set();
const queue = [...seeds];
while (queue.length) {
  const name = queue.pop();
  if (reachable.has(name)) continue;
  if (!spellIndex.has(name)) {
    issues.push({ level: 'error', id: name, reason: 'Hechizo referenciado pero ausente en spells.json.' });
    continue;
  }
  reachable.add(name);
  const raw = spellIndex.get(name).raw;
  const refs = new Set();
  scanReferencedSpells(raw, refs);
  for (const r of refs) if (!reachable.has(r)) queue.push(r);
}

// ─────────────────────────── evaluación de soporte ───────────────────────────
// Heurística basada en claves realmente ejecutadas por el intérprete (src/engine/spells.ts).
const ADAPTED_KEYS = new Set([
  'channelingspell',
  'storetargets', 'castspellaftermoving', 'castspellafterdistancemoved', 'chainspell',
  'applyrandomspell', 'aura', 'interruptcast', 'removeeffectoneventactive',
  'setcrowdcontroldiminishingreturns', 'cannotreceivehealing', 'healonhitpassive', 'invisibility',
]);
const LIMITED_KEYS = new Set([
  'spawnmob', 'revivefrombleedout',
  'teleporttohome', 'useobject', 'coupdegrace', 'restorefocus', 'movefreely',
  'turn', 'useamplifiedzergdebuff', 'playertracking',
]);
const MECHANIC_KEYS = new Set([
  'applyspell', 'directattributechange', 'attributechangeovertime', 'buffovertime', 'buff', 'damageshield',
  'applyeffectoneventpassive', 'applyeffectoneventactive', 'channelingspell', 'pulsingspell',
  'spelleffectarea', 'stun', 'root', 'silence', 'forcedmovement', 'knockback', 'pull', 'cannotattack',
  'dash', 'teleport', 'invincibility', 'cceffectimmunity', 'spellimmunity', 'reflectdamageactive',
  'healonhit', 'healonhitpassive', 'resetcooldowns', 'removeactivespell', 'removeactiveeffects',
  'interruptcast', 'multispell', 'link', 'resurrect', 'drag', 'levitate', 'transformation', 'endtransformation',
  'nothittablebyothers', 'notselectable', 'healonhitpassive',
]);

function collectKeys(node, out, key = null, skip = false) {
  if (Array.isArray(node)) {
    for (const v of node) collectKeys(v, out, key, skip);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (!skip && (MECHANIC_KEYS.has(k) || ADAPTED_KEYS.has(k) || LIMITED_KEYS.has(k))) out.add(k);
      // Las condiciones no cuentan como mecánica principal.
      const childSkip = skip || k === 'not' || k === 'or' || k === 'and' || k.startsWith('If');
      collectKeys(v, out, k, childSkip);
    }
  }
}

function assessSpell(name) {
  const raw = spellIndex.get(name).raw;
  const cleaned = stripSpell(raw);
  const keys = new Set();
  collectKeys(cleaned, keys);
  const hard = [...keys].filter((k) => LIMITED_KEYS.has(k));
  const soft = [...keys].filter((k) => ADAPTED_KEYS.has(k));
  const mechanics = [...keys].filter((k) => MECHANIC_KEYS.has(k));
  let level = 'full';
  if (hard.length) level = 'limited';
  else if (soft.length) level = 'adapted';
  if (!mechanics.length && level === 'full') level = 'unsupported';
  if (raw['@category'] === 'instant' || raw['@category'] === 'damage' || raw['@category'] === 'buff') {
    // sin cambios: solo heurística
  }
  return { level, issues: [...hard, ...soft].filter((v, i, a) => a.indexOf(v) === i) };
}

const spells = {};
const supportCounts = { full: 0, adapted: 0, limited: 0, unsupported: 0 };
const itemSupport = {};
function spellSupport(name) {
  if (!spellIndex.has(name)) return { level: 'unsupported', issues: ['no existe'] };
  const s = assessSpell(name);
  const cat = spellIndex.get(name).raw['@category'];
  if (cat === 'channeling' || cat === 'toggle') { /* category inofensiva */ }
  return s;
}
for (const name of reachable) {
  const raw = spellIndex.get(name).raw;
  const cleaned = stripSpell(raw);
  const support = assessSpell(name);
  supportCounts[support.level] = (supportCounts[support.level] ?? 0) + 1;
  const nameEn = locText(`@SPELLS_${name}`, 'EN') || locText(raw['@namelocatag'] ?? '', 'EN') || locText(raw['@spelleffectlocatag'] ?? '', 'EN');
  const nameEs = locText(`@SPELLS_${name}`, 'ES') || locText(raw['@namelocatag'] ?? '', 'ES') || locText(raw['@spelleffectlocatag'] ?? '', 'ES');
  const descTag = raw['@descriptionlocatag'] || `@SPELLS_${name}_DESC`;
  spells[name] = {
    ...cleaned,
    uniquename: name,
    support: support.level,
    supportIssues: support.issues,
    name: { en: nameEn || humanizeSpell(name), es: nameEs || nameEn || humanizeSpell(name) },
    desc: { en: locText(descTag, 'EN'), es: locText(descTag, 'ES') || locText(descTag, 'EN') },
  };
  delete spells[name].namelocatag;
  delete spells[name].spelleffectlocatag;
  delete spells[name].descriptionlocatag;
}
function humanizeSpell(id) {
  return id.toLowerCase().split('_').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
}

function spellListSupport(list) {
  const levels = list.map((id) => spells[id]?.support ?? 'unsupported');
  if (levels.includes('unsupported')) return 'unsupported';
  if (levels.includes('limited')) return 'limited';
  if (levels.includes('adapted')) return 'adapted';
  return 'full';
}
function weaponSupport(w) {
  const c = w.crafts;
  return {
    q: c.q.map((id) => ({ id, support: spells[id]?.support ?? 'unsupported' })),
    w: c.w.map((id) => ({ id, support: spells[id]?.support ?? 'unsupported' })),
    e: c.e.map((id) => ({ id, support: spells[id]?.support ?? 'unsupported' })),
    passive: c.passive.map((id) => ({ id, support: spells[id]?.support ?? 'unsupported' })),
    level: spellListSupport([...c.q, ...c.w, ...c.e, ...c.passive]),
  };
}
const weaponSupportMap = {};
for (const [id, w] of Object.entries(items.weapons)) {
  w.support = weaponSupport(w);
  weaponSupportMap[id] = w.support;
  // No dejar armas cuyo único E sea totalmente no soportado.
  if (w.support.e.every((x) => x.support === 'unsupported')) {
    issues.push({ level: 'excluded', id, reason: 'Todas sus habilidades E son no soportadas.' });
  }
}
for (const id of Object.keys(items.weapons)) {
  if (weaponSupportMap[id].e.every((x) => x.support === 'unsupported')) delete items.weapons[id];
}

// ─────────────────────────── construcción de jefes ───────────────────────────
const bosses = {};
for (const def of BOSS_DEFS) {
  const mob = mobIndex.get(def.mobId);
  if (!mob) {
    issues.push({ level: 'error', id: def.id, reason: 'Mob de jefe ausente en mobs.json: ' + def.mobId });
    continue;
  }
  const nameTag = mob['@namelocatag'] ? (mob['@namelocatag'].startsWith('@') ? mob['@namelocatag'] : '@' + mob['@namelocatag']) : '';
  const fallbackEn = def.nameOverride?.en || humanizeSpell(def.id);
  const fallbackEs = def.nameOverride?.es || fallbackEn;
  const en = def.nameOverride?.en || locText(nameTag, 'EN') || fallbackEn;
  const es = def.nameOverride?.es || locText(nameTag, 'ES') || locText(nameTag, 'EN') || fallbackEs;
  const abilities = [];
  def.spells.forEach(([sid, cooldown], index) => {
    const sp = spells[sid];
    if (!sp || index >= BOSS_KEYS.length) return;
    const raw = spellIndex.get(sid).raw;
    const cd = num(cooldown, num(raw['@recastdelay'], 0) || 8);
    abilities.push({
      key: BOSS_KEYS[index], spellId: sid, cooldown: cd,
      name: sp.name, label: def.labels?.[sid] ?? sp.name, support: sp.support, supportIssues: sp.supportIssues,
    });
  });
  if (!abilities.length) issues.push({ level: 'error', id: def.id, reason: 'Jefe sin habilidades ejecutables.' });
  const hp = num(mob['@hitpointsmax'], 1);
  bosses[def.id] = {
    id: def.id, mobId: def.mobId, icon: def.icon,
    name: { en, es }, role: def.role,
    tier: num(mob['@tier'], 8), dangerState: mob['@dangerstate'] ?? 'elite',
    hp,
    abilityPower: num(mob['@abilitypower'], 100),
    attackDamage: num(mob['@attackdamage'], 0),
    attackSpeed: num(mob['@attackspeed'], 0.5),
    attackRange: num(mob['@attackrange'], 3),
    attackType: mob['@attacktype'] ?? 'melee',
    armor: num(mob['@physicalarmor'], 0),
    magicResistance: num(mob['@magicresistance'], 0),
    ccResistance: num(mob['@crowdcontrolresistance'], 0),
    moveSpeed: num(mob['@movespeed'], 0),
    collisionRadius: num(mob['@collisionradius'], 0.75),
    healthRegen: num(mob['@hitpointsregeneration'], 0),
    energyMax: num(mob['@energymax'], 1000),
    abilities,
  };
}

// ─────────────────────────── reglas desde gamedata ───────────────────────────
const d = (obj, key, fallback = 0) => num(obj?.['@' + key], fallback);
const ccRaw = serverSettings.CrowdControlDiminishingReturns ?? {};
const ccTypes = ['stun', 'root', 'knockback', 'silence', 'slow', 'forcedmovement', 'transformationcc'];
const ccDiminishing = {
  maxReduction: d(ccRaw, 'diminishingreturnmax', 0.8),
  breaksOnDamageFactor: d(ccRaw, 'breaksondamagefactor', 0.7),
  types: Object.fromEntries(ccTypes.map((t) => [t, {
    addPerSecond: d(ccRaw, 'typefactor' + t, 0.3),
    decaySeconds: d(ccRaw, 'decreasetime' + t, 5),
  }])),
};
const focusRaw = game.PlayerFocusFire ?? {};
const focusFire = {
  lookbackSeconds: d(focusRaw, 'lookbackseconds', 10),
  effectDurationSeconds: d(focusRaw, 'effectdurationinsec', 5),
  attackers: asArray(focusRaw.attackers).map((a) => ({
    count: d(a, 'numbergreaterorequal', 2),
    melee: d(a, 'meleemodifier', 0),
    ranged: d(a, 'rangedmodifier', 0),
    mounted: d(a, 'mountedmodifier', 0),
  })),
};
const sicknessRaw = game.PlayerHealingSickness ?? {};
const healingSickness = {
  lookbackSeconds: d(sicknessRaw, 'lookbackseconds', 10),
  thresholds: asArray(sicknessRaw.attackers).map((a) => ({ count: d(a, 'numbergreaterorequal', 2), buff: a['@buff'] ?? null })),
  buffs: {},
};
for (const t of healingSickness.thresholds) {
  const sp = spells[t.buff];
  if (sp) {
    const b = asArray(sp.buffovertime)[0];
    if (b) healingSickness.buffs[t.buff] = { value: num(b.value, 0), time: num(b.time, 8) };
  }
  delete t.buff; // solo se conserva el valor ya extraído
}
const buffScaling = asArray(game.ActiveBuffScaling?.attribute).map((a) => ({
  name: String(a['@name'] ?? '').toLowerCase(),
  min: a['@min'] == null ? null : (a['@min'] === 'unrestricted' ? null : num(a['@min'], 0)),
  max: a['@max'] == null ? null : (a['@max'] === 'unrestricted' ? null : num(a['@max'], 0)),
  absMin: a['@absolutemin'] == null ? null : num(a['@absolutemin'], 0),
}));

// ─────────────────────────── salida ───────────────────────────
const dataset = {
  meta: {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    tier: TIER,
    enchantment: 0,
    quality: 'Normal',
    source: {
      repository: lock.sourceRepository,
      commit: lock.sourceCommit,
      commitDate: lock.sourceCommitDate,
      commitMessage: lock.sourceCommitMessage,
      files: lock.files,
    },
  },
  counts: {
    weapons: Object.keys(items.weapons).length,
    offhands: Object.keys(items.offhands).length,
    heads: Object.keys(items.heads).length,
    armors: Object.keys(items.armors).length,
    shoes: Object.keys(items.shoes).length,
    capes: Object.keys(items.capes).length,
    potions: Object.keys(items.potions).length,
    foods: Object.keys(items.foods).length,
    bosses: Object.keys(bosses).length,
    transformations: Object.keys(transformations).length,
    spells: Object.keys(spells).length,
  },
  support: { spells: supportCounts, issues },
  rules: {
    focusFire,
    ccDiminishing,
    healingSickness,
    buffScaling,
    aoeEscalation: {
      perExtraTarget: 0.08,
      maxExtraTargets: 7,
      source: 'allthingsalbion mechanics / client AoeEscalation (1..7 target thresholds)',
    },
    resistancePenetrationClothArmor: 0.15,
    baseMoveSpeed: 5.5,
    baseHealth: 1200,
    baseEnergy: 120,
    healthRegenPerSecond: 0.01,
    energyRegenPerSecond: 0.0125,
    maxLevel: 99,
  },
  items,
  bosses,
  transformations,
  spells,
};

await mkdir(OUT_DIR, { recursive: true });
const outPath = path.join(OUT_DIR, 'albion.json');
const json = JSON.stringify(dataset);
await writeFile(outPath, json);
const summary = {
  generatedAt: dataset.meta.generatedAt,
  sourceCommit: dataset.meta.source.commit,
  counts: dataset.counts,
  support: supportCounts,
  excluded: issues.filter((i) => i.level === 'excluded').length,
  errors: issues.filter((i) => i.level === 'error').length,
  bytes: Buffer.byteLength(json),
};
await writeFile(path.join(OUT_DIR, 'build-report.json'), JSON.stringify({ ...summary, issues }, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (summary.errors > 0) {
  console.error('Hay errores de compilación; revisa data/generated/build-report.json');
  process.exit(1);
}
