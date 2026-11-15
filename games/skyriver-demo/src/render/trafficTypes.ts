/**
 * @file trafficTypes.ts — the public contract of the traffic swarm renderer (T4).
 *
 * Types only. The sole import is `import type`, so T5/T6 can depend on this contract without
 * pulling three.js into a node-side module. The implementation lives in ./traffic.ts, which
 * re-exports everything here.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   R4 — ">= 2,000 flying vehicles as a street-free open-air swarm with Fifth Element altitude
 *     layers; 3 instanced archetypes + thruster quads; <= 4 traffic draw calls; transforms
 *     evaluated from float math at interpolated time tick + renderAlpha".
 *   Canonical traffic routes use the seed and source time. Local avoidance also uses
 *   player input history. This module never writes simulation state.
 *   Design "Performance" — quality tiers cars 2,400 -> 1,200 -> 600, presentation-only.
 */
import type { Object3D } from 'three';
import type { ImpostorPlacement } from './trafficStreams';
import type { CorridorProbeRing } from './structureMaterial.js';
import type { SkyriverFixtureLightUniforms } from './fixtureLighting';
import type { SkyriverVolumetricEnvironment } from './volumetricLight';
import type { PlayerEvasionPose } from '../sim/playerEvasion';
import type { TrafficForecast } from '../world/trafficForecast';

/**
 * Sim tick rate, hertz. Mirrors the `tickRate: 30` in the runtime identity (src/sim/identity.ts).
 * It is duplicated here, not imported, because the render layer must not reach into sim internals.
 */
export const TRAFFIC_TICK_RATE_HZ = 30;

/**
 * A quality tier. T3 owns the scene-wide quality enum; this is the slice traffic needs, declared
 * locally so T3 and T4 can land concurrently. T5 maps its scene tier onto this shape.
 */
export interface TrafficQuality {
  /** Cars evaluated and drawn. The plan's tiers are 2400 / 1200 / 600. */
  readonly carCount: number;
  /** Cars that draw head/tail light streaks this tier. T6R: equal to carCount (one cheap batch). */
  readonly thrusterBudget: number;
  /**
   * R16 light trails (velocity-stretched additive quads in the streak batch): every car ('all'),
   * stream cars only ('streams'), or cars near the camera only ('near').
   */
  readonly trails: TrafficTrailMode;
  /**
   * R18 GPU impostor cars: light sprites evaluated in the vertex shader from the stream path table
   * (trafficStreams.ts), beyond the CPU cars' band. 0 = off.
   */
  readonly impostors: number;
  /**
   * Optional total impostor instance target across CPU twins, city web, and tour cohorts.
   * When provided, createSkyriverTraffic scales independent impostors so the total active count
   * matches totalImpostors, preserving the 106,000 maximum capacity without WebGL reallocations.
   */
  readonly totalImpostors?: number;
  /**
   * Tour rows present this step: the first rows of the tour block. The web rows present are
   * totalImpostors minus the CPU twins minus this count. Requires totalImpostors. Absent: the total is
   * one prefix of the block, web rows first (the earlier rule).
   */
  readonly tourImpostors?: number;
}

/**
 * Impostor rows of the current quality step. The step keeps `webPresent` web rows and `tourPresent`
 * tour rows, the rows its targets name. The fade changes alpha, not membership, so the present
 * counts equal the targets. `drawn` is the independent rows the draw covers, which reaches the
 * highest present row.
 */
export interface TrafficImpostorRows {
  readonly webPresent: number;
  readonly tourPresent: number;
  readonly webTarget: number;
  readonly tourTarget: number;
  readonly drawn: number;
}

export type TrafficTrailMode = 'all' | 'streams' | 'near';

