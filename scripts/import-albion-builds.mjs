#!/usr/bin/env node
/**
 * Importa las builds comunitarias de «Albion Builds · Muspelmheim»
 * (https://xescugc.github.io/albion-builds/, repositorio xescugc/albion-builds)
 * y las adapta al dataset T7.0 del simulador.
 *
 * - El fichero fuente (data/builds.json del repo comunitario) se descarga y se
 *   fija por commit en data/albion-builds.lock.json + data/raw/albion-builds.json.
 * - El resultado adaptado y validado se escribe en
 *   data/generated/community-builds.json (versionado y consumido por la app).
 *
 * Uso:
 *   node scripts/import-albion-builds.mjs            # usa el lock actual (o crea uno nuevo si no existe)
 *   node scripts/import-albion-builds.mjs --refresh  # fija el último commit de main del repo comunitario
 *   node scripts/import-albion-builds.mjs --commit <sha>
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = {
  name: 'Albion Builds · Muspelmheim',
  page: 'https://xescugc.github.io/albion-builds/',
  repo: 'https://github.com/xescugc/albion-builds',
  api: 'https://api.github.com/repos/xescugc/albion-builds',
  rawBase: 'https://raw.githubusercontent.com/xescugc/albion-builds',
  dataPath: 'data/builds.json',
};
const LOCK_PATH = path.join(ROOT, 'data', 'albion-builds.lock.json');
const RAW_PATH = path.join(ROOT, 'data', 'raw', 'albion-builds.json');
const OUT_PATH = path.join(ROOT, 'data', 'generated', 'community-builds.json');
const DATASET_PATH = path.join(ROOT, 'data', 'generated', 'albion.json');

const CATEGORY_ES = { caller: 'Caller', tank: 'Tanque', support: 'Soporte', debuff: 'Debuff', dps: 'DPS', healer: 'Healer', mount: 'Montura', scout: 'Scout', looter: 'Looter' };
const CONTENT_ES = {
  zvz: 'ZvZ', ava: 'Ava', 'ava-roads': 'Caminos de Avalon', gank: 'Gank', hce: 'HCE (Expediciones)',
  'group-dungeon': 'Mazmorras grupales', tracking: 'Rastreos', 'world-boss': 'World Boss', drag: 'Drag', arena: 'Arenas',
};

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': 'albion-zvz-rts-importer', ...headers } });
  if (!res.ok) throw new Error(`HTTP ${res.status} al descargar ${url}`);
  return res.json();
}

async function ensureSource(refresh, commitArg) {
  let lock = existsSync(LOCK_PATH) ? JSON.parse(readFileSync(LOCK_PATH, 'utf8')) : null;
  let commit = commitArg || (lock && !refresh ? lock.commit : null);
  if (!commit) {
    console.log('Consultando el último commit de', SRC.repo, '...');
    const info = await fetchJson(`${SRC.api}/commits/main`);
    commit = info.sha;
  }
  const rawUrl = `${SRC.rawBase}/${commit}/${SRC.dataPath}`;
  let raw = null;
  if (existsSync(RAW_PATH) && lock && lock.commit === commit) {
    const cached = readFileSync(RAW_PATH);
    if (sha256(cached) === lock.rawSha256) raw = cached;
  }
  if (!raw) {
    console.log('Descargando', rawUrl, '...');
    const res = await fetch(rawUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status} al descargar ${rawUrl}`);
    raw = Buffer.from(await res.arrayBuffer());
    mkdirSync(path.dirname(RAW_PATH), { recursive: true });
    writeFileSync(RAW_PATH, raw);
  }
  const rawSha256 = sha256(raw);
  const data = JSON.parse(raw.toString('utf8'));
  const nextLock = {
    source: SRC.name,
    page: SRC.page,
    repository: SRC.repo,
    file: SRC.dataPath,
    commit,
    rawSha256,
    sourceUpdated: data.updated ?? null,
    importedAt: lock && lock.commit === commit ? lock.importedAt : new Date().toISOString(),
  };
  writeFileSync(LOCK_PATH, JSON.stringify(nextLock, null, 2) + '\n', 'utf8');
  return { data, lock: nextLock };
}

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/\s*\.[0-9]+\s*$/, '')
    .replace(/^t[0-9]+(\.[0-9]+)?\s+/, '')
    .replace(/grandmaster's\s+/g, '')
    .replace(/grandmaster\s+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const FOOD_FALLBACKS = {
  omelette: ['T7_MEAL_OMELETTE', 'T7_MEAL_OMELETTE_FISH', 'T7_MEAL_OMELETTE_AVALON'],
  pie: ['T7_MEAL_PIE', 'T7_MEAL_PIE_FISH'],
  roast: ['T7_MEAL_ROAST', 'T7_MEAL_ROAST_FISH'],
};
const POTION_FALLBACKS = {
  gigantify: 'T7_POTION_REVIVE',
  resistance: 'T7_POTION_STONESKIN',
  sticky: 'T7_POTION_SLOWFIELD',
  slow: 'T7_POTION_SLOWFIELD',
  cleans: 'T7_POTION_CLEANSE2',
  calm: 'T7_POTION_CLEANSE2',
  poison: 'T7_POTION_ACID',
  acid: 'T7_POTION_ACID',
  hellfire: 'T7_POTION_ACID',
  tornado: 'T7_POTION_ACID',
};

function buildItemIndex(ds) {
  const index = {};
  for (const cat of ['weapons', 'offhands', 'heads', 'armors', 'shoes', 'capes', 'foods', 'potions']) {
    const map = new Map();
    for (const [id, it] of Object.entries(ds.items[cat])) {
      for (const n of [it.names?.en, it.names?.es]) {
        const k = norm(n);
        if (k && !map.has(k)) map.set(k, id);
      }
    }
    index[cat] = map;
  }
  return index;
}

function mapItem(index, ds, slot, rawName, fallbackId) {
  if (!rawName) return { id: fallbackId ?? null, substituted: false };
  const cat = { weapon: 'weapons', offhand: 'offhands', head: 'heads', chest: 'armors', shoes: 'shoes', cape: 'capes', food: 'foods', potion: 'potions' }[slot];
  const lookup = index[cat] || new Map();
  const direct = lookup.get(norm(rawName));
  if (direct) return { id: direct, substituted: false };
  const low = String(rawName).toLowerCase();
  const baseFallback = fallbackId || Object.values(ds.items[cat] || {})[0]?.id;
  if (slot === 'food') {
    if (low.includes('omelette')) {
      if (low.includes('avalon')) return { id: 'T7_MEAL_OMELETTE_AVALON', substituted: true, fallback: baseFallback };
      if (low.includes('fish') || low.includes('crab') || low.includes('eel') || low.includes('leyfin') || low.includes('deadwater')) return { id: 'T7_MEAL_OMELETTE_FISH', substituted: true, fallback: baseFallback };
      return { id: 'T7_MEAL_OMELETTE', substituted: true, fallback: baseFallback };
    }
    if (low.includes('pie')) {
      if (low.includes('fish') || low.includes('deadeye') || low.includes('frostpeak')) return { id: 'T7_MEAL_PIE_FISH', substituted: true, fallback: baseFallback };
      return { id: 'T7_MEAL_PIE', substituted: true, fallback: baseFallback };
    }
    if (low.includes('fish') || low.includes('snapper')) return { id: 'T7_MEAL_ROAST_FISH', substituted: true, fallback: baseFallback };
    if (low.includes('stew') || low.includes('sandwich') || low.includes('roast') || low.includes('soup') || low.includes('beef') || low.includes('mutton') || low.includes('goose')) {
      return { id: 'T7_MEAL_ROAST', substituted: true, fallback: baseFallback };
    }
    return { id: baseFallback, substituted: true, fallback: baseFallback };
  }
  if (slot === 'potion') {
    for (const [needle, id] of Object.entries(POTION_FALLBACKS)) {
      if (low.includes(needle)) return { id, substituted: true, fallback: baseFallback };
    }
    return { id: 'T7_POTION_CLEANSE2', substituted: true, fallback: baseFallback };
  }
  return { id: baseFallback, substituted: true, fallback: baseFallback };
}

function pickAllowed(ds, allowed, candidate, fallback = null) {
  const spike = (id) => id && ds.spells[id] && ds.spells[id].support !== 'unsupported';
  if (candidate && allowed && allowed.includes(candidate) && spike(candidate)) return { id: candidate, substituted: false };
  if (fallback) return { id: fallback, substituted: candidate != null };
  const auto = (allowed || []).find((id) => spike(id)) ?? null;
  return { id: auto, substituted: candidate != null || auto !== null };
}

function firstSupported(ds, list) {
  if (!list || !list.length) return null;
  return list.find((id) => ds.spells[id] && ds.spells[id].support !== 'unsupported') ?? list[0];
}

function makeAbilities(ds, ids, extBuild, adaptations, labels) {
  const w = ds.items.weapons[ids.weapon];
  const head = ds.items.heads[ids.head];
  const armor = ds.items.armors[ids.armor];
  const shoes = ds.items.shoes[ids.shoes];
  const picks = { ...(extBuild.suggest || {}) };
  for (const slot of Object.keys(extBuild.abilities || {})) picks[slot] = { ...(picks[slot] || {}), ...extBuild.abilities[slot] };

  const choose = (slot, key, allowed, fallback, label) => {
    const cand = picks?.[slot]?.[key];
    const picked = pickAllowed(ds, allowed, cand, fallback);
    if (cand && picked.id !== cand) adaptations.push(`${label}: ${cand} → ${picked.id}`);
    return picked.id;
  };

  const wPicks = picks.weapon || {};
  const q = choose('weapon', 'q', w?.crafts?.q, firstSupported(ds, w?.crafts?.q), labels.weapon + ' Q');
  const wAb = choose('weapon', 'w', w?.crafts?.w, firstSupported(ds, w?.crafts?.w), labels.weapon + ' W');
  const eFallback = firstSupported(ds, w?.crafts?.e);
  const e = choose('weapon', 'e', w?.crafts?.e, eFallback, labels.weapon + ' E');
  const passive = choose('weapon', 'p', w?.crafts?.passive, firstSupported(ds, w?.crafts?.passive), labels.weapon + ' pasiva');

  const headActive = choose('head', 'a', head?.crafts?.active, firstSupported(ds, head?.crafts?.active), 'Cabeza activa');
  const headPassive = choose('head', 'p', head?.crafts?.passive, firstSupported(ds, head?.crafts?.passive), 'Cabeza pasiva');

  const groups = armor?.crafts?.passiveGroups || {};
  const armorFirst = groups['1']?.length ? groups['1'] : (armor?.crafts?.passive ?? []);
  const armorSecond = groups['2']?.length ? groups['2'] : [];
  const armorActive = choose('chest', 'a', armor?.crafts?.active, firstSupported(ds, armor?.crafts?.active), 'Pecho activo');
  const armorPassive1 = choose('chest', 'p', armorFirst, firstSupported(ds, armorFirst), 'Pecho pasiva 1');
  const armorPassive2 = armorSecond.length
    ? choose('chest', 'p2', armorSecond, firstSupported(ds, armorSecond), 'Pecho pasiva 2')
    : null;
  const shoesActive = choose('shoes', 'a', shoes?.crafts?.active, firstSupported(ds, shoes?.crafts?.active), 'Botas activa');
  const shoesPassive = choose('shoes', 'p', shoes?.crafts?.passive, firstSupported(ds, shoes?.crafts?.passive), 'Botas pasiva');
  void wPicks;
  return {
    q: q ?? '', w: wAb ?? null, e: e ?? '', passive: passive ?? '',
    headActive: headActive ?? '', headPassive: headPassive ?? '',
    armorActive: armorActive ?? '', armorPassive1: armorPassive1 ?? '', armorPassive2: armorPassive2 ?? null,
    shoesActive: shoesActive ?? '', shoesPassive: shoesPassive ?? '',
  };
}

function validateGeneratedBuild(ds, build) {
  const errors = [];
  const w = ds.items.weapons[build.weapon];
  if (!w) errors.push('weapon missing');
  if (!ds.items.heads[build.head]) errors.push('head missing');
  if (!ds.items.armors[build.armor]) errors.push('armor missing');
  if (!ds.items.shoes[build.shoes]) errors.push('shoes missing');
  if (!ds.items.capes[build.cape]) errors.push('cape missing');
  if (!ds.items.potions[build.potion]) errors.push('potion missing');
  if (!ds.items.foods[build.food]) errors.push('food missing');
  if (build.offhand && (!ds.items.offhands[build.offhand] || w?.twoHanded)) errors.push('offhand invalid');
  const a = build.abilities;
  const check = (field, id, allowed) => {
    if (id == null) return;
    if (!allowed || !allowed.includes(id)) errors.push(`${field}: ${id} no permitido`);
    if (id && (!ds.spells[id] || ds.spells[id].support === 'unsupported')) errors.push(`${field}: ${id} no soportado`);
  };
  check('q', a.q, w?.crafts?.q);
  check('w', a.w, w?.crafts?.w);
  check('e', a.e, w?.crafts?.e);
  check('passive', a.passive, w?.crafts?.passive);
  const head = ds.items.heads[build.head];
  const armor = ds.items.armors[build.armor];
  const shoes = ds.items.shoes[build.shoes];
  check('headActive', a.headActive, head?.crafts?.active);
  check('headPassive', a.headPassive, head?.crafts?.passive);
  check('armorActive', a.armorActive, armor?.crafts?.active);
  const groups = armor?.crafts?.passiveGroups || {};
  const first = groups['1']?.length ? groups['1'] : (armor?.crafts?.passive ?? []);
  const second = groups['2']?.length ? groups['2'] : [];
  check('armorPassive1', a.armorPassive1, first);
  if (second.length) check('armorPassive2', a.armorPassive2, second);
  else if (a.armorPassive2 != null) errors.push('armorPassive2 no permitido');
  check('shoesActive', a.shoesActive, shoes?.crafts?.active);
  check('shoesPassive', a.shoesPassive, shoes?.crafts?.passive);
  return errors;
}

async function main() {
  const args = process.argv.slice(2);
  const refresh = args.includes('--refresh');
  const commitIdx = args.indexOf('--commit');
  const commitArg = commitIdx >= 0 ? args[commitIdx + 1] : null;
  if (commitIdx >= 0 && !commitArg) throw new Error('Falta el SHA tras --commit');
  const ds = JSON.parse(readFileSync(DATASET_PATH, 'utf8'));
  const { data, lock } = await ensureSource(refresh, commitArg);
  const index = buildItemIndex(ds);

  const defaults = {
    head: 'T7_HEAD_LEATHER_SET3', armor: 'T7_ARMOR_LEATHER_SET3', shoes: 'T7_SHOES_LEATHER_SET3',
    cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON',
  };
  const outComps = [];
  let total = 0;
  let substitutes = 0;
  for (const comp of data.comps || []) {
    const compOut = {
      id: comp.id, name: comp.name, content: comp.content, contentLabel: CONTENT_ES[comp.content] || comp.content,
      style: comp.style || '', notes: comp.notes || '', builds: [],
    };
    (comp.builds || []).forEach((b, idx) => {
      total++;
      const adaptations = [];
      // Si la build externa es una montura (sin arma), se conserva usando la montura como arma si existe; si no, se marca para la UI.
      const rawWeapon = b.weapon || b.mount || '';
      const wInfo = mapItem(index, ds, 'weapon', rawWeapon, 'T7_2H_KNUCKLES_SET1');
      const weapon = ds.items.weapons[wInfo.id];
      if (wInfo.substituted) {
        substitutes++;
        adaptations.push(`Arma: ${rawWeapon} → ${weapon.names.es}`);
      }
      const offhand = mapItem(index, ds, 'offhand', b.offhand, null).id;
      const headInfo = mapItem(index, ds, 'head', b.head, defaults.head);
      const armorInfo = mapItem(index, ds, 'chest', b.chest, defaults.armor);
      const shoesInfo = mapItem(index, ds, 'shoes', b.shoes, defaults.shoes);
      const capeInfo = mapItem(index, ds, 'cape', b.cape, defaults.cape);
      const potionInfo = mapItem(index, ds, 'potion', b.potion, defaults.potion);
      const foodInfo = mapItem(index, ds, 'food', b.food, defaults.food);
      const ids = {
        weapon: wInfo.id,
        offhand: weapon?.twoHanded ? null : offhand,
        head: headInfo.id, armor: armorInfo.id, shoes: shoesInfo.id,
        cape: capeInfo.id, potion: potionInfo.id, food: foodInfo.id,
      };
      const slotOriginal = { weapon: b.weapon || null, offhand: b.offhand || null, head: b.head || null, armor: b.chest || null, shoes: b.shoes || null, cape: b.cape || null, food: b.food || null, potion: b.potion || null, mount: b.mount || null };
      if (b.mount) adaptations.push(`Montura omitida: ${b.mount} (el simulador no incluye monturas de batalla)`);
      if (b.offhand && !ids.offhand) adaptations.push(`Mano secundaria omitida: ${b.offhand}`);
      const itemSlots = [
        ['Cabeza', headInfo, ids.head, b.head], ['Pecho', armorInfo, ids.armor, b.chest], ['Botas', shoesInfo, ids.shoes, b.shoes],
        ['Capa', capeInfo, ids.cape, b.cape], ['Poción', potionInfo, ids.potion, b.potion], ['Comida', foodInfo, ids.food, b.food],
      ];
      for (const [label, info, resolvedId, raw] of itemSlots) {
        if (!info.substituted || !raw) continue;
        substitutes++;
        const item = ds.items.heads[resolvedId] || ds.items.armors[resolvedId] || ds.items.shoes[resolvedId] || ds.items.capes[resolvedId] || ds.items.potions[resolvedId] || ds.items.foods[resolvedId];
        adaptations.push(`${label}: ${raw} → ${item?.names?.es ?? resolvedId}`);
      }
      const abilities = makeAbilities(ds, ids, b, adaptations, { weapon: 'Arma' });
      const weaponEs = weapon?.names?.es ?? ids.weapon;
      const baseName = String(b.role || weaponEs).trim();
      const build = {
        name: (baseName + ' · ' + weaponEs).slice(0, 64),
        ...ids,
        abilities,
      };
      const errors = validateGeneratedBuild(ds, build);
      if (errors.length) {
        console.warn(`Aviso: build ${comp.id}#${idx} (${b.role}) con incidencias: ${errors.join('; ')}`);
      }
      compOut.builds.push({
        id: `${comp.id}-${idx}`,
        sourceIndex: idx,
        role: baseName,
        category: b.category || 'dps',
        categoryLabel: CATEGORY_ES[b.category] || b.category || 'DPS',
        tree: ownerTree(ds, weapon),
        notes: b.notes || '',
        source: { original: slotOriginal, spells: b.spells || null, swaps: b.swaps || [], party: b.party || null },
        adaptations,
        build,
        errors,
      });
    });
    compOut.buildCount = compOut.builds.length;
    outComps.push(compOut);
  }

  const output = {
    source: {
      name: lock.source,
      page: lock.page,
      repository: lock.repository,
      commit: lock.commit,
      file: lock.file,
      rawSha256: lock.rawSha256,
      sourceUpdated: lock.sourceUpdated,
      importedAt: lock.importedAt,
      note: 'Builds comunitarias de la guild Muspelmheim adaptadas al dataset T7.0 del simulador; los objetos de otros tiers se normalizan a T7 y las habilidades se validan contra cada objeto. Consulta la página original para el detalle completo.',
    },
    stats: {
      comps: outComps.length,
      builds: total,
      buildsWithoutErrors: outComps.reduce((s, c) => s + c.builds.filter((b) => b.errors.length === 0).length, 0),
      itemSubstitutions: substitutes,
    },
    comps: outComps,
  };
  writeFileSync(OUT_PATH, JSON.stringify(output, null, 1) + '\n', 'utf8');
  console.log(`Generado ${path.relative(ROOT, OUT_PATH)}: ${output.stats.comps} compos, ${output.stats.builds} builds (${output.stats.buildsWithoutErrors} válidas), ${substitutes} sustituciones de objeto.`);
  console.log(`Fuente fijada: ${lock.repository} @ ${lock.commit.slice(0, 12)} (${lock.sourceUpdated ?? 's/f'}).`);
}

function ownerTree(ds, weapon) {
  if (!weapon) return '';
  const b = weapon.branch || '';
  const map = {
    sword: 'Espada', axe: 'Hacha', hammer: 'Martillo', mace: 'Maza', dagger: 'Daga', spear: 'Lanza',
    bow: 'Arco', crossbow: 'Ballesta', firestaff: 'Fuego', froststaff: 'Escarcha', arcanestaff: 'Arcano',
    holystaff: 'Sagrado', naturestaff: 'Naturaleza', cursestaff: 'Maldito', quarterstaff: 'Bastón',
    knuckles: 'Guanteletes', shapeshifterstaff: 'Cambiaformas',
  };
  return map[b] || b;
}

main().catch((err) => {
  console.error('Error:', err?.message ?? err);
  process.exit(1);
});
