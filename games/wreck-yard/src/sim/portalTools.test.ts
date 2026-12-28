import { describe, expect, it } from 'vitest';
import { meters } from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, PLAYER_EYE_OFFSET, PLAYER_RADIUS } from './constants';
import { LIGHT_FACES } from './crateArt';
import { NEUTRAL_INPUT, TOOL, type YardInput } from './input';
import { addPhysicsBodies, makePhysicsBody, physicsBodyById, physicsStateBodyById, } from './physics';
import { RETURNS_PAIR, throughPortal } from './returns';
import type { YardBody } from './state';
import { replacePhysicsPose, aimFrom, patchPlayer, patchState, testSim, type FixtureInput, type YardFixture } from './testSim';
import type { Vec3 } from './math';

const TARGET = 'portal-tool-target';
type Side = 'A' | 'B';
type Placement = 'linked' | 'behind' | 'before' | 'outside';

function fixture(side: Side, placement: Placement, face: 'front' | 'back' = 'front') {
  const sim = testSim();
  const entry = side === 'A' ? RETURNS_PAIR.portalA : RETURNS_PAIR.portalB;
  const exit = side === 'A' ? RETURNS_PAIR.portalB : RETURNS_PAIR.portalA;
  const direction = (side === 'A' ? 1 : -1) * (face === 'front' ? 1 : -1);
  const xOffset = placement === 'outside' ? -3.3 : 0;
  const eyeY = FLOOR_Y + PLAYER_RADIUS + PLAYER_EYE_OFFSET;
  const origin: Vec3 = [entry.position.x + xOffset, eyeY, entry.position.z - direction * 2.7];
  const position: Vec3 = placement === 'linked'
    ? [exit.position.x, eyeY, exit.position.z + direction * .8]
    : [entry.position.x + xOffset, eyeY, entry.position.z + direction * (placement === 'before' ? -1.3 : .8)];
  const body: YardBody = { id: TARGET, label: 'Portal tool target', material: 'wood',
    dims: { x: 12, y: 12, z: 12 }, voxels: new Uint8Array(12 ** 3).fill(2),
    motion: 'dynamic', buoyancy: .2, anchorFaces: [], impactCooldownUntil: 0, heat: null,
    renderModel: 'shipping-crate', storageBay: 'returns', crateFaces: LIGHT_FACES };
  sim.edit(physics => addPhysicsBodies(physics, [makePhysicsBody(body, {
    position, rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
  })]));
  patchState(sim, state => ({ ...state, bodies: [...state.bodies, body] }));
  patchPlayer(sim, { x: origin[0], y: origin[1] - PLAYER_EYE_OFFSET, z: origin[2],
    vx: 0, vy: 0, vz: 0, grounded: true });
  const input: YardInput = { ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true,
    ...aimFrom(origin, [0, 0, direction]) };
  return { sim, body, entry, direction, origin, position, input };
}

function blockedHoldWithoutImpulse(sim: YardFixture, input: YardInput): void {
  const save = sim.save();
  try {
    sim.step([input]);
    const actual = physicsBodyById(sim.physics, TARGET)!;
    expect(sim.state.players[0]!.grab).toBeNull();
    expect(sim.state.players[0]!.feedback?.result).toBe('blocked');
    expect(sim.state.stats.throws).toBe(save.state.stats.throws);
    sim.restore(save);
    sim.step([{ ...input, drop: true }]);
    const control = physicsBodyById(sim.physics, TARGET)!;
    for (const field of ['vx', 'vy', 'vz', 'x', 'y', 'z'] as const) expect(actual[field], field).toBeCloseTo(control[field], 8);
  } finally { sim.release(save); }
}

