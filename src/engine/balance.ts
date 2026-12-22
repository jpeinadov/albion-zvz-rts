import { dataset } from '../data';
import { AIController } from './ai';
import { AutopilotController } from './autopilot';
import { BossAIController } from './bossai';
import { BOSS_SCALES, BOSS_SIZES, bossModeFor } from './bosses';
import { bossPresetTeam, cloneBuild, presetTeam } from './presets';
import { clampTurnOrders, duplicateTurnUnits } from './turnPlanning';
import type { BossSpawnSpec, BossTeamSize, Build, GameMode, GameRhythm, TeamId } from './types';
import { World } from './world';

/** Duración de un turno WEGO (40 ticks × 0,05 s). */
export const TURN_TICKS_SIM = 40;
const STEP = 0.05;

export interface BattleTestOptions {
  label: string;
  kind: 'pvp' | 'boss' | 'turn';
  mode: GameMode;
  mapId: string;
  seed: number;
  maxDuration: number;
  rhythm: GameRhythm;
  teams: { a: Build[]; b: Build[] };
  mobs?: { a?: BossSpawnSpec[]; b?: BossSpawnSpec[] };
  /** Equipos cuyas habilidades de área se marcan con zona de aviso. */
  telegraphed: TeamId[];
  minDelay?: number;
  aiDifficulty?: { a: 'normal' | 'easy'; b: 'normal' | 'easy' };
  /** Controlador del equipo jugador (por defecto la IA clásica; `autopilot` usa el autopiloto táctico). */
  playerController?: 'ai' | 'autopilot';
}

export interface BattleTestReport {
  label: string;
  kind: BattleTestOptions['kind'];
  mode: GameMode;
  mapId: string;
  seed: number;
  rhythm: GameRhythm;
  maxDuration: number;
  winner: 0 | 1 | null;
  duration: number;
  score: [number, number];
  reason: string;
  alive: [number, number];
  damage: [number, number];
  healing: [number, number];
  damageTaken: [number, number];
  /** Estado del jefe al terminar (solo batallas contra jefe). */
  bossHpPct?: number;
  bossAlive?: boolean;
  bossPhase?: number;
  commands: number;
  casts: number;
  telegraphs: number;
  maxTelegraphs: number;
  turns: number;
  ok: boolean;
  errors: string[];
  warnings: string[];
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Ejecuta una batalla automática IA vs IA (o jugador-IA vs jefe) y devuelve un
 * informe con resultado, métricas y comprobaciones de funcionamiento.
 * Con `rhythm: 'turns'` simula rondas WEGO completas (planificar → 2,0 s) y
 * verifica que cada unidad realiza como máximo una acción por turno.
 */
export function runBattleTest(opts: BattleTestOptions): BattleTestReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const world = new World({
    mode: opts.mode, mapId: opts.mapId, seed: opts.seed, maxDuration: opts.maxDuration,
    teams: { a: clone(opts.teams.a), b: clone(opts.teams.b) },
    mobs: opts.mobs ? clone(opts.mobs) : undefined,
    telegraph: opts.telegraphed.length ? { teams: [...opts.telegraphed], minDelay: opts.minDelay ?? 1.0 } : undefined,
  });
  const bossTeam: TeamId | null = opts.mobs?.b?.length ? 1 : opts.mobs?.a?.length ? 0 : null;
  const controller = (team: TeamId, plan: boolean) => {
    if (bossTeam === team) return new BossAIController(team, world, { plan });
    if (opts.playerController === 'autopilot') return new AutopilotController(team, world, { plan });
    const difficulty = (team === 0 ? opts.aiDifficulty?.a : opts.aiDifficulty?.b) ?? 'normal';
    return new AIController(team, world, { difficulty, plan });
  };
  let maxTelegraphs = 0;
  const sample = () => { maxTelegraphs = Math.max(maxTelegraphs, world.telegraphs.length); };
  const step = () => { world.step(STEP); sample(); };
  let turns = 0;

