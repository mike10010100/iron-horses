import { describe, expect, it } from 'vitest';
import { CollisionWorld, resolveDynamicPair } from '../../src/game/collision';

describe('CollisionWorld & solid hitboxes', () => {
  it('blocks a locomotive from driving through a solid building OBB and slides cleanly along walls', () => {
    const world = new CollisionWorld();
    world.addBox('ranch-barn', 0, 0, 6.5, 8.5, 0);

    // Attempt to drive straight into the eastern wall of the barn
    const res = world.resolveLocomotiveAgainstStatic(7.2, 0, -Math.PI / 2, 1.0);
    expect(res.hit).toBe(true);
    expect(res.hitId).toBe('ranch-barn');
    // Locomotive front nose (offset 2.15 + radius 1.38 = 3.53) must stay outside wall x = 6.5 -> center >= 10.03
    expect(res.x).toBeGreaterThanOrEqual(9.9);
  });

  it('allows passing cleanly through a Ranch Archway fence gap while blocking the fence walls', () => {
    const world = new CollisionWorld();
    world.addWallSegment('fence-left', -24, 0, -7, 0, 0.45);
    world.addWallSegment('fence-right', 7, 0, 24, 0, 0.45);

    // Center of 14m archway gap is cleanly passable
    const pass = world.resolveLocomotiveAgainstStatic(0, 0, 0, 1.0);
    expect(pass.hit).toBe(false);

    // Ramming directly into the left fence rail is blocked
    const blocked = world.resolveLocomotiveAgainstStatic(-15, 0.5, Math.PI, 1.0);
    expect(blocked.hit).toBe(true);
    expect(blocked.hitId).toBe('fence-left');
  });

  it('blocks normal trains on boulders but lets Giants ignore & disable smashed boulders', () => {
    const world = new CollisionWorld();
    world.addCircle('rock-0', 20, 20, 2.2, true);

    const normalHit = world.resolveCircleAgainstStatic(21.5, 20, 1.4, false);
    expect(normalHit.hit).toBe(true);
    expect(normalHit.x).toBeGreaterThanOrEqual(23.59);

    // Giant smashing ignores smashable colliders and disables them upon smash
    const giantPass = world.resolveCircleAgainstStatic(21.5, 20, 2.5, true);
    expect(giantPass.hit).toBe(false);

    world.disableCollider('rock-0');
    const afterSmash = world.resolveCircleAgainstStatic(21.5, 20, 1.4, false);
    expect(afterSmash.hit).toBe(false);
  });

  it('resolves solid capsule collisions between Cowboy & Locomotive and between two Locomotives', () => {
    // Cowboy trying to walk inside a parked locomotive gets pushed outside cleanly
    const cowboy = { x: 0.4, z: 0.5, yaw: 0, radius: 0.55, halfLength: 0, mass: 1 };
    const parkedTrain = { x: 0, z: 0, yaw: 0, radius: 1.45, halfLength: 2.5, mass: 40 };
    const res = resolveDynamicPair(cowboy, parkedTrain);
    expect(res.hit).toBe(true);
    expect(Math.abs(res.pushAx)).toBeGreaterThan(1.4);
    expect(Math.abs(res.pushBx)).toBeLessThan(0.1);

    // Two equal locomotives colliding push apart symmetrically
    const t1 = { x: 0, z: 0, yaw: 0, radius: 1.45, halfLength: 2.2, mass: 10 };
    const t2 = { x: 1.5, z: 0, yaw: 0, radius: 1.45, halfLength: 2.2, mass: 10 };
    const res2 = resolveDynamicPair(t1, t2);
    expect(res2.hit).toBe(true);
    expect(res2.pushAx).toBeLessThan(-0.65);
    expect(res2.pushBx).toBeGreaterThan(0.65);
  });

  it('blocks accurately along diagonal OBB wall segments (County Fair oval fences)', () => {
    const world = new CollisionWorld();
    // Diagonal fence from (0, 0) to (10, 10)
    world.addWallSegment('diag-fence', 0, 0, 10, 10, 0.45);

    // Point right near midpoint (5, 5) on the (-1, +1) side should be pushed away along (-0.707, +0.707)
    const hit = world.resolveCircleAgainstStatic(4.5, 5.5, 1.0, false);
    expect(hit.hit).toBe(true);
    expect(hit.hitId).toBe('diag-fence');
    expect(hit.x).toBeLessThan(4.5);
    expect(hit.z).toBeGreaterThan(5.5);

    // Point far off on the perpendicular diagonal (0, 10) must NOT hit!
    const clear = world.resolveCircleAgainstStatic(0, 10, 1.0, false);
    expect(clear.hit).toBe(false);
  });
});
