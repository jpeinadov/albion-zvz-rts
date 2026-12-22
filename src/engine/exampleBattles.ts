import { BUILD_PRESETS, bossPresetTeam, cloneBuild, type GameMode } from './presets';
import { BOSS_SCALES, bossModeFor } from './bosses';
import { defaultSlotBehaviors } from './behavior';
import { defaultSquadConfigs, sanitizeSquadConfigs } from './squad';
import type { BehaviorAnchor, BossSpawnSpec, BossTeamSize, Build, ObjectiveKind, SquadConfig, UnitBehaviorConfig } from './types';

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

/** Batalla de ejemplo contra un jefe PvE con escala de ejemplo documentada. */
export interface BossExampleBattle {
  id: string;
  bossId: string;
  size: BossTeamSize;
  label: string;
  subtitle: string;
  description: string;
  /** Etiqueta corta de dificultad para el selector de ejemplos. */
  difficulty: 'Iniciación' | 'Intermedio' | 'Avanzado';
  mode: GameMode;
  mapId: string;
  seed: number;
  maxDuration: number;
  /** Multiplicador de ejemplo respecto a BOSS_SCALES[size] (documentado en la interfaz). */
  hpFactor: number;
  dmgFactor: number;
  hpScale: number;
  dmgScale: number;
  teams: { a: Build[]; b: Build[] };
  mobs: { b: BossSpawnSpec[] };
  behaviors: { a: UnitBehaviorConfig[]; b: UnitBehaviorConfig[] };
  squads: { a: SquadConfig[]; b: SquadConfig[] };
}

function bossExample(def: {
  id: string; bossId: string; size: BossTeamSize; title: string; difficulty: BossExampleBattle['difficulty'];
  description: string; maxDuration: number; hpFactor: number; dmgFactor: number; seed?: number; mapId?: string;
}): BossExampleBattle {
  const teamA = bossPresetTeam(def.size);
  const hpFactor = def.hpFactor;
  const dmgFactor = def.dmgFactor;
  const fmt = (n: number) => n.toFixed(2).replace('.', ',');
  return {
    id: def.id,
    bossId: def.bossId,
    size: def.size,
    label: def.title,
    subtitle: def.difficulty + ' · escala de ejemplo ×' + fmt(hpFactor) + ' vida / ×' + fmt(dmgFactor) + ' daño',
    description: def.description,
    difficulty: def.difficulty,
    mode: bossModeFor(def.size),
    mapId: def.mapId ?? 'highland-crossing',
    seed: def.seed ?? 20261217,
    maxDuration: def.maxDuration,
    hpFactor,
    dmgFactor,
    hpScale: BOSS_SCALES[def.size].hp * hpFactor,
    dmgScale: BOSS_SCALES[def.size].dmg * dmgFactor,
    teams: { a: teamA, b: [] },
    mobs: { b: [{ bossId: def.bossId, hpScale: BOSS_SCALES[def.size].hp * hpFactor, dmgScale: BOSS_SCALES[def.size].dmg * dmgFactor }] },
    behaviors: { a: defaultSlotBehaviors(teamA), b: [] },
    squads: { a: defaultSquadConfigs(), b: defaultSquadConfigs() },
  };
}

/**
 * Ejemplos jugables contra jefes: usan el equipo recomendado para cada tamaño,
 * el autopiloto táctico por defecto y una escala de vida/daño indicada en la
 * interfaz para que sirvan de introducción sin ocultar que es una dificultad de ejemplo.
 * Los encuentros con la escala estándar se pueden seguir lanzando desde la sala.
 */
export const BOSS_EXAMPLES: BossExampleBattle[] = [
  bossExample({
    id: 'boss-construct-5',
    bossId: 'construct',
    size: 5,
    title: '5vBoss · Constructor avaloniano (ejemplo)',
    difficulty: 'Iniciación',
    description: 'Ejemplo introductorio de 5 vs Jefe contra el Constructor avaloniano: aprende a leer sus zonas de aviso, sus barridos y sus fases al 70 % y 35 % de vida con el equipo recomendado de 5.',
    maxDuration: 200,
    hpFactor: 0.6,
    dmgFactor: 0.8,
  }),
  bossExample({
    id: 'boss-morgana-10',
    bossId: 'morgana-knight',
    size: 10,
    title: '10vBoss · Caballero de Morgana (ejemplo)',
    difficulty: 'Intermedio',
    description: 'Ejemplo de 10 vs Jefe contra el Caballero de Morgana: cadena infernal, artillería infernal en tres oleadas y furia final. La mitad del equipo suele caer: practica la rotación de sanadores y la esquiva con el autopiloto.',
    maxDuration: 180,
    hpFactor: 0.35,
    dmgFactor: 0.25,
  }),
  bossExample({
    id: 'boss-warchief-20',
    bossId: 'war-chief',
    size: 20,
    title: '20vBoss · Jefe de guerra (ejemplo)',
    difficulty: 'Avanzado',
    description: 'Ejemplo de 20 vs Jefe contra el Jefe de guerra: torbellino, embestidas, embestida aplastante y furia del berserker con 20 unidades en el campo. Observa las fases y el desgaste de los sanadores.',
    maxDuration: 200,
    hpFactor: 0.6,
    dmgFactor: 0.7,
  }),
];

export function bossExampleById(id: string): BossExampleBattle | undefined {
  return BOSS_EXAMPLES.find((e) => e.id === id);
}

export type ExampleBattleId = 'squad-kite' | string;
