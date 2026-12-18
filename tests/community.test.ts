import { describe, expect, it } from 'vitest';
import { communityBuilds, communityComps, communityData, communityCompTeam, filterCommunityBuilds } from '../src/data/community';
import { validateBuild } from '../src/engine/builds';
import { presetTeam } from '../src/engine/presets';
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

  it('adapta una composición comunitaria a un equipo de 5/10/20 ranuras y completa con la plantilla ZvZ', () => {
    // Composición grande: se recortan las primeras ranuras.
    const big = communityComps.find((c) => c.buildCount > 20)!;
    expect(big).toBeTruthy();
    const fallback5 = presetTeam('5v5', 'a');
    const fit5 = communityCompTeam(big, 5, fallback5);
    expect(fit5.builds.length).toBe(5);
    expect(fit5.truncated).toBe(true);
    expect(fit5.filled).toBe(0);
    expect(fit5.builds.every((b) => validateBuild(b).every((i) => i.level !== 'error'))).toBe(true);
    expect(fit5.builds[0].weapon).toBe(big.builds[0].build.weapon);
    expect(fit5.builds[0]).not.toBe(big.builds[0].build); // copia, no referencia compartida

    // Composición pequeña: se completa con el fallback sin mutar la plantilla.
    const small = communityComps.find((c) => c.buildCount < 5)!;
    expect(small).toBeTruthy();
    const fitSmall = communityCompTeam(small, 5, fallback5);
    expect(fitSmall.builds.length).toBe(5);
    expect(fitSmall.truncated).toBe(false);
    expect(fitSmall.filled).toBe(5 - small.buildCount);
    expect(fitSmall.builds.slice(0, small.buildCount).every((b, i) => b.weapon === small.builds[i].build.weapon)).toBe(true);
    expect(fitSmall.builds.every((b) => validateBuild(b).every((i) => i.level !== 'error'))).toBe(true);
    expect(new Set(fitSmall.builds.map((b) => b.weapon + '|' + b.abilities.q)).size).toBeGreaterThanOrEqual(small.buildCount);

    // Tamaños 10v10 y 20v20 con la composición ZvZ de 35 builds.
    for (const [mode, side] of [['10v10', 'a'], ['20v20', 'a']] as const) {
      const fit = communityCompTeam(big, mode === '10v10' ? 10 : 20, presetTeam(mode, side));
      expect(fit.builds.length).toBe(mode === '10v10' ? 10 : 20);
      expect(fit.builds.every((b) => validateBuild(b).every((i) => i.level !== 'error'))).toBe(true);
    }
  });
});
