import * as THREE from 'three';
import {
  breedLocomotives,
  createStarterBluey,
  createWildGenome,
} from '../../shared/genetics';
import type {
  BreedId,
  LocomotiveGenome,
  RemotePlayerState,
  SyncedGiantState,
} from '../../shared/types';
import { SteamAudioEngine } from './audio';
import { createCowboyVisual, type CowboyVisual } from './cowboyMesh';
import { createLocomotiveVisual, type LocomotiveVisual } from './locomotiveMesh';
import { FrontierNetClient } from './netClient';
import { ParticleSystem } from './particles';
import {
  FAIR_OVAL,
  LANDMARKS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  createTerrainMesh,
  getBiomeAt,
  getTerrainHeight,
  getTerrainNormal,
  getTerrainSlopeDeg,
  isInWater,
} from './terrain';
import { populateWorldProps, type AnimatedWorldHandles } from './worldProps';

export type CameraMode = 'auto' | 'topdown' | 'follow' | 'cinematic';

export interface WildTrainEntity {
  id: string;
  genome: LocomotiveGenome;
  visual: LocomotiveVisual;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  turnRate: number;
  aiState: 'graze' | 'flee' | 'climb' | 'hunt' | 'roped' | 'giant_patrol';
  homeX: number;
  homeZ: number;
  targetYaw: number;
  aiTimer: number;
  preyId: string | null;
  tameProgress: number; // 0..100
  wildSpirit: number; // 0..100
  isGiant: boolean;
  requiredWranglers: number;
  syncedByServer: boolean;
  steamTimer: number;
}

interface AiWranglerEntity {
  id: string;
  name: string;
  visual: CowboyVisual;
  x: number;
  y: number;
  z: number;
  yaw: number;
  ringAngle: number;
  targetGiantId: string;
}

interface FairRacerEntity {
  name: string;
  genome: LocomotiveGenome;
  visual: LocomotiveVisual;
  angle: number;
  laneOffset: number;
  speed: number;
  lapsCompleted: number;
  totalProgress: number;
  finished: boolean;
  steamTimer: number;
}

interface RemotePlayerEntity {
  id: string;
  name: string;
  cowboy: CowboyVisual;
  mountVisual: LocomotiveVisual | null;
  mountGenomeId: string | null;
  targetPos: THREE.Vector3;
  targetYaw: number;
  mounted: boolean;
  lassoActive: boolean;
  lassoTargetId: string | null;
}

export interface RaceSnapshot {
  active: boolean;
  countdown: number;
  lap: number;
  totalLaps: number;
  place: number;
  totalRacers: number;
  elapsed: number;
  finished: boolean;
  finishPlace: number | null;
  prizeAwarded: number;
}

export interface LassoSnapshot {
  active: boolean;
  windingUp: boolean;
  targetId: string | null;
  targetName: string | null;
  targetSpecies: string | null;
  targetIsGiant: boolean;
  tameProgress: number;
  tension: number; // 0..1
  activeWranglers: number;
  requiredWranglers: number;
  canRallyPosse: boolean;
}

export interface HudSnapshot {
  mode: 'onfoot' | 'mounted';
  biome: string;
  speedKmh: number;
  slopeDeg: number;
  inWater: boolean;
  canClimbCurrentSlope: boolean;
  cameraMode: CameraMode;
  gold: number;
  trophies: number;
  stable: LocomotiveGenome[];
  activeMountIndex: number;
  activeMount: LocomotiveGenome;
  nearMount: boolean;
  nearCorral: boolean;
  nearFair: boolean;
  nearWildTrain: { id: string; name: string; species: string; isGiant: boolean; dist: number } | null;
  lasso: LassoSnapshot;
  race: RaceSnapshot;
  netStatus: 'connecting' | 'connected' | 'offline';
  roomId: string;
  playerCount: number;
  aiPosseCount: number;
  bannerText: string | null;
  bannerSubtext: string | null;
  toastText: string | null;
  muted: boolean;
  musicEnabled: boolean;
  coords: { x: number; z: number };
  wildCounts: { classic: number; climber: number; streamliner: number; giant: number };
}

const STORAGE_KEY = 'iron-horses-save-v1';

interface SavedProgress {
  gold: number;
  trophies: number;
  stable: LocomotiveGenome[];
  activeMountIndex: number;
}

const POSSE_NAMES = [
  'TEX', 'DUKE', 'CALAMITY', 'WYATT', 'SADIE', 'BOONE',
  'LAREDO', 'CISCO', 'COLT', 'MAVERICK', 'PECOS',
];

const POSSE_HATS = ['#5e3820', '#2b2b30', '#8c4b27', '#a8834d', '#6e2820', '#4a3d31'];
const POSSE_SHIRTS = ['#a63a2c', '#2c5b8c', '#c28832', '#3c6e47', '#7a3d6e', '#9c5c32'];

