import type { AttachmentSite } from '../world/cityAttachments';

export const SKYRIVER_TRANSIT_MAX_ROUTES = 8;
export type TransitPoint = readonly [number, number, number];

export interface TransitExclusion {
  readonly siteId: string;
  readonly reason: string;
}
export interface TransitRoute {
  readonly siteId: string;
  readonly hostId: number;
  readonly slot: number;
  readonly centre: TransitPoint;
  readonly along: TransitPoint;
  readonly cross: TransitPoint;
  readonly carCount: number;
  readonly carLengthM: number;
  readonly carGapM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly totalLengthM: number;
  readonly travelHalfM: number;
  readonly travelSeconds: number;
  readonly dwellSeconds: number;
  readonly phaseSeconds: number;
  readonly periodSeconds: number;
}
export interface TransitPose {
  distanceM: number;
  speedMps: number;
  direction: 1 | -1;
  dwell: number;
}
export function transitSiteExclusion(site: AttachmentSite): string | undefined {
  if (site.widthM < 4.8 || site.heightM < 6.1) return 'The protected passage is too small.';
  if (site.lengthM < 36) return 'The link has no room for a stopped train and travel.';
  return undefined;
}

/** Route dimensions leave clear space at every admitted passage edge. */
export function deriveTransitRoutes(sites: readonly AttachmentSite[], exclusions: readonly TransitExclusion[]): readonly TransitRoute[] {
  const excluded = new Set(exclusions.map(row => row.siteId));
  const routes: TransitRoute[] = [];
  for (const site of sites) {
    if (excluded.has(site.id) || transitSiteExclusion(site) !== undefined) continue;
    if (routes.length === SKYRIVER_TRANSIT_MAX_ROUTES) break;
    const dx = site.endpoints[1].x - site.endpoints[0].x;
    const dz = site.endpoints[1].z - site.endpoints[0].z;
    const length = Math.sqrt(dx * dx + dz * dz);
    const carCount = site.lengthM < 72 ? 2 : 3;
    const carLengthM = 9.2, carGapM = 0.65;
    const totalLengthM = carCount * carLengthM + (carCount - 1) * carGapM;
    const travelHalfM = (site.lengthM - totalLengthM) * 0.5 - 3;
    const travelSeconds = Math.max(8, travelHalfM * 2 * 1.875 / 18);
    const dwellSeconds = 4;
    const periodSeconds = 2 * (travelSeconds + dwellSeconds);
    const along: TransitPoint = Object.freeze([dx / length, 0, dz / length]);
    const cross: TransitPoint = Object.freeze([along[2], 0, -along[0]]);
    routes.push(Object.freeze({siteId: site.id, hostId: site.hostId, slot: routes.length,
      centre: Object.freeze([site.floor.x, site.floorY, site.floor.z] as const), along, cross,
      carCount, carLengthM, carGapM, widthM: 2.5, heightM: 4.2, totalLengthM,
      travelHalfM, travelSeconds, dwellSeconds, periodSeconds,
      phaseSeconds: (site.seedValue % 4096) / 4096 * periodSeconds}));
  }
  return Object.freeze(routes);
}

/** Source time gives the same pose after a seek or a backward step. */
export function sampleTransitPose(route: TransitRoute, timeS: number, out: TransitPose): TransitPose {
  const time = ((timeS + route.phaseSeconds) % route.periodSeconds + route.periodSeconds) % route.periodSeconds;
  const halfPeriod = route.travelSeconds + route.dwellSeconds;
  const direction = time < halfPeriod ? 1 : -1;
  const tripTime = time < halfPeriod ? time : time - halfPeriod;
  out.direction = direction;
  if (tripTime < route.dwellSeconds) {
    out.distanceM = -direction * route.travelHalfM;
    out.speedMps = 0;
    out.dwell = 1;
    return out;
  }
  const u = (tripTime - route.dwellSeconds) / route.travelSeconds;
  const u2 = u * u, u3 = u2 * u;
  const progress = u3 * (10 + u * (-15 + 6 * u));
  out.distanceM = direction * route.travelHalfM * (2 * progress - 1);
  out.speedMps = direction * 2 * route.travelHalfM / route.travelSeconds * 30 * u2 * (1 - u) * (1 - u);
  out.dwell = 0;
  return out;
}
