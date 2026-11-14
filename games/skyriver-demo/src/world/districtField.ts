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

/** Which side of the stage below a stage sits on. */
export type SkyriverStageOffset = 'centre' | 'corner' | 'street-edge';

/** One vertical stage of a building form, listed bottom to top. */
export interface SkyriverFormStage {
  /** Share of the total building height. The shares of a form sum to 1. */
  readonly heightShare: number;
  /**
   * Footprint scale range against the stage below. The first stage uses the lot footprint.
   * A value above 1 is a deck that overhangs the stage below.
   */
  readonly footprint: readonly [number, number];
  readonly offset: SkyriverStageOffset;
  /** 1 = one box. 2 = two boxes side by side with a gap (twin shafts, stacks). */
  readonly split: 1 | 2;
}

/** One building form of a district. Each district lists at least three forms. */
export interface SkyriverBuildingForm {
  readonly id: string;
  /** Relative chance of this form inside its district. */
  readonly weight: number;
  /** Total height range of the building, metres. */
  readonly heightM: readonly [number, number];
  /** Stages, listed bottom to top. */
  readonly stages: readonly SkyriverFormStage[];
  /** Packed 0xRRGGBB wall tints for this form. */
  readonly tints: readonly number[];
}

/** The plain data that later generators read for one district. */
export interface SkyriverDistrictKit {
  readonly parcel: {
    /** Lots along one side of a 640 m macro cell. */
    readonly lotsPerCellSide: 1 | 2 | 3 | 4;
    /** Width of the street that bounds a macro cell, metres. */
    readonly streetWidthM: number;
    /** Width of the alley between two lots, metres. */
    readonly alleyWidthM: number;
    /** Share of the lot that the building footprint covers. The width and depth draw separately. */
    readonly coverage: readonly [number, number];
    /** Share of lots that are turned off the grid. */
    readonly yawShare: number;
  };
  readonly massing: readonly SkyriverBuildingForm[];
  readonly ground: {
    /** Height of the ground deck top, metres. */
    readonly groundDeckY: number;
    /** Floor of the designated trench inside this district, metres. */
    readonly trenchFloorY: number;
    /** Width of the canal trench band, as a share of the district. */
    readonly trenchRatio: number;
    /** Packed 0xRRGGBB tint of the ground deck. */
    readonly deckTint: number;
    /** Distance between street lamps, metres. */
    readonly lampSpacingM: number;
    readonly lampShade: SkyriverWindowShade;
  };
  readonly street: {
    readonly signDensity: number;
    readonly signShades: readonly SkyriverWindowShade[];
    readonly shopfrontDensity: number;
    readonly terraceDensity: number;
    readonly terracePurpose: SkyriverTerracePurposeId;
    readonly searchlightDensity: number;
  };
  readonly air: {
    readonly dominantShade: SkyriverWindowShade;
    readonly windowShades: SkyriverDistrictWindowShades;
    readonly fogTintRgb: readonly [number, number, number];
    readonly fogDeckGain: number;
    readonly smogScale: number;
  };
}

export interface SkyriverDistrictArchetype {
  readonly index: number;
  readonly id: SkyriverDistrictArchetypeId;
  readonly label: string;
  readonly hue: SkyriverDistrictHue;
  readonly neighborhoodNames: readonly [string, string, string];
  readonly kit: SkyriverDistrictKit;
}

const KIT_HEIGHT_SHARE_TOLERANCE = 1e-9;
const KIT_HEIGHT_MIN_M = 20;
const KIT_FOOTPRINT_MIN = 0.15;
const KIT_FOOTPRINT_MAX = 1.6;
const KIT_COVERAGE_MIN = 0.3;
const KIT_STAGE_MAX = 7;
const KIT_FORM_MIN = 3;
const KIT_FOG_MIN = 0.5;
const KIT_FOG_MAX = 1.5;
const KIT_LOTS_PER_SIDE: readonly number[] = [1, 2, 3, 4];

/**
 * Checks one district kit and throws at the first broken rule. The error name holds the district
 * id, and the form id when the rule is about one form.
 */
