import {
  createGameByteSection, meters, metersPerSecond, vec3,
  type PhysicsBodyHandle3D, type PhysicsCheckpoint3D, type PhysicsFluidInteraction3D, type PhysicsLatestOutputs3D,
} from '@series-inc/rundot-syncplay/physics/3d';
import type { KinetixSeatState } from '@series-inc/rundot-syncplay/core/runtime';
import { onTestFinished } from 'vitest';
import { perfCount } from '../perf/recorder';
import { yardGameCodec } from './codec';
import { PLAYER_EYE_OFFSET, TICK_RATE } from './constants';
import { pruneSplinterTimers, syncCratePieceOrder } from './cratePieceBudget';
import type { YardInput } from './input';
import type { Vec3 } from './math';
import {
  physicsBodyHandle, physicsBodyIds, readCheckpointWorld, setBodyNames,
  type OpenYardPhysicsWorld, type YardPhysicsBody3D, type YardPhysicsWorldState,
} from './physics';
import { createInitialYard } from './presets';
import type { PlayerState, YardGameState, YardState } from './state';
import { stepYard } from './step';
import { lookAlong } from './testAim.test-support';

export interface FixtureCheckpoint {
  readonly state: YardState;
  readonly physics: PhysicsCheckpoint3D;
}

export interface FixtureSnapshot {
  readonly frame: number;
  readonly game: readonly Uint8Array[];
  readonly physics: Uint8Array;
}

export type FixtureInput = YardInput & { readonly testEye?: Vec3 };

/** Places a fixture player and sets the same look angles sent by a real player. */
export function aimFrom(eye: Vec3, direction: Vec3): Pick<YardInput, 'yaw' | 'pitch'> & { readonly testEye: Vec3 } {
  return { testEye: eye, ...lookAlong(direction) };
}

function gameState({ world, ...game }: YardState): YardGameState {
  return { ...game, bodyIds: world.bodyIds };
}

/** Standalone solver fixture for tests that edit the yard outside a tick. */
export class YardFixture {
  readonly physics: ReturnType<typeof createInitialYard>['physics'];
  state: YardState;

  constructor(playerCount: number) {
    const { physics, game: { bodyIds: _bodyIds, ...game } } = createInitialYard(playerCount);
    this.physics = physics;
    this.state = { ...game, world: readWorldState(physics) };
  }

  step(inputs: readonly FixtureInput[], seats: readonly KinetixSeatState[] = []): YardState {
    const controls = inputs.map(({ testEye, ...input }, slot) => {
      if (testEye) this.placeEye(testEye, slot);
      return input;
    });
    const { game: { bodyIds: _bodyIds, ...game } } = stepYard(this.physics, gameState(this.state), controls, seats);
    const latest = this.physics.world.latest();
    this.state = { ...game, world: readWorldState(this.physics, latest.fluidInteractions, latest) };
    perfCount('sim.bodyCount', this.state.world.bodies.length);
    return this.state;
  }

  placeEye([x, y, z]: Vec3, slot = 0): void {
    patchPlayer(this, { x, y: y - PLAYER_EYE_OFFSET, z, vx: 0, vy: 0, vz: 0 }, slot);
  }

  edit(change: (physics: YardFixture['physics']) => void): void {
    change(this.physics);
    this.state = {
      ...this.state,
      world: { ...readWorldState(this.physics), fluidInteractions: this.state.world.fluidInteractions },
    };
  }

  save(): FixtureCheckpoint {
    return { state: this.state, physics: this.physics.world.captureCheckpoint() };
  }

  restore(save: FixtureCheckpoint): void {
    this.physics.world.restoreCheckpoint(save.physics);
    setBodyNames(this.physics, save.state.world.bodyIds);
    this.state = save.state;
  }

  release(save: FixtureCheckpoint): void {
    this.physics.world.releaseCheckpoint(save.physics);
  }

  snapshot(save: FixtureCheckpoint): FixtureSnapshot {
    return {
      frame: save.state.frame,
      game: fixtureGameBytes(save.state),
      physics: this.physics.world.serializeCheckpoint(save.physics),
    };
  }

  importSnapshot(snapshot: FixtureSnapshot): FixtureCheckpoint {
    const { world, waterFluidId } = this.physics;
    const { bodyIds, ...game } = decodeFixtureGame(snapshot.frame, snapshot.game);
    const physics = world.importCheckpoint(snapshot.physics);
    try {
      const view = readCheckpointWorld({
        latest: () => world.checkpointLatest(physics),
        writeBodyMotionInto: (...args) => world.writeCheckpointBodyMotionInto(physics, ...args),
      }, bodyIds, waterFluidId);
      return { state: { ...game, world: view }, physics };
    } catch (error) {
      world.releaseCheckpoint(physics);
      throw error;
    }
  }

