import {
  createDeterministicVehicleState3D,
  meters,
  newtons,
  newtonsPerMeter,
  newtonSecondsPerMeter,
  stepDeterministicVehicleState3D,
  turns,
  vec3,
  type DeterministicVehicleState3D,
  type DeterministicVehicleWheelDefinition3D,
  type PhysicsBodyMotion3D,
} from '@series-inc/rundot-syncplay/physics/3d';
import type { BuggyWheelState } from './state';
import { type YardInput } from './input';
import { physicsBodyHandle, type OpenYardPhysicsWorld } from './physics';
import { clamp } from './math';
import { BUGGY_WHEEL_LAYOUT, GRAVITY } from './constants';
import { CAGE_CATEGORY, WORLD_CATEGORY } from './cage';

/** Tuned at chassis mass 3.614: stiffness 220, damping 24. */
const SUSPENSION_STIFFNESS_PER_MASS = 220 / 3.614;
const SUSPENSION_DAMPING_PER_MASS = 24 / 3.614;
const STEERING = {
  maximumAngleTurns: 0.12,
  lowSpeedGrip: 2.4,
  highSpeedGrip: 1.4,
  lowSpeed: 5,
  highSpeed: 9,
  /**
   * Most lateral acceleration (m/s^2) that the steering asks for. The wheel
   * angle falls with speed so that the bicycle-model turn v^2 tan(angle) / L
   * stays inside the tire grip: the buggy turns on the radius its wheels show.
   */
  lateralLimit: 12,
  /** Grip of the rear (driven) tires. */
  rearGrip: 1.4,
} as const;
/** Drive and brake, per unit of chassis mass (m/s^2). */
const HANDLING = {
  drivePerMass: 13.5,
  brakePerMass: 20,
  /** Speed (m/s) at which the drive fades to zero. Rolling resistance holds the buggy a little below it. */
  topSpeed: 12,
  /** The same for reverse: a slow reverse keeps the trailing front wheels from plowing. */
  reverseTopSpeed: 5,
  /** Most front wheel angle (turns) while the buggy rolls backward. */
  reverseSteerTurns: 0.05,
  /** Share of the top speed below which the drive is full. */
  fullDriveShare: 0.75,
  /** Brake input (0 to 10) when a driver holds no throttle at speed: a light roll-off, not a stop. */
  coastBrake: 1,
  /** Brake input (0 to 10) with no driver, or once nearly stopped: the buggy holds still and parks. */
  parkBrake: 7,
  /** Speed (m/s) above which a stick against the motion brakes instead of driving. */
  brakeAboveSpeed: 0.5,
  /**
   * Below this speed (m/s), with the steering near center, all four wheels drive, for traction off
   * a barrel or up a ramp. Otherwise only the rear wheels drive: drive force first uses the
   * friction of a driven tire, so driven front wheels kept no grip to steer with.
   */
  allWheelDriveBelow: 3,
  /** Most steering input (of 10) at which the front wheels still drive. */
  allWheelDriveSteer: 2,
  /**
   * Traction control: full steering at low speed takes this share of the drive away, so the
   * driven rear tires keep sideways grip and the buggy turns instead of spinning out.
   */
  steerDriveCut: 0.3,

  /** Downforce at top speed, as a share of the chassis weight, while three wheels touch the ground. */
  downforceAtTopSpeed: 0.5,
} as const;

const WHEEL_X = BUGGY_WHEEL_LAYOUT.x;
const WHEEL_Z = BUGGY_WHEEL_LAYOUT.z;
/** Front to rear axle (m). */
export const BUGGY_WHEELBASE = WHEEL_Z[1] - WHEEL_Z[0];

/** Left to right wheel centers (m). */
const BUGGY_TRACK = WHEEL_X[1] - WHEEL_X[0];

