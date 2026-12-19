import { useState } from 'react';
import { Bot, Check, Copy, Plus, Trash2, X } from 'lucide-react';
import {
  BEHAVIOR_ABILITY_KEYS, BEHAVIOR_METRICS, BEHAVIOR_OPS, BEHAVIOR_POSITIONINGS,
  BEHAVIOR_ROLES, PRIORITIES, STANCES, behaviorLabel, builtinBehaviorProfiles, cloneBehaviorProfile,
  newCustomBehaviorProfile, priorityLabel, validateBehaviorProfile,
} from '../engine/behavior';
import { deleteCustomBehavior, loadCustomBehaviors, saveCustomBehavior } from '../engine/storage';
import type { AbilityKey, BehaviorCondition, BehaviorMetric, BehaviorProfile, BehaviorRule, BehaviorRuleAction } from '../engine/types';

const ABILITY_LABELS: Record<AbilityKey, string> = {
  q: 'Q', w: 'W', e: 'E', head: 'D (casco)', armor: 'R (pecho)', shoes: 'F (botas)', potion: '1 (poción)',
};

const NUMERIC_FIELDS: Array<{ key: 'potionHpPct' | 'retreatHpPct' | 'healThresholdPct' | 'healCriticalPct' | 'minEnemiesForAoe' | 'kiteRangePct'; label: string; min: number; max: number; step: number; suffix?: string }> = [
  { key: 'potionHpPct', label: 'Poción si vida ≤', min: 0, max: 100, step: 1, suffix: '%' },
  { key: 'retreatHpPct', label: 'Retirada si vida <', min: 0, max: 100, step: 1, suffix: '%' },
  { key: 'healThresholdPct', label: 'Curar aliados si vida <', min: 0, max: 100, step: 1, suffix: '%' },
  { key: 'healCriticalPct', label: 'Cura crítica si vida <', min: 0, max: 100, step: 1, suffix: '%' },
  { key: 'kiteRangePct', label: 'Kiteo (retroceso) al', min: 0, max: 100, step: 5, suffix: '% del alcance' },
  { key: 'minEnemiesForAoe', label: 'Mín. enemigos para AoE', min: 1, max: 10, step: 1 },
];

const RULE_ACTION_FIELDS: Array<{ key: keyof BehaviorRuleAction; label: string }> = [
  { key: 'retreatHpPct', label: 'Retirada si vida <' },
  { key: 'potionHpPct', label: 'Poción si vida ≤' },
  { key: 'healThresholdPct', label: 'Curar si vida <' },
  { key: 'minEnemiesForAoe', label: 'Mín. enemigos AoE' },
  { key: 'kiteRangePct', label: 'Kiteo (%)' },
];

function updateRuleAction(action: BehaviorRuleAction, key: keyof BehaviorRuleAction, value: string | boolean | undefined): BehaviorRuleAction {
  const next: BehaviorRuleAction = { ...action };
  if (value === undefined || value === '') { delete (next as any)[key]; return next; }
  if (key === 'retreatHpPct' || key === 'potionHpPct' || key === 'healThresholdPct') {
    next[key] = Math.max(0, Math.min(100, Number(value)));
  } else if (key === 'minEnemiesForAoe') {
    next.minEnemiesForAoe = Math.max(1, Math.min(10, Math.round(Number(value) || 1)));
  } else if (key === 'kiteRangePct') {
    next.kiteRangePct = Math.max(0, Math.min(100, Number(value)));
  } else if (key === 'stance') {
    next.stance = value as any;
  } else if (key === 'priority') {
    next.priority = value as any;
  } else if (key === 'positioning') {
    next.positioning = value as any;
  } else if (key === 'useAbilities' || key === 'dodgeTelegraphs') {
    next[key] = value === 'true' ? true : value === 'false' ? false : undefined;
  }
  return next;
}