  if (opts.rhythm === 'turns') {
    const planA = controller(0, true);
    const planB = controller(1, true);
    while (!world.result && turns < 250) {
      const frozenTime = world.time;
      const frozenVersion = world.version;
      const cmdsA = clampTurnOrders(world, planA.planTurn()).map((c) => ({ ...c, tick: world.tick }));
      const cmdsB = clampTurnOrders(world, planB.planTurn()).map((c) => ({ ...c, tick: world.tick }));
      if (world.time !== frozenTime || world.version !== frozenVersion) {
        errors.push('Turno ' + turns + ': la planificación mutó el mundo congelado.');
      }
      if (duplicateTurnUnits(cmdsA).length) errors.push('Turno ' + turns + ': el equipo Azul preparó más de una acción para ' + duplicateTurnUnits(cmdsA).join(', '));
      if (duplicateTurnUnits(cmdsB).length) errors.push('Turno ' + turns + ': el equipo Rojo preparó más de una acción para ' + duplicateTurnUnits(cmdsB).join(', '));
      world.beginTurnResolution();
      for (const c of cmdsA) world.applyCommand(0, c);
      for (const c of cmdsB) world.applyCommand(1, c);
      for (let i = 0; i < TURN_TICKS_SIM && !world.result; i++) step();
      for (const u of world.units) {
        if ((u.turnCasts ?? 0) > 1) errors.push('Turno ' + turns + ': ' + u.id + ' lanzó ' + u.turnCasts + ' habilidades en el mismo turno.');
      }
      world.endTurnResolution();
      turns += 1;
    }
    if (!world.result) errors.push('La batalla por turnos no terminó tras 250 turnos (tiempo ' + world.time.toFixed(1) + ' s).');
  } else {
    const aiA = controller(0, false);
    const aiB = controller(1, false);
    const maxSteps = Math.ceil((opts.maxDuration + 5) / STEP);
    let steps = 0;
    while (!world.result && steps < maxSteps) {
      aiA.tick();
      aiB.tick();
      step();
      steps += 1;
    }
    if (!world.result) errors.push('La batalla no terminó dentro del límite de simulación (' + opts.maxDuration + ' s).');
  }

  const summaries = world.playerSummaries();
  const res = world.result;
  const agg = (team: TeamId) => {
    const rows = summaries.filter((r) => r.team === team);
    return {
      damage: Math.round(rows.reduce((s, r) => s + r.damage, 0)),
      healing: Math.round(rows.reduce((s, r) => s + r.healing, 0)),
      taken: Math.round(rows.reduce((s, r) => s + r.damageTaken, 0)),
      alive: rows.filter((r) => r.alive).length,
    };
  };
  const a = agg(0); const b = agg(1);
  const duration = Math.round(world.time * 100) / 100;
  const score: [number, number] = res ? [...res.score] as [number, number] : [world.aliveOn(0), world.aliveOn(1)];
  if (!res) errors.push('La partida terminó sin resultado.');
  // Validaciones de funcionamiento.
  if (!isFiniteNumber(duration) || !isFiniteNumber(world.time)) errors.push('Tiempo de simulación no finito.');
  if (!isFiniteNumber(a.damage) || !isFiniteNumber(b.damage) || !isFiniteNumber(a.healing) || !isFiniteNumber(b.healing)) errors.push('Métricas no finitas.');
  for (const u of world.units) {
    if (!isFiniteNumber(u.hp) || u.hp < -1e-6) errors.push('Salud inválida en ' + u.id + ': ' + u.hp);
    if (!isFiniteNumber(u.pos.x) || !isFiniteNumber(u.pos.y)) errors.push('Posición no finita en ' + u.id);
    if (!isFiniteNumber(u.statsTotals.damageDealt) || u.statsTotals.damageDealt < 0) errors.push('Daño acumulado inválido en ' + u.id);
  }
  if (res && duration > opts.maxDuration + 0.25) errors.push('La batalla excedió la duración máxima (' + duration + ' > ' + opts.maxDuration + ').');
  if (a.damage + b.damage === 0 && duration >= 10 && !world.units.some((u) => u.isBoss && u.stats.attackDamage <= 0)) {
    warnings.push('Ningún equipo infligió daño en ' + duration.toFixed(1) + ' s.');
  }
  if (res && res.reason === 'timeout' && score[0] !== score[1]) {
    // Desempate por salud al agotarse el tiempo: informativo, no es un fallo.
  }
  const casts = world.recordedCommands.filter((c) => c.type === 'cast').length;
  const ok = errors.length === 0;
  const bossUnit = world.units.find((u) => u.isBoss);
  const bossHpPct = bossUnit
    ? Math.round(Math.max(0, bossUnit.hp) / Math.max(1, world.effectiveMaxHealth(bossUnit)) * 1000) / 10
    : undefined;
  return {
    label: opts.label, kind: opts.kind, mode: opts.mode, mapId: opts.mapId, seed: opts.seed, rhythm: opts.rhythm, maxDuration: opts.maxDuration,
    winner: res ? res.winner : null, duration, score, reason: res ? res.reason : 'missing',
    alive: [a.alive, b.alive],
    damage: [a.damage, b.damage], healing: [a.healing, b.healing], damageTaken: [a.taken, b.taken],
    ...(bossHpPct !== undefined ? { bossHpPct, bossAlive: bossUnit!.alive, bossPhase: bossUnit!.bossPhase ?? 1 } : {}),
    commands: world.recordedCommands.length, casts, telegraphs: world.telegraphCount, maxTelegraphs, turns, ok, errors, warnings,
  };
}

// ── Batería de pruebas automáticas y balance ────────────────────────────────
export interface BalanceSuiteOptions {
  battlesPerMatchup?: number;
  bossBattles?: number;
  pvpDuration?: number;
  bossDuration?: number;
  pvpModes?: GameMode[];
  pvpMaps?: string[];
  bossSizes?: BossTeamSize[];
  bossIds?: string[];
  includeTurns?: boolean;
  turnBattles?: number;
  turnDuration?: number;
  /** Equipos con zona de aviso en PvP: ambos (por defecto), solo el equipo Rojo (IA) o ninguno. */
  pvpTelegraph?: 'both' | 'b' | 'none';
  minDelay?: number;
  baseSeed?: number;
}

