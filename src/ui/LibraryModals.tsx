import { useState } from 'react';
import { BookMarked, Check, Trash2, X } from 'lucide-react';
import type { Build } from '../engine/types';
import { deleteSavedBuild, deleteSavedTeam, fitSavedTeam, loadSavedBuilds, loadSavedTeams, type SavedBuild, type SavedTeam } from '../engine/storage';
import { ItemIcon } from './icons';

function fmtDate(ts: number): string {
  try { return new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

/** Modal pequeño para pedir un nombre y guardar en la biblioteca local. */
export function SaveNameModal({ title, placeholder, initial = '', onSave, onClose }: { title: string; placeholder: string; initial?: string; onSave: (name: string) => string | null; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const value = name.trim() || initial || placeholder;
    const err = onSave(value);
    if (err) setError(err);
    else onClose();
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal library-modal small-modal">
        <header className="modal-header">
          <div><h2><BookMarked size={19} /> {title}</h2><p>Se guarda en este navegador (localStorage) y se revalida al cargarlo.</p></div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="library-body">
          <label className="field"><span>Nombre</span>
            <input autoFocus value={name} maxLength={48} placeholder={placeholder} onChange={(e) => { setName(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
          </label>
          {error && <div className="notice error">{error}</div>}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn primary" onClick={submit}><Check size={15} /> Guardar</button>
        </footer>
      </div>
    </div>
  );
}

export function TeamLibraryModal({ count, current, onLoad, onClose }: { count: number; current: Build[]; onLoad: (builds: Build[], saved: SavedTeam, notice: string | null) => void; onClose: () => void }) {
  const [teams, setTeams] = useState<SavedTeam[]>(() => loadSavedTeams());
  const remove = (id: string) => { deleteSavedTeam(id); setTeams(loadSavedTeams()); };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal library-modal">
        <header className="modal-header">
          <div><h2><BookMarked size={19} /> Equipos guardados</h2><p>Biblioteca local de composiciones. Elige una para cargarla en este lado ({count} ranuras).</p></div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="library-body">
          {teams.length === 0 && <div className="muted">Todavía no hay equipos guardados. Usa «Guardar equipo» en la sala de preparación.</div>}
          {teams.map((t) => (
            <div key={t.id} className="library-row">
              <div className="library-row-info">
                <strong>{t.name}</strong>
                <small>{t.builds.length} builds · {t.mode} · {fmtDate(t.savedAt)}</small>
              </div>
              <div className="library-row-icons">
                {t.builds.slice(0, 6).map((b, i) => <ItemIcon key={i} id={b.weapon} size={26} />)}
              </div>
              <div className="library-row-actions">
                <button type="button" className="btn small primary" onClick={() => { const fit = fitSavedTeam(t, count, current); onLoad(fit.builds, t, fit.notice); onClose(); }}>Cargar</button>
                <button type="button" className="btn small ghost icon-btn" title="Eliminar" aria-label={'Eliminar ' + t.name} onClick={() => remove(t.id)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}

export function BuildLibraryModal({ onLoad, onClose }: { onLoad: (build: Build, saved: SavedBuild) => void; onClose: () => void }) {
  const [items, setItems] = useState<SavedBuild[]>(() => loadSavedBuilds());
  const remove = (id: string) => { deleteSavedBuild(id); setItems(loadSavedBuilds()); };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal library-modal">
        <header className="modal-header">
          <div><h2><BookMarked size={19} /> Bibliotecas de builds</h2><p>Builds T7 guardadas en este navegador. Se revalidan al cargarlas en el editor.</p></div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="library-body">
          {items.length === 0 && <div className="muted">Aún no has guardado builds. Ajusta una en el editor y pulsa «Guardar build».</div>}
          {items.map((b) => (
            <div key={b.id} className="library-row">
              <div className="library-row-info">
                <strong>{b.name}</strong>
                <small>{b.build.weapon} · {fmtDate(b.savedAt)}</small>
              </div>
              <div className="library-row-icons">
                <ItemIcon id={b.build.weapon} size={30} />
                <ItemIcon id={b.build.armor} size={22} />
                <ItemIcon id={b.build.head} size={22} />
                <ItemIcon id={b.build.shoes} size={22} />
              </div>
              <div className="library-row-actions">
                <button type="button" className="btn small primary" onClick={() => { onLoad(b.build, b); onClose(); }}>Cargar</button>
                <button type="button" className="btn small ghost icon-btn" title="Eliminar" aria-label={'Eliminar ' + b.name} onClick={() => remove(b.id)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}

