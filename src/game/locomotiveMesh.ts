import * as THREE from 'three';
import type { LocomotiveGenome } from '../../shared/types';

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
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSpokedWheel(
  radius: number,
  thickness: number,
  wheelMat: THREE.Material,
  rimMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thickness, 16), rimMat);
  rim.rotation.z = Math.PI / 2;
  rim.castShadow = true;
  g.add(rim);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.84, radius * 0.84, thickness * 1.08, 12),
    wheelMat
  );
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  // Visible cross spokes so wheel rotation reads crisply at any speed!
  const spokeGeo = new THREE.BoxGeometry(thickness * 1.18, radius * 1.75, radius * 0.14);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (i * Math.PI) / 3;
    g.add(spoke);
  }
  return g;
}

function buildCogGear(radius: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.28, 12), mat);
  core.rotation.z = Math.PI / 2;
  g.add(core);
  const toothGeo = new THREE.BoxGeometry(0.32, radius * 0.42, 0.22);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const t = new THREE.Mesh(toothGeo, mat);
    t.position.set(0, Math.cos(a) * radius, Math.sin(a) * radius);
    t.rotation.x = a;
    g.add(t);
  }
  return g;
}

/**
 * Generates a rich procedural 3D locomotive mesh from any purebred or hybrid LocomotiveGenome.
 * Forward direction is +Z in local space.
 */
