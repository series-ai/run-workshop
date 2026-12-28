import { expect, it } from 'vitest';
import { meters, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import { STORAGE } from './attractions';
import { FLOOR_Y, IMPACT_COOLDOWN_TICKS, PLAYER_EYE_OFFSET, PLAYER_RADIUS, SCORCH_MATERIAL, TICK_RATE } from './constants';
import { isBreakableCrate } from './crateBreak';
import { decodeYardInput, encodeYardInput, NEUTRAL_INPUT, TOOL } from './input';
import { physicsBodyHandle, physicsStateBodyById, voxelStats } from './physics';
import { MAX_PAINT_MARKS, type PaintMark } from './state';
import { STORAGE_CRATE_SPAWNS, storageCrateIndex } from './storageStack';
import { replacePhysicsPose, aimFrom, patchState, testSim } from './testSim';

it('bashes a nearby movable box once per press and whacks out a cold voxel chunk', () => {
  const sim = testSim();
  const initialCount = voxelStats(sim.state.bodies.find((b) => b.id === 'ballast-box')!.voxels).occupiedCount;
  sim.edit((physics) => replacePhysicsPose(physics, 'ballast-box', { x: 0, y: 2, z: 10, vx: 0, vy: 0, vz: 0 }));
  const eye = [0, 2, 11.8] as const;
  const { yaw, pitch } = aimFrom(eye, [0, 0, -1]);
  const held = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, yaw, pitch };
  sim.placeEye(eye);
  sim.step([decodeYardInput(encodeYardInput(held))]);
  const hit = sim.state.players[0]!.feedback!;
  expect(hit.result).toBe('bash');
  expect(physicsStateBodyById(sim.state.world, 'ballast-box')!.vz).toBeLessThan(-0.08);
  const bashed = sim.state.bodies.find((b) => b.id === 'ballast-box')!;
  expect(voxelStats(bashed.voxels).occupiedCount).toBeLessThan(initialCount);
  expect(bashed.heat).toBeNull();
  expect([...bashed.voxels]).not.toContain(SCORCH_MATERIAL);
  const chunks = sim.state.bodies.filter((b) => b.id.startsWith('ballast-box-p'));
  expect(chunks).toHaveLength(1);
  expect(chunks[0]!.heat).toBeNull();
  expect(physicsStateBodyById(sim.state.world, chunks[0]!.id)!.vz).toBeGreaterThan(0);
  expect(sim.step([held]).players[0]!.feedback).toEqual(hit);
  sim.step([{ ...held, pressed: false }]);
  const far = { ...held, ...aimFrom([0, 2, 16], [0, 0, -1]) };
  expect(sim.step([far]).players[0]!.feedback?.result).toBe('miss');
});

it('whacks chunks out of fixed voxel bodies and dents fuel drums with the sledgehammer', () => {
  const sim = testSim();
  const gantryBefore = sim.state.bodies.find((b) => b.id === 'steel-gantry')!;
  sim.edit((physics) => {
    const gantry = physicsBodyHandle(physics, 'steel-gantry');
    physics.world.setBodyTransform(gantry, {
      position: vec3(meters, 0, 2, 10),
      orientation: physics.world.readMotion(gantry).orientation,
    });
  });
  const gantryPose = physicsStateBodyById(sim.state.world, 'steel-gantry')!;
  const gantryVoxelsBefore = voxelStats(gantryBefore.voxels).occupiedCount;
  // Strike the front of the gantry's top beam.
  const eye = [gantryPose.x, gantryPose.y + 0.36, gantryPose.z + 1.5] as const;
  sim.placeEye(eye);
  const afterGantry = sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(eye, [0, 0, -1]) }]);
  expect(afterGantry.players[0]!.feedback?.result).toBe('bash');
  const gantryAfter = afterGantry.bodies.find((b) => b.id === 'steel-gantry')!;
  expect(gantryAfter.motion).toBe('fixed');
  expect(voxelStats(gantryAfter.voxels).occupiedCount).toBeLessThan(gantryVoxelsBefore);
  expect(gantryAfter.heat).toBeNull();
  // Even a narrow fixed steel beam sheds a visible ejected voxel chunk on impact (and may sever the overhang).
  const gantryChunks = afterGantry.bodies.filter((b) => b.id.startsWith('steel-gantry-p'));
  expect(gantryChunks.length).toBeGreaterThanOrEqual(1);
  for (const piece of gantryChunks) {
    expect(piece.motion).toBe('dynamic');
    expect(piece.heat).toBeNull();
  }
  const ejected = gantryChunks.at(-1)!;
  const gantryChunkPose = physicsStateBodyById(afterGantry.world, ejected.id)!;
  expect(Math.abs(gantryChunkPose.vx)).toBeGreaterThan(Math.abs(gantryChunkPose.vz));

  // Release and hit a fuel drum: it dents and takes damage instead of fragmenting.
  sim.step([NEUTRAL_INPUT]);
  const drumId = sim.state.contraptions.drums[0]!.bodyId;
  sim.edit((physics) => replacePhysicsPose(physics, drumId, { x: 0, y: 1, z: 10, vx: 0, vy: 0, vz: 0 }));
  const drumEye = [0, 1, 11.4] as const;
  sim.placeEye(drumEye);
  const afterDrum = sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(drumEye, [0, 0, -1]) }]);
  expect(afterDrum.players[0]!.feedback?.result).toBe('bash');
  expect(afterDrum.contraptions.drums.find((d) => d.bodyId === drumId)!.damage).toBeGreaterThan(0);
  expect(afterDrum.bodies.some((b) => b.id.startsWith(`${drumId}-p`))).toBe(false);
});

