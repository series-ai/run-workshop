/**
 * @file mouseFlight.ts — Presentation shaping for free flight and chase camera.
 *
 * This file owns presentation-only flight bank and camera shaping.
 * Left yaw rate lowers the left wing.
 * Camera follows the craft nose without canyon yaw compression.
 * Position and rotation lag smooth the chase view.
 * Free look offsets the camera view on middle-button drag.
 * Speed and turn widen the field of view.
 */

import type { PresentedFlight } from './flightPresentation';
import { CHASE_FLY_YAW_COMPRESSION, CHASE_PITCH_FOLLOW, CHASE_CAMERA_RADIUS_M } from './cameraRig';

const TWO_PI = Math.PI * 2;
const MAX_BANK_TURNS = 0.09;
const BANK_TAU_S = 0.18;
const YAW_TAU_S = 0.12;
const PITCH_TAU_S = 0.14;
const SPEED_TAU_S = 0.25;

export interface MouseFlightPresentationResult extends PresentedFlight {
  readonly cameraOrbitYaw: number;
  readonly cameraOrbitPitch: number;
  readonly cameraFov?: number;
}

export interface MouseFlightPresentation {
  reset(): void;
  update(
    flight: PresentedFlight,
    dtSeconds: number,
    freeLook: { readonly yaw: number; readonly pitch: number },
  ): MouseFlightPresentationResult;
}

/**
 * Make a mouse flight presentation processor.
 * The simulation state does not change.
 */
