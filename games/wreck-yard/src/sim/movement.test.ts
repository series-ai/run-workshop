import { describe, expect, it } from 'vitest';
import { STORAGE } from './attractions';
import { addPhysicsBodies, makePhysicsBody, makeWorld, physicsBodyHandle, physicsStateBodyById, setPhysicsBodyVelocity, type OpenYardPhysicsWorld } from './physics';
import { blockPreset } from './props';
import { createInitialPlayer } from './state';
import { movePlayer } from './movement';
import { ARENA_EXTENT, DT, FLOOR_Y, PLAYER_GRAVITY, PLAYER_RADIUS, TICK_RATE } from './constants';
import { NEUTRAL_INPUT } from './input';
import { detachStorageCells } from './storageRuntime';
import { readBodyInput, patchPlayer, patchState, testSim } from './testSim';
import { kilograms, meters, metersPerSecond, vec3 } from '@series-inc/rundot-syncplay/physics/3d';

describe('scene collision', () => {
  it('stops the player at a wall and permits travel along it', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [{ id: 'wall', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(.1), halfY: meters(3), halfZ: meters(4) }, position: vec3(meters, 0, 0, 0) } }]);
      const result = movePlayer(physics, { ...createInitialPlayer(), x: -1, y: .3, z: 0 }, [30, 0, 3]);
      expect(result.x).toBeLessThan(-.49);
      expect(result.z).toBeGreaterThan(0);
    } finally { physics.world.dispose(); }
  });

  it('lands on a raised platform instead of passing through it', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [{ id: 'platform', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(3), halfY: meters(.5), halfZ: meters(3) }, position: vec3(meters, 0, 0, 0) } }]);
      let player = { ...createInitialPlayer(), x: 0, y: 1, z: 0, grounded: false };
      for (let i = 0; i < 10; i++) {
        const result = movePlayer(physics, player, [0, -3, 0]);
        player = { ...player, ...result };
      }
      expect(player.grounded).toBe(true);
      expect(player.y).toBeGreaterThan(.89);
      expect(player.y).toBeLessThan(.95);
      const walking = movePlayer(physics, player, [3, 0, 0]);
      expect(walking.x).toBeCloseTo(3 * DT, 3);
    } finally { physics.world.dispose(); }
  });
  it('stops upward jetpack movement at a ceiling', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [{ id: 'ceiling', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(3), halfY: meters(.1), halfZ: meters(3) }, position: vec3(meters, 0, 2, 0) } }]);
      const result = movePlayer(physics, { ...createInitialPlayer(), x: 0, y: .4, z: 0, grounded: false }, [0, 30, 0]);
      expect(result.y).toBeLessThanOrEqual(.51);
      expect(result.y).toBeGreaterThanOrEqual(.4);
    } finally { physics.world.dispose(); }
  });

  // Regression for https://github.com/series-ai/venus/issues/4823 (fixed in 6.0.0-rc.8).
  it('carries a standing player by one tick of platform motion', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [{ id: 'moving-platform', body: { material: 'concrete', kind: 'dynamic', mass: kilograms(10), shape: { type: 'box', halfX: meters(3), halfY: meters(.5), halfZ: meters(3) }, position: vec3(meters, 0, 0, 0), linearVelocity: vec3(metersPerSecond, 3, 0, 0) } }]);
      const result = movePlayer(physics, { ...createInitialPlayer(), x: 0, y: .9, z: 0, grounded: true }, [0, 0, 0]);
      expect(result.grounded).toBe(true);
      expect(result.x).toBeCloseTo(3 * DT, 3);
    } finally { physics.world.dispose(); }
  });

});

