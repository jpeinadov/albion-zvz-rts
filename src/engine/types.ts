import type { Localized, SupportLevel } from '../data/types';

export type TeamId = 0 | 1;
export type GameMode = '5v5' | '10v10' | '20v20';
/** Regla de victoria de la partida: eliminación clásica, captura de puntos o reliquia. */
export type ObjectiveKind = 'elimination' | 'points' | 'relic';
export type GameRhythm = 'realtime' | 'turns';
export type BossTeamSize = 1 | 5 | 10 | 20;
export type AbilityKey = 'q' | 'w' | 'e' | 'head' | 'armor' | 'shoes' | 'potion';
export type OrderType = 'idle' | 'move' | 'attack' | 'attackMove' | 'cast' | 'hold';
export type Stance = 'aggressive' | 'defensive' | 'hold';
export type TargetPriority = 'nearest' | 'lowestHp' | 'healer' | 'boss';
/** Control de una unidad: autopiloto táctico o control manual del jugador. */
export type BehaviorMode = 'auto' | 'manual';
export type BehaviorRole = 'tank' | 'healer' | 'ranged' | 'melee' | 'support';
export type BehaviorPositioning = 'front' | 'back' | 'hold' | 'escort';
export type BehaviorMetric = 'always' | 'selfHpPct' | 'selfEnergyPct' | 'lowestAllyHpPct' | 'timeSec' | 'enemiesInRange' | 'alliesInRange' | 'alliesAlivePct' | 'enemiesAlivePct' | 'selfCoreReadyPct' | 'squadReadyPct' | 'anchorDist';
export type BehaviorOp = '<' | '<=' | '>' | '>=' | '==';
/** Anclaje «mantenerse cerca de X»: ninguna, centro del escuadrón, una unidad de la misma plantilla o un punto fijo. */
export type BehaviorAnchorKind = 'none' | 'squad' | 'unit' | 'point';

export interface BehaviorAnchor {
  kind: BehaviorAnchorKind;
  /** Radio máximo en metros antes de volver hacia el ancla. */
  radius: number;
  /** Índice de ranura (0-based) dentro del mismo equipo cuando kind === 'unit'. */
  slot?: number;
  /** Coordenadas de mapa cuando kind === 'point'. */
  x?: number;
  y?: number;
}

export type SquadTacticState = 'engage' | 'regroup';

/** Ciclo configurable de kiteo/carga de un escuadrón según los cooldowns de sus habilidades. */
export interface SquadKiteCycle {
  enabled: boolean;
  /** % de habilidades clave listas por debajo del cual el escuadrón se retira a reagrupar. */
  retreatBelowPct: number;
  /** % de habilidades clave listas por encima del cual puede volver a cargar (si está agrupado). */
  engageAbovePct: number;
  /** % mínimo de unidades del escuadrón dentro del radio de reagrupamiento para cargar. */
  regroupPct: number;
  /** Radio (m) para considerar agrupada a una unidad respecto al líder del escuadrón. */
  rallyRadius: number;
  /** Tiempo máximo (s) en reagrupamiento antes de volver a cargar; 0 = sin límite. */
  maxRetreatSec: number;
  /** Ranuras de habilidad que cuentan como cooldown clave del ciclo. */
  coreKeys: AbilityKey[];
}

export interface SquadConfig {
  id: string;
  name: string;
  kiteCycle: SquadKiteCycle;
}

/** Estado en vivo de un escuadrón para el HUD y la guía de ejemplos. */
export interface SquadStatus {
  id: string;
  name: string;
  enabled: boolean;
  state: SquadTacticState;
  /** Vida restante del escuadrón (% sobre la vida máxima de todas sus unidades). */
  hpPct: number;
  readyPct: number;
  groupedPct: number;
  alive: number;
  total: number;
  leaderId?: string;
  retreatBelowPct: number;
  engageAbovePct: number;
  rallyRadius: number;
}

export interface BehaviorCondition {
  metric: BehaviorMetric;
  op: BehaviorOp;
  value: number;
  /** Radio en metros para contar unidades (enemiesInRange / alliesInRange). */
  range?: number;
}

