export type BreedId = 'classic' | 'climber' | 'streamliner' | 'giant' | 'hybrid';

export type BodyStyle = 'classic' | 'climber' | 'streamliner' | 'giant';

export type SmokestackStyle = 'diamond' | 'tall' | 'twin' | 'swept';

export interface LocomotiveStats {
  /** Top speed on flat prairie/track (units/sec) */
  topSpeed: number;
  /** Acceleration responsiveness */
  acceleration: number;
  /** Raw pulling power / mass / wild resistance (10-100) */
  power: number;
  /** Ability to climb steep red-rock cliffs (0-100; >=60 climbs cliffs!) */
  cliffGrip: number;
  /** Turn rate responsiveness */
  handling: number;
  /** Speed retention when splashing through rivers (0.45-1.0) */
  waterFording: number;
}

export interface LocomotiveGenome {
  id: string;
  name: string;
  breed: BreedId;
  speciesTitle: string;
  bodyStyle: BodyStyle;
  primaryColor: string;
  secondaryColor: string;
  wheelColor: string;
  scale: number;
  lengthFactor: number;
  hasTender: boolean;
  hasBell: boolean;
  hasCogGears: boolean;
  hasStreamlineCowl: boolean;
  smokestackStyle: SmokestackStyle;
  stats: LocomotiveStats;
  generation: number;
  parents?: [string, string];
  whistlePitch: number;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  hatColor: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  mounted: boolean;
  mountedGenome?: LocomotiveGenome;
  lassoActive: boolean;
  lassoTargetId: string | null;
  lastUpdated: number;
}

export interface SyncedGiantState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  tameProgress: number; // 0..100
  requiredWranglers: number; // 12!
  activeWranglers: number; // live players + AI posse currently roping
  tamed: boolean;
  respawnTimer: number;
  genome: LocomotiveGenome;
}

export type ClientMessage =
  | { type: 'join'; roomId: string; playerName: string; hatColor: string }
  | {
      type: 'player_state';
      x: number;
      y: number;
      z: number;
      yaw: number;
      speed: number;
      mounted: boolean;
      mountedGenome?: LocomotiveGenome;
      lassoActive: boolean;
      lassoTargetId: string | null;
    }
  | {
      type: 'giant_pull';
      giantId: string;
      pulling: boolean;
      aiPosseCount: number;
    }
  | { type: 'shout'; text: string };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      roomId: string;
      players: RemotePlayerState[];
      giants: SyncedGiantState[];
    }
  | {
      type: 'world_snapshot';
      players: RemotePlayerState[];
      giants: SyncedGiantState[];
      serverTime: number;
    }
  | {
      type: 'giant_tamed';
      giantId: string;
      genome: LocomotiveGenome;
      wranglerNames: string[];
    }
  | {
      type: 'shout';
      playerId: string;
      playerName: string;
      text: string;
    };
