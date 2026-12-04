import {
  createLocalPrediction3D,
  type LocalPose3D,
  type LocalPredictionView3D,
} from '@series-inc/rundot-syncplay';
import type { PhysicsQueryView3D } from '@series-inc/rundot-syncplay/physics/3d';
import type { YardRender } from '../render/presentation';
import { FLOOR_Y, PLAYER_RADIUS, TICK_RATE } from '../sim/constants';
import { ANGLE_SCALE, LOOK_PITCH_LIMIT, TOOL, type Tool, type YardInput } from '../sim/input';
import { clamp, lerp } from '../sim/math';
import { stepPlayerFootMotion } from '../sim/movement';
import type { PlayerTool, YardState } from '../sim/state';

const TICK_MS = 1000 / TICK_RATE;
const MAX_CATCHUP_SEGMENT_TICKS = 3;
const LOCAL_SNAP_DISTANCE = 2.0;
/** Exponential decay rate (1/s) for presentation-only reconciliation offsets (~55ms time constant). */
const LOCAL_CORRECTION_DECAY_RATE = 18;

const TOOL_BY_CODE: Readonly<Record<Tool, PlayerTool>> = {
  [TOOL.hand]: 'gravity',
  [TOOL.torch]: 'torch',
  [TOOL.none]: 'gravity',
  [TOOL.hammer]: 'hammer',
  [TOOL.spray]: 'spray',
};

/**
 * Plain-object local prediction state replayed over unconfirmed local inputs in
 * `predictionMode: 'local-only'`. Authoritative physics steps strictly on confirmed
 * frames (zero full-world rollbacks), while local movement, jetpack, look, and tool
 * switching remain 0-latency against Syncplay's read-only `PhysicsQueryView3D`.
 */
export interface YardLocalPose extends LocalPose3D {
  readonly yaw: number;
  readonly pitch: number;
  readonly grounded: boolean;
  readonly fuel: number;
  readonly jetpackActive: boolean;
  readonly activeTool: PlayerTool;
  readonly ridingVehicle: boolean;
  readonly portalTeleports: number;
}

const NEUTRAL_LOCAL_POSE: YardLocalPose = {
  x: 0,
  y: FLOOR_Y + PLAYER_RADIUS,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  yaw: 0,
  pitch: 0,
  grounded: true,
  fuel: 100,
  jetpackActive: false,
  activeTool: 'gravity',
  ridingVehicle: false,
  portalTeleports: 0,
};

export function extractYardLocalBase(confirmed: Readonly<Pick<YardState, 'players'>>, localSlot: number): YardLocalPose {
  const player = confirmed.players.find((candidate) => candidate.slot === localSlot);
  if (!player) return NEUTRAL_LOCAL_POSE;
  return {
    x: player.x,
    y: player.y,
    z: player.z,
    vx: player.vx,
    vy: player.vy,
    vz: player.vz,
    yaw: player.yaw,
    pitch: player.pitch,
    grounded: player.grounded,
    fuel: player.fuel,
    jetpackActive: player.jetpackActive,
    activeTool: player.activeTool,
    ridingVehicle: Boolean(player.ridingVehicle),
    portalTeleports: player.portalTeleports,
  };
}

export function stepYardLocalPose(
  state: Readonly<YardLocalPose>,
  input: Readonly<YardInput>,
  _tick: number,
  queryWorld?: PhysicsQueryView3D,
): YardLocalPose {
  const yaw = input.yaw / ANGLE_SCALE;
  const pitch = clamp(input.pitch / ANGLE_SCALE, -LOOK_PITCH_LIMIT, LOOK_PITCH_LIMIT);

  // While riding the buggy, keep position anchored to the interpolated chassis so the
  // camera never detaches from the visible vehicle, while still predicting look immediately.
  if (state.ridingVehicle || !queryWorld) {
    return {
      ...state,
      yaw,
      pitch,
      activeTool: state.ridingVehicle ? ('none' as PlayerTool) : TOOL_BY_CODE[input.tool],
    };
  }

  const moved = stepPlayerFootMotion(queryWorld, state, input);
  return {
    x: moved.x,
    y: moved.y,
    z: moved.z,
    vx: moved.vx,
    vy: moved.vy,
    vz: moved.vz,
    yaw: moved.yaw,
    pitch: moved.pitch,
    grounded: moved.grounded,
    fuel: moved.fuel,
    jetpackActive: moved.jetpackActive,
    activeTool: TOOL_BY_CODE[input.tool],
    ridingVehicle: false,
    portalTeleports: (state.portalTeleports + (moved.portalCrossed ? 1 : 0)) >>> 0,
  };
}