/** Cambios que aplica una regla avanzada cuando se cumple su condición. */
export interface BehaviorRuleAction {
  stance?: Stance;
  priority?: TargetPriority;
  positioning?: BehaviorPositioning;
  useAbilities?: boolean;
  dodgeTelegraphs?: boolean;
  retreatHpPct?: number;
  potionHpPct?: number;
  healThresholdPct?: number;
  minEnemiesForAoe?: number;
  kiteRangePct?: number;
}

export interface BehaviorRule {
  id: string;
  label: string;
  enabled: boolean;
  condition: BehaviorCondition;
  action: BehaviorRuleAction;
}

/** Perfil completo de comportamiento táctico de una unidad (integrado o personalizado). */
export interface BehaviorProfile {
  id: string;
  name: string;
  description?: string;
  builtin?: boolean;
  role: BehaviorRole;
  stance: Stance;
  priority: TargetPriority;
  positioning: BehaviorPositioning;
  useAbilities: boolean;
  abilityKeys: Record<AbilityKey, boolean>;
  minEnemiesForAoe: number;
  /** Porcentaje del alcance de ataque por debajo del cual un DPS/soporte retrocede (0 desactiva). */
  kiteRangePct: number;
  /** Porcentaje de vida por debajo del cual se retira hacia el grupo (0 desactiva). */
  retreatHpPct: number;
  /** Porcentaje de vida por debajo del cual bebe poción (0 desactiva). */
  potionHpPct: number;
  /** Porcentaje de vida de un aliado por debajo del cual lanza curas/escudos (0 desactiva). */
  healThresholdPct: number;
  healCriticalPct: number;
  dodgeTelegraphs: boolean;
  rules: BehaviorRule[];
}

/** Configuración de comportamiento asignada a una ranura de unidad. */
export interface UnitBehaviorConfig {
  mode: BehaviorMode;
  profileId: string;
  /** Instantánea del perfil (incluida para perfiles personalizados y determinismo de replays). */
  profile?: BehaviorProfile;
  /** Escuadrón al que pertenece la ranura ('1'..'4'; por defecto '1'). */
  squadId?: string;
  /** Anclaje «mantenerse cerca de X» por ranura. */
  anchor?: BehaviorAnchor;
}
export type SfxKind = 'hit' | 'heal' | 'shield' | 'telegraph' | 'death' | 'finish' | 'cast_fire' | 'cast_frost' | 'cast_holy' | 'cast_nature' | 'cast_arcane' | 'cast_curse' | 'cast_physical';
export interface SfxCue { id: number; kind: SfxKind; team?: TeamId; power?: number; }
export type GameStatus = 'running' | 'finished';

export interface Vec2 {
  x: number;
  y: number;
}

export interface BuildAbilities {
  q: string;
  w: string | null;
  e: string;
  passive: string;
  headActive: string;
  headPassive: string;
  armorActive: string;
  armorPassive1: string;
  armorPassive2: string | null;
  shoesActive: string;
  shoesPassive: string;
}

export interface Build {
  id?: string;
  name?: string;
  weapon: string;
  offhand: string | null;
  head: string;
  armor: string;
  shoes: string;
  cape: string;
  potion: string;
  food: string;
  abilities: BuildAbilities;
}

export type BuildIssueLevel = 'error' | 'warning';
export interface BuildIssue {
  level: BuildIssueLevel;
  field: string;
  code: string;
  message: string;
}

export interface SpellSource {
  itemId: string;
  slot: 'weapon' | 'armor' | 'head' | 'shoes' | 'potion' | 'food' | 'none';
  abilityPower: number;
  itemPower: number;
  /** Crecimiento del daño: 1.0825 armas a una mano, 1.0918 resto. */
  damageGrowth: number;
  /** Crecimiento de CC: 1.0474 armas a una mano, 1.0564 resto. */
  ccGrowth: number;
  /** true para pociones/comidas: los valores del fichero ya son finales. */
  unscaled?: boolean;
}

export interface EquippedAbility {
  key: AbilityKey;
  spellId: string;
  source: SpellSource;
}

