import { describe, expect, it } from 'vitest';
import { breedLocomotives, createStarterBluey, createWildGenome } from '../../shared/genetics';
import type { BreedId, LocomotiveGenome } from '../../shared/types';

function makeSeededRng(initialSeed: number): () => number {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
}

const HEX_RE = /^#[0-9a-f]{6}$/i;

describe('locomotive genetics', () => {
  it('creates starter BLUEY with tender, bell, and classic 4-4-0 traits', () => {
    const bluey = createStarterBluey();
    expect(bluey.name).toBe('BLUEY');
    expect(bluey.breed).toBe('classic');
    expect(bluey.hasTender).toBe(true);
    expect(bluey.hasBell).toBe(true);
    expect(bluey.generation).toBe(1);
  });

  it('produces distinct breed stat profiles across wild archetypes', () => {
    const rng = makeSeededRng(1001);
    const classic = createWildGenome('classic', rng);
    const climber = createWildGenome('climber', rng);
    const streamliner = createWildGenome('streamliner', rng);
    const giant = createWildGenome('giant', rng);

    expect(climber.hasCogGears).toBe(true);
    expect(climber.stats.cliffGrip).toBeGreaterThanOrEqual(85);
    expect(streamliner.hasStreamlineCowl).toBe(true);
    expect(streamliner.stats.topSpeed).toBeGreaterThan(classic.stats.topSpeed);
    expect(giant.scale).toBeGreaterThanOrEqual(1.65);
    expect(giant.scale).toBeLessThanOrEqual(1.95);
    expect(giant.stats.power).toBeGreaterThanOrEqual(92);
  });

  it('preserves invariants across 200 seeded multi-generation hybrid crosses', () => {
    const rng = makeSeededRng(20261127);
    const breeds: Exclude<BreedId, 'hybrid'>[] = ['classic', 'climber', 'streamliner', 'giant'];
    const pool: LocomotiveGenome[] = [];
    for (let i = 0; i < 16; i++) {
      pool.push(createWildGenome(breeds[i % breeds.length]!, rng));
    }

    for (let i = 0; i < 200; i++) {
      const a = pool[Math.floor(rng() * pool.length)]!;
      const b = pool[Math.floor(rng() * pool.length)]!;
      const child = breedLocomotives(a, b, undefined, rng);

      expect(child.breed).toBe('hybrid');
      expect(child.generation).toBe(Math.max(a.generation, b.generation) + 1);
      expect(child.parents).toEqual([a.name, b.name]);
      expect(child.primaryColor).toMatch(HEX_RE);
      expect(child.secondaryColor).toMatch(HEX_RE);
      expect(child.wheelColor).toMatch(HEX_RE);
      expect(child.scale).toBeLessThanOrEqual(1.55);

      expect(child.stats.topSpeed).toBeGreaterThanOrEqual(18);
      expect(child.stats.topSpeed).toBeLessThanOrEqual(46);
      expect(child.stats.power).toBeGreaterThanOrEqual(25);
      expect(child.stats.power).toBeLessThanOrEqual(100);
      expect(child.stats.cliffGrip).toBeGreaterThanOrEqual(15);
      expect(child.stats.cliffGrip).toBeLessThanOrEqual(100);

      if (a.hasCogGears || b.hasCogGears) {
        expect(child.hasCogGears).toBe(true);
        expect(child.stats.cliffGrip).toBeGreaterThanOrEqual(68);
      }

      if (pool.length < 40) pool.push(child);
    }
  });
});
