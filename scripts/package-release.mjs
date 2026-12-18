#!/usr/bin/env node
/**
 * Empaqueta Albion ZvZ RTS en un paquete portable y sin dependencias externas:
 * incluye la interfaz compilada (`dist/`), el servidor (`server/index.mjs`),
 * el dataset T7, la documentación y un runtime oficial de Node.js para el
 * sistema/arquitectura destino. El usuario final solo descomprime y ejecuta el
 * lanzador (Iniciar.cmd / Iniciar.command / iniciar.sh).
 *
 * Uso:
 *   node scripts/package-release.mjs                # target del sistema anfitrión
 *   node scripts/package-release.mjs --target linux-x64
 *   node scripts/package-release.mjs --all          # targets publicados (linux-x64, windows-x64, macos-arm64/x64)
 *
 * Variables opcionales:
 *   NODE_RUNTIME_VERSION  versión del runtime Node.js a incrustar (por defecto 22.14.0)
 *   RELEASE_VERSION       versión mostrada en el nombre de los artefactos (por defecto package.json)
 *
 * Los artefactos se escriben en `release/` (ignorado por git).
 */
import {
  chmodSync, copyFileSync, cpSync, createWriteStream, existsSync, mkdirSync,
  readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = process.env.RELEASE_VERSION || pkg.version;
const NODE_RUNTIME_VERSION = process.env.NODE_RUNTIME_VERSION || '22.14.0';
const CACHE_DIR = path.join(os.tmpdir(), 'albion-zvz-rts-node-runtime-cache');

/** Targets publicados. `os` es el nombre usado en el artefacto; `nodePlatform` el de nodejs.org. */
const TARGETS = {
  'windows-x64': { os: 'windows', arch: 'x64', nodePlatform: 'win', nodeExt: 'zip', archiveExt: 'zip' },
  'windows-arm64': { os: 'windows', arch: 'arm64', nodePlatform: 'win', nodeExt: 'zip', archiveExt: 'zip' },
  'linux-x64': { os: 'linux', arch: 'x64', nodePlatform: 'linux', nodeExt: 'tar.xz', archiveExt: 'tar.gz' },
  'linux-arm64': { os: 'linux', arch: 'arm64', nodePlatform: 'linux', nodeExt: 'tar.xz', archiveExt: 'tar.gz' },
  'macos-x64': { os: 'macos', arch: 'x64', nodePlatform: 'darwin', nodeExt: 'tar.gz', archiveExt: 'zip' },
  'macos-arm64': { os: 'macos', arch: 'arm64', nodePlatform: 'darwin', nodeExt: 'tar.gz', archiveExt: 'zip' },
};
/** Targets que se empaquetan con --all y con los que se publica la release de la matriz de CI. */
const PUBLISHED_TARGETS = ['linux-x64', 'windows-x64', 'macos-arm64', 'macos-x64'];

function parseArgs(argv) {
  const args = { targets: [], keepStage: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') args.targets.push(...PUBLISHED_TARGETS);
    else if (a === '--target') {
      const t = argv[++i];
      if (!t || !TARGETS[t]) throw new Error(`Target desconocido: ${t ?? '(vacío)'}. Válidos: ${Object.keys(TARGETS).join(', ')}`);
      args.targets.push(t);
    } else if (a.startsWith('--target=')) {
      const t = a.slice('--target='.length);
      if (!TARGETS[t]) throw new Error(`Target desconocido: ${t}. Válidos: ${Object.keys(TARGETS).join(', ')}`);
      args.targets.push(t);
    } else if (a === '--keep-stage') args.keepStage = true;
    else if (a === '--help' || a === '-h') {
      console.log('Uso: node scripts/package-release.mjs [--target <windows-x64|linux-x64|macos-x64|macos-arm64|...>] [--all] [--keep-stage]');
      process.exit(0);
    } else {
      throw new Error(`Argumento no reconocido: ${a}`);
    }
  }
  if (!args.targets.length) {
    const plat = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : process.platform;
    const host = `${plat}-${process.arch}`;
    if (!TARGETS[host]) throw new Error(`No hay target por defecto para ${host}. Usa --target (${Object.keys(TARGETS).join(', ')}).`);
    args.targets.push(host);
  }
  return args;
}

function extractArchive(archive, dest) {
  const isZip = archive.endsWith('.zip');
  let r;
  if (isZip && process.platform !== 'win32') {
    r = spawnSync('unzip', ['-q', '-o', archive, '-d', dest], { encoding: 'utf8' });
  } else {
    // tar.exe (bsdtar) de Windows 10/11 y runners de CI extrae zip, tar.gz y tar.xz.
    r = spawnSync('tar', ['-xf', archive, '-C', dest], { encoding: 'utf8' });
  }
  if (r.status !== 0 && isZip && process.platform === 'win32') {
    // Respaldo con PowerShell si tar no estuviera disponible.
    const q = (s) => s.replace(/'/g, "''");
    r = spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Path '${q(archive)}' -DestinationPath '${q(dest)}' -Force`], { encoding: 'utf8' });
  }
  if (r.status !== 0) {
    throw new Error(`No se pudo extraer ${archive}: ${r.error?.message ?? r.stderr ?? 'error desconocido'}`);
  }
}

async function ensureNodeRuntime(target) {
  const fileName = `node-v${NODE_RUNTIME_VERSION}-${target.nodePlatform}-${target.arch}.${target.nodeExt}`;
  const archivePath = path.join(CACHE_DIR, fileName);
  mkdirSync(CACHE_DIR, { recursive: true });
  if (!existsSync(archivePath) || statSync(archivePath).size < 1024) {
    const url = `https://nodejs.org/dist/v${NODE_RUNTIME_VERSION}/${fileName}`;
    console.log(`Descargando runtime Node.js v${NODE_RUNTIME_VERSION} (${target.nodePlatform}-${target.arch})...`);
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`No se pudo descargar ${url}: HTTP ${res.status}`);
    const tmp = archivePath + '.part';
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    renameSync(tmp, archivePath);
  }
  const extractDir = path.join(CACHE_DIR, `extract-${target.nodePlatform}-${target.arch}-${NODE_RUNTIME_VERSION}`);
  const marker = path.join(extractDir, '.ok');
  if (!existsSync(marker)) {
    rmSync(extractDir, { recursive: true, force: true });
    mkdirSync(extractDir, { recursive: true });
    extractArchive(archivePath, extractDir);
    writeFileSync(marker, 'ok');
  }
  const rootName = readdirSync(extractDir).find((n) => n.startsWith('node-v'));
  if (!rootName) throw new Error(`Runtime extraído incompleto en ${extractDir}`);
  const rootDir = path.join(extractDir, rootName);
  const nodeBin = path.join(rootDir, target.nodePlatform === 'win' ? 'node.exe' : 'bin/node');
  if (!existsSync(nodeBin)) throw new Error(`No se encontró el binario de Node en ${nodeBin}`);
  const license = path.join(rootDir, 'LICENSE');
  return { nodeBin, license: existsSync(license) ? license : null };
}

function gitCommit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 12);
  const r = spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function leeme(target, folder) {
  const isWin = target.os === 'windows';
  const isMac = target.os === 'macos';
  const launch = isWin
    ? 'Doble clic en "Iniciar.cmd"'
    : isMac
      ? 'Doble clic en "Iniciar.command" (si macOS lo bloquea: clic derecho > Abrir; o ejecuta ./Iniciar.command en Terminal)'
      : 'Ejecuta ./iniciar.sh en una terminal (dale permiso con chmod +x iniciar.sh si hace falta)';
  return [
    'ALBION ZVZ RTS v' + VERSION + ' — ' + target.os + '-' + target.arch,
    '='.repeat(60),
    '',
    'Simulador táctico RTS de batallas ZvZ de Albion Online (5v5 / 10v10 / 20v20),',
    'encuentros PvE contra 8 jefes reales y PvP online por salas privadas.',
    '',
    'Este paquete es portable y no necesita tener Node.js instalado: incluye',
    'el runtime oficial Node.js v' + NODE_RUNTIME_VERSION + ' para ' + target.os + '-' + target.arch + '.',
    '',
    'CÓMO INICIAR',
    '  ' + launch + '.',
    '  Se abrirá el navegador en http://127.0.0.1:8877 (si no se abre, entra manualmente).',
    '  El servidor incluye la interfaz web y el relay WebSocket para el PvP online.',
    '',
    'PUERTO',
    '  Por defecto: 8877. Si está ocupado, define la variable de entorno PORT:',
    '    Windows (cmd):  set PORT=9000 && Iniciar.cmd',
    '    macOS/Linux:    PORT=9000 ./Iniciar.command   (o ./iniciar.sh)',
    '',
    'CONTENIDO',
    '  dist/        interfaz web compilada',
    '  server/      servidor estático + relay WebSocket',
    '  data/        dataset T7 compilado (albion.json) y lock de datos',
    '  node/        runtime Node.js oficial + licencia',
    '  node_modules/ws  dependencia del relay',
    '  docs/        MANUAL.md, FIDELITY.md, BALANCE.md, DATA_PIPELINE.md, PVP_PROTOCOL.md, PUBLISHING.md',
    '  README.md, CHANGELOG.md, manifest.json',
    '',
    'NOTAS',
    '  - Las partidas, equipos y builds guardados se almacenan en el navegador (localStorage).',
    '  - Los iconos de objetos y hechizos se cargan desde render.albiononline.com; sin conexión',
    '    se muestran iconos de respaldo/iniciales y el resto del simulador funciona offline.',
    '  - Para el PvP online, ambos jugadores deben poder conectarse al mismo servidor (por',
    '    defecto dos pestañas en este equipo; en red local, abre la URL con la IP del anfitrión).',
    '',
    'AVISO LEGAL',
    '  Proyecto no afiliado a Sandbox Interactive GmbH. Albion Online es propiedad de',
    '  Sandbox Interactive GmbH. Datos del juego de ao-data/ao-bin-dumps. Uso educativo.',
    '',
  ].join('\n');
}