  restoreSnapshot(snapshot: FixtureSnapshot): void {
    const save = this.importSnapshot(snapshot);
    try { this.restore(save); }
    finally { this.release(save); }
  }

  commitment(save: FixtureCheckpoint): readonly [bigint, ...Uint8Array[]] {
    return [this.physics.world.digestCheckpoint(save.physics), ...fixtureGameBytes(save.state)];
  }

  dispose(): void {
    this.physics.world.dispose();
  }
}

export function fixtureGameBytes(state: YardState): readonly Uint8Array[] {
  return yardGameCodec.encode(gameState(state)).map((part) => part instanceof Uint8Array ? part : part.copyBytes());
}

export function decodeFixtureGame(frame: number, bytes: readonly Uint8Array[]) {
  return yardGameCodec.decode(frame, bytes.map(createGameByteSection));
}

export function readWorldState(
  open: OpenYardPhysicsWorld,
  fluidInteractions: readonly PhysicsFluidInteraction3D[] = [],
  stepOutputs?: Pick<PhysicsLatestOutputs3D, 'portalStraddlers'>,
): YardPhysicsWorldState {
  return readCheckpointWorld({
    latest: () => ({ portalStraddlers: (stepOutputs ?? open.world.latest()).portalStraddlers, fluidInteractions }),
    writeBodyMotionInto: (...args) => ({ ...open.world.writeBodyMotionInto(...args), frame: open.world.info().frame }),
  }, physicsBodyIds(open), open.waterFluidId);
}

export function replacePhysicsPose(
  open: OpenYardPhysicsWorld,
  id: string,
  pose: Partial<Pick<YardPhysicsBody3D, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>>,
): void {
  const handle = physicsBodyHandle(open, id);
  const body = open.world.readMotion(handle);
  open.world.setBodyTransform(handle, {
    position: vec3(meters, pose.x ?? body.position.x, pose.y ?? body.position.y, pose.z ?? body.position.z),
    orientation: body.orientation,
  });
  open.world.setLinearVelocity(handle, {
    x: pose.vx === undefined ? body.linearVelocity.x : metersPerSecond(pose.vx * TICK_RATE),
    y: pose.vy === undefined ? body.linearVelocity.y : metersPerSecond(pose.vy * TICK_RATE),
    z: pose.vz === undefined ? body.linearVelocity.z : metersPerSecond(pose.vz * TICK_RATE),
  });
  open.world.wakeBody(handle);
}

/**
 * A live body as a replace input that keeps its named material. A read body also
 * carries the resolved coefficients; passed back as they are, they would turn
 * the body into an inline-material body, and its contacts would lose the name.
 */
export function readBodyInput(open: OpenYardPhysicsWorld, handle: PhysicsBodyHandle3D) {
  const { friction: _friction, restitution: _restitution, rollingResistance: _rolling, materialSource, ...rest } = open.world.readBody(handle);
  if (materialSource.kind !== 'named') throw new Error(`WRECK_YARD_BODY_MATERIAL_NOT_NAMED: ${rest.key ?? String(rest.id)}`);
  return { ...rest, material: materialSource.material };
}

/** A live fixture that is disposed when the current test ends. */
export function testSim(playerCount = 1): YardFixture {
  const fixture = new YardFixture(playerCount);
  onTestFinished(() => fixture.dispose());
  return fixture;
}

/** The state at frame 0, for tests that only read spawn data. */
export function initialState(playerCount = 1): YardState {
  const fixture = new YardFixture(playerCount);
  try { return fixture.state; }
  finally { fixture.dispose(); }
}

export function patchState(sim: YardFixture, change: (state: YardState) => YardState): void {
  const previous = sim.state;
  const next = change(previous);
  if (next.bodies !== previous.bodies && next.cratePieceOrder === previous.cratePieceOrder) {
    const { cratePieceOrder: _prevOrder, splinterTimers: _prevTimers, ...rest } = next;
    const cratePieceOrder = syncCratePieceOrder(next.cratePieceOrder, next.bodies);
    const splinterTimers = pruneSplinterTimers(next.splinterTimers, next.bodies);
    sim.state = {
      ...rest,
      ...(cratePieceOrder === undefined ? {} : { cratePieceOrder }),
      ...(splinterTimers === undefined ? {} : { splinterTimers }),
    };
    return;
  }
  sim.state = next;
}

export function patchPlayer(sim: YardFixture, patch: Partial<PlayerState>, slot = 0): void {
  patchState(sim, (state) => ({ ...state, players: state.players.map((player, index) => (index === slot ? { ...player, ...patch } : player)) }));
}