export function BehaviorProfilesModal({ onClose, onProfileSaved, initialProfileId }: {
  onClose: () => void;
  onProfileSaved?: (profile: BehaviorProfile) => void;
  initialProfileId?: string;
}) {
  const [customs, setCustoms] = useState<BehaviorProfile[]>(() => loadCustomBehaviors());
  const builtins = builtinBehaviorProfiles();
  const all = [...builtins, ...customs];
  const initial = all.find((p) => p.id === initialProfileId) ?? customs[0] ?? builtins[0];
  const [selectedId, setSelectedId] = useState(initial?.id ?? 'tank');
  const [draft, setDraft] = useState<BehaviorProfile>(() => cloneBehaviorProfile(initial ?? builtins[0]));
  const [isNew, setIsNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedBuiltin = !!draft.builtin && !isNew;
  const list = isNew
    ? [...builtins, { ...draft, name: draft.name + ' (sin guardar)' }, ...customs]
    : [...builtins, ...customs];

  const select = (profile: BehaviorProfile) => {
    setSelectedId(profile.id);
    setDraft(cloneBehaviorProfile(profile));
    setIsNew(false);
    setError(null);
    setNotice(null);
  };
  const patch = (partial: Partial<BehaviorProfile>) => { setDraft((d) => ({ ...d, ...partial })); setError(null); };
  const patchAbility = (key: AbilityKey) => {
    setDraft((d) => ({ ...d, abilityKeys: { ...d.abilityKeys, [key]: !d.abilityKeys[key] } }));
  };
  const startNew = () => {
    const p = newCustomBehaviorProfile();
    setDraft(p);
    setSelectedId(p.id);
    setIsNew(true);
    setError(null);
    setNotice(null);
  };
  const duplicate = () => {
    const p = newCustomBehaviorProfile(draft);
    setDraft(p);
    setSelectedId(p.id);
    setIsNew(true);
    setError(null);
    setNotice(null);
  };
  const save = () => {
    const errors = validateBehaviorProfile({ ...draft, builtin: false });
    if (errors.length) { setError(errors[0]); return; }
    const saved = saveCustomBehavior({ ...draft, builtin: false });
    if (!saved) { setError('No se pudo guardar el perfil (localStorage no disponible o datos inválidos).'); return; }
    setCustoms(loadCustomBehaviors());
    setSelectedId(saved.id);
    setDraft(cloneBehaviorProfile(saved));
    setIsNew(false);
    setError(null);
    setNotice('Perfil «' + saved.name + '» guardado. Se aplicará a las ranuras que lo usen.');
    onProfileSaved?.(saved);
  };
  const remove = () => {
    if (isNew) { select(customs[0] ?? builtins[0]); return; }
    if (!draft.id.startsWith('custom:')) return;
    deleteCustomBehavior(draft.id);
    const nextCustoms = loadCustomBehaviors();
    setCustoms(nextCustoms);
    const fallback = nextCustoms[0] ?? builtins[0];
    select(fallback);
    setNotice('Perfil personalizado eliminado.');
  };
  const addRule = () => {
    const rule: BehaviorRule = {
      id: 'rule:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      label: 'Nueva regla',
      enabled: true,
      condition: { metric: 'selfHpPct', op: '<', value: 35 },
      action: { stance: 'hold' },
    };
    patch({ rules: [...draft.rules, rule] });
  };
  const patchRule = (index: number, fn: (rule: BehaviorRule) => BehaviorRule) => {
    patch({ rules: draft.rules.map((r, i) => (i === index ? fn(r) : r)) });
  };
  const patchCondition = (index: number, partial: Partial<BehaviorCondition>) => {
    patchRule(index, (r) => {
      const condition: BehaviorCondition = { ...r.condition, ...partial };
      if (condition.metric === 'enemiesInRange' || condition.metric === 'alliesInRange') {
        if (!condition.range) condition.range = 8;
      } else {
        delete condition.range;
      }
      return { ...r, condition };
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal behavior-modal">
        <header className="modal-header">
          <div>
            <h2><Bot size={20} /> Perfiles de comportamiento</h2>
            <p>Programa cómo juegan las unidades en modo <strong>Auto</strong>: perfiles integrados por rol, perfiles personalizados con reglas avanzadas (por vida, energía, tiempo o enemigos) y asignación por ranura. También puedes cambiar el perfil de una unidad en mitad de la batalla.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="behavior-modal-body">
          <aside className="behavior-list">
            <div className="behavior-list-head">
              <strong>Perfiles</strong>
              <button type="button" className="btn tiny primary" onClick={startNew}><Plus size={12} /> Nuevo</button>
            </div>
            <div className="behavior-profile-list">
              <div className="behavior-group-label">Integrados</div>
              {list.filter((p) => p.builtin).map((p) => (
                <button key={p.id} type="button" className={'behavior-profile-item' + (selectedId === p.id && !isNew ? ' active' : '')} onClick={() => { const src = all.find((x) => x.id === p.id); if (src) select(src); }}>
                  <span>{p.name}</span><small>{behaviorLabel(p.role)}</small>
                </button>
              ))}
              <div className="behavior-group-label">Personalizados</div>
              {list.filter((p) => !p.builtin).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={'behavior-profile-item' + ((isNew && p.id === draft.id) || (!isNew && selectedId === p.id) ? ' active' : '')}
                  onClick={() => {
                    if (isNew && p.id === draft.id) return;
                    const src = customs.find((x) => x.id === p.id);
                    if (src) select(src);
                  }}
                >
                  <span>{p.name}{isNew && p.id === draft.id ? ' · borrador' : ''}</span><small>{p.role ? behaviorLabel(p.role) : ''} · {p.rules.length} regla(s)</small>
                </button>
              ))}
              {customs.length === 0 && !isNew && <div className="muted small pad">Aún no hay perfiles personalizados. Duplica uno integrado o crea uno nuevo.</div>}
            </div>
          </aside>
          <section className="behavior-editor">
            <div className="behavior-editor-top">
              <span className={'behavior-badge ' + (selectedBuiltin ? 'builtin' : 'custom')}>{selectedBuiltin ? 'Perfil integrado (solo lectura)' : 'Perfil personalizado editable'}</span>
              <div className="row gap">
                <button type="button" className="btn tiny ghost" onClick={duplicate}><Copy size={12} /> Duplicar como personalizado</button>
                {!selectedBuiltin && <button type="button" className="btn tiny ghost" onClick={remove}><Trash2 size={12} /> {isNew ? 'Descartar' : 'Eliminar'}</button>}
              </div>
            </div>
            {error && <div className="notice error">{error}</div>}
            {notice && <div className="notice ok">{notice}</div>}
            <fieldset className="behavior-fields" disabled={selectedBuiltin}>
              <legend>Datos básicos</legend>
              <div className="behavior-field-grid">
                <label className="field"><span>Nombre</span><input aria-label="Nombre del perfil" value={draft.name} maxLength={64} onChange={(e) => patch({ name: e.target.value })} /></label>
                <label className="field"><span>Rol base</span>
                  <select aria-label="Rol base" value={draft.role} onChange={(e) => patch({ role: e.target.value as BehaviorProfile['role'] })}>
                    {BEHAVIOR_ROLES.map((r) => <option key={r} value={r}>{behaviorLabel(r)}</option>)}
                  </select>
                </label>
                <label className="field"><span>Postura</span>
                  <select aria-label="Postura base" value={draft.stance} onChange={(e) => patch({ stance: e.target.value as BehaviorProfile['stance'] })}>
                    {STANCES.map((s) => <option key={s} value={s}>{behaviorLabel(s)}</option>)}
                  </select>
                </label>
                <label className="field"><span>Prioridad de objetivo</span>
                  <select aria-label="Prioridad base" value={draft.priority} onChange={(e) => patch({ priority: e.target.value as BehaviorProfile['priority'] })}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
                  </select>
                </label>
                <label className="field"><span>Posicionamiento</span>
                  <select aria-label="Posicionamiento base" value={draft.positioning} onChange={(e) => patch({ positioning: e.target.value as BehaviorProfile['positioning'] })}>
                    {BEHAVIOR_POSITIONINGS.map((p) => <option key={p} value={p}>{behaviorLabel(p)}</option>)}
                  </select>
                </label>
              </div>
              <div className="behavior-field-grid compact">
                {NUMERIC_FIELDS.map((f) => (
                  <label key={f.key} className="field"><span>{f.label}{f.suffix ? ' (' + f.suffix + ')' : ''}</span>
                    <input type="number" min={f.min} max={f.max} step={f.step} aria-label={f.label} value={draft[f.key]} onChange={(e) => patch({ [f.key]: Math.max(f.min, Math.min(f.max, Number(e.target.value) || 0)) } as any)} />
                  </label>
                ))}
              </div>
              <div className="behavior-toggles">
                <label className="check-row"><input type="checkbox" checked={draft.useAbilities} onChange={(e) => patch({ useAbilities: e.target.checked })} /> <span>Usar habilidades automáticamente</span></label>
                <label className="check-row"><input type="checkbox" checked={draft.dodgeTelegraphs} onChange={(e) => patch({ dodgeTelegraphs: e.target.checked })} /> <span>Esquivar zonas de aviso enemigas (telegraphs)</span></label>
              </div>
              <div className="behavior-abilities">
                <span className="config-label">Ranuras de habilidad permitidas</span>
                <div className="behavior-ability-grid">
                  {BEHAVIOR_ABILITY_KEYS.map((k) => (
                    <label key={k} className="check-row"><input type="checkbox" checked={draft.abilityKeys[k]} onChange={() => patchAbility(k)} /> <span>{ABILITY_LABELS[k]}</span></label>
                  ))}
                </div>
              </div>
            </fieldset>
            <div className="behavior-rules">
              <div className="behavior-rules-head">
                <div><strong>Reglas avanzadas</strong><span className="muted small"> Se evalúan en orden sobre el perfil base; si se cumplen, sobrescriben los campos indicados.</span></div>
                <button type="button" className="btn tiny primary behavior-rule-add" onClick={addRule} disabled={selectedBuiltin}><Plus size={12} /> Añadir regla</button>
              </div>
              {draft.rules.length === 0 && <div className="muted small">Sin reglas: el perfil usa siempre su comportamiento base.</div>}
              {draft.rules.map((rule, index) => (
                <div key={rule.id} className={'behavior-rule' + (rule.enabled ? '' : ' disabled')}>
                  <div className="behavior-rule-head">
                    <label className="check-row"><input type="checkbox" checked={rule.enabled} onChange={(e) => patchRule(index, (r) => ({ ...r, enabled: e.target.checked }))} /> <span>Activa</span></label>
                    <input className="behavior-rule-label" aria-label={'Etiqueta de la regla ' + (index + 1)} value={rule.label} onChange={(e) => patchRule(index, (r) => ({ ...r, label: e.target.value }))} />
                    <button type="button" className="btn tiny ghost icon-btn" aria-label={'Eliminar regla ' + (index + 1)} title="Eliminar regla" disabled={selectedBuiltin} onClick={() => patch({ rules: draft.rules.filter((_, i) => i !== index) })}><Trash2 size={12} /></button>
                  </div>
                  <div className="behavior-rule-grid">
                    <label className="field"><span>Si</span>
                      <select aria-label={'Condición de la regla ' + (index + 1)} value={rule.condition.metric} onChange={(e) => patchCondition(index, { metric: e.target.value as BehaviorMetric })}>
                        {BEHAVIOR_METRICS.map((m) => <option key={m} value={m}>{behaviorLabel(m)}</option>)}
                      </select>
                    </label>
                    {(rule.condition.metric === 'enemiesInRange' || rule.condition.metric === 'alliesInRange') && (
                      <label className="field"><span>Radio (m)</span>
                        <input type="number" min={0.5} max={60} step={0.5} aria-label={'Radio de la regla ' + (index + 1)} value={rule.condition.range ?? 8} onChange={(e) => patchCondition(index, { range: Math.max(0.5, Math.min(60, Number(e.target.value) || 8)) })} />
                      </label>
                    )}
                    <label className="field"><span>Operador</span>
                      <select aria-label={'Operador de la regla ' + (index + 1)} value={rule.condition.op} onChange={(e) => patchCondition(index, { op: e.target.value as BehaviorCondition['op'] })}>
                        {BEHAVIOR_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
                      </select>
                    </label>
                    {rule.condition.metric !== 'always' && (
                      <label className="field"><span>Valor</span>
                        <input type="number" step="any" aria-label={'Valor de la regla ' + (index + 1)} value={rule.condition.value} onChange={(e) => patchCondition(index, { value: Number(e.target.value) || 0 })} />
                      </label>
                    )}
                  </div>
                  <div className="behavior-rule-grid actions">
                    <label className="field"><span>Cambiar postura a</span>
                      <select aria-label={'Acción postura de la regla ' + (index + 1)} value={rule.action.stance ?? ''} onChange={(e) => patchRule(index, (r) => ({ ...r, action: updateRuleAction(r.action, 'stance', e.target.value) }))}>
                        <option value="">Sin cambio</option>
                        {STANCES.map((s) => <option key={s} value={s}>{behaviorLabel(s)}</option>)}
                      </select>
                    </label>
                    <label className="field"><span>Cambiar prioridad a</span>
                      <select aria-label={'Acción prioridad de la regla ' + (index + 1)} value={rule.action.priority ?? ''} onChange={(e) => patchRule(index, (r) => ({ ...r, action: updateRuleAction(r.action, 'priority', e.target.value) }))}>
                        <option value="">Sin cambio</option>
                        {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
                      </select>
                    </label>
                    <label className="field"><span>Cambiar posición a</span>
                      <select aria-label={'Acción posición de la regla ' + (index + 1)} value={rule.action.positioning ?? ''} onChange={(e) => patchRule(index, (r) => ({ ...r, action: updateRuleAction(r.action, 'positioning', e.target.value) }))}>
                        <option value="">Sin cambio</option>
                        {BEHAVIOR_POSITIONINGS.map((p) => <option key={p} value={p}>{behaviorLabel(p)}</option>)}
                      </select>
                    </label>
                    <label className="field"><span>Habilidades</span>
                      <select aria-label={'Acción habilidades de la regla ' + (index + 1)} value={rule.action.useAbilities === undefined ? '' : String(rule.action.useAbilities)} onChange={(e) => patchRule(index, (r) => ({ ...r, action: updateRuleAction(r.action, 'useAbilities', e.target.value) }))}>
                        <option value="">Sin cambio</option><option value="true">Usar habilidades</option><option value="false">No usar habilidades</option>
                      </select>
                    </label>
                    <label className="field"><span>Esquivar telegraphs</span>
                      <select aria-label={'Acción esquiva de la regla ' + (index + 1)} value={rule.action.dodgeTelegraphs === undefined ? '' : String(rule.action.dodgeTelegraphs)} onChange={(e) => patchRule(index, (r) => ({ ...r, action: updateRuleAction(r.action, 'dodgeTelegraphs', e.target.value) }))}>
                        <option value="">Sin cambio</option><option value="true">Sí</option><option value="false">No</option>
                      </select>
                    </label>
                    {RULE_ACTION_FIELDS.map((f) => (
                      <label key={f.key} className="field"><span>{f.label}</span>
                        <input type="number" min={f.key === 'minEnemiesForAoe' ? 1 : 0} max={f.key === 'minEnemiesForAoe' ? 10 : 100} step={1} aria-label={f.label + ' de la regla ' + (index + 1)} value={(rule.action[f.key] as number | undefined) ?? ''} placeholder="Sin cambio" onChange={(e) => patchRule(index, (r) => ({ ...r, action: updateRuleAction(r.action, f.key, e.target.value) }))} />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
        <footer className="modal-footer">
          <span className="muted small">Los perfiles integrados no se modifican; duplícalos o crea nuevos. Los perfiles personalizados se guardan en este navegador y viajan con los equipos guardados y los replays.</span>
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
          <button type="button" className="btn primary behavior-save" onClick={save} disabled={selectedBuiltin} title={selectedBuiltin ? 'Duplica el perfil para editarlo' : 'Guardar perfil personalizado'}><Check size={15} /> {isNew ? 'Guardar perfil' : 'Guardar cambios'}</button>
        </footer>
      </div>
    </div>
  );
}