export function createLocomotiveVisual(genome: LocomotiveGenome): LocomotiveVisual {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const L = genome.lengthFactor;
  const wheels: THREE.Object3D[] = [];
  const rods: { mesh: THREE.Object3D; baseY: number; baseZ: number; side: number }[] = [];
  const cogGears: THREE.Object3D[] = [];

  const primaryMat = new THREE.MeshStandardMaterial({
    color: genome.primaryColor,
    roughness: genome.bodyStyle === 'streamliner' ? 0.26 : 0.48,
    metalness: genome.bodyStyle === 'streamliner' ? 0.42 : 0.35,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: genome.secondaryColor,
    roughness: 0.34,
    metalness: 0.52,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#1f2228',
    roughness: 0.56,
    metalness: 0.62,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#dfb043',
    roughness: 0.28,
    metalness: 0.78,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: genome.wheelColor,
    roughness: 0.44,
    metalness: 0.4,
  });
  const steelRimMat = new THREE.MeshStandardMaterial({
    color: '#bcc3cc',
    roughness: 0.32,
    metalness: 0.75,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    color: '#17171a',
    roughness: 0.95,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#fff4c2',
    emissive: '#ffcf66',
    emissiveIntensity: 1.4,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#233447',
    roughness: 0.12,
    metalness: 0.6,
  });

  // Base undercarriage frame
  const frameLen = 6.2 * L;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.45, frameLen), ironMat);
  frame.position.set(0, 0.92, 0);
  frame.castShadow = true;
  frame.receiveShadow = true;
  bodyGroup.add(frame);

  let smokestackTipLocal = new THREE.Vector3(0, 3.6, 1.85 * L);
  let lassoAnchorLocal = new THREE.Vector3(0, 2.5, 1.8 * L);
  let riderSeatLocal = new THREE.Vector3(0, 3.35, -1.65 * L);

  if (genome.bodyStyle === 'streamliner') {
    // Sleek Art Deco bullet / Mallard / Dreyfuss shroud! (00:10, 00:15, 00:17)
    const shroudLen = 5.4 * L;
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.04, shroudLen, 18), primaryMat);
    shroud.rotation.x = Math.PI / 2;
    shroud.scale.set(1.02, 1.0, 1.12);
    shroud.position.set(0, 1.78, -0.35 * L);
    shroud.castShadow = true;
    bodyGroup.add(shroud);

    // Lower skirt blending down over upper wheels
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.92, shroudLen + 0.5), primaryMat);
    skirt.position.set(0, 1.32, -0.3 * L);
    skirt.castShadow = true;
    bodyGroup.add(skirt);

    // Aerodynamic nose cone!
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
      primaryMat
    );
    nose.rotation.x = Math.PI / 2;
    nose.scale.set(1.02, 1.9, 1.1);
    nose.position.set(0, 1.56, shroudLen * 0.5 - 0.38 * L);
    nose.castShadow = true;
    bodyGroup.add(nose);

    // Iconic racing stripes sweeping down both sides + spine fin!
    for (const sx of [-1.04, 1.04]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, shroudLen + 1.55), secondaryMat);
      stripe.position.set(sx, 1.48, 0.05 * L);
      bodyGroup.add(stripe);
    }
    const dorsalFin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, shroudLen + 0.4), secondaryMat);
    dorsalFin.position.set(0, 2.84, -0.25 * L);
    dorsalFin.castShadow = true;
    bodyGroup.add(dorsalFin);

    // Angled sleek cab windshield
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.52, 0.9), glassMat);
    windshield.position.set(0, 2.38, -1.6 * L);
    windshield.rotation.x = -0.32;
    bodyGroup.add(windshield);

    // Recessed nose headlight
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 12), glowMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 1.72, shroudLen * 0.5 + 1.38 * L);
    bodyGroup.add(lamp);

    // Swept low smokestack shroud
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.58, 12), ironMat);
    stack.position.set(0, 2.98, 1.35 * L);
    bodyGroup.add(stack);

    smokestackTipLocal = new THREE.Vector3(0, 3.35, 1.35 * L);
    lassoAnchorLocal = new THREE.Vector3(0, 2.55, 1.2 * L);
    riderSeatLocal = new THREE.Vector3(0, 3.05, -1.55 * L);
  } else {
    // Classic 4-4-0, Mountain Cog Climber, or Colossal Giant Leviathan!
    const isGiant = genome.bodyStyle === 'giant';
    const isClimber = genome.bodyStyle === 'climber';

    const boilerRadius = isGiant ? 1.12 : isClimber ? 0.86 : 0.88;
    const boilerLen = (isGiant ? 4.85 : isClimber ? 3.55 : 4.15) * L;
    const boilerZ = 0.65 * L;

    const boiler = new THREE.Mesh(
      new THREE.CylinderGeometry(boilerRadius, boilerRadius * 1.03, boilerLen, 18),
      primaryMat
    );
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 1.98, boilerZ);
    boiler.castShadow = true;
    boiler.receiveShadow = true;
    bodyGroup.add(boiler);

    // Smokebox front cap (iron black)
    const smokebox = new THREE.Mesh(
      new THREE.CylinderGeometry(boilerRadius * 1.02, boilerRadius * 1.02, 1.05, 18),
      ironMat
    );
    smokebox.rotation.x = Math.PI / 2;
    smokebox.position.set(0, 1.98, boilerZ + boilerLen * 0.5 - 0.3);
    smokebox.castShadow = true;
    bodyGroup.add(smokebox);

    // Brass boiler bands
    for (const bz of [-0.9, 0.1, 1.1]) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(boilerRadius + 0.03, 0.045, 6, 20),
        secondaryMat
      );
      band.position.set(0, 1.98, boilerZ + bz * L);
      bodyGroup.add(band);
    }

    // Streamline cowl hybrid trait (if bred with a streamliner!)
    if (genome.hasStreamlineCowl) {
      const cowl = new THREE.Mesh(new THREE.ConeGeometry(boilerRadius * 1.05, 1.35, 16), secondaryMat);
      cowl.rotation.x = Math.PI / 2;
      cowl.position.set(0, 1.98, boilerZ + boilerLen * 0.5 + 0.72);
      bodyGroup.add(cowl);
    }

    // Glowing Western Headlamp
    const lampBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.5), ironMat);
    lampBox.position.set(0, 2.75, boilerZ + boilerLen * 0.5 + 0.08);
    bodyGroup.add(lampBox);
    const lampLens = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 12), glowMat);
    lampLens.rotation.x = Math.PI / 2;
    lampLens.position.set(0, 2.75, boilerZ + boilerLen * 0.5 + 0.34);
    bodyGroup.add(lampLens);

    // Steam Dome & Sand Dome
    const dome1 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.68, 12), secondaryMat);
    dome1.position.set(0, 2.95, boilerZ - 0.15 * L);
    dome1.castShadow = true;
    bodyGroup.add(dome1);
    const domeCap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), secondaryMat);
    domeCap.position.set(0, 3.28, boilerZ - 0.15 * L);
    bodyGroup.add(domeCap);

    // Smokestack(s)
    const stackZ = boilerZ + boilerLen * 0.5 - 0.32;
    if (genome.smokestackStyle === 'diamond') {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.95, 12), ironMat);
      stem.position.set(0, 3.18, stackZ);
      stem.castShadow = true;
      bodyGroup.add(stem);
      const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.26, 0.52, 12), ironMat);
      flare.position.set(0, 3.82, stackZ);
      flare.castShadow = true;
      bodyGroup.add(flare);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.56, 0.24, 12), brassMat);
      cap.position.set(0, 4.18, stackZ);
      bodyGroup.add(cap);
      smokestackTipLocal = new THREE.Vector3(0, 4.35, stackZ);
    } else if (genome.smokestackStyle === 'twin') {
      for (const sz of [stackZ, stackZ - 0.85]) {
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 1.05, 12), ironMat);
        s.position.set(0, 3.35, sz);
        s.castShadow = true;
        bodyGroup.add(s);
      }
      smokestackTipLocal = new THREE.Vector3(0, 4.0, stackZ - 0.35);
    } else {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 1.15, 12), ironMat);
      s.position.set(0, 3.3, stackZ);
      s.castShadow = true;
      bodyGroup.add(s);
      smokestackTipLocal = new THREE.Vector3(0, 3.98, stackZ);
    }

    // Brass Bell!
    if (genome.hasBell) {
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 10), brassMat);
      bell.position.set(0, 3.05, boilerZ + 0.72 * L);
      bodyGroup.add(bell);
    }

    // Slatted Western Cowcatcher (Pilot)
    const cowZ = frameLen * 0.5 + 0.58;
    const cowcatcher = new THREE.Mesh(new THREE.ConeGeometry(1.12, 1.55, 4), ironMat);
    cowcatcher.rotation.x = Math.PI / 2;
    cowcatcher.rotation.y = Math.PI / 4;
    cowcatcher.scale.set(1.0, 1.0, 0.65);
    cowcatcher.position.set(0, 0.65, cowZ);
    cowcatcher.castShadow = true;
    bodyGroup.add(cowcatcher);

    // Climber front rock-grapple bar
    if (isClimber) {
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.35, 0.35), secondaryMat);
      bumper.position.set(0, 1.15, cowZ - 0.45);
      bodyGroup.add(bumper);
    }

    // Ornate Engineer Cab
    const cabZ = -frameLen * 0.5 + 1.08;
    const cabBody = new THREE.Mesh(new THREE.BoxGeometry(2.18, 2.15, 2.05), primaryMat);
    cabBody.position.set(0, 2.18, cabZ);
    cabBody.castShadow = true;
    cabBody.receiveShadow = true;
    bodyGroup.add(cabBody);

    // Cab windows
    const winMesh = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.78, 1.15), glassMat);
    winMesh.position.set(0, 2.52, cabZ + 0.05);
    bodyGroup.add(winMesh);

    // Cab overhanging roof
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.22, 2.55), secondaryMat);
    cabRoof.position.set(0, 3.32, cabZ - 0.05);
    cabRoof.castShadow = true;
    bodyGroup.add(cabRoof);

    // Custom painted nameplate on the cab sides (just like "BLUEY" in frame 00:03!)
    const plateTex = createNameplateTexture(genome.name, '#1b2230', genome.secondaryColor);
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.6 });
    for (const sx of [-1.11, 1.11]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), plateMat);
      plate.position.set(sx, 1.56, cabZ);
      plate.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      bodyGroup.add(plate);
    }

    lassoAnchorLocal = new THREE.Vector3(0, 2.75, stackZ);
    riderSeatLocal = new THREE.Vector3(0, 3.45, cabZ);
  }

  // Wheels & Reciprocating Connecting Rods!
  const wheelCount = genome.bodyStyle === 'giant' ? 5 : genome.bodyStyle === 'streamliner' ? 4 : 3;
  const driveRadius = genome.bodyStyle === 'giant' ? 0.82 : genome.bodyStyle === 'climber' ? 0.68 : 0.78;
  const startZ = -frameLen * 0.36;
  const endZ = frameLen * 0.32;
  for (let i = 0; i < wheelCount; i++) {
    const t = i / (wheelCount - 1);
    const wz = startZ + (endZ - startZ) * t;
    const isPilot = i === wheelCount - 1 && genome.bodyStyle !== 'climber';
    const r = isPilot ? driveRadius * 0.68 : driveRadius;
    for (const side of [-1, 1]) {
      const w = buildSpokedWheel(r, 0.22, wheelMat, steelRimMat);
      w.position.set(side * 0.96, r, wz);
      bodyGroup.add(w);
      wheels.push(w);
    }
  }

  // Side piston connecting rods
  const rodLen = Math.max(1.8, (endZ - startZ) * 0.68);
  const rodGeo = new THREE.BoxGeometry(0.1, 0.14, rodLen);
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(rodGeo, steelRimMat);
    const baseY = driveRadius;
    const baseZ = (startZ + endZ) * 0.45;
    rod.position.set(side * 1.12, baseY, baseZ);
    bodyGroup.add(rod);
    rods.push({ mesh: rod, baseY, baseZ, side });
  }

  // Mountain Climber Rack-and-Pinion Cog Gears underneath chassis!
  if (genome.hasCogGears) {
    for (const cz of [-1.0, 0.4, 1.7]) {
      const cog = buildCogGear(0.62, brassMat);
      cog.position.set(0, 0.58, cz * L);
      bodyGroup.add(cog);
      cogGears.push(cog);
    }
  }

  // Optional Articulated Coal Tender (just like BLUEY in 00:03-00:04 & Giants!)
  let tenderGroup: THREE.Group | null = null;
  if (genome.hasTender) {
    tenderGroup = new THREE.Group();
    const hitchZ = -frameLen * 0.5 - 0.25;
    tenderGroup.position.set(0, 0, hitchZ);
    root.add(tenderGroup);

    const tLen = 3.35 * L;
    const tBody = new THREE.Mesh(new THREE.BoxGeometry(1.96, 1.38, tLen), primaryMat);
    tBody.position.set(0, 1.48, -tLen * 0.5 - 0.35);
    tBody.castShadow = true;
    tBody.receiveShadow = true;
    tenderGroup.add(tBody);

    // Trim band on tender
    const tTrim = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.18, tLen + 0.08), secondaryMat);
    tTrim.position.set(0, 2.15, -tLen * 0.5 - 0.35);
    tenderGroup.add(tTrim);

    // Heaped coal pile inside tender
    const coal = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 1), coalMat);
    coal.scale.set(0.95, 0.55, tLen * 0.44);
    coal.position.set(0, 2.22, -tLen * 0.5 - 0.35);
    tenderGroup.add(coal);

    // Tender wheels
    for (const wz of [-0.95, -tLen + 0.45]) {
      for (const side of [-1, 1]) {
        const tw = buildSpokedWheel(0.52, 0.18, wheelMat, steelRimMat);
        tw.position.set(side * 0.92, 0.52, wz - 0.2);
        tenderGroup.add(tw);
        wheels.push(tw);
      }
    }
  }

  // Apply genetic scale!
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
        const crankR = 0.22;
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
