import * as THREE from 'three';
import {
  FAIR_OVAL,
  getFairOvalTrackDistance,
  getRiverCenterX,
  getRiverHalfWidth,
  getTerrainHeight,
  getTerrainSlopeDeg,
  LANDMARKS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
} from './terrain';

export interface CoalVeinHit {
  name: string;
  coalAmount: number;
  goldBonus: number;
  isSummitApex: boolean;
  x: number;
  y: number;
  z: number;
}

export interface SmashedRockHit {
  x: number;
  y: number;
  z: number;
}

interface CoalVeinNode {
  name: string;
  x: number;
  y: number;
  z: number;
  coalAmount: number;
  goldBonus: number;
  isSummitApex: boolean;
  available: boolean;
  respawnTimer: number;
  group: THREE.Group;
  crystal: THREE.Mesh;
}

interface RockRecord {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rot: number;
  smashed: boolean;
}

export interface AnimatedWorldHandles {
  ferrisWheel: THREE.Group;
  waterMesh: THREE.Mesh;
  crowdMesh: THREE.InstancedMesh;
  crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[];
  update(time: number, dt: number): void;
  tryHarvestCoal(x: number, z: number, radius: number): CoalVeinHit | null;
  trySmashBoulders(x: number, z: number, radius: number): SmashedRockHit[];
  getAvailableCoalVeins(): { name: string; x: number; z: number; isSummitApex: boolean }[];
}

function createSignTexture(title: string, subtitle: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  ctx.fillStyle = fg;
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width / 2, 62);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(subtitle, canvas.width / 2, 118);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function populateWorldProps(scene: THREE.Scene): AnimatedWorldHandles {
  // 1. Reflective Western River Water Plane (matching 00:03-00:07 shimmering river!)
  const waterGeo = new THREE.PlaneGeometry(WORLD_HALF_SIZE * 2, WORLD_HALF_SIZE * 2, 48, 96);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#5a86a8'),
    roughness: 0.12,
    metalness: 0.28,
    reflectivity: 0.9,
    clearcoat: 0.85,
    clearcoatRoughness: 0.15,
    transparent: true,
    opacity: 0.82,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);

  // 2. Ranch & Cross-Breeding Corral (00:17-00:19)
  buildRanchCorral(scene);

  // 3. County Fairgrounds, Oval Racetrack, Announcer Booth, Grandstands & Ferris Wheel (00:15-00:16)
  const { ferrisWheel, crowdMesh, crowdBaseTransforms } = buildCountyFairgrounds(scene);

  // 4. Instanced Prairie Sagebrush & Smashable Sandstone Boulders
  const { rocksMesh, rockRecords } = buildFoliageAndRocks(scene);

  // 5. Interactive Anthracite Coal Veins (Prairie seams + High-value Red-Rock Mesa Summit Veins!)
  const coalVeins = buildCoalVeins(scene);

  const waterPos = waterGeo.attributes.position as THREE.BufferAttribute;
  const dummy = new THREE.Object3D();

  return {
    ferrisWheel,
    waterMesh,
    crowdMesh,
    crowdBaseTransforms,
    update(time: number, dt: number) {
      ferrisWheel.rotation.z += dt * 0.28;

      for (let i = 0; i < waterPos.count; i++) {
        const x = waterPos.getX(i);
        const z = waterPos.getZ(i);
        const ripple = Math.sin(x * 0.14 + time * 1.9) * 0.045 + Math.cos(z * 0.11 - time * 1.5) * 0.045;
        waterPos.setY(i, ripple);
      }
      waterPos.needsUpdate = true;

      for (let i = 0; i < crowdBaseTransforms.length; i++) {
        const c = crowdBaseTransforms[i]!;
        const hop = Math.abs(Math.sin(time * 4.5 + c.phase)) * 0.22;
        dummy.position.set(c.x, c.y + hop, c.z);
        dummy.scale.set(1, c.scaleY, 1);
        dummy.rotation.set(0, c.phase * 0.3, 0);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(i, dummy.matrix);
      }
      crowdMesh.instanceMatrix.needsUpdate = true;

      // Animate glowing coal veins & handle regeneration
      for (const v of coalVeins) {
        if (!v.available) {
          v.respawnTimer -= dt;
          if (v.respawnTimer <= 0) {
            v.available = true;
            v.group.visible = true;
          }
        } else {
          v.crystal.rotation.y += dt * (v.isSummitApex ? 1.8 : 0.9);
          v.crystal.position.y = 1.9 + Math.sin(time * 3 + v.x) * 0.22;
        }
      }
    },
    tryHarvestCoal(x: number, z: number, radius: number): CoalVeinHit | null {
      for (const v of coalVeins) {
        if (!v.available) continue;
        if (Math.hypot(v.x - x, v.z - z) <= radius + 3.2) {
          v.available = false;
          v.respawnTimer = 45;
          v.group.visible = false;
          return {
            name: v.name,
            coalAmount: v.coalAmount,
            goldBonus: v.goldBonus,
            isSummitApex: v.isSummitApex,
            x: v.x,
            y: v.y + 1.4,
            z: v.z,
          };
        }
      }
      return null;
    },
    trySmashBoulders(x: number, z: number, radius: number): SmashedRockHit[] {
      const hits: SmashedRockHit[] = [];
      let dirty = false;
      for (let i = 0; i < rockRecords.length; i++) {
        const r = rockRecords[i]!;
        if (r.smashed) continue;
        if (Math.hypot(r.x - x, r.z - z) < radius + r.sx * 1.1) {
          r.smashed = true;
          dirty = true;
          dummy.position.set(0, -999, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
          dummy.updateMatrix();
          rocksMesh.setMatrixAt(i, dummy.matrix);
          hits.push({ x: r.x, y: r.y + 1.0, z: r.z });
        }
      }
      if (dirty) {
        rocksMesh.instanceMatrix.needsUpdate = true;
      }
      return hits;
    },
    getAvailableCoalVeins() {
      return coalVeins
        .filter((v) => v.available)
        .map((v) => ({ name: v.name, x: v.x, z: v.z, isSummitApex: v.isSummitApex }));
    },
  };
}

