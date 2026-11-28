import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';

/**
 * Handcrafted Redrock Valley Vertical Slice (880m × 880m sculpted Western basin):
 * Every landmark sits within 12–25 seconds of thrilling riding, linked by worn red-dirt trails,
 * framed by towering Monument Valley mesas, canyon jump ramps, and a sunlit turquoise river ford!
 */
export const WORLD_HALF_SIZE = 440;
export const WATER_LEVEL = 0.0;

export const LANDMARKS = {
  spawn: new THREE.Vector3(0, 0, 72),
  // Elevated level plateau safely 90m east of the river so the Ranch Barn & Corral NEVER hang over a bank!
  ranchCorral: new THREE.Vector3(-22, 0, 134),
  riverFord: new THREE.Vector3(-148, 0, 15),
  giantBasin: new THREE.Vector3(-166, 0, -142),
  cliffMesa: new THREE.Vector3(36, 0, -215),
  westButte: new THREE.Vector3(-295, 0, -55),
  predatorFlats: new THREE.Vector3(146, 0, -35),
  fairCenter: new THREE.Vector3(178, 0, 148),
} as const;

export const FAIR_OVAL = {
  cx: LANDMARKS.fairCenter.x,
  cz: LANDMARKS.fairCenter.z,
  rx: 56,
  rz: 34,
  halfWidth: 11.5,
} as const;

/** Natural earthen canyon jump ramps integrated directly into the valley terrain! */
export interface JumpRampSpec {
  id: string;
  x: number;
  z: number;
  yaw: number; // Launch direction (+Z in ramp local space)
  width: number;
  length: number;
  height: number;
}

export const JUMP_RAMPS: readonly JumpRampSpec[] = [
  // Painted Gorge Launch Ramp — hurls you across the red-rock wash toward the Streamliner loop!
  { id: 'ramp-gorge', x: 112, z: -4, yaw: 0.62, width: 11.5, length: 18, height: 3.4 },
  // Sunlit River Bend Leap — natural sandstone embankment overlooking the shallow ford!
  { id: 'ramp-river', x: -96, z: 34, yaw: -1.25, width: 10.5, length: 16, height: 2.9 },
];

export type BiomeType = 'river' | 'prairie' | 'mesa' | 'savanna' | 'fairgrounds' | 'ranch';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function getRiverCenterX(z: number): number {
  return -148 + Math.sin(z * 0.0105) * 32 + Math.cos(z * 0.0052 + 0.6) * 18;
}

export function getRiverHalfWidth(z: number): number {
  const basinWiden = Math.exp(-(((z + 142) / 72) ** 2)) * 22;
  return 20 + basinWiden;
}

/** Smooth 14m-wide cog-railway switchback shelf carved up Echo Mesa's SE->E->NE flank onto the flat summit! */
export const ECHO_MESA_SWITCHBACK: readonly (readonly [number, number, number])[] = [
  [36, -144, 5.2],
  [64, -152, 11.2],
  [92, -172, 20.0],
  [104, -196, 29.2],
  [100, -222, 38.2],
  [80, -242, 46.2],
  [50, -244, 50.2],
  [36, -228, 51.0],
];

/** Complete scenic Echo Mesa switchback + summit tableland patrol waypoints for Cog Climbers! */
export const ECHO_MESA_PATROL_LOOP: readonly (readonly [number, number])[] = [
  [36, -144],
  [64, -152],
  [92, -172],
  [104, -196],
  [100, -222],
  [80, -242],
  [50, -244],
  [36, -228],
  [12, -216],
  [34, -200],
  [58, -214],
];