export interface BalanceMatchupResult {
  id: string;
  label: string;
  kind: 'pvp' | 'boss' | 'turns';
  mode: GameMode;
  mapId: string;
  rhythm: GameRhythm;
  battles: number;
  winsA: number;
  winsB: number;
  draws: number;
  winRateA: number;
  avgDuration: number;
  avgDamageA: number;
  avgDamageB: number;
  avgHealingA: number;
  avgHealingB: number;
  avgAliveA: number;
  avgAliveB: number;
  avgTelegraphs: number;
  errors: number;
  warnings: number;
}

export interface BalanceSuiteReport {
  generatedAt: string;
  durationMs: number;
  mode: string;
  ok: boolean;
  totals: { battles: number; winsA: number; winsB: number; draws: number; errors: number; warnings: number };
  matchups: BalanceMatchupResult[];
  battles: BattleTestReport[];
  errors: string[];
  warnings: string[];
}

const avg = (xs: number[], digits = 1): number => {
  if (!xs.length) return 0;
  const v = xs.reduce((s, x) => s + x, 0) / xs.length;
  const p = 10 ** digits;
  return Math.round(v * p) / p;
};

export const DEFAULT_BALANCE_OPTIONS: Required<BalanceSuiteOptions> = {
  battlesPerMatchup: 3,
  bossBattles: 1,
  pvpDuration: 150,
  bossDuration: 120,
  pvpModes: ['5v5', '10v10', '20v20'],
  pvpMaps: ['highland-crossing'],
  bossSizes: [20, 10],
  bossIds: Object.keys(dataset.bosses),
  includeTurns: false,
  turnBattles: 1,
  turnDuration: 120,
  pvpTelegraph: 'both',
  minDelay: 1.0,
  baseSeed: 20261217,
};

const MAP_IDS = ['highland-crossing', 'sunken-ruins', 'bronze-gate', 'crystal-gorge', 'ashen-causeway'];

/**
 * Batería automática de batallas: enfrenta las plantillas ZvZ A/B en cada modo y mapa,
 * simula encuentros contra los jefes en los tamaños elegidos y, opcionalmente, rondas
 * por turnos. Agrega resultados, métricas de balance y anomalías de funcionamiento.
 */