function buildCoalVeins(scene: THREE.Scene): CoalVeinNode[] {
  const specs: {
    name: string;
    x: number;
    z: number;
    coalAmount: number;
    goldBonus: number;
    isSummitApex: boolean;
  }[] = [
    // Prairie & Foothill Coal Seams
    { name: 'Prairie Coal Seam', x: 34, z: 32, coalAmount: 38, goldBonus: 25, isSummitApex: false },
    { name: 'Savanna Blackrock Seam', x: 102, z: 18, coalAmount: 40, goldBonus: 30, isSummitApex: false },
    { name: 'Riverbend Coal Outcrop', x: -36, z: -26, coalAmount: 38, goldBonus: 25, isSummitApex: false },
    // Apex Mesa Summit Anthracite Veins (reachable with Cliff-Climbers & Cliff-Hybrids!)
    { name: 'North Mesa Apex Anthracite', x: 26, z: -162, coalAmount: 75, goldBonus: 95, isSummitApex: true },
    { name: 'West Butte Golden Coal', x: -172, z: -45, coalAmount: 80, goldBonus: 110, isSummitApex: true },
    {
      name: 'Northeast Ridge Anthracite',
      x: 152,
      z: -148,
      coalAmount: 75,
      goldBonus: 95,
      isSummitApex: true,
    },
  ];

  const coalMat = new THREE.MeshStandardMaterial({
    color: '#1b1d24',
    roughness: 0.35,
    metalness: 0.55,
    flatShading: true,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#ffd24a',
    emissive: '#ff9d1c',
    emissiveIntensity: 1.15,
    roughness: 0.2,
    metalness: 0.8,
  });
  const apexGlowMat = new THREE.MeshStandardMaterial({
    color: '#7ef3ff',
    emissive: '#22c2ff',
    emissiveIntensity: 1.4,
    roughness: 0.15,
    metalness: 0.85,
  });

  const nodes: CoalVeinNode[] = [];
  for (const s of specs) {
    const y = getTerrainHeight(s.x, s.z);
    const group = new THREE.Group();
    group.position.set(s.x, y, s.z);

    // Jagged anthracite rock cluster
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1 + (i % 2) * 0.4, 0), coalMat);
      chunk.position.set(Math.cos(a) * 1.1, 0.75, Math.sin(a) * 1.1);
      chunk.scale.set(1.0, 1.35, 0.9);
      chunk.castShadow = true;
      group.add(chunk);
    }

    // Floating spinning beacon crystal above the coal vein so players spot it from afar!
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(s.isSummitApex ? 0.95 : 0.65, 0),
      s.isSummitApex ? apexGlowMat : glowMat,
    );
    crystal.position.set(0, 2.0, 0);
    group.add(crystal);

    scene.add(group);
    nodes.push({
      ...s,
      y,
      available: true,
      respawnTimer: 0,
      group,
      crystal,
    });
  }
  return nodes;
}

