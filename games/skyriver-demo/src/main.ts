import { EVASION_EVIDENCE_SCENARIOS, createEvasionEvidenceForecast, type EvasionEvidenceScenario } from './sim/evasionEvidence';
import { createSkyriverSimConfig, createInitialState, advanceState } from './sim/systems';
import { SKYRIVER_NEUTRAL_INPUT } from './sim/input';
import { prewarmTrafficNeighborhoodWorkspaces } from './world/trafficNeighborhood';
/**
 * @file main.ts - Skyriver boot: scene, runner, traffic, camera, audio, HUD, input, and frame loop.
 */
import {
  SKYRIVER_QUALITY,
  SKYRIVER_FRAME_DRAW_CALL_CEILING,
  SkyriverQualityTier,
  SkyriverScene,
  skyriverNextTierDown,
  type SkyriverDofMode,
  type SkyriverFrame,
  type SkyriverPostFxConfig,
  type SkyriverPostFxState,
  type SkyriverPresentationChain,
  type SkyriverRenderSettings,
} from './render/scene';
import type {
  SkyriverDistrictPalette,
  SkyriverDistrictSourceCounts,
  SkyriverDistrictSourceEvidence,
  SkyriverGeometryIdentity,
  SkyriverLightSource,
} from './render/city';
import type { SkyriverLandingPad, SkyriverSkyGate } from './render/sandboxCity';
import {
  prefetchBrowserCitySnapshot,
  prepareBrowserCitySnapshot,
  type SkyriverColdStartDiagnostic,
} from './render/citySnapshotLoader';
import { prepareBrowserBootBundle, type BootBundleLoadResult } from './render/bootBundleLoader';
import { writeThrustControl } from './render/thrustControl';
import { configureInitialSignMediaSize, prepareSignMediaAtlas, type SignMediaAtlasSize } from './render/signMedia';
import { prepareSignMaterialResolution } from './render/signShaders';
import {
  skyriverAltitudeStratumAt,
  skyriverSpatialDistrictAt,
  type SkyriverDistrict,
  type SkyriverDistrictModel,
} from './render/districts';
import type { SkyriverDistrictHazeEvidence } from './render/atmosphere';
import { TRAFFIC_QUALITY_TIERS, TRAFFIC_TICK_RATE_HZ, createSkyriverTraffic } from './render/traffic';
import { deriveImpostorAttributes, impostorFlow, impostorPosition } from './render/trafficStreams';
import { TRAFFIC_WEB_SOURCE_COUNT } from './render/trafficWebs';
import type { SkyriverTraffic, SkyriverTrafficOptions, TrafficImpostorRows, TrafficQuality } from './render/trafficTypes';
import { createSkyriverShuttle, type SkyriverShuttleTrafficLamps } from './render/shuttle';
import { createSkyriverShieldPulse, type SkyriverShieldPulse } from './render/shieldPulse';
import {
  createFlightPresenter,
  createWorldWakeSamples,
  sampleWorldWake,
  skyriverShuttleDrawPitchShare,
  type ShuttleWakePose,
} from './render/flightPresentation';
import { deriveBlockBoxes } from './world/solids';
import { SKYRIVER_PERIODIC_SPANS } from './world/flightBounds';
import { parseSpawnParam, type SkyriverSpawn } from './world/spawnParam';
import { warpCanyon } from './render/canyonWarp';
import {
  applyCameraPose,
  fitCameraFraming,
  type SkyriverFramingWitness,
  createCameraPoseScratch,
  writeCameraPose,
} from './render/cameraRig';
import {
  SKYRIVER_MAX_DELTA_MS,
  SKYRIVER_MAX_STEPS_PER_UPDATE,
  SKYRIVER_TICK_MS,
  createSkyriverRunnerSession,
  type SkyriverHudEvent,
  type SkyriverRenderState,
  type SkyriverRunnerSession,
} from './sim/session';
import {
  SKYRIVER_BOOST_FULL_SECONDS,
  skyriverBoostFuelRemaining,
  skyriverBoostMultiplier,
} from './sim/systemsCore';
import { createSkyriverFlightAudio, type SkyriverFlightAudio } from './audio/flightAudio';
import { createSkyriverHud, type SkyriverHud, type SkyriverHudNavigationState } from './ui/hud';
import {
  createLoadingVeil,
  SKYRIVER_LOADING_STAGE,
  type SkyriverLoadingVeil,
} from './ui/loadingVeil';
import { getFrameTimeline, FrameTimeline } from './diagnostics/frameTimeline';
import type { DetailTier, DetailWindowStats } from './render/districtDetailWindow';
import type { ArteryStreamStats } from './render/arteryStreams';
import type { StreetGlowStats } from './render/streetGlow';
import * as THREE from 'three';
import {
  nextControlPreset,
  controlDemand,
  createVirtualStick,
  pointerOrbitDelta,
  DEFAULT_KEY_BINDINGS,
  LEGACY_KEY_BINDINGS,
  ACTION_LABELS,
  FLIGHT_ACTIONS,
  isFlightBindingCode,
  type ActionBindings,
  type FlightAction,
  type ControlPreset,
  type SteerAim,
} from './controls';
import { createTouchController, type SkyriverTouchState } from './touch';
import { createMouseFlightPresentation, createChasePositionDamping } from './render/mouseFlight';
import { skyriverSolidQueryFor } from './world/solidQuery';
import { deriveCityDistrictField, queryDistrictFieldAt } from './world/districtField';
import { prepareControllerReader, readController, resolveControllerInput } from './controller';

/** Fixed world seed so every run and probe sees the same city and swarm. */
export const SKYRIVER_DEMO_SEED = 424242;

/** Boost tank full-duration scale in seconds. */
const BOOST_CAPACITY_SECONDS = SKYRIVER_BOOST_FULL_SECONDS;

/** Lower third of the viewport: press and hold there to boost on touch and legacy controls. */
const BOOST_ZONE_FRACTION = 2 / 3;

function fail(code: string): never {
  throw new Error(code);
}

/** Distance between adjacent accepted positions across the periodic world seam. */
function acceptedFlightDistance(a:Pick<SkyriverRenderState['flight'],'x'|'y'|'z'>,b:Pick<SkyriverRenderState['flight'],'x'|'y'|'z'>):number {
  let x=b.x-a.x,z=b.z-a.z;
  x-=Math.round(x/SKYRIVER_PERIODIC_SPANS.spanX)*SKYRIVER_PERIODIC_SPANS.spanX;
  z-=Math.round(z/SKYRIVER_PERIODIC_SPANS.spanZ)*SKYRIVER_PERIODIC_SPANS.spanZ;
  return Math.hypot(x,b.y-a.y,z);
}

