import type { Build, Command, GameMode, GameRhythm, SquadConfig, TeamId, UnitBehaviorConfig } from '../engine/types';
import { World } from '../engine/world';
import { AutopilotController, autopilotOverridesFromCommands, autopilotTurnCommands } from '../engine/autopilot';
import { clampTurnOrders } from '../engine/turnPlanning';

export interface RoomState {
  code: string;
  mode: GameMode;
  mapId: string;
  rhythm: GameRhythm;
  hostName: string;
  guestName: string;
  joined: number;
  ready: [boolean, boolean];
  hasTeams: [boolean, boolean];
}

export interface StartPayload {
  seed: number;
  mode: GameMode;
  mapId: string;
  rhythm: GameRhythm;
  teams: [Build[], Build[]];
  /** Perfiles/comportamiento inicial de cada lado (opcional en clientes antiguos). */
  behaviors?: [UnitBehaviorConfig[] | null, UnitBehaviorConfig[] | null];
  /** Escuadrones y ciclos de kiteo de cada lado (opcional). */
  squads?: [SquadConfig[] | null, SquadConfig[] | null];
  names: [string, string];
  yourSide: TeamId;
}

function worldBehaviorsFromPayload(payload: StartPayload): { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] } | undefined {
  if (!payload.behaviors) return undefined;
  const [a, b] = payload.behaviors;
  const out: { a?: UnitBehaviorConfig[]; b?: UnitBehaviorConfig[] } = {};
  if (Array.isArray(a)) out.a = a as UnitBehaviorConfig[];
  if (Array.isArray(b)) out.b = b as UnitBehaviorConfig[];
  return out;
}

function worldSquadsFromPayload(payload: StartPayload): { a?: SquadConfig[]; b?: SquadConfig[] } | undefined {
  if (!payload.squads) return undefined;
  const [a, b] = payload.squads;
  const out: { a?: SquadConfig[]; b?: SquadConfig[] } = {};
  if (Array.isArray(a)) out.a = a;
  if (Array.isArray(b)) out.b = b;
  return out;
}

export interface NetHandlers {
  onOpen?: () => void;
  onRoom?: (room: RoomState, side: TeamId, code: string) => void;
  onStart?: (payload: StartPayload) => void;
  onError?: (message: string) => void;
  onOpponentLeft?: () => void;
  onClose?: () => void;
}

export function defaultWsUrl(): string {
  const env = (import.meta as any).env?.VITE_WS_URL as string | undefined;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  if (location.port === '5173' || location.port === '4173') return proto + '://' + location.hostname + ':8877/ws';
  return proto + '://' + location.host + '/ws';
}

export class NetClient {
  private ws: WebSocket | null = null;
  private openPromise: Promise<void> | null = null;
  private closedByUser = false;
  handlers: NetHandlers = {};
  url: string;

  constructor(url = defaultWsUrl()) {
    this.url = url;
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.openPromise) return this.openPromise;
    this.closedByUser = false;
    this.openPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch (err) {
        reject(err);
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        settled = true;
        this.handlers.onOpen?.();
        resolve();
      };
      ws.onerror = () => {
        if (!settled) reject(new Error('No se pudo conectar al servidor de salas (' + this.url + '). ¿Está arrancado `npm run dev:server`?'));
      };
      ws.onclose = () => {
        this.openPromise = null;
        this.handlers.onClose?.();
        if (!settled) reject(new Error('Conexión cerrada antes de abrir.'));
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try { msg = JSON.parse(String(ev.data)); } catch { return; }
        this.handleMessage(msg);
      };
    });
    return this.openPromise;
  }

  private handleMessage(msg: any): void {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'room') {
      this.handlers.onRoom?.(msg.room as RoomState, (msg.side ?? 0) as TeamId, String(msg.code ?? msg.room.code));
    } else if (msg.type === 'start') {
      this.handlers.onStart?.(msg as StartPayload);
    } else if (msg.type === 'frame') {
      this.onFrameHandler?.(Number(msg.turn), (msg.from ?? 0) as TeamId, Array.isArray(msg.commands) ? msg.commands : []);
    } else if (msg.type === 'error') {
      this.handlers.onError?.(String(msg.message ?? 'Error de red'));
    } else if (msg.type === 'opponentLeft') {
      this.handlers.onOpponentLeft?.();
    }
  }

  onFrameHandler: ((turn: number, from: TeamId, commands: Command[]) => void) | null = null;

  private send(msg: any): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  createRoom(mode: GameMode, mapId: string, name: string, team: Build[], rhythm: GameRhythm = 'realtime', behaviors?: UnitBehaviorConfig[], squads?: SquadConfig[]): void {
    this.send({ type: 'create', mode, mapId, rhythm, name, team, ...(behaviors ? { behaviors } : {}), ...(squads ? { squads } : {}) });
  }
  joinRoom(code: string, name: string, team: Build[], behaviors?: UnitBehaviorConfig[], squads?: SquadConfig[]): void {
    this.send({ type: 'join', code: code.trim().toUpperCase(), name, team, ...(behaviors ? { behaviors } : {}), ...(squads ? { squads } : {}) });
  }
  setTeam(team: Build[], behaviors?: UnitBehaviorConfig[], squads?: SquadConfig[]): void {
    this.send({ type: 'setTeam', team, ...(behaviors ? { behaviors } : {}), ...(squads ? { squads } : {}) });
  }
  setConfig(mode: GameMode, mapId: string, rhythm: GameRhythm = 'realtime'): void {
    this.send({ type: 'config', mode, mapId, rhythm });
  }
  setReady(ready: boolean): void {
    this.send({ type: 'ready', ready });
  }
  sendFrame(turn: number, commands: Command[]): void {
    this.send({ type: 'frame', turn, commands });
  }
  leave(): void {
    this.closedByUser = true;
    this.send({ type: 'leave' });
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
    this.openPromise = null;
  }
}

