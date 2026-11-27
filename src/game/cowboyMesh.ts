import * as THREE from 'three';

export interface CowboyVisual {
  root: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  rightArm: THREE.Group;
  spinLoop: THREE.Mesh;
  labelSprite: THREE.Sprite;
  ropeLine: THREE.Line;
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

/** Sculpted Western Cowboy Wrangler with pinched-crown Stetson, poncho/vest, bandana & chaps */
export function createCowboyVisual(
  scene: THREE.Scene,
  options: {
    label?: string;
    labelColor?: string;
    hatColor?: string;
    shirtColor?: string;
  } = {},
): CowboyVisual {
  const root = new THREE.Group();

  const hatColor = options.hatColor ?? '#5c361e';
  const shirtColor = options.shirtColor ?? '#963426';

  const bootMat = new THREE.MeshStandardMaterial({ color: '#382113', roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#2b425e', roughness: 0.88 });
  const chapsMat = new THREE.MeshStandardMaterial({ color: '#6b4428', roughness: 0.85 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.8 });
  const vestMat = new THREE.MeshStandardMaterial({ color: '#4d2f1c', roughness: 0.84 });
  const bandanaMat = new THREE.MeshStandardMaterial({ color: '#c43228', roughness: 0.78 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: '#e0b348', metalness: 0.8, roughness: 0.25 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#e0ad86', roughness: 0.7 });
  const hatMat = new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.82 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#e3c486', roughness: 0.85 });

  // Sculpted Legs with leather chaps & cowboy boots
  const buildLeg = (x: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.76, 8), pantsMat);
    thigh.position.y = -0.38;
    thigh.castShadow = true;
    leg.add(thigh);

    const chap = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.115, 0.44, 8), chapsMat);
    chap.position.y = -0.26;
    leg.add(chap);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.32), bootMat);
    boot.position.set(0, -0.71, 0.05);
    boot.castShadow = true;
    leg.add(boot);
    return leg;
  };

  const leftLeg = buildLeg(-0.14);
  const rightLeg = buildLeg(0.14);
  root.add(leftLeg, rightLeg);

  // Tapered Torso + Leather Vest + Belt & Brass Buckle + Red Bandana
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.72, 10), shirtMat);
  torso.scale.set(1.15, 1.0, 0.72);
  torso.position.set(0, 1.18, 0);
  torso.castShadow = true;
  root.add(torso);

  const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.245, 0.54, 10), vestMat);
  vest.scale.set(1.16, 1.0, 0.76);
  vest.position.set(0, 1.2, 0);
  root.add(vest);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.245, 0.1, 10), bootMat);
  belt.scale.set(1.15, 1.0, 0.76);
  belt.position.set(0, 0.86, 0);
  root.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.06), buckleMat);
  buckle.position.set(0, 0.86, 0.19);
  root.add(buckle);

  const bandana = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.28, 6), bandanaMat);
  bandana.rotation.x = Math.PI;
  bandana.position.set(0, 1.48, 0.12);
  root.add(bandana);

  // Rounded Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), skinMat);
  head.position.set(0, 1.72, 0);
  head.castShadow = true;
  root.add(head);

  // Sculpted Curved-Brim Stetson Hat!
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.9, 0);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.05, 16), hatMat);
  brim.scale.set(1.06, 1.0, 1.22);
  brim.castShadow = true;
  hatGroup.add(brim);

  // Curled side brim wings
  for (const s of [-1, 1]) {
    const curl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.72), hatMat);
    curl.position.set(s * 0.45, 0.05, 0);
    curl.rotation.z = s * 0.45;
    hatGroup.add(curl);
  }
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.3, 12), hatMat);
  crown.scale.set(0.92, 1.0, 1.12);
  crown.position.y = 0.16;
  crown.castShadow = true;
  hatGroup.add(crown);
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.255, 0.06, 12), bootMat);
  hatBand.scale.set(0.94, 1.0, 1.14);
  hatBand.position.y = 0.05;
  hatGroup.add(hatBand);
  root.add(hatGroup);

  // Left arm
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.62, 8), shirtMat);
  leftArm.position.set(-0.36, 1.2, 0);
  leftArm.rotation.z = 0.12;
  leftArm.castShadow = true;
  root.add(leftArm);

  // Right Lasso Arm + Overhead Spinning Lasso Loop
  const rightArm = new THREE.Group();
  rightArm.position.set(0.36, 1.46, 0);
  const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.62, 8), shirtMat);
  armMesh.position.set(0, -0.26, 0);
  armMesh.castShadow = true;
  rightArm.add(armMesh);
  root.add(rightArm);

  const spinLoop = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.04, 8, 22), ropeMat);
  spinLoop.rotation.x = Math.PI / 2;
  spinLoop.position.set(0.32, 2.55, 0.22);
  spinLoop.visible = false;
  root.add(spinLoop);

  // Clean compact floating yellow label ("YOU")
  const labelTex = makeLabelTexture(options.label ?? 'YOU', options.labelColor ?? '#ffd63b');
  const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false });
  const labelSprite = new THREE.Sprite(labelMat);
  labelSprite.position.set(0, 2.85, 0);
  labelSprite.scale.set(2.0, 0.56, 1);
  labelSprite.renderOrder = 20;
  root.add(labelSprite);

  // Dynamic Catenary Lasso Rope
  const ropeSegs = 16;
  const ropePositions = new Float32Array((ropeSegs + 1) * 3);
  const ropeGeo = new THREE.BufferGeometry();
  ropeGeo.setAttribute('position', new THREE.BufferAttribute(ropePositions, 3));
  const ropeLineMat = new THREE.LineBasicMaterial({ color: '#ebd094', linewidth: 2 });
  const ropeLine = new THREE.Line(ropeGeo, ropeLineMat);
  ropeLine.visible = false;
  ropeLine.frustumCulled = false;
  scene.add(ropeLine);

  let walkPhase = 0;

  return {
    root,
    leftLeg,
    rightLeg,
    rightArm,
    spinLoop,
    labelSprite,
    ropeLine,
    update(dt, speed, spinningLasso, ropeStartWorld, ropeEndWorld, tension) {
      if (speed > 0.4) {
        walkPhase += dt * Math.min(18, speed * 1.45);
        const swing = Math.sin(walkPhase) * 0.62;
        leftLeg.rotation.x = swing;
        rightLeg.rotation.x = -swing;
      } else {
        leftLeg.rotation.x *= 0.85;
        rightLeg.rotation.x *= 0.85;
      }

      if (spinningLasso) {
        spinLoop.visible = true;
        spinLoop.rotation.z += dt * 16;
        rightArm.rotation.x = -Math.PI * 0.85;
      } else {
        spinLoop.visible = false;
        rightArm.rotation.x = ropeEndWorld ? -Math.PI * 0.42 : 0;
      }

      if (ropeStartWorld && ropeEndWorld) {
        ropeLine.visible = true;
        const attr = ropeLine.geometry.attributes.position as THREE.BufferAttribute;
        const sag = Math.max(0.08, (1 - tension) * 1.5);
        const jitter = tension > 0.72 ? (Math.random() - 0.5) * 0.14 : 0;
        for (let i = 0; i <= ropeSegs; i++) {
          const t = i / ropeSegs;
          const x = ropeStartWorld.x + (ropeEndWorld.x - ropeStartWorld.x) * t;
          const z = ropeStartWorld.z + (ropeEndWorld.z - ropeStartWorld.z) * t;
          const y =
            ropeStartWorld.y +
            (ropeEndWorld.y - ropeStartWorld.y) * t -
            Math.sin(t * Math.PI) * sag +
            (i > 0 && i < ropeSegs ? jitter : 0);
          attr.setXYZ(i, x, y, z);
        }
        attr.needsUpdate = true;
        ropeLineMat.color.set(tension > 0.78 ? '#ff5533' : '#ebd094');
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
