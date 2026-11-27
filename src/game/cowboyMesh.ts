import * as THREE from 'three';

export interface CowboyVisual {
  root: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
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
    tension: number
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
  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.92)';
  ctx.strokeText(text, 128, 36);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 36);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCowboyVisual(
  scene: THREE.Scene,
  options: {
    label?: string;
    labelColor?: string;
    hatColor?: string;
    shirtColor?: string;
  } = {}
): CowboyVisual {
  const root = new THREE.Group();

  const hatColor = options.hatColor ?? '#6e4226';
  const shirtColor = options.shirtColor ?? '#9c3627';

  const bootMat = new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.85 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#2b4363', roughness: 0.9 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.82 });
  const vestMat = new THREE.MeshStandardMaterial({ color: '#593722', roughness: 0.86 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#e3b38c', roughness: 0.72 });
  const hatMat = new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.85 });
  const ropeMat = new THREE.MeshBasicMaterial({ color: '#e6c88a' });

  // Legs
  const legGeo = new THREE.BoxGeometry(0.24, 0.78, 0.24);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.16, 0.42, 0);
  leftLeg.castShadow = true;
  root.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.16, 0.42, 0);
  rightLeg.castShadow = true;
  root.add(rightLeg);

  // Boots
  for (const leg of [leftLeg, rightLeg]) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.34), bootMat);
    boot.position.set(0, -0.32, 0.04);
    leg.add(boot);
  }

  // Torso + Western Vest + Bandana
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.34), shirtMat);
  torso.position.set(0, 1.15, 0);
  torso.castShadow = true;
  root.add(torso);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 0.38), vestMat);
  vest.position.set(0, 1.18, 0);
  root.add(vest);

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skinMat);
  head.position.set(0, 1.78, 0);
  head.castShadow = true;
  root.add(head);

  // Wide-brimmed Cowboy Stetson Hat!
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.08, 12), hatMat);
  brim.position.set(0, 2.02, 0);
  brim.castShadow = true;
  root.add(brim);

  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.34, 0.34, 10), hatMat);
  crown.position.set(0, 2.2, 0);
  crown.castShadow = true;
  root.add(crown);

  // Left arm
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.66, 0.2), shirtMat);
  leftArm.position.set(-0.44, 1.18, 0);
  leftArm.castShadow = true;
  root.add(leftArm);

  // Right Lasso Arm + Overhead Spinning Lasso Loop!
  const rightArm = new THREE.Group();
  rightArm.position.set(0.44, 1.45, 0);
  const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.66, 0.2), shirtMat);
  armMesh.position.set(0, -0.26, 0);
  armMesh.castShadow = true;
  rightArm.add(armMesh);
  root.add(rightArm);

  const spinLoop = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.045, 6, 20),
    ropeMat
  );
  spinLoop.rotation.x = Math.PI / 2;
  spinLoop.position.set(0.35, 2.68, 0.25);
  spinLoop.visible = false;
  root.add(spinLoop);

  // Floating Label Sprite ("YOU" in yellow matching frame 00:00 & 00:12!)
  const labelTex = makeLabelTexture(options.label ?? 'YOU', options.labelColor ?? '#ffd63b');
  const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false });
  const labelSprite = new THREE.Sprite(labelMat);
  labelSprite.position.set(0, 3.15, 0);
  labelSprite.scale.set(2.4, 0.7, 1);
  labelSprite.renderOrder = 20;
  root.add(labelSprite);

  // Dynamic Catenary Lasso Rope in World Space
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
        // Slack sags down; high tension pulls rope taut with subtle vibration!
        const sag = Math.max(0.08, (1 - tension) * 1.6);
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
        ropeLineMat.color.set(tension > 0.8 ? '#ff8b42' : '#ebd094');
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
