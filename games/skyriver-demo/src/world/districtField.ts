/**
 * @file districtField.ts — pure 2D multi-district basin field over the 22.3 km x 22.3 km metropolis.
 *
 * Pure, GL-free, and skyMath-pinned so both deterministic node authority and WebGL shaders share
 * the exact same 6 district archetypes and 18 domain-warped Voronoi basins.
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../render/canyonWarp';
import { skyMath } from './pinnedMath';

/** Half-extent of the square world domain represented in the district field raster, metres. */
export const DISTRICT_FIELD_HALF_EXTENT_M = 11150;
/** Full span across X and Z of the district field domain, metres. */
export const DISTRICT_FIELD_SPAN_M = DISTRICT_FIELD_HALF_EXTENT_M * 2;
/** Edge resolution of the square RGBA8 district field raster. */
export const DISTRICT_FIELD_RASTER_SIZE = 256;
/** Total number of domain-warped Voronoi basins partitioning the metropolis. */
export const SKYRIVER_DISTRICT_BASIN_COUNT = 18;
/** Smooth transition width across district borders, metres. */
export const SKYRIVER_DISTRICT_BORDER_BLEND_M = 420;

export type SkyriverDistrictHue = 'cyan' | 'magenta' | 'amber' | 'emerald';

export type SkyriverDistrictArchetypeId =
  | 'neon-market'
  | 'spire-core'
  | 'foundry-docks'
  | 'velvet-terraces'
  | 'civic-arcology'
  | 'sky-gardens';

/** Sixteen named building window shades (four per approved hue family). */
export type SkyriverWindowShade =
  | 'ice-pale' | 'ice-steel' | 'azure' | 'cyan'
  | 'magenta' | 'violet' | 'rose' | 'crimson'
  | 'amber' | 'sodium' | 'sand-pale' | 'gold'
  | 'emerald' | 'jade' | 'chartreuse' | 'moss-pale';

export type SkyriverDistrictWindowShades =
  readonly [SkyriverWindowShade, SkyriverWindowShade, SkyriverWindowShade, SkyriverWindowShade];

export type SkyriverTerracePurposeId =
  | 'club'
  | 'night-market'
  | 'executive-lookout'
  | 'foundry-catwalk'
  | 'civic-plaza'
  | 'sky-garden';

export interface SkyriverDistrictArchetype {
  readonly index: number;
  readonly id: SkyriverDistrictArchetypeId;
  readonly label: string;
  readonly hue: SkyriverDistrictHue;
  readonly dominantShade: SkyriverWindowShade;
  readonly windowShades: SkyriverDistrictWindowShades;
  readonly streetWidthM: number;
  readonly groundDeckY: number;
  readonly trenchFloorY: number;
  readonly trenchRatio: number;
  readonly shopfrontDensity: number;
  readonly lowRiseMinM: number;
  readonly lowRiseMaxM: number;
  readonly spireShare: number;
  readonly spireMinM: number;
  readonly spireMaxM: number;
  readonly signDensity: number;
  readonly terraceDensity: number;
  readonly searchlightDensity: number;
  readonly primaryPurpose: SkyriverTerracePurposeId;
  readonly interiorRowStart: number;
  readonly interiorRowCount: number;
  readonly fogFloorY: number;
  readonly fogDensityLow: number;
  readonly fogDeckGain: number;
  readonly smogScale: number;
  readonly fogTintRgb: readonly [number, number, number];
  readonly neighborhoodNames: readonly [string, string, string];
}

