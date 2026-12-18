/**
 * Cámara de la vista de batalla.
 *
 * Proyección ortográfica 2.5D sobre el plano del suelo:
 *  - modo `top`: vista cenital clásica (90° de elevación, sin rotación).
 *  - modo `iso`: vista inclinada (elevación fija) con giro horizontal (`isoYaw`)
 *    y zoom común. El plano del suelo se transforma con una matriz afín, de modo
 *    que círculos, conos y líneas se proyectan como elipses/áreas coherentes,
 *    mientras que unidades y obstáculos se dibujan como «billboards» verticales.
 */

export type CameraMode = 'top' | 'iso';

export interface BattleView {
  mode: CameraMode;
  /** Giro horizontal de la cámara en grados (se ignora en vista cenital). */
  isoYaw: number;
  /** Factor de zoom respecto al encaje automático del mapa. */
  zoom: number;
  /** Desplazamiento de la cámara respecto al centro del mapa, en metros de mundo. */
  panX: number;
  panY: number;
}

export const DEFAULT_BATTLE_VIEW: BattleView = { mode: 'top', isoYaw: 45, zoom: 1, panX: 0, panY: 0 };
export const ISO_ELEVATION_DEG = 36;
export const MIN_ZOOM = 0.45;
export const MAX_ZOOM = 3.5;
export const ZOOM_STEP = 1.2;
export const WHEEL_ZOOM_SPEED = 0.0015;
export const ROTATE_STEP_DEG = 45;

export interface Point {
  x: number;
  y: number;
}

export function normalizeYaw(deg: number): number {
  const n = deg % 360;
  return n < 0 ? n + 360 : n;
}

export function clampZoom(z: number): number {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  return Math.round(clamped * 100) / 100;
}

/** Mantiene el foco de la cámara dentro del mapa (para que no se pueda perder). */
export function clampPan(view: BattleView, mapW: number, mapH: number): BattleView {
  const focusX = Math.max(0, Math.min(mapW, mapW / 2 + (view.panX || 0)));
  const focusY = Math.max(0, Math.min(mapH, mapH / 2 + (view.panY || 0)));
  return { ...view, panX: focusX - mapW / 2, panY: focusY - mapH / 2 };
}

export function panViewBy(view: BattleView, dx: number, dy: number, mapW: number, mapH: number): BattleView {
  return clampPan({ ...view, panX: (view.panX || 0) + dx, panY: (view.panY || 0) + dy }, mapW, mapH);
}

/**
 * Desplaza la cámara una cantidad de píxeles de pantalla (`dxPx`, `dyPx`):
 * el contenido se mueve en sentido contrario, como si arrastras la vista.
 * Se usa para las flechas del teclado.
 */
export function panViewByScreen(
  view: BattleView, mapW: number, mapH: number, dxPx: number, dyPx: number, cw: number, ch: number, dpr = 1,
): BattleView {
  const proj = buildProjection(view, mapW, mapH, cw, ch, dpr);
  const center = proj.toWorld(cw / 2, ch / 2);
  const shifted = proj.toWorld(cw / 2 + dxPx, ch / 2 + dyPx);
  return panViewBy(view, shifted.x - center.x, shifted.y - center.y, mapW, mapH);
}

export interface Projection {
  mode: CameraMode;
  /** Píxeles de dispositivo por metro sobre el plano del suelo (ya con zoom). */
  scale: number;
  /** Píxeles de dispositivo por metro de altura (levantamiento vertical). */
  heightScale: number;
  /** Relación de compresión vertical del plano del suelo (1 en cenital). */
  groundRatio: number;
  sinYaw: number;
  cosYaw: number;
  sinElev: number;
  cosElev: number;
  centerX: number;
  centerY: number;
  mapCX: number;
  mapCY: number;
  focusX: number;
  focusY: number;
  /** Proyecta un punto del mundo (x, y) a `z` metros de altura. */
  project: (x: number, y: number, z?: number) => Point;
  /** Inversa sobre el plano del suelo (z = 0): de píxeles de dispositivo a mundo. */
  toWorld: (sx: number, sy: number) => Point;
  /** Aplica al contexto la transformación de metros de suelo a píxeles. */
  applyGround: (ctx: CanvasRenderingContext2D) => void;
  /** Píxeles que se eleva en pantalla una altura de `z` metros. */
  lift: (z: number) => number;
  /** Radio del suelo en píxeles horizontales. */
  px: (meters: number) => number;
  /** Convierte una longitud en píxeles de dispositivo a metros de suelo. */
  meters: (devicePx: number) => number;
  /** Profundidad de cámara (mayor = más cerca de la cámara). */
  depth: (x: number, y: number) => number;
}

/**
 * Construye la proyección encajando el mapa completo (con margen para la altura
 * de unidades/jefes) dentro del lienzo.
 */
