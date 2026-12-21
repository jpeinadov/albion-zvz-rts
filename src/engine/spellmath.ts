import { spells } from '../data';
import type { RawSpell } from '../data/types';
import {
  ccDuration, damageFactor, effectiveCooldown, healingFactor, resistancePoints,
} from './stats';
import type { SpellSource } from './types';
import { arr, num } from './util';

export type TargetKind = 'enemy' | 'ally' | 'self' | 'ground' | 'any' | 'corpse';

export function getSpell(id: string | null | undefined): RawSpell | undefined {
  return id ? spells[id] : undefined;
}

export function targetKind(sp: RawSpell): TargetKind {
  const t = String(sp.target ?? 'self');
  if (t === 'ground') return 'ground';
  // Aliado derribado (Resurrección): objetivo de unidad, no suelo.
  if (t === 'knockeddownfriendplayer' || t === 'knockeddownplayer' || t === 'knockeddownfriend') return 'corpse';
  // Objetivos sin restricción de bando: Enlace de almas (allunmounted), objetivos
  // 'other' (atadura, marca de sacrificio, intercambio, carga de escudo) y 'all' /
  // 'allplayers' que en los datos permiten apuntar a enemigo, aliado o uno mismo
  // (Sombra interior, Imitar, Defensa dinámica, Prisión glacial, Explosión de llamas).
  if (t === 'allunmounted' || t === 'all' || t === 'allplayers' || t === 'other') return 'any';
  if (t === 'enemy' || t.startsWith('enemy')) return 'enemy';
  if (t.startsWith('friend')) return 'ally';
  // Objetivos guardados por storetargets: se resuelven en castAbility con el objetivo almacenado.
  if (t === 'storedtarget') return 'ground';
  if (t === 'self' || t === 'caster') return 'self';
  return 'self';
}

export interface TargetingInfo {
  kind: TargetKind;
  /** Cómo se apunta: al suelo, a una unidad o sobre uno mismo. */
  deliverance: 'ground' | 'unit' | 'self';
  isGround: boolean;
  isUnitTarget: boolean;
  isSelf: boolean;
  /** Radio de área alrededor del punto/objetivo (0 si es de objetivo único). */
  areaRadius: number;
  /** Primera forma de área de spelleffectarea (para la vista previa de suelo). */
  shape: Shape | null;
  /** Posición del área en los datos: atcaster, attarget o ''. */
  shapePosition: string;
  castTime: number;
  hasCastTime: boolean;
  hasChannel: boolean;
  channel: ChannelTiming | null;
  /** Tanto el casteo como la canalización se interrumpen al moverse. */
  interruptedByMovement: boolean;
  /** Etiqueta corta para la barra de habilidades. */
  shortTargetEs: string;
  /** Descripción del tipo de objetivo (p. ej. «Suelo · área 3,5 m»). */
  targetDescriptionEs: string;
  /** Tipo de ejecución (Instantánea / Casteo 1,2 s / Canalización · 4 pulsos cada 0,5 s). */
  actionLabelEs: string;
}

/**
 * Clasifica un hechizo por tipo de objetivo (suelo/área vs objetivo de unidad)
 * y por forma de ejecución (instantánea, casteo y/o canalización).
 */
