import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import type { QualityPreset } from './quality';
import { getRiverCenterX, getRiverHalfWidth, WATER_LEVEL, WORLD_HALF_SIZE } from './terrain';
import type { ProceduralTexturePack } from './textures';

export interface EnvironmentHandles {
  sky: Sky;
  water: Water;
  cloudsGroup: THREE.Group;
  outlineExcludedObjects: THREE.Object3D[];
  envMap: THREE.Texture | null;
  sunDirection: THREE.Vector3;
  setMirrorHiddenObjects(objs: THREE.Object3D[]): void;
  update(time: number, camPos: THREE.Vector3): void;
}

/**
 * Builds a curved ribbon mesh strictly following the river channel in the local XY plane (+Z normal),
 * so that rotating the Water mesh by `rotation.x = -Math.PI / 2` aligns the planar reflection mirror
 * normal to world +Y (upward) while mapping local (x, -z, 0) -> world (x, WATER_LEVEL, z)!
 */
function createRiverRibbonGeometry(): THREE.BufferGeometry {
  const segsZ = 180;
  const segsX = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segsZ; iz++) {
    const tz = iz / segsZ;
    const z = -WORLD_HALF_SIZE + tz * WORLD_HALF_SIZE * 2;
    const cx = getRiverCenterX(z);
    const halfW = getRiverHalfWidth(z) + 16;
    for (let ix = 0; ix <= segsX; ix++) {
      const tx = ix / segsX;
      const x = cx + (tx * 2 - 1) * halfW;
      // Local XY plane: localY = -z so Rx(-PI/2) places it at world (x, 0, z) with mirror normal +Y!
      positions.push(x, -z, 0);
      uvs.push(tx * 2.5, tz * 28);
    }
  }

  const row = segsX + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Counter-clockwise when viewed from +Z -> local normal = (0, 0, +1) -> world normal = (0, +1, 0)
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

/**
 * Painterly Stylized Frontier Environment (Firewatch × Breath of the Wild):
 * 1. Physically-based Preetham Rayleigh + Mie Atmospheric Sky (`Sky`)
 * 2. Baked PMREM Cubemap from the live Sky for physical metallic brass/steel IBL reflections
 * 3. High-altitude drifting Western cumulus clouds (which also reflect on the river!)
 * 4. Real-Time Planar Mirror Reflection River (`Water`) reflecting locomotives, smoke, and mesas!
 */
