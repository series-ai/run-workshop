/**
 * Shared, GL-free light handover math for CPU traffic and GPU impostors.
 * Distances are metres from the camera. Presence is the active population share, 0..1.
 */
export const IMPOSTOR_LIGHT_HANDOVER_BAND_M = Object.freeze([1080, 1300] as const);
export const IMPOSTOR_FAR_FALLOFF_BAND_M = Object.freeze([2500, 6500] as const);
export const IMPOSTOR_SUPPORT_TAPER_BAND = Object.freeze([0.65, 1] as const);
export const CPU_LIGHT_HANDOVER_BLEND_PRESENCE = 0.5;
export const HULL_DRAW_FADE_START_M = IMPOSTOR_LIGHT_HANDOVER_BAND_M[0];
/** Start the hull dissolve before the light handover. Keep at least 85 percent distance scale. */
export const HULL_DISSOLVE_START_M = 750;
export const HULL_DISSOLVE_FLOOR_SCALE = 0.85;
export const HULL_DRAW_DISTANCE_M = IMPOSTOR_LIGHT_HANDOVER_BAND_M[1];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Share of impostor light at this distance and active population presence. */
export function impostorLightHandoverAlpha(distanceM: number, presence: number): number {
  const [startM, endM] = IMPOSTOR_LIGHT_HANDOVER_BAND_M;
  return clamp01(presence) * smoothstep(startM, endM, distanceM);
}

/** Complementary share retained by CPU traffic lights. */
export function cpuLightHandoverAlpha(distanceM: number, presence: number): number {
  return 1 - impostorLightHandoverAlpha(distanceM, presence);
}

/** Hull LOD uses the same 220 m distance band as the full-presence light handover. */
export function hullLodAlpha(distanceM: number): number {
  return 1 - smoothstep(HULL_DRAW_FADE_START_M, HULL_DRAW_DISTANCE_M, distanceM);
}

/**
 * Zero presence stays hidden.
 * The intended full-coverage floor is 0.5 CSS pixels.
 * Positive presence is opaque at that floor and above it.
 * Coverage rises smoothly from 0.125 to 0.5 CSS pixels. Distance does not set coverage.
 * This extent is a box bound, not a silhouette measurement.
 * The near-plane extent sentinel is 6. It is not the coverage floor.
 */
export function trafficHullVisibility(
  _distanceM: number,
  lifecyclePresence: number,
  projectedExtentCssPx = 0,
): number {
  const presence = clamp01(lifecyclePresence);
  if (presence <= 0) return 0;
  return smoothstep(0.125, 0.5, projectedExtentCssPx);
}

/** Keeps the low-tier far fade at zero presence, then adopts the hull LOD cap by threshold. */
export function cpuLightVisibilityAlpha(
  distanceM: number,
  presence: number,
  legacyFarAlpha: number,
): number {
  const activePresence = clamp01(presence);
  const legacy = clamp01(legacyFarAlpha);
  if (activePresence === 0) return legacy;

  const complementary = cpuLightHandoverAlpha(distanceM, activePresence);
  const capped = Math.min(complementary, hullLodAlpha(distanceM));
  const blend = smoothstep(0, CPU_LIGHT_HANDOVER_BLEND_PRESENCE, activePresence);
  const transitioning = legacy * (1 - blend) + capped * blend;
  return Math.min(complementary, transitioning);
}

/** Smooth far-light brightness multiplier. It reaches zero by the end of the falloff band. */
export function farImpostorBrightness(distanceM: number): number {
  const [startM, endM] = IMPOSTOR_FAR_FALLOFF_BAND_M;
  return 1 - smoothstep(startM, endM, distanceM);
}

/** Analytic fragment support. It reaches zero at the quad edge to avoid a raster coverage pop. */
export function impostorSupportTaperAlpha(normalizedDistance: number): number {
  const [start, end] = IMPOSTOR_SUPPORT_TAPER_BAND;
  return 1 - smoothstep(start, end, normalizedDistance);
}

export interface SameCarShares {
  hull: number;
  twin: number;
  sum: number;
}

