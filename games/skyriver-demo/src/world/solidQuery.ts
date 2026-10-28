/**
 * @file solidQuery.ts — the indexed contact query over a set of physical components.
 *
 * Plan anchors (.plans/open-city.html): D3 "build immutable spatial candidates once per seed so
 * 30 Hz work does not scan 30000 parts per tick; broad phase is not authority", D8 "chase camera
 * radius 8 must sweep against the same set".
 *
 * A leaf module on purpose: it knows what a component row is and how to collide with one, and
 * nothing about how the city is generated. That is what lets the simulation, the renderer and the
 * camera rig each hold a query without importing the recipe, and what keeps
 * `solids -> cityGeometry -> cameraRig` from closing into a module-initialisation loop.
 *
 * AABB VS SOLID
 * -------------
 * Each row carries a world AABB so the broad phase can reject quickly. It is never the thing a
 * sphere collides with: the narrow phase reads the exact uploaded parallelepiped (world/affine.ts),
 * with no recovered yaw and no assumed orthogonality between the Float32 columns.
 *
 * IMMUTABILITY
 * ------------
 * A row's matrix is a frozen plain array, and the query copies it into a private Float32Array for
 * the hot path. No public typed view onto the physics data exists, so a caller holding the authority
 * cannot change what the simulation collides with after the session config is built.
 */
import {
  nearestPeriodicRenderImage,
  unwrapPeriodicRenderPolyline,
  type PeriodicDomainXZ,
} from '@series-inc/rundot-syncplay';
import { AFFINE_STRIDE, createAffineBox, readAffineBox, type AffineBox } from './affine';
import {
  AFFINE_FEATURE_INTERIOR,
  affineBoxClosest,
  createAffineClosest,
  createAffineContactHit,
  sweepSphereAffineBox,
} from './affineContact';
import type { SkyriverComponentSourceKind } from './componentKind';

function fail(code: string): never {
  throw new Error(code);
}

/** Cell pitch of the immutable broad-phase grid, metres. */
const INDEX_CELL_M = 256;

/** Contact back-off, metres. Keeps a resolved centre strictly outside the surface it touched. */
const CONTACT_EPSILON_M = 1e-4;

/** Bounded passes of the static push-out. */
const RESOLVE_PASSES = 4;

/** One solid component of the city. Frozen plain data, public authority. */
export interface SkyriverSolidComponent {
  /**
   * Stable numeric id, independent of tier, far mode and iteration order:
   * `sourceIndex * 2 + sourceKind`.
   */
  readonly id: number;
  /** SKYRIVER_COMPONENT_TOWER (0) or SKYRIVER_COMPONENT_TRIM (1). */
  readonly sourceKind: SkyriverComponentSourceKind;
  /** Index into deriveCityMasses (towers) or the trim arrays (trim). */
  readonly sourceIndex: number;
  /**
   * The exact sixteen Float32 values the instance buffer receives, column-major. Frozen, and a plain
   * array rather than a typed view, so reading the authority can never change it.
   */
  readonly matrix: readonly number[];
  /** World AABB of the eight transformed corners. Broad-phase rejection only; not a solid. */
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Historical name for a physical component. It used to be a bare axis-aligned box; it is now the
 * full component row, because an axis-aligned box was never the thing the city drew.
 */
export type SkyriverBlockBox = SkyriverSolidComponent;

/** The immutable candidate grid. Built once per component set; read-only for the whole session. */
export interface SkyriverSolidIndex {
  readonly cellSizeM: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cellsX: number;
  readonly cellsZ: number;
  /** CSR row offsets, length cellsX * cellsZ + 1. */
  readonly cellStart: Int32Array;
  /** Component indices, grouped by cell. */
  readonly cellItems: Int32Array;
}

export interface SkyriverSolidContact {
  componentId: number;
  /** Index into the component list. */
  component: number;
  feature: number;
  /** Fraction of the swept segment, 0..1. */
  fraction: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** True when the sweep started already inside the component. */
  interior: boolean;
}

export interface SkyriverPoint3 {
  x: number;
  y: number;
  z: number;
}

/**
 * The query surface the simulation and the camera rig hold. Allocation-free per call: results land in
 * closure-owned or caller-owned scratch, because this runs at 30 Hz and again for every camera probe.
 */
export interface SkyriverSolidQuery {
  readonly digest: string;
  readonly componentCount: number;
  readonly components: readonly SkyriverSolidComponent[];
  readonly periodicDomain?: PeriodicDomainXZ;
  /**
   * Earliest contact of a sphere of `radius` swept from (x0,y0,z0) to (x1,y1,z1), or null when that
   * motion is clear. The result object is reused; copy what you need before the next call.
   */
  sweep(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    radius: number,
  ): SkyriverSolidContact | null;
  /**
   * Pushes a sphere out of every component it overlaps and writes the cleared centre into `out`.
   * Returns true when it moved. Bounded passes.
   */
  resolve(x: number, y: number, z: number, radius: number, out: SkyriverPoint3): boolean;
  /** Signed distance from a point to the nearest component surface, negative inside one. */
  gap(x: number, y: number, z: number): number;
}

export function buildSkyriverSolidIndex(components: readonly SkyriverSolidComponent[]): SkyriverSolidIndex {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const component of components) {
    if (component.minX < minX) minX = component.minX;
    if (component.maxX > maxX) maxX = component.maxX;
    if (component.minZ < minZ) minZ = component.minZ;
    if (component.maxZ > maxZ) maxZ = component.maxZ;
  }
  const originX = Math.floor(minX / INDEX_CELL_M) * INDEX_CELL_M;
  const originZ = Math.floor(minZ / INDEX_CELL_M) * INDEX_CELL_M;
  const cellsX = Math.max(1, Math.ceil((maxX - originX) / INDEX_CELL_M) + 1);
  const cellsZ = Math.max(1, Math.ceil((maxZ - originZ) / INDEX_CELL_M) + 1);
  const cellCount = cellsX * cellsZ;
  const cellStart = new Int32Array(cellCount + 1);