export function assertDistrictKit(kit: SkyriverDistrictKit, id: string): void {
  if (!KIT_LOTS_PER_SIDE.includes(kit.parcel.lotsPerCellSide)) throw new Error(`SKYRIVER_DISTRICT_KIT_LOTS:${id}`);
  if (!(kit.parcel.streetWidthM > 0)) throw new Error(`SKYRIVER_DISTRICT_KIT_STREET_WIDTH:${id}`);
  if (!(kit.parcel.alleyWidthM >= 0)) throw new Error(`SKYRIVER_DISTRICT_KIT_ALLEY_WIDTH:${id}`);
  if (!(kit.parcel.yawShare >= 0 && kit.parcel.yawShare <= 1)) throw new Error(`SKYRIVER_DISTRICT_KIT_YAW_SHARE:${id}`);
  const { groundDeckY, trenchFloorY, trenchRatio } = kit.ground;
  if (!(Number.isFinite(groundDeckY) && Number.isFinite(trenchFloorY) && trenchFloorY < groundDeckY)) {
    throw new Error(`SKYRIVER_DISTRICT_KIT_GROUND_Y:${id}`);
  }
  if (!(trenchRatio >= 0 && trenchRatio <= 1)) throw new Error(`SKYRIVER_DISTRICT_KIT_TRENCH_RATIO:${id}`);
  if (kit.massing.length < KIT_FORM_MIN) throw new Error(`SKYRIVER_DISTRICT_KIT_FORM_COUNT:${id}`);
  for (const form of kit.massing) {
    const name = `${id}:${form.id}`;
    if (!(form.weight > 0)) throw new Error(`SKYRIVER_DISTRICT_KIT_WEIGHT:${name}`);
    if (form.stages.length < 1 || form.stages.length > KIT_STAGE_MAX) {
      throw new Error(`SKYRIVER_DISTRICT_KIT_STAGE_COUNT:${name}`);
    }
    const shareSum = form.stages.reduce((sum, stage) => sum + stage.heightShare, 0);
    if (!(Math.abs(shareSum - 1) <= KIT_HEIGHT_SHARE_TOLERANCE)) {
      throw new Error(`SKYRIVER_DISTRICT_KIT_HEIGHT_SHARE:${name}`);
    }
    const [minH, maxH] = form.heightM;
    if (!(minH >= KIT_HEIGHT_MIN_M && minH <= maxH)) throw new Error(`SKYRIVER_DISTRICT_KIT_HEIGHT_RANGE:${name}`);
    for (const stage of form.stages) {
      const [minF, maxF] = stage.footprint;
      if (!(minF >= KIT_FOOTPRINT_MIN && minF <= maxF && maxF <= KIT_FOOTPRINT_MAX)) {
        throw new Error(`SKYRIVER_DISTRICT_KIT_FOOTPRINT_RANGE:${name}`);
      }
    }
    if (form.tints.length === 0) throw new Error(`SKYRIVER_DISTRICT_KIT_TINTS:${name}`);
  }
  const [minC, maxC] = kit.parcel.coverage;
  if (!(minC >= KIT_COVERAGE_MIN && minC <= maxC && maxC <= 1)) throw new Error(`SKYRIVER_DISTRICT_KIT_COVERAGE:${id}`);
  const shades = kit.air.windowShades;
  if (new Set(shades).size !== shades.length) throw new Error(`SKYRIVER_DISTRICT_KIT_WINDOW_SHADES_REPEATED:${id}`);
  if (!shades.includes(kit.air.dominantShade)) throw new Error(`SKYRIVER_DISTRICT_KIT_DOMINANT_SHADE:${id}`);
  for (const component of kit.air.fogTintRgb) {
    if (!(component >= KIT_FOG_MIN && component <= KIT_FOG_MAX)) throw new Error(`SKYRIVER_DISTRICT_KIT_FOG_TINT:${id}`);
  }
}

/** Weighted mean of the forms' mid heights, metres. */
export function districtKitMeanHeightM(kit: SkyriverDistrictKit): number {
  let sum = 0;
  let weights = 0;
  for (const form of kit.massing) {
    sum += form.weight * (form.heightM[0] + form.heightM[1]) * 0.5;
    weights += form.weight;
  }
  return sum / weights;
}

