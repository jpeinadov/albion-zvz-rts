import { useMemo, useState } from 'react';
import { Play, Scale, X } from 'lucide-react';
import type { GameMode } from '../engine/types';
import type { Build } from '../engine/types';
import { compareTeams, type CompareResult } from '../engine/compare';
import { ItemIcon } from './icons';
import { MAPS } from '../engine/maps';

interface Props {
  mode: GameMode;
  mapId: string;
  teams: [Build[], Build[]];
  onClose: () => void;
}

function pct(part: number, total: number): string {
  return total > 0 ? Math.round((part / total) * 100) + ' %' : '—';
}

function TeamStrip({ builds, label }: { builds: Build[]; label: string }) {
  return (
    <div className="compare-team-strip">
      <span className="compare-team-label">{label}</span>
      <div className="library-row-icons">
        {builds.slice(0, 10).map((b, i) => <ItemIcon key={i} id={b.weapon} size={28} />)}
        {builds.length > 10 && <small>+{builds.length - 10}</small>}
      </div>
    </div>
  );
}

export function CompareModal({ mode, mapId, teams, onClose }: Props) {
  const [iterations, setIterations] = useState(5);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const mapName = useMemo(() => MAPS.find((m) => m.id === mapId)?.name ?? mapId, [mapId]);
  const run = () => {
    setBusy(true);
    setResult(null);
    // Deja pintar el estado "Calculando…" antes de la simulación síncrona.
    window.setTimeout(() => {
      try {
        setResult(compareTeams({ mode, mapId, teams: { a: teams[0], b: teams[1] }, iterations, maxDuration: 120 }));
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  const totalWins = result ? result.a.wins + result.b.wins : 0;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal compare-modal">
        <header className="modal-header">
          <div>
            <h2><Scale size={20} /> Comparador A/B de composiciones</h2>
            <p>Enfrenta tus dos equipos con la IA en {mode.replace('v', ' vs ')} · {mapName}. Cada semilla ejecuta una batalla de hasta 2 minutos; los equipos no se modifican.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="compare-body">
          <div className="compare-teams">
            <TeamStrip builds={teams[0]} label={'A · Azul (' + teams[0].length + ')'} />
            <TeamStrip builds={teams[1]} label={'B · Rojo (' + teams[1].length + ')'} />
          </div>
          <div className="compare-controls">
            <span className="config-label">Semillas</span>
            <div className="segmented">
              {[3, 5, 10].map((n) => <button key={n} type="button" className={iterations === n ? 'active' : ''} onClick={() => setIterations(n)}>{n}</button>)}
            </div>
            <button type="button" className="btn primary" disabled={busy || !teams[0].length || !teams[1].length} onClick={run}>
              <Play size={14} /> {busy ? 'Simulando…' : 'Simular A vs B'}
            </button>
            <span className="muted small">IA normal para ambos bandos · 120 s por batalla · semillas deterministas</span>
          </div>
          {result && (
            <>
              <div className="compare-scoreboard">
                <div className="compare-side a">
                  <div className="compare-side-name">Equipo A</div>
                  <div className="compare-big">{pct(result.a.wins, result.iterations)}</div>
                  <div className="muted small">{result.a.wins} victorias · {result.a.draws} empates</div>
                  <div className="compare-bar"><span style={{ width: (result.a.wins / result.iterations) * 100 + '%' }} /></div>
                </div>
                <div className="compare-vs">VS<br /><small>{result.iterations} batallas</small></div>
                <div className="compare-side b">
                  <div className="compare-side-name">Equipo B</div>
                  <div className="compare-big">{pct(result.b.wins, result.iterations)}</div>
                  <div className="muted small">{result.b.wins} victorias · {result.b.draws} empates</div>
                  <div className="compare-bar"><span style={{ width: (result.b.wins / result.iterations) * 100 + '%' }} /></div>
                </div>
              </div>
              <table className="compare-table">
                <thead><tr><th>Métrica media</th><th>A</th><th>B</th></tr></thead>
                <tbody>
                  <tr><td>Daño infligido</td><td>{result.a.avgDamage.toLocaleString('es-ES')}</td><td>{result.b.avgDamage.toLocaleString('es-ES')}</td></tr>
                  <tr><td>Curación realizada</td><td>{result.a.avgHealing.toLocaleString('es-ES')}</td><td>{result.b.avgHealing.toLocaleString('es-ES')}</td></tr>
                  <tr><td>Daño recibido</td><td>{result.a.avgDamageTaken.toLocaleString('es-ES')}</td><td>{result.b.avgDamageTaken.toLocaleString('es-ES')}</td></tr>
                  <tr><td>Unidades vivas al final</td><td>{result.a.avgAlive}</td><td>{result.b.avgAlive}</td></tr>
                </tbody>
              </table>
              <div className="compare-matches">
                {result.matches.map((m, i) => (
                  <div key={i} className={'compare-match ' + (m.winner === 0 ? 'a' : m.winner === 1 ? 'b' : 'draw')}>
                    <span>#{i + 1}</span>
                    <strong>{m.winner === 0 ? 'Gana A' : m.winner === 1 ? 'Gana B' : 'Empate'}</strong>
                    <small>{Math.floor(m.duration / 60)}:{String(Math.round(m.duration % 60)).padStart(2, '0')} · {m.score[0]}–{m.score[1]} · daño {m.damage[0].toLocaleString('es-ES')} / {m.damage[1].toLocaleString('es-ES')}</small>
                  </div>
                ))}
              </div>
              {totalWins === 0 && result.iterations > 0 && <div className="notice">Todas las batallas terminaron en empate.</div>}
            </>
          )}
          {!result && <div className="muted small compare-empty">Pulsa «Simular A vs B» para ejecutar el enfrentamiento con IA en ambos lados. Útil para decidir qué composición rinde mejor antes de entrar a un ZvZ.</div>}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
