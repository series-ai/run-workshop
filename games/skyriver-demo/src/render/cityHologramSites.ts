import * as THREE from 'three';
import type { SkyriverCityLayout } from '../sim/derive';
import { deriveCitySolids } from '../world/solids';
import { deriveAvenueBoxRows, deriveCityMasses, deriveHeroBlades, deriveCityTerraceFamily, deriveTowerProfiles } from '../world/cityGeometry';
import type { SkyriverSolidComponent } from '../world/solidQuery';
import { CANYON_LOOP_LENGTH_M, warpCanyon } from './canyonWarp';
import { routeAltitude, routeLateral } from './routeProfile';
import { cityTerraceRequiresClub, type TerraceSite, type TerraceBox, type TerraceRejectionReason } from '../world/cityTerraces';

const WIDTH = 78;
const DEPTH = 26;
const SITE_COUNT = 3;
const MIN_CAMPAIGN_SPACING_M = 2000;
const PROJECTION_HEIGHT_M = 180;
const PROJECTION_SCALE = PROJECTION_HEIGHT_M / 42;
const APPROACH_OFFSETS = [550, 400, 700] as const;

type CampaignRoofIdentity = `${number}:${string}`;
interface AuthoredCityCampaign {
  readonly projectionOffset: readonly [number, number, number];
  readonly rankBias: number;
  readonly terraceOnly?: true;
}

export type CityHologramMount = {
  readonly kind: 'roof'; readonly supportId: number; readonly sourceIndex: number;
  readonly hostMatrix: readonly number[]; readonly topY: number;
} | {
  readonly kind: 'terrace'; readonly supportId: number; readonly sourceIndex: number;
  readonly hostMatrix: readonly number[]; readonly topY: number;
  readonly terrace: Extract<TerraceSite, { purpose: 'club' }>;

};

// The keys contain the seed and exact Float32 roof matrix values.
const AUTHORED_CITY_CAMPAIGNS: Readonly<Partial<Record<CampaignRoofIdentity, AuthoredCityCampaign>>> = Object.freeze({
  '424242:c01deb8f00000000c2a1ecc100000000000000004596507800000000000000004318616e00000000c0949caa000000004509c0c8c342f886c23e6db53f800000': {
    projectionOffset: Object.freeze([0, 0, 0] as const), rankBias: -300000,
    terraceOnly: true,
  },
  '424242:c29a148900000000414330300000000000000000458035d90000000000000000c1e3338d00000000c33359e5000000004519b38fc409289bc49b37383f800000': {
    projectionOffset: Object.freeze([0, 0, 0] as const), rankBias: -200000,
  },
  '424242:42cb3dcf00000000c1d3646a0000000000000000457826210000000000000000422c5b93000000004325b64500000000c406f3f1c419b3bf4421c9f13f800000': {
    projectionOffset: Object.freeze([0, 0, 0] as const), rankBias: -200000,
  },
});

function campaignRoofIdentity(seed: number, matrix: readonly number[]): CampaignRoofIdentity {
  const values = Float32Array.from(matrix, value => value === 0 ? 0 : value);
  const words = new Uint32Array(values.buffer);
  return `${seed}:${Array.from(words, word => word.toString(16).padStart(8, '0')).join('')}`;
}

export interface CityHologramSite {
  readonly id: string;
  readonly supportId: number;
  readonly sourceIndex: number;
  readonly mount: CityHologramMount;
  readonly roofMatrix: readonly number[] | null;
  readonly matrix: readonly number[];
  readonly projectionMatrix: readonly number[];
  readonly projectionVolumeMatrix: readonly number[];
  readonly signMatrix: readonly number[];
  readonly signVolumeMatrix: readonly number[];
  readonly hardwareVolumeMatrix: readonly number[];
  readonly signScale: number;
  readonly projectionOffset: readonly [number, number, number];
  readonly projectionScale: number;
  readonly projectionHeightM: number;
  readonly approachV: number;
  readonly approachPosition: readonly [number, number, number];
  readonly front: readonly [number, number, number];
  readonly routeDistanceM: number;
  readonly routeClearanceM: number;
  readonly roofTopY: number | null;
  readonly routeV: number;
  readonly campaignRouteV: number;
  readonly scale: number;
  readonly routeAltitudeY: number;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly viewPosition: readonly [number, number, number];
  readonly bounds: THREE.Sphere;
  readonly heroHost: boolean;
}

