/**
 * @file identity.ts — Skyriver runtime identity and canonical session-config bytes.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   Design "Identity & session config (P0 fix)" — identity = deriveCustomRuntimeIdentity({tickRate: 30,
 *     inputSchema, stateSchema, runtimeModules: kinetixRuntimeModuleManifest('src/sim', [...]),
 *     deterministicVersion: 'syncplay-' + pinnedVersion + '-skyriver-' + simRev}); session-config
 *     schema {seed: int32, startMode: enum} encoded with encodeKinetixSessionConfig; the seed drives
 *     every derive* function so a peer or replay reproduces the same city and traffic.
 *   R2 — seed + options travel in canonical session-config bytes.
 *
 * API anchors (games/skyriver-demo/node_modules/@series-inc/rundot-syncplay):
 *   core/runtime.d.ts:323          — encodeKinetixSessionConfig(schema, value): Uint8Array.
 *   core/index.d.ts:174            — decodeKinetixSessionConfig(schema, bytes).
 *   core/index.d.ts:200-225        — CustomRuntimeIdentityOptions + deriveCustomRuntimeIdentity.
 *   core/index.d.ts:165-168        — kinetixRuntimeModuleManifest(sourceRoot, relativePaths).
 *   core/runtime.d.ts:6-14         — KinetixRuntimeIdentity.
 *
 * WHY THE IDENTITY IS A BUILD-TIME ARTIFACT (deviation from the plan's literal wording)
 * ------------------------------------------------------------------------------------
 * The plan reads as though deriveCustomRuntimeIdentity runs wherever the session starts. It cannot:
 *   - core/src/kinetix-product-contract.mjs:1 imports createHash from 'node:crypto', so
 *     deriveCustomRuntimeIdentity is node-only — unavailable in an Android WebView, not merely
 *     awkward to bundle.
 *   - core/src/kinetix-source-snapshot.mjs:1 imports readFileSync, so kinetixRuntimeModuleManifest
 *     is a node-only build helper (its own doc comment says so).
 *   - Only '@series-inc/rundot-syncplay/core/runtime' is free of node builtins; the
 *     '@series-inc/rundot-syncplay/core' barrel is not.
 * So the identity is derived once in node, committed as plain data in ./module-manifest.ts, and
 * read from there at runtime. tests/determinism.test.ts re-derives it from the sim sources on every
 * run and fails if the committed artifact drifts, which keeps the identity genuinely source-bound.
 * Everything this file imports is browser-safe.
 */
import {
  decodeKinetixSessionConfig,
  encodeKinetixSessionConfig,
} from '@series-inc/rundot-syncplay/core/runtime';
import type { KinetixRuntimeIdentity } from '@series-inc/rundot-syncplay/core/runtime';

import { SKYRIVER_RUNTIME_IDENTITY } from './module-manifest';
import { SKYRIVER_START_MODES, SKYRIVER_TICK_RATE } from './bounds';
import type { SkyriverStartMode } from './systems';
import { EVASION_EVIDENCE_SCENARIOS, type EvasionEvidenceScenario } from './evasionEvidence';
import { checkSpawnStart, SKYRIVER_SPAWN_GRID_PER_UNIT, type SkyriverSpawn } from '../world/spawnParam';

/**
 * The pinned syncplay version folded with this sim's revision. Bump the trailing revision whenever a
 * sim change must refuse to share a session with the previous build.
 */
export const SKYRIVER_DETERMINISTIC_VERSION = 'syncplay-6.0.0-rc.51-skyriver-7';

/** Source root and module list that bind the identity to this sim's bytes. */
export const SKYRIVER_SIM_SOURCE_ROOT = 'src';

/**
 * The hashed sim modules, strictly ascending by path as the manifest normalizer requires
 * (core/src/kinetix-source-snapshot.mjs normalizeKinetixRuntimeModuleManifest).
 *
 * module-manifest.ts is deliberately absent: it *holds* the digests, so hashing it would make every
 * regeneration change its own input.
 *
 * T2 binds the full physical recipe. The source list includes the lot grid, masses, trim,
 * roof details, sign mounts, route, camera policy, pinned math, and contact geometry.
 * Peers must use the same source bytes to share a session.
 *
 * render/city.ts holds shaders and draw batches. It does not define solid components.
 * world/signAtlasLayout.ts supplies the physical atlas cell counts.
 * The list also binds the public layout boundary and its physical audit modules.
 */
