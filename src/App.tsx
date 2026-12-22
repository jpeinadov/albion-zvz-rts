import { useCallback, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, FlaskConical, Play, Scale } from 'lucide-react';
import { dataset } from './data';
import { IS_STATIC_DEMO } from './config';
import { MAPS } from './engine/maps';
import { MODE_SIZES, bossPresetTeam, presetTeam, type GameMode } from './engine/presets';
import { BOSS_SCALES, BOSS_SIZES, bossModeFor, bossLabelFor } from './engine/bosses';
import type { BossTeamSize, Build, Command, GameRhythm, ObjectiveKind, SquadConfig, UnitBehaviorConfig } from './engine/types';
import {
  alignSlotBehaviors, defaultSlotBehavior, defaultSlotBehaviors, manualSlotBehaviors,
} from './engine/behavior';
import { defaultSquadConfigs, sanitizeSquadConfigs } from './engine/squad';
import { SQUAD_KITEO_EXAMPLE_LABEL, SQUAD_KITEO_EXAMPLE_SUBTITLE, bossExampleById, squadKiteExample } from './engine/exampleBattles';
import { DEFAULT_POINT_TARGET, RELIC_DEFAULT_TARGET, World } from './engine/world';
import { LockstepSession, NetClient, TurnLockstepSession, type RoomState, type StartPayload } from './net/client';
import { BuildEditor } from './ui/BuildEditor';
import { BattleScreen, type BattleOnlineBridge } from './ui/BattleScreen';
import { BossPicker } from './ui/BossPicker';
import { CompareModal } from './ui/CompareModal';
import { BalanceModal } from './ui/BalanceModal';
import { MainMenu } from './ui/MainMenu';
import { ManualModal } from './ui/ManualModal';
import { NetLobby } from './ui/NetLobby';
import { TeamBuilder } from './ui/TeamBuilder';
import type { ReplaySetup, SavedReplay } from './engine/storage';

type Screen = 'menu' | 'lobby' | 'online' | 'battle';

const OBJECTIVE_LABELS: Record<ObjectiveKind, string> = { elimination: 'Eliminación', points: 'Captura de puntos', relic: 'Reliquia' };
const OBJECTIVE_DESCRIPTIONS: Record<ObjectiveKind, string> = {
  elimination: 'elimina a todo el equipo rival',
  points: 'captura y mantén las zonas de control hasta ' + DEFAULT_POINT_TARGET + ' puntos',
  relic: 'lleva la reliquia al centro de tu base ' + RELIC_DEFAULT_TARGET + ' veces',
};

function objectiveTargetFor(objective: ObjectiveKind): number | undefined {
  if (objective === 'points') return DEFAULT_POINT_TARGET;
  if (objective === 'relic') return RELIC_DEFAULT_TARGET;
  return undefined;
}

function createReplayWorld(setup: ReplaySetup): World {
  return new World({
    mode: setup.mode, mapId: setup.mapId, seed: setup.seed, maxDuration: setup.maxDuration,
    teams: { a: JSON.parse(JSON.stringify(setup.teams.a)) as Build[], b: JSON.parse(JSON.stringify(setup.teams.b)) as Build[] },
    mobs: setup.mobs ? JSON.parse(JSON.stringify(setup.mobs)) : undefined,
    telegraph: setup.telegraph ? { teams: setup.telegraph.teams ? [...setup.telegraph.teams] : undefined, minDelay: setup.telegraph.minDelay } : undefined,
    ...(setup.objective && setup.objective !== 'elimination' ? { objective: setup.objective, objectiveTarget: setup.objectiveTarget } : {}),
    ...(setup.behaviors ? { behaviors: JSON.parse(JSON.stringify(setup.behaviors)) } : {}),
    ...(setup.squads ? { squads: JSON.parse(JSON.stringify(setup.squads)) } : {}),
  });
}