function writeLaunchers(stageDir, target) {
  if (target.os === 'windows') {
    const lines = [
      '@echo off',
      'setlocal',
      'cd /d "%~dp0"',
      'echo Iniciando Albion ZvZ RTS en http://127.0.0.1:8877 ...',
      '"%~dp0node\\node.exe" "%~dp0server\\index.mjs" --serve --open',
      'echo.',
      'echo Servidor detenido.',
      'pause',
      '',
    ];
    writeFileSync(path.join(stageDir, 'Iniciar.cmd'), lines.join('\r\n'), 'utf8');
  } else if (target.os === 'macos') {
    const lines = [
      '#!/bin/sh',
      'cd "$(dirname "$0")" || exit 1',
      'echo "Iniciando Albion ZvZ RTS en http://127.0.0.1:8877 ..."',
      'echo "Pulsa Ctrl+C o cierra esta ventana para detener el servidor."',
      './node/node server/index.mjs --serve --open',
      'printf "\\nServidor detenido. Pulsa Enter para cerrar..."',
      'read -r _',
      '',
    ];
    const file = path.join(stageDir, 'Iniciar.command');
    writeFileSync(file, lines.join('\n'), 'utf8');
    chmodSync(file, 0o755);
  } else {
    const lines = [
      '#!/bin/sh',
      'cd "$(dirname "$0")" || exit 1',
      'echo "Iniciando Albion ZvZ RTS en http://127.0.0.1:8877 ..."',
      'echo "Pulsa Ctrl+C para detener el servidor."',
      'exec ./node/node server/index.mjs --serve --open',
      '',
    ];
    const file = path.join(stageDir, 'iniciar.sh');
    writeFileSync(file, lines.join('\n'), 'utf8');
    chmodSync(file, 0o755);
  }
}

