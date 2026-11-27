import { describe, expect, it } from 'vitest';
import {
  BOILER_TIERS,
  getBoilerBurnMultiplier,
  getBoostDuration,
  getLassoRange,
  getLassoReelMultiplier,
  getLassoSurgeResistance,
  LASSO_TIERS,
} from '../../shared/upgrades';

describe('ranch gear upgrade scaling', () => {
  it('monotonically improves lasso range, reel power, and surge resistance across tiers', () => {
    expect(LASSO_TIERS).toHaveLength(3);
    expect(getLassoRange(2)).toBeGreaterThan(getLassoRange(1));
    expect(getLassoRange(3)).toBeGreaterThan(getLassoRange(2));
    expect(getLassoReelMultiplier(3)).toBeGreaterThan(getLassoReelMultiplier(1));
    expect(getLassoSurgeResistance(3)).toBeLessThan(getLassoSurgeResistance(1));
  });

  it('monotonically improves boiler efficiency and boost duration across tiers', () => {
    expect(BOILER_TIERS).toHaveLength(3);
    expect(getBoilerBurnMultiplier(3)).toBeLessThan(getBoilerBurnMultiplier(2));
    expect(getBoilerBurnMultiplier(2)).toBeLessThan(getBoilerBurnMultiplier(1));
    expect(getBoostDuration(3)).toBeGreaterThan(getBoostDuration(1));
  });
});
