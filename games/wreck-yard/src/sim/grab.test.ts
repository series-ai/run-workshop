import { describe, expect, it } from 'vitest';
import { DT, FLOOR_Y, GRAB_TARGET_ACCEL, GRAB_TARGET_MAX_SPEED, PLAYER_RADIUS } from './constants';
import { advanceHoldPoint, type HoldPoint } from './grab';
import { ANGLE_SCALE, NEUTRAL_INPUT, TOOL } from './input';
import { length, rotate, sub, type Vec3 } from './math';
import { physicsBodyById } from './physics';
import { aimFromPlayer } from './testAim.test-support';
import { patchPlayer, testSim } from './testSim';

function travel(start: HoldPoint, aim: Vec3, ticks: number): HoldPoint[] {
  const path: HoldPoint[] = [];
  let hold = start;
  for (let i = 0; i < ticks; i += 1) {
    hold = advanceHoldPoint(hold, aim);
    path.push(hold);
  }
  return path;
}

describe('advanceHoldPoint', () => {
  const rest: HoldPoint = { point: [0, 0, 0], velocity: [0, 0, 0] };

  it('arrives at the aim and stops without passing it', () => {
    const path = travel(rest, [0, 3, 0], 60);
    expect(path.at(-1)).toEqual({ point: [0, 3, 0], velocity: [0, 0, 0] });
    expect(Math.max(...path.map((hold) => hold.point[1]))).toBeLessThanOrEqual(3);
  });

  it('never exceeds the speed or acceleration limits before arrival', () => {
    const aim: Vec3 = [4, 3, -2];
    const path = travel(rest, aim, 90);
    // The last one or two ticks land exactly on the aim and zero the velocity.
    // That small snap is allowed; the body-level overshoot test covers its effect.
    const moving = path.filter((hold) => length(sub(aim, hold.point)) > 0.05);
    expect(moving.length).toBeGreaterThan(20);
    let previous = rest.velocity;
    for (const hold of moving) {
      expect(length(hold.velocity) / DT).toBeLessThanOrEqual(GRAB_TARGET_MAX_SPEED + 1e-9);
      expect(length(sub(hold.velocity, previous)) / (DT * DT)).toBeLessThanOrEqual(GRAB_TARGET_ACCEL + 1e-6);
      previous = hold.velocity;
    }
  });
});

describe('grabbed object rotation', () => {
  it('rotates a grabbed object around world Y as the player turns', () => {
    const sim = testSim();
    for (let i = 0; i < 10; i += 1) sim.step([NEUTRAL_INPUT]);

    const targetId = 'timber-pallet';
    const before = physicsBodyById(sim.physics, targetId)!;
    const playerPos: Vec3 = [before.x, FLOOR_Y + PLAYER_RADIUS, before.z + 3.2];
    patchPlayer(sim, { x: playerPos[0], y: playerPos[1], z: playerPos[2], vx: 0, vy: 0, vz: 0, grounded: true });
    const startAim = aimFromPlayer(playerPos, [before.x, before.y, before.z]);

    // Grab the pallet and hold for a few ticks to lift it cleanly off the steel case.
    for (let i = 0; i < 12; i += 1) {
      sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hand, yaw: startAim.yaw, pitch: startAim.pitch, pressed: true }]);
    }
    expect(sim.state.players[0]!.grab?.bodyId).toBe(targetId);

    const lifted = physicsBodyById(sim.physics, targetId)!;
    const initialForward = rotate([0, 0, -1], [lifted.orientation.x, lifted.orientation.y, lifted.orientation.z, lifted.orientation.w]);
    const initialHeading = Math.atan2(-initialForward[0], -initialForward[2]);

    // Smoothly turn the player +90 degrees left (+pi/2) over 18 ticks while holding the pallet.
    const totalTurn = Math.PI * 0.5;
    for (let i = 1; i <= 18; i += 1) {
      const yaw = Math.round(startAim.yaw + (totalTurn * (i / 18)) * ANGLE_SCALE);
      sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hand, yaw, pitch: startAim.pitch, pressed: true }]);
    }
    const finalYaw = Math.round(startAim.yaw + totalTurn * ANGLE_SCALE);
    for (let i = 0; i < 10; i += 1) {
      sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hand, yaw: finalYaw, pitch: startAim.pitch, pressed: true }]);
    }

    const turned = physicsBodyById(sim.physics, targetId)!;
    const turnedForward = rotate([0, 0, -1], [turned.orientation.x, turned.orientation.y, turned.orientation.z, turned.orientation.w]);
    const finalHeading = Math.atan2(-turnedForward[0], -turnedForward[2]);
    let deltaHeading = (finalHeading - initialHeading) % (Math.PI * 2);
    if (deltaHeading > Math.PI) deltaHeading -= Math.PI * 2;
    if (deltaHeading < -Math.PI) deltaHeading += Math.PI * 2;

    // Pallet rotated roughly 90 degrees left with the player, with minimal overshoot.
    expect(deltaHeading).toBeGreaterThan(totalTurn * 0.72);
    expect(deltaHeading).toBeLessThan(totalTurn * 1.25);
  });
});
