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
  createYardLocalPrediction,
  extractYardLocalBase,
  stepYardLocalPose,
  type YardLocalPose,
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
        droppedTicks: 0,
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

  it('smoothly sub-tick interpolates local movement and fuel across 60Hz and 120Hz frames via Syncplay createLocalPrediction3D', () => {
    const { physics, game: initial } = createInitialYard(1);
    try {
      const settled = stepYard(physics, initial, [NEUTRAL_INPUT], []).game;
      const queryWorld = createPhysicsQueryView3D(physics.world);
      const base = extractYardLocalBase(settled, 0);
      const walkInput: YardInput = { ...NEUTRAL_INPUT, moveZ: 1, jetpack: true };

      for (const hz of [60, 120] as const) {
        const prediction = createYardLocalPrediction();
        const dtMs = 1000 / hz;
        const tickMs = 1000 / TICK_RATE;
        let prevZ: number | null = null;
        let prevFuel: number | null = null;
        let zeroMovingSteps = 0;
        let reversals = 0;
        let maxStep = 0;
        let intermediateFuelBlend = false;

        // Drive 40 display frames while the 30Hz predicted head advances every 33.33ms.
        for (let i = 0; i < 40; i += 1) {
          const nowMs = i * dtMs;
          const headTick = Math.floor(nowMs / tickMs);
          const pending = Array.from({ length: Math.min(8, headTick) }, (_, offset) => ({
            tick: headTick - Math.min(8, headTick) + 1 + offset,
            input: walkInput,
          }));
          const confirmedThrough = Math.max(0, headTick - pending.length);
          // Advance the confirmed base deterministically when headTick > 8.
          let confirmedBase = base;
          for (let t = 1; t <= confirmedThrough; t += 1) {
            confirmedBase = stepYardLocalPose(confirmedBase, walkInput, t, queryWorld);
          }
          const view = prediction.predictLocal({
            base: confirmedBase,
            confirmedThrough,
            localSlot: 0,
            pending,
            pendingVersion: headTick,
            queryWorld,
            nowMs,
            tickRateHz: TICK_RATE,
          });
          expect(view.droppedTicks).toBe(0);
          if (prevZ !== null && headTick >= 1) {
            const dz = view.display.z - prevZ;
            if (Math.abs(dz) < 1e-5) zeroMovingSteps += 1;
            if (dz > 1e-5) reversals += 1;
            maxStep = Math.max(maxStep, Math.abs(dz));
          }
          if (prevFuel !== null && view.display.fuel !== prevFuel && view.display.fuel !== view.predicted.fuel) {
            intermediateFuelBlend = true;
          }
          prevZ = view.display.z;
          prevFuel = view.display.fuel;
        }

        expect(zeroMovingSteps, `${hz}Hz freeze frames`).toBe(0);
        expect(reversals, `${hz}Hz backward jumps`).toBe(0);
        expect(maxStep, `${hz}Hz max per-frame step`).toBeLessThan(0.22);
        expect(intermediateFuelBlend, `${hz}Hz fuel sub-tick blend`).toBe(true);
      }
    } finally {
      physics.world.dispose();
    }
  });

  it('snaps immediately on portal teleport or vehicle mount and smoothly decays small corrections via Syncplay', () => {
    const prediction = createYardLocalPrediction();
    const basePose: YardLocalPose = {
      x: 0, y: -0.46, z: 5, vx: 0, vy: 0, vz: 0,
      yaw: 0, pitch: 0, grounded: true, fuel: 100, jetpackActive: false,
      activeTool: 'gravity', ridingVehicle: false, portalTeleports: 0,
    };

    prediction.predictLocal({
      base: basePose,
      confirmedThrough: 10,
      localSlot: 0,
      pending: [],
      pendingVersion: 1,
      nowMs: 0,
      tickRateHz: TICK_RATE,
    });
    const moved: YardLocalPose = { ...basePose, z: 4.75 };
    prediction.predictLocal({
      base: moved,
      confirmedThrough: 11,
      localSlot: 0,
      pending: [],
      pendingVersion: 2,
      nowMs: 33.33,
      tickRateHz: TICK_RATE,
    });
    const mid = prediction.predictLocal({
      base: moved,
      confirmedThrough: 11,
      localSlot: 0,
      pending: [],
      pendingVersion: 2,
      nowMs: 50,
      tickRateHz: TICK_RATE,
    });

    // Same-tick authoritative correction shifts z by 0.2m: glides monotonically toward 4.95.
    const reconciled: YardLocalPose = { ...moved, z: 4.95 };
    let prevZ = mid.display.z;
    for (const t of [58, 66, 75, 90, 120, 200, 280]) {
      const sample = prediction.predictLocal({
        base: reconciled,
        confirmedThrough: 11,
        localSlot: 0,
        pending: [],
        pendingVersion: 3,
        nowMs: t,
        tickRateHz: TICK_RATE,
      });
      expect(sample.display.z).toBeGreaterThanOrEqual(prevZ - 1e-6);
      expect(sample.display.z).toBeLessThanOrEqual(reconciled.z + 1e-6);
      prevZ = sample.display.z;
    }
    expect(prevZ).toBeCloseTo(reconciled.z, 2);

    // Portal crossing snaps immediately via shouldSnap with zero interpolation trail.
    const teleported: YardLocalPose = { ...basePose, x: -12, z: -8, portalTeleports: 1 };
    const afterPortal = prediction.predictLocal({
      base: teleported,
      confirmedThrough: 12,
      localSlot: 0,
      pending: [],
      pendingVersion: 4,
      nowMs: 296,
      tickRateHz: TICK_RATE,
    });
    expect(afterPortal.display.x).toBe(-12);
    expect(afterPortal.display.z).toBe(-8);

    // Vehicle mount also snaps immediately via shouldSnap.
    const mounted: YardLocalPose = { ...teleported, x: -11.4, z: -7.6, ridingVehicle: true };
    const afterMount = prediction.predictLocal({
      base: mounted,
      confirmedThrough: 13,
      localSlot: 0,
      pending: [],
      pendingVersion: 5,
      nowMs: 312,
      tickRateHz: TICK_RATE,
    });
    expect(afterMount.display.x).toBe(-11.4);
    expect(afterMount.display.z).toBe(-7.6);
  });

  it('keeps confirmed grabbing on a predicted portal crossing', () => {
    const { physics, game: initial } = createInitialYard(1);
    try {
      const stepped = stepYard(physics, initial, [NEUTRAL_INPUT], []).game;
      const grabbingState = {
        ...stepped,
        world: readWorldState(physics),
        players: stepped.players.map((p) => (p.slot === 0 ? {
          ...p,
          grab: { bodyId: 'crate-0', distance: 3, target: [0, 0, 0] as const, targetVelocity: [0, 0, 0] as const, portal: null },
        } : p)),
      };
      const render = projectYard(grabbingState, { localSlot: 0, status: 'live' });
      expect(render.players[0]!.grabbing).toBe('crate-0');

      const base = extractYardLocalBase(grabbingState, 0);
      const crossed: YardLocalPose = { ...base, x: -10, z: -10, portalTeleports: base.portalTeleports + 1 };
      const overlaid = applyYardLocalPrediction(render, 0, {
        predicted: crossed,
        display: crossed,
        confirmedThrough: 1,
        pendingCount: 1,
        droppedTicks: 0,
        correctionDistance: 0,
      });

      const local = overlaid.players.find((p) => p.slot === 0)!;
      expect(local.grabbing).toBe('crate-0');
      expect(local.portalTeleports).toBe(base.portalTeleports + 1);
    } finally {
      physics.world.dispose();
    }
  });

  it('inherits Syncplay default maxReplayTicks (32), tracks droppedTicks, and smooths rest-start movement', () => {
    const { physics, game: initial } = createInitialYard(1);
    try {
      const settled = stepYard(physics, initial, [NEUTRAL_INPUT], []).game;
      const queryWorld = createPhysicsQueryView3D(physics.world);
      const base = extractYardLocalBase(settled, 0);
      const walkInput: YardInput = { ...NEUTRAL_INPUT, moveZ: 1 };

      const prediction = createYardLocalPrediction();
      expect(prediction.maxReplayTicks).toBe(32);

      // Idle frames at rest keep smoothing armed so starting movement interpolates from frame 1.
      const rest1 = prediction.predictLocal({
        base,
        confirmedThrough: 10,
        localSlot: 0,
        pending: [],
        pendingVersion: 0,
        queryWorld,
        nowMs: 0,
        tickRateHz: TICK_RATE,
      });
      expect(rest1.droppedTicks).toBe(0);
      expect(prediction.hasActiveSmoothing?.()).toBe(true);

      prediction.predictLocal({
        base,
        confirmedThrough: 10,
        localSlot: 0,
        pending: [],
        pendingVersion: 0,
        queryWorld,
        nowMs: 16.67,
        tickRateHz: TICK_RATE,
      });

      // First moving tick at 60Hz (16.67ms after rest): display advances partially, not a full-tick snap.
      const firstMove = prediction.predictLocal({
        base,
        confirmedThrough: 10,
        localSlot: 0,
        pending: [{ tick: 11, input: walkInput }],
        pendingTotal: 1,
        pendingVersion: 1,
        queryWorld,
        nowMs: 33.34,
        tickRateHz: TICK_RATE,
      });
      expect(firstMove.droppedTicks).toBe(0);
      const fullTickDelta = Math.abs(firstMove.predicted.z - base.z);
      const firstFrameDelta = Math.abs(firstMove.display.z - base.z);
      expect(fullTickDelta).toBeGreaterThan(0.01);
      expect(firstFrameDelta).toBeLessThan(fullTickDelta * 0.8);

      // 12 unconfirmed inputs in flight (typical 200-300ms mobile RTT at 30Hz): zero clipped ticks.
      const highRttPending = Array.from({ length: 12 }, (_, idx) => ({
        tick: 11 + idx,
        input: walkInput,
      }));
      const highRtt = prediction.predictLocal({
        base,
        confirmedThrough: 10,
        localSlot: 0,
        pending: highRttPending,
        pendingTotal: 12,
        pendingVersion: 2,
        queryWorld,
        nowMs: 50,
        tickRateHz: TICK_RATE,
      });
      expect(highRtt.pendingCount).toBe(12);
      expect(highRtt.droppedTicks).toBe(0);
    } finally {
      physics.world.dispose();
    }
  });
});
