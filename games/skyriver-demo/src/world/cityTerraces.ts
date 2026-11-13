import { createAffineBox, packAffineY, readAffineBox, type AffineBox } from './affine';
import { skyMath } from './pinnedMath';
import { encodePhysicalComponent } from './physicalEncoding';
import type { SkyriverSolidComponent } from './solidQuery';
import type { SkyriverEligibleTowerProfile, SkyriverTowerProfileRow } from './cityGeometry';

export type TerracePurpose = 'club' | 'quiet-court';
export type TerraceRole = 'wall' | 'roof' | 'rail' | 'post';
export interface TerraceBox {
  readonly x: number; readonly y: number; readonly z: number;
  readonly sx: number; readonly sy: number; readonly sz: number; readonly headingRad: number;
}
export interface TerracePoint { readonly x: number; readonly y: number; readonly z: number }
export interface TerracePart extends TerraceBox {
  readonly sourceIndex: number; readonly role: TerraceRole; readonly hostId: number;
  readonly supportParent: number; readonly materialOwner: number; readonly anchorV: number; readonly seedValue: number;
}
export interface TerraceFixture {
  readonly id: string;
  /** World floor-contact center. */
  readonly position: TerracePoint;
  readonly headingRad: number;
  readonly footprint: TerraceBox;
}
export interface TerraceDisplay {
  readonly campaignId: 'afterhours';
  /** Unit world transform at neutral feet. */
  readonly baseTransform: readonly number[];
  readonly heightM: number;
  readonly reserveVolume: TerraceBox;
  readonly approachV: number;
  readonly marquee: { readonly baseTransform: readonly number[]; readonly widthM: number; readonly heightM: number };
  readonly fixtures: readonly TerraceFixture[];
}
export interface TerraceOrigin {
  readonly kind: 'stage-roof';
  readonly towerKey: string;
  readonly stageIndex: number;
  readonly hostMassIndex: number;
  readonly upperMassIndices: readonly number[];
  readonly edge: 'negative-x' | 'positive-x' | 'negative-z' | 'positive-z';
}
export interface TerraceAccess {
  readonly kind: 'roof-room';
  readonly interior: TerraceBox;
  readonly apron: TerraceBox;
  readonly partSources: readonly number[];
}
export interface TerraceReservation {
  readonly role: 'public-path' | 'activity' | 'access' | 'name' | 'display' | 'sign' | 'equipment';
  readonly box: TerraceBox;
}
export interface TerracePlace {
  readonly id: string; readonly hostId: number; readonly origin: TerraceOrigin;
  readonly floorRef: { readonly sourceKind: 0; readonly sourceIndex: number };
  /** A usable-area probe whose top is the original roof plane. It is never emitted as matter. */
  readonly floor: TerraceBox;
  readonly activityZone: TerraceBox;
  readonly access: TerraceAccess;
  readonly materialOwner: number; readonly anchorV: number; readonly headingRad: number;
  /** Unit world transform at the usable floor-area center. */
  readonly frameMatrix: readonly number[];
  readonly entrance: { readonly position: TerracePoint; readonly headingRad: number;
    readonly widthM: number; readonly heightM: number; readonly volume: TerraceBox };
  readonly publicPath: TerraceBox;
  readonly partStart: number; readonly partCount: number;
  readonly supportPaths: readonly (readonly number[])[];
  readonly reservations: readonly TerraceReservation[];
}
export type TerraceSite = TerracePlace & (
  | { readonly purpose: 'club'; readonly display: TerraceDisplay; readonly equipmentZone: TerraceBox }
  | { readonly purpose: 'quiet-court'; readonly display: null; readonly equipmentZone: null }
);
export const TERRACE_REJECTION_REASONS = Object.freeze(['UNAUTHORED_CLUB', 'UNAUTHORED_PLACE', 'HOST_IDENTITY', 'ORIGIN_INVALID',
  'HOST_SIZE', 'POPULATION_LIMIT', 'NO_GROUNDED_SUPPORT', 'PART_SUPPORT', 'PHYSICAL_OVERLAP', 'RESERVATION_OVERLAP', 'ROUTE_CLEARANCE',
  'ZONE_CLEARANCE', 'FLOOR_CONTAINMENT', 'ACCESS_CLEARANCE', 'FIXTURE_SUPPORT'] as const);