export class IronHorsesEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private worldProps: AnimatedWorldHandles;
  private particles: ParticleSystem;
  public audio: SteamAudioEngine;
  private net: FrontierNetClient;

  // Player cowboy & active parked/ridden mount
  private playerCowboy: CowboyVisual;
  private playerX = LANDMARKS.spawn.x;
  private playerY = 0;
  private playerZ = LANDMARKS.spawn.z;
  private playerYaw = Math.PI;
  private playerSpeed = 0;
  private mounted = false;

  // Stable & Active Mount in world
  private stable: LocomotiveGenome[] = [];
  private activeMountIndex = 0;
  private mountVisual!: LocomotiveVisual;
  private mountX = LANDMARKS.spawn.x - 9;
  private mountY = 0;
  private mountZ = LANDMARKS.spawn.z + 10;
  private mountYaw = Math.PI * 0.85;
  private mountSpeed = 0;
  private mountTurnRate = 0;
  private mountBoostTimer = 0;
  private mountSteamTimer = 0;
  private gold = 150;
  private trophies = 0;

  // Wild Ecosystem Trains
  private wildTrains: WildTrainEntity[] = [];

  // AI Posse Wranglers (backfills up to 12 total wranglers on Giants!)
  private aiPosse: AiWranglerEntity[] = [];

  // Remote Multiplayer Players
  private remotePlayers = new Map<string, RemotePlayerEntity>();

  // Breeding Corral Showcase Meshes
  private corralShowcase: THREE.Group;
  private corralShowcaseTimer = 0;

  // County Fair Race State
  private raceState: RaceSnapshot = {
    active: false,
    countdown: 0,
    lap: 1,
    totalLaps: 3,
    place: 1,
    totalRacers: 6,
    elapsed: 0,
    finished: false,
    finishPlace: null,
    prizeAwarded: 0,
  };
  private fairRacers: FairRacerEntity[] = [];
  private playerRacePrevAngle = 0;
  private playerRaceProgress = 0;

  // Lasso State
  private lassoWinding = false;
  private lassoTargetId: string | null = null;
  private lassoTension = 0.45;
  private lassoRopeLength = 15;
  private lassoTargetRing: THREE.Mesh;

  // Camera
  private cameraMode: CameraMode = 'auto';
  private cameraZoom = 1.0;
  private camPos = new THREE.Vector3(0, 32, 56);
  private camLook = new THREE.Vector3(0, 2, 20);

  // Input
  private keys = new Set<string>();
  private pointerDown = false;
  private uiBlocked = false;

  // Network & HUD telemetry
  private netStatus: 'connecting' | 'connected' | 'offline' = 'offline';
  private roomId: string;
  private playerCount = 1;
  private netSendAccum = 0;

  // Banners & Toasts
  private bannerText: string | null = 'IRON HORSES';
  private bannerSubtext: string | null = 'LASSO A WILD STEAM TRAIN [SPACE / CLICK] OR MOUNT BLUEY [E]';
  private bannerTimer = 5.5;
  private toastText: string | null = null;
  private toastTimer = 0;

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudAccum = 0;
  private onHudUpdate: (snap: HudSnapshot) => void;

  // Temp vectors to avoid GC churn
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpNormal = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;

    // WebGL Renderer tuned for crisp sunlit shadows & smooth framerate
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#8ec5e8');
    this.scene.fog = new THREE.FogExp2('#c9d8dc', 0.0021);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 950);

    // Golden-Hour Wild West Lighting (matching the sunny prairie shadows in the reel!)
    const hemi = new THREE.HemisphereLight('#d6eeff', '#877647', 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff2d6', 2.25);
    sun.position.set(110, 145, 75);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 480;
    const d = 175;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);

    // Terrain, World Landmarks, and Particles
    const terrain = createTerrainMesh();
    this.scene.add(terrain);
    this.worldProps = populateWorldProps(this.scene);
    this.particles = new ParticleSystem(this.scene);
    this.audio = new SteamAudioEngine();

    this.corralShowcase = new THREE.Group();
    this.scene.add(this.corralShowcase);

    // Highlight ring under the currently lockable / roped wild train
    this.lassoTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.25, 28),
      new THREE.MeshBasicMaterial({ color: '#ffd63b', side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
    );
    this.lassoTargetRing.rotation.x = -Math.PI / 2;
    this.lassoTargetRing.visible = false;
    this.scene.add(this.lassoTargetRing);

    // Load saved stable or start with starter BLUEY (classic 4-4-0 with tender!)
    this.loadProgress();

    // Spawn player cowboy + starter mount
    this.playerCowboy = createCowboyVisual(this.scene, {
      label: 'YOU',
      labelColor: '#ffd63b',
      hatColor: '#693c21',
      shirtColor: '#a63326',
    });
    this.playerY = getTerrainHeight(this.playerX, this.playerZ);
    this.playerCowboy.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.scene.add(this.playerCowboy.root);

    this.rebuildMountVisual();

    // Populate Living Frontier Ecology!
    this.spawnInitialEcology();

    // Connect Multiplayer WebSocket Room (with graceful offline fallback!)
    const params = new URLSearchParams(window.location.search);
    this.roomId = (params.get('room') || 'FRONTIER1').toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'FRONTIER1';
    const playerName = params.get('name') || `WRANGLER-${Math.floor(100 + Math.random() * 899)}`;

    this.net = new FrontierNetClient(this.roomId, playerName, '#693c21', {
      onStatusChange: (status, roomId, playerCount) => {
        this.netStatus = status;
        this.roomId = roomId;
        this.playerCount = playerCount;
      },
      onWorldSnapshot: (players, giants) => {
        this.applyNetworkSnapshot(players, giants);
      },
      onGiantTamed: (giantId, genome, wranglerNames) => {
        this.handleNetworkGiantTamed(giantId, genome, wranglerNames);
      },
      onShout: (_pid, pName, text) => {
        this.showToast(`${pName}: "${text}"`);
      },
    });
    this.net.connect();

    this.bindEvents();
    this.exposeDebugApi();

    this.lastTime = performance.now();
    this.pushHudSnapshot();
    this.loop(this.lastTime);
  }

  private loadProgress(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedProgress;
        if (Array.isArray(parsed.stable) && parsed.stable.length > 0) {
          this.stable = parsed.stable;
          this.activeMountIndex = Math.max(0, Math.min(parsed.activeMountIndex || 0, this.stable.length - 1));
          this.gold = typeof parsed.gold === 'number' ? parsed.gold : 150;
          this.trophies = typeof parsed.trophies === 'number' ? parsed.trophies : 0;
          return;
        }
      }
    } catch {
      // Fallback to fresh save
    }
    this.stable = [createStarterBluey()];
    this.activeMountIndex = 0;
    this.gold = 150;
    this.trophies = 0;
  }

  private saveProgress(): void {
    try {
      const data: SavedProgress = {
        gold: this.gold,
        trophies: this.trophies,
        stable: this.stable,
        activeMountIndex: this.activeMountIndex,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota errors
    }
  }

  private rebuildMountVisual(): void {
    if (this.mountVisual) {
      this.scene.remove(this.mountVisual.root);
    }
    const genome = this.stable[this.activeMountIndex] ?? createStarterBluey();
    this.mountVisual = createLocomotiveVisual(genome);
    this.mountY = getTerrainHeight(this.mountX, this.mountZ);
    this.mountVisual.root.position.set(this.mountX, this.mountY, this.mountZ);
    this.mountVisual.root.rotation.y = this.mountYaw;
    this.scene.add(this.mountVisual.root);
  }

  private spawnInitialEcology(): void {
    // 1. Starter Wild Classic 4-4-0 Herd right across the prairie in front of spawn! (00:00-00:02)
    const prairieSpots: [number, number][] = [
      [-6, 12], [2, 8], [10, 4], [-14, 2], [6, -12], [-22, 18], [26, 20],
    ];
    prairieSpots.forEach(([x, z], idx) => {
      this.spawnWildTrain('classic', x, z, `wild-classic-${idx}`);
    });

    // 2. Mountain Cliff-Climber Flock right on the North Red-Rock Terraced Mesa! (00:08-00:09)
    const cliffSpots: [number, number][] = [
      [14, -128], [28, -135], [40, -124], [22, -152], [35, -144],
    ];
    cliffSpots.forEach(([x, z], idx) => {
      this.spawnWildTrain('climber', x, z, `wild-climber-${idx}`);
    });

    // 3. Fast Streamliner Predator Pack + slower Classic prey on the East Savanna! (00:10-00:11)
    const predSpots: [number, number][] = [
      [118, -32], [128, -22], [110, -16], [142, -38],
    ];
    predSpots.forEach(([x, z], idx) => {
      this.spawnWildTrain('streamliner', x, z, `wild-streamliner-${idx}`);
    });
    // Prey engines on savanna flats for pack hunting spectacle!
    this.spawnWildTrain('classic', 132, -8, 'wild-prey-0');
    this.spawnWildTrain('classic', 148, 6, 'wild-prey-1');

    // 4. Colossal Giant Leviathans wading in Giant Basin & Western River Flats! (00:05-00:07, 00:12-00:14)
    const g1 = createWildGenome('giant');
    g1.name = 'IRON LEVIATHAN';
    const g2 = createWildGenome('giant');
    g2.name = 'BIG BOY TITAN';
    this.spawnWildTrain('giant', LANDMARKS.giantBasin.x, LANDMARKS.giantBasin.z, 'giant-basin-1', g1);
    this.spawnWildTrain('giant', -86, 62, 'giant-river-2', g2);
  }

  private spawnWildTrain(
    breed: Exclude<BreedId, 'hybrid'>,
    x: number,
    z: number,
    fixedId?: string,
    overrideGenome?: LocomotiveGenome
  ): WildTrainEntity {
    const genome = overrideGenome ?? createWildGenome(breed);
    const visual = createLocomotiveVisual(genome);
    const y = getTerrainHeight(x, z);
    const yaw = Math.random() * Math.PI * 2;
    visual.root.position.set(x, y, z);
    visual.root.rotation.y = yaw;
    this.scene.add(visual.root);

    const isGiant = breed === 'giant';
    const entity: WildTrainEntity = {
      id: fixedId ?? genome.id,
      genome,
      visual,
      x,
      y,
      z,
      yaw,
      speed: isGiant ? 5.5 : breed === 'streamliner' ? 14 : 7.5,
      turnRate: 0,
      aiState: isGiant
        ? 'giant_patrol'
        : breed === 'climber'
          ? 'climb'
          : breed === 'streamliner'
            ? 'hunt'
            : 'graze',
      homeX: x,
      homeZ: z,
      targetYaw: yaw,
      aiTimer: 1 + Math.random() * 3,
      preyId: null,
      tameProgress: 0,
      wildSpirit: 100,
      isGiant,
      requiredWranglers: isGiant ? 12 : 1,
      syncedByServer: false,
      steamTimer: Math.random() * 0.4,
    };
    this.wildTrains.push(entity);
    return entity;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.canvas.addEventListener('mousedown', this.onPointerDown);
    window.addEventListener('mouseup', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: true });
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private onWheel = (e: WheelEvent): void => {
    this.cameraZoom = Math.max(0.55, Math.min(2.1, this.cameraZoom + e.deltaY * 0.0008));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.uiBlocked) return;
    // Allow typing inside input fields without triggering game hotkeys
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.audio.unlock();
    const code = e.code;
    this.keys.add(code);

    if (code === 'Space') {
      e.preventDefault();
      if (this.mounted) {
        this.triggerSteamBoost();
      } else {
        this.handleLassoPress();
      }
    } else if (code === 'KeyE') {
      this.toggleMount();
    } else if (code === 'KeyH') {
      this.audio.playBell();
      this.showToast('CLANG! Brass Bell rung!');
    } else if (code === 'KeyP') {
      this.rallyPosseOnNearbyGiant();
    } else if (code === 'KeyC') {
      this.cycleCameraMode();
    } else if (code === 'KeyR') {
      if (this.isNearFairgrounds() && !this.raceState.active) {
        this.startCountyFairRace();
      }
    } else if (code.startsWith('Digit')) {
      const idx = parseInt(code.replace('Digit', ''), 10) - 1;
      if (idx >= 0 && idx < this.stable.length) {
        this.selectMount(idx);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && !this.mounted && this.lassoWinding) {
      this.releaseLassoThrow();
    }
  };

  private onPointerDown = (e: MouseEvent): void => {
    if (e.button !== 0 || this.uiBlocked) return;
    this.audio.unlock();
    this.pointerDown = true;
    if (this.mounted) {
      this.triggerSteamBoost();
    } else {
      this.handleLassoPress();
    }
  };

  private onPointerUp = (): void => {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    if (!this.mounted && this.lassoWinding) {
      this.releaseLassoThrow();
    }
  };

  setUiBlocked(blocked: boolean): void {
    this.uiBlocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.pointerDown = false;
    }
  }

  // ==================== PUBLIC PLAYER ACTIONS ====================

  triggerSteamBoost(): void {
    if (!this.mounted) return;
    const genome = this.stable[this.activeMountIndex]!;
    this.mountBoostTimer = 1.35;
    this.audio.playWhistle(genome.whistlePitch, 0.72);
    // Burst steam puff!
    const tip = this.mountVisual.getWorldSmokestackTip(this.tmpVecA);
    for (let i = 0; i < 6; i++) {
      this.particles.emit(
        'steam',
        tip.x + (Math.random() - 0.5) * 0.4,
        tip.y,
        tip.z + (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 1.4,
        3.5 + Math.random() * 2.0,
        (Math.random() - 0.5) * 1.4,
        genome.scale * 1.25
      );
    }
  }

  toggleMount(): void {
    if (this.raceState.active) {
      this.showToast('Finish or exit the County Fair Race before dismounting!');
      return;
    }
    if (this.mounted) {
      this.mounted = false;
      this.mountSpeed *= 0.25;
      // Place cowboy neatly beside the cab!
      const sideX = Math.cos(this.mountYaw) * (3.2 * this.stable[this.activeMountIndex]!.scale);
      const sideZ = -Math.sin(this.mountYaw) * (3.2 * this.stable[this.activeMountIndex]!.scale);
      this.playerX = this.mountX + sideX;
      this.playerZ = this.mountZ + sideZ;
      this.playerY = getTerrainHeight(this.playerX, this.playerZ);
      this.playerCowboy.root.visible = true;
      this.playerCowboy.setLabel('YOU', '#ffd63b');
      this.showToast('Dismounted! Press [SPACE] or Click to lasso wild trains.');
      return;
    }

    const dist = Math.hypot(this.playerX - this.mountX, this.playerZ - this.mountZ);
    if (dist > 14 * Math.max(1, this.stable[this.activeMountIndex]!.scale)) {
      // Whistle to summon your active mount right next to you like a loyal iron horse!
      const active = this.stable[this.activeMountIndex]!;
      this.mountX = this.playerX - Math.sin(this.playerYaw) * 6;
      this.mountZ = this.playerZ - Math.cos(this.playerYaw) * 6;
      this.mountYaw = this.playerYaw;
      this.mountY = getTerrainHeight(this.mountX, this.mountZ);
      this.mountVisual.root.position.set(this.mountX, this.mountY, this.mountZ);
      this.audio.playWhistle(active.whistlePitch, 0.55);
      this.showToast(`Whistled for ${active.name}! Mounted up!`);
    } else {
      this.audio.playWhistle(this.stable[this.activeMountIndex]!.whistlePitch, 0.5);
      this.showToast(`Mounted ${this.stable[this.activeMountIndex]!.name}! [WASD] Drive · [SPACE] Whistle Boost`);
    }

    this.releaseActiveLasso();
    this.mounted = true;
    this.playerCowboy.root.visible = true;
    this.mountSpeed = Math.max(this.mountSpeed, 2);
  }

  selectMount(index: number): void {
    if (index < 0 || index >= this.stable.length) return;
    if (index === this.activeMountIndex) return;
    this.activeMountIndex = index;
    // Place the newly selected locomotive right where the old mount was (or near player)
    if (!this.mounted) {
      this.mountX = this.playerX + 5;
      this.mountZ = this.playerZ + 4;
    }
    this.mountSpeed = 0;
    this.rebuildMountVisual();
    this.saveProgress();
    const g = this.stable[index]!;
    this.audio.playWhistle(g.whistlePitch, 0.5);
    this.showToast(`Active Iron Horse switched to ${g.name} (${g.speciesTitle})!`);
  }

  renameLocomotive(index: number, newName: string): void {
    const item = this.stable[index];
    if (!item) return;
    const cleaned = newName.trim().toUpperCase().slice(0, 14);
    if (!cleaned) return;
    item.name = cleaned;
    if (index === this.activeMountIndex) {
      this.rebuildMountVisual();
    }
    this.saveProgress();
  }

  cycleCameraMode(): void {
    const order: CameraMode[] = ['auto', 'topdown', 'follow', 'cinematic'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx]!;
    this.showToast(`Camera Mode: ${this.cameraMode.toUpperCase()}`);
  }

  warpToLandmark(key: 'prairie' | 'river' | 'cliffs' | 'giants' | 'fair' | 'ranch'): void {
    if (this.raceState.active) {
      this.cancelCountyFairRace();
    }
    this.releaseActiveLasso();
    this.clearAiPosse();

    let dest: { x: number; z: number; yaw: number; label: string; sub: string; autoMount?: boolean };
    if (key === 'prairie') {
      dest = { x: 0, z: 24, yaw: Math.PI, label: 'SUNLIT PRAIRIE', sub: 'Lasso wild 4-4-0 steam herds!' };
    } else if (key === 'river') {
      dest = {
        x: LANDMARKS.riverFord.x + 20,
        z: LANDMARKS.riverFord.z,
        yaw: -Math.PI / 2,
        label: 'RED-ROCK RIVER FORD',
        sub: 'Splash straight across the shallow river!',
        autoMount: true,
      };
    } else if (key === 'cliffs') {
      dest = {
        x: 24,
        z: -102,
        yaw: Math.PI,
        label: 'MESA CLIFFS',
        sub: 'Lasso a Cog Climber — or scale the vertical red-rock terraces!',
      };
    } else if (key === 'giants') {
      dest = {
        x: LANDMARKS.giantBasin.x + 26,
        z: LANDMARKS.giantBasin.z + 18,
        yaw: -Math.PI * 0.72,
        label: 'GIANT LEVIATHAN BASIN',
        sub: 'Press [P] to rally a 12-Wrangler Posse & rope the Giant!',
      };
    } else if (key === 'fair') {
      dest = {
        x: FAIR_OVAL.cx,
        z: FAIR_OVAL.cz - FAIR_OVAL.rz + 2,
        yaw: Math.PI / 2,
        label: 'COUNTY FAIRGROUNDS',
        sub: 'Press [R] to enter the 3-Lap County Fair Derby!',
        autoMount: true,
      };
    } else {
      dest = {
        x: LANDMARKS.ranchCorral.x,
        z: LANDMARKS.ranchCorral.z - 19,
        yaw: 0,
        label: 'IRON HORSE RANCH',
        sub: 'Open the Breeding Corral [B] to mix two breeds into a hybrid!',
      };
    }

    if (dest.autoMount && !this.mounted) {
      this.mounted = true;
    }

    if (this.mounted) {
      this.mountX = dest.x;
      this.mountZ = dest.z;
      this.mountYaw = dest.yaw;
      this.mountSpeed = 0;
      this.mountY = getTerrainHeight(this.mountX, this.mountZ);
      this.playerX = dest.x;
      this.playerZ = dest.z;
    } else {
      this.playerX = dest.x;
      this.playerZ = dest.z;
      this.playerYaw = dest.yaw;
      this.playerY = getTerrainHeight(this.playerX, this.playerZ);
      this.mountX = dest.x - 7;
      this.mountZ = dest.z + 7;
      this.mountY = getTerrainHeight(this.mountX, this.mountZ);
      this.mountVisual.root.position.set(this.mountX, this.mountY, this.mountZ);
    }

    this.showBanner(dest.label, dest.sub, 3.6);
  }

  // ==================== LASSO & 12-WRANGLER GIANT RODEO ====================

  private handleLassoPress(): void {
    if (this.lassoTargetId) {
      // Already roped — tapping Space/Click gives a strong rodeo cinch pull!
      const target = this.wildTrains.find((t) => t.id === this.lassoTargetId);
      if (target) {
        const wranglers = this.countWranglersOn(target);
        const eff = target.isGiant ? wranglers / target.requiredWranglers : 1.0;
        const cinch = target.isGiant ? 2.4 * eff : 6.8;
        target.tameProgress = Math.min(100, target.tameProgress + cinch);
        this.lassoTension = Math.min(0.95, this.lassoTension + 0.12);
        this.audio.playLassoThrow();
        const anchor = target.visual.getWorldLassoAnchor(this.tmpVecA);
        for (let i = 0; i < 4; i++) {
          this.particles.emit(
            'spark',
            anchor.x,
            anchor.y,
            anchor.z,
            (Math.random() - 0.5) * 4,
            2 + Math.random() * 3,
            (Math.random() - 0.5) * 4,
            1
          );
        }
        if (target.tameProgress >= 100) {
          this.completeTame(target);
        }
      }
      return;
    }
    this.lassoWinding = true;
  }

  private releaseLassoThrow(): void {
    this.lassoWinding = false;
    const candidate = this.findNearestWildTrain(30);
    this.audio.playLassoThrow();

    if (!candidate) {
      this.showToast('No wild steam train within lasso range! Move closer.');
      return;
    }

    this.lassoTargetId = candidate.id;
    candidate.aiState = 'roped';
    this.lassoTension = 0.5;
    this.lassoRopeLength = Math.max(11, Math.min(24, Math.hypot(candidate.x - this.playerX, candidate.z - this.playerZ)));

    this.audio.playWhistle(candidate.genome.whistlePitch, 0.8);

    if (candidate.isGiant) {
      this.showBanner(
        `ROPED GIANT: ${candidate.genome.name}!`,
        'PRESS [P] TO RALLY 12 WRANGLERS & BRING IT DOWN!',
        4.2
      );
      this.audio.startGallopFanfare();
      this.net.sendGiantPull(candidate.id, true, this.countAiPosseOn(candidate.id));
    } else {
      this.showToast(`Roped ${candidate.genome.name}! Pull opposite & tap [SPACE / CLICK] to tame!`);
    }
  }

  releaseActiveLasso(): void {
    if (!this.lassoTargetId) return;
    const prev = this.wildTrains.find((t) => t.id === this.lassoTargetId);
    if (prev) {
      if (prev.isGiant) {
        prev.aiState = 'giant_patrol';
        this.net.sendGiantPull(prev.id, false, 0);
        this.audio.stopFanfare();
      } else {
        prev.aiState = prev.genome.breed === 'climber' ? 'climb' : prev.genome.breed === 'streamliner' ? 'hunt' : 'graze';
      }
    }
    this.lassoTargetId = null;
    this.lassoWinding = false;
  }

  /**
   * Iconic 12-player Giant Capture (00:12-00:14):
   * Rallies AI cowboy wranglers to fill all remaining slots up to 12 total wranglers
   * surrounding the Giant Leviathan in a circle with 12 taut ropes!
   */
  rallyPosseOnNearbyGiant(): void {
    const giant =
      (this.lassoTargetId && this.wildTrains.find((t) => t.id === this.lassoTargetId && t.isGiant)) ||
      this.wildTrains.find((t) => t.isGiant && Math.hypot(t.x - this.playerX, t.z - this.playerZ) < 62);

    if (!giant) {
      this.showToast('Get near a Giant Leviathan in the Giant Basin to rally a 12-Wrangler Posse!');
      return;
    }

    if (this.mounted) {
      this.toggleMount();
    }

    // Automatically rope the giant if not already roped!
    if (this.lassoTargetId !== giant.id) {
      this.lassoTargetId = giant.id;
      giant.aiState = 'roped';
      this.lassoRopeLength = 22;
      this.audio.playWhistle(giant.genome.whistlePitch, 0.95);
    }

    // Count live remote players also roping this giant
    let remoteOnGiant = 0;
    this.remotePlayers.forEach((rp) => {
      if (rp.lassoActive && rp.lassoTargetId === giant.id) remoteOnGiant++;
    });

    const neededAi = Math.max(0, 12 - 1 - remoteOnGiant);
    this.clearAiPosse();

    for (let i = 0; i < neededAi; i++) {
      // Distribute 11 AI wranglers evenly around the remaining 11 positions of the 12-point circle!
      const ringAngle = ((i + 1) / 12) * Math.PI * 2;
      const ringRadius = 21 + (i % 2) * 2.2;
      const sx = giant.x + Math.cos(ringAngle) * (ringRadius + 10);
      const sz = giant.z + Math.sin(ringAngle) * (ringRadius + 10);
      const sy = getTerrainHeight(sx, sz);

      const visual = createCowboyVisual(this.scene, {
        label: POSSE_NAMES[i % POSSE_NAMES.length]!,
        labelColor: '#ffffff',
        hatColor: POSSE_HATS[i % POSSE_HATS.length]!,
        shirtColor: POSSE_SHIRTS[i % POSSE_SHIRTS.length]!,
      });
      visual.root.position.set(sx, sy, sz);
      this.scene.add(visual.root);

      this.aiPosse.push({
        id: `posse-${i}`,
        name: POSSE_NAMES[i % POSSE_NAMES.length]!,
        visual,
        x: sx,
        y: sy,
        z: sz,
        yaw: ringAngle + Math.PI,
        ringAngle,
        targetGiantId: giant.id,
      });
    }

    this.audio.startGallopFanfare();
    this.net.sendGiantPull(giant.id, true, this.aiPosse.length);
    this.net.sendShout('YEEHAW! 12 WRANGLERS ON THE GIANT!');
    this.showBanner('12-WRANGLER POSSE RALLIED!', 'HOLD STEADY & TAP [SPACE / CLICK] TO BRING DOWN THE GIANT!', 4.2);
  }

  private clearAiPosse(): void {
    for (const p of this.aiPosse) {
      p.visual.dispose(this.scene);
    }
    this.aiPosse = [];
  }

  private countAiPosseOn(giantId: string): number {
    return this.aiPosse.filter((p) => p.targetGiantId === giantId).length;
  }

  private countWranglersOn(train: WildTrainEntity): number {
    let count = this.lassoTargetId === train.id ? 1 : 0;
    count += this.countAiPosseOn(train.id);
    this.remotePlayers.forEach((rp) => {
      if (rp.lassoActive && rp.lassoTargetId === train.id) count++;
    });
    return count;
  }

  private completeTame(target: WildTrainEntity): void {
    const idx = this.wildTrains.indexOf(target);
    if (idx === -1) return;

    this.scene.remove(target.visual.root);
    this.wildTrains.splice(idx, 1);

    if (this.lassoTargetId === target.id) {
      this.lassoTargetId = null;
    }
    if (target.isGiant) {
      this.clearAiPosse();
      this.audio.stopFanfare();
      this.net.sendGiantPull(target.id, false, 0);
    }

    // Add to player's stable & save!
    const tamedGenome: LocomotiveGenome = { ...target.genome };
    this.stable.push(tamedGenome);
    this.activeMountIndex = this.stable.length - 1;
    this.gold += target.isGiant ? 500 : 100;

    // Immediately swap active mount visual right where the train was tamed!
    this.mountX = target.x;
    this.mountZ = target.z;
    this.mountYaw = target.yaw;
    this.mountSpeed = 0;
    this.rebuildMountVisual();
    this.saveProgress();

    // Celebration steam burst + fanfare!
    for (let i = 0; i < 16; i++) {
      this.particles.emit(
        'heart',
        target.x + (Math.random() - 0.5) * 3,
        target.y + 3.5,
        target.z + (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 4,
        2.5 + Math.random() * 3,
        (Math.random() - 0.5) * 4,
        target.isGiant ? 1.8 : 1.0
      );
    }

    this.audio.playSuccessFanfare();
    this.audio.playWhistle(tamedGenome.whistlePitch, 0.85);
    this.showBanner(
      `TAMED ${tamedGenome.name}!`,
      `${tamedGenome.speciesTitle} added to your Stable (+$${target.isGiant ? 500 : 100}) · Press [E] to Ride!`,
      4.8
    );

    // Respawn a fresh wild locomotive in that breed's territory after 18s so the frontier stays teeming!
    const breed = target.genome.breed === 'hybrid' ? 'classic' : target.genome.breed;
    const hx = target.homeX;
    const hz = target.homeZ;
    const origId = target.isGiant ? target.id : undefined;
    window.setTimeout(() => {
      if (!this.wildTrains.some((w) => origId && w.id === origId)) {
        this.spawnWildTrain(breed, hx, hz, origId);
      }
    }, target.isGiant ? 25000 : 16000);
  }

  // ==================== COUNTY FAIR OVAL RACING (00:15-00:16) ====================

  isNearFairgrounds(): boolean {
    return Math.hypot(this.playerX - FAIR_OVAL.cx, this.playerZ - FAIR_OVAL.cz) < 88;
  }

  isNearCorral(): boolean {
    return Math.hypot(this.playerX - LANDMARKS.ranchCorral.x, this.playerZ - LANDMARKS.ranchCorral.z) < 34;
  }

  startCountyFairRace(): void {
    this.clearFairRacers();
    this.releaseActiveLasso();
    this.clearAiPosse();

    // Ensure player is mounted on their active Iron Horse on the starting grid!
    this.mounted = true;
    const startAngle = -Math.PI / 2; // North straightaway checkered finish line!
    this.mountX = FAIR_OVAL.cx;
    this.mountZ = FAIR_OVAL.cz - FAIR_OVAL.rz;
    this.mountYaw = Math.PI / 2; // Racing clockwise (+X along North straightaway!)
    this.mountSpeed = 0;
    this.mountY = getTerrainHeight(this.mountX, this.mountZ);
    this.playerX = this.mountX;
    this.playerZ = this.mountZ;
    this.playerRacePrevAngle = startAngle;
    this.playerRaceProgress = 0;

    // Spawn 5 charismatic rival locomotives matching frame 00:15-00:16!
    const rivalConfigs: {
      name: string;
      breed: Exclude<BreedId, 'hybrid'>;
      primary: string;
      secondary: string;
      wheel: string;
      lane: number;
      speedBias: number;
    }[] = [
      { name: 'SHINKAN-WEST', breed: 'streamliner', primary: '#eef2f6', secondary: '#2260c4', wheel: '#1f4f9c', lane: -4.2, speedBias: 1.0 },
      { name: 'COBALT COMET', breed: 'streamliner', primary: '#2567d4', secondary: '#e83e36', wheel: '#d4362c', lane: 4.0, speedBias: 0.96 },
      { name: 'PRUSSIAN ARROW', breed: 'streamliner', primary: '#22355c', secondary: '#eb6c2d', wheel: '#d44c24', lane: -2.0, speedBias: 0.91 },
      { name: 'RED BARON 440', breed: 'classic', primary: '#9e2620', secondary: '#e8bd46', wheel: '#24262b', lane: 2.2, speedBias: 0.78 },
      { name: 'MESA EXPRESS', breed: 'climber', primary: '#8f4128', secondary: '#f2be4c', wheel: '#28282c', lane: 6.2, speedBias: 0.74 },
    ];

    rivalConfigs.forEach((cfg, idx) => {
      const g = createWildGenome(cfg.breed);
      g.name = cfg.name;
      g.primaryColor = cfg.primary;
      g.secondaryColor = cfg.secondary;
      g.wheelColor = cfg.wheel;
      g.scale = 1.02;
      const visual = createLocomotiveVisual(g);
      const startAng = startAngle - 0.06 * (idx + 1);
      const rx = FAIR_OVAL.rx + cfg.lane;
      const rz = FAIR_OVAL.rz + cfg.lane;
      const x = FAIR_OVAL.cx + Math.cos(startAng) * rx;
      const z = FAIR_OVAL.cz + Math.sin(startAng) * rz;
      const y = getTerrainHeight(x, z);
      visual.root.position.set(x, y, z);
      visual.root.rotation.y = Math.PI / 2;
      this.scene.add(visual.root);

      this.fairRacers.push({
        name: cfg.name,
        genome: g,
        visual,
        angle: startAng,
        laneOffset: cfg.lane,
        speed: g.stats.topSpeed * cfg.speedBias,
        lapsCompleted: 0,
        totalProgress: -0.06 * (idx + 1),
        finished: false,
        steamTimer: 0,
      });
    });

    this.raceState = {
      active: true,
      countdown: 3.0,
      lap: 1,
      totalLaps: 3,
      place: 1,
      totalRacers: 6,
      elapsed: 0,
      finished: false,
      finishPlace: null,
      prizeAwarded: 0,
    };

    this.cameraMode = 'follow';
    this.audio.startGallopFanfare();
    this.showBanner('COUNTY FAIR DERBY', 'GET READY — 3 LAPS AROUND THE DIRT OVAL!', 3.0);
  }

  cancelCountyFairRace(): void {
    this.clearFairRacers();
    this.raceState.active = false;
    this.raceState.finished = false;
    this.audio.stopFanfare();
  }

  private clearFairRacers(): void {
    for (const r of this.fairRacers) {
      this.scene.remove(r.visual.root);
    }
    this.fairRacers = [];
  }

  // ==================== CROSS-BREEDING AT THE RANCH CORRAL (00:17-00:19) ====================

  crossBreed(indexA: number, indexB: number, customName?: string): LocomotiveGenome | null {
    const parentA = this.stable[indexA];
    const parentB = this.stable[indexB];
    if (!parentA || !parentB || indexA === indexB) return null;

    const child = breedLocomotives(parentA, parentB, customName);
    this.stable.push(child);
    this.activeMountIndex = this.stable.length - 1;
    this.saveProgress();

    // Move camera & player to Ranch Corral to showcase the 2 parents + newborn hybrid! (00:17-00:19)
    this.clearCorralShowcase();
    const cx = LANDMARKS.ranchCorral.x;
    const cz = LANDMARKS.ranchCorral.z;
    const baseY = getTerrainHeight(cx, cz);

    const visA = createLocomotiveVisual(parentA);
    visA.root.position.set(cx - 8, baseY, cz + 3);
    visA.root.rotation.y = Math.PI * 0.4;
    this.corralShowcase.add(visA.root);

    const visB = createLocomotiveVisual(parentB);
    visB.root.position.set(cx + 8, baseY, cz + 3);
    visB.root.rotation.y = -Math.PI * 0.4;
    this.corralShowcase.add(visB.root);

    this.corralShowcaseTimer = 18;

    // Position the newborn hybrid right center-front in the corral as your active mount!
    this.mountX = cx;
    this.mountZ = cz - 2.5;
    this.mountYaw = Math.PI * 0.92;
    this.mountSpeed = 0;
    this.rebuildMountVisual();

    if (!this.mounted) {
      this.playerX = cx + 4.5;
      this.playerZ = cz - 10;
      this.playerYaw = 0;
    }

    for (let i = 0; i < 24; i++) {
      this.particles.emit(
        'heart',
        cx + (Math.random() - 0.5) * 7,
        baseY + 2.5 + Math.random() * 2,
        cz + (Math.random() - 0.5) * 5,
        (Math.random() - 0.5) * 3,
        2.4 + Math.random() * 2.5,
        (Math.random() - 0.5) * 3,
        1.15
      );
    }

    this.audio.playSuccessFanfare();
    this.audio.playWhistle(child.whistlePitch, 0.55);
    this.showBanner(
      `NEW HYBRID: ${child.name}!`,
      `${child.speciesTitle} (${parentA.name} × ${parentB.name})`,
      5.0
    );
    return child;
  }

  private clearCorralShowcase(): void {
    while (this.corralShowcase.children.length > 0) {
      this.corralShowcase.remove(this.corralShowcase.children[0]!);
    }
  }

  // ==================== NETWORK SYNC ====================

  switchRoom(newRoomId: string): void {
    this.remotePlayers.forEach((rp) => {
      rp.cowboy.dispose(this.scene);
      if (rp.mountVisual) this.scene.remove(rp.mountVisual.root);
    });
    this.remotePlayers.clear();
    this.net.connect(newRoomId);
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.net.getRoomId());
    window.history.replaceState({}, '', url.toString());
    this.showToast(`Joined Frontier Room: ${this.net.getRoomId()}`);
  }

  private applyNetworkSnapshot(players: RemotePlayerState[], giants: SyncedGiantState[]): void {
    const myId = this.net.getPlayerId();
    const seen = new Set<string>();

    for (const p of players) {
      if (p.id === myId) continue;
      seen.add(p.id);
      let entry = this.remotePlayers.get(p.id);
      if (!entry) {
        const cowboy = createCowboyVisual(this.scene, {
          label: p.name.slice(0, 10),
          labelColor: '#7be3ff',
          hatColor: p.hatColor || '#5e3820',
          shirtColor: '#2d6ea3',
        });
        cowboy.root.position.set(p.x, p.y, p.z);
        this.scene.add(cowboy.root);
        entry = {
          id: p.id,
          name: p.name,
          cowboy,
          mountVisual: null,
          mountGenomeId: null,
          targetPos: new THREE.Vector3(p.x, p.y, p.z),
          targetYaw: p.yaw,
          mounted: p.mounted,
          lassoActive: p.lassoActive,
          lassoTargetId: p.lassoTargetId,
        };
        this.remotePlayers.set(p.id, entry);
      }
      entry.targetPos.set(p.x, p.y, p.z);
      entry.targetYaw = p.yaw;
      entry.mounted = p.mounted;
      entry.lassoActive = p.lassoActive;
      entry.lassoTargetId = p.lassoTargetId;

      if (p.mounted && p.mountedGenome) {
        if (entry.mountGenomeId !== p.mountedGenome.id) {
          if (entry.mountVisual) this.scene.remove(entry.mountVisual.root);
          entry.mountVisual = createLocomotiveVisual(p.mountedGenome);
          this.scene.add(entry.mountVisual.root);
          entry.mountGenomeId = p.mountedGenome.id;
        }
      } else if (entry.mountVisual) {
        this.scene.remove(entry.mountVisual.root);
        entry.mountVisual = null;
        entry.mountGenomeId = null;
      }
    }

    // Remove disconnected players
    for (const [id, entry] of this.remotePlayers.entries()) {
      if (!seen.has(id)) {
        entry.cowboy.dispose(this.scene);
        if (entry.mountVisual) this.scene.remove(entry.mountVisual.root);
        this.remotePlayers.delete(id);
      }
    }

    // Sync shared Giant Leviathans from authoritative room state
    for (const sg of giants) {
      let local = this.wildTrains.find((w) => w.id === sg.id);
      if (sg.tamed) {
        if (local) {
          this.scene.remove(local.visual.root);
          this.wildTrains = this.wildTrains.filter((w) => w.id !== sg.id);
          if (this.lassoTargetId === sg.id) this.lassoTargetId = null;
        }
        continue;
      }
      if (!local) {
        local = this.spawnWildTrain('giant', sg.x, sg.z, sg.id, sg.genome);
      }
      local.syncedByServer = true;
      local.x += (sg.x - local.x) * 0.35;
      local.z += (sg.z - local.z) * 0.35;
      local.y = getTerrainHeight(local.x, local.z);
      local.yaw = sg.yaw;
      local.tameProgress = Math.max(local.tameProgress, sg.tameProgress);
    }
  }

  private handleNetworkGiantTamed(giantId: string, genome: LocomotiveGenome, wranglerNames: string[]): void {
    const local = this.wildTrains.find((w) => w.id === giantId);
    if (local) {
      this.scene.remove(local.visual.root);
      this.wildTrains = this.wildTrains.filter((w) => w.id !== giantId);
    }
    if (this.lassoTargetId === giantId) {
      this.lassoTargetId = null;
      this.clearAiPosse();
      this.audio.stopFanfare();
      // Award the giant to participating players!
      const alreadyHas = this.stable.some((s) => s.id === genome.id);
      if (!alreadyHas) {
        this.stable.push({ ...genome });
        this.gold += 500;
        this.saveProgress();
      }
    }
    this.audio.playSuccessFanfare();
    this.showBanner(
      `GIANT CAPTURED: ${genome.name}!`,
      `Brought down by ${wranglerNames.slice(0, 4).join(', ')} & posse!`,
      5.0
    );
  }

  // ==================== MAIN SIMULATION LOOP ====================

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.updateTimers(dt);
    this.worldProps.update(this.elapsed, dt);

    if (this.mounted) {
      this.updateMountedPlayer(dt);
    } else {
      this.updateOnFootPlayer(dt);
      this.alignEntityToTerrain(this.mountVisual.root, this.mountX, this.mountZ, this.mountYaw, 0.35);
      this.mountVisual.updateAnimation(dt, this.mountSpeed, 0);
      this.mountSpeed *= Math.max(0, 1 - 3.5 * dt);
    }

    this.updateWildEcosystem(dt);
    this.updateAiPosse(dt);
    this.updateRemotePlayers(dt);
    if (this.raceState.active) {
      this.updateCountyFairRace(dt);
    }
    this.updateLassoVisuals(dt);
    this.particles.update(dt);
    this.updateCamera(dt);

    // Periodic network state sync (15 Hz)
    this.netSendAccum += dt;
    if (this.netSendAccum >= 1 / 15) {
      this.netSendAccum = 0;
      const activeGenome = this.stable[this.activeMountIndex];
      this.net.sendPlayerState({
        x: this.mounted ? this.mountX : this.playerX,
        y: this.mounted ? this.mountY : this.playerY,
        z: this.mounted ? this.mountZ : this.playerZ,
        yaw: this.mounted ? this.mountYaw : this.playerYaw,
        speed: this.mounted ? this.mountSpeed : this.playerSpeed,
        mounted: this.mounted,
        mountedGenome: this.mounted ? activeGenome : undefined,
        lassoActive: this.lassoTargetId !== null,
        lassoTargetId: this.lassoTargetId,
      });
    }

    this.renderer.render(this.scene, this.camera);

    // Update HUD at ~12 Hz to keep DOM crisp without layout overhead
    this.hudAccum += dt;
    if (this.hudAccum >= 0.085) {
      this.hudAccum = 0;
      this.pushHudSnapshot();
    }
  };

  private updateTimers(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
        this.bannerSubtext = null;
      }
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastText = null;
      }
    }
    if (this.corralShowcaseTimer > 0) {
      this.corralShowcaseTimer -= dt;
      if (this.corralShowcaseTimer <= 0) {
        this.clearCorralShowcase();
      }
    }
  }

  private updateOnFootPlayer(dt: number): void {
    let moveX = 0;
    let moveZ = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    const len = Math.hypot(moveX, moveZ);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxWalk = sprint ? 16.5 : 11.2;

    if (len > 0) {
      moveX /= len;
      moveZ /= len;
      const nextX = this.clampWorld(this.playerX + moveX * maxWalk * dt);
      const nextZ = this.clampWorld(this.playerZ + moveZ * maxWalk * dt);
      const nextSlope = getTerrainSlopeDeg(nextX, nextZ);
      const nextH = getTerrainHeight(nextX, nextZ);
      const currH = getTerrainHeight(this.playerX, this.playerZ);

      // Cowboys on foot can't climb sheer red-rock mesa cliffs — you need a Climber train for that!
      if (nextSlope < 40 || nextH <= currH) {
        this.playerX = nextX;
        this.playerZ = nextZ;
      }
      this.playerYaw = Math.atan2(moveX, moveZ);
      this.playerSpeed = maxWalk;
    } else {
      this.playerSpeed *= Math.max(0, 1 - 12 * dt);
    }

    // Active Lasso Rodeo physics!
    let ropeStart: THREE.Vector3 | null = null;
    let ropeEnd: THREE.Vector3 | null = null;
    if (this.lassoTargetId) {
      const target = this.wildTrains.find((t) => t.id === this.lassoTargetId);
      if (!target) {
        this.lassoTargetId = null;
      } else {
        const dx = target.x - this.playerX;
        const dz = target.z - this.playerZ;
        const dist = Math.hypot(dx, dz) || 0.001;
        this.playerYaw = Math.atan2(dx, dz);

        const wranglers = this.countWranglersOn(target);
        const wranglerRatio = Math.min(1.25, wranglers / target.requiredWranglers);

        // If player is pulling opposite or holding the rope taut, build tension & tame!
        const pullingAway = len > 0 && (moveX * dx + moveZ * dz) / dist < -0.25;

        if (dist > this.lassoRopeLength) {
          const stretch = dist - this.lassoRopeLength;
          this.lassoTension = Math.min(1, 0.45 + stretch * 0.08 + (pullingAway ? 0.25 : 0));

          if (target.isGiant && wranglers < 4) {
            // A Giant drags a lone cowboy effortlessly across the plains!
            const drag = Math.min(stretch, 18 * dt);
            this.playerX = this.clampWorld(this.playerX + (dx / dist) * drag);
            this.playerZ = this.clampWorld(this.playerZ + (dz / dist) * drag);
          } else {
            // Pull both ways based on wrangler ratio!
            const cowboyDrag = Math.max(0.08, 1 - wranglerRatio * 0.88);
            this.playerX = this.clampWorld(this.playerX + (dx / dist) * stretch * cowboyDrag * 3.2 * dt);
            this.playerZ = this.clampWorld(this.playerZ + (dz / dist) * stretch * cowboyDrag * 3.2 * dt);
          }

          // Break rope only if wildly overstretched!
          if (dist > 44) {
            this.showToast('The rope snapped! Get closer and throw again!');
            this.releaseActiveLasso();
          }
        } else {
          this.lassoTension = Math.max(0.25, this.lassoTension - 0.3 * dt);
        }

        // Passive taming progress while holding tension!
        if (this.lassoTargetId) {
          const pullMult = pullingAway ? 1.85 : 1.0;
          const gainRate = target.isGiant
            ? wranglers >= 6
              ? 10.5 * wranglerRatio * pullMult
              : 0.7 * wranglers
            : 14.5 * pullMult;

          if (!target.syncedByServer) {
            target.tameProgress = Math.min(100, target.tameProgress + gainRate * dt);
            if (target.tameProgress >= 100) {
              this.completeTame(target);
            }
          }
          ropeStart = this.tmpVecA.set(this.playerX, this.playerY + 1.45, this.playerZ);
          ropeEnd = target.visual.getWorldLassoAnchor(this.tmpVecB);
        }
      }
    }

    this.playerY = Math.max(WATER_LEVEL - 0.35, getTerrainHeight(this.playerX, this.playerZ));
    this.playerCowboy.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerCowboy.root.rotation.y = this.playerYaw;
    this.playerCowboy.update(dt, this.playerSpeed, this.lassoWinding, ropeStart, ropeEnd, this.lassoTension);
  }

  private updateMountedPlayer(dt: number): void {
    const genome = this.stable[this.activeMountIndex]!;
    const stats = genome.stats;

    let throttle = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttle -= 0.7;

    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;

    // Hold still during County Fair Race 3-2-1 countdown!
    if (this.raceState.active && this.raceState.countdown > 0) {
      throttle = 0;
      this.mountSpeed = 0;
    }

    if (this.mountBoostTimer > 0) {
      this.mountBoostTimer -= dt;
    }
    const boostMult = this.mountBoostTimer > 0 ? 1.32 : 1.0;

    // River water drag scaled by waterFording stat!
    const waterNow = isInWater(this.mountX, this.mountZ);
    const waterMult = waterNow ? stats.waterFording : 1.0;
    const maxSpeed = stats.topSpeed * boostMult * waterMult;

    if (throttle !== 0) {
      this.mountSpeed += throttle * stats.acceleration * boostMult * dt;
    } else {
      // Natural rolling friction
      this.mountSpeed *= Math.max(0, 1 - 2.2 * dt);
      if (Math.abs(this.mountSpeed) < 0.15) this.mountSpeed = 0;
    }
    this.mountSpeed = Math.max(-maxSpeed * 0.45, Math.min(maxSpeed, this.mountSpeed));

    // Steering responsiveness
    const speedFactor = Math.min(1, Math.abs(this.mountSpeed) / 6 + 0.35);
    const revSign = this.mountSpeed < -0.2 ? -1 : 1;
    this.mountTurnRate = steer * stats.handling * speedFactor * revSign;
    this.mountYaw += this.mountTurnRate * dt;

    const fwdX = Math.sin(this.mountYaw);
    const fwdZ = Math.cos(this.mountYaw);

    const candX = this.clampWorld(this.mountX + fwdX * this.mountSpeed * dt);
    const candZ = this.clampWorld(this.mountZ + fwdZ * this.mountSpeed * dt);

    const currY = getTerrainHeight(this.mountX, this.mountZ);
    const candY = getTerrainHeight(candX, candZ);
    const slopeDeg = getTerrainSlopeDeg(candX, candZ);

    // Cliff-Climbing Mechanic! (00:08-00:09)
    // Normal trains max out around 27°; Mountain Cog Climbers & Cliff Hybrids (cliffGrip >= 60) climb 75° sheer red-rock mesas!
    const maxClimbDeg = stats.cliffGrip >= 60 ? 78 : 26 + stats.cliffGrip * 0.25;
    if (candY > currY && slopeDeg > maxClimbDeg) {
      // Too steep! Slide back with a helpful hint
      this.mountSpeed = Math.min(this.mountSpeed, -2.5);
      if (!this.toastText) {
        this.showToast('Too steep! Tame a Mesa Cog Climber (or breed a Cliff Hybrid) to scale these cliffs!');
      }
    } else {
      this.mountX = candX;
      this.mountZ = candZ;
      // Golden cog-grip sparks when climbing a steep mesa face!
      if (candY > currY + 0.05 && slopeDeg > 28 && stats.cliffGrip >= 60 && Math.random() < 0.4) {
        this.particles.emit('spark', this.mountX, currY + 0.5, this.mountZ, -fwdX * 3, 2, -fwdZ * 3, 1.1);
      }
    }

    this.mountY = getTerrainHeight(this.mountX, this.mountZ);
    this.alignEntityToTerrain(this.mountVisual.root, this.mountX, this.mountZ, this.mountYaw, 0.72);
    this.mountVisual.updateAnimation(dt, this.mountSpeed, this.mountTurnRate);

    // Sync cowboy standing/riding cleanly on the locomotive cab!
    const seat = this.mountVisual.getWorldRiderSeat(this.tmpVecA);
    this.playerX = this.mountX;
    this.playerY = seat.y - 0.12;
    this.playerZ = this.mountZ;
    this.playerYaw = this.mountYaw;
    this.playerCowboy.root.position.set(seat.x, seat.y - 0.1, seat.z);
    this.playerCowboy.root.rotation.y = this.mountYaw;
    this.playerCowboy.update(dt, 0, false, null, null, 0);

    // Audio steam chugs!
    this.audio.updateChug(dt, this.mountSpeed, genome.scale);

    // Billowing steam plume + river splashes + fairground dust!
    this.mountSteamTimer += dt * (2.6 + Math.abs(this.mountSpeed) * 0.35);
    if (this.mountSteamTimer >= 1) {
      this.mountSteamTimer -= 1;
      const tip = this.mountVisual.getWorldSmokestackTip(this.tmpVecB);
      this.particles.emit(
        'steam',
        tip.x,
        tip.y,
        tip.z,
        -fwdX * Math.abs(this.mountSpeed) * 0.12 + (Math.random() - 0.5) * 0.6,
        2.6 + Math.abs(this.mountSpeed) * 0.08,
        -fwdZ * Math.abs(this.mountSpeed) * 0.12 + (Math.random() - 0.5) * 0.6,
        genome.scale * (this.mountBoostTimer > 0 ? 1.35 : 0.95)
      );
    }

    if (waterNow && Math.abs(this.mountSpeed) > 3) {
      // Dramatic water splashes matching BLUEY splashing through the river (00:03-00:04)!
      for (let s = -1; s <= 1; s += 2) {
        this.particles.emit(
          'splash',
          this.mountX + Math.cos(this.mountYaw) * s * 1.4 * genome.scale,
          WATER_LEVEL + 0.2,
          this.mountZ - Math.sin(this.mountYaw) * s * 1.4 * genome.scale,
          Math.cos(this.mountYaw) * s * (2.5 + Math.random() * 2.5),
          2.6 + Math.random() * 2.5,
          -Math.sin(this.mountYaw) * s * (2.5 + Math.random() * 2.5),
          genome.scale * 0.95
        );
      }
    } else if (Math.abs(this.mountSpeed) > 10 && Math.random() < 0.45) {
      this.particles.emit(
        'dust',
        this.mountX - fwdX * 2.4 * genome.scale,
        this.mountY + 0.25,
        this.mountZ - fwdZ * 2.4 * genome.scale,
        (Math.random() - 0.5) * 1.6,
        0.9,
        (Math.random() - 0.5) * 1.6,
        genome.scale * 0.75
      );
    }
  }

  private updateWildEcosystem(dt: number): void {
    for (const t of this.wildTrains) {
      if (t.syncedByServer && t.isGiant) {
        // Server owns position for synced giants; we still animate wheels & towering steam!
        this.alignEntityToTerrain(t.visual.root, t.x, t.z, t.yaw, 0.55);
        t.visual.updateAnimation(dt, t.speed, 0);
        this.emitTrainSteam(t, dt);
        continue;
      }

      t.aiTimer -= dt;
      let desiredSpeed = t.genome.stats.topSpeed * 0.42;

      if (t.aiState === 'roped') {
        // Buck and fight the lasso!
        const wranglers = this.countWranglersOn(t);
        const resistance = t.isGiant ? Math.max(0.12, 1 - (wranglers / t.requiredWranglers) * 0.88) : 0.48;
        desiredSpeed = t.genome.stats.topSpeed * 0.78 * resistance;
        if (t.aiTimer <= 0) {
          // Buck away from player!
          const away = Math.atan2(t.x - this.playerX, t.z - this.playerZ);
          t.targetYaw = away + (Math.random() - 0.5) * 1.4;
          t.aiTimer = 0.85 + Math.random() * 0.9;
        }
      } else if (t.aiState === 'climb') {
        // Mountain Cliff-Climbers actively patrol up & down the North Red-Rock Mesa terraced cliff face!
        desiredSpeed = t.genome.stats.topSpeed * 0.48;
        if (t.aiTimer <= 0) {
          const toCenter = Math.atan2(LANDMARKS.cliffMesa.x - t.x, LANDMARKS.cliffMesa.z - t.z);
          const dist = Math.hypot(LANDMARKS.cliffMesa.x - t.x, LANDMARKS.cliffMesa.z - t.z);
          t.targetYaw = dist > 48 ? toCenter : t.yaw + (Math.random() - 0.5) * 1.8;
          t.aiTimer = 2.0 + Math.random() * 2.5;
        }
      } else if (t.aiState === 'hunt') {
        // Fast Streamliner Predator Packs actively chase slower wild Classic trains! (00:10-00:11)
        const prey = this.findNearestSlowPrey(t.x, t.z);
        if (prey) {
          const dx = prey.x - t.x;
          const dz = prey.z - t.z;
          const dist = Math.hypot(dx, dz);
          t.targetYaw = Math.atan2(dx, dz);
          desiredSpeed = dist < 10 ? prey.speed * 1.05 : t.genome.stats.topSpeed * 0.62;
          // Spook prey to flee!
          if (dist < 22 && prey.aiState === 'graze') {
            prey.aiState = 'flee';
            prey.targetYaw = Math.atan2(prey.x - t.x, prey.z - t.z) + (Math.random() - 0.5) * 0.4;
            prey.aiTimer = 3.0;
          }
        } else if (t.aiTimer <= 0) {
          const toHome = Math.atan2(t.homeX - t.x, t.homeZ - t.z);
          t.targetYaw = Math.hypot(t.homeX - t.x, t.homeZ - t.z) > 65 ? toHome : t.yaw + (Math.random() - 0.5) * 1.4;
          t.aiTimer = 2.2 + Math.random() * 2.0;
        }
      } else if (t.aiState === 'flee') {
        desiredSpeed = t.genome.stats.topSpeed * 0.68;
        if (t.aiTimer <= 0) {
          t.aiState = 'graze';
          t.aiTimer = 2.5;
        }
      } else if (t.aiState === 'giant_patrol') {
        // Colossal Giants majestically wade around the River Basin!
        desiredSpeed = 5.2;
        if (t.aiTimer <= 0) {
          const distHome = Math.hypot(t.homeX - t.x, t.homeZ - t.z);
          t.targetYaw =
            distHome > 46
              ? Math.atan2(t.homeX - t.x, t.homeZ - t.z)
              : t.yaw + (Math.random() - 0.5) * 1.1;
          t.aiTimer = 3.0 + Math.random() * 3.0;
        }
      } else {
        // Classic herd grazing across the prairie!
        desiredSpeed = 7.4;
        if (t.aiTimer <= 0) {
          const distHome = Math.hypot(t.homeX - t.x, t.homeZ - t.z);
          t.targetYaw =
            distHome > 54
              ? Math.atan2(t.homeX - t.x, t.homeZ - t.z)
              : t.yaw + (Math.random() - 0.5) * 1.25;
          t.aiTimer = 2.4 + Math.random() * 3.2;
        }
      }

      // Smooth steering toward targetYaw
      let diff = t.targetYaw - t.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = t.genome.stats.handling * 0.72 * dt;
      const stepYaw = Math.max(-maxTurn, Math.min(maxTurn, diff));
      t.yaw += stepYaw;
      t.turnRate = stepYaw / dt;
      t.speed += (desiredSpeed - t.speed) * Math.min(1, dt * 3.2);

      const nx = this.clampWorld(t.x + Math.sin(t.yaw) * t.speed * dt);
      const nz = this.clampWorld(t.z + Math.cos(t.yaw) * t.speed * dt);
      const nextSlope = getTerrainSlopeDeg(nx, nz);

      if (t.genome.stats.cliffGrip >= 60 || nextSlope < 28 || getTerrainHeight(nx, nz) <= t.y) {
        t.x = nx;
        t.z = nz;
      } else {
        t.targetYaw = t.yaw + Math.PI * 0.65;
        t.aiTimer = 1.5;
      }

      t.y = getTerrainHeight(t.x, t.z);
      this.alignEntityToTerrain(t.visual.root, t.x, t.z, t.yaw, t.genome.stats.cliffGrip >= 60 ? 0.92 : 0.6);
      t.visual.updateAnimation(dt, t.speed, t.turnRate);
      this.emitTrainSteam(t, dt);
    }
  }

  private emitTrainSteam(t: WildTrainEntity, dt: number): void {
    t.steamTimer += dt * (t.isGiant ? 7.5 : t.aiState === 'roped' ? 8.5 : 5.2);
    if (t.steamTimer >= 1) {
      t.steamTimer -= 1;
      const tip = t.visual.getWorldSmokestackTip(this.tmpVecA);
      this.particles.emit(
        'steam',
        tip.x,
        tip.y,
        tip.z,
        -Math.sin(t.yaw) * t.speed * 0.22 + (Math.random() - 0.5) * 0.8,
        (t.isGiant ? 4.8 : 2.6) + Math.random() * 0.9,
        -Math.cos(t.yaw) * t.speed * 0.22 + (Math.random() - 0.5) * 0.8,
        t.genome.scale * (t.aiState === 'roped' ? 1.35 : 1.08)
      );
    }
    if (isInWater(t.x, t.z) && t.speed > 3 && Math.random() < 0.25) {
      this.particles.emit(
        'splash',
        t.x + (Math.random() - 0.5) * 2.5 * t.genome.scale,
        WATER_LEVEL + 0.15,
        t.z + (Math.random() - 0.5) * 2.5 * t.genome.scale,
        (Math.random() - 0.5) * 2.5,
        2.2 + Math.random() * 1.5,
        (Math.random() - 0.5) * 2.5,
        t.genome.scale * 0.85
      );
    }
  }

  private updateAiPosse(dt: number): void {
    if (this.aiPosse.length === 0) return;
    for (const p of this.aiPosse) {
      const giant = this.wildTrains.find((w) => w.id === p.targetGiantId);
      if (!giant) {
        this.clearAiPosse();
        return;
      }
      const ringRadius = 21;
      const goalX = giant.x + Math.cos(p.ringAngle) * ringRadius;
      const goalZ = giant.z + Math.sin(p.ringAngle) * ringRadius;
      const dx = goalX - p.x;
      const dz = goalZ - p.z;
      const dist = Math.hypot(dx, dz);
      const speed = Math.min(18, dist * 3.5);
      if (dist > 0.3) {
        p.x += (dx / dist) * speed * dt;
        p.z += (dz / dist) * speed * dt;
      }
      p.y = Math.max(WATER_LEVEL - 0.3, getTerrainHeight(p.x, p.z));
      p.yaw = Math.atan2(giant.x - p.x, giant.z - p.z);
      p.visual.root.position.set(p.x, p.y, p.z);
      p.visual.root.rotation.y = p.yaw;

      // Every single posse wrangler visually stretches a taut lasso rope to the Giant! (00:12-00:14)
      const ropeStart = this.tmpVecA.set(p.x, p.y + 1.45, p.z);
      const ropeEnd = giant.visual.getWorldLassoAnchor(this.tmpVecB);
      p.visual.update(dt, speed, false, ropeStart, ropeEnd, 0.86);
    }
  }

  private updateRemotePlayers(dt: number): void {
    this.remotePlayers.forEach((rp) => {
      rp.cowboy.root.position.lerp(rp.targetPos, Math.min(1, dt * 10));
      rp.cowboy.root.rotation.y = rp.targetYaw;
      if (rp.mounted && rp.mountVisual) {
        this.alignEntityToTerrain(
          rp.mountVisual.root,
          rp.cowboy.root.position.x,
          rp.cowboy.root.position.z,
          rp.targetYaw,
          0.6
        );
        rp.mountVisual.updateAnimation(dt, 10, 0);
        const seat = rp.mountVisual.getWorldRiderSeat(this.tmpVecA);
        rp.cowboy.root.position.copy(seat);
        rp.cowboy.update(dt, 0, false, null, null, 0);
      } else {
        let ropeStart: THREE.Vector3 | null = null;
        let ropeEnd: THREE.Vector3 | null = null;
        if (rp.lassoActive && rp.lassoTargetId) {
          const target = this.wildTrains.find((w) => w.id === rp.lassoTargetId);
          if (target) {
            ropeStart = this.tmpVecA.copy(rp.cowboy.root.position).add(new THREE.Vector3(0, 1.45, 0));
            ropeEnd = target.visual.getWorldLassoAnchor(this.tmpVecB);
          }
        }
        rp.cowboy.update(dt, 6, false, ropeStart, ropeEnd, 0.78);
      }
    });
  }

  private updateCountyFairRace(dt: number): void {
    if (this.raceState.countdown > 0) {
      this.raceState.countdown = Math.max(0, this.raceState.countdown - dt);
      if (this.raceState.countdown === 0) {
        this.audio.playWhistle(1.15, 0.7);
        this.showBanner('FULL STEAM AHEAD!', 'RACE 3 LAPS CLOCKWISE AROUND THE OVAL!', 2.2);
      }
      return;
    }

    if (!this.raceState.finished) {
      this.raceState.elapsed += dt;
    }

    // Track player's clockwise progress around the oval!
    const dx = this.mountX - FAIR_OVAL.cx;
    const dz = this.mountZ - FAIR_OVAL.cz;
    const curAngle = Math.atan2(dz / FAIR_OVAL.rz, dx / FAIR_OVAL.rx);
    let deltaAng = curAngle - this.playerRacePrevAngle;
    while (deltaAng > Math.PI) deltaAng -= Math.PI * 2;
    while (deltaAng < -Math.PI) deltaAng += Math.PI * 2;
    this.playerRacePrevAngle = curAngle;

    // Gentle soft bumper keeping player inside the dirt oval rails during the race
    const rOuterX = FAIR_OVAL.rx + FAIR_OVAL.halfWidth - 1.5;
    const rOuterZ = FAIR_OVAL.rz + FAIR_OVAL.halfWidth - 1.5;
    const normOuter = Math.hypot(dx / rOuterX, dz / rOuterZ);
    if (normOuter > 1.0) {
      this.mountX = FAIR_OVAL.cx + (dx / normOuter);
      this.mountZ = FAIR_OVAL.cz + (dz / normOuter);
      this.mountSpeed *= 0.92;
    }
    const rInnerX = FAIR_OVAL.rx - FAIR_OVAL.halfWidth + 1.5;
    const rInnerZ = FAIR_OVAL.rz - FAIR_OVAL.halfWidth + 1.5;
    const normInner = Math.hypot(dx / rInnerX, dz / rInnerZ);
    if (normInner < 1.0 && normInner > 0.01) {
      this.mountX = FAIR_OVAL.cx + (dx / normInner);
      this.mountZ = FAIR_OVAL.cz + (dz / normInner);
      this.mountSpeed *= 0.92;
    }

    // Clockwise around (cos a, sin a) in X-Z means increasing angle!
    this.playerRaceProgress += deltaAng;
    const lapNow = Math.max(1, Math.min(this.raceState.totalLaps, Math.floor(this.playerRaceProgress / (Math.PI * 2)) + 1));
    this.raceState.lap = lapNow;

    // Update Rival Racers on the oval!
    for (const r of this.fairRacers) {
      const rx = FAIR_OVAL.rx + r.laneOffset;
      const rz = FAIR_OVAL.rz + r.laneOffset;
      const avgR = (rx + rz) * 0.5;
      const dAng = (r.speed / avgR) * dt;
      r.angle += dAng;
      r.totalProgress += dAng;
      r.lapsCompleted = Math.floor(r.totalProgress / (Math.PI * 2));
      if (r.lapsCompleted >= this.raceState.totalLaps) {
        r.finished = true;
      }

      const x = FAIR_OVAL.cx + Math.cos(r.angle) * rx;
      const z = FAIR_OVAL.cz + Math.sin(r.angle) * rz;
      const tx = -Math.sin(r.angle) * rx;
      const tz = Math.cos(r.angle) * rz;
      const yaw = Math.atan2(tx, tz);
      this.alignEntityToTerrain(r.visual.root, x, z, yaw, 0.5);
      r.visual.updateAnimation(dt, r.speed, 0.25);

      r.steamTimer += dt * 4.5;
      if (r.steamTimer >= 1) {
        r.steamTimer -= 1;
        const tip = r.visual.getWorldSmokestackTip(this.tmpVecA);
        this.particles.emit('steam', tip.x, tip.y, tip.z, 0, 2.5, 0, 0.85);
        this.particles.emit('dust', x, getTerrainHeight(x, z) + 0.2, z, (Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2, 0.9);
      }
    }

    // Compute live race ranking!
    let ahead = 0;
    for (const r of this.fairRacers) {
      if (r.totalProgress > this.playerRaceProgress) ahead++;
    }
    this.raceState.place = ahead + 1;

    // Check finish!
    if (!this.raceState.finished && this.playerRaceProgress >= this.raceState.totalLaps * Math.PI * 2) {
      this.raceState.finished = true;
      this.raceState.finishPlace = this.raceState.place;
      const prizes = [400, 250, 150, 75, 50, 25];
      const prize = prizes[Math.min(prizes.length - 1, this.raceState.place - 1)]!;
      this.raceState.prizeAwarded = prize;
      this.gold += prize;
      if (this.raceState.place === 1) {
        this.trophies += 1;
      }
      this.saveProgress();
      this.audio.stopFanfare();
      this.audio.playSuccessFanfare();
      this.showBanner(
        `FINISHED #${this.raceState.place} AT THE COUNTY FAIR!`,
        `Time: ${this.raceState.elapsed.toFixed(1)}s · Prize: +$${prize}${this.raceState.place === 1 ? ' · 🏆 FAIR TROPHY!' : ''}`,
        6.0
      );
    }
  }

  private updateLassoVisuals(dt: number): void {
    const highlighted =
      (this.lassoTargetId && this.wildTrains.find((w) => w.id === this.lassoTargetId)) ||
      (!this.mounted ? this.findNearestWildTrain(30) : null);

    if (highlighted) {
      this.lassoTargetRing.visible = true;
      const rScale = highlighted.genome.scale * 1.45;
      this.lassoTargetRing.scale.setScalar(rScale);
      this.lassoTargetRing.position.set(highlighted.x, highlighted.y + 0.22, highlighted.z);
      this.lassoTargetRing.rotation.z += dt * 1.4;
      const mat = this.lassoTargetRing.material as THREE.MeshBasicMaterial;
      mat.color.set(this.lassoTargetId === highlighted.id ? '#ff6a2b' : '#ffd63b');
    } else {
      this.lassoTargetRing.visible = false;
    }
  }

  private updateCamera(dt: number): void {
    const effectiveMode: CameraMode =
      this.cameraMode === 'auto' ? (this.mounted ? 'follow' : 'topdown') : this.cameraMode;

    const ropedGiant =
      !this.mounted && this.lassoTargetId
        ? this.wildTrains.find((w) => w.id === this.lassoTargetId && w.isGiant) ?? null
        : null;

    const focusX = ropedGiant ? (this.playerX + ropedGiant.x * 2) / 3 : this.mounted ? this.mountX : this.playerX;
    const focusY = ropedGiant ? ropedGiant.y + 2 : this.mounted ? this.mountY : this.playerY;
    const focusZ = ropedGiant ? (this.playerZ + ropedGiant.z * 2) / 3 : this.mounted ? this.mountZ : this.playerZ;
    const mountScale = this.mounted ? this.stable[this.activeMountIndex]!.scale : 1.0;

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3(focusX, focusY + 1.8 * mountScale, focusZ);

    if (effectiveMode === 'topdown') {
      // Iconic overhead wrangler view from reel frames 00:00 and 00:12!
      const giantZoom = ropedGiant ? 1.75 : 1.0;
      const z = this.cameraZoom * giantZoom;
      desiredPos.set(focusX + 8 * z, focusY + 36 * z, focusZ + 28 * z);
    } else if (effectiveMode === 'cinematic') {
      // Low dramatic side-tracking camera matching river crossing & county fair shots (00:03, 00:15)!
      const sideX = Math.cos(this.mountYaw) * (18 * mountScale * this.cameraZoom);
      const sideZ = -Math.sin(this.mountYaw) * (18 * mountScale * this.cameraZoom);
      desiredPos.set(focusX + sideX, focusY + 5.2 * mountScale, focusZ + sideZ);
    } else {
      // Smooth 3rd-person follow cam behind your locomotive!
      const backDist = (13 + mountScale * 10) * this.cameraZoom;
      const height = (7.2 + mountScale * 5.2) * this.cameraZoom;
      desiredPos.set(
        focusX - Math.sin(this.mountYaw) * backDist,
        focusY + height,
        focusZ - Math.cos(this.mountYaw) * backDist
      );
      desiredLook.set(
        focusX + Math.sin(this.mountYaw) * 6,
        focusY + 2.2 * mountScale,
        focusZ + Math.cos(this.mountYaw) * 6
      );
    }

    // Keep camera safely above local terrain!
    const camGround = getTerrainHeight(desiredPos.x, desiredPos.z);
    if (desiredPos.y < camGround + 2.4) {
      desiredPos.y = camGround + 2.4;
    }

    this.camPos.lerp(desiredPos, Math.min(1, dt * 6.5));
    this.camLook.lerp(desiredLook, Math.min(1, dt * 9.0));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private alignEntityToTerrain(
    obj: THREE.Object3D,
    x: number,
    z: number,
    yaw: number,
    tiltBlend: number
  ): void {
    const y = getTerrainHeight(x, z);
    obj.position.set(x, y, z);

    const n = getTerrainNormal(x, z, this.tmpNormal);
    n.lerp(this.tmpUp, 1 - tiltBlend).normalize();

    const tiltQuat = this.tmpQuat.setFromUnitVectors(this.tmpUp, n);
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(this.tmpUp, yaw);
    obj.quaternion.copy(tiltQuat).multiply(yawQuat);
  }

  private findNearestWildTrain(maxDist: number): WildTrainEntity | null {
    let best: WildTrainEntity | null = null;
    let bestD = maxDist;
    for (const t of this.wildTrains) {
      const d = Math.hypot(t.x - this.playerX, t.z - this.playerZ) - t.genome.scale * 2.2;
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private findNearestSlowPrey(x: number, z: number): WildTrainEntity | null {
    let best: WildTrainEntity | null = null;
    let bestD = 75;
    for (const t of this.wildTrains) {
      if (t.genome.breed !== 'classic') continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private clampWorld(v: number): number {
    return Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, v));
  }

  showBanner(title: string, subtitle: string, seconds = 3.5): void {
    this.bannerText = title;
    this.bannerSubtext = subtitle;
    this.bannerTimer = seconds;
  }

  showToast(text: string, seconds = 3.2): void {
    this.toastText = text;
    this.toastTimer = seconds;
  }

  getHudSnapshot(): HudSnapshot {
    const activeMount = this.stable[this.activeMountIndex] ?? createStarterBluey();
    const px = this.mounted ? this.mountX : this.playerX;
    const pz = this.mounted ? this.mountZ : this.playerZ;
    const slope = getTerrainSlopeDeg(px, pz);

    const nearestWild = this.findNearestWildTrain(42);
    const ropedTrain = this.lassoTargetId ? this.wildTrains.find((w) => w.id === this.lassoTargetId) ?? null : null;
    const nearbyGiant =
      (ropedTrain && ropedTrain.isGiant ? ropedTrain : null) ||
      this.wildTrains.find((w) => w.isGiant && Math.hypot(w.x - px, w.z - pz) < 62) ||
      null;

    const counts = { classic: 0, climber: 0, streamliner: 0, giant: 0 };
    for (const w of this.wildTrains) {
      if (w.genome.breed === 'classic') counts.classic++;
      else if (w.genome.breed === 'climber') counts.climber++;
      else if (w.genome.breed === 'streamliner') counts.streamliner++;
      else if (w.genome.breed === 'giant') counts.giant++;
    }

    return {
      mode: this.mounted ? 'mounted' : 'onfoot',
      biome: getBiomeAt(px, pz),
      speedKmh: Math.round(Math.abs(this.mounted ? this.mountSpeed : this.playerSpeed) * 3.6),
      slopeDeg: Math.round(slope),
      inWater: isInWater(px, pz),
      canClimbCurrentSlope: activeMount.stats.cliffGrip >= 60,
      cameraMode: this.cameraMode,
      gold: this.gold,
      trophies: this.trophies,
      stable: this.stable,
      activeMountIndex: this.activeMountIndex,
      activeMount,
      nearMount: Math.hypot(this.playerX - this.mountX, this.playerZ - this.mountZ) < 12,
      nearCorral: this.isNearCorral(),
      nearFair: this.isNearFairgrounds(),
      nearWildTrain: nearestWild
        ? {
            id: nearestWild.id,
            name: nearestWild.genome.name,
            species: nearestWild.genome.speciesTitle,
            isGiant: nearestWild.isGiant,
            dist: Math.round(Math.hypot(nearestWild.x - px, nearestWild.z - pz)),
          }
        : null,
      lasso: {
        active: ropedTrain !== null,
        windingUp: this.lassoWinding,
        targetId: ropedTrain?.id ?? null,
        targetName: ropedTrain?.genome.name ?? null,
        targetSpecies: ropedTrain?.genome.speciesTitle ?? null,
        targetIsGiant: ropedTrain?.isGiant ?? false,
        tameProgress: Math.round(ropedTrain?.tameProgress ?? 0),
        tension: this.lassoTension,
        activeWranglers: ropedTrain ? this.countWranglersOn(ropedTrain) : 0,
        requiredWranglers: ropedTrain?.requiredWranglers ?? 1,
        canRallyPosse: nearbyGiant !== null,
      },
      race: { ...this.raceState },
      netStatus: this.netStatus,
      roomId: this.roomId,
      playerCount: this.playerCount,
      aiPosseCount: this.aiPosse.length,
      bannerText: this.bannerText,
      bannerSubtext: this.bannerSubtext,
      toastText: this.toastText,
      muted: this.audio.isMuted(),
      musicEnabled: this.audio.isMusicEnabled(),
      coords: { x: Math.round(px), z: Math.round(pz) },
      wildCounts: counts,
    };
  }

  private pushHudSnapshot(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }

  private exposeDebugApi(): void {
    (window as unknown as Record<string, unknown>).__IRON_HORSES__ = {
      getSnapshot: () => this.getHudSnapshot(),
      warpToLandmark: (k: 'prairie' | 'river' | 'cliffs' | 'giants' | 'fair' | 'ranch') => this.warpToLandmark(k),
      rallyPosse: () => this.rallyPosseOnNearbyGiant(),
      startRace: () => this.startCountyFairRace(),
      crossBreed: (a: number, b: number, name?: string) => this.crossBreed(a, b, name),
      toggleMount: () => this.toggleMount(),
      selectMount: (i: number) => this.selectMount(i),
      cycleCamera: () => this.cycleCameraMode(),
      getWildTrains: () =>
        this.wildTrains.map((w) => ({
          id: w.id,
          name: w.genome.name,
          breed: w.genome.breed,
          x: Math.round(w.x),
          z: Math.round(w.z),
          tameProgress: Math.round(w.tameProgress),
        })),
      moveNearWild: (breed: BreedId) => {
        const t = this.wildTrains.find((w) => w.genome.breed === breed);
        if (!t) return false;
        this.mounted = false;
        this.playerX = t.x + 9;
        this.playerZ = t.z + 9;
        this.playerY = getTerrainHeight(this.playerX, this.playerZ);
        return true;
      },
    };
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('mousedown', this.onPointerDown);
    window.removeEventListener('mouseup', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.audio.stopFanfare();
    this.net.dispose();
    this.renderer.dispose();
  }
}
