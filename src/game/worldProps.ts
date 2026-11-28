import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CollisionWorld } from './collision';
import { MaterialBatcher, mergeNormalizedGeometries } from './meshBatch';
import { getStudioModelClone, getStudioModelGeometry, getStudioModelParts } from './modelRegistry';
import {
  FAIR_OVAL,
  getFairOvalTrackDistance,
  getRiverCenterX,
  getRiverHalfWidth,
  getTerrainHeight,
  getTerrainSlopeDeg,
  getTrailFactor,
  JUMP_RAMPS,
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

export interface SmashedCrateHit {
  x: number;
  y: number;
  z: number;
  gold: number;
}

interface CrateRecord {
  x: number;
  y: number;
  z: number;
  rot: number;
  smashed: boolean;
}

export interface AnimatedWorldHandles {
  ferrisWheel: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[];
  collision: CollisionWorld;
  update(time: number, dt: number): void;
  tryHarvestCoal(x: number, z: number, radius: number): CoalVeinHit | null;
  trySmashBoulders(x: number, z: number, radius: number): SmashedRockHit[];
  trySmashCrates(x: number, z: number, radius: number): SmashedCrateHit[];
  getAvailableCoalVeins(): { name: string; x: number; z: number; isSummitApex: boolean }[];
}

function createSignTexture(title: string, subtitle: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;
  // Warm illustrated plank sign board with dark sepia ink bevel & iron corner rivets!
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y += 36) {
    ctx.fillStyle = 'rgba(26, 14, 8, 0.22)';
    ctx.fillRect(0, y, canvas.width, 3);
  }
  ctx.strokeStyle = fg;
  ctx.lineWidth = 7;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.strokeStyle = 'rgba(26, 14, 8, 0.85)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
  // Generous side padding so title NEVER clips!
  ctx.fillStyle = fg;
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width / 2, 68, canvas.width - 68);
  ctx.font = 'bold 21px sans-serif';
  ctx.fillStyle = '#f5ead4';
  ctx.fillText(subtitle, canvas.width / 2, 126, canvas.width - 72);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Pitched gambrel Western barn roof profile via ExtrudeGeometry */
function createGambrelRoofGeo(width: number, length: number, height: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw - 0.6, 0);
  shape.lineTo(-hw * 0.64, height * 0.68);
  shape.lineTo(0, height);
  shape.lineTo(hw * 0.64, height * 0.68);
  shape.lineTo(hw + 0.6, 0);
  shape.lineTo(hw + 0.3, -0.22);
  shape.lineTo(hw * 0.6, height * 0.62);
  shape.lineTo(0, height - 0.25);
  shape.lineTo(-hw * 0.6, height * 0.62);
  shape.lineTo(-hw - 0.3, -0.22);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length + 1.4,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -(length + 1.4) * 0.5);
  return geo;
}

