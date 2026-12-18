import { useState } from 'react';
import { BookMarked, FolderOpen, Pencil, Save, Sparkles } from 'lucide-react';
import { saveTeamToLibrary } from '../engine/storage';
import { SaveNameModal, TeamLibraryModal } from './LibraryModals';
import type { GameMode, Build } from '../engine/types';
import { items, spells, spellName } from '../data';
import type { SupportLevel } from '../data/types';
import { presetTeam, PRESET_KEYS, BUILD_PRESETS, MODE_SIZES } from '../engine/presets';
import { ItemIcon, SupportBadge } from './icons';

function rank(level: SupportLevel): number {
  return ({ full: 0, adapted: 1, limited: 2, unsupported: 3 } as Record<SupportLevel, number>)[level] ?? 1;
}

export function buildSupportLevel(build: Build): SupportLevel {
  const ids = [
    build.abilities.q, build.abilities.w, build.abilities.e, build.abilities.passive,
    build.abilities.headActive, build.abilities.headPassive, build.abilities.armorActive,
    build.abilities.armorPassive1, build.abilities.armorPassive2, build.abilities.shoesActive,
    build.abilities.shoesPassive,
  ].filter(Boolean) as string[];
  let worst: SupportLevel = 'full';
  for (const id of ids) {
    const lvl = (spells[id]?.support as SupportLevel) ?? 'adapted';
    if (rank(lvl) >= rank(worst)) worst = lvl;
  }
  return worst;
}

export interface TeamBuilderProps {
  mode: GameMode;
  /** Número de unidades por lado (por defecto, el del modo PvP). */
  count?: number;
  /** Lados visibles (en PvE solo se muestra el equipo del jugador). */
  visibleSides?: Array<0 | 1>;
  teams: [Build[], Build[]];
  sideLabels: [string, string];
  editableSides: boolean[];
  activeSide: 0 | 1;
  onActiveSide: (side: 0 | 1) => void;
  onEditBuild: (side: 0 | 1, index: number) => void;
  onSetTeam: (side: 0 | 1, builds: Build[]) => void;
  /** Plantilla por defecto al pulsar «Cargar plantilla». */
  onPreset?: (side: 0 | 1) => Build[];
}

