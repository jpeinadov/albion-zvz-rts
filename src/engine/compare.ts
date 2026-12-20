import { AIController } from './ai';
import { AutopilotController } from './autopilot';
import type { Build, GameMode, MatchResult, ObjectiveKind, SquadConfig, UnitBehaviorConfig } from './types';
import { World } from './world';

export interface CompareMatch {
  seed: number;
  winner: 0 | 1 | null;
  reason: MatchResult['reason'];
  duration: number;
  score: [number, number];
  damage: [number, number];
  healing: [number, number];
  damageTaken: [number, number];
  alive: [number, number];
  overheal: [number, number];
  shieldAbsorbed: [number, number];
  /** Lanzamientos de habilidad registrados por bando en la batalla. */
  casts: [number, number];
  /** Tiempo medio de vida por unidad (las supervivientes cuentan la duración completa). */
  avgSurvival: [number, number];
  /** Tiempo medio de muerte de las unidades caídas (0 si no hubo bajas). */
  avgDeathTime: [number, number];
}

export interface CompareSideStd {
  damage: number;
  healing: number;
  damageTaken: number;
  dps: number;
  hps: number;
  dtps: number;
  alive: number;
  casts: number;
  survival: number;
  deathTime: number;
  overheal: number;
  shieldAbsorbed: number;
}

export interface CompareSideStats {
  wins: number;
  draws: number;
  winRate: number;
  avgDamage: number;
  avgHealing: number;
  avgDamageTaken: number;
  avgAlive: number;
  avgDps: number;
  avgHps: number;
  avgDtps: number;
  avgCasts: number;
  avgOverheal: number;
  avgShieldAbsorbed: number;
  avgSurvival: number;
  avgDeathTime: number;
  /** Desviación estándar muestral (n−1) por métrica entre semillas. */
  std: CompareSideStd;
}

export interface CompareSignificance {
  /** Partidas con ganador (excluye empates). */
  decisive: number;
  /** Diferencia media de tasa de victoria A − B (victoria A = +1, B = −1, empate = 0). */
  meanDiff: number;
  /** Intervalo de confianza al 95 % (aproximación normal). */
  ci95: [number, number];
  z: number;
  pValue: number;
  /** Prueba aproximada bilateral sobre la diferencia de victorias por semilla. */
  test: string;
  verdict: string;
}

export interface CompareResult {
  iterations: number;
  a: CompareSideStats;
  b: CompareSideStats;
  matches: CompareMatch[];
  significance: CompareSignificance;
  config: { mode: GameMode; mapId: string; maxDuration: number; baseSeed: number; objective?: ObjectiveKind; autopilot?: boolean };
}

export interface CompareOptions {
  mode: GameMode;
  mapId: string;
  teams: { a: Build[]; b: Build[] };
  iterations?: number;
  maxDuration?: number;
  baseSeed?: number;
  objective?: ObjectiveKind;
  objectiveTarget?: number;
  /** Comportamientos por ranura: si se indican, ambos bandos usan el autopiloto táctico. */
  behaviors?: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] };
  /** Escuadrones y ciclos de kiteo por bando. */
  squads?: { a?: SquadConfig[]; b?: SquadConfig[] };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Simula una partida IA vs IA de forma síncrona y devuelve el resultado y las métricas agregadas. */