/** The XZ box the swarm flows inside. Matches the shape of the sim's CHASM_BOUNDS. */
export interface TrafficBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Render time, as either form the runner can supply:
 *   - a plain number: seconds of continuous render time;
 *   - `{ tick, alpha }`: the projection's sim tick plus the runner's interpolation fraction, which
 *     this module converts with (tick + alpha) / TRAFFIC_TICK_RATE_HZ.
 *
 * Both forms are continuous, which is what keeps a 30 Hz sim rendering smoothly at 60 Hz (R4).
 */
export type TrafficTime = number | { readonly tick: number; readonly alpha: number };

/** Minimal positional input. Accepts a THREE.Vector3 or any plain {x, y, z}. */
export interface TrafficPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TrafficPlayerMotion {
  readonly timeS: number;
  readonly position: TrafficPoint;
  readonly velocity: TrafficPoint;
  readonly radiusM: number;
}

export interface TrafficAvoidanceDiagnostics {
  readonly cause: 'none' | 'player' | 'peer' | 'both';
  readonly neighborCount: number;
  readonly threat: number;
  readonly timeToContactS: number | null;
  readonly side: -1 | 0 | 1;
  readonly hazardId: number;
}

export interface TrafficInteractionStats {
  readonly sensedSources: number;
  readonly activeResponses: number;
  readonly peerResponses: number;
  readonly maxHazards: number;
  readonly sensorRefreshTimeS: number;
  readonly neighborRouteSamples: number;
  readonly peerCandidatePairs: number;
}

