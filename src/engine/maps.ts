export interface MapObstacle {
  x: number;
  y: number;
  r: number;
  kind: 'rock' | 'pillar' | 'ruin';
}

export interface Theme {
  ground: string;
  groundAlt: string;
  grid: string;
  wall: string;
  obstacle: string;
  obstacleTop: string;
  teamA: string;
  teamB: string;
}

export interface BattleMap {
  id: string;
  name: string;
  subtitle: string;
  width: number;
  height: number;
  obstacles: MapObstacle[];
  theme: Theme;
}

export const MAPS: BattleMap[] = [
  {
    id: 'highland-crossing',
    name: 'Paso de las Tierras Altas',
    subtitle: 'Campo abierto con dos pilares y escombros centrales',
    width: 38,
    height: 26,
    obstacles: [
      { x: 12, y: 7, r: 1.5, kind: 'pillar' },
      { x: 12, y: 19, r: 1.5, kind: 'pillar' },
      { x: 26, y: 7, r: 1.5, kind: 'pillar' },
      { x: 26, y: 19, r: 1.5, kind: 'pillar' },
      { x: 19, y: 13, r: 2.1, kind: 'rock' },
      { x: 16.5, y: 10.2, r: 0.9, kind: 'ruin' },
      { x: 21.5, y: 15.8, r: 0.9, kind: 'ruin' },
    ],
    theme: {
      ground: '#26331f',
      groundAlt: '#2c3b24',
      grid: 'rgba(255,255,255,0.035)',
      wall: '#182015',
      obstacle: '#39423d',
      obstacleTop: '#56615a',
      teamA: '#4ea8ff',
      teamB: '#ff5b5b',
    },
  },
  {
    id: 'sunken-ruins',
    name: 'Ruinas Sumergidas',
    subtitle: 'Arena nocturna entre columnas anegadas y escombros de piedra',
    width: 38,
    height: 26,
    obstacles: [
      { x: 12.5, y: 6.5, r: 1.6, kind: 'pillar' },
      { x: 25.5, y: 6.5, r: 1.6, kind: 'pillar' },
      { x: 12.5, y: 19.5, r: 1.6, kind: 'pillar' },
      { x: 25.5, y: 19.5, r: 1.6, kind: 'pillar' },
      { x: 19, y: 13, r: 2.3, kind: 'ruin' },
      { x: 16, y: 11, r: 1.0, kind: 'rock' },
      { x: 22, y: 15, r: 1.0, kind: 'rock' },
      { x: 16, y: 15, r: 1.0, kind: 'rock' },
      { x: 22, y: 11, r: 1.0, kind: 'rock' },
      { x: 19, y: 5.2, r: 1.0, kind: 'pillar' },
      { x: 19, y: 20.8, r: 1.0, kind: 'pillar' },
    ],
    theme: {
      ground: '#1c2a31',
      groundAlt: '#23363e',
      grid: 'rgba(255,255,255,0.035)',
      wall: '#0e171c',
      obstacle: '#3d4a50',
      obstacleTop: '#66767c',
      teamA: '#55b8ff',
      teamB: '#ff6666',
    },
  },
  {
    id: 'bronze-gate',
    name: 'Puerta de Bronce',
    subtitle: 'Dos muros bajos y una colina central',
    width: 38,
    height: 26,
    obstacles: [
      { x: 15, y: 6, r: 1.7, kind: 'rock' },
      { x: 15, y: 20, r: 1.7, kind: 'rock' },
      { x: 23, y: 6, r: 1.7, kind: 'rock' },
      { x: 23, y: 20, r: 1.7, kind: 'rock' },
      { x: 19, y: 13, r: 2.6, kind: 'ruin' },
      { x: 19, y: 6.5, r: 1.0, kind: 'pillar' },
      { x: 19, y: 19.5, r: 1.0, kind: 'pillar' },
    ],
    theme: {
      ground: '#2b2a31',
      groundAlt: '#32313a',
      grid: 'rgba(255,255,255,0.035)',
      wall: '#18171c',
      obstacle: '#4b4540',
      obstacleTop: '#71685f',
      teamA: '#53b7ff',
      teamB: '#ff6b6b',
    },
  },
];

export function getMap(id: string): BattleMap {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}
