import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dataset, items, spellName, spells } from '../data';
import { BarChart3, BookOpen, Bot, Box, Check, ChevronDown, ChevronUp, Clock, Crown, Crosshair, Eye, EyeOff, FastForward, Flag, Focus, Footprints, GraduationCap, Grid2X2, Heart, LogOut, PanelRightClose, PanelRightOpen, Pause, Play, RotateCcw, RotateCw, Shield, Skull, Sparkles, Swords, Target, Users, Zap, ZoomIn, ZoomOut } from 'lucide-react';
import { AIController } from '../engine/ai';
import { AutopilotController, autopilotTurnCommands } from '../engine/autopilot';
import { BossAIController } from '../engine/bossai';
import { baseEnergyCost, getSpell, previewSpell, targetKind, targetingInfo } from '../engine/spellmath';
import { builtinBehaviorProfiles, cloneBehaviorProfile } from '../engine/behavior';
import { ANCHOR_KIND_LABELS, defaultAnchor, resolveAnchor, sanitizeAnchor, SQUAD_IDS } from '../engine/squad';
import type { AbilityKey, BehaviorAnchor, BehaviorMode, BehaviorProfile, Command, GameRhythm, SquadStatus, Stance, TargetPriority, TeamId, UnitState } from '../engine/types';
import { World } from '../engine/world';
import { clampTurnOrders, planTurnCommand, turnMoveRange } from '../engine/turnPlanning';
import type { TurnSyncState } from '../net/client';
import { BattleCanvas, type AimState } from './BattleCanvas';
import { BattleSummaryPanel } from './BattleSummaryPanel';
import { BattleMinimap } from './BattleMinimap';
import { BattleTimelinePanel } from './TimelineCharts';
import { exportBattleSnapshot, type HeatmapMode } from './exportImage';
import { SfxControls } from './SfxControls';
import { sfx } from './audio';
import { assetUrl } from './assetUrl';
import { DEFAULT_BATTLE_VIEW, MAX_ZOOM, MIN_ZOOM, ROTATE_STEP_DEG, ZOOM_STEP, clampZoom, normalizeYaw, type BattleView } from './camera';
import { ItemIcon, SpellIcon, SupportBadge } from './icons';
import { ResultPanel } from './ResultPanel';
import { loadCustomBehaviors, saveReplay } from '../engine/storage';

const HOTKEYS: Array<{ key: AbilityKey; label: string; title: string }> = [
  { key: 'q', label: 'Q', title: 'Habilidad Q del arma' },
  { key: 'w', label: 'W', title: 'Habilidad W del arma' },
  { key: 'e', label: 'E', title: 'Habilidad E del arma' },
  { key: 'armor', label: 'R', title: 'Habilidad activa del pecho' },
  { key: 'head', label: 'D', title: 'Habilidad activa del casco' },
  { key: 'shoes', label: 'F', title: 'Habilidad activa de las botas' },
  { key: 'potion', label: '1', title: 'Poción' },
];

const KEY_BY_CODE: Record<string, AbilityKey> = {
  KeyQ: 'q', KeyW: 'w', KeyE: 'e', KeyR: 'armor', KeyD: 'head', KeyF: 'shoes', Digit1: 'potion',
};

const TURN_TICKS = 40;
const TURN_PLANNING_SECONDS = 60;

const STANCE_LABEL: Record<Stance, string> = { aggressive: 'Agresiva', defensive: 'Defensiva', hold: 'Mantener' };
const PRIORITY_LABEL: Record<TargetPriority, string> = { nearest: 'Más cercano', lowestHp: 'Menos salud', healer: 'Sanador', boss: 'Jefe / héroe' };
const MANUAL_ORDER_TYPES = new Set<Command['type']>(['move', 'attack', 'attackMove', 'cast', 'stop', 'hold', 'stance', 'priority']);

export interface BattleOnlineBridge {
  rhythm: GameRhythm;
  label?: string;
  /** Tiempo real: encola un comando para el próximo turno lockstep. */
  sendCommand?: (cmd: Command) => void;
  /** Por turnos: estado de la ronda y envío de la trama al finalizar. */
  getTurnState?: () => TurnSyncState;
  submitTurn?: (commands: Command[]) => boolean;
}

export interface TutorialFlags {
  select: boolean;
  move: boolean;
  attack: boolean;
  q: boolean;
  e: boolean;
  potion: boolean;
  /** Ejemplo de escuadrones: el jugador cambió control, ancla o escuadrón. */
  change: boolean;
}

const TUTORIAL_STEPS: Array<{ key: keyof TutorialFlags | 'win'; label: string; hint: string }> = [
  { key: 'select', label: 'Selecciona una unidad tuya', hint: 'Clic izquierdo sobre una unidad azul o sobre una tarjeta del panel derecho.' },
  { key: 'move', label: 'Muévete por el campo', hint: 'Selecciona unidades y haz clic derecho en el suelo.' },
  { key: 'attack', label: 'Ataca a un enemigo', hint: 'Clic derecho sobre un enemigo, o pulsa A y haz clic en el suelo.' },
  { key: 'q', label: 'Lanza una habilidad Q', hint: 'Pulsa Q y después haz clic en el objetivo o en el suelo.' },
  { key: 'e', label: 'Lanza una habilidad E', hint: 'Pulsa E y elige el objetivo. El tanque tiene Placaje: úsalo sobre el suelo, cerca de los enemigos.' },
  { key: 'potion', label: 'Bebe una poción', hint: 'Selecciona una unidad y pulsa 1. La poción de resistencia se gasta hasta el final de la batalla o hasta enfriar.' },
  { key: 'win', label: 'Gana la batalla', hint: 'Elimina a todas las unidades rojas. La IA de ejemplo no usa habilidades ni pociones.' },
];

interface Props {
  world: World;
  localTeam: TeamId;
  aiTeam: TeamId | null;
  rhythm?: GameRhythm;
  aiDifficulty?: 'normal' | 'easy';
  tutorial?: boolean;
  /** Batalla de ejemplo guiada adicional (p. ej. 'squad-kite'). */
  exampleBattle?: string | null;
  online?: BattleOnlineBridge | null;
  /** Órdenes grabadas para reproducir una partida determinista. */
  replayCommands?: Command[];
  matchLabel: string;
  opponentLabel: string;
  onExit: () => void;
  onRematch?: () => void;
  rematchLabel?: string;
  onOpenManual?: () => void;
  /** Salta a un instante (en segundos) durante la reproducción de un replay. */
  onSeekReplay?: (time: number) => void;
}