export function runBalanceSuite(userOpts: BalanceSuiteOptions = {}): BalanceSuiteReport {
  const started = Date.now();
  const defined = Object.fromEntries(Object.entries(userOpts).filter(([, v]) => v !== undefined)) as BalanceSuiteOptions;
  const opts: Required<BalanceSuiteOptions> = { ...DEFAULT_BALANCE_OPTIONS, ...defined };
  const opts2 = { ...opts, bossIds: opts.bossIds.filter((id) => !!dataset.bosses[id]), pvpMaps: opts.pvpMaps.filter((m) => MAP_IDS.includes(m)) };
  const battles: BattleTestReport[] = [];
  const matchups: BalanceMatchupResult[] = [];
  const suiteErrors: string[] = [];
  const suiteWarnings: string[] = [];
  const pvpTelegraphed: TeamId[] = opts2.pvpTelegraph === 'both' ? [0, 1] : opts2.pvpTelegraph === 'b' ? [1] : [];
  let matchupSeq = 0;

  const pushMatchup = (
    meta: { id: string; label: string; kind: BalanceMatchupResult['kind']; mode: GameMode; mapId: string; rhythm: GameRhythm },
    reports: BattleTestReport[],
    compositionWins: { A: number; B: number; draws: number },
    compDamage: { A: number[]; B: number[] },
    compHealing: { A: number[]; B: number[] },
    compAlive: { A: number[]; B: number[] },
  ) => {
    for (const r of reports) {
      battles.push(r);
      if (!r.ok) for (const e of r.errors) suiteErrors.push(meta.label + ' · semilla ' + r.seed + ': ' + e);
      for (const w of r.warnings) suiteWarnings.push(meta.label + ' · semilla ' + r.seed + ': ' + w);
    }
    const n = reports.length;
    const row: BalanceMatchupResult = {
      id: meta.id, label: meta.label, kind: meta.kind, mode: meta.mode, mapId: meta.mapId, rhythm: meta.rhythm,
      battles: n, winsA: compositionWins.A, winsB: compositionWins.B, draws: compositionWins.draws,
      winRateA: n ? Math.round((compositionWins.A / n) * 1000) / 10 : 0,
      avgDuration: avg(reports.map((r) => r.duration)),
      avgDamageA: avg(compDamage.A), avgDamageB: avg(compDamage.B),
      avgHealingA: avg(compHealing.A), avgHealingB: avg(compHealing.B),
      avgAliveA: avg(compAlive.A), avgAliveB: avg(compAlive.B),
      avgTelegraphs: avg(reports.map((r) => r.telegraphs)),
      errors: reports.reduce((s, r) => s + r.errors.length, 0),
      warnings: reports.reduce((s, r) => s + r.warnings.length, 0),
    };
    matchups.push(row);
  };

  // 1) PvP: plantilla ZvZ A vs B con IA normal, alternando lados entre semillas.
  for (const mode of opts2.pvpModes) {
    for (const mapId of opts2.pvpMaps) {
      const mA = matchupSeq++;
      const compA = presetTeam(mode, 'a');
      const compB = presetTeam(mode, 'b');
      const reports: BattleTestReport[] = [];
      const compWins = { A: 0, B: 0, draws: 0 };
      const dmg = { A: [] as number[], B: [] as number[] };
      const heal = { A: [] as number[], B: [] as number[] };
      const alive = { A: [] as number[], B: [] as number[] };
      const n = Math.max(1, opts2.battlesPerMatchup);
      for (let i = 0; i < n; i++) {
        const orientationBFirst = i % 2 === 1;
        const seed = opts2.baseSeed + mA * 100003 + i * 7919;
        const teams = orientationBFirst ? { a: compB, b: compA } : { a: compA, b: compB };
        const label = mode + ' · ' + mapId + ' · ' + (orientationBFirst ? 'B vs A' : 'A vs B');
        const rep = runBattleTest({
          label, kind: 'pvp', mode, mapId, seed, maxDuration: opts2.pvpDuration, rhythm: 'realtime',
          teams, telegraphed: pvpTelegraphed, minDelay: opts2.minDelay,
        });
        reports.push(rep);
        if (rep.winner === null) compWins.draws += 1;
        else {
          const sideWinner = rep.winner === 0 ? 'a' : 'b';
          const compWinner = (sideWinner === 'a') === !orientationBFirst ? 'A' : 'B';
          compWins[compWinner] += 1;
        }
        const aIdx: 0 | 1 = orientationBFirst ? 1 : 0;
        const bIdx: 0 | 1 = orientationBFirst ? 0 : 1;
        dmg.A.push(rep.damage[aIdx]); dmg.B.push(rep.damage[bIdx]);
        heal.A.push(rep.healing[aIdx]); heal.B.push(rep.healing[bIdx]);
        alive.A.push(rep.alive[aIdx]); alive.B.push(rep.alive[bIdx]);
      }
      pushMatchup({ id: mode + ':' + mapId + ':pvp', label: mode + ' · ' + mapId + ' · Plantilla A vs B', kind: 'pvp', mode, mapId, rhythm: 'realtime' }, reports, compWins, dmg, heal, alive);
    }
  }

  // 2) Jefes PvE: plantilla del jugador (IA normal) contra cada jefe y tamaño.
  for (const size of BOSS_SIZES.filter((s) => opts2.bossSizes.includes(s))) {
    for (const bossId of opts2.bossIds) {
      const boss = dataset.bosses[bossId];
      if (!boss) continue;
      const mIdx = matchupSeq++;
      const mode = bossModeFor(size);
      const mapId = opts2.pvpMaps[0] ?? MAP_IDS[0];
      const reports: BattleTestReport[] = [];
      const compWins = { A: 0, B: 0, draws: 0 };
      const dmg = { A: [] as number[], B: [] as number[] };
      const heal = { A: [] as number[], B: [] as number[] };
      const alive = { A: [] as number[], B: [] as number[] };
      const n = Math.max(1, opts2.bossBattles);
      for (let i = 0; i < n; i++) {
        const seed = opts2.baseSeed + mIdx * 100003 + 50000 + i * 7919;
        const rep = runBattleTest({
          label: size + 'vBoss · ' + boss.name.es, kind: 'boss', mode, mapId, seed,
          maxDuration: opts2.bossDuration, rhythm: 'realtime',
          teams: { a: bossPresetTeam(size), b: [] },
          mobs: { b: [{ bossId, hpScale: BOSS_SCALES[size].hp, dmgScale: BOSS_SCALES[size].dmg }] },
          telegraphed: [1], minDelay: opts2.minDelay,
        });
        reports.push(rep);
        if (rep.winner === null) compWins.draws += 1;
        else if (rep.winner === 0) compWins.A += 1;
        else compWins.B += 1;
        dmg.A.push(rep.damage[0]); dmg.B.push(rep.damage[1]);
        heal.A.push(rep.healing[0]); heal.B.push(rep.healing[1]);
        alive.A.push(rep.alive[0]); alive.B.push(rep.alive[1]);
      }
      pushMatchup({ id: size + 'vBoss:' + bossId, label: size + 'vBoss · ' + boss.name.es, kind: 'boss', mode, mapId, rhythm: 'realtime' }, reports, compWins, dmg, heal, alive);
    }
  }

  // 3) Rondas por turnos (una acción por unidad y turno): PvP A vs B y un jefe representativo.
  if (opts2.includeTurns) {
    const mode: GameMode = '5v5';
    const mapId = opts2.pvpMaps[0] ?? MAP_IDS[0];
    const compA = presetTeam(mode, 'a');
    const compB = presetTeam(mode, 'b');
    const reports: BattleTestReport[] = [];
    const compWins = { A: 0, B: 0, draws: 0 };
    const dmg = { A: [] as number[], B: [] as number[] };
    const heal = { A: [] as number[], B: [] as number[] };
    const alive = { A: [] as number[], B: [] as number[] };
    const mIdx = matchupSeq++;
    const n = Math.max(1, opts2.turnBattles);
    for (let i = 0; i < n; i++) {
      const orientationBFirst = i % 2 === 1;
      const seed = opts2.baseSeed + mIdx * 100003 + 70000 + i * 7919;
      const teams = orientationBFirst ? { a: compB, b: compA } : { a: compA, b: compB };
      const rep = runBattleTest({
        label: 'Turnos · ' + mode + ' · ' + (orientationBFirst ? 'B vs A' : 'A vs B'), kind: 'turn', mode, mapId, seed,
        maxDuration: opts2.turnDuration, rhythm: 'turns', teams, telegraphed: [0, 1], minDelay: opts2.minDelay,
      });
      reports.push(rep);
      if (rep.winner === null) compWins.draws += 1;
      else {
        const sideWinner = rep.winner === 0 ? 'a' : 'b';
        const compWinner = (sideWinner === 'a') === !orientationBFirst ? 'A' : 'B';
        compWins[compWinner] += 1;
      }
      const aIdx: 0 | 1 = orientationBFirst ? 1 : 0;
      const bIdx: 0 | 1 = orientationBFirst ? 0 : 1;
      dmg.A.push(rep.damage[aIdx]); dmg.B.push(rep.damage[bIdx]);
      heal.A.push(rep.healing[aIdx]); heal.B.push(rep.healing[bIdx]);
      alive.A.push(rep.alive[aIdx]); alive.B.push(rep.alive[bIdx]);
    }
    pushMatchup({ id: 'turns:' + mode + ':' + mapId, label: 'Por turnos · ' + mode + ' · ' + mapId + ' · Plantilla A vs B', kind: 'turns', mode, mapId, rhythm: 'turns' }, reports, compWins, dmg, heal, alive);

    const bossId = opts2.bossIds.includes('construct') ? 'construct' : opts2.bossIds[0];
    if (bossId) {
      const boss = dataset.bosses[bossId];
      const size: BossTeamSize = 20;
      const bmIdx = matchupSeq++;
      const bReports: BattleTestReport[] = [];
      const bWins = { A: 0, B: 0, draws: 0 };
      const bd = { A: [] as number[], B: [] as number[] };
      const bh = { A: [] as number[], B: [] as number[] };
      const ba = { A: [] as number[], B: [] as number[] };
      for (let i = 0; i < n; i++) {
        const seed = opts2.baseSeed + bmIdx * 100003 + 80000 + i * 7919;
        const rep = runBattleTest({
          label: 'Turnos · 20vBoss · ' + boss.name.es, kind: 'turn', mode: '20v20', mapId, seed,
          maxDuration: opts2.turnDuration, rhythm: 'turns',
          teams: { a: bossPresetTeam(size), b: [] },
          mobs: { b: [{ bossId, hpScale: BOSS_SCALES[size].hp, dmgScale: BOSS_SCALES[size].dmg }] },
          telegraphed: [1], minDelay: opts2.minDelay,
        });
        bReports.push(rep);
        if (rep.winner === null) bWins.draws += 1;
        else if (rep.winner === 0) bWins.A += 1;
        else bWins.B += 1;
        bd.A.push(rep.damage[0]); bd.B.push(rep.damage[1]);
        bh.A.push(rep.healing[0]); bh.B.push(rep.healing[1]);
        ba.A.push(rep.alive[0]); ba.B.push(rep.alive[1]);
      }
      pushMatchup({ id: 'turns:20vBoss:' + bossId, label: 'Por turnos · 20vBoss · ' + boss.name.es, kind: 'turns', mode: '20v20', mapId, rhythm: 'turns' }, bReports, bWins, bd, bh, ba);
    }
  }

  const totals = {
    battles: battles.length,
    winsA: matchups.reduce((s, m) => s + m.winsA, 0),
    winsB: matchups.reduce((s, m) => s + m.winsB, 0),
    draws: matchups.reduce((s, m) => s + m.draws, 0),
    errors: suiteErrors.length,
    warnings: suiteWarnings.length,
  };
  return {
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    mode: opts2.includeTurns ? 'completo (PvP + jefes + turnos)' : 'PvP + jefes',
    ok: suiteErrors.length === 0,
    totals, matchups, battles, errors: suiteErrors, warnings: suiteWarnings,
  };
}