/**
 * Calculates same-car light shares for hull and impostor twin.
 * All shares are numbers from 0 to 1.
 */
export function trafficSameCarShares(
  distanceM: number,
  admitted: boolean,
  projectedExtentCssPx = 0,
  allBehindNear = false,
  outside = false,
  out?: SameCarShares,
): SameCarShares {
  const result = out ?? { hull: 0, twin: 0, sum: 0 };
  if (!admitted || allBehindNear || outside) {
    result.hull = 0;
    result.twin = 0;
    result.sum = 0;
    return result;
  }
  const sum = farImpostorBrightness(distanceM);
  const rawH = trafficHullVisibility(distanceM, 1, projectedExtentCssPx) * hullLodAlpha(distanceM);
  const hull = Math.min(rawH, sum);
  const twin = Math.max(0, sum - hull);
  result.hull = hull;
  result.twin = twin;
  result.sum = sum;
  return result;
}

export interface SameCarLightLod {
  nearAlpha: number;
  impostorAlpha: number;
  totalAlpha: number;
}

/**
 * Evaluates same-vehicle light LOD shares across the hull crossover boundary.
 *
 * The CPU streak batch carries the vehicle's lamps at all distances. Near share
 * fades with the hull (1080–1300 m) and drives the hull bars, instance color,
 * and light trails. Far (impostor) share covers the remaining target brightness
 * so the vehicle's lamps remain continuous without size, peak, or identity pops.
 *
 * Full presence stays 1 through 1080–1300 m, then fades smoothly over 2500–6500 m.
 * Low tier (presence 0) preserves legacy far response pixel-identically.
 *
 * Mutates and returns `out` to prevent per-car allocations during render updates.
 */
export function writeSameCarLightLod(
  distanceM: number,
  presence: number,
  legacyFarAlpha: number,
  out: SameCarLightLod = { nearAlpha: 0, impostorAlpha: 0, totalAlpha: 0 },
): SameCarLightLod {
  const activePresence = clamp01(presence);
  const legacy = clamp01(legacyFarAlpha);
  const blend = smoothstep(0, CPU_LIGHT_HANDOVER_BLEND_PRESENCE, activePresence);
  const farBrightness = farImpostorBrightness(distanceM);
  const target = legacy * (1 - blend) + farBrightness * blend;
  const cpuVis = cpuLightVisibilityAlpha(distanceM, activePresence, legacy);
  const near = Math.max(0, Math.min(target, cpuVis));
  const far = Math.max(0, target - near);
  out.nearAlpha = near;
  out.impostorAlpha = far;
  out.totalAlpha = target;
  return out;
}

/** Standard impostor tier crossfade duration in seconds. */
export const IMPOSTOR_TIER_FADE_S = 1.2;

/** Computes transition progress 0..1 from change time, duration, and whether settled. */
export function computeTierProgress(
  t: number,
  changeT: number,
  settled: boolean,
  durationS = IMPOSTOR_TIER_FADE_S,
): number {
  if (settled) return 1;
  if (durationS <= 0) return 1;
  return clamp01((t - changeT) / durationS);
}

/** Computes continuous CPU presence share across tier crossfades. */
export function computeTierPresence(
  fromPresence: number,
  targetPresence: number,
  k: number,
): number {
  return clamp01(fromPresence * (1 - k) + targetPresence * k);
}

/** Evaluates the effective alpha of a single impostor instance. */
export function computeInstanceAlpha(
  fromAlpha: number,
  instanceIndex: number,
  targetCount: number,
  k: number,
): number {
  const toAlpha = instanceIndex < targetCount ? 1 : 0;
  return clamp01(fromAlpha * (1 - k) + toAlpha * k);
}

/** Computes the drawn instance count during transition (retaining fading instances). */
export function computeDrawnInstanceCount(
  k: number,
  previousDrawn: number,
  targetCount: number,
): number {
  return k >= 1 ? targetCount : Math.max(previousDrawn, targetCount);
}

/**
 * One quality step's independent targets. `webCount` web rows are present: the first rows of the web
 * block. `tourCount` tour rows are present: the first rows of the tour block. Row order never changes.
 * Only the two counts change between steps.
 */
