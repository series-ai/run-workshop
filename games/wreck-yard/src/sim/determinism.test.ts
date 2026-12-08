import { canonicalStringify, createSyncplayRunner, type ConfirmedInputFrame, type NetworkedSyncplayClient } from '@series-inc/rundot-syncplay/browser';
import { assertDeterministicAsync, assertLateJoinHydrationAsync, createSimulatedSyncplayMatch } from '@series-inc/rundot-syncplay/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeYardInput, encodeYardInput, NEUTRAL_INPUT, TOOL, type YardInput } from './input';
import { physicsStateBodyById } from './physics';
import { createYardRuntime } from './session';
import { yardRoomOptions } from './session-config';
import { projectYard, interpolateYard, type YardRender } from '../render/presentation';
import type { YardGameState, YardState } from './state';
import { aimFromPlayer } from './testAim.test-support';

const PLAYERS = 2;
const FRAMES = 15;

function aimAt(state: YardState, slot: number, bodyId: string) {
  const player = state.players[slot]!;
  const body = physicsStateBodyById(state.world, bodyId)!;
  return aimFromPlayer([player.x, player.y, player.z], [body.x, body.y, body.z]);
}

/** Record valid inputs while the avatars walk, cut a bowling pin, and drop the ballast box. */
async function recordInputScript(room: ReturnType<typeof yardRoomOptions>): Promise<readonly YardInput[][]> {
  const lease = createYardRuntime(room.runtimeIdentity, room.sessionConfigBytes);
  const { runtime } = lease;
  const script: YardInput[][] = [];
  let grabbed = false;
  try {
    let checkpoint = runtime.capture();
    for (let tick = 0; tick < FRAMES; tick++) {
      const state = runtime.project!(checkpoint);
      const walking = tick < 9;
      const cutting = tick >= 12;
      const holding = tick >= 9 && tick < 14;
      const inputs: YardInput[] = [
        { ...NEUTRAL_INPUT, ...(walking || cutting ? aimAt(state, 0, 'bowling-pin-1') : {}),
          moveZ: walking ? 1 : 0, tool: TOOL.torch, pressed: cutting },
        { ...NEUTRAL_INPUT, ...(holding ? aimAt(state, 1, 'ballast-box') : {}),
          tool: TOOL.hand, pressed: holding, drop: tick === 14 },
      ];
      const [next] = runtime.advance([{ frame: tick + 1, inputs, commands: [], checksum: false }]);
      runtime.release(checkpoint);
      checkpoint = next!.checkpoint;
      grabbed ||= runtime.project!(checkpoint).players[1]?.grab?.bodyId === 'ballast-box';
      script.push(inputs);
    }
    const final = runtime.project!(checkpoint);
    expect(final.stats.torchCuts).toBe(1);
    expect(grabbed).toBe(true);
    expect(final.players[1]!.grab).toBeNull();
    return script;
  } finally {
    await lease.dispose();
  }
}

