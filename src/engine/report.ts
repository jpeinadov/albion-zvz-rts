import { TIMELINE_STEP, type World } from './world';
import type { GameRhythm, TeamId } from './types';

export interface BattleReportOptions {
  rhythm?: GameRhythm;
  localTeam?: TeamId;
  matchLabel?: string;
  opponentLabel?: string;
}

/** Informe JSON completo de la batalla: resultado, resumen, línea de tiempo, eventos y heatmap. */
export function battleReport(world: World, opts: BattleReportOptions = {}): Record<string, unknown> {
  const result = world.result;
  const rows = world.battleSummary();
  return {
    format: 'albion-zvz-report',
    version: 2,
    generatedAt: new Date().toISOString(),
    match: {
      label: opts.matchLabel ?? (world.mode + ' · ' + world.map.name),
      opponent: opts.opponentLabel,
      rhythm: opts.rhythm,
      localTeam: opts.localTeam,
      mode: world.mode,
      mapId: world.map.id,
      mapName: world.map.name,
      seed: world.initialSetup.seed,
      objective: world.objective,
      objectiveLabel: world.objectiveLabel(),
      objectiveTarget: world.objective !== 'elimination' ? world.objectiveTarget : undefined,
    },
    setup: world.initialSetup,
    result: result ? { ...result } : null,
    objectiveScore: world.objectiveScore() ?? null,
    summary: rows,
    timeline: {
      samplingSeconds: TIMELINE_STEP,
      samples: world.timelineSamples,
      events: world.timelineEvents,
    },
    heatmap: world.heatmapData(),
  };
}

/** CSV de resultados por jugador (incluye la puntuación de objetivo si el modo la usa). */
export function resultCsv(world: World): string {
  const esc = (v: string) => '"' + v.replace(/"/g, '""') + '"';
  const rows = world.playerSummaries().slice().sort((a, b) => b.damage - a.damage);
  const score = world.objectiveScore();
  const objectiveText = score ? world.objectiveLabel() + ' ' + score[0] + '–' + score[1] : 'Eliminación';
  const lines = ['Equipo;Unidad;Daño infligido;Curación;Daño recibido;Bajas;Estado;Objetivo'];
  for (const r of rows) {
    lines.push([
      r.team === 0 ? 'Azul' : 'Rojo', esc(r.name), r.damage, r.healing, r.damageTaken, r.kills,
      r.alive ? 'Viva (' + r.hp + ')' : 'Eliminada', esc(objectiveText),
    ].join(';'));
  }
  const res = world.result;
  if (res) lines.push(['Resultado', res.winner === null ? 'Empate' : res.winner === 0 ? 'Victoria Azul' : 'Victoria Roja', res.reason, res.duration.toFixed(1), '', '', '', esc(objectiveText)].join(';'));
  return '\uFEFF' + lines.join('\r\n');
}

/** CSV de la línea de tiempo agregada por equipo (un punto por muestra). */
export function timelineCsv(world: World): string {
  const lines = ['Tiempo_s;Equipo;Vivos;Salud;Salud_max;Daño;Curación;Daño_recibido;Overheal;Escudos;Objetivo'];
  for (const s of world.timelineSamples) {
    for (const team of [0, 1] as const) {
      const t = s.teams[team];
      lines.push([s.t.toFixed(2), team === 0 ? 'Azul' : 'Rojo', t.alive, t.hp, t.maxHp, t.damage, t.healing, t.damageTaken, t.overheal, t.shieldAbsorbed, t.objective].join(';'));
    }
  }
  return '\uFEFF' + lines.join('\r\n');
}
