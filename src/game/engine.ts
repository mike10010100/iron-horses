import * as THREE from 'three';
import { breedLocomotives, createStarterBluey, createWildGenome } from '../../shared/genetics';
import type { BreedId, LocomotiveGenome, RemotePlayerState, SyncedGiantState } from '../../shared/types';
import {
  BOILER_TIERS,
  getBoilerBurnMultiplier,
  getBoostDuration,
  getLassoRange,
  getLassoReelMultiplier,
  getLassoSurgeResistance,
  LASSO_TIERS,
} from '../../shared/upgrades';
import { SteamAudioEngine } from './audio';
import { resolveDynamicPair } from './collision';
import { type CowboyVisual, createCowboyVisual } from './cowboyMesh';
import { buildFrontierEnvironment, type EnvironmentHandles } from './environment';
import { createWindGrassField, type WindGrassHandles } from './grassField';
import { createLocomotiveVisual, type LocomotiveVisual } from './locomotiveMesh';
import { getStudioModelClone } from './modelRegistry';
import { FrontierNetClient } from './netClient';
import { ParticleSystem } from './particles';
import { createPostPipeline, type PostPipeline } from './postprocessing';
import { detectInitialQuality, QUALITY_PRESETS, type QualityPreset, type QualityTier } from './quality';
import {
  createTerrainHeightTexture,
  createTerrainMesh,
  ECHO_MESA_PATROL_LOOP,
  FAIR_OVAL,
  getBiomeAt,
  getTerrainHeight,
  getTerrainSlopeDeg,
  isInWater,
  LANDMARKS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
} from './terrain';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import { WheelTrackTrail } from './tracks';
import { type AnimatedWorldHandles, populateWorldProps } from './worldProps';

export type CameraMode = 'auto' | 'topdown' | 'follow' | 'cinematic';
export type RodeoPhase = 'cooling' | 'surging';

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
  aiState: 'graze' | 'flee' | 'climb' | 'hunt' | 'charge' | 'stunned' | 'roped' | 'giant_patrol';
  homeX: number;
  homeZ: number;
  targetYaw: number;
  aiTimer: number;
  preyId: string | null;
  tameProgress: number;
  wildSpirit: number;
  isGiant: boolean;
  requiredWranglers: number;
  syncedByServer: boolean;
  steamTimer: number;
  rodeoPhase: RodeoPhase;
  rodeoPhaseTimer: number;
  stunTimer: number;
  chargeTimer: number;
  lureTimer: number;
  climbRouteIdx: number;
  climbRouteDir: 1 | -1;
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
  windCharge: number; // 0..1 timing needle for skill-shot catch!
  inSweetSpot: boolean;
  canLassoMounted: boolean;
  targetId: string | null;
  targetName: string | null;
  targetSpecies: string | null;
  targetIsGiant: boolean;
  targetStunned: boolean;
  targetHint: string | null;
  tameProgress: number;
  tension: number; // 0..1
  phase: RodeoPhase;
  activeWranglers: number;
  requiredWranglers: number;
  canRallyPosse: boolean;
}

export interface CompassPip {
  id: string;
  label: string;
  kind: 'ranch' | 'river' | 'gorge' | 'mesa' | 'fair' | 'hunt';
  bearingDeg: number; // -180..+180 relative to player/camera forward
  dist: number;
}

export interface HudSnapshot {
  mode: 'onfoot' | 'mounted';
  biome: string;
  speedKmh: number;
  slopeDeg: number;
  inWater: boolean;
  refillingWater: boolean;
  boilerCoal: number;
  boilerWater: number;
  boilerPressure: number; // 0..100 live steam pressure gauge!
  inSweetSpot: boolean;
  drifting: boolean;
  driftCharge: number; // 0..1
  airborne: boolean;
  lowFuel: boolean;
  lassoTier: number;
  boilerTier: number;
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
  nearWildTrain: {
    id: string;
    name: string;
    species: string;
    breed: BreedId;
    isGiant: boolean;
    stunned: boolean;
    dist: number;
  } | null;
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
  qualityTier: QualityTier;
  coords: { x: number; z: number };
  headingDeg: number;
  compassPips: CompassPip[];
  wildCounts: { classic: number; climber: number; streamliner: number; giant: number };
  coalVeinsAvailable: number;
}

const STORAGE_KEY = 'iron-horses-save-v1';

interface SavedProgress {
  gold: number;
  trophies: number;
  stable: LocomotiveGenome[];
  activeMountIndex: number;
  lassoTier?: number;
  boilerTier?: number;
  boilerCoal?: number;
  boilerWater?: number;
}

const POSSE_NAMES = [
  'TEX',
  'DUKE',
  'CALAMITY',
  'WYATT',
  'SADIE',
  'BOONE',
  'LAREDO',
  'CISCO',
  'COLT',
  'MAVERICK',
  'PECOS',
];

const POSSE_HATS = ['#5e3820', '#2b2b30', '#8c4b27', '#a8834d', '#6e2820', '#4a3d31'];
const POSSE_SHIRTS = ['#a63a2c', '#2c5b8c', '#c28832', '#3c6e47', '#7a3d6e', '#9c5c32'];