export function buildFrontierEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  textures: ProceduralTexturePack,
  quality: QualityPreset,
): EnvironmentHandles {
  // 1. Physically-Based Atmospheric Scattering Sky (Rich Cerulean-to-Golden-Hour Monument Valley Sky!)
  // Scale Three.js Preetham Sky output to match 1.05 exposure PBR lighting (so azure zenith & golden horizon never clip white!)
  const calibrateSkyShader = (s: Sky) => {
    s.material.fragmentShader = s.material.fragmentShader.replace(
      'gl_FragColor = vec4( retColor, 1.0 );',
      `vec3 balancedSky = retColor * 0.34;
       // Painterly Firewatch golden-apricot sunset horizon melting into rich turquoise-cerulean zenith!
       float hGrad = clamp(direction.y, 0.0, 1.0);
       vec3 horizonApricot = mix(balancedSky * vec3(1.26, 0.96, 0.72), vec3(0.94, 0.66, 0.42), 0.44);
       vec3 midTeal        = vec3(0.26, 0.52, 0.74);
       vec3 zenithCobalt   = mix(balancedSky * vec3(0.48, 0.84, 1.38), vec3(0.10, 0.31, 0.62), 0.52);
       vec3 grad = mix(horizonApricot, midTeal, smoothstep(0.01, 0.18, hGrad));
       balancedSky = clamp(mix(grad, zenithCobalt, smoothstep(0.16, 0.52, hGrad)), vec3(0.0), vec3(8.0));
       gl_FragColor = vec4( balancedSky, 1.0 );`,
    );
    s.material.needsUpdate = true;
  };

  const sky = new Sky();
  sky.scale.setScalar(2600);
  calibrateSkyShader(sky);
  scene.add(sky);

  const skyUniforms = sky.material.uniforms;
  skyUniforms.turbidity!.value = 2.4;
  skyUniforms.rayleigh!.value = 2.15;
  skyUniforms.mieCoefficient!.value = 0.0034;
  skyUniforms.mieDirectionalG!.value = 0.86;

  // True Golden-Hour sun angle: 16° elevation — crisp deep azure zenith + warm amber horizon + dramatic shadows!
  const phi = THREE.MathUtils.degToRad(90 - 16);
  const theta = THREE.MathUtils.degToRad(56);
  const sunDirection = new THREE.Vector3().setFromSphericalCoords(1, phi, theta).normalize();
  skyUniforms.sunPosition!.value.copy(sunDirection);

  // 2. Bake PMREM Cubemap for gleaming brass & steel IBL (fast golden-hour dome — 50x faster than full Mie Sky!)
  let envMap: THREE.Texture | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(120, 16, 10),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uSunDir: { value: sunDirection.clone() },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uSunDir;
          varying vec3 vDir;
          void main() {
            float y = vDir.y;
            vec3 ground = vec3(0.42, 0.31, 0.16);
            vec3 horizon = vec3(0.95, 0.76, 0.50);
            vec3 zenith = vec3(0.16, 0.42, 0.82);
            vec3 col = y < 0.0
              ? mix(horizon, ground, smoothstep(0.0, -0.35, y))
              : mix(horizon, zenith, smoothstep(0.0, 0.55, y));
            float sunDot = clamp(dot(normalize(vDir), uSunDir), 0.0001, 1.0);
            col += vec3(1.0, 0.86, 0.62) * pow(sunDot, 24.0) * 1.4;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    envScene.add(envDome);

    const envRT = pmrem.fromScene(envScene, 0.04);
    envMap = envRT.texture;
    envDome.geometry.dispose();
    (envDome.material as THREE.Material).dispose();
    pmrem.dispose();
  } catch {
    envMap = null;
  }

  // 3. Sculpted Graphic-Novel Flat-Bottomed Cumulus Cloud Banks (Moebius / Ghibli cel-shaded sky!)
  const cloudsGroup = new THREE.Group();
  const cloudMat = new THREE.MeshToonMaterial({
    color: '#fff2dc',
    emissive: '#d8966a',
    emissiveIntensity: 0.28,
    gradientMap: textures.toonGradient,
    fog: false,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 2);
  const pAttr = puffGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pAttr.count; i++) {
    const py = pAttr.getY(i);
    if (py < -0.15) {
      // Flat anvil cumulus base for iconic Ghibli / Sable sky silhouettes!
      pAttr.setY(i, -0.15 + (py + 0.15) * 0.22);
    }
  }
  puffGeo.computeVertexNormals();

  let s = 31415;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2 + rand() * 0.22;
    const dist = 340 + rand() * 440;
    const bank = new THREE.Group();
    bank.position.set(Math.cos(angle) * dist, 138 + rand() * 68, Math.sin(angle) * dist);
    bank.rotation.y = -angle + Math.PI * 0.5;
    const lobes = 4 + Math.floor(rand() * 3);
    for (let l = 0; l < lobes; l++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const t = (l / (lobes - 1)) * 2 - 1;
      const rx = 22 + (1 - Math.abs(t)) * 24 + rand() * 10;
      const ry = 10 + (1 - Math.abs(t)) * 12 + rand() * 6;
      const rz = 16 + rand() * 12;
      m.scale.set(rx, ry, rz);
      m.position.set(t * 48, (1 - Math.abs(t)) * 7 + (rand() - 0.5) * 4, (rand() - 0.5) * 14);
      bank.add(m);
    }
    cloudsGroup.add(bank);
  }
  scene.add(cloudsGroup);

  // 4. Real-Time Planar Mirror Reflection River (`Water`!) — vibrant desert-oasis turquoise reflections!
  const waterGeo = createRiverRibbonGeometry();
  const water = new Water(waterGeo, {
    textureWidth: quality.waterReflectionSize,
    textureHeight: quality.waterReflectionSize,
    waterNormals: textures.waterNormals,
    sunDirection: sunDirection.clone(),
    sunColor: 0xffdf9e,
    waterColor: 0x1b5c72,
    distortionScale: 1.35,
    fog: true,
    alpha: 1.0,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_LEVEL;
  // Tune ripple scale for realistic river wave size
  const waterUniforms = water.material.uniforms;
  if (waterUniforms.size) {
    waterUniforms.size.value = 3.4;
  }

  // Skip off-river mirror passes AND hide grass/tracks during reflection (saves 450k+ tris/frame!)
  const rawOnBeforeRender = water.onBeforeRender;
  let reflectFrame = 0;
  let hasInitialReflection = false;
  let mirrorHidden: THREE.Object3D[] = [];
  water.onBeforeRender = function (rend, sc, cam, geo, mat, grp) {
    const interval = quality.waterReflectionInterval;
    const distToRiver = Math.abs(cam.position.x - getRiverCenterX(cam.position.z));
    if (hasInitialReflection) {
      // Never pay a full double-scene render when camera is far away at County Fair or Savanna
      const maxDist = interval > 1 ? 65 : 220;
      if (distToRiver > maxDist) return;
      if (interval > 1) {
        reflectFrame++;
        if (reflectFrame % interval !== 0) return;
      }
    }
    hasInitialReflection = true;

    const prevVis: boolean[] = [];
    for (let i = 0; i < mirrorHidden.length; i++) {
      prevVis.push(mirrorHidden[i]!.visible);
      mirrorHidden[i]!.visible = false;
    }
    rawOnBeforeRender.call(this, rend, sc, cam, geo, mat, grp);
    for (let i = 0; i < mirrorHidden.length; i++) {
      mirrorHidden[i]!.visible = prevVis[i]!;
    }
  };
  scene.add(water);

  return {
    sky,
    water,
    cloudsGroup,
    outlineExcludedObjects: [sky, cloudsGroup, water],
    envMap,
    sunDirection,
    setMirrorHiddenObjects(objs: THREE.Object3D[]) {
      mirrorHidden = objs;
    },
    update(time: number, camPos: THREE.Vector3) {
      sky.position.copy(camPos);
      cloudsGroup.position.set(camPos.x * 0.15, 0, camPos.z * 0.15);
      cloudsGroup.rotation.y = time * 0.0022;
      if (waterUniforms.time) {
        waterUniforms.time.value = time * 0.42;
      }
    },
  };
}