/** Sculpted Western Fair spectator silhouette (shouldered torso + head + cowboy hat — replaces plain pills!) */
function createSpectatorGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const torso = new THREE.CylinderGeometry(0.24, 0.28, 0.78, 8);
  torso.scale(1.15, 1.0, 0.72);
  torso.translate(0, 0.39, 0);
  parts.push(torso);

  const head = new THREE.SphereGeometry(0.18, 8, 6);
  head.translate(0, 0.96, 0);
  parts.push(head);

  const brim = new THREE.CylinderGeometry(0.36, 0.38, 0.04, 10);
  brim.scale(0.95, 1, 1.15);
  brim.translate(0, 1.09, 0);
  parts.push(brim);

  const crown = new THREE.CylinderGeometry(0.15, 0.19, 0.2, 8);
  crown.translate(0, 1.19, 0);
  parts.push(crown);

  const merged = mergeNormalizedGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export function populateWorldProps(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
): AnimatedWorldHandles {
  const collision = new CollisionWorld();

  // 1. Batched Western Ranch & Cross-Breeding Corral (Blender Gambrel Barn + Railroad Water Tower + Solid Hitboxes!)
  buildRanchCorral(scene, textures, collision);

  // 2. Batched County Fairgrounds (Dirt Oval, White Paddock, Trussed Grandstand, Canopy Ferris Wheel + Solid Hitboxes!)
  const { ferrisWheel, crowdMesh, crowdBaseTransforms } = buildCountyFairgrounds(scene, textures, collision);

  // 3. Monument Valley Ride-Through Natural Sandstone Arches (Blender `.glb` with Pillar Hitboxes & Open Center!)
  const archCoords = buildMonumentArches(scene, textures, collision);

  // 4. Frontier Wayfinding Crossroads Signposts & Destructible Railroad Freight Crates!
  buildTrailSignposts(scene, textures, collision);
  const { crateMeshes, crateRecords } = buildDestructibleCrates(scene, textures, collision);

  // 5. Sculpted Blender Juniper Trees, Cliff Outcrops, Desert Sage Shrubs, Saguaro Cacti & Mesa Boulders!
  const { rocksMesh, rockRecords } = buildFoliageAndRocks(scene, textures, collision, archCoords);

  // 6. Interactive Anthracite Coal Veins (Meadow seams + Echo Mesa Summit Golden Vein!)
  const coalVeins = buildCoalVeins(scene);

  // 7. Living Frontier Atmosphere: Weathered Telegraph Poles & Sagging Wires, Rolling Tumbleweeds & Soaring Hawks!
  buildTelegraphLine(scene, textures, collision);
  const tumbleweeds = buildTumbleweeds(scene, textures);
  const hawks = buildCirclingHawks(scene, textures);

  const dummy = new THREE.Object3D();

  return {
    ferrisWheel,
    crowdMesh,
    crowdBaseTransforms,
    collision,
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

      // Wind-tossed desert tumbleweeds rolling gently across Redrock Valley!
      for (const tw of tumbleweeds) {
        tw.x += tw.vx * dt;
        tw.z += tw.vz * dt;
        if (tw.x > 210) tw.x = -120;
        if (tw.z < -170) tw.z = 120;
        const gy = Math.max(WATER_LEVEL + 0.1, getTerrainHeight(tw.x, tw.z));
        const bounce = Math.abs(Math.sin(time * 3.8 + tw.phase)) * 0.42;
        tw.mesh.position.set(tw.x, gy + 0.65 * tw.scale + bounce, tw.z);
        tw.mesh.rotation.z -= dt * 2.4;
        tw.mesh.rotation.x += dt * 1.1;
      }

      // Red-tailed canyon hawks wheeling lazily overhead in the golden sunset thermals!
      for (const h of hawks) {
        const ang = time * h.speed + h.phase;
        const hx = h.cx + Math.cos(ang) * h.radius;
        const hz = h.cz + Math.sin(ang) * h.radius;
        const hy = h.alt + Math.sin(time * 0.9 + h.phase) * 2.8;
        h.group.position.set(hx, hy, hz);
        h.group.rotation.y = -ang;
        h.group.rotation.z = 0.24;
        const flap = Math.sin(time * 5.2 + h.phase) * 0.18;
        h.leftWing.rotation.z = flap;
        h.rightWing.rotation.z = -flap;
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
          collision.disableCollider(`rock-${i}`);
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
    trySmashCrates(x: number, z: number, radius: number): SmashedCrateHit[] {
      const hits: SmashedCrateHit[] = [];
      let dirty = false;
      for (let i = 0; i < crateRecords.length; i++) {
        const c = crateRecords[i]!;
        if (c.smashed) continue;
        if (Math.hypot(c.x - x, c.z - z) < radius + 1.25) {
          c.smashed = true;
          collision.disableCollider(`crate-${i}`);
          dirty = true;
          dummy.position.set(0, -999, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
          dummy.updateMatrix();
          for (const mesh of crateMeshes) {
            mesh.setMatrixAt(i, dummy.matrix);
          }
          hits.push({ x: c.x, y: c.y + 0.75, z: c.z, gold: 15 });
        }
      }
      if (dirty) {
        for (const mesh of crateMeshes) {
          mesh.instanceMatrix.needsUpdate = true;
        }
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
    { name: 'Redrock Meadow Seam', x: 56, z: 46, coalAmount: 38, goldBonus: 25, isSummitApex: false },
    { name: 'Painted Gorge Anthracite', x: 158, z: -76, coalAmount: 42, goldBonus: 35, isSummitApex: false },
    { name: 'Riverbend Coal Outcrop', x: -102, z: -48, coalAmount: 38, goldBonus: 25, isSummitApex: false },
    {
      name: 'Echo Mesa Apex Anthracite',
      x: LANDMARKS.cliffMesa.x,
      z: LANDMARKS.cliffMesa.z,
      coalAmount: 80,
      goldBonus: 110,
      isSummitApex: true,
    },
    {
      name: 'West Butte Golden Coal',
      x: LANDMARKS.westButte.x,
      z: LANDMARKS.westButte.z,
      coalAmount: 80,
      goldBonus: 110,
      isSummitApex: true,
    },
    {
      name: 'Northeast Canyon Ridge Seam',
      x: 265,
      z: -185,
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
    emissiveIntensity: 1.3,
    roughness: 0.2,
    metalness: 0.8,
  });
  const apexGlowMat = new THREE.MeshStandardMaterial({
    color: '#7ef3ff',
    emissive: '#22c2ff',
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.85,
  });

  const nodes: CoalVeinNode[] = [];
  for (const s of specs) {
    const y = getTerrainHeight(s.x, s.z);
    const group = new THREE.Group();
    group.position.set(s.x, y, s.z);

    const coalBatch = new MaterialBatcher();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const chunkGeo = new THREE.DodecahedronGeometry(1.1 + (i % 2) * 0.4, 0);
      coalBatch.add(chunkGeo, coalMat, {
        pos: [Math.cos(a) * 1.1, 0.75, Math.sin(a) * 1.1],
        scale: [1.0, 1.35, 0.9],
        castShadow: true,
      });
      chunkGeo.dispose();
    }
    coalBatch.flushInto(group);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(s.isSummitApex ? 1.05 : 0.72, 0),
      s.isSummitApex ? apexGlowMat : glowMat,
    );
    crystal.position.set(0, 2.0, 0);
    group.add(crystal);

    scene.add(group);
    nodes.push({ ...s, y, available: true, respawnTimer: 0, group, crystal });
  }
  return nodes;
}

function buildRanchCorral(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
): void {
  const group = new THREE.Group();
  const batch = new MaterialBatcher();
  const cx = LANDMARKS.ranchCorral.x;
  const cz = LANDMARKS.ranchCorral.z;

  const toonGrad = textures.toonGradient;
  const woodMat = new THREE.MeshToonMaterial({
    color: '#9c6e46',
    map: textures.woodPlank,
    gradientMap: toonGrad,
  });
  const barnRedMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    map: textures.barnPlanks,
    gradientMap: toonGrad,
    vertexColors: true,
  });
  const roofMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    map: textures.cedarShingles,
    gradientMap: toonGrad,
    vertexColors: true,
  });
  const stoneMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    map: textures.stoneMasonry,
    gradientMap: toonGrad,
    vertexColors: true,
  });
  const timberToonMat = new THREE.MeshToonMaterial({
    color: '#a37248',
    map: textures.woodPlank,
    gradientMap: toonGrad,
    vertexColors: true,
  });
  const trimMat = new THREE.MeshToonMaterial({
    color: '#f2e8d4',
    gradientMap: toonGrad,
    vertexColors: true,
  });
  const ironMat = new THREE.MeshToonMaterial({
    color: '#2e333c',
    gradientMap: toonGrad,
    vertexColors: true,
  });
  const windowGlowMat = new THREE.MeshToonMaterial({
    color: '#ffe094',
    emissive: '#f5b242',
    emissiveIntensity: 0.65,
    gradientMap: toonGrad,
  });

  // Corral Timber Fence (ALL ~160 posts & rails batched into 1 draw call!)
  const halfW = 24;
  const halfD = 18;
  const postGeo = new RoundedBoxGeometry(0.32, 1.96, 0.32, 2, 0.03);
  const railGeo = new THREE.BoxGeometry(3.82, 0.14, 0.1);

  const addFenceSpan = (id: string, x1: number, z1: number, x2: number, z2: number) => {
    collision.addWallSegment(id, x1, z1, x2, z2, 0.52);
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.round(dist / 3.7));
    const angle = Math.atan2(x2 - x1, z2 - z1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = x1 + (x2 - x1) * t;
      const pz = z1 + (z2 - z1) * t;
      const py = getTerrainHeight(px, pz);
      batch.add(postGeo, woodMat, { pos: [px, py + 0.94, pz], castShadow: true, receiveShadow: true });

      if (i < steps) {
        const mx = px + (x2 - x1) / (steps * 2);
        const mz = pz + (z2 - z1) / (steps * 2);
        const my = getTerrainHeight(mx, mz);
        for (const ry of [0.68, 1.38]) {
          batch.add(railGeo, woodMat, {
            pos: [mx, my + ry, mz],
            rot: [0, angle + Math.PI / 2, 0],
            castShadow: true,
          });
        }
      }
    }
  };

  addFenceSpan('ranch-fence-south', cx - halfW, cz + halfD, cx + halfW, cz + halfD);
  addFenceSpan('ranch-fence-west', cx - halfW, cz - halfD, cx - halfW, cz + halfD);
  addFenceSpan('ranch-fence-east', cx + halfW, cz - halfD, cx + halfW, cz + halfD);
  addFenceSpan('ranch-fence-north-l', cx - halfW, cz - halfD, cx - 7, cz - halfD);
  addFenceSpan('ranch-fence-north-r', cx + 7, cz - halfD, cx + halfW, cz - halfD);
  postGeo.dispose();
  railGeo.dispose();

  // Grand Western Timber Ranch Archway with diagonal knee-braces! (14m wide open ride-through entrance!)
  const archX = cx;
  const archZ = cz - halfD;
  const archY = getTerrainHeight(archX, archZ);
  const pillarGeo = new RoundedBoxGeometry(0.68, 7.8, 0.68, 2, 0.05);
  const braceGeo = new THREE.BoxGeometry(0.32, 2.4, 0.32);
  for (const sx of [-7, 7]) {
    collision.addCircle(`ranch-arch-pillar-${sx > 0 ? 'r' : 'l'}`, archX + sx, archZ, 0.65, false);
    batch.add(pillarGeo, woodMat, { pos: [archX + sx, archY + 3.9, archZ], castShadow: true });
    batch.add(braceGeo, woodMat, {
      pos: [archX + sx - Math.sign(sx) * 0.9, archY + 6.4, archZ],
      rot: [0, 0, Math.sign(sx) * 0.72],
    });
  }
  pillarGeo.dispose();
  braceGeo.dispose();

  const crossbeam = new RoundedBoxGeometry(15.8, 0.64, 0.64, 2, 0.05);
  batch.add(crossbeam, woodMat, { pos: [archX, archY + 7.5, archZ], castShadow: true });
  crossbeam.dispose();

  const signTex = createSignTexture(
    'IRON HORSE RANCH',
    'FREE COAL & WATER · BREED [B]',
    '#4a2b18',
    '#f5d47a',
  );
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(11.6, 2.75, 0.3),
    new THREE.MeshToonMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#fff4dc',
      emissiveIntensity: 0.36,
      gradientMap: toonGrad,
    }),
  );
  signMesh.position.set(archX, archY + 8.65, archZ);
  group.add(signMesh);

  const mapArchBuildingMats = (rootObj: THREE.Object3D) => {
    const slotMap: Record<string, THREE.Material> = {
      Mat_BarnRed: barnRedMat,
      Mat_Roof: roofMat,
      Mat_Stone: stoneMat,
      Mat_Timber: timberToonMat,
      Mat_Wood: timberToonMat,
      Mat_Trim: trimMat,
      Mat_Iron: ironMat,
      Mat_WindowGlow: windowGlowMat,
    };
    rootObj.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        if (Array.isArray(m.material)) {
          m.material = m.material.map((sm) => slotMap[sm.name] ?? sm);
        } else if (m.material) {
          m.material = slotMap[m.material.name] ?? m.material;
        }
      }
    });
  };

  // Authentic Western Engine Roundhouse Gambrel Barn (Grounded on level homestead plateau, 60m clear of river!)
  const barnX = cx - 30;
  const barnZ = cz + 4;
  const barnY = getTerrainHeight(barnX, barnZ);
  collision.addBox('ranch-barn', barnX, barnZ, 6.75, 8.95, 0);

  const studioBarn = getStudioModelClone('ranch_barn');
  if (studioBarn) {
    mapArchBuildingMats(studioBarn);
    studioBarn.position.set(barnX, barnY, barnZ);
    group.add(studioBarn);
  } else {
    const barnBody = new RoundedBoxGeometry(13.2, 6.8, 17.5, 2, 0.08);
    batch.add(barnBody, barnRedMat, {
      pos: [barnX, barnY + 3.4, barnZ],
      castShadow: true,
      receiveShadow: true,
    });
    barnBody.dispose();

    const gambrelRoof = createGambrelRoofGeo(13.6, 17.8, 5.4);
    batch.add(gambrelRoof, roofMat, { pos: [barnX, barnY + 6.65, barnZ], castShadow: true });
    gambrelRoof.dispose();

    const cornerTrim = new THREE.BoxGeometry(0.42, 6.9, 0.42);
    for (const sx of [-6.55, 6.55]) {
      for (const sz of [-8.7, 8.7]) {
        batch.add(cornerTrim, trimMat, { pos: [barnX + sx, barnY + 3.45, barnZ + sz] });
      }
    }
    cornerTrim.dispose();

    const doorPanel = new RoundedBoxGeometry(0.28, 5.2, 5.6, 2, 0.04);
    batch.add(doorPanel, barnRedMat, { pos: [barnX + 6.62, barnY + 2.6, barnZ] });
    doorPanel.dispose();
    const doorFrame = new THREE.BoxGeometry(0.32, 0.24, 5.8);
    for (const dy of [0.15, 5.15]) {
      batch.add(doorFrame, trimMat, { pos: [barnX + 6.66, barnY + dy, barnZ] });
    }
    doorFrame.dispose();
    const doorRail = new THREE.BoxGeometry(0.18, 0.16, 10.6);
    batch.add(doorRail, ironMat, { pos: [barnX + 6.8, barnY + 5.45, barnZ] });
    doorRail.dispose();
    const xBar = new THREE.BoxGeometry(0.34, 0.2, 6.6);
    batch.add(xBar, trimMat, { pos: [barnX + 6.68, barnY + 2.65, barnZ], rot: [0.76, 0, 0] });
    batch.add(xBar, trimMat, { pos: [barnX + 6.68, barnY + 2.65, barnZ], rot: [-0.76, 0, 0] });
    xBar.dispose();
  }

  // Classic Banded Railroad Wooden Water Tower (Blender 5.0 `.glb` + Solid Footing Hitbox!)
  const wtX = cx + 30;
  const wtZ = cz + 6;
  const wtY = getTerrainHeight(wtX, wtZ);
  collision.addCircle('ranch-water-tower', wtX, wtZ, 3.05, false);

  const studioWaterTower = getStudioModelClone('water_tower');
  if (studioWaterTower) {
    mapArchBuildingMats(studioWaterTower);
    studioWaterTower.position.set(wtX, wtY, wtZ);
    group.add(studioWaterTower);
  } else {
    const legGeo = new THREE.BoxGeometry(0.42, 7.0, 0.42);
    const legCoords: [number, number][] = [
      [-1.7, -1.7],
      [1.7, -1.7],
      [-1.7, 1.7],
      [1.7, 1.7],
    ];
    for (const [lx, lz] of legCoords) {
      batch.add(legGeo, woodMat, { pos: [wtX + lx, wtY + 3.5, wtZ + lz], castShadow: true });
    }
    legGeo.dispose();

    const braceH = new THREE.BoxGeometry(3.6, 0.24, 0.24);
    for (const by of [2.4, 5.2]) {
      batch.add(braceH, woodMat, { pos: [wtX, wtY + by, wtZ - 1.7] });
      batch.add(braceH, woodMat, { pos: [wtX, wtY + by, wtZ + 1.7] });
      batch.add(braceH, woodMat, { pos: [wtX - 1.7, wtY + by, wtZ], rot: [0, Math.PI / 2, 0] });
      batch.add(braceH, woodMat, { pos: [wtX + 1.7, wtY + by, wtZ], rot: [0, Math.PI / 2, 0] });
    }
    braceH.dispose();

    const tankGeo = new THREE.CylinderGeometry(2.75, 2.8, 4.4, 20);
    batch.add(tankGeo, woodMat, { pos: [wtX, wtY + 8.9, wtZ], castShadow: true });
    tankGeo.dispose();

    const hoopGeo = new THREE.TorusGeometry(2.8, 0.055, 6, 22);
    for (const hy of [7.1, 7.8, 8.6, 9.5, 10.5]) {
      batch.add(hoopGeo, ironMat, { pos: [wtX, wtY + hy, wtZ], rot: [Math.PI / 2, 0, 0] });
    }
    hoopGeo.dispose();

    const tankRoof = new THREE.ConeGeometry(3.3, 2.2, 20);
    batch.add(tankRoof, roofMat, { pos: [wtX, wtY + 12.15, wtZ], castShadow: true });
    tankRoof.dispose();

    const spoutGeo = new THREE.CylinderGeometry(0.24, 0.42, 3.6, 10);
    batch.add(spoutGeo, ironMat, {
      pos: [wtX - 3.6, wtY + 7.2, wtZ],
      rot: [0, 0, Math.PI * 0.36],
      castShadow: true,
    });
    spoutGeo.dispose();
  }

  batch.flushInto(group);

  // Rich Western Homestead Set Dressing (NO cheesy yellow debug ring! Real hay bales, water troughs, lanterns & juniper trees!)
  const convertPropToon = (rootObj: THREE.Object3D) => {
    rootObj.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        const wrap = (mat: THREE.Material): THREE.Material => {
          if (mat.name === 'Mat_Glow') {
            return new THREE.MeshToonMaterial({
              color: '#fff4c4',
              emissive: '#ffcf64',
              emissiveIntensity: 2.0,
              gradientMap: toonGrad,
            });
          }
          if (mat.name === 'Mat_TroughWater') {
            return new THREE.MeshToonMaterial({
              color: '#32a8b8',
              emissive: '#144e5c',
              emissiveIntensity: 0.25,
              gradientMap: toonGrad,
            });
          }
          const col =
            'color' in mat && mat.color instanceof THREE.Color
              ? mat.color.clone()
              : new THREE.Color('#c8a878');
          return new THREE.MeshToonMaterial({
            color: col,
            map: mat.name === 'Mat_Timber' || mat.name === 'Mat_Wood' ? textures.woodPlank : null,
            gradientMap: toonGrad,
            vertexColors: Boolean(m.geometry.attributes.color),
          });
        };
        m.material = Array.isArray(m.material) ? m.material.map(wrap) : wrap(m.material);
      }
    });
  };

  // Stacked golden hay bales framing the barn doors & corral corners
  const haySpots: [number, number, number, number][] = [
    [cx - 20.5, cz - 7.5, 0.3, 1.05],
    [cx - 20.2, cz + 13.8, -0.5, 1.1],
    [cx + 18.5, cz + 13.2, 1.2, 1.0],
    [cx - 40.0, cz - 4.0, 0.8, 1.15],
  ];
  for (const [hx, hz, yaw, sc] of haySpots) {
    const hay = getStudioModelClone('hay_bale');
    if (hay) {
      convertPropToon(hay);
      hay.position.set(hx, getTerrainHeight(hx, hz) - 0.04, hz);
      hay.rotation.y = yaw;
      hay.scale.setScalar(sc);
      group.add(hay);
    }
  }

  // Banded wooden ranch water troughs + glowing brass lantern posts framing the corral yard!
  const troughSpots: [number, number, number][] = [
    [cx - 12.5, cz - 11.5, 0.18],
    [cx + 15.0, cz - 11.0, -0.55],
  ];
  troughSpots.forEach(([tx, tz, yaw], idx) => {
    const tr = getStudioModelClone('water_trough');
    if (tr) {
      convertPropToon(tr);
      tr.position.set(tx, getTerrainHeight(tx, tz) - 0.04, tz);
      tr.rotation.y = yaw;
      group.add(tr);
      collision.addCircle(`ranch-trough-${idx}`, tx, tz, 1.45, false);
    }
  });

  // Flanking twisted desert juniper trees anchoring Iron Horse Ranch into Redrock Valley's skyline!
  const ranchTrees: [number, number, number, number][] = [
    [cx - 42, cz + 18, 0.6, 1.25],
    [cx - 15, cz + 23, 2.2, 1.1],
    [cx + 28, cz - 14, 1.4, 1.2],
    [cx - 38, cz - 14, -0.9, 1.05],
  ];
  ranchTrees.forEach(([tx, tz, yaw, sc], idx) => {
    const tree = getStudioModelClone('juniper_tree');
    if (tree) {
      convertPropToon(tree);
      tree.position.set(tx, getTerrainHeight(tx, tz) - 0.1, tz);
      tree.rotation.y = yaw;
      tree.scale.setScalar(sc);
      group.add(tree);
      collision.addCircle(`ranch-tree-${idx}`, tx, tz, 0.85 * sc, false);
    }
  });

  scene.add(group);
}