export function targetingInfo(sp: RawSpell | undefined): TargetingInfo | null {
  if (!sp) return null;
  const kind = targetKind(sp);
  const castTime = castTimeOf(sp);
  const channel = channelTiming(sp);
  const hasChannel = !!channel;
  const seas = arr(sp.spelleffectarea).filter((x) => x && typeof x === 'object');
  const firstSea = seas.find((x) => x.effect && x.effect !== 'none') ?? seas[0];
  const shape = firstSea ? areaShape(firstSea) : null;
  const shapePosition = firstSea && firstSea.position != null ? String(firstSea.position) : '';
  let areaRadius = shape?.kind === 'circle' ? (shape.radius ?? 0) : 0;
  if (!(areaRadius > 0)) {
    for (const d of [...arr(sp.directattributechange), ...arr(sp.attributechangeovertime), ...arr(sp.buffovertime)]) {
      areaRadius = Math.max(areaRadius, num(d?.effectarearadius, 0));
    }
  }
  if (!(areaRadius > 0)) areaRadius = primaryDeliveryRadius(sp);
  if (!(areaRadius > 0) && shape && (shape.kind === 'cone' || shape.kind === 'line')) areaRadius = shape.outer ?? shape.length ?? 0;
  const isGround = kind === 'ground';
  const isSelf = kind === 'self';
  const isUnitTarget = kind === 'enemy' || kind === 'ally' || kind === 'any' || kind === 'corpse';
  const castLabel = castTime > 0.01 ? 'Casteo ' + formatSeconds(castTime) : '';
  const channelLabel = channel
    ? 'Canalización ' + formatSeconds(channel.duration) + ' · ' + channel.ticks + (channel.ticks === 1 ? ' pulso' : ' pulsos') + (channel.ticks > 1 ? ' cada ' + formatSeconds(channel.interval) : '')
    : '';
  const actionLabelEs = castLabel && channelLabel ? castLabel + ' + ' + channelLabel : castLabel || channelLabel || 'Instantánea';
  const targetDescriptionEs = kind === 'ground'
    ? 'Suelo' + (areaRadius > 0 ? ' · área ' + formatNumber(areaRadius) + ' m' : ' · área')
    : kind === 'enemy' ? 'Objetivo enemigo'
      : kind === 'ally' ? 'Aliado'
        : kind === 'any' ? 'Cualquier unidad'
          : kind === 'corpse' ? 'Aliado derribado'
            : 'Propia';
  const shortTargetEs = kind === 'ground' ? 'SUELO' : kind === 'enemy' ? 'OBJETIVO' : kind === 'ally' ? 'ALIADO' : kind === 'any' ? 'CUALQUIERA' : kind === 'corpse' ? 'DERRIBADO' : 'PROPIA';
  const channelNode = sp.channelingspell as any;
  const channelAllowsMove = hasChannel && (channelNode?.allowmovement === 'true' || channelNode?.allowmovement === true);
  return {
    kind,
    deliverance: isGround ? 'ground' : isSelf ? 'self' : 'unit',
    isGround, isUnitTarget, isSelf,
    areaRadius, shape, shapePosition,
    castTime, hasCastTime: castTime > 0.01, hasChannel, channel,
    interruptedByMovement: castTime > 0.01 || (hasChannel && !channelAllowsMove),
    shortTargetEs, targetDescriptionEs, actionLabelEs,
  };
}

export function isGroundSpell(sp: RawSpell): boolean {
  return targetKind(sp) === 'ground';
}

export function isUnitTargetSpell(sp: RawSpell): boolean {
  const k = targetKind(sp);
  return k === 'enemy' || k === 'ally' || k === 'any' || k === 'corpse';
}

/**
 * Enfriamiento base del hechizo: el valor `@recastdelay` del cliente. Un valor
 * explícito de 0 significa que la habilidad no tiene enfriamiento (p. ej. Fire
 * Bolt, Ice Shard, Unstable Projectile), no que deba inventarse uno. Si el campo
 * falta, se usa el `timeoutcooldown` del nodo multispell (enfriamiento tras la
 * ventana de combo) y, si tampoco existe, 0.
 */
export function baseCooldown(sp: RawSpell): number {
  if (sp.recastdelay !== undefined && sp.recastdelay !== null && sp.recastdelay !== '') {
    const direct = num(sp.recastdelay, NaN);
    if (Number.isFinite(direct)) return Math.max(0, direct);
  }
  const msRaw = sp.multispell?.timeoutcooldown;
  if (msRaw !== undefined && msRaw !== null && msRaw !== '') {
    const ms = num(msRaw, NaN);
    if (Number.isFinite(ms)) return Math.max(0, ms);
  }
  return 0;
}

export interface ChannelTiming {
  ticks: number;
  interval: number;
  initial: number;
  /** Duración total de la canalización del cliente: initial + (ticks − 1) × interval. */
  duration: number;
  /** Retardo de impacto de cada pulso (p. ej. Lluvia de flechas: 0,5 s), si existe. */
  hitDelay: number;
}

/** Tiempos de canalización de un hechizo a partir de su nodo `channelingspell`. */
export function channelTiming(sp: RawSpell | undefined | null): ChannelTiming | null {
  const node = arr(sp?.channelingspell)[0];
  if (!node || typeof node !== 'object') return null;
  const ticks = Math.max(1, num(node.effectcount, 1) || 1);
  const interval = Math.max(0.05, num(node.effectinterval, 1) || 1);
  const initial = Math.max(0, num(node.initialeffectinterval, 0));
  const duration = Math.max(0, initial + interval * (ticks - 1));
  const hitDelay = Math.max(0, num(node.hitdelay, 0));
  return { ticks, interval, initial, duration, hitDelay };
}

