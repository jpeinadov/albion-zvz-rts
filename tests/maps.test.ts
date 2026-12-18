import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/engine/maps';
import { presetTeam } from '../src/engine/presets';
import { World } from '../src/engine/world';
import { dist } from '../src/engine/util';

describe('battle maps', () => {
  it('ships three unique maps with obstacles inside the playable bounds', () => {
    expect(MAPS.length).toBeGreaterThanOrEqual(3);
    expect(new Set(MAPS.map((m) => m.id)).size).toBe(MAPS.length);
    for (const m of MAPS) {
      expect(m.width).toBeGreaterThan(20);
      expect(m.height).toBeGreaterThan(16);
      for (const o of m.obstacles) {
        expect(o.x - o.r).toBeGreaterThan(0.5);
        expect(o.x + o.r).toBeLessThan(m.width - 0.5);
        expect(o.y - o.r).toBeGreaterThan(0.5);
        expect(o.y + o.r).toBeLessThan(m.height - 0.5);
      }
    }
  });

  it('spawns every 5v5 and 20v20 team without overlapping obstacles on every map', () => {
    for (const m of MAPS) {
      for (const mode of ['5v5', '20v20'] as const) {
        const w = new World({ mode, mapId: m.id, seed: 1, teams: { a: presetTeam(mode, 'a'), b: presetTeam(mode, 'b') } });
        expect(w.units.length).toBe(mode === '5v5' ? 10 : 40);
        for (const u of w.units) {
          for (const o of m.obstacles) {
            expect(dist(u.pos, o), m.id + ' ' + u.id + ' vs obstacle ' + o.x + ',' + o.y).toBeGreaterThan(o.r + u.radius - 0.02);
          }
          expect(u.pos.x).toBeGreaterThan(0.5);
          expect(u.pos.x).toBeLessThan(m.width - 0.5);
        }
      }
    }
  });
});