export interface DerivedStats {
  maxHealth: number;
  maxEnergy: number;
  armor: number;
  magicResistance: number;
  ccResistance: number;
  healthRegen: number;
  energyRegen: number;
  attackDamage: number;
  attackSpeed: number;
  attackRange: number;
  attackType: 'melee' | 'ranged' | 'magic';
  moveSpeed: number;
  cooldownReduction: number;
  castTimeReduction: number;
  energyCostReduction: number;
  healingDealtBonus: number;
  healingReceivedBonus: number;
  physicalAttackBonus: number;
  magicAttackBonus: number;
  physicalAbilityBonus: number;
  magicAbilityBonus: number;
  bonusDefensePvP: number;
  bonusDamagePvP: number;
  bonusCcDurationPvP: number;
  /** Bonos contra monstruos/jefes (PvE). */
  bonusDefensePvE: number;
  bonusDamagePvE: number;
  bonusCcDurationPvE: number;
  /** Resistencia a CC adicional contra jugadores/monstruos (multiplicador x/(1+x) como la defensa). */
  bonusCcResistancePvP: number;
  bonusCcResistancePvE: number;
  ccResistanceFromPassives: number;
  focusFirePenetration: number;
  clothPenetration: number;
  armorClass: 'cloth' | 'leather' | 'plate' | 'none';
  averageItemPower: number;
  itemPowerWeapon: number;
  abilityPowerWeapon: number;
}

export type StatusKind =
  | 'stat'
  | 'cc'
  | 'dot'
  | 'hot'
  | 'shield'
  | 'ground'
  | 'reflect'
  | 'healonhit'
  | 'invincibility'
  | 'ccimmunity'
  | 'spellimmunity'
  | 'stealth'
  | 'charges'
  | 'untargetable'
  | 'invisibility'
  | 'cannotheal'
  | 'dummy';

export type CcType = 'stun' | 'root' | 'silence' | 'slow' | 'forcedmovement' | 'knockback' | 'pull' | 'cannotattack' | 'transformed';

export interface DotSpec {
  dtype: 'physical' | 'magic' | 'true';
  /** Daño ya escalado por poder de habilidad, antes de resistencias. */
  amount: number;
  interval: number;
  initialDelay: number;
  remainingTicks: number;
  nextTick: number;
  sourceTeam: TeamId;
  sourceUnitId: string;
  sourceSpellName: string;
  sourceSpellId?: string;
}

export interface HotSpec {
  amount: number;
  interval: number;
  initialDelay: number;
  remainingTicks: number;
  nextTick: number;
  sourceUnitId: string;
  sourceSpellName: string;
  sourceSpellId?: string;
}

export interface ActiveStatus {
  uid: number;
  kind: StatusKind;
  spellId: string;
  spellName: string;
  /** Categoría del hechizo que lo aplicó (buff, debuff, foodbuff, etc.). */
  category: string;
  sourceUnitId: string;
  sourceTeam: TeamId;
  sourceItemId: string;
  targetUnitId?: string;
  appliedAt: number;
  duration: number;
  remaining: number;
  /** Para buffs 'stat': tipo de estadística del fichero (p. ej. movespeedbonus). */
  statType?: string;
  /** Valor ya convertido a unidad de juego (puntos deresistencia, fracción, etc.). */
  value?: number;
  maxStacks?: number;
  stacks?: number;
  /** CC */
  ccType?: CcType;
  /** DoT/HoT */
  dot?: DotSpec;
  hot?: HotSpec;
  shield?: { initial: number; remaining: number };
  /** Reflect / heal on hit */
  reflect?: { percent: number; dtype: 'physical' | 'magic' | 'true'; sourcePower?: number };
  healOnHit?: { percent: number; dtype: 'physical' | 'magic' | 'true'; maxHealPercent: number; accumulatedHeal: number; lastReset: number; interval?: number; chance?: number; skipModifiers?: boolean };
  /** Efectos que se rompen al recibir daño, atacar o lanzar un hechizo. */
  breakOnDamage?: boolean;
  breakOnAttack?: boolean;
  breakOnCast?: boolean;
  /** Nombre de efecto del cliente (p. ej. SHIELD, CCIMMUNITY) para removeeffectoneventactive. */
  effectName?: string;
  /** Efectos que se eliminan al romperse antes de tiempo este estado (p. ej. escudo Protección arcana). */
  breakRemovesEffects?: string[];
  /** Alcance de la invisibilidad (everyone/players/mobs). */
  invisibilityTo?: string;
  /** Condiciones IfSpellActive (cargas) */
  chargeSpell?: string;
  /** Inmunidades */
  immunityTypes?: string[];
  /** Ground effect spell id for visual */
  groundSpellId?: string;
  /** Marca de efectos que solo deben afectar una vez */
  onlyOnce?: boolean;
}