export class IronHorsesEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private sunOffset = new THREE.Vector3(115, 130, 82);
  private quality: QualityPreset;
  private textures: ProceduralTexturePack;
  private heightMapTex: THREE.DataTexture;
  private env: EnvironmentHandles;
  private grassField: WindGrassHandles;
  private wheelTracks: WheelTrackTrail;
  private post: PostPipeline;
  private worldProps: AnimatedWorldHandles;
  private particles: ParticleSystem;
  public audio: SteamAudioEngine;
  private net: FrontierNetClient;

  // Player cowboy & knockback tumble state
  private playerCowboy: CowboyVisual;
  private playerX = LANDMARKS.spawn.x;
  private playerY = 0;
  private playerZ = LANDMARKS.spawn.z;
  private playerYaw = Math.PI;
  private playerSpeed = 0;
  private knockbackVx = 0;
  private knockbackVz = 0;
  private knockbackTimer = 0;
  // Start already mounted on BLUEY facing North down the sunlit Redrock Valley trail!
  private mounted = true;

  // Stable, Boiler Pressure, Powerslide Drift, Jump Physics & Upgrades
  private stable: LocomotiveGenome[] = [];
  private activeMountIndex = 0;
  private mountVisual!: LocomotiveVisual;
  private mountX = LANDMARKS.spawn.x;
  private mountY = 0;
  private mountZ = LANDMARKS.spawn.z;
  private mountYaw = Math.PI;
  private mountSpeed = 0;
  private mountTurnRate = 0;
  private mountBoostTimer = 0;
  private mountSteamTimer = 0;
  private mountHopTimer = 0;
  private bumpSoundCooldown = 0;

  private boilerPressure = 42; // 0..100 live steam pressure (70..95 = golden sweet spot!)
  private overpressureTimer = 0;
  private driftAngle = 0;
  private driftCharge = 0;
  private drifting = false;
  private mountVy = 0;
  private mountAirborne = false;
  private prevGroundY = 0;
  private prevGroundRiseRate = 0;
  private jumpCooldown = 0;
  private mountPitchTilt = 0;
  private mountRollTilt = 0;
  private camShake = 0;
  private currentFov = 50;

  private gold = 150;
  private trophies = 0;
  private boilerCoal = 100;
  private boilerWater = 100;
  private lassoTier = 1;
  private boilerTier = 1;
  private ranchRefillNotified = false;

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

  // Lasso Skill-Shot Rodeo State
  private lassoWinding = false;
  private lassoWindCharge = 0;
  private lassoWindDir = 1;
  private lassoTargetId: string | null = null;
  private lassoTension = 0.28;
  private lassoRopeLength = 15;
  private lassoTargetRing: THREE.Mesh;
  private lassoAimRing: THREE.Mesh;

  // Camera
  private cameraMode: CameraMode = 'auto';
  private preRaceCameraMode: CameraMode = 'auto';
  private cameraZoom = 1.0;
  private camPos = new THREE.Vector3(0, 14, 96);
  private camLook = new THREE.Vector3(0, 4, 62);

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
  private bannerText: string | null = 'REDROCK VALLEY';
  private bannerSubtext: string | null =
    'RIDE THE TRAIL [WASD] · POWERSLIDE [SHIFT] · ROPE WILD TRAINS [SPACE]';
  private bannerTimer = 4.6;
  private toastText: string | null = null;
  private toastTimer = 0;

  // Loop
  private rafId = 0;
  private yieldTimer: number | null = null;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private hudAccum = 0;
  private onHudUpdate: (snap: HudSnapshot) => void;

  // Temp vectors & quaternions (reused every frame for zero GC allocations!)
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpDesiredPos = new THREE.Vector3();
  private tmpDesiredLook = new THREE.Vector3();
  private tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private tmpQuat = new THREE.Quaternion();

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.quality = QUALITY_PRESETS[detectInitialQuality(this.renderer)];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type =
      this.quality.tier === 'balanced' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    // Warm Firewatch golden-apricot sunset atmospheric haze framing Redrock Valley mesas!
    this.scene.fog = new THREE.FogExp2('#e8c39b', 0.00105);

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 2200);
    // Enable Layer 0 (solid inked world) + Layer 1 (volumetric headlamp cones & soft contact shadows!)
    this.camera.layers.enableAll();

    this.textures = createProceduralTextures();
    this.env = buildFrontierEnvironment(this.scene, this.renderer, this.textures, this.quality);
    this.textures.envMap = this.env.envMap;
    this.sunOffset.copy(this.env.sunDirection).multiplyScalar(175);

    // Graphic-Novel Sable × Moebius lighting: luminous cool cobalt sky shadow fill + warm golden sun key!
    const hemi = new THREE.HemisphereLight('#7db6f0', '#966248', 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#ffe4b5', 2.45);
    sun.position.copy(this.sunOffset);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    sun.shadow.camera.near = 15;
    sun.shadow.camera.far = 360;
    // Tight 148m × 148m shadow frustum centered on player -> 3.4x crisper illustrated shadows!
    const d = 74;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    const terrain = createTerrainMesh(this.quality.terrainSegments, this.textures);
    this.scene.add(terrain);
    this.heightMapTex = createTerrainHeightTexture(512);
    this.grassField = createWindGrassField(
      this.scene,
      this.env.sunDirection,
      this.quality,
      this.heightMapTex,
      this.textures,
    );
    this.wheelTracks = new WheelTrackTrail(this.scene);
    this.env.setMirrorHiddenObjects([this.grassField.mesh, this.wheelTracks.mesh]);
    this.worldProps = populateWorldProps(this.scene, this.textures);
    this.particles = new ParticleSystem(this.scene);
    this.post = createPostPipeline(this.renderer, this.scene, this.camera, this.quality);
    this.audio = new SteamAudioEngine();

    this.corralShowcase = new THREE.Group();
    this.scene.add(this.corralShowcase);

    this.lassoTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(2.5, 3.05, 32),
      new THREE.MeshBasicMaterial({
        color: '#f2c155',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      }),
    );
    this.lassoTargetRing.rotation.x = -Math.PI / 2;
    this.lassoTargetRing.visible = false;
    this.scene.add(this.lassoTargetRing);

    // Shrinking golden skill-shot aiming ring around target while holding Space/Click to throw lasso!
    this.lassoAimRing = new THREE.Mesh(
      new THREE.RingGeometry(2.7, 3.15, 36),
      new THREE.MeshBasicMaterial({
        color: '#fff4c2',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      }),
    );
    this.lassoAimRing.rotation.x = -Math.PI / 2;
    this.lassoAimRing.visible = false;
    this.scene.add(this.lassoAimRing);

    // Exclude grass cards, sky, clouds, water, particles & HUD aim rings from solid Normal+Depth ink outlines!
    this.post.setOutlineExcluded([
      ...this.env.outlineExcludedObjects,
      this.grassField.mesh,
      this.wheelTracks.mesh,
      ...this.particles.getOutlineExcludedObjects(),
      this.lassoTargetRing,
      this.lassoAimRing,
    ]);

    this.loadProgress();

    // No cheesy floating "YOU" nameplate over your own head!
    this.playerCowboy = createCowboyVisual(this.scene, {
      label: '',
      hatColor: '#693c21',
      shirtColor: '#a63326',
      textures: this.textures,
    });
    this.playerY = getTerrainHeight(this.playerX, this.playerZ);
    this.prevGroundY = this.playerY;
    this.playerCowboy.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.scene.add(this.playerCowboy.root);

    this.rebuildMountVisual();
    this.spawnInitialEcology();

    const params = new URLSearchParams(window.location.search);
    this.roomId =
      (params.get('room') || 'FRONTIER1').toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'FRONTIER1';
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
    this.rafId = requestAnimationFrame(this.loop);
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
          this.lassoTier =
            typeof parsed.lassoTier === 'number' ? Math.max(1, Math.min(3, parsed.lassoTier)) : 1;
          this.boilerTier =
            typeof parsed.boilerTier === 'number' ? Math.max(1, Math.min(3, parsed.boilerTier)) : 1;
          this.boilerCoal =
            typeof parsed.boilerCoal === 'number' ? Math.max(15, Math.min(100, parsed.boilerCoal)) : 100;
          this.boilerWater =
            typeof parsed.boilerWater === 'number' ? Math.max(15, Math.min(100, parsed.boilerWater)) : 100;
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
    this.lassoTier = 1;
    this.boilerTier = 1;
    this.boilerCoal = 100;
    this.boilerWater = 100;
  }

  private saveProgress(): void {
    try {
      const data: SavedProgress = {
        gold: this.gold,
        trophies: this.trophies,
        stable: this.stable,
        activeMountIndex: this.activeMountIndex,
        lassoTier: this.lassoTier,
        boilerTier: this.boilerTier,
        boilerCoal: Math.round(this.boilerCoal),
        boilerWater: Math.round(this.boilerWater),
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
    this.mountVisual = createLocomotiveVisual(genome, this.textures);
    this.mountY = getTerrainHeight(this.mountX, this.mountZ);
    this.mountVisual.root.position.set(this.mountX, this.mountY, this.mountZ);
    this.mountVisual.root.rotation.y = this.mountYaw;
    this.scene.add(this.mountVisual.root);
  }

  private spawnInitialEcology(): void {
    // 1. Wild Prairie 4-4-0 Mustangs grazing across Redrock Meadow & River Bend (visible right ahead from spawn!)
    const prairieSpots: [number, number][] = [
      [-10, 26],
      [14, 14],
      [-28, -4],
      [6, -34],
      [-56, -24],
      [44, -22],
    ];
    prairieSpots.forEach(([x, z], idx) => {
      this.spawnWildTrain('classic', x, z, `wild-classic-${idx}`);
    });

    // 2. Echo Mesa Cog Climbers patrolling the carved mountain switchback & flat summit plateau! (Lure down with Bell [H]!)
    const climberRouteStarts: [number, 1 | -1][] = [
      [1, 1],
      [3, 1],
      [6, -1],
      [9, 1],
    ];
    climberRouteStarts.forEach(([wpIdx, dir], idx) => {
      const wp = ECHO_MESA_PATROL_LOOP[wpIdx]!;
      const nextIdx = Math.max(0, Math.min(ECHO_MESA_PATROL_LOOP.length - 1, wpIdx + dir));
      const nextWp = ECHO_MESA_PATROL_LOOP[nextIdx]!;
      const climber = this.spawnWildTrain('climber', wp[0], wp[1], `wild-climber-${idx}`);
      climber.climbRouteIdx = nextIdx;
      climber.climbRouteDir = dir;
      climber.yaw = Math.atan2(nextWp[0] - wp[0], nextWp[1] - wp[1]);
      climber.targetYaw = climber.yaw;
      this.alignEntityToTerrain(
        climber.visual.root,
        climber.x,
        climber.z,
        climber.yaw,
        0.9,
        0,
        climber.genome.scale,
        climber.visual.tenderGroup,
      );
    });

    // 3. Apex Streamliner Predators patrolling Painted Gorge! (Bait their charge into canyon walls/rocks to STUN!)
    const copperStreak = createWildGenome('streamliner');
    copperStreak.name = 'COPPER STREAK';
    copperStreak.primaryColor = '#b84c28';
    copperStreak.secondaryColor = '#e8c468';
    this.spawnWildTrain('streamliner', 136, -26, 'wild-streamliner-0', copperStreak);
    this.spawnWildTrain('streamliner', 156, -58, 'wild-streamliner-1');
    this.spawnWildTrain('streamliner', 118, -86, 'wild-streamliner-2');
    this.spawnWildTrain('classic', 102, -46, 'wild-prey-0');

    // 4. Colossal Giant Leviathan wading in the Sunlit River Basin Lagoon!
    const g1 = createWildGenome('giant');
    g1.name = 'IRON LEVIATHAN';
    this.spawnWildTrain('giant', LANDMARKS.giantBasin.x, LANDMARKS.giantBasin.z, 'giant-basin-1', g1);
  }

  private spawnWildTrain(
    breed: Exclude<BreedId, 'hybrid'>,
    x: number,
    z: number,
    fixedId?: string,
    overrideGenome?: LocomotiveGenome,
  ): WildTrainEntity {
    const genome = overrideGenome ?? createWildGenome(breed);
    const visual = createLocomotiveVisual(genome, this.textures);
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
      rodeoPhase: 'cooling',
      rodeoPhaseTimer: 3.2,
      stunTimer: 0,
      chargeTimer: 0,
      lureTimer: 0,
      climbRouteIdx: 2,
      climbRouteDir: 1,
    };
    this.alignEntityToTerrain(
      visual.root,
      x,
      z,
      yaw,
      breed === 'climber' ? 0.9 : 0.6,
      0,
      genome.scale,
      visual.tenderGroup,
    );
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
    this.post.setSize(window.innerWidth, window.innerHeight);
  };

  private onWheel = (e: WheelEvent): void => {
    this.cameraZoom = Math.max(0.55, Math.min(2.1, this.cameraZoom + e.deltaY * 0.0008));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.uiBlocked) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.audio.unlock();
    const code = e.code;
    this.keys.add(code);

    if (code === 'Space') {
      e.preventDefault();
      if (this.mounted) {
        if (this.lassoTargetId) {
          this.handleLassoPress();
        } else if (this.findNearestWildTrain(this.getEffectiveLassoRange())) {
          this.handleLassoPress();
        } else {
          this.triggerSteamBoost();
        }
      } else {
        this.handleLassoPress();
      }
    } else if (code === 'KeyE') {
      this.toggleMount();
    } else if (code === 'KeyH') {
      this.audio.playBell();
      let lured = 0;
      const px = this.mounted ? this.mountX : this.playerX;
      const pz = this.mounted ? this.mountZ : this.playerZ;
      for (const w of this.wildTrains) {
        if (w.genome.breed === 'climber' && Math.hypot(w.x - px, w.z - pz) < 105) {
          w.lureTimer = 11;
          lured++;
        }
      }
      this.showToast(
        lured > 0
          ? `Brass Bell echoed off Echo Mesa — lured ${lured} Cog Climber${lured > 1 ? 's' : ''} down!`
          : 'CLANG! Brass Bell echoed across Redrock Valley.',
      );
    } else if (code === 'KeyP') {
      this.rallyPosseOnNearbyGiant();
    } else if (code === 'KeyC') {
      this.cycleCameraMode();
    } else if (code === 'KeyG') {
      this.cycleQualityTier();
    } else if (code === 'KeyM') {
      this.audio.setMusicEnabled(!this.audio.isMusicEnabled());
      this.showToast(`Frontier Soundtrack: ${this.audio.isMusicEnabled() ? 'ON' : 'OFF'}`);
    } else if (code === 'KeyR') {
      if (this.isNearFairgrounds() && !this.raceState.active) {
        this.startCountyFairRace();
      }
    } else if (code.startsWith('Digit')) {
      const idx = Number.parseInt(code.replace('Digit', ''), 10) - 1;
      if (idx >= 0 && idx < this.stable.length) {
        this.selectMount(idx);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.lassoWinding) {
      this.releaseLassoThrow();
    }
  };

  private onPointerDown = (e: MouseEvent): void => {
    if (e.button !== 0 || this.uiBlocked) return;
    this.audio.unlock();
    this.pointerDown = true;
    if (this.mounted) {
      if (this.lassoTargetId || this.findNearestWildTrain(this.getEffectiveLassoRange())) {
        this.handleLassoPress();
      } else {
        this.triggerSteamBoost();
      }
    } else {
      this.handleLassoPress();
    }
  };

  private onPointerUp = (): void => {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    if (this.lassoWinding) {
      this.releaseLassoThrow();
    }
  };

  private getEffectiveLassoRange(): number {
    const base = getLassoRange(this.lassoTier);
    return this.mounted ? Math.max(36, base + 10) : base;
  }

  setUiBlocked(blocked: boolean): void {
    this.uiBlocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.pointerDown = false;
    }
  }

  // ==================== PUBLIC PLAYER ACTIONS ====================

  buyUpgrade(kind: 'lasso' | 'boiler'): boolean {
    if (kind === 'lasso') {
      const next = LASSO_TIERS.find((t) => t.tier === this.lassoTier + 1);
      if (!next || this.gold < next.cost) return false;
      this.gold -= next.cost;
      this.lassoTier = next.tier;
      this.saveProgress();
      this.audio.playSuccessFanfare();
      this.showToast(`Upgraded Lasso to ${next.name}!`);
      return true;
    }
    const next = BOILER_TIERS.find((t) => t.tier === this.boilerTier + 1);
    if (!next || this.gold < next.cost) return false;
    this.gold -= next.cost;
    this.boilerTier = next.tier;
    this.boilerCoal = 100;
    this.boilerWater = 100;
    this.saveProgress();
    this.audio.playSuccessFanfare();
    this.showToast(`Installed ${next.name}! Boiler topped off!`);
    return true;
  }

  triggerSteamBoost(): void {
    if (!this.mounted) return;
    if (this.boilerCoal < 4 || this.boilerWater < 4) {
      this.showToast('Boiler too dry/empty for Boost! Ford the river for water or harvest a Coal Vein!');
      return;
    }
    const genome = this.stable[this.activeMountIndex]!;
    this.mountBoostTimer = getBoostDuration(this.boilerTier);
    const burn = getBoilerBurnMultiplier(this.boilerTier);
    this.boilerCoal = Math.max(0, this.boilerCoal - 5 * burn);
    this.boilerWater = Math.max(0, this.boilerWater - 4 * burn);
    this.audio.playWhistle(genome.whistlePitch, 0.72);
    const tip = this.mountVisual.getWorldSmokestackTip(this.tmpVecA);
    for (let i = 0; i < 4; i++) {
      this.particles.emit(
        'steam',
        tip.x + (Math.random() - 0.5) * 0.3,
        tip.y + 0.15,
        tip.z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 1.4,
        5.0 + Math.random() * 2.0,
        (Math.random() - 0.5) * 1.4,
        genome.scale * 0.95,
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
      const sideX = Math.cos(this.mountYaw) * (3.2 * this.stable[this.activeMountIndex]!.scale);
      const sideZ = -Math.sin(this.mountYaw) * (3.2 * this.stable[this.activeMountIndex]!.scale);
      const dismountRes = this.worldProps.collision.resolveCircleAgainstStatic(
        this.clampWorld(this.mountX + sideX),
        this.clampWorld(this.mountZ + sideZ),
        0.58,
        false,
      );
      this.playerX = this.clampWorld(dismountRes.x);
      this.playerZ = this.clampWorld(dismountRes.z);
      this.playerY = getTerrainHeight(this.playerX, this.playerZ);
      this.playerCowboy.root.visible = true;
      this.playerCowboy.setLabel('YOU', '#ffd63b');
      this.showToast('Dismounted! Press [SPACE] or Click to lasso wild trains.');
      return;
    }

    const dist = Math.hypot(this.playerX - this.mountX, this.playerZ - this.mountZ);
    if (dist > 14 * Math.max(1, this.stable[this.activeMountIndex]!.scale)) {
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
      this.showToast(
        `Mounted ${this.stable[this.activeMountIndex]!.name}! [WASD] Drive · [SPACE] Whistle Boost`,
      );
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

  setQualityTier(tier: QualityTier): void {
    if (this.quality.tier === tier) return;
    this.quality = QUALITY_PRESETS[tier];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.post.setQuality(this.quality);
    this.post.setSize(window.innerWidth, window.innerHeight);
    this.grassField.dispose(this.scene);
    this.grassField = createWindGrassField(
      this.scene,
      this.env.sunDirection,
      this.quality,
      this.heightMapTex,
      this.textures,
    );
    this.env.setMirrorHiddenObjects([this.grassField.mesh, this.wheelTracks.mesh]);
    this.post.setOutlineExcluded([
      ...this.env.outlineExcludedObjects,
      this.grassField.mesh,
      this.wheelTracks.mesh,
      ...this.particles.getOutlineExcludedObjects(),
      this.lassoTargetRing,
      this.lassoAimRing,
    ]);
    this.showToast(
      `Graphics: ${tier.toUpperCase()} · ${this.quality.grassBladeCount.toLocaleString()} grass blades · ${this.quality.enableBloom ? 'HDR Bloom ON' : 'Fast Mode'}`,
    );
  }

  cycleQualityTier(): void {
    const order: QualityTier[] = ['ultra', 'high', 'balanced'];
    const next = order[(order.indexOf(this.quality.tier) + 1) % order.length]!;
    this.setQualityTier(next);
  }

  warpToLandmark(key: 'prairie' | 'river' | 'cliffs' | 'giants' | 'fair' | 'ranch'): void {
    if (this.raceState.active) {
      this.cancelCountyFairRace();
    }
    this.releaseActiveLasso();
    this.clearAiPosse();

    let dest: { x: number; z: number; yaw: number; label: string; sub: string; autoMount?: boolean };
    if (key === 'prairie') {
      dest = {
        x: LANDMARKS.spawn.x,
        z: LANDMARKS.spawn.z,
        yaw: Math.PI,
        label: 'REDROCK MEADOW',
        sub: 'Chase the wild 4-4-0 herd & land a mounted skill-shot lasso!',
        autoMount: true,
      };
    } else if (key === 'river') {
      dest = {
        x: LANDMARKS.riverFord.x + 28,
        z: LANDMARKS.riverFord.z,
        yaw: -Math.PI / 2,
        label: 'SUNLIT RIVER FORD',
        sub: 'Splash across the turquoise ford to refill Boiler Water!',
        autoMount: true,
      };
    } else if (key === 'cliffs') {
      dest = {
        x: LANDMARKS.cliffMesa.x,
        z: LANDMARKS.cliffMesa.z + 68,
        yaw: Math.PI,
        label: 'ECHO MESA SWITCHBACK',
        sub: 'Ring Bell [H] to lure Cog Climbers down, or climb to Summit Coal!',
        autoMount: true,
      };
    } else if (key === 'giants') {
      const liveGiant = this.wildTrains.find((w) => w.isGiant);
      const gx = liveGiant ? liveGiant.x : LANDMARKS.giantBasin.x;
      const gz = liveGiant ? liveGiant.z : LANDMARKS.giantBasin.z;
      dest = {
        x: gx + 26,
        z: gz + 20,
        yaw: -Math.PI * 0.72,
        label: 'GIANT LAGOON BASIN',
        sub: 'Press [P] to rally a 12-Wrangler Posse & rope the Leviathan!',
      };
    } else if (key === 'fair') {
      dest = {
        x: FAIR_OVAL.cx,
        z: FAIR_OVAL.cz - FAIR_OVAL.rz + 2,
        yaw: Math.PI / 2,
        label: 'REDROCK COUNTY FAIR',
        sub: 'Press [R] to enter the 3-Lap County Fair Derby!',
        autoMount: true,
      };
    } else {
      dest = {
        x: LANDMARKS.ranchCorral.x,
        z: LANDMARKS.ranchCorral.z - 25,
        yaw: 0,
        label: 'IRON HORSE RANCH',
        sub: 'Free Coal & Water refill · Breed Hybrids & Gear Shop [B]',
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
      this.mountVy = 0;
      this.mountAirborne = false;
      this.prevGroundY = this.mountY;
      this.prevGroundRiseRate = 0;
      this.jumpCooldown = 0.5;
      this.playerX = dest.x;
      this.playerZ = dest.z;
      this.alignEntityToTerrain(
        this.mountVisual.root,
        this.mountX,
        this.mountZ,
        this.mountYaw,
        0.8,
        0,
        this.stable[this.activeMountIndex]?.scale ?? 1,
        this.mountVisual.tenderGroup,
      );
    } else {
      this.playerX = dest.x;
      this.playerZ = dest.z;
      this.playerYaw = dest.yaw;
      this.playerY = getTerrainHeight(this.playerX, this.playerZ);
      this.mountX = dest.x - 7;
      this.mountZ = dest.z + 7;
      this.mountY = getTerrainHeight(this.mountX, this.mountZ);
      this.mountVy = 0;
      this.mountAirborne = false;
      this.prevGroundY = this.mountY;
      this.prevGroundRiseRate = 0;
      this.mountVisual.root.position.set(this.mountX, this.mountY, this.mountZ);
    }

    // Snap camera immediately near the warped landmark so fast-travel feels instant & never clips terrain/roofs!
    const snapY = this.mounted ? this.mountY : this.playerY;
    this.camLook.set(dest.x, snapY + 2.2, dest.z);
    this.camPos.set(
      dest.x - Math.sin(dest.yaw) * 24,
      snapY + (this.mounted ? 11 : 28),
      dest.z - Math.cos(dest.yaw) * 24,
    );

    this.showBanner(dest.label, dest.sub, 3.6);
  }

  // ==================== LASSO TUG-OF-WAR & 12-WRANGLER GIANT RODEO ====================

  private handleLassoPress(): void {
    if (this.lassoTargetId) {
      const target = this.wildTrains.find((t) => t.id === this.lassoTargetId);
      if (target) {
        const wranglers = this.countWranglersOn(target);
        const eff = target.isGiant ? wranglers / target.requiredWranglers : 1.0;
        const reelMult = getLassoReelMultiplier(this.lassoTier);
        const surgeRes = getLassoSurgeResistance(this.lassoTier);

        if (target.rodeoPhase === 'surging') {
          // Pulling during a Steam Surge spikes rope tension sharply — respect the surge or snap!
          this.lassoTension = Math.min(1.0, this.lassoTension + 0.24 * surgeRes);
          const cinch = (target.isGiant ? 0.9 * eff : 2.1) * reelMult;
          target.tameProgress = Math.min(100, target.tameProgress + cinch);
          this.audio.playLassoThrow();
          if (this.lassoTension >= 0.99) {
            this.showToast('SNAP! Pulled too hard during a Steam Surge! Upgrade your Lasso or give slack!');
            this.releaseActiveLasso();
            return;
          }
        } else {
          // BOILER COOLING window — reel in huge progress safely!
          const cinch = (target.isGiant ? 2.8 * eff : 8.5) * reelMult;
          target.tameProgress = Math.min(100, target.tameProgress + cinch);
          this.lassoTension = Math.min(0.82, this.lassoTension + 0.04 * surgeRes);
          this.audio.playLassoThrow();
        }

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
            1,
          );
        }
        if (target.tameProgress >= 100) {
          this.completeTame(target);
        }
      }
      return;
    }
    this.lassoWinding = true;
    this.lassoWindCharge = 0.08;
    this.lassoWindDir = 1;
  }

  private releaseLassoThrow(): void {
    this.lassoWinding = false;
    const range = this.getEffectiveLassoRange();
    const candidate = this.findNearestWildTrain(range);
    this.audio.playLassoThrow();

    if (!candidate) {
      this.showToast(`No wild locomotive within ${range}m lasso range! Close the gap!`);
      return;
    }

    // Skill-shot timing check: releasing inside the shrinking golden bullseye awards a PERFECT CATCH!
    const isPerfect = Math.abs(this.lassoWindCharge - 0.72) <= 0.19;
    const wasStunned = candidate.stunTimer > 0;
    const anchorX = this.mounted ? this.mountX : this.playerX;
    const anchorZ = this.mounted ? this.mountZ : this.playerZ;

    this.lassoTargetId = candidate.id;
    candidate.aiState = 'roped';
    candidate.rodeoPhase = 'cooling';
    candidate.rodeoPhaseTimer = wasStunned ? 5.2 : candidate.genome.breed === 'streamliner' ? 2.5 : 3.4;
    this.lassoTension = isPerfect ? 0.18 : 0.28;
    this.lassoRopeLength = Math.max(
      12,
      Math.min(range - 3, Math.hypot(candidate.x - anchorX, candidate.z - anchorZ)),
    );

    if (!candidate.isGiant) {
      const catchBonus = (isPerfect ? 26 : 8) * (wasStunned ? 1.6 : 1.0);
      candidate.tameProgress = Math.min(95, candidate.tameProgress + catchBonus);
    }

    this.audio.playWhistle(candidate.genome.whistlePitch, 0.8);
    if (isPerfect) {
      this.audio.playBell();
      this.camShake = Math.max(this.camShake, 0.24);
      const anchor = candidate.visual.getWorldLassoAnchor(this.tmpVecA);
      for (let i = 0; i < 12; i++) {
        this.particles.emit(
          'spark',
          anchor.x,
          anchor.y,
          anchor.z,
          (Math.random() - 0.5) * 8,
          3 + Math.random() * 4,
          (Math.random() - 0.5) * 8,
          1.35,
        );
      }
    }

    if (candidate.isGiant) {
      this.showBanner(
        `ROPED LEVIATHAN: ${candidate.genome.name}`,
        'PRESS [P] TO RALLY 12 WRANGLERS & BRING IT DOWN',
        4.2,
      );
      this.audio.startGallopFanfare();
      this.net.sendGiantPull(candidate.id, true, this.countAiPosseOn(candidate.id));
    } else if (wasStunned) {
      this.showToast(`STUNNED CATCH on ${candidate.genome.name}! Brake [S] & tap [SPACE] to break it fast!`);
    } else if (isPerfect) {
      this.showToast(
        this.mounted
          ? `PERFECT CATCH (+26%)! Brake [S] & counter-steer to slow ${candidate.genome.name}!`
          : `PERFECT CATCH (+26%)! Reel [SPACE] during Cooling windows!`,
      );
    } else {
      this.showToast(
        this.mounted
          ? `Roped ${candidate.genome.name}! Brake [S] or tap [SPACE] during Cooling — ease off on Surges!`
          : `Roped ${candidate.genome.name}! Tap [SPACE] while COOLING — hold off during SURGES!`,
      );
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
        prev.aiState =
          prev.genome.breed === 'climber' ? 'climb' : prev.genome.breed === 'streamliner' ? 'hunt' : 'graze';
      }
    }
    this.lassoTargetId = null;
    this.lassoWinding = false;
  }

  rallyPosseOnNearbyGiant(): void {
    const giant =
      (this.lassoTargetId && this.wildTrains.find((t) => t.id === this.lassoTargetId && t.isGiant)) ||
      this.wildTrains.find((t) => t.isGiant && Math.hypot(t.x - this.playerX, t.z - this.playerZ) < 110);

    if (!giant) {
      this.showToast('Get near a Giant Leviathan in the Giant Basin to rally a 12-Wrangler Posse!');
      return;
    }

    if (this.mounted) {
      this.toggleMount();
    }

    if (this.lassoTargetId !== giant.id) {
      this.lassoTargetId = giant.id;
      giant.aiState = 'roped';
      giant.rodeoPhase = 'cooling';
      giant.rodeoPhaseTimer = 4.0;
      this.lassoTension = 0.32;
      this.lassoRopeLength = 22;
      this.audio.playWhistle(giant.genome.whistlePitch, 0.95);
    }

    let remoteOnGiant = 0;
    this.remotePlayers.forEach((rp) => {
      if (rp.lassoActive && rp.lassoTargetId === giant.id) remoteOnGiant++;
    });

    const neededAi = Math.max(0, 12 - 1 - remoteOnGiant);
    this.clearAiPosse();

    for (let i = 0; i < neededAi; i++) {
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
    this.showBanner('12-WRANGLER POSSE RALLIED!', 'HOLD STEADY & REEL DURING COOLING WINDOWS!', 4.2);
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

    const tamedGenome: LocomotiveGenome = { ...target.genome };
    this.stable.push(tamedGenome);
    this.activeMountIndex = this.stable.length - 1;
    this.gold += target.isGiant ? 500 : 100;
    this.boilerCoal = 100;
    this.boilerWater = 100;

    this.mountX = target.x;
    this.mountZ = target.z;
    this.mountYaw = target.yaw;
    this.mountSpeed = 0;
    this.mountHopTimer = 0.9;
    this.rebuildMountVisual();
    this.saveProgress();

    for (let i = 0; i < 16; i++) {
      this.particles.emit(
        'heart',
        target.x + (Math.random() - 0.5) * 3,
        target.y + 3.5,
        target.z + (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 4,
        2.5 + Math.random() * 3,
        (Math.random() - 0.5) * 4,
        target.isGiant ? 1.8 : 1.0,
      );
    }

    this.audio.playSuccessFanfare();
    this.audio.playWhistle(tamedGenome.whistlePitch, 0.85);
    this.showBanner(
      `TAMED ${tamedGenome.name}!`,
      `${tamedGenome.speciesTitle} added to your Stable (+$${target.isGiant ? 500 : 100}) · Press [E] to Ride!`,
      4.8,
    );

    const breed = target.genome.breed === 'hybrid' ? 'classic' : target.genome.breed;
    const hx = target.homeX;
    const hz = target.homeZ;
    const origId = target.isGiant ? target.id : undefined;
    window.setTimeout(
      () => {
        if (!this.wildTrains.some((w) => origId && w.id === origId)) {
          this.spawnWildTrain(breed, hx, hz, origId);
        }
      },
      target.isGiant ? 25000 : 16000,
    );
  }

  // ==================== COUNTY FAIR OVAL RACING ====================

  isNearFairgrounds(): boolean {
    return Math.hypot(this.playerX - FAIR_OVAL.cx, this.playerZ - FAIR_OVAL.cz) < 118;
  }

  isNearCorral(): boolean {
    return Math.hypot(this.playerX - LANDMARKS.ranchCorral.x, this.playerZ - LANDMARKS.ranchCorral.z) < 44;
  }

  startCountyFairRace(): void {
    this.clearFairRacers();
    this.releaseActiveLasso();
    this.clearAiPosse();

    // Free full boiler prep at the Fair starting gate!
    this.boilerCoal = 100;
    this.boilerWater = 100;
    this.mounted = true;
    const startAngle = -Math.PI / 2;
    this.mountX = FAIR_OVAL.cx;
    this.mountZ = FAIR_OVAL.cz - FAIR_OVAL.rz;
    this.mountYaw = Math.PI / 2;
    this.mountSpeed = 0;
    this.mountY = getTerrainHeight(this.mountX, this.mountZ);
    this.playerX = this.mountX;
    this.playerZ = this.mountZ;
    this.playerRacePrevAngle = startAngle;
    this.playerRaceProgress = 0;

    const rivalConfigs: {
      name: string;
      breed: Exclude<BreedId, 'hybrid'>;
      primary: string;
      secondary: string;
      wheel: string;
      lane: number;
      speedBias: number;
    }[] = [
      {
        name: 'SHINKAN-WEST',
        breed: 'streamliner',
        primary: '#eef2f6',
        secondary: '#2260c4',
        wheel: '#1f4f9c',
        lane: -4.2,
        speedBias: 1.0,
      },
      {
        name: 'COBALT COMET',
        breed: 'streamliner',
        primary: '#2567d4',
        secondary: '#e83e36',
        wheel: '#d4362c',
        lane: 4.0,
        speedBias: 0.96,
      },
      {
        name: 'PRUSSIAN ARROW',
        breed: 'streamliner',
        primary: '#22355c',
        secondary: '#eb6c2d',
        wheel: '#d44c24',
        lane: -2.0,
        speedBias: 0.91,
      },
      {
        name: 'RED BARON 440',
        breed: 'classic',
        primary: '#9e2620',
        secondary: '#e8bd46',
        wheel: '#24262b',
        lane: 2.2,
        speedBias: 0.78,
      },
      {
        name: 'MESA EXPRESS',
        breed: 'climber',
        primary: '#8f4128',
        secondary: '#f2be4c',
        wheel: '#28282c',
        lane: 6.2,
        speedBias: 0.74,
      },
    ];

    rivalConfigs.forEach((cfg, idx) => {
      const g = createWildGenome(cfg.breed);
      g.name = cfg.name;
      g.primaryColor = cfg.primary;
      g.secondaryColor = cfg.secondary;
      g.wheelColor = cfg.wheel;
      g.scale = 0.96;
      const visual = createLocomotiveVisual(g, this.textures);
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

    this.preRaceCameraMode = this.cameraMode;
    this.cameraMode = 'follow';
    this.audio.startGallopFanfare();
    this.showBanner('COUNTY FAIR DERBY', 'GET READY — 3 LAPS AROUND THE DIRT OVAL!', 3.0);
  }

  cancelCountyFairRace(): void {
    this.clearFairRacers();
    this.raceState.active = false;
    this.raceState.finished = false;
    this.cameraMode = this.preRaceCameraMode;
    this.audio.stopFanfare();
  }

  private clearFairRacers(): void {
    for (const r of this.fairRacers) {
      this.scene.remove(r.visual.root);
    }
    this.fairRacers = [];
  }

  // ==================== CROSS-BREEDING CORRAL ====================

  crossBreed(indexA: number, indexB: number, customName?: string): LocomotiveGenome | null {
    const parentA = this.stable[indexA];
    const parentB = this.stable[indexB];
    if (!parentA || !parentB || indexA === indexB) return null;

    const child = breedLocomotives(parentA, parentB, customName);
    this.stable.push(child);
    this.activeMountIndex = this.stable.length - 1;
    this.boilerCoal = 100;
    this.boilerWater = 100;
    this.saveProgress();

    this.clearCorralShowcase();
    const cx = LANDMARKS.ranchCorral.x;
    const cz = LANDMARKS.ranchCorral.z;
    const baseY = getTerrainHeight(cx, cz);

    const visA = createLocomotiveVisual(parentA, this.textures);
    visA.root.position.set(cx - 10, baseY, cz + 4);
    visA.root.rotation.y = Math.PI * 0.4;
    this.corralShowcase.add(visA.root);

    const visB = createLocomotiveVisual(parentB, this.textures);
    visB.root.position.set(cx + 10, baseY, cz + 4);
    visB.root.rotation.y = -Math.PI * 0.4;
    this.corralShowcase.add(visB.root);

    this.corralShowcaseTimer = 18;

    this.mountX = cx;
    this.mountZ = cz - 2.5;
    this.mountYaw = Math.PI * 0.92;
    this.mountSpeed = 0;
    this.mountHopTimer = 1.4; // Joyful newborn double-hop animation!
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
        1.15,
      );
    }

    this.audio.playSuccessFanfare();
    this.audio.playWhistle(child.whistlePitch, 0.35);
    window.setTimeout(() => this.audio.playWhistle(child.whistlePitch * 1.12, 0.35), 420);
    this.showBanner(
      `NEW HYBRID: ${child.name}!`,
      `${child.speciesTitle} (${parentA.name} × ${parentB.name})`,
      5.0,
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
          entry.mountVisual = createLocomotiveVisual(p.mountedGenome, this.textures);
          this.scene.add(entry.mountVisual.root);
          entry.mountGenomeId = p.mountedGenome.id;
        }
      } else if (entry.mountVisual) {
        this.scene.remove(entry.mountVisual.root);
        entry.mountVisual = null;
        entry.mountGenomeId = null;
      }
    }

    for (const [id, entry] of this.remotePlayers.entries()) {
      if (!seen.has(id)) {
        entry.cowboy.dispose(this.scene);
        if (entry.mountVisual) this.scene.remove(entry.mountVisual.root);
        this.remotePlayers.delete(id);
      }
    }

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
      5.0,
    );
  }

  // ==================== MAIN SIMULATION LOOP ====================

  private loop = (now: number): void => {
    if (this.disposed) return;
    const frameStart = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.updateTimers(dt);
    this.worldProps.update(this.elapsed, dt);

    if (this.mounted) {
      this.updateMountedPlayer(dt);
    } else {
      this.updateOnFootPlayer(dt);
      const parkedGenome = this.stable[this.activeMountIndex]!;
      this.alignEntityToTerrain(
        this.mountVisual.root,
        this.mountX,
        this.mountZ,
        this.mountYaw,
        0.55,
        dt,
        parkedGenome.scale,
        this.mountVisual.tenderGroup,
      );
      if (this.mountHopTimer > 0) {
        this.mountHopTimer = Math.max(0, this.mountHopTimer - dt);
        this.mountVisual.root.position.y += Math.abs(Math.sin(this.mountHopTimer * Math.PI * 3.5)) * 1.4;
      }
      this.mountVisual.updateAnimation(dt, this.mountSpeed, 0);
      this.mountSpeed *= Math.max(0, 1 - 3.5 * dt);
    }

    // Check interactive Coal Vein harvesting & Ranch Corral free Coal/Water refill!
    this.checkFrontierResources();

    this.updateWildEcosystem(dt);
    this.updateAiPosse(dt);
    this.updateRemotePlayers(dt);
    if (this.raceState.active) {
      this.updateCountyFairRace(dt);
    }
    this.updateLassoVisuals(dt);
    this.particles.update(dt);
    this.updateCamera(dt);

    const activeX = this.mounted ? this.mountX : this.playerX;
    const activeZ = this.mounted ? this.mountZ : this.playerZ;
    const activeScale = this.mounted ? this.stable[this.activeMountIndex]!.scale : 1.0;
    const grassFocusX = activeX * 0.65 + this.camera.position.x * 0.35;
    const grassFocusZ = activeZ * 0.65 + this.camera.position.z * 0.35;
    this.grassField.update(
      this.elapsed,
      grassFocusX,
      grassFocusZ,
      activeX,
      activeZ,
      this.mounted ? 3.8 * activeScale : 1.65,
    );
    this.audio.updateAmbient(
      this.mounted,
      this.mounted ? this.mountSpeed : this.playerSpeed,
      isInWater(activeX, activeZ),
      activeScale,
    );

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

    if (!document.hidden) {
      this.post.render(this.camera, this.env.sunDirection);
    }

    this.hudAccum += dt;
    if (this.hudAccum >= 0.085) {
      this.hudAccum = 0;
      this.pushHudSnapshot();
    }

    // On software/CPU WebGL renderers where a single frame exceeds 80ms, yield a brief breath
    // so WebSocket I/O, input events, and sibling tabs never starve; hardware GPUs stay locked to rAF.
    const frameMs = performance.now() - frameStart;
    if (this.quality.tier === 'balanced' && frameMs > 80) {
      this.yieldTimer = window.setTimeout(() => {
        this.yieldTimer = null;
        if (!this.disposed) this.rafId = requestAnimationFrame(this.loop);
      }, 28);
    } else {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private checkFrontierResources(): void {
    const px = this.mounted ? this.mountX : this.playerX;
    const pz = this.mounted ? this.mountZ : this.playerZ;
    const radius = this.mounted ? 2.8 * this.stable[this.activeMountIndex]!.scale : 1.6;

    // Harvest Coal Veins (Prairie seams + Apex Mesa Summit veins!)
    const coalHit = this.worldProps.tryHarvestCoal(px, pz, radius);
    if (coalHit) {
      this.boilerCoal = Math.min(100, this.boilerCoal + coalHit.coalAmount);
      this.gold += coalHit.goldBonus;
      this.saveProgress();
      this.audio.playBell();
      for (let i = 0; i < 14; i++) {
        this.particles.emit(
          'spark',
          coalHit.x,
          coalHit.y,
          coalHit.z,
          (Math.random() - 0.5) * 6,
          3 + Math.random() * 3.5,
          (Math.random() - 0.5) * 6,
          coalHit.isSummitApex ? 1.5 : 1.1,
        );
      }
      if (coalHit.isSummitApex) {
        this.showBanner(
          `SUMMIT COAL: ${coalHit.name.toUpperCase()}!`,
          `+${coalHit.coalAmount}% Coal · +$${coalHit.goldBonus} Gold!`,
          3.8,
        );
      } else {
        this.showToast(`Harvested ${coalHit.name}: +${coalHit.coalAmount}% Coal, +$${coalHit.goldBonus}!`);
      }
    }

    // Free full Coal & Water top-off at the Ranch Corral / Water Tower!
    if (this.isNearCorral()) {
      if (this.boilerCoal < 99 || this.boilerWater < 99) {
        this.boilerCoal = 100;
        this.boilerWater = 100;
        if (!this.ranchRefillNotified) {
          this.ranchRefillNotified = true;
          this.audio.playBell();
          this.showToast('Ranch Water Tower & Coal Bin topped off your boiler to 100%!');
        }
      }
    } else {
      this.ranchRefillNotified = false;
    }
  }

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
    if (this.bumpSoundCooldown > 0) {
      this.bumpSoundCooldown = Math.max(0, this.bumpSoundCooldown - dt);
    }
    if (this.camShake > 0) {
      this.camShake = Math.max(0, this.camShake - dt * 1.85);
    }
    if (this.lassoWinding) {
      this.lassoWindCharge += this.lassoWindDir * dt * 1.55;
      if (this.lassoWindCharge >= 1.0) {
        this.lassoWindCharge = 1.0;
        this.lassoWindDir = -1;
      } else if (this.lassoWindCharge <= 0.12) {
        this.lassoWindCharge = 0.12;
        this.lassoWindDir = 1;
      }
    }
  }

  private updateOnFootPlayer(dt: number): void {
    // Camera-relative screen-aligned WASD so W ALWAYS walks up-screen, S down, A left, D right
    // regardless of camera angle or post-mount transitions!
    let inputFwd = 0;
    let inputRight = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputFwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputFwd -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inputRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inputRight -= 1;

    const camDir = this.camera.getWorldDirection(this.tmpVecA);
    let fwdX = camDir.x;
    let fwdZ = camDir.z;
    const fwdLen = Math.hypot(fwdX, fwdZ);
    if (fwdLen > 0.001) {
      fwdX /= fwdLen;
      fwdZ /= fwdLen;
    } else {
      fwdX = 0;
      fwdZ = -1;
    }
    // Right vector in XZ plane: camFwd × Up = (-fwdZ, 0, fwdX)
    const rightX = -fwdZ;
    const rightZ = fwdX;

    let moveX = fwdX * inputFwd + rightX * inputRight;
    let moveZ = fwdZ * inputFwd + rightZ * inputRight;

    // Handle comedic cowboy tumble knockback if clipped by a charging wild locomotive
    if (this.knockbackTimer > 0) {
      this.knockbackTimer -= dt;
      this.playerX = this.clampWorld(this.playerX + this.knockbackVx * dt);
      this.playerZ = this.clampWorld(this.playerZ + this.knockbackVz * dt);
      this.knockbackVx *= Math.max(0, 1 - 4.5 * dt);
      this.knockbackVz *= Math.max(0, 1 - 4.5 * dt);
      this.playerYaw += dt * 11;
    }

    const len = Math.hypot(moveX, moveZ);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxWalk = sprint ? 16.5 : 11.2;

    if (len > 0 && this.knockbackTimer <= 0) {
      moveX /= len;
      moveZ /= len;
      const nextX = this.clampWorld(this.playerX + moveX * maxWalk * dt);
      const nextZ = this.clampWorld(this.playerZ + moveZ * maxWalk * dt);
      const nextSlope = getTerrainSlopeDeg(nextX, nextZ);
      const nextH = getTerrainHeight(nextX, nextZ);
      const currH = getTerrainHeight(this.playerX, this.playerZ);

      if (nextSlope < 40 || nextH <= currH) {
        this.playerX = nextX;
        this.playerZ = nextZ;
      }
      this.playerYaw = Math.atan2(moveX, moveZ);
      this.playerSpeed = maxWalk;
    } else {
      this.playerSpeed *= Math.max(0, 1 - 12 * dt);
    }

    // Solid static world hitboxes for on-foot cowboy (barns, fences, boulders, cacti, sandstone arch pillars!)
    const footStatic = this.worldProps.collision.resolveCircleAgainstStatic(
      this.playerX,
      this.playerZ,
      0.58,
      false,
    );
    if (footStatic.hit) {
      this.playerX = this.clampWorld(footStatic.x);
      this.playerZ = this.clampWorld(footStatic.z);
    }

    // Solid capsule hitbox against player's own parked locomotive (can't ghost through BLUEY!)
    const activeMountScale = this.stable[this.activeMountIndex]!.scale;
    const parkedPush = resolveDynamicPair(
      { x: this.playerX, z: this.playerZ, yaw: this.playerYaw, radius: 0.58, halfLength: 0, mass: 1 },
      {
        x: this.mountX,
        z: this.mountZ,
        yaw: this.mountYaw,
        radius: 1.38 * activeMountScale,
        halfLength: 2.35 * activeMountScale,
        mass: 50,
      },
    );
    if (parkedPush.hit) {
      this.playerX = this.clampWorld(this.playerX + parkedPush.pushAx);
      this.playerZ = this.clampWorld(this.playerZ + parkedPush.pushAz);
    }

    // Check for comedic charge bump from fast wild Streamliners/Giants, AND solid collision with all wild locomotives!
    for (const t of this.wildTrains) {
      if (this.knockbackTimer <= 0 && t.id !== this.lassoTargetId && (t.speed >= 11 || t.isGiant)) {
        const hitRadius = 2.6 * t.genome.scale;
        const dx = this.playerX - t.x;
        const dz = this.playerZ - t.z;
        const d = Math.hypot(dx, dz);
        if (d < hitRadius && d > 0.01) {
          this.knockbackVx = (dx / d) * 20;
          this.knockbackVz = (dz / d) * 20;
          this.knockbackTimer = 0.55;
          this.audio.playWhistle(t.genome.whistlePitch, 0.45);
          this.audio.playMetalBump(0.65);
          this.particles.emit('dust', this.playerX, this.playerY + 0.5, this.playerZ, 0, 2, 0, 1.3);
          this.showToast(`WHOA! Watch out for ${t.genome.name}'s cowcatcher!`);
          break;
        }
      }
      const trainPush = resolveDynamicPair(
        { x: this.playerX, z: this.playerZ, yaw: this.playerYaw, radius: 0.58, halfLength: 0, mass: 1 },
        {
          x: t.x,
          z: t.z,
          yaw: t.yaw,
          radius: 1.36 * t.genome.scale,
          halfLength: 2.3 * t.genome.scale,
          mass: 50 * t.genome.scale,
        },
      );
      if (trainPush.hit) {
        this.playerX = this.clampWorld(this.playerX + trainPush.pushAx);
        this.playerZ = this.clampWorld(this.playerZ + trainPush.pushAz);
      }
    }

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
        const surgeRes = getLassoSurgeResistance(this.lassoTier);
        const pullingAway = len > 0 && (moveX * dx + moveZ * dz) / dist < -0.25;

        // Tension naturally cools down when giving slack, rises during Steam Surges!
        if (target.rodeoPhase === 'surging') {
          const surgeRate = (pullingAway ? 0.36 : 0.14) * surgeRes;
          this.lassoTension = Math.min(1, this.lassoTension + surgeRate * dt);
        } else {
          this.lassoTension = Math.max(0.18, this.lassoTension - 0.28 * dt);
        }

        if (dist > this.lassoRopeLength) {
          const stretch = dist - this.lassoRopeLength;
          if (target.isGiant && wranglers < 4) {
            const drag = Math.min(stretch, 18 * dt);
            this.playerX = this.clampWorld(this.playerX + (dx / dist) * drag);
            this.playerZ = this.clampWorld(this.playerZ + (dz / dist) * drag);
          } else {
            const cowboyDrag = Math.max(0.08, 1 - wranglerRatio * 0.88);
            this.playerX = this.clampWorld(this.playerX + (dx / dist) * stretch * cowboyDrag * 3.2 * dt);
            this.playerZ = this.clampWorld(this.playerZ + (dz / dist) * stretch * cowboyDrag * 3.2 * dt);
          }

          if (dist > getLassoRange(this.lassoTier) + 14) {
            this.showToast('The rope snapped! Get closer and throw again!');
            this.releaseActiveLasso();
          }
        }

        if (this.lassoTargetId && this.lassoTension >= 0.995 && !target.isGiant) {
          this.showToast('SNAP! Rope tension maxed out during a Steam Surge!');
          this.releaseActiveLasso();
        }

        if (this.lassoTargetId) {
          const pullMult = target.rodeoPhase === 'cooling' ? (pullingAway ? 1.85 : 1.0) : 0.25;
          const reelMult = getLassoReelMultiplier(this.lassoTier);
          const gainRate = target.isGiant
            ? wranglers >= 6
              ? 10.5 * wranglerRatio * pullMult
              : 0.7 * wranglers
            : 11.5 * pullMult * reelMult;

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

    const postRopeStatic = this.worldProps.collision.resolveCircleAgainstStatic(
      this.playerX,
      this.playerZ,
      0.58,
      false,
    );
    if (postRopeStatic.hit) {
      this.playerX = this.clampWorld(postRopeStatic.x);
      this.playerZ = this.clampWorld(postRopeStatic.z);
    }

    this.playerY = Math.max(WATER_LEVEL - 0.35, getTerrainHeight(this.playerX, this.playerZ));
    this.playerCowboy.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerCowboy.root.rotation.y = this.playerYaw;
    this.playerCowboy.setMountedPose(false, 0, 0);
    this.playerCowboy.update(dt, this.playerSpeed, this.lassoWinding, ropeStart, ropeEnd, this.lassoTension);
  }

  private updateMountedPlayer(dt: number): void {
    const genome = this.stable[this.activeMountIndex]!;
    const stats = genome.stats;

    let throttle = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttle -= 0.85;

    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;

    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (this.raceState.active && this.raceState.countdown > 0) {
      throttle = 0;
      this.mountSpeed = 0;
    }

    if (this.mountBoostTimer > 0) {
      this.mountBoostTimer -= dt;
    }

    const waterNow = isInWater(this.mountX, this.mountZ);
    if (waterNow && this.boilerWater < 100) {
      this.boilerWater = Math.min(100, this.boilerWater + 32 * dt);
    }

    // ==================== LIVE BOILER PRESSURE & GOLDEN SWEET-SPOT ====================
    if (throttle > 0) {
      this.boilerPressure = Math.min(100, this.boilerPressure + (26 + (this.drifting ? 10 : 0)) * dt);
    } else if (throttle < 0) {
      this.boilerPressure = Math.max(18, this.boilerPressure - 24 * dt);
    } else {
      this.boilerPressure += (38 - this.boilerPressure) * Math.min(1, dt * 1.4);
    }

    if (this.boilerPressure >= 99 && throttle > 0 && this.mountBoostTimer <= 0) {
      this.overpressureTimer += dt;
      if (this.overpressureTimer >= 1.65) {
        this.overpressureTimer = 0;
        this.boilerPressure = 62;
        this.audio.playSteamVent(0.55);
        this.camShake = Math.max(this.camShake, 0.22);
        const tip = this.mountVisual.getWorldSmokestackTip(this.tmpVecA);
        for (let i = 0; i < 8; i++) {
          this.particles.emit(
            'steam',
            tip.x + (Math.random() - 0.5) * 0.5,
            tip.y,
            tip.z + (Math.random() - 0.5) * 0.5,
            (Math.random() - 0.5) * 3,
            5 + Math.random() * 3,
            (Math.random() - 0.5) * 3,
            genome.scale * 1.5,
          );
        }
        this.showToast(
          'SAFETY VALVE BLOWOFF! Feather throttle or Powerslide [SHIFT] in the 70-95% Sweet Spot!',
        );
      }
    } else {
      this.overpressureTimer = Math.max(0, this.overpressureTimer - dt * 2.0);
    }

    const inSweetSpot = this.boilerPressure >= 68 && this.boilerPressure <= 95;
    const sweetMult = inSweetSpot ? 1.18 : 1.0;

    // ==================== STEAM POWERSLIDE DRIFT & SURGE BOOST ====================
    const wantsDrift = shiftHeld && !this.mountAirborne && this.mountSpeed > 8.5;
    if (wantsDrift) {
      this.drifting = true;
      const targetDrift = steer !== 0 ? steer * 0.42 : this.driftAngle * 0.92;
      this.driftAngle += (targetDrift - this.driftAngle) * Math.min(1, dt * 7.5);
      this.driftCharge = Math.min(1, this.driftCharge + (0.48 + Math.abs(steer) * 0.44) * dt);

      if (Math.random() < 0.72) {
        const rx = Math.cos(this.mountYaw) * 1.3 * genome.scale;
        const rz = -Math.sin(this.mountYaw) * 1.3 * genome.scale;
        for (const s of [-1, 1]) {
          this.particles.emit(
            'spark',
            this.mountX + rx * s,
            this.mountY + 0.35,
            this.mountZ + rz * s,
            -Math.sin(this.mountYaw) * 4 + (Math.random() - 0.5) * 3,
            1.6 + Math.random() * 2.2,
            -Math.cos(this.mountYaw) * 4 + (Math.random() - 0.5) * 3,
            0.95,
          );
        }
        this.particles.emit(
          'dust',
          this.mountX - Math.sin(this.mountYaw) * 2.5 * genome.scale,
          this.mountY + 0.3,
          this.mountZ - Math.cos(this.mountYaw) * 2.5 * genome.scale,
          (Math.random() - 0.5) * 3,
          1.4,
          (Math.random() - 0.5) * 3,
          genome.scale * 1.25,
        );
      }
    } else {
      if (this.drifting && this.driftCharge >= 0.34) {
        this.mountBoostTimer = Math.max(this.mountBoostTimer, 1.35 * this.driftCharge);
        this.boilerPressure = Math.min(92, Math.max(this.boilerPressure, 78));
        this.audio.playSteamVent(0.45);
        this.audio.playWhistle(genome.whistlePitch * 1.06, 0.45);
        this.camShake = Math.max(this.camShake, 0.24);
      }
      this.drifting = false;
      this.driftCharge = Math.max(0, this.driftCharge - dt * 2.5);
      this.driftAngle *= Math.max(0, 1 - 9.0 * dt);
    }

    const burnMult = getBoilerBurnMultiplier(this.boilerTier);
    const speedRatio = Math.abs(this.mountSpeed) / Math.max(1, stats.topSpeed);
    if (speedRatio > 0.08 && !this.raceState.active) {
      this.boilerCoal = Math.max(0, this.boilerCoal - speedRatio * 1.05 * burnMult * dt);
      if (!waterNow) {
        this.boilerWater = Math.max(0, this.boilerWater - speedRatio * 1.25 * burnMult * dt);
      }
    }

    const lowFuel = this.boilerCoal < 5 || this.boilerWater < 5;
    const fuelMult = lowFuel ? 0.55 : 1.0;
    const turboBonus = this.boilerTier >= 3 ? 1.12 : 1.0;
    const boostMult = this.mountBoostTimer > 0 ? 1.36 : 1.0;
    const waterMult = waterNow ? stats.waterFording : 1.0;
    const maxSpeed = stats.topSpeed * sweetMult * boostMult * waterMult * fuelMult * turboBonus;

    if (throttle !== 0) {
      const accelBonus = throttle > 0 ? sweetMult * boostMult : 1.65;
      this.mountSpeed += throttle * stats.acceleration * accelBonus * fuelMult * dt;
    } else {
      this.mountSpeed *= Math.max(0, 1 - 2.0 * dt);
      if (Math.abs(this.mountSpeed) < 0.15) this.mountSpeed = 0;
    }
    this.mountSpeed = Math.max(-maxSpeed * 0.45, Math.min(maxSpeed, this.mountSpeed));

    const speedFactor = Math.min(1, Math.abs(this.mountSpeed) / 6 + 0.35);
    const revSign = this.mountSpeed < -0.2 ? -1 : 1;
    const driftTurnMult = this.drifting ? 1.48 : 1.0;
    this.mountTurnRate = steer * stats.handling * driftTurnMult * speedFactor * revSign;
    this.mountYaw += this.mountTurnRate * dt;

    const travelYaw = this.mountYaw - this.driftAngle * 0.58;
    const fwdX = Math.sin(travelYaw);
    const fwdZ = Math.cos(travelYaw);

    const fwdGrade =
      (getTerrainHeight(this.mountX + fwdX * 1.8, this.mountZ + fwdZ * 1.8) -
        getTerrainHeight(this.mountX - fwdX * 1.8, this.mountZ - fwdZ * 1.8)) /
      3.6;
    const cosSlope = this.mountAirborne ? 1 : 1 / Math.sqrt(1 + fwdGrade * fwdGrade);
    const uphillMult =
      !this.mountAirborne && this.mountSpeed > 0 && fwdGrade > 0.14
        ? Math.max(0.65, 1 - fwdGrade * 0.28)
        : 1.0;
    const candX = this.clampWorld(this.mountX + fwdX * this.mountSpeed * cosSlope * uphillMult * dt);
    const candZ = this.clampWorld(this.mountZ + fwdZ * this.mountSpeed * cosSlope * uphillMult * dt);

    const currGroundY = getTerrainHeight(this.mountX, this.mountZ);
    const candGroundY = getTerrainHeight(candX, candZ);
    const slopeDeg = getTerrainSlopeDeg(candX, candZ);

    const maxClimbDeg = stats.cliffGrip >= 60 ? 78 : 29 + stats.cliffGrip * 0.25;
    if (!this.mountAirborne && candGroundY > currGroundY && slopeDeg > maxClimbDeg) {
      this.mountSpeed = Math.min(this.mountSpeed, -2.5);
      if (!this.toastText) {
        this.showToast('Too steep! Ring Bell [H] to lure a Mesa Cog Climber down from Echo Mesa!');
      }
    } else {
      this.mountX = candX;
      this.mountZ = candZ;
      if (candGroundY > currGroundY + 0.05 && slopeDeg > 28 && stats.cliffGrip >= 60 && Math.random() < 0.4) {
        this.particles.emit(
          'spark',
          this.mountX,
          currGroundY + 0.5,
          this.mountZ,
          -fwdX * 3,
          2,
          -fwdZ * 3,
          1.1,
        );
      }
    }

    // ==================== DESTRUCTIBLE FREIGHT CRATES & BOULDER SMASHING ====================
    if (Math.abs(this.mountSpeed) > 5.2) {
      const smashedCrates = this.worldProps.trySmashCrates(this.mountX, this.mountZ, 2.35 * genome.scale);
      if (smashedCrates.length > 0) {
        this.audio.playWoodCrash();
        this.camShake = Math.max(this.camShake, 0.16);
        let gainedGold = 0;
        for (const cHit of smashedCrates) {
          gainedGold += cHit.gold;
          for (let i = 0; i < 9; i++) {
            this.particles.emit(
              'wood',
              cHit.x,
              cHit.y,
              cHit.z,
              fwdX * 5 + (Math.random() - 0.5) * 9,
              3 + Math.random() * 5,
              fwdZ * 5 + (Math.random() - 0.5) * 9,
              1.1,
            );
          }
          this.particles.emit('dust', cHit.x, cHit.y, cHit.z, 0, 1.6, 0, 1.2);
        }
        this.gold += gainedGold;
        this.boilerPressure = Math.min(94, this.boilerPressure + 8 * smashedCrates.length);
        this.saveProgress();
      }
    }

    const canSmashBoulders = stats.power >= 85 && Math.abs(this.mountSpeed) > 6;
    if (canSmashBoulders) {
      const smashed = this.worldProps.trySmashBoulders(this.mountX, this.mountZ, 3.2 * genome.scale);
      if (smashed.length > 0) {
        this.audio.playBoulderSmash();
        this.camShake = Math.max(this.camShake, 0.32);
      }
      for (const hit of smashed) {
        for (let i = 0; i < 8; i++) {
          this.particles.emit(
            'spark',
            hit.x,
            hit.y,
            hit.z,
            (Math.random() - 0.5) * 9,
            3 + Math.random() * 4,
            (Math.random() - 0.5) * 9,
            1.4,
          );
        }
        this.particles.emit('dust', hit.x, hit.y, hit.z, 0, 1.8, 0, 1.8);
      }
    }

    // Solid static world collision for mounted locomotive
    const ignoreCrates = Math.abs(this.mountSpeed) > 5.2;
    const staticRes = this.worldProps.collision.resolveLocomotiveAgainstStatic(
      this.mountX,
      this.mountZ,
      this.mountYaw,
      genome.scale,
      canSmashBoulders,
    );
    if (staticRes.hit && !(ignoreCrates && staticRes.hitId?.startsWith('crate-'))) {
      this.mountX = this.clampWorld(staticRes.x);
      this.mountZ = this.clampWorld(staticRes.z);
      const vDotN =
        fwdX * this.mountSpeed * staticRes.hitNormalX + fwdZ * this.mountSpeed * staticRes.hitNormalZ;
      if (vDotN < -0.4) {
        const glance = Math.max(0, 1 - Math.abs(vDotN) / (Math.abs(this.mountSpeed) + 0.01));
        this.mountSpeed *= Math.max(0.16, glance * 0.72);
        if (Math.abs(vDotN) > 4.2 && this.bumpSoundCooldown <= 0) {
          this.bumpSoundCooldown = 0.28;
          this.camShake = Math.max(this.camShake, Math.min(0.35, Math.abs(vDotN) * 0.02));
          this.audio.playMetalBump(Math.min(1, Math.abs(vDotN) / 18));
          const sparkX = this.mountX - staticRes.hitNormalX * 1.4 * genome.scale;
          const sparkZ = this.mountZ - staticRes.hitNormalZ * 1.4 * genome.scale;
          for (let i = 0; i < 5; i++) {
            this.particles.emit(
              'spark',
              sparkX,
              this.mountY + 1.2,
              sparkZ,
              staticRes.hitNormalX * 3 + (Math.random() - 0.5) * 4,
              2.2 + Math.random() * 2.5,
              staticRes.hitNormalZ * 3 + (Math.random() - 0.5) * 4,
              1.1,
            );
          }
        }
      }
    }

    // Solid Locomotive ↔ Locomotive collision against wild herds
    const playerMass = genome.scale ** 3 * 12;
    for (const w of this.wildTrains) {
      const wMass = w.genome.scale ** 3 * 12;
      const pair = resolveDynamicPair(
        {
          x: this.mountX,
          z: this.mountZ,
          yaw: this.mountYaw,
          radius: 1.38 * genome.scale,
          halfLength: 2.35 * genome.scale,
          mass: playerMass,
        },
        {
          x: w.x,
          z: w.z,
          yaw: w.yaw,
          radius: 1.38 * w.genome.scale,
          halfLength: 2.35 * w.genome.scale,
          mass: wMass,
        },
      );
      if (pair.hit) {
        this.mountX = this.clampWorld(this.mountX + pair.pushAx);
        this.mountZ = this.clampWorld(this.mountZ + pair.pushAz);
        if (!w.syncedByServer) {
          w.x = this.clampWorld(w.x + pair.pushBx);
          w.z = this.clampWorld(w.z + pair.pushBz);
          w.targetYaw = Math.atan2(-pair.normalX, -pair.normalZ) + (Math.random() - 0.5) * 0.4;
          w.aiTimer = Math.max(w.aiTimer, 1.1);
        }
        const closing = fwdX * this.mountSpeed * pair.normalX + fwdZ * this.mountSpeed * pair.normalZ;
        if (closing < -1.5) {
          this.mountSpeed *= 0.58;
          if (this.bumpSoundCooldown <= 0) {
            this.bumpSoundCooldown = 0.3;
            this.camShake = Math.max(this.camShake, 0.28);
            this.audio.playMetalBump(Math.min(1, Math.abs(closing) / 14));
            for (let i = 0; i < 6; i++) {
              this.particles.emit(
                'spark',
                pair.contactX,
                this.mountY + 1.4,
                pair.contactZ,
                (Math.random() - 0.5) * 6,
                2.5 + Math.random() * 3,
                (Math.random() - 0.5) * 6,
                1.2,
              );
            }
          }
        }
      }
    }

    // ==================== VERTICAL CANYON JUMP & SUSPENSION PHYSICS ====================
    const groundNow = getTerrainHeight(this.mountX, this.mountZ);
    const groundAhead = getTerrainHeight(this.mountX + fwdX * 3.2, this.mountZ + fwdZ * 3.2);
    const aheadGrade = (groundAhead - groundNow) / 3.2;
    const rawRiseRate = (groundNow - this.prevGroundY) / Math.max(0.012, dt);
    const groundDeltaRate = Math.max(-16, Math.min(16, rawRiseRate));
    if (this.jumpCooldown > 0) {
      this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    }

    if (!this.mountAirborne) {
      // ONLY launch airborne when cresting an actual lip/jump ramp (was climbing fast AND ground ahead drops away!),
      // NEVER while continuously climbing up a mountainside — eliminates uphill bounce & rapid bump-sound spam!
      const lipGradeThreshold = stats.cliffGrip >= 60 ? -0.1 : 0.04;
      const crestingLip =
        this.jumpCooldown <= 0 &&
        !waterNow &&
        this.mountSpeed > 14 &&
        this.prevGroundRiseRate > 4.2 &&
        aheadGrade < lipGradeThreshold &&
        groundDeltaRate < this.prevGroundRiseRate - 2.4;

      if (crestingLip) {
        this.mountAirborne = true;
        this.mountVy = Math.min(13.5, Math.max(6.2, this.prevGroundRiseRate * 1.04));
        this.mountY = groundNow + 0.14;
        this.jumpCooldown = 0.75;
        this.audio.playSteamVent(0.32);
      } else {
        this.mountY = groundNow;
        this.mountVy = 0;
      }
      this.prevGroundRiseRate = Math.max(
        groundDeltaRate,
        this.prevGroundRiseRate * Math.max(0, 1 - dt * 5.5),
      );
    } else {
      this.mountVy -= 23.5 * dt;
      this.mountY += this.mountVy * dt;
      if (this.mountY <= groundNow) {
        // Only register a landing thud when genuinely falling downward (never when rising into an incline!)
        const fallImpact = -this.mountVy;
        this.mountY = groundNow;
        this.mountVy = 0;
        this.mountAirborne = false;
        this.prevGroundRiseRate = 0;
        this.jumpCooldown = Math.max(this.jumpCooldown, 0.55);
        if (fallImpact > 6.0) {
          this.audio.playMetalBump(Math.min(1, fallImpact / 14));
          this.camShake = Math.max(this.camShake, Math.min(0.38, fallImpact * 0.028));
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            this.particles.emit(
              'dust',
              this.mountX + Math.cos(a) * 1.8,
              groundNow + 0.35,
              this.mountZ + Math.sin(a) * 1.8,
              Math.cos(a) * 5.2,
              1.4,
              Math.sin(a) * 5.2,
              genome.scale * 1.3,
            );
          }
        }
      }
    }
    this.prevGroundY = groundNow;

    const targetPitch = this.mountAirborne
      ? Math.max(-0.24, Math.min(0.24, -this.mountVy * 0.022))
      : throttle > 0
        ? -0.045 * (this.mountBoostTimer > 0 ? 1.8 : 1.0)
        : throttle < 0
          ? 0.055
          : 0;
    this.mountPitchTilt += (targetPitch - this.mountPitchTilt) * Math.min(1, dt * 8);
    const targetRoll = this.drifting ? -this.driftAngle * 0.34 : 0;
    this.mountRollTilt += (targetRoll - this.mountRollTilt) * Math.min(1, dt * 10);

    this.alignEntityToTerrain(
      this.mountVisual.root,
      this.mountX,
      this.mountZ,
      this.mountYaw + this.driftAngle * 0.42,
      this.mountAirborne ? 0.15 : 0.82,
      dt,
      genome.scale,
      this.mountVisual.tenderGroup,
    );
    if (this.mountAirborne) {
      this.mountVisual.root.position.y = this.mountY;
    }
    if (this.mountHopTimer > 0) {
      this.mountHopTimer = Math.max(0, this.mountHopTimer - dt);
      this.mountVisual.root.position.y += Math.abs(Math.sin(this.mountHopTimer * Math.PI * 3.5)) * 1.4;
    }
    this.mountVisual.updateAnimation(
      dt,
      this.mountSpeed,
      this.mountTurnRate,
      this.mountPitchTilt,
      this.mountRollTilt,
    );

    // ==================== MOUNTED SKILL-SHOT LASSO TUG-OF-WAR ====================
    let ropeStart: THREE.Vector3 | null = null;
    let ropeEnd: THREE.Vector3 | null = null;
    const seat = this.mountVisual.getWorldRiderSeat(this.tmpVecA);
    this.playerX = this.mountX;
    this.playerY = seat.y;
    this.playerZ = this.mountZ;
    this.playerYaw = this.mountYaw;
    this.playerCowboy.root.position.set(seat.x, seat.y, seat.z);

    if (this.lassoTargetId) {
      const target = this.wildTrains.find((t) => t.id === this.lassoTargetId);
      if (!target) {
        this.lassoTargetId = null;
      } else {
        const dx = target.x - this.mountX;
        const dz = target.z - this.mountZ;
        const dist = Math.hypot(dx, dz) || 0.001;
        this.playerCowboy.root.rotation.y = Math.atan2(dx, dz);

        const wranglers = this.countWranglersOn(target);
        const wranglerRatio = Math.min(1.25, wranglers / target.requiredWranglers);
        const surgeRes = getLassoSurgeResistance(this.lassoTier);
        const braking = throttle < -0.1 || this.drifting;
        const pullingAway = braking || (this.mountSpeed > 3 && (fwdX * dx + fwdZ * dz) / dist < -0.2);

        if (target.rodeoPhase === 'surging') {
          const surgeRate = (pullingAway ? 0.34 : 0.12) * surgeRes;
          this.lassoTension = Math.min(1, this.lassoTension + surgeRate * dt);
        } else {
          this.lassoTension = Math.max(0.16, this.lassoTension - 0.32 * dt);
        }

        if (dist > this.lassoRopeLength) {
          const stretch = dist - this.lassoRopeLength;
          if (!target.syncedByServer) {
            const dragForce = braking ? 0.72 : 0.38;
            target.x = this.clampWorld(target.x - (dx / dist) * stretch * dragForce * 2.4 * dt);
            target.z = this.clampWorld(target.z - (dz / dist) * stretch * dragForce * 2.4 * dt);
            target.speed *= Math.max(0.5, 1 - (braking ? 1.8 : 0.6) * dt);
          }
          if (dist > this.getEffectiveLassoRange() + 18) {
            this.showToast('Rope snapped! Stay alongside the wild locomotive!');
            this.releaseActiveLasso();
          }
        }

        if (this.lassoTargetId && this.lassoTension >= 0.995 && !target.isGiant) {
          this.showToast('SNAP! Ease off braking during glowing-orange Steam Surges!');
          this.releaseActiveLasso();
        }

        if (this.lassoTargetId) {
          const stunnedBonus = target.stunTimer > 0 ? 2.2 : 1.0;
          const pullMult = target.rodeoPhase === 'cooling' ? (pullingAway ? 2.1 : 1.1) : 0.22;
          const reelMult = getLassoReelMultiplier(this.lassoTier);
          const gainRate = target.isGiant
            ? wranglers >= 6
              ? 10.5 * wranglerRatio * pullMult
              : 0.7 * wranglers
            : 13.5 * pullMult * reelMult * stunnedBonus;

          if (!target.syncedByServer) {
            target.tameProgress = Math.min(100, target.tameProgress + gainRate * dt);
            if (pullingAway && target.rodeoPhase === 'cooling' && Math.random() < 0.35) {
              this.particles.emit(
                'spark',
                target.x,
                target.y + 0.6,
                target.z,
                (Math.random() - 0.5) * 4,
                2,
                (Math.random() - 0.5) * 4,
                0.9,
              );
            }
            if (target.tameProgress >= 100) {
              this.completeTame(target);
            }
          }
          ropeStart = this.tmpVecA.set(seat.x, seat.y + 1.45, seat.z);
          ropeEnd = target.visual.getWorldLassoAnchor(this.tmpVecB);
        }
      }
    } else {
      this.playerCowboy.root.rotation.y = this.mountYaw + this.driftAngle * 0.42;
    }

    this.playerCowboy.setMountedPose(true, this.mountSpeed, this.driftAngle);
    this.playerCowboy.update(dt, 0, this.lassoWinding, ropeStart, ropeEnd, this.lassoTension);

    this.audio.updateChug(dt, this.mountSpeed, genome.scale);
    if (!this.mountAirborne && Math.abs(this.mountSpeed) > 1.5) {
      this.wheelTracks.stamp(this.mountX, this.mountZ, this.mountYaw + this.driftAngle * 0.4, genome.scale);
    }

    // Graceful, unobtrusive steam plume: dainty simmering wisps at idle; brisk high-rising vapor ribbon when galloping!
    const absMountSpd = Math.abs(this.mountSpeed);
    const steamRate =
      absMountSpd < 1.0 ? 2.4 : 4.2 + Math.min(4.5, absMountSpd * 0.22) + (inSweetSpot ? 2.0 : 0);
    this.mountSteamTimer += dt * steamRate;
    if (this.mountSteamTimer >= 1) {
      this.mountSteamTimer -= 1;
      const tip = this.mountVisual.getWorldSmokestackTip(this.tmpVecB);
      // Slight cross-axis drift so puffs arch gracefully up & clear of the wrangler's hat and camera sightline!
      const sideX = Math.cos(this.mountYaw);
      const sideZ = -Math.sin(this.mountYaw);
      const puffScale =
        genome.scale *
        (this.mountBoostTimer > 0 ? 1.05 : inSweetSpot ? 0.92 : absMountSpd < 1.0 ? 0.58 : 0.78);
      this.particles.emit(
        inSweetSpot && Math.random() < 0.2 ? 'surge' : 'steam',
        tip.x + (Math.random() - 0.5) * 0.18,
        tip.y + 0.12,
        tip.z + (Math.random() - 0.5) * 0.18,
        -fwdX * Math.min(4.2, absMountSpd * 0.12) + sideX * 1.15 + (Math.random() - 0.5) * 0.55,
        4.6 + Math.min(2.0, absMountSpd * 0.08) + Math.random() * 0.75,
        -fwdZ * Math.min(4.2, absMountSpd * 0.12) + sideZ * 1.15 + (Math.random() - 0.5) * 0.55,
        puffScale,
      );
      if (inSweetSpot && Math.random() < 0.4) {
        this.particles.emit(
          'spark',
          tip.x,
          tip.y + 0.2,
          tip.z,
          -fwdX * 3 + (Math.random() - 0.5) * 2,
          3.2 + Math.random() * 2,
          -fwdZ * 3 + (Math.random() - 0.5) * 2,
          0.75,
        );
      }
    }

    if (!this.mountAirborne && waterNow && Math.abs(this.mountSpeed) > 2.5) {
      for (let s = -1; s <= 1; s += 2) {
        this.particles.emit(
          'splash',
          this.mountX + Math.cos(this.mountYaw) * s * 1.4 * genome.scale,
          WATER_LEVEL + 0.2,
          this.mountZ - Math.sin(this.mountYaw) * s * 1.4 * genome.scale,
          Math.cos(this.mountYaw) * s * (2.5 + Math.random() * 2.5),
          2.6 + Math.random() * 2.5,
          -Math.sin(this.mountYaw) * s * (2.5 + Math.random() * 2.5),
          genome.scale * 0.95,
        );
      }
    } else if (!this.mountAirborne && Math.abs(this.mountSpeed) > 10 && Math.random() < 0.48) {
      this.particles.emit(
        'dust',
        this.mountX - fwdX * 2.4 * genome.scale,
        this.mountY + 0.25,
        this.mountZ - fwdZ * 2.4 * genome.scale,
        (Math.random() - 0.5) * 1.8,
        0.95,
        (Math.random() - 0.5) * 1.8,
        genome.scale * 0.85,
      );
    }
  }

  private updateWildEcosystem(dt: number): void {
    for (const t of this.wildTrains) {
      // Advance Rodeo Surge / Cooling cycle when actively roped!
      if (this.lassoTargetId === t.id) {
        t.rodeoPhaseTimer -= dt;
        if (t.rodeoPhaseTimer <= 0) {
          if (t.rodeoPhase === 'cooling') {
            t.rodeoPhase = 'surging';
            t.rodeoPhaseTimer = t.genome.breed === 'streamliner' ? 2.1 : 1.7;
            this.audio.playWhistle(t.genome.whistlePitch * 1.15, 0.55);
          } else {
            t.rodeoPhase = 'cooling';
            t.rodeoPhaseTimer = t.isGiant ? 3.8 : 3.0;
          }
        }
      }

      if (t.syncedByServer && t.isGiant) {
        this.alignEntityToTerrain(
          t.visual.root,
          t.x,
          t.z,
          t.yaw,
          0.55,
          dt,
          t.genome.scale,
          t.visual.tenderGroup,
        );
        t.visual.updateAnimation(dt, t.speed, 0);
        this.emitTrainSteam(t, dt);
        continue;
      }

      t.aiTimer -= dt;
      if (t.stunTimer > 0) {
        t.stunTimer = Math.max(0, t.stunTimer - dt);
        if (t.stunTimer === 0 && t.aiState === 'stunned') {
          t.aiState = 'hunt';
        }
      }
      if (t.lureTimer > 0) {
        t.lureTimer = Math.max(0, t.lureTimer - dt);
      }

      const px = this.mounted ? this.mountX : this.playerX;
      const pz = this.mounted ? this.mountZ : this.playerZ;
      const distPlayer = Math.hypot(t.x - px, t.z - pz);
      let desiredSpeed = t.genome.stats.topSpeed * 0.42;

      if (t.aiState === 'stunned') {
        desiredSpeed = 0;
        t.speed *= Math.max(0, 1 - 4.5 * dt);
      } else if (t.aiState === 'roped') {
        const wranglers = this.countWranglersOn(t);
        const resistance = t.isGiant ? Math.max(0.12, 1 - (wranglers / t.requiredWranglers) * 0.88) : 0.48;
        const surgeBoost = t.rodeoPhase === 'surging' ? 1.45 : 0.72;
        desiredSpeed = t.stunTimer > 0 ? 2.0 : t.genome.stats.topSpeed * 0.68 * resistance * surgeBoost;
        if (t.aiTimer <= 0) {
          const away = Math.atan2(t.x - px, t.z - pz);
          t.targetYaw = away + (Math.random() - 0.5) * 1.3;
          t.aiTimer = 0.85 + Math.random() * 0.9;
        }
      } else if (t.aiState === 'climb') {
        if (t.lureTimer > 0) {
          // Curious Echo Mesa Cog Climber lured toward the player's Brass Bell!
          const toPlayerYaw = Math.atan2(px - t.x, pz - t.z);
          const lookX = t.x + Math.sin(toPlayerYaw) * 6.5;
          const lookZ = t.z + Math.cos(toPlayerYaw) * 6.5;
          // If direct line hits a steep side wall, descend cleanly along the carved switchback toward valley floor!
          if (getTerrainSlopeDeg(lookX, lookZ) > 36 && t.y > 11) {
            const downWp = ECHO_MESA_PATROL_LOOP[Math.max(0, t.climbRouteIdx - 1)]!;
            t.targetYaw = Math.atan2(downWp[0] - t.x, downWp[1] - t.z);
            if (Math.hypot(downWp[0] - t.x, downWp[1] - t.z) < 11 && t.climbRouteIdx > 0) {
              t.climbRouteIdx--;
            }
          } else {
            t.targetYaw = toPlayerYaw;
          }
          desiredSpeed = Math.min(11.5, t.genome.stats.topSpeed * 0.52);
        } else {
          // Steady, authentic mountain rack-railway patrol along Echo Mesa's carved switchback & flat summit rim!
          const wp = ECHO_MESA_PATROL_LOOP[t.climbRouteIdx]!;
          const dxWp = wp[0] - t.x;
          const dzWp = wp[1] - t.z;
          const distWp = Math.hypot(dxWp, dzWp);
          if (distWp < 10.5) {
            let nextIdx = t.climbRouteIdx + t.climbRouteDir;
            if (nextIdx >= ECHO_MESA_PATROL_LOOP.length) {
              t.climbRouteDir = -1;
              nextIdx = ECHO_MESA_PATROL_LOOP.length - 2;
            } else if (nextIdx < 0) {
              t.climbRouteDir = 1;
              nextIdx = 1;
            }
            t.climbRouteIdx = nextIdx;
          }
          const activeWp = ECHO_MESA_PATROL_LOOP[t.climbRouteIdx]!;
          t.targetYaw = Math.atan2(activeWp[0] - t.x, activeWp[1] - t.z);
          desiredSpeed = Math.min(9.5, t.genome.stats.topSpeed * 0.42);
        }
      } else if (t.aiState === 'charge') {
        // Painted Gorge Apex Streamliner bull-charge! Bait it into a canyon cliff, arch pillar, or boulder to STUN!
        desiredSpeed = t.genome.stats.topSpeed * 1.08;
        t.chargeTimer -= dt;
        if (t.chargeTimer <= 0) {
          t.aiState = 'hunt';
          t.aiTimer = 2.6;
        }
      } else if (t.aiState === 'hunt') {
        // Aggressive Painted Gorge Streamliner locks onto player within 62m and telegraphs a charge!
        if (distPlayer < 62 && distPlayer > 14 && t.aiTimer <= 0) {
          t.aiState = 'charge';
          t.chargeTimer = 2.6;
          t.targetYaw = Math.atan2(px - t.x, pz - t.z);
          this.audio.playWhistle(t.genome.whistlePitch * 1.22, 0.55);
          this.showToast(
            `${t.genome.name} is CHARGING! Powerslide [SHIFT] & bait it into rock or cliff to STUN!`,
          );
        } else {
          const prey = this.findNearestSlowPrey(t.x, t.z);
          if (prey) {
            const dx = prey.x - t.x;
            const dz = prey.z - t.z;
            const dist = Math.hypot(dx, dz);
            t.targetYaw = Math.atan2(dx, dz);
            desiredSpeed = dist < 10 ? prey.speed * 1.05 : t.genome.stats.topSpeed * 0.62;
            if (dist < 22 && prey.aiState === 'graze') {
              prey.aiState = 'flee';
              prey.targetYaw = Math.atan2(prey.x - t.x, prey.z - t.z) + (Math.random() - 0.5) * 0.4;
              prey.aiTimer = 3.0;
            }
          } else if (t.aiTimer <= 0) {
            const toHome = Math.atan2(t.homeX - t.x, t.homeZ - t.z);
            t.targetYaw =
              Math.hypot(t.homeX - t.x, t.homeZ - t.z) > 58 ? toHome : t.yaw + (Math.random() - 0.5) * 1.4;
            t.aiTimer = 2.2 + Math.random() * 2.0;
          }
        }
      } else if (t.aiState === 'flee') {
        desiredSpeed = t.genome.stats.topSpeed * 0.66;
        if (t.aiTimer <= 0) {
          t.aiState = 'graze';
          t.aiTimer = 2.5;
        }
      } else if (t.aiState === 'giant_patrol') {
        desiredSpeed = 5.2;
        if (t.aiTimer <= 0) {
          const distHome = Math.hypot(t.homeX - t.x, t.homeZ - t.z);
          t.targetYaw =
            distHome > 42 ? Math.atan2(t.homeX - t.x, t.homeZ - t.z) : t.yaw + (Math.random() - 0.5) * 1.1;
          t.aiTimer = 3.0 + Math.random() * 3.0;
        }
      } else {
        // Expressive wild Prairie 4-4-0 herd: stampedes dynamically down the valley when approached fast!
        if (distPlayer < 24 && (this.mounted ? Math.abs(this.mountSpeed) > 10 : this.playerSpeed > 11)) {
          t.targetYaw = Math.atan2(t.x - px, t.z - pz) + (Math.random() - 0.5) * 0.35;
          desiredSpeed = Math.min(20.5, t.genome.stats.topSpeed * 0.72);
        } else {
          desiredSpeed = 6.8;
          if (t.aiTimer <= 0) {
            const distHome = Math.hypot(t.homeX - t.x, t.homeZ - t.z);
            t.targetYaw =
              distHome > 48 ? Math.atan2(t.homeX - t.x, t.homeZ - t.z) : t.yaw + (Math.random() - 0.5) * 1.25;
            t.aiTimer = 2.4 + Math.random() * 3.2;
          }
        }
      }

      let diff = t.targetYaw - t.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = t.genome.stats.handling * (t.aiState === 'charge' ? 0.36 : 0.72) * dt;
      const stepYaw = Math.max(-maxTurn, Math.min(maxTurn, diff));
      t.yaw += stepYaw;
      t.turnRate = stepYaw / dt;
      t.speed += (desiredSpeed - t.speed) * Math.min(1, dt * 3.2);

      const dirX = Math.sin(t.yaw);
      const dirZ = Math.cos(t.yaw);
      const gradeFwd =
        (getTerrainHeight(t.x + dirX * 1.8, t.z + dirZ * 1.8) -
          getTerrainHeight(t.x - dirX * 1.8, t.z - dirZ * 1.8)) /
        3.6;
      const cosGrade = 1 / Math.sqrt(1 + gradeFwd * gradeFwd);
      const climbDrag = gradeFwd > 0.14 ? Math.max(0.62, 1 - gradeFwd * 0.34) : 1.0;
      const nx = this.clampWorld(t.x + dirX * t.speed * cosGrade * climbDrag * dt);
      const nz = this.clampWorld(t.z + dirZ * t.speed * cosGrade * climbDrag * dt);
      const nextSlope = getTerrainSlopeDeg(nx, nz);

      const maxAiSlope = t.genome.stats.cliffGrip >= 60 ? 48 : 28;
      if (nextSlope < maxAiSlope || getTerrainHeight(nx, nz) <= t.y) {
        t.x = nx;
        t.z = nz;
      } else if (t.aiState === 'charge') {
        // Charging Streamliner slammed into a red-rock cliff face -> STUNNED!
        t.aiState = 'stunned';
        t.stunTimer = 6.8;
        t.speed = 0;
        this.audio.playMetalBump(0.95);
        this.audio.playSteamVent(0.7);
        this.showToast(`STUNNED! ${t.genome.name} crashed into the canyon cliff — ROPE IT NOW [SPACE]!`);
      } else {
        t.targetYaw = t.yaw + Math.PI * 0.65;
        t.aiTimer = 1.5;
      }

      // Resolve wild trains against static world obstacles (barns, fences, boulders, cacti, arch pillars!)
      const wildStatic = this.worldProps.collision.resolveLocomotiveAgainstStatic(
        t.x,
        t.z,
        t.yaw,
        t.genome.scale,
        t.isGiant,
      );
      if (wildStatic.hit) {
        t.x = this.clampWorld(wildStatic.x);
        t.z = this.clampWorld(wildStatic.z);
        if (t.aiState === 'charge') {
          t.aiState = 'stunned';
          t.stunTimer = 6.8;
          t.speed = 0;
          this.audio.playMetalBump(0.95);
          this.audio.playSteamVent(0.7);
          this.showToast(`STUNNED! ${t.genome.name} slammed into cover — ROPE IT NOW [SPACE]!`);
        } else {
          t.targetYaw =
            Math.atan2(wildStatic.hitNormalX, wildStatic.hitNormalZ) + (Math.random() - 0.5) * 0.65;
          t.aiTimer = Math.max(t.aiTimer, 1.2);
        }
      }

      t.y = getTerrainHeight(t.x, t.z);
      this.alignEntityToTerrain(
        t.visual.root,
        t.x,
        t.z,
        t.yaw,
        t.genome.stats.cliffGrip >= 60 ? 0.9 : 0.65,
        dt,
        t.genome.scale,
        t.visual.tenderGroup,
      );
      t.visual.updateAnimation(dt, t.speed * cosGrade * climbDrag, t.turnRate);
      this.emitTrainSteam(t, dt);
    }

    // Solid pairwise separation between wild locomotives so herds never ghost through each other!
    for (let i = 0; i < this.wildTrains.length; i++) {
      const a = this.wildTrains[i]!;
      for (let j = i + 1; j < this.wildTrains.length; j++) {
        const b = this.wildTrains[j]!;
        if (a.syncedByServer && b.syncedByServer) continue;
        const pair = resolveDynamicPair(
          {
            x: a.x,
            z: a.z,
            yaw: a.yaw,
            radius: 1.36 * a.genome.scale,
            halfLength: 2.3 * a.genome.scale,
            mass: a.syncedByServer ? 999 : a.genome.scale ** 3 * 12,
          },
          {
            x: b.x,
            z: b.z,
            yaw: b.yaw,
            radius: 1.36 * b.genome.scale,
            halfLength: 2.3 * b.genome.scale,
            mass: b.syncedByServer ? 999 : b.genome.scale ** 3 * 12,
          },
        );
        if (pair.hit) {
          if (!a.syncedByServer) {
            a.x = this.clampWorld(a.x + pair.pushAx);
            a.z = this.clampWorld(a.z + pair.pushAz);
          }
          if (!b.syncedByServer) {
            b.x = this.clampWorld(b.x + pair.pushBx);
            b.z = this.clampWorld(b.z + pair.pushBz);
          }
        }
      }
    }
  }

  private emitTrainSteam(t: WildTrainEntity, dt: number): void {
    const isSurging = this.lassoTargetId === t.id && t.rodeoPhase === 'surging';
    t.steamTimer += dt * (t.isGiant ? 6.0 : isSurging ? 8.2 : t.aiState === 'roped' ? 6.2 : 3.8);
    if (t.steamTimer >= 1) {
      t.steamTimer -= 1;
      const tip = t.visual.getWorldSmokestackTip(this.tmpVecA);
      this.particles.emit(
        isSurging ? 'surge' : 'steam',
        tip.x + (Math.random() - 0.5) * 0.2,
        tip.y + 0.1,
        tip.z + (Math.random() - 0.5) * 0.2,
        -Math.sin(t.yaw) * Math.min(4.0, t.speed * 0.12) + (Math.random() - 0.5) * 0.65,
        (t.isGiant ? 5.2 : isSurging ? 4.8 : 3.8) + Math.random() * 0.7,
        -Math.cos(t.yaw) * Math.min(4.0, t.speed * 0.12) + (Math.random() - 0.5) * 0.65,
        t.genome.scale * (isSurging ? 1.05 : t.aiState === 'roped' ? 0.92 : 0.72),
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
        t.genome.scale * 0.85,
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
          0.65,
          dt,
          rp.mountVisual.root.scale.x || 1,
          rp.mountVisual.tenderGroup,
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

    const dx = this.mountX - FAIR_OVAL.cx;
    const dz = this.mountZ - FAIR_OVAL.cz;
    const curAngle = Math.atan2(dz / FAIR_OVAL.rz, dx / FAIR_OVAL.rx);
    let deltaAng = curAngle - this.playerRacePrevAngle;
    while (deltaAng > Math.PI) deltaAng -= Math.PI * 2;
    while (deltaAng < -Math.PI) deltaAng += Math.PI * 2;
    this.playerRacePrevAngle = curAngle;

    const rOuterX = FAIR_OVAL.rx + FAIR_OVAL.halfWidth - 1.5;
    const rOuterZ = FAIR_OVAL.rz + FAIR_OVAL.halfWidth - 1.5;
    const normOuter = Math.hypot(dx / rOuterX, dz / rOuterZ);
    if (normOuter > 1.0) {
      this.mountX = FAIR_OVAL.cx + dx / normOuter;
      this.mountZ = FAIR_OVAL.cz + dz / normOuter;
      this.mountSpeed *= 0.92;
    }
    const rInnerX = FAIR_OVAL.rx - FAIR_OVAL.halfWidth + 1.5;
    const rInnerZ = FAIR_OVAL.rz - FAIR_OVAL.halfWidth + 1.5;
    const normInner = Math.hypot(dx / rInnerX, dz / rInnerZ);
    if (normInner < 1.0 && normInner > 0.01) {
      this.mountX = FAIR_OVAL.cx + dx / normInner;
      this.mountZ = FAIR_OVAL.cz + dz / normInner;
      this.mountSpeed *= 0.92;
    }

    this.playerRaceProgress += deltaAng;
    const lapNow = Math.max(
      1,
      Math.min(this.raceState.totalLaps, Math.floor(this.playerRaceProgress / (Math.PI * 2)) + 1),
    );
    this.raceState.lap = lapNow;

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
      this.alignEntityToTerrain(
        r.visual.root,
        x,
        z,
        yaw,
        0.55,
        dt,
        r.visual.root.scale.x || 1,
        r.visual.tenderGroup,
      );
      r.visual.updateAnimation(dt, r.speed, 0.25);

      r.steamTimer += dt * 4.5;
      if (r.steamTimer >= 1) {
        r.steamTimer -= 1;
        const tip = r.visual.getWorldSmokestackTip(this.tmpVecA);
        this.particles.emit('steam', tip.x, tip.y, tip.z, 0, 2.5, 0, 0.85);
        this.particles.emit(
          'dust',
          x,
          getTerrainHeight(x, z) + 0.2,
          z,
          (Math.random() - 0.5) * 2,
          0.8,
          (Math.random() - 0.5) * 2,
          0.9,
        );
      }
    }

    let ahead = 0;
    for (const r of this.fairRacers) {
      if (r.totalProgress > this.playerRaceProgress) ahead++;
    }
    this.raceState.place = ahead + 1;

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
        6.0,
      );
    }
  }

  private updateLassoVisuals(dt: number): void {
    const range = this.getEffectiveLassoRange();
    const highlighted =
      (this.lassoTargetId && this.wildTrains.find((w) => w.id === this.lassoTargetId)) ||
      this.findNearestWildTrain(range);

    if (highlighted) {
      this.lassoTargetRing.visible = true;
      const rScale = highlighted.genome.scale * 1.45;
      this.lassoTargetRing.scale.setScalar(rScale);
      this.lassoTargetRing.position.set(highlighted.x, highlighted.y + 0.22, highlighted.z);
      this.lassoTargetRing.rotation.z += dt * 1.4;
      const mat = this.lassoTargetRing.material as THREE.MeshBasicMaterial;
      if (highlighted.stunTimer > 0) {
        mat.color.set('#59e3d8');
      } else if (this.lassoTargetId === highlighted.id) {
        mat.color.set(highlighted.rodeoPhase === 'surging' ? '#ff4d2e' : '#58d68d');
      } else {
        mat.color.set('#f2c155');
      }

      // Shrinking golden skill-shot timing ring while holding Space/Click!
      if (this.lassoWinding && !this.lassoTargetId) {
        this.lassoAimRing.visible = true;
        const shrink = 2.6 - this.lassoWindCharge * 1.65; // hits 1.41 right at sweet spot 0.72!
        this.lassoAimRing.scale.setScalar(rScale * shrink);
        this.lassoAimRing.position.set(highlighted.x, highlighted.y + 0.28, highlighted.z);
        const aimMat = this.lassoAimRing.material as THREE.MeshBasicMaterial;
        const inSweet = Math.abs(this.lassoWindCharge - 0.72) <= 0.19;
        aimMat.color.set(inSweet ? '#72f0a8' : '#fff0b8');
      } else {
        this.lassoAimRing.visible = false;
      }
    } else {
      this.lassoTargetRing.visible = false;
      this.lassoAimRing.visible = false;
    }
  }

  private updateCamera(dt: number): void {
    const effectiveMode: CameraMode =
      this.cameraMode === 'auto' ? (this.mounted ? 'follow' : 'topdown') : this.cameraMode;

    const ropedGiant =
      !this.mounted && this.lassoTargetId
        ? (this.wildTrains.find((w) => w.id === this.lassoTargetId && w.isGiant) ?? null)
        : null;

    const focusX = ropedGiant
      ? (this.playerX + ropedGiant.x * 2) / 3
      : this.mounted
        ? this.mountX
        : this.playerX;
    const focusY = ropedGiant ? ropedGiant.y + 2 : this.mounted ? this.mountY : this.playerY;
    const focusZ = ropedGiant
      ? (this.playerZ + ropedGiant.z * 2) / 3
      : this.mounted
        ? this.mountZ
        : this.playerZ;
    const mountScale = this.mounted ? this.stable[this.activeMountIndex]!.scale : 1.0;

    const desiredPos = this.tmpDesiredPos;
    const desiredLook = this.tmpDesiredLook.set(focusX, focusY + 1.8 * mountScale, focusZ);

    if (effectiveMode === 'topdown') {
      const giantZoom = ropedGiant ? 1.6 : 1.0;
      const z = this.cameraZoom * giantZoom;
      desiredPos.set(focusX, focusY + 34 * z, focusZ + 26 * z);
    } else if (effectiveMode === 'cinematic') {
      const sideX = Math.cos(this.mountYaw) * (18 * mountScale * this.cameraZoom);
      const sideZ = -Math.sin(this.mountYaw) * (18 * mountScale * this.cameraZoom);
      desiredPos.set(focusX + sideX, focusY + 5.2 * mountScale, focusZ + sideZ);
    } else {
      const backDist = (13 + mountScale * 9.5) * this.cameraZoom;
      const height = (6.8 + mountScale * 4.8) * this.cameraZoom;
      desiredPos.set(
        focusX - Math.sin(this.mountYaw) * backDist,
        focusY + height,
        focusZ - Math.cos(this.mountYaw) * backDist,
      );
      desiredLook.set(
        focusX + Math.sin(this.mountYaw) * 6,
        focusY + 2.2 * mountScale,
        focusZ + Math.cos(this.mountYaw) * 6,
      );
    }

    const camGround = getTerrainHeight(desiredPos.x, desiredPos.z);
    if (desiredPos.y < camGround + 2.4) {
      desiredPos.y = camGround + 2.4;
    }

    this.camPos.lerp(desiredPos, Math.min(1, dt * 6.5));
    this.camLook.lerp(desiredLook, Math.min(1, dt * 9.0));

    // Tactile speed FOV breathing & impact shake!
    const speedNorm = this.mounted ? Math.min(1, Math.abs(this.mountSpeed) / 30) : 0;
    const targetFov = 50 + speedNorm * 6.5 + (this.mountBoostTimer > 0 ? 3.5 : 0);
    if (Math.abs(targetFov - this.currentFov) > 0.05) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 5.5);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.camPos);
    if (this.camShake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.camShake * 1.1;
      this.camera.position.y += (Math.random() - 0.5) * this.camShake * 0.85;
    }
    this.camera.lookAt(this.camLook);

    // Keep shadow map frustum centered around active gameplay across the 1.5km frontier!
    this.sunLight.target.position.set(focusX, focusY, focusZ);
    this.sunLight.position.set(
      focusX + this.sunOffset.x,
      focusY + this.sunOffset.y,
      focusZ + this.sunOffset.z,
    );
    this.env.update(this.elapsed, this.camera.position);
  }

  /**
   * 4-Point Wheelbase Terrain Grounding + Exponential Slerp Damping + Articulated Coal Tender Pitch:
   * Samples terrain across front/rear drivers and left/right rails instead of a noisy 1m single point,
   * clamps roll tightly so trains never tip sideways like spiders on cliff walls, smooths orientation & elevation,
   * and pitches the articulated tender around its drawbar hitch so it hugs mountain grades seamlessly!
   */
  private alignEntityToTerrain(
    obj: THREE.Object3D,
    x: number,
    z: number,
    yaw: number,
    tiltBlend: number,
    dt = 0,
    scale = 1,
    tenderGroup?: THREE.Group | null,
  ): void {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const halfLen = 2.5 * scale;
    const halfTrack = 1.05 * scale;

    const hC = getTerrainHeight(x, z);
    const hF = getTerrainHeight(x + fwdX * halfLen, z + fwdZ * halfLen);
    const hB = getTerrainHeight(x - fwdX * halfLen, z - fwdZ * halfLen);
    const hR = getTerrainHeight(x + rightX * halfTrack, z + rightZ * halfTrack);
    const hL = getTerrainHeight(x - rightX * halfTrack, z - rightZ * halfTrack);

    const chordY = (hF + hB) * 0.5;
    const ridgeLift = Math.max(0, hC - chordY) * 0.35;
    const targetY = hC * 0.5 + chordY * 0.5 + ridgeLift;

    if (dt > 0) {
      const yAlpha = 1 - Math.exp(-dt * 18);
      obj.position.set(x, obj.position.y + (targetY - obj.position.y) * yAlpha, z);
    } else {
      obj.position.set(x, targetY, z);
    }

    const rawPitch = -Math.atan2(hF - hB, halfLen * 2);
    const rawRoll = Math.atan2(hR - hL, halfTrack * 2);
    const pitch = Math.max(-0.72, Math.min(0.72, rawPitch * tiltBlend));
    const roll = Math.max(-0.28, Math.min(0.28, rawRoll * tiltBlend * 0.62));

    this.tmpEuler.set(pitch, yaw, roll, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    if (dt > 0) {
      obj.quaternion.slerp(this.tmpQuat, 1 - Math.exp(-dt * 9.5));
    } else {
      obj.quaternion.copy(this.tmpQuat);
    }

    if (tenderGroup) {
      const hitchDist = 3.2 * scale;
      const rearDist = 6.4 * scale;
      const hHitch = getTerrainHeight(x - fwdX * hitchDist, z - fwdZ * hitchDist);
      const hTenderRear = getTerrainHeight(x - fwdX * rearDist, z - fwdZ * rearDist);
      const tenderWorldPitch = -Math.atan2(hHitch - hTenderRear, rearDist - hitchDist) * tiltBlend;
      const targetRelPitch = Math.max(-0.38, Math.min(0.38, tenderWorldPitch - pitch));
      tenderGroup.rotation.order = 'YXZ';
      if (dt > 0) {
        tenderGroup.rotation.x += (targetRelPitch - tenderGroup.rotation.x) * (1 - Math.exp(-dt * 10));
      } else {
        tenderGroup.rotation.x = targetRelPitch;
      }
    }
  }

  private findNearestWildTrain(maxDist: number): WildTrainEntity | null {
    const px = this.mounted ? this.mountX : this.playerX;
    const pz = this.mounted ? this.mountZ : this.playerZ;
    let best: WildTrainEntity | null = null;
    let bestD = maxDist;
    for (const t of this.wildTrains) {
      const d = Math.hypot(t.x - px, t.z - pz) - t.genome.scale * 2.2;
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
    const waterNow = isInWater(px, pz);

    const nearestWild = this.findNearestWildTrain(44);
    const ropedTrain = this.lassoTargetId
      ? (this.wildTrains.find((w) => w.id === this.lassoTargetId) ?? null)
      : null;
    const nearbyGiant =
      (ropedTrain?.isGiant ? ropedTrain : null) ||
      this.wildTrains.find((w) => w.isGiant && Math.hypot(w.x - px, w.z - pz) < 96) ||
      null;

    // Horizon Compass Heading & Landmark/Hunt Directional Pips!
    const camFwd = this.camera.getWorldDirection(this.tmpVecA);
    // 0° = North (-Z), 90° = East (+X), 180° = South (+Z), 270° = West (-X)
    const camHeadingRad = Math.atan2(camFwd.x, -camFwd.z);
    const headingDeg = (((camHeadingRad * (180 / Math.PI)) % 360) + 360) % 360;

    const makePip = (
      id: string,
      label: string,
      kind: CompassPip['kind'],
      tx: number,
      tz: number,
    ): CompassPip => {
      const targetAngle = Math.atan2(tx - px, -(tz - pz));
      let rel = ((targetAngle - camHeadingRad) * (180 / Math.PI)) % 360;
      if (rel > 180) rel -= 360;
      if (rel < -180) rel += 360;
      return { id, label, kind, bearingDeg: Math.round(rel), dist: Math.round(Math.hypot(tx - px, tz - pz)) };
    };

    const compassPips: CompassPip[] = [
      makePip('ranch', 'RANCH', 'ranch', LANDMARKS.ranchCorral.x, LANDMARKS.ranchCorral.z),
      makePip('river', 'FORD', 'river', LANDMARKS.riverFord.x, LANDMARKS.riverFord.z),
      makePip('gorge', 'GORGE', 'gorge', LANDMARKS.predatorFlats.x, LANDMARKS.predatorFlats.z),
      makePip('mesa', 'ECHO MESA', 'mesa', LANDMARKS.cliffMesa.x, LANDMARKS.cliffMesa.z),
      makePip('fair', 'FAIR', 'fair', FAIR_OVAL.cx, FAIR_OVAL.cz),
    ];
    const huntTarget = ropedTrain ?? nearestWild ?? nearbyGiant;
    if (huntTarget) {
      compassPips.push(makePip('hunt', huntTarget.genome.name, 'hunt', huntTarget.x, huntTarget.z));
    }

    const focusWild = ropedTrain ?? nearestWild;
    let targetHint: string | null = null;
    if (focusWild) {
      if (focusWild.stunTimer > 0) {
        targetHint = 'STUNNED — ROPE & BRAKE [S] NOW FOR 2.2x BREAK SPEED!';
      } else if (focusWild.genome.breed === 'streamliner') {
        targetHint = 'APEX PREDATOR — Bait its charge into a canyon wall or boulder to STUN!';
      } else if (focusWild.genome.breed === 'climber') {
        targetHint = 'MESA CLIMBER — Ring Brass Bell [H] to lure it off Echo Mesa!';
      } else if (focusWild.isGiant) {
        targetHint = 'GIANT LEVIATHAN — Press [P] to rally a 12-Wrangler Posse!';
      } else {
        targetHint = 'HOLD [SPACE / CLICK] & RELEASE ON THE GOLDEN RING TO ROPE AT SPEED!';
      }
    }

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
      inWater: waterNow,
      refillingWater: this.mounted && waterNow && this.boilerWater < 99.5,
      boilerCoal: Math.round(this.boilerCoal),
      boilerWater: Math.round(this.boilerWater),
      boilerPressure: Math.round(this.boilerPressure),
      inSweetSpot: this.boilerPressure >= 68 && this.boilerPressure <= 95,
      drifting: this.drifting,
      driftCharge: this.driftCharge,
      airborne: this.mountAirborne,
      lowFuel: this.boilerCoal < 15 || this.boilerWater < 15,
      lassoTier: this.lassoTier,
      boilerTier: this.boilerTier,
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
            breed: nearestWild.genome.breed,
            isGiant: nearestWild.isGiant,
            stunned: nearestWild.stunTimer > 0,
            dist: Math.round(Math.hypot(nearestWild.x - px, nearestWild.z - pz)),
          }
        : null,
      lasso: {
        active: ropedTrain !== null,
        windingUp: this.lassoWinding,
        windCharge: this.lassoWindCharge,
        inSweetSpot: Math.abs(this.lassoWindCharge - 0.72) <= 0.19,
        canLassoMounted:
          this.mounted && !ropedTrain && this.findNearestWildTrain(this.getEffectiveLassoRange()) !== null,
        targetId: ropedTrain?.id ?? null,
        targetName: ropedTrain?.genome.name ?? null,
        targetSpecies: ropedTrain?.genome.speciesTitle ?? null,
        targetIsGiant: ropedTrain?.isGiant ?? false,
        targetStunned: (ropedTrain?.stunTimer ?? 0) > 0,
        targetHint,
        tameProgress: Math.round(ropedTrain?.tameProgress ?? 0),
        tension: this.lassoTension,
        phase: ropedTrain?.rodeoPhase ?? 'cooling',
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
      qualityTier: this.quality.tier,
      coords: { x: Math.round(px), z: Math.round(pz) },
      headingDeg: Math.round(headingDeg),
      compassPips,
      wildCounts: counts,
      coalVeinsAvailable: this.worldProps.getAvailableCoalVeins().length,
    };
  }

  private pushHudSnapshot(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }

  private exposeDebugApi(): void {
    (window as unknown as Record<string, unknown>).__IRON_HORSES__ = {
      getSnapshot: () => this.getHudSnapshot(),
      warpToLandmark: (k: 'prairie' | 'river' | 'cliffs' | 'giants' | 'fair' | 'ranch') =>
        this.warpToLandmark(k),
      rallyPosse: () => this.rallyPosseOnNearbyGiant(),
      startRace: () => this.startCountyFairRace(),
      crossBreed: (a: number, b: number, name?: string) => this.crossBreed(a, b, name),
      buyUpgrade: (kind: 'lasso' | 'boiler') => this.buyUpgrade(kind),
      toggleMount: () => this.toggleMount(),
      selectMount: (i: number) => this.selectMount(i),
      cycleCamera: () => this.cycleCameraMode(),
      setQuality: (tier: QualityTier) => this.setQualityTier(tier),
      cycleQuality: () => this.cycleQualityTier(),
      getRenderStats: () => ({
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      }),
      getColliderCount: () => this.worldProps.collision.getColliderCount(),
      hasStudioModels: () =>
        Boolean(
          getStudioModelClone('cowboy') &&
            getStudioModelClone('loco_classic') &&
            getStudioModelClone('loco_streamliner') &&
            getStudioModelClone('ranch_barn') &&
            getStudioModelClone('water_tower') &&
            getStudioModelClone('saguaro_cactus') &&
            getStudioModelClone('sandstone_arch') &&
            getStudioModelClone('mesa_boulder') &&
            getStudioModelClone('desert_bush') &&
            getStudioModelClone('wood_crate') &&
            getStudioModelClone('signpost') &&
            getStudioModelClone('juniper_tree') &&
            getStudioModelClone('hay_bale') &&
            getStudioModelClone('water_trough') &&
            getStudioModelClone('cliff_outcrop') &&
            getStudioModelClone('telegraph_pole') &&
            getStudioModelClone('tumbleweed'),
        ),
      setCameraZoom: (zoom: number) => {
        this.cameraZoom = Math.max(0.28, Math.min(2.1, zoom));
      },
      teleportForTest: (x: number, z: number, yaw = 0, mounted = false) => {
        this.mounted = mounted;
        if (mounted) {
          this.mountX = x;
          this.mountZ = z;
          this.mountYaw = yaw;
          this.mountSpeed = 0;
          this.mountY = getTerrainHeight(x, z);
          this.playerX = x;
          this.playerZ = z;
        } else {
          this.playerX = x;
          this.playerZ = z;
          this.playerYaw = yaw;
          this.playerSpeed = 0;
          this.playerY = getTerrainHeight(x, z);
        }
        const y = getTerrainHeight(x, z);
        this.camLook.set(x, y + 2, z);
        this.camPos.set(x - Math.sin(yaw) * 18, y + (mounted ? 9 : 16), z - Math.cos(yaw) * 18);
      },
      getWildTrains: () =>
        this.wildTrains.map((w) => ({
          id: w.id,
          name: w.genome.name,
          breed: w.genome.breed,
          x: Math.round(w.x),
          z: Math.round(w.z),
          tameProgress: Math.round(w.tameProgress),
          phase: w.rodeoPhase,
        })),
      getCoalVeins: () => this.worldProps.getAvailableCoalVeins(),
      getCameraForwardXZ: () => {
        const d = this.camera.getWorldDirection(new THREE.Vector3());
        const l = Math.hypot(d.x, d.z) || 1;
        return { x: d.x / l, z: d.z / l };
      },
      setCameraMode: (mode: CameraMode) => {
        this.cameraMode = mode;
      },
      moveNearWild: (breed: BreedId) => {
        const t = this.wildTrains.find((w) => w.genome.breed === breed);
        if (!t) return false;
        this.mounted = false;
        this.playerX = t.x + 9;
        this.playerZ = t.z + 9;
        this.playerY = getTerrainHeight(this.playerX, this.playerZ);
        return true;
      },
      moveToCoalVein: (summit = false) => {
        const veins = this.worldProps.getAvailableCoalVeins();
        const v = veins.find((c) => c.isSummitApex === summit) ?? veins[0];
        if (!v) return false;
        if (this.mounted) {
          this.mountX = v.x;
          this.mountZ = v.z;
          this.mountY = getTerrainHeight(v.x, v.z);
        } else {
          this.playerX = v.x;
          this.playerZ = v.z;
          this.playerY = getTerrainHeight(v.x, v.z);
        }
        return true;
      },
      drainBoilerForTest: () => {
        this.boilerCoal = 40;
        this.boilerWater = 40;
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    if (this.yieldTimer !== null) {
      window.clearTimeout(this.yieldTimer);
      this.yieldTimer = null;
    }
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('mousedown', this.onPointerDown);
    window.removeEventListener('mouseup', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.audio.dispose();
    this.grassField.dispose(this.scene);
    this.heightMapTex.dispose();
    this.post.dispose();
    this.net.dispose();
    this.renderer.dispose();
  }
}
