import { AIController } from './ai';
import type { Build, GameMode, MatchResult } from './types';
import { World } from './world';

export interface CompareMatch {
  seed: number;
  winner: 0 | 1 | null;
  duration: number;
  score: [number, number];
  damage: [number, number];
  healing: [number, number];
  alive: [number, number];
}

export interface CompareSideStats {
  wins: number;
  draws: number;
  avgDamage: number;
  avgHealing: number;
  avgDamageTaken: number;
  avgAlive: number;
}

export interface CompareResult {
  iterations: number;
  a: CompareSideStats;
  b: CompareSideStats;
  matches: CompareMatch[];
}

export interface CompareOptions {
  mode: GameMode;
  mapId: string;
  teams: { a: Build[]; b: Build[] };
  iterations?: number;
  maxDuration?: number;
  baseSeed?: number;
}

/** Simula una partida IA vs IA de forma síncrona y devuelve el resultado y las métricas agregadas. */
export function simulateAiMatch(opts: { mode: GameMode; mapId: string; teams: { a: Build[]; b: Build[] }; maxDuration: number; seed: number }): CompareMatch {
  const world = new World({
    mode: opts.mode, mapId: opts.mapId, seed: opts.seed, maxDuration: opts.maxDuration,
    teams: { a: JSON.parse(JSON.stringify(opts.teams.a)) as Build[], b: JSON.parse(JSON.stringify(opts.teams.b)) as Build[] },
  });
  const aiA = new AIController(0, world, { difficulty: 'normal' });
  const aiB = new AIController(1, world, { difficulty: 'normal' });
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
  const summaries = world.playerSummaries();
  const res: MatchResult = world.result ?? { winner: null, reason: 'timeout', score: [world.aliveOn(0), world.aliveOn(1)], duration: world.time };
  const agg = (team: 0 | 1) => {
    const rows = summaries.filter((r) => r.team === team);
    return {
      damage: Math.round(rows.reduce((s, r) => s + r.damage, 0)),
      healing: Math.round(rows.reduce((s, r) => s + r.healing, 0)),
      alive: rows.filter((r) => r.alive).length,
    };
  };
  const a = agg(0);
  const b = agg(1);
  return { seed: opts.seed, winner: res.winner, duration: Math.round(res.duration * 10) / 10, score: res.score, damage: [a.damage, b.damage], healing: [a.healing, b.healing], alive: [a.alive, b.alive] };
}

/**
 * Comparador A/B: enfrenta el equipo A contra el equipo B con la IA normal en
 * varias semillas y resume victorias, daño, curación y supervivientes medios.
 */
export function compareTeams(opts: CompareOptions): CompareResult {
  const iterations = Math.max(1, Math.min(20, opts.iterations ?? 5));
  const maxDuration = opts.maxDuration ?? 120;
  const baseSeed = opts.baseSeed ?? 20261217;
  const matches: CompareMatch[] = [];
  for (let i = 0; i < iterations; i++) {
    matches.push(simulateAiMatch({
      mode: opts.mode, mapId: opts.mapId, teams: opts.teams, maxDuration,
      seed: baseSeed + i * 7919,
    }));
  }
  const avg = (xs: number[]) => Math.round((xs.reduce((s, v) => s + v, 0) / Math.max(1, xs.length)) * 10) / 10;
  const side = (team: 0 | 1): CompareSideStats => ({
    wins: matches.filter((m) => m.winner === team).length,
    draws: matches.filter((m) => m.winner === null).length,
    avgDamage: avg(matches.map((m) => m.damage[team])),
    avgHealing: avg(matches.map((m) => m.healing[team])),
    avgDamageTaken: avg(matches.map((m) => m.damage[1 - team])),
    avgAlive: avg(matches.map((m) => m.alive[team])),
  });
  return { iterations, a: side(0), b: side(1), matches };
}

