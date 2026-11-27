import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { createWildGenome } from '../shared/genetics.js';
import type {
  ClientMessage,
  RemotePlayerState,
  ServerMessage,
  SyncedGiantState,
} from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 8787);

interface ConnectedPlayer {
  ws: WebSocket;
  state: RemotePlayerState;
  pullingGiantId: string | null;
  aiPosseCount: number;
}

interface RoomState {
  id: string;
  players: Map<string, ConnectedPlayer>;
  giants: SyncedGiantState[];
}

const rooms = new Map<string, RoomState>();
let playerSeq = 1;

function createInitialGiants(): SyncedGiantState[] {
  const g1 = createWildGenome('giant');
  g1.name = 'IRON LEVIATHAN';
  const g2 = createWildGenome('giant');
  g2.name = 'BIG BOY TITAN';
  return [
    {
      id: 'giant-basin-1',
      name: g1.name,
      x: -82,
      y: 0,
      z: -68,
      yaw: 0.4,
      speed: 5.0,
      tameProgress: 0,
      requiredWranglers: 12,
      activeWranglers: 0,
      tamed: false,
      respawnTimer: 0,
      genome: g1,
    },
    {
      id: 'giant-river-2',
      name: g2.name,
      x: -86,
      y: 0,
      z: 62,
      yaw: -1.1,
      speed: 4.8,
      tameProgress: 0,
      requiredWranglers: 12,
      activeWranglers: 0,
      tamed: false,
      respawnTimer: 0,
      genome: g2,
    },
  ];
}

function getOrCreateRoom(rawId: string): RoomState {
  const id = rawId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16) || 'FRONTIER1';
  let room = rooms.get(id);
  if (!room) {
    room = {
      id,
      players: new Map(),
      giants: createInitialGiants(),
    };
    rooms.set(id, room);
  }
  return room;
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: RoomState, msg: ServerMessage): void {
  const payload = JSON.stringify(msg);
  room.players.forEach((p) => {
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
    }
  });
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/api/health') {
    const roomSummary = Array.from(rooms.values()).map((r) => ({
      id: r.id,
      players: r.players.size,
      activeGiants: r.giants.filter((g) => !g.tamed).length,
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: roomSummary }));
    return;
  }

  // Static file serving for production `npm start` after `npm run build`
  if (fs.existsSync(DIST_DIR)) {
    const relPath = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.replace(/^\/+/, '');
    const filePath = path.resolve(DIST_DIR, relPath);
    if (filePath.startsWith(DIST_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexHtml).pipe(res);
      return;
    }
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Iron Horses WebSocket Server running. Run `npm run build` to serve the web client here.');
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const playerId = `p-${Date.now().toString(36)}-${(playerSeq++).toString(36)}`;
  let currentRoom: RoomState | null = null;

  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'join') {
      if (currentRoom) {
        currentRoom.players.delete(playerId);
      }
      const room = getOrCreateRoom(msg.roomId);
      currentRoom = room;
      const pState: RemotePlayerState = {
        id: playerId,
        name: (msg.playerName || 'WRANGLER').slice(0, 16),
        hatColor: msg.hatColor || '#693c21',
        x: 0,
        y: 2,
        z: 26,
        yaw: Math.PI,
        speed: 0,
        mounted: false,
        lassoActive: false,
        lassoTargetId: null,
        lastUpdated: Date.now(),
      };
      room.players.set(playerId, {
        ws,
        state: pState,
        pullingGiantId: null,
        aiPosseCount: 0,
      });

      sendJson(ws, {
        type: 'welcome',
        playerId,
        roomId: room.id,
        players: Array.from(room.players.values()).map((p) => p.state),
        giants: room.giants,
      });
      broadcast(room, {
        type: 'world_snapshot',
        players: Array.from(room.players.values()).map((p) => p.state),
        giants: room.giants,
        serverTime: Date.now(),
      });
      return;
    }

    if (!currentRoom) return;
    const entry = currentRoom.players.get(playerId);
    if (!entry) return;

    if (msg.type === 'player_state') {
      entry.state.x = msg.x;
      entry.state.y = msg.y;
      entry.state.z = msg.z;
      entry.state.yaw = msg.yaw;
      entry.state.speed = msg.speed;
      entry.state.mounted = msg.mounted;
      entry.state.mountedGenome = msg.mountedGenome;
      entry.state.lassoActive = msg.lassoActive;
      entry.state.lassoTargetId = msg.lassoTargetId;
      entry.state.lastUpdated = Date.now();
    } else if (msg.type === 'giant_pull') {
      entry.pullingGiantId = msg.pulling ? msg.giantId : null;
      entry.aiPosseCount = msg.pulling ? Math.max(0, Math.min(11, msg.aiPosseCount)) : 0;
    } else if (msg.type === 'shout') {
      broadcast(currentRoom, {
        type: 'shout',
        playerId,
        playerName: entry.state.name,
        text: msg.text.slice(0, 80),
      });
    }
  });

  ws.on('close', () => {
    if (currentRoom) {
      currentRoom.players.delete(playerId);
      if (currentRoom.players.size === 0) {
        rooms.delete(currentRoom.id);
      } else {
        broadcast(currentRoom, {
          type: 'world_snapshot',
          players: Array.from(currentRoom.players.values()).map((p) => p.state),
          giants: currentRoom.giants,
          serverTime: Date.now(),
        });
      }
    }
  });
});

