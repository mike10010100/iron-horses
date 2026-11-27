import * as THREE from 'three';

export const WORLD_HALF_SIZE = 270;
export const WATER_LEVEL = 0.0;

export const LANDMARKS = {
  spawn: new THREE.Vector3(0, 0, 26),
  ranchCorral: new THREE.Vector3(-18, 0, 74),
  riverFord: new THREE.Vector3(-72, 0, 22),
  giantBasin: new THREE.Vector3(-82, 0, -68),
  cliffMesa: new THREE.Vector3(24, 0, -148),
  westButte: new THREE.Vector3(-165, 0, -35),
  predatorFlats: new THREE.Vector3(132, 0, -24),
  fairCenter: new THREE.Vector3(118, 0, 112),
} as const;

export const FAIR_OVAL = {
  cx: LANDMARKS.fairCenter.x,
  cz: LANDMARKS.fairCenter.z,
  rx: 46, // semi-major X radius of track centerline
  rz: 26, // semi-minor Z radius of track centerline
  halfWidth: 9.5,
} as const;

export type BiomeType = 'river' | 'prairie' | 'mesa' | 'savanna' | 'fairgrounds' | 'ranch';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Meandering river X centerline as a function of Z */
export function getRiverCenterX(z: number): number {
  return -74 + Math.sin(z * 0.015) * 24 + Math.cos(z * 0.0075 + 0.8) * 12;
}

/** Half-width of the river at a given Z (wider in the Giant Basin!) */
export function getRiverHalfWidth(z: number): number {
  const basinWiden = Math.exp(-(((z + 68) / 48) ** 2)) * 18;
  return 15 + basinWiden;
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
  for (let i = 0; i < 3; i++) {
    v += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.05;
    amp *= 0.5;
  }
  return v;
}

/**
 * Compute stepped Monument Valley red-rock mesa elevation.
 * Terraced ledges allow Mountain Cog Climbers to chug dramatically up the cliffs!
 */
function mesaContribution(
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
  const warp = fbm(x * 0.025, z * 0.025) * 0.14;
  const dist = Math.sqrt(dx * dx + dz * dz) + warp;
  if (dist >= 1.32) return 0;

  // Base rise from 1.28 -> 0.52 (steep cliff zone), flat plateau inside 0.52
  const raw = 1 - smoothstep(0.48, 1.26, dist);
  // Subtle sandstone terracing (4 visible strata ledges on the cliff face!)
  const steps = 4;
  const stepped = Math.floor(raw * steps) / steps;
  const frac = (raw * steps) % 1;
  const smoothStep = stepped + smoothstep(0.18, 0.82, frac) / steps;
  const blended = raw * 0.45 + smoothStep * 0.55;
  return blended * height;
}

export function getTerrainHeight(x: number, z: number): number {
  // Base gentle sunlit rolling prairie
  let h = 2.6 + fbm(x * 0.011, z * 0.011) * 2.2 + fbm(x * 0.032, z * 0.032) * 0.45;

  // Flatten Ranch Corral area smoothly
  const ranchDist = Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z);
  const ranchFlat = 1 - smoothstep(18, 38, ranchDist);
  h = h * (1 - ranchFlat) + 2.4 * ranchFlat;

  // Flatten County Fairgrounds oval and spectator infield smoothly
  const fairDx = (x - FAIR_OVAL.cx) / (FAIR_OVAL.rx + 28);
  const fairDz = (z - FAIR_OVAL.cz) / (FAIR_OVAL.rz + 28);
  const fairDist = Math.hypot(fairDx, fairDz);
  const fairFlat = 1 - smoothstep(0.85, 1.32, fairDist);
  h = h * (1 - fairFlat) + 2.5 * fairFlat;

  // Monument Valley Red-Rock Mesas!
  // 1. Main Cliff-Climber Mesa (North) — dramatic terraced cliff face facing south!
  const mainMesa = mesaContribution(x, z, 28, -162, 68, 44, 34);
  // 2. Western Iconic Monument Valley Butte (backdrop behind river ford & giant basin!)
  const westButte = mesaContribution(x, z, -172, -45, 52, 42, 42);
  // 3. Northeast Canyon Ridge
  const neMesa = mesaContribution(x, z, 152, -148, 56, 42, 30);
  // 4. Far South-West Butte (framing the Ranch Corral horizon like frame 00:17!)
  const ranchBackdropButte = mesaContribution(x, z, -152, 138, 46, 36, 32);

  h += Math.max(mainMesa, westButte, neMesa, ranchBackdropButte);

  // Carve meandering reflective river channel (shallow enough to ford & splash through!)
  const riverX = getRiverCenterX(z);
  const riverHalf = getRiverHalfWidth(z);
  const distToRiver = Math.abs(x - riverX);
  if (distToRiver < riverHalf + 18) {
    const bankT = 1 - smoothstep(riverHalf - 3, riverHalf + 16, distToRiver);
    const bedDepth = -0.82 + Math.sin(z * 0.05) * 0.08;
    h = h * (1 - bankT) + bedDepth * bankT;
  }

  return h;
}

