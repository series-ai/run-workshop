/** Pure frame projection and interpolation. */
import { SKYRIVER_EVENT_SHIELD_PULSE, type SkyriverState, type SkyriverFlight, type SkyriverCamera } from './systemsCore';
import type { SkyriverProjection } from './runtime';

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

/**
 * Interpolates two projections. Pure: no persistent smoothing state, so a restore or a replay cannot
 * carry a stale value across the seam (plan P2-13, R5).
 *
 * Only consecutive ticks interpolate. A gap — a rollback, a hydration, a bounded-step catch-up that
 * dropped a frame — snaps to the current projection instead of sweeping across a discontinuity.
 */
export function interpolateSkyriverFlight(
  previous: SkyriverProjection,
  current: SkyriverProjection,
  alpha: number,
): { readonly flight: SkyriverFlight; readonly camera: SkyriverCamera; readonly alpha: number } {
  const clampedAlpha = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
  if (current.tick - previous.tick !== 1 || clampedAlpha === 0) {
    return { flight: current.flight, camera: current.camera, alpha: 0 };
  }

  const from = previous.flight;
  const to = current.flight;
  return {
    alpha: clampedAlpha,
    flight: {
      x: lerp(from.x, to.x, clampedAlpha),
      y: lerp(from.y, to.y, clampedAlpha),
      z: lerp(from.z, to.z, clampedAlpha),
      yaw: lerpTurns(from.yaw, to.yaw, clampedAlpha),
      pitch: lerp(from.pitch, to.pitch, clampedAlpha),
      speed: lerp(from.speed, to.speed, clampedAlpha),
      // Discrete fields take the current tick's value: half a mode is not a state.
      mode: to.mode,
      autopilotT: to.autopilotT,
      boostT: lerp(from.boostT, to.boostT, clampedAlpha),
    },
    camera: {
      orbitYaw: lerpTurns(previous.camera.orbitYaw, current.camera.orbitYaw, clampedAlpha),
      orbitPitch: lerp(previous.camera.orbitPitch, current.camera.orbitPitch, clampedAlpha),
    },
  };
}
