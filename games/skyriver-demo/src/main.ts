/**
 * @file main.ts — Skyriver boot: scene + runner + traffic + camera + HUD + input, and the frame loop.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   T5 — "createSyncplayRunner offline + per-tick checksums; projection -> render with alpha; pure
 *     chase-cam smoothing with restore reset; touch/keyboard pulses; deduped events -> HUD;
 *     pause/resume burst guard".
 *   R5 — touch drag/hold on mobile, keyboard on desktop.
 *   R7 — quality tiers (DPR 1.5 -> 1.25 -> 1.0, cars 2400 -> 1200 -> 600, god rays on -> off),
 *     presentation-only.
 *   Design "Webview lifecycle" — visibility hidden pauses the runner; resume must not burst.
 *   A3 — load, canvas non-black, draw calls within budget, >= 2,000 car instances, cold start.
 *   A6 — resume after 30 s backgrounded shows frame jumps <= 2.
 *
 * Integration surfaces consumed (all public):
 *   src/render/scene.ts    — SkyriverScene {resize, setTier, addFrameListener, update, resetFrameClock,
 *                            debug, glDiagnostics, dispose}, SKYRIVER_QUALITY, tier helpers.
 *   src/render/traffic.ts  — createSkyriverTraffic({seed, quality, maxCarCount, maxThrusterBudget}),
 *                            .objects, .update({tick, alpha}, cameraPos), .setQuality, .stats.
 *   src/sim/session.ts     — createSkyriverRunnerSession (this task), pause/resume/update.
 *   src/render/cameraRig.ts— writeCameraPose / applyCameraPose (this task).
 *   src/ui/hud.ts          — createSkyriverHud (this task).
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
import { prepareBrowserCitySnapshot, type SkyriverColdStartDiagnostic } from './render/citySnapshotLoader';
import { configureInitialSignMediaSize, prepareSignMediaAtlas, type SignMediaAtlasSize } from './render/signMedia';
import { prepareSignMaterialResolution } from './render/signShaders';
import { type SkyriverDistrict, type SkyriverDistrictModel } from './render/districts';
import type { SkyriverDistrictHazeEvidence } from './render/atmosphere';
import { TRAFFIC_QUALITY_TIERS, createSkyriverTraffic } from './render/traffic';
import { deriveImpostorAttributes, impostorFlow, impostorPosition } from './render/trafficStreams';
import { TRAFFIC_WEB_SOURCE_COUNT } from './render/trafficWebs';
import type { SkyriverTraffic, TrafficQuality } from './render/trafficTypes';
import { createSkyriverShuttle, type SkyriverShuttleTrafficLamps } from './render/shuttle';
import { createSkyriverShieldPulse, type SkyriverShieldPulse } from './render/shieldPulse';
import { createFlightPresenter, createWorldWakeSamples, sampleWorldWake, SHUTTLE_DRAW_PITCH_SHARE } from './render/flightPresentation';
import { deriveBlockBoxes } from './world/solids';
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
import { createSkyriverHud, type SkyriverHud } from './ui/hud';
import {
  createLoadingVeil,
  SKYRIVER_LOADING_STAGE,
  type SkyriverLoadingVeil,
} from './ui/loadingVeil';
import { getFrameTimeline, FrameTimeline } from './diagnostics/frameTimeline';
import * as THREE from 'three';
import { nextControlPreset, controlDemand, createVirtualStick, pointerOrbitDelta, DEFAULT_KEY_BINDINGS, LEGACY_KEY_BINDINGS,
  ACTION_LABELS, FLIGHT_ACTIONS, isFlightBindingCode, type ActionBindings, type FlightAction,
  type ControlPreset, type SteerAim } from './controls';
import { createTouchController, type SkyriverTouchState } from './touch';
import { createMouseFlightPresentation, createChasePositionDamping } from './render/mouseFlight';
import { skyriverSolidQueryFor } from './world/solidQuery';
import { prepareControllerReader, readController, resolveControllerInput } from './controller';

/** The demo's world. One constant, so every run and every probe sees the same city and swarm. */
export const SKYRIVER_DEMO_SEED = 424242;

/**
 * Boost fuel, seconds. Mirrors BOOST_MAX_SECONDS in src/sim/systems.ts, which does not export it;
 * it is only the HUD bar's full-scale, so a drift here mis-scales a bar and nothing else.
 */
const BOOST_CAPACITY_SECONDS = 3;

/** Lower third of the viewport: press and hold there to boost (plan R5, touch controls). */
const BOOST_ZONE_FRACTION = 2 / 3;


function fail(code: string): never {
  throw new Error(code);
}

