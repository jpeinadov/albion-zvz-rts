import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { World } from '../engine/world';
import type { TeamId } from '../engine/types';
import { buildProjection, clampPan, type BattleView, type Point } from './camera';
import type { HeatmapMode } from './exportImage';

/**
 * Minimapa clicable: muestra el mapa completo, obstáculos, unidades vivas y el
 * polígono de la zona visible de la cámara. Un clic o arrastre centra la cámara
 * en ese punto del mapa (funciona en vista cenital e isométrica).
 */
export function BattleMinimap({ world, view, setView, selectedIds = [], heatmapMode = 'off' }: {
  world: World;
  view: BattleView;
  setView: Dispatch<SetStateAction<BattleView>>;
  selectedIds?: string[];
  heatmapMode?: HeatmapMode;
}) {
  const W = world.map.width;
  const H = world.map.height;
  const theme = world.map.theme;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ pointerId: number; active: boolean } | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number; dpr: number }>({ w: 1000, h: 700, dpr: 1 });

  useEffect(() => {
    const canvas = rootRef.current?.closest('.battlefield-col')?.querySelector('canvas.battle-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const measure = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      setCanvasSize((prev) => (prev.w === canvas.width && prev.h === canvas.height && prev.dpr === dpr ? prev : { w: canvas.width, h: canvas.height, dpr }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  // Esquinas visibles actuales del campo, proyectadas al plano del mapa.
  const viewportPoints = useMemo(() => {
    const proj = buildProjection(view, W, H, Math.max(1, canvasSize.w), Math.max(1, canvasSize.h), canvasSize.dpr);
    return [
      proj.toWorld(0, 0), proj.toWorld(canvasSize.w, 0),
      proj.toWorld(canvasSize.w, canvasSize.h), proj.toWorld(0, canvasSize.h),
    ];
  }, [view, W, H, canvasSize]);

  // Posición del foco de la cámara.
  const focus = useMemo(() => {
    const proj = buildProjection(view, W, H, Math.max(1, canvasSize.w), Math.max(1, canvasSize.h), canvasSize.dpr);
    return { x: proj.focusX, y: proj.focusY };
  }, [view, W, H, canvasSize]);

  const toMap = (ev: React.PointerEvent): Point => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * W;
    const y = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * H;
    return { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H, y)) };
  };
  const focusOn = (p: Point) => {
    setView((v) => clampPan({ ...v, panX: p.x - W / 2, panY: p.y - H / 2 }, W, H));
  };
  const onPointerDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    dragRef.current = { pointerId: ev.pointerId, active: true };
    focusOn(toMap(ev));
  };
  const onPointerMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== ev.pointerId) return;
    focusOn(toMap(ev));
  };
  const endDrag = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== ev.pointerId) return;
    dragRef.current = null;
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) ev.currentTarget.releasePointerCapture(ev.pointerId);
  };

  const alive = world.units.filter((u) => u.alive);
  const sel = new Set(selectedIds);
  const teamColor = (team: TeamId) => (team === 0 ? theme.teamA : theme.teamB);
  const heat = useMemo(() => (heatmapMode === 'off' ? null : world.heatmapData()), [world, world.version, heatmapMode]);

  return (
    <div className="battle-minimap" ref={rootRef} title="Minimapa: clic o arrastra para mover la cámara">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Minimapa de la batalla; clic o arrastra para mover la cámara"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onContextMenu={(e) => e.preventDefault()}
      >
        <rect x={0} y={0} width={W} height={H} fill={theme.ground} />
        <rect x={0} y={0} width={W * 0.15} height={H} fill="rgba(78,168,255,0.14)" />
        <rect x={W * 0.85} y={0} width={W * 0.15} height={H} fill="rgba(255,91,91,0.14)" />
        <circle cx={W / 2} cy={H / 2} r={5.2} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={0.16} />
        <line x1={W / 2} y1={0} x2={W / 2} y2={H} stroke="rgba(255,255,255,0.14)" strokeWidth={0.14} strokeDasharray="0.6 0.6" />
        {world.map.obstacles.map((o, i) => (
          <circle key={i} cx={o.x} cy={o.y} r={o.r} fill="rgba(8,12,16,0.72)" stroke="rgba(255,255,255,0.12)" strokeWidth={0.1} />
        ))}
        {world.objective === 'points' && world.objectiveZones.map((z) => (
          <g key={z.id}>
            <circle cx={z.pos.x} cy={z.pos.y} r={z.radius} fill={z.owner === 0 ? 'rgba(78,168,255,0.18)' : z.owner === 1 ? 'rgba(255,91,91,0.18)' : 'rgba(230,192,110,0.10)'} stroke={z.owner === 0 ? '#6fc0ff' : z.owner === 1 ? '#ff8b8b' : '#e6c06e'} strokeWidth={0.16} strokeDasharray="0.5 0.4" />
            {z.progress > 0 && <circle cx={z.pos.x} cy={z.pos.y} r={z.radius * 0.72} fill="none" stroke={z.progressTeam === 0 ? '#8fd0ff' : '#ff9b9b'} strokeWidth={0.26} strokeDasharray={`${(z.progress * Math.PI * 2 * z.radius * 0.72).toFixed(2)} 100`} />}
          </g>
        ))}
        {world.objective === 'relic' && world.relic && (
          <>
            <circle cx={4.2} cy={H / 2} r={2.8} fill="rgba(78,168,255,0.10)" stroke="#5cb8ff" strokeWidth={0.16} strokeDasharray="0.5 0.4" />
            <circle cx={W - 4.2} cy={H / 2} r={2.8} fill="rgba(255,91,91,0.10)" stroke="#ff7b7b" strokeWidth={0.16} strokeDasharray="0.5 0.4" />
            <circle cx={world.relic.pos.x} cy={world.relic.pos.y} r={0.72} fill={world.relic.state === 'respawning' ? 'rgba(255,209,102,0.3)' : '#ffd166'} stroke="#4a3200" strokeWidth={0.12} />
          </>
        )}
        {heat && heatmapMode === 'damage' && heat.cells.map((c, i) => {
          const k = Math.sqrt(c.value / Math.max(1, heat.maxDamage));
          return <rect key={i} x={c.x - 0.5} y={c.y - 0.5} width={1} height={1} fill={`rgba(${Math.round(130 + 125 * k)},${Math.round(110 * (1 - k) + 20)},30,${(0.12 + 0.6 * k).toFixed(2)})`} />;
        })}
        {heat && heatmapMode === 'deaths' && heat.deaths.map((dr, i) => (
          <circle key={i} cx={dr.x} cy={dr.y} r={0.55} fill={dr.team === 0 ? 'rgba(78,168,255,0.5)' : 'rgba(255,91,91,0.5)'} stroke="#ffd6a1" strokeWidth={0.12} />
        ))}
        {heat && heatmapMode === 'trails' && Object.entries(heat.trails).map(([id, pts]) => {
          if (pts.length < 2) return null;
          const unit = world.get(id);
          const col = unit ? teamColor(unit.team) : '#ffffff';
          return <polyline key={id} points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill="none" stroke={col} strokeOpacity={sel.has(id) ? 0.9 : 0.32} strokeWidth={sel.has(id) ? 0.3 : 0.14} />;
        })}
        <polygon
          points={viewportPoints.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}
          fill="rgba(255,225,150,0.09)"
          stroke="#ffd98a"
          strokeWidth={1.4}
          vectorEffect="non-scaling-stroke"
        />
        {alive.map((u) => (
          <g key={u.id}>
            {sel.has(u.id) && <circle cx={u.pos.x} cy={u.pos.y} r={u.isBoss ? 1.15 : 0.8} fill="none" stroke="#ffe6a6" strokeWidth={0.13} />}
            <circle
              cx={u.pos.x}
              cy={u.pos.y}
              r={u.isBoss ? 0.78 : 0.44}
              fill={u.isBoss ? '#f6cb62' : teamColor(u.team)}
              stroke="rgba(4,7,10,0.85)"
              strokeWidth={0.14}
            />
          </g>
        ))}
        <circle cx={focus.x} cy={focus.y} r={0.42} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="battle-minimap-label">Mapa · {Math.round(view.zoom * 100)}%</span>
    </div>
  );
}
