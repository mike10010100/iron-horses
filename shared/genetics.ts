import type { BodyStyle, BreedId, LocomotiveGenome, SmokestackStyle } from './types.js';

let genomeSeq = 1;

function nextId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${(genomeSeq++).toString(36)}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randRange(min: number, max: number, rng: () => number = Math.random): number {
  return min + (max - min) * rng();
}

function pick<T>(arr: readonly T[], rng: () => number = Math.random): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

const CLASSIC_PALETTES = [
  { name: 'BLUEY', primary: '#21489e', secondary: '#e4b343', wheel: '#b82820' },
  { name: 'IRON DUKE', primary: '#2d3138', secondary: '#c88a32', wheel: '#8b241d' },
  { name: 'CRIMSON BELLE', primary: '#8f221d', secondary: '#e0b044', wheel: '#222428' },
  { name: 'SAGE EXPRESS', primary: '#2e5940', secondary: '#d9a441', wheel: '#9f2c22' },
  { name: 'COPPER QUEEN', primary: '#5e3c29', secondary: '#e09b40', wheel: '#b42e25' },
] as const;

const CLIMBER_PALETTES = [
  { name: 'MESA GOAT', primary: '#8c3d28', secondary: '#f0b849', wheel: '#2a2a2e' },
  { name: 'CRAG COG', primary: '#5d4739', secondary: '#e07a32', wheel: '#a63322' },
  { name: 'RED ROCK RAM', primary: '#a84426', secondary: '#d8c9a8', wheel: '#28262b' },
  { name: 'SUMMIT IRON', primary: '#3d4c41', secondary: '#e5923c', wheel: '#8e2b20' },
] as const;

const STREAMLINER_PALETTES = [
  { name: 'PRUSSIAN ARROW', primary: '#22355c', secondary: '#e8682c', wheel: '#d44c24' },
  { name: 'SILVER BULLET', primary: '#e6ecf2', secondary: '#2663c7', wheel: '#1f4f9c' },
  { name: 'COBALT STREAK', primary: '#2466cc', secondary: '#e83e36', wheel: '#d9382e' },
  { name: 'DESERT MERCURY', primary: '#242934', secondary: '#f06a29', wheel: '#d44820' },
  { name: 'COMET ZERO', primary: '#f0f0eb', secondary: '#c42e27', wheel: '#b02822' },
] as const;

const GIANT_PALETTES = [
  { name: 'IRON LEVIATHAN', primary: '#1b1d22', secondary: '#b87633', wheel: '#591e1a' },
  { name: 'BIG BOY TITAN', primary: '#22252b', secondary: '#c89b44', wheel: '#3c3e44' },
  { name: 'GOLIATH 4014', primary: '#1f2329', secondary: '#a64d28', wheel: '#6e241c' },
] as const;

export function createStarterBluey(): LocomotiveGenome {
  return {
    id: 'starter-bluey',
    name: 'BLUEY',
    breed: 'classic',
    speciesTitle: 'Western 4-4-0',
    bodyStyle: 'classic',
    primaryColor: '#224ea8',
    secondaryColor: '#e8b948',
    wheelColor: '#c22920',
    scale: 1.0,
    lengthFactor: 1.04,
    hasTender: true,
    hasBell: true,
    hasCogGears: false,
    hasStreamlineCowl: false,
    smokestackStyle: 'diamond',
    stats: {
      topSpeed: 23,
      acceleration: 14,
      power: 44,
      cliffGrip: 28,
      handling: 2.5,
      waterFording: 0.85,
    },
    generation: 1,
    whistlePitch: 1.0,
  };
}