export const SKYRIVER_DISTRICT_ARCHETYPES: readonly SkyriverDistrictArchetype[] = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'neon-market',
    label: 'Neon Market',
    hue: 'magenta' as const,
    dominantShade: 'magenta' as const,
    windowShades: Object.freeze(['magenta', 'rose', 'crimson', 'cyan'] as const),
    streetWidthM: 42,
    groundDeckY: -12,
    trenchFloorY: -260,
    trenchRatio: 0.04,
    shopfrontDensity: 0.86,
    lowRiseMinM: 32,
    lowRiseMaxM: 90,
    spireShare: 0.14,
    spireMinM: 120,
    spireMaxM: 440,
    signDensity: 1.7,
    terraceDensity: 1.15,
    searchlightDensity: 0.7,
    primaryPurpose: 'night-market' as const,
    interiorRowStart: 0,
    interiorRowCount: 2,
    fogFloorY: -20,
    fogDensityLow: 0.00105,
    fogDeckGain: 0.58,
    smogScale: 1.15,
    fogTintRgb: Object.freeze([1.14, 0.86, 1.08] as const),
    neighborhoodNames: Object.freeze(['Kowloon Arcade', 'Lantern Alley', 'Chroma Bazaar'] as const),
  }),
  Object.freeze({
    index: 1,
    id: 'spire-core',
    label: 'Spire Core',
    hue: 'cyan' as const,
    dominantShade: 'ice-pale' as const,
    windowShades: Object.freeze(['ice-pale', 'ice-steel', 'azure', 'sodium'] as const),
    streetWidthM: 96,
    groundDeckY: 22,
    trenchFloorY: -360,
    trenchRatio: 0.02,
    shopfrontDensity: 0.36,
    lowRiseMinM: 44,
    lowRiseMaxM: 145,
    spireShare: 0.65,
    spireMinM: 650,
    spireMaxM: 2350,
    signDensity: 0.9,
    terraceDensity: 1.0,
    searchlightDensity: 1.25,
    primaryPurpose: 'executive-lookout' as const,
    interiorRowStart: 2,
    interiorRowCount: 2,
    fogFloorY: -120,
    fogDensityLow: 0.00052,
    fogDeckGain: 0.38,
    smogScale: 0.72,
    fogTintRgb: Object.freeze([0.84, 1.02, 1.18] as const),
    neighborhoodNames: Object.freeze(['Apex Plaza', 'Stratosphere Crown', 'Cobalt Needle'] as const),
  }),
  Object.freeze({
    index: 2,
    id: 'foundry-docks',
    label: 'Foundry Docks',
    hue: 'amber' as const,
    dominantShade: 'sodium' as const,
    windowShades: Object.freeze(['sodium', 'amber', 'sand-pale', 'violet'] as const),
    streetWidthM: 76,
    groundDeckY: -320,
    trenchFloorY: -950,
    trenchRatio: 0.38,
    shopfrontDensity: 0.48,
    lowRiseMinM: 28,
    lowRiseMaxM: 120,
    spireShare: 0.25,
    spireMinM: 140,
    spireMaxM: 540,
    signDensity: 0.72,
    terraceDensity: 0.9,
    searchlightDensity: 1.1,
    primaryPurpose: 'foundry-catwalk' as const,
    interiorRowStart: 4,
    interiorRowCount: 1,
    fogFloorY: 160,
    fogDensityLow: 0.00135,
    fogDeckGain: 0.72,
    smogScale: 1.55,
    fogTintRgb: Object.freeze([1.22, 0.96, 0.74] as const),
    neighborhoodNames: Object.freeze(['Furnace Quays', 'Gantry Basin', 'Slag Canal'] as const),
  }),
  Object.freeze({
    index: 3,
    id: 'velvet-terraces',
    label: 'Velvet Terraces',
    hue: 'magenta' as const,
    dominantShade: 'crimson' as const,
    windowShades: Object.freeze(['crimson', 'rose', 'violet', 'amber'] as const),
    streetWidthM: 64,
    groundDeckY: 8,
    trenchFloorY: -220,
    trenchRatio: 0.03,
    shopfrontDensity: 0.62,
    lowRiseMinM: 36,
    lowRiseMaxM: 130,
    spireShare: 0.42,
    spireMinM: 180,
    spireMaxM: 950,
    signDensity: 1.35,
    terraceDensity: 2.2,
    searchlightDensity: 0.95,
    primaryPurpose: 'club' as const,
    interiorRowStart: 5,
    interiorRowCount: 1,
    fogFloorY: 30,
    fogDensityLow: 0.00084,
    fogDeckGain: 0.5,
    smogScale: 1.05,
    fogTintRgb: Object.freeze([1.18, 0.88, 0.96] as const),
    neighborhoodNames: Object.freeze(['Velvet Promenade', 'Crimson Amphitheater', 'TwilightSteps'] as const),
  }),
  Object.freeze({
    index: 4,
    id: 'civic-arcology',
    label: 'Civic Arcology',
    hue: 'amber' as const,
    dominantShade: 'amber' as const,
    windowShades: Object.freeze(['amber', 'gold', 'sand-pale', 'cyan'] as const),
    streetWidthM: 84,
    groundDeckY: 0,
    trenchFloorY: -260,
    trenchRatio: 0.02,
    shopfrontDensity: 0.52,
    lowRiseMinM: 45,
    lowRiseMaxM: 165,
    spireShare: 0.48,
    spireMinM: 190,
    spireMaxM: 720,
    signDensity: 0.85,
    terraceDensity: 1.15,
    searchlightDensity: 1.8,
    primaryPurpose: 'civic-plaza' as const,
    interiorRowStart: 6,
    interiorRowCount: 1,
    fogFloorY: -50,
    fogDensityLow: 0.00068,
    fogDeckGain: 0.42,
    smogScale: 0.82,
    fogTintRgb: Object.freeze([1.08, 1.0, 0.9] as const),
    neighborhoodNames: Object.freeze(['Tribunal Concourse', 'Ziggurat Mile', 'Pylon Forum'] as const),
  }),
  Object.freeze({
    index: 5,
    id: 'sky-gardens',
    label: 'Sky Gardens',
    hue: 'emerald' as const,
    dominantShade: 'emerald' as const,
    windowShades: Object.freeze(['emerald', 'jade', 'chartreuse', 'sand-pale'] as const),
    streetWidthM: 70,
    groundDeckY: 14,
    trenchFloorY: -180,
    trenchRatio: 0.14,
    shopfrontDensity: 0.58,
    lowRiseMinM: 36,
    lowRiseMaxM: 110,
    spireShare: 0.38,
    spireMinM: 140,
    spireMaxM: 780,
    signDensity: 0.78,
    terraceDensity: 1.65,
    searchlightDensity: 0.85,
    primaryPurpose: 'sky-garden' as const,
    interiorRowStart: 7,
    interiorRowCount: 1,
    fogFloorY: 10,
    fogDensityLow: 0.00072,
    fogDeckGain: 0.44,
    smogScale: 0.92,
    fogTintRgb: Object.freeze([0.84, 1.12, 0.94] as const),
    neighborhoodNames: Object.freeze(['Botanical Decks', 'Emerald Canals', 'Sunlit Conservatory'] as const),
  }),
]);