/** Formatea un informe de balance en texto legible para consola o documentación. */
export function formatBalanceReport(report: BalanceSuiteReport): string {
  const lines: string[] = [];
  lines.push('Simulación automática de batallas — Albion ZvZ RTS');
  lines.push('Batería: ' + report.mode + ' · ' + report.totals.battles + ' batallas en ' + (report.durationMs / 1000).toFixed(2) + ' s · ' + (report.ok ? 'OK' : 'CON ERRORES'));
  lines.push('');
  lines.push('Encuentro'.padEnd(44) + 'Bat  ' + 'A  B  E'.padEnd(9) + ' %A    Dur(s)  Daño A/B'.padEnd(24) + 'Err Av');
  lines.push('-'.repeat(100));
  for (const m of report.matchups) {
    const name = m.label.length > 42 ? m.label.slice(0, 41) + '…' : m.label;
    const rec = (m.winsA + '  ' + m.winsB + '  ' + m.draws).padEnd(9);
    const dmg = (m.avgDamageA + ' / ' + m.avgDamageB).padEnd(14);
    lines.push(name.padEnd(44) + String(m.battles).padEnd(5) + rec + (m.winRateA + ' %').padEnd(7) + m.avgDuration.toFixed(1).padEnd(8) + dmg + ' ' + m.errors + '   ' + m.warnings);
  }
  lines.push('');
  lines.push('Totales: ' + report.totals.battles + ' batallas · A ' + report.totals.winsA + ' · B ' + report.totals.winsB + ' · empates ' + report.totals.draws + ' · errores ' + report.totals.errors + ' · avisos ' + report.totals.warnings);
  if (report.errors.length) {
    lines.push('');
    lines.push('Errores:');
    for (const e of report.errors.slice(0, 30)) lines.push('  ✕ ' + e);
    if (report.errors.length > 30) lines.push('  … y ' + (report.errors.length - 30) + ' más');
  }
  if (report.warnings.length) {
    lines.push('');
    lines.push('Avisos:');
    for (const w of report.warnings.slice(0, 15)) lines.push('  ! ' + w);
    if (report.warnings.length > 15) lines.push('  … y ' + (report.warnings.length - 15) + ' más');
  }
  return lines.join('\n');
}