/**
 * Sesión lockstep determinista: ambos clientes ejecutan 2 ticks (100 ms) por turno,
 * aplicando los comandos de Azul y luego los de Rojo cuando han llegado las tramas
 * de ambos lados. Si un lado no envía comandos, su trama va vacía.
 */
export class LockstepSession {
  readonly world: World;
  readonly localSide: TeamId;
  readonly remoteSide: TeamId;
  private pending: Command[] = [];
  private localFrames = new Map<number, Command[]>();
  private remoteFrames = new Map<number, Command[]>();
  private sentTurns = new Set<number>();
  private turn = 0;
  private raf = 0;
  private stopped = false;
  private send: (turn: number, commands: Command[]) => void;
  private lastRemoteAt = performance.now();
  private lastStepAt = 0;
  private autopilot: AutopilotController;

  constructor(payload: StartPayload, sendFrame: (turn: number, commands: Command[]) => void, candidate?: World) {
    this.localSide = payload.yourSide;
    this.remoteSide = (payload.yourSide === 0 ? 1 : 0) as TeamId;
    const behaviors = worldBehaviorsFromPayload(payload);
    const squads = worldSquadsFromPayload(payload);
    this.world = candidate ?? new World({
      mode: payload.mode, mapId: payload.mapId, seed: payload.seed, maxDuration: 300,
      teams: { a: payload.teams[0], b: payload.teams[1] },
      // En PvP ambos bandos son rivales: las zonas de aviso se marcan para los dos.
      telegraph: { teams: [0, 1], minDelay: 1.0 },
      ...(behaviors ? { behaviors } : {}),
      ...(squads ? { squads } : {}),
    });
    this.send = sendFrame;
    // Autopiloto determinista del lado local: genera sus órdenes una vez por trama.
    this.autopilot = new AutopilotController(this.localSide, this.world, { startDelay: 0.15 });
  }

  start(): void {
    this.emitOwnFrame();
    this.lastStepAt = performance.now();
    const loop = () => {
      if (this.stopped) return;
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      if (now - this.lastStepAt < 95) return;
      if (!this.localFrames.has(this.turn) || !this.remoteFrames.has(this.turn)) return;
      this.lastStepAt = now;
      this.advance();
    };
    this.raf = requestAnimationFrame(loop);
    this.lastRemoteAt = performance.now();
  }

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
  }

  /** Encola un comando local; se enviará en la siguiente trama de turno. */
  enqueue(cmd: Command): void {
    if (this.world.result) return;
    this.pending.push(cmd);
  }

  /** Llega la trama del rival para un turno. */
  receive(turn: number, from: TeamId, commands: Command[]): void {
    if (from === this.localSide) return;
    if (!this.remoteFrames.has(turn)) this.remoteFrames.set(turn, commands);
    this.lastRemoteAt = performance.now();
  }

  private emitOwnFrame(): void {
    const turn = this.turn;
    if (this.sentTurns.has(turn)) return;
    const rawPending = this.pending.splice(0, this.pending.length);
    let auto: Command[] = [];
    if (!this.world.result) {
      const ov = autopilotOverridesFromCommands(rawPending);
      auto = this.autopilot.collect({ modes: ov.modes, profiles: ov.profiles, exclude: ov.exclude });
    }
    const cmds = [...rawPending, ...auto].map((c) => ({ ...c, tick: turn, player: this.localSide }));
    this.localFrames.set(turn, cmds);
    this.sentTurns.add(turn);
    this.send(turn, cmds);
  }

  private advance(): void {
    const w = this.world;
    if (w.result) { this.stopped = true; return; }
    // Asegura que la trama del turno actual se envió antes de esperar al rival.
    this.emitOwnFrame();
    const local = this.localFrames.get(this.turn);
    const remote = this.remoteFrames.get(this.turn);
    if (!local || !remote) return;
    this.localFrames.delete(this.turn);
    this.remoteFrames.delete(this.turn);
    for (const cmd of local) w.applyCommand(this.localSide, { ...cmd, tick: this.turn, player: this.localSide });
    for (const cmd of remote) w.applyCommand(this.remoteSide, { ...cmd, tick: this.turn, player: this.remoteSide });
    w.step(0.05);
    w.step(0.05);
    this.turn += 1;
    if (!w.result) this.emitOwnFrame();
  }
}

