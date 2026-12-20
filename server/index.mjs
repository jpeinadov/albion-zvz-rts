#!/usr/bin/env node
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8877);
const SERVE = process.argv.includes('--serve');
const OPEN = process.argv.includes('--open');
const DIST = path.join(ROOT, 'dist');
const dataset = JSON.parse(await readFile(path.join(ROOT, 'data', 'generated', 'albion.json'), 'utf8'));
const MODE_SIZES = { '5v5': 5, '10v10': 10, '20v20': 20 };
const MAP_IDS = new Set(['highland-crossing', 'bronze-gate', 'sunken-ruins', 'crystal-gorge', 'ashen-causeway']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function serveStatic(req, res) {
  if (!SERVE) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(DIST, path.normalize(p).replace(/^[/\\]+/, ''));
    if (!file.startsWith(DIST)) {
      res.writeHead(403);
      res.end();
      return;
    }
    const st = await stat(file).catch(() => null);
    const target = st && st.isFile() ? file : path.join(DIST, 'index.html');
    const buf = await readFile(target);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(target)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  } catch (err) {
    res.writeHead(500);
    res.end('Error');
  }
}

const httpServer = createServer(serveStatic);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
const rooms = new Map();
let nextClientId = 1;

function send(ws, msg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('No room code available');
}

function validateBuild(build) {
  if (!build || typeof build !== 'object') return false;
  const w = dataset.items.weapons[build.weapon];
  if (!w) return false;
  const head = dataset.items.heads[build.head];
  const armor = dataset.items.armors[build.armor];
  const shoes = dataset.items.shoes[build.shoes];
  if (!head || !armor || !shoes) return false;
  if (!dataset.items.capes[build.cape] || !dataset.items.potions[build.potion] || !dataset.items.foods[build.food]) return false;
  if (build.offhand && (w.twoHanded || !dataset.items.offhands[build.offhand])) return false;
  const a = build.abilities;
  if (!a || typeof a !== 'object') return false;
  if (!w.crafts.q.includes(a.q) || !w.crafts.e.includes(a.e) || !w.crafts.passive.includes(a.passive)) return false;
  if (a.w != null && !w.crafts.w.includes(a.w)) return false;
  if (!head.crafts.active.includes(a.headActive) || !head.crafts.passive.includes(a.headPassive)) return false;
  if (!armor.crafts.active.includes(a.armorActive) || !armor.crafts.passive.includes(a.armorPassive1)) return false;
  if (a.armorPassive2 != null && !armor.crafts.passive.includes(a.armorPassive2)) return false;
  if (!shoes.crafts.active.includes(a.shoesActive) || !shoes.crafts.passive.includes(a.shoesPassive)) return false;
  return true;
}

function validateTeam(mode, team) {
  const size = MODE_SIZES[mode];
  return !!team && Array.isArray(team) && team.length === size && team.every(validateBuild);
}

/** Saneado ligero de la configuración de autopiloto (el motor del cliente vuelve a validarla). */
function sanitizeBehaviors(raw, mode) {
  const size = MODE_SIZES[mode] || 0;
  if (!Array.isArray(raw)) return null;
  const out = raw.slice(0, size).map((entry) => {
    if (!entry || typeof entry !== 'object') return null;
    const behaviorMode = entry.mode === 'manual' ? 'manual' : 'auto';
    const profileId = typeof entry.profileId === 'string' && entry.profileId.trim() ? entry.profileId.trim().slice(0, 96) : 'ranged';
    let profile = null;
    if (entry.profile && typeof entry.profile === 'object') {
      try {
        const text = JSON.stringify(entry.profile);
        if (text.length <= 16000) profile = JSON.parse(text);
      } catch { /* perfil inválido: el cliente usará el integrado por rol */ }
    }
    return profile ? { mode: behaviorMode, profileId, profile } : { mode: behaviorMode, profileId };
  });
  return out.length ? out : null;
}