  const visit = (component: SkyriverSolidComponent, each: (cell: number) => void): void => {
    const gx0 = Math.max(0, Math.min(cellsX - 1, Math.floor((component.minX - originX) / INDEX_CELL_M)));
    const gx1 = Math.max(0, Math.min(cellsX - 1, Math.floor((component.maxX - originX) / INDEX_CELL_M)));
    const gz0 = Math.max(0, Math.min(cellsZ - 1, Math.floor((component.minZ - originZ) / INDEX_CELL_M)));
    const gz1 = Math.max(0, Math.min(cellsZ - 1, Math.floor((component.maxZ - originZ) / INDEX_CELL_M)));
    for (let gz = gz0; gz <= gz1; gz += 1) {
      for (let gx = gx0; gx <= gx1; gx += 1) each(gz * cellsX + gx);
    }
  };

  for (const component of components) visit(component, (cell) => { cellStart[cell + 1] += 1; });
  for (let cell = 0; cell < cellCount; cell += 1) cellStart[cell + 1] += cellStart[cell]!;
  const cellItems = new Int32Array(cellStart[cellCount]!);
  const cursor = new Int32Array(cellCount);
  for (let i = 0; i < components.length; i += 1) {
    visit(components[i]!, (cell) => {
      cellItems[cellStart[cell]! + cursor[cell]!] = i;
      cursor[cell] += 1;
    });
  }
  return Object.freeze({ cellSizeM: INDEX_CELL_M, originX, originZ, cellsX, cellsZ, cellStart, cellItems });
}

/**
 * Builds the query surface over a component set.
 *
 * The private Float32 copy, the grid, the stamp array and every scratch value are allocated once, so
 * a tick never allocates and never scans the whole component list.
 */