// ── Auditoría de balance contra jefes ───────────────────────────────────────

/** Banda objetivo por defecto para considerar equilibrado un encuentro contra jefe. */
export const BOSS_BALANCE_TARGET = {
  minWinRate: 30,
  maxWinRate: 70,
  maxTimeoutRate: 30,
} as const;

export interface BossBalanceAuditOptions {
  bossIds?: string[];
  bossSizes?: BossTeamSize[];
  battles?: number;
  maxDuration?: number;
  baseSeed?: number;
  mapId?: string;
  /** Controlador del equipo jugador: `autopilot` (experiencia por defecto) o `ai` (IA clásica). */
  controller?: 'autopilot' | 'ai';
  /** Banda objetivo (porcentajes de victorias del jugador y de timeouts). */
  minWinRate?: number;
  maxWinRate?: number;
  maxTimeoutRate?: number;
  minDelay?: number;
}

export type BossBalanceVerdict = 'balanced' | 'too-hard' | 'too-easy' | 'timeout-heavy' | 'invalid';

export interface BossBalanceEncounterResult {
  id: string;
  bossId: string;
  bossName: string;
  size: BossTeamSize;
  label: string;
  rhythm: GameRhythm;
  controller: 'autopilot' | 'ai';
  battles: number;
  /** Victorias del jugador por eliminación del jefe (no cuentan timeouts). */
  playerWins: number;
  /** Victorias del jefe por eliminar al equipo del jugador. */
  bossWins: number;
  timeouts: number;
  draws: number;
  playerWinRate: number;
  timeoutRate: number;
  avgDuration: number;
  avgBossHpPct: number;
  avgAlivePlayers: number;
  avgAliveBoss: number;
  avgDamagePlayer: number;
  avgDamageBoss: number;
  verdict: BossBalanceVerdict;
  reasons: string[];
  errors: number;
  warnings: number;
}

export interface BossBalanceAuditReport {
  generatedAt: string;
  durationMs: number;
  controller: 'autopilot' | 'ai';
  mapId: string;
  maxDuration: number;
  battlesPerEncounter: number;
  target: { minWinRate: number; maxWinRate: number; maxTimeoutRate: number };
  ok: boolean;
  balanced: boolean;
  totals: {
    encounters: number;
    battles: number;
    playerWins: number;
    bossWins: number;
    timeouts: number;
    draws: number;
    errors: number;
    warnings: number;
    balanced: number;
    tooHard: number;
    tooEasy: number;
    timeoutHeavy: number;
    invalid: number;
  };
  encounters: BossBalanceEncounterResult[];
  battles: BattleTestReport[];
  errors: string[];
  warnings: string[];
  imbalanceWarnings: string[];
}