export interface CooldownState {
  remaining: number;
  total: number;
}

export interface ComboState {
  /** Hechizo que se ejecuta al volver a pulsar la misma tecla dentro de la ventana. */
  nextSpellId: string;
  /** Momento (World.time) en que caduca la ventana de combinación. */
  expiresAt: number;
  /** Momento en que el siguiente hechizo se activa solo (si el nodo lo permite). */
  autoAt?: number;
  /** Enfriamiento aplicado si la ventana caduca sin completar la combinación. */
  timeoutCooldown: number;
  /** Segundos extra de ventana al encadenar con éxito (informativo). */
  extend: number;
  /** true si la combinación solo puede ejecutarse una vez por lanzamiento inicial. */
  castableOnlyOnce: boolean;
  /** true si el siguiente hechizo puede repetirse mientras dure la ventana (p. ej. Flecha Celeste). */
  repeatable: boolean;
}

export interface AbilityRuntime {
  key: AbilityKey;
  spellId: string;
  source: SpellSource;
  cooldown: CooldownState;
  /** Enfriamiento propio para habilidades de jefes (ignora recastdelay si está definido). */
  cooldownOverride?: number;
  /** Etiqueta legible para habilidades de monstruo/jefe. */
  label?: Localized;
  /** Estado de la ventana de combinación (nodos multispell). */
  combo?: ComboState | null;
}

export interface CastingState {
  abilityKey: AbilityKey;
  spellId: string;
  source: SpellSource;
  remaining: number;
  total: number;
  targetUnitId?: string;
  targetPos?: Vec2;
  dir?: Vec2;
  /** Posición de la unidad al iniciar el casteo/canalización: si se desplaza, se interrumpe. */
  startPos?: Vec2;
  /** El hechizo permite lanzarse aunque el lanzador esté aturdido o silenciado. */
  castWhileStunned?: boolean;
  castWhileSilenced?: boolean;
  /** La canalización permite desplazarse mientras se mantiene (channelingspell.allowmovement). */
  allowMovement?: boolean;
  /** Efecto final de la canalización (channelingspell.endeffect) y su objetivo. */
  channelEndSpellId?: string;
  channelEndTargetMode?: string;
  cancelPreventsEnd?: boolean;
  interruptPreventsEnd?: boolean;
  /** Canalización */
  channel?: {
    spellId: string;
    remainingTicks: number;
    interval: number;
    /** Retardo hasta el primer pulso (initialeffectinterval). */
    initial: number;
    /** Momento (World.time) de inicio de la canalización para programar pulsos sin deriva. */
    startedAt: number;
    timer: number;
    targetUnitId?: string;
    targetPos?: Vec2;
    dir?: Vec2;
    /** Pulsos ya ejecutados (0-based). */
    tickIndex: number;
  };
  /** Efectos que deben resolverse al terminar la canalización */
  channelingSpellNode?: any;
}

/** Seguimiento de hechizos que se lanzan tras recorrer cierta distancia (`castspellafterdistancemoved`). */
export interface MovingSpellState {
  spellId: string;
  source: SpellSource;
  /** Unidad a la que pertenece el hechizo desencadenado (normalmente el lanzador original). */
  casterId: string;
  /** Unidad cuyo desplazamiento se mide (incluso si es un enemigo, p. ej. Combustión). */
  ownerId: string;
  rootSpellId: string;
  rootName: string;
  abilityKey?: AbilityKey;
  remaining: number;
  threshold: number;
  fallback: number;
  lastPos: Vec2;
  moved: number;
  sinceLast: number;
}

/** Escucha de evento activo registrada por un hechizo (`applyeffectoneventactive`). */
export interface EventListenerState {
  uid: number;
  /** Evento que lo dispara: AutoAttack, ReceiveDamage, ReceiveDirectDamage, DoDirectDamage, SpellRemoved… */
  event: string;
  /** Hechizo que se ejecuta al dispararse. */
  spellId: string;
  /** Destinatario del efecto: self, enemy, groundatenemy, originalcaster… */
  targetMode: string;
  rootSpellId: string;
  rootName: string;
  source: SpellSource;
  casterId: string;
  casterTeam: TeamId;
  /** Si el hechizo debe lanzarse como la unidad que protagoniza el evento. */
  castAsEventTarget: boolean;
  remaining: number;
  count: number;
  chance: number;
  /** Filtro para eventos SpellRemoved. */
  removedSpell?: string;
}

