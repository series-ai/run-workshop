/**
 * @file presentation.ts — pure frame projection and interpolation.
 *
 * Plan anchors (.plans/open-city.html): D3 "tick interpolation around a deflected corner must not cut
 * through geometry — return or store a bounded contact motion path in canonical state and evaluate it
 * when rendering".
 */
import {
  interpolatePeriodicRenderNumber,
  nearestPeriodicRenderImage,
  unwrapPeriodicRenderPolyline,
  wrapPeriodicRenderNumber,
  type PeriodicDomainXZ,
} from '@series-inc/rundot-syncplay';
import { CANYON_LOOP_LENGTH_M } from '../render/canyonWarp';
import { SKYRIVER_PERIODIC_DOMAIN, SKYRIVER_PERIODIC_SPANS } from '../world/flightBounds';
import {
  SKYRIVER_EVENT_SHIELD_PULSE,
  type SkyriverCamera,
  type SkyriverContactPoint,
  type SkyriverFlight,
  type SkyriverState,
} from './systemsCore';
import type { SkyriverProjection } from './runtime';
import { interpolatePlayerEvasion, type PlayerEvasionPose } from './playerEvasion';

export {
  interpolatePeriodicRenderNumber,
  nearestPeriodicRenderImage,
  unwrapPeriodicRenderPolyline,
  wrapPeriodicRenderNumber,
};

/**
 * Selects the periodic image of `value` nearest to `reference` across `period`.
 * Keeps `value` exact when already in the fundamental half-period window around `reference`.
 */
export function nearestSkyriverPeriodicImage(reference: number, value: number, period: number): number {
  if (Math.abs(value - reference) < period * 0.5) return value;
  return nearestPeriodicRenderImage(reference, value, period);
}

/**
 * Unwraps a sequence of XZ points across the Skyriver periodic domain using syncplay's polyline helper.
 */
export function unwrapSkyriverPolylineXZ(
  points: ReadonlyArray<Readonly<{ x: number; z: number }>>,
  domain: PeriodicDomainXZ = SKYRIVER_PERIODIC_DOMAIN,
  imageOffsets?: ReadonlyArray<Readonly<{ x: number; z: number }>>,
): ReadonlyArray<Readonly<{ x: number; z: number }>> {
  return unwrapPeriodicRenderPolyline(points, domain, imageOffsets);
}

/**
 * The presentation projection. Pure, and it never mutates either argument: the renderer reads this,
 * and the adapter's project() hook may hand it internal roots that must stay frozen.
 */
export function projectSkyriverState(state: SkyriverState, previous: SkyriverState | null): SkyriverProjection {
  const modeChanged = previous !== null && previous.flight.mode !== state.flight.mode;
  const boostEdge = boostEdgeOf(state, previous);
  const shieldPulse = state.eventSeq.recent.some(
    (e) => e.tick === state.tick && e.kind === SKYRIVER_EVENT_SHIELD_PULSE,
  );

  return Object.freeze({
    tick: state.tick,
    // Shared by reference: both branches are frozen, so the renderer cannot disturb the simulation.
    flight: state.flight,
    camera: state.camera,
    evasion: state.evasion,
    // The corners this tick's motion actually turned at. Shared by reference; already frozen.
    contactPath: state.contactPath,
    // Canonical: a tick with no safe swept polyline is drawn at its own pose.
    contactSnap: state.contactSnap,
    ...(modeChanged ? { modeChanged: true as const } : {}),
    ...(boostEdge !== null ? { boostEdge } : {}),
    ...(shieldPulse ? { shieldPulse: true as const } : {}),
  });
}

function boostEdgeOf(state: SkyriverState, previous: SkyriverState | null): 'start' | 'end' | null {
  if (previous === null) return null;
  if (previous.flight.boostT === 0 && state.flight.boostT > 0) return 'start';
  if (previous.flight.boostT > 0 && state.flight.boostT === 0) return 'end';
  return null;
}

/** Shortest-arc interpolation for an angle in turns, wrapped to [-0.5, 0.5). */
function lerpTurns(from: number, to: number, alpha: number): number {
  let delta = to - from;
  // One wrap is enough: both inputs are already wrapped into a single turn by the sim.
  if (delta > 0.5) delta -= 1;
  else if (delta < -0.5) delta += 1;
  const value = from + delta * alpha;
  if (value >= 0.5) return value - 1;
  if (value < -0.5) return value + 1;
  return value;
}

function lerp(from: number, to: number, alpha: number): number {
  return from + (to - from) * alpha;
}

/** Route arc length is a closed loop, so it interpolates on the short arc like an angle. */
function lerpRouteU(from: number, to: number, alpha: number, period: number): number {
  let delta = to - from;
  const half = period / 2;
  if (delta > half) delta -= period;
  else if (delta < -half) delta += period;
  const value = from + delta * alpha;
  const wrapped = value % period;
  return wrapped < 0 ? wrapped + period : wrapped;
}