export const SKYRIVER_SIM_MODULE_PATHS: readonly string[] = Object.freeze([
  'render/cameraRig.ts',
  'render/canyonWarp.ts',
  'render/citySnapshotSchema.ts',
  'render/clearance.ts',
  'render/districts.ts',
  'render/facadeGeometry.ts',
  'render/flightConstants.ts',
  'render/flightPresentation.ts',
  'render/interiorResponse.ts',
  'render/presentationLayout.ts',
  'render/routeProfile.ts',
  'render/signDesign.ts',
  'render/trafficAppearance.ts',
  'render/trafficBlockClearance.ts',
  'render/trafficProjection.ts',
  'render/trafficStreams.ts',
  'render/trafficWebs.ts',
  'render/vehicles/playerVehicleAnchors.ts',
  'render/vehicles/vehicleCatalog.ts',
  'render/vehicles/vehicleFinish.ts',
  'render/vehicles/vehicleTypes.ts',
  'sim/bounds.ts',
  'sim/derive.ts',
  'sim/evasionCorridor.ts',
  'sim/evasionEvidence.ts',
  'sim/evasionThreat.ts',
  'sim/identity.ts',
  'sim/input.ts',
  'sim/playerEvasion.ts',
  'sim/presentation.ts',
  'sim/runtime.ts',
  'sim/session.ts',
  'sim/systems.ts',
  'sim/systemsCore.ts',
  'world/affine.ts',
  'world/affineContact.ts',
  'world/cityAttachments.ts',
  'world/cityAuthority.ts',
  'world/cityGeometry.ts',
  'world/componentKind.ts',
  'world/contactRadii.ts',
  'world/corridor.ts',
  'world/fixtureReservations.ts',
  'world/flightBounds.ts',
  'world/greebleKit.ts',
  'world/layout.ts',
  'world/physicalEncoding.ts',
  'world/pinnedMath.ts',
  'world/signAtlasLayout.ts',
  'world/solidQuery.ts',
  'world/solids.ts',
  'world/spawnParam.ts',
  'world/trafficForecast.ts',
  'world/trafficMath.ts',
  'world/trafficNeighborhood.ts',
]);

/** Bound on each spawn field, in spawn-grid units. Wide enough for any flyable pose; checked by the parser. */
const SPAWN_FIELD_LIMIT = 1_000_000_000_000;

/** Session-config schema. Enum values must stay sorted ascending (the schema normalizer enforces it). */
export const SKYRIVER_SESSION_SCHEMA = {
  id: 'skyriver-session/v2',
  version: 2,
  maxBytes: 256,
  fields: {
    evasionScenario: { type: 'enum', values: EVASION_EVIDENCE_SCENARIOS },
    // A uint32 seed: DeterministicRandom coerces its seed with `>>> 0`, so this is the range that
    // actually selects distinct worlds.
    seed: { type: 'integer', min: 0, max: 0xffffffff },
    startMode: { type: 'enum', values: SKYRIVER_START_MODES },
    // Optional free-flight start pose on the spawn grid (world/spawnParam.ts). The four fields are
    // present together or not at all. Absent fields keep the default start and leave old bytes unchanged.
    spawnX: { type: 'integer', min: -SPAWN_FIELD_LIMIT, max: SPAWN_FIELD_LIMIT, required: false },
    spawnY: { type: 'integer', min: -SPAWN_FIELD_LIMIT, max: SPAWN_FIELD_LIMIT, required: false },
    spawnYawDeg: { type: 'integer', min: -SPAWN_FIELD_LIMIT, max: SPAWN_FIELD_LIMIT, required: false },
    spawnZ: { type: 'integer', min: -SPAWN_FIELD_LIMIT, max: SPAWN_FIELD_LIMIT, required: false },
  },
} as const;

/** The four optional spawn fields, in the order a pose is read and written. */
const SPAWN_FIELDS = ['spawnX', 'spawnY', 'spawnZ', 'spawnYawDeg'] as const;

/**
 * Input contract, hashed into inputSchemaId. Descriptive data only — it documents the wire shape and
 * makes an input change produce a different identity.
 */