export function getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.85;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return target.set(hL - hR, 2 * eps, hD - hU).normalize();
}

/** Returns slope angle in degrees (0 = flat, 90 = sheer cliff) */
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
  if (h > 8.5) return 'mesa';
  const oval = getFairOvalTrackDistance(x, z);
  if (Math.hypot(x - FAIR_OVAL.cx, z - FAIR_OVAL.cz) < 76 || oval.onTrack) return 'fairgrounds';
  if (Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z) < 28) return 'ranch';
  if (x > 65 && z < 45) return 'savanna';
  return 'prairie';
}

/**
 * Generates the high-resolution vertex-colored Western frontier terrain mesh.
 */
export function createTerrainMesh(): THREE.Mesh {
  const size = WORLD_HALF_SIZE * 2;
  const segments = 220;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cPrairie = new THREE.Color('#8e914f'); // sunlit olive-gold prairie matching reel 00:00
  const cDryGrass = new THREE.Color('#aba05c');
  const cLushBank = new THREE.Color('#6c8442');
  const cRiverbed = new THREE.Color('#6f634b');
  const cRedRockLow = new THREE.Color('#c5633f');
  const cRedRockHigh = new THREE.Color('#d4754a');
  const cRedRockBand = new THREE.Color('#a4482c');
  const cFairDirt = new THREE.Color('#b68c60');
  const cRanchDirt = new THREE.Color('#9f8757');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const n = fbm(x * 0.045, z * 0.045);
    const oval = getFairOvalTrackDistance(x, z);
    const ranchDist = Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z);

    if (y < WATER_LEVEL + 0.15) {
      tmp.copy(cRiverbed).lerp(cLushBank, smoothstep(-0.7, 0.15, y));
    } else if (y > 6.2) {
      // Terracotta red-rock sandstone with sedimentary horizontal strata bands!
      const strata = Math.sin(y * 1.15 + n * 1.5) * 0.5 + 0.5;
      tmp.copy(cRedRockLow).lerp(cRedRockHigh, smoothstep(6.2, 28, y));
      tmp.lerp(cRedRockBand, strata * 0.35);
      // Slight dust on flat mesa tops
      const slope = getTerrainSlopeDeg(x, z);
      if (y > 22 && slope < 10) {
        tmp.lerp(cDryGrass, 0.22);
      }
    } else if (oval.onTrack) {
      // County Fair packed dirt oval!
      const edgeT = Math.abs(oval.signedFromCenterline) / FAIR_OVAL.halfWidth;
      tmp.copy(cFairDirt).lerp(cPrairie, smoothstep(0.82, 1.0, edgeT));
      tmp.offsetHSL(0, 0, n * 0.04);
    } else {
      // Sunlit Western prairie / savanna
      const savannaT = smoothstep(50, 120, x);
      tmp.copy(cPrairie).lerp(cDryGrass, clamp01(0.25 + n * 0.35 + savannaT * 0.38));

      // Lush green shoreline near the river
      const riverDist = Math.abs(x - getRiverCenterX(z)) - getRiverHalfWidth(z);
      if (riverDist < 12) {
        tmp.lerp(cLushBank, 1 - smoothstep(0, 12, Math.max(0, riverDist)));
      }

      // Slightly worn dirt in ranch corral center
      if (ranchDist < 17) {
        tmp.lerp(cRanchDirt, (1 - smoothstep(10, 17, ranchDist)) * 0.55);
      }

      // Blend red-rock scree apron near mesas
      if (y > 4.6) {
        tmp.lerp(cRedRockLow, smoothstep(4.6, 6.4, y));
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
    roughness: 0.92,
    metalness: 0.02,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'FrontierTerrain';
  return mesh;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
