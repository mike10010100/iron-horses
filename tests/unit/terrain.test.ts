import { describe, expect, it } from 'vitest';
import {
  FAIR_OVAL,
  getBiomeAt,
  getFairOvalTrackDistance,
  getRiverCenterX,
  getTerrainHeight,
  getTerrainSlopeDeg,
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

  it('builds tall terraced red-rock mesas with steep cliff faces (> 28 deg)', () => {
    const summitH = getTerrainHeight(28, -162);
    expect(summitH).toBeGreaterThan(25);
    expect(getBiomeAt(28, -162)).toBe('mesa');

    // Scan south face of North Mesa from z=-100 to z=-150 to verify climbable steep slope exists
    let maxSlope = 0;
    for (let z = -100; z >= -150; z -= 2) {
      maxSlope = Math.max(maxSlope, getTerrainSlopeDeg(28, z));
    }
    expect(maxSlope).toBeGreaterThan(32);
  });

  it('flattens the Ranch Corral and County Fairgrounds oval smoothly', () => {
    const ranchSlope = getTerrainSlopeDeg(LANDMARKS.ranchCorral.x, LANDMARKS.ranchCorral.z);
    expect(ranchSlope).toBeLessThan(6);
    expect(getBiomeAt(LANDMARKS.ranchCorral.x, LANDMARKS.ranchCorral.z)).toBe('ranch');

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
