import * as THREE from 'three';

/**
 * Handcrafted Redrock Valley Vertical Slice (880m × 880m sculpted Western basin):
 * Every landmark sits within 12–25 seconds of thrilling riding, linked by worn red-dirt trails,
 * framed by towering Monument Valley mesas, canyon jump ramps, and a sunlit turquoise river ford!
 */
export const WORLD_HALF_SIZE = 440;
export const WATER_LEVEL = 0.0;

export const LANDMARKS = {
  spawn: new THREE.Vector3(0, 0, 72),
  ranchCorral: new THREE.Vector3(-46, 0, 128),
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

// Handcrafted dusty frontier trails connecting every valley landmark cleanly (guides player sightlines!)
const FRONTIER_TRAILS: readonly (readonly [number, number])[][] = [
  // 1. Homestead Road: Ranch -> Spawn -> Meadow Crossroads -> River Arch -> River Ford
  [
    [-46, 110],
    [-24, 92],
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
  // 3. Echo Mesa Approach Trail: North Meadow -> Echo Mesa Switchback Foot
  [
    [34, -84],
    [36, -135],
    [36, -154],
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
  const cliffRaw = 1 - smoothstep(0.5, 0.9, dist);
  const terraces = 5;
  const stepBase = Math.floor(cliffRaw * terraces) / terraces;
  const stepFrac = (cliffRaw * terraces) % 1;
  const terraced = stepBase + smoothstep(0.14, 0.86, stepFrac) / terraces;
  const cliff = (cliffRaw * 0.35 + terraced * 0.65) * 0.78;
  const plateauNoise = dist < 0.52 ? fbm(x * 0.025, z * 0.025) * 0.55 : 0;

  return (apron + cliff) * height + plateauNoise;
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

  // Flat packed-earth homestead plateau for Iron Horse Ranch
  const ranchDist = Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z);
  const ranchFlat = 1 - smoothstep(30, 62, ranchDist);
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
export function createTerrainMesh(segments = 200): THREE.Mesh {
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

  // Curated Firewatch × BotW warm ochre, golden sage, worn terracotta road, and red-rock palette!
  const colors = new Float32Array(pos.count * 3);
  const cGoldenOchre = new THREE.Color('#c79d52');
  const cSunlitSage = new THREE.Color('#9ea957');
  const cLushBank = new THREE.Color('#7f9b4d');
  const cTrailDirt = new THREE.Color('#c6824d');
  const cRanchEarth = new THREE.Color('#bc8352');
  const cFairDirt = new THREE.Color('#c99560');
  const cWetSand = new THREE.Color('#cfa876');
  const cRiverbed = new THREE.Color('#7a654a');
  const cRedRock = new THREE.Color('#c75b36');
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
    const ranchDist = Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z);
    const trail = getTrailFactor(x, z);

    if (y < WATER_LEVEL + 0.16) {
      tmp.copy(cRiverbed).lerp(cWetSand, smoothstep(-0.75, 0.16, y));
    } else if (y > 9.5 || slope > 24) {
      tmp.copy(cRedRock);
    } else if (oval.onTrack) {
      const edgeT = Math.abs(oval.signedFromCenterline) / FAIR_OVAL.halfWidth;
      tmp.copy(cFairDirt).lerp(cGoldenOchre, smoothstep(0.84, 1.0, edgeT));
    } else {
      // Rich sunlit golden-ochre meadow blended softly with warm sunlit sage pockets
      const gorgeT = smoothstep(75, 165, x);
      const sageMix = clamp01(0.42 + n * 0.48 - gorgeT * 0.32);
      tmp.copy(cGoldenOchre).lerp(cSunlitSage, sageMix * 0.62);

      // Warm terracotta-red canyon earth wash near Painted Gorge & mesa aprons
      if (gorgeT > 0.05) {
        tmp.lerp(cTrailDirt, gorgeT * 0.34);
      }

      // Lush sunlit oasis greens along river bends
      const riverDist = Math.abs(x - getRiverCenterX(z)) - getRiverHalfWidth(z);
      if (riverDist < 22) {
        tmp.lerp(cLushBank, (1 - smoothstep(2.5, 22, Math.max(0, riverDist))) * 0.65);
      }

      // Warm sandy shore transition
      if (y < 1.35) {
        tmp.lerp(cWetSand, (1 - smoothstep(0.16, 1.35, y)) * 0.8);
      }

      // Worn dusty terracotta wagon trails connecting landmarks!
      if (trail > 0.01) {
        tmp.lerp(cTrailDirt, trail * 0.88);
      }

      // Packed earth homestead yard around Iron Horse Ranch (Barn + Corral + Water Tower!)
      if (ranchDist < 42) {
        tmp.lerp(cRanchEarth, (1 - smoothstep(24, 42, ranchDist)) * 0.88);
      }

      if (y > 6.6) {
        tmp.lerp(cRedRock, smoothstep(6.6, 9.6, y));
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
    metalness: 0.0,
  });

  // Painterly stylized world-space sandstone strata, soft organic meadow mottling & glossy riverbanks!
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;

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

         float fineGrain = tNoise(wp.xz * 1.65);
         vec3 finalCol = diffuseColor.rgb;

         if (cliffMask < 0.995) {
           // Painterly sunlit broad brushstroke meadow & warm ochre variation (zero mud!)
           float macroVar = tNoise(wp.xz * 0.038);
           float midGrain = tNoise(wp.xz * 0.24);
           float softBrush = (macroVar - 0.5) * 0.16 + (midGrain - 0.5) * 0.10 + (fineGrain - 0.5) * 0.06;
           vec3 warmShift = mix(vec3(0.94, 0.96, 0.88), vec3(1.10, 1.00, 0.84), smoothstep(0.25, 0.75, macroVar));
           finalCol = diffuseColor.rgb * warmShift * (1.0 + softBrush);
         }

         if (cliffMask > 0.005) {
           // Painterly Firewatch terracotta, apricot-ochre & deep rust Monument Valley cliff bands!
           float warp = tNoise(wp.xz * 0.045) * 2.5;
           float strataCoord = wp.y * 0.62 + warp;
           float bandLarge = sin(strataCoord * 2.0) * 0.5 + 0.5;
           // Slightly stepped painterly band transition for illustrated look
           float bandStepped = smoothstep(0.28, 0.72, bandLarge);
           float bandSharpBase = clamp(sin(strataCoord * 5.2 + fineGrain * 0.5) * 0.5 + 0.5, 0.0001, 1.0);
           float bandSharp = bandSharpBase * bandSharpBase;
           float vertFlute = smoothstep(0.58, 0.86, tNoise(vec2((wp.x + wp.z) * 0.26, wp.y * 0.07)));

           vec3 rockLight = vec3(0.88, 0.54, 0.34);
           vec3 rockMid   = vec3(0.75, 0.34, 0.20);
           vec3 rockDark  = vec3(0.46, 0.18, 0.15); // Subtle cool wine-rust shadow crevice!
           vec3 rockCap   = vec3(0.90, 0.66, 0.44);

           vec3 cliffCol = mix(rockMid, rockLight, bandStepped);
           cliffCol = mix(cliffCol, rockDark, bandSharp * 0.46);
           cliffCol = mix(cliffCol, rockDark * 0.82, vertFlute * 0.30);
           cliffCol *= 0.94 + fineGrain * 0.12;
           float plateauTop = smoothstep(32.0, 42.0, wp.y) * smoothstep(0.88, 0.98, wn.y);
           cliffCol = mix(cliffCol, rockCap * (0.95 + fineGrain * 0.10), plateauTop * 0.78);
           finalCol = mix(finalCol, cliffCol, cliffMask);
         }

         // Warm sun-baked sandy riverbank & gently darkened glossy shoreline (ONLY along the actual river corridor!)
         float riverX = -148.0 + sin(wp.z * 0.0105) * 32.0 + cos(wp.z * 0.0052 + 0.6) * 18.0;
         float riverCorridor = 1.0 - smoothstep(26.0, 52.0, abs(wp.x - riverX));
         if (wp.y < 1.85 && cliffMask < 0.8 && riverCorridor > 0.01) {
           float sandBand = (1.0 - smoothstep(0.22, 1.75, wp.y)) * (1.0 - cliffMask) * riverCorridor;
           vec3 riverSand = vec3(0.64, 0.50, 0.32) * (0.90 + fineGrain * 0.18);
           finalCol = mix(finalCol, riverSand, sandBand * 0.65);
           float wetBand = (1.0 - smoothstep(-0.05, 0.55, wp.y)) * riverCorridor;
           finalCol = mix(finalCol, finalCol * vec3(0.78, 0.76, 0.72), wetBand * 0.42);
         }

         diffuseColor.rgb = finalCol;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float rX = -148.0 + sin(vTerrainWorldPos.z * 0.0105) * 32.0 + cos(vTerrainWorldPos.z * 0.0052 + 0.6) * 18.0;
         float rMask = 1.0 - smoothstep(22.0, 44.0, abs(vTerrainWorldPos.x - rX));
         float wetRoughMask = (1.0 - smoothstep(0.0, 0.85, vTerrainWorldPos.y)) * rMask;
         float cliffRoughMask = smoothstep(0.90, 0.74, normalize(vTerrainWorldNorm).y);
         roughnessFactor = mix(roughnessFactor, 0.82, cliffRoughMask);
         roughnessFactor = mix(roughnessFactor, 0.22, wetRoughMask);`,
      );
  };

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
      // Clear grass off the entire Iron Horse Ranch dusty homestead yard!
      if (grassWeight > 0) {
        const distR = Math.hypot(wx - LANDMARKS.ranchCorral.x, wz - LANDMARKS.ranchCorral.z);
        if (distR < 40) {
          grassWeight *= smoothstep(26, 40, distR);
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
