import { describe, expect, it } from 'vitest';
import { decodeVoxelRuns, encodeVoxelRuns } from './codec';
import { NEUTRAL_INPUT, TOOL } from './input';
import { aimFrom, decodeFixtureGame, fixtureGameBytes, patchPlayer, testSim, type YardFixture, type FixtureSnapshot } from './testSim';

/** The bytes of the sim's current state and world. */
function encodeLive(sim: YardFixture): FixtureSnapshot {
  const save = sim.save();
  try {
    return sim.snapshot(save);
  } finally {
    sim.release(save);
  }
}

describe('voxel runs', () => {
  it('round trips empty, uniform, mixed, and long runs', () => {
    const cases = [
      new Uint8Array(0),
      new Uint8Array(5).fill(7),
      Uint8Array.from([0, 1, 1, 2, 0, 0, 0, 255]),
      new Uint8Array(70_000).fill(3),
    ];
    for (const voxels of cases) expect(decodeVoxelRuns(encodeVoxelRuns(voxels), voxels.length)).toEqual(voxels);
    expect(encodeVoxelRuns(new Uint8Array(200).fill(9))).toEqual(Uint8Array.from([0xc8, 0x01, 9]));
  });

  it('rejects runs that do not fill the grid exactly', () => {
    expect(() => decodeVoxelRuns(Uint8Array.from([4, 1]), 5)).toThrow('WRECK_YARD_STATE_BYTES_INVALID');
    expect(() => decodeVoxelRuns(Uint8Array.from([6, 1]), 5)).toThrow('WRECK_YARD_STATE_BYTES_INVALID');
    expect(() => decodeVoxelRuns(Uint8Array.from([0x80, 1]), 5)).toThrow('WRECK_YARD_STATE_BYTES_INVALID');
  });
});

