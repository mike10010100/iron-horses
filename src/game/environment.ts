import * as THREE from 'three';
import { getRiverCenterX, getRiverHalfWidth, WATER_LEVEL, WORLD_HALF_SIZE } from './terrain';

export interface EnvironmentHandles {
  skyMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  envMap: THREE.Texture | null;
  update(time: number, camPos: THREE.Vector3): void;
}

/** Pre-bakes a gorgeous golden-hour Western sky dome texture once at startup (zero per-frame FBM cost!) */
function createPaintedSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Vertical sky-to-horizon-to-ground gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#3670b8'); // Deep Western zenith blue
  grad.addColorStop(0.32, '#6ca5d9'); // Crisp mid sky
  grad.addColorStop(0.47, '#d8d7cb'); // Warm dusty desert air
  grad.addColorStop(0.51, '#f4e0bc'); // Golden-hour horizon glow
  grad.addColorStop(0.58, '#c8b38c'); // Distant desert bounce
  grad.addColorStop(1.0, '#8f7d58'); // Ground bounce for metallic env reflections
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Warm sunlit glow around sun azimuth
  const sunX = w * 0.62;
  const sunY = h * 0.36;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 175);
  sunGlow.addColorStop(0, 'rgba(255, 250, 232, 0.98)');
  sunGlow.addColorStop(0.12, 'rgba(255, 234, 178, 0.52)');
  sunGlow.addColorStop(0.5, 'rgba(255, 214, 152, 0.16)');
  sunGlow.addColorStop(1, 'rgba(255, 214, 152, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  // Painterly high Western cumulus cloud bands
  let s = 8842;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  for (let i = 0; i < 42; i++) {
    const cx = rand() * w;
    const cy = h * (0.14 + rand() * 0.28);
    const rx = 38 + rand() * 95;
    const ry = 10 + rand() * 24;
    for (let j = 0; j < 4; j++) {
      const px = cx + (rand() - 0.5) * rx;
      const py = cy + (rand() - 0.5) * ry;
      const pr = 18 + rand() * 34;
      const cg = ctx.createRadialGradient(px, py, 2, px, py, pr);
      cg.addColorStop(0, 'rgba(255, 250, 240, 0.34)');
      cg.addColorStop(0.6, 'rgba(246, 240, 228, 0.14)');
      cg.addColorStop(1, 'rgba(246, 240, 228, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(px, py, pr * 1.8, pr * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

/** Builds a curved ribbon mesh strictly covering the river channel (zero underground overdraw!) */
function createRiverRibbonGeometry(): THREE.BufferGeometry {
  const segsZ = 160;
  const segsX = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segsZ; iz++) {
    const tz = iz / segsZ;
    const z = -WORLD_HALF_SIZE + tz * WORLD_HALF_SIZE * 2;
    const cx = getRiverCenterX(z);
    const halfW = getRiverHalfWidth(z) + 14; // extends slightly under shoreline banks cleanly
    for (let ix = 0; ix <= segsX; ix++) {
      const tx = ix / segsX;
      const x = cx + (tx * 2 - 1) * halfW;
      positions.push(x, 0, z);
      uvs.push(tx, tz * 18);
    }
  }

  const row = segsX + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildFrontierEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  sunDir: THREE.Vector3,
): EnvironmentHandles {
  // 1. Pre-baked Golden-Hour Sky Dome + Metallic PMREM Environment Lighting
  const skyTex = createPaintedSkyTexture();
  const skyGeo = new THREE.SphereGeometry(1850, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  let envMap: THREE.Texture | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromEquirectangular(skyTex);
    envMap = envRT.texture;
    pmrem.dispose();
  } catch {
    envMap = null;
  }

  // 2. Fast, High-Craft Fresnel Reflective River Water Shader on a tight River Ribbon Mesh!
  const waterGeo = createRiverRibbonGeometry();
  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uCameraPos: { value: new THREE.Vector3() },
    uFogColor: { value: new THREE.Color('#dfcfba') },
    uFogDensity: { value: 0.00072 },
  };

  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: waterUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec3 p = position;
        p.y += sin(p.x * 0.18 + uTime * 1.6) * 0.028 + cos(p.z * 0.14 - uTime * 1.3) * 0.028;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uCameraPos;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        // Cheap analytical dual-wave ripples (60fps everywhere, zero expensive per-pixel FBM!)
        float w1 = sin(p.x * 0.34 + p.y * 0.19 + uTime * 1.8) * cos(p.y * 0.27 - uTime * 1.3);
        float w2 = sin(p.x * 0.72 - p.y * 0.58 - uTime * 2.4);
        vec3 N = normalize(vec3(w1 * 0.14 + w2 * 0.06, 1.0, w2 * 0.12 - w1 * 0.09));

        vec3 V = normalize(uCameraPos - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 R = reflect(-V, N);

        float fresnel = clamp(0.22 + pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.78, 0.0, 1.0);

        vec3 shallowBed = vec3(0.22, 0.36, 0.44);
        vec3 skyReflect = mix(vec3(0.88, 0.82, 0.72), vec3(0.34, 0.62, 0.88), clamp(R.y * 1.5, 0.0, 1.0));
        float mesaReflect = smoothstep(-40.0, -320.0, p.x) * (1.0 - clamp(R.y * 2.3, 0.0, 1.0));
        skyReflect = mix(skyReflect, vec3(0.76, 0.44, 0.30), mesaReflect * 0.36);

        vec3 col = mix(shallowBed, skyReflect, fresnel);

        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 96.0);
        float broadSpec = pow(max(dot(N, H), 0.0), 16.0);
        col += vec3(1.0, 0.95, 0.82) * (spec * 1.35 + broadSpec * 0.16);

        float dist = length(uCameraPos - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, mix(0.76, 0.94, fresnel));
      }
    `,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.renderOrder = 2;
  scene.add(waterMesh);

  return {
    skyMesh,
    waterMesh,
    envMap,
    update(time: number, camPos: THREE.Vector3) {
      skyMesh.position.copy(camPos);
      skyMesh.rotation.y = time * 0.0025;
      waterUniforms.uTime.value = time;
      waterUniforms.uCameraPos.value.copy(camPos);
    },
  };
}
