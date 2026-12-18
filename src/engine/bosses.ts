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