function buildRanchCorral(scene: THREE.Scene): void {
  const group = new THREE.Group();
  const cx = LANDMARKS.ranchCorral.x;
  const cz = LANDMARKS.ranchCorral.z;
  const baseY = getTerrainHeight(cx, cz);

  const woodMat = new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#a13426', roughness: 0.8 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#ede3ce', roughness: 0.85 });

  const halfW = 18;
  const halfD = 14;
  const postGeo = new THREE.BoxGeometry(0.28, 1.85, 0.28);
  const railGeo = new THREE.BoxGeometry(3.6, 0.14, 0.1);

  const addFenceSpan = (x1: number, z1: number, x2: number, z2: number) => {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.round(dist / 3.5));
    const angle = Math.atan2(x2 - x1, z2 - z1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = x1 + (x2 - x1) * t;
      const pz = z1 + (z2 - z1) * t;
      const py = getTerrainHeight(px, pz);
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(px, py + 0.9, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);

      if (i < steps) {
        const mx = px + (x2 - x1) / (steps * 2);
        const mz = pz + (z2 - z1) / (steps * 2);
        const my = getTerrainHeight(mx, mz);
        for (const ry of [0.65, 1.32]) {
          const rail = new THREE.Mesh(railGeo, woodMat);
          rail.position.set(mx, my + ry, mz);
          rail.rotation.y = angle + Math.PI / 2;
          rail.castShadow = true;
          group.add(rail);
        }
      }
    }
  };

  addFenceSpan(cx - halfW, cz + halfD, cx + halfW, cz + halfD);
  addFenceSpan(cx - halfW, cz - halfD, cx - halfW, cz + halfD);
  addFenceSpan(cx + halfW, cz - halfD, cx + halfW, cz + halfD);
  addFenceSpan(cx - halfW, cz - halfD, cx - 5.5, cz - halfD);
  addFenceSpan(cx + 5.5, cz - halfD, cx + halfW, cz - halfD);

  const archX = cx;
  const archZ = cz - halfD;
  const archY = getTerrainHeight(archX, archZ);
  for (const sx of [-5.5, 5.5]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.2, 0.55), woodMat);
    pillar.position.set(archX + sx, archY + 3.1, archZ);
    pillar.castShadow = true;
    group.add(pillar);
  }
  const crossbeam = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.55, 0.55), woodMat);
  crossbeam.position.set(archX, archY + 6.0, archZ);
  crossbeam.castShadow = true;
  group.add(crossbeam);

  const signTex = createSignTexture('IRON HORSE RANCH', 'FREE COAL/WATER · BREED [B]', '#4f2f1b', '#f5d47a');
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(8.8, 2.3, 0.22),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.75 }),
  );
  signMesh.position.set(archX, archY + 6.9, archZ);
  group.add(signMesh);

  const barnX = cx - 25;
  const barnZ = cz + 4;
  const barnY = getTerrainHeight(barnX, barnZ);
  const barnBody = new THREE.Mesh(new THREE.BoxGeometry(10, 6.2, 13), roofMat);
  barnBody.position.set(barnX, barnY + 3.1, barnZ);
  barnBody.castShadow = true;
  barnBody.receiveShadow = true;
  group.add(barnBody);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(8.6, 3.6, 4), woodMat);
  roof.position.set(barnX, barnY + 7.9, barnZ);
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  group.add(roof);

  const barnDoor = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4.4, 4.4), trimMat);
  barnDoor.position.set(barnX + 5.02, barnY + 2.2, barnZ);
  group.add(barnDoor);

  const wtX = cx + 23;
  const wtZ = cz + 6;
  const wtY = getTerrainHeight(wtX, wtZ);
  for (const [lx, lz] of [
    [-1.4, -1.4],
    [1.4, -1.4],
    [-1.4, 1.4],
    [1.4, 1.4],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6.0, 0.35), woodMat);
    leg.position.set(wtX + lx!, wtY + 3.0, wtZ + lz!);
    leg.castShadow = true;
    group.add(leg);
  }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 3.6, 12), woodMat);
  tank.position.set(wtX, wtY + 7.6, wtZ);
  tank.castShadow = true;
  group.add(tank);
  const tankRoof = new THREE.Mesh(new THREE.ConeGeometry(2.7, 1.7, 12), roofMat);
  tankRoof.position.set(wtX, wtY + 10.2, wtZ);
  group.add(tankRoof);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(4.5, 5.1, 32),
    new THREE.MeshBasicMaterial({
      color: '#f4c553',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(cx, baseY + 0.08, cz);
  group.add(ring);

  scene.add(group);
}

function buildCountyFairgrounds(scene: THREE.Scene): {
  ferrisWheel: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[];
} {
  const group = new THREE.Group();
  const cx = FAIR_OVAL.cx;
  const cz = FAIR_OVAL.cz;
  const baseY = getTerrainHeight(cx, cz);

  const whiteFenceMat = new THREE.MeshStandardMaterial({ color: '#f0ece1', roughness: 0.78 });
  const redRoofMat = new THREE.MeshStandardMaterial({ color: '#c43a2e', roughness: 0.75 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#9c7852', roughness: 0.88 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#d7dbe0', metalness: 0.45, roughness: 0.45 });

  const postGeo = new THREE.BoxGeometry(0.24, 1.5, 0.24);
  for (const offset of [-FAIR_OVAL.halfWidth - 0.8, FAIR_OVAL.halfWidth + 0.8]) {
    const segs = 56;
    const rx = FAIR_OVAL.rx + offset;
    const rz = FAIR_OVAL.rz + offset;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      if (offset > 0 && a0 > Math.PI * 0.88 && a0 < Math.PI * 1.12) continue;

      const x0 = cx + Math.cos(a0) * rx;
      const z0 = cz + Math.sin(a0) * rz;
      const x1 = cx + Math.cos(a1) * rx;
      const z1 = cz + Math.sin(a1) * rz;
      const y0 = getTerrainHeight(x0, z0);

      const post = new THREE.Mesh(postGeo, whiteFenceMat);
      post.position.set(x0, y0 + 0.75, z0);
      post.castShadow = true;
      group.add(post);

      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = Math.atan2(x1 - x0, z1 - z0);
      const railGeo = new THREE.BoxGeometry(0.1, 0.14, len);
      for (const ry of [0.55, 1.15]) {
        const rail = new THREE.Mesh(railGeo, whiteFenceMat);
        rail.position.set((x0 + x1) * 0.5, y0 + ry, (z0 + z1) * 0.5);
        rail.rotation.y = ang;
        group.add(rail);
      }
    }
  }

  const startX = cx;
  const startZ = cz - FAIR_OVAL.rz;
  const startY = getTerrainHeight(startX, startZ);

  const checkerCanvas = document.createElement('canvas');
  checkerCanvas.width = 64;
  checkerCanvas.height = 256;
  const cctx = checkerCanvas.getContext('2d')!;
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 4; col++) {
      cctx.fillStyle = (row + col) % 2 === 0 ? '#ffffff' : '#1b1d22';
      cctx.fillRect(col * 16, row * 16, 16, 16);
    }
  }
  const checkerTex = new THREE.CanvasTexture(checkerCanvas);
  const finishStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, FAIR_OVAL.halfWidth * 1.95),
    new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.9 }),
  );
  finishStrip.rotation.x = -Math.PI / 2;
  finishStrip.position.set(startX, startY + 0.08, startZ);
  group.add(finishStrip);

  for (const sz of [-FAIR_OVAL.halfWidth - 0.8, FAIR_OVAL.halfWidth + 0.8]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8.8, 0.6), redRoofMat);
    p.position.set(startX, startY + 4.4, startZ + sz);
    p.castShadow = true;
    group.add(p);
  }
  const fairBannerTex = createSignTexture(
    'COUNTY FAIR DERBY',
    'PRESS [R] TO RACE 3 LAPS!',
    '#a62820',
    '#ffe48c',
  );
  const fairBanner = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 2.5, FAIR_OVAL.halfWidth * 2.15),
    new THREE.MeshStandardMaterial({ map: fairBannerTex, roughness: 0.7 }),
  );
  fairBanner.position.set(startX, startY + 8.6, startZ);
  group.add(fairBanner);

  const boothX = cx + 14;
  const boothZ = cz - FAIR_OVAL.rz - 15.5;
  const boothY = getTerrainHeight(boothX, boothZ);
  for (const [lx, lz] of [
    [-2.1, -2.1],
    [2.1, -2.1],
    [-2.1, 2.1],
    [2.1, 2.1],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.2, 0.35), woodMat);
    leg.position.set(boothX + lx!, boothY + 2.6, boothZ + lz!);
    leg.castShadow = true;
    group.add(leg);
  }
  const boothBox = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.8, 5.0), whiteFenceMat);
  boothBox.position.set(boothX, boothY + 6.4, boothZ);
  boothBox.castShadow = true;
  group.add(boothBox);
  const boothRoof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.4, 4), redRoofMat);
  boothRoof.position.set(boothX, boothY + 9.0, boothZ);
  boothRoof.rotation.y = Math.PI / 4;
  boothRoof.castShadow = true;
  group.add(boothRoof);

  const standZ = cz - FAIR_OVAL.rz - 15;
  for (let tier = 0; tier < 4; tier++) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(56, 0.75, 1.5), woodMat);
    bench.position.set(cx - 12, baseY + 0.6 + tier * 0.85, standZ - tier * 1.45);
    bench.castShadow = true;
    bench.receiveShadow = true;
    group.add(bench);
  }

  const crowdGeo = new THREE.CapsuleGeometry(0.32, 0.75, 4, 6);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const crowdCount = 180;
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
  crowdMesh.castShadow = true;
  const crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[] = [];
  const palette = ['#d64538', '#3367c4', '#e8b339', '#4a9e5c', '#c95c9e', '#ebe3cf', '#8c5230', '#44a8b8'];
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();

  for (let i = 0; i < crowdCount; i++) {
    const tier = i % 4;
    const x = cx - 38 + (i / crowdCount) * 54 + Math.sin(i * 11.3) * 0.5;
    const z = standZ - tier * 1.45 + Math.cos(i * 7.1) * 0.25;
    const y = baseY + 1.45 + tier * 0.85;
    const scaleY = 0.88 + (i % 5) * 0.06;
    crowdBaseTransforms.push({ x, y, z, phase: i * 0.73, scaleY });
    dummy.position.set(x, y, z);
    dummy.scale.set(1, scaleY, 1);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);
    color.set(palette[i % palette.length]!);
    crowdMesh.setColorAt(i, color);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  group.add(crowdMesh);

  const fwX = cx - 24;
  const fwZ = cz - FAIR_OVAL.rz - 29;
  const fwY = getTerrainHeight(fwX, fwZ);
  const wheelRadius = 15.5;
  const hubHeight = 18.5;

  for (const dz of [-2.4, 2.4]) {
    for (const dir of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 20.5, 8), steelMat);
      leg.position.set(fwX + dir * 4.5, fwY + 9.4, fwZ + dz);
      leg.rotation.z = dir * 0.24;
      leg.castShadow = true;
      group.add(leg);
    }
  }

  const ferrisWheel = new THREE.Group();
  ferrisWheel.position.set(fwX, fwY + hubHeight, fwZ);

  const rimMat = new THREE.MeshStandardMaterial({ color: '#d43c32', metalness: 0.25, roughness: 0.45 });
  for (const rz of [-1.4, 1.4]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius, 0.32, 8, 36), rimMat);
    rim.position.z = rz;
    ferrisWheel.add(rim);

    const innerRim = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius * 0.62, 0.2, 6, 24), steelMat);
    innerRim.position.z = rz;
    ferrisWheel.add(innerRim);
  }

  const gondolaColors = ['#f0c43c', '#3c8ce0', '#e04e3c', '#45b568', '#f5f2e6'];
  const spokeCount = 16;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, wheelRadius * 2, 6), steelMat);
    spoke.rotation.z = a;
    ferrisWheel.add(spoke);

    const gondola = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.6, 2.4),
      new THREE.MeshStandardMaterial({
        color: gondolaColors[i % gondolaColors.length]!,
        roughness: 0.6,
      }),
    );
    gondola.position.set(Math.cos(a) * wheelRadius, Math.sin(a) * wheelRadius, 0);
    ferrisWheel.add(gondola);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 4.2, 12), rimMat);
  hub.rotation.x = Math.PI / 2;
  ferrisWheel.add(hub);

  group.add(ferrisWheel);
  scene.add(group);

  return { ferrisWheel, crowdMesh, crowdBaseTransforms };
}

