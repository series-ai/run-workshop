import { expect, it } from 'vitest';
import { perfRecorder } from '../perf/recorder';
import { NEUTRAL_INPUT } from './input';
import { createYardRuntime } from './session';
import { yardRoomOptions } from './session-config';
import { fusedStorageCrateCount, STORAGE_STACK_ID } from './storageStack';

it('reads the full physics view only when the runtime projects a checkpoint', async () => {
  const { runtimeIdentity, sessionConfigBytes } = yardRoomOptions(1);
  const lease = createYardRuntime(runtimeIdentity, sessionConfigBytes);
  try {
    perfRecorder.start();
    const [result] = lease.runtime.advance([{ frame: 1, inputs: [NEUTRAL_INPUT], commands: [], checksum: false }]);
    expect(perfRecorder.export().phaseSummary['sim.worldRead']).toBeUndefined();

    perfRecorder.start();
    const projection = lease.runtime.project!(result!.checkpoint);
    expect(projection.world.bodies.filter((body) => body.id === STORAGE_STACK_ID)).toHaveLength(1);
    expect(fusedStorageCrateCount(projection.attractions.storageHeights)).toBe(400);
    expect(perfRecorder.export().phaseSummary['sim.worldRead']?.count).toBe(1);
  } finally {
    perfRecorder.clear();
    await lease.dispose();
  }
});

it('stages an owned snapshot asynchronously and replays it with the same confirmed checksum', async () => {
  const { runtimeIdentity, sessionConfigBytes } = yardRoomOptions(1);
  const source = createYardRuntime(runtimeIdentity, sessionConfigBytes);
  const receiver = createYardRuntime(runtimeIdentity, sessionConfigBytes);
  const request = (frame: number) => ({ frame, inputs: [NEUTRAL_INPUT], commands: [], checksum: true });
  try {
    const [confirmed] = source.runtime.advance([request(1)]);
    const checkpoint = confirmed!.checkpoint;
    expect(source.runtime.hasAsyncCheckpointSnapshot?.(checkpoint)).toBe(true);
    const pin = source.runtime.pinCheckpointSnapshot!(checkpoint);
    try {
      expect(pin.hasCustomAsync).toBe(true);
      const bytes = await pin.serialize();
      const received = receiver.runtime.hydrateCheckpoint(1, bytes);
      expect(receiver.runtime.checksum(received)).toBe(confirmed!.checksum);
      receiver.runtime.restore(received);
      const expected = source.runtime.advance([request(2)]);
      const replay = receiver.runtime.advance([request(2)]);
      expect(replay[0]!.checksum).toBe(expected[0]!.checksum);
    } finally {
      pin.release();
    }
  } finally {
    await Promise.all([source.dispose(), receiver.dispose()]);
  }
});