interface Candidate extends CityHologramSite { readonly rank: number }

function routeGap(a: number, b: number): number {
  const difference = Math.abs(a - b) % CANYON_LOOP_LENGTH_M;
  return Math.min(difference, CANYON_LOOP_LENGTH_M - difference);
}

function routePoint(v: number): THREE.Vector3 {
  const point = { x: 0, z: 0, heading: 0 };
  warpCanyon(routeLateral(v), v, point);
  return new THREE.Vector3(point.x, routeAltitude(v), point.z);
}

function routeClearance(center: THREE.Vector3, actorVolume: THREE.Matrix4, signVolume: THREE.Matrix4, routeV: number) {
  let distance = Infinity, clearance = Infinity;
  const boxes = [actorVolume, signVolume].map(matrix => {
    const e = matrix.elements;
    const right = new THREE.Vector3(e[0], 0, e[2]), front = new THREE.Vector3(e[8], 0, e[10]);
    const width = right.length(), depth = front.length();
    return { center: new THREE.Vector3(e[12], 0, e[14]), right: right.normalize(), front: front.normalize(), width, depth };
  });
  for (let offset = -1000; offset <= 1000; offset += 25) {
    const point = routePoint(routeV + offset);
    distance = Math.min(distance, Math.hypot(point.x - center.x, point.z - center.z));
    for (const box of boxes) {
      const delta = point.clone().sub(box.center);
      const x = Math.max(0, Math.abs(delta.dot(box.right)) - box.width / 2);
      const z = Math.max(0, Math.abs(delta.dot(box.front)) - box.depth / 2);
      clearance = Math.min(clearance, Math.hypot(x, z));
    }
  }
  return { distance, clearance };
}

function campaignBounds(volumes: readonly THREE.Matrix4[], margin: number): THREE.Sphere {
  const bounds = new THREE.Box3();
  for (const matrix of volumes) for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) {
    bounds.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(matrix));
  }
  return bounds.expandByScalar(margin).getBoundingSphere(new THREE.Sphere());
}

/** Reject an opaque obstruction on the nominal approach before the first frame. */
function approachClear(camera: THREE.Vector3, projection: THREE.Matrix4, solids: readonly SkyriverSolidComponent[]): boolean {
  const inverse = new THREE.Matrix4(), ray = new THREE.Ray(), unit = new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5));
  const hit = new THREE.Vector3();
  for (const y of [18, 31, 46]) {
    const target = new THREE.Vector3(0, y, 6).applyMatrix4(projection);
    const segment = new THREE.Box3().setFromPoints([camera, target]);
    for (const solid of solids) {
      if (solid.maxX < segment.min.x || solid.minX > segment.max.x
        || solid.maxY < segment.min.y || solid.minY > segment.max.y
        || solid.maxZ < segment.min.z || solid.minZ > segment.max.z) continue;
      inverse.fromArray(solid.matrix).invert();
      const start = camera.clone().applyMatrix4(inverse), end = target.clone().applyMatrix4(inverse);
      const length = start.distanceTo(end);
      ray.set(start, end.sub(start).normalize());
      if (ray.intersectBox(unit, hit) && hit.distanceTo(start) < length - .001) return false;
    }
  }
  return true;
}

/** Test the display's reserved air against the exact uploaded box columns. */
function blocked(matrix: THREE.Matrix4, solids: readonly SkyriverSolidComponent[], embeddedHost?: SkyriverSolidComponent): boolean {
  const e = matrix.elements;
  const ax = e[0]!, az = e[2]!, bx = e[8]!, bz = e[10]!;
  const x = e[12]!, z = e[14]!;
  const halfX = (Math.abs(ax) + Math.abs(bx)) / 2;
  const halfZ = (Math.abs(az) + Math.abs(bz)) / 2;
  const minY = e[13]! - e[5]! / 2, maxY = e[13]! + e[5]! / 2;
  for (const solid of solids) {
    if (solid === embeddedHost) continue;
    if (solid.maxY <= minY + 0.005 || solid.minY >= maxY
      || solid.maxX <= x - halfX || solid.minX >= x + halfX
      || solid.maxZ <= z - halfZ || solid.minZ >= z + halfZ) continue;
    const m = solid.matrix;
    const dx = m[12]! - x, dz = m[14]! - z;
    let separated = false;
    // All authority boxes have vertical columns. These are their four horizontal face normals.
    for (let axis = 0; axis < 4; axis++) {
      const nx = axis === 0 ? -az : axis === 1 ? -bz : axis === 2 ? -m[2]! : -m[10]!;
      const nz = axis === 0 ? ax : axis === 1 ? bx : axis === 2 ? m[0]! : m[8]!;
      const displayRadius = (Math.abs(ax * nx + az * nz) + Math.abs(bx * nx + bz * nz)) / 2;
      const solidRadius = (Math.abs(m[0]! * nx + m[2]! * nz) + Math.abs(m[8]! * nx + m[10]! * nz)) / 2;
      if (Math.abs(dx * nx + dz * nz) >= displayRadius + solidRadius) { separated = true; break; }
    }
    if (!separated) return true;
  }
  return false;
}

