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
import type { ProceduralTexturePack } from './textures';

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
  ctx.font = 'bold 50px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width / 2, 60);
  ctx.font = 'bold 25px sans-serif';
  ctx.fillText(subtitle, canvas.width / 2, 116);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a crossed-quad geometry (2 intersecting vertical planes) for crisp grass & sagebrush tufts */
function createCrossedQuadGeometry(width: number, height: number): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, height * 0.48, 0);
  const p2 = new THREE.PlaneGeometry(width, height);
  p2.rotateY(Math.PI / 2);
  p2.translate(0, height * 0.48, 0);

  const pos1 = p1.attributes.position as THREE.BufferAttribute;
  const pos2 = p2.attributes.position as THREE.BufferAttribute;
  const uv1 = p1.attributes.uv as THREE.BufferAttribute;
  const uv2 = p2.attributes.uv as THREE.BufferAttribute;
  const norm1 = p1.attributes.normal as THREE.BufferAttribute;
  const norm2 = p2.attributes.normal as THREE.BufferAttribute;

  const merged = new THREE.BufferGeometry();
  const positions = new Float32Array((pos1.count + pos2.count) * 3);
  positions.set(pos1.array as Float32Array, 0);
  positions.set(pos2.array as Float32Array, pos1.count * 3);

  const uvs = new Float32Array((uv1.count + uv2.count) * 2);
  uvs.set(uv1.array as Float32Array, 0);
  uvs.set(uv2.array as Float32Array, uv1.count * 2);

  const normals = new Float32Array((norm1.count + norm2.count) * 3);
  normals.set(norm1.array as Float32Array, 0);
  normals.set(norm2.array as Float32Array, norm1.count * 3);

  const idx1 = p1.index!.array;
  const idx2 = p2.index!.array;
  const indices = new Uint16Array(idx1.length + idx2.length);
  indices.set(idx1, 0);
  for (let i = 0; i < idx2.length; i++) {
    indices[idx1.length + i] = idx2[i]! + pos1.count;
  }

  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