/** Duración total de la canalización en segundos (0 si el hechizo no canaliza). */
export function channelDuration(sp: RawSpell | undefined | null): number {
  return channelTiming(sp)?.duration ?? 0;
}

export function baseEnergyCost(sp: RawSpell): { amount: number; relative: boolean } {
  const relative = sp.energyusageisrelative === 'true' || sp.energyusageisrelative === true;
  return { amount: num(sp.energyusage, 0), relative };
}

export function castTimeOf(sp: RawSpell): number {
  return num(sp.castingtime, 0);
}

export function rangeOf(sp: RawSpell): number {
  return num(sp.castrange, 0);
}

export function minRangeOf(sp: RawSpell): number {
  return num(sp.castrangemin, 0);
}

export function maxTargetsOf(node: any): number {
  return num(node?.maxeffectareatargets, 0) || num(node?.maxtargets, 0) || 99;
}

export interface Shape {
  kind: 'circle' | 'cone' | 'line';
  radius?: number;
  angle?: number;
  inner?: number;
  outer?: number;
  length?: number;
  width?: number;
}

function distanceEnd(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return 0;
  const parts = v.split(';').map((s) => s.trim()).filter(Boolean);
  let best = 0;
  for (const part of parts) {
    const m = part.match(/-?\d+(?:\.\d+)?/g);
    if (!m) continue;
    const n = Number(m[m.length - 1]);
    if (Number.isFinite(n)) best = Math.max(best, Math.abs(n));
  }
  return best;
}

function findShape(node: any, distance: number): Shape | null {
  if (!node || typeof node !== 'object') return null;
  const dist = Math.max(distance, distanceEnd(node.distance));
  if (node.arc && typeof node.arc === 'object') {
    const inner = num(node.arc.innerradius, 0) || distanceEnd(node.arc.innerradius);
    const outer = num(node.arc.outerradius, dist) || distanceEnd(node.arc.outerradius) || Math.max(1, dist);
    return {
      kind: 'cone',
      angle: num(node.arc.angle, 30) || 30,
      inner,
      outer,
    };
  }
  if (node.circle && typeof node.circle === 'object') {
    // Los radios pueden ser expresiones dinámicas del cliente ("2-8.5", "AS0:0;2.0:4;…"):
    // se toma el valor máximo como radio efectivo del área.
    const radius = num(node.circle.radius, 0) || distanceEnd(node.circle.radius);
    return { kind: 'circle', radius };
  }
  if (node.rectangle && typeof node.rectangle === 'object') {
    const width = num(node.rectangle.width, 2) || distanceEnd(node.rectangle.width) || 2;
    const height = num(node.rectangle.height, dist) || distanceEnd(node.rectangle.height) || dist;
    return { kind: 'line', width, length: Math.max(dist, height, 1) };
  }
  if (node.node) {
    for (const child of arr(node.node)) {
      const s = findShape(child, dist);
      if (s) return s;
    }
  }
  if (node.shape) return findShape(node.shape.node ?? node.shape, dist);
  return null;
}

export function areaShape(areaNode: any): Shape | null {
  if (!areaNode) return null;
  const shape = areaNode.area?.shape ?? areaNode.shape ?? areaNode;
  const found = findShape(shape, 0);
  if (found) return found;
  if (areaNode.area?.fill) {
    return { kind: 'circle', radius: num(areaNode.area.fill.circle?.radius, 0) || 0 };
  }
  return null;
}

/** Radio de un área circular indicada en el nodo (spellindicationarea o dummy/nop). */
export function indicationRadius(node: any): number {
  if (!node || typeof node !== 'object') return 0;
  const direct = num(node.effectarearadius, 0);
  if (direct > 0) return direct;
  const sh = areaShape(node);
  if (sh?.kind === 'circle') return sh.radius ?? 0;
  const ind = node.spellindicationarea;
  if (ind) {
    const r = areaShape(ind);
    if (r?.kind === 'circle') return r.radius ?? 0;
  }
  return 0;
}