function buildCountyFairgrounds(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
): {
  ferrisWheel: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBaseTransforms: { x: number; y: number; z: number; phase: number; scaleY: number }[];
} {
  const group = new THREE.Group();
  const staticBatch = new MaterialBatcher();
  const cx = FAIR_OVAL.cx;
  const cz = FAIR_OVAL.cz;
  const baseY = getTerrainHeight(cx, cz);

  const whiteFenceMat = new THREE.MeshStandardMaterial({
    color: '#efeae0',
    map: textures.woodPlank,
    normalMap: textures.woodNormal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.78,
  });
  const redRoofMat = new THREE.MeshStandardMaterial({ color: '#b53429', roughness: 0.7 });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#96724d',
    map: textures.woodPlank,
    normalMap: textures.woodNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#d4dce6', metalness: 0.65, roughness: 0.32 });
  const bulbGlowMat = new THREE.MeshStandardMaterial({
    color: '#fff4c4',
    emissive: '#ffcf66',
    emissiveIntensity: 2.0,
  });

  // Inner & Outer White Racetrack Fences — ALL 432 pieces batched into 1 SINGLE DRAW CALL!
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

      collision.addWallSegment(`fair-fence-${offset > 0 ? 'out' : 'in'}-${i}`, x0, z0, x1, z1, 0.42);
      staticBatch.add(postGeo, whiteFenceMat, { pos: [x0, y0 + 0.78, z0], castShadow: true });

      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = Math.atan2(x1 - x0, z1 - z0);
      const railGeo = new THREE.BoxGeometry(0.11, 0.14, len);
      for (const ry of [0.55, 1.18]) {
        staticBatch.add(railGeo, whiteFenceMat, {
          pos: [(x0 + x1) * 0.5, y0 + ry, (z0 + z1) * 0.5],
          rot: [0, ang, 0],
        });
      }
      railGeo.dispose();
    }
  }
  postGeo.dispose();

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

  const gantryPillar = new RoundedBoxGeometry(0.68, 9.8, 0.68, 2, 0.05);
  for (const sz of [-FAIR_OVAL.halfWidth - 0.9, FAIR_OVAL.halfWidth + 0.9]) {
    collision.addCircle(`fair-gantry-${sz > 0 ? 's' : 'n'}`, startX, startZ + sz, 0.72, false);
    staticBatch.add(gantryPillar, redRoofMat, { pos: [startX, startY + 4.9, startZ + sz], castShadow: true });
  }
  gantryPillar.dispose();

  const fairBannerTex = createSignTexture(
    'COUNTY FAIR DERBY',
    'PRESS [R] TO RACE 3 LAPS!',
    '#9e261f',
    '#ffe48c',
  );
  const fairBanner = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 2.75, FAIR_OVAL.halfWidth * 2.15),
    new THREE.MeshStandardMaterial({ map: fairBannerTex, roughness: 0.68 }),
  );
  fairBanner.position.set(startX, startY + 9.5, startZ);
  group.add(fairBanner);

  // Red-Roofed Elevated Announcer Booth (with deck railing, overhanging hip roof & solid hitbox!)
  const boothX = cx + 22;
  const boothZ = cz - FAIR_OVAL.rz - 18;
  const boothY = getTerrainHeight(boothX, boothZ);
  collision.addBox('fair-booth', boothX, boothZ, 3.0, 3.0, 0);
  const boothLeg = new THREE.BoxGeometry(0.38, 5.6, 0.38);
  for (const [lx, lz] of [
    [-2.2, -2.2],
    [2.2, -2.2],
    [-2.2, 2.2],
    [2.2, 2.2],
  ]) {
    staticBatch.add(boothLeg, woodMat, { pos: [boothX + lx!, boothY + 2.8, boothZ + lz!], castShadow: true });
  }
  boothLeg.dispose();
  const boothBox = new RoundedBoxGeometry(5.5, 3.0, 5.5, 2, 0.08);
  staticBatch.add(boothBox, whiteFenceMat, { pos: [boothX, boothY + 6.9, boothZ], castShadow: true });
  boothBox.dispose();
  const boothRoof = new THREE.ConeGeometry(4.9, 2.8, 4);
  staticBatch.add(boothRoof, redRoofMat, {
    pos: [boothX, boothY + 9.8, boothZ],
    rot: [0, Math.PI / 4, 0],
    castShadow: true,
  });
  boothRoof.dispose();

  // Covered Timber Grandstands with Roof Trusses + Striped Carnival Fascia + Solid Hitbox!
  const standZ = cz - FAIR_OVAL.rz - 17;
  collision.addBox('fair-grandstand', cx - 18, standZ - 3.6, 36.8, 4.9, 0);
  const benchGeo = new RoundedBoxGeometry(72, 0.78, 1.55, 2, 0.04);
  for (let tier = 0; tier < 5; tier++) {
    staticBatch.add(benchGeo, woodMat, {
      pos: [cx - 18, baseY + 0.6 + tier * 0.9, standZ - tier * 1.5],
      castShadow: true,
      receiveShadow: true,
    });
  }
  benchGeo.dispose();

  const canopyGeo = new RoundedBoxGeometry(74.4, 0.36, 9.4, 2, 0.05);
  staticBatch.add(canopyGeo, redRoofMat, {
    pos: [cx - 18, baseY + 9.45, standZ - 3.6],
    rot: [0.14, 0, 0],
    castShadow: true,
  });
  canopyGeo.dispose();

  // White decorative scalloped carnival valance trim along grandstand eaves
  const valanceGeo = new THREE.BoxGeometry(74.4, 0.55, 0.14);
  staticBatch.add(valanceGeo, whiteFenceMat, { pos: [cx - 18, baseY + 8.6, standZ + 1.0] });
  valanceGeo.dispose();

  const colGeo = new THREE.BoxGeometry(0.38, 9.2, 0.38);
  for (const sx of [-52, -34, -18, -2, 16]) {
    staticBatch.add(colGeo, woodMat, { pos: [cx + sx, baseY + 4.6, standZ - 7.5], castShadow: true });
  }
  colGeo.dispose();

  // Sculpted Cowboy & Townsfolk Cheering Spectators (hatted silhouettes instead of Tic-Tac capsules!)
  const crowdGeo = createSpectatorGeometry();
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  const crowdCount = 200;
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
    const y = baseY + 0.98 + tier * 0.9;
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

  // Towering Spinning Victorian County Fair Ferris Wheel (with Canopied Carriages & Glowing Marquee Bulbs!)
  const fwX = cx - 54;
  const fwZ = cz - FAIR_OVAL.rz - 46;
  const fwY = getTerrainHeight(fwX, fwZ);
  const wheelRadius = 18.5;
  const hubHeight = 22.0;

  const fwLegGeo = new THREE.CylinderGeometry(0.36, 0.5, 24.5, 10);
  for (const dz of [-2.8, 2.8]) {
    for (const dir of [-1, 1]) {
      collision.addCircle(
        `fair-ferris-leg-${dz > 0 ? 's' : 'n'}-${dir > 0 ? 'e' : 'w'}`,
        fwX + dir * 5.2,
        fwZ + dz,
        1.05,
        false,
      );
      staticBatch.add(fwLegGeo, steelMat, {
        pos: [fwX + dir * 5.2, fwY + 11.2, fwZ + dz],
        rot: [0, 0, dir * 0.24],
        castShadow: true,
      });
    }
  }
  fwLegGeo.dispose();

  // Flush ALL 480+ static County Fair fence/grandstand/tower parts into ~5 draw calls!
  staticBatch.flushInto(group);

  // Spinning wheel assembly (batched into ~6 draw calls!)
  const ferrisWheel = new THREE.Group();
  ferrisWheel.position.set(fwX, fwY + hubHeight, fwZ);
  const wheelBatch = new MaterialBatcher();

  const rimMat = new THREE.MeshStandardMaterial({ color: '#c4342b', metalness: 0.42, roughness: 0.34 });
  const rimGeo = new THREE.TorusGeometry(wheelRadius, 0.36, 8, 42);
  const innerRimGeo = new THREE.TorusGeometry(wheelRadius * 0.62, 0.22, 6, 30);
  for (const rz of [-1.6, 1.6]) {
    wheelBatch.add(rimGeo, rimMat, { pos: [0, 0, rz] });
    wheelBatch.add(innerRimGeo, steelMat, { pos: [0, 0, rz] });
  }
  rimGeo.dispose();
  innerRimGeo.dispose();

  const gondolaMats = ['#e0b13a', '#3579c4', '#cc4335', '#3e9e5c'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }),
  );
  const spokeCount = 16;
  const spokeGeo = new THREE.CylinderGeometry(0.11, 0.11, wheelRadius * 2, 6);
  const seatGeo = new RoundedBoxGeometry(2.3, 1.05, 2.4, 2, 0.08);
  const canopyTopGeo = new THREE.ConeGeometry(1.9, 0.85, 4);
  const canopyPostGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.1, 6);
  const bulbGeo = new THREE.SphereGeometry(0.24, 6, 6);

  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    wheelBatch.add(spokeGeo, steelMat, { rot: [0, 0, a] });

    const gx = Math.cos(a) * wheelRadius;
    const gy = Math.sin(a) * wheelRadius;
    const gMat = gondolaMats[i % gondolaMats.length]!;
    wheelBatch.add(seatGeo, gMat, { pos: [gx, gy - 0.35, 0] });
    wheelBatch.add(canopyTopGeo, whiteFenceMat, { pos: [gx, gy + 1.1, 0], rot: [0, Math.PI / 4, 0] });
    for (const [px, pz] of [
      [-0.95, -0.95],
      [0.95, -0.95],
      [-0.95, 0.95],
      [0.95, 0.95],
    ]) {
      wheelBatch.add(canopyPostGeo, steelMat, { pos: [gx + px!, gy + 0.3, pz!] });
    }
    // Warm marquee light bulb on outer rim
    wheelBatch.add(bulbGeo, bulbGlowMat, { pos: [gx * 1.02, gy * 1.02, 1.75] });
  }
  spokeGeo.dispose();
  seatGeo.dispose();
  canopyTopGeo.dispose();
  canopyPostGeo.dispose();
  bulbGeo.dispose();

  const hubGeo = new THREE.CylinderGeometry(1.3, 1.3, 4.8, 16);
  wheelBatch.add(hubGeo, rimMat, { rot: [Math.PI / 2, 0, 0] });
  hubGeo.dispose();

  wheelBatch.flushInto(ferrisWheel);

  group.add(ferrisWheel);
  scene.add(group);

  return { ferrisWheel, crowdMesh, crowdBaseTransforms };
}

