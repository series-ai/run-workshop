import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodeKinetixSessionConfig } from '@series-inc/rundot-syncplay/core/runtime';

import { createSkyriverIdentity, decodeSkyriverSessionConfig, SKYRIVER_SESSION_SCHEMA } from '../src/sim/identity';
import { SKYRIVER_NEUTRAL_INPUT } from '../src/sim/input';
import { advanceState, createInitialState, createSkyriverSimConfig } from '../src/sim/systems';
import { SKYRIVER_COMPONENT_TOWER } from '../src/world/componentKind';
import { SKYRIVER_FLIGHT_BOUNDS } from '../src/world/flightBounds';
import { deriveCitySolids } from '../src/world/solids';
import { checkSpawnPose, parseSpawnParam, type SkyriverSpawn } from '../src/world/spawnParam';

const B = SKYRIVER_FLIGHT_BOUNDS;
const mid = (min: number, max: number): number => (min + max) / 2;
const SEED = 424242;
const GRID = 1_000_000;

/** Digest of the bytes or the JSON text, as lowercase hex. */
function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** JSON text of a state. Same replacer as the digests recorded at HEAD. */
function stateJson(state: unknown): string {
  return JSON.stringify(state, (_key, value: unknown) => {
    if (typeof value === 'bigint') return `big:${value.toString()}`;
    if (ArrayBuffer.isView(value)) return { typed: value.constructor.name, data: Array.from(value as unknown as ArrayLike<number>) };
    return value;
  });
}

/** The default free-flight start of the game, read from the code and rounded by the real URL boundary. */
function defaultStartSpawn(): SkyriverSpawn {
  const start = createInitialState(createSkyriverSimConfig(SEED, 'freefly')).flight;
  const spawn = parseSpawnParam(`${start.x},${start.y},${start.z},${start.yaw * 360}`, 'freefly');
  if (spawn === null) throw new Error('the default start did not parse as a spawn');
  return spawn;
}

/** The centre of the first tower box of seed 424242 that lies inside the flight bounds, at yaw 0. */
function towerCentreSpawn(): SkyriverSpawn {
  for (const box of deriveCitySolids(SEED).components) {
    if (box.sourceKind !== SKYRIVER_COMPONENT_TOWER) continue;
    const x = (box.minX + box.maxX) / 2;
    const y = (box.minY + box.maxY) / 2;
    const z = (box.minZ + box.maxZ) / 2;
    if (x < B.minX || x > B.maxX || y < B.minY || y > B.maxY || z < B.minZ || z > B.maxZ) continue;
    const spawn = parseSpawnParam(`${x},${y},${z},0`, 'freefly');
    if (spawn === null) throw new Error('a tower centre did not parse as a spawn');
    return spawn;
  }
  throw new Error(`no tower centre of seed ${SEED} lies inside the flight bounds`);
}

/** Session bytes built with the real schema and encoder, for a spawn in the grid units the schema stores. */
function sessionBytesWithSpawn(startMode: string, spawn: SkyriverSpawn): Uint8Array {
  return encodeKinetixSessionConfig(SKYRIVER_SESSION_SCHEMA, {
    seed: SEED,
    startMode,
    evasionScenario: 'ambient',
    spawnX: Math.round(spawn.x * GRID),
    spawnY: Math.round(spawn.y * GRID),
    spawnZ: Math.round(spawn.z * GRID),
    spawnYawDeg: Math.round(spawn.yawDeg * GRID),
  });
}