export interface UnitFormState {
  type: string;
  name: Localized;
  /** Momento en que la transformación revierte sola. */
  until: number;
  saved: {
    stats: DerivedStats;
    abilities: Record<AbilityKey, AbilityRuntime>;
    passives: { spellId: string; source: SpellSource }[];
    radius: number;
  };
}

/** Zona de aviso que marca un hechizo enemigo antes de resolver su efecto/daño. */
export interface TelegraphZone {
  id: number;
  spellId: string;
  spellName: Localized;
  sourceUnitId: string;
  sourceTeam: TeamId;
  kind: 'circle' | 'cone' | 'line';
  center: Vec2;
  radius?: number;
  origin?: Vec2;
  /** Ángulo en radianes (cono/línea). */
  angle?: number;
  /** Apertura en radianes (cono) o anchura en metros (línea). */
  width?: number;
  length?: number;
  inner?: number;
  startAt: number;
  impactAt: number;
}

export interface AbilityStatTotals {
  /** Identificador del hechizo (`AUTO` para ataque básico, `name:…` para efectos sin id). */
  spellId: string;
  name: string;
  damage: number;
  healing: number;
  /** Curación desperdiciada por exceder la salud máxima del objetivo. */
  overheal: number;
  /** Daño absorbido por escudos aplicados con esta habilidad. */
  shieldAbsorbed: number;
  casts: number;
  hits: number;
}

export interface BattleSummaryRow {
  unitId: string;
  team: TeamId;
  name: string;
  weapon: string;
  isBoss: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  damage: number;
  healing: number;
  overheal: number;
  shieldAbsorbed: number;
  damageTaken: number;
  kills: number;
  ccSeconds: number;
  dps: number;
  hps: number;
  dtps: number;
  abilities: AbilityStatTotals[];
}

