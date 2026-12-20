import { useMemo, useState } from 'react';
import { Download, FileJson, Play, Scale, X } from 'lucide-react';
import type { GameMode, ObjectiveKind, SquadConfig, UnitBehaviorConfig } from '../engine/types';
import type { Build } from '../engine/types';
import { compareCsv, compareReportJson, compareTeams, type CompareResult } from '../engine/compare';
import { ItemIcon } from './icons';
import { MAPS } from '../engine/maps';

interface Props {
  mode: GameMode;
  mapId: string;
  teams: [Build[], Build[]];
  onClose: () => void;
  objective?: ObjectiveKind;
  objectiveTarget?: number;
  behaviors?: [UnitBehaviorConfig[], UnitBehaviorConfig[]] | { a: UnitBehaviorConfig[]; b: UnitBehaviorConfig[] };
  squads?: [SquadConfig[], SquadConfig[]];
}

function pct(part: number, total: number): string {
  return total > 0 ? Math.round((part / total) * 100) + ' %' : '—';
}

const nf = (n: number, digits = 1) => n.toLocaleString('es-ES', { maximumFractionDigits: digits });
const ms = (mean: number, sd: number) => nf(mean) + ' ± ' + nf(sd);

function downloadText(filename: string, mime: string, content: string): void {
  try {
    const blob = new Blob([content], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch { /* sin entorno de descarga */ }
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

export function CompareModal({ mode, mapId, teams, onClose, objective = 'elimination', objectiveTarget, behaviors, squads }: Props) {
  const [iterations, setIterations] = useState(5);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const mapName = useMemo(() => MAPS.find((m) => m.id === mapId)?.name ?? mapId, [mapId]);
  const objectiveName = objective === 'points' ? 'Captura de puntos' : objective === 'relic' ? 'Reliquia' : null;
  const run = () => {
    setBusy(true);
    setResult(null);
    // Deja pintar el estado "Calculando…" antes de la simulación síncrona.
    window.setTimeout(() => {
      try {
        const behaviorOpts = behaviors ? (Array.isArray(behaviors) ? { a: behaviors[0], b: behaviors[1] } : behaviors) : undefined;
        const squadOpts = squads ? { a: squads[0], b: squads[1] } : undefined;
        setResult(compareTeams({ mode, mapId, teams: { a: teams[0], b: teams[1] }, iterations, maxDuration: 120, objective, objectiveTarget, ...(behaviorOpts ? { behaviors: behaviorOpts } : {}), ...(squadOpts ? { squads: squadOpts } : {}) }));
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  const totalWins = result ? result.a.wins + result.b.wins : 0;
  const slug = 'albion-zvz-comparacion-' + mode + '-' + mapId + '-' + (result?.config.baseSeed ?? 0) + '-' + iterations;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal compare-modal">
        <header className="modal-header">
          <div>
            <h2><Scale size={20} /> Comparador A/B de composiciones</h2>
            <p>Enfrenta tus dos equipos con la IA en {mode.replace('v', ' vs ')} · {mapName}{objectiveName ? ' · ' + objectiveName : ''}. Cada semilla ejecuta una batalla de hasta 2 minutos; los equipos no se modifican. El informe incluye medias ± desviación estándar y una prueba de significancia aproximada.{behaviors ? ' Ambos bandos juegan con el autopiloto táctico según los perfiles de comportamiento y el modo Auto/Manual de cada ranura.' : ''}</p>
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
              {[3, 5, 10, 20].map((n) => <button key={n} type="button" className={iterations === n ? 'active' : ''} onClick={() => setIterations(n)}>{n}</button>)}
            </div>
            <button type="button" className="btn primary" disabled={busy || !teams[0].length || !teams[1].length} onClick={run}>
              <Play size={14} /> {busy ? 'Simulando…' : 'Simular A vs B'}
            </button>
            <span className="muted small">{behaviors ? 'Autopiloto táctico (perfiles por ranura) para ambos bandos' : 'IA normal para ambos bandos'} · 120 s por batalla · semillas deterministas</span>
          </div>
          {result && (
            <>
              <div className="compare-scoreboard">
                <div className="compare-side a">
                  <div className="compare-side-name">Equipo A</div>
                  <div className="compare-big">{pct(result.a.wins, result.iterations)}</div>
                  <div className="muted small">{result.a.wins} victorias · {result.a.draws} empates · tasa {nf(result.a.winRate * 100, 1)} %</div>
                  <div className="compare-bar"><span style={{ width: (result.a.wins / result.iterations) * 100 + '%' }} /></div>
                </div>
                <div className="compare-vs">VS<br /><small>{result.iterations} batallas</small></div>
                <div className="compare-side b">
                  <div className="compare-side-name">Equipo B</div>
                  <div className="compare-big">{pct(result.b.wins, result.iterations)}</div>
                  <div className="muted small">{result.b.wins} victorias · {result.b.draws} empates · tasa {nf(result.b.winRate * 100, 1)} %</div>
                  <div className="compare-bar"><span style={{ width: (result.b.wins / result.iterations) * 100 + '%' }} /></div>
                </div>
              </div>
              <div className={'compare-significance' + (result.significance.pValue < 0.05 && result.significance.decisive > 0 && result.iterations >= 2 ? ' significant' : '')}>
                <strong>Significancia aproximada:</strong> {result.significance.verdict}
                <span className="muted small"> Diferencia de victorias A−B {nf(result.significance.meanDiff, 2)} · IC 95 % [{nf(result.significance.ci95[0], 2)}, {nf(result.significance.ci95[1], 2)}] · z = {nf(result.significance.z, 2)} · p ≈ {result.significance.pValue.toFixed(3)} · Partidas decisivas: {result.significance.decisive}/{result.iterations}</span>
                <div className="muted small">{result.significance.test}</div>
              </div>
              <table className="compare-table compare-stats-table">
                <thead><tr><th>Métrica media ± desviación estándar</th><th>A</th><th>B</th></tr></thead>
                <tbody>
                  <tr><td>Daño infligido</td><td>{ms(result.a.avgDamage, result.a.std.damage)}</td><td>{ms(result.b.avgDamage, result.b.std.damage)}</td></tr>
                  <tr><td>DPS (daño / s)</td><td>{ms(result.a.avgDps, result.a.std.dps)}</td><td>{ms(result.b.avgDps, result.b.std.dps)}</td></tr>
                  <tr><td>Curación realizada</td><td>{ms(result.a.avgHealing, result.a.std.healing)}</td><td>{ms(result.b.avgHealing, result.b.std.healing)}</td></tr>
                  <tr><td>HPS (curación / s)</td><td>{ms(result.a.avgHps, result.a.std.hps)}</td><td>{ms(result.b.avgHps, result.b.std.hps)}</td></tr>
                  <tr><td>Daño recibido</td><td>{ms(result.a.avgDamageTaken, result.a.std.damageTaken)}</td><td>{ms(result.b.avgDamageTaken, result.b.std.damageTaken)}</td></tr>
                  <tr><td>DTPS (recibido / s)</td><td>{ms(result.a.avgDtps, result.a.std.dtps)}</td><td>{ms(result.b.avgDtps, result.b.std.dtps)}</td></tr>
                  <tr><td>Unidades vivas al final</td><td>{ms(result.a.avgAlive, result.a.std.alive)}</td><td>{ms(result.b.avgAlive, result.b.std.alive)}</td></tr>
                  <tr><td>Supervivencia media (s)</td><td>{ms(result.a.avgSurvival, result.a.std.survival)}</td><td>{ms(result.b.avgSurvival, result.b.std.survival)}</td></tr>
                  <tr><td>Tiempo medio de muerte (s)</td><td>{ms(result.a.avgDeathTime, result.a.std.deathTime)}</td><td>{ms(result.b.avgDeathTime, result.b.std.deathTime)}</td></tr>
                  <tr><td>Uso de habilidades (lanzamientos)</td><td>{ms(result.a.avgCasts, result.a.std.casts)}</td><td>{ms(result.b.avgCasts, result.b.std.casts)}</td></tr>
                  <tr><td>Overheal</td><td>{ms(result.a.avgOverheal, result.a.std.overheal)}</td><td>{ms(result.b.avgOverheal, result.b.std.overheal)}</td></tr>
                  <tr><td>Escudos absorbidos</td><td>{ms(result.a.avgShieldAbsorbed, result.a.std.shieldAbsorbed)}</td><td>{ms(result.b.avgShieldAbsorbed, result.b.std.shieldAbsorbed)}</td></tr>
                </tbody>
              </table>
              <div className="compare-export">
                <button type="button" className="btn small ghost" onClick={() => downloadText(slug + '.csv', 'text/csv', compareCsv(result))}><Download size={13} /> Exportar CSV</button>
                <button type="button" className="btn small ghost" onClick={() => downloadText(slug + '.json', 'application/json', compareReportJson(result))}><FileJson size={13} /> Exportar informe JSON</button>
                <span className="muted small">El CSV incluye una fila por semilla y el resumen A/B; el JSON añade configuración, desviaciones y significancia.</span>
              </div>
              <div className="compare-matches">
                {result.matches.map((m, i) => (
                  <div key={i} className={'compare-match ' + (m.winner === 0 ? 'a' : m.winner === 1 ? 'b' : 'draw')}>
                    <span>#{i + 1}</span>
                    <strong>{m.winner === 0 ? 'Gana A' : m.winner === 1 ? 'Gana B' : 'Empate'}</strong>
                    <small>{Math.floor(m.duration / 60)}:{String(Math.round(m.duration % 60)).padStart(2, '0')} · {m.score[0]}–{m.score[1]} · daño {m.damage[0].toLocaleString('es-ES')} / {m.damage[1].toLocaleString('es-ES')} · DPS {nf(m.damage[0] / Math.max(0.1, m.duration))} / {nf(m.damage[1] / Math.max(0.1, m.duration))} · lanz. {m.casts[0]} / {m.casts[1]} · {m.reason}</small>
                  </div>
                ))}
              </div>
              {totalWins === 0 && result.iterations > 0 && <div className="notice">Todas las batallas terminaron en empate.</div>}
            </>
          )}
          {!result && <div className="muted small compare-empty">Pulsa «Simular A vs B» para ejecutar el enfrentamiento con IA en ambos lados. Útil para decidir qué composición rinde mejor antes de entrar a un ZvZ: obtendrás medias ± desviación por semilla, DPS/HPS/DTPS, supervivencia, uso de habilidades y una prueba de significancia aproximada.</div>}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