// Handcrafted dusty frontier trails connecting every valley landmark cleanly (guides player sightlines!)
const FRONTIER_TRAILS: readonly (readonly [number, number])[][] = [
  // 1. Homestead Road: Ranch -> Spawn -> Meadow Crossroads -> River Arch -> River Ford
  [
    [-22, 114],
    [-12, 94],
    [0, 72],
    [6, 18],
    [-45, 16],
    [-92, 16],
    [-148, 15],
  ],
  // 2. Painted Gorge Chase Loop: Crossroads -> Gorge Ramp -> Streamliner Canyon -> North Meadow
  [
    [6, 18],
    [56, 12],
    [108, -2],
    [146, -34],
    [152, -84],
    [98, -104],
    [34, -84],
    [6, 18],
  ],
  // 3. Echo Mesa Approach Trail & Carved Cog-Railway Switchback Grade -> Summit Plateau!
  [
    [34, -84],
    [36, -135],
    [36, -144],
    [64, -152],
    [92, -172],
    [104, -196],
    [100, -222],
    [80, -242],
    [50, -244],
    [36, -228],
  ],
  // 4. County Fair Road: Spawn -> East Valley -> Fairgrounds West Gate
  [
    [0, 72],
    [48, 108],
    [98, 146],
    [122, 148],
  ],
];

function distPointToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-5) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

/**
 * Returns 0..1 worn red-dirt frontier trail weight (1.0 on road centerline, 0 outside ~7.5m road width).
 * Used by both terrain shading (warm sun-baked terracotta roads) and GPU grass masking (zero grass on trails!).
 */
export function getTrailFactor(x: number, z: number): number {
  let minDistSq = 999999;
  for (let t = 0; t < FRONTIER_TRAILS.length; t++) {
    const poly = FRONTIER_TRAILS[t]!;
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i]!;
      const b = poly[i + 1]!;
      const dSq = distPointToSegmentSq(x, z, a[0], a[1], b[0], b[1]);
      if (dSq < minDistSq) minDistSq = dSq;
    }
  }
  const dist = Math.sqrt(minDistSq);
  return 1 - smoothstep(3.6, 8.2, dist);
}

function hash2D(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.04;
    amp *= 0.5;
  }
  return v;
}

/**
 * Iconic Monument Valley sandstone mesa profile:
 * - Sloped talus scree apron around base
 * - Steep fluted terraced sandstone cliff walls (climbable by Cog Climbers!)
 * - Crisp flat-topped tableland summit plateau
 */
function monumentMesa(
  x: number,
  z: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  height: number,
): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  const ang = Math.atan2(dz, dx);
  const fluting = Math.sin(ang * 10 + fbm(x * 0.018, z * 0.018) * 2.2) * 0.042;
  const warp = fbm(x * 0.014, z * 0.014) * 0.13 + fluting;
  const dist = Math.hypot(dx, dz) + warp;
  if (dist >= 1.38) return 0;

  const apron = (1 - smoothstep(0.84, 1.36, dist)) * 0.22;
  const cliffRaw = 1 - smoothstep(0.48, 0.92, dist);
  const terraces = 5;
  const stepBase = Math.floor(cliffRaw * terraces) / terraces;
  const stepFrac = (cliffRaw * terraces) % 1;
  const terraced = stepBase + smoothstep(0.08, 0.92, stepFrac) / terraces;
  const cliff = (cliffRaw * 0.56 + terraced * 0.44) * 0.78;
  const plateauNoise = dist < 0.52 ? fbm(x * 0.025, z * 0.025) * 0.55 : 0;

  return (apron + cliff) * height + plateauNoise;
}

/** Smoothly carves the 14m-wide Echo Mesa cog-railway switchback shelf into the mesa flank (zero side-cliff roll!). */
function blendEchoMesaSwitchback(x: number, z: number, baseH: number): number {
  if (x < 16 || x > 124 || z > -124 || z < -264) return baseH;
  let bestDistSq = 999999;
  let bestTargetH = baseH;
  let bestProgress = 0;
  const segCount = ECHO_MESA_SWITCHBACK.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = ECHO_MESA_SWITCHBACK[i]!;
    const b = ECHO_MESA_SWITCHBACK[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-5 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / lenSq)) : 0;
    const cx = a[0] + dx * t;
    const cz = a[1] + dz * t;
    const dSq = (x - cx) ** 2 + (z - cz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestTargetH = a[2] + (b[2] - a[2]) * t;
      bestProgress = (i + t) / segCount;
    }
  }
  const dist = Math.sqrt(bestDistSq);
  if (dist >= 17.5) return baseH;
  const endFade = smoothstep(0.0, 0.06, bestProgress) * (1 - smoothstep(0.94, 1.0, bestProgress));
  const roadBlend = (1 - smoothstep(6.2, 17.5, dist)) * endFade;
  return baseH * (1 - roadBlend) + bestTargetH * roadBlend;
}