/**
 * Builds an organic multi-cluster Western sagebrush shrub (7 layered irregular foliage lobes + vertex AO)
 * — crisp botanical silhouette at low triangle cost!
 */
function createBotanicalSagebrushGeometry(): THREE.BufferGeometry {
  const lobes: { x: number; y: number; z: number; rx: number; ry: number; rz: number }[] = [
    { x: 0.0, y: 0.42, z: 0.0, rx: 0.66, ry: 0.46, rz: 0.62 },
    { x: 0.56, y: 0.34, z: 0.24, rx: 0.52, ry: 0.36, rz: 0.48 },
    { x: -0.54, y: 0.36, z: 0.28, rx: 0.54, ry: 0.36, rz: 0.5 },
    { x: 0.24, y: 0.32, z: -0.52, rx: 0.5, ry: 0.34, rz: 0.48 },
    { x: -0.36, y: 0.3, z: -0.44, rx: 0.48, ry: 0.32, rz: 0.46 },
    { x: 0.28, y: 0.72, z: -0.04, rx: 0.44, ry: 0.36, rz: 0.42 },
    { x: -0.24, y: 0.74, z: 0.14, rx: 0.46, ry: 0.38, rz: 0.44 },
  ];

  const posOut: number[] = [];
  const normOut: number[] = [];
  const colOut: number[] = [];
  const cBase = new THREE.Color('#4d5836');
  const cMid = new THREE.Color('#738550');
  const cTip = new THREE.Color('#98a86a');
  const tmpC = new THREE.Color();

  for (const l of lobes) {
    const sph = new THREE.IcosahedronGeometry(1, 0);
    const p = sph.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const ruffle = 0.86 + 0.26 * Math.sin(vx * 5.2 + vz * 4.1) * Math.cos(vy * 4.7);
      const wx = l.x + vx * l.rx * ruffle;
      const wy = Math.max(0.02, l.y + vy * l.ry * ruffle);
      const wz = l.z + vz * l.rz * ruffle;
      p.setXYZ(i, wx, wy, wz);
    }
    sph.computeVertexNormals();
    const n = sph.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const wy = p.getY(i);
      posOut.push(p.getX(i), wy, p.getZ(i));
      const nx = n.getX(i) * 0.65;
      const ny = n.getY(i) * 0.65 + 0.55;
      const nz = n.getZ(i) * 0.65;
      const nl = Math.hypot(nx, ny, nz) || 1;
      normOut.push(nx / nl, ny / nl, nz / nl);

      const hT = Math.max(0, Math.min(1, wy / 1.12));
      tmpC
        .copy(cBase)
        .lerp(cMid, Math.min(1, hT * 1.4))
        .lerp(cTip, Math.max(0, (hT - 0.45) * 1.4));
      colOut.push(tmpC.r, tmpC.g, tmpC.b);
    }
    sph.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posOut, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normOut, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colOut, 3));
  return geo;
}

