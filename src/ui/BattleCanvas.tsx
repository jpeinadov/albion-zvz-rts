import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { World } from '../engine/world';
import type { AbilityKey, Command, TeamId, TelegraphZone, UnitState, Vec2 } from '../engine/types';
import type { MapObstacle, Theme } from '../engine/maps';
import { rangeOf, targetingInfo, type TargetKind, type Shape } from '../engine/spellmath';
import { dataset, iconUrl, items, spells } from '../data';
import { dist } from '../engine/util';
import { turnMoveRange } from '../engine/turnPlanning';
import {
  buildProjection, clampZoom, normalizeYaw, ZOOM_STEP,
  type BattleView, type Point, type Projection,
} from './camera';
import { assetUrl } from './assetUrl';

export type AimState =
  | { type: 'ability'; abilityKey: AbilityKey; targetKind: TargetKind }
  | { type: 'attackMove' };

interface Props {
  world: World;
  localTeam: TeamId;
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onActiveUnit: (id: string) => void;
  activeUnitId: string | null;
  aim: AimState | null;
  setAim: (aim: AimState | null) => void;
  issueCommand: (cmd: Omit<Command, 'tick' | 'player'>) => void;
  plannedCommands?: Command[];
  /** En planificación por turnos dibuja el aro de alcance de movimiento de las unidades seleccionadas. */
  showMoveRanges?: boolean;
  onHoverUnit?: (id: string | null) => void;
  /** Cámara de la vista de batalla (cenital o isométrica con giro y zoom). */
  view: BattleView;
  setView: Dispatch<SetStateAction<BattleView>>;
}

interface UnitDrawState {
  selectedIds: string[];
  hoverId: string | null;
  activeUnitId: string | null;
}

interface UnitAnchor {
  base: Point;
  center: Point;
  R: number;
  lift: number;
}

interface CanvasState extends UnitDrawState {
  aim: AimState | null;
  plannedCommands: Command[];
  showMoveRanges: boolean;
  hoverId: string | null;
  drag: null | { x0: number; y0: number; x1: number; y1: number; sx0: number; sy0: number; sx1: number; sy1: number };
  rotate: null | { startX: number; startYaw: number; pointerId: number };
  mouse: Point;
  projection: Projection | null;
  cw: number;
  ch: number;
  dpr: number;
}

// ── Caché de retratos de arma para las fichas del campo ──────────────────────
const weaponArtCache = new Map<string, HTMLImageElement | 'loading' | 'error'>();
function weaponArt(id: string): HTMLImageElement | null {
  const hit = weaponArtCache.get(id);
  if (hit && hit !== 'loading' && hit !== 'error') return hit;
  if (hit) return null;
  weaponArtCache.set(id, 'loading');
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => weaponArtCache.set(id, img);
  img.onerror = () => weaponArtCache.set(id, 'error');
  img.src = iconUrl(id, 96);
  return null;
}

// Retratos de jefes PvE (iconos servidos localmente desde /bosses).
const bossArtCache = new Map<string, HTMLImageElement | 'loading' | 'error'>();
function bossArt(icon: string | undefined): HTMLImageElement | null {
  if (!icon) return null;
  const hit = bossArtCache.get(icon);
  if (hit && hit !== 'loading' && hit !== 'error') return hit;
  if (hit) return null;
  bossArtCache.set(icon, 'loading');
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => bossArtCache.set(icon, img);
  img.onerror = () => bossArtCache.set(icon, 'error');
  img.src = assetUrl('bosses/' + icon);
  return null;
}

function armorClassColor(armorClass: string | undefined): string {
  if (armorClass === 'plate') return '#e8c06b';
  if (armorClass === 'leather') return '#86d39a';
  if (armorClass === 'cloth') return '#7db8ff';
  return '#aab6c5';
}

const BRANCH_GLYPH: Record<string, string> = {
  sword: '⚔', axe: '🪓', hammer: '⚒', mace: '⚒', dagger: '†', spear: '↟', bow: '➶', crossbow: '➹',
  firestaff: '✹', froststaff: '❄', arcanestaff: '✦', holystaff: '✚', naturestaff: '❁', cursestaff: '☠',
  quarterstaff: '⚡', knuckles: '✊', shapeshifterstaff: '🐾',
};

function unitHeightMeters(u: UnitState): number {
  return u.isBoss ? 2.7 : 1.62;
}

function unitTokenRadius(u: UnitState, proj: Projection, d: number): number {
  return Math.max(11 * d, proj.px(0.52) * 1.15) * (u.isBoss ? 1.32 : 1);
}

function unitAnchor(u: UnitState, proj: Projection, d: number): UnitAnchor {
  const base = proj.project(u.pos.x, u.pos.y, 0);
  const R = unitTokenRadius(u, proj, d);
  const lift = proj.lift(unitHeightMeters(u));
  return { base, center: { x: base.x, y: base.y - lift - R * 0.15 }, R, lift };
}

