import { describe, expect, it } from 'vitest';
import {
  advanceState,
  createInitialState,
  createSkyriverSimConfig,
  FLYER_COLLISION_RADIUS_M,
  SKYRIVER_EVENT_SHIELD_PULSE,
  type SkyriverState,
} from '../src/sim/systems';
import { encodeSkyriverState, decodeSkyriverState, projectSkyriverState } from '../src/sim/runtime';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../src/sim/input';
import { indexedDrawnBoxes, nearestDrawnBox } from './support/drawnMassOracle';

describe('Contact Determinism Invariant (D2)', () => {
  const SEED = 424242;

  function runContactTrace(length = 60, seed = SEED): {
    readonly states: SkyriverState[];
    readonly inputs: SkyriverInput[];
    readonly contactTicks: number[];
  } {
    const config = createSkyriverSimConfig(seed, 'freefly');
    let state = createInitialState(config);
    const states: SkyriverState[] = [state];
    const inputs: SkyriverInput[] = [];
    const contactTicks: number[] = [];

    for (let tick = 1; tick <= length; tick += 1) {
      const input: SkyriverInput = {
        ...SKYRIVER_NEUTRAL_INPUT,
        throttle: 1,
        pitchRate: -1,
        boost: tick > 15,
      };
      inputs.push(input);
      state = advanceState(state, [input], config);
      states.push(state);

      if (state.eventSeq.recent.some((e) => e.kind === SKYRIVER_EVENT_SHIELD_PULSE && e.tick === tick)) {
        contactTicks.push(tick);
      }
    }

    return { states, inputs, contactTicks };
  }

  it('straight execution produces deterministic contact, deflection, and shield event without penetration', () => {
    const boxes = indexedDrawnBoxes(SEED);
    const { states, contactTicks } = runContactTrace(60, SEED);

    expect(contactTicks.length).toBeGreaterThan(0);
    const firstContactTick = contactTicks[0]!;
    const stateAtContact = states[firstContactTick]!;
    const prev = states[firstContactTick - 1]!;

    expect(
      stateAtContact.eventSeq.recent.some(
        (e) => e.kind === SKYRIVER_EVENT_SHIELD_PULSE && e.tick === firstContactTick,
      ),
    ).toBe(true);

    // Verify projection reports shieldPulse
    const projection = projectSkyriverState(stateAtContact, prev);
    expect(projection.shieldPulse).toBe(true);

    // Verify deflection occurred (pitch was altered from straight dive)
    expect(stateAtContact.flight.pitch).not.toBe(prev.flight.pitch);

    // Verify clearance against all authoritative block boxes
    for (let i = 0; i < states.length; i += 1) {
      const st = states[i]!;
      const hit = nearestDrawnBox(boxes, st.flight);
      expect(hit.gapM - FLYER_COLLISION_RADIUS_M, `tick ${i} clearance`).toBeGreaterThanOrEqual(-1e-5);
    }
  });

  // @lab-companion contactDeterminism.test.ts#straight execution produces deterministic contact, deflection, and shield event without penetration
  it('replay determinism: running the identical trace produces strictly equal states', () => {
    const runA = runContactTrace(60, SEED);
    const runB = runContactTrace(60, SEED);

    expect(runA.contactTicks).toEqual(runB.contactTicks);
    for (let tick = 0; tick <= 60; tick += 1) {
      expect(runA.states[tick]).toEqual(runB.states[tick]);
    }
  });

  it('rollback determinism: restore-resimulate reproduces identical contact states', () => {
    const config = createSkyriverSimConfig(SEED, 'freefly');
    const { states, inputs, contactTicks } = runContactTrace(60, SEED);
    expect(contactTicks.length).toBeGreaterThan(0);

    const rollbackTick = 20; // before first contact
    let rolled = states[rollbackTick]!;

    for (let tick = rollbackTick + 1; tick <= 60; tick += 1) {
      rolled = advanceState(rolled, [inputs[tick - 1]!], config);
      expect(rolled).toEqual(states[tick]);
    }
  });

  // @lab-companion contactDeterminism.test.ts#straight execution produces deterministic contact, deflection, and shield event without penetration
  it('hydration determinism: encodes and decodes contact state with bounded checkpoint size', () => {
    const { states, contactTicks } = runContactTrace(60, SEED);
    const contactTick = contactTicks[0]!;
    const contactState = states[contactTick]!;

    const bytes = encodeSkyriverState(contactState);
    expect(bytes.byteLength).toBeLessThanOrEqual(1380);

    const hydrated = decodeSkyriverState(contactTick, bytes);
    expect(hydrated).toEqual(contactState);
  });

  it('repeated-contact saturation caps event history at 64 and bounds checkpoint size <= 1380 bytes', () => {
    const config = createSkyriverSimConfig(SEED, 'freefly');
    // Select a narrow gap between two generated blocks at a common altitude.
    const pairs = config.boxes.flatMap(left => config.boxes.map(right => {
      const gap = right.minX - left.maxX;
      const minZ = Math.max(left.minZ, right.minZ);
      const maxZ = Math.min(left.maxZ, right.maxZ);
      return { left, right, gap, minZ, maxZ };
    })).filter(pair => pair.gap >= FLYER_COLLISION_RADIUS_M * 2
      && pair.gap <= FLYER_COLLISION_RADIUS_M * 2 + 12
      && pair.maxZ - pair.minZ >= FLYER_COLLISION_RADIUS_M * 2)
      .sort((a, b) => a.gap - b.gap);
    expect(pairs.length).toBeGreaterThan(0);
    const pair = pairs[0]!;
    const initial = createInitialState(config);
    let state: SkyriverState = {
      ...initial,
      flight: {
        ...initial.flight,
        x: (pair.left.maxX + pair.right.minX) / 2,
        y: Math.min(pair.left.maxY, pair.right.maxY) - 40,
        z: (pair.minZ + pair.maxZ) / 2,
        yaw: 0.25,
        pitch: 0,
        speed: 120,
      },
    };

    let totalContacts = 0;
    for (let tick = 1; tick <= 200; tick += 1) {
      const input: SkyriverInput = {
        ...SKYRIVER_NEUTRAL_INPUT,
        throttle: 1,
        boost: false,
      };
      state = advanceState(state, [input], config);
      if (state.eventSeq.recent.some((e) => e.kind === SKYRIVER_EVENT_SHIELD_PULSE && e.tick === tick)) {
        totalContacts += 1;
      }
    }

    expect(totalContacts).toBeGreaterThan(64);
    expect(state.eventSeq.recent.length).toBeLessThanOrEqual(64);
    expect(state.eventSeq.emitted).toBeGreaterThanOrEqual(totalContacts);

    const bytes = encodeSkyriverState(state);
    expect(bytes.byteLength).toBeLessThanOrEqual(1380);

    const hydrated = decodeSkyriverState(state.tick, bytes);
    expect(hydrated).toEqual(state);
  });

  // @lab-companion contactDeterminism.test.ts#straight execution produces deterministic contact, deflection, and shield event without penetration
  it('boosted swept-contact trace prevents tunnel-through and guarantees non-negative clearance', () => {
    const boxes = indexedDrawnBoxes(SEED);
    const config = createSkyriverSimConfig(SEED, 'freefly');
    let state = createInitialState(config);

    // Max speed boost sweep
    for (let tick = 1; tick <= 80; tick += 1) {
      const input: SkyriverInput = {
        ...SKYRIVER_NEUTRAL_INPUT,
        throttle: 1,
        pitchRate: -1,
        boost: true,
      };
      state = advanceState(state, [input], config);

      const hit = nearestDrawnBox(boxes, state.flight);
      expect(hit.gapM - FLYER_COLLISION_RADIUS_M, `boosted sweep tick ${tick}`).toBeGreaterThanOrEqual(-1e-5);
    }
  });

  // @lab-companion contactDeterminism.test.ts#straight execution produces deterministic contact, deflection, and shield event without penetration
  it('quantization clearance recheck invariant holds across all contact states', () => {
    const { states } = runContactTrace(60, SEED);
    const boxes = indexedDrawnBoxes(SEED);

    for (const st of states) {
      const hit = nearestDrawnBox(boxes, st.flight);
      // Gap to box hull must never penetrate beyond rounding tolerance
      expect(hit.gapM - FLYER_COLLISION_RADIUS_M).toBeGreaterThanOrEqual(-1e-5);
    }
  });
});