export interface TrafficMotionEvidence extends TrafficAvoidanceDiagnostics {
  readonly baseVelocity: readonly [number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly accelerationMps2: number;
  readonly thrust: number;
  readonly brake: number;
  readonly routeTimeOffsetS: number;
  readonly offset: readonly [number, number, number];
  readonly mode: 'cruise' | 'avoid' | 'recover';
  readonly clearance: 'clear' | 'blocked' | 'inactive';
  readonly stepTimeS: number;
}

/** Live counters, for the HUD and for T6's performance evidence. Read-only snapshot object. */
export interface TrafficStats {
  /** Cars evaluated and drawn this tier. */
  readonly activeCars: number;
  /** Cars whose light streaks were drawn on the last update(). */
  readonly activeThrusters: number;
  /** R18: GPU impostor cars drawn this frame (0 when off). */
  readonly impostors: number;
  /** Draw calls this module adds to the frame: 6 hull batches + 2 light batches. */
  readonly drawCalls: number;
  /** Triangles in one instance of each archetype, indexed by archetype id. */
  readonly trianglesPerArchetype: readonly number[];
  /** Triangles submitted this tier, across all eight batches. */
  readonly trianglesDrawn: number;
  /** Retired with the T4 glow selection controller; always 0 since T6R (every car is lit). */
  readonly glowRadiusM: number;
  /** Impostor rows of the current step: web and tour presence, both targets, and the drawn count. */
  readonly impostorRows: TrafficImpostorRows;
}

/** Nearest passing vehicle relative to the shuttle anchor, for Doppler audio and wake feedback. */
export interface TrafficPassByState {
  /** Permanent car ID (CPU prefix or independent city-web/tour ID). */
  readonly carId: number;
  /** Center-to-anchor distance in meters. */
  readonly distanceM: number;
  /** Signed range rate d(distance)/dt in m/s (negative when approaching, positive when receding). */
  readonly rangeRateMps: number;
  /** Relative speed magnitude |v_car - v_anchor| in m/s. */
  readonly relativeSpeedMps: number;
  /** Stereo lateral offset in shuttle frame: +1 right, -1 left. */
  readonly panRight: number;
}

export interface SkyriverTrafficOptions {
  /** The session seed. Drives deriveTrafficParams, so every peer sees the same swarm. */
  readonly seed: number;
  /** Starting tier. */
  readonly quality: TrafficQuality;
  /**
   * Highest carCount that setQuality() will ever be given. Buffers and per-car constants are
   * allocated once for this count, so tier changes allocate nothing. Defaults to quality.carCount.
   */
  readonly maxCarCount?: number;
  /**
   * Highest thrusterBudget that setQuality() will ever be given. The glow batch is allocated once for
   * this count. Defaults to quality.thrusterBudget.
   */
  readonly maxThrusterBudget?: number;
  /** R18: impostor capacity (the largest impostor count setQuality or setImpostorCount will be given). */
  readonly maxImpostors?: number;
  /** City cars by default. Sky placement also retains the upper ring sources. */
  readonly impostorPlacement?: ImpostorPlacement;
  /**
   * T4: permanent city-web sources, additional to the tier's impostor budget. Default 0, so every
   * existing caller keeps its exact allocations; the production boot sets it explicitly
   * (trafficWebs.TRAFFIC_WEB_SOURCE_COUNT). Only city placement accepts a nonzero count.
   *
   * These sources fill the declared flight volume away from the 12.8 km tour loop. They are
   * instances of the same impostor batch, so the draw-batch count is unchanged, and they lead the
   * independent block: one instance range is submitted per draw, so only its tail can shrink with
   * the tier. The permanent cohort is therefore inside every tier's prefix and the tour cohort keeps
   * its own prefix fade behind it.
   */
  readonly cityWebCount?: number;
  /**
   * The volume the swarm flows inside, normally the sim's CHASM_BOUNDS (the default) or T3's city
   * layout bounding box. The swarm is inset from it so vehicles never clip the tower walls.
   */
  readonly bounds?: TrafficBounds;
  /** Optional 1-D corridor probe ring for ambient and bounce lighting. */
  readonly probeRing?: CorridorProbeRing;
  /** Optional shared searchlight fixture uniforms. */
  readonly fixtureLights?: SkyriverFixtureLightUniforms;
  /** Optional shared volumetric environment uniforms. */
  readonly volumetricEnv?: SkyriverVolumetricEnvironment;
}

export type TrafficAdmissionBlockedReason = 'camera-unbound' | 'anchor-cohort-entry-unsupported' | 'no-hidden-route-point' | 'entry-budget-pending' | 'own-pose-visible';
export interface TrafficAdmissionEntryWitness {
  readonly timeS: number;
  readonly addressM: number;
  readonly position: readonly [number, number, number];
  readonly radiusM: number;
  readonly plane: 'near' | 'left' | 'right' | 'bottom' | 'top' | 'far';
  readonly candidateIndex: number;
  readonly viewMatrix: readonly number[];
  readonly projectionMatrix: readonly number[] | null;
}

export interface TrafficCarEvidence {
  readonly carId: number;
  readonly admissionPhase: 'initial' | 'route-entry' | 'blocked' | 'retired' | 'inactive';
  readonly presentationPhaseOffsetM: number;
  readonly admissionBlockedReason: TrafficAdmissionBlockedReason | null;
  readonly admissionEntryWitness: TrafficAdmissionEntryWitness | null;
  /** The search checks at most16 route addresses. Failure is not a whole-route visibility proof. */
  readonly admissionCandidateCount: number;
  readonly admissionRetryAtS: number | null;
  readonly prospectiveVisibility: number | null;
  /** Null means that this source pose was not evaluated in the current update. */
  readonly envelopeOutside: boolean | null;
  readonly envelopeRadiusM: number;
  /** Along-route speed. Fixed escorts use0 relative to the anchor. Escort3 uses its actual -330 m/s arc. */
  readonly sourceSignedSpeedMps: number;
  readonly poseTimeS: number | null;
  readonly poseEvaluated: boolean;
  /** Actual prospective Float32 hull row. Null if this update did not evaluate the ID. */
  readonly prospectiveHullMatrix: readonly number[] | null;
  readonly drawn: boolean;
  readonly requested: boolean;
  readonly admitted: boolean;
  readonly hullMeshName: string | null;
  readonly hullSlot: number;
  readonly streakSlot: number;
  readonly position: readonly [number, number, number];
  readonly physicalScale: number;
  readonly profileIndex: number;
  readonly visibility: number;
  readonly lampFade: number;
  readonly sourceStream: number;
  readonly sourceOriginM: number;
  readonly sourceTimeS: number;
  readonly projectedExtentCssPx: number;
  readonly allBehindNear: boolean;
  readonly nearCrossing: boolean;
  readonly projectionMode: 'view-frame' | 'sphere-compatibility';
  readonly trailMode: TrafficTrailMode;
  readonly trailModeWeight: number;
  readonly motion?: TrafficMotionEvidence;
  readonly cpu?: TrafficCpuTwinEvidence;
}

export interface TrafficCpuTwinEvidence {
  readonly twinSlot: number;
  readonly hullShare: number;
  readonly twinShare: number;
  readonly totalShare: number;
  readonly uploadGeneration: number;
  readonly twinPose?: readonly number[] | null;
  readonly twinState?: readonly number[] | null;
}

/**
 * The traffic swarm. Construct with createSkyriverTraffic(); add `objects` to the scene; call
 * update() once per rendered frame.
 */
export interface SkyriverTraffic {
  /** The eight meshes to add to the scene. Stable identities for the lifetime of the instance. */
  readonly objects: readonly Object3D[];