export interface UnitState {
  id: string;
  team: TeamId;
  /** Presente solo en unidades jefe/monstruo. */
  isBoss?: boolean;
  bossId?: string;
  /** Escala de encuentro aplicada a un jefe (hp/damage) para modo 1vBoss..20vBoss. */
  bossScale?: { hp: number; dmg: number };
  displayName: string;
  build: Build;
  stats: DerivedStats;
  hp: number;
  energy: number;
  alive: boolean;
  pos: Vec2;
  facing: Vec2;
  radius: number;
  order: OrderType;
  moveTarget: Vec2 | null;
  attackTargetId: string | null;
  /** Postura de combate: agresiva persigue, defensiva solo responde cerca y hold mantiene posición. */
  stance: Stance;
  /** Prioridad al elegir objetivo automáticamente. */
  targetPriority: TargetPriority;
  /** Cola de órdenes encadenadas (Mayús+orden en tiempo real). */
  orderQueue?: QueuedOrder[];
  /** true mientras se espera terminar un lanzamiento encolado para seguir con la cola. */
  queuedCastPending?: boolean;
  /** Fase actual de un jefe (1 = inicial; sube por umbrales de vida). */
  bossPhase?: number;
  /** Nombre legible de la fase activa del jefe. */
  bossPhaseName?: string;
  /** Modo de control actual: autopiloto o manual. */
  behaviorMode: BehaviorMode;
  /** Identificador del perfil de comportamiento activo. */
  behaviorProfileId: string;
  /** Nombre legible del perfil activo. */
  behaviorProfileName: string;
  /** Instantánea del perfil activo (reglas incluidas) usada por el autopiloto. */
  behaviorProfile?: BehaviorProfile;
  /** Objetivos guardados por combos/secuencias (storetargets: imagen posterior, obelisco, escudo divino…). */
  storedTargets?: Record<string, { pos: Vec2; unitId?: string; expiresAt: number }>;
  /** Seguimientos de castspellafterdistancemoved activos sobre esta unidad (rastros, Combustión, Imagen posterior). */
  movingSpells?: MovingSpellState[];
  /** Escuadrón actual (1..4); los escuadrones tienen centro, líder y ciclo de kiteo propios. */
  squadId: string;
  /** Anclaje actual «mantenerse cerca de X». */
  anchor: BehaviorAnchor;
  /** Ruta de navegación calculada (waypoints) hacia el destino actual. */
  navPath?: Vec2[] | null;
  /** Destino para el que se calculó navPath. */
  navTarget?: Vec2 | null;
  navIndex?: number;
  /** Objetivo de hechizo pendiente para la siguiente pulsación de tecla. */
  pendingTarget?: { unitId?: string; pos?: Vec2 } | null;
  autoAttackCooldown: number;
  abilities: Record<AbilityKey, AbilityRuntime>;
  foodSource: SpellSource | null;
  passives: { spellId: string; source: SpellSource }[];
  /** Escuchas de eventos activos (applyeffectoneventactive). */
  listeners: EventListenerState[];
  /** Primer objetivo de Enlace de almas a la espera de la segunda pulsación. */
  pendingSoulLink?: { unitId: string; expiresAt: number };
  /** Momento hasta el que la unidad no puede ser resucitada de nuevo. */
  reviveBlockedUntil?: number;
  /** Estado de cambiaformas activo (transformations.json). */
  form?: UnitFormState;
  /** Último tick en el que la unidad lanzó una habilidad (evita dos lanzamientos simultáneos). */
  lastCastTick?: number;
  /** Hechizos lanzados por la unidad en la ventana de resolución del turno actual. */
  turnCasts?: number;
  statuses: ActiveStatus[];
  casting: CastingState | null;
  /** Historial de daño recibido por unidad para resiliencia (focus fire). */
  damageLog: { sourceUnitId: string; at: number; melee: boolean }[];
  /** Curación recibida por sanadores en ventana de healing sickness. */
  healLog: { sourceUnitId: string; at: number }[];
  /** Acumuladores de cargas pasivas */
  spellCharges: Record<string, { charges: number; updatedAt: number; max: number }>;
  statsTotals: { damageDealt: number; damageTaken: number; healingDone: number; overheal: number; shieldAbsorbed: number; kills: number; ccAppliedSeconds: number; bySpell: Record<string, AbilityStatTotals> };
  deathAt?: number;
}

export interface SoulLinkState {
  id: number;
  aId: string;
  bId: string;
  /** Equipo del lanzador: distingue aliado de enemigo en el enlace. */
  team: TeamId;
  casterId: string;
  expiresAt: number;
}

export interface BossSpawnSpec {
  bossId: string;
  hpScale: number;
  dmgScale: number;
}

export interface QueuedOrder {
  type: 'move' | 'attack' | 'attackMove' | 'cast';
  pos?: Vec2;
  targetUnitId?: string;
  abilityKey?: AbilityKey;
}

export interface Command {
  /** tick simulación al que pertenece la orden (para bloqueo determinista) */
  tick: number;
  player: TeamId;
  type: 'move' | 'attack' | 'attackMove' | 'cast' | 'stop' | 'hold' | 'select' | 'stance' | 'priority' | 'behavior';
  unitIds: string[];
  pos?: Vec2;
  targetUnitId?: string;
  abilityKey?: AbilityKey;
  /** Si es true en tiempo real, la orden se encola tras la orden actual (Mayús+clic). */
  queue?: boolean;
  /** Cambio de postura (orden persistente, no consume la acción del turno). */
  stance?: Stance;
  /** Cambio de prioridad de objetivo (orden persistente). */
  priority?: TargetPriority;
  /** Cambio de control Auto/Manual (orden persistente, no consume la acción del turno). */
  behaviorMode?: BehaviorMode;
  /** Cambio de perfil de comportamiento (puede incluir la instantánea del perfil). */
  behaviorProfileId?: string;
  behaviorProfile?: BehaviorProfile;
  /** Cambio de escuadrón ('1'..'4') para las unidades de la orden. */
  squadId?: string;
  /** Cambio de anclaje «mantenerse cerca de X». */
  anchor?: BehaviorAnchor;
  /** Cambio de radio del anclaje actual (metros). */
  anchorRadius?: number;
}