function getJumpRampElevation(x: number, z: number): number {
  let boost = 0;
  for (let i = 0; i < JUMP_RAMPS.length; i++) {
    const r = JUMP_RAMPS[i]!;
    const relX = x - r.x;
    const relZ = z - r.z;
    const cosY = Math.cos(r.yaw);
    const sinY = Math.sin(r.yaw);
    // Transform into ramp local space (+Z = launch direction)
    const lx = relX * cosY - relZ * sinY;
    const lz = relX * sinY + relZ * cosY;
    const hw = r.width * 0.5;
    const hl = r.length * 0.5;
    if (Math.abs(lx) > hw + 3 || Math.abs(lz) > hl + 3) continue;

    const sideMask = 1 - smoothstep(hw * 0.65, hw + 2.5, Math.abs(lx));
    // Smooth upward incline from -hl to +hl*0.55, then crisp dropoff off the lip at +hl!
    const u = (lz + hl) / r.length; // 0..1 along ramp
    let prof = 0;
    if (u > 0 && u < 0.72) {
      prof = smoothstep(0, 0.72, u) ** 1.15;
    } else if (u >= 0.72 && u < 1.08) {
      prof = 1 - smoothstep(0.72, 1.08, u);
    }
    boost = Math.max(boost, prof * sideMask * r.height);
  }
  return boost;
}

export function getTerrainHeight(x: number, z: number): number {
  // Gently rolling sunlit Redrock Valley meadow floor
  let h = 3.0 + fbm(x * 0.0065, z * 0.0065) * 3.4 + fbm(x * 0.022, z * 0.022) * 0.45;

  // Smooth flat clearing around Spawn & Meadow Crossroads
  const spawnDist = Math.hypot(x - LANDMARKS.spawn.x, z - LANDMARKS.spawn.z);
  const spawnFlat = 1 - smoothstep(32, 85, spawnDist);
  h = h * (1 - spawnFlat * 0.6) + 2.9 * (spawnFlat * 0.6);

  // Flat packed-earth homestead plateau covering BOTH Iron Horse Ranch Barn (-52, 138) AND Corral (-22, 134)!
  const ranchPadDist = Math.hypot(x - (LANDMARKS.ranchCorral.x - 12), z - (LANDMARKS.ranchCorral.z + 2));
  const ranchFlat = 1 - smoothstep(42, 68, ranchPadDist);
  h = h * (1 - ranchFlat) + 2.8 * ranchFlat;

  // Flat County Fairgrounds oval basin in the SE corner
  const fairDx = (x - FAIR_OVAL.cx) / (FAIR_OVAL.rx + 36);
  const fairDz = (z - FAIR_OVAL.cz) / (FAIR_OVAL.rz + 36);
  const fairDist = Math.hypot(fairDx, fairDz);
  const fairFlat = 1 - smoothstep(0.85, 1.32, fairDist);
  h = h * (1 - fairFlat) + 2.9 * fairFlat;

  // Handcrafted Perimeter Monument Valley Mesas & Painted Gorge Walls framing EVERY sightline!
  const echoMesa = monumentMesa(x, z, LANDMARKS.cliffMesa.x, LANDMARKS.cliffMesa.z, 92, 62, 48);
  const westButte = monumentMesa(x, z, LANDMARKS.westButte.x, LANDMARKS.westButte.z, 84, 72, 62);
  const nwSpire = monumentMesa(x, z, -305, -240, 68, 62, 68);
  const neCanyonWall = monumentMesa(x, z, 265, -185, 96, 82, 54);
  const eastGorgeRidge = monumentMesa(x, z, 265, -20, 68, 56, 38);
  const swMesa = monumentMesa(x, z, -270, 265, 95, 76, 52);
  const southRim = monumentMesa(x, z, 30, 345, 120, 68, 44);

  h += Math.max(echoMesa, westButte, nwSpire, neCanyonWall, eastGorgeRidge, swMesa, southRim);

  // Carve smooth 14m-wide Echo Mesa Cog-Railway Switchback Grade up the eastern flank to the summit!
  h = blendEchoMesaSwitchback(x, z, h);

  // Add natural sculpted canyon dirt jump ramps!
  h += getJumpRampElevation(x, z);

  // Carve winding sunlit turquoise river channel along the West side of Redrock Valley
  const riverX = getRiverCenterX(z);
  const riverHalf = getRiverHalfWidth(z);
  const distToRiver = Math.abs(x - riverX);
  if (distToRiver < riverHalf + 24) {
    const bankT = 1 - smoothstep(riverHalf - 3.5, riverHalf + 22, distToRiver);
    const bedDepth = -0.78 + Math.sin(z * 0.035) * 0.07;
    h = h * (1 - bankT) + bedDepth * bankT;
  }

  return h;
}