export function primaryDeliveryRadius(sp: RawSpell): number {
  for (const key of ['nop', 'dummy', 'spellindicationarea', 'channelingspell']) {
    const r = indicationRadius(sp[key]);
    if (r > 0) return r;
  }
  const sea = arr(sp.spelleffectarea)[0];
  if (sea) {
    const s = areaShape(sea);
    if (s?.kind === 'circle') return s.radius ?? 0;
  }
  return 0;
}

export function hasChannel(sp: RawSpell): boolean {
  return !!sp.channelingspell;
}

export function formatSeconds(v: number): string {
  return (Math.round(v * 100) / 100).toString().replace('.', ',') + ' s';
}

export function formatNumber(v: number): string {
  return Math.round(v * 10) / 10 + '';
}

export interface SpellPreview {
  cooldown: number;
  energy: number;
  range: number;
  castTime: number;
  lines: string[];
  targeting: TargetingInfo | null;
  targetDescriptionEs: string;
  shortTargetEs: string;
  actionLabelEs: string;
  interruptedByMovement: boolean;
  hasChannel: boolean;
  /** Ventana de combo (multispell) y enfriamiento si no se encadena, si aplica. */
  comboWindow?: number;
  cooldownAfterWindow?: number;
  castTimeEffective?: number;
}

export function previewSpell(spellId: string, source: SpellSource, stats?: { cooldownReduction: number; castTimeReduction: number; energyCostReduction: number }): SpellPreview {
  const sp = spells[spellId];
  if (!sp) {
    return { cooldown: 0, energy: 0, range: 0, castTime: 0, lines: ['Hechizo no disponible'], targeting: null, targetDescriptionEs: '', shortTargetEs: '', actionLabelEs: 'Instantánea', interruptedByMovement: false, hasChannel: false };
  }
  const s = stats ?? { cooldownReduction: 0, castTimeReduction: 0, energyCostReduction: 0 };
  const cd = baseCooldown(sp);
  const en = baseEnergyCost(sp).amount;
  const lines = previewEffects(spellId, source, 0);
  const cdr = Math.max(0, Math.min(0.999, s.cooldownReduction));
  const info = targetingInfo(sp)!;
  const ctr = Math.max(0, Math.min(0.9, s.castTimeReduction));
  const multi = arr(sp.multispell)[0];
  const timeoutRaw = multi ? num(multi.timeoutcooldown, NaN) : NaN;
  const windowRaw = multi ? num(multi.timewindow, NaN) : NaN;
  const castTimeEff = castTimeOf(sp) * (1 - ctr);
  const castLabel = castTimeEff > 0.01 ? 'Casteo ' + formatSeconds(castTimeEff) : '';
  const channelLabel = info.channel
    ? 'Canalización ' + formatSeconds(info.channel.duration) + ' · ' + info.channel.ticks + (info.channel.ticks === 1 ? ' pulso' : ' pulsos') + (info.channel.ticks > 1 ? ' cada ' + formatSeconds(info.channel.interval) : '')
    : '';
  const actionLabelEs = castLabel && channelLabel ? castLabel + ' + ' + channelLabel : castLabel || channelLabel || 'Instantánea';
  return {
    cooldown: effectiveCooldown(baseCooldown(sp), cdr),
    energy: en * (1 - s.energyCostReduction),
    range: rangeOf(sp),
    castTime: castTimeEff,
    lines,
    targeting: info,
    targetDescriptionEs: info.targetDescriptionEs,
    shortTargetEs: info.shortTargetEs,
    actionLabelEs,
    interruptedByMovement: info.interruptedByMovement,
    hasChannel: info.hasChannel,
    comboWindow: Number.isFinite(windowRaw) ? Math.max(0, windowRaw) : undefined,
    cooldownAfterWindow: Number.isFinite(timeoutRaw) ? effectiveCooldown(Math.max(0, timeoutRaw), cdr) : undefined,
    castTimeEffective: castTimeEff,
  };
}

