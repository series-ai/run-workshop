import { meters, metersPerSecond, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import { describe, expect, it } from 'vitest';
import { FLOOR_Y, PLAYER_RADIUS, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, TOOL } from './input';
import { physicsBodyById, physicsBodyHandle } from './physics';
import { POWER_LINE, POWER_LINE_LINK_IDS } from './powerLines';
import { aimFromPlayer } from './testAim.test-support';
import { patchPlayer, testSim } from './testSim';

function poseOf(sim: ReturnType<typeof testSim>, id: string) {
  const body = physicsBodyById(sim.physics, id);
  expect(body, `expected body ${id}`).toBeDefined();
  return body!;
}

/** Sweeps the player's torch horizontally across the base of a utility pole until the upper section detaches. */
function torchCutPoleBase(sim: ReturnType<typeof testSim>, poleX: number, poleZ: number): string {
  const standZ = poleZ + 1.8;
  const playerPos = [poleX, FLOOR_Y + PLAYER_RADIUS, standZ] as const;
  patchPlayer(sim, { x: playerPos[0], y: playerPos[1], z: playerPos[2], vx: 0, vy: 0, vz: 0, grounded: true });
  const cutY = FLOOR_Y + 0.56;

  // Sweep left-to-right across the 0.32 m pole shaft to sever the base completely.
  for (let i = 0; i < 45; i += 1) {
    const t = (i % 15) / 14;
    const targetX = poleX - 0.35 + t * 0.70;
    const { yaw, pitch } = aimFromPlayer(playerPos, [targetX, cutY, poleZ]);
    sim.step([{
      ...NEUTRAL_INPUT,
      tool: TOOL.torch,
      yaw,
      pitch,
      pressed: true,
    }]);
    const detached = sim.state.bodies.find(
      (b) => b.id.startsWith(`${POWER_LINE.westPoleId}-p`) && b.motion === 'dynamic' && b.dims.y >= 20,
    );
    if (detached) return detached.id;
  }
  throw new Error('Expected torch sweep across utility pole base to detach the upper pole');
}

describe('Power lines & torch-cuttable spring utility poles', () => {
  it('hangs two bendy cables in a stable catenary sag between the utility poles', () => {
    const sim = testSim();
    for (let i = 0; i < 60; i += 1) sim.step([NEUTRAL_INPUT]);

    for (let w = 0; w < POWER_LINE_LINK_IDS.length; w += 1) {
      const links = POWER_LINE_LINK_IDS[w]!;
      const start = poseOf(sim, links[0]!);
      const mid = poseOf(sim, links[Math.floor(links.length / 2)]!);
      const end = poseOf(sim, links[links.length - 1]!);

      // Outer segments stay anchored to the poles; midpoint sags below them yet well above the floor.
      expect(start.x).toBeCloseTo(POWER_LINE.westX + POWER_LINE.segmentHalfSpan, 0);
      expect(end.x).toBeCloseTo(POWER_LINE.eastX - POWER_LINE.segmentHalfSpan, 0);
      expect(mid.y).toBeLessThan(start.y - 0.15);
      expect(mid.y).toBeGreaterThan(FLOOR_Y + 1.4);
    }
  });

  it('interacts physically when a dropped object lands on the solid capsule cables without passing through', () => {
    const sim = testSim();
    for (let i = 0; i < 45; i += 1) sim.step([NEUTRAL_INPUT]);

    const midId = POWER_LINE_LINK_IDS[0]![Math.floor(POWER_LINE.segmentCount / 2)]!;
    const beforeMid = poseOf(sim, midId);

    // Drop the wide wooden pallet squarely across both solid capsule cables at mid-span.
    const palletHandle = physicsBodyHandle(sim.physics, 'timber-pallet');
    sim.physics.world.setTransform!(
      palletHandle,
      vec3(meters, beforeMid.x, beforeMid.y + 0.75, POWER_LINE.z),
      { x: 0, y: 0, z: 0, w: 1 },
    );
    sim.physics.world.setLinearVelocity(palletHandle, vec3(metersPerSecond, 0, -1.0, 0));

    let maxDeflectionY = 0;
    for (let i = 0; i < 45; i += 1) {
      sim.step([NEUTRAL_INPUT]);
      const afterMid = poseOf(sim, midId);
      maxDeflectionY = Math.max(maxDeflectionY, beforeMid.y - afterMid.y);
    }
    const finalMid = poseOf(sim, midId);
    const finalPallet = poseOf(sim, 'timber-pallet');
    // The solid capsules bow downward under the pallet and catch it above the floor (never passing cleanly through).
    expect(maxDeflectionY).toBeGreaterThan(0.12);
    expect(finalPallet.y).toBeGreaterThan(finalMid.y + 0.15);
  });

  it('keeps both spring cables connected after torching the pole base and springs back when gravity-punted', () => {
    const sim = testSim();
    for (let i = 0; i < 15; i += 1) sim.step([NEUTRAL_INPUT]);

    const detachedPoleId = torchCutPoleBase(sim, POWER_LINE.westX, POWER_LINE.z);
    const detachedHandle = physicsBodyHandle(sim.physics, detachedPoleId);
    const jointsOnDetached = sim.physics.world.readBodyJoints(detachedHandle);
    // 2 cable endpoint point joints + 2 pole-to-pole macro distance springs = 4 joints transferred.
    expect(jointsOnDetached.length).toBe(4);

    // Let the cut pole tip over slightly, then punt it westward away from the standing east pole with the gravity gun.
    for (let i = 0; i < 12; i += 1) sim.step([NEUTRAL_INPUT]);
    const eastPos = poseOf(sim, POWER_LINE.eastPoleId);
    const fallenPos = poseOf(sim, detachedPoleId);

    // Stand east of the fallen pole, look west at it, and gravity-punt it outward away from the east pole.
    const standX = fallenPos.x + 2.2;
    const playerPos = [standX, FLOOR_Y + PLAYER_RADIUS, fallenPos.z] as const;
    patchPlayer(sim, { x: playerPos[0], y: playerPos[1], z: playerPos[2], vx: 0, vy: 0, vz: 0, grounded: true });
    const { yaw, pitch } = aimFromPlayer(playerPos, [fallenPos.x, fallenPos.y, fallenPos.z]);
    sim.step([{
      ...NEUTRAL_INPUT,
      tool: TOOL.hand,
      yaw,
      pitch,
      secondary: true,
    }]);
    expect(sim.state.stats.throws).toBe(1);

    const initialDist = Math.hypot(fallenPos.x - eastPos.x, fallenPos.z - eastPos.z);
    let maxDist = initialDist;
    let distAfterPeak = Number.POSITIVE_INFINITY;
    let passedPeak = false;

    for (let tick = 0; tick < TICK_RATE * 3; tick += 1) {
      sim.step([NEUTRAL_INPUT]);
      const curr = poseOf(sim, detachedPoleId);
      const dist = Math.hypot(curr.x - eastPos.x, curr.z - eastPos.z);
      expect(Number.isFinite(dist)).toBe(true);
      if (dist > maxDist) {
        maxDist = dist;
      } else if (maxDist > initialDist + 1.5 && dist < maxDist - 0.5) {
        passedPeak = true;
        distAfterPeak = Math.min(distAfterPeak, dist);
      }
    }

    // The punt stretched the spring cables well past the resting span, then the spring yanked the pole back.
    expect(maxDist).toBeGreaterThan(initialDist + 1.8);
    expect(maxDist).toBeLessThan(15.5);
    expect(passedPeak).toBe(true);
    expect(distAfterPeak).toBeLessThan(maxDist - 1.0);

    // Cable endpoint links stayed attached near the detached pole, not left behind on the stump.
    const finalPole = poseOf(sim, detachedPoleId);
    const finalLink0 = poseOf(sim, POWER_LINE_LINK_IDS[0]![0]!);
    const endToPole = Math.hypot(finalLink0.x - finalPole.x, finalLink0.y - finalPole.y, finalLink0.z - finalPole.z);
    expect(endToPole).toBeLessThan(2.2);
  });
});
