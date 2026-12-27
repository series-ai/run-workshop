import { trafficMath as Math } from '../world/trafficMath';
/**
 * @file trafficWebs.ts — the city traffic webs (T4 / R4 / D6): seeded closed 3-D routes spread over
 * the whole declared flight volume, each one certified clear of the complete authoritative box set.
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * Every GPU city car used to fly the 12.8 km tour backbone. `deriveImpostorCar` remapped the whole
 * world-space ring cohort onto the eight canyon streams, so the S2 volume outside the tour corridor
 * held no traffic at all: fixed cameras 3 km from the tour read zero sources at low, middle, and
 * high altitude. The tour corridor is 680 m wide and the declared volume is 22.3 x 12.8 x 22.3 km.
 * The missing traffic is a distribution fault, not a population fault, so this module supplies the
 * one thing the canyon model cannot: routes that exist away from the loop.
 *
 * WHAT A WEB IS
 * -------------
 * One web is a closed analytic curve in world space. Geometry routes use an inclined ellipse.
 * Open-air routes also have a second harmonic and a fork that leaves and joins the main line. The curve is
 * periodic in its own arc fraction `u`, so motion is continuous and the seam at u = 0 is exact. The
 * fork uses the same quintic ramp the canyon streams use (zero first and second derivative at both
 * ends), so a branch never kinks and both ends of its support rejoin the main line exactly.
 *
 * PHYSICAL CLEARANCE IS A WHOLE-CURVE PROPERTY
 * --------------------------------------------
 * A curve is accepted only when a conservative envelope of the *complete* curve clears every one of
 * the authoritative collision boxes. The envelope is the union of `TRAFFIC_WEB_SEGMENTS` arc
 * envelopes; each one bounds the continuous arc over its own interval with exact trigonometric
 * interval arithmetic (`trigRange`), never by sampling centres, and always carries the fork delta
 * and the source reach. `trafficWebTube` hands the same envelopes to `certifyTrafficRoutes`, so the
 * renderer's route certificate accounts for every web arc against the full owner set.
 *
 * SIZE CLASSES
 * ------------
 * One curve shape cannot reach every free space in the city. A sweeping 800 m loop only fits the
 * open air above and beside the towers; the tower forest and the clear slab under it are narrow
 * vertical gaps, so a loop that reaches them must be slim and tall, carry a compact car at a fixed
 * physical scale, and be certified with that class's own source reach instead of the broad cohort's
 * ceiling. Each class therefore declares its own radius, vertical travel, per-car spread, car
 * profile, scale, speed band and reach, and every stratum of the volume is searched once per class.
 * Browser capture evidence drove this: a view inside the forest held hundreds of sources at
 * 1,500-3,000 m and not one lit pixel, because every one of them stood behind a tower.
 *
 * THE PACKED RECORD AND ITS TEXTURE
 * ---------------------------------
 * One curve is five RGBA texels (`TRAFFIC_WEB_CURVE_FLOATS` floats). The texture packs
 * `TRAFFIC_WEB_CURVES_PER_ROW` curves into each row, so its width is fixed and its height grows by
 * one row per 64 curves: a tall 4 x N texture would pass the WebGL 2 minimum extent and then fail on
 * a device with a 4,096 limit, and 32 curves a row would reach 2,048 rows at this route count. `trafficWebRecordOffset` is the one place that maps a curve id to its
 * floats, and the shader repeats exactly that arithmetic.
 *
 * Pure, GL-free and node-testable. The packed `data` array is exactly what the vertex shader reads
 * from its web data texture, and `evaluateTrafficWebPose` is the CPU mirror of that shader branch:
 * both read the same Float32 values, so the two agree by construction. Keep them in step.
 */
import { SKYRIVER_FLIGHT_BOUNDS } from '../world/flightBounds';
import { SKYRIVER_COMPONENT_TOWER } from '../world/componentKind';
import { deriveUrbanMasses } from '../world/urbanMasses';
import {
  deriveTrafficCorridorObstacles,
  trafficTubeBlocker,
  trigRange,
  type TrafficCorridorObstacles,
  type TrafficRouteTube,
} from './trafficBlockClearance';

const TAU = Math.PI * 2;

/** The declared S2 volume the webs fill. The extent is fixed; this module only reads it. */
export const TRAFFIC_WEB_BOUNDS = SKYRIVER_FLIGHT_BOUNDS;

/**
 * Strata of the declared volume. Candidate routes are searched one stratum at a time and the model
 * order visits every stratum before it returns to one, so any prefix of the population — the Low
 * tier draws a prefix — is spread over the whole box instead of over the first cells.
 */
export const TRAFFIC_WEB_CELLS_X = 10;
export const TRAFFIC_WEB_CELLS_Y = 8;
export const TRAFFIC_WEB_CELLS_Z = 10;
export const TRAFFIC_WEB_CELL_COUNT = TRAFFIC_WEB_CELLS_X * TRAFFIC_WEB_CELLS_Y * TRAFFIC_WEB_CELLS_Z;
/**
 * One route size class.
 *
 * A `strata` class is searched once per stratum of the declared volume. A `geometry` class is
 * derived from the collision geometry instead: it hugs the side faces of the real towers, which is
 * where the free space in a tower forest actually is. Grid sampling cannot find those slots — they
 * are tens of metres wide inside strata kilometres across — and a camera standing inside the forest
 * sees only its own slot, so without them a view there holds no traffic at all however many distant
 * sources are in range.
 */
export interface TrafficWebClass {
  readonly source: 'strata' | 'geometry';
  /** Geometry classes only: which part of a city mass the route is anchored to. */
  readonly anchor?: 'face' | 'under';
  readonly name: string;
  /** Horizontal radius ceiling, metres. `null` takes `spanShare` of the stratum's own span. */
  readonly radiusM: number | null;
  readonly spanShare: number;
  /** Vertical amplitude, metres. `null` takes `verticalShare` of the horizontal radius. */
  readonly verticalM: readonly [number, number] | null;
  readonly verticalShare: readonly [number, number];
  /** Per-car offset around the centreline, metres per axis. */
  readonly spreadM: number;
  /** Fixed car profile and physical scale, or `null` for the seeded appearance. */
  readonly profile: number | null;
  readonly scale: number | null;
  /**
   * Declared ceiling on one source's own reach, metres: the larger of its hull box and its two lamp
   * boxes at the class scale. traffic.ts fails loudly if an uploaded source of the class exceeds it.
   */
  readonly maxSourceReachM: number;
  readonly speedMps: readonly [number, number];
  /**
   * Cars this class carries per route, relative to the other classes.
   *
   * A sweeping route is kilometres long and has to read as a stream, so it carries more cars. A
   * geometry route holds one pocket of free air, and one car already lights that pocket, so it
   * carries one. Every authored route receives its first car before any route receives a second
   * (`slotCurves`), so no route is ever dark, and spare cars go to the long routes.
   */
  readonly carWeight: number;
  /** Geometry classes only: how far out from a tower face the slot search may march, metres. */
  readonly faceSearchM?: number;
  /**
   * Geometry classes only: the ladders a run is tried with, largest first. `along` follows the face,
   * `across` is the thin axis that has to fit the gap beside it, and `vertical` is the climb. The
   * long entries cover a stretch of a facade with one route; the short entries are what fits a small
   * pocket, whose legal cube half-width is tens of metres, and a route that cannot shrink to that
   * simply leaves such a pocket empty.
   */
  readonly alongLadderM?: readonly number[];
  readonly acrossLadderM?: readonly number[];
  /** Geometry classes only: vertical amplitudes tried for a slot, largest first. */
  readonly verticalLadderM?: readonly number[];
  /** Geometry classes only: lateral sample pitch along a tower face, metres. */
  readonly facePitchM?: number;
  readonly faceSampleMax?: number;
  /**
   * Geometry classes only: the ceiling on one stratum's routes. The spatial sub-cell cap is what
   * actually sets the density, so this is only a bound; set it low and the dense districts starve,
   * because the towers that come first in the box order take the whole allowance.
   */
  readonly rounds?: number;
  /** Geometry classes only: the sub-cell pitch and cap that spread routes across a district. */
  readonly subCellM?: number;
  readonly subCellLimit?: number;
  /**
   * Geometry classes only: the smallest face that carries a route. Podiums, ledges and trims bound
   * the small pockets a camera can stand in, so the filter admits them: with towers only, a view
   * from inside such a pocket has no route on any surface it can see.
   */
  readonly minTowerHeightM?: number;
  readonly minTowerFootprintM?: number;
}

/**
 * The compact car: the smallest of the six profiles on hull, lamp and lamp-box reach (van, 3.168 m
 * hull and 3.397 m lamp box per unit scale), at the lowest physical scale the swarm uses. A narrow
 * class carries only this car, so its certified envelope is a third of the broad cohort's.
 */
export const TRAFFIC_WEB_COMPACT_PROFILE = 3;
export const TRAFFIC_WEB_COMPACT_SCALE = 1.5;
/** Hull 3.168 and lamp box 3.397 per unit scale, times 1.5, plus the 0.05 lamp depth. */
export const TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M = 5.2;

export const TRAFFIC_WEB_CLASSES: readonly TrafficWebClass[] = Object.freeze([
  // Open air: long sweeping routes that read as city-wide streams.
  Object.freeze({ source: 'strata' as const, name: 'sweep', carWeight: 3, radiusM: null, spanShare: 0.30, verticalM: null, verticalShare: [0.10, 0.24] as const,
    spreadM: 12, profile: null, scale: null, maxSourceReachM: 14, speedMps: [70, 200] as const }),
  Object.freeze({ source: 'strata' as const, name: 'wide', carWeight: 3, radiusM: null, spanShare: 0.16, verticalM: null, verticalShare: [0.10, 0.24] as const,
    spreadM: 12, profile: null, scale: null, maxSourceReachM: 14, speedMps: [70, 200] as const }),
  Object.freeze({ source: 'strata' as const, name: 'block', carWeight: 3, radiusM: 320, spanShare: 0, verticalM: null, verticalShare: [0.10, 0.24] as const,
    spreadM: 12, profile: null, scale: null, maxSourceReachM: 14, speedMps: [70, 200] as const }),
  Object.freeze({ source: 'strata' as const, name: 'court', carWeight: 3, radiusM: 150, spanShare: 0, verticalM: null, verticalShare: [0.10, 0.24] as const,
    spreadM: 10, profile: null, scale: null, maxSourceReachM: 14, speedMps: [60, 170] as const }),
  // Narrow space: the compact car, a small spread and a reach that fits between tower faces.
  Object.freeze({ source: 'strata' as const, name: 'slot', carWeight: 2, radiusM: 95, spanShare: 0, verticalM: null, verticalShare: [0.14, 0.30] as const,
    spreadM: 6, profile: TRAFFIC_WEB_COMPACT_PROFILE, scale: TRAFFIC_WEB_COMPACT_SCALE,
    maxSourceReachM: TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M, speedMps: [45, 110] as const }),
  Object.freeze({ source: 'strata' as const, name: 'gap', carWeight: 2, radiusM: 52, spanShare: 0, verticalM: null, verticalShare: [0.20, 0.45] as const,
    spreadM: 4, profile: TRAFFIC_WEB_COMPACT_PROFILE, scale: TRAFFIC_WEB_COMPACT_SCALE,
    maxSourceReachM: TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M, speedMps: [40, 90] as const }),
  // Vertical shafts: a slim horizontal footprint and a long climb, which is the shape of the free
  // space between tower faces and of the clear slab beneath them.
  Object.freeze({ source: 'strata' as const, name: 'shaft', carWeight: 2, radiusM: 24, spanShare: 0, verticalM: [240, 900] as const, verticalShare: [0, 0] as const,
    spreadM: 3, profile: TRAFFIC_WEB_COMPACT_PROFILE, scale: TRAFFIC_WEB_COMPACT_SCALE,
    maxSourceReachM: TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M, speedMps: [35, 80] as const }),
  Object.freeze({ source: 'strata' as const, name: 'riser', carWeight: 2, radiusM: 12, spanShare: 0, verticalM: [90, 360] as const, verticalShare: [0, 0] as const,
    spreadM: 2.5, profile: TRAFFIC_WEB_COMPACT_PROFILE, scale: TRAFFIC_WEB_COMPACT_SCALE,
    maxSourceReachM: TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M, speedMps: [30, 70] as const }),
  // Runs held against a mass face, found from the box set itself. A run is long along the facade
  // and thin across the gap, so one route covers a stretch of free air instead of a point, and the
  // tiling stacks it up the mass, which is what fills a 3 km column of free air.
  Object.freeze({ source: 'geometry' as const, anchor: 'face' as const, name: 'face', carWeight: 1,
    radiusM: 15, spanShare: 0,
    verticalM: [110, 460] as const, verticalShare: [0, 0] as const,
    spreadM: 2.5, profile: TRAFFIC_WEB_COMPACT_PROFILE, scale: TRAFFIC_WEB_COMPACT_SCALE,
    maxSourceReachM: TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M, speedMps: [55, 130] as const,
    faceSearchM: 104,
    alongLadderM: Object.freeze([200, 130, 85, 40, 24, 12]),
    acrossLadderM: Object.freeze([55, 35, 24, 14, 10, 7]),
    verticalLadderM: Object.freeze([170, 110, 70, 44, 28, 18]),
    facePitchM: 240, faceSampleMax: 4,
    rounds: 4096, subCellM: 400, subCellLimit: 1, minTowerHeightM: 60, minTowerFootprintM: 24 }),
  // Loops in the free air under a mass. Setbacks, crowns and trims put bottom faces at every
  // altitude, and the air below them is a pocket no side-face run reaches.
  Object.freeze({ source: 'geometry' as const, anchor: 'under' as const, name: 'under', carWeight: 1,
    radiusM: 26, spanShare: 0, verticalM: [16, 40] as const, verticalShare: [0, 0] as const,
    spreadM: 2.5, profile: TRAFFIC_WEB_COMPACT_PROFILE, scale: TRAFFIC_WEB_COMPACT_SCALE,
    maxSourceReachM: TRAFFIC_WEB_COMPACT_MAX_SOURCE_REACH_M, speedMps: [45, 100] as const,
    acrossLadderM: Object.freeze([180, 120, 80, 52, 40, 26, 16, 10]),
    verticalLadderM: Object.freeze([40, 26, 16]),
    facePitchM: 150, faceSampleMax: 3,
    rounds: 4096, subCellM: 288, subCellLimit: 1, minTowerFootprintM: 24 }),
]);
export const TRAFFIC_WEB_PASSES = TRAFFIC_WEB_CLASSES.length;
export const TRAFFIC_WEB_CLASS_COUNT = TRAFFIC_WEB_CLASSES.length;
/**
 * Permanent city-web sources.
 *
 * The count is set by the coverage it has to hold, not by the old corridor budget: the declared
 * volume is 6,350 km3, a 62-degree view reaches about 0.25 per cent of it inside 3 km, and a view
 * from inside the tower forest sees only a wedge one or two hundred metres deep. It is sized so that
 * every certified route carries at least one car — a route with no car is dark air — with the
 * remainder going to the long open-air routes, which have to read as streams.
 *
 * Urban rows take no facade route (see geometryWebCurves). Urban under-loops add routes, so they are
 * thinned until the city keeps at most TRAFFIC_WEB_ROUTE_LIMIT routes (see thinUrbanUnderRoutes).
 * For seed 424242, the thinning keeps 81,086 routes and 767 urban under-loops. Each route carries
 * one car, and 4,914 cars remain for the open-air routes. Without the thinning the same seed has
 * 83,782 routes and only 2,218 cars remain.
 *
 * Draw batches are unchanged: these are instances of the one impostor batch. The submitted rows do
 * rise, which is a V10 question, and this constant is the single lever for it.
 */
