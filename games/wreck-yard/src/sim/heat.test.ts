import { describe, expect, it } from 'vitest';
import { BURNT_MATERIAL, FLOOR_Y, HEAT, SCORCH_MATERIAL, TICK_RATE } from './constants';
import { coolVoxels } from './heat';
import { NEUTRAL_INPUT, TOOL } from './input';
import { halfExtents, physicsStateBodyById, } from './physics';
import type { YardBody } from './state';
import { replacePhysicsPose, aimFrom, testSim, type FixtureInput } from './testSim';

const count = (voxels: Uint8Array, code: number) => voxels.reduce((sum, value) => sum + (value === code ? 1 : 0), 0);
const occupied = (voxels: Uint8Array) => voxels.reduce((sum, value) => sum + (value !== 0 ? 1 : 0), 0);

describe('coolVoxels', () => {
  it('turns hot voxels into burnt ones and keeps every other voxel', () => {
    expect(coolVoxels(Uint8Array.from([0, SCORCH_MATERIAL, 16, SCORCH_MATERIAL, 27]))).toEqual(Uint8Array.from([0, BURNT_MATERIAL, 16, BURNT_MATERIAL, 27]));
  });
});

describe('torch heat', () => {
  it('leaves the cut hot, then the hot voxels cool to burnt without a change of shape', () => {
    const sim = testSim(1);
    for (let i = 0; i < 5; i += 1) sim.step([NEUTRAL_INPUT]);
    const gantry = physicsStateBodyById(sim.state.world, 'steel-gantry')!;
    const pieces = (): YardBody[] => sim.state.bodies.filter((body) => body.label === 'Steel Gantry');
    for (let i = 0; i < 60; i += 1) {
      const x = gantry.x - 1 + 0.6 * i / 59;
      sim.step([{
        ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true,
        ...aimFrom([x, gantry.y + 0.36, gantry.z + 2], [0, 0, -1]),
      }]);
      if (pieces().length >= 2) break;
    }
    const lastCut = sim.state.frame;
    expect(pieces().length).toBeGreaterThanOrEqual(2);
    const hot = pieces().filter((body) => body.heat !== null);
    expect(hot.length).toBeGreaterThanOrEqual(1);
    for (const body of hot) {
      expect(body.heat!.frame).toBeGreaterThan(lastCut - 12);
      expect(count(body.voxels, SCORCH_MATERIAL), body.id).toBeGreaterThan(0);
    }
    const shapes = new Map(pieces().map((body) => [body.id, occupied(body.voxels)]));

    // Still hot just before the cooling time ends.
    const coolTicks = Math.round(HEAT.burntSeconds * TICK_RATE);
    for (let i = 0; i < coolTicks - 13; i += 1) sim.step([NEUTRAL_INPUT]);
    expect(pieces().some((body) => count(body.voxels, SCORCH_MATERIAL) > 0)).toBe(true);
    for (let i = 0; i < 14; i += 1) sim.step([NEUTRAL_INPUT]);
    for (const body of pieces()) {
      expect(body.heat, body.id).toBeNull();
      expect(count(body.voxels, SCORCH_MATERIAL), body.id).toBe(0);
      expect(occupied(body.voxels), body.id).toBe(shapes.get(body.id));
    }
    expect(pieces().some((body) => count(body.voxels, BURNT_MATERIAL) > 0)).toBe(true);
  });

  it('stays hot while the flame plays on the floor right beside it (a torch through a hole)', () => {
    const sim = testSim(1);
    const half = halfExtents(sim.state.bodies.find((body) => body.id === 'timber-pallet')!.dims);
    // Open floor east of the player spawns, clear of props.
    sim.edit((physics) => replacePhysicsPose(physics, 'timber-pallet', { x: 6, y: FLOOR_Y + half[1] + 0.05, z: 11, vx: 0, vy: 0, vz: 0 }));
    for (let i = 0; i < 30; i += 1) sim.step([NEUTRAL_INPUT]);
    const pallet = physicsStateBodyById(sim.state.world, 'timber-pallet')!;
    const torchAt = ([x, y, z]: readonly [number, number, number]): FixtureInput => {
      return { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimFrom([x, y + 1.2, z + 0.17], [0, -1.2, -0.17]) };
    };
    // Heat the top face near the +x edge, then play the flame on the floor just past that edge.
    for (let i = 0; i < 6; i += 1) sim.step([torchAt([pallet.x + half[0] - 0.1, pallet.y + half[1], pallet.z])]);
    const hot = () => sim.state.bodies.filter((body) => body.label === 'Timber Pallet' && body.heat !== null);
    expect(hot().length).toBeGreaterThan(0);
    const beside = {
      ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true,
      ...aimFrom([pallet.x + half[0] + 0.9, FLOOR_Y + 2, pallet.z], [-0.8, -2, 0]),
    };
    for (let i = 0; i < 60; i += 1) sim.step([beside]);
    expect(sim.state.players[0]!.feedback?.result).toBe('scorch');
    expect(Math.max(...hot().map((body) => body.heat!.frame))).toBeGreaterThanOrEqual(sim.state.frame - 1);
  });
});
