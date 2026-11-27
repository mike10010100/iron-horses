import { createWildGenome } from '../shared/genetics.js';
import type { LocomotiveGenome, RemotePlayerState, SyncedGiantState } from '../shared/types.js';

export interface PlayerRecord {
  state: RemotePlayerState;
  pullingGiantId: string | null;
  aiPosseCount: number;
}

export interface RoomRecord {
  id: string;
  players: Map<string, PlayerRecord>;
  giants: SyncedGiantState[];
}

export interface GiantTamedEvent {
  roomId: string;
  giantId: string;
  genome: LocomotiveGenome;
  wranglerNames: string[];
}

export function sanitizeRoomId(rawId: string): string {
  return (
    rawId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 16) || 'FRONTIER1'
  );
}

export function createInitialGiants(rng: () => number = Math.random): SyncedGiantState[] {
  const g1 = createWildGenome('giant', rng);
  g1.name = 'IRON LEVIATHAN';
  const g2 = createWildGenome('giant', rng);
  g2.name = 'BIG BOY TITAN';
  return [
    {
      id: 'giant-basin-1',
      name: g1.name,
      x: -248,
      y: 0,
      z: -205,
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
      x: -232,
      y: 0,
      z: 190,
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

/**
 * Pure, transport-agnostic multiplayer room simulation manager.
 * Drives player membership, 12-wrangler Giant Leviathan capture math, and respawns.
 */
export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private tickNum = 0;

  getOrCreateRoom(rawId: string): RoomRecord {
    const id = sanitizeRoomId(rawId);
    let room = this.rooms.get(id);
    if (!room) {
      room = {
        id,
        players: new Map(),
        giants: createInitialGiants(),
      };
      this.rooms.set(id, room);
    }
    return room;
  }

  getRoom(roomId: string): RoomRecord | undefined {
    return this.rooms.get(sanitizeRoomId(roomId));
  }

  listRoomSummaries(): { id: string; players: number; activeGiants: number }[] {
    return Array.from(this.rooms.values()).map((r) => ({
      id: r.id,
      players: r.players.size,
      activeGiants: r.giants.filter((g) => !g.tamed).length,
    }));
  }

  joinPlayer(
    roomId: string,
    playerId: string,
    playerName: string,
    hatColor = '#693c21',
    now = Date.now(),
  ): RoomRecord {
    const room = this.getOrCreateRoom(roomId);
    const pState: RemotePlayerState = {
      id: playerId,
      name: (playerName || 'WRANGLER').slice(0, 16),
      hatColor,
      x: 0,
      y: 2,
      z: 26,
      yaw: Math.PI,
      speed: 0,
      mounted: false,
      lassoActive: false,
      lassoTargetId: null,
      lastUpdated: now,
    };
    room.players.set(playerId, {
      state: pState,
      pullingGiantId: null,
      aiPosseCount: 0,
    });
    return room;
  }

  removePlayer(roomId: string, playerId: string): RoomRecord | null {
    const id = sanitizeRoomId(roomId);
    const room = this.rooms.get(id);
    if (!room) return null;
    room.players.delete(playerId);
    if (room.players.size === 0) {
      this.rooms.delete(id);
      return null;
    }
    return room;
  }

  updatePlayerState(
    roomId: string,
    playerId: string,
    patch: Omit<RemotePlayerState, 'id' | 'name' | 'hatColor' | 'lastUpdated'>,
    now = Date.now(),
  ): void {
    const room = this.rooms.get(sanitizeRoomId(roomId));
    const entry = room?.players.get(playerId);
    if (!entry) return;
    entry.state.x = patch.x;
    entry.state.y = patch.y;
    entry.state.z = patch.z;
    entry.state.yaw = patch.yaw;
    entry.state.speed = patch.speed;
    entry.state.mounted = patch.mounted;
    entry.state.mountedGenome = patch.mountedGenome;
    entry.state.lassoActive = patch.lassoActive;
    entry.state.lassoTargetId = patch.lassoTargetId;
    entry.state.lastUpdated = now;
  }

  setGiantPull(
    roomId: string,
    playerId: string,
    giantId: string,
    pulling: boolean,
    aiPosseCount: number,
  ): void {
    const room = this.rooms.get(sanitizeRoomId(roomId));
    const entry = room?.players.get(playerId);
    if (!entry) return;
    entry.pullingGiantId = pulling ? giantId : null;
    entry.aiPosseCount = pulling ? Math.max(0, Math.min(11, Math.floor(aiPosseCount))) : 0;
  }

  tick(dt: number, rng: () => number = Math.random): GiantTamedEvent[] {
    this.tickNum++;
    const events: GiantTamedEvent[] = [];

    this.rooms.forEach((room) => {
      if (room.players.size === 0) return;

      for (const g of room.giants) {
        if (g.tamed) {
          g.respawnTimer -= dt;
          if (g.respawnTimer <= 0) {
            const fresh = createWildGenome('giant', rng);
            fresh.name = g.name;
            g.genome = fresh;
            g.tamed = false;
            g.tameProgress = 0;
            g.activeWranglers = 0;
          }
          continue;
        }

        let humanPullers = 0;
        let maxAiPosse = 0;
        const wranglerNames: string[] = [];
        room.players.forEach((p) => {
          const pulling =
            p.pullingGiantId === g.id || (p.state.lassoActive && p.state.lassoTargetId === g.id);
          if (pulling) {
            humanPullers++;
            wranglerNames.push(p.state.name);
            maxAiPosse = Math.max(maxAiPosse, p.aiPosseCount);
          }
        });

        g.activeWranglers = Math.min(12, humanPullers + maxAiPosse);

        const resistance = Math.max(0.12, 1 - (g.activeWranglers / g.requiredWranglers) * 0.88);
        const homeX = g.id === 'giant-basin-1' ? -248 : -232;
        const homeZ = g.id === 'giant-basin-1' ? -205 : 190;
        const phase = this.tickNum * 0.012 + (g.id === 'giant-basin-1' ? 0 : 2.1);
        const targetX = homeX + Math.cos(phase) * 45;
        const targetZ = homeZ + Math.sin(phase * 0.85) * 38;
        const dx = targetX - g.x;
        const dz = targetZ - g.z;
        const dist = Math.hypot(dx, dz) || 1;
        const spd = 4.6 * resistance;
        g.yaw = Math.atan2(dx, dz);
        g.speed = spd;
        g.x += (dx / dist) * spd * dt;
        g.z += (dz / dist) * spd * dt;

        if (g.activeWranglers > 0) {
          const rate = g.activeWranglers >= 6 ? 14.0 * (g.activeWranglers / 12) : 0.75 * g.activeWranglers;
          g.tameProgress = Math.min(100, g.tameProgress + rate * dt);
        } else {
          g.tameProgress = Math.max(0, g.tameProgress - 2.5 * dt);
        }

        if (g.tameProgress >= 100) {
          g.tamed = true;
          g.respawnTimer = 25;
          events.push({
            roomId: room.id,
            giantId: g.id,
            genome: g.genome,
            wranglerNames: wranglerNames.length > 0 ? wranglerNames : ['POSSE'],
          });
        }
      }
    });

    return events;
  }

  getActiveRooms(): RoomRecord[] {
    return Array.from(this.rooms.values()).filter((r) => r.players.size > 0);
  }
}
