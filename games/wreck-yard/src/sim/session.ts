import { createPhysicsInstalledRuntimeAdapter3D } from '@series-inc/rundot-syncplay/physics/3d';
import {
  decodeKinetixSessionConfig,
  kinetixRuntimeIdentitiesEqual,
  type KinetixRuntimeIdentity,
  type KinetixRuntimeLease,
  type OwnedKinetixRuntime,
} from '@series-inc/rundot-syncplay/core/runtime';
import type { YardInput } from './input';
import { CHECKPOINT_BUDGET, readCheckpointWorld, setBodyNames } from './physics';
import { createInitialYard } from './presets';
import { stepYard } from './step';
import { yardGameCodec } from './codec';
import { recordAppliedInputs } from '../perf/localInput';
import { beginPhase, endPhase, perfCount } from '../perf/recorder';
import { SESSION_CONFIG_SCHEMA, YARD_RUNTIME_IDENTITY } from './session-config';
import type { YardGameState, YardState } from './state';

export type YardRuntime = OwnedKinetixRuntime<YardGameState, YardInput, unknown, YardState>;

/** Syncplay owns physics checkpoints. The game supplies its state and step. */
export function createYardRuntime(identity: KinetixRuntimeIdentity, sessionConfigBytes: Uint8Array): KinetixRuntimeLease<YardRuntime> {
  if (identity.stateDigestDomain !== YARD_RUNTIME_IDENTITY.stateDigestDomain || !kinetixRuntimeIdentitiesEqual(identity, YARD_RUNTIME_IDENTITY)) {
    throw new Error('WRECK_YARD_RUNTIME_IDENTITY_MISMATCH');
  }
  const { playerCount } = decodeKinetixSessionConfig(SESSION_CONFIG_SCHEMA, sessionConfigBytes);
  if (typeof playerCount !== 'number') throw new Error('WRECK_YARD_SESSION_CONFIG_INVALID');
  const { physics, game: initial } = createInitialYard(playerCount);
  try {
    return createPhysicsInstalledRuntimeAdapter3D<YardGameState, YardInput, never, YardState>({
      identity: YARD_RUNTIME_IDENTITY,
      sessionConfigBytes,
      decodeCommand: () => { throw new Error('WRECK_YARD_COMMAND_UNSUPPORTED'); },
      world: physics.world,
      worldOwnership: 'owned',
      expectedInitialPhysicsDigest: physics.world.digest(),
      checkpointBudget: CHECKPOINT_BUDGET,
      createInitialGameState: () => initial,
      stepGameState: ({ game, inputs, seats }) => {
        setBodyNames(physics, game.bodyIds);
        const start = beginPhase('sim.total');
        try {
          const { game: next } = stepYard(physics, game, inputs, seats);
          recordAppliedInputs(inputs, next.frame);
          perfCount('sim.steps', 1);
          perfCount('sim.bodyCount', next.bodyIds.length);
          return next;
        } finally {
          endPhase('sim.total', start);
        }
      },
      gameCodec: yardGameCodec,
      project: ({ bodyIds, ...game }, checkpoint) => {
        const start = beginPhase('sim.worldRead');
        try {
          return { ...game, world: readCheckpointWorld(checkpoint, bodyIds, physics.waterFluidId) };
        } finally {
          endPhase('sim.worldRead', start);
        }
      },
    });
  } catch (error) {
    physics.world.dispose();
    throw error;
  }
}