const STAT_LABELS: Record<string, string> = {
  movespeedbonus: 'Velocidad de movimiento',
  physicalarmor: 'Armadura',
  magicresistance: 'Resistencia mágica',
  crowdcontrolresistance: 'Resistencia a CC',
  physicalattackdamagebonus: 'Daño de ataque físico',
  magicattackdamagebonus: 'Daño de ataque mágico',
  physicalspelldamagebonus: 'Daño de habilidad física',
  magicspelldamagebonus: 'Daño de habilidad mágica',
  bonusdefensevsplayers: 'Defensa contra jugadores',
  bonusdamagevsplayers: 'Daño contra jugadores',
  bonusccdurationvsplayers: 'Duración de CC contra jugadores',
  healbonus: 'Curación realizada',
  healmodifier: 'Curación recibida',
  hitpointsmaxbonus: 'Salud máxima',
  attackspeedbonus: 'Velocidad de ataque',
  magiccooldownreduction: 'Reducción de enfriamiento',
  magiccasttimereduction: 'Reducción de tiempo de lanzamiento',
  energycostreduction: 'Coste de energía',
  hitpointsregenerationbonus: 'Regeneración de salud',
  energyregenerationbonus: 'Regeneración de energía',
  healingsicknessmodifier: 'Penalización de curación',
};

const PERCENT_STATS = new Set([
  'movespeedbonus', 'physicalattackdamagebonus', 'magicattackdamagebonus', 'physicalspelldamagebonus',
  'magicspelldamagebonus', 'bonusdefensevsplayers', 'bonusdamagevsplayers', 'bonusccdurationvsplayers',
  'healbonus', 'healmodifier', 'hitpointsmaxbonus', 'attackspeedbonus', 'magiccooldownreduction',
  'magiccasttimereduction', 'energycostreduction', 'hitpointsregenerationbonus', 'energyregenerationbonus',
  'healmodifier', 'healingsicknessmodifier',
]);

function isMobTarget(t: string): boolean {
  return t.includes('mob');
}

function targetLabel(t: string): string {
  if (t.startsWith('enemy')) return 'enemigos';
  if (t.startsWith('friend') || t === 'ally') return 'aliados';
  if (t === 'self' || t === 'Caster') return 'tú';
  return 'objetivo';
}