describe('standing on voxel bodies', () => {
  const s2 = Math.SQRT1_2;
  /** Drops the body (upright or tipped over), lands the player on it, then walks forward. */
  function walkOffBody(orientation: { x: number; y: number; z: number; w: number }): { moved: number; grounded: boolean } {
    const sim = testSim(1);
    sim.edit((physics) => {
      const handle = physicsBodyHandle(physics, 'steel-case');
      physics.world.edit((edit) => edit.replaceBody(handle, { ...readBodyInput(physics, handle), position: vec3(meters, 2, FLOOR_Y + 2, 14), orientation, sleeping: false }));
    });
    for (let i = 0; i < 60; i += 1) sim.step([NEUTRAL_INPUT]);
    const crate = physicsStateBodyById(sim.state.world, 'steel-case')!;
    patchPlayer(sim, { x: crate.x, y: crate.y + 2.5, z: crate.z, vx: 0, vy: 0, vz: 0, grounded: false });
    let state = sim.state;
    for (let i = 0; i < 30; i += 1) state = sim.step([NEUTRAL_INPUT]);
    const landed = state.players[0]!;
    for (let i = 0; i < 20; i += 1) state = sim.step([{ ...NEUTRAL_INPUT, moveZ: 1 }]);
    const walked = state.players[0]!;
    return { moved: Math.hypot(walked.x - landed.x, walked.z - landed.z), grounded: landed.grounded };
  }

  it('walks off a body the player landed on, upright or tipped over', () => {
    // Box-shaped queries sat flush on the body's top face and blocked every step.
    for (const orientation of [{ x: 0, y: 0, z: 0, w: 1 }, { x: s2, y: 0, z: 0, w: s2 }]) {
      const result = walkOffBody(orientation);
      expect(result.grounded).toBe(true);
      expect(result.moved).toBeGreaterThan(1);
    }
  });
});