export interface ImpostorStepTarget {
  readonly webCount: number;
  readonly tourCount: number;
}

/**
 * Presence of one independent row. `row` counts from the first web row. Rows below `webCohortCount`
 * are web rows, present below `target.webCount`. The other rows are tour rows, present when their
 * index inside the tour block is below `target.tourCount`. The vertex shader in traffic.ts evaluates
 * the same rule on the GPU (`rowPresent` in IMPOSTOR_VERTEX).
 */
export function impostorRowPresent(row: number, webCohortCount: number, target: ImpostorStepTarget): boolean {
  return row < webCohortCount ? row < target.webCount : row - webCohortCount < target.tourCount;
}

/**
 * Number of rows the draw must cover so that every present row is drawn. The tour block follows the
 * web block, so any present tour row makes the whole web block part of the draw.
 */
export function impostorDrawnBound(webCohortCount: number, target: ImpostorStepTarget): number {
  return target.tourCount > 0 ? webCohortCount + target.tourCount : target.webCount;
}

/** The single-number target: the first `count` rows, web rows first. */
export function impostorPrefixTarget(count: number, webCohortCount: number): ImpostorStepTarget {
  const rows = Math.max(0, Math.floor(count));
  return { webCount: Math.min(rows, webCohortCount), tourCount: Math.max(0, rows - webCohortCount) };
}

export function sameImpostorStepTarget(a: ImpostorStepTarget, b: ImpostorStepTarget): boolean {
  return a.webCount === b.webCount && a.tourCount === b.tourCount;
}

/** Shader-equivalent alpha of one row for a fade progress `k` (0..1). */
export function computeImpostorStepAlpha(
  fromAlpha: number,
  row: number,
  webCohortCount: number,
  target: ImpostorStepTarget,
  k: number,
): number {
  const toAlpha = impostorRowPresent(row, webCohortCount, target) ? 1 : 0;
  return clamp01(fromAlpha * (1 - k) + toAlpha * k);
}

/** Captures current instance alpha into the preallocated fromAlpha buffer on retarget. */
export function captureImpostorStepAlpha(
  fromAlpha: Float32Array,
  k: number,
  webCohortCount: number,
  previousTarget: ImpostorStepTarget,
  activeCount: number,
): void {
  const boundedCount = Math.min(fromAlpha.length, Math.max(0, activeCount));
  for (let i = 0; i < boundedCount; i += 1) {
    const toAlpha = impostorRowPresent(i, webCohortCount, previousTarget) ? 1 : 0;
    fromAlpha[i] = clamp01(fromAlpha[i]! * (1 - k) + toAlpha * k);
  }
  // Inactive entries must start at zero when the population grows again.
  fromAlpha.fill(0, boundedCount);
}

/** Single-number form of captureImpostorStepAlpha: the first `previousTarget` rows are present. */
export function captureImpostorFromAlpha(
  fromAlpha: Float32Array,
  k: number,
  previousTarget: number,
  activeCount: number,
): void {
  captureImpostorStepAlpha(fromAlpha, k, 0, impostorPrefixTarget(previousTarget, 0), activeCount);
}

function validateStepTarget(next: ImpostorStepTarget, webCohortCount: number, capacity: number): void {
  if (!Number.isInteger(next.webCount) || next.webCount < 0 || next.webCount > webCohortCount
    || !Number.isInteger(next.tourCount) || next.tourCount < 0 || next.tourCount > capacity - webCohortCount) {
    throw new Error(`SKYRIVER_IMPOSTOR_STEP_TARGET_INVALID:${next.webCount}:${next.tourCount}`);
  }
}

function presenceOfTarget(target: ImpostorStepTarget): number {
  return target.webCount + target.tourCount > 0 ? 1 : 0;
}

export interface ImpostorTierTransitionState {
  /** Rows present in the current target: web rows plus tour rows. */
  targetCount: number;
  /** The current target. Its rows keep alpha 1 once the fade ends. */
  readonly target: ImpostorStepTarget;
  fromPresence: number;
  targetPresence: number;
  changeT: number;
  settled: boolean;
  drawnCount: number;
  presence: number;
  k: number;
}