interface BattleRuntime {
  key: number;
  world: World;
  localTeam: 0 | 1;
  aiTeam: 0 | 1 | null;
  rhythm: GameRhythm;
  aiDifficulty: 'normal' | 'easy';
  tutorial: boolean;
  /** Ejemplo guiado adicional (kiteo en escuadrones) o ejemplo contra jefe (`boss:<id>`). */
  exampleBattle?: string | null;
  online: BattleOnlineBridge | null;
  replayCommands?: Command[];
  /** Órdenes completas del replay (para saltos de tiempo reconstructivos). */
  replayAllCommands?: Command[];
  replaySetup?: ReplaySetup;
  matchLabel: string;
  opponentLabel: string;
  seed: number;
  session: LockstepSession | TurnLockstepSession | null;
}

interface OnlineCtx {
  client: NetClient;
  room: RoomState | null;
  side: 0 | 1;
  code: string | null;
  notice: string | null;
  connecting: boolean;
}

function randomSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] || 1;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [mode, setMode] = useState<GameMode>('5v5');
  const [bossSize, setBossSize] = useState<BossTeamSize | null>(null);
  const [bossId, setBossId] = useState<string>('construct');
  const [mapId, setMapId] = useState<string>(MAPS[0].id);
  const [localRhythm, setLocalRhythm] = useState<GameRhythm>('realtime');
  const [objective, setObjective] = useState<ObjectiveKind>('elimination');
  const [teams, setTeams] = useState<[Build[], Build[]]>(() => [presetTeam('5v5', 'a'), presetTeam('5v5', 'b')]);
  const [teamBehaviors, setTeamBehaviors] = useState<[UnitBehaviorConfig[], UnitBehaviorConfig[]]>(() => [
    defaultSlotBehaviors(presetTeam('5v5', 'a')), defaultSlotBehaviors(presetTeam('5v5', 'b')),
  ]);
  const [teamSquads, setTeamSquads] = useState<[SquadConfig[], SquadConfig[]]>(() => [
    defaultSquadConfigs(), defaultSquadConfigs(),
  ]);
  const bossSizeRef = useRef<BossTeamSize | null>(bossSize);
  const bossIdRef = useRef(bossId);
  const [activeSide, setActiveSide] = useState<0 | 1>(0);
  const [editing, setEditing] = useState<{ side: 0 | 1; index: number } | null>(null);
  const [online, setOnline] = useState<OnlineCtx | null>(null);
  const [battle, setBattle] = useState<BattleRuntime | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const battleKey = useRef(0);
  const screenRef = useRef<Screen>(screen);
  const onlineRef = useRef<OnlineCtx | null>(online);
  const sessionRef = useRef<LockstepSession | TurnLockstepSession | null>(null);
  const teamsRef = useRef(teams);
  const teamBehaviorsRef = useRef(teamBehaviors);
  const teamSquadsRef = useRef(teamSquads);
  const modeRef = useRef(mode);
  const mapRef = useRef(mapId);
  const rhythmRef = useRef(localRhythm);
  const objectiveRef = useRef(objective);
  screenRef.current = screen;
  onlineRef.current = online;
  teamsRef.current = teams;
  teamBehaviorsRef.current = teamBehaviors;
  teamSquadsRef.current = teamSquads;
  modeRef.current = mode;
  mapRef.current = mapId;
  rhythmRef.current = localRhythm;
  objectiveRef.current = objective;
  bossSizeRef.current = bossSize;
  bossIdRef.current = bossId;


  const changeMode = (next: GameMode) => {
    setBossSize(null);
    setMode(next);
    const nextTeams: [Build[], Build[]] = [presetTeam(next, 'a'), presetTeam(next, 'b')];
    setTeams(nextTeams);
    setTeamBehaviors([defaultSlotBehaviors(nextTeams[0]), defaultSlotBehaviors(nextTeams[1])]);
    setTeamSquads([defaultSquadConfigs(), defaultSquadConfigs()]);
    setActiveSide(0);
  };

  const changeBossSize = (next: BossTeamSize) => {
    setBossSize(next);
    setObjective('elimination');
    setMode(bossModeFor(next));
    const playerTeam = bossPresetTeam(next);
    setTeams([playerTeam, []]);
    setTeamBehaviors([defaultSlotBehaviors(playerTeam), []]);
    setTeamSquads([defaultSquadConfigs(), defaultSquadConfigs()]);
    setActiveSide(0);
  };

  const stopSession = useCallback(() => {
    sessionRef.current?.stop();
    sessionRef.current = null;
  }, []);

  const startLocalBattle = useCallback(() => {
    const seed = randomSeed();
    stopSession();
    const [a, b] = teamsRef.current;
    const nextMode = modeRef.current;
    const nextRhythm = rhythmRef.current;
    const bs = bossSizeRef.current;
    const bid = bossIdRef.current;
    const obj = objectiveRef.current;
    const boss = bs ? dataset.bosses[bid] ?? null : null;
    const world = new World({
      mode: nextMode, mapId: mapRef.current, seed, maxDuration: 300,
      teams: { a: JSON.parse(JSON.stringify(a)) as Build[], b: bs ? [] : (JSON.parse(JSON.stringify(b)) as Build[]) },
      mobs: bs && boss ? { b: [{ bossId: boss.id, hpScale: BOSS_SCALES[bs].hp, dmgScale: BOSS_SCALES[bs].dmg }] } : undefined,
      telegraph: { teams: [1], minDelay: 1.0 },
      ...(obj !== 'elimination' && !bs ? { objective: obj, objectiveTarget: objectiveTargetFor(obj) } : {}),
      behaviors: {
        a: JSON.parse(JSON.stringify(teamBehaviorsRef.current[0])) as UnitBehaviorConfig[],
        b: bs ? [] : (JSON.parse(JSON.stringify(teamBehaviorsRef.current[1])) as UnitBehaviorConfig[]),
      },
      squads: {
        a: JSON.parse(JSON.stringify(teamSquadsRef.current[0])) as SquadConfig[],
        b: JSON.parse(JSON.stringify(teamSquadsRef.current[1])) as SquadConfig[],
      },
    });
    battleKey.current += 1;
    setBattle({
      key: battleKey.current, world, localTeam: 0, aiTeam: 1, rhythm: nextRhythm, aiDifficulty: 'normal', tutorial: false,
      online: null, session: null, seed,
      matchLabel: bs && boss ? bossLabelFor(bs) + ' · ' + boss.name.es + ' · vs IA'
        : nextMode + (obj !== 'elimination' ? ' · ' + OBJECTIVE_LABELS[obj] : '') + ' · vs IA',
      opponentLabel: boss ? boss.role.es + ' · T' + boss.tier + ' ' + boss.dangerState + ' · semilla ' + String(seed).slice(-5) : 'IA (' + nextMode + ') · semilla ' + String(seed).slice(-5),
    });
    setOnline(null);
    setScreen('battle');
  }, [stopSession]);

  const startTutorial = useCallback((rhythm: GameRhythm) => {
    const seed = 2026;
    stopSession();
    const teamA = presetTeam('5v5', 'a');
    const teamB = presetTeam('5v5', 'b');
    const world = new World({
      mode: '5v5', mapId: 'highland-crossing', seed, maxDuration: 300,
      teams: { a: teamA, b: teamB },
      telegraph: { teams: [1], minDelay: 1.0 },
      // El tutorial mantiene el control manual por defecto para que la guía guiada tenga sentido.
      behaviors: { a: manualSlotBehaviors(teamA), b: defaultSlotBehaviors(teamB) },
    });
    battleKey.current += 1;
    setBattle({
      key: battleKey.current, world, localTeam: 0, aiTeam: 1, rhythm, aiDifficulty: 'easy', tutorial: true,
      online: null, session: null, seed,
      matchLabel: '5v5 · Batalla de ejemplo', opponentLabel: 'IA fácil · guía interactiva',
    });
    setOnline(null);
    setScreen('battle');
  }, [stopSession]);

  const startSquadExample = useCallback((rhythm: GameRhythm) => {
    const example = squadKiteExample();
    stopSession();
    const world = new World({
      mode: example.mode, mapId: example.mapId, seed: example.seed, maxDuration: example.maxDuration,
      objective: example.objective,
      teams: JSON.parse(JSON.stringify(example.teams)),
      behaviors: JSON.parse(JSON.stringify(example.behaviors)),
      squads: JSON.parse(JSON.stringify(example.squads)),
      telegraph: { teams: [1], minDelay: 1.0 },
    });
    battleKey.current += 1;
    setBattle({
      key: battleKey.current, world, localTeam: 0, aiTeam: 1, rhythm, aiDifficulty: 'normal', tutorial: false,
      exampleBattle: 'squad-kite', online: null, session: null, seed: example.seed,
      matchLabel: SQUAD_KITEO_EXAMPLE_LABEL,
      opponentLabel: 'IA · ' + SQUAD_KITEO_EXAMPLE_SUBTITLE + ' · semilla ' + example.seed,
    });
    setOnline(null);
    setScreen('battle');
  }, [stopSession]);

  const startBossExample = useCallback((exampleId: string) => {
    const example = bossExampleById(exampleId);
    if (!example) return;
    stopSession();
    const world = new World({
      mode: example.mode, mapId: example.mapId, seed: example.seed, maxDuration: example.maxDuration,
      teams: JSON.parse(JSON.stringify(example.teams)),
      mobs: JSON.parse(JSON.stringify(example.mobs)),
      telegraph: { teams: [1], minDelay: 1.0 },
      behaviors: JSON.parse(JSON.stringify(example.behaviors)),
      squads: JSON.parse(JSON.stringify(example.squads)),
    });
    battleKey.current += 1;
    setBattle({
      key: battleKey.current, world, localTeam: 0, aiTeam: 1, rhythm: 'realtime', aiDifficulty: 'normal', tutorial: false,
      exampleBattle: 'boss:' + example.id, online: null, session: null, seed: example.seed,
      matchLabel: example.label,
      opponentLabel: 'Ejemplo · ' + example.subtitle + ' · semilla ' + example.seed,
    });
    setOnline(null);
    setScreen('battle');
  }, [stopSession]);

  const startReplay = useCallback((replay: SavedReplay) => {
    stopSession();
    const { setup, commands } = replay;
    const world = createReplayWorld(setup);
    battleKey.current += 1;
    setBattle({
      key: battleKey.current, world, localTeam: 0, aiTeam: 1, rhythm: setup.rhythm,
      aiDifficulty: 'normal', tutorial: false, online: null, replayCommands: commands.slice(),
      replayAllCommands: commands.slice(), replaySetup: setup,
      session: null, seed: setup.seed,
      matchLabel: 'Replay · ' + replay.name,
      opponentLabel: setup.opponentLabel ?? (setup.rhythm === 'turns' ? 'Partida por turnos grabada' : 'Partida en tiempo real grabada'),
    });
    setOnline(null);
    setScreen('battle');
  }, [stopSession]);

  /**
   * Reconstruye el mundo de un replay hasta el instante indicado aplicando las
   * órdenes grabadas en su tick exacto. Devuelve el mundo avanzado y las
   * órdenes todavía pendientes para que BattleScreen continúe la reproducción.
   */
  const seekReplay = useCallback((time: number) => {
    setBattle((prev) => {
      if (!prev || !prev.replaySetup || !prev.replayAllCommands) return prev;
      const setup = prev.replaySetup;
      const sorted = prev.replayAllCommands.slice().sort((a, b) => a.tick - b.tick);
      const targetTick = Math.max(0, Math.min(Math.round(setup.maxDuration / 0.05), Math.round(time / 0.05)));
      const world = createReplayWorld(setup);
      let idx = 0;
      while (!world.result && world.tick < targetTick) {
        while (idx < sorted.length && sorted[idx].tick <= world.tick) world.applyCommand(sorted[idx].player, sorted[idx++]);
        world.step(0.05);
      }
      return { ...prev, world, replayCommands: sorted.slice(idx) };
    });
  }, []);

  const leaveOnline = useCallback(() => {
    stopSession();
    const ctx = onlineRef.current;
    if (ctx) {
      ctx.client.onFrameHandler = null;
      ctx.client.leave();
    }
    setOnline(null);
    setBattle(null);
    setScreen('menu');
  }, [stopSession]);

  const startOnlineBattle = useCallback((payload: StartPayload, client: NetClient) => {
    stopSession();
    const sendFrame = (turn: number, cmds: Command[]) => client.sendFrame(turn, cmds);
    let session: LockstepSession | TurnLockstepSession;
    let bridge: BattleOnlineBridge;
    if (payload.rhythm === 'turns') {
      const turnSession = new TurnLockstepSession(payload, sendFrame);
      client.onFrameHandler = (turn, from, cmds) => turnSession.receive(turn, from, cmds);
      bridge = {
        rhythm: 'turns', label: 'Por turnos online',
        getTurnState: () => turnSession.getState(),
        submitTurn: (cmds) => turnSession.submitLocal(cmds),
      };
      session = turnSession;
    } else {
      const rtSession = new LockstepSession(payload, sendFrame);
      client.onFrameHandler = (turn, from, cmds) => rtSession.receive(turn, from, cmds);
      rtSession.start();
      bridge = {
        rhythm: 'realtime', label: 'En línea · lockstep 100 ms',
        sendCommand: (cmd) => rtSession.enqueue(cmd),
      };
      session = rtSession;
    }
    sessionRef.current = session;
    const localTeam = payload.yourSide;
    const opp = (1 - localTeam) as 0 | 1;
    battleKey.current += 1;
    setBattle({
      key: battleKey.current, world: session.world, localTeam, aiTeam: null, rhythm: payload.rhythm ?? 'realtime',
      aiDifficulty: 'normal', tutorial: false, online: bridge, session, seed: payload.seed,
      matchLabel: payload.mode + ' · PvP online · ' + (payload.rhythm === 'turns' ? 'por turnos' : 'tiempo real'),
      opponentLabel: 'vs ' + (payload.names[opp] || 'Rival'),
    });
    setScreen('battle');
  }, [stopSession]);

  const openOnline = useCallback(() => {
    if (IS_STATIC_DEMO) return;
    const client = new NetClient();
    const ctx: OnlineCtx = { client, room: null, side: 0, code: null, notice: null, connecting: false };
    setOnline(ctx);
    onlineRef.current = ctx;
    client.handlers = {
      onRoom: (room, side, code) => {
        setOnline((prev) => (prev && prev.client === client ? { ...prev, room, side, code, notice: null, connecting: false } : prev));
      },
      onError: (message) => {
        setOnline((prev) => (prev && prev.client === client ? { ...prev, notice: message, connecting: false } : prev));
      },
      onStart: (payload) => startOnlineBattle(payload, client),
      onOpponentLeft: () => {
        if (screenRef.current === 'battle' && sessionRef.current) {
          stopSession();
          try { window.alert('El rival abandonó la partida.'); } catch { /* ignore */ }
          try { client.leave(); } catch { /* ignore */ }
          setOnline(null);
          setBattle(null);
          setScreen('menu');
        } else {
          setOnline((prev) => (prev && prev.client === client ? { ...prev, room: null, notice: 'El rival abandonó la sala.' } : prev));
        }
      },
      onClose: () => {
        if (screenRef.current === 'battle') {
          try { window.alert('Se perdió la conexión con el servidor de salas.'); } catch { /* ignore */ }
          stopSession();
          setOnline(null);
          setBattle(null);
          setScreen('menu');
        } else if (onlineRef.current?.client === client) {
          setOnline((prev) => (prev && prev.client === client ? { ...prev, connecting: false, notice: 'Conexión con el servidor cerrada.', room: null } : prev));
        }
      },
    };
    setScreen('online');
  }, [startOnlineBattle, stopSession]);

  const exitBattle = useCallback(() => {
    if (sessionRef.current) {
      leaveOnline();
      return;
    }
    setBattle(null);
    setScreen('lobby');
  }, [leaveOnline]);

  const manualModal = manualOpen ? <ManualModal onClose={() => setManualOpen(false)} /> : null;

  if (screen === 'menu') {
    return (
      <>
        <MainMenu onPlayAi={() => setScreen('lobby')} onPlayOnline={openOnline} onOpenManual={() => setManualOpen(true)} onTutorial={startTutorial} onSquadExample={startSquadExample} onBossExample={startBossExample} onPlayReplay={startReplay} onOpenBalance={() => setBalanceOpen(true)} />
        {manualModal}
        {balanceOpen && <BalanceModal onClose={() => setBalanceOpen(false)} />}
      </>
    );
  }

  if (screen === 'lobby') {
    const count = bossSize ?? MODE_SIZES[mode];
    return (
      <>
        <div className="lobby-screen">
          <header className="topbar">
            <div className="brand">
              <button type="button" className="btn ghost small" onClick={() => setScreen('menu')}><ChevronLeft size={15} /> Menú</button>
              <div><strong>Preparar batalla</strong><span>Modo, mapa, ritmo, composiciones y builds T7</span></div>
            </div>
            <div className="topbar-actions">
              {bossSize === null && <button type="button" className="btn ghost small" onClick={() => setCompareOpen(true)}><Scale size={15} /> Comparar A/B</button>}
              <button type="button" className="btn ghost small" onClick={() => setBalanceOpen(true)}><FlaskConical size={15} /> Pruebas automáticas</button>
              <button type="button" className="btn ghost small" onClick={() => setManualOpen(true)}><BookOpen size={15} /> Manual</button>
              <span className="data-pill">Datos: {dataset.meta.source.commit.slice(0, 7)}</span>
            </div>
          </header>
          <main className="lobby-main">
            <section className="lobby-config panel">
              <div className="config-group">
                <span className="config-label">Formato PvP</span>
                <div className="segmented">
                  {(['5v5', '10v10', '20v20'] as GameMode[]).map((m) => (
                    <button key={m} type="button" className={bossSize === null && mode === m ? 'active' : ''} onClick={() => changeMode(m)}>{m.replace('v', ' vs ')}</button>
                  ))}
                </div>
              </div>
              <div className="config-group">
                <span className="config-label">Encuentro PvE · jefes de Albion</span>
                <div className="segmented boss-sizes">
                  {BOSS_SIZES.map((n) => (
                    <button key={n} type="button" className={bossSize === n ? 'active' : ''} onClick={() => changeBossSize(n)}>{n} vs Jefe</button>
                  ))}
                </div>
              </div>
              {bossSize !== null && <BossPicker bossId={bossId} size={bossSize} onSelect={setBossId} />}
              {bossSize === null && (
                <div className="config-group">
                  <span className="config-label">Objetivo</span>
                  <div className="segmented objective-select" role="group" aria-label="Modo de objetivo">
                    {(['elimination', 'points', 'relic'] as ObjectiveKind[]).map((k) => (
                      <button key={k} type="button" className={objective === k ? 'active' : ''} onClick={() => setObjective(k)} title={OBJECTIVE_DESCRIPTIONS[k]}>{OBJECTIVE_LABELS[k]}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="config-group">
                <span className="config-label">Escenario</span>
                <div className="segmented maps">
                  {MAPS.map((m) => (
                    <button key={m.id} type="button" className={mapId === m.id ? 'active' : ''} onClick={() => setMapId(m.id)} title={m.subtitle}>{m.name}</button>
                  ))}
                </div>
              </div>
              <div className="config-group">
                <span className="config-label">Ritmo</span>
                <div className="segmented">
                  <button type="button" className={localRhythm === 'realtime' ? 'active' : ''} onClick={() => setLocalRhythm('realtime')}>Tiempo real</button>
                  <button type="button" className={localRhythm === 'turns' ? 'active' : ''} onClick={() => setLocalRhythm('turns')}>Por turnos</button>
                </div>
              </div>
              <div className="config-desc">
                <strong>{bossSize !== null ? bossLabelFor(bossSize) + ' · ' + (dataset.bosses[bossId]?.name.es ?? '') : mode.replace('v', ' vs ') + ' · ' + OBJECTIVE_LABELS[objective]}</strong> · {count} unidades · T7.0 · {localRhythm === 'turns' ? 'WEGO: planificar y resolver 2,0 s por turno' : 'tiempo real con pausa y velocidad 2×'} · {bossSize !== null ? 'eliminación del jefe' : OBJECTIVE_DESCRIPTIONS[objective]} · {MAPS.find((m) => m.id === mapId)?.name} — {MAPS.find((m) => m.id === mapId)?.subtitle}
              </div>
              <button type="button" className="btn primary big" onClick={startLocalBattle}>
                <span className="btn-icon"><Play size={18} /></span>
                <span><strong>{bossSize !== null ? 'Iniciar encuentro contra el jefe' : 'Iniciar batalla contra la IA'}</strong><small>{bossSize !== null ? 'Juegas con el equipo Azul; la IA controla las habilidades reales del jefe' : 'Juegas con el equipo Azul; la IA controla el equipo Rojo'}</small></span>
              </button>
            </section>

            <TeamBuilder
              mode={mode}
              count={count}
              teams={teams}
              visibleSides={bossSize !== null ? [0] : [0, 1]}
              sideLabels={bossSize !== null ? ['Tu equipo (Azul)', 'Jefe (IA)'] : ['Equipo Azul (tú)', 'Equipo Rojo (IA)']}
              editableSides={[true, bossSize === null]}
              activeSide={activeSide}
              onActiveSide={setActiveSide}
              onEditBuild={(side, index) => setEditing({ side, index })}
              onPreset={(side) => (bossSize !== null ? bossPresetTeam(bossSize) : presetTeam(mode, side === 0 ? 'a' : 'b'))}
              onSetTeam={(side, builds) => {
                setTeams((prev) => {
                  const copy: [Build[], Build[]] = [prev[0].slice(), prev[1].slice()];
                  copy[side] = builds;
                  return copy;
                });
              }}
              behaviors={teamBehaviors}
              onSetBehaviors={(side, list) => {
                setTeamBehaviors((prev) => {
                  const copy: [UnitBehaviorConfig[], UnitBehaviorConfig[]] = [prev[0], prev[1]];
                  copy[side] = list;
                  return copy;
                });
              }}
              squads={teamSquads}
              onSetSquads={(side, list) => {
                setTeamSquads((prev) => {
                  const copy: [SquadConfig[], SquadConfig[]] = [prev[0], prev[1]];
                  copy[side] = sanitizeSquadConfigs(list);
                  return copy;
                });
              }}
            />
            <p className="lobby-footnote">
              Ambas plantillas y cualquier build personalizada se validan antes de empezar: ranuras, armas a dos manos, habilidades disponibles y soporte del intérprete. Las builds incompatibles no se pueden aplicar. En «Por turnos» cada jugador prepara órdenes y se resuelven 2,0 s de combate al finalizar.
            </p>
          </main>
          {editing && (
            <BuildEditor
              build={teams[editing.side][editing.index]}
              title={'Editar build · ' + (editing.side === 0 ? 'Equipo Azul' : 'Equipo Rojo') + ' · ranura ' + (editing.index + 1)}
              onClose={() => setEditing(null)}
              onChange={(next) => {
                const oldBuild = teams[editing.side][editing.index];
                setTeams((prev) => {
                  const copy: [Build[], Build[]] = [prev[0].slice(), prev[1].slice()];
                  copy[editing.side] = copy[editing.side].slice();
                  copy[editing.side][editing.index] = next;
                  return copy;
                });
                setTeamBehaviors((prev) => {
                  const a = alignSlotBehaviors(teamsRef.current[0], prev[0]);
                  const b = alignSlotBehaviors(teamsRef.current[1], prev[1]);
                  const list = editing.side === 0 ? a : b;
                  const cfg = list[editing.index] ?? defaultSlotBehavior(oldBuild);
                  const oldDefault = defaultSlotBehavior(oldBuild).profileId;
                  const newDefault = defaultSlotBehavior(next);
                  if (cfg.profileId === oldDefault && newDefault.profileId !== oldDefault) {
                    list[editing.index] = { ...newDefault, mode: cfg.mode, squadId: cfg.squadId, anchor: cfg.anchor };
                  }
                  return editing.side === 0 ? [list, b] : [a, list];
                });
                setEditing(null);
              }}
            />
          )}
        </div>
        {manualModal}
        {compareOpen && bossSize === null && (
          <CompareModal mode={mode} mapId={mapId} teams={teams} behaviors={teamBehaviors} squads={teamSquads} onClose={() => setCompareOpen(false)} objective={objective} objectiveTarget={objectiveTargetFor(objective)} />
        )}
        {balanceOpen && <BalanceModal onClose={() => setBalanceOpen(false)} />}
      </>
    );
  }

  if (screen === 'online' && online) {
    return (
      <>
        <NetLobby
          client={online.client}
          room={online.room}
          side={online.side}
          code={online.code}
          notice={online.notice}
          connecting={online.connecting}
          initialMode={mode}
          initialMapId={mapId}
          initialRhythm={localRhythm}
          onExit={() => {
            stopSession();
            online.client.onFrameHandler = null;
            online.client.leave();
            setOnline(null);
            setScreen('menu');
          }}
        />
        {manualModal}
      </>
    );
  }

  if (screen === 'battle' && battle) {
    const isOnline = !!battle.online;
    const bossExampleId = battle.exampleBattle?.startsWith('boss:') ? battle.exampleBattle.slice(5) : null;
    const rematch = battle.tutorial ? () => startTutorial(battle.rhythm)
      : battle.exampleBattle === 'squad-kite' ? () => startSquadExample(battle.rhythm)
        : bossExampleId ? () => startBossExample(bossExampleId)
          : startLocalBattle;
    return (
      <>
        <BattleScreen
          key={battle.key}
          world={battle.world}
          localTeam={battle.localTeam}
          aiTeam={battle.aiTeam}
          rhythm={battle.rhythm}
          aiDifficulty={battle.aiDifficulty}
          tutorial={battle.tutorial}
          exampleBattle={battle.exampleBattle ?? null}
          online={battle.online}
          replayCommands={battle.replayCommands}
          matchLabel={battle.matchLabel}
          opponentLabel={battle.opponentLabel}
          onExit={exitBattle}
          onRematch={isOnline ? undefined : rematch}
          rematchLabel={battle.tutorial ? 'Repetir ejemplo' : battle.exampleBattle === 'squad-kite' ? 'Repetir ejemplo de kiteo' : bossExampleId ? 'Repetir ejemplo contra jefe' : 'Revancha (nueva semilla)'}
          onOpenManual={() => setManualOpen(true)}
          onSeekReplay={seekReplay}
        />
        {manualModal}
      </>
    );
  }

  return (
    <>
      <MainMenu onPlayAi={() => setScreen('lobby')} onPlayOnline={openOnline} onOpenManual={() => setManualOpen(true)} onTutorial={startTutorial} onSquadExample={startSquadExample} onBossExample={startBossExample} onPlayReplay={startReplay} onOpenBalance={() => setBalanceOpen(true)} />
      {manualModal}
      {balanceOpen && <BalanceModal onClose={() => setBalanceOpen(false)} />}
    </>
  );
}