it('caves in a fragile crate on the hammered side and bursts the shell on a second swing', () => {
  const sim = testSim();
  const crateId = sim.state.bodies.find((body) => body.storageBay === 'returns' && isBreakableCrate(body, sim.state.frame))!.id;
  const targetY = FLOOR_Y + 0.48;
  sim.edit((physics) => replacePhysicsPose(physics, crateId, { x: 4, y: targetY, z: 8, vx: 0, vy: 0, vz: 0 }));
  const eyeY = FLOOR_Y + PLAYER_RADIUS + PLAYER_EYE_OFFSET;
  const eye = [4, eyeY, 9.6] as const;
  const { yaw, pitch } = aimFrom(eye, [0, targetY - eyeY, -1.6]);
  const swing = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, yaw, pitch };
  sim.placeEye(eye);
  const afterFirst = sim.step([swing]);
  expect(afterFirst.players[0]!.feedback?.result).toBe('bash');
  expect(afterFirst.contraptions.crateBreaks.some((entry) => entry.crateId === crateId)).toBe(true);
  const fragments = afterFirst.bodies.filter((body) => body.id.startsWith(`${crateId}-p`));
  expect(fragments).toHaveLength(7);
  const shell = fragments.find((body) => body.crateShell)!;
  const boards = fragments.filter((body) => !body.crateShell);
  expect(shell).toBeDefined();
  expect(boards).toHaveLength(6);
  // The hammered +Z side face caved in into 6 splintered boards.
  expect(boards.every((board) => board.crateOrigin?.[2] === 11)).toBe(true);
  const shellView = physicsStateBodyById(afterFirst.world, shell.id)!;
  // The shell receives momentum in the direction of the hammer swing (-Z).
  expect(shellView.vz).toBeLessThan(-0.03);

  // Release and wait out the impact cooldown, then hammer the shell to burst it into its 5 walls.
  sim.step([{ ...swing, pressed: false }]);
  for (let i = 0; i < IMPACT_COOLDOWN_TICKS; i += 1) sim.step([NEUTRAL_INPUT]);
  const settledShell = physicsStateBodyById(sim.state.world, shell.id)!;
  const eye2 = [settledShell.x, eyeY, settledShell.z + 1.4] as const;
  sim.placeEye(eye2);
  const swing2 = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(eye2, [0, settledShell.y - eyeY, -1.4]) };
  const afterSecond = sim.step([swing2]);
  expect(afterSecond.players[0]!.feedback?.result).toBe('bash');
  expect(afterSecond.bodies.some((body) => body.id === shell.id)).toBe(false);
  expect(afterSecond.bodies.filter((body) => body.id.startsWith(`${shell.id}-p`))).toHaveLength(5);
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
  const across = { ...wall, ...aimFrom([24, 0.5, 4.8], [1, 0, 0]) };
  sim.step([across]);
  expect(sim.state.paint).toHaveLength(2);
  const floor = { ...wall, ...aimFrom([24, 0.5, 7], [0, -1, 0.14]) };
  expect(sim.step([floor]).players[0]!.feedback?.result).toBe('paint');
  expect(sim.state.paint).toHaveLength(3);
  expect(sim.state.paint?.[2]?.normal).toEqual([0, 1, 0]);
  const tankSide = { ...wall, ...aimFrom([2.95, 0, 3.5], [0, 0, -1]) };
  expect(sim.step([tankSide]).players[0]!.feedback?.result).toBe('paint');
  expect(sim.state.paint).toHaveLength(4);
  expect(sim.state.paint?.[3]?.normal).toEqual([0, 0, 1]);
  const save = sim.save();
  try {
    const packet = sim.snapshot(save);
    sim.step([NEUTRAL_INPUT]);
    sim.edit((physics) => replacePhysicsPose(physics, 'ballast-box', { x: 0, y: 2, z: 10, vx: 0, vy: 0, vz: 0 }));
    const dynamicBox = { ...wall, ...aimFrom([0, 2, 11.8], [0, 0, -1]) };
    expect(sim.step([dynamicBox]).players[0]!.feedback?.result).toBe('paint');
    const attached = sim.state.paint?.at(-1);
    expect(attached?.bodyId).toBe('ballast-box');
    expect(attached?.normal[0]).toBeCloseTo(0, 6);
    expect(attached?.normal[1]).toBeCloseTo(0, 6);
    expect(attached?.normal[2]).toBeCloseTo(1, 6);
    // Spraying a fused front-row storage crate lazily detaches that column (sleeping) and attaches the paint mark flush to its face.
    const frontSpawn = STORAGE_CRATE_SPAWNS[storageCrateIndex(0, STORAGE.rows - 1, 0)]!;
    const crateId = frontSpawn.body.id;
    const sprayEye = [frontSpawn.position[0], FLOOR_Y + PLAYER_RADIUS + PLAYER_EYE_OFFSET, frontSpawn.position[2] + 1.5] as const;
    const onCrate = { ...wall, ...aimFrom(sprayEye, [0, frontSpawn.position[1] - sprayEye[1], -1.5]) };
    expect(sim.step([onCrate]).players[0]!.feedback?.result).toBe('paint');
    const crateMark = sim.state.paint?.at(-1);
    expect(crateMark?.bodyId).toBe(crateId);
    // Side mark on an intact storage crate is pushed out from the inset box collider to the visible crate face.
    expect(crateMark?.position[2]).toBeCloseTo(frontSpawn.body.dims.z * 0.08 / 2, 3);
    const attachedSave = sim.save();
    try {
      const attachedPacket = sim.snapshot(attachedSave);
      sim.restoreSnapshot(attachedPacket);
      expect(sim.state.paint).toEqual(attachedSave.state.paint);
    } finally {
      sim.release(attachedSave);
    }
    // Smashing a painted crate prunes its attached paint marks instead of leaving them floating.
    sim.step([NEUTRAL_INPUT]);
    const cratePose = physicsStateBodyById(sim.state.world, crateId)!;
    const smashEye = [cratePose.x, FLOOR_Y + PLAYER_RADIUS + PLAYER_EYE_OFFSET, cratePose.z + 1.5] as const;
    const smash = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(smashEye, [0, cratePose.y - smashEye[1], -1.5]) };
    expect(sim.step([smash]).players[0]!.feedback?.result).toBe('bash');
    expect(sim.state.bodies.some((body) => body.id === crateId)).toBe(false);
    expect(sim.state.paint?.some((mark) => mark.bodyId === crateId)).toBe(false);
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
  expect(next.paint?.at(-1)?.position[2]).toBeCloseTo(4, 1);
  expect(paint[0]!.position[2]).toBe(-24);
});