export const SKYRIVER_INPUT_SCHEMA = {
  id: 'skyriver-input/v2',
  axisQuantum: 0.01,
  fields: {
    throttle: { type: 'quantized-axis', min: -1, max: 1 },
    yawRate: { type: 'quantized-axis', min: -1, max: 1 },
    pitchRate: { type: 'quantized-axis', min: -1, max: 1 },
    boost: { type: 'boolean', semantics: 'held-level' },
    modeToggle: { type: 'boolean', semantics: 'per-tick-pulse' },
    strafe: { type: 'quantized-axis', min: -1, max: 1 },
    lift: { type: 'quantized-axis', min: -1, max: 1 },
    brake: { type: 'boolean', semantics: 'held-level' },
  },
} as const;

/** State contract, hashed into stateSchemaId. Mirrors the frozen state shape in systems.ts. */
export const SKYRIVER_STATE_SCHEMA = {
  id: 'skyriver-state/v5',
  quantum: 0.000001,
  checkpointCodec: 'skyriver-binary/v5',
  fields: {
    tick: { type: 'uint32' },
    flight: {
      type: 'object',
      fields: {
        x: 'f64',
        y: 'f64',
        z: 'f64',
        yaw: 'f64-turns',
        pitch: 'f64-turns',
        speed: 'f64-mps',
        mode: 'uint8-enum',
        // v2: the tour is flown, not drawn, so this is an arc length along the world route in
        // [0, 12800) metres, not the old 0..24 index into a seeded ring.
        routeU: 'f64-metres',
        boostT: 'f64-seconds',
        // v2: the canonical camera-policy weight, 0 = route policy, 1 = free-flight policy.
        freeWeight: 'f64-unit',
      },
    },
    camera: { type: 'object', fields: { orbitYaw: 'f64-turns', orbitPitch: 'f64-turns' } },
    evasion: {
      type: 'object',
      fields: {
        kind: 'uint8-idle-npc-only-assisted',
        bankSign: 'uint8-zero-positive-negative',
        phase: 'uint8-idle-depart-hold-recover',
        startTick: 'uint32', cooldownUntil: 'uint32',
        targetX: 'f64', targetY: 'f64', targetZ: 'f64',
        x: 'f64', y: 'f64', z: 'f64',
        vx: 'f64', vy: 'f64', vz: 'f64',
        ax: 'f64', ay: 'f64', az: 'f64',
        roll: 'f64-radians-unwrapped',
        participants: {
          type: 'bounded-evasion-participants-16',
          fields: { id: 'uint32', startTick: 'uint32', targetX: 'f64', targetY: 'f64', targetZ: 'f64',
            previousX: 'f64', previousY: 'f64', previousZ: 'f64',
            x: 'f64', y: 'f64', z: 'f64', vx: 'f64', vy: 'f64', vz: 'f64' },
        },
      },
    },
    // v2: the corners the tick's motion turned at, so a deflected tick is interpolated along its own
    // path instead of across the chord that cuts through the component that deflected it.
    contactPath: { type: 'bounded-contact-path-3', fields: { x: 'f64', y: 'f64', z: 'f64', t: 'f64-tick-fraction' } },
    contactSnap: { type: 'boolean', semantics: 'snap-to-current-after-unsafe-contact-path' },
    eventSeq: { type: 'object', fields: { emitted: 'uint32', recent: 'bounded-event-list-64' } },
  },
} as const;

/**
 * The exact options the identity is derived from. Kept here so the committed artifact and the node
 * verification in tests/determinism.test.ts cannot disagree about anything but the module digests.
 *
 * `runtimeModules` is injected because computing it needs node's filesystem.
 */
export function skyriverIdentityOptions(
  runtimeModules: ReadonlyArray<{ readonly path: string; readonly digest: string }>,
) {
  return {
    tickRate: SKYRIVER_TICK_RATE,
    inputSchema: SKYRIVER_INPUT_SCHEMA,
    stateSchema: SKYRIVER_STATE_SCHEMA,
    runtimeModules,
    deterministicVersion: SKYRIVER_DETERMINISTIC_VERSION,
    sessionConfigSchema: SKYRIVER_SESSION_SCHEMA,
  } as const;
}

export interface SkyriverSessionConfig {
  readonly seed: number;
  readonly startMode: SkyriverStartMode;
  readonly evasionScenario: EvasionEvidenceScenario;
  /** Free-flight start pose. Absent (not null) when the session uses the default start. */
  readonly spawn?: SkyriverSpawn;
}

export interface SkyriverIdentityBundle {
  readonly identity: KinetixRuntimeIdentity;
  readonly sessionConfigBytes: Uint8Array;
}

