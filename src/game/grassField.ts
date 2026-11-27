import * as THREE from 'three';
import type { QualityPreset } from './quality';
import { HEIGHTMAP_MAX_Y, HEIGHTMAP_MIN_Y, WORLD_HALF_SIZE } from './terrain';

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
 * Builds a lush 3-blade fanned natural prairie tuft (3 curved tapered blades per instance).
 * At 28,000 instances on ULTRA, this renders 84,000 live wind-swaying 3D grass blades in 1 draw call.
 */
function createGrassBladeGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  const blades: { yaw: number; ox: number; oz: number; hScale: number; lean: number; width: number }[] = [
    { yaw: 0.0, ox: 0.0, oz: 0.0, hScale: 1.05, lean: 0.16, width: 0.088 },
    { yaw: 2.15, ox: 0.16, oz: -0.09, hScale: 0.88, lean: 0.22, width: 0.078 },
    { yaw: 4.3, ox: -0.15, oz: 0.11, hScale: 0.78, lean: 0.24, width: 0.072 },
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
 * 100% GPU-Driven Toroidal Scrolling 3D Prairie Grass Field:
 * - ZERO CPU loops and ZERO GPU buffer uploads while moving across the 1.5km frontier!
 * - Each tuft wraps smoothly in a seamless toroidal grid around the camera/player on the GPU
 * - Bilinearly decodes the baked 16-bit terrain heightmap & grass biome mask right in the vertex shader
 * - Sweeping golden-hour wind wave gusts + real-time radial locomotive trampling
 */
export function createWindGrassField(
  scene: THREE.Scene,
  sunDir: THREE.Vector3,
  quality: QualityPreset,
  heightMapTex: THREE.DataTexture,
): WindGrassHandles {
  const count = quality.grassBladeCount;
  const radius = quality.grassRadius;
  const span = radius * 2;

  const baseBlade = createGrassBladeGeometry();
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseBlade.index;
  instGeo.attributes.position = baseBlade.attributes.position;
  instGeo.attributes.aBladeT = baseBlade.attributes.aBladeT;
  instGeo.instanceCount = count;

  // Static per-instance attributes uploaded ONCE at creation (NEVER touched on CPU again!)
  const baseXZ = new Float32Array(count * 2);
  const params = new Float32Array(count * 3); // scaleH, yaw, colorVar

  let s = 90125;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };

  // Jittered stratified grid inside [0, span)^2 for uniform lush coverage with zero clumping seams on toroidal wrap!
  const sideN = Math.ceil(Math.sqrt(count));
  const step = span / sideN;
  for (let i = 0; i < count; i++) {
    const gx = i % sideN;
    const gz = Math.floor(i / sideN);
    baseXZ[i * 2] = (gx + rand()) * step;
    baseXZ[i * 2 + 1] = (gz + rand()) * step;
    params[i * 3] = 0.68 + rand() * 0.88; // height scale
    params[i * 3 + 1] = rand() * Math.PI * 2; // random yaw
    params[i * 3 + 2] = rand(); // golden/olive hue variation
  }

  instGeo.setAttribute('aBaseXZ', new THREE.InstancedBufferAttribute(baseXZ, 2));
  instGeo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 3));

  const fogColorLinear =
    scene.fog instanceof THREE.FogExp2 ? scene.fog.color.clone() : new THREE.Color('#dfcfba');
  const fogDensity = scene.fog instanceof THREE.FogExp2 ? scene.fog.density : 0.00062;
  const mapRes = (heightMapTex.image as { width: number }).width || 512;

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uTrampler: { value: new THREE.Vector4(0, 0, 0, 3.5) },
    uFocus: { value: new THREE.Vector2(0, 40) },
    uSpan: { value: span },
    uHalfSpan: { value: radius },
    uHeightMap: { value: heightMapTex },
    uHeightRes: { value: mapRes },
    uWorldHalf: { value: WORLD_HALF_SIZE },
    uMinY: { value: HEIGHTMAP_MIN_Y },
    uRangeY: { value: HEIGHTMAP_MAX_Y - HEIGHTMAP_MIN_Y },
    uFogColor: { value: fogColorLinear },
    uFogDensity: { value: fogDensity },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float aBladeT;
      attribute vec2 aBaseXZ;
      attribute vec3 aParams;

      uniform float uTime;
      uniform vec4 uTrampler;
      uniform vec2 uFocus;
      uniform float uSpan;
      uniform float uHalfSpan;
      uniform sampler2D uHeightMap;
      uniform float uHeightRes;
      uniform float uWorldHalf;
      uniform float uMinY;
      uniform float uRangeY;

      varying float vT;
      varying float vShade;
      varying float vGust;
      varying float vFogDepth;

      float decodeHeight(vec4 texel) {
        float h16 = (texel.r * 255.0 * 256.0 + texel.g * 255.0) / 65535.0;
        return uMinY + h16 * uRangeY;
      }

      void main() {
        // Seamless toroidal wrap around uFocus in world space — ZERO CPU loops, ZERO stutter!
        vec2 rel = mod(aBaseXZ - (uFocus - uHalfSpan), uSpan) - uHalfSpan;
        vec2 worldXZ = uFocus + rel;

        // Circular distance fade so grass dissolves softly into prairie far away
        float distFocus = length(rel);
        float edgeFade = 1.0 - smoothstep(uHalfSpan * 0.48, uHalfSpan * 0.96, distFocus);

        // World bounds check + manual 4-tap bilinear decode of 16-bit heightmap & biome mask
        vec2 uv = (worldXZ + uWorldHalf) / (uWorldHalf * 2.0);
        if (edgeFade <= 0.01 || uv.x <= 0.002 || uv.x >= 0.998 || uv.y <= 0.002 || uv.y >= 0.998) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        vec2 fTex = uv * (uHeightRes - 1.0);
        vec2 iTex = floor(fTex);
        vec2 frac = fTex - iTex;
        float invRes = 1.0 / uHeightRes;
        vec2 uv00 = (iTex + 0.5) * invRes;
        vec2 uv10 = (iTex + vec2(1.5, 0.5)) * invRes;
        vec2 uv01 = (iTex + vec2(0.5, 1.5)) * invRes;
        vec2 uv11 = (iTex + vec2(1.5, 1.5)) * invRes;

        vec4 t00 = texture2D(uHeightMap, uv00);
        vec4 t10 = texture2D(uHeightMap, uv10);
        vec4 t01 = texture2D(uHeightMap, uv01);
        vec4 t11 = texture2D(uHeightMap, uv11);

        // Smooth grass eligibility mask (0 on river, fair oval, ranch dirt, steep cliffs)
        float mask = mix(mix(t00.b, t10.b, frac.x), mix(t01.b, t11.b, frac.x), frac.y);
        float scaleH = aParams.x * smoothstep(0.35, 0.95, mask) * edgeFade;
        if (scaleH <= 0.015) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        float h0 = mix(decodeHeight(t00), decodeHeight(t10), frac.x);
        float h1 = mix(decodeHeight(t01), decodeHeight(t11), frac.x);
        float wy = mix(h0, h1, frac.y) - 0.05;

        // Rotate tuft around Y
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
        float windPhase = worldXZ.x * 0.072 + worldXZ.y * 0.044 - uTime * 2.1;
        float gust = sin(windPhase) * 0.5 + 0.5;
        float sway = (sin(windPhase * 1.45 + aParams.y) * 0.24 + gust * 0.34) * aBladeT * aBladeT;
        rotated.x += sway * 0.85;
        rotated.z += sway * 0.45;
        rotated.y -= abs(sway) * 0.22;

        // Real-time locomotive & cowboy grass flattening!
        vec2 toBlade = worldXZ - uTrampler.xz;
        float dTrample = length(toBlade);
        float trampleR = uTrampler.w;
        if (dTrample < trampleR && dTrample > 0.001) {
          float push = 1.0 - dTrample / trampleR;
          push = push * push * aBladeT;
          vec2 pushDir = toBlade / dTrample;
          rotated.xz += pushDir * push * 1.15;
          rotated.y *= (1.0 - push * 0.78);
        }

        vec3 worldPos = vec3(worldXZ.x, wy, worldXZ.y) + rotated;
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
        vec3 rootCol = mix(vec3(0.055, 0.072, 0.018), vec3(0.085, 0.088, 0.022), vShade);
        vec3 midCol  = mix(vec3(0.185, 0.215, 0.048), vec3(0.285, 0.235, 0.056), vShade);
        vec3 tipCol  = mix(vec3(0.470, 0.415, 0.098), vec3(0.620, 0.455, 0.118), vShade);

        vec3 col = mix(rootCol, midCol, smoothstep(0.0, 0.52, vT));
        col = mix(col, tipCol, smoothstep(0.45, 1.0, vT));
        col += vec3(0.12, 0.088, 0.022) * vGust * vT * vT;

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

  return {
    mesh,
    update(time, focusX, focusZ, tramplerX, tramplerZ, tramplerRadius) {
      // ONLY 3 uniform writes per frame — 0.00ms CPU, zero buffer uploads, zero driving stutter!
      uniforms.uTime.value = time;
      uniforms.uFocus.value.set(focusX, focusZ);
      uniforms.uTrampler.value.set(tramplerX, 0, tramplerZ, tramplerRadius);
    },
    dispose(sc: THREE.Scene) {
      sc.remove(mesh);
      instGeo.dispose();
      baseBlade.dispose();
      mat.dispose();
    },
  };
}
