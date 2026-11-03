import type { SkyriverSolidComponent } from './solidQuery';
import { createAffineBox, packAffineY, readAffineBox, type AffineBox } from './affine';
import { skyMath } from './pinnedMath';

export const CITY_ATTACHMENT_MAX_SITES = 8;
export const CITY_ATTACHMENT_MAX_PARTS = 384;

export interface AttachmentBox {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly headingRad: number;
}

export interface AttachmentPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface AttachmentHost {
  /** The caller selects existing gantry floors with a second span owner. */
  readonly solid: SkyriverSolidComponent;
  readonly headingRad: number;
  readonly materialOwner: number;
  readonly anchorV: number;
}

export interface CityAttachmentInput {
  readonly seed: number;
  /** The complete original trim count, including filtered rows and greebles. */
  readonly sourceStart: number;
  readonly hosts: readonly AttachmentHost[];
  readonly blockers: readonly SkyriverSolidComponent[];
  readonly signBlockers: readonly SkyriverSolidComponent[];
  readonly fixtureBlockers: readonly SkyriverSolidComponent[];
  readonly routeBlocked: (box: AttachmentBox) => boolean;
  /** Original tower roots reach this plane. The city default is -2600m. */
  readonly groundY?: number;
}

export type AttachmentRole = 'post' | 'roof' | 'rail' | 'crossbeam';

export interface AttachmentPart extends AttachmentBox {
  readonly sourceIndex: number;
  readonly role: AttachmentRole;
  readonly hostId: number;
  /** Physical component ID of the original host or an earlier new part. */
  readonly supportParent: number;
  readonly materialOwner: number;
  readonly anchorV: number;
  readonly seedValue: number;
}

export interface AttachmentSite {
  readonly id: string;
  readonly hostId: number;
  readonly supportIds: readonly [number, number];
  /** Each path starts at an end support and ends at an original grounded solid. */
  readonly supportPaths: readonly [readonly number[], readonly number[]];
  readonly floor: AttachmentBox;
  readonly floorY: number;
  readonly axis: 'x' | 'z';
  readonly endpoints: readonly [AttachmentPoint, AttachmentPoint];
  readonly widthM: number;
  readonly lengthM: number;
  readonly heightM: number;
  readonly partStart: number;
  readonly partCount: number;
  readonly materialOwner: number;
  readonly anchorV: number;
  readonly seedValue: number;
}

export interface CityAttachmentFamily {
  readonly seed: number;
  readonly sourceStart: number;
  readonly sites: readonly AttachmentSite[];
  readonly parts: readonly AttachmentPart[];
}

type Shape = { readonly box: AffineBox; readonly minX: number; readonly maxX: number;
  readonly minY: number; readonly maxY: number; readonly minZ: number; readonly maxZ: number };

export function cityAttachmentSeed(seed: number, id: number): number {
  let n = (seed ^ id ^ 0x6ca47d19) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

function shape(matrix: ArrayLike<number>): Shape {
  const box = readAffineBox(matrix, 0, createAffineBox());
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < 24; i += 3) {
    minX = Math.min(minX, box.corners[i]!); maxX = Math.max(maxX, box.corners[i]!);
    minY = Math.min(minY, box.corners[i + 1]!); maxY = Math.max(maxY, box.corners[i + 1]!);
    minZ = Math.min(minZ, box.corners[i + 2]!); maxZ = Math.max(maxZ, box.corners[i + 2]!);
  }
  return { box, minX, maxX, minY, maxY, minZ, maxZ };
}

function packed(box: AttachmentBox): Shape {
  const matrix = new Float32Array(16);
  packAffineY(matrix, 0, box.x, box.y, box.z, box.sx, box.sy, box.sz, box.headingRad);
  return shape(matrix);
}

function tolerance(a: Shape, b: Shape): number {
  return Math.max(0.0001, Math.max(Math.abs(a.box.cx), Math.abs(a.box.cy),
    Math.abs(a.box.cz), Math.abs(b.box.cx), Math.abs(b.box.cy), Math.abs(b.box.cz)) * 2 ** -22);
}

