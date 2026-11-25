import { expect, it } from 'vitest';
import { decodeYardInput, encodeYardInput, NEUTRAL_INPUT, TOOL } from './input';
import { physicsStateBodyById, } from './physics';
import { MAX_PAINT_MARKS, type PaintMark } from './state';
import { replacePhysicsPose, aimFrom, patchState, testSim } from './testSim';

it('bashes a nearby movable box once per press', () => {
  const sim = testSim();
  sim.edit((physics) => replacePhysicsPose(physics, 'ballast-box', { x: 0, y: 2, z: 10, vx: 0, vy: 0, vz: 0 }));
  const eye = [0, 2, 11.8] as const;
  const { yaw, pitch } = aimFrom(eye, [0, 0, -1]);
  const held = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, yaw, pitch };
  sim.placeEye(eye);
  sim.step([decodeYardInput(encodeYardInput(held))]);
  const hit = sim.state.players[0]!.feedback!;
  expect(hit.result).toBe('bash');
  expect(physicsStateBodyById(sim.state.world, 'ballast-box')!.vz).toBeLessThan(-0.08);
  expect(sim.step([held]).players[0]!.feedback).toEqual(hit);
  sim.step([{ ...held, pressed: false }]);
  const far = { ...held, ...aimFrom([0, 2, 16], [0, 0, -1]) };
  expect(sim.step([far]).players[0]!.feedback?.result).toBe('miss');
});

it('paints static yard surfaces (walls and floor) and keeps marks through a snapshot restore', () => {
  const sim = testSim();
  const eye = [24, 0.5, 4] as const;
  const { yaw, pitch } = aimFrom(eye, [1, 0, 0]);
  const wall = { ...NEUTRAL_INPUT, tool: TOOL.spray, pressed: true, yaw, pitch };
  sim.placeEye(eye);
  sim.step([decodeYardInput(encodeYardInput(wall))]);
  const marks = sim.state.paint;
  expect(marks).toHaveLength(1);
  expect(marks?.[0]?.position[0]).toBeCloseTo(25.7);
  expect(marks?.[0]?.normal).toEqual([-1, 0, 0]);
  for (let i = 0; i < 4; i += 1) sim.step([{ ...wall, testEye: eye }]);
  expect(sim.state.paint).toEqual(marks);
  const across = { ...wall, ...aimFrom([24, 0.5, 4.3], [1, 0, 0]) };
  sim.step([across]);
  expect(sim.state.paint).toHaveLength(2);
  const floor = { ...wall, ...aimFrom([24, 0.5, 7], [0, -1, 0.14]) };
  expect(sim.step([floor]).players[0]!.feedback?.result).toBe('paint');
  expect(sim.state.paint).toHaveLength(3);
  expect(sim.state.paint?.[2]?.normal).toEqual([0, 1, 0]);
  const save = sim.save();
  try {
    const packet = sim.snapshot(save);
    sim.step([NEUTRAL_INPUT]);
    sim.edit((physics) => replacePhysicsPose(physics, 'ballast-box', { x: 0, y: 2, z: 10, vx: 0, vy: 0, vz: 0 }));
    const dynamicBox = { ...wall, ...aimFrom([0, 2, 11.8], [0, 0, -1]) };
    expect(sim.step([dynamicBox]).players[0]!.feedback?.result).toBe('blocked');
    expect(sim.state.paint).toEqual(save.state.paint);
    sim.restoreSnapshot(packet);
    expect(sim.state.paint).toEqual(save.state.paint);
    expect(sim.state.frame).toBe(save.state.frame);
  } finally {
    sim.release(save);
  }
});

it('keeps the newest paint marks when the room reaches its limit', () => {
  const sim = testSim();
  const paint: PaintMark[] = Array.from({ length: MAX_PAINT_MARKS }, (_, index) => ({
    position: [25.7, 0.5, -24 + index * 0.1],
    normal: [-1, 0, 0],
    slot: 0,
  }));
  patchState(sim, (state) => ({ ...state, paint }));
  const next = sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.spray, pressed: true, ...aimFrom([24, 0.5, 4], [1, 0, 0]) }]);
  expect(next.paint).toHaveLength(MAX_PAINT_MARKS);
  expect(next.paint?.[0]).toEqual(paint[1]);
  expect(next.paint?.at(-1)?.position[2]).toBeCloseTo(4);
  expect(paint[0]!.position[2]).toBe(-24);
});
