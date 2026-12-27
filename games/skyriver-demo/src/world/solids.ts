/**
 * @file solids.ts — the authoritative physical set: every drawn city component, as matter.
 *
 * Plan anchors (.plans/open-city.html): D2 "one full authoritative physical set generated through
 * the recipe", D8 "a neutral src/world recipe boundary".
 *
 * THE BOARD RULE — what has matter and what does not
 * --------------------------------------------------
 * Matter is exactly `deriveDrawnComponents`: every tower mass and every drawn trim, each kept as its
 * own component. An individual retained tower, setback tier, crown half, ledge, fin, equipment block,
 * bridge member, rib, band, cantilever, balcony, railing and roof-detail box is its own solid. There
 * is deliberately no per-owner envelope: an envelope would fill a split crown's gap, a skybridge's
 * opening and the air between two blocks of one building, and threading those gaps is the point of
 * the open city.
 *
 * Not matter:
 *   - neon signs and hero blades. They are emissive planes standing 0.45 m off a facade that is
 *     already solid (SKYRIVER_CITY.signStandoffM), so every point they occupy is inside the host
 *     component's own 14 m contact envelope.
 *   - the giant holograms. They are images, not planes on a facade: each one is offset 40 m from its
 *     host and stands above the hero it holds, so it is outside that host's envelope. It still has no
 *     matter. An image has no surface to touch.
 *   - lamps, halos, floodlight glows, rain and the volumetric light. A shader term has no surface.
 *   - the far impostor cards. A card *represents* a canonical structure, and that structure — the
 *     layer-2 or layer-3 mass box — is in this set at all times, in every tier and in both far
 *     modes. Where the pilot can actually approach one the renderer stops substituting the card and
 *     draws the exact boxes instead (world/cityGeometry.ts `collectPromotedFarTowers`, applied by
 *     render/city.ts on every frame update). The physical set never changes; only the representation
 *     does, and the promotion is keyed off the real warped world position rather than off an
 *     assumption that a world-axis rectangle keeps the carded layers away.
 *
 * The component rows are the public authority: `deriveCityLayout(seed).boxes`,
 * `presentCityLayout(...).boxes` and `createSkyriverSimConfig(...).boxes` are all this one array.
 */
import { deriveRawCityLayout, presentRawCityLayout } from './layout';
import { deriveDrawnComponents } from './cityGeometry';
import { AFFINE_STRIDE } from './affine';
import { unpackPhysicalAuthorityBytes } from './authorityBytes';
import { encodePhysicalComponent } from './physicalEncoding';
import {
  skyriverSolidQueryFor,
  type SkyriverSolidComponent,
  type SkyriverSolidQuery,
} from './solidQuery';

export {
  buildSkyriverSolidIndex,
  createSkyriverSolidQuery,
  skyriverSolidQueryFor,
  type SkyriverBlockBox,
  type SkyriverPoint3,
  type SkyriverSolidComponent,
  type SkyriverSolidContact,
  type SkyriverSolidIndex,
  type SkyriverSolidQuery,
} from './solidQuery';
export {
  SKYRIVER_COMPONENT_TOWER,
  SKYRIVER_COMPONENT_TRIM,
  type SkyriverComponentSourceKind,
} from './componentKind';

function fail(code: string): never {
  throw new Error(code);
}

export interface SkyriverCitySolids {
  readonly seed: number;
  readonly components: readonly SkyriverSolidComponent[];
  /** 64-bit FNV-1a over every component's id and uploaded matrix bits, as 16 hex digits. */
  readonly digest: string;
}

const solidsCache = new Map<number, SkyriverCitySolids>();

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail('SKYRIVER_SEED_INVALID');
}

/**
 * Two independent 32-bit FNV-1a streams over the same words, from different offset bases, printed as
 * one 64-bit digest. Integer-only and browser-safe: the digest has to be computable in a WebView,
 * where node:crypto does not exist, and it is a parity check rather than a security hash.
 */
const FNV32_PRIME = 0x01000193;

function fnv32(hash: number, word: number): number {
  return Math.imul(hash ^ word, FNV32_PRIME) >>> 0;
}

