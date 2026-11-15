import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { createSkyriverSimConfig, createInitialState, advanceState } from '../src/sim/systems';
import { SKYRIVER_NEUTRAL_INPUT } from '../src/sim/input';
import { encodeSkyriverState } from '../src/sim/runtime';
import {
  createTrafficNeighborhoodWorkspace,
  prewarmTrafficNeighborhoodWorkspaces,
  TrafficNeighborhoodWorkspace,
} from '../src/world/trafficNeighborhood';

function sha256(value: string | Uint8Array): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

describe('T1: Startup Warmup, Upfront Memo & Lazy Visit Unpacking', () => {
  it('allocates positionKeys and positionValues to full 262,144 capacity at workspace creation', () => {
    const ws = new TrafficNeighborhoodWorkspace(22400);
    expect(ws.positionKeys.length).toBe(262144);
    expect(ws.positionValues.length).toBe(262144 * 3);
    expect(ws.batchBoundsPool.length).toBe(2);
    expect(ws.batchBoundsPool[0]!.boxes.length).toBe(512 * 6);
    expect(ws.batchBoundsPool[0]!.valid.length).toBe(512);
  });

  it('prewarms workspaces and dispenses them from pool', () => {
    prewarmTrafficNeighborhoodWorkspaces(22400, 2);
    const ws1 = createTrafficNeighborhoodWorkspace(22400);
    const ws2 = createTrafficNeighborhoodWorkspace(22400);
    expect(ws1).toBeInstanceOf(TrafficNeighborhoodWorkspace);
    expect(ws2).toBeInstanceOf(TrafficNeighborhoodWorkspace);
    expect(ws1).not.toBe(ws2);
    expect(ws1.sourceCount).toBe(22400);
    expect(ws2.sourceCount).toBe(22400);
  });

  it('retains buffer identities across guard (step=1) and plan (step=138) ticks without reallocation', () => {
    const config = createSkyriverSimConfig(424242, 'autopilot');
    let state = createInitialState(config);

    // Grab references to the workspaces instantiated by evasionCoordinator on tick 1
    state = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], config);
    const coordinator = config.evasionCoordinator as unknown as {
      planWorkspace: TrafficNeighborhoodWorkspace;
      guardWorkspace: TrafficNeighborhoodWorkspace;
    };
    expect(coordinator.planWorkspace).toBeDefined();
    expect(coordinator.guardWorkspace).toBeDefined();

    const planKeys = coordinator.planWorkspace.positionKeys;
    const planValues = coordinator.planWorkspace.positionValues;
    const guardKeys = coordinator.guardWorkspace.positionKeys;
    const guardValues = coordinator.guardWorkspace.positionValues;

    // Step through Tick 2 and Tick 3 (where plan is refreshed)
    state = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], config);
    expect(state.tick).toBe(2);
    state = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], config);
    expect(state.tick).toBe(3);

    // Buffers must not have been reallocated
    expect(coordinator.planWorkspace.positionKeys).toBe(planKeys);
    expect(coordinator.planWorkspace.positionValues).toBe(planValues);
    expect(coordinator.guardWorkspace.positionKeys).toBe(guardKeys);
    expect(coordinator.guardWorkspace.positionValues).toBe(guardValues);
  });

  it('preserves bit-identical simulation determinism over 120 ticks', () => {
    const configA = createSkyriverSimConfig(424242, 'autopilot');
    let stateA = createInitialState(configA);
    const hashesA: string[] = [];

    for (let tick = 1; tick <= 120; tick++) {
      stateA = advanceState(stateA, [SKYRIVER_NEUTRAL_INPUT], configA);
      hashesA.push(sha256(encodeSkyriverState(stateA)));
    }

    const configB = createSkyriverSimConfig(424242, 'autopilot');
    let stateB = createInitialState(configB);
    const hashesB: string[] = [];

    for (let tick = 1; tick <= 120; tick++) {
      stateB = advanceState(stateB, [SKYRIVER_NEUTRAL_INPUT], configB);
      hashesB.push(sha256(encodeSkyriverState(stateB)));
    }

    expect(hashesA).toEqual(hashesB);
    // Hash of the 120-tick hash sequence matches the exact verified baseline. Re-recorded at 376d3c97: the config boxes
    // grew from 22,380 to 37,889 (15,509 urban boxes appended after the avenue rows; the first 22,380 are unchanged). The
    // evasion planner reads them, and at tick 3 the NPC evasion participant set changed (9bab0b75: npc-only, participant 53303;
    // 376d3c97: idle). Superseded digest: d4a78845bc48394331d9a89d7e30d1c2e814161ff2c388b5befd4fc9d2023149.
    expect(sha256(JSON.stringify(hashesA))).toBe('270110bbc68aca628919f11ba2903c6010d4d82bf06c5d31e826470183accb5e');
  });
});
