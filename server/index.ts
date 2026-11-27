import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage, ServerMessage } from '../shared/types.js';
import { RoomManager, type RoomRecord } from './roomState.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 8787);

const manager = new RoomManager();
const socketsByPlayer = new Map<string, WebSocket>();
let playerSeq = 1;

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: RoomRecord, msg: ServerMessage): void {
  const payload = JSON.stringify(msg);
  room.players.forEach((_rec, pid) => {
    const ws = socketsByPlayer.get(pid);
    if (ws && ws.readyState === ws.OPEN) {
      ws.send(payload);
    }
  });
}

function broadcastSnapshot(room: RoomRecord): void {
  broadcastRoom(room, {
    type: 'world_snapshot',
    players: Array.from(room.players.values()).map((p) => p.state),
    giants: room.giants,
    serverTime: Date.now(),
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
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: manager.listRoomSummaries() }));
    return;
  }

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
  socketsByPlayer.set(playerId, ws);
  let currentRoomId: string | null = null;

  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'join') {
      if (currentRoomId) {
        const old = manager.removePlayer(currentRoomId, playerId);
        if (old) broadcastSnapshot(old);
      }
      const room = manager.joinPlayer(msg.roomId, playerId, msg.playerName, msg.hatColor);
      currentRoomId = room.id;

      sendJson(ws, {
        type: 'welcome',
        playerId,
        roomId: room.id,
        players: Array.from(room.players.values()).map((p) => p.state),
        giants: room.giants,
      });
      broadcastSnapshot(room);
      return;
    }

    if (!currentRoomId) return;

    if (msg.type === 'player_state') {
      manager.updatePlayerState(currentRoomId, playerId, {
        x: msg.x,
        y: msg.y,
        z: msg.z,
        yaw: msg.yaw,
        speed: msg.speed,
        mounted: msg.mounted,
        mountedGenome: msg.mountedGenome,
        lassoActive: msg.lassoActive,
        lassoTargetId: msg.lassoTargetId,
      });
    } else if (msg.type === 'giant_pull') {
      manager.setGiantPull(currentRoomId, playerId, msg.giantId, msg.pulling, msg.aiPosseCount);
    } else if (msg.type === 'shout') {
      const room = manager.getRoom(currentRoomId);
      const entry = room?.players.get(playerId);
      if (room && entry) {
        broadcastRoom(room, {
          type: 'shout',
          playerId,
          playerName: entry.state.name,
          text: msg.text.slice(0, 80),
        });
      }
    }
  });

  ws.on('close', () => {
    socketsByPlayer.delete(playerId);
    if (currentRoomId) {
      const remaining = manager.removePlayer(currentRoomId, playerId);
      if (remaining) {
        broadcastSnapshot(remaining);
      }
    }
  });
});

const TICK_MS = 100;
setInterval(() => {
  const events = manager.tick(TICK_MS / 1000);
  for (const ev of events) {
    const room = manager.getRoom(ev.roomId);
    if (room) {
      broadcastRoom(room, {
        type: 'giant_tamed',
        giantId: ev.giantId,
        genome: ev.genome,
        wranglerNames: ev.wranglerNames,
      });
    }
  }
  for (const room of manager.getActiveRooms()) {
    broadcastSnapshot(room);
  }
}, TICK_MS);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[iron-horses] server listening on http://0.0.0.0:${PORT} (ws path /ws)`);
});