export interface ImpostorTierTransition extends ImpostorTierTransitionState {
  fromAlpha: Float32Array;
  /** Single-number target: the first `newTargetCount` rows, web rows first. */
  retarget(t: number, newTargetCount: number): boolean;
  /** Two-cohort target of one quality step. Throws when a count leaves the block sizes. */
  retargetStep(t: number, next: ImpostorStepTarget): boolean;
  evaluate(t: number): ImpostorTierTransitionState;
  instanceAlpha(i: number): number;
}

/**
 * Creates a continuous tier transition tracker for GPU impostors over `capacity` rows. The first
 * `webCohortCount` rows are web rows and the rest are tour rows (see impostorRowPresent). A single
 * number always means the first that many rows, web rows first.
 */
export function createImpostorTierTransition(
  capacity: number,
  initialTarget = 0,
  fadeDurationS = IMPOSTOR_TIER_FADE_S,
  preallocatedFromAlpha?: Float32Array,
  webCohortCount = 0,
): ImpostorTierTransition {
  const fromAlpha = preallocatedFromAlpha ?? new Float32Array(capacity);
  let current: ImpostorStepTarget = impostorPrefixTarget(Math.max(0, Math.min(capacity, Math.floor(initialTarget))), webCohortCount);
  let fromPresence = presenceOfTarget(current);
  let targetPresence = fromPresence;
  let changeT = -1e9;
  let settled = true;
  let drawnCount = impostorDrawnBound(webCohortCount, current);
  let presence = fromPresence;
  let k = 1;

  function retargetStep(t: number, next: ImpostorStepTarget): boolean {
    validateStepTarget(next, webCohortCount, capacity);
    if (sameImpostorStepTarget(next, current)) return false;

    const prevK = settled ? 1 : clamp01((t - changeT) / fadeDurationS);
    const activeCount = Math.min(capacity, Math.max(drawnCount, impostorDrawnBound(webCohortCount, current)));

    captureImpostorStepAlpha(fromAlpha, prevK, webCohortCount, current, activeCount);

    fromPresence = computeTierPresence(fromPresence, targetPresence, prevK);
    targetPresence = presenceOfTarget(next);
    drawnCount = Math.max(drawnCount, impostorDrawnBound(webCohortCount, next));
    current = { webCount: next.webCount, tourCount: next.tourCount };
    changeT = t;
    settled = false;
    k = 0;
    presence = fromPresence;
    return true;
  }

  function retarget(t: number, newTargetCount: number): boolean {
    const rows = Math.max(0, Math.min(capacity, Math.floor(newTargetCount)));
    return retargetStep(t, impostorPrefixTarget(rows, webCohortCount));
  }

  function evaluate(t: number): ImpostorTierTransitionState {
    if (settled) {
      k = 1;
      presence = targetPresence;
      drawnCount = impostorDrawnBound(webCohortCount, current);
      return tracker;
    }
    k = clamp01((t - changeT) / fadeDurationS);
    if (k >= 1) {
      settled = true;
      k = 1;
      presence = targetPresence;
      drawnCount = impostorDrawnBound(webCohortCount, current);
    } else {
      presence = computeTierPresence(fromPresence, targetPresence, k);
      drawnCount = Math.max(drawnCount, impostorDrawnBound(webCohortCount, current));
    }
    return tracker;
  }

  function instanceAlpha(i: number): number {
    if (i < 0 || i >= capacity) return 0;
    return computeImpostorStepAlpha(fromAlpha[i]!, i, webCohortCount, current, k);
  }

  const tracker: ImpostorTierTransition = {
    fromAlpha,
    get targetCount() { return current.webCount + current.tourCount; },
    get target() { return current; },
    get fromPresence() { return fromPresence; },
    get targetPresence() { return targetPresence; },
    get changeT() { return changeT; },
    get settled() { return settled; },
    get drawnCount() { return drawnCount; },
    get presence() { return presence; },
    get k() { return k; },
    retarget,
    retargetStep,
    evaluate,
    instanceAlpha,
  };
  return tracker;
}
