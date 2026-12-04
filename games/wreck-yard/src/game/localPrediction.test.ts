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
  YardLocalSmoother,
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

  it('smoothly sub-tick interpolates local movement across 60Hz and 120Hz frames without stair-stepping or reversals', () => {
    const makePose = (z: number, portalTeleports = 0): YardLocalPose => ({
      x: 0,
      y: -0.46,
      z,
      vx: 0,
      vy: 0,
      vz: -7.5,
      yaw: 0,
      pitch: 0,
      grounded: true,
      fuel: 100,
      jetpackActive: false,
      activeTool: 'gravity',
      ridingVehicle: false,
      portalTeleports,
    });

    for (const hz of [60, 120] as const) {
      const smoother = new YardLocalSmoother();
      const dtMs = 1000 / hz;
      const tickMs = 1000 / TICK_RATE;
      const stepPerTick = -0.25;
      let prevZ: number | null = null;
      let zeroMovingSteps = 0;
      let reversals = 0;
      let maxStep = 0;

      // Pump 40 display frames while the 30Hz predicted head advances every 33.33ms.
      for (let i = 0; i < 40; i += 1) {
        const nowMs = i * dtMs;
        const headTick = Math.floor(nowMs / tickMs);
        const target = makePose(10 + headTick * stepPerTick);
        const sampled = smoother.sample(
          0,
          {
            predicted: target,
            display: target,
            confirmedThrough: Math.max(0, headTick - 3),
            pendingCount: Math.min(3, headTick),
            correctionDistance: 0,
          },
          nowMs,
        );
        if (prevZ !== null && headTick >= 1) {
          const dz = sampled.z - prevZ;
          if (Math.abs(dz) < 1e-5) zeroMovingSteps += 1;
          if (dz > 1e-5) reversals += 1;
          maxStep = Math.max(maxStep, Math.abs(dz));
        }
        prevZ = sampled.z;
      }

      expect(zeroMovingSteps, `${hz}Hz freeze frames`).toBe(0);
      expect(reversals, `${hz}Hz backward jumps`).toBe(0);
      // Every sub-tick display step must be well below a full 30Hz tick jump (0.25m).
      expect(maxStep, `${hz}Hz max per-frame step`).toBeLessThan(0.20);
    }
  });

  it('snaps immediately on portal teleport and smoothly decays small same-tick corrections', () => {
    const smoother = new YardLocalSmoother();
    const basePose: YardLocalPose = {
      x: 0, y: -0.46, z: 5, vx: 0, vy: 0, vz: 0,
      yaw: 0, pitch: 0, grounded: true, fuel: 100, jetpackActive: false,
      activeTool: 'gravity', ridingVehicle: false, portalTeleports: 0,
    };
    const makeView = (pose: YardLocalPose, headTick: number) => ({
      predicted: pose,
      display: pose,
      confirmedThrough: headTick - 2,
      pendingCount: 2,
      correctionDistance: 0,
    });

    smoother.sample(0, makeView(basePose, 10), 0);
    const moved = { ...basePose, z: 4.75 };
    smoother.sample(0, makeView(moved, 11), 33.33);
    const mid = smoother.sample(0, makeView(moved, 11), 50);

    // Same-tick reconciliation shifts target by 0.2m: must glide monotonically toward 4.95
    // without snapping or overshooting past the corrected pose.
    const reconciled = { ...moved, z: 4.95 };
    let prevZ = mid.z;
    for (const t of [58, 66, 75, 90, 120, 200, 280]) {
      const sample = smoother.sample(0, makeView(reconciled, 11), t);
      expect(sample.z).toBeGreaterThanOrEqual(prevZ - 1e-6);
      expect(sample.z).toBeLessThanOrEqual(reconciled.z + 1e-6);
      prevZ = sample.z;
    }
    expect(prevZ).toBeCloseTo(reconciled.z, 2);

    // Portal crossing must snap immediately to the exit pose with zero interpolation trail.
    const teleported = { ...basePose, x: -12, z: -8, portalTeleports: 1 };
    const afterPortal = smoother.sample(0, makeView(teleported, 12), 296);
    expect(afterPortal.x).toBe(-12);
    expect(afterPortal.z).toBe(-8);
  });

  it('scales catch-up interpolation duration across multi-tick bursts instead of lurching in 33ms', () => {
    const smoother = new YardLocalSmoother();
    const makePose = (z: number): YardLocalPose => ({
      x: 0, y: -0.46, z, vx: 0, vy: 0, vz: -7.5,
      yaw: 0, pitch: 0, grounded: true, fuel: 100, jetpackActive: false,
      activeTool: 'gravity', ridingVehicle: false, portalTeleports: 0,
    });
    const makeView = (z: number, headTick: number) => {
      const pose = makePose(z);
      return { predicted: pose, display: pose, confirmedThrough: headTick - 2, pendingCount: 2, correctionDistance: 0 };
    };

    smoother.sample(0, makeView(10.0, 10), 0);
    // Normal 1-tick advance, then a 3-tick catch-up burst (0.75m total travel).
    smoother.sample(0, makeView(9.75, 11), 16.67);
    const burstStart = smoother.sample(0, makeView(9.0, 14), 33.33);
    const afterOneTick = smoother.sample(0, makeView(9.0, 14), 66.67);
    const afterThreeTicks = smoother.sample(0, makeView(9.0, 14), 135);

    // After 1 tick (33ms), catch-up over a 3-tick burst must still be mid-flight, not collapsed to 9.0.
    expect(burstStart.z).toBeGreaterThan(9.5);
    expect(afterOneTick.z).toBeGreaterThan(9.2);
    expect(afterOneTick.z).toBeLessThan(burstStart.z);
    expect(afterThreeTicks.z).toBeCloseTo(9.0, 5);
  });

  it('clears confirmed grabbing immediately on a predicted portal crossing', () => {
    const { physics, game: initial } = createInitialYard(1);
    try {
      const stepped = stepYard(physics, initial, [NEUTRAL_INPUT], []).game;
      const grabbingState = {
        ...stepped,
        world: readWorldState(physics),
        players: stepped.players.map((p) => (p.slot === 0 ? {
          ...p,
          grab: { bodyId: 'crate-0', distance: 3, target: [0, 0, 0] as const, targetVelocity: [0, 0, 0] as const },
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
        correctionDistance: 0,
      });

      const local = overlaid.players.find((p) => p.slot === 0)!;
      expect(local.grabbing).toBeNull();
      expect(local.portalTeleports).toBe(base.portalTeleports + 1);
    } finally {
      physics.world.dispose();
    }
  });
});