export interface SkyriverDistrictBasin {
  readonly id: number;
  readonly archetypeIndex: number;
  readonly archetypeId: SkyriverDistrictArchetypeId;
  readonly neighborhoodName: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly powerBias: number;
  readonly onTourLoop: boolean;
}

export interface SkyriverDistrictQuery {
  readonly basinId: number;
  readonly secondaryBasinId: number;
  readonly archetypeIndex: number;
  readonly secondaryArchetypeIndex: number;
  readonly secondaryWeight: number;
  readonly archetypeId: SkyriverDistrictArchetypeId;
  readonly label: string;
  readonly neighborhoodName: string;
  readonly hue: SkyriverDistrictHue;
  readonly borderDistanceM: number;
  readonly archetype: SkyriverDistrictArchetype;
  readonly weights: readonly [number, number, number, number, number, number];
}

export interface SkyriverCityDistrictField {
  readonly seed: number;
  readonly archetypes: readonly SkyriverDistrictArchetype[];
  readonly basins: readonly SkyriverDistrictBasin[];
  readonly warpPhases: readonly [number, number, number, number];
  readonly rasterSize: number;
  /** Primary RGBA8 weights raster (R=w0, G=w1, B=w2, A=w3 normalized 0..255). */
  readonly raster: Uint8Array<ArrayBuffer>;
  /** Auxiliary RGBA8 raster (R=w4, G=w5, B=borderProximity, A=trenchRatio). */
  readonly auxRaster: Uint8Array<ArrayBuffer>;
  readonly archetypeRaster: Uint8Array<ArrayBuffer>;
  readonly basinRaster: Uint8Array<ArrayBuffer>;
  readonly archetypeAreaShares: readonly number[];
}