export function simulateAiMatch(opts: { mode: GameMode; mapId: string; teams: { a: Build[]; b: Build[] }; maxDuration: number; seed: number; objective?: ObjectiveKind; objectiveTarget?: number; behaviors?: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] }; squads?: { a?: SquadConfig[]; b?: SquadConfig[] } }): CompareMatch {
  const world = new World({
    mode: opts.mode, mapId: opts.mapId, seed: opts.seed, maxDuration: opts.maxDuration,
    teams: { a: JSON.parse(JSON.stringify(opts.teams.a)) as Build[], b: JSON.parse(JSON.stringify(opts.teams.b)) as Build[] },
    ...(opts.objective ? { objective: opts.objective, objectiveTarget: opts.objectiveTarget } : {}),
    ...(opts.behaviors ? { behaviors: JSON.parse(JSON.stringify(opts.behaviors)) } : {}),
    ...(opts.squads ? { squads: JSON.parse(JSON.stringify(opts.squads)) } : {}),
  });
  const useAutopilot = !!opts.behaviors;
  const aiA = useAutopilot ? new AutopilotController(0, world) : new AIController(0, world, { difficulty: 'normal' });
  const aiB = useAutopilot ? new AutopilotController(1, world) : new AIController(1, world, { difficulty: 'normal' });
  const maxSteps = Math.ceil((opts.maxDuration + 2) / 0.05);
  let steps = 0;
  while (!world.result && steps < maxSteps) {
    aiA.tick();
    aiB.tick();
    world.step(0.05);
    steps++;
  }
  if (!world.result) {
    // Salvaguarda: si no terminó por tiempo por algún motivo, se cierra como empate por tiempo.
    world.log('Límite de simulación alcanzado.', undefined, 'system');
  }
  const res: MatchResult = world.result ?? { winner: null, reason: 'timeout', score: [world.aliveOn(0), world.aliveOn(1)], duration: world.time };
  const duration = Math.max(0.1, res.duration);
  const agg = (team: 0 | 1) => {
    let damage = 0, healing = 0, damageTaken = 0, alive = 0, overheal = 0, shieldAbsorbed = 0, casts = 0;
    let aliveTimeSum = 0, deadTimeSum = 0, deadCount = 0, count = 0;
    for (const u of world.units) {
      if (u.team !== team) continue;
      count++;
      damage += u.statsTotals.damageDealt;
      healing += u.statsTotals.healingDone;
      damageTaken += u.statsTotals.damageTaken;
      overheal += u.statsTotals.overheal;
      shieldAbsorbed += u.statsTotals.shieldAbsorbed;
      for (const a of Object.values(u.statsTotals.bySpell)) casts += a.casts;
      if (u.alive) { alive++; aliveTimeSum += duration; }
      else {
        const dt = Math.min(duration, u.deathAt ?? duration);
        deadTimeSum += dt; deadCount++; aliveTimeSum += dt;
      }
    }
    return {
      damage: Math.round(damage), healing: Math.round(healing), damageTaken: Math.round(damageTaken), alive,
      overheal: Math.round(overheal), shieldAbsorbed: Math.round(shieldAbsorbed), casts,
      avgSurvival: count ? aliveTimeSum / count : 0,
      avgDeathTime: deadCount ? deadTimeSum / deadCount : 0,
    };
  };
  const a = agg(0);
  const b = agg(1);
  return {
    seed: opts.seed, winner: res.winner, reason: res.reason, duration: round1(duration), score: res.score,
    damage: [a.damage, b.damage], healing: [a.healing, b.healing], damageTaken: [a.damageTaken, b.damageTaken],
    alive: [a.alive, b.alive], overheal: [a.overheal, b.overheal], shieldAbsorbed: [a.shieldAbsorbed, b.shieldAbsorbed],
    casts: [a.casts, b.casts],
    avgSurvival: [round1(a.avgSurvival), round1(b.avgSurvival)],
    avgDeathTime: [round1(a.avgDeathTime), round1(b.avgDeathTime)],
  };
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : 0);
const sampleStd = (xs: number[]): number => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  const variance = xs.reduce((s, v) => s + (v - m) * (v - m), 0) / (xs.length - 1);
  return Math.sqrt(Math.max(0, variance));
};