export const BUGGY_WHEELS: readonly DeterministicVehicleWheelDefinition3D[] = WHEEL_X.flatMap((x) =>
  WHEEL_Z.map((z) => ({
    id: `wheel ${x} ${z}`,
    localAnchor: { x: meters(x), y: meters(BUGGY_WHEEL_LAYOUT.anchorY), z: meters(z) },
    suspensionDirection: { x: 0, y: -1, z: 0 },
    suspensionRestLength: meters(BUGGY_WHEEL_LAYOUT.restLength),
    suspensionMaximumTravel: meters(BUGGY_WHEEL_LAYOUT.maxTravel),
    radius: meters(BUGGY_WHEEL_LAYOUT.radius),
    // Per unit of chassis mass; stepBuggy scales them, so ride height and
    // damping do not change when the chassis design changes its mass.
    stiffness: newtonsPerMeter(SUSPENSION_STIFFNESS_PER_MASS),
    damping: newtonSecondsPerMeter(SUSPENSION_DAMPING_PER_MASS),
    grip: STEERING.highSpeedGrip,
    maximumSteerAngleTurns: turns(STEERING.maximumAngleTurns),
    steered: z < 0,
    // stepBuggy drives the front wheels only at low speed (HANDLING.allWheelDriveBelow).
    driven: z > 0,
  })),
);

export interface BuggyStep {
  readonly vehicle: DeterministicVehicleState3D;
  readonly wheels: readonly BuggyWheelState[];
}

/** Front wheel angle limit (turns) at `speed`: full lock when slow, less as the speed rises. */
export function buggySteerLimitTurns(speed: number): number {
  if (speed <= 0) return STEERING.maximumAngleTurns;
  const angle = Math.atan(BUGGY_WHEELBASE * STEERING.lateralLimit / (speed * speed));
  return Math.min(STEERING.maximumAngleTurns, angle / (2 * Math.PI));
}

/** Which side of the chassis is inside a turn for a positive SDK steer input. */
const INSIDE_X_FOR_POSITIVE_STEER = -1;

/**
 * Ackermann steering: in a turn, the inside front wheel turns more than the outside one, so both
 * roll around the same point on the rear axle line. With one angle on both wheels, the two tires
 * of this short, wide buggy fight each other in a tight turn and scrub it to a stop.
 * Returns each front wheel's angle limit (turns) for the turn that `centerTurns` (the bicycle-model
 * angle) asks for, at full steering input.
 */
export function ackermannLimitTurns(centerTurns: number, wheelX: number, steer: number): number {
  if (steer === 0 || centerTurns <= 0) return centerTurns;
  const radius = BUGGY_WHEELBASE / Math.tan(centerTurns * 2 * Math.PI);
  const insideSign = Math.sign(steer) * INSIDE_X_FOR_POSITIVE_STEER;
  const fromCenter = radius - Math.sign(wheelX) * insideSign * BUGGY_TRACK / 2;
  // The SDK allows at most a quarter turn.
  return Math.min(0.25, Math.atan2(BUGGY_WHEELBASE, fromCenter) / (2 * Math.PI));
}

/** Velocity along the chassis nose (local -z, where the steered wheels are). */
function noseSpeed(body: PhysicsBodyMotion3D): number {
  const { x, y, z, w } = body.orientation;
  // Local -z in world space: the third column of the rotation matrix, negated.
  const nose = [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))] as const;
  return body.linearVelocity.x * nose[0] + body.linearVelocity.y * nose[1] + body.linearVelocity.z * nose[2];
}

/**
 * Steps the buggy with Syncplay's revision 2 vehicle (6.0.0-rc.20). Its tire
 * solve includes the body under each wheel, so a light prop there is not
 * flung, and an idle buggy parks (sleeps) until input or its support changes.
 * Tire forces apply only at ground contacts; airborne momentum stays intact.
 */