export function createSkyriverSolidQuery(
  components: readonly SkyriverSolidComponent[],
  digest = '',
  periodicDomain?: PeriodicDomainXZ,
): SkyriverSolidQuery {
  if (components.length === 0) fail('SKYRIVER_SOLIDS_EMPTY');
  const domain = periodicDomain !== undefined
    ? Object.freeze({
        minX: periodicDomain.minX,
        maxX: periodicDomain.maxX,
        minZ: periodicDomain.minZ,
        maxZ: periodicDomain.maxZ,
      })
    : undefined;
  const spans = domain !== undefined ? (unwrapPeriodicRenderPolyline([], domain), { spanX: domain.maxX - domain.minX, spanZ: domain.maxZ - domain.minZ }) : undefined;
  const matrices = new Float32Array(components.length * AFFINE_STRIDE);
  for (let i = 0; i < components.length; i += 1) {
    const matrix = components[i]!.matrix;
    if (matrix.length !== AFFINE_STRIDE) fail('SKYRIVER_SOLID_MATRIX_INVALID');
    for (let k = 0; k < AFFINE_STRIDE; k += 1) matrices[i * AFFINE_STRIDE + k] = matrix[k]!;
  }
  const index = buildSkyriverSolidIndex(components);
  const box: AffineBox = createAffineBox();
  const hit = createAffineContactHit();
  const closest = createAffineClosest();
  const candidateIds = new Int32Array(components.length);
  const stamp = new Int32Array(components.length);
  let candidateCount = 0;
  let epoch = 0;
  const contact: SkyriverSolidContact = {
    componentId: -1, component: -1, feature: -1, fraction: 1,
    x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, interior: false,
  };

  function collectBoxRange(
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): void {
    const gx0 = Math.max(0, Math.min(index.cellsX - 1, Math.floor((minX - index.originX) / index.cellSizeM)));
    const gx1 = Math.max(0, Math.min(index.cellsX - 1, Math.floor((maxX - index.originX) / index.cellSizeM)));
    const gz0 = Math.max(0, Math.min(index.cellsZ - 1, Math.floor((minZ - index.originZ) / index.cellSizeM)));
    const gz1 = Math.max(0, Math.min(index.cellsZ - 1, Math.floor((maxZ - index.originZ) / index.cellSizeM)));
    for (let gz = gz0; gz <= gz1; gz += 1) {
      const row = gz * index.cellsX;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const cell = row + gx;
        const end = index.cellStart[cell + 1]!;
        for (let slot = index.cellStart[cell]!; slot < end; slot += 1) {
          const id = index.cellItems[slot]!;
          if (stamp[id] === epoch) continue;
          stamp[id] = epoch;
          const component = components[id]!;
          // The broad AABB rejects; it never accepts a contact on its own.
          if (component.maxX < minX || component.minX > maxX) continue;
          if (component.maxY < minY || component.minY > maxY) continue;
          if (component.maxZ < minZ || component.minZ > maxZ) continue;
          candidateIds[candidateCount] = id;
          candidateCount += 1;
        }
      }
    }
  }

  function collect(
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): void {
    candidateCount = 0;
    epoch += 1;
    if (spans === undefined || domain === undefined) {
      collectBoxRange(minX, minY, minZ, maxX, maxY, maxZ);
      return;
    }
    const midX = 0.5 * (minX + maxX);
    const midZ = 0.5 * (minZ + maxZ);
    const halfX = 0.5 * (maxX - minX);
    const halfZ = 0.5 * (maxZ - minZ);
    const domainMidX = 0.5 * (domain.minX + domain.maxX);
    const domainMidZ = 0.5 * (domain.minZ + domain.maxZ);
    const baseX = nearestPeriodicRenderImage(domainMidX, midX, spans.spanX);
    const baseZ = nearestPeriodicRenderImage(domainMidZ, midZ, spans.spanZ);
    for (let kz = -1; kz <= 1; kz += 1) {
      const zLo = baseZ + kz * spans.spanZ - halfZ;
      const zHi = baseZ + kz * spans.spanZ + halfZ;
      if (zHi < index.originZ || zLo > index.originZ + index.cellsZ * index.cellSizeM) continue;
      for (let kx = -1; kx <= 1; kx += 1) {
        const xLo = baseX + kx * spans.spanX - halfX;
        const xHi = baseX + kx * spans.spanX + halfX;
        if (xHi < index.originX || xLo > index.originX + index.cellsX * index.cellSizeM) continue;
        collectBoxRange(xLo, minY, zLo, xHi, maxY, zHi);
      }
    }
    if (candidateCount > 1) {
      candidateIds.subarray(0, candidateCount).sort();
    }
  }

  function sweep(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    radius: number,
  ): SkyriverSolidContact | null {
    if (!(radius > 0)) fail('SKYRIVER_SOLID_RADIUS_INVALID');
    const dx = spans !== undefined ? nearestPeriodicRenderImage(x0, x1, spans.spanX) - x0 : x1 - x0;
    const dy = y1 - y0;
    const dz = spans !== undefined ? nearestPeriodicRenderImage(z0, z1, spans.spanZ) - z0 : z1 - z0;
    const endX = x0 + dx;
    const endZ = z0 + dz;
    collect(
      Math.min(x0, endX) - radius, Math.min(y0, y1) - radius, Math.min(z0, endZ) - radius,
      Math.max(x0, endX) + radius, Math.max(y0, y1) + radius, Math.max(z0, endZ) + radius,
    );
    let bestT = 1;
    let bestComponent = -1;
    let bestFeature = -1;
    let bnx = 0;
    let bny = 0;
    let bnz = 0;
    for (let slot = 0; slot < candidateCount; slot += 1) {
      const componentIndex = candidateIds[slot]!;
      readAffineBox(matrices, componentIndex * AFFINE_STRIDE, box);
      const qx0 = spans !== undefined ? nearestPeriodicRenderImage(box.cx, x0, spans.spanX) : x0;
      const qz0 = spans !== undefined ? nearestPeriodicRenderImage(box.cz, z0, spans.spanZ) : z0;
      if (!sweepSphereAffineBox(box, qx0, y0, qz0, dx, dy, dz, radius, bestT, hit)) continue;
      const id = components[componentIndex]!.id;
      // Fixed tie order: earliest fraction, then lowest component id, then lowest feature index.
      if (bestComponent >= 0 && hit.t === bestT) {
        const bestId = components[bestComponent]!.id;
        if (id > bestId || (id === bestId && hit.feature >= bestFeature)) continue;
      }
      bestT = hit.t;
      bestComponent = componentIndex;
      bestFeature = hit.feature;
      bnx = hit.nx;
      bny = hit.ny;
      bnz = hit.nz;
    }
    if (bestComponent < 0) return null;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const stop = Math.max(0, bestT - (length > 0 ? CONTACT_EPSILON_M / length : 0));
    contact.component = bestComponent;
    contact.componentId = components[bestComponent]!.id;
    contact.feature = bestFeature;
    contact.fraction = bestT;
    contact.interior = bestFeature === AFFINE_FEATURE_INTERIOR;
    contact.x = x0 + dx * stop;
    contact.y = y0 + dy * stop;
    contact.z = z0 + dz * stop;
    contact.nx = bnx;
    contact.ny = bny;
    contact.nz = bnz;
    return contact;
  }

  function resolve(x: number, y: number, z: number, radius: number, out: SkyriverPoint3): boolean {
    out.x = x;
    out.y = y;
    out.z = z;
    let moved = false;
    for (let pass = 0; pass < RESOLVE_PASSES; pass += 1) {
      collect(out.x - radius, out.y - radius, out.z - radius,
        out.x + radius, out.y + radius, out.z + radius);
      let touched = false;
      // Lowest component index first, so a sphere wedged between two components always leaves the
      // same way.
      for (let slot = 0; slot < candidateCount; slot += 1) {
        readAffineBox(matrices, candidateIds[slot]! * AFFINE_STRIDE, box);
        const qx = spans !== undefined ? nearestPeriodicRenderImage(box.cx, out.x, spans.spanX) : out.x;
        const qz = spans !== undefined ? nearestPeriodicRenderImage(box.cz, out.z, spans.spanZ) : out.z;
        affineBoxClosest(box, qx, out.y, qz, closest);
        if (closest.depth <= 0 && closest.distance >= radius) continue;
        const push = closest.depth > 0
          ? closest.depth + radius + CONTACT_EPSILON_M
          : radius - closest.distance + CONTACT_EPSILON_M;
        out.x += closest.nx * push;
        out.y += closest.ny * push;
        out.z += closest.nz * push;
        touched = true;
        moved = true;
      }
      if (!touched) return moved;
    }
    return moved;
  }

  function gap(x: number, y: number, z: number): number {
    const reach = index.cellSizeM;
    collect(x - reach, y - reach, z - reach, x + reach, y + reach, z + reach);
    let best = Infinity;
    for (let slot = 0; slot < candidateCount; slot += 1) {
      readAffineBox(matrices, candidateIds[slot]! * AFFINE_STRIDE, box);
      const qx = spans !== undefined ? nearestPeriodicRenderImage(box.cx, x, spans.spanX) : x;
      const qz = spans !== undefined ? nearestPeriodicRenderImage(box.cz, z, spans.spanZ) : z;
      affineBoxClosest(box, qx, y, qz, closest);
      const distance = closest.depth > 0 ? -closest.depth : closest.distance;
      if (distance < best) best = distance;
    }
    return best;
  }

  return Object.freeze({
    digest,
    componentCount: components.length,
    components,
    ...(domain !== undefined ? { periodicDomain: domain } : {}),
    sweep,
    resolve,
    gap,
  });
}

/**
 * The query for a component set, cached by the set's own identity.
 *
 * The camera rig and the simulation are handed the public rows (`config.boxes`), so they need a way
 * to reach the indexed query without rebuilding it per frame; keying on the frozen array itself is
 * what makes "the camera sweeps the same set the simulation does" true rather than conventional.
 */
const queryByComponents = new WeakMap<readonly SkyriverSolidComponent[], SkyriverSolidQuery>();

export function skyriverSolidQueryFor(
  components: readonly SkyriverSolidComponent[],
  digest = '',
): SkyriverSolidQuery {
  const cached = queryByComponents.get(components);
  if (cached !== undefined) return cached;
  const query = createSkyriverSolidQuery(components, digest);
  queryByComponents.set(components, query);
  return query;
}