function wrapDegrees360(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/* -------------------------------------------------------------------------------------------------
 * Quality-tier reconciliation (T3 scene tiers <-> T4 traffic tiers)
 * ------------------------------------------------------------------------------------------------*/

/**
 * Maps a scene quality tier onto T4 TrafficQuality.
 */
export function trafficQualityForTier(tier: SkyriverQualityTier): TrafficQuality {
  const scene = SKYRIVER_QUALITY[tier];
  const traffic = TRAFFIC_QUALITY_TIERS[tier];
  if (traffic === undefined) fail(`SKYRIVER_TIER_UNMAPPED: ${tier}`);
  if (traffic.carCount !== scene.cars) {
    fail(
      `SKYRIVER_TIER_CAR_COUNT_DRIFT: ${tier} scene=${scene.cars} traffic=${traffic.carCount}`,
    );
  }
  return { carCount: scene.cars, thrusterBudget: traffic.thrusterBudget, trails: traffic.trails, impostors: traffic.impostors };
}

/* -------------------------------------------------------------------------------------------------
 * Frame-time tier manager
 * ------------------------------------------------------------------------------------------------*/

const TIER_WINDOW_MS = 2000;
const TIER_WINDOW_SAMPLES = 512;
const TIER_DOWNGRADE_FPS = 50;
const TIER_UPGRADE_FPS = 58;
const TIER_UPGRADE_SUSTAIN_MS = 4000;
const TIER_COOLDOWN_MS = 3000;
const TIER_UPGRADE_RETRY_MS = 30000;

const TIER_DOWNGRADE_FRAME_MS = 1000 / TIER_DOWNGRADE_FPS;
const TIER_UPGRADE_FRAME_MS = 1000 / TIER_UPGRADE_FPS;

/**
 * Frame budget that the quality ladder holds, on every display.
 *
 * The game targets 60 fps. The ladder therefore judges frames against 60 fps even on a faster
 * display (120 Hz, 144 Hz). A display refresh rate does not set the budget. If it did, a 120 Hz
 * display would lower quality to hold 120 fps, which the game does not target.
 */
export const SKYRIVER_FRAME_BUDGET_MS = 1000 / 60;

/**
 * Hold after a step fails. A failure is a down step from that step. The failed step is blocked
 * for its hold, measured on the ladder clock (the sum of the sampled frame deltas, in ms). The
 * hold of a step doubles at each failure, up to SKYRIVER_LADDER_HOLD_MAX_MS.
 */
export const SKYRIVER_LADDER_HOLD_START_MS = 30000;
export const SKYRIVER_LADDER_HOLD_MAX_MS = 300000;

/**
 * A step earns trust when the ladder has been at that step or above for this long with no down
 * step. Its hold then returns to SKYRIVER_LADDER_HOLD_START_MS.
 */
export const SKYRIVER_LADDER_TRUST_MS = 60000;

const TIER_LADDER: readonly SkyriverQualityTier[] = Object.freeze([
  SkyriverQualityTier.High,
  SkyriverQualityTier.Medium,
  SkyriverQualityTier.Low,
]);

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface DepthProbeReadback {
  readonly width: number;
  readonly height: number;
  readonly sourceUuid: string;
  readonly packingShader: string;
  readonly quantization: string;
  readonly probeDraws: number;
  readonly sha256Hex: string;
}

async function depthProbeReadback(
  packed: {
    readonly bytes: Uint8Array;
    readonly width: number;
    readonly height: number;
    readonly sourceUuid: string;
    readonly packingShader: string;
    readonly quantization: string;
    readonly probeDraws: number;
  } | null,
): Promise<DepthProbeReadback | null> {
  if (packed === null) return null;
  return {
    width: packed.width,
    height: packed.height,
    sourceUuid: packed.sourceUuid,
    packingShader: packed.packingShader,
    quantization: packed.quantization,
    probeDraws: packed.probeDraws,
    sha256Hex: await sha256Hex(packed.bytes),
  };
}

function nextTierUp(tier: SkyriverQualityTier): SkyriverQualityTier | null {
  const index = TIER_LADDER.indexOf(tier);
  return index > 0 ? TIER_LADDER[index - 1]! : null;
}

/**
 * Detects initial quality tier from device hints.
 */
export function detectDeviceTier(): SkyriverQualityTier {
  if (typeof window === 'undefined') return SkyriverQualityTier.High;

  if (typeof window.matchMedia === 'function') {
    try {
      const isCoarse = window.matchMedia('(pointer: coarse)').matches;
      const hasFine = window.matchMedia('(any-pointer: fine)').matches;
      if (isCoarse && !hasFine) {
        return SkyriverQualityTier.Low;
      }
    } catch {
      // Ignore matchMedia evaluation errors.
    }
  }

  if (typeof navigator !== 'undefined') {
    const memory: unknown = Reflect.get(navigator, 'deviceMemory');
    if (typeof memory === 'number' && Number.isFinite(memory) && memory > 0) {
      if (memory <= 4) {
        return SkyriverQualityTier.Low;
      }
    }
  }

  if (
    typeof navigator.hardwareConcurrency === 'number'
    && Number.isFinite(navigator.hardwareConcurrency)
    && navigator.hardwareConcurrency > 0
  ) {
    if (navigator.hardwareConcurrency <= 4) {
      return SkyriverQualityTier.Low;
    }
  }

  return SkyriverQualityTier.High;
}

export interface InitialTierDecision {
  readonly tier: SkyriverQualityTier;
  readonly isPinned: boolean;
}

/**
 * Resolves initial tier for boot or app creation.
 */
export function resolveInitialTier(
  searchParams?: URLSearchParams | null,
  optionsTier?: SkyriverQualityTier,
): InitialTierDecision {
  if (optionsTier !== undefined) {
    return { tier: optionsTier, isPinned: false };
  }

  const rawTier = searchParams?.get('tier');
  if (rawTier === 'low') {
    return { tier: SkyriverQualityTier.Low, isPinned: true };
  }
  if (rawTier === 'medium') {
    return { tier: SkyriverQualityTier.Medium, isPinned: true };
  }
  if (rawTier === 'high') {
    return { tier: SkyriverQualityTier.High, isPinned: true };
  }

  return { tier: detectDeviceTier(), isPinned: false };
}

export interface SkyriverTierPreparationHandle {
  commit(): void;
  dispose(): void;
}

export type SkyriverTierPreparationCallback = (
  nextTier: SkyriverQualityTier,
  signal?: AbortSignal,
) => Promise<SkyriverTierPreparationHandle>;

export type SkyriverQualityStepId =
  | 'low'
  | 'low-plus'
  | 'medium'
  | 'medium-high'
  | 'high-balanced'
  | 'high';

export interface SkyriverQualityStepSpec {
  readonly stepIndex: 0 | 1 | 2 | 3 | 4 | 5;
  readonly id: SkyriverQualityStepId;
  readonly tier: SkyriverQualityTier;
  readonly dpr: number;
  readonly cars: number;
  readonly thrusterBudget: number;
  readonly impostors: number;
  readonly totalImpostors: number;
  /** Tour rows present this step. The web rows are totalImpostors minus CPU twins minus this count. */
  readonly tourImpostors: number;
  /** Far-field artery sprites this step: a prefix of the car table, faded over 0.6 s on a change. */
  readonly arterySprites: number;
  readonly dofMode: SkyriverDofMode;
  /** District detail window: load radius in metres, row density (0..1), and row capacity. */
  readonly detailRadiusM: number;
  readonly detailDensity: number;
  readonly detailCapacity: number;
  readonly rainStreaks: true;
}

/*
 * Tour rows per step. The four lower steps draw fewer tour rows than the High steps. A tour row near
 * the camera becomes a full hull, and each hull costs CPU time. Task T8m measured this at Low: with
 * 8,000 tour rows, the non-idle frame time was 2.0 times the time of the build with no tour rows.
 * Task T8n set the lower counts with the planner: 5,000 (low), 7,500 (low-plus), 10,000 (medium) and
 * 14,000 (medium-high). The totals did not change. The web rows are the total minus the CPU twins
 * minus the tour rows.
 */
export const SKYRIVER_QUALITY_STEPS: readonly SkyriverQualityStepSpec[] = Object.freeze([
  {
    stepIndex: 0,
    detailRadiusM: 1000,
    detailDensity: 0.25,
    detailCapacity: 16000,
    id: 'low',
    tier: SkyriverQualityTier.Low,
    dpr: 0.75,
    cars: 600,
    thrusterBudget: 500,
    impostors: 60000,
    totalImpostors: 60000,
    tourImpostors: 5000,
    arterySprites: 12000,
    dofMode: 'off',
    rainStreaks: true,
  },
  {
    stepIndex: 1,
    detailRadiusM: 1300,
    detailDensity: 0.40,
    detailCapacity: 38000,
    id: 'low-plus',
    tier: SkyriverQualityTier.Low,
    dpr: 0.85,
    cars: 900,
    thrusterBudget: 750,
    impostors: 75000,
    totalImpostors: 75000,
    tourImpostors: 7500,
    arterySprites: 20000,
    dofMode: 'off',
    rainStreaks: true,
  },
  {
    stepIndex: 2,
    detailRadiusM: 1600,
    detailDensity: 0.55,
    detailCapacity: 48000,
    id: 'medium',
    tier: SkyriverQualityTier.Medium,
    dpr: 1.00,
    cars: 1200,
    thrusterBudget: 1200,
    impostors: 90000,
    totalImpostors: 90000,
    tourImpostors: 10000,
    arterySprites: 36000,
    dofMode: 'off',
    rainStreaks: true,
  },
  {
    stepIndex: 3,
    detailRadiusM: 1900,
    detailDensity: 0.70,
    detailCapacity: 80000,
    id: 'medium-high',
    tier: SkyriverQualityTier.Medium,
    dpr: 1.00,
    cars: 1500,
    thrusterBudget: 1500,
    impostors: 100000,
    totalImpostors: 100000,
    tourImpostors: 14000,
    arterySprites: 60000,
    dofMode: 'off',
    rainStreaks: true,
  },
  {
    stepIndex: 4,
    detailRadiusM: 2200,
    detailDensity: 0.85,
    detailCapacity: 93000,
    id: 'high-balanced',
    tier: SkyriverQualityTier.High,
    dpr: 1.10,
    cars: 1800,
    thrusterBudget: 1800,
    impostors: 106000,
    totalImpostors: 106000,
    tourImpostors: 17600,
    arterySprites: 90000,
    dofMode: 'off',
    rainStreaks: true,
  },
  {
    stepIndex: 5,
    detailRadiusM: 2600,
    detailDensity: 1.0,
    detailCapacity: 120000,
    id: 'high',
    tier: SkyriverQualityTier.High,
    dpr: 1.25,
    cars: 2400,
    thrusterBudget: 2400,
    impostors: 106000,
    totalImpostors: 106000,
    tourImpostors: 17600,
    arterySprites: 120000,
    dofMode: 'fused',
    rainStreaks: true,
  },
]);

/** The district detail window values of one quality step. */
export function detailTierForStep(step: SkyriverQualityStepSpec): DetailTier {
  return { radiusM: step.detailRadiusM, density: step.detailDensity, capacity: step.detailCapacity };
}

export function trafficQualityForStep(step: SkyriverQualityStepSpec): TrafficQuality {
  const base = TRAFFIC_QUALITY_TIERS[step.tier];
  return {
    carCount: step.cars,
    thrusterBudget: step.thrusterBudget,
    trails: base.trails,
    impostors: step.impostors,
    totalImpostors: step.totalImpostors,
    tourImpostors: step.tourImpostors,
  };
}

export function skyriverAppTrafficOptions(
  seed: number,
  _optionsImpostors?: number,
): Pick<
  SkyriverTrafficOptions,
  'seed' | 'quality' | 'maxCarCount' | 'maxThrusterBudget' | 'maxImpostors' | 'cityWebCount'
> {
  const topQuality = trafficQualityForTier(SkyriverQualityTier.High);
  const maxTourAndTwinImpostors = Math.max(
    topQuality.impostors,
    ...SKYRIVER_QUALITY_STEPS.map(s => s.totalImpostors - TRAFFIC_WEB_SOURCE_COUNT),
  );
  return {
    seed,
    quality: topQuality,
    maxCarCount: topQuality.carCount,
    maxThrusterBudget: topQuality.thrusterBudget,
    maxImpostors: maxTourAndTwinImpostors,
    cityWebCount: TRAFFIC_WEB_SOURCE_COUNT,
  };
}

export interface SkyriverTierSampleInput {
  readonly rawDeltaMs: number;
  readonly cpuMs?: number;
}

export interface SkyriverTierManager {
  sample(frameMsOrInput: number | SkyriverTierSampleInput): SkyriverQualityTier;
  readonly tier: SkyriverQualityTier;
  readonly stepId: SkyriverQualityStepId;
  readonly stepIndex: number;
  readonly stepSpec: SkyriverQualityStepSpec;
  readonly averageFrameMs: number;
  readonly p95FrameMs: number;
  readonly p95CpuMs: number;
  /** Display refresh estimate. Diagnostic only. The ladder does not use it. */
  readonly estimatedVblankMs: number;
  /** Frame budget the ladder holds. Always 60 fps. */
  readonly frameBudgetMs: number;
  readonly fps: number;
  readonly auto: boolean;
  /** Ladder clock: the sum of the sampled frame deltas, in ms. reset() does not move it back. */
  readonly clockMs: number;
  /** The lowest step above the current step that is blocked on the ladder clock, or null. */
  readonly blockedStepAbove: number | null;
  /** Ms until blockedStepAbove is free. 0 when no step above the current step is blocked. */
  readonly blockedMsRemaining: number;
  /** The hold that a failure of this step would receive now. Throws for an index out of range. */
  holdMsFor(step: number): number;
  pin(tier: SkyriverQualityTier): void;
  pinStep?(step: SkyriverQualityStepId | number): void;
  resumeAuto(): void;
  /** Clears the window, the holds and the trust timers. The ladder clock keeps running. */
  reset(): void;
  dispose(): void;
}

export function createSkyriverTierManager(
  initialTier: SkyriverQualityTier,
  onChange: (tier: SkyriverQualityTier) => void,
  onPrepare?: SkyriverTierPreparationCallback,
): SkyriverTierManager {
  // Common state
  let tier = initialTier;
  let targetTier = initialTier;
  let stepIndex = initialTier === SkyriverQualityTier.Low ? 0 : initialTier === SkyriverQualityTier.Medium ? 2 : 5;
  let auto = true;
  let pendingHandle: SkyriverTierPreparationHandle | null = null;
  let pendingController: AbortController | null = null;
  let isDisposed = false;

  // Legacy 3-tier state
  const samples = new Float64Array(TIER_WINDOW_SAMPLES);
  let head = 0;
  let count = 0;
  let windowMs = 0;
  let sum = 0;
  let headroomMs = 0;
  let cooldownMs = 0;
  let upgradeRetryMs = 0;

  // Modern 6-step p95 ladder state. The budget is SKYRIVER_FRAME_BUDGET_MS (60 fps on every display).
  const ladderDeltas = new Float64Array(TIER_WINDOW_SAMPLES);
  const ladderCpus = new Float64Array(TIER_WINDOW_SAMPLES);
  const sortScratch = new Float64Array(TIER_WINDOW_SAMPLES);
  let ladderHead = 0;
  let ladderCount = 0;
  let ladderWindowSumMs = 0;
  let ladderCooldownMs = 0;
  let ladderUpgradeSustainMs = 0;

  // Holds. A failed step (a down step from it) is blocked on the ladder clock. The clock is the sum
  // of the sampled frame deltas. It is never reset, so each block time stays comparable.
  const LADDER_STEP_COUNT = SKYRIVER_QUALITY_STEPS.length;
  let ladderClockMs = 0;
  const ladderBlockedUntilMs = new Float64Array(LADDER_STEP_COUNT);
  const ladderHoldMs = new Float64Array(LADDER_STEP_COUNT).fill(SKYRIVER_LADDER_HOLD_START_MS);
  // Ms the ladder has been continuously at or above each step with no down step.
  const ladderCalmMs = new Float64Array(LADDER_STEP_COUNT);

  function quantile(src: Float64Array, n: number, q: number): number {
    for (let i = 0; i < n; i++) {
      sortScratch[i] = src[(ladderHead - n + i + TIER_WINDOW_SAMPLES) % TIER_WINDOW_SAMPLES]!;
    }
    const sub = sortScratch.subarray(0, n).sort();
    return sub[Math.min(n - 1, Math.floor(n * q))]!;
  }

  // Diagnostic only: an estimate of the display refresh from the median frame delta. The ladder
  // judges frames against SKYRIVER_FRAME_BUDGET_MS, not against this value.
  function estimateVblankMs(p50Delta: number): number {
    if (p50Delta < 10.5) return 1000 / 120; // 8.33 ms
    if (p50Delta < 15.2) return 1000 / 72;  // 13.89 ms
    return 1000 / 60;                       // 16.67 ms
  }

  // Clears the sample windows only. Holds, trust timers and the clock are kept. A tier change calls
  // this, so the down step that caused the change keeps its hold.
  function resetWindow(): void {
    head = 0;
    count = 0;
    windowMs = 0;
    sum = 0;
    headroomMs = 0;
    ladderHead = 0;
    ladderCount = 0;
    ladderWindowSumMs = 0;
    ladderUpgradeSustainMs = 0;
  }

  function clearHolds(): void {
    ladderBlockedUntilMs.fill(0);
    ladderHoldMs.fill(SKYRIVER_LADDER_HOLD_START_MS);
    ladderCalmMs.fill(0);
  }

  function reset(): void {
    resetWindow();
    clearHolds();
  }

  function checkLadderStep(step: number): number {
    if (!Number.isInteger(step) || step < 0 || step >= LADDER_STEP_COUNT) {
      fail(`SKYRIVER_LADDER_STEP_RANGE: ${step}`);
    }
    return step;
  }

  /** A down step from `step`: block it for its hold, then double that hold up to the limit. */
  function failStep(step: number): void {
    ladderBlockedUntilMs[step] = ladderClockMs + ladderHoldMs[step]!;
    ladderHoldMs[step] = Math.min(ladderHoldMs[step]! * 2, SKYRIVER_LADDER_HOLD_MAX_MS);
    ladderCalmMs.fill(0);
  }

  /** The lowest step above the current step that is still blocked, or null. */
  function nextBlockedStep(): number | null {
    for (let k = stepIndex + 1; k < LADDER_STEP_COUNT; k++) {
      if (ladderClockMs < ladderBlockedUntilMs[k]!) return k;
    }
    return null;
  }

  function abortPending(): void {
    if (pendingController !== null) {
      const controller = pendingController;
      pendingController = null;
      controller.abort();
    }
    if (pendingHandle !== null) {
      pendingHandle.dispose();
      pendingHandle = null;
    }
  }

  function applyTierChange(next: SkyriverQualityTier, handle?: SkyriverTierPreparationHandle): void {
    handle?.commit();
    if (TIER_LADDER.indexOf(next) > TIER_LADDER.indexOf(tier)) {
      upgradeRetryMs = TIER_UPGRADE_RETRY_MS;
    }
    tier = next;
    targetTier = next;
    cooldownMs = TIER_COOLDOWN_MS;
    ladderCooldownMs = TIER_COOLDOWN_MS;
    resetWindow();
    onChange(next);
  }

  function applyStepChange(newStep: number): void {
    const nextSpec = SKYRIVER_QUALITY_STEPS[newStep]!;
    stepIndex = newStep;
    if (nextSpec.tier !== tier) {
      requestChange(nextSpec.tier);
    } else {
      onChange(tier);
    }
  }

  function requestChange(next: SkyriverQualityTier): void {
    if (isDisposed) return;
    if (next === tier) {
      abortPending();
      targetTier = tier;
      return;
    }

    if (onPrepare === undefined) {
      abortPending();
      applyTierChange(next);
      return;
    }

    if (next === targetTier && pendingController !== null) {
      return;
    }

    abortPending();
    targetTier = next;
    const controller = new AbortController();
    pendingController = controller;

    onPrepare(next, controller.signal)
      .then((handle) => {
        if (isDisposed || controller.signal.aborted || pendingController !== controller) {
          handle.dispose();
          return;
        }
        pendingController = null;
        pendingHandle = handle;
        applyTierChange(next, handle);
        pendingHandle = null;
      })
      .catch(() => {
        if (pendingController === controller) {
          pendingController = null;
          targetTier = tier;
        }
      });
  }

  function sampleLegacy(frameMs: number): SkyriverQualityTier {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return tier;
    if (count === TIER_WINDOW_SAMPLES) {
      const oldest = samples[head]!;
      sum -= oldest;
      windowMs -= oldest;
      samples[head] = frameMs;
      head = (head + 1) % TIER_WINDOW_SAMPLES;
    } else {
      samples[(head + count) % TIER_WINDOW_SAMPLES] = frameMs;
      count += 1;
    }
    sum += frameMs;
    windowMs += frameMs;

    while (count > 1 && windowMs - samples[head]! >= TIER_WINDOW_MS) {
      const oldest = samples[head]!;
      sum -= oldest;
      windowMs -= oldest;
      head = (head + 1) % TIER_WINDOW_SAMPLES;
      count -= 1;
    }

    if (cooldownMs > 0) cooldownMs -= frameMs;
    if (upgradeRetryMs > 0) upgradeRetryMs -= frameMs;
    if (!auto || cooldownMs > 0 || windowMs < TIER_WINDOW_MS) return tier;

    const average = sum / count;
    if (average > TIER_DOWNGRADE_FRAME_MS) {
      headroomMs = 0;
      const down = skyriverNextTierDown(tier);
      if (down !== null) {
        stepIndex = down === SkyriverQualityTier.Low ? 0 : 2;
        requestChange(down);
      }
      return tier;
    }

    if (average < TIER_UPGRADE_FRAME_MS && upgradeRetryMs <= 0) {
      headroomMs += frameMs;
      if (headroomMs >= TIER_UPGRADE_SUSTAIN_MS) {
        const up = nextTierUp(tier);
        headroomMs = 0;
        if (up !== null) {
          stepIndex = up === SkyriverQualityTier.High ? 5 : 2;
          requestChange(up);
        }
      }
      return tier;
    }

    headroomMs = 0;
    return tier;
  }

  function sampleLadder(rawDeltaMs: number, cpuMs?: number): SkyriverQualityTier {
    if (!Number.isFinite(rawDeltaMs) || rawDeltaMs <= 0) return tier;
    const frameCpuMs = cpuMs ?? rawDeltaMs * 0.45;

    // Ladder clock and trust timers. A timer counts only while the ladder is at or above its step.
    ladderClockMs += rawDeltaMs;
    for (let k = 0; k < LADDER_STEP_COUNT; k++) {
      if (k <= stepIndex) {
        ladderCalmMs[k] = ladderCalmMs[k]! + rawDeltaMs;
        if (ladderCalmMs[k]! >= SKYRIVER_LADDER_TRUST_MS) {
          ladderHoldMs[k] = SKYRIVER_LADDER_HOLD_START_MS;
        }
      } else {
        ladderCalmMs[k] = 0;
      }
    }

    // Record sample in circular buffer
    if (ladderCount === TIER_WINDOW_SAMPLES) {
      const oldest = (ladderHead - ladderCount + TIER_WINDOW_SAMPLES) % TIER_WINDOW_SAMPLES;
      ladderWindowSumMs -= ladderDeltas[oldest]!;
      ladderCount -= 1;
    }
    ladderDeltas[ladderHead] = rawDeltaMs;
    ladderCpus[ladderHead] = frameCpuMs;
    ladderHead = (ladderHead + 1) % TIER_WINDOW_SAMPLES;
    ladderCount += 1;
    ladderWindowSumMs += rawDeltaMs;

    while (ladderCount > 2) {
      const oldest = (ladderHead - ladderCount + TIER_WINDOW_SAMPLES) % TIER_WINDOW_SAMPLES;
      if (ladderWindowSumMs - ladderDeltas[oldest]! < TIER_WINDOW_MS) break;
      ladderWindowSumMs -= ladderDeltas[oldest]!;
      ladderCount -= 1;
    }

    sum = ladderWindowSumMs;
    count = ladderCount;

    if (ladderCooldownMs > 0) {
      ladderCooldownMs = Math.max(0, ladderCooldownMs - rawDeltaMs);
      ladderUpgradeSustainMs = 0;
      return tier;
    }

    if (!auto || ladderWindowSumMs < TIER_WINDOW_MS || ladderCount < 16) return tier;

    const avgMs = ladderWindowSumMs / ladderCount;
    const p95Delta = quantile(ladderDeltas, ladderCount, 0.95);
    const maxDelta = quantile(ladderDeltas, ladderCount, 0.99);
    const p95Cpu = quantile(ladderCpus, ladderCount, 0.95);

    const shouldDowngrade =
      avgMs > 18.0 ||
      p95Delta > SKYRIVER_FRAME_BUDGET_MS * 1.15 ||
      maxDelta > 45.0 ||
      p95Cpu > SKYRIVER_FRAME_BUDGET_MS * 0.80;

    if (shouldDowngrade) {
      ladderUpgradeSustainMs = 0;
      if (stepIndex > 0) {
        ladderCooldownMs = TIER_COOLDOWN_MS;
        failStep(stepIndex);
        applyStepChange(stepIndex - 1);
      }
      return tier;
    }

    const canUpgrade =
      p95Delta <= SKYRIVER_FRAME_BUDGET_MS * 1.03 &&
      maxDelta <= SKYRIVER_FRAME_BUDGET_MS * 1.12 &&
      p95Cpu <= SKYRIVER_FRAME_BUDGET_MS * 0.55;

    // A blocked step does not start the sustain timer. The up step waits for the block to end.
    const upTarget = stepIndex + 1;
    const upTargetBlocked = upTarget < LADDER_STEP_COUNT && ladderClockMs < ladderBlockedUntilMs[upTarget]!;

    if (canUpgrade && upTarget < LADDER_STEP_COUNT && !upTargetBlocked) {
      ladderUpgradeSustainMs += rawDeltaMs;
      if (ladderUpgradeSustainMs >= TIER_UPGRADE_SUSTAIN_MS) {
        ladderUpgradeSustainMs = 0;
        ladderCooldownMs = TIER_COOLDOWN_MS;
        applyStepChange(stepIndex + 1);
      }
    } else {
      ladderUpgradeSustainMs = 0;
    }

    return tier;
  }

  return {
    sample(frameMsOrInput: number | SkyriverTierSampleInput): SkyriverQualityTier {
      if (typeof frameMsOrInput === 'number') {
        return sampleLegacy(frameMsOrInput);
      }
      return sampleLadder(frameMsOrInput.rawDeltaMs, frameMsOrInput.cpuMs);
    },
    get tier(): SkyriverQualityTier {
      return SKYRIVER_QUALITY_STEPS[stepIndex]!.tier;
    },
    get stepId(): SkyriverQualityStepId {
      return SKYRIVER_QUALITY_STEPS[stepIndex]!.id;
    },
    get stepIndex(): number {
      return stepIndex;
    },
    get stepSpec(): SkyriverQualityStepSpec {
      return SKYRIVER_QUALITY_STEPS[stepIndex]!;
    },
    get averageFrameMs(): number {
      return count === 0 ? 0 : sum / count;
    },
    get p95FrameMs(): number {
      return ladderCount < 2 ? (count === 0 ? 0 : sum / count) : quantile(ladderDeltas, ladderCount, 0.95);
    },
    get p95CpuMs(): number {
      return ladderCount < 2 ? 0 : quantile(ladderCpus, ladderCount, 0.95);
    },
    get estimatedVblankMs(): number {
      if (ladderCount < 2) return 1000 / 60;
      return estimateVblankMs(quantile(ladderDeltas, ladderCount, 0.50));
    },
    get frameBudgetMs(): number {
      return SKYRIVER_FRAME_BUDGET_MS;
    },
    get fps(): number {
      const average = count === 0 ? 0 : sum / count;
      return average > 0 ? 1000 / average : 0;
    },
    get auto(): boolean {
      return auto;
    },
    get clockMs(): number {
      return ladderClockMs;
    },
    get blockedStepAbove(): number | null {
      return nextBlockedStep();
    },
    get blockedMsRemaining(): number {
      const blocked = nextBlockedStep();
      return blocked === null ? 0 : ladderBlockedUntilMs[blocked]! - ladderClockMs;
    },
    holdMsFor(step: number): number {
      return ladderHoldMs[checkLadderStep(step)]!;
    },
    pin(next: SkyriverQualityTier): void {
      auto = false;
      clearHolds();
      stepIndex = next === SkyriverQualityTier.Low ? 0 : next === SkyriverQualityTier.Medium ? 2 : 5;
      if (next === tier) {
        abortPending();
        targetTier = tier;
        onChange(tier);
      } else {
        requestChange(next);
      }
    },
    pinStep(step: SkyriverQualityStepId | number): void {
      auto = false;
      const idx = typeof step === 'number'
        ? Math.max(0, Math.min(SKYRIVER_QUALITY_STEPS.length - 1, step))
        : SKYRIVER_QUALITY_STEPS.findIndex(s => s.id === step);
      if (idx >= 0) {
        clearHolds();
        applyStepChange(idx);
      }
    },
    resumeAuto(): void {
      auto = true;
      reset();
      cooldownMs = TIER_COOLDOWN_MS;
      ladderCooldownMs = TIER_COOLDOWN_MS;
      if (pendingController !== null) {
        abortPending();
        targetTier = tier;
      }
    },
    reset,
    dispose(): void {
      isDisposed = true;
      abortPending();
    },
  };
}

/* -------------------------------------------------------------------------------------------------
 * The app
 * ------------------------------------------------------------------------------------------------*/

export interface SkyriverAppOptions {
  readonly root: HTMLElement;
  readonly seed?: number;
  readonly startMode?: 'autopilot' | 'freefly';
  /** Free-flight start pose from `?spawn=`, already validated by parseSpawnParam. */
  readonly spawn?: SkyriverSpawn;
  readonly controls?: ControlPreset;
  readonly tier?: SkyriverQualityTier;
  readonly debug?: boolean;
  /** False hides the frame bar in flight (`?framebar=0`). It still shows while paused or with debug on. */
  readonly frameBar?: boolean;
  readonly impostors?: number;
  readonly bootAnchorMs?: number;
  readonly onFirstFrameSubmitted?: (firstFrameMs: number) => void;
  readonly onStartupError?: (error: unknown) => void;
}

export interface SkyriverAppStats {
  readonly tick: number;
  readonly alpha: number;
  readonly mode: number;
  readonly speed: number;
  readonly boosting: boolean;
  readonly tier: SkyriverQualityTier;
  readonly fps: number;
  readonly averageFrameMs: number;
  readonly drawCalls: number;
  readonly drawCallBudget: number;
  readonly cars: number;
  readonly thrusters: number;
  readonly frames: number;
  readonly rollbacks: number;
  readonly paused: boolean;
  readonly maxTickJump: number;
  readonly firstFrameMs: number | null;
  readonly adapter: string | null;
  /** Frame budget the quality ladder holds. Always 60 fps. */
  readonly frameBudgetMs: number;
  /** Display refresh estimate. Diagnostic only. The ladder does not use it. */
  readonly estimatedVblankMs: number;
  /** District detail window: active and pending cells, rows in use, capacity, overflow, radius, density. */
  readonly districtDetail: DetailWindowStats;
  /** Impostor rows of the current step: web and tour presence, their targets, and the drawn count. */
  readonly impostorRows: TrafficImpostorRows;
  /** Far-field artery streams: arteries, length, sprites in use, the step value and the fade. */
  readonly arteryStreams: ArteryStreamStats;
  /** T12g: the street glow mesh. Its instance count (one per ground deck) and its draw-call count. */
  readonly streetGlow: StreetGlowStats;
}

export interface SkyriverCameraFraming {
  readonly witness: SkyriverFramingWitness;
  readonly corners: readonly number[];
  readonly aspect: number;
}

export interface SkyriverApp {
  readonly scene: SkyriverScene;
  readonly traffic: SkyriverTraffic;
  readonly session: SkyriverRunnerSession;
  readonly hud: SkyriverHud;
  readonly audio: SkyriverFlightAudio;
  readonly tiers: SkyriverTierManager;
  readonly shieldPulse: SkyriverShieldPulse;
  readonly timeline: FrameTimeline;
  triggerShieldPulse(pose?: { readonly x: number; readonly y: number; readonly z: number }): void;
  start(): Promise<void>;
  suspend(): void;
  resume(): void;
  togglePause(): boolean;
  stepTick(count?: number): void;
  readonly suspended: boolean;
  stats(): SkyriverAppStats;
  resetTickJump(): void;
  renderState(): SkyriverRenderState | null;
  cameraFraming(): SkyriverCameraFraming | null;
  touchState(): SkyriverTouchState;
  dispose(): void;
}

export function detectCoarsePointer(win: Window | null): boolean {
  if (win === null || typeof win.matchMedia !== 'function') return false;
  try {
    return win.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

export function createSkyriverApp(options: SkyriverAppOptions): SkyriverApp {
  const root = options.root;
  const doc = root.ownerDocument;
  const seed = options.seed ?? SKYRIVER_DEMO_SEED;
  const startMode = options.startMode ?? 'autopilot';
  let controlsPreset: ControlPreset = options.controls ?? (detectCoarsePointer(doc.defaultView) ? 'touch' : 'mouse');
  const controlsPinned = options.controls !== undefined;
  const initialTier = options.tier ?? (typeof window !== 'undefined' ? detectDeviceTier() : SkyriverQualityTier.High);
  const initialMediaSize: SignMediaAtlasSize = initialTier === SkyriverQualityTier.Low ? 1024 : 2048;
  configureInitialSignMediaSize(initialMediaSize);

  if (root.style.position === '') root.style.position = 'relative';
  root.style.width = '100%';
  root.style.height = '100%';
  root.style.overflow = 'hidden';
  root.style.background = '#04060b';

  const canvas = doc.createElement('canvas');
  canvas.id = 'skyriver-canvas';
  canvas.tabIndex = 0;
  canvas.ariaLabel = 'Flight view';
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  root.appendChild(canvas);

  const scene = new SkyriverScene({ canvas, seed, tier: initialTier });
  const audio = createSkyriverFlightAudio(true);

  const volumetricEnv = scene.getVolumetricEnvironment();
  const traffic = createSkyriverTraffic({
    ...skyriverAppTrafficOptions(seed, options.impostors),
    fixtureLights: scene.atmosphere.fixtures.uniforms,
    volumetricEnv,
  });
  const trafficPlayerMotion = { timeS: 0, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, radiusM: 14 };
  traffic.setQuality(trafficQualityForTier(initialTier));
  if (options.impostors !== undefined) traffic.setImpostorCount(options.impostors);
  for (const object of traffic.objects) scene.scene.add(object);
  scene.registerStageRoles(traffic.objects);

  const trafficHullMaterial = (traffic.objects[0] as THREE.InstancedMesh).material as THREE.MeshBasicMaterial;
  const trafficLamps = trafficHullMaterial.userData.nearestCarLamps as SkyriverShuttleTrafficLamps | undefined;
  const shuttle = createSkyriverShuttle({
    depthFade: scene.depthFade,
    lights: scene.city.lightSources(),
    fixtureLights: scene.atmosphere.fixtures.uniforms,
    trafficLamps,
    volumetricEnv,
  });
  const shuttleHullMaterial = (shuttle.objects[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
  const syncShuttleTrafficLamps = shuttleHullMaterial.userData.syncTrafficLamps as ((lamps: SkyriverShuttleTrafficLamps | undefined) => void) | undefined;

  const presenter = createFlightPresenter(seed);
  const cameraAuthority = deriveBlockBoxes(seed);
  const cameraSolids = skyriverSolidQueryFor(cameraAuthority);
  const mousePresentation = createMouseFlightPresentation();
  const chasePosition = createChasePositionDamping();
  const bindingSets: Record<Exclude<ControlPreset, 'controller'>, ActionBindings> = {
    mouse: DEFAULT_KEY_BINDINGS,
    legacy: LEGACY_KEY_BINDINGS,
    touch: DEFAULT_KEY_BINDINGS,
  };
  const cameraScratch = { orbitYaw: 0, orbitPitch: 0 };
  const touchController = createTouchController({
    canvas,
    getMode: () => renderState?.flight.mode ?? (startMode === 'freefly' ? 1 : 0),
    isTouchActive: () => controlsPreset === 'touch',
    canAcquireInput: () => controlsPreset !== 'controller',
  });
  const wakeSamples = createWorldWakeSamples();
  const thrustControl = { yaw: 0, pitch: 0 };
  const emptyWakeHistory: readonly SkyriverRenderState[] = [];
  for (const object of shuttle.objects) scene.scene.add(object);
  scene.registerStageRoles(shuttle.objects);

  const shieldPulse = createSkyriverShieldPulse();
  scene.scene.add(shieldPulse.mesh);
  scene.registerStageRoles([shieldPulse.mesh]);

  // Sandbox exploration discovery state (16 rooftop landing pads, 12 aerial sky-gates).
  const landingPads = scene.sandboxCity.landingPads;
  const skyGates = scene.sandboxCity.skyGates;
  const visitedPads = new Array<boolean>(landingPads.length).fill(false);
  const clearedGates = new Array<boolean>(skyGates.length).fill(false);
  let visitedPadCount = 0;
  let clearedGateCount = 0;
  let nearMissWake = 0;
  let nearMissSign = 1;
  let lastNearMissCarId = -1;
  let lastNearMissTimeSec = -10;

  function triggerBuildingSurfacePulse(pose: { readonly x: number; readonly y: number; readonly z: number }): void {
    const eps = 0.5;
    const g0 = cameraSolids.gap(pose.x, pose.y, pose.z);
    const gx = cameraSolids.gap(pose.x + eps, pose.y, pose.z) - cameraSolids.gap(pose.x - eps, pose.y, pose.z);
    const gy = cameraSolids.gap(pose.x, pose.y + eps, pose.z) - cameraSolids.gap(pose.x, pose.y - eps, pose.z);
    const gz = cameraSolids.gap(pose.x, pose.y, pose.z + eps) - cameraSolids.gap(pose.x, pose.y, pose.z - eps);
    const gLen = Math.hypot(gx, gy, gz);
    if (gLen > 1e-4 && Number.isFinite(g0) && g0 < 40) {
      const nx = gx / gLen;
      const ny = gy / gLen;
      const nz = gz / gLen;
      const offsetToWall = Math.max(0, g0 - 0.35);
      shieldPulse.trigger({
        x: pose.x - nx * offsetToWall,
        y: pose.y - ny * offsetToWall,
        z: pose.z - nz * offsetToWall,
      });
      shieldPulse.orient?.(nx, ny, nz);
    } else {
      shieldPulse.trigger(pose);
    }
  }

  const evidenceValue = new URLSearchParams(window.location.search).get('evasionEvidence') ?? 'ambient';
  if (!(EVASION_EVIDENCE_SCENARIOS as readonly string[]).includes(evidenceValue)) throw new Error('SKYRIVER_EVASION_SCENARIO_INVALID');
  const evasionScenario = evidenceValue as EvasionEvidenceScenario;
  const bootSimConfig = createSkyriverSimConfig(seed, startMode, options.spawn);
  const evasionForecast = createEvasionEvidenceForecast(bootSimConfig, evasionScenario);
  const session = createSkyriverRunnerSession(seed, startMode, evasionScenario, options.spawn);
  const timeline = getFrameTimeline();
  let lastRafNowMs: number | null = null;
  let cachedHullMeshes: THREE.InstancedMesh[] | null = null;
  let cachedImpostorMesh: THREE.Mesh | null = null;
  let firstFrameCapacitiesRecorded = false;
  let cachedHullCapacities: Record<string, number> | null = null;
  let cachedImpostorCapacity: number | null = null;
  const prevLabelCounts: Record<string, number> = {};
  let presentationEpoch = 0;
  presenter.resetTimeline(presentationEpoch);
  let observedRollbackCount = session.runner.rollbackCount;
  let observedLifecycle = runnerLifecycleIdentity();

  function runnerLifecycleIdentity(): string {
    const lifecycle = session.runner.lifecycle;
    return 'mode' in lifecycle ? `${lifecycle.state}:${lifecycle.mode}` : lifecycle.state;
  }

  function resetPresentationTimeline(): void {
    presentationEpoch += 1;
    presenter.resetTimeline(presentationEpoch);
    mousePresentation.reset();
    chasePosition.reset();
    nearMissWake = 0;
    observedRollbackCount = session.runner.rollbackCount;
    observedLifecycle = runnerLifecycleIdentity();
  }

  function syncPresentationTimeline(): void {
    const rollbackCount = session.runner.rollbackCount;
    const lifecycle = runnerLifecycleIdentity();
    if (rollbackCount !== observedRollbackCount || lifecycle !== observedLifecycle) {
      resetPresentationTimeline();
    }
  }

  const hud = createSkyriverHud({
    root,
    debug: options.debug === true,
    frameBar: options.frameBar !== false,
    initialMode: startMode === 'freefly' ? 1 : 0,
    initialPreset: controlsPreset,
    initialAudioMuted: audio.muted,
    onPresetChange: (preset) => {
      audio.unlock();
      selectControls(preset);
      canvas.focus({ preventScroll: true });
    },
    onModeTap: () => {
      audio.unlock();
      clearControls();
      session.queueModeToggle();
    },
    onBoostDown: () => {
      audio.unlock();
      hudBoost = true;
      applyControlDemand();
    },
    onBoostUp: () => {
      hudBoost = false;
      applyControlDemand();
    },
    onPauseToggle: () => { toggleUserPause(); },
    onStepBackTick: () => { stepOneTick(-1); },
    onStepTick: () => { stepOneTick(1); },
    onAudioToggle: () => {
      const muted = audio.toggleMuted();
      hud.setAudioMuted(muted);
      canvas.focus({ preventScroll: true });
    },
  });

  const tiers = createSkyriverTierManager(
    initialTier,
    (tier) => {
      const step = tiers.stepSpec;
      scene.setTier(step.tier, step.dpr);
      scene.setDetailTier(detailTierForStep(step));
      scene.setArterySprites(step.arterySprites);
      scene.setDofMode(step.dofMode);
      traffic.setQuality(trafficQualityForStep(step));
    },
    async (nextTier, signal) => {
      const nextSize: SignMediaAtlasSize = nextTier === SkyriverQualityTier.Low ? 1024 : 2048;
      const material = scene.city.signMesh.material;
      return prepareSignMaterialResolution(material, nextSize, signal);
    },
  );
  const initialStep = tiers.stepSpec;
  scene.setTier(initialStep.tier, initialStep.dpr);
  scene.setDetailTier(detailTierForStep(initialStep));
  scene.setArterySprites(initialStep.arterySprites);
  scene.setDofMode(initialStep.dofMode);
  traffic.setQuality(trafficQualityForStep(initialStep));

  const poseScratch = createCameraPoseScratch();
  const hullCorners: number[] = new Array<number>(24).fill(0);
  let renderState: SkyriverRenderState | null = null;
  let lastPresentedPose: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly speed: number } | null = null;
  let lastNavigationState: SkyriverHudNavigationState | undefined;
  let lastFramingWitness: SkyriverFramingWitness | null = null;
  let frames = 0;
  let maxTickJump = 0;
  let lastTick = -1;
  let firstFrameMs: number | null = null;
  let suspended = false;
  let userPaused = false;
  let steppingOneTick = false;
  const MAX_TICK_HISTORY = 1800;
  const tickHistory: SkyriverRenderState[] = [];
  let replayCursor: number | null = null;
  let replayOverrideState: SkyriverRenderState | null = null;

  function buildNavigationState(x: number, y: number, z: number, yawTurns: number): SkyriverHudNavigationState {
    const districtModel = scene.city.districtModel();
    const spatialDistrict = skyriverSpatialDistrictAt(districtModel, x, z);
    const stratum = skyriverAltitudeStratumAt(y);
    const headingDeg = wrapDegrees360(yawTurns * 360);

    let nearestPadDistSq = Infinity;
    let nearestPad: SkyriverLandingPad | null = null;
    for (let i = 0; i < landingPads.length; i += 1) {
      if (visitedPads[i]) continue;
      const pad = landingPads[i]!;
      const dx = pad.x - x;
      const dy = pad.roofY - y;
      const dz = pad.z - z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < nearestPadDistSq) {
        nearestPadDistSq = dSq;
        nearestPad = pad;
      }
    }

    let nearestGateDistSq = Infinity;
    let nearestGate: SkyriverSkyGate | null = null;
    for (let i = 0; i < skyGates.length; i += 1) {
      if (clearedGates[i]) continue;
      const gate = skyGates[i]!;
      const dx = gate.x - x;
      const dy = gate.y - y;
      const dz = gate.z - z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < nearestGateDistSq) {
        nearestGateDistSq = dSq;
        nearestGate = gate;
      }
    }

    const nearestPadBearingDeg = nearestPad !== null
      ? wrapDegrees360((Math.atan2(nearestPad.x - x, nearestPad.z - z) * 180) / Math.PI)
      : null;
    const nearestPadDistanceM = nearestPad !== null ? Math.sqrt(nearestPadDistSq) : null;
    const nearestGateBearingDeg = nearestGate !== null
      ? wrapDegrees360((Math.atan2(nearestGate.x - x, nearestGate.z - z) * 180) / Math.PI)
      : null;
    const nearestGateDistanceM = nearestGate !== null ? Math.sqrt(nearestGateDistSq) : null;

    return {
      headingDeg,
      altitudeM: y,
      stratumName: stratum.label,
      districtName: spatialDistrict.label,
      padsVisited: visitedPadCount,
      padsTotal: landingPads.length,
      gatesCleared: clearedGateCount,
      gatesTotal: skyGates.length,
      nearestPadBearingDeg,
      nearestPadDistanceM,
      nearestGateBearingDeg,
      nearestGateDistanceM,
    };
  }

  function evaluateSandboxDiscoveries(x: number, y: number, z: number, speedMps: number): void {
    for (let i = 0; i < landingPads.length; i += 1) {
      if (visitedPads[i]) continue;
      const pad = landingPads[i]!;
      const dx = x - pad.x;
      const dz = z - pad.z;
      if (
        Math.hypot(dx, dz) <= pad.radiusM * 1.25 &&
        y >= pad.roofY - 4 &&
        y <= pad.roofY + 34 &&
        speedMps <= 36
      ) {
        visitedPads[i] = true;
        visitedPadCount += 1;
        scene.sandboxCity.setPadVisited(i, true);
        audio.playPadTouchdown();
        hud.showCallout(`PAD LANDED \u00b7 ${pad.districtLabel} (${visitedPadCount}/${landingPads.length})`, 'pad');
      }
    }

    for (let i = 0; i < skyGates.length; i += 1) {
      if (clearedGates[i]) continue;
      const gate = skyGates[i]!;
      const dx = x - gate.x;
      const dy = y - gate.y;
      const dz = z - gate.z;
      const sinH = Math.sin(gate.headingRad);
      const cosH = Math.cos(gate.headingRad);
      const axial = Math.abs(dx * sinH + dz * cosH);
      const radial = Math.hypot(dx * cosH - dz * sinH, dy);
      if (axial <= 26 && radial <= gate.triggerRadiusM * 1.15) {
        clearedGates[i] = true;
        clearedGateCount += 1;
        scene.sandboxCity.setGateCleared(i, true);
        audio.playGateClear();
        hud.showCallout(`SKY-GATE CLEARED \u00b7 ${gate.stratumLabel} (${clearedGateCount}/${skyGates.length})`, 'gate');
      }
    }
  }

  function recordTickHistory(state: SkyriverRenderState): void {
    if (
      state.previous.tick < state.current.tick &&
      (tickHistory.length === 0 || tickHistory[tickHistory.length - 1]!.current.tick < state.previous.tick)
    ) {
      tickHistory.push({
        tick: state.previous.tick,
        alpha: 0,
        previous: state.previous,
        current: state.previous,
        flight: state.previous.flight,
        evasion: state.previous.evasion,
        camera: state.previous.camera,
        localSlot: state.localSlot,
        status: state.status,
      });
    }
    const discreteCurrent: SkyriverRenderState = {
      tick: state.current.tick,
      alpha: 0,
      previous: state.previous,
      current: state.current,
      flight: state.current.flight,
      evasion: state.current.evasion,
      camera: state.current.camera,
      localSlot: state.localSlot,
      status: state.status,
    };
    if (tickHistory.length > 0 && tickHistory[tickHistory.length - 1]!.current.tick === state.current.tick) {
      tickHistory[tickHistory.length - 1] = discreteCurrent;
    } else if (tickHistory.length === 0 || tickHistory[tickHistory.length - 1]!.current.tick < state.current.tick) {
      tickHistory.push(discreteCurrent);
      while (tickHistory.length > MAX_TICK_HISTORY) tickHistory.shift();
    }
  }

  let running = false;
  let rafHandle: number | null = null;
  let lastFrameMs: number | null = null;
  let adapter: string | null = null;
  let eventCount = 0;

  const bufferSize = new THREE.Vector2();
  const cssSize = new THREE.Vector2();
  const onFrame = (frame: SkyriverFrame): void => {
    const timingEnabled = timeline.isEnabled();
    const trafficStart = timingEnabled ? performance.now() : 0;
    scene.renderer.getDrawingBufferSize(bufferSize);
    scene.renderer.getSize(cssSize);
    const inverseFocalLength = 2 / Number(frame.camera.projectionMatrix.elements[5]);
    traffic.setPixelAngle(
      inverseFocalLength / Math.max(1, bufferSize.y),
      inverseFocalLength / Math.max(1, cssSize.y),
    );
    frame.camera.updateMatrixWorld(true);
    traffic.setCameraFrame(frame.camera.matrixWorldInverse.elements, frame.camera.near, frame.camera.projectionMatrix.elements);
    traffic.update({ tick: frame.tick, alpha: frame.alpha }, frame.camera.position);
    syncShuttleTrafficLamps?.(trafficLamps);
    shieldPulse.update(frame.dt);
    if (timingEnabled) timeline.addPhaseCost('trafficListenerCostMs', performance.now() - trafficStart);
  };
  scene.addFrameListener(onFrame);

  const unsubscribeEvents = session.runner.subscribeEvents((record) => {
    eventCount += 1;
    const event = record.payload as SkyriverHudEvent;
    syncPresentationTimeline();
    if (event.kind === 'shield') {
      const fallback = session.runner.getRenderState()?.current.flight ?? { x: 0, y: 1007, z: 209 };
      triggerBuildingSurfacePulse(lastPresentedPose ?? fallback);
      audio.playShieldContact(1);
    }
    if (event.kind === 'mode') {
      const edge = session.runner.getRenderState();
      if (
        record.frame !== edge.current.tick || event.tick !== record.frame ||
        edge.current.tick - edge.previous.tick !== 1 ||
        edge.previous.flight.mode === edge.current.flight.mode
      ) {
        fail('SKYRIVER_MODE_EVENT_PROJECTION_MISMATCH');
      }
      presenter.observeModeEdge(edge, presentationEpoch);
      clearControls();
    }
    hud.showEvent(event);
  });

  /* ---- input ---------------------------------------------------------------------------------- */

  const heldKeys = new Set<string>();
  const neutralAim = { yaw: 0, pitch: 0 };
  let keyboardDemand = controlDemand(
    controlsPreset,
    heldKeys,
    neutralAim,
    controlsPreset === 'controller' ? DEFAULT_KEY_BINDINGS : bindingSets[controlsPreset],
  );
  let controllerReader: Awaited<ReturnType<typeof prepareControllerReader>> = null;
  let controller = resolveControllerInput([]);
  let controllerIdentity: string | null = null;
  let controllerDown = controller.down;
  let controllerArmed = true;
  let inputFocused = true;
  let disposed = false;
  let lookYaw = 0;
  let lookPitch = 0;
  let lookTime: number | null = null;
  void prepareControllerReader().then(reader => { if (!disposed) controllerReader = reader; });

  function selectControls(preset: ControlPreset): void {
    clearControls();
    controlsPreset = preset;
    hud.setControlPreset(preset);
    renderBindings();
  }

  function pollController(): void {
    controller = readController(controllerReader);
    const changed = controller.identity !== controllerIdentity;
    if (changed) {
      if (controlsPreset === 'controller') clearControls();
      controllerDown = new Set();
      controllerIdentity = controller.identity;
      if (controller.identity !== null && !controlsPinned) selectControls('controller');
    }
    const neutral = controller.down.size === 0 && Object.values(controller.demand).every(value => value === 0 || value === false) && controller.look.yaw === 0 && controller.look.pitch === 0;
    if (neutral) controllerArmed = true;
    if (inputFocused && controller.identity !== null) {
      const edge = (name: Parameters<typeof controller.down.has>[0]): boolean => controller.down.has(name) && !controllerDown.has(name);
      if (edge('dpadLeft')) selectControls(nextControlPreset(controlsPreset, -1));
      else if (edge('dpadRight')) selectControls(nextControlPreset(controlsPreset));
      if (edge('dpadUp')) hud.setHelpVisible(true);
      if (edge('dpadDown')) hud.setHelpVisible(false);
      if (controlsPreset === 'controller' && controllerArmed) {
        if (edge('y')) { audio.unlock(); clearControls(); session.queueModeToggle(); }
        if (edge('x')) { lookYaw = 0; lookPitch = 0; lookTime = null; }
        if (!neutral && controllerArmed && !edge('dpadUp')) { audio.unlock(); hud.notifyControllerInput(); }
      }
    }
    controllerDown = controller.down;
    if (controlsPreset === 'controller') applyControlDemand();
  }

  function updateControllerLook(time: number): void {
    const delta = lookTime === null ? 0 : Math.max(0, Math.min(0.1, time - lookTime));
    lookTime = time;
    if (controlsPreset !== 'controller' || !controllerArmed || !inputFocused) return;
    lookYaw = Math.max(-0.25, Math.min(0.25, lookYaw + controller.look.yaw * delta * 0.2));
    lookPitch = Math.max(-0.05, Math.min(0.05, lookPitch + controller.look.pitch * delta * 0.08));
  }

  let pointerAim: SteerAim = { yaw: 0, pitch: 0 };
  let dragPointerId: number | null = null;
  let dragLastX = 0;
  let dragLastY = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let boostPointerId: number | null = null;
  let hudBoost = false;
  const aimMarker = doc.createElement('div');
  aimMarker.setAttribute('aria-hidden', 'true');
  aimMarker.style.cssText = 'display:none;position:absolute;width:18px;height:18px;border:1px solid #4fd2ff;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none';
  root.appendChild(aimMarker);
  const virtualStick = createVirtualStick();
  let stickReturning = false;
  let markerX = 0;
  let markerY = 0;
  let freeLookPointerId: number | null = null;
  let freeLook = { yaw: 0, pitch: 0 };
  let pendingBinding: FlightAction | null = null;
  const bindingToggle = doc.createElement('button');
  bindingToggle.className = 'skyriver-hud__preset skyriver-hud__bindings-toggle';
  bindingToggle.textContent = 'Rebind controls';
  bindingToggle.setAttribute('aria-expanded', 'false');
  const bindingPanel = doc.createElement('div');
  bindingPanel.className = 'skyriver-hud__bindings';
  bindingPanel.hidden = true;
  bindingPanel.style.cssText = 'pointer-events:auto;max-height:55vh;overflow:auto;background:#06101c;padding:12px;border:1px solid #4fd2ff;border-radius:8px;max-width:min(350px,90vw);text-transform:none';
  const bindingStatus = doc.createElement('p');
  bindingStatus.setAttribute('role', 'status');
  const bindingRows = doc.createElement('div');
  const bindingReset = doc.createElement('button');
  bindingReset.className = 'skyriver-hud__preset skyriver-hud__bindings-reset';
  bindingReset.textContent = 'Reset bindings';
  bindingPanel.append(bindingStatus, bindingRows, bindingReset);
  hud.element.querySelector('.skyriver-hud__readout')!.append(bindingToggle, bindingPanel);

  function renderBindings(): void {
    pendingBinding = null;
    bindingStatus.textContent = `${controlsPreset === 'mouse' ? 'Mouse' : controlsPreset === 'touch' ? 'Touch' : 'Keyboard'} flight. Select an action. Bindings last until reload.`;
    bindingRows.replaceChildren();
    bindingToggle.hidden = controlsPreset === 'controller';
    if (controlsPreset === 'controller') { bindingPanel.hidden = true; return; }
    for (const action of FLIGHT_ACTIONS) {
      const button = doc.createElement('button');
      button.className = 'skyriver-hud__preset';
      button.dataset.action = action;
      button.style.cssText = 'display:block;width:100%;margin-bottom:4px;text-align:left';
      button.textContent = `${ACTION_LABELS[action]}: ${bindingSets[controlsPreset][action].join(' / ') || 'none'}`;
      button.onclick = () => {
        clearControls();
        pendingBinding = action;
        bindingStatus.textContent = `Press a key for ${ACTION_LABELS[action].toLowerCase()}. Escape cancels.`;
      };
      bindingRows.append(button);
    }
  }
  bindingToggle.onclick = () => {
    clearControls();
    bindingPanel.hidden = !bindingPanel.hidden;
    bindingToggle.setAttribute('aria-expanded', String(!bindingPanel.hidden));
    renderBindings();
  };
  bindingReset.onclick = () => {
    if (controlsPreset === 'controller') return;
    clearControls();
    bindingSets[controlsPreset] = controlsPreset === 'legacy' ? LEGACY_KEY_BINDINGS : DEFAULT_KEY_BINDINGS;
    renderBindings();
  };
  renderBindings();

  function applyControlDemand(): void {
    if (controlsPreset === 'controller' && inputFocused && controllerArmed) {
      const demand = controller.demand;
      session.setSteerAxes(demand.yaw, demand.pitch);
      session.setThrottle(demand.throttle);
      session.setTranslationAxes(demand.strafe, demand.lift);
      session.setBrake(demand.brake);
      session.setBoost(!demand.brake && demand.boost);
      return;
    }
    const bindings = controlsPreset === 'controller' ? DEFAULT_KEY_BINDINGS : bindingSets[controlsPreset];
    keyboardDemand = controlDemand(controlsPreset, heldKeys, neutralAim, bindings);
    if (controlsPreset !== 'controller' && (controlsPreset === 'touch' || touchController.ownsInput)) {
      applyTouchDemand();
      return;
    }
    const demand = controlDemand(controlsPreset, heldKeys, pointerAim, bindings);
    session.setSteerAxes(demand.yaw, demand.pitch);
    session.setThrottle(demand.throttle);
    session.setTranslationAxes(demand.strafe, demand.lift);
    session.setBrake(demand.brake);
    session.setBoost(!demand.brake && (demand.boost || hudBoost || boostPointerId !== null));
  }

  function applyTouchDemand(): void {
    const touch = touchController.state;
    session.setSteerAxes(touch.yaw || keyboardDemand.yaw, touch.pitch || keyboardDemand.pitch);
    session.setThrottle(keyboardDemand.throttle);
    session.setTranslationAxes(keyboardDemand.strafe, keyboardDemand.lift);
    session.setBrake(keyboardDemand.brake);
    session.setBoost(!keyboardDemand.brake && (touch.boost || keyboardDemand.boost || hudBoost));
  }

  function onKeyDown(event: KeyboardEvent): void {
    audio.unlock();
    if (pendingBinding !== null && controlsPreset !== 'controller') {
      event.preventDefault();
      if (event.code === 'Escape') { renderBindings(); return; }
      if (!isFlightBindingCode(event.code)) {
        bindingStatus.textContent = 'Use a letter, digit, arrow, Space, Shift, Ctrl, or Alt. M and F3 stay fixed.';
        return;
      }
      const next = { ...bindingSets[controlsPreset] };
      for (const action of FLIGHT_ACTIONS) next[action] = next[action].filter(code => code !== event.code);
      next[pendingBinding] = [event.code];
      bindingSets[controlsPreset] = next;
      renderBindings();
      canvas.focus({ preventScroll: true });
      return;
    }
    if (event.metaKey) return;
    if (event.code === 'KeyM') {
      if (!event.repeat) { clearControls(); session.queueModeToggle(); }
      event.preventDefault();
      return;
    }
    if (event.code === 'KeyN') {
      if (!event.repeat) {
        const muted = audio.toggleMuted();
        hud.setAudioMuted(muted);
      }
      event.preventDefault();
      return;
    }
    if (event.code === 'F3' || event.code === 'Backquote') {
      if (!event.repeat) hud.toggleDebug();
      event.preventDefault();
      return;
    }
    if (event.code === 'KeyP') {
      if (!event.repeat) toggleUserPause();
      event.preventDefault();
      return;
    }
    if (event.code === 'Comma') {
      stepOneTick(-1);
      event.preventDefault();
      return;
    }
    if (event.code === 'Period') {
      stepOneTick(1);
      event.preventDefault();
      return;
    }
    if (event.code === 'Space' && event.target instanceof HTMLElement && event.target.closest('button')) return;
    const bindings = controlsPreset === 'controller' ? null : bindingSets[controlsPreset];
    if (bindings && FLIGHT_ACTIONS.some(action => bindings[action].includes(event.code))) {
      heldKeys.add(event.code);
      applyControlDemand();
      event.preventDefault();
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    if (heldKeys.delete(event.code)) { applyControlDemand(); event.preventDefault(); }
  }

  function onBlur(): void {
    inputFocused = false;
    clearControls();
  }

  function onFocus(): void { inputFocused = true; }

  function clearControls(): void {
    controllerArmed = false;
    lookYaw = 0;
    lookPitch = 0;
    lookTime = null;
    heldKeys.clear();
    const bindings = controlsPreset === 'controller' ? DEFAULT_KEY_BINDINGS : bindingSets[controlsPreset];
    keyboardDemand = controlDemand(controlsPreset, heldKeys, neutralAim, bindings);
    virtualStick.reset();
    touchController.reset();
    stickReturning = false;
    pointerAim = { yaw: 0, pitch: 0 };
    dragPointerId = null;
    boostPointerId = null;
    freeLookPointerId = null;
    freeLook = { yaw: 0, pitch: 0 };
    hudBoost = false;
    aimMarker.style.display = 'none';
    mousePresentation.reset();
    chasePosition.reset();
    session.resetInput();
  }

  function updateStick(event: PointerEvent): void {
    const rect = canvas.getBoundingClientRect();
    virtualStick.setDeflection(event.clientX - dragStartX, event.clientY - dragStartY, rect.width, rect.height);
    pointerAim = virtualStick.step(0);
    markerX = Math.max(-160, Math.min(160, event.clientX - dragStartX));
    markerY = Math.max(-160, Math.min(160, event.clientY - dragStartY));
    aimMarker.style.left = `${dragStartX - rect.left + markerX}px`;
    aimMarker.style.top = `${dragStartY - rect.top + markerY}px`;
    aimMarker.style.display = 'block';
    applyControlDemand();
  }

  function onPointerDown(event: PointerEvent): void {
    audio.unlock();
    if (event.pointerType === 'touch' || controlsPreset === 'touch') return;
    if (touchController.ownsInput) {
      touchController.reset();
      freeLook.yaw = 0;
      freeLook.pitch = 0;
      pointerAim = neutralAim;
      applyControlDemand();
    }
    canvas.focus({ preventScroll: true });
    if (controlsPreset === 'controller') return;
    const freeFlight = renderState?.flight.mode === 1;
    if (freeFlight && event.pointerType === 'mouse' && event.button === 1) {
      if (freeLookPointerId !== null) return;
      freeLookPointerId = event.pointerId;
      dragLastX = event.clientX; dragLastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const y = event.clientY - rect.top;
    if ((event.pointerType !== 'mouse' || controlsPreset === 'legacy') && y >= rect.height * BOOST_ZONE_FRACTION && boostPointerId === null) {
      boostPointerId = event.pointerId;
      applyControlDemand(); canvas.setPointerCapture(event.pointerId); event.preventDefault(); return;
    }
    if (dragPointerId !== null || freeLookPointerId !== null) return;
    dragPointerId = event.pointerId;
    dragStartX = dragLastX = event.clientX;
    dragStartY = dragLastY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    if (freeFlight) { virtualStick.reset(); stickReturning = false; updateStick(event); }
    event.preventDefault();
  }

  function onPointerMove(event: PointerEvent): void {
    if (event.pointerType === 'touch' || controlsPreset === 'touch' || controlsPreset === 'controller') return;
    if (event.pointerId === freeLookPointerId) {
      freeLook.yaw = Math.max(-0.35, Math.min(0.35, freeLook.yaw - (event.clientX - dragLastX) * 0.0005));
      freeLook.pitch = Math.max(-0.16, Math.min(0.16, freeLook.pitch + (event.clientY - dragLastY) * 0.00035));
    } else if (event.pointerId === dragPointerId) {
      if (renderState?.flight.mode === 1) updateStick(event);
      else {
        const delta = pointerOrbitDelta(event.clientX - dragLastX, event.clientY - dragLastY);
        session.queueOrbitDelta(delta.x, delta.y);
      }
    } else return;
    dragLastX = event.clientX; dragLastY = event.clientY;
    event.preventDefault();
  }

  function onPointerUp(event: PointerEvent): void {
    if (event.pointerType === 'touch' || controlsPreset === 'touch' || controlsPreset === 'controller') return;
    if (event.pointerId === freeLookPointerId) {
      freeLookPointerId = null; freeLook = { yaw: 0, pitch: 0 };
    }
    if (event.pointerId === boostPointerId) { boostPointerId = null; applyControlDemand(); }
    if (event.pointerId !== dragPointerId) return;
    dragPointerId = null;
    virtualStick.release();
    stickReturning = true;
  }

  function onPointerLeave(): void {
    if (controlsPreset === 'touch' || controlsPreset === 'controller') return;
    if (dragPointerId === null && !stickReturning) aimMarker.style.display = 'none';
  }

  function onPointerCancel(event: PointerEvent): void {
    if (event.pointerType === 'touch' || controlsPreset === 'touch' || controlsPreset === 'controller') return;
    if (event.pointerId === dragPointerId || event.pointerId === freeLookPointerId || event.pointerId === boostPointerId) clearControls();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('lostpointercapture', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  doc.defaultView?.addEventListener('keydown', onKeyDown);
  doc.defaultView?.addEventListener('keyup', onKeyUp);
  doc.defaultView?.addEventListener('blur', onBlur);
  doc.defaultView?.addEventListener('focus', onFocus);

  /* ---- resize --------------------------------------------------------------------------------- */

  function resize(): void {
    const width = root.clientWidth || doc.defaultView?.innerWidth || 1;
    const height = root.clientHeight || doc.defaultView?.innerHeight || 1;
    scene.resize(width, height);
  }

  const view = doc.defaultView;
  view?.addEventListener('resize', resize);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize());
  observer?.observe(root);
  resize();

  /* ---- webview lifecycle ---------------------------------------------------------------------- */

  function suspend(): void {
    if (suspended) return;
    suspended = true;
    clearControls();
    session.pause();
    audio.update({ speedMps: 0, boostVisual: 0, altitudeM: 0, paused: true, passBy: null });
    if (rafHandle !== null && view !== null) {
      view.cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
  }

  function resume(): void {
    if (!suspended) return;
    suspended = false;
    if (userPaused) return;
    session.resume();
    lastFrameMs = null;
    lastRafNowMs = null;
    scene.resetFrameClock();
    tiers.reset();
    if (running) schedule();
  }

  function syncHudPauseReadout(): void {
    if (renderState === null || lastPresentedPose === null) return;
    hud.update({
      mode: renderState.flight.mode,
      speed: lastPresentedPose.speed,
      boosting: renderState.flight.boostT > 0,
      boostT: renderState.flight.boostT,
      boostCapacity: BOOST_CAPACITY_SECONDS,
      boostFuel: skyriverBoostFuelRemaining(renderState.flight.boostT),
      boostMultiplier: skyriverBoostMultiplier(renderState.flight.boostT),
      paused: suspended || userPaused,
      tick: renderState.current.tick,
      alpha: renderState.alpha,
      frame: frames,
      cameraPose: {
        x: poseScratch.position.x,
        y: poseScratch.position.y,
        z: poseScratch.position.z,
        targetX: poseScratch.target.x,
        targetY: poseScratch.target.y,
        targetZ: poseScratch.target.z,
        fov: scene.camera.fov,
      },
      craftPose: { x: lastPresentedPose.x, y: lastPresentedPose.y, z: lastPresentedPose.z, yawTurns: lastPresentedPose.yaw },
      navigation: lastNavigationState,
    });
  }

  function toggleUserPause(): boolean {
    userPaused = !userPaused;
    if (userPaused) {
      clearControls();
      session.pause();
      audio.update({ speedMps: 0, boostVisual: 0, altitudeM: 0, paused: true, passBy: null });
      if (rafHandle !== null && view !== null) {
        view.cancelAnimationFrame(rafHandle);
        rafHandle = null;
      }
      syncHudPauseReadout();
    } else if (!suspended) {
      replayCursor = null;
      replayOverrideState = null;
      session.resume();
      lastFrameMs = null;
      lastRafNowMs = null;
      scene.resetFrameClock();
      tiers.reset();
      if (running) schedule();
    }
    return userPaused;
  }

  function stepOneTick(count = 1): void {
    if (!running || suspended) return;
    const requested = Math.trunc(count);
    if (requested === 0) return;
    userPaused = true;
    clearControls();
    if (rafHandle !== null && view !== null) {
      view.cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
    const now = typeof performance === 'undefined' ? Date.now() : performance.now();
    if (requested < 0) {
      if (tickHistory.length === 0) return;
      const startIndex = replayCursor === null ? tickHistory.length - 1 : replayCursor;
      replayCursor = Math.max(0, startIndex + requested);
      replayOverrideState = tickHistory[replayCursor] ?? null;
      steppingOneTick = true;
      try {
        lastFrameMs = now - SKYRIVER_TICK_MS;
        frame(now);
      } finally {
        steppingOneTick = false;
        replayOverrideState = null;
        session.pause();
      }
      return;
    }
    let liveSteps = requested;
    if (replayCursor !== null) {
      const remainingHistory = tickHistory.length - 1 - replayCursor;
      if (liveSteps <= remainingHistory) {
        replayCursor += liveSteps;
        const target = tickHistory[replayCursor] ?? null;
        if (replayCursor >= tickHistory.length - 1) replayCursor = null;
        replayOverrideState = target;
        steppingOneTick = true;
        try {
          lastFrameMs = now - SKYRIVER_TICK_MS;
          frame(now);
        } finally {
          steppingOneTick = false;
          replayOverrideState = null;
          session.pause();
        }
        return;
      }
      liveSteps -= remainingHistory;
      replayCursor = null;
    }
    session.resume();
    steppingOneTick = true;
    try {
      for (let i = 0; i < liveSteps - 1; i += 1) {
        session.update(SKYRIVER_TICK_MS);
        const intermediate = session.runner.getRenderState();
        if (intermediate !== null) recordTickHistory(intermediate);
      }
      lastFrameMs = now - SKYRIVER_TICK_MS;
      frame(now);
    } finally {
      steppingOneTick = false;
      session.pause();
    }
  }

  function onVisibilityChange(): void {
    if (doc.visibilityState === 'hidden') suspend();
    else resume();
  }

  doc.addEventListener('visibilitychange', onVisibilityChange);

  const wakePoseScratch: { -readonly [K in keyof ShuttleWakePose]-?: ShuttleWakePose[K] } = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    evasionRoll: 0,
    drawPitchShare: 0.45,
    boostVisual: 0,
    wakeTrackV: 0,
    wakeTrackWeight: 1,
    mode: 0,
    canyonV: 0,
  };

  /* ---- frame loop ----------------------------------------------------------------------------- */

  function frame(nowMs: number): void {
    rafHandle = null;
    if (!running || suspended || (userPaused && !steppingOneTick)) return;

    const timingEnabled = timeline.isEnabled();
    const frameCpuStart = timingEnabled ? performance.now() : 0;
    const rafInterval = timingEnabled ? (lastRafNowMs !== null ? Math.max(0, nowMs - lastRafNowMs) : 0) : 0;
    if (timingEnabled) {
      lastRafNowMs = nowMs;
      timeline.begin(nowMs);
      timeline.setRafInterval(rafInterval);
    }

    try {
      const rawDeltaMs = steppingOneTick ? SKYRIVER_TICK_MS
        : lastFrameMs === null ? SKYRIVER_MAX_DELTA_MS / 2 : nowMs - lastFrameMs;
      lastFrameMs = nowMs;
      const deltaMs = rawDeltaMs < 0 ? 0 : Math.min(rawDeltaMs, SKYRIVER_MAX_DELTA_MS);

      const deltaSec = deltaMs / 1000;
      pollController();
      touchController.update(deltaSec, renderState?.flight.mode ?? (startMode === 'freefly' ? 1 : 0));
      if (controlsPreset !== 'controller' && (controlsPreset === 'touch' || touchController.ownsInput)) {
        applyTouchDemand();
      } else if (stickReturning) {
        pointerAim = virtualStick.step(deltaSec);
        const markerDecay = Math.exp(-deltaMs / 160);
        markerX *= markerDecay; markerY *= markerDecay;
        const rect = canvas.getBoundingClientRect();
        aimMarker.style.left = `${dragStartX - rect.left + markerX}px`;
        aimMarker.style.top = `${dragStartY - rect.top + markerY}px`;
        applyControlDemand();
        if (pointerAim.yaw === 0 && pointerAim.pitch === 0) {
          stickReturning = false;
          aimMarker.style.display = 'none';
        }
      }
      const sessionStart = timingEnabled ? performance.now() : 0;
      if (replayOverrideState === null) {
        session.update(deltaMs);
      }
      if (timingEnabled) {
        timeline.addPhaseCost('sessionUpdateCostMs', Math.max(0, performance.now() - sessionStart));
      }

      let hudCostAcc = 0;

      if (session.runner.ready) {
        syncPresentationTimeline();
        const rawState = replayOverrideState ?? session.runner.getRenderState();
        if (replayOverrideState === null && rawState !== null) {
          recordTickHistory(rawState);
        }
        const state = steppingOneTick && rawState !== null
          ? { ...rawState, alpha: 0, flight: rawState.current.flight, camera: rawState.current.camera, evasion: rawState.current.evasion }
          : (
          replayOverrideState === null &&
          !steppingOneTick &&
          frames > 0 &&
          rawState !== null &&
          rawState.alpha === 0 &&
          rawState.current.tick - rawState.previous.tick === 1 &&
          !rawState.current.contactSnap
        )
          ? { ...rawState, flight: rawState.previous.flight, camera: rawState.previous.camera, evasion: rawState.previous.evasion }
          : rawState;
        renderState = state;

        if (state !== null) {
          if (lastTick >= 0) {
            const jump = state.current.tick - lastTick;
            if (jump < 0 || jump > 2) { mousePresentation.reset(); chasePosition.reset(); }
            if (jump > maxTickJump) maxTickJump = jump;
          }
          lastTick = state.current.tick;

          const isTouchLook = controlsPreset !== 'controller' && (controlsPreset === 'touch' || touchController.ownsInput);
          if (isTouchLook) {
            freeLook.yaw = touchController.state.lookYaw;
            freeLook.pitch = touchController.state.lookPitch;
          }
          const basePresented = presenter.present(state, presentationEpoch);
          const presented = mousePresentation.update(basePresented, deltaMs / 1000, freeLook);
          lastPresentedPose = presented;
          scene.atmosphere.setBoost(presented.boostVisual);

          if (nearMissWake > 0) {
            nearMissWake *= Math.exp(-deltaSec * 8);
            if (nearMissWake < 0.005) nearMissWake = 0;
          }
          const drawPitchShare = skyriverShuttleDrawPitchShare(presented.cameraFreeFlightWeight);
          const drawnRoll = presented.roll + (presented.mode === 1 ? nearMissSign * nearMissWake * 0.012 : 0);

          shuttle.setPose(
            presented.x,
            presented.y,
            presented.z,
            presented.yaw,
            presented.pitch * drawPitchShare,
            drawnRoll,
          );

          const cameraStart = timingEnabled ? performance.now() : 0;
          const acceptedTrafficTime = replayOverrideState === null && !steppingOneTick &&
            state.current.tick - state.previous.tick === 1 && !state.current.contactSnap
            ? (state.current.tick - 1 + state.alpha) / 30 : state.current.tick / 30;
          const time = (state.current.tick + state.alpha) / 30;
          updateControllerLook(time);
          if (presented.mode === 1) {
            cameraScratch.orbitYaw = presented.cameraOrbitYaw + (controlsPreset === 'controller' ? lookYaw : 0);
            cameraScratch.orbitPitch = presented.cameraOrbitPitch + (controlsPreset === 'controller' ? lookPitch : 0);
          } else {
            const addYaw = controlsPreset === 'controller' ? lookYaw : touchController.state.lookYaw;
            const addPitch = controlsPreset === 'controller' ? lookPitch : touchController.state.lookPitch;
            cameraScratch.orbitYaw = state.camera.orbitYaw + addYaw;
            cameraScratch.orbitPitch = state.camera.orbitPitch + addPitch;
          }
          writeCameraPose(poseScratch, presented, cameraScratch, {
            boost: presented.boostVisual,
            time,
          }, cameraAuthority, shuttle.hullReachM);
          if (presented.mode === 1) {
            chasePosition.apply(poseScratch, presented, deltaMs / 1000, cameraSolids);
            poseScratch.fov = (poseScratch.fov ?? 62) + (presented.cameraFov ?? 0) + nearMissWake * 1.5;
          } else chasePosition.reset();
          if (presented.revealWeight > 0.001) {
            const k = 0.28 * presented.revealWeight;
            const ax = poseScratch.target.x - poseScratch.position.x;
            const az = poseScratch.target.z - poseScratch.position.z;
            const aimLen = Math.hypot(ax, az) || 1;
            let tx = presented.revealX - poseScratch.position.x;
            let tz = presented.revealZ - poseScratch.position.z;
            const tl = Math.hypot(tx, tz) || 1;
            tx = (tx / tl) * aimLen;
            tz = (tz / tl) * aimLen;
            poseScratch.target.x = poseScratch.position.x + ax + (tx - ax) * k;
            poseScratch.target.z = poseScratch.position.z + az + (tz - az) * k;
            poseScratch.target.y += aimLen * 0.11 * presented.revealWeight;
          }
          shuttle.writeHullCorners(hullCorners);
          lastFramingWitness = fitCameraFraming(poseScratch, hullCorners, scene.camera.aspect);
          applyCameraPose(scene.camera, poseScratch);
          scene.setDofFocus(
            Math.hypot(
              presented.x - poseScratch.position.x,
              presented.y - poseScratch.position.y,
              presented.z - poseScratch.position.z,
            ),
            presented.boostVisual,
            presented.x,
            presented.y,
            presented.z,
          );
          if (timingEnabled) timeline.addPhaseCost('cameraCostMs', performance.now() - cameraStart);

          thrustControl.yaw = thrustControl.pitch = 0;
          let playerAccelerationVisual=0,playerBrakeVisual=0;
          if (rawState !== null) {
            const dt = (rawState.current.tick - rawState.previous.tick) / TRAFFIC_TICK_RATE_HZ;
            if (dt > 0 && !rawState.current.contactSnap) {
              let yawDelta = rawState.current.flight.yaw - rawState.previous.flight.yaw;
              yawDelta -= Math.round(yawDelta);
              const yawRate=yawDelta*Math.PI*2/dt;
              const pitchRate=(rawState.current.flight.pitch-rawState.previous.flight.pitch)*Math.PI*2/dt;
              let previousYawRate=yawRate,previousPitchRate=pitchRate;
              for(let index=tickHistory.length-1;index>=0;index-=1){
                const prior=tickHistory[index]!;
                if(prior.current.tick>rawState.previous.tick)continue;
                if(prior.current.tick!==rawState.previous.tick||prior.current.contactSnap)break;
                const priorDt=(prior.current.tick-prior.previous.tick)/TRAFFIC_TICK_RATE_HZ;
                if(priorDt>0){
                  const a=prior.previous.flight,b=rawState.previous.flight,c=rawState.current.flight;
                  const previousYaw=b.yaw-a.yaw;
                  previousYawRate=(previousYaw-Math.round(previousYaw))*Math.PI*2/priorDt;
                  previousPitchRate=(b.pitch-a.pitch)*Math.PI*2/priorDt;
                  const currentSpeed=acceptedFlightDistance(b,c)/dt;
                  const previousSpeed=acceptedFlightDistance(a,b)/priorDt;
                  const acceleration=(currentSpeed-previousSpeed)/dt;
                  playerAccelerationVisual=Math.max(0,Math.min(1,(acceleration-1.5)/8));
                  playerBrakeVisual=Math.max(0,Math.min(1,(-acceleration-1.5)/8));
                }
                break;
              }
              const controlAlpha=replayOverrideState!==null||steppingOneTick ? 1 : Math.max(0,Math.min(1,state.alpha));
              writeThrustControl(previousYawRate+(yawRate-previousYawRate)*controlAlpha,
                previousPitchRate+(pitchRate-previousPitchRate)*controlAlpha,thrustControl);
            }
          }
          wakePoseScratch.mode = presented.mode;
          wakePoseScratch.canyonV = presented.canyonV;
          wakePoseScratch.x = presented.x;
          wakePoseScratch.y = presented.y;
          wakePoseScratch.z = presented.z;
          wakePoseScratch.yaw = presented.yaw;
          wakePoseScratch.pitch = presented.pitch;
          wakePoseScratch.roll = drawnRoll;
          wakePoseScratch.evasionRoll = presented.evasionRoll;
          wakePoseScratch.drawPitchShare = drawPitchShare;
          wakePoseScratch.boostVisual = presented.boostVisual;
          wakePoseScratch.wakeTrackV = presented.wakeTrackV;
          wakePoseScratch.wakeTrackWeight = presented.wakeTrackWeight;
          sampleWorldWake(wakePoseScratch as ShuttleWakePose, time, wakeSamples,
            rawState?.current.contactSnap ? emptyWakeHistory : tickHistory,
            rawState?.current.tick ?? renderState.current.tick);

          const activeBoostMult = presented.mode !== 0 ? skyriverBoostMultiplier(presented.boostT) : 1;
          const effectiveSpeedMps = presented.speed * activeBoostMult;
          traffic.setAnchor(
            presented.x,
            presented.y,
            presented.z,
            presented.yaw,
            effectiveSpeedMps,
            presented.canyonV,
            presented.canyonX,
          );
          if (rawState !== null) {
            const tickSpan = rawState.current.tick - rawState.previous.tick;
            const velocityScale = tickSpan > 0 ? TRAFFIC_TICK_RATE_HZ / tickSpan : 0;
            const currentFlight = rawState.current.flight, previousFlight = rawState.previous.flight;
            trafficPlayerMotion.timeS = acceptedTrafficTime;
            trafficPlayerMotion.position.x = currentFlight.x;
            trafficPlayerMotion.position.y = currentFlight.y;
            trafficPlayerMotion.position.z = currentFlight.z;
            trafficPlayerMotion.velocity.x = (currentFlight.x - previousFlight.x) * velocityScale;
            trafficPlayerMotion.velocity.y = (currentFlight.y - previousFlight.y) * velocityScale;
            trafficPlayerMotion.velocity.z = (currentFlight.z - previousFlight.z) * velocityScale;
            traffic.setPlayerMotion(trafficPlayerMotion);
          }
          traffic.setEvasion(state.evasion, evasionForecast, acceptedTrafficTime);
          const assistAcceleration = Math.hypot(state.evasion.ax, state.evasion.ay, state.evasion.az);
          playerAccelerationVisual = Math.max(playerAccelerationVisual, Math.min(1, assistAcceleration / 30));
          const districtAllowed = scene.city.districtColourAllowed;
          shuttle.update({
            boostVisual: presented.boostVisual,
            time,
            districtAllowed,
            wake: wakeSamples,
            control: thrustControl,
            accelerationVisual: playerAccelerationVisual,
            brakeVisual: playerBrakeVisual,
            routeV: presented.canyonV,
            tier: scene.tier,
          });

          scene.setRoutePosition(presented.canyonV);
          scene.update(state.current.tick, state.current, state.alpha);

          // Evaluate rooftop landing pads, aerial sky-gates, and off-route vehicle pass-bys.
          evaluateSandboxDiscoveries(presented.x, presented.y, presented.z, effectiveSpeedMps);
          const passBy = traffic.nearestPassBy();
          if (
            presented.mode === 1 &&
            passBy !== null &&
            passBy.distanceM < 38 &&
            passBy.relativeSpeedMps > 55 &&
            (passBy.carId !== lastNearMissCarId || time - lastNearMissTimeSec > 2.2) &&
            time - lastNearMissTimeSec > 0.9
          ) {
            lastNearMissCarId = passBy.carId;
            lastNearMissTimeSec = time;
            nearMissWake = 1;
            nearMissSign = passBy.panRight >= 0 ? -1 : 1;
            audio.playNearMiss(passBy.panRight);
            hud.showCallout(`NEAR MISS \u00b7 ${Math.max(1, Math.round(passBy.distanceM))}M`, 'nearmiss');
          }
          audio.update({
            speedMps: effectiveSpeedMps,
            boostVisual: presented.boostVisual,
            altitudeM: presented.y,
            paused: suspended || userPaused,
            passBy,
          });

          if (firstFrameMs === null) {
            const anchor = options.bootAnchorMs ?? 0;
            const now = typeof performance === 'undefined' ? Date.now() : performance.now();
            firstFrameMs = Math.max(0, now - anchor);
            options.onFirstFrameSubmitted?.(firstFrameMs);
            if (adapter === null) {
              const diagnostics = scene.glDiagnostics();
              adapter = diagnostics.renderer;
              console.info(
                '[skyriver] gl adapter:', diagnostics.renderer ?? 'unavailable',
                '| vendor:', diagnostics.vendor ?? 'unavailable',
                '|', diagnostics.version ?? '',
                '| timer query:', diagnostics.timerQuery,
              );
            }
          }

          const hudStart1 = timingEnabled ? performance.now() : 0;
          lastNavigationState = buildNavigationState(presented.x, presented.y, presented.z, presented.yaw);
          hud.update({
            mode: state.flight.mode,
            speed: presented.speed,
            boosting: state.flight.boostT > 0,
            boostT: state.flight.boostT,
            boostCapacity: BOOST_CAPACITY_SECONDS,
            boostFuel: skyriverBoostFuelRemaining(state.flight.boostT),
            boostMultiplier: skyriverBoostMultiplier(state.flight.boostT),
            paused: suspended || userPaused,
            tick: state.current.tick,
            alpha: state.alpha,
            frame: frames + 1,
            cameraPose: {
              x: poseScratch.position.x,
              y: poseScratch.position.y,
              z: poseScratch.position.z,
              targetX: poseScratch.target.x,
              targetY: poseScratch.target.y,
              targetZ: poseScratch.target.z,
              fov: scene.camera.fov,
            },
            craftPose: { x: presented.x, y: presented.y, z: presented.z, yawTurns: presented.yaw },
            navigation: lastNavigationState,
          });
          if (timingEnabled) {
            hudCostAcc += Math.max(0, performance.now() - hudStart1);
          }
        }
      }

      frames += 1;

      const hudStart2 = timingEnabled ? performance.now() : 0;
      const frameCpuMs = Math.max(0, performance.now() - frameCpuStart);
      tiers.sample({ rawDeltaMs, cpuMs: frameCpuMs });

      hud.setFps(tiers.fps);

      if (hud.debugVisible) {
        const debug = scene.debug();
        const trafficStats = traffic.stats();
        hud.updateDebug({
          tier: tiers.tier,
          fps: tiers.fps,
          drawCalls: debug.calls,
          drawCallBudget: SKYRIVER_FRAME_DRAW_CALL_CEILING,
          cars: trafficStats.activeCars,
          tick: renderState?.current.tick ?? 0,
          alpha: renderState?.alpha ?? 0,
          adapter,
          rollbacks: session.runner.rollbackCount,
        });
      }

      if (timingEnabled) {
        hudCostAcc += Math.max(0, performance.now() - hudStart2);
        timeline.addPhaseCost('hudCostMs', hudCostAcc);

        if (cachedHullMeshes === null || cachedImpostorMesh === null) {
          cachedHullMeshes = [];
          for (let i = 0; i < traffic.objects.length; i += 1) {
            const obj = traffic.objects[i]!;
            if (obj.name.startsWith('skyriver.traffic.') && obj.name !== 'skyriver.traffic.streaks' && obj.name !== 'skyriver.traffic.impostors') {
              cachedHullMeshes.push(obj as THREE.InstancedMesh);
            } else if (obj.name === 'skyriver.traffic.impostors') {
              cachedImpostorMesh = obj as THREE.Mesh;
            }
          }
        }

        if (!firstFrameCapacitiesRecorded && cachedHullMeshes.length > 0 && cachedImpostorMesh !== null) {
          cachedHullCapacities = {};
          for (let i = 0; i < cachedHullMeshes.length; i += 1) {
            const mesh = cachedHullMeshes[i]!;
            const label = mesh.name.replace('skyriver.traffic.', '');
            cachedHullCapacities[label] = mesh.instanceMatrix.count;
          }
          const impostorGeom = cachedImpostorMesh.geometry as THREE.BufferGeometry;
          const impAttr = impostorGeom.getAttribute('aFromAlpha') ?? impostorGeom.getAttribute('aImp');
          cachedImpostorCapacity = impAttr ? impAttr.count : 0;
          firstFrameCapacitiesRecorded = true;
          const allocatedAt = performance.now();
          timeline.recordEvent('traffic:buffer-capacity', allocatedAt, allocatedAt, { hulls: cachedHullCapacities, impostors: cachedImpostorCapacity });
        }

        let activeHullRows = 0;
        let countsChanged = false;
        const currentLabelCounts: Record<string, number> = {};

        for (let i = 0; i < cachedHullMeshes.length; i += 1) {
          const mesh = cachedHullMeshes[i]!;
          const label = mesh.name.replace('skyriver.traffic.', '');
          const count = mesh.count;
          activeHullRows += count;
          currentLabelCounts[label] = count;
          if (prevLabelCounts[label] !== count) {
            countsChanged = true;
            prevLabelCounts[label] = count;
          }
        }

        const activeImpostorRows = cachedImpostorMesh
          ? ((cachedImpostorMesh.geometry as THREE.InstancedBufferGeometry).instanceCount ?? 0)
          : 0;

        const impostorMat = cachedImpostorMesh?.material as THREE.ShaderMaterial | undefined;
        const uFadeK = typeof impostorMat?.uniforms?.uFadeK?.value === 'number'
          ? impostorMat.uniforms.uFadeK.value
          : 1;

        const tick = renderState?.current.tick ?? 0;
        const mode = renderState?.flight.mode ?? 0;
        const boost = (renderState?.flight.boostT ?? 0) > 0 ? 1 : 0;
        const contactPulse = shieldPulse.active ? 1 : 0;

        const totalCpuMs = Math.max(0, performance.now() - frameCpuStart);

        timeline.finish({
          totalCpuMs,
          rafIntervalMs: rafInterval,
          tier: scene.tier,
          qualityStep: tiers.stepId,
          uFadeK,
          bloomStrength: scene.bloomStrength,
          activeHullRows,
          activeImpostorRows,
          countsChanged,
          labelCounts: countsChanged ? { ...currentLabelCounts } : null,
          tick,
          alpha: renderState?.alpha ?? 0,
          x: lastPresentedPose?.x ?? 0,
          y: lastPresentedPose?.y ?? 0,
          z: lastPresentedPose?.z ?? 0,
          mode,
          boost,
          contactPulse,
          hullCapacities: cachedHullCapacities,
          impostorCapacity: cachedImpostorCapacity,
        });
      }

      if (evasionScenario !== 'ambient' && (renderState?.current.tick ?? 0) >= 150 && !userPaused) toggleUserPause();
      schedule();
    } catch (error) {
      if (firstFrameMs === null) {
        options.onStartupError?.(error);
      }
      throw error;
    }
  }

  function schedule(): void {
    if (!running || suspended || userPaused || rafHandle !== null || view === null) return;
    rafHandle = view.requestAnimationFrame(frame);
  }

  return {
    scene,
    traffic,
    session,
    hud,
    audio,
    tiers,

    async start(): Promise<void> {
      try {
        resetPresentationTimeline();
        try {
          let warmupState = createInitialState(bootSimConfig);
          for (let tick = 1; tick <= 3; tick++) {
            warmupState = advanceState(warmupState, [SKYRIVER_NEUTRAL_INPUT], bootSimConfig);
          }
          prewarmTrafficNeighborhoodWorkspaces(bootSimConfig.trafficForecast.count, 2);
        } catch {
          // Warmup is non-fatal
        }
        await session.start();
        if (disposed) return;
        syncPresentationTimeline();

        const previousPulseVisibility = shieldPulse.mesh.visible;
        try {
          shieldPulse.mesh.visible = true;
          await scene.preparePrograms();
        } finally {
          shieldPulse.mesh.visible = previousPulseVisibility;
        }

        if (disposed) return;
        running = true;
        lastFrameMs = null;
        scene.resetFrameClock();
        schedule();
      } catch (error) {
        options.onStartupError?.(error);
        throw error;
      }
    },

    suspend,
    resume,
    togglePause: toggleUserPause,
    stepTick: stepOneTick,

    get suspended(): boolean {
      return suspended;
    },

    stats(): SkyriverAppStats {
      const debug = scene.debug();
      const trafficStats = traffic.stats();
      return {
        tick: renderState?.current.tick ?? -1,
        alpha: renderState?.alpha ?? 0,
        mode: renderState?.flight.mode ?? -1,
        speed: renderState?.flight.speed ?? 0,
        boosting: (renderState?.flight.boostT ?? 0) > 0,
        tier: tiers.tier,
        fps: tiers.fps,
        averageFrameMs: tiers.averageFrameMs,
        drawCalls: debug.calls,
        drawCallBudget: SKYRIVER_FRAME_DRAW_CALL_CEILING,
        cars: trafficStats.activeCars,
        thrusters: trafficStats.activeThrusters,
        frames,
        rollbacks: session.runner.rollbackCount,
        paused: suspended || userPaused,
        maxTickJump,
        firstFrameMs,
        adapter,
        frameBudgetMs: tiers.frameBudgetMs,
        estimatedVblankMs: tiers.estimatedVblankMs,
        districtDetail: debug.districtDetail,
        impostorRows: trafficStats.impostorRows,
        arteryStreams: debug.arteryStreams,
        streetGlow: debug.streetGlow,
      };
    },

    resetTickJump(): void {
      maxTickJump = 0;
      lastTick = renderState?.current.tick ?? -1;
    },

    renderState(): SkyriverRenderState | null {
      return renderState;
    },
    cameraFraming(): SkyriverCameraFraming | null {
      if (lastFramingWitness === null) return null;
      return { witness: lastFramingWitness, corners: [...hullCorners], aspect: scene.camera.aspect };
    },

    touchState(): SkyriverTouchState {
      return touchController.state;
    },

    shieldPulse,
    timeline,

    triggerShieldPulse(pose?: { readonly x: number; readonly y: number; readonly z: number }): void {
      const fallback = lastPresentedPose ?? session.runner.getRenderState()?.current.flight ?? { x: 0, y: 1007, z: 209 };
      triggerBuildingSurfacePulse(pose ?? fallback);
    },

    dispose(): void {
      disposed = true;
      running = false;
      if (rafHandle !== null && view !== null) view.cancelAnimationFrame(rafHandle);
      rafHandle = null;
      tiers.dispose();
      resetPresentationTimeline();
      unsubscribeEvents();
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      view?.removeEventListener('resize', resize);
      view?.removeEventListener('keydown', onKeyDown);
      view?.removeEventListener('keyup', onKeyUp);
      view?.removeEventListener('blur', onBlur);
      view?.removeEventListener('focus', onFocus);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      aimMarker.remove();
      observer?.disconnect();
      scene.removeFrameListener(onFrame);
      shieldPulse.dispose();
      audio.dispose();
      hud.dispose();
      touchController.dispose();
      void session.dispose();
      timeline.dispose();
      traffic.dispose();
      shuttle.dispose();
      scene.dispose();
      canvas.remove();
    },
  };
}

export interface SkyriverProbeHandle extends SkyriverApp {
  readonly hudEventCount: number;
}

export interface SkyriverStartupHandle {
  readonly state: 'loading' | 'ready' | 'error';
  readonly ready: Promise<void>;
  readonly error: unknown | null;
}

interface SkyriverStartupBoundary {
  readonly handle: SkyriverStartupHandle;
  setStage(stageIndex: number): void;
  flush(): Promise<void>;
  markReady(firstFrameMs: number): void;
  markError(error: unknown): void;
}

function createStartupBoundary(
  root: HTMLElement,
  options?: { readonly anchorMs?: number },
): SkyriverStartupBoundary {
  root.setAttribute('aria-busy', 'true');

  const doc = root.ownerDocument;
  doc.getElementById('skyriver-loading-veil')?.remove();
  const veil: SkyriverLoadingVeil = createLoadingVeil(root, options);

  let state: 'loading' | 'ready' | 'error' = 'loading';
  let error: unknown | null = null;
  let resolveReady!: () => void;
  let rejectReady!: (err: unknown) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  ready.catch(() => {});

  const handle: SkyriverStartupHandle = {
    get state(): 'loading' | 'ready' | 'error' {
      return state;
    },
    get ready(): Promise<void> {
      return ready;
    },
    get error(): unknown | null {
      return error;
    },
  };

  const boundary: SkyriverStartupBoundary = {
    handle,
    setStage(stageIndex: number): void {
      if (state !== 'loading') return;
      veil.setStage(stageIndex);
    },
    flush(): Promise<void> {
      return new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => setTimeout(resolve, 0));
        } else {
          setTimeout(resolve, 0);
        }
      });
    },
    markReady(firstFrameMs: number): void {
      if (state !== 'loading') return;
      state = 'ready';
      root.removeAttribute('aria-busy');
      veil.setElapsedMs(firstFrameMs);
      veil.dispose();
      resolveReady();
    },
    markError(err: unknown): void {
      if (state !== 'loading') return;
      state = 'error';
      error = err;
      root.removeAttribute('aria-busy');
      veil.dispose();
      let alertBox = doc.getElementById('skyriver-startup-error');
      if (alertBox === null) {
        alertBox = doc.createElement('div');
        alertBox.id = 'skyriver-startup-error';
        alertBox.setAttribute('role', 'alert');
        alertBox.style.cssText = 'position:fixed;inset:0;z-index:10000;display:block;overflow-y:auto;overflow-wrap:anywhere;width:100%;max-width:100%;background:#04060b;color:#ff6b6b;font:16px monospace;padding:24px;box-sizing:border-box;';
        root.appendChild(alertBox);
      }
      alertBox.textContent = `Skyriver failed to start: ${String(err)}`;
      rejectReady(err);
    },
  };

  if (typeof window !== 'undefined') {
    (window as unknown as { __skyriverStartup?: SkyriverStartupHandle }).__skyriverStartup = handle;
  }
  return boundary;
}

function bootWithBoundary(
  root: HTMLElement,
  boundary: SkyriverStartupBoundary,
  initialDecision: InitialTierDecision = resolveInitialTier(
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null,
  ),
  options?: { readonly bootAnchorMs?: number },
): SkyriverApp {
  try {
    const html = document.documentElement;
    html.style.height = '100%';
    html.style.overflow = 'hidden';
    document.body.style.margin = '0';
    document.body.style.height = '100%';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    document.body.style.background = '#04060b';
    root.style.position = 'fixed';
    root.style.inset = '0';

    const params = new URLSearchParams(window.location.search);
    const requestedControls = params.get('controls');
    // A bad ?spawn= throws here. The catch below reports it through the startup error path.
    const spawn = parseSpawnParam(params.get('spawn'), params.get('mode'));
    const app = createSkyriverApp({
      root,
      seed: SKYRIVER_DEMO_SEED,
      startMode: params.get('mode') === 'freefly' ? 'freefly' : 'autopilot',
      ...(spawn === null ? {} : { spawn }),
      controls: requestedControls === 'controller' || requestedControls === 'touch' || requestedControls === 'legacy' || requestedControls === 'mouse'
        ? requestedControls
        : requestedControls === 'keyboard'
          ? 'legacy'
          : undefined,
      debug: params.get('debug') === '1',
      frameBar: params.get('framebar') !== '0',
      tier: initialDecision.tier,
      bootAnchorMs: options?.bootAnchorMs,
      onFirstFrameSubmitted: (firstFrameMs: number): void => {
        boundary.markReady(firstFrameMs);
      },
      onStartupError: (error: unknown): void => {
        boundary.markError(error);
      },
      ...(params.get('impostors') !== null && Number.isFinite(Number(params.get('impostors')))
        ? { impostors: Math.min(120000, Math.max(0, Math.floor(Number(params.get('impostors'))))) }
        : {}),
    });

    if (initialDecision.isPinned) {
      app.tiers.pin(initialDecision.tier);
    }

    if (params.get('bloom') === '0') app.scene.setBloomAllowed(false);
    if (params.get('depthfade') === '0') app.scene.setVisibilityAllowed(false);
    if (params.get('contact') === '0') app.scene.setContactAllowed(false);
    if (params.get('murk') === '0') app.scene.setMurkAllowed(false);
    if (params.get('interiors') === '0') app.scene.setInteriorsAllowed(false);
    if (params.get('trails') === '0') app.traffic.setTrailsAllowed(false);
    if (params.get('farcity') === 'geometry') app.scene.city.setFarMode('geometry');
    if (params.get('district') === '0') app.scene.setDistrictAllowed(false);

    const chainParam = params.get('chain');
    if (chainParam === 'r23-staged' || chainParam === 'legacy-five' || chainParam === 'three-only') {
      app.scene.setPresentationChain(chainParam);
    }
    const dofParam = params.get('dof');
    if (dofParam === 'fused' || dofParam === 'subtle') {
      app.scene.setDofMode('fused');
    } else if (dofParam === 'fused-medium' || dofParam === 'medium') {
      app.scene.setDofMode('fused-medium');
    } else if (dofParam === 'half' || dofParam === 'half-res') {
      app.scene.setDofMode('half-res');
    } else if (dofParam === 'off') {
      app.scene.setDofMode('off');
    }
    const fxParam = params.get('fx');
    if (fxParam !== null && fxParam.trim().length > 0) {
      const tokens = new Set(fxParam.split(',').map((s) => s.trim().toLowerCase()));
      if (tokens.has('off') || tokens.has('0') || tokens.has('none')) {
        app.scene.setPostFx({
          blueNoiseGrain: false,
          anamorphicBloom: false,
          chromaticShift: false,
          vignette: false,
          canopyDrops: false,
        });
      } else {
        const isAll = tokens.has('all') || tokens.has('1');
        const isCombo = tokens.has('combo');
        app.scene.setPostFx({
          blueNoiseGrain: isAll || isCombo || tokens.has('grain'),
          anamorphicBloom: isAll || isCombo || tokens.has('anamorphic'),
          chromaticShift: isAll || isCombo || tokens.has('chromatic'),
          vignette: isAll || tokens.has('vignette'),
          canopyDrops: isAll || tokens.has('raindrops'),
        });
      }
    }

    (window as unknown as { __skyriver?: SkyriverApp }).__skyriver = app;
    (window as unknown as { __skyriverDiag?: unknown }).__skyriverDiag = {
      warpCanyon,
      cameraFraming(): SkyriverCameraFraming | null {
        return app.cameraFraming();
      },
      touchState(): SkyriverTouchState {
        return app.touchState();
      },
      triggerShieldPulse(pose?: { readonly x: number; readonly y: number; readonly z: number }) {
        app.triggerShieldPulse(pose);
      },
      togglePause(): boolean {
        return app.togglePause();
      },
      stepTick(count = 1): void {
        app.stepTick(count);
      },
      setDofMode(mode: SkyriverDofMode): void {
        app.scene.setDofMode(mode);
      },
      dofState() {
        return app.scene.dofState();
      },
      setPostFx(patch: Partial<SkyriverPostFxConfig>): void {
        app.scene.setPostFx(patch);
      },
      postFxState(): SkyriverPostFxState {
        return app.scene.postFxState();
      },
      carEvidence(permanentID: number) {
        return app.traffic.carEvidence(permanentID);
      },
      deriveImpostorAttributes: (seed: number, count: number) => deriveImpostorAttributes(seed, count, undefined, 'city'),
      impostorPosition,
      impostorFlow,
      raycastTowers(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { x: number; y: number; z: number } | null {
        const ray = new THREE.Raycaster(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, dy, dz).normalize(), 0, 3000);
        const hit = ray.intersectObject(app.scene.city.towerMesh, false)[0];
        return hit === undefined ? null : { x: hit.point.x, y: hit.point.y, z: hit.point.z };
      },
      sandbox: {
        version: 1,
        pads: (): readonly SkyriverLandingPad[] => app.scene.sandboxCity.landingPads,
        gates: (): readonly SkyriverSkyGate[] => app.scene.sandboxCity.skyGates,
        spatialDistrictAt: (x: number, z: number) =>
          skyriverSpatialDistrictAt(app.scene.city.districtModel(), x, z),
        altitudeStratumAt: (y: number) =>
          skyriverAltitudeStratumAt(y),
      },
      district: {
        version: 1,
        model: (): SkyriverDistrictModel => app.scene.city.districtModel(),
        at: (v: number): SkyriverDistrict => app.scene.city.districtAt(v),
        // Read only. The archetype id of the district field at a world (x, z). It is the field the urban
        // grid uses to place districts. The tour harness reads it to check a stop's district.
        fieldArchetypeAt: (x: number, z: number): string =>
          queryDistrictFieldAt(deriveCityDistrictField(app.session.seed), x, z).archetypeId,
        routePosition: (): number => app.scene.routePosition(),
        geometryIdentity: (): SkyriverGeometryIdentity => app.scene.city.geometryIdentity(),
        sourceCounts: (): SkyriverDistrictSourceCounts => app.scene.city.sourceCounts(),
        sourceEvidence: (): SkyriverDistrictSourceEvidence => app.scene.city.sourceEvidence(),
        sourcePalette: (): SkyriverDistrictPalette => app.scene.city.sourcePalette(),
        hazeEvidence: (): SkyriverDistrictHazeEvidence => app.scene.atmosphere.hazeEvidence(),
        renderSettings: (): SkyriverRenderSettings => app.scene.renderSettings(),
        lightSources: (): readonly SkyriverLightSource[] => app.scene.city.lightSources(),
        setDistrictAllowed: (enabled: boolean): void => app.scene.setDistrictAllowed(enabled === true),
      },
      volume: {
        version: 1,
        stats: () => app.scene.volumeEvidence(),
        compositionEvidence: () => app.scene.compositionEvidence(),
        lightSet: () => app.scene.lightSetEvidence(),
        cloudEvidence: () => app.scene.cloudEvidence(),
        bloomEvidence: () => app.scene.bloomEvidence(),
        componentBindings: () => app.scene.componentBindings(),
        renderSettings: (): SkyriverRenderSettings => app.scene.renderSettings(),
        presentationInputs: () => app.scene.presentationInputs(),
        referenceEvidence: () => app.scene.referenceEvidence(),
        sourceTimeEvidence: () => app.scene.sourceTimeEvidence(),
        probeOpaqueDepthContent: async (): Promise<DepthProbeReadback | null> =>
          depthProbeReadback(app.scene.probeOpaqueDepthContent()),
        probeSnapshotDepthContent: async (): Promise<DepthProbeReadback | null> =>
          depthProbeReadback(app.scene.probeSnapshotDepthContent()),
        armStageDepthProbe: (): void => app.scene.armStageDepthProbe(),
        stageDepthProbe: async (): Promise<{
          readonly procedure: string;
          readonly afterOpaque: DepthProbeReadback | null;
          readonly afterVolume: DepthProbeReadback | null;
          readonly sameSurface: boolean;
        } | null> => {
          const probe = app.scene.stageDepthProbe();
          if (probe === null) return null;
          return {
            procedure: probe.procedure,
            afterOpaque: await depthProbeReadback(probe.afterOpaque),
            afterVolume: await depthProbeReadback(probe.afterVolume),
            sameSurface: probe.sameSurface,
          };
        },
        setPresentationChain: (chain: SkyriverPresentationChain): void =>
          app.scene.setPresentationChain(chain),
        presentationChain: (): SkyriverPresentationChain => app.scene.presentationChain,
        setVolumeAllowed: (enabled: boolean): void => app.scene.setVolumeAllowed(enabled === true),
        setVolumeSteps: (steps: number | null): void => app.scene.setVolumeSteps(steps),
        setCloudCount: (count: number | null): void => app.scene.setCloudCount(count),
        volumeOverrides: () => app.scene.volumeOverrides(),
        setReferenceMode: (enabled: boolean): void => app.scene.setVolumeReferenceMode(enabled === true),
        resetHistory: (): void => app.scene.resetVolumeHistory('explicit'),
        renderFrozen: (tick: number, alpha: number): void => {
          app.scene.update(tick, app.renderState()?.current ?? null, alpha);
        },
      },
    };

    boundary.setStage(SKYRIVER_LOADING_STAGE.warmingFirstFrame);
    void app.start().catch((error: unknown) => {
      console.error('[skyriver] start failed', error);
      boundary.markError(error);
    });

    return app;
  } catch (error) {
    boundary.markError(error);
    throw error;
  }
}

export function boot(options?: { readonly bootAnchorMs?: number }): SkyriverApp {
  const root = document.getElementById('app');
  if (root === null) fail('SKYRIVER_ROOT_MISSING: #app');
  const boundary = createStartupBoundary(root, { anchorMs: options?.bootAnchorMs });
  const initialDecision = resolveInitialTier(
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null,
  );
  return bootWithBoundary(root, boundary, initialDecision, options);
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('app');
  if (root !== null) {
    const boundary = createStartupBoundary(root);

    boundary.setStage(SKYRIVER_LOADING_STAGE.verifyingSnapshot);
    await boundary.flush();

    const initialBootDecision = resolveInitialTier(new URLSearchParams(window.location.search));
    const mediaBootSize: SignMediaAtlasSize =
      initialBootDecision.tier === SkyriverQualityTier.Low
        ? 1024
        : 2048;
    configureInitialSignMediaSize(mediaBootSize);

    let prepResult: Awaited<ReturnType<typeof prepareBrowserCitySnapshot>> | null = null;
    let bootBundleResult: BootBundleLoadResult | undefined;
    let prepEnd = performance.now();
    try {
      const mediaPreparation = prepareSignMediaAtlas(mediaBootSize);
      const prefetchedSnapshot = prefetchBrowserCitySnapshot();
      bootBundleResult = await prepareBrowserBootBundle();
      const cityPreparation = prepareBrowserCitySnapshot(undefined, prefetchedSnapshot);
      prepResult = await cityPreparation;
      await mediaPreparation;
      prepEnd = performance.now();
    } catch (prepError) {
      console.warn('[skyriver] prepareBrowserCitySnapshot fallback', prepError);
      await prepareSignMediaAtlas(mediaBootSize);
    }

    boundary.setStage(SKYRIVER_LOADING_STAGE.raisingSkyline);

    bootWithBoundary(root, boundary, initialBootDecision);
    const appPublishMs = performance.now();

    if (prepResult !== null) {
      const diagnostic: SkyriverColdStartDiagnostic = {
        ...prepResult,
        preparationEndMs: prepEnd,
        appPublishMs,
        derivationCompleteMs: appPublishMs,
        ...(bootBundleResult === undefined ? {} : { bootBundle: bootBundleResult }),
      };

      (window as unknown as { __skyriverColdStart?: SkyriverColdStartDiagnostic }).__skyriverColdStart = Object.freeze(diagnostic);
    }
  }
}