export function createMouseFlightPresentation(): MouseFlightPresentation {
  let initialized = false;
  let prevYaw = 0;
  let dampedYaw = 0;
  let dampedPitch = 0;
  let currentBank = 0;
  let dampedSpeed = 150;
  let lookYaw = 0;
  let lookPitch = 0;

  function reset(): void {
    initialized = false;
    currentBank = 0;
    lookYaw = 0;
    lookPitch = 0;
  }

  return {
    reset,

    update(
      flight: PresentedFlight,
      dtSeconds: number,
      freeLook: { readonly yaw: number; readonly pitch: number },
    ): MouseFlightPresentationResult {
      const dt = Math.max(0, dtSeconds);

      if (!initialized) {
        initialized = true;
        prevYaw = flight.yaw;
        dampedYaw = flight.yaw;
        dampedPitch = flight.pitch;
        currentBank = flight.mode === 0 ? flight.roll - flight.evasionRoll : 0;
        dampedSpeed = flight.speed;
      }

      // Preserve autopilot presentation unchanged.
      if (flight.mode === 0) {
        prevYaw = flight.yaw;
        dampedYaw = flight.yaw;
        dampedPitch = flight.pitch;
        currentBank = flight.roll - flight.evasionRoll;
        dampedSpeed = flight.speed;
        return {
          ...flight,
          cameraOrbitYaw: 0,
          cameraOrbitPitch: 0,
        };
      }

      // Free flight: calculate auto-bank from actual yaw change.
      let deltaYaw = flight.yaw - prevYaw;
      deltaYaw -= Math.round(deltaYaw);
      prevYaw = flight.yaw;

      let targetBank = 0;
      if (dt > 0.0001) {
        const yawRate = deltaYaw / dt;
        targetBank = -Math.max(-1, Math.min(1, yawRate / 0.12)) * MAX_BANK_TURNS;
      }

      const bankAlpha = dt > 0 ? 1 - Math.exp(-dt / BANK_TAU_S) : 0;
      currentBank += (targetBank - currentBank) * bankAlpha;
      if (Math.abs(currentBank) < 0.0005) currentBank = 0;

      // Rotation damping for camera heading and pitch.
      let yawDiff = flight.yaw - dampedYaw;
      yawDiff -= Math.round(yawDiff);
      const yawAlpha = dt > 0 ? 1 - Math.exp(-dt / YAW_TAU_S) : 1;
      dampedYaw += yawDiff * yawAlpha;
      dampedYaw -= Math.round(dampedYaw);

      const pitchDiff = flight.pitch - dampedPitch;
      const pitchAlpha = dt > 0 ? 1 - Math.exp(-dt / PITCH_TAU_S) : 1;
      dampedPitch += pitchDiff * pitchAlpha;

      // Speed pullback lag.
      const speedAlpha = dt > 0 ? 1 - Math.exp(-dt / SPEED_TAU_S) : 1;
      dampedSpeed += (flight.speed - dampedSpeed) * speedAlpha;

      // Uncompress canyon yaw so camera follows the craft nose.
      const routeHeadingRad = flight.yaw * TWO_PI;
      const freeHeadingRad = Math.atan2(
        Math.sin(routeHeadingRad) * CHASE_FLY_YAW_COMPRESSION,
        Math.cos(routeHeadingRad),
      );

      const lookAlpha = 1 - Math.exp(-dt / 0.08);
      lookYaw += (freeLook.yaw - lookYaw) * lookAlpha;
      lookPitch += (freeLook.pitch - lookPitch) * lookAlpha;
      const freeWeight = Math.max(0, Math.min(1, flight.cameraFreeFlightWeight));
      let compressionDelta = freeHeadingRad - routeHeadingRad;
      compressionDelta -= Math.round(compressionDelta / TWO_PI) * TWO_PI;
      const baseHeadingRad = routeHeadingRad + compressionDelta * freeWeight;
      const desiredBoomYawRad = (dampedYaw + lookYaw) * TWO_PI;
      let orbitYawRad = desiredBoomYawRad - baseHeadingRad;
      orbitYawRad -= Math.round(orbitYawRad / TWO_PI) * TWO_PI;
      const cameraOrbitYaw = orbitYawRad / TWO_PI;

      const cameraOrbitPitch = (dampedPitch - flight.pitch) * CHASE_PITCH_FOLLOW + lookPitch;

      // Field of view expansion from speed and turn rate.
      const speedFraction = Math.max(0, Math.min(1, (flight.speed - 40) / 220));
      const speedFovWiden = speedFraction * 6;
      const turnFraction = Math.min(1, Math.abs(currentBank) / MAX_BANK_TURNS);
      const turnFovWiden = turnFraction * 4;
      const cameraFov = (speedFovWiden + turnFovWiden) * freeWeight;

      return {
        ...flight,
        roll: (flight.roll - flight.evasionRoll) * (1 - freeWeight) + currentBank * freeWeight + flight.evasionRoll,
        cameraSpeedMps: dampedSpeed,
        cameraOrbitYaw,
        cameraOrbitPitch,
        cameraFov,
      };
    },
  };
}

/** Lag the lens only when the full path from the current hull stays clear. */
export function createChasePositionDamping() {
  let previous: { x: number; y: number; z: number } | null = null;
  return {
    reset(): void { previous = null; },
    apply(pose: import('./cameraRig').SkyriverCameraPoseScratch,
      flight: { readonly x: number; readonly y: number; readonly z: number }, dtSeconds: number,
      solids: import('../world/solidQuery').SkyriverSolidQuery): void {
      const target = pose.position;
      if (previous !== null) {
        const alpha = 1 - Math.exp(-Math.max(0, dtSeconds) / 0.07);
        const x = previous.x + (target.x - previous.x) * alpha;
        const y = previous.y + (target.y - previous.y) * alpha;
        const z = previous.z + (target.z - previous.z) * alpha;
        if (solids.sweep(flight.x, flight.y, flight.z, x, y, z, CHASE_CAMERA_RADIUS_M) === null && solids.gap(x, y, z) >= CHASE_CAMERA_RADIUS_M) {
          pose.target.x += x - target.x;
          pose.target.y += y - target.y;
          pose.target.z += z - target.z;
          target.x = x; target.y = y; target.z = z;
        }
      }
      previous = { x: target.x, y: target.y, z: target.z };
    },
  };
}