export interface ProjectileVisual {
  id: number;
  from: Vec2;
  to: Vec2;
  /** Progreso 0..1 */
  t: number;
  speed: number; // unidades por segundo (0 = instantáneo)
  kind: 'arrow' | 'bolt' | 'magic' | 'fire' | 'frost' | 'holy' | 'nature' | 'physical' | 'arcane';
  color?: string;
  sourceTeam: TeamId;
  targetUnitId?: string;
}

export interface EffectVisual {
  id: number;
  kind: 'circle' | 'ring' | 'cone' | 'line' | 'burst' | 'heal' | 'shield' | 'text';
  pos: Vec2;
  radius?: number;
  length?: number;
  angle?: number;
  width?: number;
  color?: string;
  ttl: number;
  maxTtl: number;
  label?: string;
}

export interface GroundEffect {
  id: number;
  spellId: string;
  team: TeamId;
  sourceUnitId: string;
  source: SpellSource;
  pos: Vec2;
  radius: number;
  remaining: number;
  interval: number;
  timer: number;
  node: any; // nodo spelleffectarea/spellindicationarea normalizado
  name: string;
}

export interface CombatLogEntry {
  id: number;
  t: number;
  text: string;
  team?: TeamId;
  kind: 'system' | 'kill' | 'damage' | 'heal' | 'cc' | 'cast';
}

export interface MatchResult {
  winner: TeamId | null;
  reason: 'elimination' | 'timeout' | 'surrender' | 'points' | 'relic';
  score: [number, number];
  /** Puntuación de objetivo (puntos capturados o reliquias entregadas) cuando aplica. */
  objectiveScore?: [number, number];
  duration: number;
}

/** Punto del mapa con reglas de objetivo (`points` / `relic`). */
export interface ObjectivePointDef {
  x: number;
  y: number;
  r: number;
  name: string;
}

/** Estado en vivo de una zona de captura por puntos. */
export interface ObjectiveZoneState {
  id: string;
  name: string;
  pos: Vec2;
  radius: number;
  owner: TeamId | null;
  /** Progreso de captura 0..1 del equipo que está capturando. */
  progress: number;
  progressTeam: TeamId | null;
  contested: boolean;
  present: [number, number];
}

/** Estado en vivo de la reliquia. */
export interface RelicState {
  pos: Vec2;
  home: Vec2;
  carrierId: string | null;
  state: 'ready' | 'carried' | 'dropped' | 'respawning';
  respawnAt: number;
  canPickupAt: number;
  captures: [number, number];
  target: number;
}

export interface TimelineTeamSample {
  hp: number;
  maxHp: number;
  alive: number;
  damage: number;
  healing: number;
  damageTaken: number;
  overheal: number;
  shieldAbsorbed: number;
  /** Puntuación de objetivo en este instante (si el modo la usa). */
  objective: number;
}

export interface TimelineSample {
  t: number;
  tick: number;
  teams: [TimelineTeamSample, TimelineTeamSample];
  units: Record<string, { x: number; y: number; hp: number; alive: boolean }>;
  /** Estado de objetivo en este instante (puntos o posición de la reliquia). */
  objective?: { points?: [number, number]; zones?: Array<{ owner: TeamId | null; progress: number }>; relic?: { x: number; y: number; state: string; carrierId: string | null } };
}

export interface TimelineEvent {
  id: number;
  t: number;
  tick: number;
  kind: 'kill' | 'cast' | 'bossPhase' | 'objective' | 'behavior' | 'squad';
  team?: TeamId;
  unitId?: string;
  spellId?: string;
  text: string;
  pos?: Vec2;
}

export interface HeatmapData {
  cellSize: number;
  cols: number;
  rows: number;
  maxDamage: number;
  /** Celdas con daño recibido agregado (valor en puntos de daño). */
  cells: Array<{ x: number; y: number; value: number; damage: number }>;
  deaths: Array<{ x: number; y: number; team: TeamId; t: number }>;
  /** Recorridos por unidad muestreados con la línea de tiempo. */
  trails: Record<string, Vec2[]>;
}

export interface PlayerSummary {
  team: TeamId;
  damage: number;
  healing: number;
  damageTaken: number;
  kills: number;
  alive: boolean;
}

export type { Localized, SupportLevel };
