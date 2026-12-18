import { Clock, Download, FileJson, Image as ImageIcon, LogOut, RotateCcw, Skull, Swords, Trophy } from 'lucide-react';
import type { GameRhythm, TeamId } from '../engine/types';
import { battleReport, resultCsv, timelineCsv } from '../engine/report';
import type { World } from '../engine/world';
import { exportBattleSnapshot } from './exportImage';
import { TimelineCharts } from './TimelineCharts';

function downloadText(filename: string, mime: string, content: string): void {
  try {
    const blob = new Blob([content], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch {
    /* sin entorno de descarga */
  }
}

const REASON_LABEL: Record<string, string> = {
  elimination: 'Eliminación total',
  timeout: 'Tiempo agotado',
  surrender: 'Rendición',
  points: 'Puntuación de captura',
  relic: 'Reliquia entregada',
};

export function ResultPanel({ world, localTeam, onExit, onRematch, rematchLabel = 'Revancha', rhythm = 'realtime', matchLabel, opponentLabel }: { world: World; localTeam: TeamId; onExit: () => void; onRematch?: () => void; rematchLabel?: string; rhythm?: GameRhythm; matchLabel?: string; opponentLabel?: string }) {
  const result = world.result;
  if (!result) return null;
  const won = result.winner === localTeam;
  const draw = result.winner === null;
  const rows = world.playerSummaries().slice().sort((a, b) => b.damage - a.damage);
  const title = draw ? 'Empate' : won ? '¡Victoria!' : 'Derrota';
  const objectiveScore = result.objectiveScore ?? (world.objective !== 'elimination' ? world.objectiveScore() : undefined);
  const objectiveWin = (result.reason === 'points' || result.reason === 'relic') && objectiveScore;
  const subtitle = draw ? 'Ninguno de los dos equipos logró imponerse.'
    : won ? (objectiveWin ? 'Tu equipo alcanzó la puntuación objetivo.' : 'Tu equipo controla el campo de batalla.')
      : (objectiveWin ? 'El equipo rival alcanzó la puntuación objetivo.' : 'El equipo rival se impuso esta vez.');
  const bossEncounter = world.units.some((u) => u.isBoss);
  const slug = 'albion-zvz-' + world.mode + '-' + world.map.id + '-' + world.initialSetup.seed;
  const downloadReplay = () => {
    const payload = {
      format: 'albion-zvz-replay', version: 1,
      name: matchLabel ?? (world.mode + ' · ' + world.map.name),
      savedAt: new Date().toISOString(),
      setup: { ...world.initialSetup, rhythm, matchLabel, opponentLabel },
      commands: world.recordedCommands,
      result: world.result,
    };
    downloadText(slug + '-replay.json', 'application/json', JSON.stringify(payload, null, 2));
  };
  const downloadCsv = () => downloadText(slug + '-resultado.csv', 'text/csv', resultCsv(world));
  const downloadReport = () => downloadText(slug + '-informe.json', 'application/json', JSON.stringify(battleReport(world, { rhythm, localTeam, matchLabel, opponentLabel }), null, 2));
  return (
    <div className="modal-backdrop result-backdrop" role="dialog" aria-modal="true">
      <div className={'modal result-modal ' + (draw ? 'draw' : won ? 'win' : 'lose')}>
        <div className="result-banner">
          <div className="result-icon">{draw ? <Swords size={34} /> : won ? <Trophy size={34} /> : <Skull size={34} />}</div>
          <div className="result-kicker">{matchLabel ?? (bossEncounter ? 'Encuentro PvE' : world.mode)} · {world.map.name}{world.objective !== 'elimination' ? ' · ' + world.objectiveLabel() : ''}</div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
          <div className="result-meta">
            <span>Marcador <strong>{result.score[0]} – {result.score[1]}</strong></span>
            {objectiveScore && <span>{world.objective === 'points' ? 'Puntos' : 'Reliquias'} <strong>{objectiveScore[0]} – {objectiveScore[1]}{world.objective === 'points' ? ' / ' + world.objectiveTarget : ''}</strong></span>}
            <span><Clock size={13} /> Duración <strong>{Math.floor(result.duration / 60)}:{String(Math.floor(result.duration % 60)).padStart(2, '0')}</strong></span>
            <span>Motivo <strong>{REASON_LABEL[result.reason] ?? result.reason}</strong></span>
          </div>
        </div>
        <div className="result-table-wrap">
          <table className="result-table">
            <thead>
              <tr><th>Equipo</th><th>Unidad</th><th>Daño</th><th>Curación</th><th>Daño recibido</th><th>Bajas</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={r.team === localTeam ? 'mine' : 'enemy'}>
                  <td><span className={'team-tag ' + (r.team === 0 ? 'blue' : 'red')}>{r.team === 0 ? 'Azul' : 'Rojo'}</span></td>
                  <td>{r.name}</td>
                  <td>{r.damage.toLocaleString('es-ES')}</td>
                  <td>{r.healing.toLocaleString('es-ES')}</td>
                  <td>{r.damageTaken.toLocaleString('es-ES')}</td>
                  <td>{r.kills}</td>
                  <td>{r.alive ? 'Viva (' + Math.round(r.hp) + ')' : 'Eliminada'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="result-timeline">
          <div className="result-timeline-head">
            <span>Línea de tiempo de la batalla</span>
            <button type="button" className="btn tiny ghost" onClick={() => downloadText(slug + '-linea-tiempo.csv', 'text/csv', timelineCsv(world))} title="Descargar las series temporales por equipo en CSV">CSV de línea de tiempo</button>
          </div>
          <TimelineCharts world={world} />
        </div>
        {bossEncounter && (
          <div className="result-boss-note">{won ? '¡Jefe derrotado!' : draw ? 'El jefe resistió el tiempo límite.' : 'El jefe de Albion se impuso al equipo.'} · {world.units.filter((u) => u.isBoss).map((u) => u.build.name ?? 'Jefe').join(', ')}</div>
        )}
        <div className="result-actions">
          {onRematch && <button type="button" className="btn primary" onClick={onRematch}><RotateCcw size={15} /> {rematchLabel}</button>}
          <button type="button" className="btn ghost" onClick={downloadReplay} title="Descargar la partida en JSON para reproducirla o compartirla"><Download size={15} /> Descargar replay</button>
          <button type="button" className="btn ghost" onClick={downloadCsv} title="Exportar la tabla de resultados en CSV (incluye objetivo, bajas y resultado)"><FileJson size={15} /> Exportar CSV</button>
          <button type="button" className="btn ghost" onClick={downloadReport} title="Informe JSON con resultado, resumen, línea de tiempo y mapa de calor"><FileJson size={15} /> Informe JSON</button>
          <button type="button" className="btn ghost" onClick={() => exportBattleSnapshot(world, 'off')} title="Descargar una captura PNG cenital del mapa y el resultado"><ImageIcon size={15} /> Exportar imagen</button>
          <button type="button" className="btn ghost" onClick={onExit}><LogOut size={15} /> Volver al menú</button>
        </div>
      </div>
    </div>
  );
}
