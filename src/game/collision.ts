/**
 * Solid 2D/2.5D Collision & Physics Hitbox System for Iron Horses:
 * - Static Oriented Bounding Boxes (OBBs) for buildings, barn, grandstands, announcer booth, and corral fence walls
 * - Static Circles for water tower, Ferris wheel towers, cactus trunks, sandstone arch pillars, and removable boulders
 * - Dynamic Multi-Sphere / Capsule collisions for Locomotive ↔ Locomotive and Cowboy ↔ Locomotive
 * - Smooth sliding resolution so trains & cowboys glide along walls/boulders instead of sticking or ghosting!
 */

export interface BoxCollider {
  kind: 'box';
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  yaw: number; // rotation around Y (radians)
  active: boolean;
}

export interface CircleCollider {
  kind: 'circle';
  id: string;
  x: number;
  z: number;
  radius: number;
  active: boolean;
  smashable?: boolean;
}

export type StaticCollider = BoxCollider | CircleCollider;

export interface CollisionResolution {
  x: number;
  z: number;
  hit: boolean;
  hitNormalX: number;
  hitNormalZ: number;
  penetration: number;
  hitId: string | null;
}

export interface DynamicBody {
  x: number;
  z: number;
  yaw: number;
  radius: number;
  halfLength: number; // 0 for circular cowboy, >0 for elongated locomotive capsule
  mass: number;
}

export class CollisionWorld {
  private colliders: StaticCollider[] = [];
  private byId = new Map<string, StaticCollider>();

  addBox(id: string, x: number, z: number, halfW: number, halfD: number, yaw = 0): void {
    const col: BoxCollider = { kind: 'box', id, x, z, halfW, halfD, yaw, active: true };
    this.colliders.push(col);
    this.byId.set(id, col);
  }

  addCircle(id: string, x: number, z: number, radius: number, smashable = false): void {
    const col: CircleCollider = { kind: 'circle', id, x, z, radius, active: true, smashable };
    this.colliders.push(col);
    this.byId.set(id, col);
  }