const TAU = Math.PI * 2;
const WARP_FREQ_A = 0.00043;
const WARP_FREQ_B = 0.00079;
const WARP_FREQ_C = 0.00041;
const WARP_FREQ_D = 0.00083;

const LOOP_CENTROID: Readonly<{ x: number; z: number }> = (() => {
  const out: WarpOut = { x: 0, z: 0, heading: 0 };
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < 64; i += 1) {
    warpCanyon(0, (i * CANYON_LOOP_LENGTH_M) / 64, out);
    sx += out.x;
    sz += out.z;
  }
  return Object.freeze({ x: sx / 64, z: sz / 64 });
})();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function warpDistrictCoords(
  x: number,
  z: number,
  phases: readonly [number, number, number, number],
): [number, number] {
  const wx =
    x +
    640 * skyMath.sin(z * WARP_FREQ_A + phases[0]) +
    310 * skyMath.cos((x + z) * WARP_FREQ_B + phases[1]);
  const wz =
    z +
    640 * skyMath.sin(x * WARP_FREQ_C + phases[2]) +
    310 * skyMath.cos((x - z) * WARP_FREQ_D + phases[3]);
  return [wx, wz];
}

function evaluateBasinPair(
  wx: number,
  wz: number,
  basins: readonly SkyriverDistrictBasin[],
): {
  bestIdx: number;
  secondIdx: number;
  bestScore: number;
  secondScore: number;
} {
  let bestIdx = 0;
  let secondIdx = 1;
  let bestScore = Infinity;
  let secondScore = Infinity;

  for (let i = 0; i < basins.length; i += 1) {
    const b = basins[i]!;
    const dx = wx - b.centerX;
    const dz = wz - b.centerZ;
    const score = skyMath.sqrt(dx * dx + dz * dz) - b.powerBias;
    if (score < bestScore) {
      secondScore = bestScore;
      secondIdx = bestIdx;
      bestScore = score;
      bestIdx = i;
    } else if (score < secondScore) {
      secondScore = score;
      secondIdx = i;
    }
  }
  return { bestIdx, secondIdx, bestScore, secondScore };
}

const fieldCache = new Map<number, SkyriverCityDistrictField>();

function nextRange(rng: DeterministicRandom, min: number, max: number): number {
  return min + (rng.nextUint32() / 0x100000000) * (max - min);
}

/**
 * Derives the deterministic 6-archetype, 18-basin 2D district field and its 256 x 256 RGBA8 raster
 * for a city seed. Cached per normalized uint32 seed.
 */