/** Aproximación de la función de error de Abramowitz–Stegun (precisión ~1e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}
const normalCdf = (z: number): number => 0.5 * (1 + erf(z / Math.SQRT2));

function buildSignificance(matches: CompareMatch[], iterations: number): CompareSignificance {
  const values = matches.map((m) => (m.winner === 0 ? 1 : m.winner === 1 ? -1 : 0));
  const decisive = matches.filter((m) => m.winner !== null).length;
  const meanDiff = mean(values);
  const sd = sampleStd(values);
  const se = iterations > 0 ? sd / Math.sqrt(iterations) : 0;
  const z = se > 1e-12 ? meanDiff / se : 0;
  const pValue = iterations < 2 ? 1 : se > 1e-12 ? Math.max(0, Math.min(1, 2 * (1 - normalCdf(Math.abs(z))))) : (decisive === 0 ? 1 : (meanDiff === 0 ? 1 : 0));
  const half = se > 0 ? 1.96 * se : (decisive > 0 ? Math.abs(meanDiff) : 0);
  const ci95: [number, number] = [Math.max(-1, meanDiff - half), Math.min(1, meanDiff + half)];
  let verdict: string;
  if (decisive === 0) verdict = 'Sin partidas decisivas: todas terminaron en empate.';
  else if (iterations < 2) verdict = 'Muestra insuficiente (1 semilla) para valorar significancia.';
  else if (pValue < 0.05) verdict = 'Ventaja significativa de ' + (meanDiff > 0 ? 'A' : 'B') + ' (p ≈ ' + pValue.toFixed(3) + ').';
  else verdict = 'Diferencia no significativa (p ≈ ' + pValue.toFixed(3) + '); amplía las semillas para más certeza.';
  return {
    decisive, meanDiff: round2(meanDiff), ci95: [round2(ci95[0]), round2(ci95[1])], z: round2(z), pValue: Math.round(pValue * 1000) / 1000,
    test: 'Prueba de significancia aproximada (z bilateral) sobre la diferencia de victorias A−B por semilla (victoria = +1/−1, empate = 0) con IC 95 % normal.',
    verdict,
  };
}

/**
 * Comparador A/B estadístico: enfrenta el equipo A contra el equipo B con la IA
 * normal en varias semillas y resume victorias, daño, curación, daño recibido,
 * DPS/HPS/DTPS, supervivencia, lanzamientos, overheal y escudos con media ±
 * desviación estándar, además de una prueba de significancia aproximada.
 */
export function compareTeams(opts: CompareOptions): CompareResult {
  const iterations = Math.max(1, Math.min(40, opts.iterations ?? 5));
  const maxDuration = opts.maxDuration ?? 120;
  const baseSeed = opts.baseSeed ?? 20261217;
  const matches: CompareMatch[] = [];
  for (let i = 0; i < iterations; i++) {
    matches.push(simulateAiMatch({
      mode: opts.mode, mapId: opts.mapId, teams: opts.teams, maxDuration,
      seed: baseSeed + i * 7919,
      objective: opts.objective, objectiveTarget: opts.objectiveTarget,
      behaviors: opts.behaviors,
      squads: opts.squads,
    }));
  }
  const side = (team: 0 | 1): CompareSideStats => {
    const wins = matches.filter((m) => m.winner === team).length;
    const draws = matches.filter((m) => m.winner === null).length;
    const durations = matches.map((m) => Math.max(0.1, m.duration));
    const damage = matches.map((m) => m.damage[team]);
    const healing = matches.map((m) => m.healing[team]);
    const taken = matches.map((m) => m.damageTaken[team]);
    const alive = matches.map((m) => m.alive[team]);
    const casts = matches.map((m) => m.casts[team]);
    const survival = matches.map((m) => m.avgSurvival[team]);
    const deathTime = matches.map((m) => m.avgDeathTime[team]);
    const overheal = matches.map((m) => m.overheal[team]);
    const shield = matches.map((m) => m.shieldAbsorbed[team]);
    const dps = matches.map((m, i) => m.damage[team] / durations[i]);
    const hps = matches.map((m, i) => m.healing[team] / durations[i]);
    const dtps = matches.map((m, i) => m.damageTaken[team] / durations[i]);
    const std: CompareSideStd = {
      damage: round1(sampleStd(damage)), healing: round1(sampleStd(healing)), damageTaken: round1(sampleStd(taken)),
      dps: round1(sampleStd(dps)), hps: round1(sampleStd(hps)), dtps: round1(sampleStd(dtps)),
      alive: round2(sampleStd(alive)), casts: round1(sampleStd(casts)), survival: round1(sampleStd(survival)),
      deathTime: round1(sampleStd(deathTime)), overheal: round1(sampleStd(overheal)), shieldAbsorbed: round1(sampleStd(shield)),
    };
    return {
      wins, draws, winRate: iterations > 0 ? wins / iterations : 0,
      avgDamage: round1(mean(damage)), avgHealing: round1(mean(healing)), avgDamageTaken: round1(mean(taken)),
      avgAlive: round1(mean(alive)), avgDps: round1(mean(dps)), avgHps: round1(mean(hps)), avgDtps: round1(mean(dtps)),
      avgCasts: round1(mean(casts)), avgOverheal: round1(mean(overheal)), avgShieldAbsorbed: round1(mean(shield)),
      avgSurvival: round1(mean(survival)), avgDeathTime: round1(mean(deathTime)),
      std,
    };
  };
  return {
    iterations, a: side(0), b: side(1), matches,
    significance: buildSignificance(matches, iterations),
    config: { mode: opts.mode, mapId: opts.mapId, maxDuration, baseSeed, ...(opts.objective ? { objective: opts.objective } : {}), ...(opts.behaviors ? { autopilot: true } : {}) },
  };
}