export function populateWorldProps(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
): AnimatedWorldHandles {
  // 1. Ranch & Cross-Breeding Corral (textured timber & red engine barn!)
  buildRanchCorral(scene, textures);

  // 2. County Fairgrounds, Wide Dirt Oval, Striped Booth, Grandstands, Bunting & Ferris Wheel!
  const { ferrisWheel, crowdMesh, crowdBaseTransforms } = buildCountyFairgrounds(scene, textures);

  // 3. Textured Prairie Grass Tufts, Dusty Western Sagebrush, and Layered Sandstone Boulders!
  const { rocksMesh, rockRecords } = buildFoliageAndRocks(scene, textures);

  // 4. Interactive Anthracite Coal Veins (Prairie seams + High-value Monument Valley Summit Veins!)
  const coalVeins = buildCoalVeins(scene);

  const dummy = new THREE.Object3D();

  return {
    ferrisWheel,
    crowdMesh,
    crowdBaseTransforms,
    update(time: number, dt: number) {
      ferrisWheel.rotation.z += dt * 0.28;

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

      for (const v of coalVeins) {
        if (!v.available) {
          v.respawnTimer -= dt;
          if (v.respawnTimer <= 0) {
            v.available = true;
            v.group.visible = true;
          }
        } else {
          v.crystal.rotation.y += dt * (v.isSummitApex ? 1.8 : 0.9);
          v.crystal.position.y = 2.0 + Math.sin(time * 3 + v.x) * 0.25;
        }
      }
    },
    tryHarvestCoal(x: number, z: number, radius: number): CoalVeinHit | null {
      for (const v of coalVeins) {
        if (!v.available) continue;
        if (Math.hypot(v.x - x, v.z - z) <= radius + 3.5) {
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
    // Prairie & Foothill Coal Seams across the 1.5km frontier
    { name: 'Prairie Coal Seam', x: 78, z: 58, coalAmount: 38, goldBonus: 25, isSummitApex: false },
    { name: 'Savanna Blackrock Seam', x: 265, z: -12, coalAmount: 40, goldBonus: 30, isSummitApex: false },
    { name: 'Riverbend Coal Outcrop', x: -135, z: -85, coalAmount: 38, goldBonus: 25, isSummitApex: false },
    // Apex Monument Valley Summit Anthracite Veins (reachable with Cliff-Climbers & Cliff-Hybrids!)
    { name: 'North Mesa Apex Anthracite', x: 70, z: -365, coalAmount: 75, goldBonus: 95, isSummitApex: true },
    { name: 'West Butte Golden Coal', x: -445, z: -90, coalAmount: 80, goldBonus: 110, isSummitApex: true },
    {
      name: 'Northeast Ridge Anthracite',
      x: 395,
      z: -350,
      coalAmount: 75,
      goldBonus: 95,
      isSummitApex: true,
    },
  ];

  const coalMat = new THREE.MeshStandardMaterial({
    color: '#1b1d24',
    roughness: 0.35,
    metalness: 0.58,
    flatShading: true,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#ffd24a',
    emissive: '#ff9d1c',
    emissiveIntensity: 1.25,
    roughness: 0.2,
    metalness: 0.8,
  });
  const apexGlowMat = new THREE.MeshStandardMaterial({
    color: '#7ef3ff',
    emissive: '#22c2ff',
    emissiveIntensity: 1.45,
    roughness: 0.15,
    metalness: 0.85,
  });

  const nodes: CoalVeinNode[] = [];
  for (const s of specs) {
    const y = getTerrainHeight(s.x, s.z);
    const group = new THREE.Group();
    group.position.set(s.x, y, s.z);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1 + (i % 2) * 0.4, 0), coalMat);
      chunk.position.set(Math.cos(a) * 1.1, 0.75, Math.sin(a) * 1.1);
      chunk.scale.set(1.0, 1.35, 0.9);
      chunk.castShadow = true;
      group.add(chunk);
    }

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(s.isSummitApex ? 1.05 : 0.72, 0),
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

function buildRanchCorral(scene: THREE.Scene, textures: ProceduralTexturePack): void {
  const group = new THREE.Group();
  const cx = LANDMARKS.ranchCorral.x;
  const cz = LANDMARKS.ranchCorral.z;
  const baseY = getTerrainHeight(cx, cz);

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#8f6542',
    map: textures.woodPlank,
    roughness: 0.88,
  });
  const barnRedMat = new THREE.MeshStandardMaterial({
    color: '#9e3528',
    map: textures.woodPlank,
    roughness: 0.84,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#4f3829', roughness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#eee4d0', roughness: 0.8 });

  const halfW = 24;
  const halfD = 18;
  const postGeo = new THREE.BoxGeometry(0.3, 1.9, 0.3);
  const railGeo = new THREE.BoxGeometry(3.8, 0.14, 0.1);

  const addFenceSpan = (x1: number, z1: number, x2: number, z2: number) => {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.round(dist / 3.7));
    const angle = Math.atan2(x2 - x1, z2 - z1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = x1 + (x2 - x1) * t;
      const pz = z1 + (z2 - z1) * t;
      const py = getTerrainHeight(px, pz);
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(px, py + 0.92, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);

      if (i < steps) {
        const mx = px + (x2 - x1) / (steps * 2);
        const mz = pz + (z2 - z1) / (steps * 2);
        const my = getTerrainHeight(mx, mz);
        for (const ry of [0.68, 1.38]) {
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
  addFenceSpan(cx - halfW, cz - halfD, cx - 7, cz - halfD);
  addFenceSpan(cx + 7, cz - halfD, cx + halfW, cz - halfD);

  // Grand Western Timber Ranch Archway
  const archX = cx;
  const archZ = cz - halfD;
  const archY = getTerrainHeight(archX, archZ);
  for (const sx of [-7, 7]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 7.6, 0.65), woodMat);
    pillar.position.set(archX + sx, archY + 3.8, archZ);
    pillar.castShadow = true;
    group.add(pillar);
  }
  const crossbeam = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.6, 0.6), woodMat);
  crossbeam.position.set(archX, archY + 7.4, archZ);
  crossbeam.castShadow = true;
  group.add(crossbeam);

  const signTex = createSignTexture('IRON HORSE RANCH', 'FREE COAL/WATER · BREED [B]', '#4a2b18', '#f5d47a');
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(10.6, 2.6, 0.25),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.72 }),
  );
  signMesh.position.set(archX, archY + 8.5, archZ);
  group.add(signMesh);

  // Engine Roundhouse Barn
  const barnX = cx - 32;
  const barnZ = cz + 5;
  const barnY = getTerrainHeight(barnX, barnZ);
  const barnBody = new THREE.Mesh(new THREE.BoxGeometry(12, 7.2, 16), barnRedMat);
  barnBody.position.set(barnX, barnY + 3.6, barnZ);
  barnBody.castShadow = true;
  barnBody.receiveShadow = true;
  group.add(barnBody);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(10.8, 4.2, 4), roofMat);
  roof.position.set(barnX, barnY + 9.2, barnZ);
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  group.add(roof);

  const barnDoor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 5.4), trimMat);
  barnDoor.position.set(barnX + 6.02, barnY + 2.6, barnZ);
  group.add(barnDoor);

  // Classic Railroad Wooden Water Tower with spout
  const wtX = cx + 30;
  const wtZ = cz + 6;
  const wtY = getTerrainHeight(wtX, wtZ);
  for (const [lx, lz] of [
    [-1.6, -1.6],
    [1.6, -1.6],
    [-1.6, 1.6],
    [1.6, 1.6],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.8, 0.4), woodMat);
    leg.position.set(wtX + lx!, wtY + 3.4, wtZ + lz!);
    leg.castShadow = true;
    group.add(leg);
  }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4.2, 16), woodMat);
  tank.position.set(wtX, wtY + 8.6, wtZ);
  tank.castShadow = true;
  group.add(tank);
  const tankRoof = new THREE.Mesh(new THREE.ConeGeometry(3.1, 2.0, 16), roofMat);
  tankRoof.position.set(wtX, wtY + 11.6, wtZ);
  group.add(tankRoof);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(5.5, 6.2, 36),
    new THREE.MeshBasicMaterial({
      color: '#f4c553',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.4,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(cx, baseY + 0.09, cz);
  group.add(ring);

  scene.add(group);
}

function buildCountyFairgrounds(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
): {
  ferrisWheel: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[];
} {
  const group = new THREE.Group();
  const cx = FAIR_OVAL.cx;
  const cz = FAIR_OVAL.cz;
  const baseY = getTerrainHeight(cx, cz);

  const whiteFenceMat = new THREE.MeshStandardMaterial({
    color: '#f2eee4',
    map: textures.woodPlank,
    roughness: 0.78,
  });
  const redRoofMat = new THREE.MeshStandardMaterial({ color: '#c43a2e', roughness: 0.72 });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#9c7852',
    map: textures.woodPlank,
    roughness: 0.86,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#dfe4eb', metalness: 0.55, roughness: 0.35 });

  // Inner & Outer White Racetrack Fences
  const postGeo = new THREE.BoxGeometry(0.26, 1.55, 0.26);
  for (const offset of [-FAIR_OVAL.halfWidth - 0.9, FAIR_OVAL.halfWidth + 0.9]) {
    const segs = 72;
    const rx = FAIR_OVAL.rx + offset;
    const rz = FAIR_OVAL.rz + offset;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      if (offset > 0 && a0 > Math.PI * 0.9 && a0 < Math.PI * 1.1) continue;

      const x0 = cx + Math.cos(a0) * rx;
      const z0 = cz + Math.sin(a0) * rz;
      const x1 = cx + Math.cos(a1) * rx;
      const z1 = cz + Math.sin(a1) * rz;
      const y0 = getTerrainHeight(x0, z0);

      const post = new THREE.Mesh(postGeo, whiteFenceMat);
      post.position.set(x0, y0 + 0.78, z0);
      post.castShadow = true;
      group.add(post);

      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = Math.atan2(x1 - x0, z1 - z0);
      const railGeo = new THREE.BoxGeometry(0.11, 0.14, len);
      for (const ry of [0.55, 1.18]) {
        const rail = new THREE.Mesh(railGeo, whiteFenceMat);
        rail.position.set((x0 + x1) * 0.5, y0 + ry, (z0 + z1) * 0.5);
        rail.rotation.y = ang;
        group.add(rail);
      }
    }
  }

  // Start / Finish Checkered Strip & Gantry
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
    new THREE.PlaneGeometry(3.6, FAIR_OVAL.halfWidth * 1.96),
    new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.88 }),
  );
  finishStrip.rotation.x = -Math.PI / 2;
  finishStrip.position.set(startX, startY + 0.08, startZ);
  group.add(finishStrip);

  for (const sz of [-FAIR_OVAL.halfWidth - 0.9, FAIR_OVAL.halfWidth + 0.9]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.65, 9.6, 0.65), redRoofMat);
    p.position.set(startX, startY + 4.8, startZ + sz);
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
    new THREE.BoxGeometry(0.45, 2.7, FAIR_OVAL.halfWidth * 2.15),
    new THREE.MeshStandardMaterial({ map: fairBannerTex, roughness: 0.68 }),
  );
  fairBanner.position.set(startX, startY + 9.4, startZ);
  group.add(fairBanner);

  // Red-Roofed Announcer Booth
  const boothX = cx + 22;
  const boothZ = cz - FAIR_OVAL.rz - 18;
  const boothY = getTerrainHeight(boothX, boothZ);
  for (const [lx, lz] of [
    [-2.2, -2.2],
    [2.2, -2.2],
    [-2.2, 2.2],
    [2.2, 2.2],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.38, 5.6, 0.38), woodMat);
    leg.position.set(boothX + lx!, boothY + 2.8, boothZ + lz!);
    leg.castShadow = true;
    group.add(leg);
  }
  const boothBox = new THREE.Mesh(new THREE.BoxGeometry(5.4, 3.0, 5.4), whiteFenceMat);
  boothBox.position.set(boothX, boothY + 6.9, boothZ);
  boothBox.castShadow = true;
  group.add(boothBox);
  const boothRoof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.6, 4), redRoofMat);
  boothRoof.position.set(boothX, boothY + 9.7, boothZ);
  boothRoof.rotation.y = Math.PI / 4;
  boothRoof.castShadow = true;
  group.add(boothRoof);

  // Covered Wooden Grandstands + 220 Cheering Spectators
  const standZ = cz - FAIR_OVAL.rz - 17;
  for (let tier = 0; tier < 5; tier++) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(72, 0.78, 1.55), woodMat);
    bench.position.set(cx - 18, baseY + 0.6 + tier * 0.9, standZ - tier * 1.5);
    bench.castShadow = true;
    bench.receiveShadow = true;
    group.add(bench);
  }
  // Shaded grandstand canopy roof
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(74, 0.32, 9.2), redRoofMat);
  canopy.position.set(cx - 18, baseY + 9.4, standZ - 3.6);
  canopy.rotation.x = 0.14;
  canopy.castShadow = true;
  group.add(canopy);
  for (const sx of [-52, -34, -18, -2, 16]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, 9.2, 0.35), woodMat);
    col.position.set(cx + sx, baseY + 4.6, standZ - 7.5);
    group.add(col);
  }

  const crowdGeo = new THREE.CapsuleGeometry(0.32, 0.75, 4, 6);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  const crowdCount = 220;
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
  crowdMesh.castShadow = true;
  const crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[] = [];
  const palette = ['#c94538', '#3367b8', '#d9a93b', '#498f58', '#a6558a', '#e8dfc9', '#8a5434', '#3f95a6'];
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();

  for (let i = 0; i < crowdCount; i++) {
    const tier = i % 5;
    const x = cx - 51 + (i / crowdCount) * 68 + Math.sin(i * 11.3) * 0.4;
    const z = standZ - tier * 1.5 + Math.cos(i * 7.1) * 0.2;
    const y = baseY + 1.45 + tier * 0.9;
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

  // Towering Spinning County Fair Ferris Wheel
  const fwX = cx - 34;
  const fwZ = cz - FAIR_OVAL.rz - 36;
  const fwY = getTerrainHeight(fwX, fwZ);
  const wheelRadius = 18.5;
  const hubHeight = 22.0;

  for (const dz of [-2.8, 2.8]) {
    for (const dir of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 24.5, 8), steelMat);
      leg.position.set(fwX + dir * 5.2, fwY + 11.2, fwZ + dz);
      leg.rotation.z = dir * 0.24;
      leg.castShadow = true;
      group.add(leg);
    }
  }

  const ferrisWheel = new THREE.Group();
  ferrisWheel.position.set(fwX, fwY + hubHeight, fwZ);

  const rimMat = new THREE.MeshStandardMaterial({ color: '#cf382e', metalness: 0.35, roughness: 0.38 });
  for (const rz of [-1.6, 1.6]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius, 0.36, 8, 40), rimMat);
    rim.position.z = rz;
    ferrisWheel.add(rim);

    const innerRim = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius * 0.62, 0.22, 6, 28), steelMat);
    innerRim.position.z = rz;
    ferrisWheel.add(innerRim);
  }

  const gondolaColors = ['#f0c43c', '#3c8ce0', '#e04e3c', '#45b568', '#f5f2e6'];
  const spokeCount = 16;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, wheelRadius * 2, 6), steelMat);
    spoke.rotation.z = a;
    ferrisWheel.add(spoke);

    const gondola = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.8, 2.6),
      new THREE.MeshStandardMaterial({
        color: gondolaColors[i % gondolaColors.length]!,
        roughness: 0.55,
      }),
    );
    gondola.position.set(Math.cos(a) * wheelRadius, Math.sin(a) * wheelRadius, 0);
    ferrisWheel.add(gondola);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 4.8, 12), rimMat);
  hub.rotation.x = Math.PI / 2;
  ferrisWheel.add(hub);

  group.add(ferrisWheel);
  scene.add(group);

  return { ferrisWheel, crowdMesh, crowdBaseTransforms };
}