export type TerraceRejectionReason = typeof TERRACE_REJECTION_REASONS[number];
export interface TerraceRejection {
  readonly purpose: TerracePurpose; readonly hostId: number | null; readonly reason: TerraceRejectionReason;
}
export interface CityTerraceFamily {
  readonly seed: number; readonly sourceStart: number;
  readonly sites: readonly TerraceSite[]; readonly parts: readonly TerracePart[];
  readonly rejections: readonly TerraceRejection[];
}
export interface TerraceHost {
  readonly solid: SkyriverSolidComponent; readonly headingRad: number;
  readonly materialOwner: number; readonly anchorV: number;
}
export interface CityTerraceInput {
  readonly seed: number; readonly sourceStart: number; readonly hosts: readonly TerraceHost[];
  readonly profiles: readonly SkyriverTowerProfileRow[];
  /** Complete unchanged prefix, including covered-link parts. */
  readonly originals: readonly SkyriverSolidComponent[];
  readonly reservations: readonly TerraceBox[];
  readonly routeBlocked: (box: TerraceBox) => boolean;
  readonly groundY: number;
}
export const CITY_TERRACE_MAX_SITES = 2;
export const CITY_TERRACE_MAX_PARTS = 128;

interface Shape { readonly box: AffineBox; readonly minY: number; readonly maxY: number }
function shape(matrix: ArrayLike<number>): Shape {
  const box = readAffineBox(matrix, 0, createAffineBox());
  return { box, minY: box.cy - Math.abs(box.vy), maxY: box.cy + Math.abs(box.vy) };
}
function packed(box: TerraceBox): Float32Array {
  const result = new Float32Array(16);
  packAffineY(result, 0, box.x, box.y, box.z, box.sx, box.sy, box.sz, box.headingRad);
  return result;
}
function geometry(box: TerraceBox): Shape { return shape(packed(box)); }
function gaps(a: Shape, b: Shape): readonly number[] {
  const result = [Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)], seen: { x: number; z: number }[] = [];
  for (const source of [a.box, b.box]) for (const face of [0, 4]) {
    const x = source.normals[face * 3]!, z = source.normals[face * 3 + 2]!;
    if (seen.some(axis => Math.abs(axis.x * x + axis.z * z) > .999999)) continue;
    seen.push({ x, z });
    const radius = (v: AffineBox): number => Math.abs(x * v.ux + z * v.uz) + Math.abs(x * v.wx + z * v.wz);
    result.push(radius(a.box) + radius(b.box) - Math.abs(x * (a.box.cx - b.box.cx) + z * (a.box.cz - b.box.cz)));
  }
  return result;
}
function overlaps(a: Shape, b: Shape): boolean { return gaps(a, b).every(gap => gap > .002); }
function contact(a: Shape, b: Shape): boolean {
  const values = gaps(a, b);
  return values.every(gap => gap >= -.005) && values.filter(gap => gap <= .005).length <= 1;
}
function contained(floor: Shape, value: Shape, margin: number): boolean {
  for (let i = 0; i < 8; i++) for (const face of [0, 1, 4, 5]) {
    if (floor.box.normals[face * 3]! * value.box.corners[i * 3]!
      + floor.box.normals[face * 3 + 2]! * value.box.corners[i * 3 + 2]!
      > floor.box.offsets[face]! - margin + .005) return false;
  }
  return true;
}
function near(value: Shape, solid: SkyriverSolidComponent): boolean {
  const x = Math.abs(value.box.ux) + Math.abs(value.box.wx), z = Math.abs(value.box.uz) + Math.abs(value.box.wz);
  return solid.maxX >= value.box.cx - x - .01 && solid.minX <= value.box.cx + x + .01
    && solid.maxZ >= value.box.cz - z - .01 && solid.minZ <= value.box.cz + z + .01
    && solid.maxY >= value.minY - .01 && solid.minY <= value.maxY + .01;
}
function rootPath(host: SkyriverSolidComponent, input: CityTerraceInput, cache: Map<number, Shape>, visited = new Set<number>()): readonly number[] | null {
  if (host.minY <= input.groundY + .02) return Object.freeze([host.id]);
  if (visited.has(host.id)) return null;
  visited.add(host.id);
  const current = cache.get(host.id) ?? shape(host.matrix); cache.set(host.id, current);
  const candidates = input.originals.filter(other => other.sourceKind === 0 && other.id !== host.id
    && other.minY < host.minY - .01 && other.maxY >= host.minY - .01
    && other.minX <= host.maxX + .01 && other.maxX >= host.minX - .01
    && other.minZ <= host.maxZ + .01 && other.maxZ >= host.minZ - .01)
    .sort((a, b) => a.minY - b.minY || a.id - b.id);
  for (const other of candidates) {
    const otherShape = cache.get(other.id) ?? shape(other.matrix); cache.set(other.id, otherShape);
    if (!contact(current, otherShape)) continue;
    const path = rootPath(other, input, cache, visited);
    if (path) return Object.freeze([host.id, ...path]);
  }
  visited.delete(host.id); return null;
}

