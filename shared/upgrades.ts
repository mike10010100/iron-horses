export interface UpgradeTierInfo {
  tier: number;
  name: string;
  cost: number;
  description: string;
}

export const LASSO_TIERS: readonly UpgradeTierInfo[] = [
  {
    tier: 1,
    name: 'Hemp Lasso',
    cost: 0,
    description: 'Standard 30m frontier rope. Respect Steam Surges or it snaps!',
  },
  {
    tier: 2,
    name: 'Braided Rawhide',
    cost: 200,
    description: '36m throw range, +30% cinch reel power, and 30% higher surge tension resistance.',
  },
  {
    tier: 3,
    name: 'Steel Cable',
    cost: 500,
    description: '44m throw range, +65% cinch reel power, and heavy-duty tension tolerance for Streamliners.',
  },
] as const;

export const BOILER_TIERS: readonly UpgradeTierInfo[] = [
  {
    tier: 1,
    name: 'Cast-Iron Boiler',
    cost: 0,
    description: 'Standard coal & water burn rate and 1.35s whistle steam boost.',
  },
  {
    tier: 2,
    name: 'Brass Superheater',
    cost: 250,
    description: '30% lower coal & water consumption and 1.9s whistle boost.',
  },
  {
    tier: 3,
    name: 'Twin-Jet Turbo Boiler',
    cost: 600,
    description: '50% lower coal & water burn, 2.5s high-pressure boost, +10% top speed.',
  },
] as const;

export function getLassoRange(tier: number): number {
  if (tier >= 3) return 44;
  if (tier === 2) return 36;
  return 30;
}

export function getLassoReelMultiplier(tier: number): number {
  if (tier >= 3) return 1.65;
  if (tier === 2) return 1.3;
  return 1.0;
}

export function getLassoSurgeResistance(tier: number): number {
  if (tier >= 3) return 0.55;
  if (tier === 2) return 0.72;
  return 1.0;
}

export function getBoilerBurnMultiplier(tier: number): number {
  if (tier >= 3) return 0.5;
  if (tier === 2) return 0.7;
  return 1.0;
}

export function getBoostDuration(tier: number): number {
  if (tier >= 3) return 2.5;
  if (tier === 2) return 1.9;
  return 1.35;
}
