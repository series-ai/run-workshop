import { describe, expect, it, onTestFinished } from 'vitest';
import { meters, vec3, type DeterministicVehicleState3D, type PhysicsBodyMotion3D } from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, type YardInput } from './input';
import { addPhysicsBodies, makePhysicsBody, makeWorld, physicsBodyHandle, type OpenYardPhysicsWorld } from './physics';
import { buggySpawn } from './presets';
import { BUGGY_WHEELS, stepBuggy, type BuggyStep } from './vehicle';

/** The real buggy, settled on a large flat floor of the given surface material. */
function flatFloorBuggy(material: 'concrete' | 'steel' | 'wood' = 'concrete') {
  const world = makeWorld();
  onTestFinished(() => world.dispose());
  const physics: OpenYardPhysicsWorld = { world, bodyIds: new Map() };
  const car = buggySpawn();
  addPhysicsBodies(physics, [
    { id: 'floor', body: { kind: 'static', material, position: vec3(meters, 0, FLOOR_Y - 0.25, 0),
      shape: { type: 'box', halfX: meters(400), halfY: meters(0.25), halfZ: meters(400) } } },
    makePhysicsBody(car.body, { position: [0, FLOOR_Y + 1.45, 0], rotation: [0, 1, 0, 0], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] }),
  ]);
  const handle = physicsBodyHandle(physics, car.body.id);
  let vehicle: DeterministicVehicleState3D | undefined;
  const step = (input: YardInput = NEUTRAL_INPUT): BuggyStep => {
    const result = stepBuggy(physics, input, vehicle)!;
    vehicle = result.vehicle;
    world.step();
    return result;
  };
  for (let tick = 0; tick < 60; tick++) step();
  return { step, read: () => world.readMotion(handle) };
}

/** World direction of a chassis-local axis. */
function axis(body: PhysicsBodyMotion3D, [x, y, z]: readonly [number, number, number]): [number, number, number] {
  const { x: qx, y: qy, z: qz, w: qw } = body.orientation;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}
/** Nose angle in degrees. The steered wheels are at local -z. */
const pitchDegrees = (body: PhysicsBodyMotion3D) => Math.asin(axis(body, [0, 0, -1])[1]) * 180 / Math.PI;
const groundSpeed = (body: PhysicsBodyMotion3D) => Math.hypot(body.linearVelocity.x, body.linearVelocity.z);
const isRear = (index: number) => !BUGGY_WHEELS[index]!.steered;
const FULL_THROTTLE = { ...NEUTRAL_INPUT, moveZ: 1 };
const WHEELBASE = BUGGY_WHEELS.reduce((most, wheel) => Math.max(most, wheel.localAnchor.z), -Infinity)
  - BUGGY_WHEELS.reduce((least, wheel) => Math.min(least, wheel.localAnchor.z), Infinity);