export function getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const eps = 1.0;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return target.set(hL - hR, 2 * eps, hD - hU).normalize();
}

export function getTerrainSlopeDeg(x: number, z: number): number {
  const n = getTerrainNormal(x, z);
  return Math.acos(Math.max(-1, Math.min(1, n.y))) * (180 / Math.PI);
}

export function isInWater(x: number, z: number): boolean {
  return getTerrainHeight(x, z) < WATER_LEVEL + 0.08;
}

export function getFairOvalTrackDistance(
  x: number,
  z: number,
): {
  signedFromCenterline: number;
  angle: number;
  onTrack: boolean;
} {
  const dx = x - FAIR_OVAL.cx;
  const dz = z - FAIR_OVAL.cz;
  const angle = Math.atan2(dz / FAIR_OVAL.rz, dx / FAIR_OVAL.rx);
  const cx = FAIR_OVAL.cx + Math.cos(angle) * FAIR_OVAL.rx;
  const cz = FAIR_OVAL.cz + Math.sin(angle) * FAIR_OVAL.rz;
  const distFromCenter = Math.hypot(dx, dz);
  const radiusAtAngle = Math.hypot(cx - FAIR_OVAL.cx, cz - FAIR_OVAL.cz);
  const signed = distFromCenter - radiusAtAngle;
  return {
    signedFromCenterline: signed,
    angle,
    onTrack: Math.abs(signed) <= FAIR_OVAL.halfWidth,
  };
}

export function getBiomeAt(x: number, z: number): BiomeType {
  const h = getTerrainHeight(x, z);
  if (h < WATER_LEVEL + 0.18) return 'river';
  if (h > 10.5) return 'mesa';
  const oval = getFairOvalTrackDistance(x, z);
  if (Math.hypot(x - FAIR_OVAL.cx, z - FAIR_OVAL.cz) < 88 || oval.onTrack) return 'fairgrounds';
  if (Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z) < 42) return 'ranch';
  if (x > 90 && z < 45) return 'savanna';
  return 'prairie';
}

/**
 * Generates the Painterly Stylized Western Terrain Mesh (Firewatch × Breath of the Wild):
 * - Warm sunlit golden-ochre meadows & sage pockets (NO muddy olive soup!)
 * - Hand-carved worn terracotta-sand frontier wagon roads connecting every landmark
 * - Packed sandy ranch homestead yard so buildings sit firmly grounded
 * - Sculpted multi-banded coral-terracotta/ochre Monument Valley strata cliffs with cool shadow shift
 * - Sun-warmed sandy turquoise riverbanks & glossy wet shoreline
 */
