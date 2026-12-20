import { useMemo, useState } from 'react';
import type { TeamId, TimelineEvent } from '../engine/types';
import type { World } from '../engine/world';
import type { HeatmapMode } from './exportImage';

function fmtClock(t: number): string {
  const s = Math.max(0, Math.floor(t));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function timelineSpan(world: World): number {
  const lastSample = world.timelineSamples[world.timelineSamples.length - 1]?.t ?? 0;
  const lastEvent = world.timelineEvents[world.timelineEvents.length - 1]?.t ?? 0;
  return Math.max(1, world.result?.duration ?? 0, world.time, lastSample, lastEvent);
}

function downsample<T>(list: T[], max: number): T[] {
  if (list.length <= max) return list;
  const stride = Math.ceil(list.length / max);
  const out: T[] = [];
  for (let i = 0; i < list.length; i += stride) out.push(list[i]);
  if (out[out.length - 1] !== list[list.length - 1]) out.push(list[list.length - 1]);
  return out;
}

function seriesPath(values: Array<{ t: number; v: number }>, tMax: number, maxV: number, W: number, H: number): string {
  const pad = 4;
  const safeMax = Math.max(1e-6, maxV);
  return values.map((p, i) => {
    const x = pad + (Math.min(1, p.t / tMax)) * (W - pad * 2);
    const y = H - pad - Math.max(0, Math.min(1, p.v / safeMax)) * (H - pad * 2);
    return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ');
}

function TimelineChart({ world, kind, title, formatValue }: {
  world: World;
  kind: 'hp' | 'damage' | 'healing' | 'objective';
  title: string;
  formatValue?: (v: number) => string;
}) {
  const W = 260; const H = 64;
  const samples = useMemo(() => downsample(world.timelineSamples, 320), [world.timelineSamples.length, world]);
  const tMax = timelineSpan(world);
  const getValues = (team: TeamId) => samples.map((s) => {
    const d = s.teams[team];
    if (kind === 'hp') return { t: s.t, v: d.maxHp > 0 ? (d.hp / d.maxHp) * 100 : 0 };
    if (kind === 'damage') return { t: s.t, v: d.damage };
    if (kind === 'healing') return { t: s.t, v: d.healing };
    return { t: s.t, v: d.objective };
  });
  const a = getValues(0);
  const b = getValues(1);
  const maxV = kind === 'hp' ? 100 : Math.max(1, ...a.map((p) => p.v), ...b.map((p) => p.v));
  const lastA = a[a.length - 1]?.v ?? 0;
  const lastB = b[b.length - 1]?.v ?? 0;
  const fmt = formatValue ?? ((v: number) => Math.round(v).toLocaleString('es-ES'));
  return (
    <div className={'timeline-chart ' + kind}>
      <div className="timeline-chart-head">
        <span>{title}</span>
        <span className="tl-legend"><i className="tl-dot blue" /> {fmt(lastA)} <i className="tl-dot red" /> {fmt(lastB)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title + ' por equipo a lo largo del tiempo'} preserveAspectRatio="none">
        <line x1={4} y1={H - 4} x2={W - 4} y2={H - 4} stroke="rgba(255,255,255,0.10)" strokeWidth={1} />
        <line x1={4} y1={4} x2={W - 4} y2={4} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
        {kind === 'hp' && <line x1={4} y1={H / 2} x2={W - 4} y2={H / 2} stroke="rgba(255,255,255,0.06)" strokeWidth={1} strokeDasharray="3 4" />}
        <path d={seriesPath(a, tMax, maxV, W, H)} fill="none" stroke="#5cb8ff" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <path d={seriesPath(b, tMax, maxV, W, H)} fill="none" stroke="#ff7b7b" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <line x1={4 + (Math.min(1, world.time / tMax)) * (W - 8)} y1={3} x2={4 + (Math.min(1, world.time / tMax)) * (W - 8)} y2={H - 3} stroke="rgba(255,225,161,0.45)" strokeWidth={1} strokeDasharray="2 3" />
      </svg>
    </div>
  );
}

/** Curvas en vivo y postpartida: salud, daño acumulado, curación y objetivo por equipo. */
export function TimelineCharts({ world }: { world: World }) {
  return (
    <div className="timeline-charts">
      <TimelineChart world={world} kind="hp" title="Salud del equipo" formatValue={(v) => Math.round(v) + ' %'} />
      <TimelineChart world={world} kind="damage" title="Daño acumulado" />
      <TimelineChart world={world} kind="healing" title="Curación acumulada" />
      {world.objective !== 'elimination' && (
        <TimelineChart world={world} kind="objective" title={world.objective === 'points' ? 'Puntos de captura' : 'Reliquias entregadas'} />
      )}
    </div>
  );
}

function markerGlyph(ev: TimelineEvent): string {
  if (ev.kind === 'kill') return '☠';
  if (ev.kind === 'bossPhase') return '♛';
  if (ev.kind === 'objective') return '⚑';
  if (ev.kind === 'behavior') return '⚙';
  if (ev.kind === 'squad') return '🛡';
  return '✦';
}

export interface BattleTimelinePanelProps {
  world: World;
  isReplay?: boolean;
  onSeekReplay?: (time: number) => void;
  heatmapMode: HeatmapMode;
  onHeatmapMode: (mode: HeatmapMode) => void;
  onExportImage?: () => void;
}

const HEATMAP_LABELS: Array<[HeatmapMode, string]> = [
  ['off', 'Ninguno'], ['damage', 'Daño'], ['deaths', 'Bajas'], ['trails', 'Recorridos'],
];

/**
 * Panel de análisis bajo el resumen: curvas sincronizadas con el reloj de la
 * batalla, marcadores de eventos clicables en replays (salto de tiempo),
 * control del mapa de calor posicional y exportación de captura PNG.
 */
export function BattleTimelinePanel({ world, isReplay = false, onSeekReplay, heatmapMode, onHeatmapMode, onExportImage }: BattleTimelinePanelProps) {
  const [selectedEvent, setSelectedEvent] = useState<TimelineEvent | null>(null);
  const span = timelineSpan(world);
  const markers = useMemo(() => {
    const out: TimelineEvent[] = [];
    let lastCastBucket = -1;
    const castCount = world.timelineEvents.filter((e) => e.kind === 'cast').length;
    for (const ev of world.timelineEvents) {
      if (ev.kind === 'cast') {
        if (castCount <= 160) { out.push(ev); continue; }
        const bucket = Math.floor(ev.t * 0.5);
        if (bucket === lastCastBucket) continue;
        lastCastBucket = bucket;
      }
      out.push(ev);
    }
    return out;
  }, [world.timelineEvents.length, world.time]);
  const seek = (time: number) => {
    if (!onSeekReplay) return;
    onSeekReplay(Math.max(0, Math.min(world.initialSetup.maxDuration, time)));
  };
  return (
    <section className="timeline-panel" aria-label="Línea de tiempo y análisis">
      <div className="timeline-head">
        <strong>Línea de tiempo</strong>
        <span className="muted small">{fmtClock(world.time)} / {fmtClock(Math.max(world.time, world.initialSetup.maxDuration))} · clic en un marcador para saltar en el replay</span>
      </div>
      <TimelineCharts world={world} />
      <div className="timeline-markers-wrap">
        <div className="timeline-markers" role="group" aria-label="Eventos de la batalla">
          {markers.length === 0 && <span className="muted small">Sin eventos todavía.</span>}
          {markers.map((ev) => {
            const left = Math.max(0, Math.min(100, (ev.t / span) * 100));
            return (
              <button
                key={ev.id}
                type="button"
                className={'timeline-marker kind-' + ev.kind}
                style={{ left: left + '%' }}
                title={fmtClock(ev.t) + ' · ' + ev.text + (isReplay ? ' · clic para saltar' : '')}
                aria-label={fmtClock(ev.t) + ' · ' + ev.text}
                data-kind={ev.kind}
                data-t={ev.t}
                onClick={() => {
                  setSelectedEvent(ev);
                  if (isReplay && onSeekReplay) seek(ev.t);
                }}
              >
                {markerGlyph(ev)}
              </button>
            );
          })}
          <div className="timeline-playhead" style={{ left: Math.max(0, Math.min(100, (world.time / span) * 100)) + '%' }} />
        </div>
        {selectedEvent && (
          <div className="timeline-event-detail">
            <span>{fmtClock(selectedEvent.t)}</span> {selectedEvent.text}
          </div>
        )}
      </div>
      {isReplay && onSeekReplay && (
        <label className="timeline-scrubber-row">
          <span>Repetición</span>
          <input
            type="range"
            className="timeline-scrubber"
            aria-label="Posición del replay"
            min={0}
            max={Math.max(0.1, world.initialSetup.maxDuration)}
            step={0.05}
            value={Math.min(world.initialSetup.maxDuration, Math.round(world.time * 100) / 100)}
            onChange={(e) => seek(Number(e.target.value))}
          />
        </label>
      )}
      <div className="heatmap-controls" role="group" aria-label="Capa de mapa de calor">
        <span className="heatmap-label">Mapa de calor</span>
        <div className="segmented heatmap-modes">
          {HEATMAP_LABELS.map(([key, label]) => (
            <button key={key} type="button" className={heatmapMode === key ? 'active' : ''} aria-pressed={heatmapMode === key} onClick={() => onHeatmapMode(key)}>{label}</button>
          ))}
        </div>
        {onExportImage && (
          <button type="button" className="btn tiny ghost" onClick={onExportImage} title="Descargar una captura PNG cenital con la capa de calor actual">Exportar PNG</button>
        )}
      </div>
    </section>
  );
}
