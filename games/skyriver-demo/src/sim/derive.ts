/**
 * @file derive.ts — the simulation's view of the seeded world: the city lots, the authoritative
 * solid set, and the traffic parameters.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html, .plans/open-city.html):
 *   Design "Sim ↔ render split" — city layout is cached once at boot and never evaluated inside
 *     step(); traffic transforms are presentation-derived and never feed simulation.
 *   Design "Identity & session config" — the seed drives all derive* functions, so a peer or replay
 *     reproduces the same city and traffic.
 *   D1 — open world model: the 12.8 km warp loop is the tour/stream backbone.
 *   D2 — authoritative component set: generated through the recipe, digest-equal across sim, oracle
 *     and presentation.
 *   D3 — deliberate sim-contract procedure for identity hashes and fixture re-records.
 *
 * WHAT CHANGED, AND WHY THE OLD DERIVATION WAS WRONG
 * --------------------------------------------------
 * `deriveBlockBoxes` used to invent its *own* little field of block boxes — a 9 by 9 grid of 32..48 m
 * footprints between x,z = -320..320 — and then iterate: simulate flight and the presented camera
 * against that field, carve the roofs of whatever the camera swung through, and repeat until nothing
 * moved. Measured on seed 424242 it converged on thirty boxes near the origin, while the renderer
 * drew 6,370 masses and 14,631 trim pieces across a 12.8 km loop. The simulation therefore collided
 * with almost nothing the player could see, and the player saw the shuttle fly through concrete.
 *
 * The derivation was also recursive by construction: a solid depended on the pose history, the pose
 * history depended on the solids, and the layout the geometry was generated from carried the solids
 * inside it. Three things fix that, and all three are structural rather than tuned:
 *
 *   1. The layout carries no solids (world/layout.ts). A lot grid cannot contain a collision shape,
 *      so geometry generation cannot ask for one.
 *   2. The solid set is derived from the drawn component list (world/solids.ts) and never from a
 *      simulated pose. Nothing carves a roof to make room for a camera any more; the route is kept
 *      clear by the route planner inside the recipe (cityGeometry.ts createCityRouteBlocker), which
 *      is a shape-generation probe with no access to solids.
 *   3. The simulation holds a query over that set, not a list of boxes, so it can never mistake a
 *      broad-phase AABB for a collision shape.
 *
 * This module is now a thin, named boundary: it re-exports the two world artifacts the simulation
 * needs and owns the traffic parameters. No renderer type and no GL type appears here.
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';

export { MAX_CITY_TOWERS, SKYRIVER_CITY_VOID_BASE_Y, type SkyriverTower } from '../world/layout';

/**
 * The public city layout. It carries `boxes`: the full authoritative physical component set, which
 * plan D2 requires this consumer, `presentCityLayout(...)` and the sim config to agree on exactly.
 */
export type { SkyriverAuthoritativeCityLayout as SkyriverCityLayout } from '../world/cityAuthority';
export { deriveCityLayout, presentCityLayout } from '../world/cityAuthority';

export {
  SKYRIVER_COMPONENT_TOWER,
  SKYRIVER_COMPONENT_TRIM,
  createSkyriverSolidQuery,
  deriveBlockBoxes,
  deriveCitySolidQuery,
  deriveCitySolids,
  skyriverSolidQueryFor,
  type SkyriverBlockBox,
  type SkyriverCitySolids,
  type SkyriverSolidComponent,
  type SkyriverSolidContact,
  type SkyriverSolidIndex,
  type SkyriverSolidQuery,
} from '../world/solids';

export { SKYRIVER_FLIGHT_BOUNDS, SKYRIVER_ROUTE_EXTENT, type SkyriverBounds } from '../world/flightBounds';

export const TRAFFIC_BAND_COUNT = 8;
export const TRAFFIC_ARCHETYPE_COUNT = 3;
export const TRAFFIC_MIN_ALTITUDE_M = 200;
export const TRAFFIC_MAX_ALTITUDE_M = 1600;
/** Headroom above the plan's top quality tier of 2,400 cars. */
export const TRAFFIC_MAX_CARS = 4096;