describe('?spawn= parsing (pure boundary, no game mocks)', () => {
  it('parses a valid freefly pose onto the 1e-6 grid', () => {
    const spawn = parseSpawnParam(`10.5,${mid(B.minY, B.maxY)},-42.0000004,90`, 'freefly');
    expect(spawn).toStrictEqual({ x: 10.5, y: mid(B.minY, B.maxY), z: -42, yawDeg: 90 });
    expect(Object.isFrozen(spawn)).toBe(true);
  });

  it('returns null when the parameter is absent, in any mode', () => {
    expect(parseSpawnParam(null, null)).toBeNull();
    expect(parseSpawnParam(null, 'freefly')).toBeNull();
  });

  it('maps negative zero to zero', () => {
    const spawn = parseSpawnParam('-0,0,-0,-0', 'freefly');
    expect(Object.is(spawn?.x, 0)).toBe(true);
    expect(Object.is(spawn?.yawDeg, 0)).toBe(true);
  });

  it('rejects any non-freefly mode with SKYRIVER_SPAWN_MODE, even for valid values', () => {
    expect(() => parseSpawnParam('0,0,0,0', null)).toThrow(/^SKYRIVER_SPAWN_MODE/);
    expect(() => parseSpawnParam('0,0,0,0', 'autopilot')).toThrow(/^SKYRIVER_SPAWN_MODE/);
    // The mode error comes before the count error.
    expect(() => parseSpawnParam('1,2,3', 'autopilot')).toThrow(/^SKYRIVER_SPAWN_MODE/);
  });

  it('rejects a wrong count with SKYRIVER_SPAWN_INVALID', () => {
    expect(() => parseSpawnParam('1,2,3', 'freefly')).toThrow(/SKYRIVER_SPAWN_INVALID: expected 4 numbers/);
    expect(() => parseSpawnParam('1,2,3,4,5', 'freefly')).toThrow(/got 5/);
    expect(() => parseSpawnParam('', 'freefly')).toThrow(/SKYRIVER_SPAWN_INVALID/);
  });

  it('rejects NaN, infinities, empty fields and non-decimal text', () => {
    for (const raw of ['NaN,0,0,0', '0,Infinity,0,0', '0,0,-Infinity,0', '1,,3,4', '0x10,0,0,0', '1,2,3,90deg', '1e,2,3,4', ' ,0,0,0']) {
      expect(() => parseSpawnParam(raw, 'freefly'), raw).toThrow(/SKYRIVER_SPAWN_INVALID/);
    }
  });

  it('accepts surrounding spaces around a decimal field', () => {
    expect(parseSpawnParam(' 1 , 2 , 3 , 4 ', 'freefly')).toStrictEqual({ x: 1, y: 2, z: 3, yawDeg: 4 });
  });

  it('rejects x, y or z outside the flight bounds instead of clamping', () => {
    expect(() => parseSpawnParam(`${B.maxX + 1},0,0,0`, 'freefly')).toThrow(/x=.* outside the flight bounds/);
    expect(() => parseSpawnParam(`${B.minX - 1},0,0,0`, 'freefly')).toThrow(/x=/);
    expect(() => parseSpawnParam(`0,${B.maxY + 1},0,0`, 'freefly')).toThrow(/y=/);
    expect(() => parseSpawnParam(`0,${B.minY - 1},0,0`, 'freefly')).toThrow(/y=/);
    expect(() => parseSpawnParam(`0,0,${B.maxZ + 1},0`, 'freefly')).toThrow(/z=/);
    expect(() => parseSpawnParam(`0,0,${B.minZ - 1},0`, 'freefly')).toThrow(/z=/);
  });

  it('rejects a yaw outside plus or minus 360 degrees', () => {
    expect(() => parseSpawnParam('0,0,0,360.5', 'freefly')).toThrow(/yawDeg=.*outside/);
    expect(() => parseSpawnParam('0,0,0,-361', 'freefly')).toThrow(/yawDeg=/);
    expect(parseSpawnParam('0,0,0,-360', 'freefly')?.yawDeg).toBe(-360);
  });

  it('checkSpawnPose accepts the bound corners and rejects one unit beyond', () => {
    const corner = { x: B.minX, y: B.minY, z: B.maxZ, yawDeg: 0 };
    expect(() => checkSpawnPose(corner)).not.toThrow();
    expect(() => checkSpawnPose({ ...corner, x: B.minX - 0.001 })).toThrow(/SKYRIVER_SPAWN_INVALID/);
  });
});