export function stepBuggy(physics: OpenYardPhysicsWorld, input?: YardInput, previous?: DeterministicVehicleState3D): BuggyStep | undefined {
  const chassisId = physics.bodyIds.get('vehicle-chassis');
  if (chassisId === undefined) return undefined;
  const handle = physicsBodyHandle(physics, 'vehicle-chassis');
  // Motion has mass and kind; a full read would decode the voxel shape every tick.
  const body = physics.world.readMotion(handle);
  if (body.kind !== 'dynamic') return undefined;
  const steer = vehicleAxis(input?.moveX ?? 0);
  const speed = Math.hypot(body.linearVelocity.x, body.linearVelocity.z);
  const yawFade = clamp(1 - Math.abs(body.angularVelocity.y) / 1.5, 0, 1);
  const gripBlend = steer === 0 ? 0 : clamp((STEERING.highSpeed - speed) / (STEERING.highSpeed - STEERING.lowSpeed), 0, 1) * yawFade;
  // Add front grip while initiating a turn. Reduce the aid at high speed or once turning fast to keep sharp turns stable.
  const frontGrip = STEERING.highSpeedGrip + (STEERING.lowSpeedGrip - STEERING.highSpeedGrip) * gripBlend;

  // Forward stick is moveZ > 0, which drives the nose forward. A stick against the motion brakes.
  const moveZ = input?.moveZ ?? 0;
  const along = noseSpeed(body);
  const opposing = moveZ !== 0 && Math.abs(along) > HANDLING.brakeAboveSpeed && Math.sign(moveZ) !== Math.sign(along);
  const reversing = along < -HANDLING.brakeAboveSpeed || (moveZ < 0 && !opposing);
  const topSpeed = reversing ? HANDLING.reverseTopSpeed : HANDLING.topSpeed;
  const driveFade = clamp((topSpeed - speed) / (topSpeed * (1 - HANDLING.fullDriveShare)), 0, 1);
  const steerLimit = reversing ? Math.min(HANDLING.reverseSteerTurns, buggySteerLimitTurns(speed)) : buggySteerLimitTurns(speed);
  const definition = {
    wheels: BUGGY_WHEELS.map((wheel) => ({
      ...wheel,
      grip: wheel.steered ? frontGrip : STEERING.rearGrip,
      driven: wheel.driven || (speed < HANDLING.allWheelDriveBelow && Math.abs(steer) <= HANDLING.allWheelDriveSteer),
      maximumSteerAngleTurns: wheel.steered ? turns(ackermannLimitTurns(steerLimit, wheel.localAnchor.x, steer)) : wheel.maximumSteerAngleTurns,
      stiffness: newtonsPerMeter(wheel.stiffness * body.mass),
      damping: newtonSecondsPerMeter(wheel.damping * body.mass),
    })),
    driveForce: newtons(body.mass * HANDLING.drivePerMass * driveFade * (1 - HANDLING.steerDriveCut * Math.abs(steer) / 10)),
    brakeForce: newtons(body.mass * HANDLING.brakePerMass),
    // Wheel rays see real world bodies and the cage, but ignore the chassis's own wheel guard cylinders.
    wheelCastFilter: { maskBits: WORLD_CATEGORY | CAGE_CATEGORY },
  };
  // A replaced chassis has a new id: its vehicle starts fresh.
  const state = previous?.chassisId === chassisId ? previous : createDeterministicVehicleState3D(definition, chassisId);
  const result = stepDeterministicVehicleState3D(definition, state, {
    throttle: opposing ? 0 : vehicleAxis(moveZ),
    steer,
    brake: opposing ? 10 : moveZ ? 0 : input === undefined || speed < HANDLING.brakeAboveSpeed ? HANDLING.parkBrake : HANDLING.coastBrake,
  }, physics.world, { checksumMode: 'disabled', apply: true });
  // Downforce keeps a fast buggy planted. It needs ground under three wheels, so a jump is unchanged.
  // A force wakes the body, so a parked buggy gets none and can sleep.
  if (speed > HANDLING.brakeAboveSpeed && result.wheels.filter((wheel) => wheel.grounded).length >= 3) {
    const share = HANDLING.downforceAtTopSpeed * Math.min(1, speed / HANDLING.topSpeed);
    if (share > 0) physics.world.applyForce(handle, vec3(newtons, 0, -body.mass * GRAVITY * share, 0));
  }
  return {
    vehicle: result.state,
    wheels: result.wheels.map((wheel) => ({
      compression: wheel.compression, steerAngleTurns: wheel.steerAngleTurns,
      grounded: wheel.grounded, spinTurns: wheel.accumulatedTurns,
    })),
  };
}

/** A stick axis as Syncplay's integer vehicle input in [-10, 10]. Never -0, which canonical JSON must tag. */
function vehicleAxis(value: number): number {
  const axis = -Math.sign(value) * Math.round(Math.abs(value) * 10);
  return axis === 0 ? 0 : axis;
}
