import { describe, expect, it, onTestFinished } from 'vitest';
import { meters, vec3, type DeterministicVehicleState3D, type PhysicsBodyMotion3D } from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, type YardInput } from './input';
import { addPhysicsBodies, makePhysicsBody, makeWorld, physicsBodyHandle, WORLD_FILTER, type OpenYardPhysicsWorld } from './physics';
import { buggySpawn, createSpawns } from './presets';
import { BUGGY_WHEELS, stepBuggy } from './vehicle';

const TIRE_HALF_WIDTH = 0.125;
const TIRE_RADIUS = BUGGY_WHEELS[0]!.radius;

function worldPoint(body: PhysicsBodyMotion3D, local: readonly [number, number, number]): [number, number, number] {
  const { x: qx, y: qy, z: qz, w: qw } = body.orientation;
  const [x, y, z] = local;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    body.position.x + x + qw * tx + (qy * tz - qz * ty),
    body.position.y + y + qw * ty + (qz * tx - qx * tz),
    body.position.z + z + qw * tz + (qx * ty - qy * tx),
  ];
}

/** Buggy facing +Z on a flat floor (rotation [0, 1, 0, 0] turns local -Z nose toward +Z). */
function setupTrack(extraBodies: Parameters<typeof addPhysicsBodies>[1]) {
  const world = makeWorld();
  onTestFinished(() => world.dispose());
  const physics: OpenYardPhysicsWorld = { world, bodyIds: new Map() };
  const car = buggySpawn();
  addPhysicsBodies(physics, [
    {
      id: 'floor',
      body: {
        kind: 'static',
        material: 'concrete',
        filter: WORLD_FILTER,
        position: vec3(meters, 0, FLOOR_Y - 0.25, 0),
        shape: { type: 'box', halfX: meters(200), halfY: meters(0.25), halfZ: meters(200) },
      },
    },
    makePhysicsBody(car.body, {
      position: [0, FLOOR_Y + 1.45, 0],
      rotation: [0, 1, 0, 0],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
    }),
    ...extraBodies,
  ]);
  const carHandle = physicsBodyHandle(physics, car.body.id);
  let vehicle: DeterministicVehicleState3D | undefined;
  const step = (input: YardInput = NEUTRAL_INPUT) => {
    const result = stepBuggy(physics, input, vehicle)!;
    vehicle = result.vehicle;
    world.step();
    return result;
  };
  for (let tick = 0; tick < 45; tick++) step();
  return { physics, world, step, readCar: () => world.readMotion(carHandle) };
}