/** Exact separating axes for level affine boxes. */
function overlaps(a: Shape, b: Shape, margin: number): boolean {
  if (Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) <= margin) return false;
  for (const source of [a.box, b.box]) {
    for (const face of [0, 4]) {
      const nx = source.normals[face * 3]!, nz = source.normals[face * 3 + 2]!;
      const radius = (v: AffineBox): number => Math.abs(nx * v.ux + nz * v.uz)
        + Math.abs(nx * v.wx + nz * v.wz);
      const distance = Math.abs(nx * (a.box.cx - b.box.cx) + nz * (a.box.cz - b.box.cz));
      if (radius(a.box) + radius(b.box) - distance <= margin) return false;
    }
  }
  return true;
}

function contact(a: Shape, b: Shape): boolean {
  const epsilon = tolerance(a, b);
  if (!overlaps(a, b, -epsilon)) return false;
  // A face contact must have positive area. A corner or edge is not a support.
  let thin = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) <= epsilon ? 1 : 0;
  const seen: { nx: number; nz: number }[] = [];
  for (const source of [a.box, b.box]) for (const face of [0, 4]) {
    const nx = source.normals[face * 3]!, nz = source.normals[face * 3 + 2]!;
    const radius = (v: AffineBox): number => Math.abs(nx * v.ux + nz * v.uz)
      + Math.abs(nx * v.wx + nz * v.wz);
    const gap = radius(a.box) + radius(b.box)
      - Math.abs(nx * (a.box.cx - b.box.cx) + nz * (a.box.cz - b.box.cz));
    if (gap <= epsilon && !seen.some(axis => Math.abs(axis.nx * nx + axis.nz * nz) > 0.999999)) {
      seen.push({ nx, nz }); thin += 1;
    }
  }
  return thin <= 1;
}

/** This index contains only original components. It does not derive city geometry. */
function spatialIndex(solids: readonly SkyriverSolidComponent[]) {
  const cells = new Map<string, SkyriverSolidComponent[]>();
  const size = 256;
  for (const solid of solids) {
    for (let x = Math.floor(solid.minX / size); x <= Math.floor(solid.maxX / size); x += 1)
      for (let z = Math.floor(solid.minZ / size); z <= Math.floor(solid.maxZ / size); z += 1) {
        const key = `${x}:${z}`, rows = cells.get(key);
        if (rows) rows.push(solid); else cells.set(key, [solid]);
      }
  }
  return (bounds: Shape): SkyriverSolidComponent[] => {
    const found = new Map<number, SkyriverSolidComponent>();
    for (let x = Math.floor(bounds.minX / size); x <= Math.floor(bounds.maxX / size); x += 1)
      for (let z = Math.floor(bounds.minZ / size); z <= Math.floor(bounds.maxZ / size); z += 1)
        for (const solid of cells.get(`${x}:${z}`) ?? []) {
          if (solid.maxY >= bounds.minY - 1 && solid.minY <= bounds.maxY + 1) found.set(solid.id, solid);
        }
    return [...found.values()].sort((a, b) => a.id - b.id);
  };
}

