import { useState } from 'react';
import { BookMarked, Bot, FolderOpen, Pencil, Save, Shield, Sparkles } from 'lucide-react';
import { loadCustomBehaviors, saveTeamToLibrary } from '../engine/storage';
import { SaveNameModal, TeamLibraryModal } from './LibraryModals';
import type { GameMode, Build, BehaviorMode, BehaviorProfile, BehaviorAnchor, UnitBehaviorConfig, SquadConfig } from '../engine/types';
import { items, spells, spellName } from '../data';
import type { SupportLevel } from '../data/types';
import { communityCompTeam, type CommunityComp, type CommunityFlatBuild } from '../data/community';
import { presetTeam, PRESET_KEYS, BUILD_PRESETS, MODE_SIZES } from '../engine/presets';
import { alignSlotBehaviors, builtinBehaviorProfiles, defaultSlotBehavior, makeSlotBehavior } from '../engine/behavior';
import {
  ANCHOR_KIND_LABELS, defaultAnchor, defaultSquadConfigs, sanitizeAnchor, sanitizeSquadConfigs, SQUAD_IDS,
} from '../engine/squad';
import { CommunityBuildsModal } from './CommunityBuildsModal';
import { BehaviorProfilesModal } from './BehaviorProfilesModal';
import { SquadConfigModal } from './SquadConfigModal';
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
  /** Comportamiento (Auto/Manual + perfil) por ranura de cada equipo. */
  behaviors: [UnitBehaviorConfig[], UnitBehaviorConfig[]];
  onSetBehaviors: (side: 0 | 1, behaviors: UnitBehaviorConfig[]) => void;
  /** Escuadrones (nombre y ciclo de kiteo) de cada equipo. */
  squads: [SquadConfig[], SquadConfig[]];
  onSetSquads: (side: 0 | 1, squads: SquadConfig[]) => void;
  /** Plantilla por defecto al pulsar «Cargar plantilla». */
  onPreset?: (side: 0 | 1) => Build[];
}