function createStage(targetId, target, runtime) {
  const releaseRoot = path.join(ROOT, 'release');
  const folder = `albion-zvz-rts-${VERSION}-${target.os}-${target.arch}`;
  const stageDir = path.join(releaseRoot, folder);
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });

  // Runtime Node.js portátil + licencia.
  mkdirSync(path.join(stageDir, 'node'), { recursive: true });
  const runtimeName = target.os === 'windows' ? 'node.exe' : 'node';
  const runtimeDest = path.join(stageDir, 'node', runtimeName);
  copyFileSync(runtime.nodeBin, runtimeDest);
  if (target.os !== 'windows') chmodSync(runtimeDest, 0o755);
  if (runtime.license) copyFileSync(runtime.license, path.join(stageDir, 'node', 'LICENSE'));

  // Servidor + única dependencia de ejecución (ws).
  mkdirSync(path.join(stageDir, 'server'), { recursive: true });
  copyFileSync(path.join(ROOT, 'server', 'index.mjs'), path.join(stageDir, 'server', 'index.mjs'));
  cpSync(path.join(ROOT, 'node_modules', 'ws'), path.join(stageDir, 'node_modules', 'ws'), { recursive: true });

  // Datos compilados (el dataset T7 y su lock; los crudos no se distribuyen).
  mkdirSync(path.join(stageDir, 'data', 'generated'), { recursive: true });
  copyFileSync(path.join(ROOT, 'data', 'generated', 'albion.json'), path.join(stageDir, 'data', 'generated', 'albion.json'));
  if (existsSync(path.join(ROOT, 'data', 'generated', 'build-report.json'))) {
    copyFileSync(path.join(ROOT, 'data', 'generated', 'build-report.json'), path.join(stageDir, 'data', 'generated', 'build-report.json'));
  }
  copyFileSync(path.join(ROOT, 'data', 'lock.json'), path.join(stageDir, 'data', 'lock.json'));

  // Interfaz web compilada.
  cpSync(path.join(ROOT, 'dist'), path.join(stageDir, 'dist'), { recursive: true });

  // Documentación.
  copyFileSync(path.join(ROOT, 'README.md'), path.join(stageDir, 'README.md'));
  if (existsSync(path.join(ROOT, 'CHANGELOG.md'))) copyFileSync(path.join(ROOT, 'CHANGELOG.md'), path.join(stageDir, 'CHANGELOG.md'));
  if (existsSync(path.join(ROOT, 'docs'))) cpSync(path.join(ROOT, 'docs'), path.join(stageDir, 'docs'), { recursive: true });

  // Metadatos, licencia del runtime y lanzadores.
  writeFileSync(path.join(stageDir, 'manifest.json'), JSON.stringify({
    name: pkg.name,
    version: VERSION,
    target: `${target.os}-${target.arch}`,
    nodeRuntime: `v${NODE_RUNTIME_VERSION}`,
    commit: gitCommit(),
    builtAt: new Date().toISOString(),
  }, null, 2) + '\n', 'utf8');
  writeFileSync(path.join(stageDir, 'LEEME.txt'), leeme(target, folder), 'utf8');
  writeLaunchers(stageDir, target);
  return { folder, stageDir, releaseRoot };
}