/* -------------------------------------------------------------------------------------------------
 * Quality-tier reconciliation (T3 scene tiers <-> T4 traffic tiers)
 * ------------------------------------------------------------------------------------------------*/

/**
 * Maps a scene quality tier onto T4's TrafficQuality.
 *
 * `carCount` comes from T3's SKYRIVER_QUALITY (the scene owns the tier table, and its `cars` value is
 * what the draw-call estimate and the DPR clamp were budgeted against). `thrusterBudget` comes from
 * T4's TRAFFIC_QUALITY_TIERS, which is the only module that knows what its glow batch can hold.
 *
 * The two tables were authored independently, so this asserts they still agree on the car counts
 * rather than silently preferring one. A drift is a reconciliation bug and must be loud.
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

/** Rolling window length, milliseconds (plan: "rolling ~2 s frame-time average"). */
const TIER_WINDOW_MS = 2000;
/** Hard cap on retained samples, so a 240 Hz display cannot grow the ring. */
const TIER_WINDOW_SAMPLES = 512;
/** Downgrade when the windowed average falls below this frame rate. */
const TIER_DOWNGRADE_FPS = 50;
/** Upgrade only above this frame rate — the gap to the downgrade line is the hysteresis band. */
const TIER_UPGRADE_FPS = 58;
/** Sustained headroom required before an upgrade, milliseconds. Two full windows. */
const TIER_UPGRADE_SUSTAIN_MS = 4000;
/** Quiet period after any tier change, milliseconds. Stops a tier from oscillating. */
const TIER_COOLDOWN_MS = 3000;

const TIER_DOWNGRADE_FRAME_MS = 1000 / TIER_DOWNGRADE_FPS;
const TIER_UPGRADE_FRAME_MS = 1000 / TIER_UPGRADE_FPS;

/** Highest first; the reverse of skyriverNextTierDown's direction. */
const TIER_LADDER: readonly SkyriverQualityTier[] = Object.freeze([
  SkyriverQualityTier.High,
  SkyriverQualityTier.Medium,
  SkyriverQualityTier.Low,
]);

/**
 * SHA-256 of a byte buffer, as hex.
 *
 * `crypto.subtle.digest` is the only hash available in the browser without a dependency, and it is
 * async — so the depth-content probe returns a promise. The bytes never leave the page.
 */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** One packed depth probe, hashed. The bytes themselves stay in the page. */
interface DepthProbeReadback {
  readonly width: number;
  readonly height: number;
  readonly sourceUuid: string;
  readonly packingShader: string;
  readonly quantization: string;
  readonly probeDraws: number;
  readonly sha256Hex: string;
}

/** Hashes a packed probe, or passes a missing surface straight through as "no evidence". */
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
 * Touch-only coarse, memory <= 4GiB, or cores <= 4 select Low.
 * Unknown hints are ignored and default to High.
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
 * Checks explicit ?tier=low|medium|high override first, otherwise falls back to device hints.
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

export interface SkyriverTierManager {
  /** Feeds one frame time, in milliseconds. Returns the tier to use from now on. */
  sample(frameMs: number): SkyriverQualityTier;
  readonly tier: SkyriverQualityTier;
  readonly averageFrameMs: number;
  readonly fps: number;
  /** True while the manager is allowed to change the tier. */
  readonly auto: boolean;
  /** Pins a tier and turns auto off. For T6's measurement runs and the browser probe. */
  pin(tier: SkyriverQualityTier): void;
  /** Re-enables automatic management from the current tier. */
  resumeAuto(): void;
  /** Drops the window. Call after a pause, a tier change, or anything that poisoned the samples. */
  reset(): void;
  dispose(): void;
}

/**
 * Frame-time tier manager with hysteresis.
 *
 * Downgrades on one sustained window below TIER_DOWNGRADE_FPS; upgrades only after
 * TIER_UPGRADE_SUSTAIN_MS of continuous headroom above TIER_UPGRADE_FPS. The asymmetry is deliberate:
 * dropping a tier protects the frame rate now, while adding one back is a bet that has to be earned.
 */
