import { describe, expect, it } from 'vitest';
import {
  ECHO_MESA_SWITCHBACK,
  FAIR_OVAL,
  getBiomeAt,
  getFairOvalTrackDistance,
  getRiverCenterX,
  getTerrainHeight,
  getTerrainSlopeDeg,
  getTrailFactor,
  isInWater,
  LANDMARKS,
  WATER_LEVEL,
} from '../../src/game/terrain';

describe('frontier terrain heightmap and biomes', () => {
  it('carves a shallow fordable river channel below WATER_LEVEL', () => {
    for (const z of [-60, 0, 22, 80]) {
      const rx = getRiverCenterX(z);
      const h = getTerrainHeight(rx, z);
      expect(h).toBeLessThan(WATER_LEVEL);
      expect(h).toBeGreaterThan(-1.5);
      expect(isInWater(rx, z)).toBe(true);
      expect(getBiomeAt(rx, z)).toBe('river');
    }
  });

  it('builds tall terraced Monument Valley Echo Mesa with steep climbable cliffs', () => {
    const mx = LANDMARKS.cliffMesa.x;
    const mz = LANDMARKS.cliffMesa.z;
    const summitH = getTerrainHeight(mx, mz);
    expect(summitH).toBeGreaterThan(40);
    expect(getBiomeAt(mx, mz)).toBe('mesa');

    // Scan south cliff face of Echo Mesa to verify steep climbable terraces exist
    let maxSlope = 0;
    for (let z = mz + 85; z >= mz + 10; z -= 3) {
      maxSlope = Math.max(maxSlope, getTerrainSlopeDeg(mx, z));
    }
    expect(maxSlope).toBeGreaterThan(32);

    // Every point along the carved Echo Mesa Cog Switchback must ascend smoothly with no sheer cliff spikes!
    for (let i = 0; i < ECHO_MESA_SWITCHBACK.length - 1; i++) {
      const a = ECHO_MESA_SWITCHBACK[i]!;
      const b = ECHO_MESA_SWITCHBACK[i + 1]!;
      for (const frac of [0, 0.5, 1]) {
        const sx = a[0] + (b[0] - a[0]) * frac;
        const sz = a[1] + (b[1] - a[1]) * frac;
        expect(getTerrainSlopeDeg(sx, sz)).toBeLessThan(28);
      }
    }
  });

  it('flattens the Ranch Corral, Barn footprint, County Fairgrounds oval, and carves dusty trails', () => {
    const ranchSlope = getTerrainSlopeDeg(LANDMARKS.ranchCorral.x, LANDMARKS.ranchCorral.z);
    expect(ranchSlope).toBeLessThan(3);
    expect(getBiomeAt(LANDMARKS.ranchCorral.x, LANDMARKS.ranchCorral.z)).toBe('ranch');

    // Every corner of the Ranch Barn (-52 ± 7, 138 ± 9) MUST sit on level dry earth — NEVER hanging over a riverbank!
    const barnX = LANDMARKS.ranchCorral.x - 30;
    const barnZ = LANDMARKS.ranchCorral.z + 4;
    for (const dx of [-7, 7]) {
      for (const dz of [-9, 9]) {
        expect(getTerrainHeight(barnX + dx, barnZ + dz)).toBeGreaterThan(2.5);
        expect(getTerrainSlopeDeg(barnX + dx, barnZ + dz)).toBeLessThan(3);
      }
    }

    // Verify worn frontier road runs through Spawn & River Ford approach
    expect(getTrailFactor(LANDMARKS.spawn.x, LANDMARKS.spawn.z)).toBeGreaterThan(0.8);
    expect(getTrailFactor(LANDMARKS.riverFord.x, LANDMARKS.riverFord.z)).toBeGreaterThan(0.8);

    // Check 12 points around the fair oval centerline
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = FAIR_OVAL.cx + Math.cos(a) * FAIR_OVAL.rx;
      const z = FAIR_OVAL.cz + Math.sin(a) * FAIR_OVAL.rz;
      const track = getFairOvalTrackDistance(x, z);
      expect(track.onTrack).toBe(true);
      expect(Math.abs(track.signedFromCenterline)).toBeLessThan(0.5);
      expect(getTerrainSlopeDeg(x, z)).toBeLessThan(5);
    }
  });
});