export function createWildGenome(
  breed: Exclude<BreedId, 'hybrid'>,
  rng: () => number = Math.random,
): LocomotiveGenome {
  if (breed === 'classic') {
    const pal = pick(CLASSIC_PALETTES, rng);
    return {
      id: nextId('cls'),
      name: pal.name,
      breed: 'classic',
      speciesTitle: 'Western 4-4-0',
      bodyStyle: 'classic',
      primaryColor: pal.primary,
      secondaryColor: pal.secondary,
      wheelColor: pal.wheel,
      scale: randRange(0.95, 1.12, rng),
      lengthFactor: randRange(0.96, 1.12, rng),
      hasTender: rng() > 0.3,
      hasBell: true,
      hasCogGears: false,
      hasStreamlineCowl: false,
      smokestackStyle: rng() > 0.4 ? 'diamond' : 'tall',
      stats: {
        topSpeed: Math.round(randRange(19, 25, rng)),
        acceleration: Math.round(randRange(11, 16, rng)),
        power: Math.round(randRange(35, 52, rng)),
        cliffGrip: Math.round(randRange(20, 35, rng)),
        handling: Number(randRange(2.1, 2.7, rng).toFixed(2)),
        waterFording: Number(randRange(0.74, 0.88, rng).toFixed(2)),
      },
      generation: 1,
      whistlePitch: Number(randRange(0.92, 1.12, rng).toFixed(2)),
    };
  }

  if (breed === 'climber') {
    const pal = pick(CLIMBER_PALETTES, rng);
    return {
      id: nextId('clm'),
      name: pal.name,
      breed: 'climber',
      speciesTitle: 'Mesa Cog Climber',
      bodyStyle: 'climber',
      primaryColor: pal.primary,
      secondaryColor: pal.secondary,
      wheelColor: pal.wheel,
      scale: randRange(0.9, 1.05, rng),
      lengthFactor: randRange(0.86, 0.98, rng),
      hasTender: false,
      hasBell: true,
      hasCogGears: true,
      hasStreamlineCowl: false,
      smokestackStyle: 'tall',
      stats: {
        topSpeed: Math.round(randRange(17, 22, rng)),
        acceleration: Math.round(randRange(16, 21, rng)),
        power: Math.round(randRange(54, 68, rng)),
        cliffGrip: Math.round(randRange(86, 98, rng)),
        handling: Number(randRange(2.5, 3.2, rng).toFixed(2)),
        waterFording: Number(randRange(0.7, 0.84, rng).toFixed(2)),
      },
      generation: 1,
      whistlePitch: Number(randRange(1.12, 1.32, rng).toFixed(2)),
    };
  }

  if (breed === 'streamliner') {
    const pal = pick(STREAMLINER_PALETTES, rng);
    return {
      id: nextId('str'),
      name: pal.name,
      breed: 'streamliner',
      speciesTitle: 'Art Deco Streamliner',
      bodyStyle: 'streamliner',
      primaryColor: pal.primary,
      secondaryColor: pal.secondary,
      wheelColor: pal.wheel,
      scale: randRange(0.96, 1.08, rng),
      lengthFactor: randRange(1.18, 1.38, rng),
      hasTender: false,
      hasBell: false,
      hasCogGears: false,
      hasStreamlineCowl: true,
      smokestackStyle: 'swept',
      stats: {
        topSpeed: Math.round(randRange(32, 39, rng)),
        acceleration: Math.round(randRange(19, 25, rng)),
        power: Math.round(randRange(32, 46, rng)),
        cliffGrip: Math.round(randRange(16, 28, rng)),
        handling: Number(randRange(2.4, 3.1, rng).toFixed(2)),
        waterFording: Number(randRange(0.55, 0.72, rng).toFixed(2)),
      },
      generation: 1,
      whistlePitch: Number(randRange(1.22, 1.45, rng).toFixed(2)),
    };
  }

  // Giant Leviathan
  const pal = pick(GIANT_PALETTES, rng);
  return {
    id: nextId('gnt'),
    name: pal.name,
    breed: 'giant',
    speciesTitle: 'Colossal Leviathan',
    bodyStyle: 'giant',
    primaryColor: pal.primary,
    secondaryColor: pal.secondary,
    wheelColor: pal.wheel,
    scale: randRange(2.4, 2.75, rng),
    lengthFactor: randRange(1.28, 1.42, rng),
    hasTender: true,
    hasBell: true,
    hasCogGears: false,
    hasStreamlineCowl: false,
    smokestackStyle: 'twin',
    stats: {
      topSpeed: Math.round(randRange(20, 25, rng)),
      acceleration: Math.round(randRange(8, 12, rng)),
      power: Math.round(randRange(92, 100, rng)),
      cliffGrip: Math.round(randRange(42, 56, rng)),
      handling: Number(randRange(1.35, 1.75, rng).toFixed(2)),
      waterFording: Number(randRange(0.92, 1.0, rng).toFixed(2)),
    },
    generation: 1,
    whistlePitch: Number(randRange(0.45, 0.56, rng).toFixed(2)),
  };
}