function fail(code: string): never {
  throw new Error(code);
}

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail('SKYRIVER_SEED_INVALID');
}

/**
 * Builds the pair a session needs: the source-bound runtime identity and the canonical session
 * config bytes carrying this world's seed and start mode.
 *
 * Seed and start mode are session config, not identity, so every peer on the same build shares one
 * identity and still agrees on which world it is simulating.
 */
export function createSkyriverIdentity(seed: number, startMode: SkyriverStartMode,
  evasionScenario: EvasionEvidenceScenario = 'ambient', spawn?: SkyriverSpawn): SkyriverIdentityBundle {
  assertSeed(seed);
  if (!SKYRIVER_START_MODES.includes(startMode)) fail('SKYRIVER_START_MODE_INVALID');
  if (!EVASION_EVIDENCE_SCENARIOS.includes(evasionScenario)) fail('SKYRIVER_EVASION_SCENARIO_INVALID');
  if (spawn !== undefined) checkSpawnStart(spawn, startMode);

  return Object.freeze({
    identity: SKYRIVER_RUNTIME_IDENTITY,
    sessionConfigBytes: encodeKinetixSessionConfig(SKYRIVER_SESSION_SCHEMA, {
      seed, startMode, evasionScenario, ...spawnFields(spawn),
    }),
  });
}

/** Spawn fields as grid integers. Empty when there is no spawn, so the bytes match the default start. */
function spawnFields(spawn: SkyriverSpawn | undefined): Record<string, number> {
  if (spawn === undefined) return {};
  const grid = (value: number): number => Math.round(value * SKYRIVER_SPAWN_GRID_PER_UNIT);
  return {
    spawnX: grid(spawn.x),
    spawnY: grid(spawn.y),
    spawnZ: grid(spawn.z),
    spawnYawDeg: grid(spawn.yawDeg),
  };
}

/** Reads the optional spawn back from the four grid fields. All four or none. */
function decodeSpawn(decoded: Readonly<Record<string, unknown>>): SkyriverSpawn | undefined {
  const present = SPAWN_FIELDS.filter((name) => decoded[name] !== undefined);
  if (present.length === 0) return undefined;
  if (present.length !== SPAWN_FIELDS.length) {
    fail(`SKYRIVER_SPAWN_INVALID: spawn needs all four fields, got ${present.length}`);
  }
  const values = SPAWN_FIELDS.map((name) => {
    const units = decoded[name];
    if (typeof units !== 'number' || !Number.isSafeInteger(units)) fail(`SKYRIVER_SESSION_CONFIG_INVALID: ${name}`);
    return units / SKYRIVER_SPAWN_GRID_PER_UNIT;
  });
  return Object.freeze({ x: values[0]!, y: values[1]!, z: values[2]!, yawDeg: values[3]! });
}

/** Reads a session's seed, start mode and optional spawn back out of its canonical bytes. */
export function decodeSkyriverSessionConfig(sessionConfigBytes: Uint8Array): SkyriverSessionConfig {
  const decoded = decodeKinetixSessionConfig(SKYRIVER_SESSION_SCHEMA, sessionConfigBytes);
  const seed = decoded.seed;
  const startMode = decoded.startMode;
  const evasionScenario = decoded.evasionScenario;
  // The decoder validates against the schema; these guards narrow the types and would catch a
  // schema/code mismatch loudly rather than letting `undefined` reach the sim.
  if (typeof seed !== 'number') fail('SKYRIVER_SESSION_CONFIG_INVALID: seed');
  assertSeed(seed);
  if (typeof startMode !== 'string' || !SKYRIVER_START_MODES.includes(startMode as SkyriverStartMode)) {
    fail('SKYRIVER_SESSION_CONFIG_INVALID: startMode');
  }
  if (typeof evasionScenario !== 'string' || !EVASION_EVIDENCE_SCENARIOS.includes(evasionScenario as EvasionEvidenceScenario)) {
    fail('SKYRIVER_SESSION_CONFIG_INVALID: evasionScenario');
  }
  const spawn = decodeSpawn(decoded);
  if (spawn !== undefined) checkSpawnStart(spawn, startMode);
  return Object.freeze({
    seed,
    startMode: startMode as SkyriverStartMode,
    evasionScenario: evasionScenario as EvasionEvidenceScenario,
    ...(spawn === undefined ? {} : { spawn }),
  });
}