it('launches hammered corners cleanly away from the body without snagging on the crater', () => {
  for (const side of [1, -1] as const) {
    const sim = testSim();
    const box = sim.state.bodies.find((b) => b.id === 'ballast-box')!;
    const halfX = (box.dims.x * 0.08) / 2;
    const halfY = (box.dims.y * 0.08) / 2;
    const basePos = { x: 0, y: 2, z: 10, vx: 0, vy: 0, vz: 0 };
    sim.edit((physics) => replacePhysicsPose(physics, 'ballast-box', basePos));
    const cornerX = side * (halfX - 0.06);
    const cornerY = basePos.y + halfY - 0.06;
    const eye = [cornerX, cornerY, 11.8] as const;
    sim.placeEye(eye);
    const swing = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(eye, [0, 0, -1]) };
    sim.step([swing]);
    const chunks = sim.state.bodies.filter((b) => b.id.startsWith('ballast-box-p'));
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    const chunkId = chunks.at(-1)!.id;
    const t0 = physicsStateBodyById(sim.state.world, chunkId)!;
    const speed0 = Math.hypot(t0.vx, t0.vy, t0.vz) * TICK_RATE;
    expect(speed0).toBeGreaterThan(5);
    // Corner chip always flies outward on the struck corner's side, never back into the solid block.
    expect(t0.vx * side).toBeGreaterThan(0.05);
    const spin0 = Math.hypot(t0.angularVel.x, t0.angularVel.y, t0.angularVel.z) * TICK_RATE;
    expect(spin0).toBeGreaterThan(4);

    // Advance 2 ticks: the chunk must clear the crater rim cleanly without stalling.
    sim.step([{ ...swing, pressed: false }]);
    sim.step([NEUTRAL_INPUT]);
    const t2 = physicsStateBodyById(sim.state.world, chunkId)!;
    const speed2 = Math.hypot(t2.vx, t2.vy, t2.vz) * TICK_RATE;
    expect(speed2).toBeGreaterThan(speed0 * 0.7);
    expect(t2.vx * side).toBeGreaterThan(0.05);

    // Advance 13 more ticks (0.5 s total): the knocked-off corner travels a meaningful distance.
    for (let i = 0; i < 13; i += 1) sim.step([NEUTRAL_INPUT]);
    const t15 = physicsStateBodyById(sim.state.world, chunkId)!;
    const travel = Math.hypot(t15.x - t0.x, t15.y - t0.y, t15.z - t0.z);
    expect(travel).toBeGreaterThan(1.5);
  }
});

