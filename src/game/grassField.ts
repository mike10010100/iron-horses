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
    { yaw: 0.0, ox: 0.0, oz: 0.0, hScale: 0.96, lean: 0.24, width: 0.095 },
    { yaw: 2.1, ox: 0.18, oz: -0.1, hScale: 0.82, lean: 0.27, width: 0.086 },
    { yaw: 4.2, ox: -0.16, oz: 0.13, hScale: 0.72, lean: 0.29, width: 0.078 },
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
      varying float vSage;
      varying float vFogDepth;

      float decodeHeight(vec4 texel) {
        float h16 = (texel.r * 255.0 * 256.0 + texel.g * 255.0) / 65535.0;
        return uMinY + h16 * uRangeY;
      }

      // Smooth organic drift clustering so grass grows in painterly BotW prairie waves (never uniform grid noise!)
      float clumpNoise(vec2 p) {
        float a = sin(p.x * 0.085 + sin(p.y * 0.055) * 1.4) * cos(p.y * 0.075 - cos(p.x * 0.048) * 1.2);
        float b = sin(p.x * 0.19 - p.y * 0.14) * 0.5;
        return clamp((a * 0.65 + b * 0.35) * 0.5 + 0.55, 0.0, 1.0);
      }

      void main() {
        // Seamless toroidal wrap around uFocus in world space — ZERO CPU loops, ZERO stutter!
        vec2 rel = mod(aBaseXZ - (uFocus - uHalfSpan), uSpan) - uHalfSpan;
        vec2 worldXZ = uFocus + rel;

        // Circular distance fade so grass dissolves invisibly into the golden meadow far away
        float distFocus = length(rel);
        float edgeFade = 1.0 - smoothstep(uHalfSpan * 0.36, uHalfSpan * 0.94, distFocus);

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

        // Smooth grass eligibility mask (0 on trails, river, fair oval, ranch dirt, steep cliffs) + natural drift clumping!
        float mask = mix(mix(t00.b, t10.b, frac.x), mix(t01.b, t11.b, frac.x), frac.y);
        float sageMix = mix(mix(t00.a, t10.a, frac.x), mix(t01.a, t11.a, frac.x), frac.y);
        float clump = smoothstep(0.24, 0.82, clumpNoise(worldXZ));
        float scaleH = aParams.x * (0.45 + clump * 0.92) * smoothstep(0.25, 0.92, mask) * edgeFade;
        if (scaleH <= 0.04 || clump < 0.08) {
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
        local.x *= (0.92 + scaleH * 0.22);

        vec3 rotated = vec3(
          local.x * c - local.z * s,
          local.y,
          local.x * s + local.z * c
        );

        // Rolling golden-hour prairie wind waves (BotW sweeping meadow swells!)
        float windPhase = worldXZ.x * 0.064 + worldXZ.y * 0.042 - uTime * 2.25;
        float gust = sin(windPhase) * 0.5 + 0.5;
        float sway = (sin(windPhase * 1.45 + aParams.y) * 0.28 + gust * 0.42) * aBladeT * aBladeT;
        rotated.x += sway * 0.92;
        rotated.z += sway * 0.48;
        rotated.y -= abs(sway) * 0.24;

        // Real-time locomotive & cowboy grass flattening!
        vec2 toBlade = worldXZ - uTrampler.xz;
        float dTrample = length(toBlade);
        float trampleR = uTrampler.w;
        if (dTrample < trampleR && dTrample > 0.001) {
          float push = 1.0 - dTrample / trampleR;
          push = push * push * aBladeT;
          vec2 pushDir = toBlade / dTrample;
          rotated.xz += pushDir * push * 1.25;
          rotated.y *= (1.0 - push * 0.8);
        }

        vec3 worldPos = vec3(worldXZ.x, wy, worldXZ.y) + rotated;
        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        vFogDepth = -mvPos.z;
        vT = aBladeT;
        vShade = aParams.z;
        vGust = gust;
        vSage = sageMix;

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying float vT;
      varying float vShade;
      varying float vGust;
      varying float vSage;
      varying float vFogDepth;

      void main() {
        // Exact 1:1 linear-space BotW root-color match to PBR sunlit golden-ochre & warm-sage terrain!
        vec3 ochreRoot = vec3(0.24, 0.145, 0.036);
        vec3 sageRoot  = vec3(0.145, 0.165, 0.038);
        vec3 rootCol = mix(ochreRoot, sageRoot, vSage * 0.62);

        vec3 ochreMid = mix(vec3(0.34, 0.215, 0.052), vec3(0.40, 0.255, 0.064), vShade);
        vec3 sageMid  = mix(vec3(0.21, 0.245, 0.056), vec3(0.28, 0.275, 0.068), vShade);
        vec3 midCol = mix(ochreMid, sageMid, vSage * 0.56);

        vec3 ochreTip = mix(vec3(0.49, 0.33, 0.088), vec3(0.58, 0.40, 0.112), vShade);
        vec3 sageTip  = mix(vec3(0.34, 0.36, 0.092), vec3(0.45, 0.39, 0.105), vShade);
        vec3 tipCol = mix(ochreTip, sageTip, vSage * 0.48);

        vec3 col = mix(rootCol, midCol, smoothstep(0.0, 0.50, vT));
        col = mix(col, tipCol, smoothstep(0.45, 1.0, vT));
        // Gentle golden-hour wind wave sheen rippling across sunlit blade tips!
        col += vec3(0.08, 0.055, 0.015) * vGust * vT * vT;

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
