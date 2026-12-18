import { useMemo, useState } from 'react';
import { BookMarked, Check, FolderOpen, Save, Sparkles, X } from 'lucide-react';
import { saveBuildToLibrary } from '../engine/storage';
import { BuildLibraryModal, SaveNameModal } from './LibraryModals';
import { CommunityBuildsModal } from './CommunityBuildsModal';
import { BuildCodeModal } from './BuildCodeModal';
import { branchLabel, items, spellName } from '../data';
import { armorPassiveGroups, chooseItem, validateBuild } from '../engine/builds';
import { computeBuildStats, type BuiltLoadout } from '../engine/stats';
import { previewSpell, getSpell } from '../engine/spellmath';
import type { AbilityKey, Build, BuildAbilities } from '../engine/types';
import { ItemIcon, SpellIcon, SupportBadge } from './icons';

type PickSlot = 'weapon' | 'offhand' | 'head' | 'armor' | 'shoes' | 'cape' | 'potion' | 'food';

const SLOT_LABELS: Record<PickSlot, string> = {
  weapon: 'Arma', offhand: 'Mano secundaria', head: 'Cabeza', armor: 'Pecho', shoes: 'Botas',
  cape: 'Capa', potion: 'Poción', food: 'Comida',
};

function cleanDesc(text: string): string {
  return text
    .replace(/\[\/?[^\]]+\]/g, '')
    .replace(/\$\$?[^$]+\$/g, '…')
    .replace(/\{\d+\}/g, '…')
    .replace(/\s+/g, ' ')
    .trim();
}

function optionLabel(id: string): string {
  const it = items.weapons[id] ?? items.offhands[id] ?? items.heads[id] ?? items.armors[id] ?? items.shoes[id] ?? items.capes[id] ?? items.potions[id] ?? items.foods[id];
  if (!it) return id;
  return (it.artifact ? '✦ ' : '') + it.names.es;
}

function abilityTile(spellId: string | null, selected: boolean, onSelect: () => void, keyLabel?: string) {
  const sp = getSpell(spellId);
  if (!sp || !spellId) return null;
  return (
    <button
      type="button"
      key={spellId}
      className={'ability-tile' + (selected ? ' selected' : '')}
      onClick={onSelect}
      title={cleanDesc(sp.desc?.es || sp.desc?.en || spellName(spellId))}
    >
      <SpellIcon spellId={spellId} uisprite={sp.uisprite} size={38} />
      <span className="ability-tile-text">
        <span className="ability-tile-name">{keyLabel ? keyLabel + ' · ' : ''}{sp.name.es}</span>
        <span className="ability-tile-desc">{cleanDesc(sp.desc?.es || sp.desc?.en || '—').slice(0, 92) || '—'}</span>
      </span>
      <SupportBadge level={sp.support === 'full' ? 'full' : sp.support} compact />
    </button>
  );
}

export function StatsBlock({ loadout }: { loadout: BuiltLoadout | null }) {
  if (!loadout) return <div className="muted">Completa los objetos para calcular las estadísticas.</div>;
  const s = loadout.stats;
  const rows: Array<[string, string]> = [
    ['Salud máxima', Math.round(s.maxHealth).toLocaleString('es-ES')],
    ['Energía máxima', Math.round(s.maxEnergy).toLocaleString('es-ES')],
    ['Armadura / Res. mágica', Math.round(s.armor) + ' / ' + Math.round(s.magicResistance)],
    ['Resistencia a CC', Math.round(s.ccResistance).toLocaleString('es-ES') + ' pts'],
    ['Regeneración (salud / energía)', s.healthRegen.toFixed(1) + ' / ' + s.energyRegen.toFixed(1) + ' por s'],
    ['Autoataque', Math.round(s.attackDamage) + ' · ' + s.attackSpeed.toFixed(2) + '/s · ' + s.attackRange + ' m'],
    ['Velocidad de movimiento', s.moveSpeed.toFixed(2) + ' m/s'],
    ['Poder de habilidad del arma', s.abilityPowerWeapon + ' · ' + s.itemPowerWeapon + ' IP'],
    ['Reducción de enfriamiento', (s.cooldownReduction * 100).toFixed(1) + '%'],
    ['Bonus de habilidad físico / mágico', '+' + Math.round(s.physicalAbilityBonus * 100) + '% / +' + Math.round(s.magicAbilityBonus * 100) + '%'],
    ['Daño de ataque físico / mágico', '+' + Math.round(s.physicalAttackBonus * 100) + '% / +' + Math.round(s.magicAttackBonus * 100) + '%'],
    ['Curación realizada', '+' + Math.round(s.healingDealtBonus * 100) + '%'],
    ['Defensa vs jugadores (reducción)', s.bonusDefensePvP > 0 ? (s.bonusDefensePvP * 100).toFixed(1) + '%' : '0%'],
  ];
  return (
    <div className="stats-grid">
      {rows.map(([k, v]) => (
        <div className="stats-row" key={k}><span>{k}</span><strong>{v}</strong></div>
      ))}
      <div className="stats-row"><span>Clase de armadura</span><strong>{({ cloth: 'Tela', leather: 'Cuero', plate: 'Placas', none: '—' } as Record<string, string>)[s.armorClass] ?? s.armorClass}</strong></div>
    </div>
  );
}