/** Informe CSV del comparador: una fila por semilla más resumen agregado por bando. */
export function compareCsv(res: CompareResult): string {
  const esc = (v: string) => '"' + v.replace(/"/g, '""') + '"';
  const lines = [
    'Tipo;Semilla;Ganador;Motivo;Duracion_s;Score_A;Score_B;Daño_A;Daño_B;Curacion_A;Curacion_B;Daño_recibido_A;Daño_recibido_B;Vivos_A;Vivos_B;DPS_A;DPS_B;HPS_A;HPS_B;DTPS_A;DTPS_B;Lanzamientos_A;Lanzamientos_B;Supervivencia_A;Supervivencia_B;Overheal_A;Overheal_B;Escudos_A;Escudos_B',
  ];
  for (const m of res.matches) {
    const dur = Math.max(0.1, m.duration);
    const dpsA = (m.damage[0] / dur).toFixed(1); const dpsB = (m.damage[1] / dur).toFixed(1);
    const hpsA = (m.healing[0] / dur).toFixed(1); const hpsB = (m.healing[1] / dur).toFixed(1);
    const dtpsA = (m.damageTaken[0] / dur).toFixed(1); const dtpsB = (m.damageTaken[1] / dur).toFixed(1);
    lines.push([
      'Partida', m.seed, m.winner === 0 ? 'A' : m.winner === 1 ? 'B' : 'Empate', m.reason, m.duration.toFixed(1),
      m.score[0], m.score[1], m.damage[0], m.damage[1], m.healing[0], m.healing[1], m.damageTaken[0], m.damageTaken[1],
      m.alive[0], m.alive[1], dpsA, dpsB, hpsA, hpsB, dtpsA, dtpsB, m.casts[0], m.casts[1],
      m.avgSurvival[0], m.avgSurvival[1], m.overheal[0], m.overheal[1], m.shieldAbsorbed[0], m.shieldAbsorbed[1],
    ].join(';'));
  }
  for (const [label, s] of [['Resumen A', res.a], ['Resumen B', res.b]] as const) {
    lines.push([
      label, '', s.wins + ' victorias / ' + s.draws + ' empates', (s.winRate * 100).toFixed(1) + ' %', '', '', '',
      s.avgDamage, '', s.avgHealing, '', s.avgDamageTaken, '', s.avgAlive, '', s.avgDps, '', s.avgHps, '', s.avgDtps, '',
      s.avgCasts, '', s.avgSurvival, '', s.avgOverheal, '', s.avgShieldAbsorbed, '',
    ].join(';'));
  }
  lines.push(['Significancia', esc(res.significance.verdict), 'diff=' + res.significance.meanDiff, 'IC95=' + res.significance.ci95.join('..'), 'z=' + res.significance.z, 'p=' + res.significance.pValue].join(';'));
  return '\uFEFF' + lines.join('\r\n');
}

/** Informe JSON completo del comparador (configuración, agregados, significancia y partidas). */
export function compareReportJson(res: CompareResult): string {
  return JSON.stringify({
    format: 'albion-zvz-compare', version: 2, generatedAt: new Date().toISOString(),
    ...res,
  }, null, 2);
}