describe('buggy wheel solid collision', () => {
  it('blocks or deflects a wheel instead of clipping sideways through a static post while driving by', () => {
    // Buggy faces +Z, so local x = -0.84 is world x = +0.84; outer tire edge reaches world x = +0.965.
    // Place a tall post spanning x in [0.87, 1.47] so it misses the center ray (x=0.84) and tub (x<=0.64),
    // overlapping the outer ~9.5 cm of the tire as the buggy drives past.
    const postMinX = 0.87;
    const postHalfX = 0.3;
    const postMinZ = 3.5;
    const postMaxZ = 4.5;
    const track = setupTrack([
      {
        id: 'side-post',
        body: {
          kind: 'static',
          material: 'concrete',
          filter: WORLD_FILTER,
          position: vec3(meters, postMinX + postHalfX, FLOOR_Y + 0.6, (postMinZ + postMaxZ) / 2),
          shape: { type: 'box', halfX: meters(postHalfX), halfY: meters(0.6), halfZ: meters((postMaxZ - postMinZ) / 2) },
        },
      },
    ]);

    let maxSidePenetration = 0;
    for (let tick = 0; tick < 2 * TICK_RATE; tick++) {
      const result = track.step({ ...NEUTRAL_INPUT, moveZ: 1 });
      const car = track.readCar();
      for (const [i, spec] of BUGGY_WHEELS.entries()) {
        const comp = result.wheels[i]?.compression ?? 0;
        const hub = worldPoint(car, [spec.localAnchor.x, spec.localAnchor.y - spec.suspensionRestLength + comp, spec.localAnchor.z]);
        // Check lateral overlap once the wheel hub passes into the post's Z span.
        if (hub[2] + TIRE_RADIUS > postMinZ + 0.04 && hub[2] - TIRE_RADIUS < postMaxZ - 0.04 && hub[0] > 0) {
          const outerEdgeX = hub[0] + TIRE_HALF_WIDTH;
          maxSidePenetration = Math.max(maxSidePenetration, outerEdgeX - postMinX);
        }
      }
    }

    // Without solid wheel colliders the outer tire clips ~0.11 m straight through the post.
    expect(maxSidePenetration).toBeLessThan(0.03);
  });

  it('pushes a loose drum aside when a wheel grazes past it instead of passing through untouched', () => {
    const drumSpawn = createSpawns().find((s) => s.body.id === 'hazard-drum-1')!;
    // Drum radius ~0.34 m; place center at x = 1.22 so its inner edge (~0.88) overlaps the outer wheel (0.965)
    // while missing the single wheel ray at x = 0.84 and the chassis tub at x <= 0.64.
    const track = setupTrack([
      makePhysicsBody(drumSpawn.body, {
        position: [1.22, FLOOR_Y + 0.45, 3.8],
        rotation: [0, 0, 0, 1],
        linearVelocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
      }),
    ]);
    const drumHandle = physicsBodyHandle(track.physics, drumSpawn.body.id);
    const before = track.world.readMotion(drumHandle);

    for (let tick = 0; tick < 2 * TICK_RATE; tick++) {
      track.step({ ...NEUTRAL_INPUT, moveZ: 1 });
    }

    const after = track.world.readMotion(drumHandle);
    const displaced = Math.hypot(after.position.x - before.position.x, after.position.z - before.position.z);
    // The grazing wheel must physically collide with and displace the drum.
    expect(displaced).toBeGreaterThan(0.15);
  });

  it('climbs cleanly over a 0.24 m curb/pallet instead of letting the tires sink through it', () => {
    // Full-width 0.24 m tall concrete curb (height of a timber pallet / low crate) across the path.
    const curbHeight = 0.24;
    const curbTopY = FLOOR_Y + curbHeight;
    const track = setupTrack([
      {
        id: 'curb-step',
        body: {
          kind: 'static',
          material: 'concrete',
          filter: WORLD_FILTER,
          position: vec3(meters, 0, FLOOR_Y + curbHeight / 2, 5.0),
          shape: { type: 'box', halfX: meters(3.0), halfY: meters(curbHeight / 2), halfZ: meters(1.2) },
        },
      },
    ]);

    let minClearanceOverStep = Infinity;
    let passedOverStep = false;
    for (let tick = 0; tick < 3 * TICK_RATE; tick++) {
      const result = track.step({ ...NEUTRAL_INPUT, moveZ: 1 });
      const car = track.readCar();
      for (const [i, spec] of BUGGY_WHEELS.entries()) {
        const comp = result.wheels[i]?.compression ?? 0;
        const hub = worldPoint(car, [spec.localAnchor.x, spec.localAnchor.y - spec.suspensionRestLength + comp, spec.localAnchor.z]);
        if (hub[2] > 4.2 && hub[2] < 5.8) {
          passedOverStep = true;
          const tireBottomY = hub[1] - TIRE_RADIUS;
          minClearanceOverStep = Math.min(minClearanceOverStep, tireBottomY - curbTopY);
        }
      }
    }

    expect(passedOverStep).toBe(true);
    // Tire bottom should ride on top of the 0.24 m curb, not sink deep into it.
    expect(minClearanceOverStep).toBeGreaterThan(-0.08);
  });
});