/** Eroded sedimentary sandstone boulder with horizontal shelves & warm Monument Valley strata */
function createStratifiedBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.75, 1);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(p.count * 3);
  const cLight = new THREE.Color('#d88a5a');
  const cMid = new THREE.Color('#b85f3c');
  const cDark = new THREE.Color('#7f3a23');
  const tmpC = new THREE.Color();

  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);

    const shelf = 1.0 + 0.14 * Math.sin(y * 4.2 + x * 0.6) + 0.1 * Math.cos(x * 2.1 - z * 2.4);
    const flatTop = y > 0.7 ? 0.7 + (y - 0.7) * 0.45 : y;
    const flatBottom = flatTop < -0.6 ? -0.6 + (flatTop + 0.6) * 0.35 : flatTop;
    x *= shelf * 1.08;
    z *= shelf * 0.96;
    y = flatBottom * 0.88;
    p.setXYZ(i, x, y, z);

    const band = Math.sin(y * 5.2 + x * 0.5) * 0.5 + 0.5;
    const stripe = (Math.sin(y * 11.0 + z * 0.6) * 0.5 + 0.5) ** 2.5;
    tmpC
      .copy(cMid)
      .lerp(cLight, band * 0.78)
      .lerp(cDark, stripe * 0.48);
    cols[i * 3] = tmpC.r;
    cols[i * 3 + 1] = tmpC.g;
    cols[i * 3 + 2] = tmpC.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Places 3 monumental Blender 5.0 ride-through Natural Sandstone Arches across Redrock Valley.
 * Registers solid left/right base pillar hitboxes while leaving the ~18m center arch completely ride-through!
 */