function fmtTime(t: number): string {
  const s = Math.max(0, Math.floor(t));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function ccLabel(t: string | undefined): string {
  const map: Record<string, string> = { stun: 'Aturdido', root: 'Inmovilizado', silence: 'Silenciado', slow: 'Ralentizado', forcedmovement: 'Empujado', knockback: 'Derribado', pull: 'Arrastrado', cannotattack: 'Sin ataque', transformed: 'Polimorfo' };
  return map[t ?? ''] ?? t ?? 'CC';
}

export function bossIconPath(bossId: string | undefined): string | null {
  const b = bossId ? dataset.bosses[bossId] : undefined;
  return b ? assetUrl('bosses/' + b.icon) : null;
}

export function unitTitle(unit: UnitState): string {
  if (unit.isBoss) {
    const b = unit.bossId ? dataset.bosses[unit.bossId] : undefined;
    return b ? b.name.es : unit.build.name ?? 'Jefe';
  }
  const base = unit.build.name ?? items.weapons[unit.build.weapon]?.names.es ?? unit.build.weapon;
  return unit.form ? base + ' · ' + unit.form.name.es : base;
}

function UnitPortrait({ unit, size }: { unit: UnitState; size: number }) {
  const bossIcon = unit.isBoss ? bossIconPath(unit.bossId) : null;
  if (bossIcon) return <img className="item-icon boss-portrait" src={bossIcon} alt={unitTitle(unit)} title={unitTitle(unit)} width={size} height={size} draggable={false} />;
  return <ItemIcon id={unit.build.weapon} size={size} />;
}

export function BattleScreen({ world, localTeam, aiTeam, rhythm = 'realtime', aiDifficulty = 'normal', tutorial = false, exampleBattle = null, online, replayCommands, matchLabel, opponentLabel, onExit, onRematch, rematchLabel = 'Revancha', onOpenManual, onSeekReplay }: Props) {
  const isReplay = Array.isArray(replayCommands);
  const guidedExample = tutorial || exampleBattle === 'squad-kite';
  const onlineTurns = online && online.rhythm === 'turns' ? online : null;
  const onlineRealtime = online && online.rhythm !== 'turns' ? online : null;
  const effectiveRhythm: GameRhythm = isReplay ? 'realtime' : online ? online.rhythm : rhythm;
  const isTurns = effectiveRhythm === 'turns';

  const [selectedIds, setSelectedIds] = useState<string[]>(() => world.units.filter((u) => u.team === localTeam).map((u) => u.id));
  const [activeUnitId, setActiveUnitId] = useState<string | null>(() => world.units.find((u) => u.team === localTeam)?.id ?? null);
  const [aim, setAim] = useState<AimState | null>(null);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [, setUiTick] = useState(0);
  const [showLog, setShowLog] = useState(false);
  const [localPhase, setLocalPhase] = useState<'plan' | 'resolve'>('plan');
  const [localRound, setLocalRound] = useState(1);
  const [tutorialHidden, setTutorialHidden] = useState(false);
  const [hoveredAbility, setHoveredAbility] = useState<AbilityKey | null>(null);
  const [hoverUnitId, setHoverUnitId] = useState<string | null>(null);
  const [view, setView] = useState<BattleView>(DEFAULT_BATTLE_VIEW);
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>('off');
  const [sideOpen, setSideOpen] = useState(true);
  const [sideTab, setSideTabState] = useState<'summary' | 'units' | 'log'>(() => {
    try {
      const saved = localStorage.getItem('albion-zvz-side-tab-v1');
      return saved === 'units' || saved === 'log' || saved === 'summary' ? saved : 'summary';
    } catch { return 'summary'; }
  });
  const setSideTab = (tab: 'summary' | 'units' | 'log') => {
    setSideTabState(tab);
    try { localStorage.setItem('albion-zvz-side-tab-v1', tab); } catch { /* sin almacenamiento */ }
  };
  const [orderFeedback, setOrderFeedback] = useState<{ id: number; text: string } | null>(null);
  const [groupsVersion, setGroupsVersion] = useState(0);
  const controlGroupsRef = useRef<Record<number, string[]>>({});
  const tutorialFlagsRef = useRef<TutorialFlags>({ select: false, move: false, attack: false, q: false, e: false, potion: false, change: false });
  const planQueueRef = useRef<Command[]>([]);
  const [planVersion, setPlanVersion] = useState(0);
  const advance = useCallback(() => setPlanVersion((v) => v + 1), []);

  const pausedRef = useRef(paused);
  const speedRef = useRef(speed);
  const phaseRef = useRef<'plan' | 'resolve'>('plan');
  const ticksLeftRef = useRef(0);
  const resolveAccRef = useRef(0);
  const roundRef = useRef(1);
  const resolveLockRef = useRef(false);
  pausedRef.current = paused;
  speedRef.current = speed;
  phaseRef.current = localPhase;

  // ── Bucles de simulación local (solo vs IA) ─────────────────────────────────
  useEffect(() => {
    if (online) return;
    const bossEncounter = aiTeam !== null && world.units.some((u) => u.team === aiTeam && u.isBoss);
    if (!isTurns) {
      const ai = !isReplay && aiTeam !== null
        ? (bossEncounter ? new BossAIController(aiTeam, world)
          : tutorial ? new AIController(aiTeam, world, { difficulty: aiDifficulty })
            : new AutopilotController(aiTeam, world))
        : null;
      const localAuto = !isReplay ? new AutopilotController(localTeam, world) : null;
      // Reproducción determinista: se reaplican las órdenes grabadas en su tick exacto.
      const replayQueue = isReplay ? replayCommands!.slice().sort((a, b) => a.tick - b.tick) : [];
      let replayIdx = 0;
      const applyReplayDue = () => {
        while (replayIdx < replayQueue.length && replayQueue[replayIdx].tick <= world.tick) {
          const c = replayQueue[replayIdx++];
          world.applyCommand(c.player, c);
        }
      };
      let raf = 0;
      let last = performance.now();
      let acc = 0;
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (pausedRef.current || world.result) return;
        acc += dt * speedRef.current;
        let steps = 0;
        while (acc >= 0.05 && steps < 8) {
          if (isReplay) applyReplayDue();
          else {
            localAuto?.tick();
            ai?.tick();
          }
          world.step(0.05);
          acc -= 0.05;
          steps++;
          if (world.result) break;
        }
        if (steps >= 8) acc = 0;
      };
      raf = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(raf);
    }
    // Turnos: solo se simula durante la fase de resolución (2,0 s por turno).
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (world.result || phaseRef.current !== 'resolve') return;
      let remainingDt = dt * speedRef.current;
      if (pausedRef.current) return;
      resolveAccRef.current += remainingDt;
      while (resolveAccRef.current >= 0.05 && ticksLeftRef.current > 0 && !world.result) {
        world.step(0.05);
        resolveAccRef.current -= 0.05;
        ticksLeftRef.current -= 1;
      }
      if (ticksLeftRef.current <= 0 || world.result) {
        ticksLeftRef.current = 0;
        world.endTurnResolution();
        phaseRef.current = 'plan';
        setLocalPhase('plan');
        if (!world.result) {
          roundRef.current += 1;
          setLocalRound(roundRef.current);
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [world, aiTeam, online, isTurns, aiDifficulty, isReplay, replayCommands, localTeam, tutorial]);

  // Audio procedural: procesa las señales del mundo (local, online, turnos y replays) y desbloquea WebAudio con el primer gesto.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      sfx.processWorld(world, localTeam);
    };
    raf = requestAnimationFrame(loop);
    const unlock = () => sfx.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [world, localTeam]);

  useEffect(() => {
    const id = window.setInterval(() => setUiTick((v) => v + 1), 100);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!orderFeedback) return;
    const id = window.setTimeout(() => setOrderFeedback((cur) => (cur && cur.id === orderFeedback.id ? null : cur)), 1500);
    return () => window.clearTimeout(id);
  }, [orderFeedback]);

  useEffect(() => {
    if (world.result) setAim(null);
  }, [world.result, world.version]);

  // Guarda automáticamente el replay de las partidas locales (excepto tutorial y reproducciones).
  const replaySavedRef = useRef(false);
  useEffect(() => {
    if (!world.result || online || guidedExample || isReplay || replaySavedRef.current) return;
    replaySavedRef.current = true;
    const hhmm = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    saveReplay(
      { ...world.initialSetup, rhythm, matchLabel, opponentLabel },
      world.recordedCommands,
      matchLabel + ' · ' + hhmm,
    );
  }, [world.result, world.version, online, guidedExample, isReplay, rhythm, matchLabel, opponentLabel, world]);

  const onlineTurnState = onlineTurns?.getTurnState ? onlineTurns.getTurnState() : null;
  const onlineTurnSubmitted = !!onlineTurnState?.submitted;
  const onlineRound = onlineTurnState?.round ?? 0;
  const turnDeadlineRef = useRef(0);
  useEffect(() => {
    if (!onlineTurns) return;
    turnDeadlineRef.current = Date.now() + TURN_PLANNING_SECONDS * 1000;
  }, [onlineTurns, onlineRound]);
  useEffect(() => {
    if (!onlineTurns) return;
    const id = window.setInterval(() => {
      const st = onlineTurns.getTurnState?.();
      if (!st || st.submitted || !st.canSubmit || world.result) return;
      if (Date.now() >= turnDeadlineRef.current) {
        const ok = onlineTurns.submitTurn?.(planQueueRef.current.slice());
        if (ok) { planQueueRef.current = []; setAim(null); advance(); }
      }
    }, 400);
    return () => window.clearInterval(id);
  }, [onlineTurns, world, advance]);
  const canIssueNow = isReplay ? false : online
    ? onlineTurns
      ? !onlineTurnState?.submitted && !!onlineTurnState?.canSubmit
      : true
    : isTurns
      ? localPhase === 'plan'
      : true;

  const markFlag = useCallback((partial: Partial<Record<keyof TutorialFlags, boolean>>) => {
    if (!guidedExample) return;
    const f = tutorialFlagsRef.current;
    let changed = false;
    for (const [k, v] of Object.entries(partial) as Array<[keyof TutorialFlags, boolean]>) {
      if (v && !f[k]) { f[k] = true; changed = true; }
    }
    if (changed) setPlanVersion((x) => x + 1);
  }, [guidedExample]);

  const applyCommandNow = useCallback((partial: Omit<Command, 'tick' | 'player'>) => {
    const cmd: Command = { ...partial, tick: onlineRealtime ? 0 : world.tick, player: localTeam };
    if (onlineRealtime) {
      onlineRealtime.sendCommand?.(cmd);
    } else {
      world.applyCommand(localTeam, cmd);
    }
  }, [onlineRealtime, world, localTeam]);

  const queuePlannedCommand = useCallback((partial: Omit<Command, 'tick' | 'player'>) => {
    planQueueRef.current = planTurnCommand(world, planQueueRef.current, partial, localTeam);
    advance();
  }, [world, localTeam, advance]);

  const changeBehavior = useCallback((unitIds: string[], mode: BehaviorMode | undefined, profile?: BehaviorProfile, extra?: { squadId?: string; anchor?: BehaviorAnchor }) => {
    if (world.result || isReplay || !canIssueNow) return;
    const ids = unitIds.filter((id) => {
      const u = world.get(id);
      return !!u && u.alive && u.team === localTeam;
    });
    if (!ids.length || (!mode && !profile && !extra?.squadId && !extra?.anchor)) return;
    const parts: string[] = [];
    if (mode) parts.push(mode === 'manual' ? '✋ Manual' : '🤖 Auto');
    if (profile) parts.push('Perfil: ' + profile.name);
    if (extra?.squadId) {
      const cfg = world.getSquadConfig(localTeam, extra.squadId);
      parts.push('Escuadrón: ' + cfg.name);
    }
    if (extra?.anchor) parts.push('Ancla: ' + ANCHOR_KIND_LABELS[extra.anchor.kind] + ' (' + extra.anchor.radius + ' m)');
    if (exampleBattle === 'squad-kite') markFlag({ change: true });
    const countTxt = ids.length === 1 ? '1 unidad' : ids.length + ' unidades';
    setOrderFeedback({ id: Date.now() + Math.random(), text: (isTurns ? 'Preparada: ' : '') + parts.join(' · ') + ' · ' + countTxt });
    sfx.ui();
    const partial: Omit<Command, 'tick' | 'player'> = {
      type: 'behavior', unitIds: ids,
      ...(mode ? { behaviorMode: mode } : {}),
      ...(profile ? { behaviorProfile: cloneBehaviorProfile(profile), behaviorProfileId: profile.id } : {}),
      ...(extra?.squadId ? { squadId: extra.squadId } : {}),
      ...(extra?.anchor ? { anchor: extra.anchor } : {}),
    };
    if (!isTurns) {
      if (onlineRealtime) onlineRealtime.sendCommand?.({ ...partial, tick: 0, player: localTeam });
      else world.applyCommand(localTeam, { ...partial, tick: world.tick, player: localTeam });
      return;
    }
    queuePlannedCommand({ ...partial, queue: undefined });
  }, [world, localTeam, isReplay, isTurns, onlineRealtime, canIssueNow, queuePlannedCommand, exampleBattle, markFlag]);

  const issueCommand = useCallback((partial: Omit<Command, 'tick' | 'player'>) => {
    if (world.result || isReplay) return;
    if (isTurns && !canIssueNow) return;
    const queued = !isTurns && !!partial.queue && (partial.type === 'move' || partial.type === 'attack' || partial.type === 'attackMove' || partial.type === 'cast');
    if (tutorial) {
      if (partial.type === 'move' || partial.type === 'attackMove') markFlag({ move: true });
      if (partial.type === 'attack' || partial.type === 'attackMove') markFlag({ attack: true });
      if (partial.type === 'cast' && partial.abilityKey) {
        if (partial.abilityKey === 'q') markFlag({ q: true });
        if (partial.abilityKey === 'e') markFlag({ e: true });
        if (partial.abilityKey === 'potion') markFlag({ potion: true });
      }
    }
    const countTxt = partial.unitIds.length === 1 ? '1 unidad' : partial.unitIds.length + ' unidades';
    // Una orden manual sobre unidades en Auto las pasa a control manual para que el
    // autopiloto no sobrescriba la intervención; se puede devolver a Auto cuando quieras.
    const autoUnitIds = partial.type !== 'behavior' && MANUAL_ORDER_TYPES.has(partial.type)
      ? partial.unitIds.filter((id) => {
        const u = world.get(id);
        return !!u && u.alive && u.team === localTeam && u.behaviorMode === 'auto';
      })
      : [];
    let fb = '';
    if (partial.type === 'move') fb = (queued ? '↪ ' : '➜ ') + (queued ? 'Encolar mover' : 'Mover') + ' · ' + countTxt;
    else if (partial.type === 'attack') fb = (queued ? '↪ ' : '⚔ ') + (queued ? 'Encolar atacar' : 'Atacar') + ' · ' + countTxt;
    else if (partial.type === 'attackMove') fb = (queued ? '↪ ' : '⚔➜ ') + (queued ? 'Encolar ataque-movimiento' : 'Ataque-movimiento') + ' · ' + countTxt;
    else if (partial.type === 'stop') fb = '■ Alto · ' + countTxt;
    else if (partial.type === 'hold') fb = '✋ Mantener · ' + countTxt;
    else if (partial.type === 'stance' && partial.stance) fb = '🛡 Postura: ' + STANCE_LABEL[partial.stance] + ' · ' + countTxt;
    else if (partial.type === 'priority' && partial.priority) fb = '🎯 Prioridad: ' + PRIORITY_LABEL[partial.priority] + ' · ' + countTxt;
    else if (partial.type === 'cast' && partial.abilityKey) fb = (queued ? '↪ ' : '✨ ') + (queued ? 'Encolar ' : '') + planLabel('cast', partial.abilityKey) + ' · ' + countTxt;
    if (fb && autoUnitIds.length) fb += ' · Control manual';
    if (fb) setOrderFeedback({ id: Date.now() + Math.random(), text: (isTurns ? 'Preparada: ' : '') + fb });
    sfx.ui();
    const outPartial = isTurns ? { ...partial, queue: undefined } : partial;
    const dispatch = (p: Omit<Command, 'tick' | 'player'>) => {
      const pp = isTurns ? { ...p, queue: undefined } : p;
      if (!isTurns) {
        if (onlineRealtime) {
          const cmd: Command = { ...pp, tick: 0, player: localTeam };
          onlineRealtime.sendCommand?.(cmd);
        } else {
          world.applyCommand(localTeam, { ...pp, tick: world.tick, player: localTeam });
        }
        return;
      }
      queuePlannedCommand(pp);
    };
    if (autoUnitIds.length) dispatch({ type: 'behavior', unitIds: autoUnitIds, behaviorMode: 'manual' });
    dispatch(outPartial);
  }, [world, localTeam, isTurns, onlineRealtime, canIssueNow, queuePlannedCommand, tutorial, markFlag, isReplay]);

  const endTurn = useCallback(() => {
    if (world.result) return;
    if (onlineTurns) {
      const st = onlineTurns.getTurnState?.();
      if (!st?.canSubmit) return;
      const cmds = planQueueRef.current.slice();
      const ok = onlineTurns.submitTurn?.(cmds);
      if (ok) {
        planQueueRef.current = [];
        setAim(null);
        advance();
      }
      return;
    }
    if (!isTurns || phaseRef.current !== 'plan') return;
    // 1) La IA planifica sobre el estado congelado; 2) se aplican las órdenes de ambos; 3) resolución de 2,0 s.
    let aiCmds: Command[] = [];
    if (aiTeam !== null) {
      const bossEncounter = world.units.some((u) => u.team === aiTeam && u.isBoss);
      const planner = bossEncounter
        ? new BossAIController(aiTeam, world, { plan: true })
        : tutorial
          ? new AIController(aiTeam, world, { plan: true, difficulty: aiDifficulty })
          : new AutopilotController(aiTeam, world, { plan: true });
      aiCmds = clampTurnOrders(world, planner.planTurn());
    }
    // Una sola acción por unidad y turno; además el Mundo limita a una habilidad
    // por unidad durante la ventana de resolución (no se pueden lanzar dos a la vez).
    // Las unidades locales en Auto añaden su plan de turno según su perfil.
    const rawPlayer = planQueueRef.current.slice();
    const autoPlayer = autopilotTurnCommands(world, localTeam, rawPlayer);
    const playerCmds = clampTurnOrders(world, [...rawPlayer, ...autoPlayer]).map((cmd) => ({ ...cmd, tick: world.tick }));
    world.beginTurnResolution();
    for (const cmd of playerCmds) world.applyCommand(localTeam, { ...cmd, tick: world.tick, player: localTeam });
    for (const cmd of aiCmds) world.applyCommand(aiTeam!, cmd);
    planQueueRef.current = [];
    setAim(null);
    ticksLeftRef.current = TURN_TICKS;
    resolveAccRef.current = 0;
    phaseRef.current = 'resolve';
    setLocalPhase('resolve');
    advance();
  }, [world, onlineTurns, isTurns, localTeam, aiTeam, aiDifficulty, advance, tutorial]);

  const selectedAlive = useMemo(() => selectedIds.filter((id) => world.get(id)?.alive), [selectedIds, world, world.version, planVersion]);
  const activeUnit = useMemo(() => {
    const a = world.get(activeUnitId);
    if (a && a.alive && a.team === localTeam) return a;
    const first = world.get(selectedAlive[0]);
    return first && first.alive ? first : null;
  }, [activeUnitId, selectedAlive, world, world.version]);
  const primary = activeUnit ?? world.units.find((u) => u.alive && u.team === localTeam) ?? null;
  const castingNow = !!primary?.casting;
  const [customProfiles] = useState<BehaviorProfile[]>(() => loadCustomBehaviors());
  const profileChoices = useMemo(() => {
    const map = new Map<string, BehaviorProfile>();
    for (const p of builtinBehaviorProfiles()) map.set(p.id, p);
    for (const p of customProfiles) map.set(p.id, p);
    for (const u of world.units) if (u.behaviorProfile) map.set(u.behaviorProfile.id, u.behaviorProfile);
    return [...map.values()];
  }, [customProfiles, world]);

  const triggerAbility = useCallback((key: AbilityKey, queue = false) => {
    if (!canIssueNow) return;
    const ids = selectedIds.filter((id) => world.get(id)?.alive && world.get(id)!.team === localTeam);
    if (!ids.length) return;
    const ref = primary && primary.alive ? primary : world.get(ids[0]);
    if (!ref) return;
    if (ref.casting) {
      const ch = !!ref.casting.channel;
      const spellNm = ref.abilities[ref.casting.abilityKey]?.label?.es ?? spellName(ref.casting.spellId);
      setOrderFeedback({ id: Date.now() + Math.random(), text: (ch ? 'Canalizando ' : 'Casteando ') + spellNm + '… no puedes lanzar otra habilidad' });
      return;
    }
    const ab = ref.abilities[key];
    const sp = getSpell(world.currentSpellId(ref, key));
    if (!ab || !sp) return;
    const tk = targetKind(sp);
    if (tk === 'self' || String(sp.target ?? '') === 'storedtarget') {
      issueCommand({ type: 'cast', unitIds: ids, abilityKey: key, pos: ref.pos, targetUnitId: ref.id, ...(queue ? { queue: true } : {}) });
      setAim(null);
      return;
    }
    if (aim && aim.type === 'ability' && aim.abilityKey === key) { setAim(null); return; }
    setAim({ type: 'ability', abilityKey: key, targetKind: tk, ...(queue ? { queue: true } : {}) });
  }, [selectedIds, primary, issueCommand, aim, canIssueNow, world]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const tgt = ev.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT')) return;
      if (world.result) return;
      // Grupos de control: Ctrl+1…6 guarda la selección; Mayús/Alt+1…6 la recupera.
      const digitMatch = /^Digit([1-6])$/.exec(ev.code);
      if (digitMatch) {
        const n = Number(digitMatch[1]);
        if (ev.ctrlKey || ev.metaKey) {
          ev.preventDefault();
          const ids = selectedIds.filter((id) => world.get(id)?.alive && world.get(id)!.team === localTeam);
          if (ids.length) {
            controlGroupsRef.current[n] = ids.slice();
            setGroupsVersion((v) => v + 1);
            setOrderFeedback({ id: Date.now() + Math.random(), text: 'Grupo ' + n + ' guardado · ' + ids.length + (ids.length === 1 ? ' unidad' : ' unidades') });
          }
          return;
        }
        if (ev.altKey || ev.shiftKey) {
          ev.preventDefault();
          const group = (controlGroupsRef.current[n] ?? []).filter((id) => world.get(id)?.alive && world.get(id)!.team === localTeam);
          if (group.length) {
            setSelectedIds(group);
            setActiveUnitId(group[0]);
            if (tutorial) markFlag({ select: true });
            setOrderFeedback({ id: Date.now() + Math.random(), text: 'Grupo ' + n + ' · ' + group.length + (group.length === 1 ? ' unidad' : ' unidades') });
          }
          return;
        }
      }
      if (ev.code === 'Escape') { setAim(null); return; }
      if (ev.code === 'Space') { if (!online && !isTurns) { ev.preventDefault(); setPaused((p) => !p); } return; }
      if (ev.code === 'Enter' && isTurns) { ev.preventDefault(); endTurn(); return; }
      if (ev.code === 'KeyA') { if (canIssueNow) setAim((a) => (a && a.type === 'attackMove' ? null : { type: 'attackMove', ...(ev.shiftKey ? { queue: true } : {}) })); return; }
      if (ev.code === 'KeyG') {
        if (!canIssueNow) return;
        const ids = selectedIds.filter((id) => world.get(id)?.alive && world.get(id)!.team === localTeam);
        if (!ids.length) return;
        const autoIds = ids.filter((id) => world.get(id)!.behaviorMode === 'auto');
        changeBehavior(ids, autoIds.length === ids.length ? 'manual' : 'auto');
        return;
      }
      const key = KEY_BY_CODE[ev.code];
      if (key) { ev.preventDefault(); triggerAbility(key, ev.shiftKey); return; }
      if (!canIssueNow) return;
      const ids = selectedIds.filter((id) => world.get(id)?.alive && world.get(id)!.team === localTeam);
      if (!ids.length) return;
      if (ev.code === 'KeyS') { issueCommand({ type: 'stop', unitIds: ids }); setAim(null); }
      else if (ev.code === 'KeyH') { issueCommand({ type: 'hold', unitIds: ids }); setAim(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [world, selectedIds, online, isTurns, canIssueNow, issueCommand, triggerAbility, endTurn, localTeam, tutorial, markFlag, world.version, changeBehavior]);

  // Si el turno local acaba de resolverse, limpiamos apuntado y el estado de "planeadas".
  useEffect(() => {
    if (!localPhase || !isTurns) return;
    if (localPhase === 'resolve') setAim(null);
  }, [localPhase, isTurns]);

  const onSelect = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    if (ids.length) {
      setActiveUnitId((cur) => (cur && ids.includes(cur) ? cur : ids[0]));
      if (guidedExample) markFlag({ select: true });
    }
  }, [guidedExample, markFlag]);

  const teamStats = useMemo(() => {
    const res = [{ alive: 0, hp: 0, maxHp: 0 }, { alive: 0, hp: 0, maxHp: 0 }];
    for (const u of world.units) {
      const max = world.effectiveMaxHealth(u);
      res[u.team].maxHp += max;
      if (u.alive) { res[u.team].alive++; res[u.team].hp += u.hp; }
    }
    return res;
  }, [world, world.version]);

  const rosterA = world.units.filter((u) => u.team === 0);
  const rosterB = world.units.filter((u) => u.team === 1);
  const localRoster = localTeam === 0 ? rosterA : rosterB;
  const enemyRoster = localTeam === 0 ? rosterB : rosterA;
  const result = world.result;
  const logEntries = world.logs.slice(-40);
  const aimSpellId = aim && aim.type === 'ability' && primary ? world.currentSpellId(primary, aim.abilityKey) : undefined;
  const aimSpell = aimSpellId ? getSpell(aimSpellId) : undefined;
  const aimInfo = aimSpell ? targetingInfo(aimSpell) : null;
  const aimSource = aim && aim.type === 'ability' ? primary?.abilities[aim.abilityKey]?.source : undefined;
  const aimPreview = aimSpellId && aimSource && primary ? previewSpell(aimSpellId, aimSource, primary.stats) : null;
  const aimLabel = aim ? (aim.type === 'attackMove' ? 'Ataque-movimiento' : (primary?.abilities[aim.abilityKey]?.label?.es ?? aimSpell?.name.es ?? spellName(primary?.abilities[aim.abilityKey]?.spellId ?? ''))) : '';
  const aimClickHint = aimInfo
    ? aimInfo.isGround
      ? 'haz clic en el suelo para marcar la zona de efecto'
      : aimInfo.kind === 'enemy' ? 'haz clic sobre una unidad enemiga'
        : aimInfo.kind === 'ally' ? 'haz clic sobre una unidad aliada'
          : aimInfo.kind === 'any' ? 'haz clic sobre una unidad (aliado o enemigo)'
            : aimInfo.kind === 'corpse' ? 'haz clic sobre un aliado derribado (aro dorado)'
              : 'haz clic sobre el objetivo'
    : 'elige objetivo con clic izquierdo';
  const teamName = localTeam === 0 ? 'Azul' : 'Rojo';

  const plannedCommands = isTurns ? planQueueRef.current : [];
  const plannedCount = plannedCommands.length;
  const displayRound = onlineTurns ? (onlineTurnState?.round ?? 0) + 1 : localRound;
  const phaseLabel = isTurns
    ? onlineTurns
      ? onlineTurnSubmitted
        ? (onlineTurnState?.opponentSubmitted ? 'Resolviendo turno…' : 'Esperando al rival…')
        : (onlineTurnState?.opponentSubmitted ? 'Rival listo · te toca planificar' : 'Planificando órdenes')
      : localPhase === 'resolve' ? 'Resolviendo turno (2,0 s)' : 'Planificando órdenes'
    : 'Tiempo real';
  const showEndTurn = isTurns && !result;
  const endTurnDisabled = onlineTurns ? !(onlineTurnState?.canSubmit ?? false) : localPhase !== 'plan';
  const plannedForPrimary = (key: AbilityKey) => !!primary && planQueueRef.current.some((c) => c.type === 'cast' && c.abilityKey === key && c.unitIds.includes(primary.id));
  const turnSecondsLeft = onlineTurns && !onlineTurnSubmitted && onlineTurnState?.canSubmit ? Math.max(0, Math.ceil((turnDeadlineRef.current - Date.now()) / 1000)) : null;
  const hoveredUnit = hoverUnitId ? world.get(hoverUnitId) : undefined;
  const tutorialFlags = tutorialFlagsRef.current;
  const tutorialWin = tutorial && !!result && result.winner === localTeam;
  const localSquadEvents = world.timelineEvents.filter((e) => e.kind === 'squad' && e.team === localTeam);
  const regroupIndex = localSquadEvents.findIndex((e) => e.text.includes('se retira'));
  const reengagedSeen = regroupIndex >= 0 && localSquadEvents.slice(regroupIndex + 1).some((e) => e.text.includes('vuelve a cargar'));
  const squadGuideSteps = [
    { key: 'select', label: 'Selecciona una unidad de un escuadrón', hint: 'Clic izquierdo sobre una unidad azul: en la ficha inferior verás su Escuadrón, Ancla y Control.', done: tutorialFlags.select },
    { key: 'observe', label: 'Mira la vida de los escuadrones en la barra superior', hint: 'A la izquierda verás los escuadrones azules y a la derecha los rojos, con su vida, vivos, % de habilidades listas y estado Cargando / Reagrupando.', done: world.time >= 2 },
    { key: 'regroup', label: 'Observa una retirada coordinada', hint: 'Cuando las habilidades clave (Q/W/E) del escuadrón bajan del umbral, todas sus unidades dan unos pasos atrás juntas y esperan sin lanzar habilidades.', done: regroupIndex >= 0 },
    { key: 'engage', label: 'Vuelve la carga en grupo', hint: 'Cuando las habilidades están listas y el escuadrón está agrupado dentro del radio del líder, todo el escuadrón vuelve a cargar a la vez.', done: reengagedSeen },
    { key: 'change', label: 'Prueba Ancla, Escuadrón o Control en caliente', hint: 'Con una unidad seleccionada cambia Escuadrón o Ancla en la ficha inferior, o pulsa G para alternar Auto/Manual.', done: tutorialFlags.change },
  ];
  const guideSteps = exampleBattle === 'squad-kite' ? squadGuideSteps : TUTORIAL_STEPS.map((s) => ({
    key: s.key, label: s.label, hint: s.hint, done: s.key === 'win' ? tutorialWin : tutorialFlags[s.key as keyof TutorialFlags],
  }));
  const tutorialDoneCount = guideSteps.filter((s) => s.done).length;
  const nextTutorialIndex = guideSteps.findIndex((s) => !s.done);
  const blueSquads = world.squadStatuses(0).filter((s) => s.total > 0);
  const redSquads = world.squadStatuses(1).filter((s) => s.total > 0);

  return (
    <div className="battle-screen">
      <header className="battle-topbar">
        <div className="bt-left">
          <button type="button" className="btn small ghost" onClick={onExit}><LogOut size={14} /> Salir</button>
          <div className="bt-match">
            <strong>{matchLabel}{tutorial ? ' · Tutorial' : exampleBattle === 'squad-kite' ? ' · Ejemplo guiado' : exampleBattle ? ' · Ejemplo' : ''}</strong>
            <span>{world.map.name} · {opponentLabel}</span>
          </div>
        </div>
        <div className="bt-score">
          <TeamBar team="blue" label="Azul" alive={teamStats[0].alive} total={rosterA.length} hp={teamStats[0].hp} maxHp={teamStats[0].maxHp} myTeam={localTeam === 0} squads={blueSquads} />
          <div className="bt-timer">
            <div className="timer">{fmtTime(world.time)}</div>
            <div className="muted small">de {fmtTime(world.maxDuration)}</div>
          </div>
          <TeamBar team="red" label="Rojo" alive={teamStats[1].alive} total={rosterB.length} hp={teamStats[1].hp} maxHp={teamStats[1].maxHp} myTeam={localTeam === 1} squads={redSquads} />
        </div>
        <div className="bt-controls">
          <button type="button" className={'btn tiny ghost side-toggle' + (sideOpen ? ' active' : '')} onClick={() => setSideOpen((v) => !v)} title={sideOpen ? 'Ocultar el panel lateral de resumen de batalla' : 'Mostrar el panel lateral de resumen de batalla'} aria-pressed={sideOpen} aria-label={sideOpen ? 'Ocultar panel lateral' : 'Mostrar panel lateral'}>
            {sideOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}<span className="side-toggle-label">Resumen</span>
          </button>
          <div className="camera-controls" role="group" aria-label="Cámara de la vista de batalla">
            <button type="button" className={'btn tiny ghost' + (view.mode === 'top' ? ' active' : '')} onClick={() => setView((v) => ({ ...v, mode: 'top' }))} title="Vista cenital (2D)" aria-pressed={view.mode === 'top'}><Grid2X2 size={13} /><span className="cam-label">Cenital</span></button>
            <button type="button" className={'btn tiny ghost' + (view.mode === 'iso' ? ' active' : '')} onClick={() => setView((v) => ({ ...v, mode: 'iso', isoYaw: v.isoYaw === 0 ? 45 : v.isoYaw }))} title="Vista isométrica 2.5D con rotación de cámara" aria-pressed={view.mode === 'iso'}><Box size={13} /><span className="cam-label">Isométrico</span></button>
            {view.mode === 'iso' && (
              <>
                <button type="button" className="btn tiny ghost cam-icon" onClick={() => setView((v) => ({ ...v, isoYaw: normalizeYaw(v.isoYaw - ROTATE_STEP_DEG) }))} title="Girar cámara 45° a la izquierda (Alt+arrastrar)" aria-label="Girar cámara a la izquierda"><RotateCcw size={13} /></button>
                <button type="button" className="btn tiny ghost cam-icon" onClick={() => setView((v) => ({ ...v, isoYaw: normalizeYaw(v.isoYaw + ROTATE_STEP_DEG) }))} title="Girar cámara 45° a la derecha (Alt+arrastrar)" aria-label="Girar cámara a la derecha"><RotateCw size={13} /></button>
                <span className="camera-angle" title="Orientación de la cámara">{Math.round(normalizeYaw(view.isoYaw))}°</span>
              </>
            )}
            <button type="button" className="btn tiny ghost cam-icon" onClick={() => setView((v) => ({ ...v, zoom: clampZoom(v.zoom / ZOOM_STEP) }))} disabled={view.zoom <= MIN_ZOOM + 0.001} title="Alejar cámara (rueda del ratón)" aria-label="Alejar cámara"><ZoomOut size={13} /></button>
            <span className="camera-angle" title="Zoom de la cámara (rueda del ratón sobre el campo)">{Math.round(view.zoom * 100)}%</span>
            <button type="button" className="btn tiny ghost cam-icon" onClick={() => setView((v) => ({ ...v, zoom: clampZoom(v.zoom * ZOOM_STEP) }))} disabled={view.zoom >= MAX_ZOOM - 0.001} title="Acercar cámara (rueda del ratón)" aria-label="Acercar cámara"><ZoomIn size={13} /></button>
            <button type="button" className="btn tiny ghost cam-icon" onClick={() => setView((v) => ({ ...v, isoYaw: 45, zoom: 1, panX: 0, panY: 0 }))} title="Restablecer cámara (centrar mapa, zoom 100 % y giro 45° en isométrico)" aria-label="Restablecer cámara"><Focus size={13} /></button>
          </div>
          <SfxControls />
          {!online && !isTurns && (
            <>
              <button type="button" className="btn small ghost" onClick={() => setPaused((p) => !p)} title="Espacio">{paused ? <><Play size={14} /> Reanudar</> : <><Pause size={14} /> Pausa</>}</button>
              <button type="button" className="btn small ghost" onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))} title="Velocidad de simulación"><FastForward size={14} /> {speed === 1 ? '1×' : '2×'}</button>
            </>
          )}
          {isTurns && (
            <span className={'turn-pill' + (phaseLabel.startsWith('Resolviendo') ? ' resolving' : '')}>
              <Clock size={13} /><strong>Turno {displayRound}</strong> · {phaseLabel}{turnSecondsLeft !== null && <span className="turn-clock"> · {Math.floor(turnSecondsLeft / 60)}:{String(turnSecondsLeft % 60).padStart(2, '0')}</span>}
            </span>
          )}
          {showEndTurn && (
            <button type="button" className="btn small primary end-turn" disabled={endTurnDisabled} onClick={endTurn} title="Enter">
              <Flag size={14} /> {onlineTurns && onlineTurnSubmitted && !onlineTurnState?.opponentSubmitted ? 'Esperando al rival…' : onlineTurns && onlineTurnSubmitted ? 'Resolviendo…' : localPhase === 'resolve' ? 'Resolviendo…' : 'Finalizar turno'}{!endTurnDisabled ? ' (' + plannedCount + ')' : ''}
            </button>
          )}
          {online?.label && <span className="online-pill">{online.label}</span>}
          {isReplay && <span className="online-pill replay-pill">Repetición · {replayCommands!.length} órdenes</span>}
        </div>
      </header>

      <div className={'battle-main' + (sideOpen ? '' : ' side-collapsed')}>
        <div className="battlefield-col">
          {world.objective !== 'elimination' && (() => {
            const os = world.objectiveScore() ?? [0, 0];
            const isPoints = world.objective === 'points';
            return (
              <div className="objective-hud" role="status" aria-label="Estado del objetivo">
                <div className="objective-hud-score">
                  <Flag size={12} />
                  <strong>{isPoints ? 'Puntos' : 'Reliquias'}</strong>
                  <span className="obj-num blue">{os[0]}</span>–<span className="obj-num red">{os[1]}</span>
                  <small>/ {world.objectiveTarget}</small>
                </div>
                <div className="objective-hud-zones">
                  {isPoints && world.objectiveZones.map((z) => (
                    <span key={z.id} className={'obj-zone ' + (z.owner === 0 ? 'blue' : z.owner === 1 ? 'red' : 'neutral') + (z.contested ? ' contested' : '')} title={z.name + (z.contested ? ' · disputado' : z.owner !== null ? ' · control ' + (z.owner === 0 ? 'Azul' : 'Rojo') : z.progress > 0 ? ' · capturando ' + Math.round(z.progress * 100) + ' %' : '')}>
                      {z.contested ? '⚔ ' : z.owner === 0 ? '● ' : z.owner === 1 ? '● ' : z.progress > 0 ? '◐ ' : '○ '}{z.name}{z.owner !== null ? ' ' + (z.owner === 0 ? 'Azul' : 'Rojo') : z.progress > 0 ? ' ' + Math.round(z.progress * 100) + ' %' : ''}
                    </span>
                  ))}
                  {!isPoints && world.relic && (
                    <span className={'obj-zone ' + (world.relic.state === 'respawning' ? 'neutral' : 'relic')}>
                      {world.relic.state === 'carried' ? 'Reliquia en camino' : world.relic.state === 'respawning' ? 'Reaparece en ' + Math.max(0, world.relic.respawnAt - world.time).toFixed(1) + ' s' : world.relic.state === 'dropped' ? 'Reliquia en el suelo' : 'Reliquia en el centro'}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}
          <BattleCanvas
            world={world}
            localTeam={localTeam}
            selectedIds={selectedAlive}
            onSelect={onSelect}
            onActiveUnit={(id) => setActiveUnitId(id)}
            activeUnitId={primary?.id ?? null}
            aim={aim}
            setAim={setAim}
            issueCommand={issueCommand}
            plannedCommands={plannedCommands}
            showMoveRanges={isTurns && canIssueNow}
            onHoverUnit={setHoverUnitId}
            view={view}
            setView={setView}
            heatmapMode={heatmapMode}
          />
          <BattleMinimap world={world} view={view} setView={setView} selectedIds={selectedIds} heatmapMode={heatmapMode} />
          {orderFeedback && !result && (
            <div key={orderFeedback.id} className="order-toast" role="status">{orderFeedback.text}</div>
          )}
          <div className="battle-hint">
            {aim ? (
              <span className="hint-aim">🎯 <strong>{aimLabel}</strong>{aimInfo ? ' · ' + aimInfo.targetDescriptionEs + ' · ' + (aimPreview?.actionLabelEs ?? aimInfo.actionLabelEs) : ''} · {aimClickHint} · clic derecho o Esc para cancelar.</span>
            ) : isReplay ? (
              <span>▶ Reproduciendo la partida grabada con la misma semilla y las mismas órdenes. Puedes pausar (Espacio) y cambiar la velocidad; al terminar podrás descargar el replay o los resultados.</span>
            ) : isTurns ? (
              onlineTurns
                ? <span>Clic der.: orden de movimiento/ataque · <strong>Q W E R D F 1</strong>: una habilidad · <strong>una sola acción por unidad y turno</strong> · órdenes en <strong>dorado</strong> hasta finalizar · <strong>Enter</strong>: finalizar turno · a los 60 s se envía automáticamente</span>
                : (localPhase === 'resolve'
                  ? <span>Resolviendo las órdenes de ambos equipos durante <strong>2,0 s</strong> de combate simulado…</span>
                  : <span>Clic der.: preparar movimiento/ataque dentro del <strong>aro azul de rango</strong> · <strong>Q W E R D F 1</strong>: preparar una habilidad · <strong>una sola acción por unidad y turno</strong>: una orden nueva sustituye a la anterior · <strong>Enter</strong>: finalizar turno y resolver 2,0 s</span>)
            ) : (
              <span>Clic izq.: seleccionar / caja de selección · Clic der.: mover o atacar · <strong>Mayús+clic der./habilidad</strong>: encolar orden · <strong>A</strong>: ataque-movimiento · <strong>S</strong>: parar · <strong>H</strong>: mantener · <strong>G</strong>: Auto/Manual · <strong>Q W E R D F 1</strong>: habilidades · <strong>Espacio</strong>: pausa</span>
            )}
          </div>
          {onlineTurns && onlineTurnState?.opponentSubmitted && !onlineTurnState.submitted && (
            <div className="turn-banner">El rival ya ha enviado sus órdenes de este turno. Cuando pulses <strong>Finalizar turno</strong> se resolverá la ronda.</div>
          )}
          {hoveredUnit && hoveredUnit.alive && !aim && !result && <UnitHoverCard unit={hoveredUnit} world={world} />}
          {guidedExample && !tutorialHidden && (
            <div className="tutorial-panel">
              <div className="tutorial-head">
                <div><strong><GraduationCap size={15} /> Guía de ejemplo{exampleBattle === 'squad-kite' ? ' · Kiteo en escuadrones' : ''}</strong><small>{tutorialDoneCount}/{guideSteps.length} pasos</small></div>
                <button type="button" className="btn tiny ghost" onClick={() => setTutorialHidden(true)}><EyeOff size={12} /> Ocultar</button>
              </div>
              <ol className="tutorial-steps">
                {guideSteps.map((s, i) => {
                  const done = s.done;
                  return (
                    <li key={s.key} className={done ? 'done' : (nextTutorialIndex === i ? 'active' : '')}>
                      <span className="tut-check">{done ? <Check size={12} /> : i + 1}</span>
                      <div><strong>{s.label}</strong><small>{s.hint}</small></div>
                    </li>
                  );
                })}
              </ol>
              {onOpenManual && <button type="button" className="btn tiny ghost full" onClick={onOpenManual}><BookOpen size={12} /> Abrir manual completo</button>}
            </div>
          )}
          {guidedExample && tutorialHidden && (
            <button type="button" className="btn tiny ghost tutorial-reopen" onClick={() => setTutorialHidden(false)}><GraduationCap size={14} /> Mostrar guía ({tutorialDoneCount}/{guideSteps.length})</button>
          )}
          {paused && !result && !online && !isTurns && (
            <div className="pause-overlay">
              <div>
                <h2>Batalla en pausa</h2>
                <p className="muted">Puedes reanudar, cambiar la velocidad, consultar el manual o salir al menú.</p>
                <div className="row gap center">
                  <button type="button" className="btn primary" onClick={() => setPaused(false)}><Play size={14} /> Reanudar</button>
                  {onOpenManual && <button type="button" className="btn ghost" onClick={onOpenManual}><BookOpen size={14} /> Manual</button>}
                  <button type="button" className="btn ghost" onClick={onExit}><LogOut size={14} /> Salir</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {sideOpen && (
        <aside className="battle-side">
          <div className="side-tabs" role="tablist" aria-label="Panel lateral de batalla">
            <button type="button" role="tab" aria-selected={sideTab === 'summary'} className={'side-tab-btn' + (sideTab === 'summary' ? ' active' : '')} onClick={() => setSideTab('summary')}><BarChart3 size={13} /> Resumen</button>
            <button type="button" role="tab" aria-selected={sideTab === 'units'} className={'side-tab-btn' + (sideTab === 'units' ? ' active' : '')} onClick={() => setSideTab('units')}><Users size={13} /> Unidades</button>
            <button type="button" role="tab" aria-selected={sideTab === 'log'} className={'side-tab-btn' + (sideTab === 'log' ? ' active' : '')} onClick={() => setSideTab('log')}><Skull size={13} /> Registro</button>
          </div>
          {sideTab === 'summary' && (
            <div className="side-section summary-section">
              <BattleTimelinePanel
                world={world}
                isReplay={isReplay}
                onSeekReplay={isReplay ? onSeekReplay : undefined}
                heatmapMode={heatmapMode}
                onHeatmapMode={setHeatmapMode}
                onExportImage={() => exportBattleSnapshot(world, heatmapMode)}
              />
              <BattleSummaryPanel world={world} localTeam={localTeam} />
            </div>
          )}
          {sideTab === 'units' && (
            <>
              <div className="side-section">
                <h3>Tu equipo <small>{selectedAlive.length} seleccionadas · {localRoster.filter((u) => u.alive && u.behaviorMode === 'auto').length}/{localRoster.filter((u) => u.alive).length} en Auto</small></h3>
                <div className="unit-list">
                  {localRoster.map((u) => (
                    <RosterRow key={u.id} unit={u} world={world} selected={selectedIds.includes(u.id)} active={primary?.id === u.id} onClick={() => onSelect([u.id])} />
                  ))}
                </div>
              </div>
              <div className="side-section">
                <h3>Equipo rival</h3>
                <div className="unit-list">
                  {enemyRoster.map((u) => (
                    <RosterRow key={u.id} unit={u} world={world} selected={false} active={false} onClick={() => onSelect([])} />
                  ))}
                </div>
              </div>
              {isTurns && (
                <div className="side-section queue-section">
                  <h3>Órdenes preparadas <small>{plannedCount}</small></h3>
                  {plannedCount === 0 && <div className="muted small">Sin órdenes. Selecciona unidades y usa clic derecho o habilidades; pulsa <strong>Finalizar turno</strong>.</div>}
                  <div className="muted small queue-note">Rango de movimiento por turno (velocidad × 2,0 s): {primary ? turnMoveRange(world, primary).toFixed(1) + ' m' : '—'}. <strong>Una sola acción por unidad y turno</strong>: mover, atacar, atacar-mover o una habilidad; una orden nueva sustituye a la anterior. El aro azul del mapa muestra el alcance.</div>
                  <div className="plan-list">
                    {plannedCommands.map((c, i) => (
                      <div key={i} className="plan-line">
                        <span className="plan-units">{c.unitIds.length > 1 ? c.unitIds.length + '×' : '#' + c.unitIds[0]}</span>
                        <span>{planLabel(c.type, c.abilityKey)}</span>
                        <span className="muted small">{commandDestination(c)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {sideTab === 'log' && (
            <div className="side-section log-section">
              <h3>
                <span>Registro de combate</span>
                <button type="button" className="btn tiny ghost" onClick={() => setShowLog((v) => !v)}>{showLog ? <><ChevronUp size={12} /> Ocultar</> : <><ChevronDown size={12} /> Mostrar</>}</button>
              </h3>
              {showLog && (
                <div className="combat-log">
                  {logEntries.length === 0 && <div className="muted small">Sin eventos todavía.</div>}
                  {logEntries.map((l) => (
                    <div key={l.id} className={'log-line ' + (l.team === 0 ? 'blue' : l.team === 1 ? 'red' : '')}><span>{fmtTime(l.t)}</span>{l.text}</div>
                  ))}
                </div>
              )}
              {!showLog && <div className="muted small">Pulsa «Mostrar» para ver las bajas y eventos recientes.</div>}
            </div>
          )}
        </aside>
        )}
      </div>

      <footer className="battle-bottom">
        <div className="unit-panel">
          {primary ? (
            <>
              <div className="inspector-head">
                <ItemIcon id={primary.build.weapon} size={52} />
                <div>
                  <strong>{primary.build.name ?? items.weapons[primary.build.weapon]?.names.es}</strong>
                  <div className="muted small">{primary.form ? <>Forma: <strong>{primary.form.name.es}</strong> · {Math.max(0, primary.form.until - world.time).toFixed(1)} s restantes</> : <>{items.weapons[primary.build.weapon]?.names.es} · {Math.round(primary.stats.averageItemPower)} IP medio</>}</div>
                </div>
              </div>
              <div className="bar-row">
                <span>Salud</span>
                <div className="bar hp"><div style={{ width: Math.max(0, Math.min(100, (primary.hp / world.effectiveMaxHealth(primary)) * 100)) + '%' }} /></div>
                <em>{Math.round(primary.hp)} / {Math.round(world.effectiveMaxHealth(primary))}</em>
              </div>
              <div className="bar-row">
                <span>Energía</span>
                <div className="bar en"><div style={{ width: Math.max(0, Math.min(100, (primary.energy / primary.stats.maxEnergy) * 100)) + '%' }} /></div>
                <em>{Math.round(primary.energy)} / {Math.round(primary.stats.maxEnergy)}</em>
              </div>
              <div className="mini-stats">
                <span><Shield size={11} /> Armadura <strong>{Math.round(world.getArmor(primary))}</strong></span>
                <span><Sparkles size={11} /> Res. mágica <strong>{Math.round(world.getMR(primary))}</strong></span>
                <span><Target size={11} /> Res. CC <strong>{Math.round(world.getCCRes(primary))}</strong></span>
                <span><Footprints size={11} /> Velocidad <strong>{world.getMoveSpeed(primary).toFixed(1)} m/s</strong></span>
              </div>
              <div className="tactic-controls">
                <label title="Agresiva: persigue y ataca enemigos cercanos. Defensiva: solo responde si se acercan. Mantener: no persigue.">
                  <span>Postura</span>
                  <select
                    value={primary.stance}
                    disabled={!canIssueNow}
                    aria-label="Postura de combate"
                    onChange={(e) => issueCommand({ type: 'stance', unitIds: selectedAlive.filter((id) => { const u = world.get(id); return !!u && u.alive && u.team === localTeam; }), stance: e.target.value as Stance })}
                  >
                    {(Object.keys(STANCE_LABEL) as Stance[]).map((k) => <option key={k} value={k}>{STANCE_LABEL[k]}</option>)}
                  </select>
                </label>
                <label title="Prioridad al elegir objetivo automáticamente: más cercano, menos salud, sanador enemigo o jefe/héroe (jefe, si no el que más daño acumula).">
                  <span>Prioridad</span>
                  <select
                    value={primary.targetPriority}
                    disabled={!canIssueNow}
                    aria-label="Prioridad de objetivo"
                    onChange={(e) => issueCommand({ type: 'priority', unitIds: selectedAlive.filter((id) => { const u = world.get(id); return !!u && u.alive && u.team === localTeam; }), priority: e.target.value as TargetPriority })}
                  >
                    {(Object.keys(PRIORITY_LABEL) as TargetPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}
                  </select>
                </label>
              </div>
              <div className="behavior-controls">
                <label title="Auto: el autopiloto táctico emite órdenes por esta unidad según su perfil. Manual: solo obedece tus órdenes. Atajo: G sobre la selección.">
                  <span>Control</span>
                  <select
                    value={primary.behaviorMode}
                    disabled={!canIssueNow}
                    aria-label="Modo de control"
                    onChange={(e) => changeBehavior(selectedAlive, e.target.value as BehaviorMode)}
                  >
                    <option value="auto">🤖 Auto</option>
                    <option value="manual">✋ Manual</option>
                  </select>
                </label>
                <label title="Perfil de comportamiento del autopiloto (integrado o personalizado). Se aplica a las unidades seleccionadas sin cambiar su modo Auto/Manual.">
                  <span>Perfil</span>
                  <select
                    value={primary.behaviorProfileId}
                    disabled={!canIssueNow}
                    aria-label="Perfil de comportamiento"
                    onChange={(e) => {
                      const profile = profileChoices.find((p) => p.id === e.target.value);
                      if (profile) changeBehavior(selectedAlive, undefined, profile);
                    }}
                  >
                    {profileChoices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    {!profileChoices.some((p) => p.id === primary.behaviorProfileId) && <option value={primary.behaviorProfileId}>{primary.behaviorProfileName}</option>}
                  </select>
                </label>
                <span className={'behavior-pill ' + primary.behaviorMode} title="Estado del autopiloto de la unidad primaria">
                  {primary.behaviorMode === 'auto' ? <><Bot size={11} /> AUTO · {primary.behaviorProfileName}</> : <>✋ MANUAL</>}
                </span>
              </div>
              <div className="squad-controls">
                <label title="Escuadrón de la unidad: cada escuadrón tiene su propio centro, líder, anclas y ciclo de kiteo.">
                  <span>Escuadrón</span>
                  <select
                    value={primary.squadId}
                    disabled={!canIssueNow}
                    aria-label="Escuadrón de la unidad"
                    onChange={(e) => changeBehavior(selectedAlive, undefined, undefined, { squadId: e.target.value as any })}
                  >
                    {SQUAD_IDS.map((id) => <option key={id} value={id}>{id} · {world.getSquadConfig(localTeam, id).name}</option>)}
                  </select>
                </label>
                <label title="Anclaje «mantenerse cerca de X»: si la unidad se aleja más del radio, el autopiloto prioriza volver al ancla.">
                  <span>Ancla</span>
                  <select
                    value={primary.anchor?.kind ?? 'none'}
                    disabled={!canIssueNow}
                    aria-label="Ancla de la unidad"
                    onChange={(e) => {
                      const kind = e.target.value as BehaviorAnchor['kind'];
                      const prev = primary.anchor ?? defaultAnchor();
                      let next: BehaviorAnchor = { kind, radius: prev.radius };
                      if (kind === 'unit') next = { kind, radius: prev.radius, slot: prev.slot ?? 0 };
                      else if (kind === 'point') next = { kind, radius: prev.radius, x: prev.x ?? 19, y: prev.y ?? 13 };
                      changeBehavior(selectedAlive, undefined, undefined, { anchor: sanitizeAnchor(next, prev) });
                    }}
                  >
                    {(Object.keys(ANCHOR_KIND_LABELS) as BehaviorAnchor['kind'][]).map((k) => <option key={k} value={k}>{ANCHOR_KIND_LABELS[k]}</option>)}
                  </select>
                </label>
                {primary.anchor && primary.anchor.kind === 'unit' && (
                  <label title="Unidad a la que seguir; si muere, el autopiloto usa el siguiente tanque o sanador del escuadrón y luego su centro.">
                    <span>Seguir a</span>
                    <select
                      value={primary.anchor.slot ?? 0}
                      disabled={!canIssueNow}
                      aria-label="Unidad ancla"
                      onChange={(e) => changeBehavior(selectedAlive, undefined, undefined, { anchor: sanitizeAnchor({ ...primary.anchor, slot: Number(e.target.value) }, primary.anchor) })}
                    >
                      {localRoster.map((u, j) => <option key={u.id} value={j}>#{j + 1} {unitTitle(u)}</option>)}
                    </select>
                  </label>
                )}
                {primary.anchor && primary.anchor.kind === 'point' && (
                  <>
                    <label title="Coordenada X del punto fijo"><span>X</span>
                      <input type="number" step={0.5} disabled={!canIssueNow} aria-label="Punto ancla X" value={primary.anchor.x ?? 19} onChange={(e) => changeBehavior(selectedAlive, undefined, undefined, { anchor: sanitizeAnchor({ ...primary.anchor, x: Number(e.target.value) }, primary.anchor) })} />
                    </label>
                    <label title="Coordenada Y del punto fijo"><span>Y</span>
                      <input type="number" step={0.5} disabled={!canIssueNow} aria-label="Punto ancla Y" value={primary.anchor.y ?? 13} onChange={(e) => changeBehavior(selectedAlive, undefined, undefined, { anchor: sanitizeAnchor({ ...primary.anchor, y: Number(e.target.value) }, primary.anchor) })} />
                    </label>
                  </>
                )}
                {primary.anchor && primary.anchor.kind !== 'none' && (
                  <label title="Radio máximo (m) antes de volver hacia el ancla">
                    <span>Radio</span>
                    <input type="number" min={0.5} max={60} step={0.5} disabled={!canIssueNow} aria-label="Radio del ancla" value={primary.anchor.radius} onChange={(e) => changeBehavior(selectedAlive, undefined, undefined, { anchor: sanitizeAnchor({ ...primary.anchor, radius: Number(e.target.value) }, primary.anchor) })} />
                  </label>
                )}
              </div>
              <div className="statuses">
                {primary.anchor && primary.anchor.kind !== 'none' && (() => {
                  const resolved = resolveAnchor(world, primary);
                  return <span className={'status-pill anchor'} title="Anclaje actual: prioriza volver si se aleja más del radio"><Shield size={10} /> {ANCHOR_KIND_LABELS[primary.anchor.kind]}{resolved?.fallback ? ' (reserva)' : ''} · {primary.anchor.radius} m</span>;
                })()}
                {primary.bossPhase && primary.bossPhase > 1 && <span className="status-pill boss">Fase {primary.bossPhase}{primary.bossPhaseName ? ' · ' + primary.bossPhaseName : ''}</span>}
                {primary.orderQueue && primary.orderQueue.length > 0 && <span className="status-pill queue">Cola: {primary.orderQueue.length}</span>}
                {primary.statuses.filter((s) => s.kind === 'cc').map((s) => <span key={s.uid} className="status-pill cc">{ccLabel(s.ccType)} {s.remaining.toFixed(1)}s</span>)}
                {primary.statuses.some((s) => s.kind === 'shield') && <span className="status-pill buff">Escudo</span>}
                {primary.statuses.some((s) => s.kind === 'invincibility') && <span className="status-pill buff">Invencible</span>}
                {primary.statuses.filter((s) => s.kind === 'stat' && s.statType === 'movespeedbonus').map((s) => <span key={s.uid} className="status-pill buff">Velocidad +{Math.round((s.value ?? 0) * 100)}%</span>)}
                {primary.casting && (
                  <span className={'status-pill ' + (primary.casting.channel ? 'channel' : 'cast')}>
                    {primary.casting.channel ? 'Canalizando' : 'Casteando'} {primary.abilities[primary.casting.abilityKey]?.label?.es ?? spellName(primary.casting.spellId)}
                    {primary.casting.channel ? ' · ' + primary.casting.channel.remainingTicks + ' pulsos · ' + Math.max(0, primary.casting.remaining).toFixed(1) + ' s' : ' · ' + Math.max(0, primary.casting.remaining).toFixed(1) + ' s'}
                  </span>
                )}
              </div>
            </>
          ) : <div className="muted">Sin unidad seleccionada. Selecciona una unidad viva de tu equipo.</div>}
        </div>

        <div className="ability-bar">
          {primary ? HOTKEYS.map(({ key, label, title }) => {
            const ab = primary.abilities[key];
            const comboActive = !!ab?.combo && world.time + 1e-6 <= ab.combo.expiresAt;
            const spellId = comboActive ? ab!.combo!.nextSpellId : ab?.spellId;
            const sp = getSpell(spellId);
            const level = sp?.support;
            const cd = ab?.cooldown;
            const cooling = !!cd && cd.remaining > 0.05 && !comboActive;
            const cost = sp ? baseEnergyCost(sp).amount : 0;
            const activeAim = aim && aim.type === 'ability' && aim.abilityKey === key;
            const planned = isTurns && plannedForPrimary(key);
            const showTip = hoveredAbility === key && !!ab && !!sp;
            const tip = showTip && ab && sp ? previewSpell(spellId!, ab.source, primary.stats) : null;
            const info = sp ? targetingInfo(sp) : null;
            const tagText = info ? (info.kind === 'ground' ? 'SUELO' : info.kind === 'enemy' ? 'ENEM.' : info.kind === 'ally' ? 'ALIADO' : info.kind === 'any' ? 'CUALQ.' : info.kind === 'corpse' ? 'DERRIB.' : 'PROPIA') : '';
            const tagTitle = info ? info.targetDescriptionEs + ' · ' + info.actionLabelEs + (info.interruptedByMovement ? ' · se interrumpe al moverse' : '') : '';
            const nextComboName = comboActive ? getSpell(ab?.spellId)?.name.es : undefined;
            return (
              <div
                key={key}
                className="ability-slot"
                onMouseEnter={() => setHoveredAbility(key)}
                onMouseLeave={() => setHoveredAbility((h) => (h === key ? null : h))}
              >
                <button
                  type="button"
                  className={'ability-btn' + (activeAim ? ' aiming' : '') + (cooling ? ' cooling' : '') + (!sp ? ' empty' : '') + (planned ? ' planned' : '') + (comboActive ? ' combo' : '') + (castingNow ? ' casting-lock' : '')}
                  disabled={!sp || cooling || !canIssueNow || castingNow}
                  onClick={() => triggerAbility(key)}
                  data-key={key}
                  data-target={info?.kind ?? ''}
                  title={tagTitle || title}
                  aria-label={title + (sp ? ' · ' + (comboActive ? sp.name.es + ' (combo)' : (ab!.label?.es ?? sp.name.es)) + (info ? ' · ' + info.targetDescriptionEs + ' · ' + info.actionLabelEs : '') : '')}
                >
                  {sp ? <SpellIcon spellId={spellId!} uisprite={sp.uisprite} size={46} itemId={key === 'potion' ? primary.build.potion : undefined} /> : <span className="empty-slot">—</span>}
                  <span className="ability-key">{label}</span>
                  {sp && info && <span className={'ability-target-tag ' + info.kind}>{tagText}</span>}
                  {sp && <span className="ability-name">{comboActive ? sp.name.es : (ab!.label?.es ?? sp.name.es)}</span>}
                  {sp && cost > 0 && (
                    <span className="ability-cost"><Zap size={9} />{Math.round(cost * (1 - world.getEnergyCostReduction(primary)))}</span>
                  )}
                  {cooling && <span className="cooldown-overlay"><span>{cd!.remaining.toFixed(cd!.remaining < 10 ? 1 : 0)}</span></span>}
                  {planned && <span className="planned-tag">PLAN</span>}
                  {comboActive && <span className="combo-tag">COMBO</span>}
                  {sp && level !== 'full' && <span className={'support-dot ' + level} title={'Fidelidad: ' + level} />}
                </button>
                {showTip && tip && sp && (
                  <div className="ability-tooltip" role="tooltip">
                    <div className="tip-head">
                      <SpellIcon spellId={spellId!} uisprite={sp.uisprite} size={40} itemId={key === 'potion' ? primary.build.potion : undefined} />
                      <div>
                        <strong>{sp.name.es}</strong>
                        <span className="tip-sub">Tecla {label} · {slotNameForKey(key)}{comboActive ? ' · combinación activa' : ab!.label ? ' · habilidad de jefe' : ''}</span>
                      </div>
                      <SupportBadge level={level ?? 'adapted'} />
                    </div>
                    <div className="tip-meta">
                      <span><Clock size={12} /> {tip.cooldown.toFixed(1)} s</span>
                      <span><Zap size={12} /> {tip.energy.toFixed(1)}</span>
                      <span><Crosshair size={12} /> {tip.range > 0 ? tip.range + ' m' : 'propia'}</span>
                      <span className="tip-action"><Sparkles size={12} /> {tip.actionLabelEs}</span>
                    </div>
                    <div className="tip-behavior">
                      <span className={'target-chip ' + (info?.kind ?? '')}>{tip.targetDescriptionEs}</span>
                      {tip.hasChannel && <span className="channel-chip">Canalización</span>}
                      {tip.interruptedByMovement && <span className="interrupt-chip">Se interrumpe al moverse</span>}
                    </div>
                    {comboActive && ab?.combo && (
                      <div className="tip-combo">Combinación activa: vuelve a pulsar <strong>{label}</strong> antes de {Math.max(0, ab.combo.expiresAt - world.time).toFixed(1)} s para encadenar {nextComboName}.</div>
                    )}
                    {!comboActive && tip.cooldownAfterWindow !== undefined && (
                      <div className="tip-combo-info">Ventana de combinación {tip.comboWindow?.toFixed(1)} s · enfriamiento base {tip.cooldown.toFixed(1)} s · si la ventana caduca sin encadenar: {tip.cooldownAfterWindow.toFixed(1)} s.</div>
                    )}
                    {tip.lines.length > 0 ? (
                      <ul className="tip-lines">
                        {tip.lines.slice(0, 5).map((l, i) => <li key={i}>{l}</li>)}
                      </ul>
                    ) : (sp.desc?.es || sp.desc?.en) ? (
                      <p className="tip-desc">{plainSpellDescription(sp.desc.es || sp.desc.en).slice(0, 250)}</p>
                    ) : null}
                    <div className="tip-foot">Valores calculados con tu build actual (T7 · IP {Math.round(ab!.source.itemPower)}). El enfriamiento real aplica tu CDR.</div>
                  </div>
                )}
              </div>
            );
          }) : <div className="muted small">Selecciona una unidad para ver sus habilidades.</div>}
        </div>

        <div className="selection-summary">
          <div className="muted small">Equipo <strong className={localTeam === 0 ? 'blue-text' : 'red-text'}>{teamName}</strong>{tutorial ? ' · Tutorial' : exampleBattle === 'squad-kite' ? ' · Ejemplo guiado' : exampleBattle ? ' · Ejemplo' : ''}</div>
          <div className="big-count">{selectedAlive.length}<small> / {localRoster.length} vivas</small></div>
          <div className="muted small"><Swords size={12} /> Daño infligido: <strong>{Math.round(localRoster.reduce((a, u) => a + u.statsTotals.damageDealt, 0)).toLocaleString('es-ES')}</strong></div>
          <div className="muted small"><Heart size={12} /> Curación: <strong>{Math.round(localRoster.reduce((a, u) => a + u.statsTotals.healingDone, 0)).toLocaleString('es-ES')}</strong></div>
          <div className="muted small"><Bot size={12} /> Autopiloto: <strong>{localRoster.filter((u) => u.alive && u.behaviorMode === 'auto').length}/{localRoster.filter((u) => u.alive).length}</strong> en Auto <span className="muted">(G alterna Manual/Auto)</span></div>
          {isTurns && <div className="muted small">Órdenes preparadas: <strong>{plannedCount}</strong></div>}
          {Object.keys(controlGroupsRef.current).length > 0 && (
            <div className="control-groups" key={groupsVersion}>
              <span className="muted small">Grupos</span>
              {Object.entries(controlGroupsRef.current).sort((a, b) => Number(a[0]) - Number(b[0])).map(([n, ids]) => {
                const aliveIds = ids.filter((id) => world.get(id)?.alive && world.get(id)!.team === localTeam);
                return (
                  <button key={n} type="button" className={'group-chip' + (aliveIds.length === 0 ? ' empty' : '')} title={'Clic o Mayús+' + n + ' para seleccionar · Ctrl+' + n + ' para reasignar'} onClick={() => {
                    if (!aliveIds.length) return;
                    onSelect(aliveIds);
                    setActiveUnitId(aliveIds[0]);
                  }}>
                    <strong>{n}</strong> {aliveIds.length}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </footer>

      {result && (
        <ResultPanel
          world={world}
          localTeam={localTeam}
          onExit={onExit}
          onRematch={onRematch && !isReplay ? () => onRematch() : undefined}
          rematchLabel={rematchLabel}
          rhythm={rhythm}
          matchLabel={matchLabel}
          opponentLabel={opponentLabel}
        />
      )}
    </div>
  );
}


function slotNameForKey(key: AbilityKey): string {
  if (key === 'q' || key === 'w' || key === 'e') return 'Habilidad del arma';
  if (key === 'armor') return 'Activa del pecho';
  if (key === 'head') return 'Activa del casco';
  if (key === 'shoes') return 'Activa de las botas';
  return 'Poción';
}

function plainSpellDescription(text: string): string {
  return text
    .replace(/\[\/?[^\]]+\]/g, '')
    .replace(/\$\$?[^$]+\$/g, '…')
    .replace(/\{\d+\}/g, '…')
    .replace(/\s+/g, ' ')
    .trim();
}

function planLabel(type: string, abilityKey?: AbilityKey): string {
  if (type === 'cast') return 'Habilidad ' + (abilityKey === 'armor' ? 'R' : abilityKey === 'head' ? 'D' : abilityKey === 'shoes' ? 'F' : abilityKey === 'potion' ? '1' : String(abilityKey ?? '').toUpperCase());
  if (type === 'move') return 'Mover';
  if (type === 'attack') return 'Atacar';
  if (type === 'attackMove') return 'Atacar-mover';
  if (type === 'stance') return 'Postura';
  if (type === 'priority') return 'Prioridad';
  if (type === 'behavior') return 'Comportamiento';
  return type;
}

function commandDestination(c: Command): string {
  if (c.type === 'behavior') {
    const bits: string[] = [];
    if (c.behaviorMode) bits.push(c.behaviorMode === 'manual' ? 'Manual' : 'Auto');
    if (c.behaviorProfile) bits.push(c.behaviorProfile.name);
    else if (c.behaviorProfileId) bits.push(c.behaviorProfileId);
    if (c.squadId) bits.push('Escuadrón ' + c.squadId);
    if (c.anchor) bits.push('Ancla: ' + ANCHOR_KIND_LABELS[c.anchor.kind]);
    return bits.join(' · ');
  }
  if (c.targetUnitId) return '→ #' + c.targetUnitId;
  if (c.pos) return '→ ' + c.pos.x.toFixed(1) + ', ' + c.pos.y.toFixed(1);
  return '';
}


function UnitHoverCard({ unit, world }: { unit: UnitState; world: World }) {
  const maxHp = world.effectiveMaxHealth(unit);
  const hpFrac = Math.max(0, Math.min(1, unit.hp / maxHp));
  const enFrac = Math.max(0, Math.min(1, unit.energy / unit.stats.maxEnergy));
  const boss = unit.isBoss && unit.bossId ? dataset.bosses[unit.bossId] : null;
  const weapon = items.weapons[unit.build.weapon];
  const shortBuild = unitTitle(unit).replace(/^[^—]+—\s*/, '');
  const subtitle = boss ? boss.role.es + ' · T' + boss.tier + ' ' + boss.dangerState : unit.form ? 'Cambiaformas · ' + unit.form.name.es : weapon?.names.es ?? '';
  const activeStatuses = unit.statuses.filter((st) => st.kind === 'cc');
  const affects = unit.statuses.filter((st) => st.kind === 'stat');
  return (
    <aside className="hover-card" aria-live="polite">
      <div className="hover-card-head">
        <UnitPortrait unit={unit} size={44} />
        <div>
          <strong>{shortBuild}{boss ? ' · Jefe' : ''}</strong>
          <span>{subtitle} · <em className={unit.team === 0 ? 'blue-text' : 'red-text'}>{unit.team === 0 ? 'Azul' : 'Rojo'}</em></span>
        </div>
      </div>
      <div className="hover-bars">
        <div className="hb-row"><span><Heart size={11} /> Salud</span><div className="bar hp"><div style={{ width: hpFrac * 100 + '%' }} /></div><em>{Math.round(unit.hp).toLocaleString('es-ES')} / {Math.round(maxHp).toLocaleString('es-ES')}</em></div>
        {!boss && <div className="hb-row"><span><Zap size={11} /> Energía</span><div className="bar en"><div style={{ width: enFrac * 100 + '%' }} /></div><em>{Math.round(unit.energy)} / {Math.round(unit.stats.maxEnergy)}</em></div>}
      </div>
      <div className="hover-stats">
        <span><Shield size={11} /> {Math.round(world.getArmor(unit))}</span>
        <span><Sparkles size={11} /> {Math.round(world.getMR(unit))}</span>
        <span><Target size={11} /> {Math.round(world.getCCRes(unit)).toLocaleString('es-ES')}</span>
        <span><Footprints size={11} /> {world.getMoveSpeed(unit).toFixed(1)} m/s</span>
      </div>
      <div className="hover-tactics">
        Postura: <strong>{STANCE_LABEL[unit.stance]}</strong> · Prioridad: <strong>{PRIORITY_LABEL[unit.targetPriority]}</strong>
        {unit.orderQueue && unit.orderQueue.length > 0 ? <> · Cola: <strong>{unit.orderQueue.length}</strong></> : null}
      </div>
      {!unit.isBoss && (
        <div className={'hover-behavior ' + unit.behaviorMode}>
          Control: <strong>{unit.behaviorMode === 'auto' ? 'Auto' : 'Manual'}</strong> · Perfil: <strong>{unit.behaviorProfileName || unit.behaviorProfileId}</strong>
          <br />Escuadrón: <strong>{unit.squadId}</strong> · Ancla: <strong>{ANCHOR_KIND_LABELS[unit.anchor?.kind ?? 'none']}{unit.anchor && unit.anchor.kind !== 'none' ? ' (' + unit.anchor.radius + ' m)' : ''}</strong>
        </div>
      )}
      {boss && unit.bossPhase && unit.bossPhase > 1 && (
        <div className="hover-phase">Fase <strong>{unit.bossPhase}</strong>{unit.bossPhaseName ? ' · ' + unit.bossPhaseName : ''}</div>
      )}
      {boss && (
        <div className="hover-boss-abilities">
          {boss.abilities.slice(0, 5).map((ab) => <span key={ab.key} className="status-pill boss"><Crown size={9} /> {(ab.label ?? ab.name).es}</span>)}
        </div>
      )}
      {activeStatuses.length > 0 && (
        <div className="hover-statuses">
          {activeStatuses.map((st) => <span key={st.uid} className="status-pill cc">{ccLabel(st.ccType)} {st.remaining.toFixed(1)}s</span>)}
          {affects.length > 0 && <span className="status-pill buff">+{affects.length} efectos</span>}
        </div>
      )}
      {unit.casting && (
        <div className="hover-casting">
          <Clock size={11} /> {unit.casting.channel ? 'Canalizando' : 'Casteando'} {unit.abilities[unit.casting.abilityKey]?.label?.es ?? spellName(unit.casting.spellId)}
          {unit.casting.channel ? ' · ' + unit.casting.channel.remainingTicks + ' pulsos · ' + Math.max(0, unit.casting.remaining).toFixed(1) + ' s' : ' · ' + Math.max(0, unit.casting.remaining).toFixed(1) + ' s'}
        </div>
      )}
    </aside>
  );
}

function squadShortName(name: string): string {
  const trimmed = name.replace(/^Escuadrón\s+/i, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (!trimmed) return name;
  if (/^\d+$/.test(trimmed)) return 'Escuadrón ' + trimmed;
  return trimmed;
}

function TeamBar({ team, label, alive, total, hp, maxHp, myTeam, squads }: { team: 'blue' | 'red'; label: string; alive: number; total: number; hp: number; maxHp: number; myTeam: boolean; squads: SquadStatus[] }) {
  return (
    <div className={'team-bar ' + team + (myTeam ? ' mine' : '')}>
      <div className="team-bar-info">
        <span className="team-bar-label">{label}{myTeam ? ' (tú)' : ''}</span>
        <strong>{alive} <small>/ {total}</small></strong>
      </div>
      <div className="bar team"><div style={{ width: Math.max(0, Math.min(100, maxHp > 0 ? (hp / maxHp) * 100 : 0)) + '%' }} /></div>
      {squads.length > 0 && (
        <div className="team-bar-squads" aria-label={'Escuadrones ' + label}>
          {squads.map((sq) => {
            const reg = sq.state === 'regroup';
            const short = squadShortName(sq.name);
            const tip = sq.name + ' · ' + sq.alive + '/' + sq.total + ' vivos · vida ' + Math.round(sq.hpPct) + ' %'
              + (sq.leaderId ? ' · líder ' + sq.leaderId : '')
              + (sq.enabled ? ' · ' + (reg ? 'Reagrupando' : 'Cargando') + ' · ' + Math.round(sq.readyPct) + ' % habilidades listas · ' + Math.round(sq.groupedPct) + ' % agrupados (retirar < ' + sq.retreatBelowPct + ' %, cargar ≥ ' + sq.engageAbovePct + ' %)' : ' · ciclo de kiteo desactivado');
            return (
              <div key={sq.id} className={'team-squad ' + (reg ? 'regroup' : 'engage') + (sq.enabled ? '' : ' disabled')} data-squad-id={sq.id} title={tip}>
                <div className="team-squad-head">
                  <span className="team-squad-name">{short}</span>
                  <span className="team-squad-meta">{sq.alive}/{sq.total} · {Math.round(sq.hpPct)} %</span>
                </div>
                <div className="bar squad" aria-label={'Vida de ' + sq.name + ': ' + Math.round(sq.hpPct) + ' %'}>
                  <div style={{ width: Math.max(0, Math.min(100, sq.hpPct)) + '%' }} />
                </div>
                {sq.enabled && (
                  <div className="team-squad-foot">
                    <span className={'squad-state ' + (reg ? 'regroup' : 'engage')}>{reg ? 'Reagrupando' : 'Cargando'}</span>
                    <span>{Math.round(sq.readyPct)} % listas · {Math.round(sq.groupedPct)} % agrup.</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RosterRow({ unit, world, selected, active, onClick }: { unit: UnitState; world: World; selected: boolean; active: boolean; onClick: () => void }) {
  const max = world.effectiveMaxHealth(unit);
  const frac = Math.max(0, Math.min(1, unit.hp / max));
  const rawName = unitTitle(unit);
  const shortName = unit.isBoss ? rawName : rawName.replace(/^[^—]+—\s*/, '');
  return (
    <button type="button" className={'roster-row ' + (unit.team === 0 ? 'blue' : 'red') + (unit.alive ? '' : ' dead') + (selected ? ' selected' : '') + (active ? ' active' : '') + (unit.isBoss ? ' boss' : '')} onClick={onClick} title={unit.displayName}>
      <UnitPortrait unit={unit} size={26} />
      <span className="rr-name">{shortName} {unit.isBoss ? <small className="boss-chip"><Crown size={9} /> JEFE</small> : <small>#{unit.id.slice(1)}</small>}{!unit.isBoss && <span className={'rr-behavior ' + unit.behaviorMode} title={unit.behaviorMode === 'auto' ? 'Autopiloto: ' + (unit.behaviorProfileName || unit.behaviorProfileId) : 'Control manual (perfil: ' + (unit.behaviorProfileName || unit.behaviorProfileId) + ')'}>{unit.behaviorMode === 'auto' ? 'AUTO' : 'MAN'}{unit.squadId && unit.squadId !== '1' ? ' · E' + unit.squadId : ''}</span>}</span>
      <span className="rr-bar"><span style={{ width: (unit.alive ? frac * 100 : 0) + '%' }} /></span>
      <span className="rr-num">{unit.alive ? Math.round(unit.statsTotals.damageDealt / 100) / 10 + "k" : <Skull size={12} />}</span>
    </button>
  );
}
