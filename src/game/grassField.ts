import * as THREE from 'three';
import type { QualityPreset } from './quality';
import {
  FAIR_OVAL,
  getFairOvalTrackDistance,
  getRiverCenterX,
  getRiverHalfWidth,
  getTerrainHeight,
  getTerrainSlopeDeg,
  LANDMARKS,
  WATER_LEVEL,
} from './terrain';

export interface WindGrassHandles {
  mesh: THREE.Mesh;
  update(
    time: number,
    focusX: number,
    focusZ: number,
    tramplerX: number,
    tramplerZ: number,
    tramplerRadius: number,
  ): void;
  dispose(scene: THREE.Scene): void;
}

/**
 * Builds a lush 3-blade fanned natural prairie tuft (3 curved tapered blades per instance!).
 * At 30,000 instances on ULTRA, this renders 90,000 live wind-swaying 3D grass blades in 1 GPU draw call!
 */
function createGrassBladeGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  const blades: { yaw: number; ox: number; oz: number; hScale: number; lean: number; width: number }[] = [
    { yaw: 0.0, ox: 0.0, oz: 0.0, hScale: 1.05, lean: 0.16, width: 0.092 },
    { yaw: 2.15, ox: 0.16, oz: -0.09, hScale: 0.88, lean: 0.22, width: 0.082 },
    { yaw: 4.3, ox: -0.15, oz: 0.11, hScale: 0.78, lean: 0.24, width: 0.076 },
  ];

  const tSteps = [0, 0.33, 0.68, 1.0];
  let vertOffset = 0;

  for (const b of blades) {
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const segs: [number, number, number][] = [
      [b.width, 0.0, 0.0],
      [b.width * 0.8, 0.34 * b.hScale, b.lean * 0.18],
      [b.width * 0.48, 0.72 * b.hScale, b.lean * 0.56],
    ];

    for (let si = 0; si < segs.length; si++) {
      const [hw, y, z] = segs[si]!;
      const t = tSteps[si]!;
      for (const side of [-1, 1]) {
        const lx = side * hw;
        const rx = lx * c - z * s + b.ox;
        const rz = lx * s + z * c + b.oz;
        positions.push(rx, y, rz);
        heights.push(t);
      }
    }
    const tipZ = b.lean;
    positions.push(-tipZ * s + b.ox, 1.08 * b.hScale, tipZ * c + b.oz);
    heights.push(1.0);

    const o = vertOffset;
    indices.push(o + 0, o + 1, o + 2, o + 1, o + 3, o + 2);
    indices.push(o + 2, o + 3, o + 4, o + 3, o + 5, o + 4);
    indices.push(o + 4, o + 5, o + 6);
    vertOffset += 7;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aBladeT', new THREE.Float32BufferAttribute(heights, 1));
  geo.setIndex(indices);
  return geo;
}

/**
 * AAA GPU-Instanced Wind-Swaying 3D Prairie Grass Field (up to 30,000 live tapered blades!):
 * - Follows the camera/player seamlessly on a snapped world lattice across the 1.5km frontier
 * - Sweeping golden-hour wind wave gusts across the plains
 * - Real-time radial grass flattening underneath moving locomotives & cowboys
 * - Sunlit golden tip subsurface translucency + deep olive root ambient occlusion + horizon fog
 */
