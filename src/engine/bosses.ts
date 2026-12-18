import type { BossTeamSize, Build } from './types';

export const BOSS_SIZES: BossTeamSize[] = [1, 5, 10, 20];

/**
 * Escalado de encuentros PvE según el tamaño del equipo del jugador.
 * El HP y el daño del jefe se ajustan para que 1vBoss, 5vBoss, 10vBoss y
 * 20vBoss sean desafíos progresivos sin volver imposible el modo individual.
 */
export const BOSS_SCALES: Record<BossTeamSize, { hp: number; dmg: number }> = {
  1: { hp: 0.035, dmg: 0.36 },
  5: { hp: 0.15, dmg: 0.6 },
  10: { hp: 0.32, dmg: 0.8 },
  20: { hp: 1, dmg: 1 },
};

export function bossModeFor(size: BossTeamSize): '5v5' | '10v10' | '20v20' {
  if (size <= 5) return '5v5';
  if (size === 10) return '10v10';
  return '20v20';
}

export function bossLabelFor(size: BossTeamSize): string {
  return size + ' vs Jefe';
}

/** Ajusta el tamaño de la plantilla del jugador para un encuentro contra jefe. */
export function fitBossTeam(team: Build[], size: BossTeamSize): Build[] {
  if (team.length === size) return team;
  if (team.length > size) return team.slice(0, size);
  return team;
}

/**
 * Fases de jefe por umbral de vida. Cada jefe tiene dos transiciones
 * observables (fase 2 al 70 % de salud y fase 3 al 35 %): refuerzan daño,
 * aceleran enfriamientos y velocidad, añaden un escudo y encadenan antes sus
 * siguientes telegraphs (la IA de jefe reduce su intervalo de decisión).
 * Los multiplicadores son acumulativos respecto a la fase anterior.
 */
export interface BossPhaseStep {
  /** Número de fase que se alcanza (2 o 3). */
  phase: number;
  /** Fracción de vida máxima (0..1) a la que se activa. */
  threshold: number;
  name: string;
  damageMult: number;
  cooldownRateAdd: number;
  speedMult: number;
  /** Escudo instantáneo como fracción de la vida máxima del jefe. */
  shieldFraction: number;
}

const BOSS_PHASE_NAMES: Record<string, [string, string]> = {
  azaryon: ['Aliento incandescente', 'Erupción solar'],
  construct: ['Sobrecarga avaloniana', 'Núcleo desatado'],
  captain: ['Guardia de honor', 'Juicio final'],
  'war-chief': ['Frenesí de batalla', 'Última embestida'],
  'morgana-knight': ['Artes infernales', 'Furia de Morgana'],
  basilisk: ['Cristal resonante', 'Tempestad petrificante'],
  bedivere: ['Ira del rey herido', 'Poder avaloniano'],
  archmage: ['Marea arcana', 'Tormenta de orbes'],
};

export function bossPhaseName(bossId: string, phase: number): string {
  if (phase <= 1) return 'Fase inicial';
  const names = BOSS_PHASE_NAMES[bossId] ?? ['Furia creciente', 'Último aliento'];
  return names[Math.min(1, phase - 2)];
}

export function bossPhaseSteps(bossId: string): BossPhaseStep[] {
  return [
    { phase: 2, threshold: 0.7, name: bossPhaseName(bossId, 2), damageMult: 1.2, cooldownRateAdd: 0.15, speedMult: 1.08, shieldFraction: 0.06 },
    { phase: 3, threshold: 0.35, name: bossPhaseName(bossId, 3), damageMult: 1.25, cooldownRateAdd: 0.15, speedMult: 1.1, shieldFraction: 0.1 },
  ];
}

/** Intervalo de decisión de la IA del jefe según su fase (telegraphs encadenados más frecuentes). */
export function bossThinkInterval(phase: number): number {
  if (phase >= 3) return 0.24;
  if (phase === 2) return 0.32;
  return 0.4;
}