export function createYardLocalPrediction() {
  return createLocalPrediction3D<YardState, YardInput, YardLocalPose>({
    extractLocalBase: extractYardLocalBase,
    stepLocal: stepYardLocalPose,
    maxReplayTicks: 8,
    remoteInterpolationTicks: 2,
    // Sub-tick interpolation and frame-rate-independent correction decay are handled by
    // YardLocalSmoother so 60Hz/120Hz displays never stair-step at 30Hz.
    errorDecay: 0,
    snapDistance: LOCAL_SNAP_DISTANCE,
  });
}

/**
 * Presentation-only sub-tick interpolator & frame-rate-independent correction smoother for
 * `predictionMode: 'local-only'`.
 *
 * Syncplay's `createLocalPrediction3D` advances `view.display` on discrete 30Hz simulation ticks
 * while world bodies interpolate at native display refresh (60Hz/120Hz). Without sub-tick
 * interpolation of the local player pose, the camera stair-steps every 2–4 display frames while
 * the world moves continuously (making nearby objects appear to oscillate forward/backward and
 * causing per-frame weapon bob thresholds to flicker at 30Hz).
 */
export class YardLocalSmoother {
  private initialized = false;
  private lastSlot = -1;
  private lastHeadTick = -Infinity;
  private lastPortalTeleports = 0;
  private lastRiding = false;
  private segmentStartMs = 0;
  private segmentDurationMs = TICK_MS;
  private lastNowMs = 0;
  private fromX = 0;
  private fromY = 0;
  private fromZ = 0;
  private toX = 0;
  private toY = 0;
  private toZ = 0;
  private fromFuel = 100;
  private toFuel = 100;
  private corrX = 0;
  private corrY = 0;
  private corrZ = 0;

  reset(): void {
    this.initialized = false;
    this.lastSlot = -1;
    this.lastHeadTick = -Infinity;
    this.lastPortalTeleports = 0;
    this.lastRiding = false;
    this.segmentStartMs = 0;
    this.segmentDurationMs = TICK_MS;
    this.lastNowMs = 0;
    this.corrX = 0;
    this.corrY = 0;
    this.corrZ = 0;
  }

  sample(
    localSlot: number,
    view: Readonly<LocalPredictionView3D<YardLocalPose>>,
    nowMs: number,
  ): YardLocalPose {
    const target = view.display;
    const headTick = view.confirmedThrough + view.pendingCount;
    const riding = target.ridingVehicle;
    const safeNow = Number.isFinite(nowMs) ? nowMs : this.lastNowMs;

    if (
      !this.initialized
      || localSlot !== this.lastSlot
      || riding !== this.lastRiding
      || target.portalTeleports !== this.lastPortalTeleports
      || headTick < this.lastHeadTick
    ) {
      this.snapTo(localSlot, headTick, target, safeNow);
      return target;
    }

    const dtMs = Math.max(0, Math.min(safeNow - this.lastNowMs, 100));
    this.lastNowMs = safeNow;

    // Evaluate the in-progress segment at the current frame timestamp before advancing so
    // back-to-back 60Hz/120Hz frames stay velocity-continuous without freezing or jumping back.
    const prevAlpha = clamp((safeNow - this.segmentStartMs) / this.segmentDurationMs, 0, 1);
    const evalX = lerp(this.fromX, this.toX, prevAlpha);
    const evalY = lerp(this.fromY, this.toY, prevAlpha);
    const evalZ = lerp(this.fromZ, this.toZ, prevAlpha);
    const evalFuel = lerp(this.fromFuel, this.toFuel, prevAlpha);

    if (this.corrX !== 0 || this.corrY !== 0 || this.corrZ !== 0) {
      const keep = Math.exp(-LOCAL_CORRECTION_DECAY_RATE * (dtMs / 1000));
      this.corrX *= keep;
      this.corrY *= keep;
      this.corrZ *= keep;
      if (this.corrX * this.corrX + this.corrY * this.corrY + this.corrZ * this.corrZ < 1e-8) {
        this.corrX = 0;
        this.corrY = 0;
        this.corrZ = 0;
      }
    }

    const renderedX = evalX + this.corrX;
    const renderedY = evalY + this.corrY;
    const renderedZ = evalZ + this.corrZ;
    const jumpDist = Math.hypot(target.x - renderedX, target.y - renderedY, target.z - renderedZ);
    if (jumpDist > LOCAL_SNAP_DISTANCE) {
      this.snapTo(localSlot, headTick, target, safeNow);
      return target;
    }

    if (headTick > this.lastHeadTick) {
      const headDelta = headTick - this.lastHeadTick;
      const nextDurationMs = Math.min(headDelta, MAX_CATCHUP_SEGMENT_TICKS) * TICK_MS;
      const prevStationary = this.fromX === this.toX && this.fromY === this.toY && this.fromZ === this.toZ;
      const overdueMs = Math.max(0, safeNow - (this.segmentStartMs + this.segmentDurationMs));
      this.fromX = evalX;
      this.fromY = evalY;
      this.fromZ = evalZ;
      this.fromFuel = evalFuel;
      this.toX = target.x;
      this.toY = target.y;
      this.toZ = target.z;
      this.toFuel = target.fuel;
      this.segmentDurationMs = nextDurationMs;
      // Credit elapsed frame time when starting from rest or when the previous segment already
      // finished (e.g. exact 60Hz/120Hz cadence, 30Hz pumps, or slight network jitter) so motion
      // responds immediately with zero extra stall frame.
      const carryMs = prevStationary || dtMs >= nextDurationMs
        ? Math.min(dtMs, nextDurationMs)
        : overdueMs > 0
          ? Math.min(overdueMs, dtMs, nextDurationMs)
          : 0;
      this.segmentStartMs = safeNow - carryMs;
      this.lastHeadTick = headTick;
    } else if (
      target.x !== this.toX
      || target.y !== this.toY
      || target.z !== this.toZ
    ) {
      // Same-tick authoritative reconciliation changed the predicted target: anchor the segment
      // directly at `target` and place the remaining gap (`rendered - target`) into `corr` so the
      // camera glides monotonically to `target` with zero overshoot or bounce-back.
      const nextCorrX = renderedX - target.x;
      const nextCorrY = renderedY - target.y;
      const nextCorrZ = renderedZ - target.z;
      if (Math.hypot(nextCorrX, nextCorrY, nextCorrZ) <= LOCAL_SNAP_DISTANCE) {
        this.corrX = nextCorrX;
        this.corrY = nextCorrY;
        this.corrZ = nextCorrZ;
      } else {
        this.corrX = 0;
        this.corrY = 0;
        this.corrZ = 0;
      }
      this.fromX = target.x;
      this.fromY = target.y;
      this.fromZ = target.z;
      this.toX = target.x;
      this.toY = target.y;
      this.toZ = target.z;
      this.fromFuel = evalFuel;
      this.toFuel = target.fuel;
      this.segmentStartMs = safeNow;
      this.segmentDurationMs = TICK_MS;
    }

    const alpha = clamp((safeNow - this.segmentStartMs) / this.segmentDurationMs, 0, 1);
    return {
      ...target,
      x: lerp(this.fromX, this.toX, alpha) + this.corrX,
      y: lerp(this.fromY, this.toY, alpha) + this.corrY,
      z: lerp(this.fromZ, this.toZ, alpha) + this.corrZ,
      fuel: lerp(this.fromFuel, this.toFuel, alpha),
    };
  }