  /** Add a fence/wall segment between two points with given half-thickness */
  addWallSegment(id: string, x1: number, z1: number, x2: number, z2: number, halfThickness = 0.45): void {
    const mx = (x1 + x2) * 0.5;
    const mz = (z1 + z2) * 0.5;
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.1) return;
    const yaw = Math.atan2(x2 - x1, z2 - z1);
    this.addBox(id, mx, mz, halfThickness, len * 0.5, yaw);
  }

  disableCollider(id: string): void {
    const col = this.byId.get(id);
    if (col) col.active = false;
  }

  getColliderCount(): number {
    let n = 0;
    for (const c of this.colliders) {
      if (c.active) n++;
    }
    return n;
  }

  /**
   * Resolves a moving circle (cowboy or locomotive front/rear capsule sphere) against all active static colliders.
   * Performs 2 relaxation iterations so corner intersections resolve cleanly without jitter or tunneling.
   */
  resolveCircleAgainstStatic(
    x: number,
    z: number,
    radius: number,
    ignoreSmashable = false,
  ): CollisionResolution {
    let px = x;
    let pz = z;
    let hit = false;
    let totalNx = 0;
    let totalNz = 0;
    let maxPen = 0;
    let hitId: string | null = null;

    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < this.colliders.length; i++) {
        const col = this.colliders[i]!;
        if (!col.active) continue;
        if (ignoreSmashable && col.kind === 'circle' && col.smashable) continue;

        if (col.kind === 'circle') {
          const dx = px - col.x;
          const dz = pz - col.z;
          const minDist = radius + col.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const nx = dist > 0.0001 ? dx / dist : 1;
            const nz = dist > 0.0001 ? dz / dist : 0;
            const pen = minDist - dist;
            px += nx * pen;
            pz += nz * pen;
            hit = true;
            totalNx += nx;
            totalNz += nz;
            if (pen > maxPen) {
              maxPen = pen;
              hitId = col.id;
            }
          }
        } else {
          // Oriented Bounding Box (OBB) vs Circle exact closest-point resolution
          // Convention matches Three.js Object3D.rotation.y = yaw:
          //   local +Z -> world (+sin(yaw), +cos(yaw))
          //   local +X -> world (+cos(yaw), -sin(yaw))
          const relX = px - col.x;
          const relZ = pz - col.z;
          const cosY = Math.cos(col.yaw);
          const sinY = Math.sin(col.yaw);
          // World -> Box local space (transpose of rotation matrix)
          const lx = relX * cosY - relZ * sinY;
          const lz = relX * sinY + relZ * cosY;

          // Quick broad-phase reject
          const maxR = Math.max(col.halfW, col.halfD) + radius + 1.5;
          if (Math.abs(lx) > maxR && Math.abs(lz) > maxR) continue;

          const clampedX = Math.max(-col.halfW, Math.min(col.halfW, lx));
          const clampedZ = Math.max(-col.halfD, Math.min(col.halfD, lz));
          const dlx = lx - clampedX;
          const dlz = lz - clampedZ;
          const distSq = dlx * dlx + dlz * dlz;

          if (distSq < radius * radius) {
            let localNx = 0;
            let localNz = 0;
            let pen = 0;

            if (distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              localNx = dlx / dist;
              localNz = dlz / dist;
              pen = radius - dist;
            } else {
              // Circle center is inside the box — push out along shallowest axis!
              const overlapX = col.halfW - Math.abs(lx);
              const overlapZ = col.halfD - Math.abs(lz);
              if (overlapX < overlapZ) {
                localNx = lx >= 0 ? 1 : -1;
                pen = overlapX + radius;
              } else {
                localNz = lz >= 0 ? 1 : -1;
                pen = overlapZ + radius;
              }
            }

            // Transform push normal from box local space back to world XZ
            const wx = localNx * cosY + localNz * sinY;
            const wz = -localNx * sinY + localNz * cosY;

            px += wx * pen;
            pz += wz * pen;
            hit = true;
            totalNx += wx;
            totalNz += wz;
            if (pen > maxPen) {
              maxPen = pen;
              hitId = col.id;
            }
          }
        }
      }
    }

    const nLen = Math.hypot(totalNx, totalNz);
    return {
      x: px,
      z: pz,
      hit,
      hitNormalX: nLen > 0.0001 ? totalNx / nLen : 0,
      hitNormalZ: nLen > 0.0001 ? totalNz / nLen : 0,
      penetration: maxPen,
      hitId,
    };
  }

  /**
   * Resolves an elongated locomotive (modeled as front + rear spheres along its yaw axis)
   * against all static world colliders.
   */
  resolveLocomotiveAgainstStatic(
    x: number,
    z: number,
    yaw: number,
    scale: number,
    ignoreSmashable = false,
  ): CollisionResolution {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const radius = 1.38 * scale;
    const offset = 2.15 * scale;

    // Resolve front boiler nose sphere
    const front = this.resolveCircleAgainstStatic(
      x + fwdX * offset,
      z + fwdZ * offset,
      radius,
      ignoreSmashable,
    );
    let cx = front.x - fwdX * offset;
    let cz = front.z - fwdZ * offset;

    // Resolve rear cab/tender sphere
    const rear = this.resolveCircleAgainstStatic(
      cx - fwdX * offset,
      cz - fwdZ * offset,
      radius,
      ignoreSmashable,
    );
    cx = rear.x + fwdX * offset;
    cz = rear.z + fwdZ * offset;

    // Final center check for thin fences
    const mid = this.resolveCircleAgainstStatic(cx, cz, radius * 0.96, ignoreSmashable);
    cx = mid.x;
    cz = mid.z;

    const hit = front.hit || rear.hit || mid.hit;
    const nx = front.hitNormalX + rear.hitNormalX + mid.hitNormalX;
    const nz = front.hitNormalZ + rear.hitNormalZ + mid.hitNormalZ;
    const nl = Math.hypot(nx, nz);
    return {
      x: cx,
      z: cz,
      hit,
      hitNormalX: nl > 0.0001 ? nx / nl : 0,
      hitNormalZ: nl > 0.0001 ? nz / nl : 0,
      penetration: Math.max(front.penetration, rear.penetration, mid.penetration),
      hitId: front.hitId ?? mid.hitId ?? rear.hitId,
    };
  }
}

