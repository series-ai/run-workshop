import {
  createLocalPrediction3D,
  type LocalPose3D,
  type LocalPredictionView3D,
} from '@series-inc/rundot-syncplay/browser';
import type { PhysicsQueryView3D } from '@series-inc/rundot-syncplay/physics/3d';
import type { YardRender } from '../render/presentation';
import { FLOOR_Y, PLAYER_RADIUS } from '../sim/constants';
import { ANGLE_SCALE, LOOK_PITCH_LIMIT, TOOL, type Tool, type YardInput } from '../sim/input';
import { clamp, lerp } from '../sim/math';
import { stepPlayerFootMotion } from '../sim/movement';
import type { PlayerTool, YardState } from '../sim/state';

const LOCAL_SNAP_DISTANCE = 2.0;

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
    snapDistance: LOCAL_SNAP_DISTANCE,
    shouldSnap: (previous, next) =>
      previous.ridingVehicle !== next.ridingVehicle
      || previous.portalTeleports !== next.portalTeleports,
    interpolateFields: (from, to, alpha) => ({
      fuel: lerp(from.fuel, to.fuel, alpha),
    }),
  });
}

/**
 * Overlays the locally predicted & smoothed player pose (`view.display`) onto the
 * confirmed/interpolated `YardRender` for `localSlot`. Leaves all remote players and
 * dynamic bodies untouched.
 */
export function applyYardLocalPrediction(
  render: YardRender,
  localSlot: number,
  view: Readonly<LocalPredictionView3D<YardLocalPose>>,
): YardRender {
  const index = render.players.findIndex((player) => player.slot === localSlot);
  if (index === -1) return render;
  const current = render.players[index]!;
  const display = view.display;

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