export function createWindGrassField(
  scene: THREE.Scene,
  sunDir: THREE.Vector3,
  quality: QualityPreset,
): WindGrassHandles {
  const count = quality.grassBladeCount;
  const radius = quality.grassRadius;

  const baseBlade = createGrassBladeGeometry();
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseBlade.index;
  instGeo.attributes.position = baseBlade.attributes.position;
  instGeo.attributes.aBladeT = baseBlade.attributes.aBladeT;
  instGeo.instanceCount = count;

  const offsets = new Float32Array(count * 3); // world x, y, z
  const params = new Float32Array(count * 4); // scaleH, yaw, colorVar, visible

  // Pre-generate deterministic local offsets inside [-radius, +radius]
  let s = 90125;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const localXZ = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    // Slightly denser near center for rich close-up prairie detail, smoothly tapering to radius
    const r = rand() ** 0.62 * radius;
    const a = rand() * Math.PI * 2;
    localXZ[i * 2] = Math.cos(a) * r;
    localXZ[i * 2 + 1] = Math.sin(a) * r;
    params[i * 4] = 0.65 + rand() * 0.95; // blade height scale
    params[i * 4 + 1] = rand() * Math.PI * 2; // random yaw
    params[i * 4 + 2] = rand(); // golden/olive hue variation
    params[i * 4 + 3] = 0; // visibility mask
  }

  const offsetAttr = new THREE.InstancedBufferAttribute(offsets, 3);
  offsetAttr.setUsage(THREE.DynamicDrawUsage);
  const paramAttr = new THREE.InstancedBufferAttribute(params, 4);
  paramAttr.setUsage(THREE.DynamicDrawUsage);

  instGeo.setAttribute('aOffset', offsetAttr);
  instGeo.setAttribute('aParams', paramAttr);

  const fogColorLinear =
    scene.fog instanceof THREE.FogExp2 ? scene.fog.color.clone() : new THREE.Color('#dfcfba');
  const fogDensity = scene.fog instanceof THREE.FogExp2 ? scene.fog.density : 0.00062;

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uTrampler: { value: new THREE.Vector4(0, 0, 0, 3.5) },
    uFocus: { value: new THREE.Vector2(0, 40) },
    uMaxRadius: { value: radius },
    uFogColor: { value: fogColorLinear },
    uFogDensity: { value: fogDensity },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float aBladeT;
      attribute vec3 aOffset;
      attribute vec4 aParams;

      uniform float uTime;
      uniform vec4 uTrampler;
      uniform vec2 uFocus;
      uniform float uMaxRadius;

      varying float vT;
      varying float vShade;
      varying float vGust;
      varying float vFogDepth;

      void main() {
        float vis = aParams.w;
        float distFocus = length(aOffset.xz - uFocus);
        float edgeFade = 1.0 - smoothstep(uMaxRadius * 0.46, uMaxRadius * 0.96, distFocus);
        float scaleH = aParams.x * vis * edgeFade;

        if (scaleH <= 0.01) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        // Rotate blade around Y
        float c = cos(aParams.y);
        float s = sin(aParams.y);
        vec3 local = position;
        local.y *= scaleH;
        local.x *= (0.85 + scaleH * 0.25);

        vec3 rotated = vec3(
          local.x * c - local.z * s,
          local.y,
          local.x * s + local.z * c
        );

        // Rolling golden-hour prairie wind waves!
        float windPhase = aOffset.x * 0.075 + aOffset.z * 0.045 - uTime * 2.1;
        float gust = sin(windPhase) * 0.5 + 0.5;
        float sway = (sin(windPhase * 1.45 + aParams.y) * 0.26 + gust * 0.34) * aBladeT * aBladeT;
        rotated.x += sway * 0.85;
        rotated.z += sway * 0.45;
        rotated.y -= abs(sway) * 0.22;

        // Real-time locomotive & cowboy trampling / grass flattening!
        vec2 toBlade = aOffset.xz - uTrampler.xz;
        float dTrample = length(toBlade);
        float trampleR = uTrampler.w;
        if (dTrample < trampleR && dTrample > 0.001) {
          float push = (1.0 - dTrample / trampleR);
          push = push * push * aBladeT;
          vec2 pushDir = toBlade / dTrample;
          rotated.xz += pushDir * push * 1.15;
          rotated.y *= (1.0 - push * 0.78);
        }

        vec3 worldPos = aOffset + rotated;
        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        vFogDepth = -mvPos.z;
        vT = aBladeT;
        vShade = aParams.z;
        vGust = gust;

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying float vT;
      varying float vShade;
      varying float vGust;
      varying float vFogDepth;

      void main() {
        // Linear-space PBR-matched Western prairie tones (tone-mapped + sRGB-encoded by OutputPass!)
        // Deep olive root ambient occlusion blending smoothly to warm golden sunlit grass tips
        vec3 rootCol = mix(vec3(0.055, 0.072, 0.018), vec3(0.085, 0.088, 0.022), vShade);
        vec3 midCol  = mix(vec3(0.185, 0.215, 0.048), vec3(0.285, 0.235, 0.056), vShade);
        vec3 tipCol  = mix(vec3(0.470, 0.415, 0.098), vec3(0.620, 0.455, 0.118), vShade);

        vec3 col = mix(rootCol, midCol, smoothstep(0.0, 0.52, vT));
        col = mix(col, tipCol, smoothstep(0.45, 1.0, vT));

        // Warm golden-hour sunlit wind-shimmer sheen across rolling gusts!
        col += vec3(0.12, 0.088, 0.022) * vGust * vT * vT;

        // Seamless exponential atmospheric horizon fog (matching scene.fog)
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(instGeo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  let anchorX = Number.POSITIVE_INFINITY;
  let anchorZ = Number.POSITIVE_INFINITY;
  const SNAP = 14;

  function rebuildAround(cx: number, cz: number): void {
    anchorX = Math.round(cx / SNAP) * SNAP;
    anchorZ = Math.round(cz / SNAP) * SNAP;

    for (let i = 0; i < count; i++) {
      const wx = anchorX + localXZ[i * 2]!;
      const wz = anchorZ + localXZ[i * 2 + 1]!;

      // Skip County Fair dirt oval, Ranch inner dirt, and river channel!
      const oval = getFairOvalTrackDistance(wx, wz);
      if (oval.onTrack || Math.hypot(wx - FAIR_OVAL.cx, wz - FAIR_OVAL.cz) < 62) {
        params[i * 4 + 3] = 0;
        continue;
      }
      if (Math.hypot(wx - LANDMARKS.ranchCorral.x, wz - LANDMARKS.ranchCorral.z) < 20) {
        params[i * 4 + 3] = 0;
        continue;
      }
      if (Math.abs(wx - getRiverCenterX(wz)) < getRiverHalfWidth(wz) + 2.5) {
        params[i * 4 + 3] = 0;
        continue;
      }

      const wy = getTerrainHeight(wx, wz);
      if (wy < WATER_LEVEL + 0.55 || wy > 8.6) {
        params[i * 4 + 3] = 0;
        continue;
      }
      // Below y=5.8 the prairie floor is gentle rolling hills (<15°); only compute 4-tap slope near mesa foothills!
      if (wy > 5.8 && getTerrainSlopeDeg(wx, wz) > 21) {
        params[i * 4 + 3] = 0;
        continue;
      }

      offsets[i * 3] = wx;
      offsets[i * 3 + 1] = wy - 0.04;
      offsets[i * 3 + 2] = wz;
      params[i * 4 + 3] = 1;
    }

    offsetAttr.needsUpdate = true;
    paramAttr.needsUpdate = true;
  }

  return {
    mesh,
    update(time, focusX, focusZ, tramplerX, tramplerZ, tramplerRadius) {
      uniforms.uTime.value = time;
      uniforms.uFocus.value.set(focusX, focusZ);
      uniforms.uTrampler.value.set(tramplerX, 0, tramplerZ, tramplerRadius);

      if (Math.hypot(focusX - anchorX, focusZ - anchorZ) > SNAP * 1.15) {
        rebuildAround(focusX, focusZ);
      }
    },
    dispose(sc: THREE.Scene) {
      sc.remove(mesh);
      instGeo.dispose();
      baseBlade.dispose();
      mat.dispose();
    },
  };
}