describe('?spawn= pose and session boundary (real functions, no mocks)', () => {
  // SP-a: NaN fails every comparison, so the finiteness check must run first.
  it('SP-a: checkSpawnPose rejects NaN in each field and infinities in x', () => {
    const base = defaultStartSpawn();
    expect(() => checkSpawnPose({ ...base, x: Number.NaN })).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    expect(() => checkSpawnPose({ ...base, y: Number.NaN })).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    expect(() => checkSpawnPose({ ...base, z: Number.NaN })).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    expect(() => checkSpawnPose({ ...base, yawDeg: Number.NaN })).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    expect(() => checkSpawnPose({ ...base, x: Number.POSITIVE_INFINITY })).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    expect(() => checkSpawnPose({ ...base, x: Number.NEGATIVE_INFINITY })).toThrow(/^SKYRIVER_SPAWN_INVALID/);
  });

  // SP-b: the default start, through the identity bytes and back, comes back unchanged.
  it('SP-b: the default free-flight start survives createSkyriverIdentity and decode', () => {
    const spawn = defaultStartSpawn();
    const start = createInitialState(createSkyriverSimConfig(SEED, 'freefly')).flight;
    expect(spawn.x).toBeCloseTo(start.x, 6);
    expect(spawn.y).toBeCloseTo(start.y, 6);
    expect(spawn.z).toBeCloseTo(start.z, 6);
    expect(spawn.yawDeg).toBeCloseTo(start.yaw * 360, 6);

    const bytes = createSkyriverIdentity(SEED, 'freefly', 'ambient', spawn).sessionConfigBytes;
    expect(decodeSkyriverSessionConfig(bytes).spawn).toStrictEqual(spawn);
  });

  // SP-c: the digests were computed at HEAD 96d29439, before identity.ts changed. Absent spawn must
  // keep the bytes exactly. The schema hash and the encoder output are part of these bytes.
  it('SP-c: no-spawn session bytes equal the bytes HEAD 96d29439 produced', () => {
    const headBytes = {
      autopilot: { length: 106, sha256: 'cd71cec613d2be6adf422cb448a67f68800f4472fec3830c66d3bdc4776f38cb' },
      freefly: { length: 104, sha256: '0e5056589a45d30fb288c881c92a47769363ad96097ab06d5addef99906a6d8c' },
    } as const;
    for (const mode of ['autopilot', 'freefly'] as const) {
      const bytes = createSkyriverIdentity(SEED, mode).sessionConfigBytes;
      expect(bytes.length, mode).toBe(headBytes[mode].length);
      expect(sha256Hex(bytes), mode).toBe(headBytes[mode].sha256);
      expect(decodeSkyriverSessionConfig(bytes), mode).toStrictEqual({ seed: SEED, startMode: mode, evasionScenario: 'ambient' });
    }
  });

  // SP-d: each boundary rejects the spawn with the named code. A three-field spawn is a partial spawn.
  it('SP-d: both boundaries reject a spawn outside freefly, out of bounds, over the yaw limit or partial', () => {
    const base = defaultStartSpawn();
    expect(() => createSkyriverIdentity(SEED, 'autopilot', 'ambient', base)).toThrow(/^SKYRIVER_SPAWN_MODE/);
    expect(() => decodeSkyriverSessionConfig(sessionBytesWithSpawn('autopilot', base))).toThrow(/^SKYRIVER_SPAWN_MODE/);

    const outOfBounds: SkyriverSpawn = { ...base, y: B.maxY + 1 };
    const overYaw: SkyriverSpawn = { ...base, yawDeg: 361 };
    for (const bad of [outOfBounds, overYaw]) {
      expect(() => createSkyriverIdentity(SEED, 'freefly', 'ambient', bad)).toThrow(/^SKYRIVER_SPAWN_INVALID/);
      expect(() => decodeSkyriverSessionConfig(sessionBytesWithSpawn('freefly', bad))).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    }

    // A partial spawn carries three fields. The cast is the only way to pass it to the typed function.
    const partial = { x: base.x, y: base.y, z: base.z } as SkyriverSpawn;
    expect(() => createSkyriverIdentity(SEED, 'freefly', 'ambient', partial)).toThrow(/^SKYRIVER_SPAWN_INVALID/);
    const threeFieldBytes = encodeKinetixSessionConfig(SKYRIVER_SESSION_SCHEMA, {
      seed: SEED,
      startMode: 'freefly',
      evasionScenario: 'ambient',
      spawnX: Math.round(base.x * GRID),
      spawnY: Math.round(base.y * GRID),
      spawnZ: Math.round(base.z * GRID),
    });
    expect(() => decodeSkyriverSessionConfig(threeFieldBytes)).toThrow(/^SKYRIVER_SPAWN_INVALID/);
  });

  // SP-e: the sim config rejects a spawn inside a solid, and rejects a spawn outside freefly.
  it('SP-e: createSkyriverSimConfig rejects a spawn at a tower centre and a spawn outside freefly', () => {
    const inside = towerCentreSpawn();
    expect(() => createSkyriverSimConfig(SEED, 'freefly', inside)).toThrow(/^SKYRIVER_SPAWN_INSIDE_SOLID/);
    expect(() => createSkyriverSimConfig(SEED, 'autopilot', inside)).toThrow(/^SKYRIVER_SPAWN_MODE/);
    expect(() => createSkyriverSimConfig(SEED, 'freefly', defaultStartSpawn())).not.toThrow();
  });

  // SP-f: the spawn sets the initial craft. Yaw 0 flies along +Z and yaw 90 along +X.
  it('SP-f: createInitialState takes the spawn position and heading', () => {
    const base = defaultStartSpawn();
    for (const yawDeg of [0, 90, -45]) {
      const spawn: SkyriverSpawn = { ...base, yawDeg };
      const state = createInitialState(createSkyriverSimConfig(SEED, 'freefly', spawn));
      expect(state.flight.x).toBeCloseTo(spawn.x, 6);
      expect(state.flight.y).toBeCloseTo(spawn.y, 6);
      expect(state.flight.z).toBeCloseTo(spawn.z, 6);
      expect(state.flight.pitch).toBe(0);
      expect(state.flight.yaw).toBeCloseTo(yawDeg / 360, 6);
    }
  });

  it('SP-f: after 30 ticks with no input, yaw 0 moves along +Z and yaw 90 along +X', () => {
    const base = defaultStartSpawn();
    const flyFor30Ticks = (yawDeg: number): { dx: number; dz: number; tick: number } => {
      const config = createSkyriverSimConfig(SEED, 'freefly', { ...base, yawDeg });
      const start = createInitialState(config);
      let state = start;
      for (let step = 0; step < 30; step += 1) state = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], config);
      return { dx: state.flight.x - start.flight.x, dz: state.flight.z - start.flight.z, tick: state.tick };
    };

    const north = flyFor30Ticks(0);
    expect(north.tick).toBe(30);
    expect(north.dz).toBeGreaterThan(0);
    expect(Math.abs(north.dz)).toBeGreaterThan(Math.abs(north.dx));

    const east = flyFor30Ticks(90);
    expect(east.tick).toBe(30);
    expect(east.dx).toBeGreaterThan(0);
    expect(Math.abs(east.dx)).toBeGreaterThan(Math.abs(east.dz));
  });

  // SP-h (planner): the session bytes store the 1e-6 grid. A value off the grid is refused at every
  // boundary, so the simulation cannot start at a point that differs from the session bytes.
  it('SP-h: an off-grid spawn is refused by the pose check, the session boundary and the simulation', () => {
    const base = defaultStartSpawn();
    const offGrid: SkyriverSpawn = { ...base, x: base.x + 0.0000004 };
    expect(() => checkSpawnPose(offGrid)).toThrow(/SKYRIVER_SPAWN_INVALID/);
    expect(() => createSkyriverIdentity(SEED, 'freefly', 'ambient', offGrid)).toThrow(/SKYRIVER_SPAWN_INVALID/);
    expect(() => createSkyriverSimConfig(SEED, 'freefly', offGrid)).toThrow(/SKYRIVER_SPAWN_INVALID/);
    expect(() => checkSpawnPose(base)).not.toThrow();
  });

  // SP-g: the digests were computed at HEAD 96d29439 before identity.ts or systems changed.
  it('SP-g: createInitialState with no spawn gives the state HEAD gave', () => {
    const headStateSha256 = {
      autopilot: '4095b2400f3be8e3bc3de5004b36d3e101d2d411e22716dd9b8f641fb4614173',
      freefly: 'bd4da792c3f21d42819bf4ab043e33d218707b72378eb9c2a604e78fded0d12a',
    } as const;
    for (const mode of ['autopilot', 'freefly'] as const) {
      const config = createSkyriverSimConfig(SEED, mode);
      expect('spawn' in config, mode).toBe(false);
      expect(sha256Hex(stateJson(createInitialState(config))), mode).toBe(headStateSha256[mode]);
    }
  });
});
