import { describe, expect, it } from 'vitest';
import { communityBuilds, communityComps, communityData, filterCommunityBuilds } from '../src/data/community';
import { validateBuild } from '../src/engine/builds';
import { dataset } from '../src/data';

describe('builds comunitarias de Albion Builds · Muspelmheim', () => {
  it('incluye la fuente, el enlace y todas las builds adaptadas a T7 son válidas', () => {
    expect(communityData.source.page).toBe('https://xescugc.github.io/albion-builds/');
    expect(communityData.source.repository).toBe('https://github.com/xescugc/albion-builds');
    expect(communityData.source.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(communityComps.length).toBeGreaterThanOrEqual(15);
    expect(communityBuilds.length).toBe(communityData.stats.builds);
    expect(communityBuilds.length).toBeGreaterThan(200);
    const invalid: string[] = [];
    for (const entry of communityBuilds) {
      const errors = validateBuild(entry.build).filter((i) => i.level === 'error');
      if (errors.length) invalid.push(entry.id + ': ' + errors[0].message);
      expect(entry.build.weapon.startsWith('T7_')).toBe(true);
    }
    expect(invalid).toEqual([]);
    // Todos los hechizos equipados existen en el dataset y ninguno es No soportado.
    for (const entry of communityBuilds) {
      for (const sid of Object.values(entry.build.abilities)) {
        if (sid) expect(!!dataset.spells[sid] && dataset.spells[sid].support !== 'unsupported').toBe(true);
      }
    }
  });

  it('filtra por texto, composición, contenido y categoría', () => {
    const comp = communityComps[0];
    const byComp = filterCommunityBuilds(communityBuilds, { compId: comp.id });
    expect(byComp.length).toBe(comp.builds.length);
    expect(byComp.every((b) => b.compId === comp.id)).toBe(true);
    const byContent = filterCommunityBuilds(communityBuilds, { content: 'zvz' });
    expect(byContent.length).toBeGreaterThan(0);
    expect(byContent.every((b) => b.content === 'zvz')).toBe(true);
    const byCategory = filterCommunityBuilds(communityBuilds, { category: 'healer' });
    expect(byCategory.length).toBeGreaterThan(0);
    expect(byCategory.every((b) => b.category === 'healer')).toBe(true);
    const found = filterCommunityBuilds(communityBuilds, { query: 'patas de oso' });
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((b) => /patas de oso/i.test(b.build.name + ' ' + b.role + ' ' + b.adaptations.join(' ')))).toBe(true);
    const combined = filterCommunityBuilds(communityBuilds, { compId: comp.id, category: 'dps', query: 'dps' });
    expect(combined.every((b) => b.compId === comp.id && b.category === 'dps')).toBe(true);
  });
});
