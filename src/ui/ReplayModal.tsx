import { useRef, useState } from 'react';
import { Download, Film, Play, Trash2, Upload, X } from 'lucide-react';
import type { SavedReplay } from '../engine/storage';
import { deleteSavedReplay, loadSavedReplays, parseReplayJson } from '../engine/storage';
import { MAPS } from '../engine/maps';

function fmtDate(ts: number): string {
  try { return new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

function downloadReplayFile(r: SavedReplay): void {
  try {
    const payload = { format: 'albion-zvz-replay', version: 1, name: r.name, savedAt: new Date(r.savedAt).toISOString(), setup: r.setup, commands: r.commands, result: r.result };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'albion-zvz-replay-' + r.setup.mode + '-' + r.setup.seed + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch { /* ignore */ }
}

export function ReplayModal({ onPlay, onClose }: { onPlay: (replay: SavedReplay) => void; onClose: () => void }) {
  const [replays, setReplays] = useState<SavedReplay[]>(() => loadSavedReplays());
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const remove = (id: string) => { deleteSavedReplay(id); setReplays(loadSavedReplays()); };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const replay = parseReplayJson(text);
      onPlay(replay);
      onClose();
    } catch (e) {
      setError((e as Error).message || 'No se pudo importar el replay.');
    }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal replay-modal">
        <header className="modal-header">
          <div><h2><Film size={20} /> Replays y partidas guardadas</h2><p>Las partidas locales se graban automáticamente (semilla + órdenes). Reproducirlas vuelve a ejecutar exactamente la misma simulación.</p></div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="library-body">
          <div className="replay-import-row">
            <button type="button" className="btn small" onClick={() => fileRef.current?.click()}><Upload size={13} /> Importar replay JSON</button>
            <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
            <span className="muted small">Sube un archivo exportado desde esta app o desde la pantalla de resultados.</span>
          </div>
          {error && <div className="notice error">{error}</div>}
          {replays.length === 0 && <div className="muted">Aún no hay replays guardados. Termina una batalla local contra la IA y aparecerá aquí.</div>}
          {replays.map((r) => {
            const mapName = MAPS.find((m) => m.id === r.setup.mapId)?.name ?? r.setup.mapId;
            const boss = r.setup.mobs?.b?.[0]?.bossId;
            const objective = r.setup.objective === 'points' ? 'captura de puntos' : r.setup.objective === 'relic' ? 'reliquia' : null;
            const res = r.result ? (r.result.winner === 0 ? 'Victoria Azul' : r.result.winner === 1 ? 'Victoria Roja' : 'Empate') : null;
            const objScore = r.result?.objectiveScore;
            return (
              <div key={r.id} className="library-row">
                <div className="library-row-info">
                  <strong>{r.name}</strong>
                  <div className="replay-row-meta">
                    <span>{r.setup.mode}{objective ? ' · ' + objective : ''}{boss ? ' · jefe ' + boss : ''} · {mapName} · {r.setup.rhythm === 'turns' ? 'por turnos' : 'tiempo real'}</span>
                    <span>{r.commands.length} órdenes · semilla {String(r.setup.seed).slice(-6)} · {fmtDate(r.savedAt)}</span>
                    {res && r.result && <span>· {res}{objScore ? ' (objetivo ' + objScore[0] + '–' + objScore[1] + ')' : ''} ({Math.floor(r.result.duration / 60)}:{String(Math.floor(r.result.duration % 60)).padStart(2, '0')})</span>}
                  </div>
                </div>
                <div className="library-row-actions">
                  <button type="button" className="btn small primary" onClick={() => { onPlay(r); onClose(); }}><Play size={13} /> Ver replay</button>
                  <button type="button" className="btn small ghost icon-btn" title="Descargar JSON" aria-label={'Descargar ' + r.name} onClick={() => downloadReplayFile(r)}><Download size={14} /></button>
                  <button type="button" className="btn small ghost icon-btn" title="Eliminar" aria-label={'Eliminar ' + r.name} onClick={() => remove(r.id)}><Trash2 size={14} /></button>
                </div>
              </div>
            );
          })}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