type LocalRect = readonly [number, number, number, number];
interface PlacePolicy {
  readonly purpose: TerracePurpose;
  readonly hostMassIndex: number; readonly upperMassIndices: readonly number[];
  readonly stageIndex: number; readonly edge: TerraceOrigin['edge'];
  readonly room: LocalRect; readonly activity: LocalRect; readonly path: LocalRect; readonly apron: LocalRect;
  readonly floorCrop: { readonly kind: 'bounds'; readonly x0: number; readonly x1: number }
    | { readonly kind: 'strip-window'; readonly xInset: number; readonly zInset: number; readonly depth: number };
}
interface TerracePilotPolicy {
  readonly excludedRoofHostIds: readonly number[];
  readonly places: readonly PlacePolicy[];
}
const club: PlacePolicy = Object.freeze({ purpose: 'club', hostMassIndex: 4746, upperMassIndices: Object.freeze([4747]),
  stageIndex: 2, edge: 'negative-z', room: Object.freeze([-6.3, 5.7, -29.5, -22.5] as const),
  activity: Object.freeze([-6.3, 5.7, -61.5, -37.5] as const), path: Object.freeze([5.7, 9.7, -61.5, -22.5] as const),
  apron: Object.freeze([5.7, 9.7, -29.5, -22.5] as const), floorCrop: Object.freeze({ kind: 'bounds', x0: -7.4, x1: 56.5 }) });
const quiet: PlacePolicy = Object.freeze({ purpose: 'quiet-court', hostMassIndex: 4584, upperMassIndices: Object.freeze([4585]),
  stageIndex: 0, edge: 'negative-x', room: Object.freeze([-52.5, -40.5, -54, -47] as const),
  activity: Object.freeze([-52.5, -40.5, -82, -58] as const), path: Object.freeze([-40.5, -36.5, -82, -47] as const),
  apron: Object.freeze([-40.5, -36.5, -54, -47] as const), floorCrop: Object.freeze({ kind: 'strip-window', xInset: 1, zInset: .1, depth: 40 }) });
export const CITY_TERRACE_PILOT_POLICIES: Readonly<Partial<Record<number, TerracePilotPolicy>>> = Object.freeze({
  424242: Object.freeze({ excludedRoofHostIds: Object.freeze([64, 226]), places: Object.freeze([club, quiet]) }),
});
export function cityTerraceRequiresClub(seed: number): boolean {
  return CITY_TERRACE_PILOT_POLICIES[seed]?.places.some(place => place.purpose === 'club') ?? false;
}