describe('buggy handling', () => {
  it('reaches a top speed of 9.5 to 11.5 m/s, and 90% of it within 1.6 s, without a wheelie', () => {
    const car = flatFloorBuggy();
    const speeds: number[] = [];
    let highestNose = 0;
    for (let tick = 0; tick < 4 * TICK_RATE; tick++) {
      car.step(FULL_THROTTLE);
      speeds.push(groundSpeed(car.read()));
      highestNose = Math.max(highestNose, pitchDegrees(car.read()));
    }
    const top = Math.max(...speeds);
    expect(top).toBeGreaterThan(9.5);
    expect(top).toBeLessThan(11.5);
    expect(speeds.findIndex((speed) => speed >= 0.9 * top) / TICK_RATE).toBeLessThan(1.6);
    expect(highestNose).toBeLessThan(6);
  });

  it.each([
    ['releasing the throttle', NEUTRAL_INPUT],
    ['pulling back', { ...NEUTRAL_INPUT, moveZ: -1 }],
  ] as const)('keeps the rear wheels down when %s at top speed', (_name, stop) => {
    const car = flatFloorBuggy();
    for (let tick = 0; tick < 4 * TICK_RATE; tick++) car.step(FULL_THROTTLE);
    let rearAirborneTicks = 0;
    let lowestNose = 0;
    let stoppedTick = -1;
    for (let tick = 0; tick < 3 * TICK_RATE; tick++) {
      const result = car.step(stop);
      if (result.wheels.every((wheel, index) => !isRear(index) || !wheel.grounded)) rearAirborneTicks += 1;
      lowestNose = Math.min(lowestNose, pitchDegrees(car.read()));
      if (stoppedTick < 0 && groundSpeed(car.read()) < 0.5) stoppedTick = tick;
    }
    expect(rearAirborneTicks).toBe(0);
    expect(lowestNose).toBeGreaterThan(-6);
    if (stop.moveZ !== 0) expect(stoppedTick).toBeGreaterThan(0);
  });

  it.each([0.5, 1])('turns at speed with throttle %s on the radius that its front wheel angle gives', (throttle) => {
    const car = flatFloorBuggy();
    for (let tick = 0; tick < 3 * TICK_RATE; tick++) car.step({ ...NEUTRAL_INPUT, moveZ: throttle });
    let yaw = 0, speed = 0, angle = 0, samples = 0;
    for (let tick = 0; tick < 3 * TICK_RATE; tick++) {
      const result = car.step({ ...NEUTRAL_INPUT, moveZ: throttle, moveX: 1 });
      if (tick < TICK_RATE) continue;
      const body = car.read();
      const front = result.wheels.filter((_, index) => !isRear(index));
      yaw += Math.abs(body.angularVelocity.y);
      speed += groundSpeed(body);
      angle += front.reduce((sum, wheel) => sum + Math.abs(wheel.steerAngleTurns), 0) / front.length * 2 * Math.PI;
      samples += 1;
    }
    const actualRadius = (speed / samples) / (yaw / samples);
    const wheelRadius = WHEELBASE / Math.sin(angle / samples);
    expect(speed / samples).toBeGreaterThan(4);
    expect(actualRadius / wheelRadius).toBeGreaterThan(0.8);
    expect(actualRadius / wheelRadius).toBeLessThan(1.2);
  });

  it('steers while reversing, and reverses slower than it drives forward', () => {
    const car = flatFloorBuggy();
    let yaw = 0, samples = 0, fastest = 0;
    for (let tick = 0; tick < 3 * TICK_RATE; tick++) {
      car.step({ ...NEUTRAL_INPUT, moveZ: -1, moveX: 1 });
      const body = car.read();
      fastest = Math.max(fastest, groundSpeed(body));
      if (tick >= TICK_RATE) { yaw += Math.abs(body.angularVelocity.y) * 180 / Math.PI; samples += 1; }
    }
    expect(yaw / samples).toBeGreaterThan(30);
    expect(fastest).toBeLessThan(5.5);
  });

  it('turns at full lock and full throttle from rest without stalling or spinning out', () => {
    const car = flatFloorBuggy();
    let ratio = 0, samples = 0, slowest = Infinity;
    for (let tick = 0; tick < 4 * TICK_RATE; tick++) {
      const result = car.step({ ...NEUTRAL_INPUT, moveZ: 1, moveX: 1 });
      if (tick < TICK_RATE) continue;
      const body = car.read();
      const speed = groundSpeed(body);
      slowest = Math.min(slowest, speed);
      const front = result.wheels.filter((_, index) => !isRear(index));
      const angle = front.reduce((sum, wheel) => sum + Math.abs(wheel.steerAngleTurns), 0) / front.length * 2 * Math.PI;
      ratio += Math.abs(body.angularVelocity.y) / (speed * Math.tan(angle) / WHEELBASE);
      samples += 1;
    }
    expect(slowest).toBeGreaterThan(2.5);
    expect(ratio / samples).toBeGreaterThan(0.7);
    expect(ratio / samples).toBeLessThan(1.3);
  });

  it.each(['concrete', 'wood', 'steel'] as const)(
    'holds its rear end without spinning out during a full-throttle turn on %s',
    (material) => {
      const car = flatFloorBuggy(material);
      for (let tick = 0; tick < 25; tick++) car.step(FULL_THROTTLE);
      const rearZ = BUGGY_WHEELS.reduce((most, wheel) => Math.max(most, wheel.localAnchor.z), -Infinity);
      let maxRearSlipDeg = 0;
      let minForwardSpeed = Infinity;
      for (let tick = 0; tick < 45; tick++) {
        car.step({ ...NEUTRAL_INPUT, moveZ: 1, moveX: 1 });
        const body = car.read();
        const nose = axis(body, [0, 0, -1]);
        const right = axis(body, [1, 0, 0]);
        const vFwd = body.linearVelocity.x * nose[0] + body.linearVelocity.z * nose[2];
        const vLat = body.linearVelocity.x * right[0] + body.linearVelocity.z * right[2];
        const vLatRear = vLat + body.angularVelocity.y * (rearZ - body.centerOfMass.z);
        minForwardSpeed = Math.min(minForwardSpeed, vFwd);
        maxRearSlipDeg = Math.max(maxRearSlipDeg, Math.abs(Math.atan2(vLatRear, Math.max(0.1, vFwd)) * 180 / Math.PI));
      }
      expect(minForwardSpeed).toBeGreaterThan(4);
      expect(maxRearSlipDeg).toBeLessThan(12);
    },
  );

  it('straightens cleanly without fishtailing and turns the chassis body into the corner on turn-in', () => {
    const car = flatFloorBuggy();
    for (let tick = 0; tick < 35; tick++) car.step(FULL_THROTTLE);
    const beforeTurn = car.read();
    car.step({ ...NEUTRAL_INPUT, moveZ: 1, moveX: 1 });
    const afterFirstTurnTick = car.read();
    // Facing +Z, turning right moves toward world -X: the visual chassis origin must move into the turn, not lurch outward.
    expect(afterFirstTurnTick.position.x - beforeTurn.position.x).toBeLessThan(0);

    for (let tick = 1; tick < 15; tick++) car.step({ ...NEUTRAL_INPUT, moveZ: 1, moveX: 1 });
    let yawAfterTenTicks = 0;
    for (let tick = 0; tick < 10; tick++) {
      car.step(FULL_THROTTLE);
      yawAfterTenTicks = Math.abs(car.read().angularVelocity.y) * 180 / Math.PI;
    }
    expect(yawAfterTenTicks).toBeLessThan(5);
  });
});
