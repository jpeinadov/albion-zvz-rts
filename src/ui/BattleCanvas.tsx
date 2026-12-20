import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { World } from '../engine/world';
import type { AbilityKey, Command, HeatmapData, TeamId, TelegraphZone, UnitState, Vec2 } from '../engine/types';
import type { HeatmapMode } from './exportImage';
import type { MapObstacle, Theme } from '../engine/maps';
import { rangeOf, targetingInfo, type TargetKind, type Shape } from '../engine/spellmath';
import { dataset, iconUrl, items, spells } from '../data';
import { dist } from '../engine/util';
import { turnMoveRange } from '../engine/turnPlanning';
import {
  buildProjection, clampPan, normalizeYaw, panViewByScreen, zoomViewAt, WHEEL_ZOOM_SPEED,
  type BattleView, type Point, type Projection,
} from './camera';
import { assetUrl } from './assetUrl';
import { drawProjectileFx, drawSoftGlow, drawStar, drawStatusAuras, hash01, mixColor, rgba } from './fx';

export type AimState =
  | { type: 'ability'; abilityKey: AbilityKey; targetKind: TargetKind; queue?: boolean }
  | { type: 'attackMove'; queue?: boolean };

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
  /** Capa de análisis superpuesta en el campo (mapa de calor / recorridos). */
  heatmapMode?: HeatmapMode;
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
  heatmapMode: HeatmapMode;
  hoverId: string | null;
  drag: null | { x0: number; y0: number; x1: number; y1: number; sx0: number; sy0: number; sx1: number; sy1: number };
  rotate: null | { startX: number; startYaw: number; pointerId: number };
  panDrag: null | {
    pointerId: number;
    button: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    worldStart: Vec2;
    projection: Projection;
    moved: boolean;
  };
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

function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return h;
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

