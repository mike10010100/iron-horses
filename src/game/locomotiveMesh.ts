import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { LocomotiveGenome } from '../../shared/types';
import { MaterialBatcher, mergeNormalizedGeometries } from './meshBatch';
import { getStudioModelClone } from './modelRegistry';
import type { ProceduralTexturePack } from './textures';

export interface LocomotiveVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  tenderGroup: THREE.Group | null;
  wheels: THREE.Object3D[];
  rods: { mesh: THREE.Object3D; baseY: number; baseZ: number; side: number }[];
  cogGears: THREE.Object3D[];
  smokestackTipLocal: THREE.Vector3;
  lassoAnchorLocal: THREE.Vector3;
  riderSeatLocal: THREE.Vector3;
  updateAnimation(dt: number, speed: number, turnRate: number, pitchTilt?: number, rollTilt?: number): void;
  getWorldSmokestackTip(target?: THREE.Vector3): THREE.Vector3;
  getWorldLassoAnchor(target?: THREE.Vector3): THREE.Vector3;
  getWorldRiderSeat(target?: THREE.Vector3): THREE.Vector3;
}

let cachedContactShadowTex: THREE.CanvasTexture | null = null;

/** Soft radial cool-indigo contact AO shadow decal grounding every locomotive chassis & tender onto the prairie! */
function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 60);
  g.addColorStop(0, 'rgba(24, 20, 34, 0.58)');
  g.addColorStop(0.55, 'rgba(28, 24, 40, 0.32)');
  g.addColorStop(1, 'rgba(28, 24, 40, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  cachedContactShadowTex = new THREE.CanvasTexture(c);
  return cachedContactShadowTex;
}

// ==================== PROCEDURAL HARD-SURFACE GEOMETRY BUILDERS ====================

function createNameplateTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(9, 9, 238, 46);
  ctx.fillStyle = fg;
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Injects subtle grounded frontier dust on lower chassis & coal-soot patina along upper crown */
function applyRailroadWeathering(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocoLocalPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocoLocalPos = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocoLocalPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Subtle warm prairie dust along lower chassis & subtle coal-smoke soot near top crown
         float dustMask = 1.0 - smoothstep(0.25, 1.35, vLocoLocalPos.y);
         float sootMask = smoothstep(2.45, 3.65, vLocoLocalPos.y) * smoothstep(0.4, 2.2, vLocoLocalPos.z);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72 + vec3(0.20, 0.15, 0.09), dustMask * 0.24);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62, sootMask * 0.34);`,
      );
  };
}

/** Classical 1880s Baldwin ogee-profile steam/sand dome via LatheGeometry */
function createVictorianDomeGeo(radius: number, height: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius * 1.18, 0.0),
    new THREE.Vector2(radius * 1.08, height * 0.12),
    new THREE.Vector2(radius * 0.88, height * 0.26),
    new THREE.Vector2(radius * 0.85, height * 0.54),
    new THREE.Vector2(radius * 0.96, height * 0.68),
    new THREE.Vector2(radius * 0.88, height * 0.84),
    new THREE.Vector2(radius * 0.52, height * 0.96),
    new THREE.Vector2(0.01, height),
  ];
  return new THREE.LatheGeometry(pts, 18);
}

/** Authentic curved flared Western diamond spark-arrester smokestack */
function createDiamondStackGeo(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.24, 0.18),
    new THREE.Vector2(0.21, 0.72),
    new THREE.Vector2(0.38, 1.02),
    new THREE.Vector2(0.56, 1.24),
    new THREE.Vector2(0.46, 1.44),
    new THREE.Vector2(0.32, 1.54),
    new THREE.Vector2(0.26, 1.48),
    new THREE.Vector2(0.22, 1.22),
  ];
  return new THREE.LatheGeometry(pts, 18);
}

/** Tapered straight brass-crowned classic or giant smokestack */
function createCappedStackGeo(height = 1.25, radius = 0.25): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius * 1.35, 0.0),
    new THREE.Vector2(radius * 1.04, height * 0.16),
    new THREE.Vector2(radius * 0.92, height * 0.82),
    new THREE.Vector2(radius * 1.18, height * 0.94),
    new THREE.Vector2(radius * 1.12, height),
    new THREE.Vector2(radius * 0.76, height * 0.96),
  ];
  return new THREE.LatheGeometry(pts, 18);
}

/** Convex dished cast-iron smokebox front door */
function createDishedSmokeboxDoorGeo(radius: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius * 0.86, 0.0),
    new THREE.Vector2(radius * 0.82, 0.09),
    new THREE.Vector2(radius * 0.62, 0.2),
    new THREE.Vector2(radius * 0.3, 0.26),
    new THREE.Vector2(0.01, 0.28),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/** Sweeping curved clerestory / arched engineer cab roof via ExtrudeGeometry */
function createArchedCabRoofGeo(width: number, length: number, archH: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.quadraticCurveTo(0, archH * 1.85, hw, 0);
  shape.lineTo(hw, -0.1);
  shape.quadraticCurveTo(0, archH * 1.85 - 0.12, -hw, -0.1);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

/** True arched-top Victorian side cab wall with 2 recessed curved window cutouts! */
function createVictorianCabWallGeo(length: number, height: number, thickness: number): THREE.ExtrudeGeometry {
  const hl = length * 0.5;
  const wall = new THREE.Shape();
  wall.moveTo(-hl, 0);
  wall.lineTo(hl, 0);
  wall.lineTo(hl, height);
  wall.lineTo(-hl, height);
  wall.closePath();

  // Two arched Victorian side windows
  for (const cx of [-length * 0.22, length * 0.22]) {
    const ww = length * 0.16;
    const wy0 = height * 0.12;
    const wy1 = height * 0.72;
    const hole = new THREE.Path();
    hole.moveTo(cx - ww, wy0);
    hole.lineTo(cx + ww, wy0);
    hole.lineTo(cx + ww, wy1);
    hole.absarc(cx, wy1, ww, 0, Math.PI, false);
    hole.lineTo(cx - ww, wy0);
    wall.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(wall, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 10,
  });
  // Extruded in XY, depth along Z -> rotate so length runs along Z, thickness along X
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  return geo;
}

/** Smooth bullet-nose aerodynamic Art Deco streamliner fairing */
function createStreamlinerNoseGeo(radius: number, length: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = t ** 0.54 * radius;
    const y = (1 - t) * length;
    pts.push(new THREE.Vector2(Math.max(0.015, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds an authentic flanged spoked locomotive driving wheel merged into just 2 draw calls
 * (1 flanged steel rim + 1 painted spoked hub & counterweight) instead of 10+ separate meshes!
 */
function buildSculptedWheel(
  radius: number,
  thickness: number,
  wheelMat: THREE.Material,
  rimMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();

  // 1. Lathe-turned railway steel tire with authentic inner guide flange lip!
  const rOut = radius;
  const rIn = radius - 0.11;
  const hw = thickness * 0.5;
  const tirePts = [
    new THREE.Vector2(rIn, -hw),
    new THREE.Vector2(rOut + 0.055, -hw), // inner railway flange lip
    new THREE.Vector2(rOut + 0.055, -hw + 0.035),
    new THREE.Vector2(rOut, -hw + 0.055),
    new THREE.Vector2(rOut, hw),
    new THREE.Vector2(rIn, hw),
    new THREE.Vector2(rIn, -hw),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, rimMat);
  tireMesh.castShadow = true;
  g.add(tireMesh);

  // 2. Painted wheel center: inner rim + crank hub + counterweight crescent + 10 radial spokes (MERGED into 1 draw call!)
  const wheelParts: THREE.BufferGeometry[] = [];
  const innerRing = new THREE.TorusGeometry(radius - 0.14, 0.055, 6, 20);
  innerRing.rotateY(Math.PI / 2);
  wheelParts.push(innerRing);

  const hub = new THREE.CylinderGeometry(radius * 0.28, radius * 0.3, thickness * 1.15, 14);
  hub.rotateZ(Math.PI / 2);
  wheelParts.push(hub);

  const cw = new THREE.CylinderGeometry(
    radius * 0.82,
    radius * 0.82,
    thickness * 0.64,
    10,
    1,
    false,
    -0.58,
    1.16,
  );
  cw.rotateZ(Math.PI / 2);
  wheelParts.push(cw);

  const spokeCount = 10;
  for (let i = 0; i < spokeCount; i++) {
    const spoke = new THREE.CylinderGeometry(
      Math.max(0.022, radius * 0.036),
      Math.max(0.028, radius * 0.048),
      radius * 1.72,
      6,
    );
    spoke.rotateX((i * Math.PI) / spokeCount);
    wheelParts.push(spoke);
  }

  const wheelCenterGeo = mergeNormalizedGeometries(wheelParts);
  for (const p of wheelParts) p.dispose();
  const centerMesh = new THREE.Mesh(wheelCenterGeo, wheelMat);
  g.add(centerMesh);

  return g;
}

/** Merged mountain-climber brass rack-and-pinion cog gear (1 draw call!) */
function buildSculptedCogGear(radius: number, mat: THREE.Material): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.CylinderGeometry(radius, radius, 0.24, 14);
  core.rotateZ(Math.PI / 2);
  parts.push(core);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tooth = new THREE.BoxGeometry(0.28, radius * 0.36, 0.16);
    tooth.rotateX(a);
    tooth.translate(0, Math.cos(a) * radius, Math.sin(a) * radius);
    parts.push(tooth);
  }
  const merged = mergeNormalizedGeometries(parts);
  for (const p of parts) p.dispose();
  return new THREE.Mesh(merged, mat);
}

/** Adds an authentic 11-bar beveled iron Western cowcatcher directly into the locomotive's MaterialBatcher */
function addSculptedCowcatcher(
  batch: MaterialBatcher,
  width: number,
  length: number,
  height: number,
  originY: number,
  originZ: number,
  ironMat: THREE.Material,
  brassMat: THREE.Material,
): void {
  // Heavy beveled iron pilot deck beam + central knuckle coupler pocket
  const beam = new RoundedBoxGeometry(width + 0.26, 0.28, 0.32, 2, 0.04);
  batch.add(beam, ironMat, { pos: [0, originY + height, originZ], castShadow: true });
  beam.dispose();

  const coupler = new RoundedBoxGeometry(0.32, 0.24, 0.38, 2, 0.04);
  batch.add(coupler, brassMat, { pos: [0, originY + height, originZ + 0.26] });
  coupler.dispose();

  // Bottom V-frame skirt rails
  const sideLen = Math.hypot(width * 0.52, length);
  const sideAng = Math.atan2(width * 0.52, length);
  const sideGeo = new THREE.BoxGeometry(0.11, 0.14, sideLen);
  for (const s of [-1, 1]) {
    batch.add(sideGeo, ironMat, {
      pos: [s * width * 0.26, originY + 0.12, originZ + length * 0.5],
      rot: [0, -s * sideAng, 0],
      castShadow: true,
    });
  }
  sideGeo.dispose();

  // 11 tapered angled pilot slats radiating from pilot beam to V-nose
  const slats = 11;
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (let i = 0; i < slats; i++) {
    const u = (i / (slats - 1)) * 2 - 1;
    const topX = u * (width * 0.45);
    const botX = u * (width * 0.49);
    const botZ = (1 - Math.abs(u)) * length;
    const dx = botX - topX;
    const dy = 0.1 - height;
    const dz = botZ;
    const slatLen = Math.hypot(dx, dy, dz);
    const slatGeo = new THREE.CylinderGeometry(0.032, 0.042, slatLen, 6);
    dir.set(dx, dy, dz).normalize();
    q.setFromUnitVectors(up, dir);
    batch.add(slatGeo, ironMat, {
      pos: [(topX + botX) * 0.5, originY + (height + 0.1) * 0.5, originZ + dz * 0.5],
      quat: q,
      castShadow: true,
    });
    slatGeo.dispose();
  }
}

/**
 * Generates museum-grade, weathered, hard-surface sculpted steam locomotives from any purebred or hybrid genome.
 * All static sub-parts are batched per material (~7 draw calls/train instead of ~115!) for silky 60+ FPS!
 * Forward direction is +Z in local space.
 */
export function createLocomotiveVisual(
  genome: LocomotiveGenome,
  textures?: ProceduralTexturePack,
): LocomotiveVisual {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const L = genome.lengthFactor;
  const wheels: THREE.Object3D[] = [];
  const rods: { mesh: THREE.Object3D; baseY: number; baseZ: number; side: number }[] = [];
  const cogGears: THREE.Object3D[] = [];

  const isStreamliner = genome.bodyStyle === 'streamliner';
  const isGiant = genome.bodyStyle === 'giant';
  const isClimber = genome.bodyStyle === 'climber';

  const envMap = textures?.envMap ?? null;
  const metalNormal = textures?.metalNormal ?? null;

  // Slightly refine overly neon colors into rich heritage railroad enamel tones
  const heritagePrimary = new THREE.Color(genome.primaryColor).multiplyScalar(0.88);
  const heritageSecondary = new THREE.Color(genome.secondaryColor).multiplyScalar(0.92);

  const primaryMat = new THREE.MeshStandardMaterial({
    color: heritagePrimary,
    map: isStreamliner ? null : (textures?.metalSteel ?? null),
    normalMap: isStreamliner ? null : metalNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    envMap,
    envMapIntensity: isStreamliner ? 1.2 : 0.82,
    roughness: isStreamliner ? 0.2 : 0.4,
    metalness: isStreamliner ? 0.65 : 0.48,
  });
  applyRailroadWeathering(primaryMat);

  const secondaryMat = new THREE.MeshStandardMaterial({
    color: heritageSecondary,
    envMap,
    envMapIntensity: 1.05,
    roughness: 0.26,
    metalness: 0.72,
  });

  const ironMat = new THREE.MeshStandardMaterial({
    color: '#1e2127',
    map: textures?.metalSteel ?? null,
    normalMap: metalNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMap,
    envMapIntensity: 0.68,
    roughness: 0.46,
    metalness: 0.74,
  });
  applyRailroadWeathering(ironMat);

  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d9a944',
    envMap,
    envMapIntensity: 1.3,
    roughness: 0.22,
    metalness: 0.9,
  });

  const copperMat = new THREE.MeshStandardMaterial({
    color: '#b8683a',
    envMap,
    envMapIntensity: 1.1,
    roughness: 0.28,
    metalness: 0.85,
  });

  const wheelMat = new THREE.MeshStandardMaterial({
    color: genome.wheelColor,
    roughness: 0.42,
    metalness: 0.45,
  });

  const steelRimMat = new THREE.MeshStandardMaterial({
    color: '#d4dce6',
    envMap,
    envMapIntensity: 1.1,
    roughness: 0.2,
    metalness: 0.92,
  });

  const coalMat = new THREE.MeshStandardMaterial({
    color: '#16171c',
    roughness: 0.72,
    metalness: 0.35,
    flatShading: true,
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: '#fff5d1',
    emissive: '#ffd26b',
    emissiveIntensity: 2.4,
  });

  const emberMat = new THREE.MeshStandardMaterial({
    color: '#ff6a1a',
    emissive: '#ff4f00',
    emissiveIntensity: 2.1,
    roughness: 0.8,
  });

  const tailGlowMat = new THREE.MeshStandardMaterial({
    color: '#ff3b2f',
    emissive: '#ff1f14',
    emissiveIntensity: 2.0,
  });

  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color('#ffdf96') },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewNorm;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewNorm = normalMatrix * normal;
        vViewDir = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vViewNorm;
      varying vec3 vViewDir;
      void main() {
        float t = clamp(vUv.y, 0.0, 1.0);
        float axial = smoothstep(0.0, 0.9, t) * t * t;
        float nLen = length(vViewNorm);
        float vLen = length(vViewDir);
        float ndotv = (nLen > 0.0001 && vLen > 0.0001)
          ? clamp(abs(dot(vViewNorm / nLen, vViewDir / vLen)), 0.0, 1.0)
          : 0.0;
        float edge = ndotv * ndotv;
        float alpha = clamp(axial * edge * 0.18, 0.0, 0.22);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: '#162436',
    envMap,
    envMapIntensity: 1.1,
    roughness: 0.08,
    metalness: 0.78,
  });

  const darkCabInterior = new THREE.MeshStandardMaterial({
    color: '#201712',
    emissive: '#4d1f0a',
    emissiveIntensity: 0.42,
    roughness: 0.9,
  });

  // ==================== BLENDER 5.0 STUDIO `.GLB` LOCOMOTIVE PIPELINE (GRAPHIC-NOVEL CEL SHADED!) ====================
  const studioKey = isStreamliner ? 'loco_streamliner' : 'loco_classic';
  const studioClone = getStudioModelClone(studioKey);
  if (studioClone) {
    const toonGrad = textures?.toonGradient ?? null;
    // Hand-inked riveted graphic-novel cel-shaded locomotive materials (zero harsh plastic specular hotspots!)
    const studioPrimaryMat = new THREE.MeshToonMaterial({
      color: heritagePrimary,
      map: isStreamliner ? null : (textures?.metalSteel ?? null),
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioSecondaryMat = new THREE.MeshToonMaterial({
      color: heritageSecondary,
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioIronMat = new THREE.MeshToonMaterial({
      color: '#2c303a',
      map: textures?.metalSteel ?? null,
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioBrassMat = new THREE.MeshToonMaterial({
      color: '#e8b648',
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioCopperMat = new THREE.MeshToonMaterial({
      color: '#cf7440',
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioWheelMat = new THREE.MeshToonMaterial({
      color: genome.wheelColor,
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioSteelMat = new THREE.MeshToonMaterial({
      color: isStreamliner ? '#c6c9ce' : '#969ba2',
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioCoalMat = new THREE.MeshToonMaterial({
      color: '#22242c',
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioGlassMat = new THREE.MeshToonMaterial({
      color: '#244260',
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioSaddleMat = new THREE.MeshToonMaterial({
      color: '#8f5228',
      map: textures?.tooledLeather ?? textures?.woodPlank ?? null,
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioBlanketMat = new THREE.MeshToonMaterial({
      color: '#ffffff',
      map: textures?.serapePoncho ?? null,
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const studioWoodMat = new THREE.MeshToonMaterial({
      color: '#a37144',
      map: textures?.woodPlank ?? null,
      gradientMap: toonGrad,
      vertexColors: true,
    });

    const slotMats: Record<string, THREE.Material> = {
      Mat_Primary: studioPrimaryMat,
      Mat_Secondary: studioSecondaryMat,
      Mat_Iron: studioIronMat,
      Mat_Brass: studioBrassMat,
      Mat_Copper: studioCopperMat,
      Mat_Wheel: studioWheelMat,
      Mat_Steel: studioSteelMat,
      Mat_Coal: studioCoalMat,
      Mat_CabInterior: darkCabInterior,
      Mat_Glow: glowMat,
      Mat_Ember: emberMat,
      Mat_Tail: tailGlowMat,
      Mat_Glass: studioGlassMat,
      Mat_Saddle: studioSaddleMat,
      Mat_Blanket: studioBlanketMat,
      Mat_Wood: studioWoodMat,
    };

    const mapSlot = (m: THREE.Material): THREE.Material => slotMats[m.name] ?? m;
    studioClone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(mapSlot);
        } else if (mesh.material) {
          mesh.material = mapSlot(mesh.material);
        }
      }
    });

    // Soft grounded contact AO shadow decal beneath locomotive chassis (eliminates "floating on floor" look!)
    const shadowDecalMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const locoShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 7.9), shadowDecalMat);
    locoShadow.rotation.x = -Math.PI / 2;
    locoShadow.position.set(0, 0.05, 0.25);
    locoShadow.layers.set(1);
    root.add(locoShadow);

    const locoRoot =
      studioClone.getObjectByName(isStreamliner ? 'StreamlinerRoot' : 'LocoRoot') ?? studioClone;
    let tenderGroup: THREE.Group | null = null;
    const driveRadius = isStreamliner ? 0.72 : 0.76;

    // Reparent engine body, wheels & rods into `bodyGroup` and articulated tender directly under `root`
    for (const child of [...locoRoot.children]) {
      if (child.name === 'Tender') {
        if (genome.hasTender) {
          root.add(child);
          tenderGroup = child as THREE.Group;
          const tenderShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 4.6), shadowDecalMat);
          tenderShadow.rotation.x = -Math.PI / 2;
          tenderShadow.position.set(0, 0.05, -2.0);
          tenderShadow.layers.set(1);
          tenderGroup.add(tenderShadow);
          for (const tChild of child.children) {
            if (tChild.name.startsWith('TenderWheel_')) {
              wheels.push(tChild);
            }
          }
        }
      } else {
        bodyGroup.add(child);
        if (child.name.startsWith('Wheel_')) {
          wheels.push(child);
        } else if (child.name === 'Rod_0' || child.name === 'Rod_1') {
          rods.push({
            mesh: child,
            baseY: child.position.y,
            baseZ: child.position.z,
            side: child.name === 'Rod_0' ? -1 : 1,
          });
        }
      }
    }

    // Soft NaN-proof volumetric warm headlamp glow cone (Layer 1 so it NEVER gets inked as a solid cone!)
    const lightCone = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.8, 14, 1, true), beamMat);
    lightCone.rotation.x = -Math.PI / 2;
    lightCone.position.set(0, isStreamliner ? 1.98 : 2.84, isStreamliner ? 5.65 : 4.55);
    lightCone.layers.set(1);
    bodyGroup.add(lightCone);

    // Painted brass-framed cab side nameplates on classic/climber/giant/hybrid locomotives
    if (!isStreamliner) {
      const plateTex = createNameplateTexture(genome.name, '#1b1d24', genome.secondaryColor);
      const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.5 });
      for (const sx of [-1.14, 1.14]) {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.36), plateMat);
        plate.position.set(sx, 1.6, -1.98);
        plate.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
        bodyGroup.add(plate);
      }

      // Unique genome-trait hard-surface attachments (Cog Climber gears & saddle tanks, Hybrid cowl, Giant twin stacks!)
      const traitPrimary = new THREE.MeshStandardMaterial({
        color: heritagePrimary,
        envMap,
        envMapIntensity: 0.78,
        roughness: 0.44,
        metalness: 0.38,
      });
      const traitIron = new THREE.MeshStandardMaterial({
        color: '#23262e',
        envMap,
        envMapIntensity: 0.64,
        roughness: 0.5,
        metalness: 0.68,
      });
      const traitBatch = new MaterialBatcher();
      if (isClimber) {
        const tankGeo = new RoundedBoxGeometry(0.42, 0.88, 2.65, 3, 0.08);
        for (const sx of [-1.02, 1.02]) {
          traitBatch.add(tankGeo, traitPrimary, { pos: [sx, 1.9, 0.52], castShadow: true });
        }
        tankGeo.dispose();
        const bumper = new RoundedBoxGeometry(2.24, 0.3, 0.28, 2, 0.04);
        traitBatch.add(bumper, secondaryMat, { pos: [0, 1.12, 3.22] });
        bumper.dispose();
      }
      if (genome.hasStreamlineCowl) {
        const cowlGeo = createStreamlinerNoseGeo(0.92, 1.42);
        traitBatch.add(cowlGeo, secondaryMat, { pos: [0, 1.98, 3.04], castShadow: true });
        cowlGeo.dispose();
      }
      if (isGiant || genome.smokestackStyle === 'twin') {
        const twinStack = createCappedStackGeo(1.24, 0.28);
        traitBatch.add(twinStack, traitIron, { pos: [0, 2.74, 1.68], castShadow: true });
        twinStack.dispose();
        const airTank = new THREE.CylinderGeometry(0.22, 0.22, 2.2, 12);
        for (const sx of [-1.12, 1.12]) {
          traitBatch.add(airTank, traitIron, { pos: [sx, 1.24, 0.35], rot: [Math.PI / 2, 0, 0] });
        }
        airTank.dispose();
      }
      traitBatch.flushInto(bodyGroup);
    }

    // Mountain Climber spinning brass rack-and-pinion cog gears underneath chassis!
    if (genome.hasCogGears) {
      for (const cz of [-1.0, 0.4, 1.7]) {
        const cog = buildSculptedCogGear(0.58, brassMat);
        cog.position.set(0, 0.56, cz);
        bodyGroup.add(cog);
        cogGears.push(cog);
      }
    }

    const smokestackTipLocal = isStreamliner
      ? new THREE.Vector3(0, 3.22, 1.65)
      : new THREE.Vector3(0, 4.32, 2.44);
    const lassoAnchorLocal = isStreamliner
      ? new THREE.Vector3(0, 2.65, 1.65)
      : new THREE.Vector3(0, 2.9, 2.44);
    const riderSeatLocal = isStreamliner
      ? new THREE.Vector3(0, 3.08, -2.02)
      : new THREE.Vector3(0, 3.88, -1.96);

    root.scale.setScalar(genome.scale);

    let wheelPhase = 0;
    let tenderAngle = 0;

    return {
      root,
      bodyGroup,
      tenderGroup,
      wheels,
      rods,
      cogGears,
      smokestackTipLocal,
      lassoAnchorLocal,
      riderSeatLocal,
      updateAnimation(dt: number, speed: number, turnRate: number, pitchTilt = 0, rollTilt = 0) {
        const spin = (speed / (driveRadius * genome.scale)) * dt;
        wheelPhase += spin;
        for (const w of wheels) {
          w.rotation.x += spin;
        }
        for (const r of rods) {
          const phase = wheelPhase + (r.side > 0 ? 0 : Math.PI * 0.5);
          r.mesh.position.y = r.baseY + Math.sin(phase) * 0.2;
          r.mesh.position.z = r.baseZ + Math.cos(phase) * 0.2;
        }
        for (const cg of cogGears) {
          cg.rotation.x += spin * 1.6;
        }

        if (Math.abs(speed) > 0.4 || Math.abs(pitchTilt) > 0.005 || Math.abs(rollTilt) > 0.005) {
          const chugBounce = Math.abs(speed) > 0.4 ? Math.abs(Math.sin(wheelPhase * 2)) * 0.045 : 0;
          bodyGroup.position.y += (chugBounce - bodyGroup.position.y) * Math.min(1, dt * 16);
          const targetRoll =
            (Math.abs(speed) > 0.4 ? Math.sin(wheelPhase) * 0.016 : 0) - turnRate * 0.055 + rollTilt;
          bodyGroup.rotation.z += (targetRoll - bodyGroup.rotation.z) * Math.min(1, dt * 12);
          bodyGroup.rotation.x += (pitchTilt - bodyGroup.rotation.x) * Math.min(1, dt * 10);
        } else {
          bodyGroup.position.y *= 0.85;
          bodyGroup.rotation.z *= 0.85;
          bodyGroup.rotation.x *= 0.85;
        }

        if (tenderGroup) {
          const targetTenderYaw = Math.max(-0.58, Math.min(0.58, -turnRate * 0.42 + rollTilt * 1.4));
          tenderAngle += (targetTenderYaw - tenderAngle) * Math.min(1, dt * 7);
          tenderGroup.rotation.y = tenderAngle;
        }
      },
      getWorldSmokestackTip(target = new THREE.Vector3()): THREE.Vector3 {
        return bodyGroup.localToWorld(target.copy(smokestackTipLocal));
      },
      getWorldLassoAnchor(target = new THREE.Vector3()): THREE.Vector3 {
        return bodyGroup.localToWorld(target.copy(lassoAnchorLocal));
      },
      getWorldRiderSeat(target = new THREE.Vector3()): THREE.Vector3 {
        return bodyGroup.localToWorld(target.copy(riderSeatLocal));
      },
    };
  }

  // ==================== PROCEDURAL FALLBACK BUILDER ====================
  const bodyBatch = new MaterialBatcher();

  // Heavy beveled forged-iron chassis undercarriage frame
  const frameLen = (isGiant ? 7.6 : 6.2) * L;
  const frameGeo = new RoundedBoxGeometry(1.62, 0.44, frameLen, 2, 0.05);
  bodyBatch.add(frameGeo, ironMat, { pos: [0, 0.88, 0], castShadow: true, receiveShadow: true });
  frameGeo.dispose();

  // Running deck apron lip
  const deckGeo = new RoundedBoxGeometry(2.12, 0.12, frameLen + 0.25, 2, 0.03);
  bodyBatch.add(deckGeo, ironMat, { pos: [0, 1.12, 0], castShadow: true });
  deckGeo.dispose();

  let smokestackTipLocal = new THREE.Vector3(0, 3.6, 1.85 * L);
  let lassoAnchorLocal = new THREE.Vector3(0, 2.5, 1.8 * L);
  let riderSeatLocal = new THREE.Vector3(0, 3.25, -1.7 * L);

  if (isStreamliner) {
    // ==================== ART DECO STREAMLINER (Dreyfuss Hudson / Mallard Aero Shroud!) ====================
    const bodyLen = 4.9 * L;
    const shroudGeo = new THREE.CylinderGeometry(1.06, 1.14, bodyLen, 24);
    bodyBatch.add(shroudGeo, primaryMat, {
      pos: [0, 1.98, 0.1 * L],
      rot: [Math.PI / 2, 0, 0],
      castShadow: true,
      receiveShadow: true,
    });
    shroudGeo.dispose();

    // Swept aerodynamic side skirts fairing smoothly over wheel wells
    const skirtGeo = new RoundedBoxGeometry(2.26, 0.96, bodyLen + 0.55, 3, 0.12);
    bodyBatch.add(skirtGeo, primaryMat, { pos: [0, 1.38, 0.02 * L], castShadow: true });
    skirtGeo.dispose();

    // Sculpted parabolic bullet nosecone
    const noseGeo = createStreamlinerNoseGeo(1.06, 2.35);
    bodyBatch.add(noseGeo, primaryMat, { pos: [0, 1.96, bodyLen * 0.5 + 0.05], castShadow: true });
    noseGeo.dispose();

    // Vertical Art-Deco dorsal chrome fin cresting nose-to-cab!
    const finGeo = new RoundedBoxGeometry(0.14, 0.44, bodyLen + 1.3, 2, 0.05);
    bodyBatch.add(finGeo, secondaryMat, { pos: [0, 2.98, 0.35 * L], castShadow: true });
    finGeo.dispose();

    // Triple horizontal chrome speed-fluting ribs along both flanks!
    const ribGeo = new THREE.CylinderGeometry(0.04, 0.04, bodyLen + 0.9, 8);
    for (const side of [-1, 1]) {
      for (const ry of [1.44, 1.62, 1.8]) {
        bodyBatch.add(ribGeo, steelRimMat, {
          pos: [side * 1.14, ry, 0.08 * L],
          rot: [Math.PI / 2, 0, 0],
        });
      }
    }
    ribGeo.dispose();

    // Wrap-around swept streamlined cab windshield
    const windGeo = new RoundedBoxGeometry(1.94, 0.58, 0.85, 3, 0.12);
    bodyBatch.add(windGeo, glassMat, { pos: [0, 2.48, -1.65 * L], rot: [-0.28, 0, 0] });
    windGeo.dispose();

    // Tear-drop chromed headlamp nacelle + glowing lens
    const lampRingGeo = new THREE.TorusGeometry(0.28, 0.05, 8, 18);
    bodyBatch.add(lampRingGeo, steelRimMat, { pos: [0, 2.02, bodyLen * 0.5 + 2.15] });
    lampRingGeo.dispose();
    const lampLensGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 16);
    bodyBatch.add(lampLensGeo, glowMat, {
      pos: [0, 2.02, bodyLen * 0.5 + 2.12],
      rot: [Math.PI / 2, 0, 0],
    });
    lampLensGeo.dispose();

    // Skirted angled aerodynamic cowcatcher
    addSculptedCowcatcher(bodyBatch, 2.12, 1.35, 0.85, 0.16, frameLen * 0.5 + 0.2, ironMat, steelRimMat);

    // Swept integrated exhaust cowl
    const stackGeo = createCappedStackGeo(0.52, 0.22);
    bodyBatch.add(stackGeo, ironMat, { pos: [0, 2.84, 1.35 * L] });
    stackGeo.dispose();

    smokestackTipLocal = new THREE.Vector3(0, 3.4, 1.35 * L);
    lassoAnchorLocal = new THREE.Vector3(0, 2.55, 1.2 * L);
    riderSeatLocal = new THREE.Vector3(0, 3.1, -1.65 * L);
  } else {
    // ==================== CLASSIC 4-4-0, MOUNTAIN COG CLIMBER, OR COLOSSAL BIG BOY GIANT ====================
    const boilerRadius = isGiant ? 1.05 : isClimber ? 0.82 : 0.84;
    const boilerLen = (isGiant ? 5.85 : isClimber ? 3.65 : 4.35) * L;
    const boilerZ = (isGiant ? 0.85 : 0.65) * L;

    // Main riveted boiler barrel + cast-iron firebox saddle transition
    const boilerGeo = new THREE.CylinderGeometry(boilerRadius, boilerRadius * 1.04, boilerLen, 24);
    bodyBatch.add(boilerGeo, primaryMat, {
      pos: [0, 1.98, boilerZ],
      rot: [Math.PI / 2, 0, 0],
      castShadow: true,
      receiveShadow: true,
    });
    boilerGeo.dispose();

    // Belpaire firebox tapered jacket right ahead of the cab
    const fireboxJacket = new RoundedBoxGeometry(boilerRadius * 1.88, boilerRadius * 1.55, 1.25, 3, 0.14);
    bodyBatch.add(fireboxJacket, primaryMat, {
      pos: [0, 1.72, boilerZ - boilerLen * 0.44],
      castShadow: true,
    });
    fireboxJacket.dispose();

    // Riveted black-iron smokebox front drum + dished hinged door + 10 clamp bolts + brass numberplate!
    const smokeboxLen = isGiant ? 1.62 : 1.22;
    const smokeboxZ = boilerZ + boilerLen * 0.5 - smokeboxLen * 0.34;
    const smokeboxGeo = new THREE.CylinderGeometry(
      boilerRadius * 1.055,
      boilerRadius * 1.055,
      smokeboxLen,
      24,
    );
    bodyBatch.add(smokeboxGeo, ironMat, {
      pos: [0, 1.98, smokeboxZ],
      rot: [Math.PI / 2, 0, 0],
      castShadow: true,
    });
    smokeboxGeo.dispose();

    // Cast-iron boiler saddle cradling the smokebox onto the frame
    const saddleGeo = new RoundedBoxGeometry(1.78, 0.88, smokeboxLen * 0.82, 2, 0.06);
    bodyBatch.add(saddleGeo, ironMat, { pos: [0, 1.32, smokeboxZ], castShadow: true });
    saddleGeo.dispose();

    const doorFrontZ = smokeboxZ + smokeboxLen * 0.5;
    const doorGeo = createDishedSmokeboxDoorGeo(boilerRadius * 0.94);
    bodyBatch.add(doorGeo, ironMat, { pos: [0, 1.98, doorFrontZ] });
    doorGeo.dispose();

    // 10 radial cast-iron smokebox door dog-clamps + central brass numberplate!
    const clampGeo = new THREE.BoxGeometry(0.06, 0.14, 0.08);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      bodyBatch.add(clampGeo, brassMat, {
        pos: [Math.cos(a) * boilerRadius * 0.82, 1.98 + Math.sin(a) * boilerRadius * 0.82, doorFrontZ + 0.06],
        rot: [0, 0, a],
      });
    }
    clampGeo.dispose();

    const numPlateGeo = new THREE.CylinderGeometry(0.24, 0.25, 0.08, 16);
    bodyBatch.add(numPlateGeo, brassMat, {
      pos: [0, 1.98, doorFrontZ + 0.25],
      rot: [Math.PI / 2, 0, 0],
    });
    numPlateGeo.dispose();

    // Side running-board walkways, stanchion posts, gleaming brass handrails & copper steam plumbing!
    const walkwayGeo = new RoundedBoxGeometry(0.32, 0.09, boilerLen + 0.6, 2, 0.02);
    const railGeo = new THREE.CylinderGeometry(0.028, 0.028, boilerLen + 0.35, 8);
    const stanchionGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.22, 6);
    const feedPipeGeo = new THREE.CylinderGeometry(0.042, 0.042, boilerLen * 0.82, 8);
    const chestGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.15, 16);
    const valveChestGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.92, 12);
    const slideBarGeo = new THREE.BoxGeometry(0.06, 0.06, 1.25);

    for (const side of [-1, 1]) {
      bodyBatch.add(walkwayGeo, ironMat, {
        pos: [side * (boilerRadius + 0.16), 1.48, boilerZ],
        castShadow: true,
      });
      bodyBatch.add(railGeo, brassMat, {
        pos: [side * (boilerRadius + 0.2), 2.22, boilerZ],
        rot: [Math.PI / 2, 0, 0],
      });
      // Stanchions supporting handrail
      for (let st = -2; st <= 2; st++) {
        bodyBatch.add(stanchionGeo, brassMat, {
          pos: [side * (boilerRadius + 0.12), 2.22, boilerZ + st * (boilerLen * 0.2)],
          rot: [0, 0, Math.PI / 2],
        });
      }
      // Copper boiler feedwater manifold pipe running beneath running board
      bodyBatch.add(feedPipeGeo, copperMat, {
        pos: [side * (boilerRadius + 0.08), 1.36, boilerZ - 0.15],
        rot: [Math.PI / 2, 0, 0],
      });

      // External horizontal steam cylinder + upper piston valve chest + crosshead slidebars!
      bodyBatch.add(chestGeo, ironMat, {
        pos: [side * 1.1, 0.9, smokeboxZ - 0.12],
        rot: [Math.PI / 2, 0, 0],
        castShadow: true,
      });
      bodyBatch.add(valveChestGeo, ironMat, {
        pos: [side * 1.02, 1.26, smokeboxZ - 0.12],
        rot: [Math.PI / 2, 0, 0],
      });
      // Brass cylinder end-caps
      const capGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.06, 16);
      bodyBatch.add(capGeo, brassMat, {
        pos: [side * 1.1, 0.9, smokeboxZ + 0.46],
        rot: [Math.PI / 2, 0, 0],
      });
      capGeo.dispose();

      // Upper & lower crosshead slidebars leading back from steam chest
      bodyBatch.add(slideBarGeo, steelRimMat, { pos: [side * 1.08, 1.02, smokeboxZ - 1.25] });
      bodyBatch.add(slideBarGeo, steelRimMat, { pos: [side * 1.08, 0.78, smokeboxZ - 1.25] });

      // Curved copper sand delivery pipe sweeping down from sand dome to driving wheels!
      const sandCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.28, 3.05, boilerZ + 0.4 * L),
        new THREE.Vector3(side * (boilerRadius + 0.1), 2.55, boilerZ + 0.42 * L),
        new THREE.Vector3(side * (boilerRadius + 0.14), 1.65, boilerZ + 0.36 * L),
        new THREE.Vector3(side * 0.94, 0.85, boilerZ + 0.3 * L),
      ]);
      const sandPipeGeo = new THREE.TubeGeometry(sandCurve, 12, 0.026, 6, false);
      bodyBatch.add(sandPipeGeo, copperMat);
      sandPipeGeo.dispose();

      if (isClimber) {
        // Saddle water tanks straddling the boiler flanks for alpine cog traction!
        const tankGeo = new RoundedBoxGeometry(0.46, 0.92, boilerLen * 0.64, 3, 0.09);
        bodyBatch.add(tankGeo, primaryMat, {
          pos: [side * (boilerRadius + 0.14), 1.88, boilerZ - 0.15],
          castShadow: true,
        });
        tankGeo.dispose();
      }

      if (isGiant) {
        // Big Boy twin air-brake compressors + secondary articulated steam cylinders!
        const airTank = new THREE.CylinderGeometry(0.24, 0.24, 2.35, 12);
        bodyBatch.add(airTank, ironMat, {
          pos: [side * (boilerRadius + 0.2), 1.22, boilerZ - 0.35],
          rot: [Math.PI / 2, 0, 0],
        });
        airTank.dispose();
        bodyBatch.add(chestGeo, ironMat, {
          pos: [side * 1.12, 0.9, boilerZ - 0.95],
          rot: [Math.PI / 2, 0, 0],
          castShadow: true,
        });
      }
    }
    walkwayGeo.dispose();
    railGeo.dispose();
    stanchionGeo.dispose();
    feedPipeGeo.dispose();
    chestGeo.dispose();
    valveChestGeo.dispose();
    slideBarGeo.dispose();

    // Gleaming raised brass boiler bands
    const bandGeo = new THREE.TorusGeometry(boilerRadius + 0.032, 0.036, 8, 24);
    for (const bz of [-1.25, -0.35, 0.55, 1.45]) {
      const zPos = boilerZ + bz * L;
      if (zPos > smokeboxZ - smokeboxLen * 0.45 || zPos < boilerZ - boilerLen * 0.46) continue;
      bodyBatch.add(bandGeo, brassMat, { pos: [0, 1.98, zPos] });
    }
    bandGeo.dispose();

    // Streamline cowl hybrid trait
    if (genome.hasStreamlineCowl) {
      const cowlGeo = createStreamlinerNoseGeo(boilerRadius * 1.06, 1.38);
      bodyBatch.add(cowlGeo, secondaryMat, { pos: [0, 1.98, doorFrontZ] });
      cowlGeo.dispose();
    }

    // Ornate Sculpted Victorian Box Headlamp with crown chimney & flared brass reflector!
    const lampBracket = new RoundedBoxGeometry(0.5, 0.1, 0.56, 2, 0.02);
    bodyBatch.add(lampBracket, ironMat, { pos: [0, 2.58, doorFrontZ - 0.04] });
    lampBracket.dispose();
    const lampBox = new RoundedBoxGeometry(0.48, 0.52, 0.5, 2, 0.05);
    bodyBatch.add(lampBox, ironMat, { pos: [0, 2.88, doorFrontZ - 0.02], castShadow: true });
    lampBox.dispose();
    const lampChimney = createCappedStackGeo(0.24, 0.09);
    bodyBatch.add(lampChimney, brassMat, { pos: [0, 3.12, doorFrontZ - 0.02] });
    lampChimney.dispose();
    const lampBezel = new THREE.TorusGeometry(0.2, 0.045, 8, 16);
    bodyBatch.add(lampBezel, brassMat, { pos: [0, 2.88, doorFrontZ + 0.23] });
    lampBezel.dispose();
    const lampLens = new THREE.CylinderGeometry(0.18, 0.18, 0.08, 16);
    bodyBatch.add(lampLens, glowMat, { pos: [0, 2.88, doorFrontZ + 0.22], rot: [Math.PI / 2, 0, 0] });
    lampLens.dispose();

    // NaN-proof soft warm headlamp glow cone
    const lightCone = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.8, 14, 1, true), beamMat);
    lightCone.rotation.x = -Math.PI / 2;
    lightCone.position.set(0, 2.82, doorFrontZ + 1.55);
    bodyGroup.add(lightCone);

    // Sculpted Lathe-Turned Victorian Sand Dome, Brass Steam Dome & Multi-Chime Whistle Pipes!
    const sandDomeGeo = createVictorianDomeGeo(0.42, 0.92);
    bodyBatch.add(sandDomeGeo, primaryMat, { pos: [0, 2.66, boilerZ + 0.42 * L], castShadow: true });
    sandDomeGeo.dispose();
    const sandRim = new THREE.TorusGeometry(0.4, 0.04, 6, 18);
    bodyBatch.add(sandRim, brassMat, {
      pos: [0, 3.24, boilerZ + 0.42 * L],
      rot: [Math.PI / 2, 0, 0],
    });
    sandRim.dispose();

    const steamDomeGeo = createVictorianDomeGeo(0.44, 1.02);
    bodyBatch.add(steamDomeGeo, brassMat, { pos: [0, 2.68, boilerZ - 0.72 * L], castShadow: true });
    steamDomeGeo.dispose();

    // 3-pipe brass chime whistle cluster mounted beside steam dome
    const wPipeGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.44, 8);
    for (const [wx, wy] of [
      [0.34, 3.12],
      [0.42, 3.04],
      [0.38, 3.18],
    ]) {
      bodyBatch.add(wPipeGeo, brassMat, { pos: [wx!, wy!, boilerZ - 0.88 * L] });
    }
    wPipeGeo.dispose();

    // Sculpted Curved Smokestack(s)
    const stackZ = smokeboxZ + 0.04;
    if (genome.smokestackStyle === 'diamond') {
      const stackGeo = createDiamondStackGeo();
      bodyBatch.add(stackGeo, ironMat, { pos: [0, 2.74, stackZ], castShadow: true });
      stackGeo.dispose();
      const crownRim = new THREE.TorusGeometry(0.55, 0.042, 8, 18);
      bodyBatch.add(crownRim, brassMat, { pos: [0, 3.98, stackZ], rot: [Math.PI / 2, 0, 0] });
      crownRim.dispose();
      smokestackTipLocal = new THREE.Vector3(0, 4.3, stackZ);
    } else if (genome.smokestackStyle === 'twin') {
      const stackGeo = createCappedStackGeo(1.18, 0.28);
      for (const sz of [stackZ + 0.16, stackZ - 0.68]) {
        bodyBatch.add(stackGeo, ironMat, { pos: [0, 2.78, sz], castShadow: true });
        const rim = new THREE.TorusGeometry(0.32, 0.042, 8, 16);
        bodyBatch.add(rim, brassMat, { pos: [0, 3.9, sz], rot: [Math.PI / 2, 0, 0] });
        rim.dispose();
      }
      stackGeo.dispose();
      smokestackTipLocal = new THREE.Vector3(0, 4.02, stackZ - 0.2);
    } else {
      const stackGeo = createCappedStackGeo(1.22, 0.24);
      bodyBatch.add(stackGeo, ironMat, { pos: [0, 2.74, stackZ], castShadow: true });
      stackGeo.dispose();
      const rim = new THREE.TorusGeometry(0.28, 0.04, 8, 16);
      bodyBatch.add(rim, brassMat, { pos: [0, 3.9, stackZ], rot: [Math.PI / 2, 0, 0] });
      rim.dispose();
      smokestackTipLocal = new THREE.Vector3(0, 4.02, stackZ);
    }

    // Swinging Cast-Bronze Bell in Ornate Arch Yoke
    if (genome.hasBell) {
      const bellZ = stackZ - 0.72;
      const yokeGeo = new THREE.TorusGeometry(0.24, 0.036, 8, 14, Math.PI);
      bodyBatch.add(yokeGeo, ironMat, { pos: [0, 2.9, bellZ] });
      yokeGeo.dispose();
      const bellPts = [
        new THREE.Vector2(0.04, 0.28),
        new THREE.Vector2(0.11, 0.24),
        new THREE.Vector2(0.14, 0.1),
        new THREE.Vector2(0.2, 0.0),
      ];
      const bellGeo = new THREE.LatheGeometry(bellPts, 14);
      bodyBatch.add(bellGeo, brassMat, { pos: [0, 2.84, bellZ] });
      bellGeo.dispose();
    }

    // Sculpted Multi-Bar Beveled Iron Cowcatcher!
    addSculptedCowcatcher(
      bodyBatch,
      2.02,
      isGiant ? 1.9 : 1.6,
      0.94,
      0.14,
      frameLen * 0.5,
      ironMat,
      brassMat,
    );

    if (isClimber) {
      const bumper = new RoundedBoxGeometry(2.14, 0.3, 0.28, 2, 0.04);
      bodyBatch.add(bumper, secondaryMat, { pos: [0, 1.12, frameLen * 0.5 + 0.14] });
      bumper.dispose();
    }

    // ==================== ARCHITECTURAL VICTORIAN ENGINEER CAB ====================
    const cabZ = -frameLen * 0.5 + 1.12;
    const cabLen = 2.16;
    const cabLower = new RoundedBoxGeometry(2.22, 1.18, cabLen, 3, 0.06);
    bodyBatch.add(cabLower, primaryMat, { pos: [0, 1.66, cabZ], castShadow: true, receiveShadow: true });
    cabLower.dispose();

    // Raised brass wainscoting belt molding around cab waist
    const beltMolding = new RoundedBoxGeometry(2.28, 0.08, cabLen + 0.05, 2, 0.02);
    bodyBatch.add(beltMolding, brassMat, { pos: [0, 2.24, cabZ] });
    beltMolding.dispose();

    // True arched-top Victorian side window walls (ExtrudeGeometry with curved arch cutouts!)
    const sideWallGeo = createVictorianCabWallGeo(cabLen, 1.08, 0.14);
    for (const sx of [-1.04, 1.04]) {
      bodyBatch.add(sideWallGeo, primaryMat, { pos: [sx, 2.22, cabZ], castShadow: true });
      // Brass side cab grab-irons at rear doorway!
      const grabGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.35, 6);
      bodyBatch.add(grabGeo, brassMat, { pos: [sx * 1.11, 2.18, cabZ - cabLen * 0.48] });
      grabGeo.dispose();
    }
    sideWallGeo.dispose();

    // Front cab bulkhead wall + warm recessed interior + glowing firebox grate + brass pressure dials!
    const frontWall = new RoundedBoxGeometry(2.18, 1.06, 0.16, 2, 0.03);
    bodyBatch.add(frontWall, primaryMat, { pos: [0, 2.74, cabZ + cabLen * 0.46] });
    frontWall.dispose();

    const cabInner = new THREE.BoxGeometry(1.84, 1.02, 1.56);
    bodyBatch.add(cabInner, darkCabInterior, { pos: [0, 2.66, cabZ + 0.04] });
    cabInner.dispose();

    const fireboxGrate = new RoundedBoxGeometry(0.76, 0.44, 0.16, 2, 0.03);
    bodyBatch.add(fireboxGrate, emberMat, { pos: [0, 1.92, cabZ + 0.78] });
    fireboxGrate.dispose();

    // Sweeping Curved Clerestory Cab Roof + raised ventilator monitor skylight!
    const roofGeo = createArchedCabRoofGeo(2.58, cabLen + 0.68, 0.42);
    bodyBatch.add(roofGeo, secondaryMat, { pos: [0, 3.24, cabZ - 0.12], castShadow: true });
    roofGeo.dispose();

    const monitorGeo = new RoundedBoxGeometry(1.12, 0.22, cabLen * 0.62, 2, 0.04);
    bodyBatch.add(monitorGeo, ironMat, { pos: [0, 3.64, cabZ - 0.06], castShadow: true });
    monitorGeo.dispose();

    // Heritage painted brass-framed nameplate on cab flanks
    const plateTex = createNameplateTexture(genome.name, '#1b1d24', genome.secondaryColor);
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.5 });
    for (const sx of [-1.13, 1.13]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.36), plateMat);
      plate.position.set(sx, 1.58, cabZ);
      plate.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      bodyGroup.add(plate);
    }

    lassoAnchorLocal = new THREE.Vector3(0, 2.85, stackZ);
    riderSeatLocal = new THREE.Vector3(0, 3.76, cabZ - 0.06);
  }

  // Flush ALL ~140 sculpted body parts into just ~7 batched GPU draw calls!
  bodyBatch.flushInto(bodyGroup);

  // ==================== ANIMATED SPOKED DRIVING WHEELS & CONNECTING RODS ====================
  const wheelCount = isGiant ? 6 : isStreamliner ? 4 : 3;
  const driveRadius = isGiant ? 0.8 : isClimber ? 0.66 : 0.76;
  const startZ = -frameLen * 0.36;
  const endZ = frameLen * 0.34;
  for (let i = 0; i < wheelCount; i++) {
    const t = i / (wheelCount - 1);
    const wz = startZ + (endZ - startZ) * t;
    const isPilot = i === wheelCount - 1 && !isClimber;
    const r = isPilot ? driveRadius * 0.62 : driveRadius;
    for (const side of [-1, 1]) {
      const w = buildSculptedWheel(r, 0.19, wheelMat, steelRimMat);
      w.position.set(side * 0.94, r, wz);
      bodyGroup.add(w);
      wheels.push(w);
    }
  }

  // Forged fluted steel main connecting rods
  const rodLen = Math.max(1.85, (endZ - startZ) * 0.7);
  const rodGeo = new RoundedBoxGeometry(0.09, 0.12, rodLen, 2, 0.02);
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(rodGeo, steelRimMat);
    const baseY = driveRadius;
    const baseZ = (startZ + endZ) * 0.44;
    rod.position.set(side * 1.1, baseY, baseZ);
    bodyGroup.add(rod);
    rods.push({ mesh: rod, baseY, baseZ, side });
  }

  // Mountain Climber brass rack-and-pinion cog gears underneath chassis
  if (genome.hasCogGears) {
    for (const cz of [-1.0, 0.4, 1.7]) {
      const cog = buildSculptedCogGear(0.6, brassMat);
      cog.position.set(0, 0.58, cz * L);
      bodyGroup.add(cog);
      cogGears.push(cog);
    }
  }

  // ==================== SCULPTED ARTICULATED COAL TENDER (BATCHED!) ====================
  let tenderGroup: THREE.Group | null = null;
  if (genome.hasTender) {
    tenderGroup = new THREE.Group();
    const hitchZ = -frameLen * 0.5 - 0.26;
    tenderGroup.position.set(0, 0, hitchZ);
    root.add(tenderGroup);

    const tBatch = new MaterialBatcher();
    const tLen = (isGiant ? 4.35 : 3.35) * L;
    const tCenterZ = -tLen * 0.5 - 0.34;

    const tFrame = new RoundedBoxGeometry(1.98, 0.26, tLen + 0.28, 2, 0.04);
    tBatch.add(tFrame, ironMat, { pos: [0, 0.82, tCenterZ] });
    tFrame.dispose();

    const tBody = new RoundedBoxGeometry(2.02, 1.32, tLen, 3, 0.07);
    tBatch.add(tBody, primaryMat, { pos: [0, 1.54, tCenterZ], castShadow: true, receiveShadow: true });
    tBody.dispose();

    // Flared Victorian upper coal coping rim
    const tFlare = new RoundedBoxGeometry(2.22, 0.18, tLen + 0.18, 3, 0.05);
    tBatch.add(tFlare, secondaryMat, { pos: [0, 2.22, tCenterZ], castShadow: true });
    tFlare.dispose();

    // Rear water-fill hatch cover & rear iron boarding ladder!
    const hatch = new THREE.CylinderGeometry(0.32, 0.35, 0.16, 14);
    tBatch.add(hatch, ironMat, { pos: [0, 2.32, -tLen - 0.04] });
    hatch.dispose();

    const railGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.4, 6);
    const rungGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.38, 6);
    for (const lx of [0.58, 0.92]) {
      tBatch.add(railGeo, ironMat, { pos: [lx, 1.55, -tLen - 0.36] });
    }
    for (let r = 0; r < 5; r++) {
      tBatch.add(rungGeo, ironMat, { pos: [0.75, 1.0 + r * 0.28, -tLen - 0.36], rot: [0, 0, Math.PI / 2] });
    }
    railGeo.dispose();
    rungGeo.dispose();

    // Sculpted multi-chunk anthracite coal pile inside bunker
    const coalMain = new THREE.DodecahedronGeometry(0.95, 1);
    tBatch.add(coalMain, coalMat, {
      pos: [0, 2.28, tCenterZ + 0.18],
      scale: [0.92, 0.56, tLen * 0.38],
    });
    coalMain.dispose();

    // Ornate brass-housed ruby tail lantern on rear bracket
    const tailBox = new RoundedBoxGeometry(0.24, 0.32, 0.22, 2, 0.04);
    tBatch.add(tailBox, brassMat, { pos: [0, 1.94, -tLen - 0.38] });
    tailBox.dispose();
    const tailLens = new THREE.SphereGeometry(0.1, 10, 8);
    tBatch.add(tailLens, tailGlowMat, { pos: [0, 1.94, -tLen - 0.48] });
    tailLens.dispose();

    tBatch.flushInto(tenderGroup);

    // Animated tender bogie wheels
    const tWheelZs = isGiant ? [-0.85, -1.9, -tLen + 1.4, -tLen + 0.4] : [-0.95, -tLen + 0.44];
    for (const wz of tWheelZs) {
      for (const side of [-1, 1]) {
        const tw = buildSculptedWheel(0.46, 0.15, wheelMat, steelRimMat);
        tw.position.set(side * 0.9, 0.46, wz - 0.2);
        tenderGroup.add(tw);
        wheels.push(tw);
      }
    }
  }

  root.scale.setScalar(genome.scale);

  let wheelPhase = 0;
  let tenderAngle = 0;

  return {
    root,
    bodyGroup,
    tenderGroup,
    wheels,
    rods,
    cogGears,
    smokestackTipLocal,
    lassoAnchorLocal,
    riderSeatLocal,
    updateAnimation(dt: number, speed: number, turnRate: number) {
      const spin = (speed / (driveRadius * genome.scale)) * dt;
      wheelPhase += spin;
      for (const w of wheels) {
        w.rotation.x += spin;
      }
      for (const r of rods) {
        const phase = wheelPhase + (r.side > 0 ? 0 : Math.PI * 0.5);
        r.mesh.position.y = r.baseY + Math.sin(phase) * 0.2;
        r.mesh.position.z = r.baseZ + Math.cos(phase) * 0.2;
      }
      for (const cg of cogGears) {
        cg.rotation.x += spin * 1.6;
      }

      if (Math.abs(speed) > 0.4) {
        bodyGroup.position.y = Math.abs(Math.sin(wheelPhase * 2)) * 0.04;
        bodyGroup.rotation.z = Math.sin(wheelPhase) * 0.016 - turnRate * 0.045;
      } else {
        bodyGroup.position.y *= 0.85;
        bodyGroup.rotation.z *= 0.85;
      }

      if (tenderGroup) {
        const targetTenderYaw = Math.max(-0.52, Math.min(0.52, -turnRate * 0.38));
        tenderAngle += (targetTenderYaw - tenderAngle) * Math.min(1, dt * 6);
        tenderGroup.rotation.y = tenderAngle;
      }
    },
    getWorldSmokestackTip(target = new THREE.Vector3()): THREE.Vector3 {
      return bodyGroup.localToWorld(target.copy(smokestackTipLocal));
    },
    getWorldLassoAnchor(target = new THREE.Vector3()): THREE.Vector3 {
      return bodyGroup.localToWorld(target.copy(lassoAnchorLocal));
    },
    getWorldRiderSeat(target = new THREE.Vector3()): THREE.Vector3 {
      return bodyGroup.localToWorld(target.copy(riderSeatLocal));
    },
  };
}