interface RoofOpportunity {
  readonly host: TerraceHost; readonly profile: SkyriverEligibleTowerProfile;
  readonly origin: TerraceOrigin; readonly strip: LocalRect;
  readonly heading: number; readonly point: (x: number, y: number, z: number) => TerracePoint;
}
/** Resolve declared stage sources against the supplied physical rows and profiles. */
function resolveOpportunity(input: CityTerraceInput, source: Pick<TerraceOrigin, 'hostMassIndex' | 'stageIndex' | 'upperMassIndices' | 'edge'>,
  towerKey?: string): RoofOpportunity | null {
  const host = input.hosts.find(host => host.solid.id === source.hostMassIndex * 2);
  if (!host || host.solid.sourceKind !== 0) return null;
  const profile = input.profiles.find((row): row is SkyriverEligibleTowerProfile => row.eligibility.kind === 'eligible'
    && 'stages' in row && (towerKey === undefined || row.towerKey === towerKey)
    && row.stages.some(stage => stage.stageIndex === source.stageIndex && stage.massIndices.includes(source.hostMassIndex)));
  if (!profile) return null;
  const solids = new Map(input.originals.map(solid => [solid.id, solid]));
  const upper = profile.stages.filter(stage => stage.stageIndex > source.stageIndex).flatMap(stage => stage.massIndices)
    .map(index => solids.get(index * 2)).filter((solid): solid is SkyriverSolidComponent => solid !== undefined
      && solid.maxY > host.solid.maxY + .01 && solid.minY < host.solid.maxY + 203);
  if (upper.length === 0 || upper.some(solid => {
    const upperHost = input.hosts.find(candidate => candidate.solid.id === solid.id);
    return solid.sourceKind !== 0 || !upperHost || upperHost.anchorV !== host.anchorV
      || Math.fround(upperHost.materialOwner) !== Math.fround(host.materialOwner);
  }) || JSON.stringify(upper.map(solid => solid.sourceIndex)) !== JSON.stringify(source.upperMassIndices)
    || !upper.some(solid => contact(shape(host.solid.matrix), shape(solid.matrix)))) return null;
  const m = host.solid.matrix, width = skyMath.hypot(m[0]!, m[2]!), depth = skyMath.hypot(m[8]!, m[10]!);
  const ux = m[0]! / width, uz = m[2]! / width, wx = m[8]! / depth, wz = m[10]! / depth;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const solid of upper) {
    const corners = shape(solid.matrix).box.corners;
    for (let i = 0; i < 24; i += 3) {
      const dx = corners[i]! - m[12]!, dz = corners[i + 2]! - m[14]!;
      const x = dx * ux + dz * uz, z = dx * wx + dz * wz;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
  }
  const strip: [number, number, number, number] = [-width / 2 + 2, width / 2 - 2, -depth / 2 + 2, depth / 2 - 2];
  if (source.edge === 'negative-x') strip[1] = Math.min(strip[1], x0 - 2);
  else if (source.edge === 'positive-x') strip[0] = Math.max(strip[0], x1 + 2);
  else if (source.edge === 'negative-z') strip[3] = Math.min(strip[3], z0 - 2);
  else strip[2] = Math.max(strip[2], z1 + 2);
  if (strip[1] <= strip[0] || strip[3] <= strip[2]) return null;
  return { host, profile, origin: Object.freeze({ kind: 'stage-roof', towerKey: profile.towerKey, stageIndex: source.stageIndex,
    hostMassIndex: source.hostMassIndex, upperMassIndices: Object.freeze(upper.map(solid => solid.sourceIndex)), edge: source.edge }),
  strip: Object.freeze(strip), heading: skyMath.atan2(-m[2]!, m[0]!), point: (x, y, z) => Object.freeze({
    x: m[12]! + ux * x + wx * z, y: host.solid.maxY + y, z: m[14]! + uz * x + wz * z }) };
}