function buildMonumentArches(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
): { x: number; z: number }[] {
  const specs = [
    { id: 'arch-river', x: -72, z: 16, yaw: Math.PI * 0.5, scale: 0.96 },
    { id: 'arch-mesa', x: 34, z: -124, yaw: 0.04, scale: 1.02 },
    { id: 'arch-gorge', x: 134, z: -56, yaw: 0.16, scale: 0.95 },
  ];

  // Graphic-novel stepped sandstone arch shader combining 3D strata, illustrated rock cracks & BVH crevice AO!
  const archMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    map: textures.terrainRock,
    gradientMap: textures.toonGradient,
    vertexColors: true,
  });
  archMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vArchPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArchPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vArchPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float warp = sin(vArchPos.x * 0.30 + vArchPos.z * 0.25) * 0.85;
         float yBand = vArchPos.y + warp * 0.42;
         float strata = smoothstep(0.25, 0.75, sin(yBand * 1.05) * 0.5 + 0.5);
         vec3 apricot = vec3(0.95, 0.62, 0.38);
         vec3 sienna  = vec3(0.75, 0.34, 0.20);
         vec3 rockCol = mix(sienna, apricot, strata * 0.78);
         diffuseColor.rgb = rockCol * diffuseColor.rgb * 1.18;`,
      );
  };

  for (const a of specs) {
    const clone = getStudioModelClone('sandstone_arch');
    if (clone) {
      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.material = archMat;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      const y = getTerrainHeight(a.x, a.z);
      clone.position.set(a.x, y - 0.7, a.z);
      clone.rotation.y = a.yaw;
      clone.scale.setScalar(a.scale);
      scene.add(clone);
    }

    // Solid base pillar circle colliders at local x = ±13.5 * scale, keeping the 18m center wide open!
    for (const side of [-1, 1]) {
      const lx = side * 13.5 * a.scale;
      const px = a.x + lx * Math.cos(a.yaw);
      const pz = a.z - lx * Math.sin(a.yaw);
      collision.addCircle(`${a.id}-pillar-${side > 0 ? 'r' : 'l'}`, px, pz, 4.4 * a.scale, false);
    }
  }

  return specs.map((s) => ({ x: s.x, z: s.z }));
}

function buildTrailSignposts(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
): void {
  const spots: [number, number, number][] = [
    [-8, 102, 0.4], // Ranch Homestead exit
    [15, 24, -0.35], // Meadow Crossroads
    [76, 16, 0.65], // Painted Gorge fork
    [-116, 22, -0.5], // River Ford approach
  ];
  spots.forEach(([x, z, yaw], idx) => {
    const post = getStudioModelClone('signpost');
    if (!post) return;
    post.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        const wrap = (mat: THREE.Material) => {
          const col =
            'color' in mat && mat.color instanceof THREE.Color
              ? mat.color.clone()
              : new THREE.Color('#9a6e42');
          return new THREE.MeshToonMaterial({
            color: col,
            map: mat.name.includes('Sign') ? textures.woodPlank : null,
            gradientMap: textures.toonGradient,
            vertexColors: Boolean(m.geometry.attributes.color),
          });
        };
        m.material = Array.isArray(m.material) ? m.material.map(wrap) : wrap(m.material);
      }
    });
    post.position.set(x, getTerrainHeight(x, z) - 0.08, z);
    post.rotation.y = yaw;
    scene.add(post);
    collision.addCircle(`signpost-${idx}`, x, z, 0.55, false);
  });
}

function buildDestructibleCrates(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
): { crateMeshes: THREE.InstancedMesh[]; crateRecords: CrateRecord[] } {
  const crateRecords: CrateRecord[] = [];
  const clusters: [number, number, number][] = [
    [14, 52, 3], // Just ahead of spawn along the homestead road!
    [-14, 44, 2],
    [-52, 22, 3], // Leading into River Gateway Arch
    [74, 4, 3], // Painted Gorge entry
    [126, -20, 3], // Landing zone past Painted Gorge Jump Ramp!
    [148, -68, 3], // Inside Streamliner Gorge loop
    [46, -98, 3], // Echo Mesa approach road
    [92, 138, 3], // Fairgrounds approach
    [-8, 122, 2], // Ranch yard edge
    [32, 10, 3], // Meadow Crossroads supply pile
    [-112, 38, 2], // Past River Bend Jump Ramp!
    [118, -96, 2],
  ];

  let s = 7731;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };

  for (const [cx, cz, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const ox = i === 0 ? 0 : (rand() - 0.5) * 3.4;
      const oz = i === 0 ? 0 : (rand() - 0.5) * 3.4;
      const x = cx + ox;
      const z = cz + oz;
      const y = getTerrainHeight(x, z);
      crateRecords.push({ x, y: y - 0.04, z, rot: rand() * Math.PI * 2, smashed: false });
    }
  }

  const parts = getStudioModelParts('wood_crate');
  const crateMeshes: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D();

  if (parts.length > 0 && crateRecords.length > 0) {
    for (const part of parts) {
      const baseCol =
        'color' in part.material && part.material.color instanceof THREE.Color
          ? part.material.color.clone()
          : new THREE.Color('#b88450');
      const toonMat = new THREE.MeshToonMaterial({
        color: baseCol,
        map: part.material.name.includes('Crate') ? textures.woodPlank : null,
        gradientMap: textures.toonGradient,
        vertexColors: Boolean(part.geometry.attributes.color),
      });
      const im = new THREE.InstancedMesh(part.geometry, toonMat, crateRecords.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true;
      im.receiveShadow = true;
      crateRecords.forEach((c, idx) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, c.rot, 0);
        dummy.scale.setScalar(1.05);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
      crateMeshes.push(im);
    }
  }

  crateRecords.forEach((c, idx) => {
    collision.addCircle(`crate-${idx}`, c.x, c.z, 0.95, true);
  });

  return { crateMeshes, crateRecords };
}

function buildFoliageAndRocks(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
  archCoords: { x: number; z: number }[],
): {
  rocksMesh: THREE.InstancedMesh;
  rockRecords: RockRecord[];
} {
  let seed = 4014;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const sageSpots: { x: number; y: number; z: number; s: number; rot: number }[] = [];
  const cactusSpots: { x: number; y: number; z: number; s: number; rot: number }[] = [];
  const treeSpots: { x: number; y: number; z: number; s: number; rot: number }[] = [];
  const outcropSpots: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }[] =
    [];
  const rockRecords: RockRecord[] = [];

  const canPlaceProp = (x: number, z: number): boolean => {
    const oval = getFairOvalTrackDistance(x, z);
    if (Math.hypot(x - FAIR_OVAL.cx, z - FAIR_OVAL.cz) < 88 || oval.onTrack) return false;
    if (Math.hypot(x - (LANDMARKS.ranchCorral.x - 10), z - (LANDMARKS.ranchCorral.z + 2)) < 48) return false;
    if (Math.abs(x - getRiverCenterX(z)) < getRiverHalfWidth(z) + 5) return false;
    if (getTrailFactor(x, z) > 0.14) return false;
    for (const r of JUMP_RAMPS) {
      if (Math.hypot(x - r.x, z - r.z) < 22) return false;
    }
    for (const a of archCoords) {
      if (Math.hypot(x - a.x, z - a.z) < 24) return false;
    }
    return true;
  };

  for (let i = 0; i < 2100; i++) {
    const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 28);
    const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 28);
    if (!canPlaceProp(x, z)) continue;
    const y = getTerrainHeight(x, z);
    const slope = getTerrainSlopeDeg(x, z);
    if (y < WATER_LEVEL + 0.55) continue;

    const nearSpawn = Math.hypot(x - LANDMARKS.spawn.x, z - LANDMARKS.spawn.z) < 26;
    if (y > 8.6 || rand() < 0.14) {
      if (slope < 36 && outcropSpots.length < 34 && !nearSpawn && rand() < 0.25) {
        outcropSpots.push({
          x,
          y: y - 0.65,
          z,
          sx: 1.0 + rand() * 1.15,
          sy: 0.9 + rand() * 1.35,
          sz: 1.0 + rand() * 1.15,
          rot: rand() * Math.PI * 2,
        });
      } else if (slope < 38 && rockRecords.length < 155 && !nearSpawn) {
        rockRecords.push({
          x,
          y: y - 0.25,
          z,
          sx: 0.95 + rand() * 1.9,
          sy: 0.8 + rand() * 1.5,
          sz: 0.95 + rand() * 1.9,
          rot: rand() * Math.PI * 2,
          smashed: false,
        });
      }
    } else if (slope < 16 && treeSpots.length < 76 && !nearSpawn && rand() < 0.16) {
      treeSpots.push({ x, y: y - 0.1, z, s: 0.95 + rand() * 0.72, rot: rand() * Math.PI * 2 });
    } else if (slope < 18 && cactusSpots.length < 95 && rand() < 0.26 && !nearSpawn) {
      cactusSpots.push({ x, y: y - 0.12, z, s: 0.8 + rand() * 0.65, rot: rand() * Math.PI * 2 });
    } else if (slope < 22 && sageSpots.length < 240) {
      sageSpots.push({ x, y: y - 0.06, z, s: 0.78 + rand() * 0.95, rot: rand() * Math.PI * 2 });
    }
  }

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const toonGrad = textures.toonGradient;

  // 0a. Sculpted Twisted Desert Juniper / Cottonwood Trees (gives Redrock Valley dramatic mid-height silhouettes!)
  const treeParts = getStudioModelParts('juniper_tree');
  if (treeParts.length > 0 && treeSpots.length > 0) {
    for (const part of treeParts) {
      const baseCol =
        'color' in part.material && part.material.color instanceof THREE.Color
          ? part.material.color.clone()
          : new THREE.Color('#5a7c3a');
      const mat = new THREE.MeshToonMaterial({
        color: baseCol,
        map: part.material.name === 'Mat_Bark' ? textures.woodPlank : null,
        gradientMap: toonGrad,
        vertexColors: Boolean(part.geometry.attributes.color),
      });
      const im = new THREE.InstancedMesh(part.geometry, mat, treeSpots.length);
      im.castShadow = true;
      im.receiveShadow = true;
      treeSpots.forEach((t, idx) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.scale.set(t.s, t.s * (0.92 + (idx % 3) * 0.08), t.s);
        dummy.rotation.set(0, t.rot, 0);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    }
    treeSpots.forEach((t, idx) => {
      collision.addCircle(`juniper-${idx}`, t.x, t.z, 0.72 * t.s, false);
    });
  }

  // 0b. Monument Valley Red-Rock Sandstone Spire Outcrops (breaks up flat slopes & horizon silhouettes!)
  const outcropGeo = getStudioModelGeometry('cliff_outcrop');
  if (outcropGeo && outcropSpots.length > 0) {
    const outcropMat = new THREE.MeshToonMaterial({
      color: '#cf683e',
      map: textures.terrainRock,
      gradientMap: toonGrad,
      vertexColors: Boolean(outcropGeo.attributes.color),
    });
    const outcropMesh = new THREE.InstancedMesh(outcropGeo, outcropMat, outcropSpots.length);
    outcropMesh.castShadow = true;
    outcropMesh.receiveShadow = true;
    outcropSpots.forEach((o, idx) => {
      dummy.position.set(o.x, o.y, o.z);
      dummy.scale.set(o.sx, o.sy, o.sz);
      dummy.rotation.set(0, o.rot, 0);
      dummy.updateMatrix();
      outcropMesh.setMatrixAt(idx, dummy.matrix);
      collision.addCircle(`outcrop-${idx}`, o.x, o.z, Math.max(o.sx, o.sz) * 2.5, false);
    });
    outcropMesh.instanceMatrix.needsUpdate = true;
    scene.add(outcropMesh);
  }

  // 1. Painterly Blender `desert_bush.glb` shrubs (twigs + lush sage cushions + golden chamisa blooms!)
  const bushParts = getStudioModelParts('desert_bush');
  if (bushParts.length > 0 && sageSpots.length > 0) {
    for (const part of bushParts) {
      const baseCol =
        'color' in part.material && part.material.color instanceof THREE.Color
          ? part.material.color.clone()
          : new THREE.Color('#7c9145');
      const bushMat = new THREE.MeshToonMaterial({
        color: baseCol,
        gradientMap: toonGrad,
        vertexColors: Boolean(part.geometry.attributes.color),
      });
      const bushMesh = new THREE.InstancedMesh(part.geometry, bushMat, sageSpots.length);
      bushMesh.castShadow = false;
      bushMesh.receiveShadow = true;
      sageSpots.forEach((s, idx) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.scale.set(s.s, s.s * 0.92, s.s);
        dummy.rotation.set(0, s.rot, 0);
        dummy.updateMatrix();
        bushMesh.setMatrixAt(idx, dummy.matrix);
      });
      bushMesh.instanceMatrix.needsUpdate = true;
      scene.add(bushMesh);
    }
  } else {
    const sageGeo = createBotanicalSagebrushGeometry();
    const sageMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGrad });
    const sageMesh = new THREE.InstancedMesh(sageGeo, sageMat, sageSpots.length);
    sageMesh.receiveShadow = true;
    sageSpots.forEach((s, idx) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.scale.set(s.s, s.s * 0.92, s.s);
      dummy.rotation.set(0, s.rot, 0);
      dummy.updateMatrix();
      sageMesh.setMatrixAt(idx, dummy.matrix);
    });
    sageMesh.instanceMatrix.needsUpdate = true;
    scene.add(sageMesh);
  }

  // 2. Instanced Blender Pleated Sonoran Saguaro Cacti with graphic-novel cel shading + solid trunk hitboxes!
  const cactusGeo = getStudioModelGeometry('saguaro_cactus');
  if (cactusGeo && cactusSpots.length > 0) {
    const cactusMat = new THREE.MeshToonMaterial({
      color: '#5f8b44',
      gradientMap: toonGrad,
      vertexColors: Boolean(cactusGeo.attributes.color),
    });
    const cactusMesh = new THREE.InstancedMesh(cactusGeo, cactusMat, cactusSpots.length);
    cactusMesh.castShadow = true;
    cactusMesh.receiveShadow = true;
    cactusSpots.forEach((sp, idx) => {
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.scale.set(sp.s, sp.s * (0.9 + (idx % 3) * 0.12), sp.s);
      dummy.rotation.set(0, sp.rot, 0);
      dummy.updateMatrix();
      cactusMesh.setMatrixAt(idx, dummy.matrix);
      c.set('#ffffff').offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.1);
      cactusMesh.setColorAt(idx, c);
      collision.addCircle(`cactus-${idx}`, sp.x, sp.z, 0.55 * sp.s, false);
    });
    cactusMesh.instanceMatrix.needsUpdate = true;
    if (cactusMesh.instanceColor) cactusMesh.instanceColor.needsUpdate = true;
    scene.add(cactusMesh);
  }

  // 3. Instanced Blender Sculpted Mesa Boulders with graphic-novel sandstone cracks + solid smashable hitboxes!
  const studioBoulderGeo = getStudioModelGeometry('mesa_boulder');
  const rockGeo = studioBoulderGeo ?? createStratifiedBoulderGeometry();
  const rockMat = new THREE.MeshToonMaterial({
    color: studioBoulderGeo ? '#d16b42' : '#ffffff',
    map: textures.terrainRock,
    gradientMap: toonGrad,
    vertexColors: Boolean(rockGeo.attributes.color),
  });
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockRecords.length);
  rocksMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rocksMesh.castShadow = true;
  rocksMesh.receiveShadow = true;
  rockRecords.forEach((r, idx) => {
    dummy.position.set(r.x, r.y, r.z);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.rotation.set(0, r.rot, 0);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(idx, dummy.matrix);
    c.set('#fff5ee').offsetHSL((rand() - 0.5) * 0.02, 0, (rand() - 0.5) * 0.1);
    rocksMesh.setColorAt(idx, c);
    collision.addCircle(`rock-${idx}`, r.x, r.z, Math.max(r.sx, r.sz) * 1.48, true);
  });
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  scene.add(rocksMesh);

  return { rocksMesh, rockRecords };
}

/**
 * Weathered wooden Frontier Telegraph Pole line with sagging catenary wires marching alongside
 * the Homestead & Gorge road — creates strong foreground-to-horizon perspective & speed feel!
 */
function buildTelegraphLine(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  collision: CollisionWorld,
): void {
  const poleCoords: [number, number][] = [
    [-2, 108],
    [13, 74],
    [17, 36],
    [38, 22],
    [72, 18],
    [104, 6],
    [126, -24],
    [-22, 26],
    [-54, 27],
    [-92, 28],
  ];

  const toonGrad = textures.toonGradient;
  const wirePoints: THREE.Vector3[] = [];
  const poleTops: THREE.Vector3[] = [];

  poleCoords.forEach(([x, z], idx) => {
    const y = getTerrainHeight(x, z);
    const pole = getStudioModelClone('telegraph_pole');
    if (pole) {
      pole.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const wrap = (mat: THREE.Material) => {
            if (mat.name === 'Mat_Insulator') {
              return new THREE.MeshToonMaterial({
                color: '#48c2cc',
                emissive: '#1e6e78',
                emissiveIntensity: 0.3,
                gradientMap: toonGrad,
              });
            }
            const col =
              'color' in mat && mat.color instanceof THREE.Color
                ? mat.color.clone()
                : new THREE.Color('#7a5333');
            return new THREE.MeshToonMaterial({
              color: col,
              map: mat.name === 'Mat_Timber' ? textures.woodPlank : null,
              gradientMap: toonGrad,
              vertexColors: Boolean(m.geometry.attributes.color),
            });
          };
          m.material = Array.isArray(m.material) ? m.material.map(wrap) : wrap(m.material);
        }
      });
      pole.position.set(x, y - 0.1, z);
      // Orient crossarm perpendicular to road flow
      const next = poleCoords[Math.min(poleCoords.length - 1, idx + 1)]!;
      pole.rotation.y = Math.atan2(next[0] - x, next[1] - z) + Math.PI * 0.5;
      scene.add(pole);
    }
    collision.addCircle(`telegraph-${idx}`, x, z, 0.35, false);
    poleTops.push(new THREE.Vector3(x, y + 7.2, z));
  });

  // Sagging dark-ink catenary telegraph wires slung between sequential poles (split at crossroads!)
  const spans: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
    [2, 7],
    [7, 8],
    [8, 9],
  ];
  const wireMat = new THREE.LineBasicMaterial({ color: '#261812', transparent: true, opacity: 0.72 });
  for (const [aIdx, bIdx] of spans) {
    const a = poleTops[aIdx]!;
    const b = poleTops[bIdx]!;
    for (const offset of [-0.85, 0.85]) {
      wirePoints.length = 0;
      const segs = 8;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const sag = Math.sin(t * Math.PI) * 1.15;
        wirePoints.push(
          new THREE.Vector3(
            a.x + (b.x - a.x) * t + offset * 0.4,
            a.y + (b.y - a.y) * t - sag,
            a.z + (b.z - a.z) * t + offset * 0.4,
          ),
        );
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(wirePoints);
      const line = new THREE.Line(lineGeo, wireMat);
      line.layers.set(1);
      scene.add(line);
    }
  }
}

interface TumbleweedEntity {
  mesh: THREE.Object3D;
  x: number;
  z: number;
  vx: number;
  vz: number;
  scale: number;
  phase: number;
}

function buildTumbleweeds(scene: THREE.Scene, textures: ProceduralTexturePack): TumbleweedEntity[] {
  const list: TumbleweedEntity[] = [];
  const geo = getStudioModelGeometry('tumbleweed');
  if (!geo) return list;

  const mat = new THREE.MeshToonMaterial({
    color: '#9e7544',
    gradientMap: textures.toonGradient,
    vertexColors: Boolean(geo.attributes.color),
  });

  const seeds: [number, number, number][] = [
    [-42, 48, 0.95],
    [34, 62, 1.15],
    [-18, -12, 0.85],
    [68, -28, 1.05],
    [118, -55, 0.9],
    [-75, -42, 1.1],
    [12, -88, 1.0],
    [88, 66, 0.92],
    [-55, 82, 0.88],
    [144, 18, 1.08],
  ];

  seeds.forEach(([x, z, scale], idx) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.scale.setScalar(scale);
    mesh.position.set(x, getTerrainHeight(x, z) + 0.65 * scale, z);
    scene.add(mesh);
    list.push({
      mesh,
      x,
      z,
      vx: 3.4 + (idx % 3) * 0.9,
      vz: -1.1 - (idx % 2) * 0.7,
      scale,
      phase: idx * 1.37,
    });
  });

  return list;
}

interface HawkEntity {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  cx: number;
  cz: number;
  radius: number;
  alt: number;
  speed: number;
  phase: number;
}

/** Stylized Graphic-Novel Red-Tailed Canyon Hawks soaring high above Echo Mesa, River Ford & Painted Gorge! */
function buildCirclingHawks(scene: THREE.Scene, textures: ProceduralTexturePack): HawkEntity[] {
  const hawks: HawkEntity[] = [];
  const bodyMat = new THREE.MeshToonMaterial({ color: '#4d2d1d', gradientMap: textures.toonGradient });
  const tailMat = new THREE.MeshToonMaterial({ color: '#b84228', gradientMap: textures.toonGradient });

  const bodyGeo = new THREE.ConeGeometry(0.24, 1.45, 6);
  bodyGeo.rotateX(Math.PI / 2);
  const tailGeo = new THREE.BoxGeometry(0.62, 0.06, 0.55);
  const wingGeo = new THREE.BoxGeometry(1.75, 0.07, 0.68);
  wingGeo.translate(0.86, 0, 0);

  const specs: [number, number, number, number, number][] = [
    [12, -45, 58, 44, 0.22],
    [-65, 22, 48, 38, -0.25],
    [115, -35, 64, 48, 0.19],
    [-25, 118, 42, 34, 0.24],
    [34, -155, 72, 62, -0.18],
    [155, 112, 52, 42, 0.21],
  ];

  specs.forEach(([cx, cz, radius, alt, speed], idx) => {
    const group = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    const tail = new THREE.Mesh(tailGeo, tailMat);
    tail.position.set(0, 0, -0.78);
    const leftWing = new THREE.Mesh(wingGeo, bodyMat);
    leftWing.scale.x = -1;
    const rightWing = new THREE.Mesh(wingGeo, bodyMat);
    group.add(body, tail, leftWing, rightWing);
    group.scale.setScalar(1.35);
    scene.add(group);

    hawks.push({ group, leftWing, rightWing, cx, cz, radius, alt, speed, phase: idx * 1.15 });
  });

  return hawks;
}
