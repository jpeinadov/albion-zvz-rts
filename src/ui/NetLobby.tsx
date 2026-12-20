import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Copy, Crown, Flag, LogOut, Save, Swords, Users } from 'lucide-react';
import { MAPS } from '../engine/maps';
import { MODE_SIZES, presetTeam, type GameMode } from '../engine/presets';
import type { Build, GameRhythm, SquadConfig, UnitBehaviorConfig } from '../engine/types';
import type { NetClient, RoomState } from '../net/client';
import type { TeamId } from '../engine/types';
import { alignSlotBehaviors, defaultSlotBehavior, defaultSlotBehaviors } from '../engine/behavior';
import { defaultSquadConfigs, sanitizeSquadConfigs } from '../engine/squad';
import { BuildEditor } from './BuildEditor';
import { TeamBuilder } from './TeamBuilder';
import { defaultAbilities } from '../engine/builds';

interface Props {
  client: NetClient;
  room: RoomState | null;
  side: TeamId;
  code: string | null;
  notice: string | null;
  connecting: boolean;
  initialMode: GameMode;
  initialMapId: string;
  initialRhythm?: GameRhythm;
  onExit: () => void;
}

function defaultName(): string {
  const n = 'Comandante ' + Math.floor(100 + Math.random() * 900);
  try { return localStorage.getItem('albion-zvz-name') || n; } catch { return n; }
}