function blendHex(hexA: string, hexB: string, t: number): string {
  const parse = (h: string) => {
    const clean = h.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const mix = (a: number, b: number) =>
    Math.round(clamp(a + (b - a) * t, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r1!, r2!)}${mix(g1!, g2!)}${mix(b1!, b2!)}`;
}

function hybridSpeciesTitle(a: LocomotiveGenome, b: LocomotiveGenome): string {
  const set = new Set<BodyStyle>([a.bodyStyle, b.bodyStyle]);
  if (set.has('streamliner') && set.has('classic')) return 'Dreyfuss Iron Bullet';
  if (set.has('streamliner') && set.has('climber')) return 'Canyon Sky-Streak';
  if (set.has('streamliner') && set.has('giant')) return 'Super-Chief Juggernaut';
  if (set.has('climber') && set.has('giant')) return 'Mountain Behemoth';
  if (set.has('climber') && set.has('classic')) return 'Sierra Rack-Horse';
  if (set.has('classic') && set.has('giant')) return 'Prairie Dreadnought';
  return `Gen-${Math.max(a.generation, b.generation) + 1} Iron Hybrid`;
}

function makeHybridName(a: LocomotiveGenome, b: LocomotiveGenome, rng: () => number): string {
  const prefixes = ['IRON', 'STEAM', 'BRASS', 'RED', 'CANYON', 'THUNDER', 'SILVER', 'MESA', 'WILD'];
  const suffixes = ['BULLET', 'COLT', 'STREAK', 'TITAN', 'COMET', 'BRONCO', 'EXPRESS', 'ARROW', 'GOAT'];
  const aWord = a.name.split(' ')[0];
  const bWord = b.name.split(' ').slice(-1)[0];
  if (aWord && bWord && aWord !== bWord && rng() > 0.35) {
    return `${aWord} ${bWord}`;
  }
  return `${pick(prefixes, rng)} ${pick(suffixes, rng)}`;
}

/**
 * Cross-breed two tamed locomotives into a brand new hybrid with inherited visual
 * anatomy, blended livery, and hybrid vigor stats!
 */
export function breedLocomotives(
  parentA: LocomotiveGenome,
  parentB: LocomotiveGenome,
  customName?: string,
  rng: () => number = Math.random,
): LocomotiveGenome {
  // Prefer the sleeker/more specialized silhouette when mixing, or randomly pick one chassis
  const stylePriority: BodyStyle[] = [parentA.bodyStyle, parentB.bodyStyle];
  const bodyStyle: BodyStyle =
    stylePriority.includes('streamliner') && rng() > 0.3
      ? 'streamliner'
      : stylePriority.includes('climber') && rng() > 0.45
        ? 'climber'
        : pick(stylePriority, rng);

  // Visual crossover: e.g. classic dark chassis + streamliner orange trim + classic red spoked wheels!
  const primaryColor =
    rng() > 0.5
      ? blendHex(parentA.primaryColor, parentB.primaryColor, randRange(0.18, 0.42, rng))
      : blendHex(parentB.primaryColor, parentA.primaryColor, randRange(0.18, 0.42, rng));
  const secondaryColor = rng() > 0.5 ? parentB.secondaryColor : parentA.secondaryColor;
  const wheelColor =
    parentA.bodyStyle === 'classic'
      ? parentA.wheelColor
      : parentB.bodyStyle === 'classic'
        ? parentB.wheelColor
        : rng() > 0.5
          ? parentA.wheelColor
          : parentB.wheelColor;

  const hasCogGears = parentA.hasCogGears || parentB.hasCogGears;
  const hasStreamlineCowl =
    bodyStyle === 'streamliner' || parentA.hasStreamlineCowl || parentB.hasStreamlineCowl;
  const hasBell = parentA.hasBell || parentB.hasBell;
  const hasTender = (parentA.hasTender || parentB.hasTender) && rng() > 0.35;

  const stackOptions: SmokestackStyle[] = [parentA.smokestackStyle, parentB.smokestackStyle];
  const smokestackStyle = pick(stackOptions, rng);

  // Hybrid vigor: slightly favors the stronger parent on each stat!
  const mixStat = (va: number, vb: number, min: number, max: number, decimals = 0) => {
    const hi = Math.max(va, vb);
    const lo = Math.min(va, vb);
    const base = lo * 0.32 + hi * 0.68 + randRange(-0.04, 0.09, rng) * hi;
    const clamped = clamp(base, min, max);
    return decimals === 0 ? Math.round(clamped) : Number(clamped.toFixed(decimals));
  };

  // Cliff grip specifically inherits strongly if either parent is a cliff climber!
  const inheritedCliffGrip = hasCogGears
    ? Math.max(72, mixStat(parentA.stats.cliffGrip, parentB.stats.cliffGrip, 68, 100))
    : mixStat(parentA.stats.cliffGrip, parentB.stats.cliffGrip, 15, 65);

  const scale = Number(
    clamp((parentA.scale + parentB.scale) * 0.5 * randRange(0.92, 1.06, rng), 0.9, 2.35).toFixed(2),
  );
  const lengthFactor = Number(
    clamp((parentA.lengthFactor + parentB.lengthFactor) * 0.5, 0.9, 1.4).toFixed(2),
  );

  const speciesTitle = hybridSpeciesTitle(parentA, parentB);
  const name = customName?.trim().toUpperCase() || makeHybridName(parentA, parentB, rng);

  return {
    id: nextId('hyb'),
    name,
    breed: 'hybrid',
    speciesTitle,
    bodyStyle,
    primaryColor,
    secondaryColor,
    wheelColor,
    scale,
    lengthFactor,
    hasTender,
    hasBell,
    hasCogGears,
    hasStreamlineCowl,
    smokestackStyle,
    stats: {
      topSpeed: mixStat(parentA.stats.topSpeed, parentB.stats.topSpeed, 16, 44),
      acceleration: mixStat(parentA.stats.acceleration, parentB.stats.acceleration, 10, 28),
      power: mixStat(parentA.stats.power, parentB.stats.power, 25, 100),
      cliffGrip: inheritedCliffGrip,
      handling: mixStat(parentA.stats.handling, parentB.stats.handling, 1.4, 3.5, 2),
      waterFording: mixStat(parentA.stats.waterFording, parentB.stats.waterFording, 0.55, 1.0, 2),
    },
    generation: Math.max(parentA.generation, parentB.generation) + 1,
    parents: [parentA.name, parentB.name],
    whistlePitch: Number(
      clamp((parentA.whistlePitch + parentB.whistlePitch) * 0.5 + 0.14, 0.5, 1.7).toFixed(2),
    ),
  };
}
