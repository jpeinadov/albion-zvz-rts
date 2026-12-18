/**
 * Utilidades y efectos visuales procedurales (canvas 2D) para la batalla.
 * Todo se genera en tiempo de ejecución con colores, brillos y partículas
 * deterministas: no requiere descargar texturas externas ni assets con licencia.
 */
import type { Point } from './camera';

/** Hash determinista 0..1 a partir de un entero y una sal. */
export function hash01(seed: number, salt = 0): number {
  let x = Math.imul((seed | 0) ^ (salt * 0x9e3779b1), 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function parseColor(color: string): { r: number; g: number; b: number } {
  const c = String(color || '#ffffff').trim();
  if (c.startsWith('#')) {
    let hex = c.slice(1);
    if (hex.length === 3) hex = hex.split('').map((ch) => ch + ch).join('');
    if (hex.length >= 6) {
      const n = parseInt(hex.slice(0, 6), 16);
      if (Number.isFinite(n)) return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) {
    const parts = m[1].split(',').map((v) => parseFloat(v));
    if (parts.length >= 3) return { r: Math.round(parts[0]), g: Math.round(parts[1]), b: Math.round(parts[2]) };
  }
  return { r: 255, g: 255, b: 255 };
}

export function rgba(color: string, alpha: number): string {
  const { r, g, b } = parseColor(color);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

export function mixColor(a: string, b: string, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(ca.r + (cb.r - ca.r) * k);
  const g = Math.round(ca.g + (cb.g - ca.g) * k);
  const bl = Math.round(ca.b + (cb.b - ca.b) * k);
  return `rgb(${r},${g},${bl})`;
}

/** Resplandor circular suave (modo aditivo). */
export function drawSoftGlow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, alpha: number): void {
  if (radius <= 0 || alpha <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.42, rgba(color, alpha * 0.55));
  g.addColorStop(0.75, rgba(color, alpha * 0.16));
  g.addColorStop(1, rgba(color, 0));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Destello de estrella de 4 puntas. */
export function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha: number, rotation = 0): void {
  if (size <= 0 || alpha <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(size * 0.14, -size * 0.14, size, 0);
  ctx.quadraticCurveTo(size * 0.14, size * 0.14, 0, size);
  ctx.quadraticCurveTo(-size * 0.14, size * 0.14, -size, 0);
  ctx.quadraticCurveTo(-size * 0.14, -size * 0.14, 0, -size);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export interface ProjectileFxInput {
  head: Point;
  tail: Point;
  kind: string;
  color?: string;
  t: number;
  time: number;
  id: number;
  dpr: number;
}

const PROJECTILE_PALETTE: Record<string, string> = {
  arrow: '#f0d9a6',
  bolt: '#b6e2ff',
  physical: '#f2cc8a',
  magic: '#c0a2ff',
  fire: '#ff9a45',
  frost: '#8fe9ff',
  holy: '#ffe38f',
  nature: '#8fe39a',
  arcane: '#ea9dfc',
};

/** Proyectil estilizado con estela, núcleo luminoso y motas según su tipo. */
export function drawProjectileFx(ctx: CanvasRenderingContext2D, input: ProjectileFxInput): void {
  const { head, tail, kind, t, time, id, dpr: d } = input;
  const dx = head.x - tail.x;
  const dy = head.y - tail.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const angle = Math.atan2(dy, dx);
  const primary = PROJECTILE_PALETTE[kind] ?? input.color ?? '#ffe7a3';
  const accent = input.color && kind !== 'fire' && kind !== 'frost' && kind !== 'holy' && kind !== 'nature' ? input.color : primary;

  ctx.save();
  ctx.lineCap = 'round';

  // Estela luminosa común.
  if (kind !== 'arrow') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
    grad.addColorStop(0, rgba(primary, 0));
    grad.addColorStop(0.55, rgba(primary, 0.28));
    grad.addColorStop(1, rgba(primary, 0.85));
    ctx.strokeStyle = grad;
    ctx.lineWidth = (kind === 'fire' ? 6 : kind === 'holy' || kind === 'frost' || kind === 'nature' ? 4.2 : 3.6) * d;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(head.x, head.y);
    ctx.stroke();
    ctx.restore();
  }

  if (kind === 'arrow') {
    // Astil de madera, punta metálica y plumas.
    ctx.strokeStyle = 'rgba(26, 19, 12, 0.85)';
    ctx.lineWidth = 3.2 * d;
    ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(head.x, head.y); ctx.stroke();
    ctx.strokeStyle = '#e5cc95';
    ctx.lineWidth = 1.5 * d;
    ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(head.x, head.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 227, 160, 0.55)';
    ctx.lineWidth = 1 * d;
    ctx.beginPath(); ctx.moveTo(tail.x + nx * 2.5 * d, tail.y + ny * 2.5 * d); ctx.lineTo(tail.x - nx * 2.5 * d, tail.y - ny * 2.5 * d); ctx.stroke();
    // Punta.
    ctx.fillStyle = '#ffe9bd';
    ctx.beginPath();
    ctx.moveTo(head.x + ux * 6.5 * d, head.y + uy * 6.5 * d);
    ctx.lineTo(head.x - ux * 3.5 * d + nx * 3.2 * d, head.y - uy * 3.5 * d + ny * 3.2 * d);
    ctx.lineTo(head.x - ux * 1.6 * d, head.y - uy * 1.6 * d);
    ctx.lineTo(head.x - ux * 3.5 * d - nx * 3.2 * d, head.y - uy * 3.5 * d - ny * 3.2 * d);
    ctx.closePath(); ctx.fill();
    // Brillo tenue de punta.
    drawSoftGlow(ctx, head.x, head.y, 7 * d, '#ffe0a3', 0.35);
    ctx.restore();
    return;
  }

  if (kind === 'fire') {
    drawSoftGlow(ctx, head.x, head.y, 18 * d, '#ff7b2c', 0.65);
    // Llamarada trasera.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const back = (2 + i * 3.2 + (time * 24 % 2)) * d;
      const off = (hash01(id, i + 3) - 0.5) * 5 * d;
      const r = (2.6 - i * 0.45) * d;
      ctx.fillStyle = rgba(i < 2 ? '#ffd27a' : '#ff7b2c', 0.55 - i * 0.11);
      ctx.beginPath();
      ctx.arc(head.x - ux * back + nx * off, head.y - uy * back + ny * off, Math.max(0.6 * d, r), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#fff2c4';
    ctx.beginPath(); ctx.arc(head.x, head.y, 3.2 * d, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'frost') {
    drawSoftGlow(ctx, head.x, head.y, 14 * d, '#7fdcff', 0.55);
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(angle);
    ctx.fillStyle = '#e6fbff';
    ctx.beginPath();
    ctx.moveTo(7.5 * d, 0);
    ctx.lineTo(0, 3.6 * d);
    ctx.lineTo(-6.5 * d, 0);
    ctx.lineTo(0, -3.6 * d);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba('#7fe3ff', 0.9);
    ctx.lineWidth = 1.2 * d; ctx.stroke();
    ctx.restore();
    drawStar(ctx, head.x + nx * 4 * d, head.y + ny * 4 * d, 4.5 * d, '#dff8ff', 0.75, time * 2 + id);
  } else if (kind === 'holy') {
    drawSoftGlow(ctx, head.x, head.y, 16 * d, '#ffe08a', 0.6);
    drawStar(ctx, head.x, head.y, 10 * d, '#fff3c4', 0.95, time * 1.6 + id);
    ctx.fillStyle = '#fffdf2';
    ctx.beginPath(); ctx.arc(head.x, head.y, 2.8 * d, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'nature') {
    drawSoftGlow(ctx, head.x, head.y, 13 * d, '#7fe08f', 0.5);
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(angle + Math.sin(time * 8 + id) * 0.25);
    ctx.fillStyle = '#c9f7b7';
    ctx.beginPath(); ctx.ellipse(0, 0, 7 * d, 3.2 * d, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(60, 130, 70, 0.65)';
    ctx.lineWidth = 1 * d;
    ctx.beginPath(); ctx.moveTo(-6 * d, 0); ctx.lineTo(6 * d, 0); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 3; i++) {
      const back = (3 + i * 3.4) * d;
      drawStar(ctx, head.x - ux * back + nx * (hash01(id, i + 20) - 0.5) * 8 * d, head.y - uy * back + ny * (hash01(id, i + 20) - 0.5) * 8 * d, 2.6 * d, '#b8f2a5', 0.55 - i * 0.12, i + time);
    }
  } else if (kind === 'magic' || kind === 'arcane') {
    drawSoftGlow(ctx, head.x, head.y, 15 * d, primary, 0.58);
    ctx.fillStyle = '#f6ecff';
    ctx.beginPath(); ctx.arc(head.x, head.y, 3 * d, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 2; i++) {
      const a = time * (kind === 'arcane' ? 10 : 7) + i * Math.PI + id;
      const rr = 6 * d;
      drawStar(ctx, head.x + Math.cos(a) * rr, head.y + Math.sin(a) * rr, 3.4 * d, mixColor(primary, '#ffffff', 0.4), 0.75, a);
    }
    drawStar(ctx, head.x, head.y, 8 * d, rgba(primary, 0.6) ? mixColor(primary, '#ffffff', 0.35) : primary, 0.75, time * 1.4 + id);
  } else {
    // bolt / physical / resto: proyectil brillante.
    drawSoftGlow(ctx, head.x, head.y, 11 * d, accent, 0.5);
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(angle);
    ctx.fillStyle = '#f4fbff';
    ctx.beginPath();
    ctx.moveTo(6.5 * d, 0); ctx.lineTo(0, 2.4 * d); ctx.lineTo(-4 * d, 0); ctx.lineTo(0, -2.4 * d);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  void t;
  ctx.restore();
}

/** Aura de estado (escudo, aturdimiento, ralentización, canalización) alrededor de una ficha. */
export function drawStatusAuras(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  statuses: { kind: string; ccType?: string; remaining: number }[],
  time: number,
  shield: number,
  d: number,
  isCasting: 'cast' | 'channel' | null,
  castColor: string,
): void {
  if (shield > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(cx - rx * 0.2, cy - ry * 0.35, rx * 0.1, cx, cy, Math.max(rx, ry) * 1.28);
    grad.addColorStop(0, 'rgba(140, 200, 255, 0.02)');
    grad.addColorStop(0.72, 'rgba(110, 190, 255, 0.10)');
    grad.addColorStop(0.9, 'rgba(150, 225, 255, 0.30)');
    grad.addColorStop(1, 'rgba(140, 200, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.24, ry * 1.24, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(175, 232, 255, 0.7)';
    ctx.lineWidth = 1.5 * d;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.18, ry * 1.18, -0.15 + Math.sin(time * 1.4) * 0.1, 0.35, 2.5); ctx.stroke();
    ctx.restore();
  }
  const stun = statuses.some((s) => s.kind === 'cc' && s.ccType === 'stun');
  if (stun) {
    for (let i = 0; i < 3; i++) {
      const a = time * 4.2 + i * (Math.PI * 2 / 3);
      const sx = cx + Math.cos(a) * rx * 0.95;
      const sy = cy - ry * 0.9 + Math.sin(a) * ry * 0.32;
      drawStar(ctx, sx, sy, 4.6 * d, '#ffd166', 0.9, a);
    }
  }
  const slow = statuses.some((s) => s.kind === 'cc' && s.ccType === 'slow');
  if (slow) {
    ctx.save();
    ctx.strokeStyle = 'rgba(140, 220, 255, 0.5)';
    ctx.lineWidth = 1.3 * d;
    ctx.setLineDash([4 * d, 5 * d]);
    ctx.lineDashOffset = time * 12;
    ctx.beginPath(); ctx.ellipse(cx, cy + ry * 0.46, rx * 1.08, ry * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  if (isCasting) {
    const pulse = 0.55 + 0.35 * Math.sin(time * 9);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(castColor, pulse);
    ctx.lineWidth = 2 * d;
    ctx.setLineDash(isCasting === 'channel' ? [5 * d, 4 * d] : [2.5 * d, 3.5 * d]);
    ctx.lineDashOffset = -time * 24;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * (1.22 + 0.06 * Math.sin(time * 7)), ry * (1.22 + 0.06 * Math.sin(time * 7)), 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    const sparks = isCasting === 'channel' ? 4 : 2;
    for (let i = 0; i < sparks; i++) {
      const a = time * 3 + i * (Math.PI * 2 / sparks);
      const r = rx * 1.15;
      drawSoftGlow(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, 3.5 * d, castColor, pulse * 0.8);
    }
  }
}