function buildPlace(roof: RoofOpportunity, policy: PlacePolicy, start: number,
  support: readonly number[]): { readonly site: TerraceSite; readonly parts: readonly TerracePart[] } {
  const heading = roof.heading, point = roof.point, hostId = roof.host.solid.id;
  const materialOwner = roof.profile.materialOwner, anchorV = roof.host.anchorV;
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, quarter = 0): TerraceBox =>
    Object.freeze({ ...point(x, y, z), sx, sy, sz, headingRad: heading + quarter * skyMath.PI / 2 });
  const range = (rect: LocalRect, y0 = .05, y1 = 4.05): TerraceBox =>
    box((rect[0] + rect[1]) / 2, (y0 + y1) / 2, (rect[2] + rect[3]) / 2, rect[1] - rect[0], y1 - y0, rect[3] - rect[2]);
  const rigid = (position: TerracePoint, turn = heading): readonly number[] => {
    const c = skyMath.cos(turn), s = skyMath.sin(turn);
    return Object.freeze([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, position.x, position.y, position.z, 1]);
  };
  const parts: TerracePart[] = [];
  const add = (role: TerraceRole, rect: LocalRect, y0: number, y1: number, parent = hostId): number => {
    const sourceIndex = start + parts.length;
    parts.push(Object.freeze({ ...range(rect, y0, y1), sourceIndex, role, hostId, supportParent: parent,
      materialOwner, anchorV, seedValue: 1 }));
    return sourceIndex * 2 + 1;
  };
  const [x0, x1, z0, z1] = policy.room, doorZ = (z0 + z1) / 2, doorWidth = 3.4;
  const firstWall = add('wall', [x0, x0 + 1, z0, z1], 0, 9);
  add('wall', [x0, x1, z0, z0 + 1], 0, 9);
  add('wall', [x0, x1, z1 - 1, z1], 0, 9);
  add('wall', [x1 - 1, x1, z0, doorZ - doorWidth / 2], 0, 9);
  const jamb = add('wall', [x1 - 1, x1, doorZ + doorWidth / 2, z1], 0, 9);
  add('wall', [x1 - 1, x1, doorZ - doorWidth / 2, doorZ + doorWidth / 2], 3, 9, jamb);
  add('roof', policy.room, 9, 10, firstWall);
  const accessSources = Object.freeze(parts.map(part => part.sourceIndex));
  if (policy.purpose === 'club') {
    add('rail', [-7.3, 56.5, -66.1, -65.8], 0, 1.2);
    add('rail', [-7.3, -7, -65.8, -19], 0, 1.2);
    add('rail', [56.9, 57.3, -65.8, -19], 0, 1.2);
  } else add('rail', [-55.3, -54.9, -83, -46], 0, 1.2);
  const interior = range([x0 + 1, x1 - 1, z0 + 1, z1 - 1], .05, 8.95), apron = range(policy.apron);
  const activityZone = range(policy.activity), publicPath = range(policy.path);
  const opening = range([x1 - 1.1, x1 + .1, doorZ - doorWidth / 2 + .05, doorZ + doorWidth / 2 - .05], .05, 2.95);
  const entrance = Object.freeze({ position: point(x1, 1.5, doorZ), headingRad: heading + skyMath.PI / 2,
    widthM: doorWidth, heightM: 3, volume: opening });
  const strip = roof.strip, crop = policy.floorCrop;
  const floorRect: LocalRect = crop.kind === 'bounds' ? [Math.max(strip[0], crop.x0), Math.min(strip[1], crop.x1), strip[2], strip[3]]
    : [strip[0] + crop.xInset, strip[1] - crop.xInset, strip[2] + crop.zInset, strip[2] + crop.zInset + crop.depth];
  const floor = range(floorRect, -.1, 0), name = box(x1 + .12, 5.3, doorZ, 8, 2, .2, 1);
  const reservations: TerraceReservation[] = [Object.freeze({ role: 'public-path', box: publicPath }),
    Object.freeze({ role: 'activity', box: activityZone }), Object.freeze({ role: 'access', box: interior }),
    Object.freeze({ role: 'access', box: apron }), Object.freeze({ role: 'name', box: name })];
  const common: TerracePlace = { id: `terrace-roof-${policy.hostMassIndex}-stage-${policy.stageIndex}-${policy.edge}`,
    hostId, origin: roof.origin, floorRef: Object.freeze({ sourceKind: 0, sourceIndex: policy.hostMassIndex }), floor,
    activityZone, access: Object.freeze({ kind: 'roof-room', interior, apron, partSources: accessSources }),
    materialOwner, anchorV, headingRad: heading,
    frameMatrix: rigid(point((floorRect[0] + floorRect[1]) / 2, 0, (floorRect[2] + floorRect[3]) / 2)), entrance,
    publicPath, partStart: start, partCount: parts.length, supportPaths: Object.freeze([support]), reservations };
  let site: TerraceSite;
  if (policy.purpose === 'club') {
    const turn = heading + skyMath.PI;
    const reserveVolume = box(51, 104, -71.7, 90, 198, 92, 2), sign = box(0, 32, -21.5, 75, 26, 6, 2);
    const equipmentZone = range([12, 56, -65, -43], 0, 5);
    const fixtureSlots = [['figure-rear-left', 16, -62], ['figure-rear-right', 28, -62], ['figure-front-left', 40, -62],
      ['figure-front-right', 52, -62], ['sign-left', 20, -46], ['sign-center', 34, -46], ['sign-right', 48, -46]] as const;
    const fixtures = Object.freeze(fixtureSlots.map(([id, x, z]): TerraceFixture => Object.freeze({ id, position: point(x, 0, z),
      headingRad: turn, footprint: box(x, .1, z, 5.7, .2, 6, 2) })));
    const display: TerraceDisplay = Object.freeze({ campaignId: 'afterhours', baseTransform: rigid(point(51, 9, -61), turn),
      heightM: 180, reserveVolume, approachV: 2300,
      marquee: Object.freeze({ baseTransform: rigid(point(0, 32, -21.5), turn), widthM: 75, heightM: 26 }), fixtures });
    reservations.push(Object.freeze({ role: 'display', box: reserveVolume }), Object.freeze({ role: 'sign', box: sign }),
      Object.freeze({ role: 'equipment', box: equipmentZone }));
    site = Object.freeze({ ...common, purpose: 'club', display, equipmentZone });
  } else site = Object.freeze({ ...common, purpose: 'quiet-court', display: null, equipmentZone: null });
  Object.freeze(reservations);
  return { site, parts: Object.freeze(parts) };
}

