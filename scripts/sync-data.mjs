#!/usr/bin/env node
/**
 * Descarga los volcados de datos de ao-bin-dumps a data/raw y registra
 * el commit exacto en data/lock.json. No se modifica nada si el commit
 * remoto es el mismo (salvo --force).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const LOCK_PATH = path.join(ROOT, 'data', 'lock.json');
const REPO = 'ao-data/ao-bin-dumps';
const FILES = ['items.json', 'spells.json', 'localization.json', 'gamedata.json', 'mobs.json', 'transformations.json'];
const FORCE = process.argv.includes('--force');
const OFFLINE = process.argv.includes('--offline');

async function fetchWithRetry(url, { as = 'json', tries = 3, headers = {} } = {}) {
  let lastError;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'albion-zvz-rts-data-sync', ...headers } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
      return as === 'json' ? await res.json() : Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 750 * (i + 1)));
    }
  }
  throw lastError;
}

async function fileExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

async function main() {
  await mkdir(RAW_DIR, { recursive: true });
  let lock = null;
  if (await fileExists(LOCK_PATH)) lock = JSON.parse(await readFile(LOCK_PATH, 'utf8'));

  if (OFFLINE) {
    for (const f of FILES) {
      if (!(await fileExists(path.join(RAW_DIR, f)))) throw new Error(`--offline pero falta data/raw/${f}`);
    }
    console.log('Modo offline: se usarán los ficheros locales de data/raw.');
    return;
  }

  const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const commit = await fetchWithRetry(`https://api.github.com/repos/${REPO}/commits/master`, { headers });
  const sha = commit.sha;
  const committedAt = commit.commit?.committer?.date ?? commit.commit?.author?.date ?? null;
  const message = (commit.commit?.message ?? '').split('\n')[0];

  if (!FORCE && lock?.sourceCommit === sha && lock?.files && FILES.every((f) => lock.files[f])) {
    let allPresent = true;
    for (const [name, info] of Object.entries(lock.files)) {
      const p = path.join(RAW_DIR, name);
      if (!(await fileExists(p))) {
        allPresent = false;
        break;
      }
      const buf = await readFile(p);
      if (sha256(buf) !== info.sha256) {
        allPresent = false;
        break;
      }
    }
    if (allPresent) {
      console.log(`Datos ya actualizados en ${sha.slice(0, 10)} (${committedAt}). Usa --force para redescargar.`);
      return;
    }
  }

  console.log(`Sincronizando ${REPO} @ ${sha.slice(0, 10)} — ${message}`);
  const files = {};
  for (const name of FILES) {
    const url = `https://raw.githubusercontent.com/${REPO}/${sha}/${name}`;
    process.stdout.write(`  ↓ ${name} ... `);
    const buf = await fetchWithRetry(url, { as: 'buffer' });
    const dest = path.join(RAW_DIR, name);
    const tmp = `${dest}.tmp`;
    await writeFile(tmp, buf);
    await rename(tmp, dest);
    files[name] = { sha256: sha256(buf), bytes: buf.length };
    console.log(`${(buf.length / 1024 / 1024).toFixed(1)} MB`);
  }

  lock = {
    sourceRepository: `https://github.com/${REPO}`,
    sourceCommit: sha,
    sourceCommitDate: committedAt,
    sourceCommitMessage: message,
    syncedAt: new Date().toISOString(),
    files,
  };
  await writeFile(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n');
  console.log('data/lock.json actualizado.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