function polygonPath(ctx: CanvasRenderingContext2D, pts: Point[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

export function BattleCanvas({ world, localTeam, selectedIds, onSelect, onActiveUnit, activeUnitId, aim, setAim, issueCommand, plannedCommands = [], showMoveRanges = false, onHoverUnit, view, setView }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const stateRef = useRef<CanvasState>({
    selectedIds,
    aim,
    activeUnitId,
    plannedCommands: plannedCommands as Command[],
    showMoveRanges,
    hoverId: null,
    drag: null,
    rotate: null,
    mouse: { x: 0, y: 0 },
    projection: null,
    cw: 800,
    ch: 600,
    dpr: 1,
  });
  const mouseWorldRef = useRef<Vec2>({ x: 0, y: 0 });
  const s = stateRef.current;
  s.selectedIds = selectedIds;
  s.aim = aim;
  s.activeUnitId = activeUnitId;
  s.plannedCommands = plannedCommands;
  s.showMoveRanges = showMoveRanges;

  const dprNow = () => Math.min(2, window.devicePixelRatio || 1);

  const currentProjection = (): Projection => {
    const st = stateRef.current;
    if (st.projection) return st.projection;
    const canvas = canvasRef.current!;
    return buildProjection(viewRef.current, world.map.width, world.map.height, canvas.width, canvas.height, dprNow());
  };

  const pointerDevicePos = (ev: React.PointerEvent | React.MouseEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const dpr = dprNow();
    return { x: (ev.clientX - rect.left) * dpr, y: (ev.clientY - rect.top) * dpr };
  };

  const toWorld = (ev: React.PointerEvent | React.MouseEvent): Vec2 => {
    const pos = pointerDevicePos(ev);
    return currentProjection().toWorld(pos.x, pos.y);
  };

  /** Busca la unidad más cercana bajo un punto de pantalla (las fichas son billboards elevados). */
  const findUnitAtScreen = (px: number, py: number, allow: (u: UnitState) => boolean): UnitState | null => {
    const proj = currentProjection();
    const d = dprNow();
    let best: UnitState | null = null;
    let bd = Infinity;
    for (const u of world.units) {
      if (!allow(u)) continue;
      const a = unitAnchor(u, proj, d);
      const dx = px - a.center.x;
      const dy = py - a.center.y;
      const dTok = Math.hypot(dx, dy);
      const insideToken = dTok <= a.R * 1.12 + 2 * d;
      const insideBody = proj.cosElev > 0.05
        && Math.abs(dx) <= a.R * 0.82
        && py >= a.center.y - a.R * 0.2
        && py <= a.base.y + a.R * 0.25;
      if (!insideToken && !insideBody) continue;
      if (dTok < bd) { bd = dTok; best = u; }
    }
    return best;
  };

  const resolveAimTarget = (posDev: Point, wp: Vec2, kind: TargetKind): UnitState | null => {
    const allow = (u: UnitState) => isValidAimUnit(world, localTeam, kind, u);
    return findUnitAtScreen(posDev.x, posDev.y, allow) ?? validAimTargetGround(world, localTeam, kind, wp);
  };

  // Rueda del ratón: zoom de la cámara (listener no pasivo para evitar el scroll).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
      setView((v) => ({ ...v, zoom: clampZoom(v.zoom * factor) }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [setView]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    let raf = 0;
    const dpr = () => Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const c = canvas;
      c.width = Math.max(1, Math.floor(r.width * dpr()));
      c.height = Math.max(1, Math.floor(r.height * dpr()));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const st = stateRef.current;
      const viewNow = viewRef.current;
      const ctx = canvas.getContext('2d')!;
      const d = dpr();
      const cw = canvas.width;
      const ch = canvas.height;
      const W = world.map.width;
      const H = world.map.height;
      const proj = buildProjection(viewNow, W, H, cw, ch, d);
      st.projection = proj;
      st.cw = cw;
      st.ch = ch;
      st.dpr = d;
      const theme = world.map.theme;
      const gw = (px: number) => px / proj.scale;
      const slabCorners = [
        proj.project(0, 0), proj.project(W, 0), proj.project(W, H), proj.project(0, H),
      ];

      ctx.save();
      ctx.clearRect(0, 0, cw, ch);
      const bg = ctx.createLinearGradient(0, 0, 0, ch);
      bg.addColorStop(0, '#0b0d10');
      bg.addColorStop(1, '#07080a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cw, ch);

      // Losa del terreno proyectada con sombra exterior.
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 32 * d;
      ctx.shadowOffsetY = 10 * d;
      ctx.fillStyle = theme.ground;
      polygonPath(ctx, slabCorners);
      ctx.fill();
      ctx.restore();

      ctx.save();
      polygonPath(ctx, slabCorners);
      ctx.clip();

      // ── Plano del suelo (metros) ──────────────────────────────────────────
      ctx.save();
      proj.applyGround(ctx);

      ctx.globalAlpha = 0.32;
      ctx.fillStyle = theme.groundAlt;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;

      // Manchas deterministas de terreno.
      for (let i = 0; i < 26; i++) {
        const px0 = ((i * 7919 + 13) % 100) / 100 * W;
        const py0 = ((i * 104729 + 71) % 100) / 100 * H;
        const rr = 1.2 + ((i * 37) % 18) / 10;
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.05)';
        ctx.beginPath();
        ctx.ellipse(px0, py0, rr, rr * 0.62, i * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Claro central con anillo de piedra.
      const clearing = ctx.createRadialGradient(W / 2, H / 2, 1, W / 2, H / 2, 11);
      clearing.addColorStop(0, 'rgba(255,240,200,0.075)');
      clearing.addColorStop(0.55, 'rgba(255,240,200,0.025)');
      clearing.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = clearing;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.strokeStyle = 'rgba(20, 24, 18, 0.28)';
      ctx.lineWidth = gw(Math.max(2 * d, 0.14 * proj.scale));
      ctx.setLineDash([0.5, 0.38]);
      ctx.beginPath(); ctx.arc(0, 0, 5.65, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.lineWidth = gw(1 * d);
      ctx.beginPath(); ctx.arc(0, 0, 5.4, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      // Matas de hierba y piedrecitas.
      for (let i = 0; i < 90; i++) {
        const gx = (((i * 1597 + 37) % 997) / 997) * W;
        const gy = (((i * 2903 + 101) % 991) / 991) * H;
        if (Math.hypot(gx - W / 2, gy - H / 2) < 6.4) continue;
        const gs = 0.07 + ((i * 13) % 7) * 0.012;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(190, 214, 150, 0.13)' : 'rgba(0, 0, 0, 0.20)';
        ctx.lineWidth = gw(Math.max(1 * d, gs * 0.18 * proj.scale));
        ctx.beginPath();
        ctx.moveTo(gx, gy); ctx.lineTo(gx - gs * 0.5, gy - gs * 1.7);
        ctx.moveTo(gx, gy); ctx.lineTo(gx + gs * 0.6, gy - gs * 1.4);
        ctx.moveTo(gx, gy); ctx.lineTo(gx + gs * 0.1, gy - gs * 1.9);
        ctx.stroke();
      }
      // Cuadrícula cada 2 m.
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = gw(1 * d);
      ctx.beginPath();
      for (let x = 2; x < W; x += 2) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = 2; y < H; y += 2) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
      // Línea central y círculo.
      ctx.strokeStyle = 'rgba(255,255,255,0.055)';
      ctx.setLineDash([gw(8 * d), gw(9 * d)]);
      ctx.beginPath(); ctx.moveTo(W / 2, 1); ctx.lineTo(W / 2, H - 1); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 5.2, 0, Math.PI * 2); ctx.stroke();

      // Zonas de salida.
      drawZoneM(ctx, 1, 1, W * 0.15, H - 1, theme.teamA, d, proj, 'blue');
      drawZoneM(ctx, W - 1, 1, W * 0.85, H - 1, theme.teamB, d, proj, 'red');

      // Sombras de obstáculos en modo isométrico (los cuerpos se dibujan ordenados por profundidad).
      if (viewNow.mode === 'iso') {
        for (const o of world.map.obstacles) {
          ctx.fillStyle = 'rgba(0,0,0,0.36)';
          ctx.beginPath();
          ctx.ellipse(o.x + 0.25, o.y + 0.35, o.r * 1.12, o.r * 0.86, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore(); // fin transformación del suelo

      // Viñeta interior sobre el claro central (coordenadas de pantalla, dentro del recorte).
      const mapCenterPx = proj.project(W / 2, H / 2);
      const vg = ctx.createRadialGradient(
        mapCenterPx.x, mapCenterPx.y, Math.min(W, H) * proj.scale * 0.28,
        mapCenterPx.x, mapCenterPx.y, Math.max(W, H) * proj.scale * 0.62,
      );
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.42)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, cw, ch);

      // Zonas de aviso (telegráfico) en el suelo.
      for (const t of world.telegraphs ?? []) drawTelegraph(ctx, t, world, proj, d);

      // Efectos visuales de suelo (círculos, conos, líneas de hechizos).
      ctx.save();
      proj.applyGround(ctx);
      for (const e of world.effects) {
        if (e.kind !== 'circle' && e.kind !== 'ring' && e.kind !== 'cone' && e.kind !== 'line') continue;
        const a = Math.max(0, Math.min(1, e.ttl / e.maxTtl));
        ctx.save();
        ctx.globalAlpha = 0.18 + a * 0.25;
        ctx.fillStyle = e.color ?? '#f4d06f';
        ctx.strokeStyle = e.color ?? '#f4d06f';
        ctx.lineWidth = gw(2 * d);
        if (e.kind === 'circle') {
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, e.radius ?? 1, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.7; ctx.stroke();
        } else if (e.kind === 'ring') {
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, e.radius ?? 1, 0, Math.PI * 2);
          ctx.globalAlpha = 0.6; ctx.stroke();
        } else if (e.kind === 'cone' && e.angle != null && e.width != null) {
          ctx.beginPath(); ctx.moveTo(e.pos.x, e.pos.y);
          ctx.arc(e.pos.x, e.pos.y, e.length ?? 5, e.angle - e.width / 2, e.angle + e.width / 2);
          ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 0.75; ctx.stroke();
        } else if (e.kind === 'line' && e.angle != null) {
          const len = e.length ?? 3;
          const wdt = e.width ?? 0.5;
          ctx.translate(e.pos.x, e.pos.y);
          ctx.rotate(e.angle);
          ctx.fillRect(0, -wdt / 2, len, wdt);
          ctx.globalAlpha = 0.7; ctx.strokeRect(0, -wdt / 2, len, wdt);
        }
        ctx.restore();
      }

      // Líneas de orden de unidades seleccionadas.
      ctx.save();
      ctx.lineWidth = gw(1.5 * d);
      for (const id of st.selectedIds) {
        const u = world.get(id);
        if (!u || !u.alive || !u.moveTarget) continue;
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.setLineDash([gw(5 * d), gw(5 * d)]);
        ctx.beginPath(); ctx.moveTo(u.pos.x, u.pos.y); ctx.lineTo(u.moveTarget.x, u.moveTarget.y); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // Aros de rango de movimiento en planificación por turnos.
      if (st.showMoveRanges) {
        ctx.save();
        ctx.strokeStyle = 'rgba(120,180,255,0.48)';
        ctx.lineWidth = gw(1.6 * d);
        ctx.setLineDash([gw(4 * d), gw(5 * d)]);
        for (const id of st.selectedIds) {
          const u = world.get(id);
          if (!u || !u.alive || u.team !== localTeam) continue;
          const radius = turnMoveRange(world, u);
          ctx.beginPath(); ctx.arc(u.pos.x, u.pos.y, radius, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
      }

      // Órdenes planificadas (fase de planificación por turnos).
      const planned = st.plannedCommands;
      if (planned && planned.length) {
        ctx.save();
        ctx.lineWidth = gw(1.8 * d);
        ctx.setLineDash([gw(5 * d), gw(5 * d)]);
        const isLocalUnit = (id: string) => {
          const u = world.get(id);
          return !!u && u.alive && u.team === localTeam;
        };
        for (const cmd of planned) {
          const ids = cmd.unitIds.filter(isLocalUnit);
          if (!ids.length) continue;
          const col = cmd.type === 'attack' || cmd.type === 'attackMove' ? 'rgba(255,150,120,0.85)' : 'rgba(255,225,161,0.85)';
          ctx.strokeStyle = col;
          ctx.fillStyle = 'rgba(255,225,161,0.12)';
          if (cmd.type === 'move' || cmd.type === 'attackMove' || (cmd.type === 'cast' && cmd.pos)) {
            const p = cmd.pos ?? { x: 0, y: 0 };
            for (const id of ids) {
              const u = world.get(id)!;
              ctx.beginPath(); ctx.moveTo(u.pos.x, u.pos.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            }
            ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(gw(5 * d), 0.38), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          } else if ((cmd.type === 'attack' || cmd.type === 'cast') && cmd.targetUnitId) {
            const target = world.get(cmd.targetUnitId);
            if (!target) continue;
            for (const id of ids) {
              const u = world.get(id)!;
              ctx.beginPath(); ctx.moveTo(u.pos.x, u.pos.y); ctx.lineTo(target.pos.x, target.pos.y); ctx.stroke();
            }
            ctx.beginPath(); ctx.arc(target.pos.x, target.pos.y, target.radius + 0.35, 0, Math.PI * 2); ctx.stroke();
          }
        }
        ctx.restore();
      }
      ctx.restore(); // fin transformación del suelo

      // ── Unidades y obstáculos (billboards ordenados por profundidad) ──────
      const alive = world.units.filter((u) => u.alive);
      if (viewNow.mode === 'top') {
        for (const o of world.map.obstacles) {
          const bp = proj.project(o.x, o.y);
          drawObstacle(ctx, bp.x, bp.y, o.r * proj.scale, o.kind, theme, d);
        }
        alive.sort((a, b) => proj.depth(a.pos.x, a.pos.y) - proj.depth(b.pos.x, b.pos.y));
        for (const u of alive) drawUnit(ctx, world, u, st, proj, d);
      } else {
        type Drawable =
          | { depth: number; kind: 'obstacle'; o: MapObstacle }
          | { depth: number; kind: 'unit'; u: UnitState };
        const list: Drawable[] = [
          ...world.map.obstacles.map((o): Drawable => ({ depth: proj.depth(o.x, o.y), kind: 'obstacle', o })),
          ...alive.map((u): Drawable => ({ depth: proj.depth(u.pos.x, u.pos.y), kind: 'unit', u })),
        ].sort((a, b) => a.depth - b.depth);
        for (const item of list) {
          if (item.kind === 'obstacle') drawObstacleIso(ctx, item.o, proj, d, theme);
          else drawUnit(ctx, world, item.u, st, proj, d);
        }
      }

      // Marcadores de unidades caídas (aro dorado de resurrección si son revivibles).
      for (const u of world.units) {
        if (u.alive) continue;
        drawDeadMarker(ctx, u, world, localTeam, proj, d, theme);
      }

      // Enlaces de almas activos (SOUL_LINK).
      if (world.links.length) {
        for (const link of world.links) {
          if (world.time > link.expiresAt) continue;
          const a = world.get(link.aId);
          const b = world.get(link.bId);
          if (!a || !b || !a.alive || !b.alive) continue;
          const aa = unitAnchor(a, proj, d).center;
          const bb = unitAnchor(b, proj, d).center;
          ctx.save();
          const pulse = 0.65 + 0.35 * Math.sin(world.time * 8 + link.id);
          ctx.strokeStyle = `rgba(143, 208, 255, ${0.45 + pulse * 0.35})`;
          ctx.lineWidth = 2.2 * d;
          ctx.setLineDash([7 * d, 5 * d]);
          ctx.lineDashOffset = -world.time * 30;
          ctx.shadowColor = 'rgba(130, 200, 255, 0.85)';
          ctx.shadowBlur = 10 * d;
          ctx.beginPath(); ctx.moveTo(aa.x, aa.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#bfe4ff';
          ctx.beginPath(); ctx.arc((aa.x + bb.x) / 2, (aa.y + bb.y) / 2, 3.2 * d, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }

      // Proyectiles (con ligero arco vertical en isométrico).
      for (const p of world.projectiles) {
        const t = Math.max(0, Math.min(1, p.t));
        const x = p.from.x + (p.to.x - p.from.x) * t;
        const y = p.from.y + (p.to.y - p.from.y) * t;
        const dx = p.to.x - p.from.x;
        const dy = p.to.y - p.from.y;
        const l = Math.hypot(dx, dy) || 1;
        const tail = 0.7;
        const z = 0.85 + 0.35 * Math.sin(Math.PI * t);
        const head = proj.project(x, y, z);
        const back = proj.project(x - dx / l * tail, y - dy / l * tail, z);
        ctx.save();
        ctx.strokeStyle = p.color ?? '#ffe7a3';
        ctx.lineWidth = 3 * d;
        ctx.lineCap = 'round';
        ctx.shadowColor = p.color ?? '#ffe7a3';
        ctx.shadowBlur = 8 * d;
        ctx.beginPath(); ctx.moveTo(back.x, back.y); ctx.lineTo(head.x, head.y); ctx.stroke();
        ctx.restore();
      }

      // Explosiones, curas y escudos.
      ctx.save();
      proj.applyGround(ctx);
      for (const e of world.effects) {
        if (e.kind !== 'burst' && e.kind !== 'heal' && e.kind !== 'shield') continue;
        const t = 1 - e.ttl / e.maxTtl;
        const r = (e.radius ?? 1) * (0.4 + t * 0.9);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t) * 0.8;
        ctx.strokeStyle = e.color ?? (e.kind === 'heal' ? '#7be3a1' : '#f4d06f');
        ctx.lineWidth = gw(3 * d * (1 - t));
        ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Texto flotante de combate (daño / curación).
      for (const e of world.effects) {
        if (e.kind !== 'text' || !e.label) continue;
        const t = Math.max(0, Math.min(1, 1 - e.ttl / e.maxTtl));
        const alpha = Math.min(1, Math.max(0, e.ttl / e.maxTtl) * 1.6);
        const anchor = proj.project(e.pos.x, e.pos.y, 0);
        const fy = anchor.y - t * 1.15 * proj.scale;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${Math.max(11 * d, 0.42 * proj.scale)}px "Inter Variable", Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(6, 9, 12, 0.82)';
        ctx.lineWidth = Math.max(2.5 * d, 0.1 * proj.scale);
        ctx.strokeText(e.label, anchor.x, fy);
        ctx.fillStyle = e.color ?? '#ffe0b0';
        ctx.fillText(e.label, anchor.x, fy);
        ctx.restore();
      }

      // Vista previa de apuntado.
      const aimNow = st.aim;
      if (aimNow) {
        let aimTarget: UnitState | null = null;
        if (aimNow.type === 'ability' && aimNow.targetKind !== 'ground') {
          aimTarget = resolveAimTarget(st.mouse, mouseWorldRef.current, aimNow.targetKind);
        }
        drawAimPreview(ctx, world, localTeam, st, aimNow, mouseWorldRef.current, st.mouse, proj, d, aimTarget);
      }

      // Aro de resaltado bajo el cursor.
      if (st.hoverId) {
        const u = world.get(st.hoverId);
        if (u && u.alive) {
          const a = unitAnchor(u, proj, d);
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.lineWidth = 1.5 * d;
          ctx.beginPath(); ctx.arc(a.center.x, a.center.y, a.R + 4 * d, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore(); // fin del recorte de la losa

      // Borde exterior de la losa.
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 2 * d;
      polygonPath(ctx, slabCorners);
      ctx.stroke();
      ctx.restore();

      // Caja de selección (coordenadas de pantalla).
      if (st.drag) {
        const dg = st.drag;
        ctx.save();
        ctx.fillStyle = 'rgba(96,165,250,0.15)';
        ctx.strokeStyle = 'rgba(147,197,253,0.9)';
        ctx.lineWidth = 1.5 * d;
        const x = Math.min(dg.sx0, dg.sx1), y = Math.min(dg.sy0, dg.sy1);
        const w = Math.abs(dg.sx1 - dg.sx0), h = Math.abs(dg.sy1 - dg.sy0);
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [world, localTeam]);

  const onPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const st = stateRef.current;
    // Girar cámara: botón central o Alt+arrastrar en vista isométrica.
    if (ev.button === 1 || (ev.button === 0 && ev.altKey && view.mode === 'iso')) {
      ev.preventDefault();
      st.rotate = { startX: ev.clientX, startYaw: view.isoYaw, pointerId: ev.pointerId };
      ev.currentTarget.setPointerCapture(ev.pointerId);
      return;
    }
    if (ev.button !== 0) return;
    const posDev = pointerDevicePos(ev);
    const wp = currentProjection().toWorld(posDev.x, posDev.y);
    const dpr = dprNow();
    const hit = findUnitAtScreen(posDev.x, posDev.y, (u) => u.alive);
    if (st.aim) {
      const a = st.aim;
      const ids = st.selectedIds.filter((id) => world.get(id)?.alive);
      if (!ids.length) return;
      if (a.type === 'attackMove') {
        issueCommand({ type: 'attackMove', unitIds: ids, pos: wp });
        setAim(null);
        return;
      }
      if (a.targetKind === 'ground') {
        issueCommand({ type: 'cast', unitIds: ids, abilityKey: a.abilityKey, pos: wp });
        setAim(null);
        return;
      }
      const target = resolveAimTarget(posDev, wp, a.targetKind);
      if (target) {
        issueCommand({ type: 'cast', unitIds: ids, abilityKey: a.abilityKey, targetUnitId: target.id });
        setAim(null);
      }
      return;
    } else if (hit) {
      if (hit.team === localTeam) {
        if (ev.shiftKey) {
          const next = st.selectedIds.includes(hit.id) ? st.selectedIds.filter((id) => id !== hit.id) : [...st.selectedIds, hit.id];
          onSelect(next.length ? next : []);
          onActiveUnit(next[0] ?? hit.id);
        } else {
          onSelect([hit.id]);
          onActiveUnit(hit.id);
        }
      } else if (!ev.shiftKey) {
        onSelect([]);
      }
      return;
    } else {
      st.drag = { x0: wp.x, y0: wp.y, x1: wp.x, y1: wp.y, sx0: posDev.x, sy0: posDev.y, sx1: posDev.x, sy1: posDev.y };
      st.hoverId = null;
      ev.currentTarget.setPointerCapture(ev.pointerId);
    }
  };

  const onPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const st = stateRef.current;
    if (st.rotate) {
      const delta = ev.clientX - st.rotate.startX;
      const startYaw = st.rotate.startYaw;
      setView((v) => (v.mode === 'iso' ? { ...v, isoYaw: normalizeYaw(startYaw + delta * 0.45) } : v));
      return;
    }
    const posDev = pointerDevicePos(ev);
    const wp = currentProjection().toWorld(posDev.x, posDev.y);
    st.mouse = posDev;
    mouseWorldRef.current = wp;
    if (st.drag) {
      st.drag.x1 = wp.x; st.drag.y1 = wp.y; st.drag.sx1 = posDev.x; st.drag.sy1 = posDev.y;
    } else {
      const hit = findUnitAtScreen(posDev.x, posDev.y, (u) => u.alive);
      const nextId = hit?.id ?? null;
      if (st.hoverId !== nextId) {
        st.hoverId = nextId;
        onHoverUnit?.(nextId);
      }
    }
  };

  const onPointerUp = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const st = stateRef.current;
    if (st.rotate && st.rotate.pointerId === ev.pointerId) {
      st.rotate = null;
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) ev.currentTarget.releasePointerCapture(ev.pointerId);
      return;
    }
    const dg = st.drag;
    if (!dg) return;
    stateRef.current.drag = null;
    const posDev = pointerDevicePos(ev);
    const dpr = dprNow();
    const movePx = Math.hypot(posDev.x - dg.sx0, posDev.y - dg.sy0);
    if (movePx < 7 * dpr) {
      if (!ev.shiftKey) onSelect([]);
      return;
    }
    const x0 = Math.min(dg.sx0, dg.sx1), x1 = Math.max(dg.sx0, dg.sx1);
    const y0 = Math.min(dg.sy0, dg.sy1), y1 = Math.max(dg.sy0, dg.sy1);
    const proj = currentProjection();
    const picked = world.units.filter((u) => {
      if (!u.alive || u.team !== localTeam) return false;
      const a = unitAnchor(u, proj, dpr);
      return a.center.x >= x0 && a.center.x <= x1 && a.center.y >= y0 && a.center.y <= y1;
    }).map((u) => u.id);
    if (picked.length) {
      const merged = ev.shiftKey ? [...new Set([...st.selectedIds, ...picked])] : picked;
      onSelect(merged);
      onActiveUnit(merged[0]);
    }
  };

  const onPointerCancel = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const st = stateRef.current;
    if (st.rotate && st.rotate.pointerId === ev.pointerId) st.rotate = null;
    if (st.drag) st.drag = null;
  };

  const onContextMenu = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    ev.preventDefault();
    const st = stateRef.current;
    if (st.aim) {
      setAim(null);
      return;
    }
    const ids = st.selectedIds.filter((id) => world.get(id)?.alive);
    if (!ids.length) return;
    const posDev = pointerDevicePos(ev);
    const wp = currentProjection().toWorld(posDev.x, posDev.y);
    const hit = findUnitAtScreen(posDev.x, posDev.y, (u) => u.alive);
    if (hit && hit.team !== localTeam) issueCommand({ type: 'attack', unitIds: ids, targetUnitId: hit.id });
    else issueCommand({ type: 'move', unitIds: ids, pos: wp });
  };

  return (
    <div ref={wrapRef} className="battle-canvas-wrap">
      <canvas
        ref={canvasRef}
        className={'battle-canvas' + (aim ? ' aiming' : '') + (view.mode === 'iso' ? ' iso' : '')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onContextMenu={onContextMenu}
        onPointerLeave={() => { if (stateRef.current.hoverId) { stateRef.current.hoverId = null; onHoverUnit?.(null); } }}
      />
    </div>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Zona de salida dibujada en coordenadas de mundo (metros) bajo la transformación del suelo. */
function drawZoneM(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, _color: string, d: number, proj: Projection, side: 'blue' | 'red') {
  ctx.save();
  const rgb = side === 'blue' ? '78,168,255' : '255,91,91';
  const gw = (px: number) => px / proj.scale;
  const fillGrad = ctx.createLinearGradient(x0, 0, x1, 0);
  fillGrad.addColorStop(0, 'rgba(' + rgb + ',0.09)');
  fillGrad.addColorStop(1, 'rgba(' + rgb + ',0)');
  ctx.fillStyle = fillGrad;
  ctx.fillRect(Math.min(x0, x1), y0, Math.abs(x1 - x0), y1 - y0);
  ctx.strokeStyle = 'rgba(' + rgb + ',0.20)';
  ctx.lineWidth = gw(1.5 * d);
  ctx.setLineDash([gw(7 * d), gw(7 * d)]);
  ctx.beginPath(); ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.restore();
}

function drawObstacle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: string, theme: { obstacle: string; obstacleTop: string }, d: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.36)';
  ctx.beginPath(); ctx.ellipse(x + r * 0.2, y + r * 0.42, r * 1.12, r * 0.64, 0, 0, Math.PI * 2); ctx.fill();

  if (kind === 'pillar') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(ctx, x - r * 1.02, y - r * 0.42, r * 2.04, r * 1.42, r * 0.3); ctx.fill();
    const base = ctx.createLinearGradient(x - r, y, x + r, y + r);
    base.addColorStop(0, theme.obstacleTop);
    base.addColorStop(1, theme.obstacle);
    ctx.fillStyle = base;
    roundRect(ctx, x - r * 0.98, y - r * 0.52, r * 1.96, r * 1.36, r * 0.26); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2 * d; ctx.stroke();
    const shaft = ctx.createLinearGradient(x - r * 0.7, 0, x + r * 0.7, 0);
    shaft.addColorStop(0, theme.obstacleTop);
    shaft.addColorStop(0.5, theme.obstacle);
    shaft.addColorStop(1, theme.obstacleTop);
    ctx.fillStyle = shaft;
    roundRect(ctx, x - r * 0.68, y - r * 0.95, r * 1.36, r * 1.05, r * 0.22); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 1.4 * d;
    for (const k of [-0.3, 0, 0.3]) {
      ctx.beginPath(); ctx.moveTo(x + r * k, y - r * 0.82); ctx.lineTo(x + r * k, y - r * 0.12); ctx.stroke();
    }
    const cap = ctx.createLinearGradient(x, y - r * 1.15, x, y - r * 0.72);
    cap.addColorStop(0, '#d5dde6');
    cap.addColorStop(0.18, theme.obstacleTop);
    cap.addColorStop(1, theme.obstacle);
    ctx.fillStyle = cap;
    roundRect(ctx, x - r * 0.95, y - r * 1.12, r * 1.9, r * 0.4, r * 0.15); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.38)'; ctx.lineWidth = 2 * d; ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.2 * d;
    ctx.beginPath(); ctx.moveTo(x - r * 0.15, y - r * 0.9); ctx.lineTo(x + r * 0.05, y - r * 0.55); ctx.lineTo(x - r * 0.05, y - r * 0.3); ctx.stroke();
    ctx.fillStyle = 'rgba(120, 155, 90, 0.28)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.55, y + r * 0.45, r * 0.3, r * 0.13, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + r * 0.35, y - r * 0.98, r * 0.24, r * 0.1, 0.1, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'ruin') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.12);
    const rock = ctx.createLinearGradient(-r, -r, r, r);
    rock.addColorStop(0, theme.obstacleTop);
    rock.addColorStop(0.55, theme.obstacle);
    rock.addColorStop(1, '#2a2d2b');
    ctx.fillStyle = rock;
    ctx.beginPath();
    ctx.moveTo(-r * 0.1, -r * 1.02);
    ctx.lineTo(r * 0.82, -r * 0.35);
    ctx.lineTo(r * 0.92, r * 0.42);
    ctx.lineTo(r * 0.25, r * 0.86);
    ctx.lineTo(-r * 0.72, r * 0.66);
    ctx.lineTo(-r * 0.92, -r * 0.18);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 2 * d; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath(); ctx.moveTo(-r * 0.05, -r * 0.88); ctx.lineTo(r * 0.65, -r * 0.3); ctx.lineTo(r * 0.1, -r * 0.12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.2 * d;
    ctx.beginPath(); ctx.moveTo(r * 0.05, -r * 0.55); ctx.lineTo(-r * 0.12, -r * 0.1); ctx.lineTo(r * 0.25, r * 0.3); ctx.stroke();
    ctx.fillStyle = 'rgba(120, 155, 90, 0.3)';
    ctx.beginPath(); ctx.ellipse(-r * 0.35, r * 0.35, r * 0.28, r * 0.12, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else {
    const rock = ctx.createRadialGradient(x - r * 0.25, y - r * 0.35, r * 0.1, x, y, r * 1.05);
    rock.addColorStop(0, theme.obstacleTop);
    rock.addColorStop(0.65, theme.obstacle);
    rock.addColorStop(1, '#1f2322');
    ctx.fillStyle = rock;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.95, y + r * 0.15);
    ctx.quadraticCurveTo(x - r * 1.02, y - r * 0.42, x - r * 0.45, y - r * 0.72);
    ctx.quadraticCurveTo(x - r * 0.1, y - r * 0.98, x + r * 0.38, y - r * 0.72);
    ctx.quadraticCurveTo(x + r * 0.98, y - r * 0.4, x + r * 0.92, y + r * 0.16);
    ctx.quadraticCurveTo(x + r * 0.78, y + r * 0.68, x + r * 0.18, y + r * 0.7);
    ctx.quadraticCurveTo(x - r * 0.55, y + r * 0.76, x - r * 0.95, y + r * 0.15);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 2 * d; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.38, r * 0.38, r * 0.2, -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 1.2 * d;
    ctx.beginPath(); ctx.moveTo(x - r * 0.15, y - r * 0.65); ctx.lineTo(x + r * 0.05, y - r * 0.2); ctx.lineTo(x + r * 0.38, y + r * 0.12); ctx.stroke();
    ctx.fillStyle = 'rgba(120, 155, 90, 0.28)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.5, y + r * 0.22, r * 0.28, r * 0.1, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + r * 0.3, y - r * 0.58, r * 0.2, r * 0.08, -0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** Obstáculo con volumen vertical para la vista isométrica (billboard anclado en su base). */
function drawObstacleIso(ctx: CanvasRenderingContext2D, o: MapObstacle, proj: Projection, d: number, theme: Theme) {
  const base = proj.project(o.x, o.y, 0);
  const rx = Math.max(3 * d, o.r * proj.scale);
  const ry = Math.max(1.5 * d, rx * Math.max(0.22, proj.sinElev) * 0.9);
  ctx.save();
  if (o.kind === 'pillar') {
    const h = proj.lift(3.1);
    const capRatio = 0.86;
    const shaft = ctx.createLinearGradient(base.x - rx, 0, base.x + rx, 0);
    shaft.addColorStop(0, theme.obstacleTop);
    shaft.addColorStop(0.45, theme.obstacle);
    shaft.addColorStop(1, '#15191a');
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(base.x - rx * 0.95, base.y - ry * 0.15);
    ctx.lineTo(base.x + rx * 0.95, base.y - ry * 0.15);
    ctx.lineTo(base.x + rx * capRatio, base.y - h);
    ctx.lineTo(base.x - rx * capRatio, base.y - h);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.6 * d; ctx.stroke();
    // Base
    ctx.fillStyle = theme.obstacle;
    ctx.beginPath(); ctx.ellipse(base.x, base.y, rx * 1.02, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.4 * d; ctx.stroke();
    // Fuste con acanaladuras
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 1.2 * d;
    for (const k of [-0.4, 0, 0.4]) {
      ctx.beginPath();
      ctx.moveTo(base.x + rx * k * 0.85, base.y - ry * 0.3);
      ctx.lineTo(base.x + rx * k * capRatio, base.y - h + ry * 0.25);
      ctx.stroke();
    }
    // Capitel
    const capW = rx * capRatio;
    ctx.fillStyle = theme.obstacleTop;
    ctx.beginPath(); ctx.ellipse(base.x, base.y - h, capW, ry * 0.9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.38)'; ctx.lineWidth = 1.6 * d; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.ellipse(base.x - capW * 0.2, base.y - h - ry * 0.15, capW * 0.55, ry * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    // Musgo
    ctx.fillStyle = 'rgba(120,155,90,0.32)';
    ctx.beginPath(); ctx.ellipse(base.x - rx * 0.45, base.y - ry * 0.1, rx * 0.32, ry * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  } else if (o.kind === 'ruin') {
    const h = proj.lift(0.95);
    const rock = ctx.createLinearGradient(base.x - rx, base.y - h, base.x + rx, base.y);
    rock.addColorStop(0, theme.obstacleTop);
    rock.addColorStop(0.55, theme.obstacle);
    rock.addColorStop(1, '#232625');
    ctx.fillStyle = rock;
    ctx.beginPath();
    ctx.moveTo(base.x - rx * 0.95, base.y);
    ctx.lineTo(base.x - rx * 0.8, base.y - h * 0.62);
    ctx.lineTo(base.x - rx * 0.18, base.y - h);
    ctx.lineTo(base.x + rx * 0.72, base.y - h * 0.72);
    ctx.lineTo(base.x + rx * 0.95, base.y - h * 0.08);
    ctx.lineTo(base.x + rx * 0.35, base.y + ry * 0.5);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1.8 * d; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.moveTo(base.x - rx * 0.12, base.y - h * 0.86);
    ctx.lineTo(base.x + rx * 0.56, base.y - h * 0.64);
    ctx.lineTo(base.x + rx * 0.16, base.y - h * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(120,155,90,0.3)';
    ctx.beginPath(); ctx.ellipse(base.x - rx * 0.3, base.y - h * 0.2, rx * 0.3, ry * 0.38, 0.2, 0, Math.PI * 2); ctx.fill();
  } else {
    const h = proj.lift(o.r * 1.15);
    const rock = ctx.createRadialGradient(base.x - rx * 0.25, base.y - h * 0.55, rx * 0.1, base.x, base.y - h * 0.3, rx * 1.15);
    rock.addColorStop(0, theme.obstacleTop);
    rock.addColorStop(0.65, theme.obstacle);
    rock.addColorStop(1, '#1b1f1e');
    ctx.fillStyle = rock;
    ctx.beginPath();
    ctx.moveTo(base.x - rx * 0.96, base.y);
    ctx.quadraticCurveTo(base.x - rx * 1.02, base.y - h * 0.48, base.x - rx * 0.5, base.y - h * 0.8);
    ctx.quadraticCurveTo(base.x - rx * 0.12, base.y - h * 1.05, base.x + rx * 0.42, base.y - h * 0.82);
    ctx.quadraticCurveTo(base.x + rx * 0.98, base.y - h * 0.5, base.x + rx * 0.94, base.y - h * 0.02);
    ctx.quadraticCurveTo(base.x + rx * 0.8, base.y + ry * 0.55, base.x + rx * 0.2, base.y + ry * 0.58);
    ctx.quadraticCurveTo(base.x - rx * 0.55, base.y + ry * 0.62, base.x - rx * 0.96, base.y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1.8 * d; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.ellipse(base.x - rx * 0.28, base.y - h * 0.58, rx * 0.38, h * 0.17, -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 1.2 * d;
    ctx.beginPath(); ctx.moveTo(base.x - rx * 0.1, base.y - h * 0.88); ctx.lineTo(base.x + rx * 0.08, base.y - h * 0.4); ctx.lineTo(base.x + rx * 0.4, base.y - h * 0.12); ctx.stroke();
    ctx.fillStyle = 'rgba(120,155,90,0.3)';
    ctx.beginPath(); ctx.ellipse(base.x - rx * 0.5, base.y - h * 0.15, rx * 0.28, ry * 0.35, 0.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawTelegraph(ctx: CanvasRenderingContext2D, t: TelegraphZone, world: World, proj: Projection, d: number) {
  const total = Math.max(0.01, t.impactAt - t.startAt);
  const remaining = Math.max(0, t.impactAt - world.time);
  const progress = Math.min(1, Math.max(0, 1 - remaining / total));
  const pulse = 0.5 + 0.5 * Math.sin(world.time * 9 + t.id);
  const baseColor = t.sourceTeam === 0 ? '120,190,255' : '255,105,80';
  const fillA = 0.08 + 0.14 * progress + 0.05 * pulse;
  const strokeStyle = `rgba(${baseColor},${0.72 + 0.25 * pulse})`;
  const gw = (px: number) => px / proj.scale;
  let labWorld: Point | null = null;
  let labOffset = 0;
  ctx.save();
  proj.applyGround(ctx);
  if (t.kind === 'circle' && t.center) {
    const R = Math.max(gw(6 * d), t.radius ?? 3);
    labWorld = { x: t.center.x, y: t.center.y };
    labOffset = R * proj.groundRatio + gw(11 * d);
    ctx.fillStyle = `rgba(${baseColor},${0.07 + 0.05 * pulse})`;
    ctx.beginPath(); ctx.arc(t.center.x, t.center.y, R, 0, Math.PI * 2); ctx.fill();
    if (progress > 0.01) {
      ctx.fillStyle = `rgba(${baseColor},${fillA})`;
      ctx.beginPath(); ctx.arc(t.center.x, t.center.y, Math.max(gw(1), R * progress), 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = gw(2.2 * d);
    ctx.setLineDash([gw(7 * d), gw(5 * d)]);
    ctx.lineDashOffset = -world.time * gw(26 * d);
    ctx.beginPath(); ctx.arc(t.center.x, t.center.y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(255,236,205,${0.5 + 0.4 * pulse})`;
    ctx.lineWidth = gw(1.4 * d);
    ctx.beginPath(); ctx.arc(t.center.x, t.center.y, Math.max(gw(1.5 * d), R * (1 - progress)), 0, Math.PI * 2); ctx.stroke();
  } else if ((t.kind === 'cone' || t.kind === 'line') && t.origin) {
    const angle = t.angle ?? 0;
    const dirX = Math.cos(angle), dirY = Math.sin(angle);
    const length = t.length ?? 5;
    const colorFull = `rgba(${baseColor},${0.09 + 0.06 * pulse})`;
    const colorProgress = `rgba(${baseColor},${fillA})`;
    if (t.kind === 'cone') {
      const R = Math.max(gw(6 * d), length);
      const half = (t.width ?? 0.5) / 2;
      ctx.fillStyle = colorFull;
      ctx.beginPath(); ctx.moveTo(t.origin.x, t.origin.y); ctx.arc(t.origin.x, t.origin.y, R, angle - half, angle + half); ctx.closePath(); ctx.fill();
      if (progress > 0.01) {
        ctx.fillStyle = colorProgress;
        ctx.beginPath(); ctx.moveTo(t.origin.x, t.origin.y); ctx.arc(t.origin.x, t.origin.y, Math.max(gw(2), R * progress), angle - half, angle + half); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = strokeStyle; ctx.lineWidth = gw(2.1 * d); ctx.setLineDash([gw(7 * d), gw(5 * d)]); ctx.lineDashOffset = -world.time * gw(26 * d);
      ctx.beginPath(); ctx.moveTo(t.origin.x, t.origin.y); ctx.arc(t.origin.x, t.origin.y, R, angle - half, angle + half); ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
      labWorld = { x: t.origin.x + dirX * length * 0.58, y: t.origin.y + dirY * length * 0.58 };
    } else {
      const len = Math.max(0.1, length);
      const wdt = Math.max(gw(5 * d), t.width ?? 1);
      ctx.save();
      ctx.translate(t.origin.x, t.origin.y);
      ctx.rotate(angle);
      ctx.fillStyle = colorFull;
      ctx.fillRect(0, -wdt / 2, len, wdt);
      if (progress > 0.01) {
        ctx.fillStyle = colorProgress;
        ctx.fillRect(0, -wdt / 2, Math.max(gw(1), len * progress), wdt);
      }
      ctx.strokeStyle = strokeStyle; ctx.lineWidth = gw(2.1 * d); ctx.setLineDash([gw(7 * d), gw(5 * d)]); ctx.lineDashOffset = -world.time * gw(26 * d);
      ctx.strokeRect(0, -wdt / 2, len, wdt);
      ctx.setLineDash([]);
      ctx.restore();
      labWorld = { x: t.origin.x + dirX * length * 0.5, y: t.origin.y + dirY * length * 0.5 };
    }
  }
  ctx.restore();
  if (!labWorld) return;
  const lp = proj.project(labWorld.x, labWorld.y, 0);
  let labelX = lp.x;
  let labelY = lp.y - labOffset;
  const text = (t.spellName?.es || 'Aviso').slice(0, 26);
  ctx.save();
  ctx.font = `700 ${Math.max(9.5 * d, 0.26 * proj.scale)}px "Inter Variable", Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width + 12 * d;
  labelX = Math.max(tw / 2 + 4 * d, Math.min(ctx.canvas.width - tw / 2 - 4 * d, labelX));
  labelY = Math.max(12 * d, Math.min(ctx.canvas.height - 12 * d, labelY));
  ctx.fillStyle = 'rgba(8, 11, 15, 0.78)';
  roundRect(ctx, labelX - tw / 2, labelY - 8 * d, tw, 16 * d, 5 * d);
  ctx.fill();
  ctx.strokeStyle = `rgba(${baseColor},0.55)`;
  ctx.lineWidth = 1 * d;
  ctx.stroke();
  ctx.fillStyle = '#ffeee0';
  ctx.fillText(text, labelX, labelY + 0.5 * d);
  ctx.restore();
}

function drawDeadMarker(ctx: CanvasRenderingContext2D, u: UnitState, world: World, localTeam: TeamId, proj: Projection, d: number, theme: Theme) {
  const base = proj.project(u.pos.x, u.pos.y, 0);
  const revivable = u.team === localTeam && u.deathAt !== undefined && world.time - u.deathAt <= 10
    && !(u.reviveBlockedUntil !== undefined && u.reviveBlockedUntil > world.time);
  ctx.save();
  ctx.globalAlpha = revivable ? 0.85 : 0.35;
  if (revivable) {
    const pulse = 1 + 0.08 * Math.sin(world.time * 5);
    ctx.strokeStyle = 'rgba(255, 220, 140, 0.75)';
    ctx.lineWidth = 2 * d;
    ctx.setLineDash([4 * d, 3 * d]);
    const rx = proj.px(0.7) * pulse;
    const ry = rx * Math.max(0.4, proj.groundRatio);
    ctx.beginPath(); ctx.ellipse(base.x, base.y, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = u.team === 0 ? theme.teamA : theme.teamB;
  ctx.lineWidth = 2 * d;
  const X = Math.max(5 * d, 8 * d * (proj.scale / 30));
  ctx.beginPath();
  ctx.moveTo(base.x - X, base.y - X); ctx.lineTo(base.x + X, base.y + X);
  ctx.moveTo(base.x + X, base.y - X); ctx.lineTo(base.x - X, base.y + X);
  ctx.stroke();
  if (revivable) {
    ctx.fillStyle = '#ffe08a';
    ctx.font = `700 ${Math.max(10 * d, 0.3 * proj.scale)}px "Inter Variable", Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✚', base.x, base.y);
  }
  ctx.restore();
}

function drawUnit(ctx: CanvasRenderingContext2D, world: World, u: UnitState, s: UnitDrawState, proj: Projection, d: number) {
  const anchor = unitAnchor(u, proj, d);
  const X = anchor.center.x;
  const cy = anchor.center.y;
  const base = anchor.base;
  const R = anchor.R;
  const selected = s.selectedIds.includes(u.id);
  const active = s.activeUnitId === u.id;
  const hovered = s.hoverId === u.id;
  const color = u.team === 0 ? world.map.theme.teamA : world.map.theme.teamB;
  const maxHp = world.effectiveMaxHealth(u);
  const hpFrac = Math.max(0, Math.min(1, u.hp / maxHp));
  const shield = u.statuses.filter((st) => st.kind === 'shield' && st.shield).reduce((a, st) => a + (st.shield?.remaining ?? 0), 0);
  const ccs = u.statuses.filter((st) => st.kind === 'cc');
  const isStunned = ccs.some((c) => c.ccType === 'stun');
  const isIso = proj.cosElev > 0.05;
  const groundRatio = Math.max(0.4, proj.groundRatio);

  ctx.save();
  // Sombra sobre el terreno.
  if (!isIso) {
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(base.x + R * 0.16, base.y + R * 0.5, R * 0.98, R * 0.42, 0, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(base.x, base.y, R * 0.95, R * 0.95 * groundRatio, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Aro de selección en el suelo.
  if (selected) {
    ctx.save();
    ctx.strokeStyle = active ? 'rgba(255, 243, 196, 0.98)' : 'rgba(155, 208, 255, 0.9)';
    ctx.lineWidth = (active ? 3 : 2.2) * d;
    if (active) { ctx.shadowColor = 'rgba(255, 224, 150, 0.75)'; ctx.shadowBlur = 9 * d; }
    const ringY = isIso ? base.y : base.y + R * 0.3;
    ctx.beginPath();
    ctx.ellipse(X, ringY, R * 1.32, R * 1.32 * (isIso ? groundRatio : 0.52), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Cuerpo vertical (solo en vista isométrica): conecta la ficha con su sombra.
  if (isIso) {
    const bodyTop = cy + R * 0.86;
    if (bodyTop < base.y + R * 0.2) {
      const bodyGrad = ctx.createLinearGradient(X, base.y, X, bodyTop);
      bodyGrad.addColorStop(0, u.team === 0 ? '#122638' : '#351414');
      bodyGrad.addColorStop(1, u.team === 0 ? '#2d608f' : '#8f3939');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(base.x - R * 0.66, base.y + R * 0.06);
      ctx.quadraticCurveTo(base.x - R * 0.82, (base.y + bodyTop) / 2, base.x - R * 0.66, bodyTop);
      ctx.lineTo(base.x + R * 0.66, bodyTop);
      ctx.quadraticCurveTo(base.x + R * 0.82, (base.y + bodyTop) / 2, base.x + R * 0.66, base.y + R * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.38)';
      ctx.lineWidth = 1.3 * d;
      ctx.stroke();
      ctx.fillStyle = u.isBoss ? '#f2c14e' : armorClassColor(u.stats.armorClass);
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.ellipse(X, bodyTop + R * 0.28, R * 0.42, R * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Halo de escudo.
  if (shield > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(143, 208, 255, 0.45)';
    ctx.lineWidth = Math.max(2 * d, R * 0.11);
    ctx.shadowColor = 'rgba(120, 196, 255, 0.8)';
    ctx.shadowBlur = 10 * d;
    ctx.beginPath(); ctx.arc(X, cy, R + 4.5 * d, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // Ficha circular.
  ctx.fillStyle = '#0b1016';
  ctx.beginPath(); ctx.arc(X, cy, R, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(X, cy, R - 2 * d, 0, Math.PI * 2); ctx.clip();
  const bg = ctx.createLinearGradient(X, cy - R, X, cy + R);
  bg.addColorStop(0, u.team === 0 ? 'rgba(58, 124, 191, 0.55)' : 'rgba(180, 67, 67, 0.55)');
  bg.addColorStop(1, 'rgba(10, 14, 19, 0.95)');
  ctx.fillStyle = bg;
  ctx.fillRect(X - R, cy - R, R * 2, R * 2);
  const bossDef = u.isBoss && u.bossId ? dataset.bosses[u.bossId] : undefined;
  const art = bossDef ? bossArt(bossDef.icon) : weaponArt(u.build.weapon);
  if (art) {
    if (bossDef) {
      const size = R * 2.05;
      ctx.drawImage(art, X - size / 2, cy - size / 2 - R * 0.02, size, size);
    } else {
      const size = R * 1.86;
      ctx.drawImage(art, X - size / 2, cy - size / 2 - R * 0.04, size, size);
    }
  } else {
    const branch = items.weapons[u.build.weapon]?.branch ?? '';
    const glyph = u.isBoss ? '♛' : (BRANCH_GLYPH[branch] ?? '✦');
    ctx.fillStyle = u.isBoss ? '#ffd77a' : '#f4efe0';
    ctx.font = `${Math.round(R * (u.isBoss ? 1.15 : 1.0))}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, X, cy + R * 0.03);
  }
  const shade = ctx.createLinearGradient(X, cy + R * 0.1, X, cy + R);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, u.team === 0 ? 'rgba(14, 38, 66, 0.55)' : 'rgba(66, 16, 16, 0.55)');
  ctx.fillStyle = shade;
  ctx.fillRect(X - R, cy, R * 2, R);
  ctx.restore();

  // Anillo del equipo.
  ctx.strokeStyle = u.isBoss ? '#f2c14e' : color;
  ctx.lineWidth = (u.isBoss ? 3.8 : 2.8) * d;
  ctx.beginPath(); ctx.arc(X, cy, R, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.2 * d;
  ctx.beginPath(); ctx.arc(X, cy, R - 2.6 * d, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();

  // Indicador de clase de armadura (o corona para jefes).
  ctx.fillStyle = '#0b1016';
  ctx.beginPath(); ctx.arc(X + R * 0.72, cy + R * 0.72, 3.8 * d, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = u.isBoss ? '#ffd77a' : armorClassColor(u.stats.armorClass);
  ctx.beginPath(); ctx.arc(X + R * 0.72, cy + R * 0.72, 2.5 * d, 0, Math.PI * 2); ctx.fill();

  // Barra de salud.
  const bw = Math.max(30 * d, proj.px(u.isBoss ? 1.7 : 0.98));
  const bh = Math.max(5 * d, proj.px(0.14));
  const bx = X - bw / 2;
  const by = cy - R - bh - 11 * d;
  ctx.fillStyle = 'rgba(5, 8, 11, 0.85)';
  roundRect(ctx, bx - 2 * d, by - 2 * d, bw + 4 * d, bh + 4 * d, 4 * d); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1 * d;
  roundRect(ctx, bx - 2 * d, by - 2 * d, bw + 4 * d, bh + 4 * d, 4 * d); ctx.stroke();
  ctx.fillStyle = '#18212b';
  roundRect(ctx, bx, by, bw, bh, 2.5 * d); ctx.fill();
  const hpGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  if (u.team === 0) {
    hpGrad.addColorStop(0, hpFrac > 0.25 ? '#3a93f0' : '#d8704a');
    hpGrad.addColorStop(1, hpFrac > 0.25 ? '#82c8ff' : '#ff9d73');
  } else {
    hpGrad.addColorStop(0, hpFrac > 0.25 ? '#ff9a9a' : '#e86a6a');
    hpGrad.addColorStop(1, hpFrac > 0.25 ? '#e04e4e' : '#a83c3c');
  }
  ctx.fillStyle = hpGrad;
  if (hpFrac > 0) { roundRect(ctx, bx, by, Math.max(0.001, bw * hpFrac), bh, 2.5 * d); ctx.fill(); }
  if (shield > 0) {
    const sw = Math.min(bw, bw * Math.min(1, shield / maxHp));
    ctx.fillStyle = 'rgba(160, 218, 255, 0.95)';
    roundRect(ctx, bx, by - 3.2 * d, sw, 1.6 * d, 1 * d); ctx.fill();
  }
  if (selected || hovered) {
    const ef = Math.max(0, Math.min(1, u.energy / u.stats.maxEnergy));
    ctx.fillStyle = 'rgba(8, 12, 17, 0.85)';
    roundRect(ctx, bx, by + bh + 2.5 * d, bw, 2.4 * d, 1.2 * d); ctx.fill();
    ctx.fillStyle = '#5ba7ff';
    roundRect(ctx, bx, by + bh + 2.5 * d, Math.max(0.001, bw * ef), 2.4 * d, 1.2 * d); ctx.fill();
  }

  // Marcas de estado sobre la barra.
  if (ccs.length) {
    ctx.save();
    ctx.fillStyle = isStunned ? '#ffd166' : '#9bc9ff';
    ctx.shadowColor = isStunned ? '#ffd166' : '#9bc9ff';
    ctx.shadowBlur = 6 * d;
    ctx.beginPath(); ctx.arc(X + bw / 2 - 2 * d, by - 8 * d, 3.6 * d, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (isStunned) {
      ctx.fillStyle = '#1e1607';
      ctx.font = `800 ${Math.max(7 * d, 8 * d)}px Inter, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', X + bw / 2 - 2 * d, by - 8.2 * d);
    }
  }

  // Barra de casteo (amarilla) o de canalización (azul, segmentada por pulsos).
  if (u.casting) {
    const ch = u.casting.channel;
    const cwBar = bw * 1.1;
    const totalTicks = ch ? Math.max(1, ch.remainingTicks + ch.tickIndex) : 1;
    const frac = ch
      ? Math.max(0, Math.min(1, 1 - ch.remainingTicks / totalTicks))
      : Math.max(0, Math.min(1, 1 - u.casting.remaining / Math.max(0.01, u.casting.total)));
    const byCast = by - (ch ? 20 : 18) * d;
    ctx.fillStyle = 'rgba(6, 9, 12, 0.86)';
    roundRect(ctx, X - cwBar / 2 - 2 * d, byCast, cwBar + 4 * d, ch ? 9 * d : 7 * d, 3.5 * d); ctx.fill();
    ctx.fillStyle = ch ? '#7fd8ff' : '#ffd166';
    roundRect(ctx, X - cwBar / 2, byCast + 1.5 * d, Math.max(0.001, cwBar * frac), ch ? 6 * d : 4 * d, 2 * d); ctx.fill();
    ctx.strokeStyle = ch ? 'rgba(160,225,255,0.45)' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1 * d;
    roundRect(ctx, X - cwBar / 2 - 2 * d, byCast, cwBar + 4 * d, ch ? 9 * d : 7 * d, 3.5 * d); ctx.stroke();
    if (ch && totalTicks > 1) {
      ctx.strokeStyle = 'rgba(8, 14, 20, 0.8)';
      ctx.lineWidth = 1.2 * d;
      for (let k = 1; k < totalTicks; k++) {
        const tx = X - cwBar / 2 + (cwBar * k) / totalTicks;
        ctx.beginPath(); ctx.moveTo(tx, byCast + 1.5 * d); ctx.lineTo(tx, byCast + 7.5 * d); ctx.stroke();
      }
    }
  }

  // Etiqueta de nombre.
  if (active || hovered || u.isBoss) {
    const rawName = u.isBoss ? u.build.name ?? 'Jefe' : u.form ? u.form.name.es : (u.build.name ?? items.weapons[u.build.weapon]?.names.es ?? u.build.weapon);
    const nm = u.isBoss ? rawName.slice(0, 26) : u.form ? rawName : (rawName.includes('—') ? rawName.split('—')[0].trim() : rawName.slice(0, 22));
    ctx.font = `600 ${Math.max(10 * d, proj.px(0.32))}px "Inter Variable", Inter, system-ui, sans-serif`;
    const tw = ctx.measureText(nm).width + 12 * d;
    const nx = Math.max(6 * d, Math.min(ctx.canvas.width - tw - 6 * d, X - tw / 2));
    const labelBase = isIso ? Math.max(cy + R + 2 * d, base.y + 5 * d) : cy + R + 4 * d;
    const ny = Math.min(ctx.canvas.height - 20 * d, labelBase);
    ctx.fillStyle = 'rgba(8, 12, 17, 0.86)';
    roundRect(ctx, nx, ny, tw, 16 * d, 5 * d); ctx.fill();
    ctx.strokeStyle = active ? 'rgba(255, 225, 161, 0.65)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1 * d;
    roundRect(ctx, nx, ny, tw, 16 * d, 5 * d); ctx.stroke();
    ctx.fillStyle = active ? '#fff3d8' : '#e2e9f1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nm, nx + tw / 2, ny + 8.2 * d);
  }
  ctx.restore();
}

function isValidAimUnit(world: World, localTeam: TeamId, kind: TargetKind, u: UnitState): boolean {
  if (kind === 'corpse') {
    return !u.alive && u.team === localTeam && u.deathAt !== undefined && world.time - u.deathAt <= 10
      && !(u.reviveBlockedUntil !== undefined && u.reviveBlockedUntil > world.time);
  }
  if (!world.isTargetable(u)) return false;
  if (kind === 'any') return true;
  if (kind === 'enemy') return u.team !== localTeam;
  if (kind === 'ally') return u.team === localTeam;
  return false;
}

function validAimTargetGround(world: World, localTeam: TeamId, kind: TargetKind, wp: Vec2): UnitState | null {
  let best: UnitState | null = null;
  let bestD = Infinity;
  for (const u of world.units) {
    if (!isValidAimUnit(world, localTeam, kind, u)) continue;
    const dd = dist(u.pos, wp);
    if (dd <= u.radius + (kind === 'corpse' ? 0.6 : 0.5) && dd < bestD) { bestD = dd; best = u; }
  }
  return best;
}

function drawAimPreview(
  ctx: CanvasRenderingContext2D,
  world: World,
  localTeam: TeamId,
  s: { selectedIds: string[]; activeUnitId: string | null },
  aim: AimState,
  mouseWorld: Vec2,
  mouseScreen: Point,
  proj: Projection,
  d: number,
  resolvedTarget: UnitState | null,
) {
  const primary = world.get(s.activeUnitId) ?? world.get(s.selectedIds.find((id) => world.get(id)?.alive));
  const refUnit = primary && primary.alive && primary.team === localTeam
    ? primary
    : world.get(s.selectedIds.find((id) => world.get(id)?.alive && localTeam === world.get(id)!.team));
  if (!refUnit) return;
  const refAnchor = unitAnchor(refUnit, proj, d);
  const ux = refAnchor.center.x;
  const uy = refAnchor.center.y;
  const gw = (px: number) => px / proj.scale;
  if (aim.type === 'attackMove') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,209,102,0.75)';
    ctx.lineWidth = 2 * d;
    ctx.setLineDash([6 * d, 6 * d]);
    ctx.beginPath(); ctx.arc(mouseScreen.x, mouseScreen.y, Math.max(6 * d, 0.12 * proj.scale), 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ux, uy); ctx.lineTo(mouseScreen.x, mouseScreen.y); ctx.stroke();
    ctx.restore();
    return;
  }
  const ab = refUnit.abilities[aim.abilityKey];
  const spellId = ab ? world.currentSpellId(refUnit, aim.abilityKey) : undefined;
  const sp = spellId ? spells[spellId] : undefined;
  if (!sp) return;
  const info = targetingInfo(sp);
  if (!info) return;
  const range = rangeOf(sp) || 12;

  // Aro de alcance del lanzador proyectado sobre el suelo.
  ctx.save();
  proj.applyGround(ctx);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = gw(1.5 * d);
  ctx.setLineDash([gw(6 * d), gw(7 * d)]);
  ctx.beginPath(); ctx.arc(refUnit.pos.x, refUnit.pos.y, range, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  if (info.isGround) {
    // Habilidad de SUELO: se apunta a un punto del terreno.
    const dx = mouseWorld.x - refUnit.pos.x;
    const dy = mouseWorld.y - refUnit.pos.y;
    const dl = Math.hypot(dx, dy) || 1;
    const cl = Math.min(range, dl);
    const tx = refUnit.pos.x + (dx / dl) * cl;
    const ty = refUnit.pos.y + (dy / dl) * cl;
    const angle = Math.atan2(dy, dx);
    const col = aim.targetKind === 'any' || aim.targetKind === 'ally' ? '126,224,160' : '255,120,110';
    const shape: Shape | null = info.shape;
    ctx.save();
    proj.applyGround(ctx);
    ctx.fillStyle = 'rgba(' + col + ',0.14)';
    ctx.strokeStyle = 'rgba(' + col + ',0.9)';
    ctx.lineWidth = gw(2 * d);
    ctx.setLineDash([]);
    if (shape && shape.kind === 'cone') {
      const outer = Math.max(1, shape.outer ?? info.areaRadius ?? 4);
      const half = ((shape.angle ?? 30) * Math.PI / 180) / 2;
      ctx.beginPath();
      ctx.moveTo(refUnit.pos.x, refUnit.pos.y);
      ctx.arc(refUnit.pos.x, refUnit.pos.y, outer, angle - half, angle + half);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.setLineDash([gw(4 * d), gw(4 * d)]);
      ctx.beginPath();
      ctx.moveTo(refUnit.pos.x, refUnit.pos.y);
      ctx.lineTo(refUnit.pos.x + Math.cos(angle) * outer, refUnit.pos.y + Math.sin(angle) * outer);
      ctx.stroke();
    } else if (shape && shape.kind === 'line') {
      const len = Math.max(1, shape.length ?? range);
      const wdt = Math.max(0.4, shape.width ?? 1);
      ctx.save();
      ctx.translate(refUnit.pos.x, refUnit.pos.y);
      ctx.rotate(angle);
      ctx.fillRect(0, -wdt / 2, len, wdt);
      ctx.strokeRect(0, -wdt / 2, len, wdt);
      ctx.restore();
    } else {
      const radius = Math.max(0.5, shape && shape.kind === 'circle' && (shape.radius ?? 0) > 0 ? shape.radius! : info.areaRadius || 2.5);
      ctx.beginPath(); ctx.arc(tx, ty, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.setLineDash([gw(5 * d), gw(5 * d)]);
      ctx.strokeStyle = 'rgba(' + col + ',0.55)';
      ctx.beginPath(); ctx.moveTo(refUnit.pos.x, refUnit.pos.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(' + col + ',0.9)';
      ctx.beginPath(); ctx.arc(tx, ty, Math.max(gw(2.5 * d), 0.16), 0, Math.PI * 2); ctx.fill();
    }
    // Indicador de modo suelo bajo el cursor.
    ctx.fillStyle = 'rgba(' + col + ',0.95)';
    ctx.beginPath(); ctx.arc(mouseWorld.x, mouseWorld.y, Math.max(gw(2.5 * d), 0.12), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(8, 11, 15, 0.85)';
    ctx.lineWidth = gw(1.2 * d);
    ctx.beginPath(); ctx.arc(mouseWorld.x, mouseWorld.y, Math.max(gw(5.5 * d), 0.22), 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  } else {
    // Habilidad de OBJETIVO (unidad): debe hacerse clic sobre una unidad.
    const target = resolvedTarget;
    const baseCol = aim.targetKind === 'enemy' ? '255,120,110' : aim.targetKind === 'ally' ? '126,224,160' : aim.targetKind === 'corpse' ? '255,224,140' : '170,205,255';
    ctx.save();
    ctx.setLineDash([]);
    if (target) {
      const inRange = dist(refUnit.pos, target.pos) <= range + target.radius + 0.7;
      const col = inRange ? baseCol : '150,160,175';
      const ta = unitAnchor(target, proj, d);
      const tx = ta.center.x;
      const ty = ta.center.y;
      const tr = Math.max(15 * d, proj.px(target.radius + 0.5));
      // Aro de objetivo fijado sobre la ficha.
      ctx.strokeStyle = 'rgba(' + col + ',0.95)';
      ctx.lineWidth = 2.6 * d;
      ctx.beginPath(); ctx.arc(tx, ty, tr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(' + col + ',0.45)';
      ctx.lineWidth = 1.2 * d;
      ctx.beginPath(); ctx.arc(tx, ty, tr + 4 * d, 0, Math.PI * 2); ctx.stroke();
      // Línea de objetivo desde el lanzador.
      ctx.setLineDash([6 * d, 5 * d]);
      ctx.strokeStyle = 'rgba(' + col + ',0.75)';
      ctx.lineWidth = 1.6 * d;
      ctx.beginPath(); ctx.moveTo(ux, uy); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.setLineDash([]);
      // Área de efecto alrededor del objetivo, proyectada en el suelo.
      if (info.areaRadius >= 1.2) {
        ctx.save();
        proj.applyGround(ctx);
        ctx.fillStyle = 'rgba(' + col + ',0.13)';
        ctx.strokeStyle = 'rgba(' + col + ',0.8)';
        ctx.lineWidth = gw(1.8 * d);
        ctx.beginPath(); ctx.arc(target.pos.x, target.pos.y, info.areaRadius, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      // Marcas de esquina de objetivo válido.
      ctx.strokeStyle = 'rgba(' + col + ',0.95)';
      ctx.lineWidth = 2 * d;
      const cr = tr + 8 * d;
      for (const [sxSign, sySign] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) {
        ctx.beginPath();
        ctx.moveTo(tx + sxSign * cr, ty + sySign * (cr - 6 * d));
        ctx.lineTo(tx + sxSign * cr, ty + sySign * cr);
        ctx.lineTo(tx + sxSign * (cr - 6 * d), ty + sySign * cr);
        ctx.stroke();
      }
    } else {
      // Sin objetivo válido bajo el cursor: marca tenue y línea discontinua gris.
      ctx.strokeStyle = 'rgba(160,172,188,0.6)';
      ctx.lineWidth = 1.6 * d;
      ctx.setLineDash([5 * d, 5 * d]);
      ctx.beginPath(); ctx.moveTo(ux, uy); ctx.lineTo(mouseScreen.x, mouseScreen.y); ctx.stroke();
      ctx.setLineDash([]);
      const mr = Math.max(6 * d, proj.px(0.28));
      ctx.beginPath(); ctx.arc(mouseScreen.x, mouseScreen.y, mr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mouseScreen.x - 4 * d, mouseScreen.y); ctx.lineTo(mouseScreen.x + 4 * d, mouseScreen.y);
      ctx.moveTo(mouseScreen.x, mouseScreen.y - 4 * d); ctx.lineTo(mouseScreen.x, mouseScreen.y + 4 * d);
      ctx.stroke();
    }
    ctx.restore();
  }
}