export function deriveCityDistrictField(seed: number): SkyriverCityDistrictField {
  const normalizedSeed = seed >>> 0;
  const cached = fieldCache.get(normalizedSeed);
  if (cached !== undefined) return cached;

  const rng = new DeterministicRandom(normalizedSeed).fork('skyriver.districtField.v1');
  const warpPhases: readonly [number, number, number, number] = Object.freeze([
    nextRange(rng, 0, TAU),
    nextRange(rng, 0, TAU),
    nextRange(rng, 0, TAU),
    nextRange(rng, 0, TAU),
  ] as const);

  // Order all 6 archetypes along the 12.8 km loop so every tour crosses all 6 districts.
  const loopOrder = [0, 1, 2, 3, 4, 5];
  const warpOut: WarpOut = { x: 0, z: 0, heading: 0 };
  const rawBasins: {
    id: number;
    archetypeIndex: number;
    archetypeId: SkyriverDistrictArchetypeId;
    neighborhoodName: string;
    centerX: number;
    centerZ: number;
    powerBias: number;
    onTourLoop: boolean;
  }[] = [];

  for (let i = 0; i < 6; i += 1) {
    const archIdx = loopOrder[i]!;
    const arch = SKYRIVER_DISTRICT_ARCHETYPES[archIdx]!;
    const vCenter = ((i + 0.5) / 6) * CANYON_LOOP_LENGTH_M + nextRange(rng, -240, 240);
    const lateral = nextRange(rng, -220, 220);
    warpCanyon(lateral, vCenter, warpOut);
    rawBasins.push({
      id: rawBasins.length,
      archetypeIndex: archIdx,
      archetypeId: arch.id,
      neighborhoodName: arch.neighborhoodNames[0]!,
      centerX: warpOut.x,
      centerZ: warpOut.z,
      powerBias: 0,
      onTourLoop: true,
    });
  }

  // Deterministic permutation helper avoiding matching neighbors.
  const permuteSix = (offset: number): number[] => {
    const arr = [0, 1, 2, 3, 4, 5];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = rng.nextInt(0, i);
      const tmp = arr[i]!;
      arr[i] = arr[j]!;
      arr[j] = tmp;
    }
    if (offset > 0) {
      return arr.map((_, k) => arr[(k + offset) % 6]!);
    }
    return arr;
  };

  const midArchs = permuteSix(1);
  const midPhase = nextRange(rng, 0, TAU);
  for (let k = 0; k < 6; k += 1) {
    const archIdx = midArchs[k]!;
    const arch = SKYRIVER_DISTRICT_ARCHETYPES[archIdx]!;
    const theta = ((k + 0.5) / 6) * TAU + midPhase + nextRange(rng, -0.18, 0.18);
    const radius = nextRange(rng, 4700, 6100);
    rawBasins.push({
      id: rawBasins.length,
      archetypeIndex: archIdx,
      archetypeId: arch.id,
      neighborhoodName: arch.neighborhoodNames[1]!,
      centerX: LOOP_CENTROID.x + skyMath.sin(theta) * radius,
      centerZ: LOOP_CENTROID.z + skyMath.cos(theta) * radius,
      powerBias: 0,
      onTourLoop: false,
    });
  }

  const outerArchs = permuteSix(3);
  const outerPhase = midPhase + Math.PI / 6;
  for (let k = 0; k < 6; k += 1) {
    const archIdx = outerArchs[k]!;
    const arch = SKYRIVER_DISTRICT_ARCHETYPES[archIdx]!;
    const theta = (k / 6) * TAU + outerPhase + nextRange(rng, -0.16, 0.16);
    const radius = nextRange(rng, 8100, 9600);
    rawBasins.push({
      id: rawBasins.length,
      archetypeIndex: archIdx,
      archetypeId: arch.id,
      neighborhoodName: arch.neighborhoodNames[2]!,
      centerX: LOOP_CENTROID.x + skyMath.sin(theta) * radius,
      centerZ: LOOP_CENTROID.z + skyMath.cos(theta) * radius,
      powerBias: 0,
      onTourLoop: false,
    });
  }

  // Balance basin power biases on a coarse 48x48 grid so all 6 archetypes stay well above 8% area.
  const tuneGrid = 48;
  const tuneCounts = new Int32Array(6);
  const targetShare = 1 / 6;
  for (let iter = 0; iter < 8; iter += 1) {
    tuneCounts.fill(0);
    for (let gz = 0; gz < tuneGrid; gz += 1) {
      const z = -DISTRICT_FIELD_HALF_EXTENT_M + ((gz + 0.5) / tuneGrid) * DISTRICT_FIELD_SPAN_M;
      for (let gx = 0; gx < tuneGrid; gx += 1) {
        const x = -DISTRICT_FIELD_HALF_EXTENT_M + ((gx + 0.5) / tuneGrid) * DISTRICT_FIELD_SPAN_M;
        const [wx, wz] = warpDistrictCoords(x, z, warpPhases);
        const { bestIdx } = evaluateBasinPair(wx, wz, rawBasins);
        tuneCounts[rawBasins[bestIdx]!.archetypeIndex]! += 1;
      }
    }
    const total = tuneGrid * tuneGrid;
    for (let b = 0; b < rawBasins.length; b += 1) {
      const basin = rawBasins[b]!;
      const share = tuneCounts[basin.archetypeIndex]! / total;
      const err = targetShare - share;
      // Keep tour-loop basin biases bounded so all 6 stay anchored on the loop.
      const step = basin.onTourLoop ? err * 1200 : err * 3400;
      basin.powerBias = Math.max(-900, Math.min(1800, basin.powerBias + step));
    }
  }

  const basins: readonly SkyriverDistrictBasin[] = Object.freeze(
    rawBasins.map((b) => Object.freeze({ ...b })),
  );

  // Rasterize 256 x 256 domain.
  const size = DISTRICT_FIELD_RASTER_SIZE;
  const totalPixels = size * size;
  const raster = new Uint8Array(totalPixels * 4);
  const auxRaster = new Uint8Array(totalPixels * 4);
  const archetypeRaster = new Uint8Array(totalPixels);
  const basinRaster = new Uint8Array(totalPixels);
  const archetypeCounts = new Int32Array(6);
  const weightsScratch = new Float64Array(6);

  for (let pz = 0; pz < size; pz += 1) {
    const z = -DISTRICT_FIELD_HALF_EXTENT_M + ((pz + 0.5) / size) * DISTRICT_FIELD_SPAN_M;
    for (let px = 0; px < size; px += 1) {
      const x = -DISTRICT_FIELD_HALF_EXTENT_M + ((px + 0.5) / size) * DISTRICT_FIELD_SPAN_M;
      const [wx, wz] = warpDistrictCoords(x, z, warpPhases);
      const { bestIdx, secondIdx, bestScore, secondScore } = evaluateBasinPair(wx, wz, basins);

      const bestBasin = basins[bestIdx]!;
      const secondBasin = basins[secondIdx]!;
      const borderDistanceM = Math.max(0, (secondScore - bestScore) * 0.5);
      const t = smoothstep01(1 - borderDistanceM / (SKYRIVER_DISTRICT_BORDER_BLEND_M * 0.5));
      const secondaryWeight = 0.5 * t;
      const primaryWeight = 1 - secondaryWeight;

      weightsScratch.fill(0);
      weightsScratch[bestBasin.archetypeIndex]! += primaryWeight;
      weightsScratch[secondBasin.archetypeIndex]! += secondaryWeight;

      const idx = pz * size + px;
      const base4 = idx * 4;
      raster[base4] = Math.round(weightsScratch[0]! * 255);
      raster[base4 + 1] = Math.round(weightsScratch[1]! * 255);
      raster[base4 + 2] = Math.round(weightsScratch[2]! * 255);
      raster[base4 + 3] = Math.round(weightsScratch[3]! * 255);

      const archBest = SKYRIVER_DISTRICT_ARCHETYPES[bestBasin.archetypeIndex]!;
      const archSec = SKYRIVER_DISTRICT_ARCHETYPES[secondBasin.archetypeIndex]!;
      const trenchMix = archBest.trenchRatio * primaryWeight + archSec.trenchRatio * secondaryWeight;

      auxRaster[base4] = Math.round(weightsScratch[4]! * 255);
      auxRaster[base4 + 1] = Math.round(weightsScratch[5]! * 255);
      auxRaster[base4 + 2] = Math.round(clamp01(1 - borderDistanceM / SKYRIVER_DISTRICT_BORDER_BLEND_M) * 255);
      auxRaster[base4 + 3] = Math.round(clamp01(trenchMix) * 255);

      archetypeRaster[idx] = bestBasin.archetypeIndex;
      basinRaster[idx] = bestBasin.id;
      archetypeCounts[bestBasin.archetypeIndex]! += 1;
    }
  }

  const archetypeAreaShares = Object.freeze(
    Array.from({ length: 6 }, (_, i) => archetypeCounts[i]! / totalPixels),
  );

  const field: SkyriverCityDistrictField = Object.freeze({
    seed: normalizedSeed,
    archetypes: SKYRIVER_DISTRICT_ARCHETYPES,
    basins,
    warpPhases,
    rasterSize: size,
    raster,
    auxRaster,
    archetypeRaster,
    basinRaster,
    archetypeAreaShares,
  });
  fieldCache.set(normalizedSeed, field);
  return field;
}