/** Check physical support and all occupied or reserved regions independently of template equality. */
function admissionReason(site: TerraceSite, parts: readonly TerracePart[], input: CityTerraceInput,
  prior: readonly TerracePart[], roof: RoofOpportunity): TerraceRejectionReason | null {
  const host = roof.host.solid, hostShape = shape(host.matrix), floor = geometry(site.floor);
  if (site.hostId !== host.id || site.floorRef.sourceKind !== 0 || site.floorRef.sourceIndex !== host.sourceIndex
    || site.materialOwner !== roof.profile.materialOwner || Math.fround(site.materialOwner) !== Math.fround(roof.host.materialOwner)
    || site.anchorV !== roof.host.anchorV || site.headingRad !== roof.heading) return 'HOST_IDENTITY';
  if (!contained(hostShape, floor, .99) || Math.abs(floor.maxY - host.maxY) > .005) return 'FLOOR_CONTAINMENT';
  const originals = new Map(input.originals.map(solid => [solid.id, solid]));
  for (const path of site.supportPaths) {
    if (path.length === 0 || path[0] !== host.id || new Set(path).size !== path.length) return 'NO_GROUNDED_SUPPORT';
    let previous: Shape | null = null;
    for (const id of path) {
      const solid = originals.get(id); if (!solid || solid.sourceKind !== 0) return 'NO_GROUNDED_SUPPORT';
      const current = shape(solid.matrix);
      if (previous && !contact(previous, current)) return 'NO_GROUNDED_SUPPORT';
      previous = current;
    }
    if (!previous || previous.minY > input.groundY + .02) return 'NO_GROUNDED_SUPPORT';
  }
  if (site.supportPaths.length !== 1) return 'NO_GROUNDED_SUPPORT';
  const reserved = input.reservations.map(geometry), priorShapes = prior.map(geometry);
  const originalShapes = new Map<number, Shape>();
  const obstruction = (box: TerraceBox, own: readonly Shape[]): TerraceRejectionReason | null => {
    const value = geometry(box);
    for (const solid of input.originals) if (near(value, solid)) {
      const other = originalShapes.get(solid.id) ?? shape(solid.matrix); originalShapes.set(solid.id, other);
      if (overlaps(value, other)) return 'PHYSICAL_OVERLAP';
    }
    if ([...priorShapes, ...own].some(other => overlaps(value, other))) return 'PHYSICAL_OVERLAP';
    if (reserved.some(other => overlaps(value, other))) return 'RESERVATION_OVERLAP';
    if (input.routeBlocked(box)) return 'ROUTE_CLEARANCE';
    return null;
  };
  const byId = new Map<number, Shape>([[host.id, hostShape]]), partShapes: Shape[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!, value = geometry(part), parent = byId.get(part.supportParent);
    if (part.sourceIndex !== site.partStart + i || part.hostId !== site.hostId || !parent || !contact(value, parent)) return 'PART_SUPPORT';
    if (!contained(hostShape, value, .99)) return 'FLOOR_CONTAINMENT';
    const reason = obstruction(part, []); if (reason) return reason;
    byId.set(part.sourceIndex * 2 + 1, value); partShapes.push(value);
  }
  for (const box of [site.activityZone, site.publicPath, site.access.interior, site.access.apron])
    if (!contained(floor, geometry(box), 0) || !contained(hostShape, geometry(box), .99)) return 'FLOOR_CONTAINMENT';
  if (Math.min(site.activityZone.sx, site.activityZone.sz) < 12 - .005 || Math.max(site.activityZone.sx, site.activityZone.sz) < 24 - .005
    || Math.min(site.publicPath.sx, site.publicPath.sz) < 4 - .005 || overlaps(geometry(site.activityZone), geometry(site.publicPath))) return 'ZONE_CLEARANCE';
  const opening = geometry(site.entrance.volume), interior = geometry(site.access.interior), apron = geometry(site.access.apron);
  if (Math.min(site.access.interior.sx, site.access.interior.sz) < 5 - .005 || site.entrance.widthM < 3
    || site.entrance.widthM > 3.6 || site.entrance.heightM < 2.7 || site.entrance.heightM > 3.2
    || !overlaps(opening, interior) || !overlaps(opening, apron)) return 'ACCESS_CLEARANCE';
  if (JSON.stringify(site.access.partSources) !== JSON.stringify(parts.filter(part => part.role === 'wall' || part.role === 'roof').map(part => part.sourceIndex))) return 'ACCESS_CLEARANCE';
  const zones = [site.entrance.volume, ...site.reservations.map(value => value.box)];
  for (const zone of zones) { const reason = obstruction(zone, partShapes); if (reason) return reason; }
  if (site.purpose === 'club') {
    if (site.display.fixtures.length !== 7 || site.display.heightM !== 180 || overlaps(geometry(site.display.reserveVolume), geometry(site.equipmentZone))) return 'ZONE_CLEARANCE';
    const air = geometry(site.display.reserveVolume);
    for (const reservation of site.reservations.filter(row => row.role === 'sign' || row.role === 'name'))
      if (overlaps(air, geometry(reservation.box))) return 'ZONE_CLEARANCE';
    const footprints: Shape[] = [];
    for (const fixture of site.display.fixtures) {
      const value = geometry(fixture.footprint);
      if (!contained(hostShape, value, .99) || !contained(geometry(site.equipmentZone), value, 0)
        || Math.abs(fixture.position.y - host.maxY) > .005 || Math.abs(value.minY - host.maxY) > .005) return 'FIXTURE_SUPPORT';
      if ([geometry(site.activityZone), geometry(site.publicPath), interior, apron, ...footprints].some(other => overlaps(value, other))) return 'FIXTURE_SUPPORT';
      const reason = obstruction(fixture.footprint, partShapes); if (reason) return reason;
      footprints.push(value);
    }
  } else if (site.display !== null || site.equipmentZone !== null) return 'ZONE_CLEARANCE';
  return null;
}

