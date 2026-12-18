import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { World } from '../engine/world';
import type { TeamId } from '../engine/types';
import { buildProjection, clampPan, type BattleView, type Point } from './camera';

/**
 * Minimapa clicable: muestra el mapa completo, obstáculos, unidades vivas y el
 * polígono de la zona visible de la cámara. Un clic o arrastre centra la cámara
 * en ese punto del mapa (funciona en vista cenital e isométrica).
 */
export function BattleMinimap({ world, view, setView, selectedIds = [] }: {
  world: World;
  view: BattleView;
  setView: Dispatch<SetStateAction<BattleView>>;
  selectedIds?: string[];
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