function fnvStep(hash: readonly [number, number], word: number): [number, number] {
  return [fnv32(hash[0]!, word), fnv32(hash[1]!, (word ^ 0x9e3779b9) >>> 0)];
}

function hex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

const bitsScratch = new DataView(new ArrayBuffer(4));

function floatBits(value: number): number {
  bitsScratch.setFloat32(0, value, true);
  return bitsScratch.getUint32(0, true);
}

/**
 * Builds the authoritative physical set for a seed.
 *
 * This is the only producer of solids. It takes the presented *raw* layout and the drawn component
 * list, and it never reads a solid back, so the recipe cannot recurse into itself — which is what the
 * previous block-box derivation did (it re-simulated flight and the presented camera against its own
 * output and carved roofs until the two agreed, and the result was thirty boxes near the origin for a
 * six-thousand mass city).
 */
export function deriveCitySolids(seed: number): SkyriverCitySolids {
  assertSeed(seed);
  const cached = solidsCache.get(seed);
  if (cached !== undefined) return cached;

  const layout = presentRawCityLayout(deriveRawCityLayout(seed));
  const drawn = deriveDrawnComponents(layout);
  if (drawn.length === 0) fail('SKYRIVER_SOLIDS_EMPTY');

  const components: SkyriverSolidComponent[] = [];
  let hash: [number, number] = [0x811c9dc5, 0x1000193f];

  for (let index = 0; index < drawn.length; index += 1) {
    const part = drawn[index]!;
    const component = encodePhysicalComponent(part);
    components.push(component);
    const id = component.id;
    hash = fnvStep(hash, id);
    for (let k = 0; k < AFFINE_STRIDE; k += 1) hash = fnvStep(hash, floatBits(component.matrix[k]!));
  }

  const solids: SkyriverCitySolids = Object.freeze({
    seed,
    components: Object.freeze(components),
    digest: hex8(hash[1]) + hex8(hash[0]),
  });

  solidsCache.set(seed, solids);
  // Build the index eagerly against this exact frozen array, so every later holder of the rows —
  // the simulation, the renderer, the camera rig — reaches the same one instead of its own copy.
  skyriverSolidQueryFor(solids.components, solids.digest);
  return solids;
}

/**
 * Installs precomputed physical solids packed by `packPhysicalAuthorityBytes` for a seed.
 * Verifies the 64-bit FNV-1a digest over every row's id and uploaded matrix bits before admitting.
 */
export function installCitySolids(
  seed: number,
  packedBytes: Uint8Array,
  expectedDigest: string,
): SkyriverCitySolids {
  assertSeed(seed);
  if (typeof expectedDigest !== 'string' || !/^[0-9a-f]{16}$/.test(expectedDigest)) {
    fail('SKYRIVER_SOLIDS_DIGEST_INVALID');
  }
  const components = unpackPhysicalAuthorityBytes(packedBytes);
  if (components.length === 0) fail('SKYRIVER_SOLIDS_EMPTY');

  let hash: [number, number] = [0x811c9dc5, 0x1000193f];
  for (let index = 0; index < components.length; index += 1) {
    const component = components[index]!;
    hash = fnvStep(hash, component.id);
    for (let k = 0; k < AFFINE_STRIDE; k += 1) hash = fnvStep(hash, floatBits(component.matrix[k]!));
  }
  const digest = hex8(hash[1]) + hex8(hash[0]);
  if (digest !== expectedDigest) fail(`SKYRIVER_SOLIDS_DIGEST_MISMATCH:${seed}:${digest}:${expectedDigest}`);

  const solids: SkyriverCitySolids = Object.freeze({
    seed,
    components,
    digest,
  });
  solidsCache.set(seed, solids);
  skyriverSolidQueryFor(solids.components, solids.digest);
  return solids;
}

/** The authoritative component rows for a seed: the public `boxes` field on every layout. */
export function deriveBlockBoxes(seed: number): readonly SkyriverSolidComponent[] {
  return deriveCitySolids(seed).components;
}

/** The query surface for a seed. One per seed per process: the set is immutable, so it is shared. */
export function deriveCitySolidQuery(seed: number): SkyriverSolidQuery {
  const solids = deriveCitySolids(seed);
  return skyriverSolidQueryFor(solids.components, solids.digest);
}