describe('stepping over low edges', () => {
  /** Walks the player head-on (or diagonally) at a box on the floor for one second. */
  function walkInto(kind: 'static' | 'dynamic', height: number, dir: readonly [number, number], thenBack = false, concrete = false): number {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      const obstacle = concrete ? makePhysicsBody({
        ...blockPreset(15, Math.round(height / 0.08), 15), id: 'box', label: 'Concrete Block', material: 'concrete',
        motion: kind === 'static' ? 'fixed' : 'dynamic', buoyancy: 0.05, anchorFaces: [], impactCooldownUntil: 0, heat: null,
      }, { position: [0, FLOOR_Y + height / 2, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] }) : {
        id: 'box', body: { material: 'concrete' as const, kind, shape: { type: 'box' as const, halfX: meters(0.6), halfY: meters(height / 2), halfZ: meters(0.6) },
        position: vec3(meters, 0, FLOOR_Y + height / 2, 0), ...(kind === 'dynamic' ? { mass: kilograms(0.5) } : {}) },
      };
      addPhysicsBodies(physics, [
        { id: 'floor', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(20), halfY: meters(0.1), halfZ: meters(20) }, position: vec3(meters, 0, FLOOR_Y - 0.1, 0) } },
        obstacle,
      ]);
      let player = { ...createInitialPlayer(), x: -1.5 * dir[0], y: FLOOR_Y + 0.41, z: -1.5 * dir[1], grounded: true };
      const start = { x: player.x, z: player.z };
      for (let tick = 0; tick < 30; tick += 1) {
        const result = movePlayer(physics, player, [dir[0] * 6, -3, dir[1] * 6]);
        player = { ...player, ...result };
      }
      if (!thenBack) return Math.hypot(player.x - start.x, player.z - start.z);
      const blocked = { x: player.x, z: player.z };
      for (let tick = 0; tick < 30; tick += 1) {
        const result = movePlayer(physics, player, [-dir[0] * 6, -3, -dir[1] * 6]);
        player = { ...player, ...result };
      }
      return Math.hypot(player.x - blocked.x, player.z - blocked.z);
    } finally { physics.world.dispose(); }
  }

  it('steps over low boxes and plates, head-on or at an angle, static or dynamic', () => {
    for (const kind of ['static', 'dynamic'] as const) {
      for (const height of [0.04, 0.08, 0.12, 0.2, 0.3, 0.48, 0.5]) {
        for (const dir of [[1, 0], [Math.SQRT1_2, Math.SQRT1_2]] as const) {
          expect(walkInto(kind, height, dir), `${kind} ${height} m ${dir}`).toBeGreaterThan(3);
        }
      }
    }
  });

  it('walks over a concrete voxel block from the prop builder', () => {
    for (const kind of ['static', 'dynamic'] as const) {
      for (const dir of [[1, 0], [Math.SQRT1_2, Math.SQRT1_2]] as const) {
        expect(walkInto(kind, 0.48, dir, false, true)).toBeGreaterThan(3);
      }
    }
  });

  it('does not climb a low edge when the ceiling blocks the lift', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [
        { id: 'floor', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(20), halfY: meters(0.1), halfZ: meters(20) }, position: vec3(meters, 0, FLOOR_Y - 0.1, 0) } },
        { id: 'step', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(0.6), halfY: meters(0.15), halfZ: meters(0.6) }, position: vec3(meters, 0, FLOOR_Y + 0.15, 0) } },
        { id: 'ceiling', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(3), halfY: meters(0.1), halfZ: meters(3) }, position: vec3(meters, 0, FLOOR_Y + 2.0, 0) } },
      ]);
      let player = { ...createInitialPlayer(), x: -1.5, y: FLOOR_Y + 0.41, z: 0, grounded: true };
      for (let tick = 0; tick < 30; tick += 1) player = { ...player, ...movePlayer(physics, player, [6, -3, 0]) };
      expect(player.x).toBeLessThan(-0.9);
      expect(player.y).toBeLessThan(FLOOR_Y + 0.45);
    } finally { physics.world.dispose(); }
  });

  it('keeps a blocked move inside the arena bounds', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [{ id: 'floor', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(30), halfY: meters(0.1), halfZ: meters(30) }, position: vec3(meters, 0, FLOOR_Y - 0.1, 0) } }]);
      const result = movePlayer(physics, { ...createInitialPlayer(), x: ARENA_EXTENT - 1.1, y: FLOOR_Y + 0.41, z: 0, grounded: true }, [6, -3, 0]);
      expect(result.x).toBeLessThanOrEqual(ARENA_EXTENT - 1);
    } finally { physics.world.dispose(); }
  });

  it('walks over a loose concrete slab in the full yard', () => {
    const sim = testSim(1);
    for (let tick = 0; tick < 60; tick += 1) sim.step([NEUTRAL_INPUT]);
    const slab = physicsStateBodyById(sim.state.world, 'block-bay')!;
    patchPlayer(sim, { x: slab.x - 2.2, y: FLOOR_Y + 0.41, z: slab.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    let highest = FLOOR_Y;
    for (let tick = 0; tick < 30; tick += 1) {
      const state = sim.step([{ ...NEUTRAL_INPUT, moveX: 1 }]);
      highest = Math.max(highest, state.players[0]!.y);
    }
    expect(sim.state.players[0]!.x).toBeGreaterThan(slab.x + 2);
    expect(highest).toBeGreaterThan(FLOOR_Y + 0.65);
  });

  it('walks on when the capsule already overlaps a low edge', () => {
    // A plate pushed against the player leaves the capsule's side inside its edge.
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [
        { id: 'floor', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(20), halfY: meters(0.1), halfZ: meters(20) }, position: vec3(meters, 0, FLOOR_Y - 0.1, 0) } },
        { id: 'plate', body: { material: 'concrete', kind: 'dynamic', mass: kilograms(0.5), shape: { type: 'box', halfX: meters(0.6), halfY: meters(0.04), halfZ: meters(0.44) }, position: vec3(meters, 0, FLOOR_Y + 0.04, 0) } },
      ]);
      // The pose from the yard: capsule center at the plate's edge, walking away from it.
      let player = { ...createInitialPlayer(), x: -0.15, y: FLOOR_Y + 0.41, z: -0.45, grounded: true };
      const start = { x: player.x, z: player.z };
      for (let tick = 0; tick < 30; tick += 1) player = { ...player, ...movePlayer(physics, player, [2.9, -3, -5.3]) };
      expect(Math.hypot(player.x - start.x, player.z - start.z)).toBeGreaterThan(2);
    } finally { physics.world.dispose(); }
  });

  it('is stopped by a taller edge without ending up inside it', () => {
    for (const height of [0.6, 0.8]) expect(walkInto('static', height, [1, 0]), `${height} m`).toBeLessThan(1.1);
    // A blocked player can still walk away.
    expect(walkInto('static', 0.6, [1, 0], true)).toBeGreaterThan(3);
  });
});