export function BuildEditor({ build, onChange, onClose, title = 'Editor de build' }: { build: Build; onChange: (b: Build) => void; onClose: () => void; title?: string }) {
  const [draft, setDraft] = useState<Build>(() => JSON.parse(JSON.stringify(build)));
  const [previewId, setPreviewId] = useState<string | null>(draft.abilities.e);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [libNotice, setLibNotice] = useState<string | null>(null);
  const issues = useMemo(() => validateBuild(draft), [draft]);
  const errors = issues.filter((i) => i.level === 'error');
  const loadout = useMemo<BuiltLoadout | null>(() => {
    try { return computeBuildStats(draft); } catch { return null; }
  }, [draft]);
  const weapon = items.weapons[draft.weapon];
  const head = items.heads[draft.head];
  const armor = items.armors[draft.armor];
  const shoes = items.shoes[draft.shoes];
  const groups = armorPassiveGroups(draft.armor);
  const previewSource = previewId ? findSpellSource(loadout, previewId, draft) : null;
  const preview = previewId && previewSource ? previewSpell(previewId, previewSource, loadout?.stats) : null;

  const setSlot = (slot: PickSlot, value: string | null) => {
    const next = chooseItem(draft, slot, value);
    setDraft(next);
  };
  const setAbility = (key: keyof BuildAbilities, value: string | null) => {
    setDraft((d) => ({ ...d, abilities: { ...d.abilities, [key]: value } }));
  };

  const select = (slot: PickSlot, value: string, options: string[], grouped?: boolean) => (
    <div className="slot-row" key={slot}>
      <div className="slot-current">
        <ItemIcon id={value} size={46} />
        <div>
          <div className="slot-name">{SLOT_LABELS[slot]}</div>
          <div className="slot-value">{value ? optionLabel(value) : 'Sin objeto'}</div>
        </div>
      </div>
      <select
        className="select"
        value={value ?? ''}
        onChange={(e) => setSlot(slot, e.target.value || null)}
        disabled={slot === 'offhand' && !!weapon?.twoHanded}
        aria-label={SLOT_LABELS[slot]}
      >
        {slot === 'offhand' && <option value="">Sin mano secundaria</option>}
        {slot === 'offhand' && weapon?.twoHanded && <option value="">No disponible (arma a dos manos)</option>}
        {options.map((id) => <option key={id} value={id}>{optionLabel(id)}</option>)}
      </select>
    </div>
  );

  const weaponIds = useMemo(() => {
    const byBranch = new Map<string, string[]>();
    for (const w of Object.values(items.weapons)) {
      if (!byBranch.has(w.branch)) byBranch.set(w.branch, []);
      byBranch.get(w.branch)!.push(w.id);
    }
    return [...byBranch.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([branch, ids]) => ({ branch, ids: ids.sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')) }));
  }, []);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal build-editor">
        <header className="modal-header">
          <div>
            <h2>{title}</h2>
            <p>Equipo T7 · Enchantment 0 · Calidad Normal · Objetos y hechizos importados de ao-bin-dumps</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="editor-body">
          <div className="editor-col equipment-col">
            <h3>Equipo</h3>
            <div className="slot-row">
              <div className="slot-current">
                <ItemIcon id={draft.weapon} size={46} />
                <div>
                  <div className="slot-name">Arma{draft.abilities.q ? ' · Q ' + (getSpell(draft.abilities.q)?.name.es ?? '') : ''}</div>
                  <div className="slot-value">{weapon ? weapon.names.es : draft.weapon}</div>
                </div>
              </div>
              <select
                className="select"
                value={draft.weapon}
                onChange={(e) => setSlot('weapon', e.target.value)}
                aria-label="Arma"
              >
                {weaponIds.map((g) => (
                  <optgroup key={g.branch} label={branchLabel(g.branch)}>
                    {g.ids.map((id) => <option key={id} value={id}>{optionLabel(id)}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            {select('offhand', draft.offhand ?? '', Object.keys(items.offhands).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            {select('head', draft.head, Object.keys(items.heads).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            {select('armor', draft.armor, Object.keys(items.armors).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            {select('shoes', draft.shoes, Object.keys(items.shoes).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            {select('cape', draft.cape, Object.keys(items.capes).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            {select('potion', draft.potion, Object.keys(items.potions).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            {select('food', draft.food, Object.keys(items.foods).sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'es')))}
            <div className="editor-tip">
              <strong>Reglas de ranura:</strong> las armas a dos manos bloquean la mano secundaria (el objeto se descarta al cambiar). El pecho aporta armadura, resistencia mágica y resistencia a CC; cabeza, pecho y botas aportan salud y energía.
            </div>
          </div>

          <div className="editor-col abilities-col">
            <h3><Sparkles size={15} /> Habilidades del arma</h3>
            <div className="ability-section">
              <div className="ability-label">Q — ranura 1</div>
              <div className="ability-list">{(weapon?.crafts.q ?? []).map((id) => abilityTile(id, draft.abilities.q === id, () => { setAbility('q', id); setPreviewId(id); }))}</div>
            </div>
            <div className="ability-section">
              <div className="ability-label">W — ranura 2 {draft.abilities.w === null ? <em>(vacía)</em> : null}</div>
              <div className="ability-list">
                {(weapon?.crafts.w ?? []).map((id) => abilityTile(id, draft.abilities.w === id, () => { setAbility('w', id); setPreviewId(id); }))}
              </div>
            </div>
            <div className="ability-section">
              <div className="ability-label">E — habilidad de arma</div>
              <div className="ability-list">{(weapon?.crafts.e ?? []).map((id) => abilityTile(id, draft.abilities.e === id, () => { setAbility('e', id); setPreviewId(id); }))}</div>
            </div>
            <div className="ability-section">
              <div className="ability-label">Pasiva del arma</div>
              <div className="ability-list">{(weapon?.crafts.passive ?? []).map((id) => abilityTile(id, draft.abilities.passive === id, () => { setAbility('passive', id); setPreviewId(id); }))}</div>
            </div>

            <h3>Armadura</h3>
            <div className="ability-row-2">
              <div>
                <div className="ability-label">Cabeza — activa</div>
                <div className="ability-list compact">{(head?.crafts?.active ?? []).map((id) => abilityTile(id, draft.abilities.headActive === id, () => { setAbility('headActive', id); setPreviewId(id); }))}</div>
              </div>
              <div>
                <div className="ability-label">Cabeza — pasiva</div>
                <div className="ability-list compact">{(head?.crafts?.passive ?? []).map((id) => abilityTile(id, draft.abilities.headPassive === id, () => { setAbility('headPassive', id); setPreviewId(id); }))}</div>
              </div>
            </div>
            <div className="ability-row-2">
              <div>
                <div className="ability-label">Pecho — activa</div>
                <div className="ability-list compact">{(armor?.crafts?.active ?? []).map((id) => abilityTile(id, draft.abilities.armorActive === id, () => { setAbility('armorActive', id); setPreviewId(id); }))}</div>
              </div>
              <div>
                <div className="ability-label">Pecho — pasiva 1</div>
                <div className="ability-list compact">{groups.first.map((id) => abilityTile(id, draft.abilities.armorPassive1 === id, () => { setAbility('armorPassive1', id); setPreviewId(id); }))}</div>
                <div className="ability-label mt">Pecho — pasiva 2</div>
                <div className="ability-list compact">{groups.second.map((id) => abilityTile(id, draft.abilities.armorPassive2 === id, () => { setAbility('armorPassive2', id); setPreviewId(id); }))}</div>
                {!groups.second.length && <div className="muted small">Este pecho no tiene segunda pasiva.</div>}
              </div>
            </div>
            <div className="ability-row-2">
              <div>
                <div className="ability-label">Botas — activa</div>
                <div className="ability-list compact">{(shoes?.crafts?.active ?? []).map((id) => abilityTile(id, draft.abilities.shoesActive === id, () => { setAbility('shoesActive', id); setPreviewId(id); }))}</div>
              </div>
              <div>
                <div className="ability-label">Botas — pasiva</div>
                <div className="ability-list compact">{(shoes?.crafts?.passive ?? []).map((id) => abilityTile(id, draft.abilities.shoesPassive === id, () => { setAbility('shoesPassive', id); setPreviewId(id); }))}</div>
              </div>
            </div>
            <div className="muted small">Capa: su pasiva se aplica automáticamente. La poción se usa con la tecla 1; la comida se consume automáticamente al inicio de la batalla.</div>
          </div>

          <aside className="editor-col summary-col">
            <h3><Sparkles size={15} /> Estadísticas T7</h3>
            <StatsBlock loadout={loadout} />
            <h3 className="mt">Vista previa del motor</h3>
            {preview ? (
              <div className="spell-preview">
                <div className="spell-preview-head">
                  <SpellIcon spellId={previewId!} uisprite={getSpell(previewId!)?.uisprite} size={38} />
                  <div>
                    <strong>{spellName(previewId!)}</strong>
                    <div className={'muted small preview-targeting ' + (preview.targeting?.kind ?? '')}>
                      <span className={'target-chip ' + (preview.targeting?.kind ?? '')}>{preview.targetDescriptionEs}</span> · {preview.actionLabelEs}
                    </div>
                    <div className="muted small">Enfriamiento {preview.cooldown.toFixed(2).replace('.', ',')} s · Energía {preview.energy.toFixed(1)} · Alcance {preview.range} m{preview.range <= 0 ? ' (propia)' : ''} · Casteo {preview.castTime > 0 ? preview.castTime.toFixed(2).replace('.', ',') + ' s' : 'instantáneo'}{preview.hasChannel && preview.targeting?.channel ? ' · canalización ' + preview.targeting.channel.duration.toFixed(2).replace('.', ',') + ' s (' + preview.targeting.channel.ticks + ' pulsos cada ' + preview.targeting.channel.interval.toFixed(2).replace('.', ',') + ' s)' : ''}</div>
                    {preview.cooldownAfterWindow !== undefined && (
                      <div className="muted small">Combo: ventana {preview.comboWindow?.toFixed(1)} s · enfriamiento base {preview.cooldown.toFixed(1)} s · si caduca sin encadenar {preview.cooldownAfterWindow.toFixed(1)} s</div>
                    )}
                  </div>
                </div>
                {preview.interruptedByMovement && (
                  <div className="preview-warning">⏹ El casteo o la canalización se interrumpe si la unidad se mueve (o si es aturdida/silenciada).</div>
                )}
                <ul className="preview-lines">{preview.lines.slice(0, 8).map((l, i) => <li key={i}>{l}</li>)}</ul>
                <div className="muted small">Los valores están escalados con el poder de habilidad e IP del objeto y las fórmulas del cliente. La descripción oficial se muestra en el tooltip.</div>
              </div>
            ) : <div className="muted">Pulsa una habilidad para ver su vista previa.</div>}
            {issues.length > 0 && (
              <div className="issues">
                <h4>Validación</h4>
                {issues.slice(0, 8).map((i, idx) => (
                  <div key={idx} className={i.level === 'error' ? 'issue error' : 'issue warning'}>{i.level === 'error' ? '✕' : '!'} {i.message}</div>
                ))}
              </div>
            )}
          </aside>
        </div>
        <footer className="modal-footer library-footer">
          <div className="row gap">
            <button type="button" className="btn ghost small" onClick={() => setLibraryOpen(true)}><FolderOpen size={14} /> Cargar build</button>
            <button type="button" className="btn ghost small" onClick={() => setCommunityOpen(true)} title="Builds de la comunidad de Albion Builds · Muspelmheim adaptadas a T7.0"><BookMarked size={14} /> Comunidad</button>
            <button type="button" className="btn ghost small" onClick={() => setCodeOpen(true)} title="Compartir o importar una build mediante un código"><Sparkles size={14} /> Código</button>
            <button type="button" className="btn ghost small" disabled={errors.length > 0} title={errors.length > 0 ? 'Corrige los errores antes de guardar' : 'Guardar en la biblioteca local'} onClick={() => setSaveOpen(true)}><Save size={14} /> Guardar build</button>
          </div>
          {libNotice && <span className="muted small lib-notice">{libNotice}</span>}
          <div className="row gap">
            <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
            <button type="button" className="btn primary" disabled={errors.length > 0} onClick={() => onChange(JSON.parse(JSON.stringify(draft)))}><Check size={15} /> Aplicar build</button>
          </div>
        </footer>
        {libraryOpen && (
          <BuildLibraryModal
            onLoad={(build, saved) => {
              if (validateBuild(build).some((i) => i.level === 'error')) { setLibNotice('Esa build ya no es válida con los datos actuales.'); return; }
              setDraft(JSON.parse(JSON.stringify(build)));
              setPreviewId(build.abilities.e);
              setLibNotice('Build «' + saved.name + '» cargada. Pulsa Aplicar build para usarla.');
            }}
            onClose={() => setLibraryOpen(false)}
          />
        )}
        {communityOpen && (
          <CommunityBuildsModal
            onLoad={(build, entry) => {
              if (validateBuild(build).some((i) => i.level === 'error')) { setLibNotice('Esa build comunitaria no es válida con los datos actuales.'); return; }
              const next = JSON.parse(JSON.stringify(build)) as Build;
              next.name = next.name || entry.role;
              setDraft(next);
              setPreviewId(next.abilities.e);
              setLibNotice('Build «' + (entry.role || next.name) + '» cargada desde la comunidad (Muspelmheim). Pulsa Aplicar build para usarla.');
            }}
            onClose={() => setCommunityOpen(false)}
          />
        )}
        {codeOpen && (
          <BuildCodeModal
            current={draft}
            onLoad={(build, notice) => {
              if (validateBuild(build).some((i) => i.level === 'error')) { setLibNotice('El código contiene una build no válida con los datos actuales.'); return; }
              setDraft(build);
              setPreviewId(build.abilities.e);
              setCodeOpen(false);
              setLibNotice(notice);
            }}
            onClose={() => setCodeOpen(false)}
          />
        )}
        {saveOpen && (
          <SaveNameModal
            title="Guardar build en la biblioteca"
            placeholder={draft.name || 'Mi build T7'}
            initial={draft.name || 'Mi build T7'}
            onSave={(name) => {
              const saved = saveBuildToLibrary(name, draft);
              if (!saved) return 'La build tiene errores de validación y no se puede guardar.';
              setDraft((d) => ({ ...d, name: saved.name }));
              setLibNotice('Build «' + saved.name + '» guardada.');
              return null;
            }}
            onClose={() => setSaveOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

function findSpellSource(loadout: BuiltLoadout | null, spellId: string, build: Build) {
  if (!loadout) return null;
  const q = loadout.abilities.q?.spellId === spellId ? loadout.abilities.q.source : null;
  const w = loadout.abilities.w?.spellId === spellId ? loadout.abilities.w.source : null;
  const e = loadout.abilities.e?.spellId === spellId ? loadout.abilities.e.source : null;
  if (q || w || e) return (q || w || e)!;
  for (const key of ['head', 'armor', 'shoes', 'potion'] as AbilityKey[]) {
    const ab = loadout.abilities[key];
    if (ab && ab.spellId === spellId) return ab.source;
  }
  const wObj = items.weapons[build.weapon];
  for (const id of wObj?.crafts.passive ?? []) if (id === spellId) return { itemId: build.weapon, slot: 'weapon' as const, abilityPower: wObj.stats.abilitypower ?? 100, itemPower: wObj.stats.itempower ?? 1000, damageGrowth: wObj.twoHanded ? 1.0918 : 1.0825, ccGrowth: 1.0564 };
  for (const group of [items.heads[build.head], items.armors[build.armor], items.shoes[build.shoes], items.capes[build.cape]]) {
    if (!group) continue;
    const crafts = group.crafts;
    if (crafts?.passive?.includes(spellId)) return { itemId: group.id, slot: 'armor' as const, abilityPower: 100, itemPower: group.stats.itempower ?? 1000, damageGrowth: 1.0918, ccGrowth: 1.0564 };
  }
  return null;
}