const TRAFFIC_BAND_SPACING_M = (TRAFFIC_MAX_ALTITUDE_M - TRAFFIC_MIN_ALTITUDE_M) / (TRAFFIC_BAND_COUNT - 1);
const TRAFFIC_ALTITUDE_JITTER_M = 60;
const TRAFFIC_MIN_SPEED_MPS = 30;
const TRAFFIC_SPEED_SPAN_MPS = 60;
/** Phase denominator. A power of two keeps every phase exactly representable and strictly below 1. */
const TRAFFIC_PHASE_STEPS = 65_536;

export interface SkyriverTrafficParams {
  readonly seed: number;
  readonly count: number;
  /** Altitude band index, 0 .. TRAFFIC_BAND_COUNT - 1. */
  readonly band: Uint8Array;
  /** Lateral offset within the band, -1 .. 1. */
  readonly lane: Float32Array;
  /** Metres per second; the sign is the direction of travel along the band. */
  readonly speed: Float32Array;
  /** Position along the band at t = 0, in [0, 1). */
  readonly phase: Float32Array;
  /** Instanced mesh archetype, 0 .. TRAFFIC_ARCHETYPE_COUNT - 1. */
  readonly archetype: Uint8Array;
  /** Metres, banded across TRAFFIC_MIN_ALTITUDE_M .. TRAFFIC_MAX_ALTITUDE_M. */
  readonly altitude: Float32Array;
}

function fail(code: string): never {
  throw new Error(code);
}

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail('SKYRIVER_SEED_INVALID');
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Derives per-car traffic parameters into typed arrays, one entry per car.
 *
 * Bands are assigned round-robin so every altitude layer is populated at any car count, which is what
 * makes the stacked free-flight layers read as layers. Traffic never feeds simulation, so T4 can
 * evaluate these at interpolated time (tick + renderAlpha) for smooth 60 Hz motion over a 30 Hz sim.
 */
export function deriveTrafficParams(seed: number, count: number): SkyriverTrafficParams {
  assertSeed(seed);
  if (!Number.isInteger(count) || count < 1 || count > TRAFFIC_MAX_CARS) {
    fail('SKYRIVER_TRAFFIC_COUNT_INVALID');
  }

  const random = new DeterministicRandom(seed).fork('skyriver.traffic');
  const band = new Uint8Array(count);
  const lane = new Float32Array(count);
  const speed = new Float32Array(count);
  const phase = new Float32Array(count);
  const archetype = new Uint8Array(count);
  const altitude = new Float32Array(count);

  for (let car = 0; car < count; car += 1) {
    const carBand = car % TRAFFIC_BAND_COUNT;
    band[car] = carBand;
    // Even bands run one way, odd bands the other: counter-flowing streams, no road surfaces.
    const direction = carBand % 2 === 0 ? 1 : -1;
    lane[car] = random.nextInt(-1000, 1000) / 1000;
    speed[car] = direction * (TRAFFIC_MIN_SPEED_MPS + random.nextInt(0, TRAFFIC_SPEED_SPAN_MPS));
    phase[car] = random.nextInt(0, TRAFFIC_PHASE_STEPS - 1) / TRAFFIC_PHASE_STEPS;
    archetype[car] = random.nextInt(0, TRAFFIC_ARCHETYPE_COUNT - 1);
    const jitter = random.nextInt(-TRAFFIC_ALTITUDE_JITTER_M, TRAFFIC_ALTITUDE_JITTER_M);
    altitude[car] = clamp(
      TRAFFIC_MIN_ALTITUDE_M + carBand * TRAFFIC_BAND_SPACING_M + jitter,
      TRAFFIC_MIN_ALTITUDE_M,
      TRAFFIC_MAX_ALTITUDE_M,
    );
  }

  return { seed, count, band, lane, speed, phase, archetype, altitude };
}
