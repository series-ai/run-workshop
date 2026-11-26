import type { ShowcaseState } from '../sim/showcase';
import type { AttractionState } from '../sim/attractions';
import type { SyncplayRunnerStatus } from '@series-inc/rundot-syncplay/browser';
import { lerp, lerpAngle, quatNlerp, type Quat, type Vec3 } from '../sim/math';
import { isShell, type YardPhysicsBody3D } from '../sim/physics';
import type { BuggyWheelState, ContraptionState, Impact, YardBody, YardState, YardStats, ToolFeedback } from '../sim/state';
import { TANK_SPEC } from '../sim/constants';
import type { SoundMotion } from '../audio/cues';
import { beginPhase, endPhase, perfActive, perfCount } from '../perf/recorder';
import { resolveUseTarget, type UseTarget } from '../sim/useTarget';
import type { PaintMark } from '../sim/state';

export interface RenderPose {
  readonly teleportCounter?: number;
  readonly dims?: YardBody['dims'];
  readonly position: Vec3;
  readonly rotation: Quat;
}

export interface PlayerRenderPose {
  readonly controlEpoch?: number | null;
  readonly portalTeleports?: number;
  readonly slot: number;
  readonly position: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly fuel: number;
  readonly activeTool: string;
  readonly jetpackActive: boolean;
  readonly grabbing: string | null;
  readonly ridingVehicle: boolean;
  readonly feedback: ToolFeedback | null;
  readonly soundPosition?: Vec3;
  readonly grounded?: boolean;
  readonly velocity?: Vec3;
}

export interface YardRender {
  readonly showcase?: ShowcaseState;
  readonly useTarget?: UseTarget | null;
  readonly paint?: readonly PaintMark[];
  readonly portalStraddlers?: YardState['world']['portalStraddlers'];
  readonly attractions: AttractionState;
  /** Native motion for audio. Interpolation does not change these tick samples. */
  readonly soundMotions?: ReadonlyMap<string, SoundMotion>;
  readonly buggyWheels?: readonly BuggyWheelState[];
  readonly frame: number;
  readonly bodies: readonly YardBody[];
  readonly poses: ReadonlyMap<string, RenderPose>;
  readonly players: readonly PlayerRenderPose[];
  readonly localSlot: number;
  readonly stats: YardStats;
  readonly contraptions: ContraptionState;
  /** Hard contacts of the last few ticks (sim/impacts.ts): hit sounds and hit effects. */
  readonly impacts: readonly Impact[];
  readonly floating: number;
}

interface CachedBodyRender {
  readonly dims?: YardBody['dims'];
  readonly pose: RenderPose;
  readonly soundDry: SoundMotion;
  readonly soundWet: SoundMotion;
}
const BODY_RENDER_CACHE = new WeakMap<YardPhysicsBody3D, CachedBodyRender>();
const BODY_DIMS_CACHE = new WeakMap<readonly YardBody[], ReadonlyMap<string, YardBody['dims']>>();

function sameDims(a?: YardBody['dims'], b?: YardBody['dims']): boolean {
  return a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.z === b.z);
}

function bodyDimsMap(bodies: readonly YardBody[]): ReadonlyMap<string, YardBody['dims']> {
  const cached = BODY_DIMS_CACHE.get(bodies);
  if (cached) return cached;
  const map = new Map<string, YardBody['dims']>();
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i]!;
    map.set(body.id, body.dims);
  }
  BODY_DIMS_CACHE.set(bodies, map);
  return map;
}

function cachedBodyRender(physics: YardPhysicsBody3D, dims?: YardBody['dims']): CachedBodyRender {
  const cached = BODY_RENDER_CACHE.get(physics);
  if (cached && sameDims(cached.dims, dims)) return cached;
  const position: Vec3 = [physics.x, physics.y, physics.z];
  const velocity: Vec3 = [physics.vx, physics.vy, physics.vz];
  const rotation: Quat = physics.orientation
    ? [physics.orientation.x, physics.orientation.y, physics.orientation.z, physics.orientation.w]
    : [0, 0, 0, 1];
  const entry: CachedBodyRender = {
    dims,
    pose: { teleportCounter: physics.teleportCounter, dims, position, rotation },
    soundDry: { position, velocity, submerged: false },
    soundWet: { position, velocity, submerged: true },
  };
  BODY_RENDER_CACHE.set(physics, entry);
  return entry;
}

