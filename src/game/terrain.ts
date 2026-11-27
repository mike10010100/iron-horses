import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';

export const WORLD_HALF_SIZE = 750;
export const WATER_LEVEL = 0.0;

export const LANDMARKS = {
  spawn: new THREE.Vector3(0, 0, 40),
  ranchCorral: new THREE.Vector3(-45, 0, 175),
  riverFord: new THREE.Vector3(-215, 0, 40),
  giantBasin: new THREE.Vector3(-248, 0, -205),
  cliffMesa: new THREE.Vector3(70, 0, -345),
  westButte: new THREE.Vector3(-445, 0, -90),
  predatorFlats: new THREE.Vector3(325, 0, -65),
  fairCenter: new THREE.Vector3(290, 0, 265),
} as const;

export const FAIR_OVAL = {
  cx: LANDMARKS.fairCenter.x,
  cz: LANDMARKS.fairCenter.z,
  rx: 68,
  rz: 40,
  halfWidth: 12.0,
} as const;

export type BiomeType = 'river' | 'prairie' | 'mesa' | 'savanna' | 'fairgrounds' | 'ranch';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Grand meandering Western river X centerline across the 1.5km frontier */
export function getRiverCenterX(z: number): number {
  return -218 + Math.sin(z * 0.0065) * 58 + Math.cos(z * 0.0032 + 0.7) * 28;
}

/** Half-width of the river (broad shimmering lagoon in the Giant Basin!) */
export function getRiverHalfWidth(z: number): number {
  const basinWiden = Math.exp(-(((z + 205) / 110) ** 2)) * 32;
  return 24 + basinWiden;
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
 * - Steep fluted terraced sandstone cliffs (climbable by Cog Climbers!)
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
  // Vertical sandstone buttress fluting + organic erosion warp
  const fluting = Math.sin(ang * 11 + fbm(x * 0.015, z * 0.015) * 2.5) * 0.045;
  const warp = fbm(x * 0.012, z * 0.012) * 0.14 + fluting;
  const dist = Math.hypot(dx, dz) + warp;
  if (dist >= 1.38) return 0;

  // 1. Sloped talus scree apron (dist 1.38 -> 0.88)
  const apron = (1 - smoothstep(0.84, 1.36, dist)) * 0.22;

  // 2. Steep stepped Monument Valley cliff walls (dist 0.90 -> 0.52)
  const cliffRaw = 1 - smoothstep(0.5, 0.9, dist);
  const terraces = 5;
  const stepBase = Math.floor(cliffRaw * terraces) / terraces;
  const stepFrac = (cliffRaw * terraces) % 1;
  const terraced = stepBase + smoothstep(0.14, 0.86, stepFrac) / terraces;
  const cliff = (cliffRaw * 0.35 + terraced * 0.65) * 0.78;

  // Subtle rimrock undulation on flat top
  const plateauNoise = dist < 0.52 ? fbm(x * 0.025, z * 0.025) * 0.65 : 0;

  return (apron + cliff) * height + plateauNoise;
}

export function getTerrainHeight(x: number, z: number): number {
  // Vast gently rolling sunlit frontier prairie
  let h = 3.2 + fbm(x * 0.0045, z * 0.0045) * 4.4 + fbm(x * 0.018, z * 0.018) * 0.65;

  // Keep spawn prairie open and pleasant
  const spawnDist = Math.hypot(x - LANDMARKS.spawn.x, z - LANDMARKS.spawn.z);
  const spawnFlat = 1 - smoothstep(45, 115, spawnDist);
  h = h * (1 - spawnFlat * 0.55) + 3.0 * (spawnFlat * 0.55);

  // Flatten Ranch Corral compound smoothly
  const ranchDist = Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z);
  const ranchFlat = 1 - smoothstep(26, 60, ranchDist);
  h = h * (1 - ranchFlat) + 2.8 * ranchFlat;

  // Flatten County Fairgrounds oval & spectator grounds smoothly
  const fairDx = (x - FAIR_OVAL.cx) / (FAIR_OVAL.rx + 42);
  const fairDz = (z - FAIR_OVAL.cz) / (FAIR_OVAL.rz + 42);
  const fairDist = Math.hypot(fairDx, fairDz);
  const fairFlat = 1 - smoothstep(0.85, 1.35, fairDist);
  h = h * (1 - fairFlat) + 2.9 * fairFlat;

  // Monument Valley Red-Rock Mesas & Buttes framing the 1.5km horizon!
  const northMesa = monumentMesa(x, z, 70, -365, 138, 86, 52);
  const westButte = monumentMesa(x, z, -445, -90, 120, 95, 68);
  const westSpire = monumentMesa(x, z, -495, -245, 72, 62, 74);
  const neMesa = monumentMesa(x, z, 395, -350, 128, 88, 54);
  const swButte = monumentMesa(x, z, -360, 345, 110, 82, 56);
  const farEastButte = monumentMesa(x, z, 540, 145, 92, 78, 50);

  h += Math.max(northMesa, westButte, westSpire, neMesa, swButte, farEastButte);

  // Carve grand meandering reflective river channel (shallow fordable riverbed)
  const riverX = getRiverCenterX(z);
  const riverHalf = getRiverHalfWidth(z);
  const distToRiver = Math.abs(x - riverX);
  if (distToRiver < riverHalf + 28) {
    const bankT = 1 - smoothstep(riverHalf - 4, riverHalf + 26, distToRiver);
    const bedDepth = -0.78 + Math.sin(z * 0.03) * 0.08;
    h = h * (1 - bankT) + bedDepth * bankT;
  }

  return h;
}