export function TeamBuilder({ mode, count: countOverride, visibleSides, teams, sideLabels, editableSides, activeSide, onActiveSide, onEditBuild, onSetTeam, onPreset }: TeamBuilderProps) {
  const count = countOverride ?? MODE_SIZES[mode];
  const sides = visibleSides ?? [0, 1];
  const [librarySide, setLibrarySide] = useState<0 | 1 | null>(null);
  const [saveSide, setSaveSide] = useState<0 | 1 | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className={'team-builder' + (sides.length === 1 ? ' single-side' : '')}>
      {sides.length > 1 && (
      <div className="side-tabs">
        {sides.map((side) => (
          <button
            key={side}
            type="button"
            className={'side-tab ' + (activeSide === side ? 'active' : '') + (side === 0 ? ' blue' : ' red')}
            onClick={() => onActiveSide(side as 0 | 1)}
          >
            <span className={'team-dot ' + (side === 0 ? 'blue' : 'red')} />
            {sideLabels[side]}
            <small>{teams[side].length}/{count}</small>
          </button>
        ))}
      </div>
      )}
      <div className={'team-columns' + (sides.length === 1 ? ' single' : '')}>
        {sides.map((side) => {
          const editable = editableSides[side];
          return (
            <section key={side} className={'team-panel ' + (side === 0 ? 'blue' : 'red') + (activeSide === side ? ' active' : '')}>
              <header className="team-panel-head">
                <div>
                  <h3>{sideLabels[side]}</h3>
                  <span className="muted small">{editable ? 'Editable' : 'Equipo rival (solo lectura en este modo)'} · {count} unidades</span>
                </div>
                {editable && (
                  <div className="team-head-actions">
                    <button type="button" className="btn small" onClick={() => onSetTeam(side, onPreset ? onPreset(side) : presetTeam(mode, side === 0 ? 'a' : 'b'))}><Sparkles size={13} /> Cargar plantilla ZvZ</button>
                    <button type="button" className="btn small ghost" onClick={() => setLibrarySide(side)}><FolderOpen size={13} /> Equipos guardados</button>
                    <button type="button" className="btn small ghost" onClick={() => setSaveSide(side)}><Save size={13} /> Guardar equipo</button>
                  </div>
                )}
              </header>
              <div className="roster-grid">
                {teams[side].map((build, i) => {
                  const w = items.weapons[build.weapon];
                  const lvl = ['full', 'adapted', 'limited', 'unsupported'][rank(buildSupportLevel(build))] as SupportLevel;
                  return (
                    <article key={i} className={'roster-card' + (editable ? ' editable' : '')}>
                      <div className="roster-card-top">
                        <span className="slot-index">{i + 1}</span>
                        <div className="roster-icons">
                          <ItemIcon id={build.weapon} size={40} className="primary" />
                          <ItemIcon id={build.armor} size={24} />
                          <ItemIcon id={build.head} size={24} />
                          <ItemIcon id={build.shoes} size={24} />
                          {build.offhand && <ItemIcon id={build.offhand} size={24} />}
                        </div>
                        <SupportBadge level={lvl} compact />
                      </div>
                      <div className="roster-name">{build.name ?? w?.names.es ?? build.weapon}</div>
                      <div className="roster-sub">{w ? w.names.es : ''}</div>
                      <div className="roster-abilities">
                        <span>Q {spellName(build.abilities.q)}</span>
                        <span>E {spellName(build.abilities.e)}</span>
                      </div>
                      {editable && (
                        <button type="button" className="btn small ghost full" onClick={() => onEditBuild(side, i)}><Pencil size={12} /> Editar build</button>
                      )}
                    </article>
                  );
                })}
              </div>
              {!editable && <div className="muted small pad">Este lado usa una plantilla del rival. Cambia el modo de edición para modificarlo.</div>}
            </section>
          );
        })}
      </div>
      {notice && <div className="notice ok library-notice"><BookMarked size={13} /> {notice}</div>}
      <details className="preset-help">
        <summary>¿Qué builds incluye la plantilla ZvZ?</summary>
        <div className="preset-list">
          {PRESET_KEYS.map((key) => <span key={key} className="preset-pill" title={BUILD_PRESETS[key].build.weapon}>{BUILD_PRESETS[key].label}</span>)}
        </div>
      </details>
      {librarySide !== null && (
        <TeamLibraryModal
          count={count}
          current={teams[librarySide]}
          onLoad={(builds, saved, fitNotice) => {
            onSetTeam(librarySide, builds);
            setNotice('Equipo «' + saved.name + '» cargado.' + (fitNotice ? ' ' + fitNotice : ''));
            onActiveSide(librarySide);
          }}
          onClose={() => setLibrarySide(null)}
        />
      )}
      {saveSide !== null && (
        <SaveNameModal
          title="Guardar equipo"
          placeholder={'Equipo ' + (saveSide === 0 ? 'Azul' : 'Rojo') + ' · ' + count + ' unidades'}
          initial={saveSide === 0 ? 'Equipo Azul ' + count : 'Equipo Rojo ' + count}
          onSave={(name) => {
            if (!teams[saveSide].length) return 'Este lado no tiene builds que guardar.';
            const saved = saveTeamToLibrary(name, mode, teams[saveSide]);
            if (!saved) return 'El equipo contiene builds inválidas y no se puede guardar.';
            setNotice('Equipo «' + saved.name + '» guardado en la biblioteca (' + saved.builds.length + ' builds).');
            return null;
          }}
          onClose={() => setSaveSide(null)}
        />
      )}
    </div>
  );
}
