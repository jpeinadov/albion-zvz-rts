import { BUILD_PRESETS, cloneBuild, type GameMode } from './presets';
import { defaultSlotBehaviors } from './behavior';
import { defaultSquadConfigs, sanitizeSquadConfigs } from './squad';
import type { BehaviorAnchor, Build, ObjectiveKind, SquadConfig, UnitBehaviorConfig } from './types';

export interface SquadKiteExample {
  mode: GameMode;
  mapId: string;
  seed: number;
  maxDuration: number;
  objective: ObjectiveKind;
  teams: { a: Build[]; b: Build[] };
  behaviors: { a: UnitBehaviorConfig[]; b: UnitBehaviorConfig[] };
  squads: { a: SquadConfig[]; b: SquadConfig[] };
}

const GROUP_A = ['hammer', 'nature', 'longbow', 'fire', 'frost', 'badon', 'arcane', 'carving', 'realmbreaker', 'quarterstaff'];
const GROUP_B = ['mace', 'holy', 'longbow', 'fire', 'frost', 'badon', 'orb', 'carving', 'realmbreaker', 'brawler'];

function buildsFor(keys: string[]): Build[] {
  return keys.map((key) => cloneBuild(BUILD_PRESETS[key].build));
}

function squadConfigs(): SquadConfig[] {
  const base = defaultSquadConfigs();
  const alfa = base[0];
  const bravo = base[1];
  alfa.name = 'Escuadrón Alfa (kiteo)';
  alfa.kiteCycle = {
    enabled: true, retreatBelowPct: 66, engageAbovePct: 95, regroupPct: 80, rallyRadius: 7, maxRetreatSec: 10,
    coreKeys: ['q', 'w', 'e'],
  };
  bravo.name = 'Escuadrón Bravo (kiteo)';
  bravo.kiteCycle = {
    enabled: true, retreatBelowPct: 60, engageAbovePct: 90, regroupPct: 75, rallyRadius: 7, maxRetreatSec: 11,
    coreKeys: ['q', 'w', 'e'],
  };
  return base;
}

function squadBehaviors(builds: Build[]): UnitBehaviorConfig[] {
  const list = defaultSlotBehaviors(builds);
  for (let i = 0; i < list.length; i++) {
    const slot = i % 10;
    const squadStart = i < 10 ? 0 : 10;
    const squadId = i < 10 ? '1' : '2';
    const anchor: BehaviorAnchor = slot === 0
      ? { kind: 'squad', radius: 6 }
      : { kind: 'unit', slot: squadStart, radius: 7 };
    list[i] = { ...list[i], squadId, anchor };
  }
  return list;
}

/**
 * Batalla de ejemplo 20v20 «Kiteo en escuadrones»: dos escuadrones independientes
 * por bando. Cada escuadrón tiene su tanque como ancla, sus DPS/sanadores se
 * mantienen a ≤7 m de él y todos alternan Cargar → Retirar/Reagrupar → Cargar
 * según el % de habilidades clave (Q/W/E) listas.
 */
export function squadKiteExample(): SquadKiteExample {
  const teamA = [...buildsFor(GROUP_A), ...buildsFor(GROUP_A)];
  const teamB = [...buildsFor(GROUP_B), ...buildsFor(GROUP_B)];
  const squadsA = sanitizeSquadConfigs(squadConfigs());
  const squadsB = sanitizeSquadConfigs(squadConfigs());
  return {
    mode: '20v20',
    mapId: 'highland-crossing',
    seed: 202620,
    maxDuration: 300,
    objective: 'elimination',
    teams: { a: teamA, b: teamB },
    behaviors: { a: squadBehaviors(teamA), b: squadBehaviors(teamB) },
    squads: { a: squadsA, b: squadsB },
  };
}

export const SQUAD_KITEO_EXAMPLE_LABEL = '20v20 · Kiteo en escuadrones';
export const SQUAD_KITEO_EXAMPLE_SUBTITLE = 'Dos escuadrones independientes con ancla y ciclo de cooldowns';