/** Derive the reviewed places on original roofs. Unreviewed seeds get explicit rejections. */
export function deriveCityTerraces(input: CityTerraceInput): CityTerraceFamily {
  if (!Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > 0xffffffff || !Number.isSafeInteger(input.sourceStart)
    || input.sourceStart < 0 || !Number.isFinite(input.groundY)) throw new RangeError('SKYRIVER_TERRACE_INPUT');
  const policy = CITY_TERRACE_PILOT_POLICIES[input.seed];
  const sites: TerraceSite[] = [], parts: TerracePart[] = [], rejections: TerraceRejection[] = [];
  const reject = (purpose: TerracePurpose, hostId: number | null, reason: TerraceRejectionReason): void => {
    rejections.push(Object.freeze({ purpose, hostId, reason }));
  };
  if (!policy) {
    reject('club', null, 'UNAUTHORED_CLUB'); reject('quiet-court', null, 'UNAUTHORED_PLACE');
  } else for (const place of policy.places) {
    const roof = resolveOpportunity(input, place);
    if (!roof) { reject(place.purpose, place.hostMassIndex * 2, 'ORIGIN_INVALID'); continue; }
    const support = rootPath(roof.host.solid, input, new Map());
    if (!support) { reject(place.purpose, roof.host.solid.id, 'NO_GROUNDED_SUPPORT'); continue; }
    const pending = buildPlace(roof, place, input.sourceStart + parts.length, support);
    if (sites.length >= CITY_TERRACE_MAX_SITES || parts.length + pending.parts.length > CITY_TERRACE_MAX_PARTS) {
      reject(place.purpose, roof.host.solid.id, 'POPULATION_LIMIT'); continue;
    }
    const reason = admissionReason(pending.site, pending.parts, input, parts, roof);
    if (reason) { reject(place.purpose, roof.host.solid.id, reason); continue; }
    sites.push(pending.site); parts.push(...pending.parts);
  }
  return Object.freeze({ seed: input.seed, sourceStart: input.sourceStart, sites: Object.freeze(sites),
    parts: Object.freeze(parts), rejections: Object.freeze(rejections) });
}

