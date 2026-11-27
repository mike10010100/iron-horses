import * as THREE from 'three';
import type { LocomotiveGenome } from '../../shared/types';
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
  updateAnimation(dt: number, speed: number, turnRate: number): void;
  getWorldSmokestackTip(target?: THREE.Vector3): THREE.Vector3;
  getWorldLassoAnchor(target?: THREE.Vector3): THREE.Vector3;
  getWorldRiderSeat(target?: THREE.Vector3): THREE.Vector3;
}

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
  ctx.fillStyle = fg;
  ctx.font = 'bold 29px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Authentic spoked steam locomotive wheel with steel flange, counterweight & crisp radial spokes */
function buildSpokedWheel(
  radius: number,
  thickness: number,
  wheelMat: THREE.Material,
  rimMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  // Outer steel tire flange
  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.05, 0.065, 8, 22), rimMat);
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  g.add(tire);

  // Inner painted rim ring
  const innerRim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.13, 0.055, 6, 20), wheelMat);
  innerRim.rotation.y = Math.PI / 2;
  g.add(innerRim);

  // Center crank hub
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, thickness * 1.15, 12),
    wheelMat,
  );
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  // Steel counterweight crescent on driving wheel
  const cw = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.82, radius * 0.82, thickness * 0.65, 10, 1, false, -0.55, 1.1),
    wheelMat,
  );
  cw.rotation.z = Math.PI / 2;
  g.add(cw);

  // 6 fine radial spokes
  const spokeGeo = new THREE.BoxGeometry(thickness * 0.62, radius * 1.82, Math.max(0.04, radius * 0.09));
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(spokeGeo, wheelMat);
    spoke.rotation.x = (i * Math.PI) / 6;
    g.add(spoke);
  }
  return g;
}

/** Authentic multi-bar slatted iron Western cowcatcher (pilot) */
function buildSlattedCowcatcher(
  width: number,
  length: number,
  height: number,
  mat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  // Bottom V-frame rails
  const sideLen = Math.hypot(width * 0.5, length);
  const sideAng = Math.atan2(width * 0.5, length);
  for (const s of [-1, 1]) {
    const baseBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, sideLen), mat);
    baseBar.position.set(s * width * 0.25, 0.1, length * 0.5);
    baseBar.rotation.y = -s * sideAng;
    baseBar.castShadow = true;
    g.add(baseBar);
  }
  // Top horizontal pilot beam
  const beam = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.22, 0.24), mat);
  beam.position.set(0, height, 0);
  beam.castShadow = true;
  g.add(beam);

  // 9 angled iron pilot slats radiating cleanly from beam to bottom V!
  const slats = 9;
  for (let i = 0; i < slats; i++) {
    const u = (i / (slats - 1)) * 2 - 1; // -1..1
    const topX = u * (width * 0.44);
    const botX = u * (width * 0.48);
    const botZ = (1 - Math.abs(u)) * length;
    const dx = botX - topX;
    const dy = 0.08 - height;
    const dz = botZ;
    const slatLen = Math.hypot(dx, dy, dz);
    const slat = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, slatLen, 6), mat);
    slat.position.set((topX + botX) * 0.5, (height + 0.08) * 0.5, dz * 0.5);
    slat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
    slat.castShadow = true;
    g.add(slat);
  }
  return g;
}

function buildCogGear(radius: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.24, 14), mat);
  core.rotation.z = Math.PI / 2;
  g.add(core);
  const toothGeo = new THREE.BoxGeometry(0.28, radius * 0.4, 0.18);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const t = new THREE.Mesh(toothGeo, mat);
    t.position.set(0, Math.cos(a) * radius, Math.sin(a) * radius);
    t.rotation.x = a;
    g.add(t);
  }
  return g;
}