/** Weighted mean of the forms' stage counts. A split-2 stage counts once. */
export function districtKitMeanStageCount(kit: SkyriverDistrictKit): number {
  let sum = 0;
  let weights = 0;
  for (const form of kit.massing) {
    sum += form.weight * form.stages.length;
    weights += form.weight;
  }
  return sum / weights;
}

const NEON_MARKET_KIT: SkyriverDistrictKit = {
  parcel: { lotsPerCellSide: 4, streetWidthM: 42, alleyWidthM: 14, coverage: [0.8, 0.95], yawShare: 0 },
  massing: [
    {
      id: 'stacked-shop',
      weight: 6,
      heightM: [40, 110],
      stages: [
        { heightShare: 0.5, footprint: [0.8, 0.95], offset: 'corner', split: 1 },
        { heightShare: 0.3125, footprint: [0.8, 0.95], offset: 'street-edge', split: 1 },
        { heightShare: 0.1875, footprint: [0.8, 0.95], offset: 'corner', split: 1 },
      ],
      tints: [0x3a3242, 0x4b384d, 0x2c3440, 0x5c3954, 0x3f4350],
    },
    {
      id: 'bazaar-slab',
      weight: 3,
      heightM: [30, 60],
      stages: [{ heightShare: 1, footprint: [1, 1], offset: 'centre', split: 1 }],
      tints: [0x41263c, 0x352339, 0x4a2b44, 0x2f2236],
    },
    {
      id: 'sign-tower',
      weight: 1,
      heightM: [120, 260],
      stages: [
        { heightShare: 0.125, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.8125, footprint: [0.3, 0.45], offset: 'centre', split: 1 },
        { heightShare: 0.0625, footprint: [1.1, 1.3], offset: 'centre', split: 1 },
      ],
      tints: [0x3d2a46, 0x2f2a44, 0x4c3050, 0x352640],
    },
  ],
  ground: { groundDeckY: -12, trenchFloorY: -260, trenchRatio: 0.04, deckTint: 0x241a26, lampSpacingM: 28, lampShade: 'magenta' },
  street: {
    signDensity: 1.7,
    signShades: ['magenta', 'rose', 'crimson', 'cyan'],
    shopfrontDensity: 0.86,
    terraceDensity: 1.15,
    terracePurpose: 'night-market',
    searchlightDensity: 0.7,
  },
  air: {
    dominantShade: 'magenta',
    windowShades: ['magenta', 'rose', 'crimson', 'cyan'] as const,
    fogTintRgb: [1.14, 0.86, 1.08] as const,
    fogDeckGain: 0.58,
    smogScale: 1.15,
  },
};

