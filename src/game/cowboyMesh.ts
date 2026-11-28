import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MaterialBatcher } from './meshBatch';
import { getStudioModelClone } from './modelRegistry';
import type { ProceduralTexturePack } from './textures';

export interface CowboyVisual {
  root: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  rightArm: THREE.Object3D;
  spinLoop: THREE.Mesh;
  labelSprite: THREE.Sprite;
  ropeLine: THREE.Mesh;
  setMountedPose(mounted: boolean, mountSpeed?: number, driftAngle?: number): void;
  update(
    dt: number,
    speed: number,
    spinningLasso: boolean,
    ropeStartWorld: THREE.Vector3 | null,
    ropeEndWorld: THREE.Vector3 | null,
    tension: number,
  ): void;
  setLabel(text: string, color?: string): void;
  dispose(scene: THREE.Scene): void;
}

function makeLabelTexture(text: string, color = '#ffd63b'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 72);
  ctx.font = '900 40px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.92)';
  ctx.strokeText(text, 128, 36);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 36);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a true sculpted curved-brim Western Stetson hat (swept-up taco sides + dipped front/back + creased crown!) */
function createStetsonBrimGeo(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.49, 0.51, 0.045, 24, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    // Elongate front-to-back oval silhouette
    const sx = x * 0.96;
    const sz = z * 1.18;
    // Iconic Western Stetson sweep: curl UP on left/right sides, dip DOWN slightly front & back!
    const brimT = Math.max(0, (r - 0.22) / 0.29);
    const sideCurl = sx * sx * 0.58 * brimT;
    const frontDip = -(sz * sz) * 0.16 * brimT;
    y += sideCurl + frontDip;
    pos.setXYZ(i, sx, y, sz);
  }
  geo.computeVertexNormals();
  return geo;
}

function createStetsonCrownGeo(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.19, 0.245, 0.3, 18, 4);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    // Cattleman crease dip down the center top + pinched front temples!
    if (y > 0.08) {
      const centerDip = Math.exp(-(x * x) / 0.012) * 0.065;
      y -= centerDip;
    }
    if (z > 0.04) {
      x *= 0.88;
    }
    pos.setXYZ(i, x * 0.94, y, z * 1.12);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a thick 3D ribbon/prism catenary rope geometry updated in-place (zero GC, always clearly visible!) */