function buildFoliageAndRocks(scene: THREE.Scene): {
  rocksMesh: THREE.InstancedMesh;
  rockRecords: RockRecord[];
} {
  let seed = 4014;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const bushGeo = new THREE.DodecahedronGeometry(1.1, 1);
  const bushMat = new THREE.MeshStandardMaterial({ color: '#5c6b36', roughness: 0.95 });
  const bushPositions: { x: number; y: number; z: number; s: number; rot: number }[] = [];

  const rockGeo = new THREE.DodecahedronGeometry(1.5, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#a85a3a', roughness: 0.94, flatShading: true });
  const rockRecords: RockRecord[] = [];

  for (let i = 0; i < 620; i++) {
    const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 18);
    const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 18);
    const y = getTerrainHeight(x, z);
    const slope = getTerrainSlopeDeg(x, z);

    const oval = getFairOvalTrackDistance(x, z);
    if (Math.hypot(x - FAIR_OVAL.cx, z - FAIR_OVAL.cz) < 74 || oval.onTrack) continue;
    if (Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z) < 30) continue;
    if (Math.hypot(x - LANDMARKS.spawn.x, z - LANDMARKS.spawn.z) < 28) continue;
    if (Math.abs(x - getRiverCenterX(z)) < getRiverHalfWidth(z) + 4) continue;
    if (y < WATER_LEVEL + 0.45) continue;

    if (y > 6.5 || rand() < 0.16) {
      if (slope < 42) {
        rockRecords.push({
          x,
          y: y - 0.3,
          z,
          sx: 0.7 + rand() * 1.9,
          sy: 0.5 + rand() * 1.4,
          sz: 0.7 + rand() * 1.8,
          rot: rand() * Math.PI * 2,
          smashed: false,
        });
      }
    } else if (slope < 22) {
      bushPositions.push({
        x,
        y: y + 0.4,
        z,
        s: 0.65 + rand() * 1.1,
        rot: rand() * Math.PI * 2,
      });
    }
  }

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();

  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushPositions.length);
  bushes.castShadow = true;
  bushes.receiveShadow = true;
  bushPositions.forEach((b, idx) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.scale.set(b.s * 1.2, b.s * 0.78, b.s * 1.15);
    dummy.rotation.set(0, b.rot, 0);
    dummy.updateMatrix();
    bushes.setMatrixAt(idx, dummy.matrix);
    c.set('#566632').offsetHSL((rand() - 0.5) * 0.05, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08);
    bushes.setColorAt(idx, c);
  });
  bushes.instanceMatrix.needsUpdate = true;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  scene.add(bushes);

  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockRecords.length);
  rocksMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rocksMesh.castShadow = true;
  rocksMesh.receiveShadow = true;
  rockRecords.forEach((r, idx) => {
    dummy.position.set(r.x, r.y, r.z);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.rotation.set(rand() * 0.5, r.rot, rand() * 0.5);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(idx, dummy.matrix);
    c.set('#b45d3c').offsetHSL(0, 0, (rand() - 0.5) * 0.1);
    rocksMesh.setColorAt(idx, c);
  });
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  scene.add(rocksMesh);

  return { rocksMesh, rockRecords };
}
