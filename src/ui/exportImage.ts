import type { World } from '../engine/world';

export type HeatmapMode = 'off' | 'damage' | 'deaths' | 'trails';

/** Dibuja una captura cenital del mapa (con capa de calor opcional) en un canvas nuevo. */
export function battleSnapshotCanvas(world: World, mode: HeatmapMode = 'off'): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const S = 24;
    const W = world.map.width;
    const H = world.map.height;
    const padL = 24; const padT = 46; const padR = 24; const padB = 28;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * S + padL + padR);
    canvas.height = Math.round(H * S + padT + padB);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const theme = world.map.theme;
    const ox = padL; const oy = padT;
    const X = (x: number) => ox + x * S;
    const Y = (y: number) => oy + y * S;
    // Fondo y cabecera.
    const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bg.addColorStop(0, '#0d1116'); bg.addColorStop(1, '#07090c');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#f0e4cc';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(world.map.name + ' · ' + world.objectiveLabel() + (mode === 'damage' ? ' · Mapa de calor (daño)' : mode === 'deaths' ? ' · Mapa de calor (bajas)' : mode === 'trails' ? ' · Recorridos' : ''), ox, 22);
    ctx.fillStyle = '#8fa2b8';
    ctx.font = '500 11px Inter, system-ui, sans-serif';
    ctx.fillText('Semilla ' + String(world.initialSetup.seed) + ' · ' + world.mode + ' · ' + world.time.toFixed(1) + ' s', ox + 2, 40);
    // Terreno.
    ctx.fillStyle = theme.ground;
    ctx.fillRect(X(0), Y(0), W * S, H * S);
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 2; x < W; x += 2) { ctx.moveTo(X(x), Y(0)); ctx.lineTo(X(x), Y(H)); }
    for (let y = 2; y < H; y += 2) { ctx.moveTo(X(0), Y(y)); ctx.lineTo(X(W), Y(y)); }
    ctx.stroke();
    // Zonas de salida.
    ctx.fillStyle = 'rgba(78,168,255,0.10)'; ctx.fillRect(X(0), Y(0), W * 0.15 * S, H * S);
    ctx.fillStyle = 'rgba(255,91,91,0.10)'; ctx.fillRect(X(W * 0.85), Y(0), W * 0.15 * S, H * S);
    // Capa de calor.
    if (mode === 'damage') {
      const heat = world.heatmapData();
      for (const c of heat.cells) {
        const k = heat.maxDamage > 0 ? Math.sqrt(c.value / heat.maxDamage) : 0;
        if (k <= 0) continue;
        ctx.fillStyle = 'rgba(' + Math.round(120 + 135 * k) + ',' + Math.round(70 * (1 - k)) + ',30,' + (0.12 + 0.72 * k).toFixed(3) + ')';
        ctx.fillRect(X(c.x - 0.5), Y(c.y - 0.5), S + 0.5, S + 0.5);
      }
    } else if (mode === 'deaths') {
      const heat = world.heatmapData();
      for (const d of heat.deaths) {
        ctx.beginPath(); ctx.arc(X(d.x), Y(d.y), 7, 0, Math.PI * 2);
        ctx.fillStyle = d.team === 0 ? 'rgba(78,168,255,0.55)' : 'rgba(255,91,91,0.55)'; ctx.fill();
        ctx.strokeStyle = '#ffd6a1'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = '#0b0d10'; ctx.font = '700 9px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('✕', X(d.x), Y(d.y) + 0.5); ctx.textAlign = 'left';
      }
    } else if (mode === 'trails') {
      const heat = world.heatmapData();
      const teamOf = new Map(world.units.map((u) => [u.id, u.team] as const));
      ctx.lineWidth = 1.6;
      for (const [id, pts] of Object.entries(heat.trails)) {
        if (pts.length < 2) continue;
        const team = teamOf.get(id) ?? 0;
        ctx.strokeStyle = team === 0 ? 'rgba(96,190,255,0.5)' : 'rgba(255,120,120,0.5)';
        ctx.beginPath();
        pts.forEach((p, i) => { if (i === 0) ctx.moveTo(X(p.x), Y(p.y)); else ctx.lineTo(X(p.x), Y(p.y)); });
        ctx.stroke();
      }
    }
    // Zonas de objetivo.
    if (world.objective === 'points') {
      for (const z of world.objectiveZones) {
        ctx.beginPath(); ctx.arc(X(z.pos.x), Y(z.pos.y), z.radius * S, 0, Math.PI * 2);
        const col = z.owner === 0 ? '#4ea8ff' : z.owner === 1 ? '#ff5b5b' : z.progressTeam === 0 ? '#8fd0ff' : z.progressTeam === 1 ? '#ff9b9b' : '#e6c06e';
        ctx.fillStyle = z.owner === 0 ? 'rgba(78,168,255,0.16)' : z.owner === 1 ? 'rgba(255,91,91,0.16)' : 'rgba(230,192,110,0.08)';
        ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([7, 5]); ctx.stroke(); ctx.setLineDash([]);
        if (z.progress > 0) {
          ctx.beginPath(); ctx.arc(X(z.pos.x), Y(z.pos.y), z.radius * S * z.progress, 0, Math.PI * 2);
          ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.stroke();
        }
        ctx.fillStyle = '#dbe6f2'; ctx.font = '600 10px Inter, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(z.name, X(z.pos.x), Y(z.pos.y) - z.radius * S - 7); ctx.textAlign = 'left';
      }
    } else if (world.objective === 'relic' && world.relic) {
      for (const t of [0, 1] as const) {
        const bx = t === 0 ? 4.2 : W - 4.2;
        const by = H / 2;
        ctx.beginPath(); ctx.arc(X(bx), Y(by), 2.8 * S, 0, Math.PI * 2);
        ctx.strokeStyle = t === 0 ? '#4ea8ff' : '#ff5b5b'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      }
      const r = world.relic;
      ctx.beginPath(); ctx.arc(X(r.pos.x), Y(r.pos.y), 8, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166'; ctx.fill(); ctx.strokeStyle = '#4a3200'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#ffe6a3'; ctx.font = '700 10px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('RELIQUIA', X(r.pos.x), Y(r.pos.y) - 15); ctx.textAlign = 'left';
    }
    // Obstáculos.
    for (const o of world.map.obstacles) {
      ctx.beginPath(); ctx.arc(X(o.x), Y(o.y), o.r * S, 0, Math.PI * 2);
      ctx.fillStyle = theme.obstacle; ctx.fill();
      ctx.strokeStyle = theme.obstacleTop; ctx.lineWidth = 2; ctx.stroke();
    }
    // Unidades.
    for (const u of world.units) {
      const cx = X(u.pos.x); const cy = Y(u.pos.y);
      const rr = (u.isBoss ? 1.0 : 0.52) * S;
      if (!u.alive) {
        ctx.strokeStyle = u.team === 0 ? 'rgba(78,168,255,0.5)' : 'rgba(255,91,91,0.5)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx - 5, cy - 5); ctx.lineTo(cx + 5, cy + 5); ctx.moveTo(cx + 5, cy - 5); ctx.lineTo(cx - 5, cy + 5); ctx.stroke();
        continue;
      }
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.fillStyle = u.isBoss ? '#f2c14e' : u.team === 0 ? '#4ea8ff' : '#ff5b5b'; ctx.fill();
      ctx.strokeStyle = 'rgba(4,7,10,0.9)'; ctx.lineWidth = 2; ctx.stroke();
      // Barra de vida.
      const frac = Math.max(0, Math.min(1, u.hp / Math.max(1, world.effectiveMaxHealth(u))));
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(cx - rr, cy - rr - 6, rr * 2, 3);
      ctx.fillStyle = u.team === 0 ? '#6cc4ff' : '#ff7b7b'; ctx.fillRect(cx - rr, cy - rr - 6, rr * 2 * frac, 3);
    }
    // Leyenda inferior.
    ctx.fillStyle = '#8fa2b8'; ctx.font = '500 10px Inter, system-ui, sans-serif';
    ctx.fillText('Azul = equipo A · Rojo = equipo B · Dorado = jefe/reliquia · ' + (world.result ? 'Resultado: ' + (world.result.winner === null ? 'empate' : world.result.winner === 0 ? 'victoria Azul' : 'victoria Roja') : 'En curso'), ox, canvas.height - 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.strokeRect(X(0), Y(0), W * S, H * S);
    return canvas;
  } catch {
    return null;
  }
}

/** Descarga una captura PNG cenital del mapa con la capa de calor indicada. */
export function exportBattleSnapshot(world: World, mode: HeatmapMode = 'off'): boolean {
  const canvas = battleSnapshotCanvas(world, mode);
  if (!canvas) return false;
  try {
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'albion-zvz-' + world.objective + '-' + world.map.id + '-' + world.initialSetup.seed + '-' + (mode === 'off' ? 'mapa' : mode) + '.png';
    document.body.appendChild(a); a.click(); a.remove();
    return true;
  } catch {
    return false;
  }
}
