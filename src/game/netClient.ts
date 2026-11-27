import type {
  ClientMessage,
  LocomotiveGenome,
  RemotePlayerState,
  ServerMessage,
  SyncedGiantState,
} from '../../shared/types';

export interface NetCallbacks {
  onStatusChange(status: 'connecting' | 'connected' | 'offline', roomId: string, playerCount: number): void;
  onWorldSnapshot(players: RemotePlayerState[], giants: SyncedGiantState[]): void;
  onGiantTamed(giantId: string, genome: LocomotiveGenome, wranglerNames: string[]): void;
  onShout(playerId: string, playerName: string, text: string): void;
}

/**
 * Resolves the multiplayer WebSocket endpoint.
 * On static hosts (like GitHub Pages *.github.io), returns null unless an explicit
 * `?ws=wss://...` query parameter or `VITE_WS_URL` build env is provided, so static
 * deployments run smoothly in SOLO + 12-AI POSSE mode with zero 404 console noise.
 */
function resolveWebSocketUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const queryWs = params.get('ws');
  if (queryWs && (queryWs.startsWith('ws://') || queryWs.startsWith('wss://'))) {
    return queryWs;
  }

  const envWs = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_WS_URL;
  if (envWs && (envWs.startsWith('ws://') || envWs.startsWith('wss://'))) {
    return envWs;
  }

  const host = window.location.hostname.toLowerCase();
  if (host.endsWith('.github.io') || window.location.protocol === 'file:') {
    return null;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class FrontierNetClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private playerId: string | null = null;
  private roomId: string;
  private playerName: string;
  private hatColor: string;
  private callbacks: NetCallbacks;
  private closedManually = false;

  constructor(roomId: string, playerName: string, hatColor: string, callbacks: NetCallbacks) {
    this.roomId = roomId;
    this.playerName = playerName;
    this.hatColor = hatColor;
    this.callbacks = callbacks;
  }

  getRoomId(): string {
    return this.roomId;
  }

  getPlayerId(): string | null {
    return this.playerId;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect(roomOverride?: string): void {
    if (roomOverride) {
      this.roomId =
        roomOverride
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, '') || 'FRONTIER1';
    }
    this.closedManually = false;
    this.disconnectSocketOnly();

    const wsUrl = resolveWebSocketUrl();
    if (!wsUrl) {
      this.callbacks.onStatusChange('offline', this.roomId, 1);
      return;
    }

    this.callbacks.onStatusChange('connecting', this.roomId, 1);

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.send({
          type: 'join',
          roomId: this.roomId,
          playerName: this.playerName,
          hatColor: this.hatColor,
        });
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          this.handleMessage(msg);
        } catch {
          // Ignore malformed packets
        }
      });

      ws.addEventListener('close', () => {
        if (this.ws === ws) this.ws = null;
        this.callbacks.onStatusChange('offline', this.roomId, 1);
        if (!this.closedManually) {
          this.scheduleReconnect();
        }
      });

      ws.addEventListener('error', () => {
        this.callbacks.onStatusChange('offline', this.roomId, 1);
      });
    } catch {
      this.callbacks.onStatusChange('offline', this.roomId, 1);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedManually && !this.isConnected()) {
        this.connect();
      }
    }, 3500);
  }

  private handleMessage(msg: ServerMessage): void {
    if (msg.type === 'welcome') {
      this.playerId = msg.playerId;
      this.roomId = msg.roomId;
      this.callbacks.onStatusChange('connected', msg.roomId, msg.players.length);
      this.callbacks.onWorldSnapshot(msg.players, msg.giants);
    } else if (msg.type === 'world_snapshot') {
      this.callbacks.onStatusChange('connected', this.roomId, msg.players.length);
      this.callbacks.onWorldSnapshot(msg.players, msg.giants);
    } else if (msg.type === 'giant_tamed') {
      this.callbacks.onGiantTamed(msg.giantId, msg.genome, msg.wranglerNames);
    } else if (msg.type === 'shout') {
      this.callbacks.onShout(msg.playerId, msg.playerName, msg.text);
    }
  }

  sendPlayerState(state: Omit<Extract<ClientMessage, { type: 'player_state' }>, 'type'>): void {
    this.send({ type: 'player_state', ...state });
  }

  sendGiantPull(giantId: string, pulling: boolean, aiPosseCount: number): void {
    this.send({ type: 'giant_pull', giantId, pulling, aiPosseCount });
  }

  sendShout(text: string): void {
    this.send({ type: 'shout', text });
  }

  private send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private disconnectSocketOnly(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // noop
      }
      this.ws = null;
    }
  }

  dispose(): void {
    this.closedManually = true;
    this.disconnectSocketOnly();
  }
}