export function createTerrainMesh(segments = 200, textures?: ProceduralTexturePack): THREE.Mesh {
  const size = WORLD_HALF_SIZE * 2;
  const row = segments + 1;
  const cell = size / segments;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const heights = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const h = getTerrainHeight(pos.getX(i), pos.getZ(i));
    heights[i] = h;
    pos.setY(i, h);
  }

  // Curated Sable × Moebius × BotW warm ochre, golden sage, worn terracotta road, and red-rock palette!
  const colors = new Float32Array(pos.count * 3);
  const dirtMaskArr = new Float32Array(pos.count);
  const cGoldenOchre = new THREE.Color('#c89c52');
  const cSunlitSage = new THREE.Color('#98a654');
  const cLushBank = new THREE.Color('#78984c');
  const cTrailDirt = new THREE.Color('#c27b47');
  const cRanchEarth = new THREE.Color('#bc804d');
  const cFairDirt = new THREE.Color('#c9915b');
  const cWetSand = new THREE.Color('#cfa876');
  const cRiverbed = new THREE.Color('#7a654a');
  const cRedRock = new THREE.Color('#c95a36');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heights[i]!;

    const ix = i % row;
    const iz = Math.floor(i / row);
    const hL = heights[iz * row + Math.max(0, ix - 1)]!;
    const hR = heights[iz * row + Math.min(segments, ix + 1)]!;
    const hD = heights[Math.max(0, iz - 1) * row + ix]!;
    const hU = heights[Math.min(segments, iz + 1) * row + ix]!;
    const gx = (hR - hL) / (2 * cell);
    const gz = (hU - hD) / (2 * cell);
    const ny = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
    const slope = Math.acos(Math.max(-1, Math.min(1, ny))) * (180 / Math.PI);

    const n = fbm(x * 0.022, z * 0.022);
    const oval = getFairOvalTrackDistance(x, z);
    const ranchDist = Math.hypot(x - (LANDMARKS.ranchCorral.x - 10), z - (LANDMARKS.ranchCorral.z + 2));
    const trail = getTrailFactor(x, z);
    let dirtWeight = 0;

    if (y < WATER_LEVEL + 0.16) {
      tmp.copy(cRiverbed).lerp(cWetSand, smoothstep(-0.75, 0.16, y));
      dirtWeight = 1;
    } else if (y > 9.5 || slope > 24) {
      tmp.copy(cRedRock);
    } else if (oval.onTrack) {
      const edgeT = Math.abs(oval.signedFromCenterline) / FAIR_OVAL.halfWidth;
      tmp.copy(cFairDirt).lerp(cGoldenOchre, smoothstep(0.84, 1.0, edgeT));
      dirtWeight = 1 - smoothstep(0.84, 1.0, edgeT);
    } else {
      const gorgeT = smoothstep(75, 165, x);
      const sageMix = clamp01(0.42 + n * 0.48 - gorgeT * 0.32);
      tmp.copy(cGoldenOchre).lerp(cSunlitSage, sageMix * 0.62);

      if (gorgeT > 0.05) {
        tmp.lerp(cTrailDirt, gorgeT * 0.34);
        dirtWeight = Math.max(dirtWeight, gorgeT * 0.45);
      }

      const riverDist = Math.abs(x - getRiverCenterX(z)) - getRiverHalfWidth(z);
      if (riverDist < 22) {
        tmp.lerp(cLushBank, (1 - smoothstep(2.5, 22, Math.max(0, riverDist))) * 0.65);
      }

      if (y < 1.35 && riverDist < 24) {
        const shoreT = (1 - smoothstep(0.16, 1.35, y)) * 0.8;
        tmp.lerp(cWetSand, shoreT);
        dirtWeight = Math.max(dirtWeight, shoreT);
      }

      if (trail > 0.01) {
        tmp.lerp(cTrailDirt, trail * 0.9);
        dirtWeight = Math.max(dirtWeight, trail);
      }

      if (ranchDist < 48) {
        const yardT = (1 - smoothstep(28, 48, ranchDist)) * 0.92;
        tmp.lerp(cRanchEarth, yardT);
        dirtWeight = Math.max(dirtWeight, yardT);
      }

      if (y > 6.6) {
        tmp.lerp(cRedRock, smoothstep(6.6, 9.6, y));
      }
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
    dirtMaskArr[i] = clamp01(dirtWeight);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aDirtMask', new THREE.BufferAttribute(dirtMaskArr, 1));
  geo.computeVertexNormals();

  // Graphic-novel stepped cel-shaded terrain with 3-layer world-space illustrated texture splatting!
  const mat = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: textures?.toonGradient ?? null,
  });

  if (textures) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDirtTex = { value: textures.terrainDirt };
      shader.uniforms.uMeadowTex = { value: textures.terrainMeadow };
      shader.uniforms.uRockTex = { value: textures.terrainRock };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aDirtMask;
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNorm;
           varying float vDirtMask;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
           vDirtMask = aDirtMask;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uDirtTex;
           uniform sampler2D uMeadowTex;
           uniform sampler2D uRockTex;
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNorm;
           varying float vDirtMask;

           float tHash(vec2 p) {
             vec3 p3 = fract(vec3(p.xyx) * 0.1031);
             p3 += dot(p3, p3.yzx + 33.33);
             return fract((p3.x + p3.y) * p3.z);
           }
           float tNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
               mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 wp = vTerrainWorldPos;
           vec3 wn = normalize(vTerrainWorldNorm);
           float slopeMask = smoothstep(0.92, 0.72, wn.y);
           float cliffMask = max(slopeMask, smoothstep(8.2, 11.6, wp.y));

           // Dual-octave world-space illustrated texture sampling (pebbles, dirt cracks, brush meadow, rock ink seams!)
           vec2 uvFine = wp.xz * 0.085;
           vec2 uvMacro = wp.xz * 0.024 + vec2(0.37, 0.71);
           vec3 dirtSample = mix(texture2D(uDirtTex, uvFine).rgb, texture2D(uDirtTex, uvMacro).rgb, 0.34);
           vec3 meadowSample = mix(texture2D(uMeadowTex, uvFine * 0.9).rgb, texture2D(uMeadowTex, uvMacro).rgb, 0.38);

           // Multiply ground tint by illustrated surface detail (re-centered around 1.0 so palette stays luminous!)
           vec3 groundDetail = mix(meadowSample, dirtSample, clamp(vDirtMask, 0.0, 1.0));
           vec3 finalCol = diffuseColor.rgb * (0.48 + groundDetail * 0.82);

           if (cliffMask > 0.005) {
             float warp = tNoise(wp.xz * 0.045) * 2.5;
             float strataCoord = wp.y * 0.62 + warp;
             float bandStepped = smoothstep(0.28, 0.72, sin(strataCoord * 2.0) * 0.5 + 0.5);
             vec2 rockUv = vec2((wp.x + wp.z) * 0.045, wp.y * 0.075);
             vec3 rockTex = texture2D(uRockTex, rockUv).rgb;

             vec3 rockLight = vec3(0.92, 0.56, 0.36);
             vec3 rockMid   = vec3(0.76, 0.34, 0.20);
             vec3 rockCap   = vec3(0.92, 0.68, 0.45);
             vec3 cliffCol = mix(rockMid, rockLight, bandStepped) * (0.55 + rockTex * 0.72);
             float plateauTop = smoothstep(32.0, 42.0, wp.y) * smoothstep(0.88, 0.98, wn.y);
             cliffCol = mix(cliffCol, rockCap * (0.65 + dirtSample * 0.55), plateauTop * 0.78);
             finalCol = mix(finalCol, cliffCol, cliffMask);
           }

           // Sun-baked sandy riverbank ONLY along the actual river corridor!
           float riverX = -148.0 + sin(wp.z * 0.0105) * 32.0 + cos(wp.z * 0.0052 + 0.6) * 18.0;
           float riverCorridor = 1.0 - smoothstep(24.0, 48.0, abs(wp.x - riverX));
           if (wp.y < 1.75 && cliffMask < 0.8 && riverCorridor > 0.01) {
             float sandBand = (1.0 - smoothstep(0.22, 1.65, wp.y)) * (1.0 - cliffMask) * riverCorridor;
             vec3 riverSand = vec3(0.70, 0.56, 0.36) * (0.55 + dirtSample * 0.65);
             finalCol = mix(finalCol, riverSand, sandBand * 0.68);
           }

           diffuseColor.rgb = finalCol;`,
        );
    };
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'FrontierTerrain';
  return mesh;
}

export const HEIGHTMAP_MIN_Y = -4.0;
export const HEIGHTMAP_MAX_Y = 74.0;

/**
 * Bakes the entire Redrock Valley elevation, trail-cleared grass mask & meadow biome factor ONCE at startup
 * into a 512×512 RGBA DataTexture (~1.7m/texel precision — 2x sharper than the old 1.5km map!):
 * - R, G: 16-bit terrain elevation
 * - B: smooth grass eligibility mask (0 on trails, ranch homestead yard, river, fair oval, cliffs!)
 * - A: meadow golden-vs-sage color blend so grass roots match terrain color seamlessly!
 */
export function createTerrainHeightTexture(resolution = 512): THREE.DataTexture {
  const data = new Uint8Array(resolution * resolution * 4);
  const worldSpan = WORLD_HALF_SIZE * 2;
  const invRange = 1 / (HEIGHTMAP_MAX_Y - HEIGHTMAP_MIN_Y);
  const heights = new Float32Array(resolution * resolution);

  for (let iz = 0; iz < resolution; iz++) {
    const wz = -WORLD_HALF_SIZE + (iz / (resolution - 1)) * worldSpan;
    for (let ix = 0; ix < resolution; ix++) {
      const wx = -WORLD_HALF_SIZE + (ix / (resolution - 1)) * worldSpan;
      heights[iz * resolution + ix] = getTerrainHeight(wx, wz);
    }
  }

  const cell = worldSpan / (resolution - 1);
  for (let iz = 0; iz < resolution; iz++) {
    const wz = -WORLD_HALF_SIZE + (iz / (resolution - 1)) * worldSpan;
    const riverCx = getRiverCenterX(wz);
    const riverHalf = getRiverHalfWidth(wz) + 2.8;
    const izD = Math.max(0, iz - 1);
    const izU = Math.min(resolution - 1, iz + 1);

    for (let ix = 0; ix < resolution; ix++) {
      const wx = -WORLD_HALF_SIZE + (ix / (resolution - 1)) * worldSpan;
      const idx = iz * resolution + ix;
      const h = heights[idx]!;

      const hNorm = Math.max(0, Math.min(1, (h - HEIGHTMAP_MIN_Y) * invRange));
      const h16 = Math.round(hNorm * 65535);
      const hi = (h16 >> 8) & 0xff;
      const lo = h16 & 0xff;

      const ixL = Math.max(0, ix - 1);
      const ixR = Math.min(resolution - 1, ix + 1);
      const gx = (heights[iz * resolution + ixR]! - heights[iz * resolution + ixL]!) / (2 * cell);
      const gz = (heights[izU * resolution + ix]! - heights[izD * resolution + ix]!) / (2 * cell);
      const slopeSq = gx * gx + gz * gz;

      let grassWeight = h > WATER_LEVEL + 0.65 && h < 8.0 && slopeSq < 0.13 ? 1.0 : 0.0;
      if (grassWeight > 0 && Math.abs(wx - riverCx) < riverHalf) {
        grassWeight = 0;
      }
      // Clear grass smoothly off all worn red-dirt frontier trails!
      if (grassWeight > 0) {
        const trail = getTrailFactor(wx, wz);
        grassWeight *= 1 - smoothstep(0.18, 0.55, trail);
      }
      // Clear grass off the entire Iron Horse Ranch dusty homestead yard (barn + corral + water tower!)
      if (grassWeight > 0) {
        const distR = Math.hypot(wx - (LANDMARKS.ranchCorral.x - 10), wz - (LANDMARKS.ranchCorral.z + 2));
        if (distR < 46) {
          grassWeight *= smoothstep(30, 46, distR);
        }
      }
      // Clear grass off County Fair dirt oval & grandstands
      if (grassWeight > 0) {
        const dxFair = wx - FAIR_OVAL.cx;
        const dzFair = wz - FAIR_OVAL.cz;
        if (dxFair * dxFair + dzFair * dzFair < 96 * 96) {
          const oval = getFairOvalTrackDistance(wx, wz);
          if (oval.onTrack || dxFair * dxFair + dzFair * dzFair < 52 * 52) {
            grassWeight = 0;
          }
        }
      }

      // Encode meadow golden-vs-sage tint in Alpha so BotW grass roots seamlessly match terrain below!
      const n = fbm(wx * 0.022, wz * 0.022);
      const gorgeT = smoothstep(75, 165, wx);
      const sageMix = clamp01(0.42 + n * 0.48 - gorgeT * 0.32);

      const p = idx * 4;
      data[p] = hi;
      data[p + 1] = lo;
      data[p + 2] = Math.round(clamp01(grassWeight) * 255);
      data[p + 3] = Math.round(sageMix * 255);
    }
  }

  const tex = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