  /**
   * Re-evaluates every active car's transform and colour at continuous render time, and selects
   * the glow quads near the camera. Reuses render row buffers. Local response state is bounded.
   *
   * @param time   continuous render time: seconds, or {tick, alpha} from the projection + runner.
   * @param camera the camera's world position, used for glow selection and distance fade.
   */
  update(time: TrafficTime, camera: TrafficPoint): void;

  /**
   * Inverse vertical focal lengths per drawing-buffer pixel and CSS pixel.
   * The first value drives physical-pixel filtering. The second keeps lamp floors, culling, and
   * trail width stable in CSS pixels. Call on resize or DPR change.
   */
  setPixelAngle(inverseFocalLengthBufferPx: number, inverseFocalLengthCssPx: number): void;

  /** Binds the current camera view matrix and near plane distance in meters for projected hull size. */
  setCameraFrame(viewMatrix: ArrayLike<number>, nearM: number, projectionMatrix?: ArrayLike<number>): void;

  /**
   * T6R-2: the presented shuttle pose (sim turns for yaw) and its speed, m/s. The escort vehicles
   * fly in formation off it. Call once per frame before update().
   */
  setAnchor(x: number, y: number, z: number, yawTurns: number, speed: number, canyonV?: number, canyonX?: number): void;

  /** Supply the real player motion. This enables local traffic response. */
  setPlayerMotion(input: TrafficPlayerMotion | null): void;
  /** Bind accepted fixed-tick motion. The first non-null state requires the session forecast. */
  setEvasion(evasion: PlayerEvasionPose | null, forecast?: TrafficForecast, timeS?: number): void;

  /** R18 operator density test (?impostors=N): overrides the tier's impostor count; null restores it. */
  setImpostorCount(count: number | null): void;

  /** Switches tier. Allocation-free while quality.carCount <= the configured maxCarCount. */
  setQuality(quality: TrafficQuality): void;

  /** R16 A/B and perf: light trails off (false) or back to the tier's budget (true). */
  setTrailsAllowed(allowed: boolean): void;

  /** A fresh snapshot of the live counters. Not called per frame by this module. */
  stats(): TrafficStats;

  /** Nearest passing vehicle relative to the shuttle anchor on the last update(), or null. */
  nearestPassBy(): TrafficPassByState | null;

  /**
   * Diagnostic snapshot of actual current state for a permanent ID.
   * Reports actual current rows and state only.
   */
  carEvidence(permanentID: number): TrafficCarEvidence | null;

  /** Read the bounded local sensor and response counts. */
  interactionStats(): TrafficInteractionStats;

  /** Releases geometries, materials and the generated glow texture. */
  dispose(): void;
}
