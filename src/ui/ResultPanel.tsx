import { Clock, Download, FileJson, LogOut, RotateCcw, Skull, Swords, Trophy } from 'lucide-react';
import type { GameRhythm, TeamId } from '../engine/types';
import { World } from '../engine/world';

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

export function ResultPanel({ world, localTeam, onExit, onRematch, rematchLabel = 'Revancha', rhythm = 'realtime', matchLabel, opponentLabel }: { world: World; localTeam: TeamId; onExit: () => void; onRematch?: () => void; rematchLabel?: string; rhythm?: GameRhythm; matchLabel?: string; opponentLabel?: string }) {
  const result = world.result;
  if (!result) return null;
  const won = result.winner === localTeam;
  const draw = result.winner === null;
  const rows = world.playerSummaries().slice().sort((a, b) => b.damage - a.damage);
  const title = draw ? 'Empate' : won ? '¡Victoria!' : 'Derrota';
  const subtitle = draw ? 'Ninguno de los dos equipos logró imponerse.' : won ? 'Tu equipo controla el campo de batalla.' : 'El equipo rival se impuso esta vez.';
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
  const downloadCsv = () => {
    const esc = (v: string) => '"' + v.replace(/"/g, '""') + '"';
    const lines = ['Equipo;Unidad;Daño infligido;Curación;Daño recibido;Bajas;Estado'];
    for (const r of rows) lines.push([r.team === 0 ? 'Azul' : 'Rojo', esc(r.name), r.damage, r.healing, r.damageTaken, r.kills, r.alive ? 'Viva (' + r.hp + ')' : 'Eliminada'].join(';'));
    downloadText(slug + '-resultado.csv', 'text/csv', '\uFEFF' + lines.join('\r\n'));
  };
  return (
    <div className="modal-backdrop result-backdrop" role="dialog" aria-modal="true">
      <div className={'modal result-modal ' + (draw ? 'draw' : won ? 'win' : 'lose')}>
        <div className="result-banner">
          <div className="result-icon">{draw ? <Swords size={34} /> : won ? <Trophy size={34} /> : <Skull size={34} />}</div>
          <div className="result-kicker">{matchLabel ?? (bossEncounter ? 'Encuentro PvE' : world.mode)} · {world.map.name}</div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
          <div className="result-meta">
            <span>Marcador <strong>{result.score[0]} – {result.score[1]}</strong></span>
            <span><Clock size={13} /> Duración <strong>{Math.floor(result.duration / 60)}:{String(Math.floor(result.duration % 60)).padStart(2, '0')}</strong></span>
            <span>Motivo <strong>{result.reason === 'elimination' ? 'Eliminación total' : result.reason === 'timeout' ? 'Tiempo agotado' : 'Rendición'}</strong></span>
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
        {bossEncounter && (
          <div className="result-boss-note">{won ? '¡Jefe derrotado!' : draw ? 'El jefe resistió el tiempo límite.' : 'El jefe de Albion se impuso al equipo.'} · {world.units.filter((u) => u.isBoss).map((u) => u.build.name ?? 'Jefe').join(', ')}</div>
        )}
        <div className="result-actions">
          {onRematch && <button type="button" className="btn primary" onClick={onRematch}><RotateCcw size={15} /> {rematchLabel}</button>}
          <button type="button" className="btn ghost" onClick={downloadReplay} title="Descargar la partida en JSON para reproducirla o compartirla"><Download size={15} /> Descargar replay</button>
          <button type="button" className="btn ghost" onClick={downloadCsv} title="Exportar la tabla de resultados en CSV"><FileJson size={15} /> Exportar CSV</button>
          <button type="button" className="btn ghost" onClick={onExit}><LogOut size={15} /> Volver al menú</button>
        </div>
      </div>
    </div>
  );
}
