import { describe, expect, it } from 'vitest';
import {
  buildProjection, clampZoom, DEFAULT_BATTLE_VIEW, MAX_ZOOM, MIN_ZOOM, normalizeYaw,
  type BattleView,
} from '../src/ui/camera';

const W = 38, H = 26, CW = 1200, CH = 800;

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
    const view: BattleView = { mode: 'iso', isoYaw: 45, zoom: 1 };
    const p = buildProjection(view, W, H, CW, CH, 1);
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

  it('project y toWorld son inversas sobre el plano del suelo con giro y zoom', () => {
    for (const yaw of [0, 17, 45, 135, 287]) {
      for (const zoom of [MIN_ZOOM, 1, 1.5]) {
        const p = buildProjection({ mode: 'iso', isoYaw: yaw, zoom }, W, H, CW, CH, 2);
        for (const [x, y] of [[0, 0], [W, H], [12.5, 7.25], [22, 14], [5, 20]] as const) {
          const s = p.project(x, y);
          const w = p.toWorld(s.x, s.y);
          close(w.x, x, 1e-6);
          close(w.y, y, 1e-6);
        }
      }
    }
  });

  it('applyGround coincide con project para puntos del suelo', () => {
    const p = buildProjection({ mode: 'iso', isoYaw: 63, zoom: 1.2 }, W, H, CW, CH, 2);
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
    const p = buildProjection({ mode: 'iso', isoYaw: 45, zoom: 1 }, W, H, CW, CH, 1);
    // Con yaw 45°, (1,1) es más profundo que (0,0); con yaw 0 manda la y.
    expect(p.depth(30, 20)).toBeGreaterThan(p.depth(10, 5));
    const top = buildProjection(DEFAULT_BATTLE_VIEW, W, H, CW, CH, 1);
    expect(top.depth(10, 20)).toBeGreaterThan(top.depth(30, 5));
    expect(top.depth(10, 20)).toBeCloseTo(20 - H / 2, 6);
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