function archiveStage({ folder, stageDir, releaseRoot }, target) {
  const archivePath = path.join(releaseRoot, `${folder}.${target.archiveExt}`);
  rmSync(archivePath, { force: true });
  let r;
  if (target.archiveExt === 'tar.gz') {
    r = spawnSync('tar', ['-czf', archivePath, '-C', releaseRoot, folder], { encoding: 'utf8' });
  } else if (process.platform === 'darwin') {
    r = spawnSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', stageDir, archivePath], { encoding: 'utf8' });
  } else if (process.platform === 'win32') {
    // tar.exe (bsdtar) de Windows 10/11 crea zip al usar -a con extensión .zip.
    r = spawnSync('tar', ['-a', '-c', '-f', archivePath, '-C', releaseRoot, folder], { encoding: 'utf8' });
    if (r.status !== 0 || !existsSync(archivePath)) {
      const q = (s) => s.replace(/'/g, "''");
      r = spawnSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${q(stageDir)}\\*' -DestinationPath '${q(archivePath)}' -Force`], { encoding: 'utf8' });
    }
  } else {
    r = spawnSync('zip', ['-r', '-q', archivePath, folder], { cwd: releaseRoot, encoding: 'utf8' });
  }
  if (r.status !== 0 || !existsSync(archivePath)) {
    throw new Error(`No se pudo crear ${archivePath}: ${r.error?.message ?? r.stderr ?? 'error desconocido'}`);
  }
  return archivePath;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const required of ['dist/index.html', 'data/generated/albion.json', 'server/index.mjs', 'node_modules/ws/package.json']) {
    if (!existsSync(path.join(ROOT, required))) {
      throw new Error(`Falta ${required}. Ejecuta primero "npm ci" y "npm run build".`);
    }
  }
  mkdirSync(path.join(ROOT, 'release'), { recursive: true });
  console.log(`Empaquetando Albion ZvZ RTS v${VERSION} (Node runtime v${NODE_RUNTIME_VERSION}) → release/`);
  for (const targetId of [...new Set(args.targets)]) {
    const target = TARGETS[targetId];
    const runtime = await ensureNodeRuntime(target);
    const stage = createStage(targetId, target, runtime);
    const archivePath = archiveStage(stage, target);
    if (!args.keepStage) rmSync(stage.stageDir, { recursive: true, force: true });
    const mb = (statSync(archivePath).size / 1048576).toFixed(1);
    console.log(`  ✓ ${path.relative(ROOT, archivePath)} (${mb} MB)`);
  }
  console.log('Listo. Sube los archivos de release/ a GitHub Releases o distribúyelos manualmente.');
}

main().catch((err) => {
  console.error('Error:', err?.message ?? err);
  process.exit(1);
});