export const TRAFFIC_WEB_SOURCE_COUNT = 86000;
/**
 * Fewest spare cars the open-air routes must get. The avenue-only city at commit 9bab0b75 has
 * 81,086 routes for seed 424242, so it leaves 4,914 spare cars. Every seed gets this same floor.
 */
export const TRAFFIC_WEB_OPEN_AIR_SPARE_MIN = 4914;
/** Most routes a city keeps. Above this, urban under-loops are removed. */
export const TRAFFIC_WEB_ROUTE_LIMIT = TRAFFIC_WEB_SOURCE_COUNT - TRAFFIC_WEB_OPEN_AIR_SPARE_MIN;
/**
 * Placement attempts per stratum and size class. Each attempt moves the route to the next position
 * of a low-discrepancy sequence inside the stratum and shrinks it slightly, so a dense stratum is
 * searched for the gaps it does have instead of being abandoned after a few blocked centres.
 */
export const TRAFFIC_WEB_ATTEMPTS = 18;
/** Arc envelopes per curve. The union of these is the certified whole-curve envelope. */
export const TRAFFIC_WEB_SEGMENTS = 24;
/**
 * Declared ceiling on one uploaded source's own reach, metres. The largest GPU lamp box reach is
 * 5.355 m per unit scale and the largest physical scale is below 2.5, so 14 m covers every hull and
 * both lamp groups of every profile. traffic.ts fails loudly if an uploaded source exceeds it.
 */
export const TRAFFIC_WEB_MAX_SOURCE_REACH_M = 14;
/**
 * Float32 drift allowance, metres. The shader advances `u` from an unbounded render time in float32,
 * exactly as the canyon paths advance their arc, so a long session's GPU position drifts from the
 * float64 mirror. The search proves the envelope with this allowance on top of the source reach, so
 * the drawn car stays inside proven-clear space while the drift is below it. Measured drift against
 * a float32 transliteration of the shader: 4.9 cm at 1,200 s.
 */
export const TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M = 2;
/** Source reach the whole-curve envelope is proven with, metres. */
export const TRAFFIC_WEB_SOURCE_REACH_M = TRAFFIC_WEB_MAX_SOURCE_REACH_M + TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M;
/**
 * Per-car spread around a web's centreline, metres per axis. Without it every car on a web flies the
 * same line in single file; with it a web reads as a stream with thickness, which is what the canyon
 * sub-rows give the tour traffic. The offset is constant in time, so it changes no derivative, and
 * the certified envelope carries it on every axis.
 */
export const TRAFFIC_WEB_SPREAD_M = 12;
/** Float32 remainder margin, metres. Matches the corridor margin in trafficBlockClearance. */
export const TRAFFIC_WEB_FLOAT_MARGIN_M = 1;
/** Smallest accepted horizontal radius, metres. Below this a route reads as a car circling a point. */
export const TRAFFIC_WEB_MIN_RADIUS_M = 55;
/**
 * Minimum lap time, seconds. Small clear routes must carry moving traffic.
 * The turn limit also applies to each route.
 */
export const TRAFFIC_WEB_MIN_LAP_S = 6;
/** First-harmonic turn limit. The full matrix checks forks and harmonics. */
export const TRAFFIC_WEB_BASE_TURN_LIMIT_RAD_S = 1.5;
/** Limit the horizontal frame turn on steep geometry routes. */
const TRAFFIC_WEB_FRAME_YAW_LIMIT_RAD_S = 3;
const TRAFFIC_WEB_MAX_SPEED_MULTIPLIER = 1.15;
const TRAFFIC_WEB_MIN_SPEED_MULTIPLIER = 0.85;
/** Minimum world speed for route admission. This leaves margin for one-second displacement. */
const TRAFFIC_WEB_MIN_WORLD_SPEED_MPS = 22;
/** Share of the cars on a web that take its fork branch. The canyon streams use the same share. */
export const TRAFFIC_WEB_FORK_TAKE_SHARE = 0.27;
/**
 * RGBA texels and floats per curve in the shader's web data texture, and how many curves share one
 * texture row. Width is fixed at 160 texels and the height is one row per 32 curves, so the texture
 * stays far inside both the WebGL 2 minimum extent and a 4,096-limited device.
 */
export const TRAFFIC_WEB_TEXELS_PER_CURVE = 5;
export const TRAFFIC_WEB_CURVE_FLOATS = TRAFFIC_WEB_TEXELS_PER_CURVE * 4;
export const TRAFFIC_WEB_CURVES_PER_ROW = 64;
export const TRAFFIC_WEB_TEXTURE_WIDTH = TRAFFIC_WEB_CURVES_PER_ROW * TRAFFIC_WEB_TEXELS_PER_CURVE;

/** Rows the texture needs for a curve count. */
export function trafficWebTextureHeight(curveCount: number): number {
  return Math.max(1, Math.ceil(curveCount / TRAFFIC_WEB_CURVES_PER_ROW));
}

/**
 * First float of one curve's record inside the packed texture payload. The shader repeats exactly
 * this arithmetic in texel units; this is the only place the mapping is written down.
 */
export function trafficWebRecordOffset(curve: number): number {
  const row = Math.floor(curve / TRAFFIC_WEB_CURVES_PER_ROW);
  const column = (curve - row * TRAFFIC_WEB_CURVES_PER_ROW) * TRAFFIC_WEB_TEXELS_PER_CURVE;
  return (row * TRAFFIC_WEB_TEXTURE_WIDTH + column) * 4;
}
/** Route class of a web arc in the renderer's route certificate. */
export const TRAFFIC_WEB_ROUTE_CLASS = 'gpu-city-web-arc';

/** One certified city web. `id` is its row in the shader's web data texture. */
export interface TrafficWebCurve {
  readonly id: number;
  /** Stratum of the declared volume this route was searched in, and the pass that found it. */
  readonly cell: number;
  readonly cellX: number;
  readonly cellY: number;
  readonly cellZ: number;
  readonly pass: number;
  /** Index into TRAFFIC_WEB_CLASSES, and that class's declared per-source values. */
  readonly classIndex: number;
  readonly className: string;
  readonly spreadM: number;
  readonly maxSourceReachM: number;
  readonly provenReachM: number;
  /** Fixed car profile and physical scale of a compact class, or null for the seeded appearance. */
  readonly profile: number | null;
  readonly scale: number | null;
  /**
   * Cars this curve carries. A pocket loop is short, and a camera inside the pocket sees only part
   * of it, so one car is in view for only part of each lap: a pocket carries several cars at spaced
   * phases instead. A long route carries its class weight.
   */
  readonly carWeight: number;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  /** Horizontal radii and the vertical amplitude of the inclined ellipse, metres. */
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  /** Phase of the vertical term, radians. Decorrelates climb from heading. */
  readonly phaseY: number;
  /** Second-harmonic deformation, metres. It bends the loop away from an exact ellipse. */
  readonly hx: number;
  readonly hy: number;
  readonly hz: number;
  /** Fork support in arc fractions, and the branch offset in metres. */
  readonly forkStartU: number;
  readonly forkLenU: number;
  readonly forkDx: number;
  readonly forkDy: number;
  readonly forkDz: number;
  /** Curve length, metres (Ramanujan perimeter of the horizontal ellipse). Converts speed to arc. */
  readonly lengthM: number;
  readonly nominalSpeedMps: number;
  readonly direction: 1 | -1;
  /** Radius of a sphere at (cx, cy, cz) that contains the whole curve and both branches, metres. */
  readonly boundRadiusM: number;
  /** Number of placement attempts the stratum needed. Evidence only. */
  readonly attempt: number;
  /**
   * True when the loop is anchored to an urban row. Only urban `under` loops carry it, because urban
   * facade routes are never searched. thinUrbanUnderRoutes reads it.
   */
  readonly urbanRow: boolean;
}

/** Route counts and urban under-loop counts before and after the thinning. */
export interface TrafficWebThinning {
  readonly routesBefore: number;
  readonly urbanBefore: number;
  readonly urbanAfter: number;
}

export interface TrafficWebModel {
  readonly seed: number;
  readonly curves: readonly TrafficWebCurve[];
  readonly curveCount: number;
  /**
   * Texture payload, `TRAFFIC_WEB_TEXTURE_WIDTH` x `textureHeight` RGBA texels. Curves are packed
   * `TRAFFIC_WEB_CURVES_PER_ROW` to a row in curve order; the tail of the last row is zero padding.
   */
  readonly data: Float32Array<ArrayBuffer>;
  readonly textureWidth: number;
  readonly textureHeight: number;
  /** Curves per class, in class order. Evidence only. */
  readonly classCurveCounts: readonly number[];
  /** Route counts before and after the urban thinning. Evidence only. */
  readonly thinning: TrafficWebThinning;
  /** Fast camera reject rows: cx, cy, cz, boundRadiusM per curve. */
  readonly centreRadius: Float32Array;
  /**
   * Conservative curve index for camera-local admission: a curve is listed in every cell its own
   * bounding sphere touches, so a frame tests the curves a camera can reach instead of all of them.
   */
  readonly reachCellM: number;
  readonly reachCells: readonly [number, number, number];
  readonly reachOrigin: readonly [number, number, number];
  readonly reachStart: Int32Array;
  readonly reachItems: Int32Array;
  /**
   * Car slots: `slotCurves[i]` is the curve the i-th slot flies. One curve appears once per car its
   * class carries (`TrafficWebClass.carWeight`), and the slots are interleaved by round, class and
   * stratum, so any prefix of the population is spread over the whole volume and over every class.
   */
  readonly slotCurves: Uint32Array;
  /** Arc fraction each slot starts at, spaced around its curve. */
  readonly slotPhases: Float32Array;
  readonly slotCount: number;
  /** Strata that hold at least one certified route, and the strata searched. */
  readonly populatedCells: number;
  readonly cellCount: number;
  /** The owner set the clearance was proven against. */
  readonly componentCount: number;
  readonly ownerDigest: string;
  /** Envelopes tested while searching, and how many of those cleared. */
  readonly testedEnvelopes: number;
  readonly clearEnvelopes: number;
  /** Cheap slot probes the geometry classes ran. Evidence only. */
  readonly slotProbes: number;
}