export interface TurnSyncState {
  round: number;
  submitted: boolean;
  opponentSubmitted: boolean;
  canSubmit: boolean;
}

export const TURN_TICKS = 40;
export const TURN_DT = 0.05;

/**
 * Variante por turnos (WEGO) del lockstep: ambos jugadores preparan sus órdenes en
 * paralelo, las envían al pulsar "Finalizar turno" y, cuando el servidor ha
 * entregado las dos tramas, ambos aplican los mismos comandos y simulan 2,0 s
 * (40 ticks) antes de abrir la planificación del siguiente turno.
 */
export class TurnLockstepSession {
  readonly world: World;
  readonly localSide: TeamId;
  readonly remoteSide: TeamId;
  private turn = 0;
  private sent = false;
  private localCommands: Command[] | null = null;
  private remoteCommands: Command[] | null = null;
  private send: (turn: number, commands: Command[]) => void;

  constructor(payload: StartPayload, sendFrame: (turn: number, commands: Command[]) => void, candidate?: World) {
    this.localSide = payload.yourSide;
    this.remoteSide = (payload.yourSide === 0 ? 1 : 0) as TeamId;
    const behaviors = worldBehaviorsFromPayload(payload);
    const squads = worldSquadsFromPayload(payload);
    this.world = candidate ?? new World({
      mode: payload.mode, mapId: payload.mapId, seed: payload.seed, maxDuration: 300,
      teams: { a: payload.teams[0], b: payload.teams[1] },
      // En PvP ambos bandos son rivales: las zonas de aviso se marcan para los dos.
      telegraph: { teams: [0, 1], minDelay: 1.0 },
      ...(behaviors ? { behaviors } : {}),
      ...(squads ? { squads } : {}),
    });
    this.send = sendFrame;
  }

  start(): void {
    // La primera trama se envía cuando el jugador pulsa "Finalizar turno".
  }

  stop(): void {
    // Sin temporizadores propios.
  }

  getState(): TurnSyncState {
    return {
      round: this.turn,
      submitted: this.sent,
      opponentSubmitted: !!this.remoteCommands,
      canSubmit: !this.sent && !this.world.result,
    };
  }

  submitLocal(commands: Command[]): boolean {
    if (this.world.result || this.sent) return false;
    // Añade el plan del autopiloto para las unidades que sigan en modo Auto.
    const auto = autopilotTurnCommands(this.world, this.localSide, commands);
    const combined = [...commands, ...auto];
    const normalized = combined.map((c) => ({ ...c, tick: this.turn, player: this.localSide }));
    this.sent = true;
    this.localCommands = normalized;
    this.send(this.turn, normalized);
    this.tryResolve();
    return true;
  }

  receive(turn: number, from: TeamId, commands: Command[]): void {
    if (from === this.localSide) return;
    if (turn < this.turn) return;
    if (turn === this.turn && !this.remoteCommands) {
      this.remoteCommands = commands.map((c) => ({ ...c, tick: turn, player: this.remoteSide }));
      this.tryResolve();
    }
  }

  private tryResolve(): void {
    if (!this.sent || !this.localCommands || !this.remoteCommands) return;
    const w = this.world;
    // Una sola acción por unidad y turno: se normalizan las órdenes de ambos jugadores.
    const local = clampTurnOrders(w, this.localCommands);
    const remote = clampTurnOrders(w, this.remoteCommands);
    w.beginTurnResolution();
    for (const cmd of local) w.applyCommand(this.localSide, { ...cmd, tick: this.turn, player: this.localSide });
    for (const cmd of remote) w.applyCommand(this.remoteSide, { ...cmd, tick: this.turn, player: this.remoteSide });
    for (let i = 0; i < TURN_TICKS && !w.result; i++) w.step(TURN_DT);
    w.endTurnResolution();
    this.turn += 1;
    this.sent = false;
    this.localCommands = null;
    this.remoteCommands = null;
  }
}