describe('tool rays at open portal apertures', () => {
  it('blocks a grab through A toward its real linked target', () => {
    const { sim, origin, direction, input } = fixture('A', 'linked');
    const linked = sim.physics.world.raycast({ x: meters(origin[0]), y: meters(origin[1]), z: meters(origin[2]),
      dx: 0, dy: 0, dz: direction, maxDistance: meters(8), maxPortalDepth: 1 });
    expect(linked[0]?.bodyKey).toContain(TARGET);
    sim.step([input]);
    expect(sim.state.players[0]!.grab).toBeNull();
    expect(sim.state.players[0]!.feedback?.result).toBe('blocked');
    expect(sim.state.stats.throws).toBe(0);
    expect(physicsBodyById(sim.physics, TARGET)!.vz).toBe(0);
  });

  for (const side of ['A', 'B'] as const) {
    for (const [placement, face] of [['linked', 'front'], ['behind', 'front'], ['behind', 'back']] as const) {
      it.each(['grab', 'punt', 'torch'] as const)(`blocks %s at ${side} ${face}, target=${placement}`, action => {
        const { sim, body, entry, origin, direction, input } = fixture(side, placement, face);
        const hits = sim.physics.world.raycast({ x: meters(origin[0]), y: meters(origin[1]), z: meters(origin[2]),
          dx: 0, dy: 0, dz: direction, maxDistance: meters(8), maxPortalDepth: placement === 'linked' ? 1 : 0 });
        expect(hits[0]?.bodyKey).toContain(TARGET);
        const fire = { ...input, tool: action === 'torch' ? TOOL.torch : TOOL.hand,
          pressed: action !== 'punt', secondary: action === 'punt' };
        for (let tick = 0; tick < (action === 'torch' ? 3 : 1); tick++) sim.step([fire]);
        const player = sim.state.players[0]!;
        expect(player.grab).toBeNull();
        expect(sim.state.stats.throws).toBe(0);
        expect(sim.state.stats.torchCuts).toBe(0);
        const remaining = sim.state.bodies.find(candidate => candidate.id === TARGET)!;
        expect(remaining.voxels).toEqual(body.voxels);
        expect(remaining.heat).toBeNull();
        expect(player.feedback?.point[2]).toBeCloseTo(entry.position.z, 5);
        if (action !== 'torch') expect(player.feedback?.result).toBe('blocked');
        expect(Math.abs(physicsBodyById(sim.physics, TARGET)!.vz)).toBeLessThan(.001);
      });
    }

    for (const placement of ['before', 'outside'] as const) {
      it.each(['grab', 'punt', 'torch'] as const)(`keeps %s usable ${placement} ${side}`, action => {
        const { sim, input } = fixture(side, placement);
        const fire = { ...input, tool: action === 'torch' ? TOOL.torch : TOOL.hand,
          pressed: action !== 'punt', secondary: action === 'punt' };
        for (let tick = 0; tick < (action === 'torch' ? 3 : 1); tick++) sim.step([fire]);
        if (action === 'grab') expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
        else if (action === 'punt') expect(sim.state.stats.throws).toBe(1);
        else expect(sim.state.stats.torchCuts).toBe(1);
      });
    }

    it.each(['held', 'released', 'secondary'] as const)(`drops a held body beyond ${side} without a %s impulse`, action => {
      const { sim, entry, direction, origin, input } = fixture(side, 'before');
      sim.step([input]);
      expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
      sim.edit(physics => replacePhysicsPose(physics, TARGET, {
        x: entry.position.x, y: origin[1], z: entry.position.z + direction * .8,
        vx: .04, vy: 0, vz: direction * .1,
      }));
      const save = sim.save();
      try {
        const beforeThrows = sim.state.stats.throws;
        sim.step([{ ...input, pressed: action !== 'released', secondary: action === 'secondary' }]);
        const player = sim.state.players[0]!;
        const actual = physicsBodyById(sim.physics, TARGET)!;
        const throws = sim.state.stats.throws;
        sim.restore(save);
        sim.step([{ ...input, drop: true }]);
        const control = physicsBodyById(sim.physics, TARGET)!;
        expect(player.grab).toBeNull();
        expect(player.feedback?.result).toBe('blocked');
        expect(throws).toBe(beforeThrows);
        for (const field of ['vx', 'vy', 'vz', 'x', 'y', 'z'] as const) expect(actual[field], field).toBeCloseTo(control[field], 8);
      } finally { sim.release(save); }
    });

    it(`carries a held body through ${side} and back when the hold point crosses`, () => {
      const { sim, origin, direction, input } = fixture(side, 'before');
      const exit = side === 'A' ? RETURNS_PAIR.portalB : RETURNS_PAIR.portalA;
      sim.step([input]);
      const grab = sim.state.players[0]!.grab!;
      expect(grab.bodyId).toBe(TARGET);
      expect(grab.portal).toBeNull();
      patchPlayer(sim, { grab: { ...grab, distance: 4 } });
      let tick = 0;
      for (; tick < 90 && sim.state.players[0]!.grab?.portal === null; tick++) sim.step([input]);
      const carried = sim.state.players[0]!.grab;
      expect(carried?.bodyId).toBe(TARGET);
      expect(carried?.portal).toBe(side);
      expect(sim.state.players[0]!.feedback?.result).not.toBe('blocked');
      for (let settle = 0; settle < 90; settle++) sim.step([input]);
      const held = physicsBodyById(sim.physics, TARGET)!;
      const expected = throughPortal([origin[0], origin[1], origin[2] + direction * 4], side);
      expect(sim.state.players[0]!.grab?.portal).toBe(side);
      expect(Math.hypot(held.x - expected[0], held.z - expected[2])).toBeLessThan(.25);
      expect((held.z - exit.position.z) * direction).toBeGreaterThan(0);
      expect(sim.state.stats.throws).toBe(0);

      patchPlayer(sim, { grab: { ...sim.state.players[0]!.grab!, distance: 2 } });
      for (tick = 0; tick < 90 && sim.state.players[0]!.grab?.portal !== null; tick++) sim.step([input]);
      expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
      expect(sim.state.players[0]!.grab?.portal).toBeNull();
      expect((physicsBodyById(sim.physics, TARGET)!.z - origin[2]) * direction).toBeGreaterThan(0);
    });

    it(`keeps the hold after a native crossing ${side} and replays it`, () => {
      const { sim, entry, direction, origin, input } = fixture(side, 'before');
      const exit = side === 'A' ? RETURNS_PAIR.portalB : RETURNS_PAIR.portalA;
      sim.step([input]);
      expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
      patchPlayer(sim, { grab: { ...sim.state.players[0]!.grab!, distance: 3.5 } });
      sim.edit(physics => replacePhysicsPose(physics, TARGET, {
        x: entry.position.x, y: origin[1], z: entry.position.z - direction * .6,
        vx: 0, vy: 0, vz: direction * 2,
      }));
      const before = sim.state.players[0]!.grab!;
      const counter = physicsStateBodyById(sim.state.world, TARGET)!.teleportCounter!;
      const saved = sim.save();
      try {
        const cross = () => {
          sim.step([input]);
          const body = physicsBodyById(sim.physics, TARGET)!;
          expect(sim.physics.world.latest().portalCrossings?.some(row => row.bodyId === sim.physics.bodyIds.get(TARGET))).toBe(true);
          expect(physicsStateBodyById(sim.state.world, TARGET)!.teleportCounter).toBe(counter + 1);
          expect(body.x).toBeCloseTo(exit.position.x, 1);
          const grab = sim.state.players[0]!.grab!;
          expect(grab.bodyId).toBe(TARGET);
          expect(grab.portal).toBe(side);
          // The hold point moves with the body to the linked end.
          expect(Math.abs(grab.target[2] - exit.position.z)).toBeLessThan(3);
          expect(Math.abs(grab.target[2] - before.target[2])).toBeGreaterThan(30);
          expect(sim.state.stats.throws).toBe(0);
          return { body, player: sim.state.players[0], digest: sim.physics.world.digest() };
        };
        const expected = cross();
        sim.restore(saved);
        expect(cross()).toEqual(expected);
      } finally { sim.release(saved); }
    });

    it(`keeps the hold while the player walks through ${side} behind the body`, () => {
      const { sim, input } = fixture(side, 'before');
      sim.step([input]);
      expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
      // Without a test eye, the player walks instead of staying at a fixed eye point.
      const { testEye: _eye, ...aim } = input as FixtureInput;
      const walk = { ...aim, moveZ: 1 };
      const teleports = sim.state.players[0]!.portalTeleports;
      let sawRoute = false;
      for (let tick = 0; tick < 150 && sim.state.players[0]!.portalTeleports === teleports; tick++) {
        sim.step([walk]);
        expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
        sawRoute ||= sim.state.players[0]!.grab?.portal === side;
      }
      expect(sim.state.players[0]!.portalTeleports).toBe(teleports + 1);
      expect(sawRoute).toBe(true);
      const player = sim.state.players[0]!;
      expect(player.grab?.bodyId).toBe(TARGET);
      expect(player.grab?.portal).toBeNull();
      expect(player.feedback?.result).not.toBe('blocked');
    });

    it(`drops a routed hold when its hold point passes beside ${side}`, () => {
      const { sim, input, origin, direction } = fixture(side, 'before');
      sim.step([input]);
      patchPlayer(sim, { grab: { ...sim.state.players[0]!.grab!, distance: 4 } });
      for (let tick = 0; tick < 90 && sim.state.players[0]!.grab?.portal === null; tick++) sim.step([input]);
      expect(sim.state.players[0]!.grab?.portal).toBe(side);
      // The aim crosses the entry plane 3.24 m to the side, outside the 2.5 m half width.
      patchPlayer(sim, { grab: { ...sim.state.players[0]!.grab!, distance: 6 } });
      blockedHoldWithoutImpulse(sim, { ...input, ...aimFrom(origin, [1.2, 0, direction]) });
    });

    it(`drops a routed hold without an impulse when ${side} closes`, () => {
      const { sim, input } = fixture(side, 'before');
      sim.step([input]);
      patchPlayer(sim, { grab: { ...sim.state.players[0]!.grab!, distance: 4 } });
      for (let tick = 0; tick < 90 && sim.state.players[0]!.grab?.portal === null; tick++) sim.step([input]);
      expect(sim.state.players[0]!.grab?.portal).toBe(side);
      sim.edit(physics => physics.world.edit(ops => ops.setPortalOpen({ id: RETURNS_PAIR.id }, false)));
      // The blocked cue shows at the player's entry end, not at the remote body.
      const entry = side === 'A' ? RETURNS_PAIR.portalA : RETURNS_PAIR.portalB;
      const save = sim.save();
      try {
        sim.step([input]);
        expect(sim.state.players[0]!.grab).toBeNull();
        expect(sim.state.players[0]!.feedback?.result).toBe('blocked');
        expect(sim.state.players[0]!.feedback?.point[2]).toBeCloseTo(entry.position.z, 5);
      } finally {
        sim.restore(save);
        sim.release(save);
      }
      blockedHoldWithoutImpulse(sim, input);
    });

    it(`keeps ordinary grab rays usable when ${side} is closed`, () => {
      const { sim, input } = fixture(side, 'behind');
      sim.edit(physics => physics.world.edit(ops => ops.setPortalOpen({ id: RETURNS_PAIR.id }, false)));
      sim.step([input]);
      expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
    });

    it(`keeps a grab ray parallel to ${side} usable`, () => {
      const { sim, input, position } = fixture(side, 'before');
      const from: Vec3 = [position[0] - 2, position[1], position[2]];
      patchPlayer(sim, { x: from[0], z: from[2] });
      sim.step([{ ...input, ...aimFrom(from, [1, 0, 0]) }]);
      expect(sim.state.players[0]!.grab?.bodyId).toBe(TARGET);
    });
  }
});