export function createSkyriverTierManager(
  initialTier: SkyriverQualityTier,
  onChange: (tier: SkyriverQualityTier) => void,
  onPrepare?: SkyriverTierPreparationCallback,
): SkyriverTierManager {
  const samples = new Float64Array(TIER_WINDOW_SAMPLES);
  let head = 0;
  let count = 0;
  let windowMs = 0;
  let sum = 0;
  let headroomMs = 0;
  let cooldownMs = 0;
  let tier = initialTier;
  let targetTier = initialTier;
  let auto = true;
  let pendingHandle: SkyriverTierPreparationHandle | null = null;
  let pendingController: AbortController | null = null;
  let isDisposed = false;

  function reset(): void {
    head = 0;
    count = 0;
    windowMs = 0;
    sum = 0;
    headroomMs = 0;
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

  function push(frameMs: number): void {
    if (count === TIER_WINDOW_SAMPLES) {
      // Full ring: drop the oldest sample to make room.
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

    // Trim the window back to TIER_WINDOW_MS of wall clock.
    while (count > 1 && windowMs - samples[head]! >= TIER_WINDOW_MS) {
      const oldest = samples[head]!;
      sum -= oldest;
      windowMs -= oldest;
      head = (head + 1) % TIER_WINDOW_SAMPLES;
      count -= 1;
    }
  }

  function applyTierChange(next: SkyriverQualityTier, handle?: SkyriverTierPreparationHandle): void {
    handle?.commit();
    tier = next;
    targetTier = next;
    cooldownMs = TIER_COOLDOWN_MS;
    // A tier change moves the DPR and the car count, so every retained sample describes a renderer
    // that no longer exists.
    reset();
    onChange(next);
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

  return {
    sample(frameMs: number): SkyriverQualityTier {
      if (!Number.isFinite(frameMs) || frameMs <= 0) return tier;
      push(frameMs);
      if (cooldownMs > 0) cooldownMs -= frameMs;
      if (!auto || cooldownMs > 0 || windowMs < TIER_WINDOW_MS) return tier;

      const average = sum / count;
      if (average > TIER_DOWNGRADE_FRAME_MS) {
        headroomMs = 0;
        const down = skyriverNextTierDown(tier);
        if (down !== null) requestChange(down);
        return tier;
      }

      if (average < TIER_UPGRADE_FRAME_MS) {
        headroomMs += frameMs;
        if (headroomMs >= TIER_UPGRADE_SUSTAIN_MS) {
          const up = nextTierUp(tier);
          headroomMs = 0;
          if (up !== null) requestChange(up);
        }
        return tier;
      }

      // Inside the hysteresis band: hold the tier and forfeit accumulated headroom.
      headroomMs = 0;
      return tier;
    },

    get tier(): SkyriverQualityTier {
      return tier;
    },

    get averageFrameMs(): number {
      return count === 0 ? 0 : sum / count;
    },

    get fps(): number {
      const average = count === 0 ? 0 : sum / count;
      return average > 0 ? 1000 / average : 0;
    },

    get auto(): boolean {
      return auto;
    },

    pin(next: SkyriverQualityTier): void {
      auto = false;
      if (next === tier) {
        abortPending();
        targetTier = tier;
      } else {
        requestChange(next);
      }
    },

    resumeAuto(): void {
      auto = true;
      reset();
      cooldownMs = TIER_COOLDOWN_MS;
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
  readonly controls?: ControlPreset;
  readonly tier?: SkyriverQualityTier;
  readonly debug?: boolean;
  /**
   * R18 operator density test: draw exactly this many GPU impostor cars on every tier (capacity is
   * raised to fit). Undefined keeps the tier's own count.
   */
  readonly impostors?: number;
  /**
   * Boot anchor timestamp in milliseconds.
   * Defaults to 0 (navigation start in browser environments).
   * stats().firstFrameMs is computed as performance.now() - bootAnchorMs.
   */
  readonly bootAnchorMs?: number;
  readonly onFirstFrameSubmitted?: (firstFrameMs: number) => void;
  readonly onStartupError?: (error: unknown) => void;
}

/** Live numbers for the HUD debug line, T6's measurements and the A3/A5/A6 browser probe. */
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
  /** Largest tick advance seen in one rendered frame since the last resetTickJump(). A6 evidence. */
  readonly maxTickJump: number;
  /** Navigation time after the first frame submission. GPU completion is not included. */
  readonly firstFrameMs: number | null;
  readonly adapter: string | null;
}

/** One camera framing measurement, for the capture tools. */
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
  readonly tiers: SkyriverTierManager;
  readonly shieldPulse: SkyriverShieldPulse;
  readonly timeline: FrameTimeline;
  triggerShieldPulse(pose?: { readonly x: number; readonly y: number; readonly z: number }): void;
  /** Boots the session and starts the frame loop. */
  start(): Promise<void>;
  /** Webview lifecycle (plan Design, A6). Both are idempotent. */
  suspend(): void;
  resume(): void;
  /** Operator pause and single-tick step for screenshot reproduction. */
  togglePause(): boolean;
  stepTick(count?: number): void;
  readonly suspended: boolean;
  stats(): SkyriverAppStats;
  resetTickJump(): void;
  /** The current interpolated render state, or null before the first frame. */
  renderState(): SkyriverRenderState | null;
  /**
   * The last camera framing measurement, with the hull corners and aspect it used.
   *
   * Read-only for the capture tools. The frame never reads it back, so it is not camera state.
   */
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

  // Only a default: boot() pins the root to the viewport before calling in, and an embedding host may
  // have positioned it already. The HUD only needs *some* containing block.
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

  // Allocated once for the top tier, so a tier change never allocates (T4's contract).
  const topQuality = trafficQualityForTier(SkyriverQualityTier.High);
  const volumetricEnv = scene.getVolumetricEnvironment();
  const traffic = createSkyriverTraffic({
    seed,
    quality: topQuality,
    maxCarCount: topQuality.carCount,
    maxThrusterBudget: topQuality.thrusterBudget,
    maxImpostors: Math.max(topQuality.impostors, options.impostors ?? 0),
    // T4: the permanent city-web cohort that fills the declared volume away from the tour loop. It
    // is a declared world budget of its own, so the tier impostor budgets keep their meaning.
    cityWebCount: TRAFFIC_WEB_SOURCE_COUNT,
    fixtureLights: scene.atmosphere.fixtures.uniforms,
    volumetricEnv,
  });
  // Keep the initial admission history before setting the initial tier quality.
  traffic.setQuality(trafficQualityForTier(initialTier));
  if (options.impostors !== undefined) traffic.setImpostorCount(options.impostors);
  for (const object of traffic.objects) scene.scene.add(object);
  // R23: bind each traffic mesh's declared draw role, so the staged opaque/transparent split draws
  // every one of them exactly once. The role was declared by traffic.ts at creation.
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
  // R29: autopilot uses a slower pure tick route; free flight draws the sim pose.
  const presenter = createFlightPresenter(seed);
  // The same frozen component rows the simulation collides with, so the camera can never sweep a
  // different city from the one the shuttle is flying through.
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
  for (const object of shuttle.objects) scene.scene.add(object);
  // The plume is a child of the hull and carries the other role, so this traverses the subtree.
  scene.registerStageRoles(shuttle.objects);

  const shieldPulse = createSkyriverShieldPulse();
  scene.scene.add(shieldPulse.mesh);
  scene.registerStageRoles([shieldPulse.mesh]);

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

  const session = createSkyriverRunnerSession(seed, startMode);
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

  // An epoch identifies one runner history. Rollback or lifecycle replacement clears observed edges;
  // a reverse seek within the same history keeps them for deterministic replay.
  function resetPresentationTimeline(): void {
    presentationEpoch += 1;
    presenter.resetTimeline(presentationEpoch);
    mousePresentation.reset();
    chasePosition.reset();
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
    initialMode: startMode === "freefly" ? 1 : 0,
    initialPreset: controlsPreset,
    onPresetChange: (preset) => {
      selectControls(preset);
      canvas.focus({ preventScroll: true });
    },
    onModeTap: () => { clearControls(); session.queueModeToggle(); },
    onBoostDown: () => { hudBoost = true; applyControlDemand(); },
    onBoostUp: () => { hudBoost = false; applyControlDemand(); },
    onPauseToggle: () => { toggleUserPause(); },
    onStepBackTick: () => { stepOneTick(-1); },
    onStepTick: () => { stepOneTick(1); },
  });

  const tiers = createSkyriverTierManager(
    initialTier,
    (tier) => {
      scene.setTier(tier);
      traffic.setQuality(trafficQualityForTier(tier));
    },
    async (nextTier, signal) => {
      const nextSize: SignMediaAtlasSize = nextTier === SkyriverQualityTier.Low ? 1024 : 2048;
      const material = scene.city.signMesh.material;
      return prepareSignMaterialResolution(material, nextSize, signal);
    },
  );

  const poseScratch = createCameraPoseScratch();
  // The hull's 8 world corners, rewritten each frame from the drawn matrix. Allocated once.
  const hullCorners: number[] = new Array<number>(24).fill(0);
  let renderState: SkyriverRenderState | null = null;
  let lastPresentedPose: { readonly x: number; readonly y: number; readonly z: number; readonly speed: number } | null = null;
  // The last framing measurement, for the capture tools. A diagnostic only: nothing reads it back.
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

  // Traffic rides the scene's frame listener, so it updates with the same interpolated time the city
  // and the atmosphere use, after the camera is in place.
  const bufferSize = new THREE.Vector2();
  const cssSize = new THREE.Vector2();
  const onFrame = (frame: SkyriverFrame): void => {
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
  };
  scene.addFrameListener(onFrame);

  const unsubscribeEvents = session.runner.subscribeEvents((record) => {
    eventCount += 1;
    const event = record.payload as SkyriverHudEvent;
    syncPresentationTimeline();
    if (event.kind === 'shield') {
      const fallback = session.runner.getRenderState()?.current.flight ?? { x: 0, y: 1007, z: 209 };
      triggerBuildingSurfacePulse(lastPresentedPose ?? fallback);
    }
    if (event.kind === 'mode') {
      // The SDK dispatches after it installs this stepped frame as current, even if the display skips it.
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
        if (edge('y')) { clearControls(); session.queueModeToggle(); }
        if (edge('x')) { lookYaw = 0; lookPitch = 0; lookTime = null; }
        if (!neutral && controllerArmed && !edge('dpadUp')) hud.notifyControllerInput();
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

  /** Reuse the key demand. Touch frames do not allocate control objects. */
  function applyTouchDemand(): void {
    const touch = touchController.state;
    session.setSteerAxes(touch.yaw || keyboardDemand.yaw, touch.pitch || keyboardDemand.pitch);
    session.setThrottle(keyboardDemand.throttle);
    session.setTranslationAxes(keyboardDemand.strafe, keyboardDemand.lift);
    session.setBrake(keyboardDemand.brake);
    session.setBoost(!keyboardDemand.brake && (touch.boost || keyboardDemand.boost || hudBoost));
  }

  function onKeyDown(event: KeyboardEvent): void {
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

  /** Each drag starts at a local center. A held deflection needs no more mouse motion. */
  function onPointerDown(event: PointerEvent): void {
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
    // Three clocks have to forget the gap, or the first frame back spikes:
    //   - lastFrameMs: our own delta, which would otherwise be the whole hidden period;
    //   - scene.resetFrameClock(): the renderer's dt, for the same reason;
    //   - the tier window: samples taken either side of a 30 s hole are not a frame rate.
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
    });
  }

  function toggleUserPause(): boolean {
    userPaused = !userPaused;
    if (userPaused) {
      clearControls();
      session.pause();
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
      const rawDeltaMs = lastFrameMs === null ? SKYRIVER_MAX_DELTA_MS / 2 : nowMs - lastFrameMs;
      lastFrameMs = nowMs;
      // Clamped twice on purpose: here, so a long frame cannot ask for a burst, and inside the runner,
      // which also discards the excess accumulator (maxOfflineStepsPerUpdate). Plan A6.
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
        const state = (
          replayOverrideState === null &&
          !steppingOneTick &&
          frames > 0 &&
          rawState !== null &&
          rawState.alpha === 0 &&
          rawState.current.tick - rawState.previous.tick === 1 &&
          !rawState.current.contactSnap
        )
          ? { ...rawState, flight: rawState.previous.flight, camera: rawState.previous.camera }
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
          // T6R-2: the drawn nose follows under half the climb angle (the sim allows 54 degrees), so the
          // chase view keeps reading the wedge from behind, never a capsule from above or a belly from below.
          // Set first, so the camera framing below measures the hull pose this frame actually draws.
          shuttle.setPose(presented.x, presented.y, presented.z, presented.yaw, presented.pitch * SHUTTLE_DRAW_PITCH_SHARE, presented.roll);
          // The fifth argument is the authoritative physical set. With it the boom is swept from the
          // hull to its final shaken pose and stopped at the first exact contact, instead of being
          // held off the city by the old straight-corridor clamp (render/cameraRig.ts).
          const cameraStart = timingEnabled ? performance.now() : 0;
          updateControllerLook((state.current.tick + state.alpha) / 30);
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
            time: (state.current.tick + state.alpha) / 30,
          }, cameraAuthority, shuttle.hullReachM);
          if (presented.mode === 1) {
            chasePosition.apply(poseScratch, presented, deltaMs / 1000, cameraSolids);
            poseScratch.fov = (poseScratch.fov ?? 62) + (presented.cameraFov ?? 0);
          } else chasePosition.reset();
          if (presented.revealWeight > 0.001) {
            // R12 landmark reveal: lean the aim toward the bend's floodlit mega-tower so its lit edge
            // frames one side of the view (at most ~35% of the way, eased in and out).
            // R13: a sustained 28% hold toward the tower at the showcase bend (weight 1), 15% elsewhere.
            // The target is re-projected to the boom's look-ahead distance so the lean is an angle, not
            // a zoom toward the tower.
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
            // Tilt up toward the crown: up to ~12 degrees at the full hold.
            poseScratch.target.y += aimLen * 0.11 * presented.revealWeight;
          }
          // Framing runs last, so the aim the reveal just moved is the aim that is checked. It only
          // widens the lens; it never moves it, so the swept clearance above still holds.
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

          const time = (state.current.tick + state.alpha) / 30;
          sampleWorldWake(presented, time, wakeSamples);
          traffic.setAnchor(
            presented.x, presented.y, presented.z, presented.yaw,
            // 1.8 matches the sim's BOOST_MULTIPLIER (systems.ts).
            presented.speed * (presented.mode !== 0 && presented.boostT > 0 ? 1.8 : 1),
            presented.canyonV, presented.canyonX,
          );
          const districtAllowed = scene.city.districtColourAllowed;
          shuttle.update({
            boostVisual: presented.boostVisual,
            time,
            districtAllowed,
            wake: wakeSamples,
            routeV: presented.canyonV,
            tier: scene.tier,
          });

          // R22: the colour districts and the district haze are queried with the presented canyon route
          // position, never with a warped world z, so the frame and every diagnostic read the same value.
          scene.setRoutePosition(presented.canyonV);

          scene.update(state.current.tick, state.current, state.alpha);

          if (firstFrameMs === null) {
            const anchor = options.bootAnchorMs ?? 0;
            const now = typeof performance === "undefined" ? Date.now() : performance.now();
            firstFrameMs = Math.max(0, now - anchor);
            options.onFirstFrameSubmitted?.(firstFrameMs);
            if (adapter === null) {
              const diagnostics = scene.glDiagnostics();
              adapter = diagnostics.renderer;
              // One line, once: the GPU adapter string every performance claim has to be read against
              // (plan P1-9 — SwiftShader must never be mistaken for a GPU run).
              console.info(
                '[skyriver] gl adapter:', diagnostics.renderer ?? 'unavailable',
                '| vendor:', diagnostics.vendor ?? 'unavailable',
                '|', diagnostics.version ?? '',
                '| timer query:', diagnostics.timerQuery,
              );
            }
          }

          const hudStart1 = timingEnabled ? performance.now() : 0;
          hud.update({
            mode: state.flight.mode,
            // T7-3: the drawn ground speed (autopilot covers the long winding loop in one sim lap).
            speed: presented.speed,
            boosting: state.flight.boostT > 0,
            boostT: state.flight.boostT,
            boostCapacity: BOOST_CAPACITY_SECONDS,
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
          });
          if (timingEnabled) {
            hudCostAcc += Math.max(0, performance.now() - hudStart1);
          }
        }
      }

      frames += 1;

      const hudStart2 = timingEnabled ? performance.now() : 0;
      tiers.sample(deltaMs);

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
    tiers,

    async start(): Promise<void> {
      try {
        resetPresentationTimeline();
        await session.start();
        syncPresentationTimeline();

        const previousPulseVisibility = shieldPulse.mesh.visible;
        try {
          shieldPulse.mesh.visible = true;
          await scene.preparePrograms();
        } finally {
          shieldPulse.mesh.visible = previousPulseVisibility;
        }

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

/** Events the HUD showed, for the probe's "exactly one event per toggle" assertion. */
export interface SkyriverProbeHandle extends SkyriverApp {
  readonly hudEventCount: number;
}

/** Observable startup boundary state handle published on window.__skyriverStartup. */
export interface SkyriverStartupHandle {
  readonly state: 'loading' | 'ready' | 'error';
  readonly ready: Promise<void>;
  readonly error: unknown | null;
}

interface SkyriverStartupBoundary {
  readonly handle: SkyriverStartupHandle;
  /** Names the boot phase now in progress on the loading veil. */
  setStage(stageIndex: number): void;
  /** Resolves after the browser has had a chance to paint the veil. */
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
  // A veil left by an earlier boot in the same document is replaced, so the phase text on screen
  // always belongs to the boot that is actually running.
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
    /**
     * Yields one animation frame plus a macrotask, which is what a synchronous build needs before it
     * starts: without it the veil's new phase text would be overwritten and never reach the screen.
     */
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
    // index.html is T1's and ships no stylesheet, so #app has no height of its own. The page layout is
    // applied here rather than there: it is this entry point's business how the demo fills the webview,
    // and createSkyriverApp stays embeddable in a host that sizes its own container.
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
    const app = createSkyriverApp({
      root,
      seed: SKYRIVER_DEMO_SEED,
      startMode: params.get('mode') === 'freefly' ? 'freefly' : 'autopilot',
      controls: requestedControls === 'controller' || requestedControls === 'touch' || requestedControls === 'legacy' || requestedControls === 'mouse'
        ? requestedControls
        : requestedControls === 'keyboard'
          ? 'legacy'
          : undefined,
      debug: params.get('debug') === '1',
      tier: initialDecision.tier,
      bootAnchorMs: options?.bootAnchorMs,
      onFirstFrameSubmitted: (firstFrameMs: number): void => {
        boundary.markReady(firstFrameMs);
      },
      onStartupError: (error: unknown): void => {
        boundary.markError(error);
      },
      // R18 phone density test: ?impostors=N (0 = off) overrides the tier's GPU impostor count.
      ...(params.get('impostors') !== null && Number.isFinite(Number(params.get('impostors')))
        ? { impostors: Math.min(60000, Math.max(0, Math.floor(Number(params.get('impostors'))))) }
        : {}),
    });

    if (initialDecision.isPinned) {
      app.tiers.pin(initialDecision.tier);
    }

  // T7 A/B evidence: ?bloom=0 renders the same frame without the post chain.
  if (params.get('bloom') === '0') app.scene.setBloomAllowed(false);
  // R20 visibility A/B: compare additive-light depth fades with the same opaque scene.
  if (params.get('depthfade') === '0') app.scene.setVisibilityAllowed(false);
  if (params.get('contact') === '0') app.scene.setContactAllowed(false);
  if (params.get('murk') === '0') app.scene.setMurkAllowed(false);
  // T7-4 A/B: ?interiors=0 renders the same frames with the emissive window term only.
  if (params.get('interiors') === '0') app.scene.setInteriorsAllowed(false);
  // R16 A/B and fill-rate probe: ?trails=0 draws no light trails (the lamp dots stay).
  if (params.get('trails') === '0') app.traffic.setTrailsAllowed(false);
  // R16 A/B and cost probe: ?farcity=geometry draws the far-city layers as R15's box masses.
  if (params.get('farcity') === 'geometry') app.scene.city.setFarMode('geometry');
  // R22 A/B: ?district=0 renders the same frames with the pre-R22 source colours, distance grade and
  // haze tint. The geometry, the sign placement and the instance counts are identical either way.
  if (params.get('district') === '0') app.scene.setDistrictAllowed(false);
  // R23 presentation chain: ?chain=legacy-five restores the R22 analytic frame with the five
  // original bloom samplers; ?chain=three-only draws that same analytic frame, with the volume fog
  // and the clouds off, through the actual three-level bloom. ?chain=r23-staged is the default.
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
  // T7-4 evidence hook (presentation-only, read-only): the canyon warp and a tower raycast, so the
  // browser probe can park a diagnostic camera at a real wall in the production build.
  (window as unknown as { __skyriverDiag?: unknown }).__skyriverDiag = {
    warpCanyon,
    /**
     * The last camera framing measurement, and the hull corners it was measured from.
     *
     * Read-only for the capture tools. The frame never reads it back, so it is not camera state.
     */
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
    // R18: the GPU impostor cars' CPU mirror (density and continuity probes).
    deriveImpostorAttributes: (seed: number, count: number) => deriveImpostorAttributes(seed, count, undefined, 'city'),
    impostorPosition,
    // R21: the same cars' read-only flow metadata (speed band, convoy, branch and course change).
    // It reads the cached model for the attributes' own seed, so it never rebakes the path table.
    impostorFlow,
    raycastTowers(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { x: number; y: number; z: number } | null {
      const ray = new THREE.Raycaster(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, dy, dz).normalize(), 0, 3000);
      const hit = ray.intersectObject(app.scene.city.towerMesh, false)[0];
      return hit === undefined ? null : { x: hit.point.x, y: hit.point.y, z: hit.point.z };
    },
    // R22 colour districts. Read-only except `setDistrictAllowed`, which is the real presentation
    // A/B switch. Every value here is read from the live render code: the immutable seeded model and
    // its one query, the exact presented route position the frame used, geometry and text identity
    // hashes with the colour attributes excluded, the drawn source populations, the final-emission
    // luminance evidence, the emitted palette, the bound haze tint with its refresh and reset log,
    // and every active render setting. No value is synthesised for a proof.
    district: {
      version: 1,
      model: (): SkyriverDistrictModel => app.scene.city.districtModel(),
      at: (v: number): SkyriverDistrict => app.scene.city.districtAt(v),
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
    // R23 volume fog, drifting smog and the staged post chain. Every getter reads live render
    // state; nothing here is copied from a plan. `setVolumeAllowed(false)` is the reversible R23
    // off switch and restores the verified R22 analytic scene with its original five-mip bloom.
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
      // Diagnostic probes: one extra draw plus a readback each, outside the normal count and all
      // timing. `opaque` packs the ORIGINAL depth attachment the scene drew into — the surface a
      // before/after pair has to hash to show the volume blend preserved it. `snapshot` packs the
      // owned copy the marcher actually sampled. Both return null when the surface does not exist.
      probeOpaqueDepthContent: async (): Promise<DepthProbeReadback | null> =>
        depthProbeReadback(app.scene.probeOpaqueDepthContent()),
      probeSnapshotDepthContent: async (): Promise<DepthProbeReadback | null> =>
        depthProbeReadback(app.scene.probeSnapshotDepthContent()),
      /**
       * The in-frame depth-content pair, which is the procedure the depth claim actually rests on:
       * arm it, render ONE frame, then read the result and hash both byte arrays. Both packs
       * happen inside the opaque and volume invocations, at the two points that matter. Two calls
       * to `probeOpaqueDepthContent` cannot do this — between frames they compare the attachment
       * with itself.
       */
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
      /**
       * The presentation chain selector. `legacy-five` is the R23 off path (the verified R22
       * analytic scene with all five original bloom samplers) and `three-only` is the diagnostic
       * frame: the same analytic scene with the volume and the clouds off, drawn through the actual
       * three-level bloom. `r23-staged` restores the default.
       */
      setPresentationChain: (chain: SkyriverPresentationChain): void =>
        app.scene.setPresentationChain(chain),
      presentationChain: (): SkyriverPresentationChain => app.scene.presentationChain,
      setVolumeAllowed: (enabled: boolean): void => app.scene.setVolumeAllowed(enabled === true),
      // Tuning overrides. They are scene state the composition plan reads, so a later bloom A/B,
      // tier change or chain change keeps drawing the requested value instead of silently putting
      // the profile default back. Pass null to return to the profile's own value.
      setVolumeSteps: (steps: number | null): void => app.scene.setVolumeSteps(steps),
      setCloudCount: (count: number | null): void => app.scene.setCloudCount(count),
      volumeOverrides: () => app.scene.volumeOverrides(),
      setReferenceMode: (enabled: boolean): void => app.scene.setVolumeReferenceMode(enabled === true),
      resetHistory: (): void => app.scene.resetVolumeHistory('explicit'),
      /**
       * Advances presentation only: it suspends nothing in the simulation and writes no sim state.
       * The convergence capture calls this with a frozen tick and alpha so the only inputs that
       * move are the history delta and the jitter phase.
       */
      renderFrozen: (tick: number, alpha: number): void => {
        app.scene.update(tick, app.renderState()?.current ?? null, alpha);
      },
    },
  };

    // Name the last phase, let it paint, then start. The first submitted frame is what ends the veil,
    // so the phase that covers shader compilation and the first draw stays on screen until then.
    boundary.setStage(SKYRIVER_LOADING_STAGE.warmingFirstFrame);
    void boundary
      .flush()
      .then(() => app.start())
      .catch((error: unknown) => {
        console.error('[skyriver] start failed', error);
        boundary.markError(error);
      });

    return app;
  } catch (error) {
    boundary.markError(error);
    throw error;
  }
}

/**
 * Boots the demo into #app.
 *
 * The app handle is published on `window.__skyriver` because every A3/A5/A6 measurement is taken from
 * a real browser against the built bundle, and the probe needs the same numbers the HUD shows.
 */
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

    // The snapshot check is the first real phase. Name it and let it paint BEFORE the work starts.
    boundary.setStage(SKYRIVER_LOADING_STAGE.verifyingSnapshot);
    await boundary.flush();

    const initialBootDecision = resolveInitialTier(new URLSearchParams(window.location.search));
    const mediaBootSize: SignMediaAtlasSize =
      initialBootDecision.tier === SkyriverQualityTier.Low
        ? 1024
        : 2048;
    configureInitialSignMediaSize(mediaBootSize);

    let prepResult: Awaited<ReturnType<typeof prepareBrowserCitySnapshot>> | null = null;
    let prepEnd = performance.now();
    try {
      const cityPreparation = prepareBrowserCitySnapshot();
      const mediaPreparation = prepareSignMediaAtlas(mediaBootSize);
      prepResult = await cityPreparation;
      await mediaPreparation;
      prepEnd = performance.now();
    } catch (prepError) {
      console.warn('[skyriver] prepareBrowserCitySnapshot fallback', prepError);
      await prepareSignMediaAtlas(mediaBootSize);
    }

    // Raising the skyline is synchronous and long, so its label is painted first for the same reason.
    boundary.setStage(SKYRIVER_LOADING_STAGE.raisingSkyline);
    await boundary.flush();

    bootWithBoundary(root, boundary, initialBootDecision);
    const appPublishMs = performance.now();

    if (prepResult !== null) {
      const diagnostic: SkyriverColdStartDiagnostic = {
        ...prepResult,
        preparationEndMs: prepEnd,
        appPublishMs,
        derivationCompleteMs: appPublishMs,
      };

      (window as unknown as { __skyriverColdStart?: SkyriverColdStartDiagnostic }).__skyriverColdStart = Object.freeze(diagnostic);
    }
  }
}