function createThickRopeGeometry(segments: number): THREE.BufferGeometry {
  // 4-sided tubular prism along `segments + 1` stations
  const verts = (segments + 1) * 4;
  const positions = new Float32Array(verts * 3);
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    for (let s = 0; s < 4; s++) {
      const sNext = (s + 1) % 4;
      indices.push(a + s, b + s, a + sNext, a + sNext, b + s, b + sNext);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Hero Sculpted Western Cowboy Wrangler:
 * - Curved-brim cattleman-creased Stetson hat with leather band & brass concho
 * - Draped frontier leather vest, duster coat-tails, neckerchief bandana, gunbelt & hip lasso coil
 * - Sculpted leather chaps & angled heeled cowboy boots with brass spurs
 * - Dynamic rodeo lean-back physics & thick 3D catenary hemp lasso rope!
 * - Batched via MaterialBatcher (~5 draw calls per cowboy!)
 */
export function createCowboyVisual(
  scene: THREE.Scene,
  options: {
    label?: string;
    labelColor?: string;
    hatColor?: string;
    shirtColor?: string;
    textures?: ProceduralTexturePack;
  } = {},
): CowboyVisual {
  const root = new THREE.Group();
  const hatColor = options.hatColor ?? '#5c361e';
  const shirtColor = options.shirtColor ?? '#963426';
  const toonGrad = options.textures?.toonGradient ?? null;
  const ropeMat = new THREE.MeshToonMaterial({ color: '#e6c886', gradientMap: toonGrad });

  let upperBody: THREE.Object3D;
  let leftLeg: THREE.Object3D;
  let rightLeg: THREE.Object3D;
  let leftShin: THREE.Object3D | null = null;
  let rightShin: THREE.Object3D | null = null;
  let leftArm: THREE.Object3D | null = null;
  let rightArm: THREE.Object3D;
  let scarfTail: THREE.Object3D | null = null;
  let upperBaseY = 0.86;
  let legBaseY = 0.84;
  let leftLegBaseX = -0.145;
  let rightLegBaseX = 0.145;

  // Prefer the sculpted Blender 5.0 `cowboy.glb` studio character with 2-bone knees, Navajo serape poncho, rein arm & fluttering scarf!
  const studioClone = getStudioModelClone('cowboy');
  const studioUpper = studioClone?.getObjectByName('UpperBody') ?? null;
  const studioLeftLeg = studioClone?.getObjectByName('LeftLeg') ?? null;
  const studioRightLeg = studioClone?.getObjectByName('RightLeg') ?? null;
  const studioLeftShin = studioClone?.getObjectByName('LeftShin') ?? null;
  const studioRightShin = studioClone?.getObjectByName('RightShin') ?? null;
  const studioLeftArm = studioClone?.getObjectByName('LeftArm') ?? null;
  const studioRightArm = studioClone?.getObjectByName('RightArm') ?? null;
  const studioScarf = studioClone?.getObjectByName('ScarfTail') ?? null;

  if (studioClone && studioUpper && studioLeftLeg && studioRightLeg && studioRightArm) {
    const toonCache = new Map<string, THREE.MeshToonMaterial>();
    const toToonSlot = (mat: THREE.Material, hasVertexCol: boolean): THREE.Material => {
      const key = `${mat.name}-${hasVertexCol ? 'vc' : 'novc'}`;
      let cached = toonCache.get(key);
      if (!cached) {
        const isPoncho = mat.name === 'Mat_Poncho';
        const isLeather = mat.name === 'Mat_Chaps' || mat.name === 'Mat_Vest' || mat.name === 'Mat_Hat';
        const baseCol = isPoncho
          ? new THREE.Color('#ffffff')
          : mat.name === 'Mat_Hat'
            ? new THREE.Color(hatColor)
            : mat.name === 'Mat_Shirt'
              ? new THREE.Color(shirtColor)
              : 'color' in mat && mat.color instanceof THREE.Color
                ? mat.color.clone()
                : new THREE.Color('#c8a888');
        cached = new THREE.MeshToonMaterial({
          color: baseCol,
          map: isPoncho
            ? (options.textures?.serapePoncho ?? null)
            : isLeather
              ? (options.textures?.tooledLeather ?? null)
              : null,
          gradientMap: toonGrad,
          vertexColors: hasVertexCol,
        });
        toonCache.set(key, cached);
      }
      return cached;
    };

    studioClone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const hasVC = Boolean(mesh.geometry.attributes.color);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => toToonSlot(m, hasVC));
        } else if (mesh.material) {
          mesh.material = toToonSlot(mesh.material, hasVC);
        }
      }
    });

    root.add(studioClone);
    upperBody = studioUpper;
    leftLeg = studioLeftLeg;
    rightLeg = studioRightLeg;
    leftShin = studioLeftShin;
    rightShin = studioRightShin;
    leftArm = studioLeftArm;
    rightArm = studioRightArm;
    scarfTail = studioScarf;
    upperBaseY = upperBody.position.y;
    legBaseY = leftLeg.position.y;
    leftLegBaseX = leftLeg.position.x;
    rightLegBaseX = rightLeg.position.x;
  } else {
    // Procedural fallback when `.glb` is not loaded (e.g. offline/unit tests)
    const fallbackUpper = new THREE.Group();
    fallbackUpper.position.set(0, 0.86, 0);
    root.add(fallbackUpper);
    upperBody = fallbackUpper;

    const bootMat = new THREE.MeshStandardMaterial({ color: '#331e11', roughness: 0.72 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#273d59', roughness: 0.88 });
    const chapsMat = new THREE.MeshStandardMaterial({ color: '#6b4428', roughness: 0.84 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.8 });
    const vestMat = new THREE.MeshStandardMaterial({ color: '#452918', roughness: 0.82 });
    const bandanaMat = new THREE.MeshStandardMaterial({ color: '#b82e25', roughness: 0.78 });
    const buckleMat = new THREE.MeshStandardMaterial({ color: '#dfa93f', metalness: 0.84, roughness: 0.24 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#dba680', roughness: 0.68 });
    const hatMat = new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.82 });

    const buildLeg = (x: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.position.set(x, 0.84, 0);
      const legBatch = new MaterialBatcher();

      const thigh = new THREE.CapsuleGeometry(0.105, 0.56, 4, 8);
      legBatch.add(thigh, pantsMat, { pos: [0, -0.34, 0], castShadow: true });
      thigh.dispose();

      const chap = new THREE.CylinderGeometry(0.125, 0.138, 0.48, 10);
      legBatch.add(chap, chapsMat, { pos: [0, -0.28, 0.01] });
      chap.dispose();

      const bootShaft = new THREE.CylinderGeometry(0.095, 0.088, 0.28, 8);
      legBatch.add(bootShaft, bootMat, { pos: [0, -0.62, 0] });
      bootShaft.dispose();

      const bootFoot = new RoundedBoxGeometry(0.16, 0.14, 0.34, 2, 0.04);
      legBatch.add(bootFoot, bootMat, { pos: [0, -0.76, 0.06], castShadow: true });
      bootFoot.dispose();

      const spur = new THREE.TorusGeometry(0.035, 0.012, 4, 8);
      legBatch.add(spur, buckleMat, { pos: [0, -0.76, -0.12], rot: [0, Math.PI / 2, 0] });
      spur.dispose();

      legBatch.flushInto(leg);
      return leg;
    };

    leftLeg = buildLeg(-0.14);
    rightLeg = buildLeg(0.14);
    root.add(leftLeg, rightLeg);

    const torsoBatch = new MaterialBatcher();

    const torso = new THREE.CylinderGeometry(0.27, 0.21, 0.68, 12);
    torsoBatch.add(torso, shirtMat, { pos: [0, 0.34, 0], scale: [1.14, 1.0, 0.72], castShadow: true });
    torso.dispose();

    const shoulders = new THREE.CapsuleGeometry(0.12, 0.44, 4, 8);
    torsoBatch.add(shoulders, shirtMat, {
      pos: [0, 0.62, 0],
      rot: [0, 0, Math.PI / 2],
      castShadow: true,
    });
    shoulders.dispose();

    const vestBack = new RoundedBoxGeometry(0.56, 0.56, 0.16, 2, 0.04);
    torsoBatch.add(vestBack, vestMat, { pos: [0, 0.36, -0.12], castShadow: true });
    vestBack.dispose();
    const vestPanel = new RoundedBoxGeometry(0.22, 0.54, 0.16, 2, 0.04);
    for (const sx of [-0.18, 0.18]) {
      torsoBatch.add(vestPanel, vestMat, { pos: [sx, 0.36, 0.08] });
    }
    vestPanel.dispose();

    const coatTail = new THREE.CylinderGeometry(0.24, 0.36, 0.52, 12, 1, true, Math.PI * 0.65, Math.PI * 0.7);
    torsoBatch.add(coatTail, vestMat, { pos: [0, -0.16, -0.04], castShadow: true });
    coatTail.dispose();

    const belt = new THREE.CylinderGeometry(0.235, 0.245, 0.11, 12);
    torsoBatch.add(belt, bootMat, { pos: [0, 0.02, 0], scale: [1.15, 1.0, 0.78] });
    belt.dispose();
    const buckle = new RoundedBoxGeometry(0.13, 0.1, 0.06, 2, 0.02);
    torsoBatch.add(buckle, buckleMat, { pos: [0, 0.02, 0.2] });
    buckle.dispose();
    const hipCoil = new THREE.TorusGeometry(0.13, 0.028, 6, 14);
    torsoBatch.add(hipCoil, ropeMat, { pos: [-0.28, -0.04, 0.04], rot: [0.15, Math.PI / 2, 0] });
    hipCoil.dispose();

    const bandana = new THREE.ConeGeometry(0.22, 0.3, 6);
    torsoBatch.add(bandana, bandanaMat, { pos: [0, 0.64, 0.11], rot: [Math.PI + 0.18, 0, 0] });
    bandana.dispose();

    const neck = new THREE.CylinderGeometry(0.085, 0.095, 0.14, 8);
    torsoBatch.add(neck, skinMat, { pos: [0, 0.74, 0] });
    neck.dispose();
    const head = new THREE.SphereGeometry(0.195, 14, 12);
    torsoBatch.add(head, skinMat, { pos: [0, 0.9, 0], scale: [0.95, 1.06, 1.0], castShadow: true });
    head.dispose();

    const brim = createStetsonBrimGeo();
    torsoBatch.add(brim, hatMat, { pos: [0, 1.05, 0.01], rot: [-0.05, 0, 0], castShadow: true });
    brim.dispose();
    const crown = createStetsonCrownGeo();
    torsoBatch.add(crown, hatMat, { pos: [0, 1.2, 0.01], rot: [-0.05, 0, 0], castShadow: true });
    crown.dispose();
    const hatBand = new THREE.CylinderGeometry(0.238, 0.246, 0.055, 16);
    torsoBatch.add(hatBand, bootMat, { pos: [0, 1.09, 0.01], scale: [0.95, 1.0, 1.13] });
    hatBand.dispose();
    const concho = new THREE.CylinderGeometry(0.036, 0.036, 0.025, 10);
    torsoBatch.add(concho, buckleMat, { pos: [0, 1.09, 0.28], rot: [Math.PI / 2, 0, 0] });
    concho.dispose();

    const leftArm = new THREE.CapsuleGeometry(0.072, 0.44, 4, 8);
    torsoBatch.add(leftArm, shirtMat, { pos: [-0.36, 0.36, 0.04], rot: [-0.14, 0, 0.14], castShadow: true });
    leftArm.dispose();
    const leftHand = new THREE.SphereGeometry(0.068, 8, 6);
    torsoBatch.add(leftHand, bootMat, { pos: [-0.4, 0.09, 0.09] });
    leftHand.dispose();

    torsoBatch.flushInto(fallbackUpper);

    const fallbackArm = new THREE.Group();
    fallbackArm.position.set(0.35, 0.62, 0);
    const armBatch = new MaterialBatcher();
    const armGeo = new THREE.CapsuleGeometry(0.072, 0.44, 4, 8);
    armBatch.add(armGeo, shirtMat, { pos: [0, -0.25, 0], castShadow: true });
    armGeo.dispose();
    const rightHand = new THREE.SphereGeometry(0.068, 8, 6);
    armBatch.add(rightHand, bootMat, { pos: [0, -0.51, 0.02] });
    rightHand.dispose();
    armBatch.flushInto(fallbackArm);
    fallbackUpper.add(fallbackArm);
    rightArm = fallbackArm;
  }

  const spinLoop = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.042, 8, 24), ropeMat);
  spinLoop.rotation.x = Math.PI / 2;
  spinLoop.position.set(0.32, 1.72, 0.22);
  spinLoop.visible = false;
  upperBody.add(spinLoop);

  // Floating name label ONLY for remote players & posse wranglers (hide when label is empty — zero "YOU" tag!)
  const initialLabel = options.label ?? '';
  const labelTex = makeLabelTexture(initialLabel || ' ', options.labelColor ?? '#ffd63b');
  const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false });
  const labelSprite = new THREE.Sprite(labelMat);
  labelSprite.position.set(0, 2.88, 0);
  labelSprite.scale.set(2.0, 0.56, 1);
  labelSprite.renderOrder = 20;
  labelSprite.visible = initialLabel.trim().length > 0;
  root.add(labelSprite);

  // Thick 3D Tubular Catenary Hemp Rope (always crisply visible against sky, grass & water!)
  const ropeSegs = 16;
  const ropeGeo = createThickRopeGeometry(ropeSegs);
  const ropeLineMat = new THREE.MeshToonMaterial({
    color: '#e6c687',
    gradientMap: toonGrad,
    side: THREE.DoubleSide,
  });
  const ropeLine = new THREE.Mesh(ropeGeo, ropeLineMat);
  ropeLine.visible = false;
  ropeLine.frustumCulled = false;
  scene.add(ropeLine);

  const tmpDir = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3(0, 1, 0);
  const tmpPerp = new THREE.Vector3();
  const ropeRadius = 0.055;

  let walkPhase = 0;
  let rideMounted = false;
  let rideSpeed = 0;
  let rideDrift = 0;
  let rideBobPhase = 0;

  return {
    root,
    leftLeg,
    rightLeg,
    rightArm,
    spinLoop,
    labelSprite,
    ropeLine,
    setMountedPose(mounted: boolean, mountSpeed = 0, driftAngle = 0) {
      rideMounted = mounted;
      rideSpeed = Math.abs(mountSpeed);
      rideDrift = driftAngle;
    },
    update(dt, speed, spinningLasso, ropeStartWorld, ropeEndWorld, tension) {
      rideBobPhase += dt * (rideMounted ? 5.0 + rideSpeed * 0.65 : 3.2 + speed * 0.4);

      if (rideMounted) {
        // Seated DEEP inside the leather saddle pocket: pelvis sits flush on saddle seat, thighs straddle outside saddle, knees bend straight into brass stirrups, left glove steers reins!
        const chugBounce =
          rideSpeed > 0.6 ? Math.sin(rideBobPhase) * 0.032 : Math.sin(rideBobPhase * 0.5) * 0.01;
        const seatDrop = 0.72;
        leftLeg.position.set(leftLegBaseX - 0.1, legBaseY - seatDrop, 0.02);
        rightLeg.position.set(rightLegBaseX + 0.1, legBaseY - seatDrop, 0.02);
        leftLeg.rotation.set(-0.62, 0, -0.44);
        rightLeg.rotation.set(-0.62, 0, 0.44);
        if (leftShin) leftShin.rotation.set(0.86, 0, 0.28);
        if (rightShin) rightShin.rotation.set(0.86, 0, -0.28);
        upperBody.position.y = upperBaseY - seatDrop + chugBounce;

        // Left arm reaches forward gripping the leather reins & visibly pulls when steering/drifting!
        if (leftArm) {
          leftArm.rotation.set(-0.96, 0.14, 0.22 - rideDrift * 0.45);
        }

        const targetPitch = ropeEndWorld
          ? -(0.14 + tension * 0.28)
          : 0.12 + Math.min(0.22, rideSpeed * 0.008);
        const targetRoll = -rideDrift * 0.42;
        upperBody.rotation.x += (targetPitch - upperBody.rotation.x) * Math.min(1, dt * 10);
        upperBody.rotation.z += (targetRoll - upperBody.rotation.z) * Math.min(1, dt * 10);
      } else {
        leftLeg.position.set(leftLegBaseX, legBaseY, 0);
        rightLeg.position.set(rightLegBaseX, legBaseY, 0);
        leftLeg.rotation.z = 0;
        rightLeg.rotation.z = 0;
        if (leftShin) leftShin.rotation.z = 0;
        if (rightShin) rightShin.rotation.z = 0;
        upperBody.rotation.z *= Math.max(0, 1 - 10 * dt);

        if (speed > 0.4) {
          walkPhase += dt * Math.min(18, speed * 1.45);
          const swing = Math.sin(walkPhase) * 0.62;
          leftLeg.rotation.x = swing;
          rightLeg.rotation.x = -swing;
          if (leftShin) leftShin.rotation.x = Math.max(0, -swing) * 0.85;
          if (rightShin) rightShin.rotation.x = Math.max(0, swing) * 0.85;
          if (leftArm) leftArm.rotation.set(-swing * 0.58, 0, 0);
          upperBody.position.y = upperBaseY + Math.abs(Math.sin(walkPhase)) * 0.04;
        } else {
          leftLeg.rotation.x *= 0.85;
          rightLeg.rotation.x *= 0.85;
          if (leftShin) leftShin.rotation.x *= 0.85;
          if (rightShin) rightShin.rotation.x *= 0.85;
          if (leftArm) leftArm.rotation.x *= 0.85;
          upperBody.position.y = upperBaseY;
        }

        const targetLean = ropeEndWorld ? -(0.18 + tension * 0.34) : speed > 12 ? 0.14 : 0;
        upperBody.rotation.x += (targetLean - upperBody.rotation.x) * Math.min(1, dt * 10);
      }

      // Expressive wind-fluttering red neckerchief scarf tails streaming behind the rider!
      if (scarfTail) {
        const windSpeed = rideMounted ? rideSpeed : speed;
        const lift = 0.18 + Math.min(0.68, windSpeed * 0.026);
        scarfTail.rotation.x =
          lift + Math.sin(rideBobPhase * 1.6) * (0.1 + Math.min(0.18, windSpeed * 0.008));
        scarfTail.rotation.z = Math.cos(rideBobPhase * 1.25) * 0.14 - (rideMounted ? rideDrift * 0.55 : 0);
      }

      if (spinningLasso) {
        spinLoop.visible = true;
        spinLoop.rotation.z += dt * 16;
        rightArm.rotation.x = -Math.PI * 0.86;
      } else {
        spinLoop.visible = false;
        rightArm.rotation.x = ropeEndWorld ? -Math.PI * 0.45 : rideMounted ? -0.42 : 0;
      }

      if (ropeStartWorld && ropeEndWorld) {
        ropeLine.visible = true;
        const posAttr = ropeLine.geometry.attributes.position as THREE.BufferAttribute;
        const sag = Math.max(0.06, (1 - tension) * 1.45);
        const jitter = tension > 0.72 ? (Math.random() - 0.5) * 0.12 : 0;

        tmpDir.subVectors(ropeEndWorld, ropeStartWorld).normalize();
        tmpRight.crossVectors(tmpDir, tmpUp);
        if (tmpRight.lengthSq() < 0.001) tmpRight.set(1, 0, 0);
        else tmpRight.normalize();
        tmpPerp.crossVectors(tmpRight, tmpDir).normalize();

        for (let i = 0; i <= ropeSegs; i++) {
          const t = i / ropeSegs;
          const cx = ropeStartWorld.x + (ropeEndWorld.x - ropeStartWorld.x) * t;
          const cz = ropeStartWorld.z + (ropeEndWorld.z - ropeStartWorld.z) * t;
          const cy =
            ropeStartWorld.y +
            (ropeEndWorld.y - ropeStartWorld.y) * t -
            Math.sin(t * Math.PI) * sag +
            (i > 0 && i < ropeSegs ? jitter : 0);

          const base = i * 4;
          posAttr.setXYZ(
            base + 0,
            cx + tmpRight.x * ropeRadius,
            cy + tmpRight.y * ropeRadius,
            cz + tmpRight.z * ropeRadius,
          );
          posAttr.setXYZ(
            base + 1,
            cx + tmpPerp.x * ropeRadius,
            cy + tmpPerp.y * ropeRadius,
            cz + tmpPerp.z * ropeRadius,
          );
          posAttr.setXYZ(
            base + 2,
            cx - tmpRight.x * ropeRadius,
            cy - tmpRight.y * ropeRadius,
            cz - tmpRight.z * ropeRadius,
          );
          posAttr.setXYZ(
            base + 3,
            cx - tmpPerp.x * ropeRadius,
            cy - tmpPerp.y * ropeRadius,
            cz - tmpPerp.z * ropeRadius,
          );
        }
        posAttr.needsUpdate = true;
        ropeLine.geometry.computeVertexNormals();
        ropeLineMat.color.set(tension > 0.78 ? '#ff5533' : '#e6c687');
      } else {
        ropeLine.visible = false;
      }
    },
    setLabel(text: string, color = '#ffd63b') {
      const old = labelMat.map;
      labelMat.map = makeLabelTexture(text, color);
      labelMat.needsUpdate = true;
      old?.dispose();
    },
    dispose(sc: THREE.Scene) {
      sc.remove(root);
      sc.remove(ropeLine);
      ropeGeo.dispose();
      ropeLineMat.dispose();
      labelMat.map?.dispose();
      labelMat.dispose();
    },
  };
}
