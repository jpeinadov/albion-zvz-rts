import { useState } from 'react';
import { Check, Shield, X } from 'lucide-react';
import { cloneSquadConfigs, sanitizeSquadConfigs, SQUAD_IDS } from '../engine/squad';
import type { AbilityKey, SquadConfig } from '../engine/types';

const KEY_LABELS: Record<AbilityKey, string> = {
  q: 'Q', w: 'W', e: 'E', head: 'D (casco)', armor: 'R (pecho)', shoes: 'F (botas)', potion: '1 (poción)',
};

export function SquadConfigModal({ squads, sideLabel, onSave, onClose }: {
  squads: SquadConfig[];
  sideLabel: string;
  onSave: (squads: SquadConfig[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<SquadConfig[]>(() => cloneSquadConfigs(sanitizeSquadConfigs(squads)));
  const [selectedId, setSelectedId] = useState('1');
  const selected = draft.find((s) => s.id === selectedId) ?? draft[0];

  const patchCycle = (id: string, partial: Partial<SquadConfig['kiteCycle']>) => {
    setDraft((list) => list.map((s) => (s.id === id ? { ...s, kiteCycle: { ...s.kiteCycle, ...partial } } : s)));
  };
  const patchSquad = (id: string, partial: Partial<SquadConfig>) => {
    setDraft((list) => list.map((s) => (s.id === id ? { ...s, ...partial } : s)));
  };
  const toggleKey = (id: string, key: AbilityKey) => {
    const cur = selected.kiteCycle.coreKeys;
    const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
    patchCycle(id, { coreKeys: next.length ? next : [key] });
  };
  const save = () => {
    onSave(sanitizeSquadConfigs(draft));
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal squad-modal">
        <header className="modal-header">
          <div>
            <h2><Shield size={20} /> Escuadrones y ciclo de kiteo</h2>
            <p>{sideLabel}: divide el equipo en hasta 4 escuadrones con centro, líder y ciclo <strong>Cargar → Retirar/Reagrupar → Cargar</strong> según el porcentaje de habilidades clave listas (cooldowns). Todo se guarda con el equipo y los replays.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="squad-modal-body">
          <aside className="squad-tabs" aria-label="Escuadrones">
            {SQUAD_IDS.map((id) => {
              const s = draft.find((x) => x.id === id)!;
              return (
                <button key={id} type="button" className={'squad-tab' + (selectedId === id ? ' active' : '')} onClick={() => setSelectedId(id)}>
                  <strong>{s.name}</strong>
                  <small>Escuadrón {id} · {s.kiteCycle.enabled ? 'kiteo activo' : 'kiteo desactivado'}</small>
                </button>
              );
            })}
          </aside>
          <section className="squad-editor">
            <div className="behavior-field-grid">
              <label className="field"><span>Nombre del escuadrón</span>
                <input aria-label="Nombre del escuadrón" maxLength={48} value={selected.name} onChange={(e) => patchSquad(selected.id, { name: e.target.value })} />
              </label>
            </div>
            <div className="behavior-toggles">
              <label className="check-row">
                <input type="checkbox" checked={selected.kiteCycle.enabled} onChange={(e) => patchCycle(selected.id, { enabled: e.target.checked })} />
                <span>Activar ciclo de kiteo por cooldowns</span>
              </label>
            </div>
            <div className="behavior-field-grid compact">
              <label className="field"><span>Retirarse si listas &lt; (% )</span>
                <input type="number" min={0} max={100} step={1} aria-label="Umbral de retirada (%)" value={selected.kiteCycle.retreatBelowPct} onChange={(e) => patchCycle(selected.id, { retreatBelowPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
              </label>
              <label className="field"><span>Volver a cargar si listas ≥ (%)</span>
                <input type="number" min={0} max={100} step={1} aria-label="Umbral de carga (%)" value={selected.kiteCycle.engageAbovePct} onChange={(e) => patchCycle(selected.id, { engageAbovePct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
              </label>
              <label className="field"><span>Agrupados mínimos para cargar (%)</span>
                <input type="number" min={0} max={100} step={1} aria-label="Porcentaje agrupado para cargar" value={selected.kiteCycle.regroupPct} onChange={(e) => patchCycle(selected.id, { regroupPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
              </label>
              <label className="field"><span>Radio de reagrupamiento (m)</span>
                <input type="number" min={1} max={30} step={0.5} aria-label="Radio de reagrupamiento" value={selected.kiteCycle.rallyRadius} onChange={(e) => patchCycle(selected.id, { rallyRadius: Math.max(1, Math.min(30, Number(e.target.value) || 6)) })} />
              </label>
              <label className="field"><span>Tiempo máx. reagrupando (s, 0 = sin límite)</span>
                <input type="number" min={0} max={180} step={1} aria-label="Tiempo máximo reagrupando" value={selected.kiteCycle.maxRetreatSec} onChange={(e) => patchCycle(selected.id, { maxRetreatSec: Math.max(0, Math.min(180, Number(e.target.value) || 0)) })} />
              </label>
            </div>
            <div className="behavior-abilities">
              <span className="config-label">Habilidades clave del ciclo (cooldowns monitorizados)</span>
              <div className="behavior-ability-grid">
                {(Object.keys(KEY_LABELS) as AbilityKey[]).map((k) => (
                  <label key={k} className="check-row">
                    <input type="checkbox" checked={selected.kiteCycle.coreKeys.includes(k)} onChange={() => toggleKey(selected.id, k)} />
                    <span>{KEY_LABELS[k]}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="manual-callout">
              <strong>Cómo funciona:</strong> cuando el % de habilidades clave listas del escuadrón cae por debajo del umbral de retirada, todas sus unidades en Auto dan unos pasos atrás juntas hacia un punto fijo cercano (2–3,5 m detrás del centro) y esperan sin lanzar habilidades. Cuando recuperan el umbral de carga y al menos el % agrupado está dentro del radio del líder (o vence el tiempo máximo), todo el escuadrón vuelve a cargar a la vez sin tener que recorrer una gran distancia. Puedes cambiarlo por escuadrón y ver la vida y el estado de los escuadrones azules (izquierda) y rojos (derecha) en la barra superior de la batalla.
            </div>
          </section>
        </div>
        <footer className="modal-footer">
          <span className="muted small">Asigna cada ranura a un escuadrón y su ancla en la tarjeta del equipo. Los escuadrones se guardan con el equipo, replays y salas online.</span>
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn primary squad-save" onClick={save}><Check size={15} /> Guardar escuadrones</button>
        </footer>
      </div>
    </div>
  );
}
