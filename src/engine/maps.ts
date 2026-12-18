export interface MapObstacle {
  x: number;
  y: number;
  r: number;
  kind: 'rock' | 'pillar' | 'ruin';
}

export interface MapPointZone {
  x: number;
  y: number;
  r: number;
  name: string;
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
  /** Zonas de captura para el modo de puntos (si se omite, se usan norte/sur por defecto). */
  pointsZones?: MapPointZone[];
  /** Posición inicial de la reliquia (si se omite, se busca un hueco libre cerca del centro). */
  relicSpawn?: { x: number; y: number };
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
    pointsZones: [
      { x: 19, y: 3.6, r: 2.0, name: 'Punto norte' },
      { x: 19, y: 22.4, r: 2.0, name: 'Punto sur' },
    ],
    relicSpawn: { x: 19, y: 9.2 },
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
    pointsZones: [
      { x: 8.5, y: 13, r: 2.0, name: 'Punto oeste' },
      { x: 29.5, y: 13, r: 2.0, name: 'Punto este' },
    ],
    relicSpawn: { x: 19, y: 9.4 },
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
    pointsZones: [
      { x: 8.5, y: 13, r: 2.0, name: 'Punto oeste' },
      { x: 29.5, y: 13, r: 2.0, name: 'Punto este' },
    ],
    relicSpawn: { x: 19, y: 9.2 },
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
  {
    id: 'crystal-gorge',
    name: 'Garganta de Cristal',
    subtitle: 'Dos cuellos de botella entre agujas de cristal, rocas de cobertura y un claro central',
    width: 38,
    height: 26,
    obstacles: [
      { x: 12.5, y: 6, r: 1.8, kind: 'pillar' },
      { x: 12.5, y: 20, r: 1.8, kind: 'pillar' },
      { x: 25.5, y: 6, r: 1.8, kind: 'pillar' },
      { x: 25.5, y: 20, r: 1.8, kind: 'pillar' },
      { x: 12.5, y: 10.2, r: 1.2, kind: 'rock' },
      { x: 12.5, y: 15.8, r: 1.2, kind: 'rock' },
      { x: 25.5, y: 10.2, r: 1.2, kind: 'rock' },
      { x: 25.5, y: 15.8, r: 1.2, kind: 'rock' },
      { x: 16.5, y: 8.2, r: 0.9, kind: 'ruin' },
      { x: 22.5, y: 17.8, r: 0.9, kind: 'ruin' },
    ],
    pointsZones: [
      { x: 19, y: 3.6, r: 2.0, name: 'Punto norte' },
      { x: 19, y: 22.4, r: 2.0, name: 'Punto sur' },
    ],
    relicSpawn: { x: 19, y: 13 },
    theme: {
      ground: '#162b2d',
      groundAlt: '#1c3638',
      grid: 'rgba(190,255,245,0.045)',
      wall: '#0b1a1c',
      obstacle: '#36535a',
      obstacleTop: '#74b8bf',
      teamA: '#55c7ff',
      teamB: '#ff6a7c',
    },
  },
  {
    id: 'ashen-causeway',
    name: 'Calzada de Ceniza',
    subtitle: 'Ruinas volcánicas con pasillos laterales, rocas de cobertura y una calzada central despejada',
    width: 38,
    height: 26,
    obstacles: [
      { x: 12.5, y: 4.8, r: 1.8, kind: 'ruin' },
      { x: 12.5, y: 21.2, r: 1.8, kind: 'ruin' },
      { x: 25.5, y: 4.8, r: 1.8, kind: 'ruin' },
      { x: 25.5, y: 21.2, r: 1.8, kind: 'ruin' },
      { x: 12.5, y: 9.5, r: 1.3, kind: 'rock' },
      { x: 12.5, y: 16.5, r: 1.3, kind: 'rock' },
      { x: 25.5, y: 9.5, r: 1.3, kind: 'rock' },
      { x: 25.5, y: 16.5, r: 1.3, kind: 'rock' },
      { x: 16, y: 7.5, r: 0.9, kind: 'pillar' },
      { x: 22, y: 18.5, r: 0.9, kind: 'pillar' },
    ],
    pointsZones: [
      { x: 19, y: 4.0, r: 2.0, name: 'Punto norte' },
      { x: 19, y: 22.0, r: 2.0, name: 'Punto sur' },
    ],
    relicSpawn: { x: 19, y: 13 },
    theme: {
      ground: '#2a2422',
      groundAlt: '#322a27',
      grid: 'rgba(255,220,190,0.04)',
      wall: '#171211',
      obstacle: '#4b403b',
      obstacleTop: '#7a655b',
      teamA: '#58b6ff',
      teamB: '#ff6f5e',
    },
  },
];

export function getMap(id: string): BattleMap {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}

/** Zonas de captura del mapa (norte/sur por defecto si el mapa no define las suyas). */
export function pointZonesFor(map: BattleMap): MapPointZone[] {
  if (map.pointsZones && map.pointsZones.length) return map.pointsZones;
  return [
    { x: map.width / 2, y: 4.6, r: 2.0, name: 'Punto norte' },
    { x: map.width / 2, y: map.height - 4.6, r: 2.0, name: 'Punto sur' },
  ];
}

/** Busca un punto libre cerca del centro (o del candidato del mapa) para la reliquia. */
export function freeRelicSpawn(map: BattleMap): { x: number; y: number } {
  const clearance = 1.1;
  const blocked = (x: number, y: number) =>
    x < 1.2 || y < 1.2 || x > map.width - 1.2 || y > map.height - 1.2 ||
    map.obstacles.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + clearance);
  const preferred = map.relicSpawn ?? { x: map.width / 2, y: map.height / 2 };
  if (!blocked(preferred.x, preferred.y)) return { ...preferred };
  for (let radius = 1; radius <= Math.max(map.width, map.height); radius += 0.75) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = preferred.x + Math.cos(a) * radius;
      const y = preferred.y + Math.sin(a) * radius;
      if (!blocked(x, y)) return { x, y };
    }
  }
  return { x: map.width / 2, y: map.height / 2 };
}
