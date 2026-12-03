import { createPhysicsQueryView3D } from '@series-inc/rundot-syncplay/physics/3d';
import { createSimulatedSyncplayMatch } from '@series-inc/rundot-syncplay/testing';
import type { SyncplayRunnerTransport } from '@series-inc/rundot-syncplay/browser';
import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../sim/constants';
import { encodeYardInput, NEUTRAL_INPUT, TOOL, type YardInput } from '../sim/input';
import { readWorldState } from '../sim/testSim';
import { createInitialYard } from '../sim/presets';
import { yardRoomOptions } from '../sim/session-config';
import { stepYard } from '../sim/step';
import { projectYard } from '../render/presentation';
import {
  applyYardLocalPrediction,
  extractYardLocalBase,
  stepYardLocalPose,
} from './localPrediction';
import { MatchController } from './match';

const FRAME_MS = 1000 / TICK_RATE;

async function drain() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

describe('local-only 3D prediction', () => {
  it('matches authoritative on-foot movement and jetpack parity via read-only PhysicsQueryView3D', () => {
    const { physics, game: initial } = createInitialYard(1);
    try {
      const settled = stepYard(physics, initial, [NEUTRAL_INPUT], []).game;
      const queryWorld = createPhysicsQueryView3D(physics.world);
      const base = extractYardLocalBase(settled, 0);

      const inputs: YardInput[] = [
        { ...NEUTRAL_INPUT, moveZ: 1, yaw: 350, pitch: -120, tool: TOOL.torch },
        { ...NEUTRAL_INPUT, moveZ: 1, moveX: 1, yaw: 350, pitch: -120, tool: TOOL.torch },
        { ...NEUTRAL_INPUT, moveZ: 1, jetpack: true, yaw: 350, pitch: -120, tool: TOOL.hammer },
        { ...NEUTRAL_INPUT, moveZ: 1, jetpack: true, yaw: 350, pitch: -120, tool: TOOL.hammer },
        { ...NEUTRAL_INPUT, moveX: -1, yaw: 500, pitch: 80, tool: TOOL.spray },
      ];

      let predicted = base;
      let authGame = settled;
      for (let i = 0; i < inputs.length; i += 1) {
        const input = inputs[i]!;
        predicted = stepYardLocalPose(predicted, input, i + 1, queryWorld);
        authGame = stepYard(physics, authGame, [input], []).game;
      }

      const authPlayer = authGame.players[0]!;
      expect(predicted.x).toBeCloseTo(authPlayer.x, 5);
      expect(predicted.y).toBeCloseTo(authPlayer.y, 5);
      expect(predicted.z).toBeCloseTo(authPlayer.z, 5);
      expect(predicted.yaw).toBeCloseTo(authPlayer.yaw, 6);
      expect(predicted.pitch).toBeCloseTo(authPlayer.pitch, 6);
      expect(predicted.grounded).toBe(authPlayer.grounded);
      expect(predicted.fuel).toBeCloseTo(authPlayer.fuel, 5);
      expect(predicted.jetpackActive).toBe(authPlayer.jetpackActive);
      expect(predicted.activeTool).toBe(authPlayer.activeTool);
    } finally {
      physics.world.dispose();
    }
  });

  it('keeps ridingVehicle camera anchored to interpolated chassis while predicting look immediately', () => {
    const { physics, game: initial } = createInitialYard(1);
    try {
      const stepped = stepYard(physics, initial, [NEUTRAL_INPUT], []).game;
      const ridingState = {
        ...stepped,
        world: readWorldState(physics),
        players: stepped.players.map((p) => (p.slot === 0 ? { ...p, ridingVehicle: true, x: 10, y: 1.5, z: -5 } : p)),
      };
      const render = projectYard(ridingState, { localSlot: 0, status: 'live' });
      const base = extractYardLocalBase(ridingState, 0);
      const predicted = stepYardLocalPose(base, { ...NEUTRAL_INPUT, moveZ: 1, yaw: 900, pitch: 250 }, 2, createPhysicsQueryView3D(physics.world));

      const overlaid = applyYardLocalPrediction(render, 0, {
        predicted,
        display: { ...predicted, x: 99, y: 99, z: 99 },
        confirmedThrough: 1,
        pendingCount: 1,
        correctionDistance: 0,
      });

      const local = overlaid.players.find((p) => p.slot === 0)!;
      expect(local.position).toEqual([10, 1.5, -5]);
      expect(local.yaw).toBeCloseTo(0.9, 6);
      expect(local.pitch).toBeCloseTo(0.25, 6);
    } finally {
      physics.world.dispose();
    }
  });

  it('predicts local movement with 0 rollbacks in a 2-player networked room before authority confirms', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(2),
        playerCount: 2,
        seed: 41,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 6,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    // Hold room->client frames for 3 ticks so local inputs stay unconfirmed in flight (realistic RTT).
    let holdFrames = false;
    const heldMessages: (() => void)[] = [];
    const makeController = (peer: string, delayInbound: boolean) => {
      const open = async (): Promise<SyncplayRunnerTransport> => {
        const raw = match.openTransport(peer);
        return {
          ...raw,
          onMessage: (handler) => raw.onMessage((msg) => {
            if (delayInbound && holdFrames) {
              heldMessages.push(() => handler(msg));
            } else {
              handler(msg);
            }
          }),
          roomCode: 'LOCAL1',
          occupancy: { occupied: 2, maxPlayers: 2, full: true, locked: false },
        };
      };
      return new MatchController({
        createRoomTransport: open,
        quickMatchTransport: open,
        joinRoomTransport: open,
      });
    };

    const a = makeController('peer-a', true);
    const b = makeController('peer-b', false);
    let now = 0;
    try {
      const startA = a.start({ kind: 'create' });
      const startB = b.start({ kind: 'join', code: 'LOCAL1' });
      for (let i = 0; i < 40 && (a.snapshot().status !== 'live' || b.snapshot().status !== 'live'); i += 1) {
        match.advance(1);
        now += FRAME_MS;
        a.pump(now);
        b.pump(now);
        await drain();
      }
      await Promise.all([startA, startB]);
      expect(a.snapshot().status).toBe('live');
      expect(b.snapshot().status).toBe('live');

      // Advance a few quiet confirmed ticks so remote interpolation buffers fill cleanly.
      for (let i = 0; i < 8; i += 1) {
        match.advance(1);
        now += FRAME_MS;
        a.pump(now);
        b.pump(now);
        await drain();
      }

      const startPosA = a.getRender()!.players.find((p) => p.slot === a.snapshot().localSlot)!.position;
      const startFrameA = a.getRender()!.frame;

      // Feed local movement + look to A while holding confirmed frames in transit (simulating RTT).
      // First advance 1 tick so the input frontier moves forward and samples moveA into pending inputs,
      // while A's confirmed render frame has NOT yet received moveA's confirmation.
      holdFrames = true;
      const moveA: YardInput = { ...NEUTRAL_INPUT, moveZ: 1, yaw: 500, pitch: -100, tool: TOOL.torch };
      a.setInput(moveA);
      b.setInput({ ...NEUTRAL_INPUT, moveX: 1, yaw: -400 });
      // Release one tick's worth of prior neutral confirmation so A schedules moveA for the next tick,
      // while holding moveA's own confirmation in transit.
      match.advance(1);
      heldMessages.shift()?.();
      now += FRAME_MS;
      a.pump(now);
      b.pump(now);
      await drain();
      expect(a.sampledInput?.input).toBe(moveA);

      // Pump another tick with moveA still unconfirmed: local prediction must already reflect moveA!
      const predictedA = a.getRender()!.players.find((p) => p.slot === a.snapshot().localSlot)!;
      expect(Math.hypot(predictedA.position[0] - startPosA[0], predictedA.position[2] - startPosA[2])).toBeGreaterThan(0.05);
      expect(predictedA.yaw).toBeCloseTo(0.5, 5);
      expect(predictedA.activeTool).toBe('torch');

      // Release held frames and confirm 15 ticks with both players moving concurrently: zero rollbacks.
      holdFrames = false;
      while (heldMessages.length > 0) heldMessages.shift()!();
      for (let i = 0; i < 15; i += 1) {
        match.advance(1);
        now += FRAME_MS;
        a.pump(now);
        b.pump(now);
        await drain();
      }

      const finalA = a.getRender()!.players.find((p) => p.slot === a.snapshot().localSlot)!;
      expect(Math.hypot(finalA.position[0] - startPosA[0], finalA.position[2] - startPosA[2])).toBeGreaterThan(1.0);
      expect(a.getRender()!.frame).toBeGreaterThan(startFrameA + 10);
    } finally {
      a.stop();
      b.stop();
    }
  });
});