export function getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const eps = 1.1;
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
  if (h > 11.0) return 'mesa';
  const oval = getFairOvalTrackDistance(x, z);
  if (Math.hypot(x - FAIR_OVAL.cx, z - FAIR_OVAL.cz) < 105 || oval.onTrack) return 'fairgrounds';
  if (Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z) < 42) return 'ranch';
  if (x > 165 && z < 110) return 'savanna';
  return 'prairie';
}

/**
 * Generates the high-resolution textured & vertex-colored 1.5km Western frontier terrain mesh.
 */
export function createTerrainMesh(textures?: ProceduralTexturePack): THREE.Mesh {
  const size = WORLD_HALF_SIZE * 2;
  const segments = 160;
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

  const colors = new Float32Array(pos.count * 3);

  const cPrairie = new THREE.Color('#979654');
  const cDryGrass = new THREE.Color('#b8a566');
  const cLushBank = new THREE.Color('#6f8545');
  const cWetSand = new THREE.Color('#7a6a50');
  const cRiverbed = new THREE.Color('#584f3f');
  const cRedRockBase = new THREE.Color('#bd5d3b');
  const cRedRockMid = new THREE.Color('#d47247');
  const cRedRockDarkBand = new THREE.Color('#923d25');
  const cCapRock = new THREE.Color('#d89364');
  const cFairDirt = new THREE.Color('#ba9266');
  const cRanchDirt = new THREE.Color('#a68b5d');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heights[i]!;

    // Fast neighbor-grid finite-difference slope (zero redundant heightmap recomputation!)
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

    const n = fbm(x * 0.025, z * 0.025);
    const fine = fbm(x * 0.08, z * 0.08);
    const oval = getFairOvalTrackDistance(x, z);
    const ranchDist = Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z);

    if (y < WATER_LEVEL + 0.16) {
      tmp.copy(cRiverbed).lerp(cWetSand, smoothstep(-0.7, 0.16, y));
    } else if (y > 9.5 || slope > 24) {
      const strataA = Math.sin(y * 0.78 + n * 1.8) * 0.5 + 0.5;
      const strataB = Math.sin(y * 2.1 + fine * 1.2) * 0.5 + 0.5;
      tmp.copy(cRedRockBase).lerp(cRedRockMid, smoothstep(9.5, 42, y));
      tmp.lerp(cRedRockDarkBand, strataA * 0.42);
      tmp.lerp(cCapRock, strataB * 0.16);
      if (y > 38 && slope < 10) {
        tmp.lerp(cCapRock, 0.45);
        tmp.lerp(cDryGrass, 0.22);
      }
    } else if (oval.onTrack) {
      const edgeT = Math.abs(oval.signedFromCenterline) / FAIR_OVAL.halfWidth;
      tmp.copy(cFairDirt).lerp(cPrairie, smoothstep(0.84, 1.0, edgeT));
      tmp.offsetHSL(0, 0, fine * 0.04);
    } else {
      const savannaT = smoothstep(120, 290, x);
      tmp.copy(cPrairie).lerp(cDryGrass, clamp01(0.26 + n * 0.36 + savannaT * 0.42));
      tmp.offsetHSL(0, 0, fine * 0.035);

      const riverDist = Math.abs(x - getRiverCenterX(z)) - getRiverHalfWidth(z);
      if (riverDist < 22) {
        tmp.lerp(cLushBank, (1 - smoothstep(3, 22, Math.max(0, riverDist))) * 0.72);
      }
      if (y < 0.75) {
        tmp.lerp(cWetSand, 1 - smoothstep(0.16, 0.75, y));
      }

      if (ranchDist < 24) {
        tmp.lerp(cRanchDirt, (1 - smoothstep(14, 24, ranchDist)) * 0.52);
      }

      if (y > 6.8) {
        tmp.lerp(cRedRockBase, smoothstep(6.8, 9.8, y));
      }
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: textures?.terrainDetail ?? null,
    roughness: 0.94,
    metalness: 0.0,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'FrontierTerrain';
  return mesh;
}
