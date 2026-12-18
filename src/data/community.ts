import raw from '../../data/generated/community-builds.json';
import type { Build } from '../engine/types';

export interface CommunityBuildEntry {
  id: string;
  sourceIndex: number;
  role: string;
  category: string;
  categoryLabel: string;
  tree: string;
  notes: string;
  adaptations: string[];
  build: Build;
  errors?: string[];
  source?: { original?: Record<string, string | null>; spells?: unknown; swaps?: string[]; party?: number[] | null };
}

export interface CommunityComp {
  id: string;
  name: string;
  content: string;
  contentLabel: string;
  style: string;
  notes: string;
  buildCount: number;
  builds: CommunityBuildEntry[];
}

export interface CommunityData {
  source: {
    name: string;
    page: string;
    repository: string;
    commit: string;
    file: string;
    rawSha256: string;
    sourceUpdated: string | null;
    importedAt: string;
    note: string;
  };
  stats: { comps: number; builds: number; buildsWithoutErrors: number; itemSubstitutions: number };
  comps: CommunityComp[];
}

export const communityData = raw as unknown as CommunityData;
export const communitySource = communityData.source;
export const communityComps = communityData.comps;

export interface CommunityFlatBuild extends CommunityBuildEntry {
  compId: string;
  compName: string;
  content: string;
  contentLabel: string;
  style: string;
}

export const communityBuilds: CommunityFlatBuild[] = communityComps.flatMap((comp) =>
  comp.builds.map((b) => ({
    ...b,
    compId: comp.id,
    compName: comp.name,
    content: comp.content,
    contentLabel: comp.contentLabel,
    style: comp.style,
  })),
);

export const communityCategories: Array<{ id: string; label: string }> = Array.from(
  new Map(communityBuilds.map((b) => [b.category, b.categoryLabel])).entries(),
).map(([id, label]) => ({ id, label }));

export const communityContents: Array<{ id: string; label: string }> = Array.from(
  new Map(communityBuilds.map((b) => [b.content, b.contentLabel])).entries(),
).map(([id, label]) => ({ id, label }));

function normalizeSearch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Filtra las builds comunitarias por texto, composición, contenido y categoría. */
export function filterCommunityBuilds(
  builds: CommunityFlatBuild[],
  opts: { query?: string; compId?: string; content?: string; category?: string; weaponName?: (id: string) => string },
): CommunityFlatBuild[] {
  const q = normalizeSearch(opts.query || '').trim();
  return builds.filter((b) => {
    if (opts.compId && b.compId !== opts.compId) return false;
    if (opts.content && b.content !== opts.content) return false;
    if (opts.category && b.category !== opts.category) return false;
    if (!q) return true;
    const weapon = opts.weaponName ? opts.weaponName(b.build.weapon) : b.build.weapon;
    const hay = normalizeSearch([b.role, b.build.name, b.categoryLabel, b.tree, b.compName, b.contentLabel, weapon, b.build.weapon, ...b.adaptations].join(' '));
    return q.split(/\s+/).every((part) => hay.includes(part));
  });
}
