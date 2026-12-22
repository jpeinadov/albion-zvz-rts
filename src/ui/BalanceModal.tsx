import { useState } from 'react';
import { Download, FlaskConical, Play, ShieldAlert, X } from 'lucide-react';
import {
  formatBalanceReport, formatBossBalanceReport, runBalanceSuite, runBossBalanceAudit,
  type BalanceSuiteReport, type BossBalanceAuditReport, type BossBalanceVerdict,
} from '../engine/balance';

const QUICK = {
  battlesPerMatchup: 1, bossBattles: 1, pvpDuration: 60, bossDuration: 60,
  pvpModes: ['5v5', '10v10', '20v20'] as const, pvpMaps: ['highland-crossing'],
  bossSizes: [20, 10] as const, includeTurns: true, turnBattles: 1, turnDuration: 45,
};
const STANDARD = {
  battlesPerMatchup: 2, bossBattles: 1, pvpDuration: 120, bossDuration: 90,
  pvpModes: ['5v5', '10v10', '20v20'] as const, pvpMaps: ['highland-crossing'],
  bossSizes: [20, 10, 5] as const, includeTurns: true, turnBattles: 1, turnDuration: 60,
};

export function BalanceModal({ onClose }: { onClose: () => void }) {
  const [report, setReport] = useState<BalanceSuiteReport | null>(null);
  const [bossReport, setBossReport] = useState<BossBalanceAuditReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<'quick' | 'standard' | 'boss'>('quick');
  const [error, setError] = useState<string | null>(null);

  const run = (nextScope: 'quick' | 'standard' | 'boss' = scope) => {
    setScope(nextScope);
    setBusy(true);
    setError(null);
    setReport(null);
    setBossReport(null);
    // Deja pintar el estado "Ejecutando…" antes de la batería síncrona.
    window.setTimeout(() => {
      try {
        if (nextScope === 'boss') {
          setBossReport(runBossBalanceAudit({
            bossSizes: [5, 10, 20], battles: 1, maxDuration: 120, controller: 'autopilot',
          }));
          return;
        }
        const opts = nextScope === 'quick' ? QUICK : STANDARD;
        const result = runBalanceSuite({
          ...opts,
          pvpModes: [...opts.pvpModes],
          pvpMaps: [...opts.pvpMaps],
          bossSizes: [...opts.bossSizes],
        });
        setReport(result);
      } catch (e) {
        setError((e as Error).message || 'No se pudo ejecutar la batería.');
      } finally {
        setBusy(false);
      }
    }, 40);
  };

  const activeReport = bossReport ?? report;
  const verdictLabel: Record<BossBalanceVerdict, string> = {
    balanced: 'Equilibrado',
    'too-hard': 'Demasiado difícil',
    'too-easy': 'Demasiado fácil',
    'timeout-heavy': 'Timeouts excesivos',
    invalid: 'Inválido',
  };

  const downloadJson = () => {
    if (!activeReport) return;
    try {
      const blob = new Blob([JSON.stringify(activeReport, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'albion-zvz-' + (bossReport ? 'boss-balance-' : 'balance-') + Date.now() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { /* ignore */ }
  };

  const downloadText = () => {
    if (!activeReport) return;
    try {
      const blob = new Blob([bossReport ? formatBossBalanceReport(bossReport) : formatBalanceReport(report!)], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'albion-zvz-' + (bossReport ? 'boss-balance-' : 'balance-') + Date.now() + '.txt';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { /* ignore */ }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal balance-modal">
        <header className="modal-header">
          <div>
            <h2><FlaskConical size={20} /> Pruebas automáticas de batallas y balance</h2>
            <p>Ejecuta baterías de batallas IA vs IA con semillas deterministas (plantillas ZvZ A/B en 5v5, 10v10 y 20v20, encuentros contra jefes y rondas por turnos con una acción por unidad) y comprueba que terminan sin errores y cómo se reparten victorias, daño y curación.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="balance-body">
          <div className="balance-controls">
            <div className="segmented">
              <button type="button" className={scope === 'quick' ? 'active' : ''} onClick={() => setScope('quick')} disabled={busy}>Rápida (1 semilla · 60 s)</button>
              <button type="button" className={scope === 'standard' ? 'active' : ''} onClick={() => setScope('standard')} disabled={busy}>Estándar (2 semillas · 120 s)</button>
              <button type="button" className={scope === 'boss' ? 'active' : ''} onClick={() => setScope('boss')} disabled={busy}>Jefes (1 semilla · 120 s)</button>
            </div>
            <button type="button" className="btn primary" disabled={busy} onClick={() => run()}>
              <Play size={14} /> {busy ? 'Ejecutando…' : scope === 'boss' ? 'Auditar jefes' : 'Ejecutar batería'}
            </button>
            <span className="muted small">También disponible por consola: <code>npm run sim</code>, <code>npm run sim:quick</code>, <code>npm run sim:full</code>, <code>npm run sim:check</code>, <code>npm run sim:boss</code>.</span>
          </div>
          {error && <div className="notice error">{error}</div>}
          {busy && <div className="balance-running">Simulando batallas… esto puede tardar unos segundos.</div>}
          {!report && !bossReport && !busy && (
            <div className="muted">
              Pulsa <strong>{scope === 'boss' ? 'Auditar jefes' : 'Ejecutar batería'}</strong>.{' '}
              {scope === 'boss'
                ? 'La auditoría de jefes simula los 8 jefes en 5vBoss, 10vBoss y 20vBoss con el equipo recomendado y el autopiloto táctico, separa victorias del jugador, victorias del jefe y timeouts, y marca cada encuentro fuera de la banda objetivo (30–70 % de victorias del jugador y ≤30 % de timeouts).'
                : 'Cada enfrentamiento enfrenta las plantillas ZvZ oficiales (A vs B) con IA normal alternando lados, los 8 jefes en los tamaños indicados y una batalla por turnos; el informe muestra victorias, duración media, daño/curación medios, zonas de aviso generadas, errores y avisos.'}
            </div>
          )}
          {report && (
            <>
              <div className={'balance-summary ' + (report.ok ? 'ok' : 'bad')}>
                {report.ok ? '✓ Batería correcta' : <><ShieldAlert size={14} /> Batería con errores</>} · {report.totals.battles} batallas en {(report.durationMs / 1000).toFixed(2)} s · A {report.totals.winsA} · B {report.totals.winsB} · empates {report.totals.draws} · errores {report.totals.errors} · avisos {report.totals.warnings}
              </div>
              <div className="balance-table-wrap">
                <table className="balance-table">
                  <thead>
                    <tr><th>Encuentro</th><th>Bat.</th><th>A / B / E</th><th>% A</th><th>Dur. media</th><th>Daño A / B</th><th>Cura A / B</th><th>Avisos</th><th>Err.</th></tr>
                  </thead>
                  <tbody>
                    {report.matchups.map((m) => (
                      <tr key={m.id} className={m.errors ? 'row-error' : m.kind}>
                        <td>{m.label}</td>
                        <td>{m.battles}</td>
                        <td>{m.winsA} / {m.winsB} / {m.draws}</td>
                        <td>{m.winRateA} %</td>
                        <td>{m.avgDuration.toFixed(1)} s</td>
                        <td>{Math.round(m.avgDamageA).toLocaleString('es-ES')} / {Math.round(m.avgDamageB).toLocaleString('es-ES')}</td>
                        <td>{Math.round(m.avgHealingA).toLocaleString('es-ES')} / {Math.round(m.avgHealingB).toLocaleString('es-ES')}</td>
                        <td>{m.warnings}</td>
                        <td>{m.errors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.errors.length > 0 && (
                <div className="balance-issues error"><strong>Errores de funcionamiento</strong><ul>{report.errors.slice(0, 12).map((e, i) => <li key={i}>{e}</li>)}</ul></div>
              )}
              {report.warnings.length > 0 && (
                <div className="balance-issues warn"><strong>Avisos de balance</strong><ul>{report.warnings.slice(0, 12).map((w, i) => <li key={i}>{w}</li>)}</ul></div>
              )}
              <div className="balance-legend muted small">
                En PvP, A/B son las plantillas Azul/Roja originales (los lados se alternan entre semillas). En jefes, A = equipo jugador (IA normal) y B = jefe. Las zonas de aviso se cuentan por batalla (telegráfico de habilidades de área enemigas).
              </div>
            </>
          )}
          {bossReport && (
            <>
              <div className={'balance-summary ' + (bossReport.balanced ? 'ok' : 'bad')}>
                {bossReport.balanced ? '✓ Encuentros dentro de la banda objetivo' : <><ShieldAlert size={14} /> Encuentros fuera de la banda objetivo</>} · {bossReport.totals.encounters} encuentros · {bossReport.totals.battles} batallas en {(bossReport.durationMs / 1000).toFixed(2)} s · equilibrados {bossReport.totals.balanced} · demasiado difíciles {bossReport.totals.tooHard} · demasiado fáciles {bossReport.totals.tooEasy} · timeouts excesivos {bossReport.totals.timeoutHeavy}
              </div>
              <div className="balance-table-wrap">
                <table className="balance-table">
                  <thead>
                    <tr><th>Encuentro</th><th>Bat.</th><th>Jug. / Jefe / Timeout</th><th>% jugador</th><th>Vida jefe</th><th>Dur. media</th><th>Estado</th></tr>
                  </thead>
                  <tbody>
                    {bossReport.encounters.map((e) => (
                      <tr key={e.id} className={e.verdict === 'balanced' ? 'boss' : 'row-error'} title={e.reasons.join('; ')}>
                        <td>{e.label}</td>
                        <td>{e.battles}</td>
                        <td>{e.playerWins} / {e.bossWins} / {e.timeouts}</td>
                        <td>{e.playerWinRate} %</td>
                        <td>{e.avgBossHpPct.toFixed(0)} %</td>
                        <td>{e.avgDuration.toFixed(1)} s</td>
                        <td>{verdictLabel[e.verdict]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {bossReport.imbalanceWarnings.length > 0 && (
                <div className="balance-issues warn"><strong>Avisos de equilibrio</strong><ul>{bossReport.imbalanceWarnings.slice(0, 24).map((w, i) => <li key={i}>{w}</li>)}</ul></div>
              )}
              {bossReport.errors.length > 0 && (
                <div className="balance-issues error"><strong>Errores de funcionamiento</strong><ul>{bossReport.errors.slice(0, 12).map((e, i) => <li key={i}>{e}</li>)}</ul></div>
              )}
              <div className="balance-legend muted small">
                Controlador del equipo jugador: autopiloto táctico (igual que la experiencia por defecto). «Jug.» cuenta solo victorias eliminando al jefe; los timeouts se muestran aparte. Banda objetivo: {bossReport.target.minWinRate}–{bossReport.target.maxWinRate} % de victorias del jugador y ≤{bossReport.target.maxTimeoutRate} % de timeouts. Usa <code>npm run sim:boss -- --battles 5</code> para una auditoría más estable.
              </div>
            </>
          )}
        </div>
        <footer className="modal-footer">
          {activeReport && (
            <>
              <button type="button" className="btn ghost small" onClick={downloadJson}><Download size={13} /> Descargar JSON</button>
              <button type="button" className="btn ghost small" onClick={downloadText}><Download size={13} /> Descargar informe</button>
            </>
          )}
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