export function previewEffects(spellId: string, source: SpellSource, radiusOverride = 0): string[] {
  const lines: string[] = [];
  const visited = new Set<string>();
  const df = damageFactor(source);
  const hf = healingFactor(source);
  const add = (s: string) => { if (!lines.includes(s)) lines.push(s); };
  const walk = (sp: RawSpell, depth: number, ctxTarget = '') => {
    if (!sp || depth > 5) return;
    const idem = sp.uniquename;
    if (depth > 0 && visited.has(idem)) return;
    if (depth > 0) visited.add(idem);
    const dac = arr(sp.directattributechange);
    for (const d of dac) {
      if (!d || typeof d !== 'object') continue;
      const t = String(d.target ?? ctxTarget ?? '');
      if (isMobTarget(t)) continue;
      const attr = String(d.attribute ?? 'health');
      const change = num(d.change, 0);
      const radius = num(d.effectarearadius, 0) || radiusOverride;
      const area = radius > 0 ? ' en área de ' + formatNumber(radius) + ' m' : '';
      if (attr === 'health' && change < 0) {
        const dtype = String(d.effecttype ?? 'true') === 'magic' ? 'mágico' : String(d.effecttype ?? 'true') === 'physical' ? 'físico' : 'verdadero';
        add(targetLabel(t) + ': ' + formatNumber(Math.abs(change) * df) + ' de daño ' + dtype + area);
      } else if (attr === 'health' && change > 0) {
        add(targetLabel(t) + ': +' + formatNumber(change * hf) + ' de salud' + area);
      } else if (attr === 'energy') {
        add(targetLabel(t) + ': ' + (change > 0 ? '+' : '') + formatNumber(change) + ' de energía');
      }
    }
    for (const d of arr(sp.attributechangeovertime)) {
      if (!d || typeof d !== 'object') continue;
      const t = String(d.target ?? ctxTarget ?? '');
      if (isMobTarget(t)) continue;
      const attr = String(d.attribute ?? 'health');
      const change = num(d.change, 0);
      const count = Math.max(1, num(d.count, 1));
      const interval = num(d.interval, 1);
      if (attr === 'health') {
        if (change < 0) {
          add('Daño periódico (' + targetLabel(t) + '): ' + formatNumber(Math.abs(change) * df) + ' cada ' + formatNumber(interval) + ' s × ' + count);
        } else if (change > 0) {
          add('Curación periódica (' + targetLabel(t) + '): +' + formatNumber(change * hf) + ' cada ' + formatNumber(interval) + ' s × ' + count);
        }
      }
    }
    const buffs = arr(sp.buffovertime);
    for (const b of buffs) {
      if (!b || typeof b !== 'object') continue;
      const t = String(b.target ?? ctxTarget ?? '');
      if (isMobTarget(t)) continue;
      const type = String(b.type ?? '');
      const raw = num(b.value, 0);
      const time = num(b.time, 0);
      let text = '';
      if (type === 'physicalarmor' || type === 'magicresistance' || type === 'crowdcontrolresistance') {
        const pts = resistancePoints(raw, source);
        const name = type === 'physicalarmor' ? 'Armadura' : type === 'magicresistance' ? 'Resistencia mágica' : 'Resistencia a CC';
        text = name + ' ' + (raw >= 0 ? '+' : '') + formatNumber(pts) + (time > 0 ? ' durante ' + formatNumber(time) + ' s' : '');
      } else if (PERCENT_STATS.has(type)) {
        const label = STAT_LABELS[type] ?? type;
        text = label + ' ' + (raw >= 0 ? '+' : '') + formatNumber(raw * 100) + '%' + (time > 0 ? ' durante ' + formatNumber(time) + ' s' : '');
      }
      if (text) add(targetLabel(t) + ': ' + text);
    }
    const shields = arr(sp.damageshield);
    for (const sh of shields) {
      if (!sh || typeof sh !== 'object') continue;
      add('Escudo: absorbe ' + formatNumber(num(sh.damageabsorbed, 0) * df) + ' durante ' + formatNumber(num(sh.time, 0)) + ' s');
    }
    const ccNodes: Array<[string, string]> = [['stun', 'Aturde'], ['root', 'Inmoviliza'], ['silence', 'Silencia'], ['cannotattack', 'Impide atacar'], ['forcedmovement', 'Movimiento forzado'], ['knockback', 'Empuje'], ['pull', 'Atrae']];
    for (const [key, label] of ccNodes) {
      for (const cc of arr(sp[key])) {
        if (!cc || typeof cc !== 'object') continue;
        const t = String(cc.target ?? ctxTarget ?? '');
        if (isMobTarget(t)) continue;
        const base = num(cc.time, 0);
        if (base <= 0) continue;
        const dur = key === 'knockback' || key === 'forcedmovement' || key === 'pull' ? base : ccDuration(base, source, false);
        add(label + ' (' + targetLabel(t) + ') durante ' + formatNumber(dur) + ' s');
      }
    }
    const unknown = arr(sp.mystery);
    void unknown;
    for (const child of arr(sp.applyspell)) {
      if (!child || typeof child !== 'object' || !child.spell) continue;
      const childTarget = String(child.target ?? ctxTarget ?? '');
      if (isMobTarget(childTarget)) continue;
      const childSpell = spells[child.spell];
      if (!childSpell) continue;
      let extra = '';
      const chance = child.IfSpellActive;
      void chance;
      const r = num(child.effectarearadius, 0) || radiusOverride;
      if (r > 0) extra = ' · radio ' + formatNumber(r) + ' m';
      walk(childSpell, depth + 1, childTarget);
      if (extra && lines.length) {
        const last = lines[lines.length - 1];
        if (!last.includes('radio') && !last.includes('área')) lines[lines.length - 1] = last + extra;
      }
    }
  };
  const root = spells[spellId];
  if (!root) return ['Hechizo no disponible'];
  walk(root, 0, '');
  const ch = root.channelingspell;
  if (ch) {
    const count = Math.max(1, num(ch.effectcount, 1));
    if (count > 1) add('Canalización: se repite ' + count + ' veces (cada ' + formatNumber(num(ch.effectinterval, 1)) + ' s)');
    const buffs = arr(ch.buffovertime);
    for (const b of buffs) {
      const type = String(b.type ?? '');
      if (PERCENT_STATS.has(type)) add(STAT_LABELS[type] + ' +' + formatNumber(num(b.value, 0) * 100) + '% durante ' + formatNumber(num(b.time, 0)) + ' s');
    }
    const d = ch.directattributechange;
    for (const one of arr(d)) {
      if (one && num(one.change, 0) < 0) {
        const dtype = String(one.effecttype ?? 'true') === 'magic' ? 'mágico' : 'físico';
        add('Por pulso: ' + formatNumber(Math.abs(num(one.change, 0)) * df) + ' de daño ' + dtype + ' en ' + formatNumber(num(one.effectarearadius, 0)) + ' m');
      }
    }
  }
  return lines;
}