export function projectYard(state: YardState, context: { readonly localSlot: number; readonly status: SyncplayRunnerStatus }): YardRender {
  const phaseStart = beginPhase('render.project');
  const poses = new Map<string, RenderPose>();
  const soundMotions = new Map<string, SoundMotion>();
  const dimsById = bodyDimsMap(state.bodies);
  const submergedBodyIds = new Set<string>();
  if (state.world.fluidInteractions) {
    for (const interaction of state.world.fluidInteractions) {
      if (interaction.submergedVolume > 1e-4) {
        submergedBodyIds.add(interaction.bodyId);
      }
    }
  }

  let floating = 0;
  for (const physics of state.world.bodies) {
    if (isShell(physics.id)) continue;
    const cached = cachedBodyRender(physics, dimsById.get(physics.id));
    const submerged = submergedBodyIds.has(physics.id);
    poses.set(physics.id, cached.pose);
    soundMotions.set(physics.id, submerged ? cached.soundWet : cached.soundDry);
    const isSubmerged = submergedBodyIds.size > 0
      ? submerged
      : (physics.kind === 'dynamic' && physics.y < TANK_SPEC.surfaceY + 0.3 && physics.y > TANK_SPEC.bottomY
        && Math.abs(physics.x - TANK_SPEC.center[0]) < TANK_SPEC.innerSize[0] * 0.5
        && Math.abs(physics.z - TANK_SPEC.center[2]) < TANK_SPEC.innerSize[2] * 0.5);
    if (isSubmerged) {
      floating += 1;
    }
  }

  const players: PlayerRenderPose[] = state.players.filter((p) => p.active).map((p) => ({
    slot: p.slot,
    controlEpoch: p.controlEpoch,
    portalTeleports: p.portalTeleports,
    position: [p.x, p.y, p.z],
    soundPosition: [p.x, p.y, p.z],
    yaw: p.yaw,
    pitch: p.pitch,
    fuel: p.fuel,
    activeTool: p.activeTool,
    jetpackActive: p.jetpackActive,
    grabbing: p.grab?.bodyId ?? null,
    ridingVehicle: Boolean(p.ridingVehicle),
    feedback: p.feedback,
    grounded: p.grounded,
    velocity: [p.vx, p.vy, p.vz],
  }));

  const localPlayer = state.players.find((player) => player.slot === context.localSlot);
  const render: YardRender = {
    useTarget: localPlayer ? resolveUseTarget(localPlayer, state.players, poses.get('vehicle-chassis')?.position, state.contraptions, state.frame + 1) : null,
    paint: state.paint,
    showcase: state.showcase,
    soundMotions,
    portalStraddlers: state.world.portalStraddlers,
    frame: state.frame,
    buggyWheels: state.buggyWheels,
    bodies: state.bodies,
    poses,
    players,
    localSlot: context.localSlot,
    stats: state.stats,
    contraptions: state.contraptions,
    impacts: state.impacts,
    attractions: state.attractions,
    floating,
  };
  endPhase('render.project', phaseStart);
  return render;
}

export function interpolateYard(previous: YardRender, current: YardRender, alpha: number): YardRender {
  const phaseStart = beginPhase('render.interpolate');
  if (perfActive()) perfCount('render.interpolations', 1);
  if (alpha === 1) {
    endPhase('render.interpolate', phaseStart);
    return current;
  }
  let poses: Map<string, RenderPose> | null = null;
  for (const [id, pose] of current.poses) {
    const before = previous.poses.get(id);
    if (!before || before === pose || before.teleportCounter !== pose.teleportCounter
      || !sameDims(before.dims, pose.dims)
      || (before.position[0] === pose.position[0] && before.position[1] === pose.position[1] && before.position[2] === pose.position[2]
        && before.rotation[0] === pose.rotation[0] && before.rotation[1] === pose.rotation[1]
        && before.rotation[2] === pose.rotation[2] && before.rotation[3] === pose.rotation[3])) {
      continue;
    }
    if (!poses) poses = new Map(current.poses);
    poses.set(id, {
      position: [
        lerp(before.position[0], pose.position[0], alpha),
        lerp(before.position[1], pose.position[1], alpha),
        lerp(before.position[2], pose.position[2], alpha),
      ],
      rotation: quatNlerp(before.rotation, pose.rotation, alpha),
      teleportCounter: pose.teleportCounter,
      dims: pose.dims,
    });
  }
  const players = current.players.map((curr) => {
    const prev = previous.players?.find((p) => p.slot === curr.slot);
    if (!prev || prev.controlEpoch !== curr.controlEpoch || prev.portalTeleports !== curr.portalTeleports) return curr;
    return {
      ...curr,
      position: [
        lerp(prev.position[0], curr.position[0], alpha),
        lerp(prev.position[1], curr.position[1], alpha),
        lerp(prev.position[2], curr.position[2], alpha),
      ] as Vec3,
      yaw: lerpAngle(prev.yaw, curr.yaw, alpha),
      pitch: lerpAngle(prev.pitch, curr.pitch, alpha),
      fuel: lerp(prev.fuel, curr.fuel, alpha),
    };
  });
  const buggyWheels = current.buggyWheels?.map((wheel, index) => {
    const before = previous.buggyWheels?.[index];
    return before ? {
      ...wheel,
      compression: lerp(before.compression, wheel.compression, alpha),
      steerAngleTurns: lerp(before.steerAngleTurns, wheel.steerAngleTurns, alpha),
      spinTurns: lerp(before.spinTurns, wheel.spinTurns, alpha),
    } : wheel;
  });
  const render = { ...current, poses: poses ?? current.poses, players, buggyWheels };
  endPhase('render.interpolate', phaseStart);
  return render;
}