/**
 * Proceso reproducible para evaluar si los encuentros contra jefes están equilibrados:
 * simula cada jefe en cada tamaño con el controlador indicado (por defecto el autopiloto
 * táctico, igual que la experiencia por defecto) y clasifica cada encuentro según la
 * tasa de victorias del jugador (matando al jefe), timeouts y estado de salud del jefe.
 */
export function runBossBalanceAudit(userOpts: BossBalanceAuditOptions = {}): BossBalanceAuditReport {
  const started = Date.now();
  const bossIds = (userOpts.bossIds ?? Object.keys(dataset.bosses)).filter((id) => !!dataset.bosses[id]);
  const bossSizes = (userOpts.bossSizes ?? BOSS_SIZES).filter((s) => BOSS_SIZES.includes(s));
  const battlesPerEncounter = Math.max(1, Math.floor(userOpts.battles ?? 5));
  const maxDuration = Math.max(10, userOpts.maxDuration ?? 240);
  const baseSeed = userOpts.baseSeed ?? 20261217;
  const mapId = userOpts.mapId ?? MAP_IDS[0];
  const controller = userOpts.controller ?? 'autopilot';
  const target = {
    minWinRate: userOpts.minWinRate ?? BOSS_BALANCE_TARGET.minWinRate,
    maxWinRate: userOpts.maxWinRate ?? BOSS_BALANCE_TARGET.maxWinRate,
    maxTimeoutRate: userOpts.maxTimeoutRate ?? BOSS_BALANCE_TARGET.maxTimeoutRate,
  };
  const battles: BattleTestReport[] = [];
  const encounters: BossBalanceEncounterResult[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const imbalanceWarnings: string[] = [];
  const pct = (n: number, d: number) => d ? Math.round((n / d) * 1000) / 10 : 0;
  let matchupIdx = 0;

  for (const size of bossSizes) {
    for (const bossId of bossIds) {
      const boss = dataset.bosses[bossId];
      if (!boss) continue;
      const mIdx = matchupIdx++;
      const label = size + 'vBoss · ' + boss.name.es;
      const mode = bossModeFor(size);
      const reports: BattleTestReport[] = [];
      const encErrors: string[] = [];
      const encWarnings: string[] = [];
      let playerWins = 0;
      let bossWins = 0;
      let timeouts = 0;
      let draws = 0;
      for (let i = 0; i < battlesPerEncounter; i++) {
        const seed = baseSeed + mIdx * 100003 + 50000 + i * 7919;
        const rep = runBattleTest({
          label, kind: 'boss', mode, mapId, seed, maxDuration, rhythm: 'realtime',
          teams: { a: bossPresetTeam(size), b: [] },
          mobs: { b: [{ bossId, hpScale: BOSS_SCALES[size].hp, dmgScale: BOSS_SCALES[size].dmg }] },
          telegraphed: [1], minDelay: userOpts.minDelay ?? 1.0, playerController: controller,
        });
        reports.push(rep);
        battles.push(rep);
        for (const e of rep.errors) encErrors.push(label + ' · semilla ' + rep.seed + ': ' + e);
        for (const w of rep.warnings) encWarnings.push(label + ' · semilla ' + rep.seed + ': ' + w);
        if (rep.reason === 'elimination' && rep.winner === 0) playerWins += 1;
        else if (rep.reason === 'elimination' && rep.winner === 1) bossWins += 1;
        else if (rep.reason === 'timeout') timeouts += 1;
        else draws += 1;
      }
      const n = reports.length;
      const playerWinRate = pct(playerWins, n);
      const timeoutRate = pct(timeouts, n);
      const reasons: string[] = [];
      let verdict: BossBalanceVerdict = 'balanced';
      if (encErrors.length) {
        verdict = 'invalid';
        reasons.push('errores de simulación: ' + encErrors.length);
      } else if (playerWinRate < target.minWinRate) {
        verdict = 'too-hard';
        reasons.push('victorias del jugador ' + playerWinRate + ' % < ' + target.minWinRate + ' % (demasiado difícil)');
      } else if (playerWinRate > target.maxWinRate) {
        verdict = 'too-easy';
        reasons.push('victorias del jugador ' + playerWinRate + ' % > ' + target.maxWinRate + ' % (demasiado fácil)');
      } else if (timeoutRate > target.maxTimeoutRate) {
        verdict = 'timeout-heavy';
        reasons.push('timeouts ' + timeoutRate + ' % > ' + target.maxTimeoutRate + ' % (combates demasiado lentos o estancados)');
      }
      const enc: BossBalanceEncounterResult = {
        id: size + 'vBoss:' + bossId, bossId, bossName: boss.name.es, size, label, rhythm: 'realtime', controller,
        battles: n, playerWins, bossWins, timeouts, draws, playerWinRate, timeoutRate,
        avgDuration: avg(reports.map((r) => r.duration)),
        avgBossHpPct: avg(reports.map((r) => r.bossHpPct ?? 0)),
        avgAlivePlayers: avg(reports.map((r) => r.alive[0])),
        avgAliveBoss: avg(reports.map((r) => (r.bossAlive ? 1 : 0))),
        avgDamagePlayer: avg(reports.map((r) => r.damage[0])),
        avgDamageBoss: avg(reports.map((r) => r.damage[1])),
        verdict, reasons, errors: encErrors.length, warnings: encWarnings.length,
      };
      encounters.push(enc);
      errors.push(...encErrors);
      warnings.push(...encWarnings);
      if (verdict !== 'balanced') imbalanceWarnings.push(label + ': ' + reasons.join('; '));
    }
  }
  const sum = (fn: (e: BossBalanceEncounterResult) => number) => encounters.reduce((s, e) => s + fn(e), 0);
  const totals = {
    encounters: encounters.length,
    battles: battles.length,
    playerWins: sum((e) => e.playerWins),
    bossWins: sum((e) => e.bossWins),
    timeouts: sum((e) => e.timeouts),
    draws: sum((e) => e.draws),
    errors: errors.length,
    warnings: warnings.length,
    balanced: encounters.filter((e) => e.verdict === 'balanced').length,
    tooHard: encounters.filter((e) => e.verdict === 'too-hard').length,
    tooEasy: encounters.filter((e) => e.verdict === 'too-easy').length,
    timeoutHeavy: encounters.filter((e) => e.verdict === 'timeout-heavy').length,
    invalid: encounters.filter((e) => e.verdict === 'invalid').length,
  };
  return {
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    controller, mapId, maxDuration, battlesPerEncounter, target,
    ok: errors.length === 0,
    balanced: errors.length === 0 && imbalanceWarnings.length === 0,
    totals, encounters, battles, errors, warnings, imbalanceWarnings,
  };
}

/** Formatea la auditoría de balance contra jefes en texto legible. */
export function formatBossBalanceReport(report: BossBalanceAuditReport): string {
  const lines: string[] = [];
  const verdictLabel: Record<BossBalanceVerdict, string> = {
    balanced: 'Equilibrado',
    'too-hard': 'Demasiado difícil',
    'too-easy': 'Demasiado fácil',
    'timeout-heavy': 'Timeouts excesivos',
    invalid: 'Inválido',
  };
  lines.push('Auditoría de balance contra jefes — Albion ZvZ RTS');
  lines.push(
    'Encuentros: ' + report.totals.encounters + ' · ' + report.totals.battles +
    ' batallas en ' + (report.durationMs / 1000).toFixed(2) + ' s · controlador: ' + report.controller +
    ' · duración máx.: ' + report.maxDuration + ' s · ' + (report.ok ? 'simulación OK' : 'CON ERRORES'),
  );
  lines.push(
    'Banda objetivo: victorias del jugador ' + report.target.minWinRate + '–' + report.target.maxWinRate +
    ' % · timeouts ≤ ' + report.target.maxTimeoutRate + ' %',
  );
  lines.push('');
  lines.push('Encuentro'.padEnd(44) + 'Bat  Jug/Jef/T  %Jug  HP jefe  Dur(s)  Estado');
  lines.push('-'.repeat(104));
  for (const e of report.encounters) {
    const name = e.label.length > 42 ? e.label.slice(0, 41) + '…' : e.label;
    const wlt = (e.playerWins + '/' + e.bossWins + '/' + e.timeouts).padEnd(10);
    lines.push(
      name.padEnd(44) + String(e.battles).padEnd(5) + wlt +
      (e.playerWinRate + ' %').padEnd(7) +
      (e.avgBossHpPct.toFixed(0) + ' %').padEnd(9) +
      e.avgDuration.toFixed(1).padEnd(8) +
      verdictLabel[e.verdict],
    );
  }
  lines.push('');
  lines.push(
    'Resumen: ' + report.totals.playerWins + ' victorias del jugador · ' + report.totals.bossWins +
    ' del jefe · ' + report.totals.timeouts + ' timeouts · ' + report.totals.draws +
    ' empates · equilibrados ' + report.totals.balanced + '/' + report.totals.encounters +
    ' · demasiado difíciles ' + report.totals.tooHard + ' · demasiado fáciles ' + report.totals.tooEasy +
    ' · timeouts excesivos ' + report.totals.timeoutHeavy + ' · inválidos ' + report.totals.invalid,
  );
  if (report.imbalanceWarnings.length) {
    lines.push('');
    lines.push('Avisos de equilibrio (' + report.imbalanceWarnings.length + '):');
    for (const w of report.imbalanceWarnings.slice(0, 40)) lines.push('  ! ' + w);
    if (report.imbalanceWarnings.length > 40) lines.push('  … y ' + (report.imbalanceWarnings.length - 40) + ' más');
  }
  if (report.errors.length) {
    lines.push('');
    lines.push('Errores de simulación:');
    for (const e of report.errors.slice(0, 20)) lines.push('  ✕ ' + e);
  }
  return lines.join('\n');
}