/** Use the same route period as the simulation. */
const ROUTE_PERIOD_M = CANYON_LOOP_LENGTH_M;

/**
 * Position at `alpha` through the tick, following the deflected polyline rather than the chord.
 *
 * Without this, a tick that deflected off a corner would be drawn as a straight line from where the
 * craft was to where it ended up — a line that passes through the component it bounced off. The
 * path is bounded (MAX_CONTACT_PATH corners), so this is a short, fixed walk.
 */
function contactPathPoint(
  from: SkyriverFlight,
  to: SkyriverFlight,
  path: readonly SkyriverContactPoint[],
  alpha: number,
  out: { x: number; y: number; z: number },
): void {
  const { spanX, spanZ } = SKYRIVER_PERIODIC_SPANS;
  let prevX = from.x;
  let prevY = from.y;
  let prevZ = from.z;
  let prevT = 0;
  for (let index = 0; index < path.length; index += 1) {
    const corner = path[index]!;
    const targetX = nearestSkyriverPeriodicImage(prevX, corner.x, spanX);
    const targetZ = nearestSkyriverPeriodicImage(prevZ, corner.z, spanZ);
    if (alpha <= corner.t) {
      const span = corner.t - prevT;
      const local = span > 0 ? (alpha - prevT) / span : 1;
      out.x = lerp(prevX, targetX, local);
      out.y = lerp(prevY, corner.y, local);
      out.z = lerp(prevZ, targetZ, local);
      return;
    }
    prevX = targetX;
    prevY = corner.y;
    prevZ = targetZ;
    prevT = corner.t;
  }
  const targetX = nearestSkyriverPeriodicImage(prevX, to.x, spanX);
  const targetZ = nearestSkyriverPeriodicImage(prevZ, to.z, spanZ);
  const span = 1 - prevT;
  const local = span > 0 ? (alpha - prevT) / span : 1;
  out.x = lerp(prevX, targetX, local);
  out.y = lerp(prevY, to.y, local);
  out.z = lerp(prevZ, targetZ, local);
}

const pathScratch = { x: 0, y: 0, z: 0 };

/**
 * Interpolates two projections. Pure: no persistent smoothing state, so a restore or a replay cannot
 * carry a stale value across the seam (plan P2-13, R5).
 *
 * Only consecutive ticks interpolate. A gap — a rollback, a hydration, a bounded-step catch-up that
 * dropped a frame — snaps to the current projection instead of sweeping across a discontinuity. A
 * tick that declared contactSnap snaps for the same reason: it has no checked path to walk.
 */
export function interpolateSkyriverFlight(
  previous: SkyriverProjection,
  current: SkyriverProjection,
  alpha: number,
): { readonly flight: SkyriverFlight; readonly camera: SkyriverCamera; readonly evasion: PlayerEvasionPose; readonly alpha: number } {
  const clampedAlpha = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
  // A snapped tick has no checked polyline and no checked chord, so it is drawn at its own pose.
  if (current.tick - previous.tick !== 1 || clampedAlpha === 0 || current.contactSnap) {
    return { flight: current.flight, camera: current.camera, evasion: current.evasion, alpha: 0 };
  }

  const from = previous.flight;
  const to = current.flight;
  const path = current.contactPath;
  const { spanX, spanZ } = SKYRIVER_PERIODIC_SPANS;
  if (path.length === 0) {
    const targetX = nearestSkyriverPeriodicImage(from.x, to.x, spanX);
    const targetZ = nearestSkyriverPeriodicImage(from.z, to.z, spanZ);
    pathScratch.x = lerp(from.x, targetX, clampedAlpha);
    pathScratch.y = lerp(from.y, to.y, clampedAlpha);
    pathScratch.z = lerp(from.z, targetZ, clampedAlpha);
  } else {
    contactPathPoint(from, to, path, clampedAlpha, pathScratch);
  }

  return {
    alpha: clampedAlpha,
    evasion: interpolatePlayerEvasion(previous.evasion, current.evasion, clampedAlpha),
    flight: {
      x: pathScratch.x,
      y: pathScratch.y,
      z: pathScratch.z,
      yaw: lerpTurns(from.yaw, to.yaw, clampedAlpha),
      pitch: lerp(from.pitch, to.pitch, clampedAlpha),
      speed: lerp(from.speed, to.speed, clampedAlpha),
      // Discrete fields take the current tick's value: half a mode is not a state.
      mode: to.mode,
      routeU: lerpRouteU(from.routeU, to.routeU, clampedAlpha, ROUTE_PERIOD_M),
      boostT: lerp(from.boostT, to.boostT, clampedAlpha),
      freeWeight: lerp(from.freeWeight, to.freeWeight, clampedAlpha),
    },
    camera: {
      orbitYaw: lerpTurns(previous.camera.orbitYaw, current.camera.orbitYaw, clampedAlpha),
      orbitPitch: lerp(previous.camera.orbitPitch, current.camera.orbitPitch, clampedAlpha),
    },
  };
}
