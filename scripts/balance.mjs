#!/usr/bin/env node
/**
 * Programa de pruebas automáticas de batallas y balance.
 *
 * Carga el motor TypeScript con Vite (SSR) y ejecuta una batería configurable
 * de batallas IA vs IA (plantillas ZvZ A/B en 5v5/10v10/20v20), encuentros
 * contra los jefes PvE en 1vBoss/5vBoss/10vBoss/20vBoss y, opcionalmente,
 * rondas por turnos (una acción por unidad y turno). Comprueba que todas las
 * batallas terminan, que las métricas son finitas y que no hay anomalías.
 *
 * Uso: node scripts/balance.mjs [opciones]   (o npm run sim -- [opciones])
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';

const HELP = `
Pruebas automáticas de batallas — Albion ZvZ RTS

Uso: node scripts/balance.mjs [opciones]

Opciones:
  --battles N         Batallas por enfrentamiento PvP (semillas, alternando lados). Defecto: 3
  --bossBattles N     Batallas por jefe y tamaño. Defecto: 1
  --pvpDuration S     Duración máxima de cada batalla PvP en segundos. Defecto: 150
  --bossDuration S    Duración máxima de cada encuentro contra jefe. Defecto: 120
  --modes LISTA       Modos PvP separados por comas (5v5,10v10,20v20). Defecto: los tres
  --maps LISTA|all    Mapas PvP (highland-crossing,sunken-ruins,bronze-gate,crystal-gorge,ashen-causeway). Defecto: highland-crossing
  --bossSizes LISTA   Tamaños de equipo contra jefes (1,5,10,20). Defecto: 20,10
  --bosses LISTA|all  IDs de jefes (azaryon, construct, captain, war-chief, morgana-knight, basilisk, bedivere, archmage). Defecto: all
  --turns             Incluye batallas por turnos (WEGO, una acción por unidad y turno)
  --turnBattles N     Batallas por enfrentamiento por turnos. Defecto: 1
  --turnDuration S    Duración máxima de cada batalla por turnos. Defecto: 120
  --pvpTelegraph MODO Zonas de aviso en PvP: both (ambos equipos), b (solo Rojo/IA) o none. Defecto: both
  --minDelay S        Tiempo mínimo de aviso de las zonas telegrafiadas. Defecto: 1.0
  --seed N            Semilla base determinista. Defecto: 20261217
  --json RUTA         Guarda el informe completo en JSON
  --jsonOnly          No imprime la tabla, solo el JSON (con --json o por stdout)
  --strict            Código de salida 1 si hay errores O avisos (por defecto solo errores)
  --quick             Atajo: --battles 2 --bossBattles 1 --pvpDuration 60 --bossDuration 60 --bossSizes 20,5 --turns --turnDuration 45
  --help              Muestra esta ayuda

La salida es determinista para los mismos argumentos y semilla. Código de salida:
0 = sin errores; 1 = errores de funcionamiento (o avisos con --strict); 2 = argumentos inválidos.
`;

function parseArgs(argv) {
  const args = { _: [] };
  const valueFlags = new Set(['battles', 'bossBattles', 'pvpDuration', 'bossDuration', 'modes', 'maps', 'bossSizes', 'bosses', 'turnBattles', 'turnDuration', 'pvpTelegraph', 'minDelay', 'seed', 'json']);
  const boolFlags = new Set(['turns', 'strict', 'quick', 'help', 'jsonOnly']);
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

const MAP_IDS = ['highland-crossing', 'sunken-ruins', 'bronze-gate', 'crystal-gorge', 'ashen-causeway'];
const MODES = ['5v5', '10v10', '20v20'];

function buildOptions(a) {
  if (a.quick) {
    return {
      battlesPerMatchup: 2, bossBattles: 1, pvpDuration: 60, bossDuration: 60,
      pvpModes: MODES, pvpMaps: ['highland-crossing'], bossSizes: [20, 5], bossIds: undefined,
      includeTurns: true, turnBattles: 1, turnDuration: 45, pvpTelegraph: 'both', minDelay: 1.0, baseSeed: 20261217,
    };
  }
  const options = {};
  if (a.battles !== undefined) options.battlesPerMatchup = intArg(a.battles, 'battles', 1, 50);
  if (a.bossBattles !== undefined) options.bossBattles = intArg(a.bossBattles, 'bossBattles', 1, 50);
  if (a.pvpDuration !== undefined) options.pvpDuration = intArg(a.pvpDuration, 'pvpDuration', 10, 600);
  if (a.bossDuration !== undefined) options.bossDuration = intArg(a.bossDuration, 'bossDuration', 10, 600);
  if (a.modes !== undefined) {
    const modes = a.modes.split(',').map((s) => s.trim()).filter(Boolean);
    if (!modes.length || modes.some((m) => !MODES.includes(m))) throw new Error('--modes debe usar 5v5,10v10,20v20');
    options.pvpModes = [...new Set(modes)];
  }
  if (a.maps !== undefined) {
    const maps = a.maps === 'all' ? MAP_IDS : a.maps.split(',').map((s) => s.trim()).filter(Boolean);
    if (!maps.length || maps.some((m) => !MAP_IDS.includes(m))) throw new Error('--maps debe usar ' + MAP_IDS.join(',') + ' o all');
    options.pvpMaps = [...new Set(maps)];
  }
  if (a.bossSizes !== undefined) {
    const sizes = a.bossSizes.split(',').map((s) => Number(s.trim()));
    if (!sizes.length || sizes.some((n) => ![1, 5, 10, 20].includes(n))) throw new Error('--bossSizes debe usar 1,5,10,20');
    options.bossSizes = [...new Set(sizes)].sort((x, y) => x - y);
  }
  if (a.bosses !== undefined) {
    const ids = a.bosses === 'all' ? undefined : a.bosses.split(',').map((s) => s.trim()).filter(Boolean);
    if (ids !== undefined && (!ids.length)) throw new Error('--bosses no puede estar vacío');
    options.bossIds = ids;
  }
  if (a.turns) options.includeTurns = true;
  if (a.turnBattles !== undefined) options.turnBattles = intArg(a.turnBattles, 'turnBattles', 1, 50);
  if (a.turnDuration !== undefined) options.turnDuration = intArg(a.turnDuration, 'turnDuration', 10, 600);
  if (a.pvpTelegraph !== undefined) {
    if (!['both', 'b', 'none'].includes(a.pvpTelegraph)) throw new Error('--pvpTelegraph debe ser both, b o none');
    options.pvpTelegraph = a.pvpTelegraph;
  }
  if (a.minDelay !== undefined) {
    const n = Number(a.minDelay);
    if (!Number.isFinite(n) || n < 0 || n > 5) throw new Error('--minDelay debe estar entre 0 y 5');
    options.minDelay = n;
  }
  if (a.seed !== undefined) options.baseSeed = intArg(a.seed, 'seed', 0, 2 ** 31 - 1);
  return options;
}

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error('✕ ' + e.message + '\n'); console.error(HELP); process.exitCode = 2; return; }
  if (args.help) { console.log(HELP); return; }
  let options;
  try { options = buildOptions(args); } catch (e) { console.error('✕ ' + e.message + '\n'); console.error(HELP); process.exitCode = 2; return; }
  // Si se pasan jefes desconocidos, el motor filtra; avisamos si la lista queda vacía.
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  try {
    const mod = await server.ssrLoadModule('/src/engine/balance.ts');
    if (Array.isArray(options.bossIds)) {
      const unknown = options.bossIds.filter((id) => !mod.DEFAULT_BALANCE_OPTIONS.bossIds.includes(id));
      if (unknown.length) throw new Error('Jefes desconocidos: ' + unknown.join(', ') + ' (disponibles: ' + mod.DEFAULT_BALANCE_OPTIONS.bossIds.join(', ') + ')');
    }
    const report = mod.runBalanceSuite(options);
    if (args.jsonOnly) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(mod.formatBalanceReport(report));
      if (args.json) console.log('\nInforme JSON escrito en ' + path.resolve(args.json));
    }
    if (args.json) await writeFile(path.resolve(args.json), JSON.stringify(report, null, 2) + '\n', 'utf8');
    const bad = !report.ok || (args.strict && report.warnings.length > 0);
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    console.error('✕ ' + (e?.message || e));
    process.exitCode = 1;
  } finally {
    await server.close();
  }
}

await main();