describe('state codec', () => {
  it('decodes the header with the canonical decoder, so -0 stays a number', () => {
    const sim = testSim(1);
    const state = sim.state;
    const negativeZero = { ...state, players: state.players.map((player) => ({ ...player, vx: -0 })) };
    expect(Object.is(decodeFixtureGame(state.frame, fixtureGameBytes(negativeZero)).players[0]!.vx, -0)).toBe(true);
  });

  it('keeps the game sections small enough to checksum and send to late joiners', () => {
    const sim = testSim(4);
    const bytes = fixtureGameBytes(sim.state).reduce((size, part) => size + part.length, 0);
    expect(bytes).toBeLessThan(400_000);
  });

  it('round trips the initial state byte for byte', () => {
    const sim = testSim(2);
    const save = sim.save();
    const state = save.state;
    const bytes = sim.snapshot(save);
    const decoded = sim.importSnapshot(bytes);
    try {
      expect(decoded.state.frame).toBe(0);
      expect(decoded.state.bodies.map((b) => b.id)).toEqual(state.bodies.map((b) => b.id));
      expect(decoded.state.bodies[0]!.voxels).toBeInstanceOf(Uint8Array);
      expect(sim.snapshot(decoded)).toEqual(bytes);
    } finally {
      sim.release(decoded);
      sim.release(save);
    }
  });

  it('round trips a state after cuts and grabs', () => {
    const sim = testSim(2);
    const torch = { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimFrom([2.4, 4, 0.97], [0, -3, -0.42]) };
    for (let i = 0; i < 12; i += 1) sim.step([torch, NEUTRAL_INPUT]);
    const save = sim.save();
    const bytes = sim.snapshot(save);
    const decoded = sim.importSnapshot(bytes);
    try {
      expect(sim.state.stats.torchCuts).toBeGreaterThan(0);
      expect(sim.snapshot(decoded)).toEqual(bytes);
      expect(decoded.state.players[0]!.torch?.bodyId).toBe(sim.state.players[0]!.torch?.bodyId);
    } finally {
      sim.release(decoded);
      sim.release(save);
    }
  });

  it('replays 120 driving ticks after checkpoint restore with identical wheel and physics state', () => {
    const sim = testSim(1);
    for (let i = 0; i < 20; i++) sim.step([NEUTRAL_INPUT]);
    const car = sim.state.world.bodies.find((b) => b.id === 'vehicle-chassis')!;
    patchPlayer(sim, { x: car.x + 1.2, y: car.y + .5, z: car.z });
    sim.step([{ ...NEUTRAL_INPUT, use: true }]);
    expect(sim.state.players[0]!.ridingVehicle).toBe(true);
    for (let i = 0; i < 15; i++) sim.step([{ ...NEUTRAL_INPUT, moveZ: 1 }]);
    const save = sim.save();
    const checkpoint = sim.snapshot(save);
    sim.release(save);
    const restored = testSim(1);
    restored.restoreSnapshot(checkpoint);
    expect(restored.state.buggyWheels).toEqual(sim.state.buggyWheels);
    expect(typeof restored.state.buggyVehicle?.chassisId).toBe('bigint');
    expect(restored.state.buggyVehicle).toEqual(sim.state.buggyVehicle);
    for (let i = 0; i < 120; i++) {
      const input = { ...NEUTRAL_INPUT, moveZ: i < 90 ? 1 : 0, moveX: i > 65 && i < 85 ? .2 : 0 };
      sim.step([input]);
      restored.step([input]);
    }
    expect(sim.state.buggyWheels?.some((w) => Math.abs(w.spinTurns) > 1)).toBe(true);
    expect(encodeLive(restored)).toEqual(encodeLive(sim));
  });

  it('rejects a snapshot with missing game sections', () => {
    expect(() => decodeFixtureGame(0, [])).toThrow('WRECK_YARD_STATE_BYTES_INVALID');
  });

  it('validates cratePieceOrder and splinterTimers against decoded bodies', () => {
    const sim = testSim(1);
    const splinter = sim.state.bodies.find((body) => body.storageBay === 'returns');
    if (!splinter?.storageBay) throw new Error('TEST_MISSING_RETURNS_CRATE');
    const brokenBody = { ...splinter, id: 'codec-piece-1', renderModel: undefined, crateOrigin: [0, 0, 0] as const };
    const withPiece = {
      ...sim.state,
      frame: 40,
      bodies: [...sim.state.bodies, brokenBody],
      cratePieceOrder: ['codec-piece-1'] as const,
      splinterTimers: { 'codec-piece-1': [16, 24] as const },
    };
    const decoded = decodeFixtureGame(40, fixtureGameBytes(withPiece));
    expect(decoded.cratePieceOrder).toEqual(['codec-piece-1']);
    expect(decoded.splinterTimers).toEqual({ 'codec-piece-1': [16, 24] });

    // Rejects non-undefined cratePieceOrder when no pieces exist.
    expect(() => decodeFixtureGame(0, fixtureGameBytes({ ...sim.state, cratePieceOrder: [] }))).toThrow('crate piece order');
    // Rejects missing pieces.
    expect(() => decodeFixtureGame(40, fixtureGameBytes({ ...withPiece, cratePieceOrder: undefined }))).toThrow('crate piece order');
    // Rejects duplicates.
    expect(() => decodeFixtureGame(40, fixtureGameBytes({ ...withPiece, cratePieceOrder: ['codec-piece-1', 'codec-piece-1'] }))).toThrow('crate piece order');
    // Rejects unknown IDs.
    expect(() => decodeFixtureGame(40, fixtureGameBytes({ ...withPiece, cratePieceOrder: ['no-such-piece'] }))).toThrow('crate piece order');
    // Rejects excess length (> 256).
    expect(() => decodeFixtureGame(40, fixtureGameBytes({
      ...withPiece,
      cratePieceOrder: Array.from({ length: 257 }, (_, i) => `p-${i}`),
    }))).toThrow('crate piece order');
    // Rejects timers for unknown/non-piece bodies and invalid ranges.
    expect(() => decodeFixtureGame(40, fixtureGameBytes({ ...withPiece, splinterTimers: { [splinter.id]: [8, 16] } }))).toThrow('splinter timers');
    expect(() => decodeFixtureGame(40, fixtureGameBytes({ ...withPiece, splinterTimers: { 'codec-piece-1': [24, 16] } }))).toThrow('splinter timers');
    expect(() => decodeFixtureGame(40, fixtureGameBytes({ ...withPiece, splinterTimers: { 'codec-piece-1': [48, null] } }))).toThrow('splinter timers');
    // Rejects invalid pending storage indices.
    expect(() => decodeFixtureGame(0, fixtureGameBytes({
      ...sim.state,
      attractions: { ...sim.state.attractions, pendingStorageCrates: [999] },
    }))).toThrow('pending storage crates');
  });
});
