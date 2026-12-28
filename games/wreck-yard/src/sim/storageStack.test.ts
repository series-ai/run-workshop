import { describe, expect, it } from 'vitest';
import { STORAGE } from './attractions';
import { FLOOR_Y, PLAYER_EYE_OFFSET, PLAYER_RADIUS, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, TOOL } from './input';
import { sub, type Vec3 } from './math';
import { physicsBodyHandle, physicsStateBodyById, setPhysicsBodyVelocity } from './physics';
import {
  fusedStorageCrateCount,
  isStorageCrateFused,
  STORAGE_CRATE_SPAWNS,
  STORAGE_STACK_ID,
  storageColumnIndex,
  storageCrateIndex,
} from './storageStack';
import { aimFrom, patchPlayer, patchState, replacePhysicsPose, testSim } from './testSim';

describe('fused lazy-detach storage stack', () => {
  it('starts with 400 fused crates in one static compound and detaches only the targeted column on grab', () => {
    const sim = testSim(1);
    expect(fusedStorageCrateCount(sim.state.attractions.storageHeights)).toBe(400);
    expect(sim.state.bodies.filter((b) => b.storageBay === 'storage')).toHaveLength(0);
    expect(physicsStateBodyById(sim.state.world, STORAGE_STACK_ID)).toBeDefined();

    // Grab the front-row tier-5 crate in column (3, 4): tiers 5..9 (5 crates) detach; tiers 0..4 stay fused.
    const col = 3;
    const row = STORAGE.rows - 1;
    const tier = 5;
    const target = STORAGE_CRATE_SPAWNS[storageCrateIndex(col, row, tier)]!;
    const eye: Vec3 = [target.position[0], target.position[1], target.position[2] + 2.2];
    patchPlayer(sim, { x: eye[0], y: eye[1] - PLAYER_EYE_OFFSET, z: eye[2], vx: 0, vy: 0, vz: 0, grounded: false });
    const afterGrab = sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true, ...aimFrom(eye, [0, 0, -1]) }]);

    expect(afterGrab.players[0]!.feedback?.result).toBe('grab');
    expect(afterGrab.players[0]!.grab?.bodyId).toBe(target.body.id);
    expect(afterGrab.attractions.storageHeights[storageColumnIndex(col, row)]).toBe(5);
    expect(fusedStorageCrateCount(afterGrab.attractions.storageHeights)).toBe(395);
    expect(afterGrab.bodies.filter((b) => b.storageBay === 'storage')).toHaveLength(5);
    expect(isStorageCrateFused(afterGrab.attractions.storageHeights, STORAGE_CRATE_SPAWNS[storageCrateIndex(col, row, 4)]!.body.id)).toBe(true);
    expect(isStorageCrateFused(afterGrab.attractions.storageHeights, target.body.id)).toBe(false);
    // Neighboring column stays completely untouched and fused.
    expect(afterGrab.attractions.storageHeights[storageColumnIndex(col + 1, row)]).toBe(10);
  });

  it('detaches and smashes a fused crate in a single hammer swing', () => {
    const sim = testSim(1);
    const col = 2;
    const row = STORAGE.rows - 1;
    const target = STORAGE_CRATE_SPAWNS[storageCrateIndex(col, row, 0)]!;
    const eye: Vec3 = [target.position[0], FLOOR_Y + PLAYER_RADIUS + PLAYER_EYE_OFFSET, target.position[2] + 1.5];
    patchPlayer(sim, { x: eye[0], y: FLOOR_Y + PLAYER_RADIUS, z: eye[2], vx: 0, vy: 0, vz: 0, grounded: true });
    const after = sim.step([{ ...NEUTRAL_INPUT, tool: TOOL.hammer, pressed: true, ...aimFrom(eye, sub(target.position, eye)) }]);

    expect(after.players[0]!.feedback?.result).toBe('bash');
    expect(after.attractions.storageHeights[storageColumnIndex(col, row)]).toBe(0);
    expect(after.contraptions.crateBreaks.some((entry) => entry.crateId === target.body.id)).toBe(true);
    expect(after.bodies.filter((b) => b.id.startsWith(`${target.body.id}-p`))).toHaveLength(7);
  });

  it('detaches fused columns when struck hard by a flying prop and round-trips cleanly through snapshots', () => {
    const sim = testSim(1);
    const front = STORAGE_CRATE_SPAWNS[storageCrateIndex(4, STORAGE.rows - 1, 1)]!;
    sim.edit((physics) => {
      replacePhysicsPose(physics, 'ballast-box', { x: front.position[0], y: front.position[1], z: front.position[2] + 1.8 });
      setPhysicsBodyVelocity(physics, 'ballast-box', [0, 0, -18 / TICK_RATE]);
    });
    for (let i = 0; i < 20; i += 1) sim.step([NEUTRAL_INPUT]);

    expect(fusedStorageCrateCount(sim.state.attractions.storageHeights)).toBeLessThan(400);
    expect(sim.state.bodies.filter((b) => b.storageBay === 'storage').length).toBeGreaterThan(0);

    // Snapshot & restore must preserve exact storageHeights and replay identically.
    const save = sim.save();
    try {
      const snap = sim.snapshot(save);
      const expectedCommitment = sim.commitment(save);
      const restored = testSim(1);
      restored.restoreSnapshot(snap);
      expect(restored.state.attractions.storageHeights).toEqual(sim.state.attractions.storageHeights);
      const rSave = restored.save();
      try {
        expect(restored.commitment(rSave)).toEqual(expectedCommitment);
      } finally {
        restored.release(rSave);
      }
      restored.dispose();
    } finally {
      sim.release(save);
    }
  });

  it('detaches fused crates inside a fuel drum blast radius before applying blast impulses', () => {
    const sim = testSim(1);
    const front = STORAGE_CRATE_SPAWNS[storageCrateIndex(3, STORAGE.rows - 1, 0)]!;
    const drumId = sim.state.contraptions.drums[0]!.bodyId;
    sim.edit((physics) => {
      replacePhysicsPose(physics, drumId, { x: front.position[0], y: FLOOR_Y + 0.7, z: front.position[2] + 1.0, vx: 0, vy: 0, vz: 0 });
      physics.world.wakeBody(physicsBodyHandle(physics, drumId));
    });
    patchState(sim, (state) => ({
      ...state,
      contraptions: {
        ...state.contraptions,
        drums: state.contraptions.drums.map((d) => (d.bodyId === drumId ? { ...d, damage: 100, detonateAt: state.frame + 1 } : d)),
      },
    }));
    const after = sim.step([NEUTRAL_INPUT]);
    expect(after.stats.explosions).toBe(1);
    expect(fusedStorageCrateCount(after.attractions.storageHeights)).toBeLessThan(350);
    expect(after.contraptions.crateBreaks.length).toBeGreaterThan(0);

    const top = STORAGE_CRATE_SPAWNS[storageCrateIndex(3, STORAGE.rows - 1, STORAGE.tiers - 1)]!;
    expect(physicsStateBodyById(after.world, top.body.id)).toBeUndefined();
    const save = sim.save();
    try {
      const restored = testSim();
      restored.restoreSnapshot(sim.snapshot(save));
      for (let tick = 0; tick < 8; tick += 1) {
        sim.step([NEUTRAL_INPUT]);
        restored.step([NEUTRAL_INPUT]);
      }
      expect(physicsStateBodyById(sim.state.world, top.body.id)).toBeDefined();
      expect(restored.state).toEqual(sim.state);
    } finally {
      sim.release(save);
    }
  });

  it('maintains exact 400-cell accounting across a second blast during pending release and restores cleanly', () => {
    const sim = testSim(1);
    const frontLeft = STORAGE_CRATE_SPAWNS[storageCrateIndex(1, STORAGE.rows - 1, 0)]!;
    const frontRight = STORAGE_CRATE_SPAWNS[storageCrateIndex(6, STORAGE.rows - 1, 0)]!;
    const drum1 = sim.state.contraptions.drums[0]!.bodyId;
    const drum2 = sim.state.contraptions.drums[1]!.bodyId;
    sim.edit((physics) => {
      replacePhysicsPose(physics, drum1, { x: frontLeft.position[0], y: FLOOR_Y + 0.7, z: frontLeft.position[2] + 1.0, vx: 0, vy: 0, vz: 0 });
      replacePhysicsPose(physics, drum2, { x: frontRight.position[0], y: FLOOR_Y + 4.5, z: frontRight.position[2] + 1.0, vx: 0, vy: 0, vz: 0 });
    });
    patchState(sim, (state) => ({
      ...state,
      contraptions: {
        ...state.contraptions,
        drums: state.contraptions.drums.map((d) =>
          d.bodyId === drum1 ? { ...d, damage: 100, detonateAt: state.frame + 1 }
            : d.bodyId === drum2 ? { ...d, damage: 100, detonateAt: state.frame + 3 }
              : d),
      },
    }));

    const checkAccounting = () => {
      const pending = sim.state.attractions.pendingStorageCrates ?? [];
      // Pending indices are unique, strictly sorted, and disjoint from fused and live cells.
      for (let i = 1; i < pending.length; i += 1) expect(pending[i]!).toBeGreaterThan(pending[i - 1]!);
      const liveStorageWholeOrShellParents = new Set<string>();
      for (const body of sim.state.bodies) {
        if (body.storageBay !== 'storage') continue;
        const base = body.id.replace(/-p\d+.*$/, '');
        liveStorageWholeOrShellParents.add(base);
      }
      const fusedIds = new Set<string>();
      for (const spawn of STORAGE_CRATE_SPAWNS) {
        if (isStorageCrateFused(sim.state.attractions.storageHeights, spawn.body.id)) fusedIds.add(spawn.body.id);
      }
      for (const index of pending) {
        const id = STORAGE_CRATE_SPAWNS[index]!.body.id;
        expect(fusedIds.has(id)).toBe(false);
        expect(liveStorageWholeOrShellParents.has(id)).toBe(false);
      }
      expect(fusedIds.size + pending.length + liveStorageWholeOrShellParents.size).toBe(STORAGE.count);
    };

    sim.step([NEUTRAL_INPUT]);
    expect(sim.state.stats.explosions).toBe(1);
    expect((sim.state.attractions.pendingStorageCrates ?? []).length).toBeGreaterThan(0);
    checkAccounting();

    // Release one pending tick, then detonate drum2 while pending cells still remain.
    sim.step([NEUTRAL_INPUT]);
    checkAccounting();
    sim.step([NEUTRAL_INPUT]);
    expect(sim.state.stats.explosions).toBe(2);
    checkAccounting();

    // Save mid-release, restore, and step until all pending cells finish releasing.
    const save = sim.save();
    try {
      const restored = testSim(1);
      restored.restoreSnapshot(sim.snapshot(save));
      for (let tick = 0; tick < 12; tick += 1) {
        sim.step([NEUTRAL_INPUT]);
        restored.step([NEUTRAL_INPUT]);
        checkAccounting();
      }
      expect(sim.state.attractions.pendingStorageCrates ?? []).toEqual([]);
      expect(restored.state).toEqual(sim.state);
    } finally {
      sim.release(save);
    }
  });
});