// Authoritative Room Tick (10 Hz): giant movement, 12-wrangler tug-of-war progress & world snapshots
const TICK_MS = 100;
const DT = TICK_MS / 1000;
let tickNum = 0;

setInterval(() => {
  tickNum++;
  const now = Date.now();

  rooms.forEach((room) => {
    if (room.players.size === 0) return;

    for (const g of room.giants) {
      if (g.tamed) {
        g.respawnTimer -= DT;
        if (g.respawnTimer <= 0) {
          const fresh = createWildGenome('giant');
          fresh.name = g.name;
          g.genome = fresh;
          g.tamed = false;
          g.tameProgress = 0;
          g.activeWranglers = 0;
        }
        continue;
      }

      // Count live humans + AI posse pulling this giant!
      let humanPullers = 0;
      let maxAiPosse = 0;
      const wranglerNames: string[] = [];
      room.players.forEach((p) => {
        const pulling = p.pullingGiantId === g.id || (p.state.lassoActive && p.state.lassoTargetId === g.id);
        if (pulling) {
          humanPullers++;
          wranglerNames.push(p.state.name);
          maxAiPosse = Math.max(maxAiPosse, p.aiPosseCount);
        }
      });

      g.activeWranglers = Math.min(12, humanPullers + maxAiPosse);

      // Move giant along slow scenic patrol path (slowing down dramatically as 12 wranglers rope it!)
      const resistance = Math.max(0.12, 1 - (g.activeWranglers / g.requiredWranglers) * 0.88);
      const homeX = g.id === 'giant-basin-1' ? -82 : -86;
      const homeZ = g.id === 'giant-basin-1' ? -68 : 62;
      const phase = tickNum * 0.012 + (g.id === 'giant-basin-1' ? 0 : 2.1);
      const targetX = homeX + Math.cos(phase) * 28;
      const targetZ = homeZ + Math.sin(phase * 0.85) * 22;
      const dx = targetX - g.x;
      const dz = targetZ - g.z;
      const dist = Math.hypot(dx, dz) || 1;
      const spd = 4.6 * resistance;
      g.yaw = Math.atan2(dx, dz);
      g.speed = spd;
      g.x += (dx / dist) * spd * DT;
      g.z += (dz / dist) * spd * DT;

      // Taming progress scales cleanly with wrangler count up to 12!
      if (g.activeWranglers > 0) {
        const rate =
          g.activeWranglers >= 6
            ? 14.0 * (g.activeWranglers / 12)
            : 0.75 * g.activeWranglers;
        g.tameProgress = Math.min(100, g.tameProgress + rate * DT);
      } else {
        g.tameProgress = Math.max(0, g.tameProgress - 2.5 * DT);
      }

      if (g.tameProgress >= 100) {
        g.tamed = true;
        g.respawnTimer = 25;
        broadcast(room, {
          type: 'giant_tamed',
          giantId: g.id,
          genome: g.genome,
          wranglerNames: wranglerNames.length > 0 ? wranglerNames : ['POSSE'],
        });
      }
    }

    broadcast(room, {
      type: 'world_snapshot',
      players: Array.from(room.players.values()).map((p) => p.state),
      giants: room.giants,
      serverTime: now,
    });
  });
}, TICK_MS);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[iron-horses] server listening on http://0.0.0.0:${PORT} (ws path /ws)`);
});