describe('tilted and tumbled dynamic crates', () => {
  it('stands smoothly on a 30-degree tilted dynamic crate without 15 Hz AABB bounce', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      const half = 0.5;
      const angle = Math.PI / 6; // 30 degrees (walkable)
      addPhysicsBodies(physics, [{
        id: 'tilted-crate',
        body: {
          material: 'wood', kind: 'dynamic', mass: kilograms(10),
          shape: { type: 'box', halfX: meters(half), halfY: meters(half), halfZ: meters(half) },
          position: vec3(meters, 0, 1.0, 0),
          orientation: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
        },
      }]);
      let player = { ...createInitialPlayer(), x: 0, y: 2.6, z: 0, vy: 0, grounded: false };
      for (let tick = 0; tick < 20; tick += 1) {
        const vy = Math.max(player.vy - PLAYER_GRAVITY * DT, -24);
        const res = movePlayer(physics, player, [0, vy, 0]);
        player = { ...player, x: res.x, y: res.y, z: res.z, vy: res.velocity[1], grounded: res.grounded };
      }
      expect(player.grounded).toBe(true);
      // Must rest on the actual tilted face, well below the rotated world AABB ceiling (1.0 + 0.683 + 0.4 = 2.083).
      const aabbCeilingY = 1.0 + half * (Math.cos(angle) + Math.sin(angle)) + PLAYER_RADIUS;
      expect(player.y).toBeLessThan(aabbCeilingY - 0.03);

      let flips = 0;
      let maxDeltaY = 0;
      for (let tick = 0; tick < 20; tick += 1) {
        const prev = player;
        const vy = Math.max(player.vy - PLAYER_GRAVITY * DT, -24);
        const res = movePlayer(physics, player, [0, vy, 0]);
        player = { ...player, x: res.x, y: res.y, z: res.z, vy: res.velocity[1], grounded: res.grounded };
        if (player.grounded !== prev.grounded) flips += 1;
        maxDeltaY = Math.max(maxDeltaY, Math.abs(player.y - prev.y));
      }
      expect(flips).toBe(0);
      expect(maxDeltaY).toBeLessThan(0.002);
    } finally { physics.world.dispose(); }
  });

  it('slides cleanly down a steep 55-degree tilted dynamic ramp instead of vibrating', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      const angle = (55 * Math.PI) / 180;
      addPhysicsBodies(physics, [
        { id: 'floor', body: { material: 'concrete', kind: 'static', shape: { type: 'box', halfX: meters(20), halfY: meters(0.1), halfZ: meters(20) }, position: vec3(meters, 0, FLOOR_Y - 0.1, 0) } },
        {
          id: 'steep-slab',
          body: {
            material: 'wood', kind: 'dynamic', mass: kilograms(10),
            shape: { type: 'box', halfX: meters(1.5), halfY: meters(0.15), halfZ: meters(1.5) },
            position: vec3(meters, 0, FLOOR_Y + 1.5, 0),
            orientation: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
          },
        },
      ]);
      let player = { ...createInitialPlayer(), x: 0, y: FLOOR_Y + 3.0, z: 0.25, vx: 0, vy: 0, vz: 0, grounded: false };
      let prevDy = 0;
      let oscillations = 0;
      for (let tick = 0; tick < 45; tick += 1) {
        const prev = player;
        const vy = Math.max(player.vy - PLAYER_GRAVITY * DT, -24);
        const res = movePlayer(physics, player, [player.vx, vy, player.vz]);
        player = { ...player, x: res.x, y: res.y, z: res.z, vx: res.velocity[0], vy: res.velocity[1], vz: res.velocity[2], grounded: res.grounded };
        const dy = player.y - prev.y;
        if (tick >= 10 && dy * prevDy < -1e-4) oscillations += 1;
        prevDy = dy;
      }
      expect(oscillations).toBe(0);
      expect(Math.abs(player.z - 0.25)).toBeGreaterThan(0.5);
    } finally { physics.world.dispose(); }
  });

  it('lands and walks on knocked-over storage crates without jitter or vertical snaps', () => {
    const sim = testSim(1);
    const cells = Array.from({ length: STORAGE.columns * STORAGE.rows }, (_, i) => ({
      col: i % STORAGE.columns, row: Math.floor(i / STORAGE.columns), tier: 0,
    }));
    let nextAttractions = sim.state.attractions;
    let nextBodies = [...sim.state.bodies];
    sim.edit((physics) => {
      const detached = detachStorageCells(physics, nextAttractions, nextBodies, cells, { wake: true });
      nextAttractions = detached.attractions;
      nextBodies = detached.bodies;
      for (let i = 0; i < 200; i += 1) {
        const id = `shipping-storage-${i}`;
        if (physics.bodyIds.has(id)) {
          setPhysicsBodyVelocity(physics, id, [((i % 7) - 3) * 1.5 / TICK_RATE, 2 / TICK_RATE, 9 / TICK_RATE]);
        }
      }
    });
    patchState(sim, (state) => ({ ...state, attractions: nextAttractions, bodies: nextBodies }));
    for (let tick = 0; tick < 90; tick += 1) sim.step([NEUTRAL_INPUT]);

    const tilted = sim.state.bodies
      .filter((b) => b.storageBay === 'storage')
      .map((b) => physicsStateBodyById(sim.state.world, b.id)!)
      .filter((p) => p && p.y > FLOOR_Y + 0.6 && p.y < FLOOR_Y + 5.0 && Math.abs(p.orientation.x) + Math.abs(p.orientation.z) > 0.15)
      .sort((a, b) => b.y - a.y);
    expect(tilted.length).toBeGreaterThan(0);

    for (const idx of [0, Math.floor(tilted.length * 0.25), Math.floor(tilted.length * 0.5)]) {
      const target = tilted[idx]!;
      patchPlayer(sim, { x: target.x, y: target.y + 1.5, z: target.z, vx: 0, vy: 0, vz: 0, grounded: false });
      let prev = sim.state.players[0]!;
      let prevDx = 0;
      let prevDy = 0;
      let prevDz = 0;
      let oscillations = 0;
      let groundedFlips = 0;
      for (let tick = 0; tick < 45; tick += 1) {
        const input = tick >= 30 ? { ...NEUTRAL_INPUT, moveZ: 1 } : NEUTRAL_INPUT;
        const p = sim.step([input]).players[0]!;
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        const dz = p.z - prev.z;
        if (tick >= 14) {
          if (dx * prevDx + dy * prevDy + dz * prevDz < -5e-4) oscillations += 1;
          if (p.grounded !== prev.grounded) groundedFlips += 1;
        }
        prevDx = dx;
        prevDy = dy;
        prevDz = dz;
        prev = p;
      }
      expect(oscillations, `spot ${idx} oscillations`).toBeLessThanOrEqual(1);
      expect(groundedFlips, `spot ${idx} grounded flips`).toBeLessThanOrEqual(4);
    }
  });

  it('never pushes the player under the floor when a stack of heavy crates falls directly on them', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    try {
      addPhysicsBodies(physics, [
        {
          id: 'floor',
          body: {
            material: 'concrete',
            kind: 'static',
            shape: { type: 'box', halfX: meters(26), halfY: meters(0.1), halfZ: meters(26) },
            position: vec3(meters, 0, FLOOR_Y - 0.1, 0),
          },
        },
        ...[0, 1, 2].map((i) => ({
          id: `falling-crate-${i}`,
          body: {
            material: 'wood' as const,
            kind: 'dynamic' as const,
            mass: kilograms(40),
            shape: { type: 'box' as const, halfX: meters(0.48), halfY: meters(0.48), halfZ: meters(0.48) },
            position: vec3(meters, 0.02 * i, FLOOR_Y + 2.4 + i * 1.0, 0),
          },
        })),
      ]);

      let player = { ...createInitialPlayer(), x: 0, y: FLOOR_Y + PLAYER_RADIUS, z: 0, vx: 0, vy: 0, vz: 0, grounded: true };
      for (let tick = 0; tick < 60; tick += 1) {
        physics.world.step();
        const vy = Math.max(player.vy - PLAYER_GRAVITY * DT, -24);
        const res = movePlayer(physics, player, [player.vx, vy, player.vz]);
        player = { ...player, x: res.x, y: res.y, z: res.z, vx: res.velocity[0], vy: res.velocity[1], vz: res.velocity[2], grounded: res.grounded };
        expect(player.y, `tick ${tick}`).toBeGreaterThanOrEqual(FLOOR_Y + PLAYER_RADIUS - 0.02);
      }
      // Player should slide laterally clear of the crate stack rather than sinking under the world.
      expect(Math.hypot(player.x, player.z)).toBeGreaterThan(0.5);
    } finally { physics.world.dispose(); }
  });

  it('never pushes the player through an elevated static platform or wall under a falling crate stack', () => {
    const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
    const platformTop = FLOOR_Y + 2.0;
    try {
      addPhysicsBodies(physics, [
        {
          id: 'floor',
          body: {
            material: 'concrete',
            kind: 'static',
            shape: { type: 'box', halfX: meters(26), halfY: meters(0.1), halfZ: meters(26) },
            position: vec3(meters, 0, FLOOR_Y - 0.1, 0),
          },
        },
        {
          id: 'platform',
          body: {
            material: 'concrete',
            kind: 'static',
            shape: { type: 'box', halfX: meters(3), halfY: meters(0.1), halfZ: meters(3) },
            position: vec3(meters, 0, platformTop - 0.1, 0),
          },
        },
        {
          id: 'wall',
          body: {
            material: 'concrete',
            kind: 'static',
            shape: { type: 'box', halfX: meters(0.2), halfY: meters(3), halfZ: meters(3) },
            position: vec3(meters, 0.7, platformTop + 1.5, 0),
          },
        },
        ...[0, 1].map((i) => ({
          id: `platform-crate-${i}`,
          body: {
            material: 'wood' as const,
            kind: 'dynamic' as const,
            mass: kilograms(35),
            shape: { type: 'box' as const, halfX: meters(0.48), halfY: meters(0.48), halfZ: meters(0.48) },
            position: vec3(meters, 0, platformTop + 2.2 + i * 1.0, 0),
          },
        })),
      ]);

      let player = { ...createInitialPlayer(), x: 0, y: platformTop + PLAYER_RADIUS, z: 0, vx: 0, vy: 0, vz: 0, grounded: true };
      for (let tick = 0; tick < 45; tick += 1) {
        physics.world.step();
        const vy = Math.max(player.vy - PLAYER_GRAVITY * DT, -24);
        const res = movePlayer(physics, player, [player.vx, vy, player.vz]);
        player = { ...player, x: res.x, y: res.y, z: res.z, vx: res.velocity[0], vy: res.velocity[1], vz: res.velocity[2], grounded: res.grounded };
        expect(player.y, `tick ${tick} above platform`).toBeGreaterThanOrEqual(platformTop + PLAYER_RADIUS - 0.02);
        // Must not be pushed through the static wall at x = 0.7 (halfX = 0.2 -> inner face x = 0.5).
        expect(player.x, `tick ${tick} inside wall`).toBeLessThan(0.5);
      }
    } finally { physics.world.dispose(); }
  });
});