export function deriveCityAttachments(input: CityAttachmentInput): CityAttachmentFamily {
  if (!Number.isSafeInteger(input.seed) || !Number.isSafeInteger(input.sourceStart)
    || input.sourceStart < 0 || !Number.isFinite(input.groundY ?? -2600)) {
    throw new RangeError('Invalid city attachment boundary');
  }
  const groundY = input.groundY ?? -2600;
  const near = spatialIndex(input.blockers);
  const nearSigns = spatialIndex(input.signBlockers);
  const nearFixtures = spatialIndex(input.fixtureBlockers);
  const signCache = new Map<SkyriverSolidComponent, Shape>();
  const signGeometry = (solid: SkyriverSolidComponent): Shape => {
    let value = signCache.get(solid);
    if (!value) { value = shape(solid.matrix); signCache.set(solid, value); }
    return value;
  };
  const cache = new Map<number, Shape>();
  const geometry = (solid: SkyriverSolidComponent): Shape => {
    let value = cache.get(solid.id);
    if (!value) { value = shape(solid.matrix); cache.set(solid.id, value); }
    return value;
  };
  const rootCache = new Map<number, readonly number[] | null>();
  function rootPath(solid: SkyriverSolidComponent, visited: Set<number>): readonly number[] | null {
    if (rootCache.has(solid.id)) return rootCache.get(solid.id)!;
    const current = geometry(solid);
    if (current.minY <= groundY + 0.01) return Object.freeze([solid.id]);
    if (visited.has(solid.id)) return null;
    visited.add(solid.id);
    const candidates = near(current).filter(other => other.sourceKind === 0 && other.id !== solid.id
      && other.minY < current.minY - 0.01).sort((a, b) => a.minY - b.minY || a.id - b.id);
    for (const other of candidates) if (contact(current, geometry(other))) {
      const path = rootPath(other, visited);
      if (path) { const result = Object.freeze([solid.id, ...path]); rootCache.set(solid.id, result); return result; }
    }
    visited.delete(solid.id);
    rootCache.set(solid.id, null); return null;
  }
  const parts: AttachmentPart[] = [], sites: AttachmentSite[] = [], accepted: Shape[] = [];
  const candidates = [...input.hosts].sort((a, b) => {
    const preferred = (host: AttachmentHost): number => host.solid.maxY >= 150 && host.solid.maxY <= 1800 ? 0 : 1;
    return preferred(a) - preferred(b) || cityAttachmentSeed(input.seed, a.solid.id) - cityAttachmentSeed(input.seed, b.solid.id)
      || a.solid.id - b.solid.id;
  });
  const used = new Set<number>();
  for (const host of candidates) {
    if (sites.length === CITY_ATTACHMENT_MAX_SITES) break;
    if (used.has(host.solid.id) || !Number.isFinite(host.headingRad)
      || !Number.isFinite(host.materialOwner) || !Number.isFinite(host.anchorV)) continue;
    used.add(host.solid.id);
    const floor = geometry(host.solid), m = host.solid.matrix;
    if (m[1] !== 0 || m[2] === undefined || m[4] !== 0 || m[6] !== 0 || m[9] !== 0 || m[5]! <= 0) continue;
    const sx = skyMath.sqrt(m[0]! ** 2 + m[2]! ** 2), sz = skyMath.sqrt(m[8]! ** 2 + m[10]! ** 2);
    const axis = sx >= sz ? 'x' : 'z', length = Math.max(sx, sz), width = Math.min(sx, sz);
    if (width < 4.8 || width > 24 || length < 48 || length > 240 || m[5]! > 12) continue;
    const alongX = axis === 'x' ? m[0]! / sx : m[8]! / sz;
    const alongZ = axis === 'x' ? m[2]! / sx : m[10]! / sz;
    const crossX = axis === 'x' ? m[8]! / sz : m[0]! / sx;
    const crossZ = axis === 'x' ? m[10]! / sz : m[2]! / sx;
    const floorY = floor.maxY;
    const point = (along: number, cross: number, y: number): AttachmentPoint => Object.freeze({
      x: Math.fround(floor.box.cx + alongX * along + crossX * cross), y: Math.fround(y),
      z: Math.fround(floor.box.cz + alongZ * along + crossZ * cross) });
    const supports: SkyriverSolidComponent[] = [], paths: (readonly number[])[] = [];
    for (const sign of [-1, 1]) {
      const endPosition = point(sign * (length / 2 - 0.5), 0, floor.box.cy);
      const endShape = packed({ ...endPosition, sx: axis === 'x' ? 1 : width,
        sy: m[5]!, sz: axis === 'x' ? width : 1, headingRad: host.headingRad });
      const support = near(floor).filter(solid => solid.sourceKind === 0 && solid.id !== host.solid.id
        && sign * ((solid.matrix[12]! - floor.box.cx) * alongX
          + (solid.matrix[14]! - floor.box.cz) * alongZ) > length * 0.25)
        .find(solid => contact(floor, geometry(solid)) && overlaps(endShape, geometry(solid), 0)
          && rootPath(solid, new Set()) !== null);
      if (support) { supports.push(support); paths.push(rootPath(support, new Set())!); }
    }
    if (supports.length !== 2 || supports[0]!.id === supports[1]!.id) continue;
    const inset = Math.min(18, length * 0.2), covered = length - inset * 2;
    const height = 6.3, half = covered / 2, side = width / 2 - 0.45;
    const pending: AttachmentPart[] = [], shapes: Shape[] = [];
    const seedValue = cityAttachmentSeed(input.seed, host.solid.id);
    const add = (role: AttachmentRole, along: number, cross: number, y: number,
      long: number, tall: number, wide: number, parent: number): number => {
      const position = point(along, cross, y);
      const sourceIndex = input.sourceStart + parts.length + pending.length;
      const part = Object.freeze({ ...position, sx: axis === 'x' ? long : wide,
        sy: tall, sz: axis === 'x' ? wide : long, headingRad: host.headingRad,
        sourceIndex, role, hostId: host.solid.id, supportParent: parent,
        materialOwner: host.materialOwner, anchorV: host.anchorV, seedValue });
      pending.push(part); shapes.push(packed(part)); return sourceIndex * 2 + 1;
    };
    const intervals = Math.ceil(covered / 20), crossbeamIds: number[] = [];
    const firstPosts: number[] = [];
    for (let i = 0; i <= intervals; i += 1) {
      const along = -half + covered * i / intervals;
      const left = add('post', along, -side, floorY + 2.89, 0.45, 5.82, 0.45, host.solid.id);
      const right = add('post', along, side, floorY + 2.89, 0.45, 5.82, 0.45, host.solid.id);
      if (i === 0) firstPosts.push(left, right);
      crossbeamIds.push(add('crossbeam', along, 0, floorY + 5.66, 0.5, 0.32, width - 0.45, left));
    }
    add('roof', 0, 0, floorY + 6.04, covered + 0.5, 0.52, width, crossbeamIds[0]!);
    for (const sideSign of [-1, 1]) for (const y of [0.65, 1.25])
      add('rail', 0, sideSign * side, floorY + y, covered, 0.14, 0.14, firstPosts[sideSign === -1 ? 0 : 1]!);
    if (parts.length + pending.length > CITY_ATTACHMENT_MAX_PARTS) continue;
    const passagePosition = point(0, 0, floorY + 2.6);
    const passage: AttachmentBox = { ...passagePosition, sx: axis === 'x' ? covered : width - 1.5,
      sy: 5.1, sz: axis === 'x' ? width - 1.5 : covered, headingRad: host.headingRad };
    const passageShape = packed(passage);
    const obstacles = near(passageShape);
    if (input.routeBlocked(passage) || obstacles.some(solid => solid.id !== host.solid.id
      && overlaps(passageShape, geometry(solid), tolerance(passageShape, geometry(solid))))) continue;
    if (nearSigns(passageShape).some(solid => overlaps(passageShape, signGeometry(solid), 0))) continue;
    if (nearFixtures(passageShape).some(solid => overlaps(passageShape, signGeometry(solid), 0))) continue;
    let valid = true;
    for (let i = 0; i < pending.length && valid; i += 1) {
      const part = pending[i]!, current = shapes[i]!;
      if (input.routeBlocked(part)) { valid = false; break; }
      if (part.role === 'post') {
        // All lower corners must stay on the original floor footprint.
        for (let corner = 0; corner < 8; corner += 1) if ((corner & 2) === 0) {
          const x = current.box.corners[corner * 3]!, z = current.box.corners[corner * 3 + 2]!;
          for (const face of [0, 1, 4, 5]) if (floor.box.normals[face * 3]! * x
            + floor.box.normals[face * 3 + 2]! * z > floor.box.offsets[face]! + tolerance(current, floor)) valid = false;
        }
        if (!contact(current, floor)) valid = false;
      }
      for (const solid of near(current)) if (solid.id !== host.solid.id
        && overlaps(current, geometry(solid), tolerance(current, geometry(solid)))) { valid = false; break; }
      for (const solid of nearSigns(current)) if (overlaps(current, signGeometry(solid), 0)) { valid = false; break; }
      for (const solid of nearFixtures(current)) if (overlaps(current, signGeometry(solid), 0)) { valid = false; break; }
      if (accepted.some(other => overlaps(current, other, tolerance(current, other)))) valid = false;
      const parentOffset = pending.findIndex(other => other.sourceIndex * 2 + 1 === part.supportParent);
      if (part.supportParent !== host.solid.id && (parentOffset < 0 || parentOffset >= i
        || !contact(current, shapes[parentOffset]!))) valid = false;
    }
    if (!valid) continue;
    const floorRecord = Object.freeze({ x: floor.box.cx, y: floor.box.cy, z: floor.box.cz,
      sx, sy: m[5]!, sz, headingRad: host.headingRad });
    const site: AttachmentSite = Object.freeze({ id: `covered-link-${host.solid.id}`, hostId: host.solid.id,
      supportIds: Object.freeze([supports[0]!.id, supports[1]!.id] as const),
      supportPaths: Object.freeze([paths[0]!, paths[1]!] as const), floor: floorRecord, floorY,
      axis, endpoints: Object.freeze([point(-half, 0, floorY), point(half, 0, floorY)] as const),
      widthM: width, lengthM: covered, heightM: height, partStart: input.sourceStart + parts.length,
      partCount: pending.length, materialOwner: host.materialOwner, anchorV: host.anchorV, seedValue });
    sites.push(site); parts.push(...pending); accepted.push(...shapes);
  }
  return Object.freeze({ seed: input.seed, sourceStart: input.sourceStart,
    sites: Object.freeze(sites), parts: Object.freeze(parts) });
}