function buildFoliageAndRocks(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
): {
  rocksMesh: THREE.InstancedMesh;
  rockRecords: RockRecord[];
} {
  let seed = 4014;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // Textured crossed-plane prairie grass tufts & organic 3D multi-lobe dusty sagebrush shrubs!
  const grassGeo = createCrossedQuadGeometry(2.1, 1.3);
  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassTuftAlpha,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.92,
  });

  // Sculpted organic irregular 3D sagebrush geometry (looks natural from top-down AND eye-level!)
  const sageGeo = new THREE.IcosahedronGeometry(1.15, 1);
  const sp = sageGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const vx = sp.getX(i);
    const vy = sp.getY(i);
    const vz = sp.getZ(i);
    const jitter = 0.8 + 0.36 * Math.sin(vx * 3.1 + vz * 2.7) * Math.cos(vy * 4.2);
    sp.setXYZ(i, vx * jitter * 1.18, Math.max(0.05, (vy + 0.55) * jitter * 0.62), vz * jitter * 1.18);
  }
  sageGeo.computeVertexNormals();
  const sageMat = new THREE.MeshStandardMaterial({
    color: '#7d8d59',
    roughness: 0.95,
    flatShading: true,
  });

  const rockGeo = new THREE.DodecahedronGeometry(1.8, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#b05b3c',
    roughness: 0.94,
    flatShading: true,
  });

  const grassSpots: { x: number; y: number; z: number; s: number; rot: number }[] = [];
  const sageSpots: { x: number; y: number; z: number; s: number; rot: number }[] = [];
  const rockRecords: RockRecord[] = [];

  const canPlaceFoliage = (x: number, z: number): boolean => {
    const oval = getFairOvalTrackDistance(x, z);
    if (Math.hypot(x - FAIR_OVAL.cx, z - FAIR_OVAL.cz) < 105 || oval.onTrack) return false;
    if (Math.hypot(x - LANDMARKS.ranchCorral.x, z - LANDMARKS.ranchCorral.z) < 34) return false;
    if (Math.abs(x - getRiverCenterX(z)) < getRiverHalfWidth(z) + 4) return false;
    return true;
  };

  for (let i = 0; i < 1600; i++) {
    const x = (rand() * 2 - 1) * 380;
    const z = (rand() * 2 - 1) * 380;
    if (!canPlaceFoliage(x, z)) continue;
    const y = getTerrainHeight(x, z);
    const slope = getTerrainSlopeDeg(x, z);
    if (y < WATER_LEVEL + 0.5 || y > 9.2 || slope > 22) continue;

    if (rand() < 0.28 && sageSpots.length < 480) {
      sageSpots.push({ x, y: y - 0.05, z, s: 0.65 + rand() * 0.95, rot: rand() * Math.PI * 2 });
    } else if (grassSpots.length < 1100) {
      grassSpots.push({ x, y: y - 0.05, z, s: 0.75 + rand() * 1.1, rot: rand() * Math.PI * 2 });
    }
  }

  for (let i = 0; i < 2400; i++) {
    const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 24);
    const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 24);
    if (!canPlaceFoliage(x, z)) continue;
    const y = getTerrainHeight(x, z);
    const slope = getTerrainSlopeDeg(x, z);
    if (y < WATER_LEVEL + 0.55) continue;

    if (y > 9.5 || rand() < 0.12) {
      if (
        slope < 40 &&
        rockRecords.length < 360 &&
        Math.hypot(x - LANDMARKS.spawn.x, z - LANDMARKS.spawn.z) > 26
      ) {
        rockRecords.push({
          x,
          y: y - 0.4,
          z,
          sx: 0.9 + rand() * 2.4,
          sy: 0.6 + rand() * 1.7,
          sz: 0.9 + rand() * 2.3,
          rot: rand() * Math.PI * 2,
          smashed: false,
        });
      }
    } else if (slope < 22) {
      if (rand() < 0.34 && sageSpots.length < 780) {
        sageSpots.push({ x, y: y - 0.05, z, s: 0.65 + rand() * 1.0, rot: rand() * Math.PI * 2 });
      } else if (grassSpots.length < 1800) {
        grassSpots.push({ x, y: y - 0.05, z, s: 0.75 + rand() * 1.1, rot: rand() * Math.PI * 2 });
      }
    }
  }

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();

  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
  grassMesh.receiveShadow = true;
  grassSpots.forEach((g, idx) => {
    dummy.position.set(g.x, g.y, g.z);
    dummy.scale.setScalar(g.s);
    dummy.rotation.set(0, g.rot, 0);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(idx, dummy.matrix);
    c.set('#e5e0b8').offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.14);
    grassMesh.setColorAt(idx, c);
  });
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  scene.add(grassMesh);

  const sageMesh = new THREE.InstancedMesh(sageGeo, sageMat, sageSpots.length);
  sageMesh.receiveShadow = true;
  sageSpots.forEach((s, idx) => {
    dummy.position.set(s.x, s.y, s.z);
    dummy.scale.set(s.s, s.s * 0.92, s.s);
    dummy.rotation.set(0, s.rot, 0);
    dummy.updateMatrix();
    sageMesh.setMatrixAt(idx, dummy.matrix);
    c.set('#dde3c8').offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.14);
    sageMesh.setColorAt(idx, c);
  });
  sageMesh.instanceMatrix.needsUpdate = true;
  if (sageMesh.instanceColor) sageMesh.instanceColor.needsUpdate = true;
  scene.add(sageMesh);

  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockRecords.length);
  rocksMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rocksMesh.castShadow = true;
  rocksMesh.receiveShadow = true;
  rockRecords.forEach((r, idx) => {
    dummy.position.set(r.x, r.y, r.z);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.rotation.set(rand() * 0.4, r.rot, rand() * 0.4);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(idx, dummy.matrix);
    c.set('#b85e3c').offsetHSL(0, 0, (rand() - 0.5) * 0.12);
    rocksMesh.setColorAt(idx, c);
  });
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  scene.add(rocksMesh);

  return { rocksMesh, rockRecords };
}