export function NetLobby({ client, room, side, code, notice, connecting, initialMode, initialMapId, initialRhythm = 'realtime', onExit }: Props) {
  const [name, setName] = useState(defaultName);
  const [mode, setMode] = useState<GameMode>(initialMode);
  const [mapId, setMapId] = useState<string>(initialMapId);
  const [rhythm, setRhythm] = useState<GameRhythm>(initialRhythm);
  const [joinCode, setJoinCode] = useState('');
  const [view, setView] = useState<'home' | 'room'>('home');
  const [ownTeam, setOwnTeam] = useState<Build[]>(() => presetTeam(initialMode, side === 0 ? 'a' : 'b'));
  const [ownBehaviors, setOwnBehaviors] = useState<UnitBehaviorConfig[]>(() => defaultSlotBehaviors(presetTeam(initialMode, side === 0 ? 'a' : 'b')));
  const [ownSquads, setOwnSquads] = useState<SquadConfig[]>(() => defaultSquadConfigs());
  const [ownDirty, setOwnDirty] = useState(true);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (room) {
      setView('room');
      setMode(room.mode);
      setMapId(room.mapId);
      setRhythm(room.rhythm ?? 'realtime');
      setBusy(false);
    }
  }, [room?.code, room?.mode, room?.mapId]);

  useEffect(() => {
    if (!room) return;
    const team = presetTeam(room.mode, side === 0 ? 'a' : 'b');
    setOwnTeam(team);
    setOwnBehaviors(defaultSlotBehaviors(team));
    setOwnSquads(defaultSquadConfigs());
    setOwnDirty(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.mode, side]);

  useEffect(() => {
    try { localStorage.setItem('albion-zvz-name', name); } catch { /* ignore */ }
  }, [name]);

  useEffect(() => {
    if (notice) setBusy(false);
  }, [notice]);

  const activeMode: GameMode = room ? room.mode : mode;
  const activeMap = room ? room.mapId : mapId;
  const activeRhythm: GameRhythm = room ? (room.rhythm ?? 'realtime') : rhythm;
  const isHost = side === 0 && !!room;
  const count = MODE_SIZES[activeMode];
  const meSaved = room ? (room.hasTeams[side] && !ownDirty) : false;
  const opponentSaved = room ? room.hasTeams[side === 0 ? 1 : 0] === true && room.joined === 2 : false;
  const bothReady = room ? room.ready[0] && room.ready[1] : false;
  const myReady = room ? room.ready[side] : false;
  const noticeText = notice || localNotice;

  const create = async () => {
    setLocalNotice(null);
    if (!name.trim()) { setLocalNotice('Escribe un nombre.'); return; }
    try { await client.connect(); } catch (err) { setLocalNotice(String((err as Error).message)); return; }
    const team = ownTeam.length === count ? ownTeam : presetTeam(mode, 'a');
    const behaviors = ownTeam.length === count ? ownBehaviors : defaultSlotBehaviors(team);
    const squads = ownTeam.length === count ? ownSquads : defaultSquadConfigs();
    client.createRoom(mode, mapId, name.trim(), team, rhythm, behaviors, squads);
    setOwnDirty(false);
    setBusy(true);
  };

  const join = async () => {
    setLocalNotice(null);
    if (!name.trim()) { setLocalNotice('Escribe un nombre.'); return; }
    if (joinCode.trim().length < 4) { setLocalNotice('Introduce un código de sala de 4 caracteres.'); return; }
    try { await client.connect(); } catch (err) { setLocalNotice(String((err as Error).message)); return; }
    const joinTeam = presetTeam(initialMode, 'b');
    client.joinRoom(joinCode, name.trim(), joinTeam, defaultSlotBehaviors(joinTeam), defaultSquadConfigs());
    setOwnDirty(true);
    setBusy(true);
  };

  const saveTeam = () => {
    client.setTeam(ownTeam, ownBehaviors, ownSquads);
    setOwnDirty(false);
    setLocalNotice(null);
  };

  const toggleReady = () => {
    if (!room) return;
    if (!myReady && !meSaved) { setLocalNotice('Guarda tu equipo antes de marcarte como listo.'); return; }
    client.setReady(!myReady);
  };

  const hostSetConfig = (nextMode: GameMode, nextMap: string, nextRhythm: GameRhythm = activeRhythm) => {
    if (!room) return;
    setMode(nextMode);
    setMapId(nextMap);
    setRhythm(nextRhythm);
    setOwnDirty(true);
    client.setConfig(nextMode, nextMap, nextRhythm);
  };

  const copyCode = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* ignore */ }
  };

  const exit = () => {
    client.leave();
    onExit();
  };

  const teamLabels: [string, string] = [name.trim() || (side === 0 ? 'Anfitrión' : 'Invitado'), 'Rival'];

  if (!room) {
    return (
      <div className="online-screen">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark"><Swords size={20} /></span>
            <div><strong>Duelo PvP online</strong><span>Salas privadas por código · mismos datos T7 · sin ventaja de servidor</span></div>
          </div>
          <button type="button" className="btn ghost small" onClick={exit}><LogOut size={14} /> Volver al menú</button>
        </header>
        <main className="online-home">
          <div className="panel online-panel">
            <h2>Crear sala</h2>
            <p className="muted">Tú serás el equipo Azul y decides el modo y el mapa. Después podrás editar y guardar tu composición.</p>
            <label className="field"><span>Tu nombre</span><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} /></label>
            <div className="field-row">
              <label className="field"><span>Modo</span>
                <select value={mode} onChange={(e) => setMode(e.target.value as GameMode)}>
                  <option value="5v5">5 vs 5</option>
                  <option value="10v10">10 vs 10</option>
                  <option value="20v20">20 vs 20</option>
                </select>
              </label>
              <label className="field"><span>Mapa</span>
                <select value={mapId} onChange={(e) => setMapId(e.target.value)}>
                  {MAPS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            </div>
            <div className="field-row">
              <label className="field"><span>Ritmo de combate</span>
                <select value={rhythm} onChange={(e) => setRhythm(e.target.value as GameRhythm)}>
                  <option value="realtime">Tiempo real (lockstep)</option>
                  <option value="turns">Por turnos (planificar + resolver 2 s)</option>
                </select>
              </label>
            </div>
            <button type="button" className="btn primary big full" disabled={busy || connecting} onClick={create}>{busy ? 'Creando…' : 'Crear sala y entrar'}</button>
          </div>
          <div className="panel online-panel">
            <h2>Unirse a una sala</h2>
            <p className="muted">Pide el código de 4 caracteres al anfitrión. Entrarás como equipo Rojo y podrás editar tu composición antes de estar listo.</p>
            <label className="field"><span>Código de sala</span><input value={joinCode} maxLength={4} placeholder="ABCD" onChange={(e) => setJoinCode(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === 'Enter') join(); }} /></label>
            <label className="field"><span>Tu nombre</span><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} /></label>
            <button type="button" className="btn primary big full" disabled={busy || connecting} onClick={join}>{busy ? 'Conectando…' : 'Unirse y entrar'}</button>
          </div>
          <div className="online-notes">
            <h3>Cómo funciona el duelo</h3>
            <ol>
              <li>Ambos jugadores confirman su equipo y pulsan <strong>Listo</strong>.</li>
              <li>El servidor reparte una semilla y arranca la misma simulación en los dos navegadores.</li>
              <li>Cada 100 ms se intercambian las órdenes de la turno y ambos ejecutan exactamente los mismos pasos.</li>
              <li>Gana el equipo que elimine a todas las unidades rivales o el que tenga más unidades con vida al agotarse el tiempo.</li>
              <li>En <strong>por turnos</strong>, ambos preparan órdenes en paralelo y, cuando los dos pulsan <strong>Finalizar turno</strong>, se aplican y se resuelven 2,0 s de combate simulado.</li>
            </ol>
            <p className="muted small">El servidor solo retransmite mensajes; toda la lógica de combate corre en tu navegador con el dataset T7 local. Las órdenes se procesan con la misma prioridad para Azul y Rojo.</p>
          </div>
          {noticeText && <div className="notice error">{noticeText}</div>}
        </main>
      </div>
    );
  }

  const activeMapName = MAPS.find((m) => m.id === activeMap)?.name ?? activeMap;
  const opponentSide = side === 0 ? 1 : 0;
  const opponentName = room[opponentSide === 0 ? 'hostName' : 'guestName'] || 'Esperando…';

  return (
    <div className="online-screen">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><Swords size={20} /></span>
          <div><strong>Sala {room.code}</strong><span>{activeMode} · {activeMapName} · {activeRhythm === 'turns' ? 'Por turnos' : 'Tiempo real'} · {side === 0 ? 'Equipo Azul (anfitrión)' : 'Equipo Rojo (invitado)'}</span></div>
        </div>
        <div className="topbar-actions">
          <button type="button" className="btn ghost small" onClick={copyCode}>{copied ? <><Check size={13} /> ¡Copiado!</> : <><Copy size={13} /> Copiar código</>}</button>
          <button type="button" className="btn ghost small" onClick={exit}><LogOut size={13} /> Salir de la sala</button>
        </div>
      </header>
      <main className="online-room">
        <aside className="room-side">
          <div className="panel room-info">
            <div className="room-code-label">Código de sala</div>
            <div className="room-code">{room.code}</div>
            <p className="muted small">Compártelo con tu rival para que se una desde su pantalla.</p>
            <div className="players">
              <div className="player-row blue"><Crown size={14} className="pr-icon" /><strong>{room.hostName || 'Anfitrión'}</strong><span className="muted small">Azul</span><span className="player-state">{room.hasTeams[0] ? (room.ready[0] ? 'Listo ✓' : 'Equipo guardado') : 'Sin equipo'}</span></div>
              <div className="player-row red"><Users size={14} className="pr-icon" /><strong>{room.guestName || 'Esperando rival…'}</strong><span className="muted small">Rojo</span><span className="player-state">{room.hasTeams[1] ? (room.ready[1] ? 'Listo ✓' : 'Equipo guardado') : 'Sin equipo'}</span></div>
            </div>
            {isHost ? (
              <>
              <div className="field-row">
                <label className="field"><span>Modo</span>
                  <select value={room.mode} onChange={(e) => hostSetConfig(e.target.value as GameMode, room.mapId)}>
                    <option value="5v5">5 vs 5</option>
                    <option value="10v10">10 vs 10</option>
                    <option value="20v20">20 vs 20</option>
                  </select>
                </label>
                <label className="field"><span>Mapa</span>
                  <select value={room.mapId} onChange={(e) => hostSetConfig(room.mode, e.target.value)}>
                    {MAPS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              </div>
              <label className="field"><span>Ritmo de combate</span>
                <select value={room.rhythm ?? 'realtime'} onChange={(e) => hostSetConfig(room.mode, room.mapId, e.target.value as GameRhythm)}>
                  <option value="realtime">Tiempo real (lockstep)</option>
                  <option value="turns">Por turnos (planificar + resolver 2 s)</option>
                </select>
              </label>
              </>
            ) : <div className="muted small">El anfitrión decide modo, mapa y ritmo. Ritmo actual: <strong>{activeRhythm === 'turns' ? 'Por turnos' : 'Tiempo real'}</strong>.</div>}
          </div>

          <div className="panel room-actions">
            <h3>Tu equipo <span className="muted small">{count} unidades · T7</span></h3>
            <p className="muted small">Puedes usar la plantilla ZvZ o editar cada build. El autopiloto viene activado por defecto en todas las ranuras (puedes pasar cualquiera a Manual o cambiar su perfil). Guarda el equipo en la sala y pulsa Listo cuando hayas terminado.</p>
            <div className="draft-status">
              <span className={meSaved ? 'ok' : 'pending'}>{meSaved ? '● Equipo guardado en la sala' : '○ Cambios sin guardar'}</span>
              <span className="muted small">Rival: {room.joined < 2 ? 'esperando…' : opponentSaved ? (room.ready[opponentSide] ? 'listo ✓' : 'equipo guardado') : 'eligiendo equipo'}</span>
            </div>
            <div className="row gap">
              <button type="button" className="btn" disabled={!ownDirty} onClick={saveTeam}><Save size={14} /> Guardar equipo</button>
              <button type="button" className={'btn ' + (myReady ? 'ghost' : 'primary')} disabled={!meSaved || !opponentSaved} onClick={toggleReady}><Flag size={14} /> {myReady ? 'Cancelar listo' : 'Listo'}</button>
            </div>
            {bothReady && <div className="notice ok">Ambos equipos listos. Iniciando batalla…</div>}
            {!opponentSaved && room.joined === 2 && !bothReady && <div className="muted small">Cuando ambos guardéis el equipo podréis marcar Listo.</div>}
            {room.joined < 2 && <div className="muted small">Comparte el código <strong>{room.code}</strong> para que entre el rival.</div>}
          </div>
        </aside>
        <section className="room-main">
          <TeamBuilder
            mode={activeMode}
            teams={[ownTeam, []]}
            behaviors={[ownBehaviors, []]}
            squads={[ownSquads, defaultSquadConfigs()]}
            sideLabels={[teamLabels[0], 'Rival']}
            editableSides={[true, false]}
            activeSide={0}
            onActiveSide={() => {}}
            onEditBuild={(_s, idx) => setEditIndex(idx)}
            onSetTeam={(_s, builds) => { setOwnTeam(builds); setOwnDirty(true); }}
            onSetBehaviors={(_s, list) => { setOwnBehaviors(list); setOwnDirty(true); }}
            onSetSquads={(_s, list) => { setOwnSquads(sanitizeSquadConfigs(list)); setOwnDirty(true); }}
          />
        </section>
      </main>
      {editIndex !== null && ownTeam[editIndex] && (
        <BuildEditor
          build={ownTeam[editIndex]}
          title={'Editar build · ranura ' + (editIndex + 1)}
          onClose={() => setEditIndex(null)}
          onChange={(next) => {
            const oldBuild = ownTeam[editIndex];
            setOwnTeam((prev) => prev.map((b, i) => (i === editIndex ? next : b)));
            setOwnBehaviors((prev) => {
              const list = alignSlotBehaviors(ownTeam, prev);
              const cfg = list[editIndex] ?? defaultSlotBehavior(oldBuild);
              const oldDefault = defaultSlotBehavior(oldBuild).profileId;
              const newDefault = defaultSlotBehavior(next);
              if (cfg.profileId === oldDefault && newDefault.profileId !== oldDefault) {
                list[editIndex] = { ...newDefault, mode: cfg.mode, squadId: cfg.squadId, anchor: cfg.anchor };
              }
              return list;
            });
            setOwnDirty(true);
            setEditIndex(null);
          }}
        />
      )}
      {noticeText && <div className="notice error floating">{noticeText}</div>}
    </div>
  );
}
