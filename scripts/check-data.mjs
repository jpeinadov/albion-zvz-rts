#!/usr/bin/env node
/**
 * Valida el dataset compilado contra data/lock.json y comprueba invariantes
 * estructurales (objetos T7, referencias de hechizos, cobertura de soporte).
 */
import { createHash } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(await readFile(path.join(ROOT, 'data', 'generated', 'albion.json'), 'utf8'));
const lock = JSON.parse(await readFile(path.join(ROOT, 'data', 'lock.json'), 'utf8'));
const errors = [];
const warnings = [];
const ok = (cond, msg) => { if (!cond) errors.push(msg); };

ok(data.meta.source.commit === lock.sourceCommit, 'El commit del dataset no coincide con data/lock.json');
ok(data.meta.tier === 7, 'El dataset debe ser de tier 7');
for (const f of Object.keys(lock.files)) {
  ok(data.meta.source.files?.[f]?.sha256 === lock.files[f].sha256, 'Hash de ' + f + ' no coincide con lock.json');
}
const dirs = ['weapons', 'offhands', 'heads', 'armors', 'shoes', 'capes', 'potions', 'foods'];
for (const dir of dirs) {
  const n = Object.keys(data.items[dir] ?? {}).length;
  ok(n > 0, 'Categoría vacía: ' + dir);
  if (dir === 'weapons') ok(n >= 100, 'Se esperaban al menos 100 armas T7 utilizables, hay ' + n);
  if (dir === 'potions') ok(n >= 4, 'Faltan pociones T7');
  if (dir === 'foods') ok(n >= 6, 'Faltan comidas T7');
}
const itemIds = new Set();
for (const dir of dirs) {
  for (const it of Object.values(data.items[dir])) {
    ok(typeof it.id === 'string' && it.id.startsWith('T7_'), 'ID de objeto no T7 en ' + dir + ': ' + it.id);
    ok(it.tier === 7, 'Objeto con tier distinto de 7: ' + it.id);
    if (itemIds.has(it.id)) errors.push('ID duplicado: ' + it.id);
    itemIds.add(it.id);
  }
}
const spellIds = Object.keys(data.spells);
ok(spellIds.length > 1000, 'Se esperaban más de 1000 hechizos alcanzables');
const missingRefs = [];
for (const [name, sp] of Object.entries(data.spells)) {
  const scan = (node) => {
    if (Array.isArray(node)) return node.forEach(scan);
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'spell' || k === 'endeffect' || k === 'effect' || k === 'removedspell') && typeof v === 'string' && v.length > 2) {
        const looksLikeSpell = /^[A-Z0-9_]+$/.test(v) && v.includes('_');
        if (looksLikeSpell && !data.spells[v] && k !== 'removedspell') missingRefs.push(name + ' -> ' + v);
      }
      if (v && typeof v === 'object') scan(v);
    }
  };
  scan(sp);
}
if (missingRefs.length) warnings.push('Referencias de hechizo no definidas en spells.json (el intérprete las omite): ' + missingRefs.slice(0, 8).join(', '));
for (const [id, w] of Object.entries(data.items.weapons)) {
  ok(w.crafts.q.length > 0, id + ' sin Q');
  ok(w.crafts.e.length > 0, id + ' sin E');
  ok(w.crafts.passive.length === 4, id + ' no tiene 4 pasivas de arma (' + w.crafts.passive.length + ')');
  for (const idsp of [...w.crafts.q, ...w.crafts.w, ...w.crafts.e, ...w.crafts.passive]) ok(!!data.spells[idsp], id + ' referencia hechizo inexistente ' + idsp);
  if (w.twoHanded) { /* offhand rule checked in unit tests */ }
}
for (const [id, it] of Object.entries(data.items.armors)) {
  ok((it.crafts?.active ?? []).length > 0, id + ' sin habilidad activa de pecho');
  ok((it.crafts?.passive ?? []).length > 0, id + ' sin pasivas de pecho');
}
for (const [id, it] of Object.entries(data.items.capes)) {
  ok(!it.id.includes('BACKPACK'), 'Backpack de recolección incluido en capas: ' + id);
}
const support = data.support.spells;
ok((support.full ?? 0) > 500, 'Cobertura fiel sospechosamente baja: ' + (support.full ?? 0));
// Jefes PvE curados (mobs.json + spells.json + iconos locales).
const bossList = Object.values(data.bosses ?? {});
ok(bossList.length >= 8, 'Faltan jefes PvE compilados (' + bossList.length + ')');
for (const b of bossList) {
  ok(b.tier === 8, 'Jefe no tier 8: ' + b.id);
  ok(b.hp > 100000, 'Jefe con HP sospechosamente baja: ' + b.id);
  ok(b.abilities.length >= 4, 'Jefe con menos de 4 habilidades: ' + b.id);
  ok(!!b.name?.es && b.name.es !== b.id, 'Jefe sin nombre localizado ES: ' + b.id);
  for (const ab of b.abilities) {
    ok(!!data.spells[ab.spellId], 'Habilidad de jefe inexistente: ' + b.id + ' -> ' + ab.spellId);
    ok(ab.cooldown > 0, 'Habilidad de jefe sin enfriamiento: ' + b.id + ' -> ' + ab.key);
  }
  try { await access(path.join(ROOT, 'public', 'bosses', b.icon)); } catch { errors.push('Icono de jefe ausente en public/bosses: ' + b.icon); }
}
ok(data.counts?.bosses === bossList.length, 'counts.bosses no coincide con los jefes compilados');
// Cambiaformas (transformations.json).
const forms = Object.values(data.transformations ?? {});
ok(forms.length >= 8, 'Faltan transformaciones de cambiaformas (' + forms.length + ')');
for (const f of forms) {
  ok(f.stats?.maxHealth > 500, 'Transformación sin salud: ' + f.type);
  ok(f.crafts.q.length > 0 && f.crafts.e.length > 0, 'Transformación sin Q/E: ' + f.type);
  for (const sid of [...f.crafts.q, ...f.crafts.w, ...f.crafts.e, ...f.crafts.passive]) ok(!!data.spells[sid], 'Transformación ' + f.type + ' referencia hechizo inexistente: ' + sid);
}
const shapeStaves = Object.values(data.items.weapons).filter((w) => w.transformation);
ok(shapeStaves.length === 8, 'Se esperaban 8 bastones de cambiaformas T7, hay ' + shapeStaves.length);
for (const w of shapeStaves) {
  ok(!!data.transformations?.[w.transformation], 'Arma ' + w.id + ' referencia transformación inexistente: ' + w.transformation);
  ok(w.support.level !== 'unsupported', 'Arma de cambiaformas sin soporte: ' + w.id);
}
ok(data.counts?.transformations === forms.length, 'counts.transformations no coincide con las transformaciones compiladas');
// Tiempos de habilidad: enfriamiento (@recastdelay), casteo (@castingtime) y canalización.
let channelNodes = 0;
let timedActives = 0;
for (const [id, sp] of Object.entries(data.spells)) {
  if (sp.castingtime !== undefined) {
    const ct = Number(sp.castingtime);
    if (!Number.isFinite(ct) || ct < 0) errors.push('Tiempo de casteo inválido en ' + id + ': ' + sp.castingtime);
  }
  if (sp.recastdelay !== undefined && sp.recastdelay !== null && sp.recastdelay !== '') {
    const rd = Number(sp.recastdelay);
    if (!Number.isFinite(rd) || rd < 0) errors.push('Enfriamiento inválido en ' + id + ': ' + sp.recastdelay);
    if (sp.target && !id.startsWith('PASSIVE_')) timedActives++;
  }
  const ch = Array.isArray(sp.channelingspell) ? sp.channelingspell[0] : sp.channelingspell;
  if (ch && typeof ch === 'object') {
    channelNodes++;
    const count = Number(ch.effectcount), interval = Number(ch.effectinterval), initial = Number(ch.initialeffectinterval ?? 0);
    if (!Number.isFinite(count) || count < 1) errors.push('Canalización sin pulsos válidos en ' + id + ': ' + ch.effectcount);
    if (!Number.isFinite(interval) || interval <= 0) errors.push('Canalización con intervalo inválido en ' + id + ': ' + ch.effectinterval);
    if (!Number.isFinite(initial) || initial < 0) errors.push('Canalización con retardo inicial inválido en ' + id + ': ' + ch.initialeffectinterval);
    if (Number.isFinite(count) && Number.isFinite(interval) && Number.isFinite(initial)) {
      const total = initial + interval * (count - 1);
      if (!(total >= 0)) errors.push('Duración de canalización inválida en ' + id + ': ' + total);
    }
  }
}
ok(timedActives > 300, 'Muy pocas habilidades activas con recastdelay numérico: ' + timedActives);
ok(channelNodes > 50, 'Muy pocos hechizos con canalización: ' + channelNodes);
const dataErrors = data.support.issues.filter((i) => i.level === 'error');
ok(dataErrors.length === 0, 'El compilador reportó ' + dataErrors.length + ' errores');
// Builds comunitarias de Albion Builds · Muspelmheim (importadas y adaptadas a T7).
let communityComps = 0;
let communityBuildsCount = 0;
try {
  const cLock = JSON.parse(await readFile(path.join(ROOT, 'data', 'albion-builds.lock.json'), 'utf8'));
  const community = JSON.parse(await readFile(path.join(ROOT, 'data', 'generated', 'community-builds.json'), 'utf8'));
  ok(community.source?.page === 'https://xescugc.github.io/albion-builds/', 'community-builds: falta el enlace a la página original');
  ok(community.source?.repository === 'https://github.com/xescugc/albion-builds', 'community-builds: falta el repositorio de origen');
  ok(community.source?.commit === cLock.commit, 'community-builds: el commit no coincide con data/albion-builds.lock.json');
  ok(community.source?.rawSha256 === cLock.rawSha256, 'community-builds: el hash de la fuente no coincide con el lock');
  communityComps = community.comps?.length ?? 0;
  ok(communityComps >= 15, 'community-builds: faltan composiciones (' + communityComps + ')');
  for (const comp of community.comps ?? []) {
    ok(comp.builds?.length > 0, 'community-builds: composición vacía ' + comp.id);
    for (const entry of comp.builds ?? []) {
      communityBuildsCount++;
      const b = entry.build;
      if (!b) { errors.push('community-builds: build ausente en ' + entry.id); continue; }
      for (const slot of ['weapon', 'offhand', 'head', 'armor', 'shoes', 'cape', 'potion', 'food']) {
        if (b[slot] && !itemIds.has(b[slot])) errors.push('community-builds: objeto inexistente en ' + entry.id + ' -> ' + b[slot]);
      }
      for (const [k, sid] of Object.entries(b.abilities ?? {})) {
        if (sid && (!data.spells[sid] || data.spells[sid].support === 'unsupported')) errors.push('community-builds: habilidad inválida en ' + entry.id + ' (' + k + '): ' + sid);
      }
      if (entry.errors?.length) errors.push('community-builds: ' + entry.id + ' tiene errores de importación');
    }
  }
  ok(community.stats?.builds === communityBuildsCount, 'community-builds: stats.builds no coincide con el total');
} catch (err) {
  errors.push('No se pudieron validar las builds comunitarias: ' + (err?.message ?? err));
}
const rawDir = path.join(ROOT, 'data', 'raw');
const rawCheck = [];
for (const f of Object.keys(lock.files)) {
  try {
    await stat(path.join(rawDir, f));
    const buf = await readFile(path.join(rawDir, f));
    const hash = createHash('sha256').update(buf).digest('hex');
    rawCheck.push({ file: f, match: hash === lock.files[f].sha256, bytes: buf.length });
    if (hash !== lock.files[f].sha256) warnings.push('data/raw/' + f + ' no coincide con lock.json (ejecuta npm run data:sync)');
  } catch {
    rawCheck.push({ file: f, present: false });
  }
}
const report = {
  ok: errors.length === 0,
  source: data.meta.source.commit.slice(0, 10),
  counts: data.counts,
  support,
  weaponsBySupport: Object.values(data.items.weapons).reduce((acc, w) => { acc[w.support.level] = (acc[w.support.level] ?? 0) + 1; return acc; }, {}),
  totalItemCount: itemIds.size,
  spellClosure: spellIds.length,
  communityBuilds: { comps: communityComps, builds: communityBuildsCount },
  timing: { activeSpellsWithCooldownField: timedActives, channelNodes },
  rawCheck,
  warnings,
  errors,
};
console.log(JSON.stringify(report, null, 2));
if (errors.length) process.exit(1);