/**
 * Resolves solid capsule-vs-capsule overlap between two dynamic entities (Locomotive ↔ Locomotive or Cowboy ↔ Locomotive).
 * Returns push vectors weighted by inverse mass so heavy Giants barely budge when bumped by a 4-4-0 or cowboy!
 */
export function resolveDynamicPair(
  a: DynamicBody,
  b: DynamicBody,
): {
  hit: boolean;
  pushAx: number;
  pushAz: number;
  pushBx: number;
  pushBz: number;
  contactX: number;
  contactZ: number;
  normalX: number;
  normalZ: number;
} {
  // Broad-phase reject
  const maxDist = a.radius + a.halfLength + b.radius + b.halfLength;
  const roughDx = a.x - b.x;
  const roughDz = a.z - b.z;
  if (roughDx * roughDx + roughDz * roughDz > maxDist * maxDist) {
    return {
      hit: false,
      pushAx: 0,
      pushAz: 0,
      pushBx: 0,
      pushBz: 0,
      contactX: 0,
      contactZ: 0,
      normalX: 0,
      normalZ: 0,
    };
  }

  // Exact closest point between two 2D line segments (capsules A and B)
  const aFx = Math.sin(a.yaw) * a.halfLength;
  const aFz = Math.cos(a.yaw) * a.halfLength;
  const bFx = Math.sin(b.yaw) * b.halfLength;
  const bFz = Math.cos(b.yaw) * b.halfLength;

  // Sample 3 stations on A vs segment B (fast, exact enough for trains & zero degenerate edge cases)
  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestAx = a.x;
  let bestAz = a.z;
  let bestBx = b.x;
  let bestBz = b.z;

  const stations = a.halfLength > 0.05 ? [-1, 0, 1] : [0];
  const bSegLenSq = 4 * (bFx * bFx + bFz * bFz);

  for (const s of stations) {
    const pax = a.x + aFx * s;
    const paz = a.z + aFz * s;
    let pbx = b.x;
    let pbz = b.z;

    if (bSegLenSq > 0.001) {
      const b0x = b.x - bFx;
      const b0z = b.z - bFz;
      const t = Math.max(0, Math.min(1, ((pax - b0x) * (2 * bFx) + (paz - b0z) * (2 * bFz)) / bSegLenSq));
      pbx = b0x + 2 * bFx * t;
      pbz = b0z + 2 * bFz * t;
    }

    const dx = pax - pbx;
    const dz = paz - pbz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestAx = pax;
      bestAz = paz;
      bestBx = pbx;
      bestBz = pbz;
    }
  }

  const minDist = a.radius + b.radius;
  if (bestDistSq >= minDist * minDist) {
    return {
      hit: false,
      pushAx: 0,
      pushAz: 0,
      pushBx: 0,
      pushBz: 0,
      contactX: 0,
      contactZ: 0,
      normalX: 0,
      normalZ: 0,
    };
  }

  const dist = Math.sqrt(bestDistSq);
  const nx = dist > 0.0001 ? (bestAx - bestBx) / dist : 1;
  const nz = dist > 0.0001 ? (bestAz - bestBz) / dist : 0;
  const pen = minDist - dist;

  const invA = a.mass > 0 ? 1 / a.mass : 0;
  const invB = b.mass > 0 ? 1 / b.mass : 0;
  const invSum = invA + invB || 1;
  const shareA = invA / invSum;
  const shareB = invB / invSum;

  return {
    hit: true,
    pushAx: nx * pen * shareA,
    pushAz: nz * pen * shareA,
    pushBx: -nx * pen * shareB,
    pushBz: -nz * pen * shareB,
    contactX: (bestAx + bestBx) * 0.5,
    contactZ: (bestAz + bestBz) * 0.5,
    normalX: nx,
    normalZ: nz,
  };
}