/**
 * Exact continuous query of the 2D district field at any world `(x, z)` coordinate.
 */
export function queryDistrictFieldAt(
  field: SkyriverCityDistrictField,
  x: number,
  z: number,
): SkyriverDistrictQuery {
  const [wx, wz] = warpDistrictCoords(x, z, field.warpPhases);
  const { bestIdx, secondIdx, bestScore, secondScore } = evaluateBasinPair(wx, wz, field.basins);
  const bestBasin = field.basins[bestIdx]!;
  const secondBasin = field.basins[secondIdx]!;
  const archetype = field.archetypes[bestBasin.archetypeIndex]!;
  const borderDistanceM = Math.max(0, (secondScore - bestScore) * 0.5);
  const secondaryWeight = 0.5 * smoothstep01(1 - borderDistanceM / (SKYRIVER_DISTRICT_BORDER_BLEND_M * 0.5));
  const primaryWeight = 1 - secondaryWeight;

  const weights: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  weights[bestBasin.archetypeIndex] += primaryWeight;
  weights[secondBasin.archetypeIndex] += secondaryWeight;

  return {
    basinId: bestBasin.id,
    secondaryBasinId: secondBasin.id,
    archetypeIndex: bestBasin.archetypeIndex,
    secondaryArchetypeIndex: secondBasin.archetypeIndex,
    secondaryWeight,
    archetypeId: archetype.id,
    label: archetype.label,
    neighborhoodName: bestBasin.neighborhoodName,
    hue: archetype.hue,
    borderDistanceM,
    archetype,
    weights,
  };
}

/**
 * Samples the discrete pre-baked 256 x 256 raster cell at `(x, z)` (clamped to domain bounds),
 * or falls back to the continuous field query if exact basin weights are requested.
 */
export function sampleCityDistrictField(
  field: SkyriverCityDistrictField,
  x: number,
  z: number,
): SkyriverDistrictQuery {
  return queryDistrictFieldAt(field, x, z);
}

/** Reads nearest raster cell archetype index (`0..5`) directly from the 256 x 256 raster. */
export function sampleDistrictRasterArchetype(
  field: SkyriverCityDistrictField,
  x: number,
  z: number,
): number {
  const u = clamp01((x + DISTRICT_FIELD_HALF_EXTENT_M) / DISTRICT_FIELD_SPAN_M);
  const v = clamp01((z + DISTRICT_FIELD_HALF_EXTENT_M) / DISTRICT_FIELD_SPAN_M);
  const px = Math.min(field.rasterSize - 1, Math.floor(u * field.rasterSize));
  const pz = Math.min(field.rasterSize - 1, Math.floor(v * field.rasterSize));
  return field.archetypeRaster[pz * field.rasterSize + px]!;
}
