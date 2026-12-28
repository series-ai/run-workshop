import { DT, GRAB_MAX_ACCEL, GRAB_SERVO_TIME, GRAB_SPIN_KEEP, GRAB_TARGET_ACCEL, GRAB_TARGET_MAX_SPEED, GRAVITY } from './constants';
import { add, clamp, length, rotate, rotateInverse, scale, sub, type Quat, type Vec3 } from './math';
import {
  createGrabServoState3D,
  meters,
  metersPerSecond,
  metersPerSecondSquared,
  newtonMeters,
  newtons,
  newtonsPerMeter,
  newtonSecondsPerMeter,
  perSecond,
  stepGrabServo3D,
  vec3,
  type PhysicsBodyHandle3D,
  type PhysicsWorld3D,
} from '@series-inc/rundot-syncplay/physics/3d';

const MAX_GRAB_YAW_RATE = 14;
const MAX_GRAB_YAW_ACCEL = 180;

export interface HoldPoint {
  readonly point: Vec3;
  /** Meters per tick. */
  readonly velocity: Vec3;
}

/**
 * Moves the grab hold point toward the aim with bounded speed and acceleration.
 * It slows down on approach, so the spring can stop the body at the aim
 * without overshoot. Pure: the same input gives the same output on every peer.
 */
export function advanceHoldPoint(hold: HoldPoint, aim: Vec3): HoldPoint {
  const toAim = sub(aim, hold.point);
  const distance = length(toAim);
  if (distance < 1e-6) return { point: aim, velocity: [0, 0, 0] };

  const maxSpeedPerTick = GRAB_TARGET_MAX_SPEED * DT;
  const accelPerTick = GRAB_TARGET_ACCEL * DT * DT;
  // Fastest speed that can still brake to a stop at the aim.
  const arriveSpeed = Math.sqrt(2 * accelPerTick * distance);
  const desired = scale(toAim, Math.min(maxSpeedPerTick, arriveSpeed) / distance);
  const change = sub(desired, hold.velocity);
  const changeLength = length(change);
  const velocity = changeLength <= accelPerTick ? desired : add(hold.velocity, scale(change, accelPerTick / changeLength));

  if (length(velocity) >= distance) return { point: aim, velocity: toAim };
  return { point: add(hold.point, velocity), velocity };
}

/**
 * Apply the SDK servo before the physics step. The saved hold point and the
 * restored body supply all state; no servo instance survives a rollback.
 * `localAnchor` is the body point (body coordinates) that the servo moves to the hold point.
 * `yawDelta` (radians turned around world +Y this tick) rotates the held object along with the player.
 */
export function grabServo(
  world: PhysicsWorld3D,
  body: PhysicsBodyHandle3D,
  hold: HoldPoint,
  localAnchor: Vec3 = [0, 0, 0],
  yawDelta = 0,
): boolean {
  const motion = world.readMotion(body);
  const { mass } = motion;
  // Close the gap to the start position, then move with the hold point.
  const holdStart = sub(hold.point, hold.velocity);
  const totalAcceleration = GRAB_MAX_ACCEL + GRAVITY;
  const state = createGrabServoState3D({
    behaviorRevision: 2,
    body,
    targetWorldPosition: vec3(meters, holdStart),
    targetVelocity: vec3(metersPerSecond, hold.velocity, 1 / DT),
    localAnchor: vec3(meters, localAnchor),
    stiffness: newtonsPerMeter(mass / (GRAB_SERVO_TIME * DT)),
    damping: newtonSecondsPerMeter(mass / DT),
    angularDamping: perSecond((1 - GRAB_SPIN_KEEP) / DT),
    gravityCompensation: true,
    maxLinearAcceleration: metersPerSecondSquared(totalAcceleration),
    maxLinearForce: newtons(mass * totalAcceleration),
  });
  if (stepGrabServo3D(world, state).output.kind !== 'applied') return false;

  // Match the player's world-Y turn rate through inertia-scaled torque so held objects
  // turn with the camera in open air while still yielding naturally to wall/floor contacts.
  if (Math.abs(yawDelta) > 1e-6 || Math.abs(motion.angularVelocity.y) > 0.05) {
    const desiredOmegaY = clamp(yawDelta / DT, -MAX_GRAB_YAW_RATE, MAX_GRAB_YAW_RATE);
    const alphaY = clamp((desiredOmegaY - motion.angularVelocity.y * GRAB_SPIN_KEEP) / DT, -MAX_GRAB_YAW_ACCEL, MAX_GRAB_YAW_ACCEL);
    if (Math.abs(alphaY) > 1e-4) {
      const q: Quat = [motion.orientation.x, motion.orientation.y, motion.orientation.z, motion.orientation.w];
      const alphaLocal = rotateInverse([0, alphaY, 0], q);
      const { inertia } = motion;
      const tauLocal: Vec3 = [
        inertia.xx * alphaLocal[0] + (inertia.xy ?? 0) * alphaLocal[1] + (inertia.xz ?? 0) * alphaLocal[2],
        (inertia.xy ?? 0) * alphaLocal[0] + inertia.yy * alphaLocal[1] + (inertia.yz ?? 0) * alphaLocal[2],
        (inertia.xz ?? 0) * alphaLocal[0] + (inertia.yz ?? 0) * alphaLocal[1] + inertia.zz * alphaLocal[2],
      ];
      const tauWorld = rotate(tauLocal, q);
      world.applyForce(body, vec3(newtons, 0, 0, 0), vec3(newtonMeters, tauWorld));
    }
  }
  return true;
}
