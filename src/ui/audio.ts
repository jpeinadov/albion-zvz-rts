import type { SfxCue, TeamId } from '../engine/types';
import type { World } from '../engine/world';

/**
 * Motor de efectos de sonido procedurales con WebAudio: no usa ficheros de audio
 * externos ni assets con licencia. Cada señal (`world.sfx`) es solo visual/UI y
 * se sintetiza en el cliente; no afecta a la simulación determinista.
 */
export interface SfxPrefs { enabled: boolean; volume: number; }

const PREFS_KEY = 'albion-zvz-sfx-v1';
const MAX_GAIN = 0.55;

function clampVol(v: number): number {
  return Math.round(Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.45)) * 100) / 100;
}

class SfxEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private enabled = true;
  private volume = 0.45;
  private lastWorld: World | null = null;
  private lastCueId = 0;
  private lastPlayed = new Map<string, number>();
  private listeners = new Set<() => void>();

  constructor() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') as Partial<SfxPrefs>;
        if (typeof raw.enabled === 'boolean') this.enabled = raw.enabled;
        if (raw.volume !== undefined) this.volume = clampVol(raw.volume);
      }
    } catch { /* sin almacenamiento */ }
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try { fn(); } catch { /* ignore */ }
    }
  }

  private save(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(PREFS_KEY, JSON.stringify({ enabled: this.enabled, volume: this.volume }));
    } catch { /* ignore */ }
  }

  getPrefs(): SfxPrefs { return { enabled: this.enabled, volume: this.volume }; }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.save();
    if (enabled) {
      this.unlock();
      this.ui();
    }
    this.notify();
  }

  setVolume(volume: number): void {
    this.volume = clampVol(volume);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume * MAX_GAIN, this.ctx.currentTime, 0.03);
    this.save();
    this.notify();
  }

  /** Debe llamarse tras un gesto del usuario para que el navegador permita reproducir audio. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume * MAX_GAIN;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  private ready(): boolean {
    return !!this.ctx && !!this.master && this.enabled;
  }

  private throttled(key: string, gapMs: number): boolean {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const last = this.lastPlayed.get(key) ?? -1e9;
    if (now - last < gapMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gain: number, delay = 0, freqEnd?: number, detune = 0): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + Math.max(0, delay);
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(24, freq), t0);
      if (freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), t0 + duration);
      osc.detune.value = detune;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), t0 + Math.min(0.018, duration * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(g);
      g.connect(this.master!);
      osc.start(t0);
      osc.stop(t0 + duration + 0.04);
    } catch { /* contexto cerrado */ }
  }

  private noise(duration: number, gain: number, filterType: BiquadFilterType, freq: number, delay = 0, q = 0.8): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    try {
      if (!this.noiseBuf) {
        const len = Math.floor(ctx.sampleRate * 0.8);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        let seed = 0x1234567;
        for (let i = 0; i < len; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          data[i] = ((seed >>> 8) & 0xffff) / 32768 - 1;
        }
        this.noiseBuf = buf;
      }
      const t0 = ctx.currentTime + Math.max(0, delay);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(Math.max(60, freq), t0);
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), t0 + Math.min(0.02, duration * 0.35));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master!);
      src.start(t0);
      src.stop(t0 + duration + 0.04);
    } catch { /* contexto cerrado */ }
  }

  /** Pequeño clic de interfaz/orden (opcional). */
  ui(): void {
    if (!this.ready() || !this.throttled('ui', 55)) return;
    this.tone(820, 0.045, 'sine', 0.035, 0, 980);
  }

  /** Procesa las señales nuevas de un mundo (llamar tras cada world.step). */
  processWorld(world: World, localTeam: TeamId): void {
    if (world !== this.lastWorld) {
      this.lastWorld = world;
      this.lastCueId = 0;
      this.lastPlayed.clear();
    }
    const cues = world.sfx;
    if (!cues.length) return;
    for (const cue of cues) {
      if (cue.id <= this.lastCueId) continue;
      this.lastCueId = cue.id;
      this.playCue(cue, localTeam);
    }
  }

  private playCue(cue: SfxCue, localTeam: TeamId): void {
    if (!this.ready() || !this.enabled) return;
    const power = Math.max(0.15, Math.min(1, cue.power ?? 0.6));
    const p = power;
    switch (cue.kind) {
      case 'hit':
        if (!this.throttled('hit', 38)) return;
        this.noise(0.07, 0.11 * p, 'lowpass', 850 + (cue.id % 5) * 90);
        this.tone(130 + (cue.id % 4) * 12, 0.09, 'sine', 0.16 * p, 0, 54);
        break;
      case 'cast_fire':
        if (!this.throttled('cast_fire', 55)) return;
        this.noise(0.22, 0.10 * p, 'bandpass', 850, 0, 1.4);
        this.tone(170, 0.2, 'sawtooth', 0.06 * p, 0, 430);
        break;
      case 'cast_frost':
        if (!this.throttled('cast_frost', 55)) return;
        this.tone(1480, 0.18, 'sine', 0.10 * p, 0, 1960);
        this.tone(2350, 0.1, 'triangle', 0.04 * p, 0.02);
        break;
      case 'cast_holy':
        if (!this.throttled('cast_holy', 55)) return;
        this.tone(523.25, 0.36, 'sine', 0.055 * p, 0, 530);
        this.tone(659.25, 0.34, 'sine', 0.05 * p, 0.015, 665);
        this.tone(783.99, 0.32, 'sine', 0.045 * p, 0.03, 790);
        break;
      case 'cast_nature':
        if (!this.throttled('cast_nature', 55)) return;
        this.tone(420, 0.18, 'sine', 0.075 * p, 0, 640);
        this.tone(840, 0.1, 'triangle', 0.03 * p, 0.03, 920);
        break;
      case 'cast_arcane':
        if (!this.throttled('cast_arcane', 55)) return;
        this.tone(320, 0.2, 'sawtooth', 0.04 * p, 0, 540);
        this.tone(960, 0.14, 'sine', 0.045 * p, 0.02, 720);
        break;
      case 'cast_curse':
        if (!this.throttled('cast_curse', 55)) return;
        this.tone(115, 0.26, 'sawtooth', 0.06 * p, 0, 78);
        this.noise(0.16, 0.05 * p, 'lowpass', 320);
        break;
      case 'cast_physical':
        if (!this.throttled('cast_physical', 55)) return;
        this.noise(0.12, 0.07 * p, 'bandpass', 520, 0, 1.2);
        this.tone(205 + (cue.id % 5) * 10, 0.1, 'triangle', 0.055 * p, 0, 120);
        break;
      case 'heal':
        if (!this.throttled('heal', 70)) return;
        this.tone(523.25, 0.2, 'sine', 0.055 * p, 0, 540);
        this.tone(659.25, 0.22, 'sine', 0.055 * p, 0.06, 675);
        this.tone(783.99, 0.24, 'sine', 0.05 * p, 0.12, 800);
        break;
      case 'shield':
        if (!this.throttled('shield', 80)) return;
        this.tone(660, 0.24, 'triangle', 0.05 * p, 0, 690);
        this.tone(990, 0.22, 'triangle', 0.035 * p, 0.02, 1020);
        break;
      case 'telegraph':
        if (cue.team === localTeam) return;
        if (!this.throttled('telegraph', 850)) return;
        this.tone(392, 0.14, 'triangle', 0.075 * p, 0, 415);
        this.tone(523.25, 0.18, 'triangle', 0.065 * p, 0.15, 540);
        break;
      case 'death':
        if (!this.throttled('death', 90)) return;
        this.tone(220, 0.38, 'sawtooth', 0.06 * p, 0, 68);
        this.noise(0.25, 0.05 * p, 'lowpass', 420);
        break;
      case 'finish': {
        if (!this.throttled('finish', 800)) return;
        const win = cue.team === localTeam;
        const draw = cue.team === undefined;
        if (win || draw) {
          const notes = draw ? [440, 523.25, 659.25] : [523.25, 659.25, 783.99, 1046.5];
          notes.forEach((n, i) => this.tone(n, 0.5, 'sine', 0.065, i * 0.09, n));
          this.tone(261.63, 0.6, 'sine', 0.04, 0);
        } else {
          [392, 329.63, 261.63].forEach((n, i) => this.tone(n, 0.5, 'triangle', 0.06, i * 0.12, n * 0.96));
        }
        break;
      }
    }
  }
}

export const sfx = new SfxEngine();
