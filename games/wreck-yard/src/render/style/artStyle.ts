import { WORLD_SUN_DIRECTION } from '../viewConstants';

export type Hex = `#${string}`;

export type PaletteKey =
  | 'skyZenith'
  | 'skyBand'
  | 'skyLow'
  | 'haze'
  | 'skyline'
  | 'skylineFar'
  | 'signalOrange'
  | 'orangeShade'
  | 'concreteLit'
  | 'concreteShade'
  | 'floor'
  | 'teal'
  | 'mustard'
  | 'rust'
  | 'metal'
  | 'dangerRed'
  | 'waterDeep'
  | 'waterShallow'
  | 'waterFoam'
  | 'spark'
  | 'burnt'
  | 'glow'
  | 'ink';

export type ToonRamp = {
  /** N·L values where the band changes. Invariant: 0 < edges[0] < edges[1] < 1. */
  readonly edges: readonly [number, number];
  /** Position of the half-tone band between shade and lit. In (0, 1). */
  readonly halfLevel: number;
};

export type InkStyle = {
  readonly color: Hex;
  readonly widthPxAt1080: number; // scaled by drawingBufferHeight / 1080, minimum 1
  readonly depthThreshold: number;
  /** 1 - cos(bend angle) at which a crease line appears. */
  readonly normalThreshold: number;
  /** Line opacity over the shaded color, 0..1. */
  readonly opacity: number;
  readonly creaseFade: readonly [number, number]; // metres: full strength, zero strength
  readonly silhouetteFade: readonly [number, number]; // metres: silhouetteFade[1] < nearest skyline distance
  readonly emissiveLumaCutoff: number;
};

export type CavityStyle = {
  readonly strength: number;
  readonly bias: number;
  readonly width: number;
  readonly maxNeighborDistance: number;
  readonly fade: readonly [number, number];
};

export type PostStyle = {
  readonly ao: { readonly radius: number; readonly intensity: number; readonly bias: number; readonly fade: readonly [number, number]; readonly strength: number };
  /** Bloom gain for the 1/4-res glow (low) and the 5-level chain (high). */
  readonly bloom: { readonly threshold: number; readonly gainLow: number; readonly gainHigh: number };
  /** World-space grime amplitude (high tier): brightness varies by about ±this. */
  readonly grime: number;
  /** Display-space grade applied on every tier. */
  readonly grade: {
    readonly contrast: number;
    readonly saturation: number;
    readonly shadowTint: readonly [number, number, number];
    readonly highlightTint: readonly [number, number, number];
    readonly vignette: number;
  };
};

export type ArtStyle = {
  readonly palette: Readonly<Record<PaletteKey, Hex>>;
  readonly ramp: ToonRamp;
  readonly ink: InkStyle;
  readonly cavity: CavityStyle;
  readonly post: PostStyle;
  readonly keyDirection: readonly [number, number, number];
};

export const ART_STYLE: ArtStyle = {
  palette: {
    skyZenith: '#172530',
    skyBand: '#5a2f35',
    skyLow: '#d4502a',
    /** Distance haze. Darkens far geometry toward the dusk sky, not the bright horizon. */
    haze: '#3d3137',
    skyline: '#161d24',
    skylineFar: '#2b2a33',
    signalOrange: '#c87536',
    orangeShade: '#80442e',
    concreteLit: '#b2a18a',
    concreteShade: '#686963',
    floor: '#2f343a',
    teal: '#48766f',
    mustard: '#ba9148',
    rust: '#925039',
    metal: '#7d8c96',
    /** Fuel drums (sim/fuelDrum.ts): a muted red that reads as danger at dusk. */
    dangerRed: '#a8392c',
    waterDeep: '#184b55',
    waterShallow: '#397b7b',
    waterFoam: '#adc0b6',
    spark: '#fff1ca',
    /** Cold scorch (sim HEAT): near black with a warm cast, darker than ink. */
    burnt: '#1b1512',
    glow: '#ff812e',
    ink: '#18212b',
  },
  ramp: {
    // Keep clear of resting +Z (N·L ≈ 0.246) and +X (N·L ≈ 0.540) faces so small
    // tilts when pulling stacked crates never snap a lit face into hard shadow.
    edges: [0.04, 0.66],
    halfLevel: 140 / 255,
  },
  ink: {
    color: '#0f151c',
    widthPxAt1080: 1.5,
    depthThreshold: 0.0025,
    normalThreshold: 0.3,
    opacity: 0.92,
    creaseFade: [14, 34],
    silhouetteFade: [45, 95],
    emissiveLumaCutoff: 0.85,
  },
  cavity: {
    strength: 0.10,
    bias: 0.005,
    width: 0.030,
    maxNeighborDistance: 0.18,
    fade: [8, 22],
  },
  post: {
    ao: { radius: 1.1, intensity: 2.2, bias: 0.03, fade: [30, 60], strength: 1.0 },
    bloom: { threshold: 1.25, gainLow: 0.18, gainHigh: 0.12 },
    grime: 0.22,
    grade: {
      contrast: 1.1,
      saturation: 1.08,
      shadowTint: [0.93, 0.97, 1.07],
      highlightTint: [1.05, 1.0, 0.92],
      vignette: 0.35,
    },
  },
  keyDirection: WORLD_SUN_DIRECTION,
};

const KEY_LIGHT_DISTANCE = 40;

export const KEY_LIGHT_POSITION: readonly [number, number, number] = [
  ART_STYLE.keyDirection[0] * KEY_LIGHT_DISTANCE,
  ART_STYLE.keyDirection[1] * KEY_LIGHT_DISTANCE,
  ART_STYLE.keyDirection[2] * KEY_LIGHT_DISTANCE,
];

/**
 * Shared linear irradiance values for the yard's dual-hemisphere sky/ground
 * rig and the custom voxel shader.
 */
export const YARD_LIGHTING = {
  ambientFloor: [0.025, 0.025, 0.025] as const,
  sky: [0.30, 0.38, 0.50] as const,       // Cool blue-slate sky fill
  ground: [0.12, 0.095, 0.075] as const,  // Warm dirt/concrete bounce
  sun: [0.68, 0.52, 0.31] as const,       // Warm afternoon sun
} as const;