/** Validate selected source references, geometry, and placement before any snapshot cache write. */
export function assertCityTerraceSupport(family: CityTerraceFamily, input: CityTerraceInput): void {
  function fail(): never { throw new Error('SKYRIVER_SNAPSHOT_PHYSICAL_TERRACE_SUPPORT'); }
  if (family.seed !== input.seed || family.sourceStart !== input.sourceStart
    || family.sites.length > CITY_TERRACE_MAX_SITES || family.parts.length > CITY_TERRACE_MAX_PARTS) fail();
  const policy = CITY_TERRACE_PILOT_POLICIES[input.seed], admitted: TerracePart[] = [], purposes = new Set<TerracePurpose>();
  if (!policy) {
    if (family.sites.length !== 0 || family.parts.length !== 0 || family.rejections.length !== 2) fail();
    const expected = [{ purpose: 'club', reason: 'UNAUTHORED_CLUB' },
      { purpose: 'quiet-court', reason: 'UNAUTHORED_PLACE' }] as const;
    for (const row of expected) {
      const matches = family.rejections.filter(rejection => rejection.purpose === row.purpose);
      if (matches.length !== 1 || matches[0]!.hostId !== null || matches[0]!.reason !== row.reason) fail();
    }
    return;
  }
  if (family.rejections.length !== 0 || family.sites.length !== policy.places.length
    || policy.places.some(place => family.sites.filter(site => site.purpose === place.purpose).length !== 1)) fail();
  let offset = 0;
  for (const site of family.sites) {
    const authored = policy?.places.find(place => place.purpose === site.purpose);
    if (!authored || purposes.has(site.purpose) || site.partStart !== input.sourceStart + offset) fail();
    purposes.add(site.purpose);
    const roof = resolveOpportunity(input, site.origin, site.origin.towerKey);
    if (!roof || site.origin.hostMassIndex !== authored.hostMassIndex || site.origin.stageIndex !== authored.stageIndex
      || site.origin.edge !== authored.edge || JSON.stringify(site.origin.upperMassIndices) !== JSON.stringify(authored.upperMassIndices)) fail();
    const own = family.parts.slice(offset, offset + site.partCount);
    if (own.length !== site.partCount || admissionReason(site, own, input, admitted, roof)) fail();
    // Replay only this selected source template. Host selection and cache recipes do not run here.
    const expected = buildPlace(roof, authored, site.partStart, site.supportPaths[0]!);
    if (JSON.stringify(expected.site) !== JSON.stringify(site) || JSON.stringify(expected.parts) !== JSON.stringify(own)) fail();
    admitted.push(...own); offset += own.length;
  }
  if (offset !== family.parts.length) fail();
}