/** Saneado ligero de escuadrones: siempre 4 (ids '1'..'4') con nombre y ciclo de kiteo. */
function sanitizeSquads(raw) {
  if (!Array.isArray(raw)) return null;
  const ids = ['1', '2', '3', '4'];
  const out = ids.map((id, i) => ({ id, name: 'Escuadrón ' + id, kiteCycle: { enabled: false, retreatBelowPct: 50, engageAbovePct: 85, regroupPct: 80, rallyRadius: 6, maxRetreatSec: 0, coreKeys: ['q', 'w', 'e'] } }));
  let saw = false;
  for (const entry of raw.slice(0, 4)) {
    if (!entry || typeof entry !== 'object') continue;
    const idx = ids.indexOf(entry.id);
    if (idx < 0) continue;
    saw = true;
    const kc = entry.kiteCycle && typeof entry.kiteCycle === 'object' ? entry.kiteCycle : {};
    const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n * 10) / 10)) : d; };
    const keys = Array.isArray(kc.coreKeys) ? kc.coreKeys.filter((k) => ['q', 'w', 'e', 'head', 'armor', 'shoes', 'potion'].includes(k)).slice(0, 7) : ['q', 'w', 'e'];
    const retreat = num(kc.retreatBelowPct, 50, 0, 100);
    out[idx] = {
      id: entry.id,
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 48) : 'Escuadrón ' + entry.id,
      kiteCycle: {
        enabled: kc.enabled === true,
        retreatBelowPct: retreat,
        engageAbovePct: Math.max(retreat, num(kc.engageAbovePct, 85, 0, 100)),
        regroupPct: num(kc.regroupPct, 80, 0, 100),
        rallyRadius: num(kc.rallyRadius, 6, 1, 30),
        maxRetreatSec: num(kc.maxRetreatSec, 0, 0, 180),
        coreKeys: keys.length ? keys : ['q', 'w', 'e'],
      },
    };
  }
  return saw ? out : null;
}

function publicRoom(room) {
  return {
    code: room.code,
    mode: room.mode,
    mapId: room.mapId,
    rhythm: room.rhythm,
    hostName: room.clients.find((c) => c.side === 0)?.name ?? '',
    guestName: room.clients.find((c) => c.side === 1)?.name ?? '',
    joined: room.clients.length,
    ready: [!!room.ready[0], !!room.ready[1]],
    hasTeams: [!!room.teams[0], !!room.teams[1]],
  };
}

function broadcast(room, msg, except = null) {
  for (const c of room.clients) {
    if (c !== except) send(c.ws, msg);
  }
}

function broadcastRoom(room, except = null) {
  for (const c of room.clients) {
    if (c !== except) send(c.ws, { type: 'room', room: publicRoom(room), side: c.side, code: room.code });
  }
}

function detach(client) {
  const room = client.room;
  if (!room) return;
  client.room = null;
  room.clients = room.clients.filter((c) => c !== client);
  if (!room.clients.length) {
    rooms.delete(room.code);
    return;
  }
  room.ready = [false, false];
  room.started = false;
  broadcastRoom(room);
  broadcast(room, { type: 'opponentLeft' });
}

wss.on('connection', (ws) => {
  const client = { id: nextClientId++, ws, room: null, side: 0, name: '' };
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;
    try {
      handleMessage(client, msg);
    } catch (err) {
      send(ws, { type: 'error', message: 'Mensaje inválido.' });
    }
  });
  ws.on('close', () => detach(client));
  ws.on('error', () => detach(client));
});

