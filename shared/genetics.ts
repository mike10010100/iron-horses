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

// Grounded, weathered Western railroad palettes (no garish plastic colors!)
const CLASSIC_PALETTES = [
  { name: 'BLUEY', primary: '#203f7a', secondary: '#c89e46', wheel: '#9c261f' },
  { name: 'IRON DUKE', primary: '#272a30', secondary: '#b8863b', wheel: '#7d241e' },
  { name: 'CRIMSON BELLE', primary: '#75211c', secondary: '#cca148', wheel: '#24262b' },
  { name: 'SAGE EXPRESS', primary: '#294937', secondary: '#c49641', wheel: '#8a2920' },
  { name: 'COPPER QUEEN', primary: '#4a3225', secondary: '#c98e40', wheel: '#962b22' },
] as const;

const CLIMBER_PALETTES = [
  { name: 'MESA GOAT', primary: '#7d3624', secondary: '#d8a64a', wheel: '#28292e' },
  { name: 'CRAG COG', primary: '#4e3c31', secondary: '#cc7433', wheel: '#8e2d20' },
  { name: 'RED ROCK RAM', primary: '#8f3c24', secondary: '#cbb896', wheel: '#26252a' },
  { name: 'SUMMIT IRON', primary: '#36453b', secondary: '#d1883c', wheel: '#7d281f' },
] as const;

const STREAMLINER_PALETTES = [
  { name: 'PRUSSIAN ARROW', primary: '#213252', secondary: '#d9622b', wheel: '#b84220' },
  { name: 'SILVER BULLET', primary: '#dce2e8', secondary: '#2458b0', wheel: '#1f498c' },
  { name: 'COBALT STREAK', primary: '#2359b5', secondary: '#d43c35', wheel: '#b8322a' },
  { name: 'DESERT MERCURY', primary: '#242934', secondary: '#de652a', wheel: '#bf441f' },
  { name: 'COMET ZERO', primary: '#e6e4dc', secondary: '#b52d26', wheel: '#9e2620' },
] as const;

const GIANT_PALETTES = [
  { name: 'IRON LEVIATHAN', primary: '#1e2026', secondary: '#a87236', wheel: '#6e241e' },
  { name: 'BIG BOY TITAN', primary: '#23262c', secondary: '#b58d42', wheel: '#3c3f47' },
  { name: 'GOLIATH 4014', primary: '#20242a', secondary: '#9c4b28', wheel: '#75271f' },
] as const;

