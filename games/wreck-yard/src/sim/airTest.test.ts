import { expect, it } from 'vitest';
import { INITIAL_FAN, fanSpawns, pressFan, stepFan } from './airTest';
import { AIR_TEST, FAN_SOLIDS } from './airTestSite';
import { addPhysicsBodies, makePhysicsBody, makeWorld, physicsBodyById, shellBody, type OpenYardPhysicsWorld } from './physics';
import type { YardBody } from './state';

function simulateFan(active: boolean) {
  const world = makeWorld();
  const physics: OpenYardPhysicsWorld = { world, bodyIds: new Map() };
  try {
    const samples = fanSpawns();
    addPhysicsBodies(physics, [
      ...FAN_SOLIDS.map(shellBody),
      ...samples.map(({ body, position, rotation }) => makePhysicsBody(body, {
        position, rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
      })),
    ]);
    const bodies = samples.map(({ body }) => body);
    let state = active ? pressFan(pressFan(INITIAL_FAN)) : INITIAL_FAN;
    let ballPeak = -Infinity;
    let steelPeak = -Infinity;
    const stats = Object.fromEntries(samples.map((s) => [s.body.id, { maxDv: 0, prevV: [0, 0, 0] as [number, number, number], flipSigns: 0, prevVy: 0 }]));
    for (let frame = 1; frame <= 120; frame += 1) {
      state = stepFan(physics, bodies, state, frame);
      world.step();
      for (const s of samples) {
        const b = physicsBodyById(physics, s.body.id)!;
        const st = stats[s.body.id]!;
        const vx = b.vx * 30, vy = b.vy * 30, vz = b.vz * 30;
        const dv = Math.hypot(vx - st.prevV[0], vy - st.prevV[1], vz - st.prevV[2]);
        st.maxDv = Math.max(st.maxDv, dv);
        if (frame > 2 && Math.sign(vy) !== 0 && Math.sign(st.prevVy) !== 0 && Math.sign(vy) !== Math.sign(st.prevVy)) st.flipSigns += 1;
        st.prevV = [vx, vy, vz];
        st.prevVy = vy;
      }
      ballPeak = Math.max(ballPeak, physicsBodyById(physics, AIR_TEST.ballId)!.y);
      steelPeak = Math.max(steelPeak, physicsBodyById(physics, AIR_TEST.blockId)!.y);
    }
    return { ballPeak, steelPeak, passes: state.passes, stats };
  } finally {
    world.dispose();
  }
}

it('uses wind to lift the foam ball through the ring while the steel block stays on the grille', () => {
  const off = simulateFan(false);
  const high = simulateFan(true);
  expect(off.ballPeak).toBeLessThan(AIR_TEST.ringY);
  expect(off.passes).toBe(0);
  expect(high.ballPeak).toBeGreaterThan(AIR_TEST.ringY);
  expect(high.passes).toBeGreaterThan(0);
  expect(high.steelPeak - off.steelPeak).toBeLessThan(0.12);
  // Explicit-Euler wind must stay smooth at high speed without 15 Hz sign-flipping chatter.
  for (const [id, st] of Object.entries(high.stats)) {
    expect(st.maxDv, `${id} maxDv`).toBeLessThan(4.5);
    expect(st.flipSigns, `${id} flipSigns`).toBeLessThan(12);
  }
});

it('keeps the current ring pass when the fan speed changes', () => {
  const low = { ...INITIAL_FAN, mode: 'low', passes: 1, ballAbove: true } as const;
  expect(pressFan(low)).toEqual({ ...low, mode: 'high' });
});

function sidewaysSpeedAfterCrossing(mode: 'off' | 'high'): number {
  const world = makeWorld();
  const physics: OpenYardPhysicsWorld = { world, bodyIds: new Map() };
  try {
    const dims = { x: 6, y: 6, z: 6 };
    const box: YardBody = { id: 'shot-box', label: 'Shot Box', material: 'wood', dims, voxels: new Uint8Array(6 ** 3).fill(6), buoyancy: 0, motion: 'dynamic', anchorFaces: [], impactCooldownUntil: 0, heat: null };
    // 12 m/s (m/tick here) along +x, 1.5 m above the grille, from 2 m west of the column centre.
    addPhysicsBodies(physics, [
      ...FAN_SOLIDS.map(shellBody),
      makePhysicsBody(box, { position: [AIR_TEST.x - 2, AIR_TEST.grilleY + 1.5, AIR_TEST.z], rotation: [0, 0, 0, 1], linearVelocity: [12 / 30, 0, 0], angularVelocity: [0, 0, 0] }),
    ]);
    let state = mode === 'high' ? pressFan(pressFan(INITIAL_FAN)) : INITIAL_FAN;
    for (let frame = 1; frame <= 12; frame += 1) {
      state = stepFan(physics, [box], state, frame);
      world.step();
    }
    return physicsBodyById(physics, 'shot-box')!.vx * 30;
  } finally {
    world.dispose();
  }
}

it('keeps the sideways speed of a body shot through the air column', () => {
  const off = sidewaysSpeedAfterCrossing('off');
  const high = sidewaysSpeedAfterCrossing('high');
  expect(off).toBeGreaterThan(8);
  expect(high).toBeGreaterThan(off * 0.95);
});