/** Validate admitted support records against original matter without planning new parts. */
export function assertCityAttachmentSupport(
  family: CityAttachmentFamily,
  original: readonly SkyriverSolidComponent[],
  groundY = -2600,
): void {
  const solids = new Map(original.map(solid => [solid.id, solid]));
  const geometry = new Map(original.map(solid => [solid.id, shape(solid.matrix)]));
  function fail(): never { throw new Error('SKYRIVER_SNAPSHOT_PHYSICAL_ATTACHMENT_SUPPORT'); }
  for (const site of family.sites) {
    const host = solids.get(site.hostId), floor = geometry.get(site.hostId);
    if (!host || !floor) fail();
    const m = host.matrix;
    const sx = skyMath.sqrt(m[0]! ** 2 + m[2]! ** 2), sz = skyMath.sqrt(m[8]! ** 2 + m[10]! ** 2);
    const length = Math.max(sx, sz), expectedLength = length - 2 * Math.min(18, length * .2);
    if (site.floor.x !== m[12] || site.floor.y !== m[13] || site.floor.z !== m[14]
      || site.floor.sx !== sx || site.floor.sz !== sz || site.floor.sy !== m[5]
      || site.floorY !== floor.maxY || site.widthM !== Math.min(sx, sz)
      || Math.abs(site.lengthM - expectedLength) > 0.000001 || site.heightM !== 6.3) fail();
    const column = site.axis === 'x' ? 0 : 8;
    const alongX = m[column]! / length, alongZ = m[column + 2]! / length;
    for (let end = 0; end < 2; end += 1) {
      const sign = end === 0 ? -1 : 1, point = site.endpoints[end]!;
      if (point.x !== Math.fround(floor.box.cx + alongX * (sign * site.lengthM / 2))
        || point.z !== Math.fround(floor.box.cz + alongZ * (sign * site.lengthM / 2))
        || point.y !== Math.fround(site.floorY)) fail();
      const path = site.supportPaths[end]!;
      let previous = floor;
      for (const id of path) {
        const current = geometry.get(id);
        if (!current || !contact(previous, current)) fail();
        previous = current;
      }
      if (previous.minY > groundY + .01) fail();
      const support = solids.get(site.supportIds[end]!)!;
      const endPosition = { x: Math.fround(floor.box.cx + sign * alongX * (length / 2 - .5)),
        y: floor.box.cy, z: Math.fround(floor.box.cz + sign * alongZ * (length / 2 - .5)) };
      const endShape = packed({ ...endPosition, sx: site.axis === 'x' ? 1 : site.widthM,
        sy: m[5]!, sz: site.axis === 'x' ? site.widthM : 1, headingRad: site.floor.headingRad });
      if (!support || !overlaps(endShape, geometry.get(support.id)!, 0)) fail();
    }
    for (const part of family.parts.slice(site.partStart - family.sourceStart,
      site.partStart - family.sourceStart + site.partCount)) {
      const current = packed(part), parent = geometry.get(part.supportParent);
      const expectedHeight = { post: 5.82, roof: .52, rail: .14, crossbeam: .32 }[part.role];
      if (part.sy !== expectedHeight || !parent || !contact(current, parent)) fail();
      if (part.role === 'post') for (let corner = 0; corner < 8; corner += 1) if ((corner & 2) === 0) {
        const x = current.box.corners[corner * 3]!, z = current.box.corners[corner * 3 + 2]!;
        for (const face of [0, 1, 4, 5]) if (floor.box.normals[face * 3]! * x
          + floor.box.normals[face * 3 + 2]! * z > floor.box.offsets[face]! + tolerance(current, floor)) fail();
      }
      geometry.set(part.sourceIndex * 2 + 1, current);
    }
  }
}