export function createStarterBluey(): LocomotiveGenome {
  return {
    id: 'starter-bluey',
    name: 'BLUEY',
    breed: 'classic',
    speciesTitle: 'Western 4-4-0',
    bodyStyle: 'classic',
    primaryColor: '#204282',
    secondaryColor: '#cfa348',
    wheelColor: '#a6261f',
    scale: 0.96,
    lengthFactor: 1.08,
    hasTender: true,
    hasBell: true,
    hasCogGears: false,
    hasStreamlineCowl: false,
    smokestackStyle: 'diamond',
    stats: {
      topSpeed: 26,
      acceleration: 15,
      power: 45,
      cliffGrip: 28,
      handling: 2.5,
      waterFording: 0.86,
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
      scale: Number(randRange(0.9, 1.02, rng).toFixed(2)),
      lengthFactor: Number(randRange(1.0, 1.14, rng).toFixed(2)),
      hasTender: rng() > 0.25,
      hasBell: true,
      hasCogGears: false,
      hasStreamlineCowl: false,
      smokestackStyle: rng() > 0.35 ? 'diamond' : 'tall',
      stats: {
        topSpeed: Math.round(randRange(22, 28, rng)),
        acceleration: Math.round(randRange(12, 17, rng)),
        power: Math.round(randRange(36, 54, rng)),
        cliffGrip: Math.round(randRange(20, 35, rng)),
        handling: Number(randRange(2.1, 2.7, rng).toFixed(2)),
        waterFording: Number(randRange(0.75, 0.88, rng).toFixed(2)),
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
      scale: Number(randRange(0.86, 0.96, rng).toFixed(2)),
      lengthFactor: Number(randRange(0.9, 1.0, rng).toFixed(2)),
      hasTender: false,
      hasBell: true,
      hasCogGears: true,
      hasStreamlineCowl: false,
      smokestackStyle: 'tall',
      stats: {
        topSpeed: Math.round(randRange(20, 25, rng)),
        acceleration: Math.round(randRange(16, 22, rng)),
        power: Math.round(randRange(54, 70, rng)),
        cliffGrip: Math.round(randRange(86, 98, rng)),
        handling: Number(randRange(2.5, 3.2, rng).toFixed(2)),
        waterFording: Number(randRange(0.72, 0.84, rng).toFixed(2)),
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
      scale: Number(randRange(0.92, 1.02, rng).toFixed(2)),
      lengthFactor: Number(randRange(1.18, 1.32, rng).toFixed(2)),
      hasTender: false,
      hasBell: false,
      hasCogGears: false,
      hasStreamlineCowl: true,
      smokestackStyle: 'swept',
      stats: {
        topSpeed: Math.round(randRange(35, 42, rng)),
        acceleration: Math.round(randRange(20, 26, rng)),
        power: Math.round(randRange(34, 48, rng)),
        cliffGrip: Math.round(randRange(16, 28, rng)),
        handling: Number(randRange(2.4, 3.1, rng).toFixed(2)),
        waterFording: Number(randRange(0.58, 0.74, rng).toFixed(2)),
      },
      generation: 1,
      whistlePitch: Number(randRange(1.22, 1.45, rng).toFixed(2)),
    };
  }

  // Giant Leviathan — realistically towering Big Boy proportions (~1.72-1.88x linear, ~6x volume!)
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
    scale: Number(randRange(1.68, 1.86, rng).toFixed(2)),
    lengthFactor: Number(randRange(1.36, 1.5, rng).toFixed(2)),
    hasTender: true,
    hasBell: true,
    hasCogGears: false,
    hasStreamlineCowl: false,
    smokestackStyle: 'twin',
    stats: {
      topSpeed: Math.round(randRange(23, 28, rng)),
      acceleration: Math.round(randRange(9, 13, rng)),
      power: Math.round(randRange(92, 100, rng)),
      cliffGrip: Math.round(randRange(42, 56, rng)),
      handling: Number(randRange(1.4, 1.85, rng).toFixed(2)),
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
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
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

export function breedLocomotives(
  parentA: LocomotiveGenome,
  parentB: LocomotiveGenome,
  customName?: string,
  rng: () => number = Math.random,
): LocomotiveGenome {
  const stylePriority: BodyStyle[] = [parentA.bodyStyle, parentB.bodyStyle];
  const bodyStyle: BodyStyle =
    stylePriority.includes('streamliner') && rng() > 0.3
      ? 'streamliner'
      : stylePriority.includes('climber') && rng() > 0.45
        ? 'climber'
        : pick(stylePriority, rng);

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

  const mixStat = (va: number, vb: number, min: number, max: number, decimals = 0) => {
    const hi = Math.max(va, vb);
    const lo = Math.min(va, vb);
    const base = lo * 0.32 + hi * 0.68 + randRange(-0.04, 0.09, rng) * hi;
    const clamped = clamp(base, min, max);
    return decimals === 0 ? Math.round(clamped) : Number(clamped.toFixed(decimals));
  };

  const inheritedCliffGrip = hasCogGears
    ? Math.max(72, mixStat(parentA.stats.cliffGrip, parentB.stats.cliffGrip, 68, 100))
    : mixStat(parentA.stats.cliffGrip, parentB.stats.cliffGrip, 15, 65);

  const scale = Number(
    clamp((parentA.scale + parentB.scale) * 0.5 * randRange(0.92, 1.04, rng), 0.88, 1.52).toFixed(2),
  );
  const lengthFactor = Number(
    clamp((parentA.lengthFactor + parentB.lengthFactor) * 0.5, 0.94, 1.44).toFixed(2),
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
      topSpeed: mixStat(parentA.stats.topSpeed, parentB.stats.topSpeed, 18, 46),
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