describe('wreck yard determinism', () => {
  const room = yardRoomOptions(PLAYERS);
  let script: readonly YardInput[][];
  const scriptedInput = (slot: number, frame: number) => script[frame - 1]?.[slot] ?? NEUTRAL_INPUT;
  beforeAll(async () => { script = await recordInputScript(room); });

  it('replays identically under rollback for fuzzed inputs', async () => {
    const result = await assertDeterministicAsync<YardGameState, YardInput, unknown, YardState>({
      runtimeFactory: () => createYardRuntime(room.runtimeIdentity, room.sessionConfigBytes),
      policy: { playerCount: PLAYERS, defaultInput: NEUTRAL_INPUT, inputOwnership: room.inputOwnership, checksumIntervalFrames: 1 },
      frames: FRAMES,
      seeds: [1],
      inputFuzz: (_random, slot, tick) => scriptedInput(slot % PLAYERS, tick + 1),
    });
    expect(result.ok).toBe(true);
    expect(result.framesChecked).toBeGreaterThanOrEqual(FRAMES);
  }, 300_000);

  it('presents the same frames offline and through the authority room', async () => {
    const frames = 20;
    const offlineProjections = new Map<number, string>();
    const authorityFrames = new Map<number, ConfirmedInputFrame>();
    const offline = createSyncplayRunner<YardGameState, YardInput, unknown, YardState, YardRender>({
      inputOwnership: room.inputOwnership,
      runtimeFactory: (identity, sessionConfigBytes) => {
        const lease = createYardRuntime(identity, sessionConfigBytes);
        const advance = lease.runtime.advance.bind(lease.runtime);
        return {
          ...lease,
          runtime: {
            ...lease.runtime,
            get currentFrame() { return lease.runtime.currentFrame; },
            advance: (requests: Parameters<typeof advance>[0]) => advance(requests.map((request) => {
              const authority = authorityFrames.get(request.frame);
              if (authority?.seats === undefined) throw new Error(`Missing authority seats for frame ${request.frame}`);
              expect(request.inputs, `inputs for frame ${request.frame}`).toEqual(authority.inputs.map(decodeYardInput));
              // The offline runner has no authority seat context.
              return { ...request, seats: authority.seats };
            })),
          },
        };
      },
      defaultInput: NEUTRAL_INPUT,
      encodeInput: encodeYardInput,
      decodeInput: decodeYardInput,
      presentation: {
        project: (state, context) => {
          offlineProjections.set(state.frame, canonicalStringify(state));
          return projectYard(state, context);
        },
        interpolate: interpolateYard,
      },
    });
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...room,
        playerCount: PLAYERS,
        seed: 7,
        hardToleranceTicks: 6,
        tickRateHz: 30,
        redundancyWindowTicks: 8,
        neutralInput: null,
      },
    });
    const clients: NetworkedSyncplayClient<YardState>[] = [];
    try {
      for (let slot = 0; slot < PLAYERS; slot += 1) {
        const peer = match.connect(`parity-${slot}`, {
          inputOwnership: room.inputOwnership,
          runtimeFactory: createYardRuntime,
          defaultInput: NEUTRAL_INPUT,
          // Authority tick T produces state frame T + 1.
          localInputForTick: (_slot, tick) => scriptedInput(slot, tick + 1),
          encodeInput: encodeYardInput,
          decodeInput: decodeYardInput,
          confirmedPresentationBufferSize: frames + 8,
        });
        clients.push(peer.client);
      }
      await match.advanceAsync(frames + 8);
      await match.settleAsync();
      for (const authority of match.room.confirmedTail()) {
        authorityFrames.set(authority.tick + 1, authority);
      }
      await offline.start({ mode: 'offline', identity: room.runtimeIdentity, sessionConfigBytes: room.sessionConfigBytes,
        playerCount: PLAYERS, localSlot: 0, botInputForTick: scriptedInput });
      for (let frame = 1; frame <= frames; frame += 1) {
        offline.applyInput(scriptedInput(0, frame));
        offline.update(1000 / 30);
        expect(offlineProjections.has(frame)).toBe(true);
      }
      for (const client of clients) {
        let comparedFrames = 0;
        for (const entry of client.drainConfirmedPresentationFrames()) {
          const expected = offlineProjections.get(entry.frame);
          if (expected === undefined) continue;
          const actual = canonicalStringify(entry.projection);
          expect(actual === expected, `full state frame ${entry.frame}`).toBe(true);
          comparedFrames += 1;
        }
        expect(comparedFrames).toBeGreaterThanOrEqual(5);
      }
    } finally {
      const cleanup = await Promise.allSettled([
        Promise.resolve().then(() => offline.dispose()),
        ...clients.map((client) => Promise.resolve().then(() => client.dispose())),
      ]);
      const failures = cleanup.filter((result) => result.status === 'rejected');
      if (failures.length) throw new AggregateError(failures.map((result) => result.reason), 'Parity cleanup failed');
    }
  }, 500_000);

  it('hydrates a late joiner to the same checksum', async () => {
    const proof = await assertLateJoinHydrationAsync({
      roomConfig: {
        inputOwnership: room.inputOwnership,
        playerCount: PLAYERS,
        seed: 11,
        hardToleranceTicks: 6,
        tickRateHz: 30,
        redundancyWindowTicks: 8,
        snapshotCadenceTicks: 10,
        runtimeIdentity: room.runtimeIdentity,
        sessionConfigBytes: room.sessionConfigBytes,
        sessionConfigDigest: room.sessionConfigDigest,
        neutralInput: null,
      },
      clientOptions: (index) => ({
        inputOwnership: room.inputOwnership,
        runtimeFactory: createYardRuntime,
        defaultInput: NEUTRAL_INPUT,
        localInputForTick: (slot, tick) => scriptedInput((slot + index) % PLAYERS, tick + 1),
        encodeInput: encodeYardInput,
        decodeInput: decodeYardInput,
      }),
      initialClientCount: 1,
      beforeJoinSteps: 20,
      afterJoinSteps: 10,
    });
    expect(proof.hydratedThrough).toBeGreaterThanOrEqual(10);
    expect(proof.frame).toBeGreaterThanOrEqual(20);
  }, 120_000);
});