export function BattleCanvas({ world, localTeam, selectedIds, onSelect, onActiveUnit, activeUnitId, aim, setAim, issueCommand, plannedCommands = [], showMoveRanges = false, onHoverUnit, view, setView, heatmapMode = 'off' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const heatCacheRef = useRef<{ world: World; version: number; data: HeatmapData } | null>(null);
  const stateRef = useRef<CanvasState>({
    selectedIds,
    aim,
    activeUnitId,
    plannedCommands: plannedCommands as Command[],
    showMoveRanges,
    heatmapMode,
    hoverId: null,
    drag: null,
    rotate: null,
    panDrag: null,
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
  s.heatmapMode = heatmapMode;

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

  // Rueda del ratón: zoom libre (0,45×–3,5×) manteniendo el punto bajo el cursor.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const dpr = dprNow();
      const sx = (ev.clientX - rect.left) * dpr;
      const sy = (ev.clientY - rect.top) * dpr;
      const current = viewRef.current;
      const factor = Math.exp(-ev.deltaY * WHEEL_ZOOM_SPEED);
      const nextZoom = current.zoom * factor;
      setView(zoomViewAt(current, world.map.width, world.map.height, nextZoom, sx, sy, canvas.width, canvas.height, dpr));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [setView, world]);

  // Flechas del teclado: desplazar la cámara por el mapa (10 % del viewport por pulsación).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const tgt = ev.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) return;
      if (document.querySelector('.modal-backdrop')) return;
      let dx = 0;
      let dy = 0;
      if (ev.key === 'ArrowLeft') dx = -1;
      else if (ev.key === 'ArrowRight') dx = 1;
      else if (ev.key === 'ArrowUp') dy = -1;
      else if (ev.key === 'ArrowDown') dy = 1;
      else return;
      ev.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = dprNow();
      setView((v) => panViewByScreen(
        v, world.map.width, world.map.height,
        dx * canvas.width * 0.1, dy * canvas.height * 0.1,
        canvas.width, canvas.height, dpr,
      ));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setView, world]);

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

    // Seguimiento visual por unidad (no afecta a la simulación): flash al recibir daño y golpe de ataque.
    const unitFx = new Map<string, { hp: number; autoCd: number; hitAt: number; attackAt: number }>();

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
      for (const u of world.units) {
        let rec = unitFx.get(u.id);
        if (!rec) {
          rec = { hp: u.hp, autoCd: u.autoAttackCooldown, hitAt: -99, attackAt: -99 };
          unitFx.set(u.id, rec);
        } else {
          if (u.alive && u.hp < rec.hp - 0.5) rec.hitAt = world.time;
          if (u.autoAttackCooldown > rec.autoCd + 0.01) rec.attackAt = world.time;
          rec.hp = u.hp;
          rec.autoCd = u.autoAttackCooldown;
        }
      }

      ctx.save();
      ctx.clearRect(0, 0, cw, ch);
      const bg = ctx.createLinearGradient(0, 0, 0, ch);
      bg.addColorStop(0, '#0b0d10');
      bg.addColorStop(1, '#07080a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cw, ch);
      // Atmósfera: halos de luz ambiental detrás de la losa.
      const atm = ctx.createRadialGradient(cw * 0.5, ch * 0.42, 0, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72);
      atm.addColorStop(0, viewNow.mode === 'iso' ? 'rgba(92, 120, 148, 0.16)' : 'rgba(86, 110, 72, 0.14)');
      atm.addColorStop(0.55, 'rgba(42, 58, 74, 0.08)');
      atm.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = atm;
      ctx.fillRect(0, 0, cw, ch);
      // Motas de polvo ambiental suspendidas en el fondo.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 28; i++) {
        const mx = (hash01(i, 31) * 1.05 - 0.025) * cw + Math.sin(world.time * 0.23 + i * 1.9) * 14 * d;
        const my = ((hash01(i, 47) - world.time * 0.012 * (0.5 + hash01(i, 53))) % 1 + 1) % 1 * ch;
        const tw = 0.25 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(world.time * 1.1 + i * 2.4), 3);
        ctx.fillStyle = rgba(i % 4 === 0 ? '#ffe4a8' : i % 3 === 0 ? '#9fd8ff' : '#d8efbd', tw * 0.35);
        ctx.beginPath(); ctx.arc(mx, my, (1 + hash01(i, 61) * 1.8) * d, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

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

      // Grano y motas de terreno para romper la planitud del suelo.
      for (let i = 0; i < 170; i++) {
        const gx = hash01(i, 11) * W;
        const gy = hash01(i, 17) * H;
        const tone = hash01(i, 23);
        ctx.fillStyle = tone > 0.72 ? 'rgba(255,240,200,0.05)' : tone > 0.35 ? 'rgba(0,0,0,0.10)' : 'rgba(190,220,150,0.035)';
        ctx.beginPath(); ctx.ellipse(gx, gy, 0.05 + tone * 0.11, 0.035 + tone * 0.06, hash01(i, 29) * 3.14, 0, Math.PI * 2); ctx.fill();
      }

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
      // Círculo rúnico sutil que respira en el claro central.
      const runePulse = 0.55 + 0.45 * Math.sin(world.time * 1.3);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rgba('#e7c37a', 0.10 + 0.06 * runePulse);
      ctx.lineWidth = gw(1.4 * d);
      ctx.setLineDash([gw(16 * d), gw(9 * d)]);
      ctx.lineDashOffset = -world.time * gw(5 * d);
      ctx.beginPath(); ctx.arc(0, 0, 5.12, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = rgba('#ffe6a8', 0.16 + 0.08 * runePulse);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + world.time * 0.04;
        const rr = 5.82;
        ctx.save();
        ctx.translate(Math.cos(a) * rr, Math.sin(a) * rr);
        ctx.rotate(a + Math.PI / 4);
        ctx.fillRect(-0.055, -0.055, 0.11, 0.11);
        ctx.restore();
      }
      ctx.restore();
      ctx.restore();
      // Matas de hierba y piedrecitas (con leve vaivén del viento).
      for (let i = 0; i < 110; i++) {
        const gx = (((i * 1597 + 37) % 997) / 997) * W;
        const gy = (((i * 2903 + 101) % 991) / 991) * H;
        if (Math.hypot(gx - W / 2, gy - H / 2) < 6.4) continue;
        const gs = 0.07 + ((i * 13) % 7) * 0.012;
        const sway = Math.sin(world.time * 1.35 + i * 1.7) * 0.045;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(190, 214, 150, 0.15)' : 'rgba(0, 0, 0, 0.22)';
        ctx.lineWidth = gw(Math.max(1 * d, gs * 0.18 * proj.scale));
        ctx.beginPath();
        ctx.moveTo(gx, gy); ctx.lineTo(gx - gs * 0.5 + sway, gy - gs * 1.7);
        ctx.moveTo(gx, gy); ctx.lineTo(gx + gs * 0.6 + sway, gy - gs * 1.4);
        ctx.moveTo(gx, gy); ctx.lineTo(gx + gs * 0.1 + sway, gy - gs * 1.9);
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

      // Objetivo (zonas de captura / reliquia) y capa de mapa de calor / recorridos.
      let heatData: HeatmapData | null = null;
      if (st.heatmapMode !== 'off') {
        const cache = heatCacheRef.current;
        if (!cache || cache.world !== world || cache.version !== world.version || world.version < cache.version) {
          heatCacheRef.current = { world, version: world.version, data: world.heatmapData() };
        }
        heatData = heatCacheRef.current?.data ?? null;
      }
      drawAnalysisGround(ctx, world, st.heatmapMode, st.selectedIds, heatData, d, proj, gw);

      // Sombras de obstáculos en modo isométrico (los cuerpos se dibujan ordenados por profundidad).
      if (viewNow.mode === 'iso') {
        for (const o of world.map.obstacles) {
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          ctx.beginPath();
          ctx.ellipse(o.x + 0.34, o.y + 0.46, o.r * 1.32, o.r * 1.02, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(0,0,0,0.34)';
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
        const color = e.color ?? '#f4d06f';
        ctx.save();
        if (e.kind === 'circle') {
          const r = Math.max(0.05, e.radius ?? 1);
          ctx.globalCompositeOperation = 'lighter';
          const grad = ctx.createRadialGradient(e.pos.x, e.pos.y, r * 0.04, e.pos.x, e.pos.y, r);
          grad.addColorStop(0, rgba(color, 0.10 + 0.16 * a));
          grad.addColorStop(0.66, rgba(color, 0.06 + 0.08 * a));
          grad.addColorStop(1, rgba(color, 0.015));
          ctx.fillStyle = grad;
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = rgba(color, 0.35 + 0.3 * a);
          ctx.lineWidth = gw(2 * d);
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = rgba(color, 0.35 * a);
          ctx.lineWidth = gw(1.3 * d);
          ctx.setLineDash([gw(6 * d), gw(7 * d)]);
          ctx.lineDashOffset = -world.time * gw(18 * d);
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r * 0.84, 0, Math.PI * 2); ctx.stroke();
        } else if (e.kind === 'ring') {
          const r = Math.max(0.05, e.radius ?? 1);
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = rgba(color, 0.12 + 0.12 * a);
          ctx.lineWidth = gw(4.5 * d);
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r * 0.985, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = rgba(color, 0.48 + 0.35 * a);
          ctx.lineWidth = gw(1.8 * d);
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = rgba(color, 0.38 * a);
          ctx.lineWidth = gw(1.2 * d);
          ctx.setLineDash([gw(8 * d), gw(7 * d)]);
          ctx.lineDashOffset = world.time * gw(10 * d);
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r * 0.76, 0, Math.PI * 2); ctx.stroke();
        } else if (e.kind === 'cone' && e.angle != null && e.width != null) {
          const r = Math.max(0.1, e.length ?? 5);
          const half = e.width / 2;
          ctx.globalCompositeOperation = 'lighter';
          const grad = ctx.createRadialGradient(e.pos.x, e.pos.y, 0, e.pos.x, e.pos.y, r);
          grad.addColorStop(0, rgba(color, 0.24 * (0.55 + 0.45 * a)));
          grad.addColorStop(0.72, rgba(color, 0.10 * (0.5 + 0.5 * a)));
          grad.addColorStop(1, rgba(color, 0.01));
          ctx.fillStyle = grad;
          ctx.beginPath(); ctx.moveTo(e.pos.x, e.pos.y); ctx.arc(e.pos.x, e.pos.y, r, e.angle - half, e.angle + half); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = rgba(color, 0.5 + 0.3 * a);
          ctx.lineWidth = gw(2 * d);
          ctx.beginPath(); ctx.moveTo(e.pos.x, e.pos.y); ctx.arc(e.pos.x, e.pos.y, r, e.angle - half, e.angle + half); ctx.closePath(); ctx.stroke();
          ctx.strokeStyle = rgba(color, 0.3 * a);
          ctx.lineWidth = gw(1.2 * d);
          ctx.setLineDash([gw(5 * d), gw(5 * d)]);
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, r * 0.62, e.angle - half, e.angle + half); ctx.stroke();
        } else if (e.kind === 'line' && e.angle != null) {
          const len = Math.max(0.1, e.length ?? 3);
          const wdt = Math.max(0.05, e.width ?? 0.5);
          ctx.translate(e.pos.x, e.pos.y);
          ctx.rotate(e.angle);
          ctx.globalCompositeOperation = 'lighter';
          const grad = ctx.createLinearGradient(0, 0, len, 0);
          grad.addColorStop(0, rgba(color, 0.30 * (0.5 + 0.5 * a)));
          grad.addColorStop(0.6, rgba(color, 0.16 * a + 0.04));
          grad.addColorStop(1, rgba(color, 0));
          ctx.fillStyle = grad;
          ctx.fillRect(0, -wdt / 2, len, wdt);
          ctx.strokeStyle = rgba(color, 0.42 * a + 0.12);
          ctx.lineWidth = gw(1.4 * d);
          ctx.strokeRect(0, -wdt / 2, len, wdt);
          ctx.strokeStyle = rgba('#ffffff', 0.22 * a);
          ctx.lineWidth = gw(1.2 * d);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
        }
        ctx.restore();
      }

      // Líneas de orden de unidades seleccionadas (con ruta de navegación si rodea obstáculos).
      ctx.save();
      ctx.lineWidth = gw(1.5 * d);
      for (const id of st.selectedIds) {
        const u = world.get(id);
        if (!u || !u.alive) continue;
        if (u.moveTarget) {
          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.setLineDash([gw(5 * d), gw(5 * d)]);
          ctx.beginPath();
          ctx.moveTo(u.pos.x, u.pos.y);
          if (u.navPath && u.navPath.length) {
            const startIdx = Math.max(0, u.navIndex ?? 0);
            for (let i = startIdx; i < u.navPath.length; i++) ctx.lineTo(u.navPath[i].x, u.navPath[i].y);
            if (dist(u.navPath[u.navPath.length - 1], u.moveTarget) > 0.1) ctx.lineTo(u.moveTarget.x, u.moveTarget.y);
          } else {
            ctx.lineTo(u.moveTarget.x, u.moveTarget.y);
          }
          ctx.stroke();
        }
        // Siguiente orden encolada (Mayús): línea ámbar discontinua.
        const nq = u.orderQueue?.[0];
        if (nq) {
          const qTarget = nq.targetUnitId ? world.get(nq.targetUnitId) : null;
          const dest = nq.pos ?? (qTarget && qTarget.alive ? qTarget.pos : null);
          if (dest) {
            ctx.strokeStyle = 'rgba(255,196,92,0.5)';
            ctx.setLineDash([gw(3 * d), gw(4 * d)]);
            ctx.beginPath(); ctx.moveTo(u.pos.x, u.pos.y); ctx.lineTo(dest.x, dest.y); ctx.stroke();
            ctx.beginPath(); ctx.arc(dest.x, dest.y, Math.max(gw(4 * d), 0.28), 0, Math.PI * 2); ctx.stroke();
          }
        }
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

      // Motas de luz (luciérnagas/polvo mágico) flotando sobre el campo.
      ctx.save();
      for (let i = 0; i < 24; i++) {
        const mx = (0.06 + hash01(i, 71) * 0.88) * W;
        const my = (0.06 + hash01(i, 79) * 0.88) * H;
        const h = 0.35 + hash01(i, 83) * 2.1 + Math.sin(world.time * 0.65 + i * 1.9) * 0.32;
        const pt = proj.project(mx, my, Math.max(0.05, h));
        if (pt.x < -20 || pt.x > cw + 20 || pt.y < -20 || pt.y > ch + 20) continue;
        const tw = 0.22 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(world.time * 1.5 + i * 2.17), 3);
        const col = i % 5 === 0 ? '#b6e2ff' : i % 3 === 0 ? '#ffe2a3' : '#d6f0b1';
        drawSoftGlow(ctx, pt.x, pt.y, (i % 4 === 0 ? 6 : 3.6) * d, col, tw * 0.42);
        if (i % 6 === 0) drawStar(ctx, pt.x, pt.y, 2.6 * d, col, tw * 0.5, world.time * 0.5 + i);
      }
      ctx.restore();

      // ── Unidades y obstáculos (billboards ordenados por profundidad) ──────
      const alive = world.units.filter((u) => u.alive);
      if (viewNow.mode === 'top') {
        for (const o of world.map.obstacles) {
          const bp = proj.project(o.x, o.y);
          drawObstacle(ctx, bp.x, bp.y, o.r * proj.scale, o.kind, theme, d);
        }
        alive.sort((a, b) => proj.depth(a.pos.x, a.pos.y) - proj.depth(b.pos.x, b.pos.y));
        for (const u of alive) drawUnitRich(ctx, world, u, st, proj, d, unitFx.get(u.id));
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
          else drawUnitRich(ctx, world, item.u, st, proj, d, unitFx.get(item.u.id));
        }
      }

      // Foco de ataque de las unidades seleccionadas: marca visible sobre el objetivo.
      {
        const focus = new Map<string, number>();
        for (const id of st.selectedIds) {
          const u = world.get(id);
          if (!u || !u.alive) continue;
          const tid = u.attackTargetId;
          if (!tid) continue;
          const t = world.get(tid);
          if (!t || !t.alive || t.team === u.team) continue;
          focus.set(tid, (focus.get(tid) ?? 0) + 1);
        }
        for (const [tid, count] of focus) {
          const t = world.get(tid);
          if (!t || !t.alive) continue;
          const a = unitAnchor(t, proj, d);
          const rr = a.R + 8 * d + Math.min(5 * d, (count - 1) * 2 * d);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = 'rgba(255,128,110,0.95)';
          ctx.lineWidth = 2.2 * d;
          ctx.setLineDash([9 * d, 5 * d]);
          ctx.lineDashOffset = -world.time * 28;
          ctx.shadowColor = 'rgba(255,110,90,0.8)';
          ctx.shadowBlur = 8 * d;
          ctx.beginPath(); ctx.arc(a.center.x, a.center.y, rr, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
          ctx.shadowBlur = 0;
          ctx.lineWidth = 2 * d;
          for (let k = 0; k < 4; k++) {
            const ang = k * Math.PI / 2 + Math.PI / 4;
            const x1 = a.center.x + Math.cos(ang) * (rr + 2 * d);
            const y1 = a.center.y + Math.sin(ang) * (rr + 2 * d);
            const x2 = a.center.x + Math.cos(ang) * (rr + 7 * d);
            const y2 = a.center.y + Math.sin(ang) * (rr + 7 * d);
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
          }
          if (count > 1) {
            ctx.shadowBlur = 0;
            ctx.fillStyle = 'rgba(28,12,10,0.9)';
            roundRect(ctx, a.center.x + rr * 0.6, a.center.y - rr - 12 * d, 22 * d, 13 * d, 5 * d); ctx.fill();
            ctx.strokeStyle = 'rgba(255,150,130,0.8)'; ctx.lineWidth = 1 * d; ctx.stroke();
            ctx.fillStyle = '#ffd6cb';
            ctx.font = `700 ${9 * d}px Inter, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('×' + count, a.center.x + rr * 0.6 + 11 * d, a.center.y - rr - 5.3 * d);
          }
          ctx.restore();
        }
      }

      // Marcadores de unidades caídas (aro dorado de resurrección si son revivibles).
      for (const u of world.units) {
        if (u.alive) continue;
        drawDeadMarker(ctx, u, world, localTeam, proj, d, theme);
      }

      // Enlaces de almas activos (SOUL_LINK): haz luminoso con pulso y partículas viajeras.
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
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = rgba('#8fd0ff', 0.16 + pulse * 0.10);
          ctx.lineWidth = 7 * d;
          ctx.beginPath(); ctx.moveTo(aa.x, aa.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
          ctx.strokeStyle = `rgba(143, 208, 255, ${0.45 + pulse * 0.35})`;
          ctx.lineWidth = 2.2 * d;
          ctx.setLineDash([7 * d, 5 * d]);
          ctx.lineDashOffset = -world.time * 30;
          ctx.shadowColor = 'rgba(130, 200, 255, 0.85)';
          ctx.shadowBlur = 10 * d;
          ctx.beginPath(); ctx.moveTo(aa.x, aa.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
          ctx.setLineDash([]);
          ctx.shadowBlur = 0;
          // Partículas que recorren el haz en ambos sentidos.
          for (let i = 0; i < 4; i++) {
            const tt = ((world.time * 0.55 + i * 0.25 + link.id * 0.13) % 1);
            const p = { x: aa.x + (bb.x - aa.x) * tt, y: aa.y + (bb.y - aa.y) * tt };
            drawSoftGlow(ctx, p.x, p.y, 6 * d, '#d8f1ff', 0.55 + 0.3 * pulse);
            drawStar(ctx, p.x, p.y, 3.2 * d, '#e8f7ff', 0.65, world.time * 2 + i);
          }
          ctx.fillStyle = '#bfe4ff';
          drawSoftGlow(ctx, (aa.x + bb.x) / 2, (aa.y + bb.y) / 2, 12 * d, '#9dd6ff', 0.4);
          ctx.beginPath(); ctx.arc((aa.x + bb.x) / 2, (aa.y + bb.y) / 2, 3.2 * d, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }

      // Proyectiles estilizados por tipo (flecha, fuego, escarcha, sagrado, naturaleza, arcano…).
      for (const p of world.projectiles) {
        const t = Math.max(0, Math.min(1, p.t));
        const x = p.from.x + (p.to.x - p.from.x) * t;
        const y = p.from.y + (p.to.y - p.from.y) * t;
        const dx = p.to.x - p.from.x;
        const dy = p.to.y - p.from.y;
        const l = Math.hypot(dx, dy) || 1;
        const tail = p.kind === 'arrow' ? 0.55 : p.kind === 'fire' ? 0.95 : 0.82;
        const z = 0.85 + 0.35 * Math.sin(Math.PI * t);
        const head = proj.project(x, y, z);
        const back = proj.project(x - dx / l * tail, y - dy / l * tail, z);
        const shadowAt = proj.project(x, y, 0);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.beginPath();
        ctx.ellipse(shadowAt.x, shadowAt.y, Math.max(3 * d, 0.26 * proj.scale), Math.max(1.5 * d, 0.26 * proj.scale * Math.max(0.3, proj.groundRatio)), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawProjectileFx(ctx, { head, tail: back, kind: p.kind, color: p.color, t, time: world.time, id: p.id, dpr: d });
      }

      // Explosiones, curas y escudos: anillos y chispas proyectadas.
      ctx.save();
      proj.applyGround(ctx);
      for (const e of world.effects) {
        if (e.kind !== 'burst' && e.kind !== 'heal' && e.kind !== 'shield') continue;
        const t = Math.max(0, Math.min(1, 1 - e.ttl / e.maxTtl));
        const baseCol = e.color ?? (e.kind === 'heal' ? '#7be3a1' : e.kind === 'shield' ? '#8fd0ff' : '#f4d06f');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const rad = (e.radius ?? 1) * (0.35 + t * 0.95);
        ctx.strokeStyle = rgba(baseCol, Math.max(0, 1 - t) * 0.75);
        ctx.lineWidth = (e.kind === 'heal' ? 1.6 : 2.6) * d / proj.scale;
        ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, rad, 0, Math.PI * 2); ctx.stroke();
        if (e.kind === 'burst') {
          // Onda expansiva interior + chispas radiales.
          ctx.strokeStyle = rgba(baseCol, Math.max(0, 1 - t) * 0.35);
          ctx.lineWidth = 5 * d / proj.scale;
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, rad * 0.7, 0, Math.PI * 2); ctx.stroke();
          const n = 8;
          for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2 + hash01(e.id, i) * 0.7;
            const rr = (e.radius ?? 1) * (0.15 + t * 1.05);
            const sx = e.pos.x + Math.cos(ang) * rr;
            const sy = e.pos.y + Math.sin(ang) * rr;
            const sa = Math.max(0, 1 - t) * 0.85;
            ctx.fillStyle = rgba(baseCol, sa);
            ctx.beginPath(); ctx.arc(sx, sy, Math.max(0.035, 3.6 * d / proj.scale * (1 - t * 0.6)), 0, Math.PI * 2); ctx.fill();
          }
        } else if (e.kind === 'heal') {
          // Aro verde interior y destellos.
          ctx.strokeStyle = rgba('#c9ffd8', Math.max(0, 1 - t) * 0.5);
          ctx.lineWidth = 1.2 * d / proj.scale;
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, rad * 0.65, 0, Math.PI * 2); ctx.stroke();
        } else {
          // Cúpula de escudo: anillos concéntricos y arco superior.
          ctx.strokeStyle = rgba('#bfe9ff', Math.max(0, 1 - t) * 0.55);
          ctx.lineWidth = 1.6 * d / proj.scale;
          ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, rad * 0.8, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // Capa de brillo y motas verticales para impactos, curas y escudos (pantalla).
      for (const e of world.effects) {
        if (e.kind !== 'burst' && e.kind !== 'heal' && e.kind !== 'shield') continue;
        const t = Math.max(0, Math.min(1, 1 - e.ttl / e.maxTtl));
        const baseCol = e.color ?? (e.kind === 'heal' ? '#7be3a1' : e.kind === 'shield' ? '#8fd0ff' : '#f4d06f');
        const gp = proj.project(e.pos.x, e.pos.y, 0);
        const radPx = Math.max(8 * d, (e.radius ?? 1) * proj.scale * (0.4 + t * 0.9));
        if (e.kind === 'burst') {
          drawSoftGlow(ctx, gp.x, gp.y - 0.55 * proj.heightScale, radPx * 1.1, baseCol, Math.max(0, 1 - t) * (0.34 + 0.22 * Math.sin(t * Math.PI)));
          if (t < 0.55) drawStar(ctx, gp.x, gp.y - 0.55 * proj.heightScale, radPx * 0.42 * (1 - t), mixColor(baseCol, '#ffffff', 0.45), (0.75 - t) * 1.2, t * 2 + e.id);
        } else if (e.kind === 'heal') {
          drawSoftGlow(ctx, gp.x, gp.y - 0.4 * proj.heightScale, radPx * 0.95, '#84eeae', Math.max(0, 1 - t) * 0.28);
          for (let i = 0; i < 6; i++) {
            const seed = hash01(e.id, i + 5);
            const life = t * 1.15 - seed * 0.25;
            if (life < 0 || life > 1) continue;
            const px = gp.x + (hash01(e.id, i + 14) - 0.5) * radPx * 1.25;
            const py = gp.y - (0.25 + life * 2.2) * proj.scale * (proj.mode === 'iso' ? 0.92 : 1);
            const fade = Math.sin(Math.min(1, Math.max(0, life)) * Math.PI);
            ctx.save();
            ctx.globalAlpha = fade * 0.9;
            ctx.strokeStyle = '#a8ffc4';
            ctx.lineWidth = 1.8 * d;
            const ph = 3.2 * d;
            ctx.beginPath();
            ctx.moveTo(px - ph, py); ctx.lineTo(px + ph, py);
            ctx.moveTo(px, py - ph); ctx.lineTo(px, py + ph);
            ctx.stroke();
            ctx.restore();
          }
        } else {
          drawSoftGlow(ctx, gp.x, gp.y - 0.8 * proj.heightScale, radPx * 1.05, '#9fdcff', Math.max(0, 1 - t) * 0.32);
        }
      }

      // Texto flotante de combate (daño / curación) con efecto «pop» y halo.
      for (const e of world.effects) {
        if (e.kind !== 'text' || !e.label) continue;
        const t = Math.max(0, Math.min(1, 1 - e.ttl / e.maxTtl));
        const alpha = Math.min(1, Math.max(0, e.ttl / e.maxTtl) * 1.7);
        const anchor = proj.project(e.pos.x, e.pos.y, 0);
        const fy = anchor.y - t * 1.15 * proj.scale - 0.4 * proj.heightScale;
        const pop = 1 + Math.max(0, 0.38 - t * 1.1);
        const size = Math.max(11 * d, 0.42 * proj.scale) * pop;
        const color = e.color ?? '#ffe0b0';
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${size}px "Inter Variable", Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.shadowColor = rgba(color, 0.65);
        ctx.shadowBlur = 8 * d;
        ctx.strokeStyle = 'rgba(6, 9, 12, 0.88)';
        ctx.lineWidth = Math.max(2.6 * d, 0.11 * proj.scale);
        ctx.strokeText(e.label, anchor.x, fy);
        ctx.fillStyle = color;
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
          ctx.strokeStyle = 'rgba(255,255,255,0.58)';
          ctx.lineWidth = 1.6 * d;
          ctx.setLineDash([5 * d, 4 * d]);
          ctx.lineDashOffset = -world.time * 16;
          ctx.beginPath(); ctx.arc(a.center.x, a.center.y, a.R + 5 * d, 0, Math.PI * 2); ctx.stroke();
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
    // Girar cámara: Alt+arrastrar en vista isométrica.
    if (ev.button === 0 && ev.altKey && view.mode === 'iso') {
      ev.preventDefault();
      st.rotate = { startX: ev.clientX, startYaw: view.isoYaw, pointerId: ev.pointerId };
      ev.currentTarget.setPointerCapture(ev.pointerId);
      return;
    }
    // Mover cámara: botón central o arrastrar con el botón derecho (un clic derecho sin arrastre sigue siendo orden).
    if (ev.button === 1 || ev.button === 2) {
      ev.preventDefault();
      const posDev = pointerDevicePos(ev);
      const projection = currentProjection();
      const worldStart = projection.toWorld(posDev.x, posDev.y);
      st.panDrag = {
        pointerId: ev.pointerId,
        button: ev.button,
        startX: posDev.x,
        startY: posDev.y,
        startPanX: view.panX,
        startPanY: view.panY,
        worldStart,
        projection,
        moved: false,
      };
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
      const queue = (a.queue || ev.shiftKey) || undefined;
      if (a.type === 'attackMove') {
        issueCommand({ type: 'attackMove', unitIds: ids, pos: wp, ...(queue ? { queue: true } : {}) });
        setAim(null);
        return;
      }
      if (a.targetKind === 'ground') {
        issueCommand({ type: 'cast', unitIds: ids, abilityKey: a.abilityKey, pos: wp, ...(queue ? { queue: true } : {}) });
        setAim(null);
        return;
      }
      const target = resolveAimTarget(posDev, wp, a.targetKind);
      if (target) {
        issueCommand({ type: 'cast', unitIds: ids, abilityKey: a.abilityKey, targetUnitId: target.id, ...(queue ? { queue: true } : {}) });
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
    if (st.panDrag) {
      const pd = st.panDrag;
      const posDev = pointerDevicePos(ev);
      if (!pd.moved && Math.hypot(posDev.x - pd.startX, posDev.y - pd.startY) > 5 * dprNow()) pd.moved = true;
      const cursorWorld = pd.projection.toWorld(posDev.x, posDev.y);
      const dx = pd.worldStart.x - cursorWorld.x;
      const dy = pd.worldStart.y - cursorWorld.y;
      setView((v) => clampPan({ ...v, panX: pd.startPanX + dx, panY: pd.startPanY + dy }, world.map.width, world.map.height));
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
    if (st.panDrag && st.panDrag.pointerId === ev.pointerId) {
      const pd = st.panDrag;
      st.panDrag = null;
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) ev.currentTarget.releasePointerCapture(ev.pointerId);
      if (pd.button === 2 && !pd.moved) {
        // Un clic derecho sin arrastre mantiene el comportamiento de orden/cancelar.
        if (st.aim) {
          setAim(null);
        } else {
          const ids = st.selectedIds.filter((id) => world.get(id)?.alive);
          if (ids.length) {
            const posDev = pointerDevicePos(ev);
            const wp = currentProjection().toWorld(posDev.x, posDev.y);
            const hit = findUnitAtScreen(posDev.x, posDev.y, (u) => u.alive);
            const queue = ev.shiftKey ? { queue: true as const } : {};
            if (hit && hit.team !== localTeam) issueCommand({ type: 'attack', unitIds: ids, targetUnitId: hit.id, ...queue });
            else issueCommand({ type: 'move', unitIds: ids, pos: wp, ...queue });
          }
        }
      }
      return;
    }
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
    if (st.panDrag && st.panDrag.pointerId === ev.pointerId) st.panDrag = null;
    if (st.drag) st.drag = null;
  };

  const onDoubleClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const posDev = pointerDevicePos(ev);
    const hit = findUnitAtScreen(posDev.x, posDev.y, (u) => u.alive);
    if (!hit) return;
    setView((v) => clampPan({ ...v, panX: hit.pos.x - world.map.width / 2, panY: hit.pos.y - world.map.height / 2 }, world.map.width, world.map.height));
  };

  const onContextMenu = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    // El menú contextual se suprime siempre; las órdenes de clic derecho se
    // resuelven en pointerup (para distinguir clic derecho de arrastre de cámara).
    ev.preventDefault();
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
        onDoubleClick={onDoubleClick}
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

/** Zonas de salida dibujada en coordenadas de mundo (metros) bajo la transformación del suelo. */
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

function teamRgba(team: TeamId, alpha: number): string {
  return team === 0 ? 'rgba(78,168,255,' + alpha + ')' : 'rgba(255,91,91,' + alpha + ')';
}

/**
 * Dibuja en coordenadas de mundo (bajo la transformación del suelo) las zonas
 * de objetivo y la capa de análisis posicional (daño recibido, bajas o recorridos).
 */
function drawAnalysisGround(
  ctx: CanvasRenderingContext2D, world: World, mode: HeatmapMode, selectedIds: string[],
  heat: HeatmapData | null, d: number, proj: Projection, gw: (px: number) => number,
) {
  const W = world.map.width;
  const H = world.map.height;
  ctx.save();
  // Escuadrones con ciclo de kiteo: círculo de reagrupamiento alrededor del líder y estado.
  for (const team of [0, 1] as const) {
    const statuses = world.squadStatuses(team).filter((s) => s.enabled && s.alive > 0 && !!s.leaderId);
    for (const sq of statuses) {
      const leader = world.get(sq.leaderId);
      if (!leader || !leader.alive) continue;
      const regroup = sq.state === 'regroup';
      const col = regroup ? '#ffd166' : team === 0 ? '#4ea8ff' : '#ff5b5b';
      ctx.save();
      ctx.beginPath(); ctx.arc(leader.pos.x, leader.pos.y, sq.rallyRadius, 0, Math.PI * 2);
      ctx.fillStyle = rgba(col, 0.05); ctx.fill();
      ctx.strokeStyle = rgba(col, regroup ? 0.82 : 0.42);
      ctx.lineWidth = gw(1.7 * d);
      ctx.setLineDash([gw(7 * d), gw(5 * d)]);
      ctx.lineDashOffset = -world.time * gw(8 * d) * (regroup ? 2 : 1);
      ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = rgba(col, 0.96);
      ctx.font = '700 ' + gw(9.5 * d) + 'px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((regroup ? '🛡 ' : '⚔ ') + sq.name + ' · ' + (regroup ? 'reagrupar' : 'cargar') + ' ' + Math.round(sq.readyPct) + ' %', leader.pos.x, leader.pos.y - sq.rallyRadius - gw(7 * d));
      ctx.restore();
    }
  }
  // Zonas de captura (modo puntos).
  if (world.objective === 'points') {
    for (const z of world.objectiveZones) {
      const col = z.owner === 0 ? '#4ea8ff' : z.owner === 1 ? '#ff5b5b'
        : z.progressTeam === 0 ? '#8fd0ff' : z.progressTeam === 1 ? '#ff9b9b' : '#e6c06e';
      const fillRgb = z.owner === 0 ? '78,168,255' : z.owner === 1 ? '255,91,91' : z.progressTeam === 0 ? '143,208,255' : z.progressTeam === 1 ? '255,155,155' : '230,192,110';
      ctx.beginPath(); ctx.arc(z.pos.x, z.pos.y, z.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + fillRgb + ',0.11)'; ctx.fill();
      ctx.strokeStyle = rgba(col, 0.62); ctx.lineWidth = gw(1.8 * d); ctx.setLineDash([gw(7 * d), gw(5 * d)]); ctx.lineDashOffset = -world.time * gw(8 * d); ctx.stroke(); ctx.setLineDash([]);
      if (z.progress > 0 && z.progressTeam !== null) {
        ctx.beginPath(); ctx.arc(z.pos.x, z.pos.y, z.radius * 0.78, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * z.progress);
        ctx.strokeStyle = teamRgba(z.progressTeam, 0.95); ctx.lineWidth = gw(3.4 * d); ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt';
      }
      ctx.fillStyle = rgba(col, 0.9); ctx.font = '600 ' + gw(10 * d) + 'px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((z.contested ? '⚔ ' : '') + z.name, z.pos.x, z.pos.y - z.radius - gw(7 * d));
    }
  } else if (world.objective === 'relic' && world.relic) {
    const r = world.relic;
    for (const t of [0, 1] as const) {
      const bx = t === 0 ? 4.2 : W - 4.2; const by = H / 2;
      ctx.beginPath(); ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = teamRgba(t, 0.08); ctx.fill();
      ctx.strokeStyle = teamRgba(t, 0.55); ctx.lineWidth = gw(1.7 * d); ctx.setLineDash([gw(7 * d), gw(6 * d)]); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = teamRgba(t, 0.85); ctx.font = '600 ' + gw(9 * d) + 'px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t === 0 ? 'Base azul' : 'Base roja', bx, by + 2.8 + gw(8 * d));
    }
    const pulse = 0.55 + 0.45 * Math.sin(world.time * 4.2);
    const hidden = r.state === 'respawning';
    ctx.globalAlpha = hidden ? 0.32 : 1;
    ctx.beginPath(); ctx.arc(r.pos.x, r.pos.y, 0.95 + pulse * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,209,102,' + (0.10 + 0.10 * pulse).toFixed(3) + ')'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,209,102,0.85)'; ctx.lineWidth = gw(2 * d); ctx.stroke();
    ctx.save();
    ctx.translate(r.pos.x, r.pos.y); ctx.rotate(Math.PI / 4 + world.time * 0.7);
    ctx.fillStyle = '#ffd166'; ctx.strokeStyle = '#4a3200'; ctx.lineWidth = gw(1.4 * d);
    ctx.fillRect(-0.34, -0.34, 0.68, 0.68); ctx.strokeRect(-0.34, -0.34, 0.68, 0.68);
    ctx.restore();
    ctx.fillStyle = '#ffe6a3'; ctx.font = '700 ' + gw(9 * d) + 'px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(hidden ? 'Reliquia · reaparece ' + Math.max(0, r.respawnAt - world.time).toFixed(1) + ' s' : r.state === 'carried' ? 'Reliquia · llevada' : 'Reliquia', r.pos.x, r.pos.y - 1.35);
    ctx.globalAlpha = 1;
  }
  if (!heat || mode === 'off') { ctx.restore(); return; }
  if (mode === 'damage') {
    const max = Math.max(1, heat.maxDamage);
    for (const c of heat.cells) {
      const k = Math.sqrt(c.value / max);
      const r = Math.round(120 + 135 * k); const g = Math.round(150 * (1 - k) + 30); const b = Math.round(60 * (1 - k));
      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + (0.10 + 0.62 * k).toFixed(3) + ')';
      ctx.fillRect(c.x - 0.5, c.y - 0.5, 1.02, 1.02);
    }
  } else if (mode === 'deaths') {
    for (const death of heat.deaths) {
      ctx.beginPath(); ctx.arc(death.x, death.y, 0.58, 0, Math.PI * 2);
      ctx.fillStyle = teamRgba(death.team, 0.5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,214,161,0.9)'; ctx.lineWidth = gw(1.5 * d); ctx.stroke();
      const s = 0.26;
      ctx.strokeStyle = 'rgba(255,240,220,0.9)'; ctx.lineWidth = gw(1.3 * d);
      ctx.beginPath(); ctx.moveTo(death.x - s, death.y - s); ctx.lineTo(death.x + s, death.y + s); ctx.moveTo(death.x + s, death.y - s); ctx.lineTo(death.x - s, death.y + s); ctx.stroke();
    }
  } else if (mode === 'trails') {
    const teamOf = new Map(world.units.map((u) => [u.id, u.team] as const));
    const selected = new Set(selectedIds);
    for (const [id, pts] of Object.entries(heat.trails)) {
      if (pts.length < 2) continue;
      const isSel = selected.has(id);
      ctx.beginPath();
      pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
      ctx.strokeStyle = teamRgba(teamOf.get(id) ?? 0, isSel ? 0.85 : 0.3);
      ctx.lineWidth = gw((isSel ? 2.8 : 1.3) * d);
      ctx.stroke();
    }
  }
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
    // Relleno radial con brillo y runas giratorias alrededor del aviso.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const tg = ctx.createRadialGradient(t.center.x, t.center.y, R * 0.08, t.center.x, t.center.y, R);
    tg.addColorStop(0, `rgba(${baseColor},${0.11 + 0.07 * progress + 0.03 * pulse})`);
    tg.addColorStop(0.72, `rgba(${baseColor},${0.06 + 0.04 * pulse})`);
    tg.addColorStop(1, `rgba(${baseColor},0.015)`);
    ctx.fillStyle = tg;
    ctx.beginPath(); ctx.arc(t.center.x, t.center.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(${baseColor},${0.34 + 0.2 * pulse})`;
    ctx.lineWidth = gw(7 * d);
    ctx.beginPath(); ctx.arc(t.center.x, t.center.y, R, 0, Math.PI * 2); ctx.stroke();
    // Marcas radiales tipo esfera de reloj (16 marcas, las 4 cardinales más largas).
    ctx.strokeStyle = `rgba(255,240,220,${0.28 + 0.25 * progress})`;
    ctx.lineWidth = gw(1.4 * d);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + world.time * 0.35;
      const long = i % 4 === 0;
      ctx.beginPath();
      ctx.moveTo(t.center.x + Math.cos(a) * R * (long ? 0.86 : 0.92), t.center.y + Math.sin(a) * R * (long ? 0.86 : 0.92));
      ctx.lineTo(t.center.x + Math.cos(a) * R * 0.995, t.center.y + Math.sin(a) * R * 0.995);
      ctx.stroke();
    }
    ctx.restore();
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
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(${baseColor},${0.08 + 0.05 * pulse})`;
      ctx.beginPath(); ctx.moveTo(t.origin.x, t.origin.y); ctx.arc(t.origin.x, t.origin.y, R, angle - half, angle + half); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(${baseColor},0.22)`;
      ctx.lineWidth = gw(7 * d);
      ctx.beginPath(); ctx.moveTo(t.origin.x, t.origin.y); ctx.arc(t.origin.x, t.origin.y, R, angle - half, angle + half); ctx.closePath(); ctx.stroke();
      ctx.restore();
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
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(${baseColor},${0.08 + 0.05 * pulse})`;
      ctx.fillRect(0, -wdt / 2, len, wdt);
      ctx.strokeStyle = `rgba(${baseColor},0.22)`;
      ctx.lineWidth = gw(7 * d);
      ctx.strokeRect(0, -wdt / 2, len, wdt);
      ctx.restore();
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
  const teamCol = u.team === 0 ? theme.teamA : theme.teamB;
  ctx.save();
  // Espíritu/energía residual que asciende lentamente.
  const since = u.deathAt !== undefined ? Math.max(0, world.time - u.deathAt) : 0;
  drawSoftGlow(ctx, base.x, base.y - Math.min(1.1, since * 0.35) * proj.heightScale, proj.px(revivable ? 1.05 : 0.72), revivable ? '#ffd77a' : teamCol, revivable ? 0.22 + 0.08 * Math.sin(world.time * 4) : 0.10);
  if (!revivable) {
    for (let i = 0; i < 2; i++) {
      const t = ((since * 0.45 + i * 0.5 + hash01(seedOf(u.id), i)) % 1);
      drawSoftGlow(ctx, base.x + Math.sin(t * 5 + i) * proj.px(0.3), base.y - t * 1.8 * proj.heightScale, 2.6 * d, teamCol, (1 - t) * 0.28);
    }
  }
  ctx.globalAlpha = revivable ? 0.95 : 0.35;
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

function drawUnitRich(ctx: CanvasRenderingContext2D, world: World, u: UnitState, s: UnitDrawState, proj: Projection, d: number, fx?: { hitAt: number; attackAt: number }) {
  const anchor = unitAnchor(u, proj, d);
  const isIso = proj.cosElev > 0.05;
  const groundRatio = Math.max(0.4, proj.groundRatio);
  const now = world.time;
  let hseed = 0;
  for (let i = 0; i < u.id.length; i++) hseed = (Math.imul(hseed, 31) + u.id.charCodeAt(i)) | 0;
  const seed = hash01(hseed, 3) * 7;
  const moving = (u.order === 'move' || u.order === 'attackMove') && !!u.moveTarget;
  const bob = Math.sin(now * (moving ? 7.5 : 2.6) + seed) * (moving ? 2.1 : 1.0) * d;
  const attackPulse = fx ? Math.max(0, 1 - Math.max(0, now - fx.attackAt) / 0.22) : 0;
  const hitPulse = fx ? Math.max(0, 1 - Math.max(0, now - fx.hitAt) / 0.28) : 0;
  const selected = s.selectedIds.includes(u.id);
  const active = s.activeUnitId === u.id;
  const hovered = s.hoverId === u.id;
  const teamColor = u.team === 0 ? world.map.theme.teamA : world.map.theme.teamB;
  const maxHp = world.effectiveMaxHealth(u);
  const hpFrac = Math.max(0, Math.min(1, u.hp / maxHp));
  const shield = u.statuses.filter((st) => st.kind === 'shield' && st.shield).reduce((a, st) => a + (st.shield?.remaining ?? 0), 0);
  const ccs = u.statuses.filter((st) => st.kind === 'cc');
  const isStunned = ccs.some((c) => c.ccType === 'stun');
  const boss = !!u.isBoss;
  const castingType: 'cast' | 'channel' | null = u.casting ? (u.casting.channel ? 'channel' : 'cast') : null;
  const castColor = castingType === 'channel' ? '#7fd8ff' : '#ffd166';
  const base = anchor.base;
  const R = anchor.R;
  let X = anchor.center.x;
  let cy = anchor.center.y + bob;
  // «Lunge» visual al atacar hacia la dirección de orientación.
  const p0 = proj.project(u.pos.x, u.pos.y, 0);
  const p1 = proj.project(u.pos.x + u.facing.x * 0.4, u.pos.y + u.facing.y * 0.4, 0);
  const fdx = p1.x - p0.x, fdy = p1.y - p0.y;
  const fl = Math.hypot(fdx, fdy) || 1;
  if (attackPulse > 0) {
    X += (fdx / fl) * attackPulse * R * 0.26;
    cy += (fdy / fl) * attackPulse * R * 0.2;
  }

  ctx.save();

  // ── Sombra suave de dos capas ────────────────────────────────────────────
  ctx.save();
  if (!isIso) {
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.beginPath(); ctx.ellipse(base.x + R * 0.12, base.y + R * 0.62, R * 1.22, R * 0.58, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(base.x + R * 0.12, base.y + R * 0.5, R * 0.96, R * 0.4, 0, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(base.x, base.y, R * 1.18, R * 1.18 * groundRatio, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(base.x, base.y, R * 0.92, R * 0.92 * groundRatio, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // ── Polvo al caminar ─────────────────────────────────────────────────────
  if (moving) {
    for (let i = 0; i < 4; i++) {
      const t = (now * 2.3 + i * 0.26 + seed * 0.11) % 1;
      const px = base.x - (fdx / fl) * R * 0.6 + (hash01(i, seed) - 0.5) * R * 0.9;
      const py = base.y - t * R * 0.35 + R * 0.1;
      ctx.save();
      ctx.fillStyle = rgba(i % 2 ? '#e6d8b6' : '#bcae92', (1 - t) * 0.16);
      ctx.beginPath(); ctx.ellipse(px, py, (2.2 + t * 3.2) * d, (1.1 + t * 1.4) * d, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  // ── Aro de selección (animado) ───────────────────────────────────────────
  if (selected) {
    const ringCol = active ? '#ffe6a6' : '#a9d6ff';
    const ringY = base.y + (isIso ? 0 : R * 0.26);
    const rx = R * 1.34;
    const ry = R * 1.34 * (isIso ? groundRatio : 0.52);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(ringCol, active ? 0.26 : 0.18);
    ctx.lineWidth = (active ? 6 : 4.5) * d;
    ctx.beginPath(); ctx.ellipse(X, ringY, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = rgba(ringCol, active ? 0.96 : 0.82);
    ctx.lineWidth = (active ? 2.4 : 1.8) * d;
    if (active) { ctx.setLineDash([9 * d, 6 * d]); ctx.lineDashOffset = -now * 22; }
    else ctx.setLineDash([4 * d, 5 * d]);
    ctx.beginPath(); ctx.ellipse(X, ringY, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    if (active) {
      ctx.setLineDash([]);
      ctx.strokeStyle = rgba('#fff3d8', 0.65);
      ctx.lineWidth = 1.2 * d;
      ctx.beginPath(); ctx.ellipse(X, ringY, rx * 1.09, ry * 1.09, 0, now * 0.9, now * 0.9 + 2.2); ctx.stroke();
    }
    ctx.restore();
  }

  // ── Aura de casteo/canalización en el suelo ──────────────────────────────
  if (castingType) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.55 + 0.35 * Math.sin(now * 9 + seed);
    ctx.strokeStyle = rgba(castColor, 0.24 + 0.16 * pulse);
    ctx.lineWidth = 2.1 * d;
    ctx.setLineDash(castingType === 'channel' ? [5 * d, 4 * d] : [2.5 * d, 3.5 * d]);
    ctx.lineDashOffset = -now * 24;
    const gy = base.y + (isIso ? 0 : R * 0.14);
    ctx.beginPath(); ctx.ellipse(base.x, gy, R * 1.52, R * 1.52 * (isIso ? groundRatio : 0.5), 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // ── Cuerpo / silueta isométrica ──────────────────────────────────────────
  if (isIso) {
    const bodyTop = cy + R * 0.84;
    if (bodyTop < base.y + R * 0.2) {
      const bh = Math.max(4 * d, base.y - bodyTop);
      const armorCol = boss ? '#f2c94f' : armorClassColor(u.stats.armorClass);
      const teamDark = u.team === 0 ? '#12273c' : '#3a1616';
      const teamMid = u.team === 0 ? '#2f6fa8' : '#a54242';
      // Capa que cae detrás de la silueta.
      ctx.save();
      ctx.fillStyle = rgba(teamMid, 0.52);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1.1 * d;
      ctx.beginPath();
      ctx.moveTo(X - R * 0.72, bodyTop + R * 0.22);
      ctx.quadraticCurveTo(base.x - R * 1.12, base.y - bh * 0.45, base.x - R * 0.98, base.y - R * 0.02);
      ctx.lineTo(base.x + R * 0.98, base.y - R * 0.02);
      ctx.quadraticCurveTo(base.x + R * 1.12, base.y - bh * 0.45, X + R * 0.72, bodyTop + R * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // Piernas / botas.
      const legH = Math.min(bh * 0.44, R * 0.92);
      const legW = R * 0.3;
      ctx.save();
      ctx.fillStyle = '#151b22';
      roundRect(ctx, base.x - R * 0.44, base.y - legH, legW, legH + R * 0.05, 2 * d); ctx.fill();
      roundRect(ctx, base.x + R * 0.14, base.y - legH, legW, legH + R * 0.05, 2 * d); ctx.fill();
      ctx.fillStyle = armorCol;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(base.x - R * 0.4, base.y - legH + 1.4 * d, legW * 0.82, Math.max(1.2 * d, legH * 0.16));
      ctx.fillRect(base.x + R * 0.18, base.y - legH + 1.4 * d, legW * 0.82, Math.max(1.2 * d, legH * 0.16));
      ctx.restore();
      // Torso con tabardo del equipo.
      const torsoGrad = ctx.createLinearGradient(X, bodyTop, X, base.y);
      torsoGrad.addColorStop(0, teamMid);
      torsoGrad.addColorStop(1, teamDark);
      ctx.fillStyle = torsoGrad;
      ctx.beginPath();
      ctx.moveTo(X - R * 0.76, bodyTop + R * 0.28);
      ctx.quadraticCurveTo(X - R * 0.7, bodyTop + bh * 0.58, base.x - R * 0.54, base.y - legH * 0.75);
      ctx.lineTo(base.x + R * 0.54, base.y - legH * 0.75);
      ctx.quadraticCurveTo(X + R * 0.7, bodyTop + bh * 0.58, X + R * 0.76, bodyTop + R * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.46)';
      ctx.lineWidth = 1.4 * d;
      ctx.stroke();
      // Tabardo / franja de clase de armadura.
      ctx.save();
      ctx.fillStyle = armorCol;
      ctx.globalAlpha = boss ? 0.9 : 0.78;
      ctx.beginPath();
      ctx.moveTo(X - R * 0.18, bodyTop + R * 0.32);
      ctx.lineTo(X + R * 0.18, bodyTop + R * 0.32);
      ctx.lineTo(base.x + R * 0.14, base.y - legH * 0.72);
      ctx.lineTo(base.x - R * 0.14, base.y - legH * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // Cinturón.
      const beltY = base.y - legH * 0.86;
      ctx.fillStyle = 'rgba(9, 12, 16, 0.82)';
      ctx.fillRect(base.x - R * 0.55, beltY, R * 1.1, Math.max(1.6 * d, bh * 0.07));
      ctx.fillStyle = armorCol;
      ctx.fillRect(base.x - R * 0.1, beltY, R * 0.2, Math.max(1.8 * d, bh * 0.08));
      // Hombreras metálicas.
      for (const side of [-1, 1]) {
        const sx = X + side * R * 0.67;
        const sy = bodyTop + R * 0.28;
        const g = ctx.createRadialGradient(sx - R * 0.1, sy - R * 0.12, R * 0.05, sx, sy, R * 0.34);
        g.addColorStop(0, boss ? '#fff2c2' : mixColor(armorCol, '#ffffff', 0.35));
        g.addColorStop(0.55, armorCol);
        g.addColorStop(1, '#1a222b');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(sx, sy, R * 0.32, R * 0.26, side * 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.42)';
        ctx.lineWidth = 1.2 * d;
        ctx.stroke();
      }
      // Aura de jefe alrededor del torso.
      if (boss) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const bg = ctx.createLinearGradient(X, bodyTop, X, base.y);
        bg.addColorStop(0, 'rgba(255, 205, 100, 0.22)');
        bg.addColorStop(1, 'rgba(255, 205, 100, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.ellipse(X, (bodyTop + base.y) / 2, R * 1.3, bh * 0.65, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  }

  // ── Resplandores tras la ficha ───────────────────────────────────────────
  if (boss) {
    const pulse = 0.5 + 0.5 * Math.sin(now * 2.8 + seed);
    drawSoftGlow(ctx, X, cy, R * (2.25 + 0.18 * pulse), '#ffcf66', 0.20 + 0.10 * pulse);
  } else if (u.form) {
    drawSoftGlow(ctx, X, cy, R * 1.95, '#d6a6ff', 0.26 + 0.06 * Math.sin(now * 4));
  }
  if (castingType) drawSoftGlow(ctx, X, cy, R * 1.75, castColor, 0.16 + 0.08 * Math.sin(now * 9));
  if (hitPulse > 0) drawSoftGlow(ctx, X, cy, R * 1.8, '#ff9d86', hitPulse * 0.32);
  if (hpFrac < 0.3 && !boss) {
    drawSoftGlow(ctx, X, cy, R * 1.5, '#ff6b6b', 0.10 + 0.08 * Math.sin(now * 6 + seed));
  }

  // ── Ficha circular (medallón) ────────────────────────────────────────────
  ctx.save();
  ctx.fillStyle = '#060a0f';
  ctx.beginPath(); ctx.arc(X, cy, R + 3.4 * d, 0, Math.PI * 2); ctx.fill();
  // Bisel metálico.
  const bezel = ctx.createLinearGradient(X - R, cy - R, X + R, cy + R);
  bezel.addColorStop(0, boss ? '#ffe8ad' : '#d7e3f0');
  bezel.addColorStop(0.42, boss ? '#b38632' : '#6e8096');
  bezel.addColorStop(1, '#161e27');
  ctx.strokeStyle = bezel;
  ctx.lineWidth = 3.1 * d;
  ctx.beginPath(); ctx.arc(X, cy, R + 1.2 * d, 0, Math.PI * 2); ctx.stroke();

  // Interior de la ficha.
  ctx.save();
  ctx.beginPath(); ctx.arc(X, cy, R - 2.3 * d, 0, Math.PI * 2); ctx.clip();
  const bg = ctx.createLinearGradient(X, cy - R, X, cy + R);
  bg.addColorStop(0, u.team === 0 ? 'rgba(56, 124, 194, 0.72)' : 'rgba(184, 66, 66, 0.72)');
  bg.addColorStop(0.55, boss ? 'rgba(82, 58, 22, 0.9)' : 'rgba(18, 26, 36, 0.94)');
  bg.addColorStop(1, 'rgba(7, 10, 15, 0.98)');
  ctx.fillStyle = bg;
  ctx.fillRect(X - R, cy - R, R * 2, R * 2);
  // Halo interior superior.
  const innerLight = ctx.createRadialGradient(X - R * 0.32, cy - R * 0.42, R * 0.05, X, cy, R * 1.25);
  innerLight.addColorStop(0, 'rgba(255,255,255,0.16)');
  innerLight.addColorStop(0.5, 'rgba(255,255,255,0.03)');
  innerLight.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = innerLight;
  ctx.fillRect(X - R, cy - R, R * 2, R * 2);
  const bossDef = boss && u.bossId ? dataset.bosses[u.bossId] : undefined;
  const art = bossDef ? bossArt(bossDef.icon) : weaponArt(u.build.weapon);
  if (art) {
    if (bossDef) {
      const size = R * 2.05;
      ctx.drawImage(art, X - size / 2, cy - size / 2 - R * 0.02, size, size);
    } else {
      const size = R * 1.88;
      ctx.drawImage(art, X - size / 2, cy - size / 2 - R * 0.04, size, size);
    }
  } else {
    const branch = items.weapons[u.build.weapon]?.branch ?? '';
    const glyph = boss ? '♛' : (BRANCH_GLYPH[branch] ?? '✦');
    ctx.fillStyle = boss ? '#ffd77a' : '#f4efe0';
    ctx.font = `${Math.round(R * (boss ? 1.15 : 1.0))}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, X, cy + R * 0.03);
  }
  // Sombreado inferior y flash de impacto.
  const shade = ctx.createLinearGradient(X, cy + R * 0.1, X, cy + R);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, u.team === 0 ? 'rgba(10, 32, 58, 0.68)' : 'rgba(58, 12, 12, 0.68)');
  ctx.fillStyle = shade;
  ctx.fillRect(X - R, cy, R * 2, R);
  if (hitPulse > 0) {
    ctx.fillStyle = rgba('#ffe1cf', hitPulse * 0.52);
    ctx.fillRect(X - R, cy - R, R * 2, R * 2);
  }
  ctx.restore();

  // Anillo del equipo / jefe.
  ctx.strokeStyle = boss ? '#f6cb62' : teamColor;
  ctx.lineWidth = (boss ? 3.4 : 2.3) * d;
  ctx.beginPath(); ctx.arc(X, cy, R + (boss ? 3.4 : 1.8) * d, 0, Math.PI * 2); ctx.stroke();
  if (boss) {
    ctx.strokeStyle = rgba('#ffe9b0', 0.55 + 0.25 * Math.sin(now * 3));
    ctx.lineWidth = 1.2 * d;
    ctx.beginPath(); ctx.arc(X, cy, R + 6.2 * d, 0, Math.PI * 2); ctx.stroke();
  }
  // Reflejo superior.
  ctx.strokeStyle = 'rgba(255,255,255,0.30)';
  ctx.lineWidth = 1.3 * d;
  ctx.beginPath(); ctx.arc(X, cy, R - 3.2 * d, Math.PI * 1.06, Math.PI * 1.94); ctx.stroke();

  // Gema de clase de armadura.
  ctx.fillStyle = '#070b10';
  ctx.beginPath(); ctx.arc(X + R * 0.72, cy + R * 0.72, 4 * d, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = boss ? '#ffd77a' : armorClassColor(u.stats.armorClass);
  ctx.beginPath(); ctx.arc(X + R * 0.72, cy + R * 0.72, 2.6 * d, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 0.8 * d;
  ctx.beginPath(); ctx.arc(X + R * 0.72, cy + R * 0.72, 2.6 * d, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();

  // Insignia de mano secundaria (si lleva).
  if (!boss && u.build.offhand) {
    const ox = X - R * 0.74, oy = cy + R * 0.72;
    const orr = Math.max(7.5 * d, R * 0.36);
    ctx.fillStyle = '#070b10';
    ctx.beginPath(); ctx.arc(ox, oy, orr + 1.4 * d, 0, Math.PI * 2); ctx.fill();
    const offArt = weaponArt(u.build.offhand);
    ctx.save();
    ctx.beginPath(); ctx.arc(ox, oy, orr, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = u.team === 0 ? '#1a3958' : '#5a2121';
    ctx.fillRect(ox - orr, oy - orr, orr * 2, orr * 2);
    if (offArt) ctx.drawImage(offArt, ox - orr, oy - orr, orr * 2, orr * 2);
    else { ctx.fillStyle = '#ffe6b0'; ctx.font = `${Math.round(orr * 1.2)}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('⬟', ox, oy); }
    ctx.restore();
    ctx.strokeStyle = rgba(teamColor, 0.85);
    ctx.lineWidth = 1.3 * d;
    ctx.beginPath(); ctx.arc(ox, oy, orr, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();

  // Auras de estado (escudo, aturdimiento, ralentización, casteo/canalización).
  drawStatusAuras(
    ctx, X, cy, R, R,
    u.statuses.map((st) => ({ kind: st.kind, ccType: st.ccType, remaining: st.remaining })),
    now, shield, d, castingType, castColor,
  );

  // Forma de cambiaformas: destellos violetas orbitando.
  if (u.form) {
    for (let i = 0; i < 3; i++) {
      const a = now * 2.2 + i * (Math.PI * 2 / 3);
      drawStar(ctx, X + Math.cos(a) * R * 1.1, cy + Math.sin(a) * R * 0.95, 3.2 * d, '#e6c8ff', 0.65, a);
    }
  }

  // ── Barras de salud / energía / casteo ───────────────────────────────────
  const bw = Math.max(30 * d, proj.px(boss ? 1.7 : 0.98));
  const bh = Math.max(5 * d, proj.px(0.14));
  const bx = X - bw / 2;
  const by = cy - R - bh - 12 * d;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 6 * d;
  ctx.fillStyle = 'rgba(5, 8, 11, 0.88)';
  roundRect(ctx, bx - 2.4 * d, by - 2.4 * d, bw + 4.8 * d, bh + 4.8 * d, 4.2 * d); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = boss ? 'rgba(255, 214, 128, 0.45)' : 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1 * d;
  roundRect(ctx, bx - 2.4 * d, by - 2.4 * d, bw + 4.8 * d, bh + 4.8 * d, 4.2 * d); ctx.stroke();
  ctx.fillStyle = '#151d26';
  roundRect(ctx, bx, by, bw, bh, 2.6 * d); ctx.fill();
  const hpGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  if (u.team === 0) {
    hpGrad.addColorStop(0, hpFrac > 0.25 ? '#2f86e6' : '#d8704a');
    hpGrad.addColorStop(0.55, hpFrac > 0.25 ? '#58b3ff' : '#ff9d73');
    hpGrad.addColorStop(1, hpFrac > 0.25 ? '#9cd6ff' : '#ffbe9d');
  } else {
    hpGrad.addColorStop(0, hpFrac > 0.25 ? '#e66161' : '#e86a6a');
    hpGrad.addColorStop(0.55, hpFrac > 0.25 ? '#ff8585' : '#f08080');
    hpGrad.addColorStop(1, hpFrac > 0.25 ? '#ffbcbc' : '#c85a5a');
  }
  ctx.fillStyle = hpGrad;
  if (hpFrac > 0) { roundRect(ctx, bx, by, Math.max(0.001, bw * hpFrac), bh, 2.6 * d); ctx.fill(); }
  // Brillo superior de la barra.
  if (hpFrac > 0.02) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, bx + 1 * d, by + 0.8 * d, Math.max(0.001, bw * hpFrac - 2 * d), Math.max(1 * d, bh * 0.26), 1.2 * d); ctx.fill();
  }
  if (shield > 0) {
    const sw = Math.min(bw, bw * Math.min(1, shield / maxHp));
    ctx.fillStyle = 'rgba(158, 224, 255, 0.96)';
    roundRect(ctx, bx, by - 3.4 * d, sw, 1.8 * d, 1 * d); ctx.fill();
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
    ctx.shadowColor = ch ? 'rgba(127,216,255,0.7)' : 'rgba(255,209,102,0.7)';
    ctx.shadowBlur = 5 * d;
    roundRect(ctx, X - cwBar / 2, byCast + 1.5 * d, Math.max(0.001, cwBar * frac), ch ? 6 * d : 4 * d, 2 * d); ctx.fill();
    ctx.shadowBlur = 0;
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
  if (active || hovered || boss) {
    const rawName = boss ? u.build.name ?? 'Jefe' : u.form ? u.form.name.es : (u.build.name ?? items.weapons[u.build.weapon]?.names.es ?? u.build.weapon);
    const nm = boss ? rawName.slice(0, 26) : u.form ? rawName : (rawName.includes('—') ? rawName.split('—')[0].trim() : rawName.slice(0, 22));
    ctx.font = `600 ${Math.max(10 * d, proj.px(boss ? 0.36 : 0.32))}px "Inter Variable", Inter, system-ui, sans-serif`;
    const tw = ctx.measureText(nm).width + 12 * d;
    const nx = Math.max(6 * d, Math.min(ctx.canvas.width - tw - 6 * d, X - tw / 2));
    const labelBase = isIso ? Math.max(cy + R + 2 * d, base.y + 5 * d) : cy + R + 4 * d;
    const ny = Math.min(ctx.canvas.height - 20 * d, labelBase);
    ctx.fillStyle = boss ? 'rgba(22, 17, 8, 0.9)' : 'rgba(8, 12, 17, 0.86)';
    roundRect(ctx, nx, ny, tw, 16 * d, 5 * d); ctx.fill();
    ctx.strokeStyle = boss ? 'rgba(246, 203, 98, 0.65)' : active ? 'rgba(255, 225, 161, 0.65)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1 * d;
    roundRect(ctx, nx, ny, tw, 16 * d, 5 * d); ctx.stroke();
    ctx.fillStyle = boss ? '#ffe6ad' : active ? '#fff3d8' : '#e2e9f1';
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