export function TeamBuilder({ mode, count: countOverride, visibleSides, teams, sideLabels, editableSides, activeSide, onActiveSide, onEditBuild, onSetTeam, behaviors, onSetBehaviors, squads, onSetSquads, onPreset }: TeamBuilderProps) {
  const count = countOverride ?? MODE_SIZES[mode];
  const sides = visibleSides ?? [0, 1];
  const [librarySide, setLibrarySide] = useState<0 | 1 | null>(null);
  const [saveSide, setSaveSide] = useState<0 | 1 | null>(null);
  const [communitySide, setCommunitySide] = useState<0 | 1 | null>(null);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [squadsOpen, setSquadsOpen] = useState<0 | 1 | null>(null);
  const [customProfiles, setCustomProfiles] = useState<BehaviorProfile[]>(() => loadCustomBehaviors());
  const [notice, setNotice] = useState<string | null>(null);
  const alignedBehaviors: [UnitBehaviorConfig[], UnitBehaviorConfig[]] = [
    alignSlotBehaviors(teams[0], behaviors?.[0]),
    alignSlotBehaviors(teams[1], behaviors?.[1]),
  ];
  const alignedSquads: [SquadConfig[], SquadConfig[]] = [
    sanitizeSquadConfigs(squads?.[0]),
    sanitizeSquadConfigs(squads?.[1]),
  ];
  const profileChoices: BehaviorProfile[] = [...builtinBehaviorProfiles(), ...customProfiles];
  const teamLabelFor = (side: 0 | 1) => (side === 0 ? 'Equipo Azul' : 'Equipo Rojo');
  const fallbackTeam = (side: 0 | 1) => (onPreset ? onPreset(side) : presetTeam(mode, side === 0 ? 'a' : 'b'));
  const setSideBehaviors = (side: 0 | 1, list: UnitBehaviorConfig[]) => onSetBehaviors(side, list);
  const toggleSlotMode = (side: 0 | 1, index: number) => {
    const list = alignedBehaviors[side].slice();
    const cfg = list[index];
    if (!cfg) return;
    const mode: BehaviorMode = cfg.mode === 'auto' ? 'manual' : 'auto';
    list[index] = { ...cfg, mode };
    setSideBehaviors(side, list);
    setNotice(teamLabelFor(side) + ' · ranura ' + (index + 1) + ': ' + (mode === 'auto' ? 'autopiloto activado (' + (cfg.profile?.name ?? cfg.profileId) + ')' : 'control manual') + '.');
  };
  const changeSlotProfile = (side: 0 | 1, index: number, profileId: string) => {
    const list = alignedBehaviors[side].slice();
    const cfg = list[index];
    if (!cfg) return;
    const profile = profileChoices.find((p) => p.id === profileId) ?? (cfg.profileId === profileId ? cfg.profile : undefined);
    if (!profile) return;
    list[index] = makeSlotBehavior(cfg.mode, profile, { squadId: cfg.squadId, anchor: cfg.anchor });
    setSideBehaviors(side, list);
    setNotice(teamLabelFor(side) + ' · ranura ' + (index + 1) + ': perfil «' + profile.name + '».');
  };
  const patchSlotConfig = (side: 0 | 1, index: number, partial: Partial<UnitBehaviorConfig>, noticeText?: string) => {
    const list = alignedBehaviors[side].slice();
    const cfg = list[index];
    if (!cfg) return;
    list[index] = { ...cfg, ...partial };
    setSideBehaviors(side, list);
    if (noticeText) setNotice(teamLabelFor(side) + ' · ranura ' + (index + 1) + ': ' + noticeText);
  };
  const changeSlotSquad = (side: 0 | 1, index: number, squadId: string) => {
    const squad = alignedSquads[side].find((s) => s.id === squadId);
    patchSlotConfig(side, index, { squadId }, 'escuadrón ' + (squad ? squad.name : squadId) + '.');
  };
  const changeSlotAnchorKind = (side: 0 | 1, index: number, kind: BehaviorAnchor['kind']) => {
    const cfg = alignedBehaviors[side][index];
    const prev = cfg?.anchor ?? defaultAnchor();
    let next: BehaviorAnchor = { kind, radius: prev.radius };
    if (kind === 'unit') {
      const slot = prev.kind === 'unit' && prev.slot !== undefined && prev.slot !== index
        ? prev.slot : (index === 0 ? Math.min(1, Math.max(0, count - 1)) : 0);
      next = { kind, radius: prev.radius, slot };
    } else if (kind === 'point') {
      next = { kind, radius: prev.radius, x: prev.x ?? 19, y: prev.y ?? 13 };
    }
    patchSlotConfig(side, index, { anchor: next }, 'ancla: ' + ANCHOR_KIND_LABELS[kind].toLowerCase() + '.');
  };
  const changeSlotAnchor = (side: 0 | 1, index: number, partial: Partial<BehaviorAnchor>, noticeText?: string) => {
    const cfg = alignedBehaviors[side][index];
    if (!cfg) return;
    patchSlotConfig(side, index, { anchor: sanitizeAnchor({ ...cfg.anchor, ...partial }, cfg.anchor ?? defaultAnchor()) }, noticeText);
  };
  const toggleTeamMode = (side: 0 | 1) => {
    const list = alignedBehaviors[side];
    const allAuto = list.length > 0 && list.every((b) => b.mode === 'auto');
    const mode: BehaviorMode = allAuto ? 'manual' : 'auto';
    setSideBehaviors(side, list.map((cfg) => ({ ...cfg, mode })));
    setNotice(teamLabelFor(side) + ': autopiloto ' + (allAuto ? 'desactivado para todas las ranuras (control manual)' : 'activado para todas las ranuras') + '.');
  };
  const loadPreset = (side: 0 | 1) => {
    const builds = fallbackTeam(side);
    onSetTeam(side, builds);
    setSideBehaviors(side, builds.map(defaultSlotBehavior));
    onSetSquads(side, defaultSquadConfigs());
    onActiveSide(side);
    setNotice('Plantilla ZvZ cargada en ' + teamLabelFor(side) + ' (' + builds.length + ' builds, autopiloto activado con perfiles por rol).');
  };
  const loadCommunitySlot = (side: 0 | 1, slot: number, build: Build, entry: CommunityFlatBuild) => {
    const fallback = fallbackTeam(side);
    const current = teams[side].slice();
    const currentBehaviors = alignedBehaviors[side].slice();
    while (current.length < count) current.push(JSON.parse(JSON.stringify(fallback[current.length % Math.max(1, fallback.length)])) as Build);
    while (currentBehaviors.length < current.length) currentBehaviors.push(defaultSlotBehavior(current[currentBehaviors.length]));
    const idx = Math.max(0, Math.min(Math.min(count, current.length) - 1, slot));
    if (idx < 0) return;
    current[idx] = JSON.parse(JSON.stringify(build)) as Build;
    const prev = currentBehaviors[idx];
    currentBehaviors[idx] = { ...defaultSlotBehavior(build), squadId: prev?.squadId, anchor: prev?.anchor };
    onSetTeam(side, current.slice(0, count));
    setSideBehaviors(side, currentBehaviors.slice(0, count));
    onActiveSide(side);
    setNotice('Build «' + (entry.role || build.name || build.weapon) + '» de Albion Builds · Muspelmheim cargada en ranura ' + (idx + 1) + ' de ' + teamLabelFor(side) + ' (autopiloto con perfil por rol).');
  };
  const loadCommunityComp = (side: 0 | 1, comp: CommunityComp) => {
    const fallback = fallbackTeam(side);
    const result = communityCompTeam(comp, count, fallback);
    onSetTeam(side, result.builds);
    setSideBehaviors(side, result.builds.map(defaultSlotBehavior));
    onSetSquads(side, defaultSquadConfigs());
    onActiveSide(side);
    const extras: string[] = [];
    if (result.truncated) extras.push('se usaron las primeras ' + result.builds.length + ' de ' + comp.buildCount);
    if (result.filled) extras.push(result.filled + ' completada' + (result.filled === 1 ? '' : 's') + ' con la plantilla ZvZ');
    setNotice('Composición «' + comp.name + '» de Albion Builds · Muspelmheim cargada en ' + teamLabelFor(side) + ' (' + result.builds.length + ' builds' + (extras.length ? ' · ' + extras.join(' · ') : '') + ').');
  };
  const openCommunitySide = communitySide;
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
                    <button type="button" className="btn small" onClick={() => loadPreset(side)} title="Restablecer este equipo con la plantilla ZvZ incluida en la app (autopiloto activado por defecto con perfiles por rol)"><Sparkles size={13} /> Cargar plantilla ZvZ</button>
                    <button type="button" className="btn small community-open" onClick={() => setCommunitySide(side)} title="Cargar composiciones completas y builds de Albion Builds · Muspelmheim (https://xescugc.github.io/albion-builds/) adaptadas a T7.0"><BookMarked size={13} /> Plantillas Muspelmheim</button>
                    <button type="button" className="btn small ghost behavior-profiles-open" onClick={() => setProfilesOpen(true)} title="Crear, duplicar y editar perfiles de comportamiento con reglas avanzadas"><Bot size={13} /> Perfiles</button>
                    <button type="button" className="btn small ghost squad-config-open" onClick={() => setSquadsOpen(side)} title="Configurar escuadrones: nombres, ciclo de kiteo por cooldowns, radio y umbrales"><Shield size={13} /> Escuadrones</button>
                    <button type="button" className="btn small ghost behavior-all" onClick={() => toggleTeamMode(side)} title={alignedBehaviors[side].every((b) => b.mode === 'auto') ? 'Desactivar el autopiloto en todas las ranuras de este equipo (control manual)' : 'Activar el autopiloto en todas las ranuras de este equipo'}>
                      {alignedBehaviors[side].length > 0 && alignedBehaviors[side].every((b) => b.mode === 'auto') ? 'Desactivar autopiloto' : 'Activar autopiloto'}
                    </button>
                    <button type="button" className="btn small ghost" onClick={() => setLibrarySide(side)}><FolderOpen size={13} /> Equipos guardados</button>
                    <button type="button" className="btn small ghost" onClick={() => setSaveSide(side)}><Save size={13} /> Guardar equipo</button>
                  </div>
                )}
              </header>
              <div className="roster-grid">
                {teams[side].map((build, i) => {
                  const w = items.weapons[build.weapon];
                  const lvl = ['full', 'adapted', 'limited', 'unsupported'][rank(buildSupportLevel(build))] as SupportLevel;
                  const cfg = alignedBehaviors[side][i] ?? defaultSlotBehavior(build);
                  return (
                    <article key={i} className={'roster-card' + (editable ? ' editable' : '') + (cfg.mode === 'auto' ? ' auto' : ' manual')}>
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
                        <div className="roster-behavior">
                          <button
                            type="button"
                            className={'behavior-mode-btn ' + cfg.mode}
                            aria-label={'Control de la ranura ' + (i + 1)}
                            title={cfg.mode === 'auto' ? 'Autopiloto activado: pulsa para pasar esta unidad a control manual' : 'Control manual: pulsa para devolver esta unidad al autopiloto'}
                            onClick={() => toggleSlotMode(side, i)}
                          >
                            {cfg.mode === 'auto' ? <><Bot size={11} /> Auto</> : <>✋ Manual</>}
                          </button>
                          <select
                            className="roster-behavior-select"
                            aria-label={'Perfil de comportamiento de la ranura ' + (i + 1)}
                            title={'Perfil de comportamiento: ' + (cfg.profile?.name ?? cfg.profileId)}
                            value={cfg.profileId}
                            onChange={(e) => changeSlotProfile(side, i, e.target.value)}
                          >
                            {profileChoices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            {!profileChoices.some((p) => p.id === cfg.profileId) && <option value={cfg.profileId}>{cfg.profile?.name ?? cfg.profileId}</option>}
                          </select>
                        </div>
                      )}
                      {editable && (
                        <div className="roster-squad">
                          <div className="roster-squad-row">
                            <select
                              className="roster-squad-select"
                              aria-label={'Escuadrón de la ranura ' + (i + 1)}
                              title="Escuadrón al que pertenece la ranura (centro, líder y ciclo de kiteo propios)"
                              value={cfg.squadId ?? '1'}
                              onChange={(e) => changeSlotSquad(side, i, e.target.value)}
                            >
                              {SQUAD_IDS.map((id) => {
                                const s = alignedSquads[side].find((x) => x.id === id);
                                return <option key={id} value={id}>{id} · {s?.name ?? 'Escuadrón ' + id}</option>;
                              })}
                            </select>
                            <select
                              className="roster-anchor-select"
                              aria-label={'Ancla de la ranura ' + (i + 1)}
                              title="Anclaje «mantenerse cerca de X»: prioriza volver si se aleja más del radio"
                              value={cfg.anchor?.kind ?? 'none'}
                              onChange={(e) => changeSlotAnchorKind(side, i, e.target.value as BehaviorAnchor['kind'])}
                            >
                              {(Object.keys(ANCHOR_KIND_LABELS) as BehaviorAnchor['kind'][]).map((k) => <option key={k} value={k}>{ANCHOR_KIND_LABELS[k]}</option>)}
                            </select>
                          </div>
                          {cfg.anchor && cfg.anchor.kind !== 'none' && (
                            <div className="roster-anchor-row">
                              {cfg.anchor.kind === 'unit' && (
                                <select
                                  className="roster-anchor-slot"
                                  aria-label={'Unidad ancla de la ranura ' + (i + 1)}
                                  title="Unidad de tu equipo a la que seguir"
                                  value={cfg.anchor.slot ?? 0}
                                  onChange={(e) => changeSlotAnchor(side, i, { kind: 'unit', slot: Number(e.target.value) }, 'unidad ancla #' + (Number(e.target.value) + 1) + '.')}
                                >
                                  {teams[side].map((b, j) => <option key={j} value={j} disabled={j === i}>#{j + 1} {b.name ?? items.weapons[b.weapon]?.names.es ?? b.weapon}</option>)}
                                </select>
                              )}
                              {cfg.anchor.kind === 'point' && (
                                <>
                                  <input type="number" step={0.5} aria-label={'Punto ancla X de la ranura ' + (i + 1)} title="Coordenada X del punto fijo" value={cfg.anchor.x ?? 19} onChange={(e) => changeSlotAnchor(side, i, { kind: 'point', x: Number(e.target.value) })} />
                                  <input type="number" step={0.5} aria-label={'Punto ancla Y de la ranura ' + (i + 1)} title="Coordenada Y del punto fijo" value={cfg.anchor.y ?? 13} onChange={(e) => changeSlotAnchor(side, i, { kind: 'point', y: Number(e.target.value) })} />
                                </>
                              )}
                              <label className="roster-anchor-radius" title="Radio máximo en metros antes de volver hacia el ancla">
                                <span>Radio</span>
                                <input type="number" min={0.5} max={60} step={0.5} aria-label={'Radio del ancla de la ranura ' + (i + 1)} value={cfg.anchor.radius} onChange={(e) => changeSlotAnchor(side, i, { kind: cfg.anchor!.kind, radius: Number(e.target.value) })} />
                                <span>m</span>
                              </label>
                            </div>
                          )}
                        </div>
                      )}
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
        <p className="muted small preset-community-note">¿Buscas las composiciones de Albion Builds · Muspelmheim? Pulsa <strong>Plantillas Muspelmheim</strong> en la cabecera de cualquier equipo para cargar una de sus 19 composiciones (266 builds adaptadas a T7.0) o una build individual en la ranura que elijas.</p>
        <p className="muted small preset-community-note">Cada ranura tiene control <strong>Auto/Manual</strong> y un <strong>perfil de comportamiento</strong> (por defecto Auto con perfil según su rol). Pulsa <strong>Perfiles</strong> para crear perfiles personalizados con reglas avanzadas por vida, energía, tiempo o enemigos; en batalla puedes cambiar cualquier unidad entre Auto/Manual o cambiar su perfil en caliente.</p>
      </details>
      {profilesOpen && (
        <BehaviorProfilesModal
          onClose={() => setProfilesOpen(false)}
          onProfileSaved={(profile) => {
            setCustomProfiles(loadCustomBehaviors());
            const next0 = alignedBehaviors[0].map((cfg) => (cfg.profileId === profile.id ? makeSlotBehavior(cfg.mode, profile, { squadId: cfg.squadId, anchor: cfg.anchor }) : cfg));
            const next1 = alignedBehaviors[1].map((cfg) => (cfg.profileId === profile.id ? makeSlotBehavior(cfg.mode, profile, { squadId: cfg.squadId, anchor: cfg.anchor }) : cfg));
            setSideBehaviors(0, next0);
            setSideBehaviors(1, next1);
            setNotice('Perfil «' + profile.name + '» guardado y aplicado a las ranuras que lo usan.');
          }}
        />
      )}
      {squadsOpen !== null && (
        <SquadConfigModal
          squads={alignedSquads[squadsOpen]}
          sideLabel={teamLabelFor(squadsOpen)}
          onClose={() => setSquadsOpen(null)}
          onSave={(list) => {
            onSetSquads(squadsOpen, list);
            const kite = list.filter((s) => s.kiteCycle.enabled).map((s) => s.name);
            setNotice('Escuadrones de ' + teamLabelFor(squadsOpen) + ' guardados: ' + (kite.length ? 'ciclo de kiteo activo en ' + kite.join(', ') : 'sin ciclo de kiteo activo') + '.');
          }}
        />
      )}
      {openCommunitySide !== null && (
        <CommunityBuildsModal
          onLoad={() => { /* la carga en equipo se gestiona con teamContext */ }}
          onClose={() => setCommunitySide(null)}
          teamContext={{
            sideLabel: teamLabelFor(openCommunitySide),
            count,
            onLoadSlot: (slot, build, entry) => loadCommunitySlot(openCommunitySide, slot, build, entry),
            onLoadComp: (comp) => loadCommunityComp(openCommunitySide, comp),
          }}
        />
      )}
      {librarySide !== null && (
        <TeamLibraryModal
          count={count}
          current={teams[librarySide]}
          onLoad={(builds, saved, fitNotice) => {
            onSetTeam(librarySide, builds);
            setSideBehaviors(librarySide, alignSlotBehaviors(builds, saved.behaviors));
            if (saved.squads) onSetSquads(librarySide, sanitizeSquadConfigs(saved.squads));
            else onSetSquads(librarySide, defaultSquadConfigs());
            const autoCount = alignSlotBehaviors(builds, saved.behaviors).filter((b) => b.mode === 'auto').length;
            setNotice('Equipo «' + saved.name + '» cargado' + (saved.behaviors ? ' (comportamientos incluidos: ' + autoCount + '/' + builds.length + ' en Auto)' : '') + '.' + (fitNotice ? ' ' + fitNotice : ''));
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
            const saved = saveTeamToLibrary(name, mode, teams[saveSide], alignedBehaviors[saveSide], alignedSquads[saveSide]);
            if (!saved) return 'El equipo contiene builds inválidas y no se puede guardar.';
            setNotice('Equipo «' + saved.name + '» guardado en la biblioteca (' + saved.builds.length + ' builds y ' + (saved.behaviors ?? alignedBehaviors[saveSide]).length + ' perfiles de comportamiento).');
            return null;
          }}
          onClose={() => setSaveSide(null)}
        />
      )}
    </div>
  );
}