it('launches flat-face chips and severed fixed overhangs with real hammer momentum', () => {
  const sim = testSim();
  // 1) Flat-face center whack on a resting box: chunk clears the crater rim without snagging.
  sim.edit((physics) => replacePhysicsPose(physics, 'ballast-box', { x: 0, y: 2, z: 10, vx: 0, vy: 0, vz: 0 }));
  const eye = [0, 2, 11.8] as const;
  sim.placeEye(eye);
  const swing = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(eye, [0, 0, -1]) };
  sim.step([swing]);
  const chunkId = sim.state.bodies.find((b) => b.id.startsWith('ballast-box-p'))!.id;
  const c0 = physicsStateBodyById(sim.state.world, chunkId)!;
  const cSpeed0 = Math.hypot(c0.vx, c0.vy, c0.vz) * TICK_RATE;
  sim.step([{ ...swing, pressed: false }]);
  sim.step([NEUTRAL_INPUT]);
  const c2 = physicsStateBodyById(sim.state.world, chunkId)!;
  const cSpeed2 = Math.hypot(c2.vx, c2.vy, c2.vz) * TICK_RATE;
  expect(cSpeed2).toBeGreaterThan(cSpeed0 * 0.7);

  // 2) Hammering the fixed steel gantry's top beam launches severed pieces with hammer swing momentum.
  sim.edit((physics) => {
    const gantry = physicsBodyHandle(physics, 'steel-gantry');
    physics.world.setBodyTransform(gantry, {
      position: vec3(meters, 0, 2, 10),
      orientation: physics.world.readMotion(gantry).orientation,
    });
  });
  const gantryPose = physicsStateBodyById(sim.state.world, 'steel-gantry')!;
  const gantryEye = [gantryPose.x, gantryPose.y + 0.36, gantryPose.z + 1.5] as const;
  sim.placeEye(gantryEye);
  const gantrySwing = { ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(gantryEye, [0, 0, -1]) };
  sim.step([gantrySwing]);
  const pieces = sim.state.bodies.filter((b) => b.id.startsWith('steel-gantry-p'));
  expect(pieces.length).toBeGreaterThanOrEqual(2);
  const startPos = new Map(pieces.map((p) => {
    const pose = physicsStateBodyById(sim.state.world, p.id)!;
    const speed = Math.hypot(pose.vx, pose.vy, pose.vz) * TICK_RATE;
    expect(speed).toBeGreaterThan(4.5);
    return [p.id, pose] as const;
  }));
  sim.step([{ ...gantrySwing, pressed: false }]);
  for (let i = 0; i < 14; i += 1) sim.step([NEUTRAL_INPUT]);
  for (const piece of pieces) {
    const before = startPos.get(piece.id)!;
    const after = physicsStateBodyById(sim.state.world, piece.id)!;
    const travel = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
    expect(travel).toBeGreaterThan(1.4);
  }
});