  private snapTo(localSlot: number, headTick: number, target: YardLocalPose, nowMs: number): void {
    this.initialized = true;
    this.lastSlot = localSlot;
    this.lastHeadTick = headTick;
    this.lastPortalTeleports = target.portalTeleports;
    this.lastRiding = target.ridingVehicle;
    this.segmentStartMs = nowMs;
    this.segmentDurationMs = TICK_MS;
    this.lastNowMs = nowMs;
    this.fromX = target.x;
    this.fromY = target.y;
    this.fromZ = target.z;
    this.toX = target.x;
    this.toY = target.y;
    this.toZ = target.z;
    this.fromFuel = target.fuel;
    this.toFuel = target.fuel;
    this.corrX = 0;
    this.corrY = 0;
    this.corrZ = 0;
  }
}

/**
 * Overlays the locally predicted & smoothed player pose onto the confirmed/interpolated
 * `YardRender` for `localSlot`. Leaves all remote players and dynamic bodies untouched.
 */
export function applyYardLocalPrediction(
  render: YardRender,
  localSlot: number,
  view: Readonly<LocalPredictionView3D<YardLocalPose>>,
  smoothedDisplay?: Readonly<YardLocalPose>,
): YardRender {
  const index = render.players.findIndex((player) => player.slot === localSlot);
  if (index === -1) return render;
  const current = render.players[index]!;
  const display = smoothedDisplay ?? view.display;

  const predictedPortalCrossed = display.portalTeleports !== (current.portalTeleports ?? 0);
  const updated = current.ridingVehicle
    ? {
        ...current,
        yaw: display.yaw,
        pitch: display.pitch,
      }
    : {
        ...current,
        position: [display.x, display.y, display.z] as const,
        soundPosition: [display.x, display.y, display.z] as const,
        velocity: [display.vx, display.vy, display.vz] as const,
        yaw: display.yaw,
        pitch: display.pitch,
        grounded: display.grounded,
        fuel: display.fuel,
        jetpackActive: display.jetpackActive,
        activeTool: display.activeTool,
        grabbing: predictedPortalCrossed ? null : current.grabbing,
        portalTeleports: display.portalTeleports,
      };

  const players = render.players.slice();
  players[index] = updated;
  return { ...render, players };
}
