import { describe, expect, it } from 'vitest';
import {
  buildProjection, clampPan, clampZoom, DEFAULT_BATTLE_VIEW, MAX_ZOOM, MIN_ZOOM, normalizeYaw,
  panViewByScreen, zoomViewAt, type BattleView,
} from '../src/ui/camera';

const W = 38, H = 26, CW = 1200, CH = 800;

function iso(isoYaw: number, zoom = 1, panX = 0, panY = 0): BattleView {
  return { mode: 'iso', isoYaw, zoom, panX, panY };
}

function close(a: number, b: number, eps = 1e-6) {
  expect(Math.abs(a - b)).toBeLessThan(eps);
}

describe('cámara de batalla: proyección cenital e isométrica', () => {
  it('la vista cenital es una proyección ortográfica centrada y sin rotación', () => {
    const p = buildProjection(DEFAULT_BATTLE_VIEW, W, H, CW, CH, 1);
    close(p.centerX, CW / 2, 1e-6);
    close(p.centerY, CH / 2, 1e-6);
    close(p.sinElev, 1);
    close(p.cosElev, 0);
    const c = p.project(W / 2, H / 2);
    close(c.x, CW / 2);
    close(c.y, CH / 2);
    // En cenital, un desplazamiento en x solo mueve la pantalla en x y viceversa.
    const q = p.project(W / 2 + 3, H / 2 - 2);
    close(q.x - c.x, 3 * p.scale);
    close(q.y - c.y, -2 * p.scale);
    // En cenital no hay levantamiento vertical.
    expect(p.lift(2.5)).toBe(0);
  });

  it('la vista isométrica comprime el eje de profundidad, levanta las alturas y respeta el encaje', () => {
    const p = buildProjection(iso(45), W, H, CW, CH, 1);
    expect(p.mode).toBe('iso');
    expect(p.cosElev).toBeGreaterThan(0.5);
    expect(p.lift(2)).toBeGreaterThan(0);
    // Un punto elevado comparte x con su base y sube en pantalla.
    const base = p.project(22, 14, 0);
    const top = p.project(22, 14, 2);
    close(top.x, base.x);
    close(top.y, base.y - p.lift(2));
    // Todas las esquinas del mapa quedan dentro del lienzo.
    for (const [x, y] of [[0, 0], [W, 0], [W, H], [0, H]] as const) {
      const pt = p.project(x, y);
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(CW);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(CH);
    }
    // El centro del mapa se proyecta cerca del centro del lienzo (ajustado por el margen de altura).
    const center = p.project(W / 2, H / 2);
    expect(Math.abs(center.x - CW / 2)).toBeLessThan(1);
    expect(Math.abs(center.y - CH / 2)).toBeLessThan(80);
  });

  it('project y toWorld son inversas sobre el plano del suelo con giro, zoom y pan', () => {
    for (const yaw of [0, 17, 45, 135, 287]) {
      for (const zoom of [MIN_ZOOM, 1, 1.5, MAX_ZOOM]) {
        for (const [panX, panY] of [[0, 0], [5, -4], [-8, 6]] as const) {
          const p = buildProjection(iso(yaw, zoom, panX, panY), W, H, CW, CH, 2);
          for (const [x, y] of [[0, 0], [W, H], [12.5, 7.25], [22, 14], [5, 20]] as const) {
            const s = p.project(x, y);
            const w = p.toWorld(s.x, s.y);
            close(w.x, x, 1e-6);
            close(w.y, y, 1e-6);
          }
        }
      }
    }
  });

  it('applyGround coincide con project para puntos del suelo', () => {
    const p = buildProjection(iso(63, 1.2, 4, -3), W, H, CW, CH, 2);
    const pts = [[0, 0], [W, 0], [W, H], [0, H], [10, 22]];
    const flat = {
      transform(a: number, b: number, c: number, d: number, e: number, f: number) {
        for (const [x, y] of pts) {
          const sx = a * x + c * y + e;
          const sy = b * x + d * y + f;
          const q = p.project(x, y);
          close(sx, q.x, 1e-6);
          close(sy, q.y, 1e-6);
        }
      },
    };
    p.applyGround(flat as unknown as CanvasRenderingContext2D);
  });

  it('la profundidad ordena de atrás hacia delante según la cámara', () => {
    const p = buildProjection(iso(45), W, H, CW, CH, 1);
    // Con yaw 45°, (1,1) es más profundo que (0,0); con yaw 0 manda la y.
    expect(p.depth(30, 20)).toBeGreaterThan(p.depth(10, 5));
    const top = buildProjection(DEFAULT_BATTLE_VIEW, W, H, CW, CH, 1);
    expect(top.depth(10, 20)).toBeGreaterThan(top.depth(30, 5));
    expect(top.depth(10, 20)).toBeCloseTo(20 - H / 2, 6);
  });

  it('el pan mueve el foco de la cámara y se limita al mapa', () => {
    const base = buildProjection(DEFAULT_BATTLE_VIEW, W, H, CW, CH, 1);
    const panned = buildProjection({ ...DEFAULT_BATTLE_VIEW, panX: 6, panY: -4 }, W, H, CW, CH, 1);
    // Desplazar el foco 6 m a la derecha mueve el mapa 6*escala a la izquierda.
    const c0 = base.project(W / 2, H / 2);
    const c1 = panned.project(W / 2, H / 2);
    close(c1.x - c0.x, -6 * base.scale);
    close(c1.y - c0.y, 4 * base.scale);
    // El foco se mantiene dentro del mapa.
    const clamped = clampPan({ ...DEFAULT_BATTLE_VIEW, panX: 999, panY: -999 }, W, H);
    close(clamped.panX, W / 2);
    close(clamped.panY, -H / 2);
    const outOfBounds = buildProjection({ ...DEFAULT_BATTLE_VIEW, panX: 999, panY: 0 }, W, H, CW, CH, 1);
    close(outOfBounds.focusX, W, 1e-6);
  });

  it('el zoom hacia el cursor mantiene el punto del mapa bajo el ratón', () => {
    const view = iso(45, 1, 3, -2);
    const sx = CW * 0.7, sy = CH * 0.65;
    const before = buildProjection(view, W, H, CW, CH, 1);
    const w0 = before.toWorld(sx, sy);
    const zoomed = zoomViewAt(view, W, H, 2.2, sx, sy, CW, CH, 1);
    const after = buildProjection(zoomed, W, H, CW, CH, 1);
    const w1 = after.toWorld(sx, sy);
    close(w1.x, w0.x, 1e-6);
    close(w1.y, w0.y, 1e-6);
    expect(zoomed.zoom).toBe(2.2);
    // El zoom se limita al rango permitido.
    expect(zoomViewAt(view, W, H, 99, sx, sy, CW, CH, 1).zoom).toBe(MAX_ZOOM);
    expect(zoomViewAt(view, W, H, 0.01, sx, sy, CW, CH, 1).zoom).toBe(MIN_ZOOM);
  });

  it('desplaza la cámara con las flechas en la dirección de la pantalla', () => {
    // En cenital, pulsar derecha mueve el foco hacia +X (el contenido se desplaza a la izquierda).
    const right = panViewByScreen(DEFAULT_BATTLE_VIEW, W, H, CW * 0.1, 0, CW, CH, 1);
    expect(right.panX).toBeGreaterThan(0.5);
    expect(right.panY).toBeCloseTo(0, 5);
    const down = panViewByScreen(DEFAULT_BATTLE_VIEW, W, H, 0, CH * 0.1, CW, CH, 1);
    expect(down.panY).toBeGreaterThan(0.5);
    const left = panViewByScreen(DEFAULT_BATTLE_VIEW, W, H, -CW * 0.1, 0, CW, CH, 1);
    expect(left.panX).toBeLessThan(-0.5);
    // En isométrico el desplazamiento se hace en el plano girado, pero siempre se mueve el foco.
    const isoView = iso(45);
    const isoRight = panViewByScreen(isoView, W, H, CW * 0.1, 0, CW, CH, 1);
    expect(Math.hypot(isoRight.panX, isoRight.panY)).toBeGreaterThan(0.5);
    // No se sale de los límites del mapa aunque se pulse muchas veces.
    let v = isoView;
    for (let i = 0; i < 100; i++) v = panViewByScreen(v, W, H, CW * 0.2, 0, CW, CH, 1);
    expect(v.panX).toBeLessThanOrEqual(W / 2 + 1e-9);
  });

  it('normaliza el giro y limita el zoom', () => {
    expect(normalizeYaw(0)).toBe(0);
    expect(normalizeYaw(360)).toBe(0);
    expect(normalizeYaw(-45)).toBe(315);
    expect(normalizeYaw(765)).toBe(45);
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(clampZoom(1.234)).toBe(1.23);
  });
});