function handleMessage(client, msg) {
  const ws = client.ws;
  if (msg.type === 'ping') {
    send(ws, { type: 'pong' });
    return;
  }
  if (msg.type === 'create') {
    if (client.room) detach(client);
    const mode = MODE_SIZES[msg.mode] ? msg.mode : '5v5';
    const mapId = MAP_IDS.has(msg.mapId) ? msg.mapId : 'highland-crossing';
    const code = makeCode();
    const rhythm = msg.rhythm === 'turns' ? 'turns' : 'realtime';
    const room = { code, mode, mapId, rhythm, clients: [], teams: [null, null], behaviors: [null, null], squads: [null, null], ready: [false, false], started: false, seed: 0 };
    client.side = 0;
    client.name = String(msg.name || 'Anfitrión').slice(0, 24);
    client.room = room;
    room.clients.push(client);
    if (validateTeam(mode, msg.team)) {
      room.teams[0] = msg.team;
      room.behaviors[0] = sanitizeBehaviors(msg.behaviors, mode);
      room.squads[0] = sanitizeSquads(msg.squads);
    }
    rooms.set(code, room);
    send(ws, { type: 'room', room: publicRoom(room), side: 0, code });
    return;
  }
  if (msg.type === 'join') {
    const code = String(msg.code || '').toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      send(ws, { type: 'error', message: 'Sala no encontrada.' });
      return;
    }
    if (room.started) {
      send(ws, { type: 'error', message: 'La partida ya ha comenzado.' });
      return;
    }
    if (room.clients.length >= 2) {
      send(ws, { type: 'error', message: 'La sala está llena.' });
      return;
    }
    if (client.room) detach(client);
    client.side = 1;
    client.name = String(msg.name || 'Invitado').slice(0, 24);
    client.room = room;
    room.clients.push(client);
    room.ready = [false, false];
    if (validateTeam(room.mode, msg.team)) {
      room.teams[1] = msg.team;
      room.behaviors[1] = sanitizeBehaviors(msg.behaviors, room.mode);
      room.squads[1] = sanitizeSquads(msg.squads);
    }
    send(ws, { type: 'room', room: publicRoom(room), side: 1, code });
    broadcastRoom(room, client);
    return;
  }
  if (msg.type === 'config') {
    const room = client.room;
    if (!room || room.started) return;
    if (MODE_SIZES[msg.mode]) room.mode = msg.mode;
    if (MAP_IDS.has(msg.mapId)) room.mapId = msg.mapId;
    if (msg.rhythm === 'realtime' || msg.rhythm === 'turns') room.rhythm = msg.rhythm;
    room.ready = [false, false];
    const size = MODE_SIZES[room.mode];
    room.teams = room.teams.map((t) => (t && t.length === size ? t : null));
    room.behaviors = room.behaviors.map((b, i) => (Array.isArray(b) && room.teams[i] ? b.slice(0, size) : null));
    room.squads = room.squads.map((s, i) => (Array.isArray(s) && room.teams[i] ? s : null));
    broadcastRoom(room);
    return;
  }
  if (msg.type === 'setTeam') {
    const room = client.room;
    if (!room || room.started) return;
    if (!validateTeam(room.mode, msg.team)) {
      send(ws, { type: 'error', message: 'Equipo inválido para el modo actual.' });
      return;
    }
    room.teams[client.side] = msg.team;
    room.behaviors[client.side] = sanitizeBehaviors(msg.behaviors, room.mode);
    room.squads[client.side] = sanitizeSquads(msg.squads);
    room.ready[client.side] = false;
    broadcastRoom(room);
    return;
  }
  if (msg.type === 'ready') {
    const room = client.room;
    if (!room || room.started) return;
    if (msg.ready) {
      if (!room.teams[client.side]) {
        send(ws, { type: 'error', message: 'Primero debes guardar un equipo válido.' });
        return;
      }
      if (room.clients.length < 2) {
        send(ws, { type: 'error', message: 'Esperando al rival.' });
        return;
      }
      if (!validateTeam(room.mode, room.teams[client.side])) {
        send(ws, { type: 'error', message: 'El equipo no es válido.' });
        return;
      }
    }
    room.ready[client.side] = !!msg.ready;
    if (room.ready[0] && room.ready[1] && room.teams[0] && room.teams[1] && room.clients.length === 2) {
      room.started = true;
      room.seed = (Math.random() * 0xffffffff) >>> 0;
      const names = [room.clients.find((c) => c.side === 0)?.name ?? 'Azul', room.clients.find((c) => c.side === 1)?.name ?? 'Rojo'];
      for (const c of room.clients) {
        send(c.ws, {
          type: 'start', seed: room.seed, mode: room.mode, mapId: room.mapId, rhythm: room.rhythm,
          teams: room.teams, behaviors: room.behaviors, squads: room.squads, names, yourSide: c.side,
        });
      }
    } else {
      broadcastRoom(room);
    }
    return;
  }
  if (msg.type === 'frame') {
    const room = client.room;
    if (!room || !room.started) return;
    const turn = Number(msg.turn);
    if (!Number.isInteger(turn) || turn < 0 || turn > 100000) return;
    const commands = Array.isArray(msg.commands) ? msg.commands.slice(0, 400) : [];
    for (const c of room.clients) {
      if (c === client) continue;
      send(c.ws, { type: 'frame', turn, commands, from: client.side });
    }
    return;
  }
  if (msg.type === 'leave') {
    detach(client);
  }
}

function openBrowser(url) {
  let cmd;
  let args;
  if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Si no hay navegador disponible, el usuario abre la URL manualmente.
  }
}

httpServer.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[albion-zvz-rts] El puerto ${PORT} ya está en uso. Cierra la otra instancia o ejecuta con PORT=<otro-puerto>.`);
  } else {
    console.error('[albion-zvz-rts] Error del servidor:', err);
  }
  process.exit(1);
});

httpServer.listen(PORT, () => {
  const url = 'http://127.0.0.1:' + PORT;
  console.log('[albion-zvz-rts] WebSocket ws://127.0.0.1:' + PORT + '/ws' + (SERVE ? ' + web ' + url : ''));
  if (SERVE && OPEN) openBrowser(url);
});