/** Smooth bullet-nose lathe geometry for Art Deco Streamliners */
function createStreamlinerNoseGeometry(radius: number, length: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 = tip, 1 = rear base
    const r = t ** 0.52 * radius;
    const y = (1 - t) * length;
    pts.push(new THREE.Vector2(Math.max(0.01, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Generates high-detail weathered steam locomotives from any purebred or hybrid LocomotiveGenome.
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
  const primaryMat = new THREE.MeshStandardMaterial({
    color: genome.primaryColor,
    map: isStreamliner ? null : (textures?.metalSteel ?? null),
    normalMap: isStreamliner ? null : metalNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    envMap,
    envMapIntensity: isStreamliner ? 1.15 : 0.78,
    roughness: isStreamliner ? 0.18 : 0.42,
    metalness: isStreamliner ? 0.62 : 0.45,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: genome.secondaryColor,
    envMap,
    envMapIntensity: 1.0,
    roughness: 0.24,
    metalness: 0.72,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#202329',
    map: textures?.metalSteel ?? null,
    normalMap: metalNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMap,
    envMapIntensity: 0.65,
    roughness: 0.48,
    metalness: 0.72,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#e0b148',
    envMap,
    envMapIntensity: 1.25,
    roughness: 0.2,
    metalness: 0.9,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: genome.wheelColor,
    roughness: 0.38,
    metalness: 0.48,
  });
  const steelRimMat = new THREE.MeshStandardMaterial({
    color: '#d4dbe4',
    envMap,
    envMapIntensity: 1.05,
    roughness: 0.22,
    metalness: 0.9,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    color: '#18181c',
    roughness: 0.92,
    flatShading: true,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#fff6d1',
    emissive: '#ffd573',
    emissiveIntensity: 2.6,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: '#ff6a1a',
    emissive: '#ff5200',
    emissiveIntensity: 2.2,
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
        // Pure algebraic NaN-proof falloff (zero pow() on zero/negative bases, guarded normal lengths)
        float t = clamp(vUv.y, 0.0, 1.0);
        float axial = smoothstep(0.0, 0.9, t) * t * t;
        float nLen = length(vViewNorm);
        float vLen = length(vViewDir);
        float ndotv = (nLen > 0.0001 && vLen > 0.0001)
          ? clamp(abs(dot(vViewNorm / nLen, vViewDir / vLen)), 0.0, 1.0)
          : 0.0;
        float edge = ndotv * ndotv;
        float alpha = clamp(axial * edge * 0.20, 0.0, 0.25);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#182433',
    roughness: 0.08,
    metalness: 0.72,
  });
  const darkCabInterior = new THREE.MeshStandardMaterial({
    color: '#1c1512',
    emissive: '#4d1f0a',
    emissiveIntensity: 0.45,
    roughness: 0.9,
  });

  // Heavy iron undercarriage chassis frame
  const frameLen = (isGiant ? 7.4 : 6.1) * L;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.42, frameLen), ironMat);
  frame.position.set(0, 0.88, 0);
  frame.castShadow = true;
  frame.receiveShadow = true;
  bodyGroup.add(frame);

  let smokestackTipLocal = new THREE.Vector3(0, 3.6, 1.85 * L);
  let lassoAnchorLocal = new THREE.Vector3(0, 2.5, 1.8 * L);
  let riderSeatLocal = new THREE.Vector3(0, 3.35, -1.65 * L);

  if (isStreamliner) {
    // Sculpted Art Deco Bullet / Dreyfuss / Mallard Streamliner! (00:10, 00:15, 00:17)
    const shroudLen = 5.4 * L;
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 0.98, shroudLen, 24), primaryMat);
    shroud.rotation.x = Math.PI / 2;
    shroud.scale.set(1.04, 1.0, 1.15);
    shroud.position.set(0, 1.72, -0.3 * L);
    shroud.castShadow = true;
    bodyGroup.add(shroud);

    // Tapered aerodynamic skirting with clean wheel cutouts
    const upperSkirt = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.72, shroudLen + 0.4), primaryMat);
    upperSkirt.position.set(0, 1.48, -0.3 * L);
    upperSkirt.castShadow = true;
    bodyGroup.add(upperSkirt);

    // Smooth LatheGeometry sculpted bullet nose!
    const nose = new THREE.Mesh(createStreamlinerNoseGeometry(0.98, 2.15 * L), primaryMat);
    nose.scale.set(1.04, 1.14, 1.0);
    nose.position.set(0, 1.66, shroudLen * 0.5 - 0.34 * L);
    nose.castShadow = true;
    bodyGroup.add(nose);

    // Twin Art Deco racing stripes + chrome nose trim + dorsal fin
    for (const sx of [-1.02, 1.02]) {
      const stripeMain = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.19, shroudLen + 1.15), secondaryMat);
      stripeMain.position.set(sx, 1.56, -0.02 * L);
      bodyGroup.add(stripeMain);
      const stripeThin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, shroudLen + 0.8), steelRimMat);
      stripeThin.position.set(sx, 1.36, -0.1 * L);
      bodyGroup.add(stripeThin);
    }
    const dorsalFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, shroudLen + 0.5), secondaryMat);
    dorsalFin.position.set(0, 2.76, -0.25 * L);
    dorsalFin.castShadow = true;
    bodyGroup.add(dorsalFin);

    // Raked sleek panoramic cab windshield
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.52, 0.95), glassMat);
    windshield.position.set(0, 2.34, -1.65 * L);
    windshield.rotation.x = -0.38;
    bodyGroup.add(windshield);

    // Recessed nose headlight with chrome bezel
    const lampBezel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 16), steelRimMat);
    lampBezel.position.set(0, 1.66, shroudLen * 0.5 + 1.68 * L);
    bodyGroup.add(lampBezel);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.16, 14), glowMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 1.66, shroudLen * 0.5 + 1.66 * L);
    bodyGroup.add(lamp);

    // Swept integrated exhaust cowl
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.48, 14), ironMat);
    stack.position.set(0, 2.94, 1.35 * L);
    bodyGroup.add(stack);

    smokestackTipLocal = new THREE.Vector3(0, 3.25, 1.35 * L);
    lassoAnchorLocal = new THREE.Vector3(0, 2.5, 1.2 * L);
    riderSeatLocal = new THREE.Vector3(0, 2.98, -1.55 * L);
  } else {
    // Classic Western 4-4-0, Mountain Cog Climber, or Colossal Articulated Giant!
    const boilerRadius = isGiant ? 1.02 : isClimber ? 0.8 : 0.82;
    const boilerLen = (isGiant ? 5.65 : isClimber ? 3.55 : 4.25) * L;
    const boilerZ = (isGiant ? 0.85 : 0.65) * L;

    // Main riveted boiler barrel
    const boiler = new THREE.Mesh(
      new THREE.CylinderGeometry(boilerRadius, boilerRadius * 1.03, boilerLen, 22),
      primaryMat,
    );
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 1.94, boilerZ);
    boiler.castShadow = true;
    boiler.receiveShadow = true;
    bodyGroup.add(boiler);

    // Riveted black iron smokebox front section + bolted circular door + brass numberplate!
    const smokeboxLen = isGiant ? 1.55 : 1.15;
    const smokeboxZ = boilerZ + boilerLen * 0.5 - smokeboxLen * 0.35;
    const smokebox = new THREE.Mesh(
      new THREE.CylinderGeometry(boilerRadius * 1.035, boilerRadius * 1.035, smokeboxLen, 22),
      ironMat,
    );
    smokebox.rotation.x = Math.PI / 2;
    smokebox.position.set(0, 1.94, smokeboxZ);
    smokebox.castShadow = true;
    bodyGroup.add(smokebox);

    const doorFrontZ = smokeboxZ + smokeboxLen * 0.5;
    const door = new THREE.Mesh(
      new THREE.CylinderGeometry(boilerRadius * 0.72, boilerRadius * 0.78, 0.14, 18),
      ironMat,
    );
    door.rotation.x = Math.PI / 2;
    door.position.set(0, 1.94, doorFrontZ + 0.05);
    bodyGroup.add(door);

    const numPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12), brassMat);
    numPlate.rotation.x = Math.PI / 2;
    numPlate.position.set(0, 1.94, doorFrontZ + 0.12);
    bodyGroup.add(numPlate);

    // Side running-board walkways + gleaming handrails along the entire boiler!
    for (const side of [-1, 1]) {
      const walkway = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, boilerLen + 0.5), ironMat);
      walkway.position.set(side * (boilerRadius + 0.14), 1.46, boilerZ);
      walkway.castShadow = true;
      bodyGroup.add(walkway);

      const handrail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, boilerLen + 0.2, 6), brassMat);
      handrail.rotation.x = Math.PI / 2;
      handrail.position.set(side * (boilerRadius + 0.18), 2.18, boilerZ);
      bodyGroup.add(handrail);

      // External horizontal steam cylinders (piston chests) near front pilot!
      const steamChest = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.05, 12), ironMat);
      steamChest.rotation.x = Math.PI / 2;
      steamChest.position.set(side * 1.08, 0.92, smokeboxZ - 0.1);
      steamChest.castShadow = true;
      bodyGroup.add(steamChest);

      if (isGiant) {
        // Big Boy air compressor tanks along flanks
        const airTank = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.2, 10), ironMat);
        airTank.rotation.x = Math.PI / 2;
        airTank.position.set(side * (boilerRadius + 0.18), 1.24, boilerZ - 0.2);
        bodyGroup.add(airTank);
      }
    }

    // Gleaming brass boiler bands
    for (const bz of [-1.2, -0.2, 0.8, 1.6]) {
      const zPos = boilerZ + bz * L;
      if (zPos > smokeboxZ - smokeboxLen * 0.45 || zPos < boilerZ - boilerLen * 0.48) continue;
      const band = new THREE.Mesh(new THREE.TorusGeometry(boilerRadius + 0.03, 0.035, 6, 22), brassMat);
      band.position.set(0, 1.94, zPos);
      bodyGroup.add(band);
    }

    // Streamline cowl hybrid trait
    if (genome.hasStreamlineCowl) {
      const cowl = new THREE.Mesh(createStreamlinerNoseGeometry(boilerRadius * 1.04, 1.3), secondaryMat);
      cowl.position.set(0, 1.94, doorFrontZ);
      bodyGroup.add(cowl);
    }

    // Authentic Brass-Trimmed Box Headlamp on front bracket
    const lampBracket = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.48), ironMat);
    lampBracket.position.set(0, 2.52, doorFrontZ - 0.06);
    bodyGroup.add(lampBracket);
    const lampBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.44), ironMat);
    lampBox.position.set(0, 2.8, doorFrontZ - 0.04);
    bodyGroup.add(lampBox);
    const lampLens = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 14), glowMat);
    lampLens.rotation.x = Math.PI / 2;
    lampLens.position.set(0, 2.8, doorFrontZ + 0.18);
    bodyGroup.add(lampLens);

    // Soft fresnel-feathered volumetric headlamp glow (zero hard edges; catches HDR bloom!)
    const lightCone = new THREE.Mesh(new THREE.ConeGeometry(0.68, 3.2, 16, 1, true), beamMat);
    lightCone.rotation.x = -Math.PI / 2;
    lightCone.position.set(0, 2.74, doorFrontZ + 1.72);
    bodyGroup.add(lightCone);

    // Fluted Steam Dome + Sand Dome + Brass Steam Whistle Pipe
    const sandDome = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.56, 14), primaryMat);
    sandDome.position.set(0, 2.84, boilerZ + 0.4 * L);
    sandDome.castShadow = true;
    bodyGroup.add(sandDome);
    const sandCap = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), brassMat);
    sandCap.position.set(0, 3.12, boilerZ + 0.4 * L);
    bodyGroup.add(sandCap);

    const steamDome = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.62, 14), brassMat);
    steamDome.position.set(0, 2.88, boilerZ - 0.75 * L);
    steamDome.castShadow = true;
    bodyGroup.add(steamDome);
    const steamCap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10), brassMat);
    steamCap.position.set(0, 3.18, boilerZ - 0.75 * L);
    bodyGroup.add(steamCap);

    const whistlePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.48, 8), brassMat);
    whistlePipe.position.set(0.28, 3.05, boilerZ - 0.9 * L);
    bodyGroup.add(whistlePipe);

    // Smokestack(s)
    const stackZ = smokeboxZ + 0.05;
    if (genome.smokestackStyle === 'diamond') {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.85, 14), ironMat);
      stem.position.set(0, 3.1, stackZ);
      stem.castShadow = true;
      bodyGroup.add(stem);
      const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.22, 0.48, 14), ironMat);
      flare.position.set(0, 3.7, stackZ);
      flare.castShadow = true;
      bodyGroup.add(flare);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.5, 0.22, 14), brassMat);
      cap.position.set(0, 4.04, stackZ);
      bodyGroup.add(cap);
      smokestackTipLocal = new THREE.Vector3(0, 4.2, stackZ);
    } else if (genome.smokestackStyle === 'twin') {
      for (const sz of [stackZ + 0.15, stackZ - 0.68]) {
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.92, 14), ironMat);
        s.position.set(0, 3.22, sz);
        s.castShadow = true;
        bodyGroup.add(s);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 6, 14), brassMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(0, 3.66, sz);
        bodyGroup.add(rim);
      }
      smokestackTipLocal = new THREE.Vector3(0, 3.82, stackZ - 0.2);
    } else {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 1.05, 14), ironMat);
      s.position.set(0, 3.2, stackZ);
      s.castShadow = true;
      bodyGroup.add(s);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 6, 14), brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 3.72, stackZ);
      bodyGroup.add(rim);
      smokestackTipLocal = new THREE.Vector3(0, 3.88, stackZ);
    }

    // Swinging Brass Bell on Yoke!
    if (genome.hasBell) {
      const bellZ = stackZ - 0.72;
      const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 6, 12, Math.PI), ironMat);
      yoke.position.set(0, 2.86, bellZ);
      bodyGroup.add(yoke);
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.28, 12), brassMat);
      bell.position.set(0, 2.94, bellZ);
      bodyGroup.add(bell);
    }

    // Authentic Multi-Bar Slatted Iron Cowcatcher!
    const cowcatcher = buildSlattedCowcatcher(1.96, isGiant ? 1.85 : 1.55, 0.92, ironMat);
    cowcatcher.position.set(0, 0.14, frameLen * 0.5);
    bodyGroup.add(cowcatcher);

    if (isClimber) {
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.28, 0.26), secondaryMat);
      bumper.position.set(0, 1.1, frameLen * 0.5 + 0.1);
      bodyGroup.add(bumper);
    }

    // Ornate Western Engineer Cab with Recessed Open Windows & Arched Barrel Roof!
    const cabZ = -frameLen * 0.5 + 1.08;
    const cabLower = new THREE.Mesh(new THREE.BoxGeometry(2.14, 1.15, 2.02), primaryMat);
    cabLower.position.set(0, 1.66, cabZ);
    cabLower.castShadow = true;
    cabLower.receiveShadow = true;
    bodyGroup.add(cabLower);

    // Warm dark recessed cab interior + glowing ember firebox furnace grate!
    const cabInner = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.0, 1.72), darkCabInterior);
    cabInner.position.set(0, 2.62, cabZ);
    bodyGroup.add(cabInner);
    const fireboxGrate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.16), emberMat);
    fireboxGrate.position.set(0, 1.88, cabZ + 0.78);
    bodyGroup.add(fireboxGrate);

    // Cab corner window pillars
    const pillarGeo = new THREE.BoxGeometry(0.18, 1.02, 0.18);
    for (const sx of [-0.98, 0.98]) {
      for (const sz of [-0.92, 0.0, 0.92]) {
        const pillar = new THREE.Mesh(pillarGeo, primaryMat);
        pillar.position.set(sx, 2.68, cabZ + sz);
        pillar.castShadow = true;
        bodyGroup.add(pillar);
      }
    }
    // Front & rear cab walls
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(2.14, 1.02, 0.16), primaryMat);
    frontWall.position.set(0, 2.68, cabZ + 0.94);
    bodyGroup.add(frontWall);

    // Authentic Curved Arched Cab Roof (replaces blocky flat box!)
    const roofArc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.38, 2.52, 16, 1, false, -0.78, 1.56),
      secondaryMat,
    );
    roofArc.rotation.x = Math.PI / 2;
    roofArc.scale.set(1.0, 1.0, 0.36);
    roofArc.position.set(0, 2.86, cabZ - 0.04);
    roofArc.castShadow = true;
    bodyGroup.add(roofArc);

    // Custom painted nameplate on cab sides
    const plateTex = createNameplateTexture(genome.name, '#1b202b', genome.secondaryColor);
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.55 });
    for (const sx of [-1.08, 1.08]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.36), plateMat);
      plate.position.set(sx, 1.54, cabZ);
      plate.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      bodyGroup.add(plate);
    }

    lassoAnchorLocal = new THREE.Vector3(0, 2.75, stackZ);
    riderSeatLocal = new THREE.Vector3(0, 3.42, cabZ);
  }

  // Spoked Driving & Pilot Wheels + Reciprocating Piston Rods!
  const wheelCount = isGiant ? 6 : isStreamliner ? 4 : 3;
  const driveRadius = isGiant ? 0.78 : isClimber ? 0.64 : 0.74;
  const startZ = -frameLen * 0.36;
  const endZ = frameLen * 0.34;
  for (let i = 0; i < wheelCount; i++) {
    const t = i / (wheelCount - 1);
    const wz = startZ + (endZ - startZ) * t;
    const isPilot = i === wheelCount - 1 && !isClimber;
    const r = isPilot ? driveRadius * 0.62 : driveRadius;
    for (const side of [-1, 1]) {
      const w = buildSpokedWheel(r, 0.18, wheelMat, steelRimMat);
      w.position.set(side * 0.92, r, wz);
      bodyGroup.add(w);
      wheels.push(w);
    }
  }

  const rodLen = Math.max(1.8, (endZ - startZ) * 0.68);
  const rodGeo = new THREE.BoxGeometry(0.08, 0.11, rodLen);
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(rodGeo, steelRimMat);
    const baseY = driveRadius;
    const baseZ = (startZ + endZ) * 0.44;
    rod.position.set(side * 1.08, baseY, baseZ);
    bodyGroup.add(rod);
    rods.push({ mesh: rod, baseY, baseZ, side });
  }

  // Mountain Climber Rack-and-Pinion Cog Gears underneath chassis
  if (genome.hasCogGears) {
    for (const cz of [-1.0, 0.4, 1.7]) {
      const cog = buildCogGear(0.58, brassMat);
      cog.position.set(0, 0.56, cz * L);
      bodyGroup.add(cog);
      cogGears.push(cog);
    }
  }

  // Articulated Riveted Coal Tender with flared bunker & dual wheel bogies
  let tenderGroup: THREE.Group | null = null;
  if (genome.hasTender) {
    tenderGroup = new THREE.Group();
    const hitchZ = -frameLen * 0.5 - 0.24;
    tenderGroup.position.set(0, 0, hitchZ);
    root.add(tenderGroup);

    const tLen = (isGiant ? 4.2 : 3.2) * L;
    const tFrame = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.24, tLen + 0.2), ironMat);
    tFrame.position.set(0, 0.82, -tLen * 0.5 - 0.32);
    tenderGroup.add(tFrame);

    const tBody = new THREE.Mesh(new THREE.BoxGeometry(1.96, 1.32, tLen), primaryMat);
    tBody.position.set(0, 1.54, -tLen * 0.5 - 0.32);
    tBody.castShadow = true;
    tBody.receiveShadow = true;
    tenderGroup.add(tBody);

    // Flared top bunker rim
    const tTrim = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.14, tLen + 0.14), secondaryMat);
    tTrim.position.set(0, 2.22, -tLen * 0.5 - 0.32);
    tenderGroup.add(tTrim);

    // Faceted coal heap inside tender bunker + glowing rear ruby tail lantern!
    const coal = new THREE.Mesh(new THREE.DodecahedronGeometry(0.92, 1), coalMat);
    coal.scale.set(0.92, 0.54, tLen * 0.42);
    coal.position.set(0, 2.26, -tLen * 0.5 - 0.32);
    tenderGroup.add(coal);
    const tailLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), tailGlowMat);
    tailLamp.position.set(0, 1.92, -tLen - 0.36);
    tenderGroup.add(tailLamp);

    // Tender bogie wheels
    const tWheelZs = isGiant ? [-0.85, -1.9, -tLen + 1.4, -tLen + 0.4] : [-0.92, -tLen + 0.42];
    for (const wz of tWheelZs) {
      for (const side of [-1, 1]) {
        const tw = buildSpokedWheel(0.46, 0.15, wheelMat, steelRimMat);
        tw.position.set(side * 0.88, 0.46, wz - 0.2);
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
      for (const cog of cogGears) {
        cog.rotation.x += spin * 1.4;
      }
      for (const rod of rods) {
        const crankR = 0.2;
        const phase = wheelPhase + (rod.side > 0 ? 0 : Math.PI * 0.5);
        rod.mesh.position.y = rod.baseY + Math.sin(phase) * crankR;
        rod.mesh.position.z = rod.baseZ + Math.cos(phase) * crankR;
      }
      if (tenderGroup) {
        const targetAngle = Math.max(-0.55, Math.min(0.55, -turnRate * 0.32));
        tenderAngle += (targetAngle - tenderAngle) * Math.min(1, dt * 6);
        tenderGroup.rotation.y = tenderAngle;
      }
    },
    getWorldSmokestackTip(target = new THREE.Vector3()): THREE.Vector3 {
      return target.copy(smokestackTipLocal).applyMatrix4(bodyGroup.matrixWorld);
    },
    getWorldLassoAnchor(target = new THREE.Vector3()): THREE.Vector3 {
      return target.copy(lassoAnchorLocal).applyMatrix4(bodyGroup.matrixWorld);
    },
    getWorldRiderSeat(target = new THREE.Vector3()): THREE.Vector3 {
      return target.copy(riderSeatLocal).applyMatrix4(bodyGroup.matrixWorld);
    },
  };
}