export interface TrafficWebPosition {
  x: number;
  y: number;
  z: number;
}

export interface TrafficWebPose extends TrafficWebPosition {
  dx: number;
  dy: number;
  dz: number;
}

export function newTrafficWebPose(): TrafficWebPose {
  return { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
}

/** The route one city car flies, derived from its permanent index alone. */
export interface TrafficWebAssignment {
  curve: number;
  /** Fixed profile and physical scale of a compact class, or null for the seeded appearance. */
  profile: number | null;
  scale: number | null;
  /** Density pulse the car sits in. Cars of one pulse arrive as a clump. */
  pulse: number;
  /** 1 when the car takes the fork branch, 0 when it stays on the main line. */
  forkBits: number;
  direction: 1 | -1;
  speedMps: number;
  /** Arc fraction at t = 0. */
  arcU: number;
}

export function newTrafficWebAssignment(): TrafficWebAssignment {
  return { curve: 0, profile: null, scale: null, pulse: 0, forkBits: 0, direction: 1, speedMps: 0, arcU: 0 };
}

/**
 * Avalanche hash, 32-bit, in [0, 1). Declared here and not imported from trafficStreams: that module
 * selects web routes, so the dependency runs one way only (trafficStreams -> trafficWebs).
 */
function mix32(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

export function trafficWebHash(a: number, b: number): number {
  return mix32(Math.imul(a | 0, 0x27d4eb2d) ^ mix32(b | 0)) / 4294967296;
}

/** The quintic ramp of the canyon fork nodes: zero first and second derivative at both ends. */
function quintic(u: number): number {
  const c = u < 0 ? 0 : u > 1 ? 1 : u;
  return c * c * c * (10 - 15 * c + 6 * c * c);
}

function quinticRate(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  const k = 1 - u;
  return 30 * u * u * k * k;
}

/** Fork support weight over its own arc window. `d`, `len` and `ramp` are arc fractions. */
function webForkBump(d: number, len: number, ramp: number): number {
  if (len <= 0 || d <= 0 || d >= len) return 0;
  return quintic(d / ramp) * (1 - quintic((d - len + ramp) / ramp));
}

function webForkBumpRate(d: number, len: number, ramp: number): number {
  if (len <= 0 || d <= 0 || d >= len) return 0;
  return (quinticRate(d / ramp) / ramp) * (1 - quintic((d - len + ramp) / ramp))
    - quintic(d / ramp) * (quinticRate((d - len + ramp) / ramp) / ramp);
}

/** Ramp share of a fork window. Half the support rises and half falls, as on the canyon forks. */
function forkRamp(forkLenU: number): number {
  return forkLenU * 0.5;
}

/**
 * World pose and travel direction of one city car on one web, at continuous time `timeS`.
 *
 * CPU mirror of the shader's `webPose` branch (traffic.ts IMPOSTOR_VERTEX). Both read the same
 * Float32 curve record, wrap the fork window with the same `fract`, and use the same quintic ramp.
 */
export function evaluateTrafficWebPose(
  data: ArrayLike<number>,
  curve: number,
  arcU: number,
  timeS: number,
  speedMps: number,
  direction: number,
  forkBits: number,
  rowValue: number,
  phase: number,
  appearanceSeed: number,
  out: TrafficWebPose,
): void {
  writeTrafficWebPosition(data, curve, arcU, timeS, speedMps, direction, forkBits,
    rowValue, phase, appearanceSeed, out, out);
}

/** World position of one city car, without direction calculation. */
export function evaluateTrafficWebPosition(
  data: ArrayLike<number>,
  curve: number,
  arcU: number,
  timeS: number,
  speedMps: number,
  direction: number,
  forkBits: number,
  rowValue: number,
  phase: number,
  appearanceSeed: number,
  out: TrafficWebPosition,
): void {
  writeTrafficWebPosition(data, curve, arcU, timeS, speedMps, direction, forkBits,
    rowValue, phase, appearanceSeed, out, null);
}

function writeTrafficWebPosition(
  data: ArrayLike<number>,
  curve: number,
  arcU: number,
  timeS: number,
  speedMps: number,
  direction: number,
  forkBits: number,
  rowValue: number,
  phase: number,
  appearanceSeed: number,
  out: TrafficWebPosition,
  directionOut: TrafficWebPose | null,
): void {
  const base = trafficWebRecordOffset(curve);
  const cx = data[base]!;
  const cy = data[base + 1]!;
  const cz = data[base + 2]!;
  const lengthM = data[base + 3]!;
  const rx = data[base + 4]!;
  const ry = data[base + 5]!;
  const rz = data[base + 6]!;
  const phaseY = data[base + 7]!;
  const hx = data[base + 8]!;
  const hy = data[base + 9]!;
  const hz = data[base + 10]!;
  const forkStartU = data[base + 11]!;
  const forkDx = data[base + 12]!;
  const forkDy = data[base + 13]!;
  const forkDz = data[base + 14]!;
  const forkLenU = data[base + 15]!;
  const spreadM = data[base + 16]!;

  // Wrapped before the trigonometry, exactly as the shader does it: every term is periodic in u,
  // and an unwrapped u loses float32 resolution as render time grows.
  const unwrapped = arcU + direction * speedMps * timeS / lengthM;
  const u = unwrapped - Math.floor(unwrapped);
  const theta = TAU * u;
  const sin1 = Math.sin(theta);
  const cos1 = Math.cos(theta);
  // Double-angle identities. The pinned numeric profile shims sin and cos as software routines, and
  // this runs for every evaluated source, so two calls are saved per pose.
  const sin2 = 2 * sin1 * cos1;
  const cos2 = 1 - 2 * sin1 * sin1;
  const sinY = Math.sin(theta + phaseY);

  const shifted = u - forkStartU;
  const d = shifted - Math.floor(shifted);
  const ramp = forkRamp(forkLenU);
  const bump = forkBits === 0 ? 0 : webForkBump(d, forkLenU, ramp);

  const spreadX = (appearanceSeed - 0.5) * 2 * spreadM;
  const spreadY = (rowValue - 0.5) * 2 * spreadM;
  const spreadZ = (phase - 0.5) * 2 * spreadM;
  out.x = cx + rx * cos1 + hx * cos2 + forkDx * bump + spreadX;
  out.y = cy + ry * sinY + hy * sin2 + forkDy * bump + spreadY;
  out.z = cz + rz * sin1 + hz * sin2 + forkDz * bump + spreadZ;

  if (directionOut === null) return;
  const cosY = Math.cos(theta + phaseY);
  const rate = forkBits === 0 ? 0 : webForkBumpRate(d, forkLenU, ramp);

  // d/du of the same expression, then the travel sign. The arc rate is constant, so a common
  // positive factor drops out of the normalized direction.
  const ux = -TAU * rx * sin1 - 2 * TAU * hx * sin2 + forkDx * rate;
  const uy = TAU * ry * cosY + 2 * TAU * hy * cos2 + forkDy * rate;
  const uz = TAU * rz * cos1 + 2 * TAU * hz * cos2 + forkDz * rate;
  // sqrt of the sum of squares: the pinned profile shims hypot as a software fold.
  const length = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
  directionOut.dx = direction * ux / length;
  directionOut.dy = direction * uy / length;
  directionOut.dz = direction * uz / length;
}

/** Bounds of one arc of one curve. The centre bound; callers add the source reach. */
export interface TrafficWebSegmentBounds {
  readonly uStart: number;
  readonly uEnd: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function amplitudeRange(amplitude: number, range: readonly [number, number]): readonly [number, number] {
  const low = amplitude * range[0];
  const high = amplitude * range[1];
  return low <= high ? [low, high] : [high, low];
}

/** A search candidate has no integrated length or speed. */
type TrafficWebCandidate = Omit<TrafficWebCurve, 'lengthM' | 'nominalSpeedMps'> & {
  readonly speedPick: number;
};

interface WebSegmentBasis {
  readonly cos1: readonly [number, number];
  readonly sin1: readonly [number, number];
  readonly cos2: readonly [number, number];
  readonly sin2: readonly [number, number];
}
let cachedWebSegmentBasis: {
  readonly sin: typeof Math.sin;
  readonly cos: typeof Math.cos;
  readonly rows: readonly WebSegmentBasis[];
} | null = null;
const EMPTY_WEB_SOURCE_IDS: readonly number[] = Object.freeze([]);

// Reuse only the fixed intervals. Vertical phase remains curve-specific.
function commonWebSegmentBasis(segment: number): WebSegmentBasis {
  const sin = Math.sin, cos = Math.cos;
  if (cachedWebSegmentBasis?.sin !== sin || cachedWebSegmentBasis.cos !== cos) {
    const rows: WebSegmentBasis[] = [];
    for (let i = 0; i < TRAFFIC_WEB_SEGMENTS; i += 1) {
      const a0 = TAU * (i / TRAFFIC_WEB_SEGMENTS);
      const a1 = TAU * ((i + 1) / TRAFFIC_WEB_SEGMENTS);
      rows.push(Object.freeze({
        cos1: Object.freeze(trigRange(a0, a1, true)),
        sin1: Object.freeze(trigRange(a0, a1, false)),
        cos2: Object.freeze(trigRange(2 * a0, 2 * a1, true)),
        sin2: Object.freeze(trigRange(2 * a0, 2 * a1, false)),
      }));
    }
    cachedWebSegmentBasis = { sin, cos, rows: Object.freeze(rows) };
  }
  return cachedWebSegmentBasis.rows[segment]!;
}

/**
 * Conservative bounds of the complete arc `[segment, segment + 1] / TRAFFIC_WEB_SEGMENTS`.
 *
 * Exact for every trigonometric term over the interval (`trigRange` visits the interior extrema),
 * and it always carries the whole fork delta, because the fork weight is in [0, 1] everywhere. No
 * sampled centre takes part: the bound holds for every point of the continuous arc.
 */
export function trafficWebSegmentBounds(
  curve: Pick<TrafficWebCurve, 'cx' | 'cy' | 'cz' | 'rx' | 'ry' | 'rz' | 'phaseY'
    | 'hx' | 'hy' | 'hz' | 'forkDx' | 'forkDy' | 'forkDz' | 'spreadM'>,
  segment: number,
  segmentCount: number = TRAFFIC_WEB_SEGMENTS,
): TrafficWebSegmentBounds {
  if (!Number.isInteger(segment) || segment < 0 || segment >= segmentCount) {
    throw new Error(`SKYRIVER_TRAFFIC_WEB_SEGMENT_INVALID:${segment}`);
  }
  const uStart = segment / segmentCount;
  const uEnd = (segment + 1) / segmentCount;
  const a0 = TAU * uStart;
  const a1 = TAU * uEnd;
  const basis = segmentCount === TRAFFIC_WEB_SEGMENTS ? commonWebSegmentBasis(segment) : null;
  const cos1 = basis?.cos1 ?? trigRange(a0, a1, true);
  const sin1 = basis?.sin1 ?? trigRange(a0, a1, false);
  const cos2 = basis?.cos2 ?? trigRange(2 * a0, 2 * a1, true);
  const sin2 = basis?.sin2 ?? trigRange(2 * a0, 2 * a1, false);
  const sinY = trigRange(a0 + curve.phaseY, a1 + curve.phaseY, false);
  const xr = amplitudeRange(curve.rx, cos1);
  const xh = amplitudeRange(curve.hx, cos2);
  const yr = amplitudeRange(curve.ry, sinY);
  const yh = amplitudeRange(curve.hy, sin2);
  const zr = amplitudeRange(curve.rz, sin1);
  const zh = amplitudeRange(curve.hz, sin2);
  return Object.freeze({
    uStart,
    uEnd,
    minX: curve.cx + xr[0] + xh[0] + Math.min(0, curve.forkDx) - curve.spreadM,
    maxX: curve.cx + xr[1] + xh[1] + Math.max(0, curve.forkDx) + curve.spreadM,
    minY: curve.cy + yr[0] + yh[0] + Math.min(0, curve.forkDy) - curve.spreadM,
    maxY: curve.cy + yr[1] + yh[1] + Math.max(0, curve.forkDy) + curve.spreadM,
    minZ: curve.cz + zr[0] + zh[0] + Math.min(0, curve.forkDz) - curve.spreadM,
    maxZ: curve.cz + zr[1] + zh[1] + Math.max(0, curve.forkDz) + curve.spreadM,
  });
}

/**
 * One arc of one web as a route tube, for `certifyTrafficRoutes`. The footprint is the world-axis
 * cube of the source reach around the bounded centre, which contains every hull corner and both
 * lamp boxes at any orientation the car can take.
 */
export function trafficWebTube(
  curve: TrafficWebCurve,
  segment: number,
  nativeIds: readonly number[],
  reachM: number,
  segmentCount: number = TRAFFIC_WEB_SEGMENTS,
): TrafficRouteTube {
  if (!(reachM > 0) || !Number.isFinite(reachM)) throw new Error(`SKYRIVER_TRAFFIC_WEB_REACH_INVALID:${reachM}`);
  const bounds = trafficWebSegmentBounds(curve, segment, segmentCount);
  return Object.freeze({
    routeClass: TRAFFIC_WEB_ROUTE_CLASS,
    footprintKind: 'gpu-lamp-world-cube' as const,
    routeId: curve.id * segmentCount + segment,
    sourceIds: EMPTY_WEB_SOURCE_IDS,
    nativeIds,
    arcStartM: bounds.uStart * curve.lengthM,
    arcEndM: bounds.uEnd * curve.lengthM,
    minX: bounds.minX,
    maxX: bounds.maxX,
    minY: bounds.minY,
    maxY: bounds.maxY,
    minZ: bounds.minZ,
    maxZ: bounds.maxZ,
    reachM,
  });
}

/**
 * Length of the complete 3-D main line, metres, by deterministic trapezoid integration of |dP/du|.
 *
 * Vertical travel counts: a slim tall shaft is a long route, so turning a speed in m/s into an arc
 * rate through this length is what keeps a narrow vertical curve from being flown at thousands of
 * metres per second. The fork branch is a bounded excursion off this line and is not integrated.
 */
const WEB_LENGTH_INTEGRATION_STEPS = 256;
interface WebLengthBasis {
  readonly sin: typeof Math.sin;
  readonly cos: typeof Math.cos;
  readonly theta: Float64Array;
  readonly sinTheta: Float64Array;
  readonly sinDoubleTheta: Float64Array;
  readonly cosTheta: Float64Array;
  readonly cosDoubleTheta: Float64Array;
}
let cachedWebLengthBasis: WebLengthBasis | null = null;

// Build after the active numeric methods are installed.
// Keep all samples in Float64 and preserve the integration order.
function webLengthBasis(): WebLengthBasis {
  const sin = Math.sin, cos = Math.cos;
  if (cachedWebLengthBasis?.sin === sin && cachedWebLengthBasis.cos === cos) return cachedWebLengthBasis;
  const theta = new Float64Array(WEB_LENGTH_INTEGRATION_STEPS);
  const sinTheta = new Float64Array(WEB_LENGTH_INTEGRATION_STEPS);
  const sinDoubleTheta = new Float64Array(WEB_LENGTH_INTEGRATION_STEPS);
  const cosTheta = new Float64Array(WEB_LENGTH_INTEGRATION_STEPS);
  const cosDoubleTheta = new Float64Array(WEB_LENGTH_INTEGRATION_STEPS);
  for (let i = 0; i < WEB_LENGTH_INTEGRATION_STEPS; i += 1) {
    const angle = TAU * ((i + 0.5) / WEB_LENGTH_INTEGRATION_STEPS);
    theta[i] = angle;
    sinTheta[i] = sin(angle);
    sinDoubleTheta[i] = sin(2 * angle);
    cosTheta[i] = cos(angle);
    cosDoubleTheta[i] = cos(2 * angle);
  }
  cachedWebLengthBasis = { sin, cos, theta, sinTheta, sinDoubleTheta, cosTheta, cosDoubleTheta };
  return cachedWebLengthBasis;
}

function curveLengthM(
  rx: number, ry: number, rz: number, phaseY: number,
  hx: number, hy: number, hz: number,
): number {
  const steps = WEB_LENGTH_INTEGRATION_STEPS, basis = webLengthBasis();
  let total = 0;
  for (let i = 0; i < steps; i += 1) {
    const theta = basis.theta[i]!;
    const dx = -TAU * rx * basis.sinTheta[i]! - 2 * TAU * hx * basis.sinDoubleTheta[i]!;
    const dy = TAU * ry * Math.cos(theta + phaseY) + 2 * TAU * hy * basis.cosDoubleTheta[i]!;
    const dz = TAU * rz * basis.cosTheta[i]! + 2 * TAU * hz * basis.cosDoubleTheta[i]!;
    total += Math.hypot(dx, dy, dz);
  }
  return total / steps;
}

/** Everything a curve needs beyond its class. One builder keeps every search on one record. */
interface WebCurveShape {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly attempt: number;
  readonly urbanRow?: boolean;
}

/** Builds one curve of a class. The harmonics, fork and speed follow from the radii and the seed. */
function buildWebCandidate(
  classIndex: number,
  shape: WebCurveShape,
  h: (channel: number) => number,
): TrafficWebCandidate {
  const webClass = TRAFFIC_WEB_CLASSES[classIndex]!;
  const { cx, cy, cz, rx, ry, rz } = shape;
  const hx = webClass.source === 'geometry' ? 0 : rx * (0.05 + 0.10 * h(4));
  const hy = webClass.source === 'geometry' ? 0 : ry * (0.08 + 0.14 * h(5));
  const hz = webClass.source === 'geometry' ? 0 : rz * (0.05 + 0.10 * h(6));
  const forkDx = webClass.source === 'geometry' ? 0 : rx * (0.06 + 0.06 * h(7)) * (h(8) < 0.5 ? -1 : 1);
  const forkDy = webClass.source === 'geometry' ? 0 : ry * (0.10 + 0.14 * h(9)) * (h(10) < 0.5 ? -1 : 1);
  const forkDz = webClass.source === 'geometry' ? 0 : rz * (0.06 + 0.06 * h(11)) * (h(12) < 0.5 ? -1 : 1);
  // Put the climb across the thin horizontal axis. This keeps the 3D ellipse from becoming flat.
  const phaseY = webClass.anchor === 'face'
    ? (rx >= rz ? 0 : Math.PI / 2) + (h(19) < 0.5 ? 0 : Math.PI) + (h(14) - 0.5) * Math.PI / 3
    : TAU * h(14);
  const strata = strataCellOf(cx, cy, cz);
  return Object.freeze({
    id: 0,
    cell: strata.cell,
    cellX: strata.cellX,
    cellY: strata.cellY,
    cellZ: strata.cellZ,
    pass: classIndex,
    classIndex,
    className: webClass.name,
    spreadM: webClass.spreadM,
    maxSourceReachM: webClass.maxSourceReachM,
    provenReachM: webClass.maxSourceReachM + TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M,
    profile: webClass.profile,
    scale: webClass.scale,
    carWeight: webClass.source === 'geometry'
      && Math.max(rx, rz) <= TRAFFIC_WEB_POCKET_RADIUS_M ? TRAFFIC_WEB_POCKET_CARS : webClass.carWeight,
    cx,
    cy,
    cz,
    rx,
    ry,
    rz,
    phaseY,
    hx,
    hy,
    hz,
    forkStartU: h(15),
    forkLenU: 0.34 + 0.12 * h(16),
    forkDx,
    forkDy,
    forkDz,
    speedPick: h(17),
    direction: h(18) < 0.5 ? -1 : 1,
    boundRadiusM: Math.hypot(rx + hx + Math.abs(forkDx) + webClass.spreadM,
      ry + hy + Math.abs(forkDy) + webClass.spreadM,
      rz + hz + Math.abs(forkDz) + webClass.spreadM),
    attempt: shape.attempt,
    urbanRow: shape.urbanRow === true,
  });
}

/** Integrate only an accepted candidate. Keep the final field order. */
function finalizeWebCurve(candidate: TrafficWebCandidate): TrafficWebCurve {
  const { direction, boundRadiusM, attempt, speedPick, ...geometry } = candidate;
  const { rx, ry, rz, phaseY, hx, hy, hz } = candidate;
  const webClass = TRAFFIC_WEB_CLASSES[candidate.classIndex]!;
  const band = webClass.speedMps;
  const axes = webPrincipalAxes(rx, ry, rz, phaseY);
  const lengthM = curveLengthM(rx, ry, rz, phaseY, hx, hy, hz);
  return Object.freeze({
    ...geometry,
    lengthM,
    nominalSpeedMps: Math.min(band[0]! + (band[1]! - band[0]!) * speedPick, lengthM / TRAFFIC_WEB_MIN_LAP_S,
      lengthM * TRAFFIC_WEB_BASE_TURN_LIMIT_RAD_S
        / (TAU * axes.ratio * TRAFFIC_WEB_MAX_SPEED_MULTIPLIER),
      webClass.source === 'geometry' ? lengthM * TRAFFIC_WEB_FRAME_YAW_LIMIT_RAD_S * Math.min(rx, rz)
        / (TAU * Math.max(rx, rz) * TRAFFIC_WEB_MAX_SPEED_MULTIPLIER) : Infinity),
    direction,
    boundRadiusM,
    attempt,
  });
}

/** Half-width a curve of this class and radius needs: harmonic, fork, spread, reach and margin. */
function webHalfWidth(classIndex: number, radius: number): number {
  const webClass = TRAFFIC_WEB_CLASSES[classIndex]!;
  return radius * 1.22 + webClass.spreadM + webClass.maxSourceReachM
    + TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M + TRAFFIC_WEB_FLOAT_MARGIN_M;
}

function candidateCurve(
  cell: number,
  cellX: number,
  cellY: number,
  cellZ: number,
  pass: number,
  attempt: number,
  seed: number,
): TrafficWebCandidate {
  const webClass = TRAFFIC_WEB_CLASSES[pass]!;
  const spanX = (TRAFFIC_WEB_BOUNDS.maxX - TRAFFIC_WEB_BOUNDS.minX) / TRAFFIC_WEB_CELLS_X;
  const spanY = (TRAFFIC_WEB_BOUNDS.maxY - TRAFFIC_WEB_BOUNDS.minY) / TRAFFIC_WEB_CELLS_Y;
  const spanZ = (TRAFFIC_WEB_BOUNDS.maxZ - TRAFFIC_WEB_BOUNDS.minZ) / TRAFFIC_WEB_CELLS_Z;
  const channel = (pass * TRAFFIC_WEB_ATTEMPTS + attempt) * 32;
  const h = (index: number): number => trafficWebHash(cell * 0x9e37 + seed, channel + index);

  // Each attempt shrinks the route a little and moves it to the next low-discrepancy position, so a
  // dense stratum is searched for the gaps it has instead of being abandoned.
  const shrink = Math.pow(0.93, attempt);
  const ceiling = (webClass.radiusM ?? Math.min(spanX, spanZ) * webClass.spanShare) * shrink;
  const floor = Math.min(TRAFFIC_WEB_MIN_RADIUS_M, ceiling);
  const rx = Math.max(floor, ceiling * (0.8 + 0.4 * h(1)));
  const rz = Math.max(floor, ceiling * (0.8 + 0.4 * h(2)));
  // A vertical class declares its climb in metres; the others take a share of their own radius.
  const ry = webClass.verticalM === null
    ? Math.max(24, Math.min(rx, rz) * (webClass.verticalShare[0]
      + (webClass.verticalShare[1] - webClass.verticalShare[0]) * h(3)))
    : webClass.verticalM[0] + (webClass.verticalM[1] - webClass.verticalM[0]) * h(3);
  const insetX = webHalfWidth(pass, rx);
  const insetY = webHalfWidth(pass, ry);
  const insetZ = webHalfWidth(pass, rz);
  // Radical inverse in three co-prime bases: successive attempts land far apart in the stratum.
  const vanDerCorput = (step: number, base: number): number => {
    let digit = 1 / base;
    let result = 0;
    let rest = step;
    while (rest > 0) {
      result += (rest % base) * digit;
      rest = Math.floor(rest / base);
      digit /= base;
    }
    return result;
  };
  const jitter = (base: number, channel2: number): number => {
    const value = vanDerCorput(attempt + 1, base) + h(channel2);
    return value - Math.floor(value);
  };
  // The centre lives where the whole envelope still fits inside the declared volume.
  const place = (min: number, span: number, inset: number, pick: number, low: number, high: number): number => {
    const first = Math.max(min + inset, low + inset);
    const last = Math.min(min + span - inset, high - inset);
    if (last <= first) return Math.max(low + inset, Math.min(high - inset, min + span * 0.5));
    return first + (last - first) * pick;
  };
  return buildWebCandidate(pass, {
    cx: place(TRAFFIC_WEB_BOUNDS.minX + cellX * spanX, spanX, insetX, jitter(2, 15),
      TRAFFIC_WEB_BOUNDS.minX, TRAFFIC_WEB_BOUNDS.maxX),
    cy: place(TRAFFIC_WEB_BOUNDS.minY + cellY * spanY, spanY, insetY, jitter(3, 16),
      TRAFFIC_WEB_BOUNDS.minY, TRAFFIC_WEB_BOUNDS.maxY),
    cz: place(TRAFFIC_WEB_BOUNDS.minZ + cellZ * spanZ, spanZ, insetZ, jitter(5, 17),
      TRAFFIC_WEB_BOUNDS.minZ, TRAFFIC_WEB_BOUNDS.maxZ),
    rx,
    ry,
    rz,
    attempt,
  }, h);
}

function strataCellOf(x: number, y: number, z: number): { cell: number; cellX: number; cellY: number; cellZ: number } {
  const spanX = (TRAFFIC_WEB_BOUNDS.maxX - TRAFFIC_WEB_BOUNDS.minX) / TRAFFIC_WEB_CELLS_X;
  const spanY = (TRAFFIC_WEB_BOUNDS.maxY - TRAFFIC_WEB_BOUNDS.minY) / TRAFFIC_WEB_CELLS_Y;
  const spanZ = (TRAFFIC_WEB_BOUNDS.maxZ - TRAFFIC_WEB_BOUNDS.minZ) / TRAFFIC_WEB_CELLS_Z;
  const clamp = (value: number, limit: number): number => value < 0 ? 0 : value > limit ? limit : value;
  const cellX = clamp(Math.floor((x - TRAFFIC_WEB_BOUNDS.minX) / spanX), TRAFFIC_WEB_CELLS_X - 1);
  const cellY = clamp(Math.floor((y - TRAFFIC_WEB_BOUNDS.minY) / spanY), TRAFFIC_WEB_CELLS_Y - 1);
  const cellZ = clamp(Math.floor((z - TRAFFIC_WEB_BOUNDS.minZ) / spanZ), TRAFFIC_WEB_CELLS_Z - 1);
  return { cell: (cellY * TRAFFIC_WEB_CELLS_Z + cellZ) * TRAFFIC_WEB_CELLS_X + cellX, cellX, cellY, cellZ };
}

/**
 * Pitch of the route search's own broad-phase grid, metres.
 *
 * The shared contact index is pitched at 256 m, which is right for a 30 Hz contact query but wrong
 * for a seeded search that asks hundreds of thousands of small questions at boot: each query then
 * scans every tower listed in a 256 m cell. This finer grid holds the same boxes and answers the
 * same predicate, so the search is a search, and the route certificate stays the authority — it
 * re-tests every accepted arc through the shared index and fails loudly on any disagreement.
 */
const WEB_SEARCH_CELL_M = 64;

interface WebSearchIndex {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cellStart: Int32Array;
  readonly items: Int32Array;
}

function buildWebSearchIndex(obstacles: TrafficCorridorObstacles): WebSearchIndex {
  const pad = 512;
  const originX = TRAFFIC_WEB_BOUNDS.minX - pad;
  const originZ = TRAFFIC_WEB_BOUNDS.minZ - pad;
  const cellsX = Math.ceil((TRAFFIC_WEB_BOUNDS.maxX + pad - originX) / WEB_SEARCH_CELL_M);
  const cellsZ = Math.ceil((TRAFFIC_WEB_BOUNDS.maxZ + pad - originZ) / WEB_SEARCH_CELL_M);
  const cellStart = new Int32Array(cellsX * cellsZ + 1);
  const clampX = (value: number): number => value < 0 ? 0 : value > cellsX - 1 ? cellsX - 1 : value;
  const clampZ = (value: number): number => value < 0 ? 0 : value > cellsZ - 1 ? cellsZ - 1 : value;
  const components = obstacles.components;
  for (const box of components) {
    const x0 = clampX(Math.floor((box.minX - originX) / WEB_SEARCH_CELL_M));
    const x1 = clampX(Math.floor((box.maxX - originX) / WEB_SEARCH_CELL_M));
    const z0 = clampZ(Math.floor((box.minZ - originZ) / WEB_SEARCH_CELL_M));
    const z1 = clampZ(Math.floor((box.maxZ - originZ) / WEB_SEARCH_CELL_M));
    for (let gz = z0; gz <= z1; gz += 1) {
      for (let gx = x0; gx <= x1; gx += 1) cellStart[gz * cellsX + gx + 1]! += 1;
    }
  }
  for (let cell = 0; cell < cellsX * cellsZ; cell += 1) cellStart[cell + 1]! += cellStart[cell]!;
  const items = new Int32Array(cellStart[cellsX * cellsZ]!);
  const cursor = new Int32Array(cellStart.subarray(0, cellsX * cellsZ));
  for (let component = 0; component < components.length; component += 1) {
    const box = components[component]!;
    const x0 = clampX(Math.floor((box.minX - originX) / WEB_SEARCH_CELL_M));
    const x1 = clampX(Math.floor((box.maxX - originX) / WEB_SEARCH_CELL_M));
    const z0 = clampZ(Math.floor((box.minZ - originZ) / WEB_SEARCH_CELL_M));
    const z1 = clampZ(Math.floor((box.maxZ - originZ) / WEB_SEARCH_CELL_M));
    for (let gz = z0; gz <= z1; gz += 1) {
      for (let gx = x0; gx <= x1; gx += 1) {
        const cell = gz * cellsX + gx;
        items[cursor[cell]!] = component;
        cursor[cell]! += 1;
      }
    }
  }
  return { cellsX, cellsZ, originX, originZ, cellStart, items };
}

/**
 * The search's world-axis cube test: the same predicate and the same margin rule as the certified
 * `trafficTubeWorldCubeBlocker`, over the finer broad phase above.
 */
function searchCubeBlocked(
  index: WebSearchIndex,
  obstacles: TrafficCorridorObstacles,
  minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number,
  reachM: number,
): boolean {
  const margin = reachM + TRAFFIC_WEB_FLOAT_MARGIN_M;
  const lowX = minX - margin;
  const highX = maxX + margin;
  const lowY = minY - margin;
  const highY = maxY + margin;
  const lowZ = minZ - margin;
  const highZ = maxZ + margin;
  const clampX = (value: number): number => value < 0 ? 0 : value > index.cellsX - 1 ? index.cellsX - 1 : value;
  const clampZ = (value: number): number => value < 0 ? 0 : value > index.cellsZ - 1 ? index.cellsZ - 1 : value;
  const x0 = clampX(Math.floor((lowX - index.originX) / WEB_SEARCH_CELL_M));
  const x1 = clampX(Math.floor((highX - index.originX) / WEB_SEARCH_CELL_M));
  const z0 = clampZ(Math.floor((lowZ - index.originZ) / WEB_SEARCH_CELL_M));
  const z1 = clampZ(Math.floor((highZ - index.originZ) / WEB_SEARCH_CELL_M));
  const components = obstacles.components;
  for (let gz = z0; gz <= z1; gz += 1) {
    const row = gz * index.cellsX;
    for (let gx = x0; gx <= x1; gx += 1) {
      const cell = row + gx;
      const end = index.cellStart[cell + 1]!;
      for (let slot = index.cellStart[cell]!; slot < end; slot += 1) {
        const box = components[index.items[slot]!]!;
        if (box.maxX < lowX || box.minX > highX || box.maxY < lowY || box.minY > highY
          || box.maxZ < lowZ || box.minZ > highZ) continue;
        return true;
      }
    }
  }
  return false;
}

/**
 * Shortest vertical placement pitch, metres. A camera inside a gap sees a band about this tall at
 * the range the gap allows, so one route per this much height reaches it.
 */
const TRAFFIC_WEB_VERTICAL_PITCH_FLOOR_M = 72;
/** A geometry route this long is a sweep, and keeps the wider spacing below from its own kind. */
const TRAFFIC_WEB_LONG_RADIUS_M = 90;
const TRAFFIC_WEB_LONG_SPACING_M = 1200;

/** Grid pitch that keeps two face runs from sharing one gap, metres. */
const TRAFFIC_WEB_GAP_DEDUPE_M = 56;

/**
 * Web routes derived from the authoritative boxes.
 *
 * Two anchors, both generic:
 *   `face`  — a run held just off a box side face, along the facade and climbing, tiled up the box.
 *   `under` — a compact loop in the free air under a box bottom face.
 * Grid sampling cannot find either: the free space between and beneath city masses is tens of
 * metres wide inside strata kilometres across, and a camera in that space sees only its own pocket.
 * No camera and no test coordinate takes any part in this search.
 */
function geometryWebCurves(
  index: WebSearchIndex,
  obstacles: TrafficCorridorObstacles,
  classIndex: number,
  seed: number,
  counters: WebSearchCounters,
): TrafficWebCurve[] {
  const webClass = TRAFFIC_WEB_CLASSES[classIndex]!;
  const searchM = webClass.faceSearchM ?? 104;
  const alongLadder = webClass.alongLadderM ?? [200];
  const acrossLadder = webClass.acrossLadderM ?? [14];
  const verticalLadder = webClass.verticalLadderM ?? [170];
  const facePitchM = webClass.facePitchM ?? 240;
  const faceSampleMax = webClass.faceSampleMax ?? 4;
  const minHeight = webClass.minTowerHeightM ?? 60;
  const minFootprint = webClass.minTowerFootprintM ?? 24;
  const perStratum = webClass.rounds ?? 4096;
  const subCellM = webClass.subCellM ?? 320;
  const subCellLimit = webClass.subCellLimit ?? 1;
  const thinnest = webHalfWidth(classIndex, acrossLadder[acrossLadder.length - 1]!);
  // The urban rows are the tail of the obstacle list: one tower row per urban mass, after every
  // avenue row (deriveAvenueBoxRows). Fail loudly if that tail is not there.
  const urbanFirstRow = obstacles.components.length - deriveUrbanMasses(seed).length;
  if (urbanFirstRow < 0) {
    throw new Error(`SKYRIVER_TRAFFIC_WEB_URBAN_ROWS_SHORT:${seed}:${obstacles.components.length}`);
  }
  for (let row = urbanFirstRow; row < obstacles.components.length; row += 1) {
    if (obstacles.components[row]!.sourceKind !== SKYRIVER_COMPONENT_TOWER) {
      throw new Error(`SKYRIVER_TRAFFIC_WEB_URBAN_ROW_KIND:${seed}:${row}`);
    }
  }

  const stratumCount = new Int32Array(TRAFFIC_WEB_CELL_COUNT);
  const subCells = new Map<number, number>();
  const sweepCells = new Map<number, number>();
  const taken = new Set<number>();
  /**
   * Sub-cell of a route. The vertical pitch follows the loop's own height: a 70 m half-height loop
   * inside a 288 m vertical cell would leave height gaps no route covers.
   */
  const cellKey = (x: number, y: number, z: number, pitch: number, verticalPitch: number): number =>
    (Math.floor(x / pitch) * 73856093 ^ Math.floor(y / verticalPitch) * 19349663
      ^ Math.floor(z / pitch) * 83492791) | 0;
  const free = (x: number, y: number, z: number, radius: number): boolean => {
    counters.probes += 1;
    return !searchCubeBlocked(index, obstacles, x, x, y, y, z, z, radius);
  };
  const accepted: TrafficWebCurve[] = [];
  /**
   * Accepts one candidate when its whole curve clears and its sub-cell has room. `subCellM` is the
   * class's route spacing: it sets how much of the free air between city masses carries traffic,
   * and it is the lever between coverage and submitted rows.
   */
  const offer = (candidate: TrafficWebCandidate): boolean => {
    // Spacing follows the route's own size. A long facade sweep is visible from far away and needs
    // few of its kind; a pocket loop is only visible from inside its own pocket, so those keep the
    // class floor. The vertical pitch follows the loop height for the same reason: a band of height
    // with no route in it reads as empty, and a pitch finer than that band only adds rows.
    const verticalPitch = Math.max(TRAFFIC_WEB_VERTICAL_PITCH_FLOOR_M, candidate.ry * 2);
    const sub = cellKey(candidate.cx, candidate.cy, candidate.cz, subCellM, verticalPitch);
    if ((subCells.get(sub) ?? 0) >= subCellLimit) return false;
    // A long sweep is visible from far away, so it also keeps a wide distance from its own kind. A
    // pocket loop is visible only from inside its pocket and keeps the class spacing alone.
    const long = Math.max(candidate.rx, candidate.rz) >= TRAFFIC_WEB_LONG_RADIUS_M;
    const sweepCell = long
      ? cellKey(candidate.cx, candidate.cy, candidate.cz, TRAFFIC_WEB_LONG_SPACING_M, TRAFFIC_WEB_LONG_SPACING_M)
      : 0;
    if (long && (sweepCells.get(sweepCell) ?? 0) >= subCellLimit) return false;
    if (stratumCount[candidate.cell]! >= perStratum) return false;
    if (candidate.cx - candidate.boundRadiusM < TRAFFIC_WEB_BOUNDS.minX
      || candidate.cx + candidate.boundRadiusM > TRAFFIC_WEB_BOUNDS.maxX
      || candidate.cy - candidate.boundRadiusM < TRAFFIC_WEB_BOUNDS.minY
      || candidate.cy + candidate.boundRadiusM > TRAFFIC_WEB_BOUNDS.maxY
      || candidate.cz - candidate.boundRadiusM < TRAFFIC_WEB_BOUNDS.minZ
      || candidate.cz + candidate.boundRadiusM > TRAFFIC_WEB_BOUNDS.maxZ) return false;
    if (!curveIsClear(index, obstacles, candidate, counters)) return false;
    const finalized = finalizeWebCurve(candidate);
    if (webMinimumSpeedBoundMps(finalized) < TRAFFIC_WEB_MIN_WORLD_SPEED_MPS) return false;
    subCells.set(sub, (subCells.get(sub) ?? 0) + 1);
    if (long) sweepCells.set(sweepCell, (sweepCells.get(sweepCell) ?? 0) + 1);
    stratumCount[candidate.cell] = (stratumCount[candidate.cell] ?? 0) + 1;
    accepted.push(finalized);
    return true;
  };

  const root = Math.SQRT1_2;
  // Four faces and four corners: a gap between masses is often widest at a corner crossing.
  const sides: readonly (readonly [number, number])[] = Object.freeze([
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [root, root], [root, -root], [-root, root], [-root, -root],
  ]);

  for (const [boxIndex, box] of obstacles.components.entries()) {
    // An urban row takes no facade route. Its walls still block every other route.
    if (webClass.anchor === 'face' && boxIndex >= urbanFirstRow) continue;
    const width = box.maxX - box.minX;
    const depth = box.maxZ - box.minZ;
    const height = box.maxY - box.minY;
    if (Math.min(width, depth) < minFootprint) continue;
    const midX = (box.minX + box.maxX) * 0.5;
    const midZ = (box.minZ + box.maxZ) * 0.5;
    const midY = (box.minY + box.maxY) * 0.5;

    if (webClass.anchor === 'under') {
      // One compact loop in the free air under the bottom face. City masses carry setbacks, crowns
      // and trims whose bottoms sit at every altitude, so this fills pockets a side face cannot.
      const samples = Math.max(1, Math.min(faceSampleMax, Math.round(Math.min(width, depth) / facePitchM)));
      for (let ix = 0; ix < samples; ix += 1) {
        for (let iz = 0; iz < samples; iz += 1) {
          const h = (channel: number): number => trafficWebHash(box.id * 0x6b43 + seed,
            (ix * (faceSampleMax + 1) + iz) * 48 + channel);
          const share = (i: number): number => samples === 1 ? 0 : -0.35 + 0.7 * (i / (samples - 1));
          const cx = midX + share(ix) * width;
          const cz = midZ + share(iz) * depth;
          let placed = false;
          for (const radius of acrossLadder) {
            for (const vertical of verticalLadder) {
              const drop = webHalfWidth(classIndex, vertical) + 2;
              const cy = box.minY - drop;
              if (!free(cx, cy, cz, thinnest)) continue;
              if (offer(buildWebCandidate(classIndex, {
                cx, cy, cz,
                rx: radius * (0.9 + 0.2 * h(1)),
                ry: vertical,
                rz: radius * (0.9 + 0.2 * h(2)),
                attempt: ix * (faceSampleMax + 1) + iz,
                urbanRow: boxIndex >= urbanFirstRow,
              }, h))) {
                placed = true;
                break;
              }
            }
            if (placed) break;
          }
        }
      }
      continue;
    }

    if (height < minHeight) continue;
    for (let side = 0; side < sides.length; side += 1) {
      const [sx, sz] = sides[side]!;
      const diagonal = sx !== 0 && sz !== 0;
      // A face is sampled along its own width, so a long facade carries routes down its length.
      const faceWidth = sx !== 0 ? depth : width;
      const samples = diagonal ? 1
        : Math.max(1, Math.min(faceSampleMax, Math.round(faceWidth / facePitchM)));
      for (let sample = 0; sample < samples; sample += 1) {
        const lateral = samples === 1 ? 0 : -0.45 + 0.9 * (sample / (samples - 1));
        const h = (channel: number): number => trafficWebHash(box.id * 0x45d9 + seed,
          (side * (faceSampleMax + 1) + sample) * 48 + channel);
        const faceX = midX + Math.sign(sx) * width * 0.5 + (!diagonal && sz !== 0 ? lateral * width : 0);
        const faceZ = midZ + Math.sign(sz) * depth * 0.5 + (!diagonal && sx !== 0 ? lateral * depth : 0);
        // March out of the face until the thinnest run of the class clears, then keep going while it
        // clears. The run is held just off the face: a camera inside the city sees the faces around
        // it, and traffic against the face it looks at is in the view.
        let entry = -1;
        let exit = -1;
        for (let out = thinnest; out <= searchM; out += 6) {
          const clear = free(faceX + sx * out, midY, faceZ + sz * out, thinnest);
          if (clear && entry < 0) entry = out;
          if (clear) exit = out;
          if (!clear && entry >= 0) break;
        }
        if (entry < 0) continue;
        const centreOut = Math.min(entry + 4, (entry + exit) * 0.5);
        const gapHalfWidth = Math.max(thinnest, (exit - entry) * 0.5 + thinnest);
        const cx = faceX + sx * centreOut;
        const cz = faceZ + sz * centreOut;
        const key = cellKey(cx, midY, cz, TRAFFIC_WEB_GAP_DEDUPE_M, TRAFFIC_WEB_GAP_DEDUPE_M);
        if (taken.has(key)) continue;
        let placedAny = false;
        for (const across of acrossLadder) {
          if (webHalfWidth(classIndex, across) > gapHalfWidth) continue;
          for (const along of alongLadder) {
            for (const vertical of verticalLadder) {
              // A run climbs no further than it runs. A long run sweeps up a facade; a short one is
              // a compact loop, and a column of them covers the height a single tall loop only
              // passes through for part of each lap.
              if (vertical > along + 16) continue;
              // The run lies along the face: the thin axis crosses the gap, the long axis follows
              // the facade, and the climb carries it up the mass.
              const alongX = sz !== 0 && sx === 0;
              const rx = (alongX ? along : across) * (0.92 + 0.16 * h(1));
              const rz = (alongX ? across : along) * (0.92 + 0.16 * h(2));
              const ry = Math.min(vertical, height * 0.45);
              const pitch = ry * 2;
              const levels = Math.max(1, Math.round(height / pitch));
              // The middle level is tried first: a shape that cannot fit there is abandoned before
              // the whole height is tiled with it.
              const first = levels >> 1;
              for (let order = 0; order < levels; order += 1) {
                const level = order === 0 ? first : order <= first ? order - 1 : order;
                const levelY = box.minY + (level + 0.5) * (height / levels);
                const curve = buildWebCandidate(classIndex, {
                  cx,
                  cy: levelY + (h(13) - 0.5) * pitch * 0.2,
                  cz,
                  rx,
                  ry,
                  rz,
                  attempt: side * (faceSampleMax + 1) + sample,
                }, h);
                if (!offer(curve)) {
                  if (order === 0) break;
                  continue;
                }
                placedAny = true;
              }
              if (placedAny) break;
            }
            if (placedAny) break;
          }
          if (placedAny) break;
        }
        if (placedAny) taken.add(key);
      }
    }
  }
  return accepted;
}

interface WebSearchCounters {
  tested: number;
  clear: number;
  /** Cheap slot probes: one indexed cube query each. */
  probes: number;
}

/**
 * Cheap rejection: one cube around the candidate centre. A centre inside a tower can never carry a
 * clear curve, and a dense stratum is mostly such centres, so this keeps the search affordable
 * without weakening the acceptance test below, which still bounds the complete curve.
 */
function centreIsClear(index: WebSearchIndex, obstacles: TrafficCorridorObstacles, curve: TrafficWebCandidate): boolean {
  return !searchCubeBlocked(index, obstacles, curve.cx, curve.cx, curve.cy, curve.cy,
    curve.cz, curve.cz, curve.provenReachM);
}

/** True when the complete curve envelope clears every authoritative box. */
function curveIsClear(
  index: WebSearchIndex,
  obstacles: TrafficCorridorObstacles,
  curve: TrafficWebCandidate,
  counters: WebSearchCounters,
): boolean {
  counters.tested += 1;
  if (!centreIsClear(index, obstacles, curve)) return false;
  // One envelope over the complete curve first. Its bound is the union of every arc envelope and
  // more, so clearing it clears them all: a small route is then accepted in a single query, and only
  // a route whose whole box is blocked pays for the arc-by-arc refinement below.
  counters.tested += 1;
  const whole = trafficWebSegmentBounds(curve, 0, 1);
  if (!searchCubeBlocked(index, obstacles, whole.minX, whole.maxX, whole.minY, whole.maxY,
    whole.minZ, whole.maxZ, curve.provenReachM)) {
    counters.clear += 1;
    return true;
  }
  for (let segment = 0; segment < TRAFFIC_WEB_SEGMENTS; segment += 1) {
    const arc = trafficWebSegmentBounds(curve, segment);
    counters.tested += 1;
    if (searchCubeBlocked(index, obstacles, arc.minX, arc.maxX, arc.minY, arc.maxY,
      arc.minZ, arc.maxZ, curve.provenReachM)) return false;
    counters.clear += 1;
  }
  return true;
}

/** Placeholder owner during the search. Certification replays the envelopes with real source ids. */
const WEB_SEARCH_IDS: readonly number[] = Object.freeze([0]);

/** A geometry route no wider than this is a pocket loop, and carries pocket dwell. */
export const TRAFFIC_WEB_POCKET_RADIUS_M = 48;
/** Cars on a pocket loop, at phases spaced around it. */
export const TRAFFIC_WEB_POCKET_CARS = 3;

/** Cell pitch of the curve reach index, metres. */
export const TRAFFIC_WEB_REACH_CELL_M = 1536;

/** Cell of the reach index a world point falls in. Shared by the build and every query. */
export function trafficWebReachCell(
  model: Pick<TrafficWebModel, 'reachCells' | 'reachOrigin'>,
  x: number,
  y: number,
  z: number,
): number {
  const clamp = (value: number, limit: number): number => value < 0 ? 0 : value > limit ? limit : value;
  const ix = clamp(Math.floor((x - model.reachOrigin[0]) / TRAFFIC_WEB_REACH_CELL_M), model.reachCells[0] - 1);
  const iy = clamp(Math.floor((y - model.reachOrigin[1]) / TRAFFIC_WEB_REACH_CELL_M), model.reachCells[1] - 1);
  const iz = clamp(Math.floor((z - model.reachOrigin[2]) / TRAFFIC_WEB_REACH_CELL_M), model.reachCells[2] - 1);
  return (iz * model.reachCells[1] + iy) * model.reachCells[0] + ix;
}

function buildCurveReachIndex(curves: readonly TrafficWebCurve[]): {
  cells: readonly [number, number, number];
  origin: readonly [number, number, number];
  start: Int32Array;
  items: Int32Array;
} {
  const pad = 1024;
  const origin: readonly [number, number, number] = [
    TRAFFIC_WEB_BOUNDS.minX - pad, TRAFFIC_WEB_BOUNDS.minY - pad, TRAFFIC_WEB_BOUNDS.minZ - pad];
  const cells: readonly [number, number, number] = [
    Math.ceil((TRAFFIC_WEB_BOUNDS.maxX + pad - origin[0]) / TRAFFIC_WEB_REACH_CELL_M),
    Math.ceil((TRAFFIC_WEB_BOUNDS.maxY + pad - origin[1]) / TRAFFIC_WEB_REACH_CELL_M),
    Math.ceil((TRAFFIC_WEB_BOUNDS.maxZ + pad - origin[2]) / TRAFFIC_WEB_REACH_CELL_M)];
  const total = cells[0] * cells[1] * cells[2];
  const start = new Int32Array(total + 1);
  const clamp = (value: number, limit: number): number => value < 0 ? 0 : value > limit ? limit : value;
  const span = (curve: TrafficWebCurve): readonly [number, number, number, number, number, number] => [
    clamp(Math.floor((curve.cx - curve.boundRadiusM - origin[0]) / TRAFFIC_WEB_REACH_CELL_M), cells[0] - 1),
    clamp(Math.floor((curve.cx + curve.boundRadiusM - origin[0]) / TRAFFIC_WEB_REACH_CELL_M), cells[0] - 1),
    clamp(Math.floor((curve.cy - curve.boundRadiusM - origin[1]) / TRAFFIC_WEB_REACH_CELL_M), cells[1] - 1),
    clamp(Math.floor((curve.cy + curve.boundRadiusM - origin[1]) / TRAFFIC_WEB_REACH_CELL_M), cells[1] - 1),
    clamp(Math.floor((curve.cz - curve.boundRadiusM - origin[2]) / TRAFFIC_WEB_REACH_CELL_M), cells[2] - 1),
    clamp(Math.floor((curve.cz + curve.boundRadiusM - origin[2]) / TRAFFIC_WEB_REACH_CELL_M), cells[2] - 1)];
  for (const curve of curves) {
    const [x0, x1, y0, y1, z0, z1] = span(curve);
    for (let iz = z0; iz <= z1; iz += 1) {
      for (let iy = y0; iy <= y1; iy += 1) {
        for (let ix = x0; ix <= x1; ix += 1) start[(iz * cells[1] + iy) * cells[0] + ix + 1]! += 1;
      }
    }
  }
  for (let cell = 0; cell < total; cell += 1) start[cell + 1]! += start[cell]!;
  const items = new Int32Array(start[total]!);
  const cursor = new Int32Array(start.subarray(0, total));
  for (const curve of curves) {
    const [x0, x1, y0, y1, z0, z1] = span(curve);
    for (let iz = z0; iz <= z1; iz += 1) {
      for (let iy = y0; iy <= y1; iy += 1) {
        for (let ix = x0; ix <= x1; ix += 1) {
          const cell = (iz * cells[1] + iy) * cells[0] + ix;
          items[cursor[cell]!] = curve.id;
          cursor[cell]! += 1;
        }
      }
    }
  }
  return { cells, origin, start, items };
}

const webModelCache = new Map<number, TrafficWebModel>();

/**
 * Removes urban under-loops until the city keeps at most `routeLimit` routes.
 *
 * Only urban under-loops are removed. An avenue route is never removed. Each urban loop gets a hash
 * of its own centre, and the loops with the lowest hashes go first, so the choice does not depend
 * on the order of any Map. Removing a route cannot make a kept route unclear, so every kept route
 * keeps its certificate.
 *
 * When the urban loops run out first, the city keeps more routes than the limit. This is not an
 * error. The open-air routes alone can exceed the limit.
 */
function thinUrbanUnderRoutes(byPass: readonly (readonly TrafficWebCurve[])[], routeLimit: number): { kept: TrafficWebCurve[][]; thinning: TrafficWebThinning } {
  let routesBefore = 0;
  const urban: { curve: TrafficWebCurve; key: number; order: number }[] = [];
  for (const list of byPass) {
    for (const curve of list) {
      if (curve.urbanRow) {
        const key = trafficWebHash(Math.round(curve.cx * 16) * 31 + Math.round(curve.cz * 16),
          Math.round(curve.cy * 16));
        urban.push({ curve, key, order: routesBefore });
      }
      routesBefore += 1;
    }
  }
  const excess = Math.min(Math.max(routesBefore - routeLimit, 0), urban.length);
  urban.sort((a, b) => a.key - b.key || a.order - b.order);
  const removed = new Set<TrafficWebCurve>();
  for (let i = 0; i < excess; i += 1) removed.add(urban[i]!.curve);
  const kept = byPass.map(list => list.filter(curve => !removed.has(curve)));
  return {
    kept,
    thinning: { routesBefore, urbanBefore: urban.length, urbanAfter: urban.length - excess },
  };
}

/**
 * Every certified city web for a seed. Cached, so the renderer, the CPU mirror and the route
 * certificate all read one model.
 */
export function trafficWebModel(seed: number): TrafficWebModel {
  const cached = webModelCache.get(seed);
  if (cached !== undefined) return cached;
  const obstacles = deriveTrafficCorridorObstacles(seed);
  const counters: WebSearchCounters = { tested: 0, clear: 0, probes: 0 };
  const searchIndex = buildWebSearchIndex(obstacles);
  const byPass: TrafficWebCurve[][] = [];
  for (let pass = 0; pass < TRAFFIC_WEB_PASSES; pass += 1) {
    const webClass = TRAFFIC_WEB_CLASSES[pass]!;
    if (webClass.source === 'geometry') {
      // One round per stratum at a time, so any prefix of the population reaches every stratum that
      // holds a geometry route instead of filling one district first.
      const byCell = new Map<number, TrafficWebCurve[]>();
      for (const curve of geometryWebCurves(searchIndex, obstacles, pass, seed, counters)) {
        const list = byCell.get(curve.cell);
        if (list === undefined) byCell.set(curve.cell, [curve]);
        else if (list.length < (webClass.rounds ?? 4)) list.push(curve);
      }
      const rounds = webClass.rounds ?? 4;
      for (let round = 0; round < rounds; round += 1) {
        const list: TrafficWebCurve[] = [];
        for (let cell = 0; cell < TRAFFIC_WEB_CELL_COUNT; cell += 1) {
          const curve = byCell.get(cell)?.[round];
          if (curve === undefined) continue;
          list.push(curve);
        }
        if (list.length > 0) byPass.push(list);
      }
      continue;
    }
    const list: TrafficWebCurve[] = [];
    byPass.push(list);
    for (let cellY = 0; cellY < TRAFFIC_WEB_CELLS_Y; cellY += 1) {
      for (let cellZ = 0; cellZ < TRAFFIC_WEB_CELLS_Z; cellZ += 1) {
        for (let cellX = 0; cellX < TRAFFIC_WEB_CELLS_X; cellX += 1) {
          const cell = (cellY * TRAFFIC_WEB_CELLS_Z + cellZ) * TRAFFIC_WEB_CELLS_X + cellX;
          for (let attempt = 0; attempt < TRAFFIC_WEB_ATTEMPTS; attempt += 1) {
            const candidate = candidateCurve(cell, cellX, cellY, cellZ, pass, attempt, seed);
            if (!curveIsClear(searchIndex, obstacles, candidate, counters)) continue;
            const finalized = finalizeWebCurve(candidate);
            if (webMinimumSpeedBoundMps(finalized) < TRAFFIC_WEB_MIN_WORLD_SPEED_MPS) continue;
            list.push(finalized);
            break;
          }
        }
      }
    }
  }
  // Pass-major order: one route per stratum before any stratum receives a second one. A prefix of
  // the car population therefore reaches every stratum that holds a route.
  const { kept, thinning } = thinUrbanUnderRoutes(byPass, TRAFFIC_WEB_ROUTE_LIMIT);
  const populatedCells = new Set<number>();
  for (const list of kept) for (const curve of list) populatedCells.add(curve.cell);
  const curves: TrafficWebCurve[] = [];
  const identified: TrafficWebCurve[][] = [];
  for (const list of kept) {
    const row: TrafficWebCurve[] = [];
    for (const curve of list) {
      const placed = Object.freeze({ ...curve, id: curves.length });
      curves.push(placed);
      row.push(placed);
    }
    identified.push(row);
  }
  if (curves.length === 0) throw new Error('SKYRIVER_TRAFFIC_WEB_MODEL_EMPTY');
  const textureHeight = trafficWebTextureHeight(curves.length);
  const data = new Float32Array(TRAFFIC_WEB_TEXTURE_WIDTH * textureHeight * 4);
  const centreRadius = new Float32Array(curves.length * 4);
  const classCurveCounts = new Array<number>(TRAFFIC_WEB_CLASSES.length).fill(0);
  for (const curve of curves) {
    classCurveCounts[curve.classIndex] = (classCurveCounts[curve.classIndex] ?? 0) + 1;
    const base = trafficWebRecordOffset(curve.id);
    data[base] = curve.cx;
    data[base + 1] = curve.cy;
    data[base + 2] = curve.cz;
    data[base + 3] = curve.lengthM;
    data[base + 4] = curve.rx;
    data[base + 5] = curve.ry;
    data[base + 6] = curve.rz;
    data[base + 7] = curve.phaseY;
    data[base + 8] = curve.hx;
    data[base + 9] = curve.hy;
    data[base + 10] = curve.hz;
    data[base + 11] = curve.forkStartU;
    data[base + 12] = curve.forkDx;
    data[base + 13] = curve.forkDy;
    data[base + 14] = curve.forkDz;
    data[base + 15] = curve.forkLenU;
    // Texel 4 carries what the class decides per source: the shader reads the spread, and the CPU
    // and the certificate read the reach and the class from the same record.
    data[base + 16] = curve.spreadM;
    data[base + 17] = curve.maxSourceReachM;
    data[base + 18] = curve.classIndex;
    data[base + 19] = curve.boundRadiusM;
    centreRadius[curve.id * 4] = curve.cx;
    centreRadius[curve.id * 4 + 1] = curve.cy;
    centreRadius[curve.id * 4 + 2] = curve.cz;
    centreRadius[curve.id * 4 + 3] = curve.boundRadiusM;
  }
  // Car slots, round by round: every curve receives its first car before any curve receives a
  // second, so a short population still reaches every class and every stratum.
  const maxWeight = curves.reduce((top, curve) => Math.max(top, curve.carWeight), 0);
  const slots: number[] = [];
  const phases: number[] = [];
  for (let round = 0; round < maxWeight; round += 1) {
    // Long open-air routes receive extra cars before small pockets.
    for (let pass = 0; pass < identified.length; pass += 1) {
      const list = identified[pass]!;
      for (const curve of list) {
        if (curve.carWeight <= round) continue;
        slots.push(curve.id);
        // Spaced around the loop, so one car of a pocket is in view while another is behind it.
        phases.push(round / curve.carWeight);
      }
    }
  }
  const slotCurves = Uint32Array.from(slots);
  const slotPhases = Float32Array.from(phases);

  const reach = buildCurveReachIndex(curves);

  const model: TrafficWebModel = Object.freeze({
    seed,
    curves: Object.freeze(curves),
    curveCount: curves.length,
    data,
    textureWidth: TRAFFIC_WEB_TEXTURE_WIDTH,
    textureHeight,
    classCurveCounts: Object.freeze(classCurveCounts),
    thinning,
    centreRadius,
    slotCurves,
    slotPhases,
    slotCount: slotCurves.length,
    reachCellM: TRAFFIC_WEB_REACH_CELL_M,
    reachCells: reach.cells,
    reachOrigin: reach.origin,
    reachStart: reach.start,
    reachItems: reach.items,
    populatedCells: populatedCells.size,
    cellCount: TRAFFIC_WEB_CELL_COUNT,
    componentCount: obstacles.componentCount,
    ownerDigest: obstacles.ownerDigest,
    testedEnvelopes: counters.tested,
    clearEnvelopes: counters.clear,
    slotProbes: counters.probes,
  });
  webModelCache.set(seed, model);
  return model;
}

export const TRAFFIC_WEB_PACKED_FLOAT_COLUMNS = 19;

export interface PackedTrafficWebModel {
  readonly seed: number;
  readonly curveCount: number;
  readonly componentCount: number;
  readonly ownerDigest: string;
  readonly thinning: TrafficWebThinning;
  readonly testedEnvelopes: number;
  readonly clearEnvelopes: number;
  readonly slotProbes: number;
  readonly cell: Uint16Array;
  readonly pass: Uint8Array;
  readonly classIndex: Uint8Array;
  readonly carWeight: Uint16Array;
  readonly direction: Int8Array;
  readonly attempt: Uint16Array;
  readonly urbanRow: Uint8Array;
  /** Column-major Float64Array of length curveCount * TRAFFIC_WEB_PACKED_FLOAT_COLUMNS. */
  readonly floats: Float64Array;
  readonly slotCurves: Uint32Array;
  readonly slotPhases: Float32Array;
}

/** Build-time serializer: packs a derived TrafficWebModel into compact column-major typed arrays. */
export function packTrafficWebModel(model: TrafficWebModel): PackedTrafficWebModel {
  const n = model.curveCount;
  const cell = new Uint16Array(n);
  const pass = new Uint8Array(n);
  const classIndex = new Uint8Array(n);
  const carWeight = new Uint16Array(n);
  const direction = new Int8Array(n);
  const attempt = new Uint16Array(n);
  const urbanRow = new Uint8Array(n);
  const floats = new Float64Array(n * TRAFFIC_WEB_PACKED_FLOAT_COLUMNS);
  for (let i = 0; i < n; i += 1) {
    const c = model.curves[i]!;
    cell[i] = c.cell;
    pass[i] = c.pass;
    classIndex[i] = c.classIndex;
    carWeight[i] = c.carWeight;
    direction[i] = c.direction;
    attempt[i] = c.attempt;
    urbanRow[i] = c.urbanRow ? 1 : 0;
    floats[i] = c.cx;
    floats[n + i] = c.cy;
    floats[2 * n + i] = c.cz;
    floats[3 * n + i] = c.rx;
    floats[4 * n + i] = c.ry;
    floats[5 * n + i] = c.rz;
    floats[6 * n + i] = c.phaseY;
    floats[7 * n + i] = c.hx;
    floats[8 * n + i] = c.hy;
    floats[9 * n + i] = c.hz;
    floats[10 * n + i] = c.forkStartU;
    floats[11 * n + i] = c.forkLenU;
    floats[12 * n + i] = c.forkDx;
    floats[13 * n + i] = c.forkDy;
    floats[14 * n + i] = c.forkDz;
    floats[15 * n + i] = c.lengthM;
    floats[16 * n + i] = c.nominalSpeedMps;
    floats[17 * n + i] = c.boundRadiusM;
    floats[18 * n + i] = c.provenReachM;
  }
  return Object.freeze({
    seed: model.seed,
    curveCount: n,
    componentCount: model.componentCount,
    ownerDigest: model.ownerDigest,
    thinning: Object.freeze({ ...model.thinning }),
    testedEnvelopes: model.testedEnvelopes,
    clearEnvelopes: model.clearEnvelopes,
    slotProbes: model.slotProbes,
    cell,
    pass,
    classIndex,
    carWeight,
    direction,
    attempt,
    urbanRow,
    floats,
    slotCurves: new Uint32Array(model.slotCurves),
    slotPhases: new Float32Array(model.slotPhases),
  });
}

/**
 * Installs a precomputed TrafficWebModel for `seed` after verifying it matches the active
 * physical corridor obstacles (`ownerDigest` and `componentCount`).
 */
export function installTrafficWebModel(seed: number, packed: PackedTrafficWebModel): TrafficWebModel {
  if (packed.seed !== seed) throw new Error(`SKYRIVER_TRAFFIC_WEB_SEAL_SEED:${seed}:${packed.seed}`);
  const obstacles = deriveTrafficCorridorObstacles(seed);
  if (packed.ownerDigest !== obstacles.ownerDigest || packed.componentCount !== obstacles.componentCount) {
    throw new Error(`SKYRIVER_TRAFFIC_WEB_SEAL_OBSTACLES:${seed}:${packed.ownerDigest}:${obstacles.ownerDigest}`);
  }
  const n = packed.curveCount;
  if (n <= 0 || packed.floats.length !== n * TRAFFIC_WEB_PACKED_FLOAT_COLUMNS) {
    throw new Error(`SKYRIVER_TRAFFIC_WEB_SEAL_SIZE:${n}`);
  }
  const curves = new Array<TrafficWebCurve>(n);
  const textureHeight = trafficWebTextureHeight(n);
  const data = new Float32Array(TRAFFIC_WEB_TEXTURE_WIDTH * textureHeight * 4);
  const centreRadius = new Float32Array(n * 4);
  const classCurveCounts = new Array<number>(TRAFFIC_WEB_CLASSES.length).fill(0);
  const populatedCells = new Set<number>();
  const { cell, pass, classIndex, carWeight, direction, attempt, urbanRow, floats } = packed;

  for (let i = 0; i < n; i += 1) {
    const ci = classIndex[i]!;
    const webClass = TRAFFIC_WEB_CLASSES[ci];
    if (webClass === undefined) throw new Error(`SKYRIVER_TRAFFIC_WEB_SEAL_CLASS:${i}:${ci}`);
    const cellVal = cell[i]!;
    const cellX = cellVal % TRAFFIC_WEB_CELLS_X;
    const cellZ = Math.floor(cellVal / TRAFFIC_WEB_CELLS_X) % TRAFFIC_WEB_CELLS_Z;
    const cellY = Math.floor(cellVal / (TRAFFIC_WEB_CELLS_X * TRAFFIC_WEB_CELLS_Z));
    const dir = direction[i] === -1 ? -1 : 1;
    const cx = floats[i]!;
    const cy = floats[n + i]!;
    const cz = floats[2 * n + i]!;
    const rx = floats[3 * n + i]!;
    const ry = floats[4 * n + i]!;
    const rz = floats[5 * n + i]!;
    const phaseY = floats[6 * n + i]!;
    const hx = floats[7 * n + i]!;
    const hy = floats[8 * n + i]!;
    const hz = floats[9 * n + i]!;
    const forkStartU = floats[10 * n + i]!;
    const forkLenU = floats[11 * n + i]!;
    const forkDx = floats[12 * n + i]!;
    const forkDy = floats[13 * n + i]!;
    const forkDz = floats[14 * n + i]!;
    const lengthM = floats[15 * n + i]!;
    const nominalSpeedMps = floats[16 * n + i]!;
    const boundRadiusM = floats[17 * n + i]!;
    const provenReachM = floats[18 * n + i]!;

    const curve: TrafficWebCurve = Object.freeze({
      id: i,
      cell: cellVal,
      cellX,
      cellY,
      cellZ,
      pass: pass[i]!,
      classIndex: ci,
      className: webClass.name,
      spreadM: webClass.spreadM,
      maxSourceReachM: webClass.maxSourceReachM,
      provenReachM,
      profile: webClass.profile,
      scale: webClass.scale,
      carWeight: carWeight[i]!,
      cx,
      cy,
      cz,
      rx,
      ry,
      rz,
      phaseY,
      hx,
      hy,
      hz,
      forkStartU,
      forkLenU,
      forkDx,
      forkDy,
      forkDz,
      lengthM,
      nominalSpeedMps,
      direction: dir,
      boundRadiusM,
      attempt: attempt[i]!,
      urbanRow: urbanRow[i]! !== 0,
    });
    curves[i] = curve;
    populatedCells.add(cellVal);
    classCurveCounts[ci] = (classCurveCounts[ci] ?? 0) + 1;

    const base = trafficWebRecordOffset(i);
    data[base] = cx;
    data[base + 1] = cy;
    data[base + 2] = cz;
    data[base + 3] = lengthM;
    data[base + 4] = rx;
    data[base + 5] = ry;
    data[base + 6] = rz;
    data[base + 7] = phaseY;
    data[base + 8] = hx;
    data[base + 9] = hy;
    data[base + 10] = hz;
    data[base + 11] = forkStartU;
    data[base + 12] = forkDx;
    data[base + 13] = forkDy;
    data[base + 14] = forkDz;
    data[base + 15] = forkLenU;
    data[base + 16] = webClass.spreadM;
    data[base + 17] = webClass.maxSourceReachM;
    data[base + 18] = ci;
    data[base + 19] = boundRadiusM;

    centreRadius[i * 4] = cx;
    centreRadius[i * 4 + 1] = cy;
    centreRadius[i * 4 + 2] = cz;
    centreRadius[i * 4 + 3] = boundRadiusM;
  }

  const slotCurves = new Uint32Array(packed.slotCurves);
  const slotPhases = new Float32Array(packed.slotPhases);
  const reach = buildCurveReachIndex(curves);

  const model: TrafficWebModel = Object.freeze({
    seed,
    curves: Object.freeze(curves),
    curveCount: n,
    data,
    textureWidth: TRAFFIC_WEB_TEXTURE_WIDTH,
    textureHeight,
    classCurveCounts: Object.freeze(classCurveCounts),
    thinning: Object.freeze({ ...packed.thinning }),
    centreRadius,
    slotCurves,
    slotPhases,
    slotCount: slotCurves.length,
    reachCellM: TRAFFIC_WEB_REACH_CELL_M,
    reachCells: reach.cells,
    reachOrigin: reach.origin,
    reachStart: reach.start,
    reachItems: reach.items,
    populatedCells: populatedCells.size,
    cellCount: TRAFFIC_WEB_CELL_COUNT,
    componentCount: obstacles.componentCount,
    ownerDigest: obstacles.ownerDigest,
    testedEnvelopes: packed.testedEnvelopes,
    clearEnvelopes: packed.clearEnvelopes,
    slotProbes: packed.slotProbes,
  });
  webModelCache.set(seed, model);
  return model;
}

/**
 * The route, branch, direction, speed and arc of city car `index`.
 *
 * The curve comes from the index itself, not from a hash: the index picks a car slot, and the slots
 * are interleaved by round, class and stratum, so any prefix of the population covers the whole
 * volume and every class while a sweeping route still carries more cars than a pocket loop. Clumps,
 * branch choice and speed stay seeded per car.
 */
export function trafficWebAssignment(
  model: TrafficWebModel,
  index: number,
  salt: number,
  out: TrafficWebAssignment,
): void {
  if (!Number.isInteger(index) || index < 0) throw new Error(`SKYRIVER_TRAFFIC_WEB_INDEX_INVALID:${index}`);
  const slotIndex = index % model.slotCount;
  const curveIndex = model.slotCurves[slotIndex]!;
  const curve = model.curves[curveIndex]!;
  // Density pulses, as on the canyon paths: cars arrive in clumps with gaps between them.
  const pulses = 6 + (curveIndex % 5);
  const slot = trafficWebHash(index + salt, 0x5701) * pulses;
  const pulse = Math.floor(slot);
  const sub = slot - pulse;
  const bunch = 0.35 + 0.3 * trafficWebHash(curveIndex * 97 + pulse, 0x5702);
  const wave = sub - (bunch / TAU) * Math.sin(TAU * sub);
  const shift = trafficWebHash(curveIndex * 131, 0x5703);
  out.curve = curveIndex;
  out.profile = curve.profile;
  out.scale = curve.scale;
  out.pulse = pulse;
  out.forkBits = trafficWebHash(index + salt, 0x5704) < TRAFFIC_WEB_FORK_TAKE_SHARE ? 1 : 0;
  out.direction = curve.direction;
  out.speedMps = curve.nominalSpeedMps * (TRAFFIC_WEB_MIN_SPEED_MULTIPLIER + 0.3 * trafficWebHash(index + salt, 0x5705));
  if (curve.carWeight > 1) {
    // The slot's own phase, with a small seeded jitter inside its share of the loop.
    const share = 1 / curve.carWeight;
    const jitter = trafficWebHash(index + salt, 0x5706) * share * 0.5;
    const arc = model.slotPhases[slotIndex]! + jitter;
    out.arcU = arc - Math.floor(arc);
    return;
  }
  const rawArc = (pulse + wave) / pulses + shift;
  out.arcU = rawArc - Math.floor(rawArc);
}

/** Principal axes of the full 3D first harmonic, from its two coefficient vectors. */
function webPrincipalAxes(rx: number, ry: number, rz: number, phase: number): { minorM: number; ratio: number } {
  const ay = ry * Math.sin(phase), by = ry * Math.cos(phase);
  const aa = rx * rx + ay * ay, bb = rz * rz + by * by, ab = ay * by;
  const trace = aa + bb;
  const gap = Math.hypot(aa - bb, 2 * ab);
  const major2 = (trace + gap) / 2;
  const minor2 = (aa * bb - ab * ab) / major2;
  return { minorM: Math.sqrt(minor2), ratio: Math.sqrt(major2 / minor2) };
}

/** Bound the derivative over the whole path, then apply the slowest source clock. */
function webMinimumSpeedBoundMps(curve: TrafficWebCurve): number {
  const axes = webPrincipalAxes(curve.rx, curve.ry, curve.rz, curve.phaseY);
  const harmonic = 2 * Math.max(Math.abs(curve.hx), Math.hypot(curve.hy, curve.hz));
  // Each fork ramp uses half the window. Its maximum derivative is 3.75 / forkLenU.
  const fork = Math.hypot(curve.forkDx, curve.forkDy, curve.forkDz) * 3.75 / (curve.forkLenU * TAU);
  return TRAFFIC_WEB_MIN_SPEED_MULTIPLIER * curve.nominalSpeedMps * TAU / curve.lengthM
    * Math.max(0, axes.minorM - harmonic - fork);
}
