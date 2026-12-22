#!/usr/bin/env node
/**
 * Auditoría de balance contra jefes PvE.
 *
 * Ejecuta encuentros reproducibles (semillas deterministas) de cada jefe en
 * 1vBoss, 5vBoss, 10vBoss y 20vBoss, con el equipo recomendado y el autopiloto
 * táctico por defecto, y clasifica cada enfrentamiento según la tasa de
 * victorias del jugador (eliminando al jefe), los timeouts y la vida restante
 * del jefe.
 *
 * Uso: node scripts/boss-balance.mjs [opciones]   (o npm run sim:boss)
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';

const HELP = `
Auditoría de balance contra jefes — Albion ZvZ RTS

Uso: node scripts/boss-balance.mjs [opciones]

Opciones:
  --battles N         Batallas por jefe y tamaño (semillas deterministas). Defecto: 5
  --duration S        Duración máxima de cada encuentro en segundos. Defecto: 240
  --bossSizes LISTA   Tamaños de equipo jugador (1,5,10,20). Defecto: 1,5,10,20
  --bosses LISTA|all  IDs de jefes: azaryon, construct, captain, war-chief, morgana-knight, basilisk, bedivere, archmage. Defecto: all
  --map ID            Mapa del encuentro. Defecto: highland-crossing
  --controller MODO   Controlador del jugador: autopilot (por defecto, igual que la UI) o ai (IA clásica)
  --minWin N          % mínimo de victorias del jugador para considerar equilibrado. Defecto: 30
  --maxWin N          % máximo de victorias del jugador para considerar equilibrado. Defecto: 70
  --maxTimeout N      % máximo de timeouts para considerar equilibrado. Defecto: 30
  --seed N            Semilla base determinista. Defecto: 20261217
  --json RUTA         Guarda el informe completo en JSON
  --jsonOnly          No imprime la tabla, solo el JSON
  --quick             Atajo: --battles 1 --duration 120 --bossSizes 5,20
  --strict            Código de salida 1 también si algún encuentro queda fuera de la banda objetivo
  --help              Muestra esta ayuda

Salida: 0 = auditoría ejecutada (sin errores); 1 = errores de simulación o avisos
de equilibrio con --strict; 2 = argumentos inválidos.
La salida es determinista para los mismos argumentos y semilla.
`;

const MAP_IDS = ['highland-crossing', 'sunken-ruins', 'bronze-gate', 'crystal-gorge', 'ashen-causeway'];
const CONTROLLERS = ['autopilot', 'ai'];

function parseArgs(argv) {
  const args = { _: [] };
  const valueFlags = new Set(['battles', 'duration', 'bossSizes', 'bosses', 'map', 'controller', 'minWin', 'maxWin', 'maxTimeout', 'seed', 'json']);
  const boolFlags = new Set(['quick', 'strict', 'jsonOnly', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) { args._.push(token); continue; }
    let key = token.slice(2);
    let inline = null;
    const eq = key.indexOf('=');
    if (eq >= 0) { inline = key.slice(eq + 1); key = key.slice(0, eq); }
    if (boolFlags.has(key)) { args[key] = true; continue; }
    if (!valueFlags.has(key)) throw new Error('Opción desconocida: --' + key);
    const val = inline ?? argv[++i];
    if (val === undefined) throw new Error('Falta el valor de --' + key);
    args[key] = val;
  }
  return args;
}

function intArg(v, name, min = 0, max = Infinity) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error('Valor inválido para --' + name + ': ' + v);
  return Math.floor(n);
}

function floatArg(v, name, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error('Valor inválido para --' + name + ': ' + v);
  return n;
}

function buildOptions(a) {
  if (a.quick) {
    return { battles: 1, maxDuration: 120, bossSizes: [5, 20], controller: 'autopilot' };
  }
  const options = {};
  if (a.battles !== undefined) options.battles = intArg(a.battles, 'battles', 1, 50);
  if (a.duration !== undefined) options.maxDuration = intArg(a.duration, 'duration', 10, 600);
  if (a.bossSizes !== undefined) {
    const sizes = a.bossSizes.split(',').map((s) => Number(s.trim()));
    if (!sizes.length || sizes.some((n) => ![1, 5, 10, 20].includes(n))) throw new Error('--bossSizes debe usar 1,5,10,20');
    options.bossSizes = [...new Set(sizes)].sort((x, y) => x - y);
  }
  if (a.bosses !== undefined) {
    const ids = a.bosses === 'all' ? undefined : a.bosses.split(',').map((s) => s.trim()).filter(Boolean);
    if (ids !== undefined && !ids.length) throw new Error('--bosses no puede estar vacío');
    options.bossIds = ids;
  }
  if (a.map !== undefined) {
    if (!MAP_IDS.includes(a.map)) throw new Error('--map debe ser uno de: ' + MAP_IDS.join(', '));
    options.mapId = a.map;
  }
  if (a.controller !== undefined) {
    if (!CONTROLLERS.includes(a.controller)) throw new Error('--controller debe ser autopilot o ai');
    options.controller = a.controller;
  }
  if (a.minWin !== undefined) options.minWinRate = floatArg(a.minWin, 'minWin', 0, 100);
  if (a.maxWin !== undefined) options.maxWinRate = floatArg(a.maxWin, 'maxWin', 0, 100);
  if (a.maxTimeout !== undefined) options.maxTimeoutRate = floatArg(a.maxTimeout, 'maxTimeout', 0, 100);
  if (options.minWinRate !== undefined && options.maxWinRate !== undefined && options.minWinRate > options.maxWinRate) {
    throw new Error('--minWin no puede ser mayor que --maxWin');
  }
  if (a.seed !== undefined) options.baseSeed = intArg(a.seed, 'seed', 0, 2 ** 31 - 1);
  return options;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error('✕ ' + e.message + '\n');
    console.error(HELP);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    console.log(HELP);
    return;
  }
  let options;
  try {
    options = buildOptions(args);
  } catch (e) {
    console.error('✕ ' + e.message + '\n');
    console.error(HELP);
    process.exitCode = 2;
    return;
  }
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  try {
    const mod = await server.ssrLoadModule('/src/engine/balance.ts');
    const { dataset } = await server.ssrLoadModule('/src/data/index.ts');
    if (Array.isArray(options.bossIds)) {
      const available = Object.keys(dataset.bosses);
      const unknown = options.bossIds.filter((id) => !available.includes(id));
      if (unknown.length) throw new Error('Jefes desconocidos: ' + unknown.join(', ') + ' (disponibles: ' + available.join(', ') + ')');
    }
    const report = mod.runBossBalanceAudit(options);
    if (args.jsonOnly) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(mod.formatBossBalanceReport(report));
      if (args.json) console.log('\nInforme JSON escrito en ' + path.resolve(args.json));
    }
    if (args.json) await writeFile(path.resolve(args.json), JSON.stringify(report, null, 2) + '\n', 'utf8');
    const bad = !report.ok || (args.strict && !report.balanced);
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    console.error('✕ ' + (e?.message || e));
    process.exitCode = 1;
  } finally {
    await server.close();
  }
}

await main();