const SPIRE_CORE_KIT: SkyriverDistrictKit = {
  parcel: { lotsPerCellSide: 2, streetWidthM: 96, alleyWidthM: 26, coverage: [0.45, 0.55], yawShare: 0.18 },
  massing: [
    {
      id: 'needle',
      weight: 3,
      heightM: [700, 2300],
      stages: [
        { heightShare: 0.09375, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.3125, footprint: [0.72, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.25, footprint: [0.72, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.21875, footprint: [0.72, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.125, footprint: [0.25, 0.4], offset: 'centre', split: 1 },
      ],
      tints: [0x738290, 0x8795a2, 0x5f6d7b, 0x99a6b2, 0x53606e],
    },
    {
      id: 'twin-shaft',
      weight: 2,
      heightM: [500, 1400],
      stages: [
        { heightShare: 0.0625, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.8125, footprint: [0.7, 0.85], offset: 'centre', split: 2 },
        { heightShare: 0.125, footprint: [0.55, 0.7], offset: 'centre', split: 1 },
      ],
      tints: [0x6e7f92, 0x5d6e82, 0x7e8fa3, 0x506072],
    },
    {
      id: 'blade',
      weight: 1,
      heightM: [400, 1000],
      stages: [
        { heightShare: 0.125, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.875, footprint: [0.35, 0.5], offset: 'street-edge', split: 1 },
      ],
      tints: [0x65788c, 0x55687b, 0x748a9e, 0x4a5c6e],
    },
  ],
  ground: { groundDeckY: 22, trenchFloorY: -360, trenchRatio: 0.02, deckTint: 0x282f38, lampSpacingM: 64, lampShade: 'ice-pale' },
  street: {
    signDensity: 0.9,
    signShades: ['ice-pale', 'azure'],
    shopfrontDensity: 0.36,
    terraceDensity: 1.0,
    terracePurpose: 'executive-lookout',
    searchlightDensity: 1.25,
  },
  air: {
    dominantShade: 'ice-pale',
    windowShades: ['ice-pale', 'ice-steel', 'azure', 'sodium'] as const,
    fogTintRgb: [0.84, 1.02, 1.18] as const,
    fogDeckGain: 0.38,
    smogScale: 0.72,
  },
};

const FOUNDRY_DOCKS_KIT: SkyriverDistrictKit = {
  parcel: { lotsPerCellSide: 2, streetWidthM: 76, alleyWidthM: 23, coverage: [0.85, 0.95], yawShare: 0 },
  massing: [
    {
      id: 'shed',
      weight: 4,
      heightM: [30, 70],
      stages: [
        { heightShare: 0.90625, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.09375, footprint: [0.55, 0.7], offset: 'centre', split: 1 },
      ],
      tints: [0x4e433a, 0x5f4e40, 0x3f3934, 0x6b5642, 0x45494d],
    },
    {
      id: 'stack-block',
      weight: 2,
      heightM: [90, 260],
      stages: [
        { heightShare: 0.375, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.625, footprint: [0.18, 0.28], offset: 'centre', split: 2 },
      ],
      tints: [0x5a4a3e, 0x4a3d34, 0x66554a, 0x3d332b],
    },
    {
      id: 'gantry-tower',
      weight: 2,
      heightM: [140, 480],
      stages: [
        { heightShare: 0.5, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.3125, footprint: [0.4, 0.55], offset: 'centre', split: 1 },
        { heightShare: 0.0625, footprint: [1.3, 1.6], offset: 'centre', split: 1 },
        { heightShare: 0.125, footprint: [0.35, 0.5], offset: 'centre', split: 1 },
      ],
      tints: [0x463b35, 0x574940, 0x372f2a, 0x66543f],
    },
  ],
  ground: { groundDeckY: -320, trenchFloorY: -950, trenchRatio: 0.38, deckTint: 0x24201c, lampSpacingM: 40, lampShade: 'sodium' },
  street: {
    signDensity: 0.72,
    signShades: ['sodium', 'amber'],
    shopfrontDensity: 0.48,
    terraceDensity: 0.9,
    terracePurpose: 'foundry-catwalk',
    searchlightDensity: 1.1,
  },
  air: {
    dominantShade: 'sodium',
    windowShades: ['sodium', 'amber', 'sand-pale', 'violet'] as const,
    fogTintRgb: [1.22, 0.96, 0.74] as const,
    fogDeckGain: 0.72,
    smogScale: 1.55,
  },
};

const VELVET_TERRACES_KIT: SkyriverDistrictKit = {
  parcel: { lotsPerCellSide: 3, streetWidthM: 64, alleyWidthM: 18, coverage: [0.8, 0.92], yawShare: 0 },
  massing: [
    {
      id: 'ziggurat',
      weight: 4,
      heightM: [100, 320],
      stages: [
        { heightShare: 0.34375, footprint: [0.78, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.25, footprint: [0.78, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.1875, footprint: [0.78, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.125, footprint: [0.78, 0.86], offset: 'centre', split: 1 },
        { heightShare: 0.09375, footprint: [0.78, 0.86], offset: 'centre', split: 1 },
      ],
      tints: [0x543e49, 0x684856, 0x44363f, 0x76505e, 0x4c4752],
    },
    {
      id: 'terrace-slab',
      weight: 2,
      heightM: [80, 220],
      stages: [
        { heightShare: 0.25, footprint: [0.7, 0.85], offset: 'street-edge', split: 1 },
        { heightShare: 0.25, footprint: [0.7, 0.85], offset: 'street-edge', split: 1 },
        { heightShare: 0.25, footprint: [0.7, 0.85], offset: 'street-edge', split: 1 },
        { heightShare: 0.25, footprint: [0.7, 0.85], offset: 'street-edge', split: 1 },
      ],
      tints: [0x5b4450, 0x4a3742, 0x6e5260, 0x3f2f38],
    },
    {
      id: 'club-tower',
      weight: 2,
      heightM: [240, 600],
      stages: [
        { heightShare: 0.25, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.6875, footprint: [0.5, 0.65], offset: 'centre', split: 1 },
        { heightShare: 0.0625, footprint: [1.15, 1.35], offset: 'centre', split: 1 },
      ],
      tints: [0x5e4253, 0x4f3445, 0x6c4a5e, 0x3b2a3a],
    },
  ],
  ground: { groundDeckY: 8, trenchFloorY: -220, trenchRatio: 0.03, deckTint: 0x241c23, lampSpacingM: 32, lampShade: 'rose' },
  street: {
    signDensity: 1.35,
    signShades: ['crimson', 'rose', 'violet', 'amber'],
    shopfrontDensity: 0.62,
    terraceDensity: 2.2,
    terracePurpose: 'club',
    searchlightDensity: 0.95,
  },
  air: {
    dominantShade: 'crimson',
    windowShades: ['crimson', 'rose', 'violet', 'amber'] as const,
    fogTintRgb: [1.18, 0.88, 0.96] as const,
    fogDeckGain: 0.5,
    smogScale: 1.05,
  },
};

const CIVIC_ARCOLOGY_KIT: SkyriverDistrictKit = {
  parcel: { lotsPerCellSide: 1, streetWidthM: 84, alleyWidthM: 0, coverage: [0.7, 0.85], yawShare: 0 },
  massing: [
    {
      id: 'arcology',
      weight: 4,
      heightM: [400, 720],
      stages: [
        { heightShare: 0.375, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.4375, footprint: [0.7, 0.8], offset: 'centre', split: 1 },
        { heightShare: 0.1875, footprint: [0.35, 0.45], offset: 'centre', split: 1 },
      ],
      tints: [0x7b7871, 0x8d887e, 0x686661, 0x9c9589, 0x595b5c],
    },
    {
      id: 'colonnade-block',
      weight: 2,
      heightM: [160, 320],
      stages: [
        { heightShare: 0.9375, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.0625, footprint: [1.04, 1.1], offset: 'centre', split: 1 },
      ],
      tints: [0x6a6761, 0x7a766f, 0x5a5854, 0x8a8377],
    },
    {
      id: 'pylon',
      weight: 2,
      heightM: [300, 600],
      stages: [
        { heightShare: 0.25, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.6875, footprint: [0.55, 0.7], offset: 'centre', split: 2 },
        { heightShare: 0.0625, footprint: [0.4, 0.55], offset: 'centre', split: 1 },
      ],
      tints: [0x6f6b63, 0x5f5b54, 0x7d786e, 0x4f4c46],
    },
  ],
  ground: { groundDeckY: 0, trenchFloorY: -260, trenchRatio: 0.02, deckTint: 0x2d2c28, lampSpacingM: 48, lampShade: 'gold' },
  street: {
    signDensity: 0.85,
    signShades: ['amber', 'gold'],
    shopfrontDensity: 0.52,
    terraceDensity: 1.15,
    terracePurpose: 'civic-plaza',
    searchlightDensity: 1.8,
  },
  air: {
    dominantShade: 'amber',
    windowShades: ['amber', 'gold', 'sand-pale', 'cyan'] as const,
    fogTintRgb: [1.08, 1.0, 0.9] as const,
    fogDeckGain: 0.42,
    smogScale: 0.82,
  },
};

const SKY_GARDENS_KIT: SkyriverDistrictKit = {
  parcel: { lotsPerCellSide: 3, streetWidthM: 70, alleyWidthM: 18, coverage: [0.45, 0.55], yawShare: 0.1 },
  massing: [
    {
      id: 'garden-tower',
      weight: 4,
      heightM: [400, 1100],
      stages: [
        { heightShare: 0.125, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.375, footprint: [0.5, 0.62], offset: 'centre', split: 1 },
        { heightShare: 0.046875, footprint: [1.35, 1.6], offset: 'street-edge', split: 1 },
        { heightShare: 0.359375, footprint: [0.55, 0.7], offset: 'centre', split: 1 },
        { heightShare: 0.03125, footprint: [1.25, 1.45], offset: 'street-edge', split: 1 },
        { heightShare: 0.0625, footprint: [0.35, 0.5], offset: 'centre', split: 1 },
      ],
      tints: [0x586960, 0x6a7c70, 0x485850, 0x7b8c7d, 0x515f59],
    },
    {
      id: 'conservatory',
      weight: 2,
      heightM: [40, 90],
      stages: [
        { heightShare: 0.75, footprint: [1, 1], offset: 'centre', split: 1 },
        { heightShare: 0.25, footprint: [0.8, 0.9], offset: 'centre', split: 1 },
      ],
      tints: [0x6b8a74, 0x5f7f6a, 0x7a9b84, 0x557364],
    },
    {
      id: 'vine-slab',
      weight: 2,
      heightM: [220, 520],
      stages: [
        { heightShare: 0.375, footprint: [0.45, 0.6], offset: 'street-edge', split: 1 },
        { heightShare: 0.375, footprint: [0.45, 0.6], offset: 'street-edge', split: 1 },
        { heightShare: 0.25, footprint: [0.45, 0.6], offset: 'street-edge', split: 1 },
      ],
      tints: [0x4f6b59, 0x42594b, 0x5d7a64, 0x3a4f41],
    },
  ],
  ground: { groundDeckY: 14, trenchFloorY: -180, trenchRatio: 0.14, deckTint: 0x1d2823, lampSpacingM: 36, lampShade: 'emerald' },
  street: {
    signDensity: 0.78,
    signShades: ['emerald', 'jade', 'chartreuse'],
    shopfrontDensity: 0.58,
    terraceDensity: 1.65,
    terracePurpose: 'sky-garden',
    searchlightDensity: 0.85,
  },
  air: {
    dominantShade: 'emerald',
    windowShades: ['emerald', 'jade', 'chartreuse', 'sand-pale'] as const,
    fogTintRgb: [0.84, 1.12, 0.94] as const,
    fogDeckGain: 0.44,
    smogScale: 0.92,
  },
};

export const SKYRIVER_DISTRICT_ARCHETYPES: readonly SkyriverDistrictArchetype[] = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'neon-market',
    label: 'Neon Market',
    hue: 'magenta' as const,
    neighborhoodNames: Object.freeze(['Kowloon Arcade', 'Lantern Alley', 'Chroma Bazaar'] as const),
    kit: NEON_MARKET_KIT,
  }),
  Object.freeze({
    index: 1,
    id: 'spire-core',
    label: 'Spire Core',
    hue: 'cyan' as const,
    neighborhoodNames: Object.freeze(['Apex Plaza', 'Stratosphere Crown', 'Cobalt Needle'] as const),
    kit: SPIRE_CORE_KIT,
  }),
  Object.freeze({
    index: 2,
    id: 'foundry-docks',
    label: 'Foundry Docks',
    hue: 'amber' as const,
    neighborhoodNames: Object.freeze(['Furnace Quays', 'Gantry Basin', 'Slag Canal'] as const),
    kit: FOUNDRY_DOCKS_KIT,
  }),
  Object.freeze({
    index: 3,
    id: 'velvet-terraces',
    label: 'Velvet Terraces',
    hue: 'magenta' as const,
    neighborhoodNames: Object.freeze(['Velvet Promenade', 'Crimson Amphitheater', 'TwilightSteps'] as const),
    kit: VELVET_TERRACES_KIT,
  }),
  Object.freeze({
    index: 4,
    id: 'civic-arcology',
    label: 'Civic Arcology',
    hue: 'amber' as const,
    neighborhoodNames: Object.freeze(['Tribunal Concourse', 'Ziggurat Mile', 'Pylon Forum'] as const),
    kit: CIVIC_ARCOLOGY_KIT,
  }),
  Object.freeze({
    index: 5,
    id: 'sky-gardens',
    label: 'Sky Gardens',
    hue: 'emerald' as const,
    neighborhoodNames: Object.freeze(['Botanical Decks', 'Emerald Canals', 'Sunlit Conservatory'] as const),
    kit: SKY_GARDENS_KIT,
  }),
]);

// A broken kit stops the module load here, before any generator reads it.
for (const archetype of SKYRIVER_DISTRICT_ARCHETYPES) {
  assertDistrictKit(archetype.kit, archetype.id);
}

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
      const trenchMix = archBest.kit.ground.trenchRatio * primaryWeight + archSec.kit.ground.trenchRatio * secondaryWeight;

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