export type HologramMountErrorCode = 'TERRACE_CLUB_MISSING' | 'TERRACE_CLUB_AMBIGUOUS'
  | 'TERRACE_HOST_MISSING' | 'TERRACE_HOST_AMBIGUOUS' | 'TERRACE_FLOOR_MISSING'
  | 'TERRACE_AIR_OBSTRUCTED' | 'TERRACE_APPROACH_OBSTRUCTED' | 'TERRACE_ROUTE_CLEARANCE';

export class HologramMountError extends Error {
  constructor(readonly code: HologramMountErrorCode, seed: number, readonly reason: TerraceRejectionReason | null = null) {
    super(`SKYRIVER_HOLOGRAM_${code}:${seed}`);
    this.name = 'HologramMountError';
  }
}

function terraceBoxMatrix(box: TerraceBox): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(box.headingRad).setPosition(box.x, box.y, box.z)
    .scale(new THREE.Vector3(box.sx, box.sy, box.sz));
}

/** Bind the campaign to the admitted physical terrace and its neutral display slot. */
function deriveTerraceSite(layout: SkyriverCityLayout, terrace: Extract<TerraceSite, { purpose: 'club' }>): Candidate {
  const avenueRows = deriveAvenueBoxRows(layout);
  const fail: (code: HologramMountErrorCode, reason?: TerraceRejectionReason) => never = (code, reason) => {
    throw new HologramMountError(code, layout.seed, reason);
  };
  const hosts = avenueRows.filter(row => row.id === terrace.hostId && row.sourceKind === 0);
  if (hosts.length === 0) fail('TERRACE_HOST_MISSING', 'HOST_IDENTITY');
  if (hosts.length !== 1) fail('TERRACE_HOST_AMBIGUOUS', 'HOST_IDENTITY');
  const display = terrace.display, scale = display.heightM / 42;
  const floor = avenueRows.find(row => row.sourceKind === terrace.floorRef.sourceKind && row.sourceIndex === terrace.floorRef.sourceIndex);
  if (!floor || floor.id !== terrace.hostId) fail('TERRACE_FLOOR_MISSING', 'PART_SUPPORT');
  const hardware = new THREE.Matrix4().fromArray(terrace.frameMatrix);
  const projection = new THREE.Matrix4().fromArray(display.baseTransform).scale(new THREE.Vector3(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(0, -10, -6));
  const signScale = Math.min(display.marquee.widthM / 43, display.marquee.heightM / 15);
  const sign = new THREE.Matrix4().fromArray(display.marquee.baseTransform).scale(new THREE.Vector3(signScale, signScale, signScale))
    .multiply(new THREE.Matrix4().makeTranslation(33.5, -32.5, -11.5));
  const actorVolume = terraceBoxMatrix(display.reserveVolume);
  const actorCullVolume = projection.clone().multiply(new THREE.Matrix4().makeTranslation(0, 31, 8.5))
    .scale(new THREE.Vector3(20, 46, 21));
  const signVolume = sign.clone().multiply(new THREE.Matrix4().makeTranslation(-33.5, 32.5, 11.5)).scale(new THREE.Vector3(43, 15, 3));
  const hardwareVolume = terraceBoxMatrix(terrace.equipmentZone);
  if (blocked(actorVolume, avenueRows) || blocked(signVolume, avenueRows)) {
    fail('TERRACE_AIR_OBSTRUCTED', 'PHYSICAL_OVERLAP');
  }
  const approach = routePoint(display.approachV), center = new THREE.Vector3().setFromMatrixPosition(hardware);
  const metrics = routeClearance(center, actorVolume, signVolume, display.approachV);
  if (!approachClear(approach, projection, avenueRows)) fail('TERRACE_APPROACH_OBSTRUCTED');
  if (metrics.clearance < 100) fail('TERRACE_ROUTE_CLEARANCE', 'ROUTE_CLEARANCE');
  const bounds = campaignBounds([actorCullVolume, actorVolume, signVolume, hardwareVolume], 8);
  const front = new THREE.Vector3().setFromMatrixColumn(projection, 2).normalize(), target = bounds.center;
  const camera = target.clone().addScaledVector(front, 130 * scale).add(new THREE.Vector3(0, 60, 0));
  const mount: CityHologramMount = { kind: 'terrace', supportId: floor.id, sourceIndex: floor.sourceIndex,
    hostMatrix: floor.matrix, topY: terrace.floor.y + terrace.floor.sy / 2, terrace };
  return { id: `afterhours:${terrace.id}`, supportId: floor.id, sourceIndex: floor.sourceIndex, mount,
    roofMatrix: null, roofTopY: null, matrix: hardware.elements, projectionMatrix: projection.elements,
    projectionVolumeMatrix: actorVolume.elements, signMatrix: sign.elements, signVolumeMatrix: signVolume.elements,
    hardwareVolumeMatrix: hardwareVolume.elements, signScale, projectionOffset: [0, 0, 0],
    projectionScale: scale, projectionHeightM: display.heightM, approachV: display.approachV, approachPosition: approach.toArray(),
    front: front.toArray(), routeDistanceM: metrics.distance, routeClearanceM: metrics.clearance, routeV: terrace.anchorV,
    campaignRouteV: display.approachV + 550, scale: 1, routeAltitudeY: routeAltitude(terrace.anchorV), position: center.toArray(),
    target: target.toArray(), viewPosition: camera.toArray(), bounds,
    heroHost: deriveHeroBlades(layout).some(hero => hero.owner.materialOwner === terrace.materialOwner), rank: -300000 };
}

interface SealedHologramSitesEntry {
  readonly solidsDigest: string;
  readonly sites: readonly CityHologramSite[];
}

const sealedHologramSites = new Map<number, SealedHologramSitesEntry>();

/** Installs precomputed hologram sites for a seed, bound to the physical solids digest. */
export function installCityHologramSites(
  seed: number,
  solidsDigest: string,
  sites: readonly CityHologramSite[],
): void {
  if (!Number.isInteger(seed) || typeof solidsDigest !== 'string' || !/^[0-9a-f]{16}$/.test(solidsDigest)) {
    throw new Error('SKYRIVER_HOLOGRAM_SITES_SEAL_INVALID');
  }
  sealedHologramSites.set(seed, Object.freeze({ solidsDigest, sites: Object.freeze([...sites]) }));
}

/** Select existing roofs and admitted terrace display slots. This function never changes a solid. */
export function deriveCityHologramSites(layout: SkyriverCityLayout): readonly CityHologramSite[] {
  const sealed = sealedHologramSites.get(layout.seed);
  if (sealed !== undefined) {
    const solids = deriveCitySolids(layout.seed);
    if (sealed.solidsDigest === solids.digest && layout.boxes === solids.components) {
      return sealed.sites;
    }
  }
  const avenueRows = deriveAvenueBoxRows(layout);
  const masses = deriveCityMasses(layout);
  const heroOwners = new Set(deriveHeroBlades(layout).map(hero => hero.owner.materialOwner));
  const terraces = deriveCityTerraceFamily(layout);
  const activeTerraces = terraces.sites.filter((site): site is Extract<TerraceSite, { purpose: 'club' }> => site.purpose === 'club');
  const placeKeys = new Set(terraces.sites.map(site => site.origin.towerKey));
  const placeBuildings = new Set(deriveTowerProfiles(layout).flatMap(profile =>
    profile.eligibility.kind === 'eligible' && placeKeys.has(profile.towerKey) ? [profile.building] : []));
  if (cityTerraceRequiresClub(layout.seed)) {
    if (activeTerraces.length === 0) {
      const rejection = terraces.rejections.find(row => row.purpose === 'club');
      throw new HologramMountError(rejection?.reason === 'HOST_IDENTITY' ? 'TERRACE_HOST_MISSING' : 'TERRACE_CLUB_MISSING',
        layout.seed, rejection?.reason ?? null);
    }
    if (activeTerraces.length !== 1) throw new HologramMountError('TERRACE_CLUB_AMBIGUOUS', layout.seed);
  }
  const candidates: Candidate[] = activeTerraces.map(site => deriveTerraceSite(layout, site));
  const route = { x: 0, z: 0, heading: 0 };
  for (const solid of avenueRows) {
    if (solid.sourceKind !== 0) continue;
    const m = solid.matrix;
    const campaign = AUTHORED_CITY_CAMPAIGNS[campaignRoofIdentity(layout.seed, m)];
    if (campaign?.terraceOnly) continue;
    const mass = masses[solid.sourceIndex];
    if (!mass || (mass.layer ?? 0) > 1 || (mass.building !== undefined && placeBuildings.has(mass.building))) continue;
    const sx = Math.hypot(m[0]!, m[2]!), sz = Math.hypot(m[8]!, m[10]!);
    const roofY = m[13]! + m[5]! / 2;
    if (Math.max(sx, sz) < WIDTH + 4 || Math.min(sx, sz) < DEPTH + 4
      || m[5]! < 4 || roofY < 150 || roofY > 2800 || Math.abs(mass.x) > 1800) continue;
    const xAxis = new THREE.Vector3(m[0]! / sx, 0, m[2]! / sx);
    const zAxis = new THREE.Vector3(m[8]! / sz, 0, m[10]! / sz);
    const routeV = mass.anchorV ?? mass.z;
    warpCanyon(routeLateral(routeV), routeV, route);
    const towardRoute = new THREE.Vector3(route.x - m[12]!, 0, route.z - m[14]!).normalize();
    const turns = [0, 1, 2, 3].filter(turn => turn % 2 === 0
      ? sx >= WIDTH + 4 && sz >= DEPTH + 4 : sz >= WIDTH + 4 && sx >= DEPTH + 4);
    const frontFor = (turn: number): THREE.Vector3 => turn === 0 ? zAxis : turn === 1 ? xAxis
      : turn === 2 ? zAxis.clone().negate() : xAxis.clone().negate();
    turns.sort((a, b) => frontFor(b).dot(towardRoute) - frontFor(a).dot(towardRoute));
    let selected: Candidate | null = null;
    for (const turn of turns) {
      const front = frontFor(turn);
      const right = turn === 0 ? xAxis : turn === 1 ? zAxis.clone().negate()
        : turn === 2 ? xAxis.clone().negate() : zAxis;
      const rightSize = turn % 2 === 0 ? sx : sz, frontSize = turn % 2 === 0 ? sz : sx;
      const scale = Math.floor(Math.min(2.5, (rightSize - 4) / WIDTH, (frontSize - 4) / DEPTH) * 4) / 4;
      for (const u of [0, -0.25, 0.25]) {
        for (const v of [0, -0.25, 0.25]) {
          const localX = u * Math.max(0, rightSize - WIDTH * scale - 4);
          const localZ = v * Math.max(0, frontSize - DEPTH * scale - 4);
          const center = new THREE.Vector3(m[12]!, roofY, m[14]!).addScaledVector(right, localX).addScaledVector(front, localZ);
          const frame = new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), front).setPosition(center);
          const hardware = frame.clone().scale(new THREE.Vector3(scale, scale, scale))
            .multiply(new THREE.Matrix4().makeTranslation(17.5, -8, -6));
          const hardwareVolume = hardware.clone().multiply(new THREE.Matrix4().makeTranslation(-17.5, 10, 6))
            .scale(new THREE.Vector3(WIDTH, 4, DEPTH));
          if (blocked(hardwareVolume, avenueRows)) continue;
          const mount: CityHologramMount = { kind: 'roof', supportId: solid.id, sourceIndex: solid.sourceIndex, hostMatrix: solid.matrix, topY: roofY };
          const actorAnchor = new THREE.Vector3(0, 8, 6).applyMatrix4(hardware);
          const signAnchor = new THREE.Vector3(-32, 33, 11.7).applyMatrix4(hardware);
          for (const offset of APPROACH_OFFSETS) {
            const approachV = routeV - offset, approach = routePoint(approachV);
            const projectionFront = approach.clone().sub(actorAnchor).setY(0).normalize();
            const projectionRight = new THREE.Vector3(projectionFront.z, 0, -projectionFront.x);
            const projection = new THREE.Matrix4().makeBasis(projectionRight, new THREE.Vector3(0, 1, 0), projectionFront)
              .setPosition(actorAnchor).scale(new THREE.Vector3(PROJECTION_SCALE, PROJECTION_SCALE, PROJECTION_SCALE))
              .multiply(new THREE.Matrix4().makeTranslation(0, -8, -6));
            const signFront = approach.clone().sub(signAnchor).setY(0).normalize();
            const signRight = new THREE.Vector3(signFront.z, 0, -signFront.x);
            const sign = new THREE.Matrix4().makeBasis(signRight, new THREE.Vector3(0, 1, 0), signFront)
              .setPosition(signAnchor).scale(new THREE.Vector3(scale, scale, scale))
              .multiply(new THREE.Matrix4().makeTranslation(32, -33, -11.7));
            const projectionOffset: readonly [number, number, number] = campaign?.projectionOffset ?? [0, 0, 0];
            const offsetMatrix = new THREE.Matrix4().makeTranslation(...projectionOffset);
            projection.premultiply(offsetMatrix);
            sign.premultiply(offsetMatrix);
            // Held-pose vertices, stance turns, and signal shear fit inside these study-space bounds.
            const actorVolume = projection.clone().multiply(new THREE.Matrix4().makeTranslation(0, 31, 8.5))
              .scale(new THREE.Vector3(20, 46, 21));
            const signVolume = sign.clone().multiply(new THREE.Matrix4().makeTranslation(-33.5, 32.5, 11.5))
              .scale(new THREE.Vector3(43, 15, 3));
            const mountPosition = center;
            const routeMetrics = routeClearance(mountPosition, actorVolume, signVolume, routeV);
            if (routeMetrics.distance < 450 || routeMetrics.distance > 720 || routeMetrics.clearance < 100
              || blocked(actorVolume, avenueRows) || blocked(signVolume, avenueRows)) continue;
            if (!approachClear(approach, projection, avenueRows)) continue;
            const bounds = campaignBounds([actorVolume, signVolume, hardwareVolume], 6 * scale);
            const target = bounds.center;
            const camera = target.clone().addScaledVector(projectionFront, 130 * PROJECTION_SCALE).add(new THREE.Vector3(0, 60, 0));
            const heroHost = heroOwners.has(mass.materialOwner ?? mass.building);
            const early = routeV >= 800 && routeV <= 3800;
            selected = { id: `afterhours:${solid.id}`, supportId: mount.supportId, sourceIndex: mount.sourceIndex, mount,
              roofMatrix: mount.kind === 'roof' ? mount.hostMatrix : null, matrix: hardware.elements,
              projectionMatrix: projection.elements,
              projectionVolumeMatrix: actorVolume.elements, signMatrix: sign.elements, signVolumeMatrix: signVolume.elements,
              hardwareVolumeMatrix: hardwareVolume.elements, signScale: scale,
              projectionOffset,
              projectionScale: PROJECTION_SCALE, projectionHeightM: PROJECTION_HEIGHT_M, approachV,
              approachPosition: approach.toArray(), front: projectionFront.toArray(),
              routeDistanceM: routeMetrics.distance, routeClearanceM: routeMetrics.clearance,
              roofTopY: mount.kind === 'roof' ? mount.topY : null, routeV, campaignRouteV: routeV, position: mountPosition.toArray(), target: target.toArray(), viewPosition: camera.toArray(),
              scale, routeAltitudeY: routeAltitude(routeV), bounds, heroHost,
              rank: (early ? 0 : 100000) + (campaign?.rankBias ?? 0)
                + (heroHost ? 0 : 1000) + routeMetrics.distance
                + Math.abs(target.y - routeAltitude(routeV)) * 3 - scale * 120 };
            break;
          }
          if (!selected) continue;
          break;
        }
        if (selected) break;
      }
      if (selected) break;
    }
    if (selected) candidates.push(selected);
  }
  candidates.sort((a, b) => a.rank - b.rank || a.supportId - b.supportId);
  const result: CityHologramSite[] = [];
  for (const candidate of candidates) {
    if (result.some(site => routeGap(site.campaignRouteV, candidate.campaignRouteV) < MIN_CAMPAIGN_SPACING_M)) continue;
    result.push(candidate);
    if (result.length === SITE_COUNT) break;
  }
  return Object.freeze(result);
}
