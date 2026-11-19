import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT } from './input';
import { CHECKPOINT_BUDGET } from './physics';
import { createYardRuntime } from './session';
import { yardRoomOptions } from './session-config';

interface NativeMemory {
  readonly liveSlots: bigint;
  readonly highWaterSlots: bigint;
  readonly retainedBytes: bigint;
  readonly liveWorlds: bigint;
  readonly imbalance: boolean;
}

// The package does not export this diagnostic. Keep this import in the test.
const diagnosticUrl = pathToFileURL(`${process.cwd()}/node_modules/@series-inc/rundot-syncplay/core/src/physics/world.mjs`).href;
const { nativePhysicsInstanceMemory }: { nativePhysicsInstanceMemory(): NativeMemory } = await import(/* @vite-ignore */ diagnosticUrl);

function expectEmptyNativeMemory(): void {
  const memory = nativePhysicsInstanceMemory();
  expect(memory.liveSlots).toBe(0n);
  expect(memory.liveWorlds).toBe(0n);
  expect(memory.retainedBytes).toBe(0n);
  expect(memory.imbalance).toBe(false);
}

describe('checkpoint storage against the native engine', () => {
  it('keeps 256 native save handles and replays old state without spilling the history', async () => {
    const room = yardRoomOptions(1);
    const lease = createYardRuntime(room.runtimeIdentity, room.sessionConfigBytes);
    const runtime = lease.runtime;
    const advance = (first: number, count: number) => runtime.advance(Array.from({ length: count }, (_, offset) => ({
      frame: first + offset, inputs: [NEUTRAL_INPUT], commands: [], checksum: false,
    })));
    try {
      const captures = [...advance(1, 128), ...advance(129, 128)];
      const first = captures[0]!.checkpoint;
      const tail = captures.at(-1)!.checkpoint;
      expect(nativePhysicsInstanceMemory().liveSlots).toBe(256n);
      expect(runtime.inspect(first).frame).toBe(1);
      const checksum = runtime.checksum(tail);
      runtime.restore(first);
      for (const frame of advance(2, 128)) runtime.release(frame.checkpoint);
      const replay = advance(130, 127);
      expect(runtime.checksum(replay.at(-1)!.checkpoint)).toBe(checksum);
    } finally { await lease.dispose(); }
    expectEmptyNativeMemory();
  });

  it('keeps the owned runtime batch and rollback contracts for 240 captures', async () => {
    const room = yardRoomOptions(1);
    const lease = createYardRuntime(room.runtimeIdentity, room.sessionConfigBytes);
    const runtime = lease.runtime;
    const checkpoints: unknown[] = [];
    try {
      const initial = runtime.capture();
      checkpoints.push(initial);
      const initialBytes = runtime.serializeCheckpoint(initial);
      const results = runtime.advance(Array.from({ length: 240 }, (_, offset) => ({
        frame: offset + 1, inputs: [NEUTRAL_INPUT], commands: [], checksum: offset === 0 || offset === 239,
      })));
      checkpoints.push(...results.map((result) => result.checkpoint));
      expect(results).toHaveLength(240);
      expect(runtime.currentFrame).toBe(240);
      expect(runtime.serializeCheckpoint(initial)).toEqual(initialBytes);
      expect(nativePhysicsInstanceMemory().liveSlots).toBe(241n);
      for (const [index, result] of results.entries()) expect(runtime.inspect(result.checkpoint).frame).toBe(index + 1);
      runtime.restore(initial);
      const replay = runtime.advance([{ frame: 1, inputs: [NEUTRAL_INPUT], commands: [], checksum: true }]);
      checkpoints.push(replay[0]!.checkpoint);
      expect(replay[0]!.checksum).toBe(results[0]!.checksum);
      expect(nativePhysicsInstanceMemory().liveSlots).toBe(242n);
      expect(nativePhysicsInstanceMemory().highWaterSlots)
        .toBeLessThanOrEqual(BigInt(CHECKPOINT_BUDGET.maxLiveCheckpoints));
    } finally {
      for (const checkpoint of checkpoints) runtime.release(checkpoint);
      await lease.dispose();
    }
    expectEmptyNativeMemory();
  });

});