export function buildProjection(
  view: BattleView,
  mapW: number,
  mapH: number,
  cw: number,
  ch: number,
  dpr = 1,
  paddingCss = 8,
  maxLiftMeters = 3.8,
): Projection {
  const mode = view.mode;
  const yaw = mode === 'iso' ? normalizeYaw(view.isoYaw) * (Math.PI / 180) : 0;
  const elevDeg = mode === 'iso' ? ISO_ELEVATION_DEG : 90;
  const elev = elevDeg * (Math.PI / 180);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinElev = mode === 'iso' ? Math.sin(elev) : 1;
  const cosElev = mode === 'iso' ? Math.cos(elev) : 0;
  const zoom = clampZoom(view.zoom);
  const mapCX = mapW / 2;
  const mapCY = mapH / 2;

  // Esquinas del mapa relativas al centro, a escala 1.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of [[0, 0], [mapW, 0], [mapW, mapH], [0, mapH]] as const) {
    const dx = x - mapCX;
    const dy = y - mapCY;
    const rx = dx * cosYaw - dy * sinYaw;
    const ry = dx * sinYaw + dy * cosYaw;
    const gy = ry * sinElev;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (gy < minY) minY = gy;
    if (gy > maxY) maxY = gy;
  }
  const groundW = Math.max(0.001, maxX - minX);
  const groundH = Math.max(0.001, maxY - minY);
  const liftReserve = mode === 'iso' ? maxLiftMeters * cosElev : 0;
  const pad = paddingCss * dpr;
  const availW = Math.max(1, cw - pad * 2);
  const availH = Math.max(1, ch - pad * 2);
  const scale = Math.max(1e-6, Math.min(availW / groundW, availH / (groundH + liftReserve)) * zoom);

  const centerX = cw / 2 - ((minX + maxX) / 2) * scale;
  const centerY = ch / 2 - ((minY + maxY) / 2) * scale + (liftReserve * scale) / 2;

  // Foco actual de la cámara (centro del mapa + desplazamiento), acotado al mapa.
  const focusX = Math.max(0, Math.min(mapW, mapCX + (view.panX || 0)));
  const focusY = Math.max(0, Math.min(mapH, mapCY + (view.panY || 0)));

  // Matriz afín del plano del suelo: [a c e; b d f]. El foco se coloca en el
  // centro de encaje (centerX/centerY) y el mapa se desplaza respecto a él.
  const a = cosYaw * scale;
  const b = sinYaw * scale * sinElev;
  const c = -sinYaw * scale;
  const d = cosYaw * scale * sinElev;
  const e = centerX - focusX * a - focusY * c;
  const f = centerY - focusX * b - focusY * d;
  const det = a * d - b * c;
  const heightScale = scale * cosElev;

  const project = (x: number, y: number, z = 0): Point => ({
    x: e + a * x + c * y,
    y: f + b * x + d * y - z * heightScale,
  });

  const toWorld = (sx: number, sy: number): Point => {
    const u = sx - e;
    const v = sy - f;
    return { x: (d * u - c * v) / det, y: (-b * u + a * v) / det };
  };

  return {
    mode,
    scale,
    heightScale,
    groundRatio: sinElev,
    sinYaw,
    cosYaw,
    sinElev,
    cosElev,
    centerX,
    centerY,
    mapCX,
    mapCY,
    focusX,
    focusY,
    project,
    toWorld,
    applyGround: (ctx: CanvasRenderingContext2D) => {
      ctx.transform(a, b, c, d, e, f);
    },
    lift: (z: number) => z * heightScale,
    px: (meters: number) => meters * scale,
    meters: (devicePx: number) => devicePx / scale,
    depth: (x: number, y: number) => (x - focusX) * sinYaw + (y - focusY) * cosYaw,
  };
}

/**
 * Cambia el zoom manteniendo fijo el punto del mapa que hay bajo el cursor
 * (`sx`, `sy` en píxeles de dispositivo). Ajusta el pan para conseguirlo.
 */
export function zoomViewAt(
  view: BattleView,
  mapW: number,
  mapH: number,
  nextZoom: number,
  sx: number,
  sy: number,
  cw: number,
  ch: number,
  dpr = 1,
): BattleView {
  const zoom = clampZoom(nextZoom);
  if (Math.abs(zoom - view.zoom) < 1e-4) return clampPan(view, mapW, mapH);
  const oldProj = buildProjection(view, mapW, mapH, cw, ch, dpr);
  const w = oldProj.toWorld(sx, sy);
  const trial: BattleView = { ...view, zoom };
  const newProj = buildProjection(trial, mapW, mapH, cw, ch, dpr);
  const cursorWorldNew = newProj.toWorld(sx, sy);
  return clampPan({
    ...trial,
    panX: (view.panX || 0) + (w.x - cursorWorldNew.x),
    panY: (view.panY || 0) + (w.y - cursorWorldNew.y),
  }, mapW, mapH);
}
