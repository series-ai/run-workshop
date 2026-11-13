// @lab-runtime contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
// Texture stubs permit real instance uploads. They do not define physical geometry.
vi.mock('../src/render/signAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signAtlas')>();
  return { ...original, createSignAtlas: () => ({ texture: new THREE.Texture(),
    vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const),
    horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) };
});
vi.mock('../src/render/interiorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/interiorAtlas')>();
  return { ...original, createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../src/render/impostorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/impostorAtlas')>();
  return { ...original, createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../src/render/signMedia', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signMedia')>();
  return { ...original, createSignMediaAtlas: () => ({ ...original.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) };
});

import {
  advanceState,
  createInitialState,
  createSkyriverSimConfig,
  FLYER_COLLISION_RADIUS_M,
  SKYRIVER_EVENT_SHIELD_PULSE,
  type SkyriverState,
} from '../src/sim/systems';
import { SKYRIVER_CHECKPOINT_MAX_BYTES, encodeSkyriverState, decodeSkyriverState, projectSkyriverState } from '../src/sim/runtime';
import { SKYRIVER_NEUTRAL_INPUT, quantizeAxis, type SkyriverInput } from '../src/sim/input';
import { createFlightPresenter } from '../src/render/flightPresentation';
import { interpolateSkyriverFlight } from '../src/sim/session';
import { createSkyriverShuttle } from '../src/render/shuttle';
import { createCameraPoseScratch, writeCameraPose } from '../src/render/cameraRig';
import { indexedDrawnBoxes, nearestDrawnBox, sweptDrawnSphereGap, type WorldPoint } from './support/drawnMassOracle';


const cameraHullReachM = (() => {
  const shuttle = createSkyriverShuttle();
  try { return shuttle.hullReachM; } finally { shuttle.dispose(); }
})();

describe('Contact Determinism Invariant (D2)', () => {
  const SEED = 424242;

  function crownSpecimen(seed = SEED) {
    const boxes = indexedDrawnBoxes(seed);
    for (const box of boxes.filter(box => box.crown !== undefined && box.maxY - box.minY > 32)) {
      for (const axis of [0, 2] as const) for (const sign of [-1, 1]) {
        const inverse = box.inverse.elements, normal = new THREE.Vector3(inverse[axis]!, inverse[axis + 4]!, inverse[axis + 8]!).normalize().multiplyScalar(sign);
        const local = new THREE.Vector3(axis === 0 ? sign * 0.5 : 0, 0, axis === 2 ? sign * 0.5 : 0);
        const face = local.applyMatrix4(new THREE.Matrix4().fromArray(box.matrix));
        const start = face.clone().addScaledVector(normal, FLYER_COLLISION_RADIUS_M + 0.5);
        if (nearestDrawnBox(boxes, start).gapM < FLYER_COLLISION_RADIUS_M + 0.45) continue;
        const direction = normal.clone().negate();
        return { box, start, direction, yaw: Math.round(Math.atan2(direction.x, direction.z) / (2 * Math.PI) * 1e6) / 1e6 };
      }
    }
    throw new Error('REAL_DRAWN_CROWN_CONTACT_SPECIMEN_MISSING');
  }
  function crownState(seed = SEED): SkyriverState {
    const config = createSkyriverSimConfig(seed, 'freefly'), initial = createInitialState(config), specimen = crownSpecimen(seed);
    const q = (value: number) => Math.round(value * 1e6) / 1e6;
    return { ...initial, flight: { ...initial.flight, x: q(specimen.start.x), y: q(specimen.start.y), z: q(specimen.start.z),
      yaw: specimen.yaw, pitch: 0, speed: 260 } };
  }
  function stateAt(start: WorldPoint, direction: THREE.Vector3, speed: number): SkyriverState {
    const initial = createInitialState(createSkyriverSimConfig(SEED, 'freefly'));
    const q = (value: number) => Math.round(value * 1e6) / 1e6;
    return { ...initial, flight: { ...initial.flight, x: q(start.x), y: q(start.y), z: q(start.z),
      yaw: q(Math.atan2(direction.x, direction.z) / (2 * Math.PI)), pitch: 0, speed } };
  }
  function rotatedBoundarySpecimen(negativeSkew = false) {
    const boxes = indexedDrawnBoxes();
    const ranked = boxes.map(box => {
      const m = box.matrix, first = new THREE.Vector3(m[0]!, 0, m[2]!).normalize();
      const driftM = Math.abs(first.dot(new THREE.Vector3(m[8]!, 0, m[10]!))) * 0.49;
      return { box, driftM };
    }).filter(row => row.driftM > 1e-5 && row.box.maxY - row.box.minY > 64)
      .sort((a, b) => b.driftM - a.driftM);
    for (const { box, driftM } of ranked) for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const first = new THREE.Vector3(box.matrix[0]!, 0, box.matrix[2]!).normalize();
      if (negativeSkew && x * z * first.dot(new THREE.Vector3(box.matrix[8]!, 0, box.matrix[10]!)) >= 0) continue;
      const inverse = box.inverse.elements, normal = new THREE.Vector3(inverse[0]!, inverse[4]!, inverse[8]!).normalize().multiplyScalar(x);
      const y = Math.max(box.minY + 32, Math.min(box.maxY - 32, 700));
      const face = new THREE.Vector3(x * 0.5, (y - box.matrix[13]!) / box.matrix[5]!, z * 0.49)
        .applyMatrix4(new THREE.Matrix4().fromArray(box.matrix));
      const start = face.addScaledVector(normal, 14.5);
      if (nearestDrawnBox(boxes, start).gapM < 14.45) continue;
      return { box, driftM, start, direction: normal.negate() };
    }
    throw new Error('REAL_FLOAT32_ROTATED_BOUNDARY_SPECIMEN_MISSING');
  }
  function clearAirSpecimen(kind: 'diagonal' | 'split-crown' | 'bridge') {
    const boxes = indexedDrawnBoxes();
    const candidates: { start: THREE.Vector3; direction: THREE.Vector3; label: string }[] = [];
    if (kind === 'split-crown') {
      const crowns = new Map<number, typeof boxes>();
      for (const box of boxes) if (box.crown === 'split') crowns.set(box.ownerQ, [...(crowns.get(box.ownerQ) ?? []), box]);
      for (const siblings of crowns.values()) if (siblings.length === 2) {
        const [a, b] = siblings, m = a!.matrix;
        const middle = new THREE.Vector3((m[12]! + b!.matrix[12]!) / 2, Math.min(a!.maxY, b!.maxY) - 18,
          (m[14]! + b!.matrix[14]!) / 2);
        const difference = new THREE.Vector3(b!.matrix[12]! - m[12]!, 0, b!.matrix[14]! - m[14]!);
        const direction = new THREE.Vector3(-difference.z, 0, difference.x).normalize();
        candidates.push({ start: middle.clone().addScaledVector(direction, -20), direction,
          label: `split-crown:${a!.sourceIndex}:${b!.sourceIndex}` });
      }
    } else for (const box of boxes) {
      if (kind === 'bridge' && box.trimKind === 6) {
        const direction = new THREE.Vector3(box.matrix[0]!, 0, box.matrix[2]!).normalize();
        const middle = new THREE.Vector3(box.matrix[12]!, box.minY - 22, box.matrix[14]!);
        candidates.push({ start: middle.addScaledVector(direction, -20), direction, label: `bridge:${box.sourceIndex}` });
      }
      if (kind === 'diagonal' && box.sourceKind === 'tower' && Math.abs(box.matrix[2]!) > 30
        && box.maxY > 250 && box.minY < 700) {
        candidates.push({ start: new THREE.Vector3(box.maxX - 4, Math.min(box.maxY - 24, 700), box.maxZ - 4),
          direction: new THREE.Vector3(-1, 0, 0), label: `diagonal:${box.sourceIndex}` });
      }
    }
    for (const candidate of candidates) {
      const end = candidate.start.clone().addScaledVector(candidate.direction, kind === 'diagonal' ? 16 : 40);
      if (nearestDrawnBox(boxes, candidate.start).gapM < 14.25 || nearestDrawnBox(boxes, end).gapM < 14.25) continue;
      if (sweptDrawnSphereGap(boxes, candidate.start, end, 14) < 0.25) continue;
      return candidate;
    }
    throw new Error(`REAL_DRAWN_AIR_SPECIMEN_MISSING:${kind}`);
  }
  function assertCrownSlide(before: SkyriverState, after: SkyriverState, seed = SEED): void {
    const specimen = crownSpecimen(seed);
    const forward = new THREE.Vector3(
      Math.sin(after.flight.yaw * Math.PI * 2) * Math.cos(after.flight.pitch * Math.PI * 2),
      Math.sin(after.flight.pitch * Math.PI * 2),
      Math.cos(after.flight.yaw * Math.PI * 2) * Math.cos(after.flight.pitch * Math.PI * 2),
    );
    expect(before.flight.speed, 'LAB-SLIDE-IMPACT-FLOOR: fast incoming craft').toBeGreaterThanOrEqual(200);
    expect(after.flight.speed, 'LAB-SLIDE-MOTION-FLOOR: craft continues to move').toBeGreaterThanOrEqual(40);
    expect(forward.length(), 'LAB-SLIDE-HEADING-FLOOR: unit forward direction').toBeGreaterThanOrEqual(0.99);
    expect(after.flight.speed, 'Head-on crown contact removes at least 30 percent of speed').toBeLessThanOrEqual(before.flight.speed * 0.7);
    expect(Math.abs(forward.dot(specimen.direction)), 'Crown slide follows the uploaded surface tangent').toBeLessThanOrEqual(2e-5);
    expect(Math.abs(after.flight.pitch), 'Crown slide stays near horizontal').toBeLessThanOrEqual(0.04);
  }

  function runContactTrace(length = 60, seed = SEED): {
    readonly states: SkyriverState[];
    readonly inputs: SkyriverInput[];
    readonly contactTicks: number[];
  } {
    const config = createSkyriverSimConfig(seed, 'freefly');
    let state = crownState(seed);
    const states: SkyriverState[] = [state];
    const inputs: SkyriverInput[] = [];
    const contactTicks: number[] = [];

    for (let tick = 1; tick <= length; tick += 1) {
      const input: SkyriverInput = {
        ...SKYRIVER_NEUTRAL_INPUT,
        throttle: 1,
        pitchRate: 0,
        boost: tick > 15,
      };
      inputs.push(input);
      state = advanceState(state, [input], config);
      states.push(state);

      if (state.eventSeq.recent.some((e) => e.kind === SKYRIVER_EVENT_SHIELD_PULSE && e.tick === tick)) {
        contactTicks.push(tick);
        if (contactTicks.length === 1) assertCrownSlide(states[tick - 1]!, state, seed);
      }
    }

    return { states, inputs, contactTicks };
  }

  it.each([0, 45, 75])('slides along a real crown at impact angle %s with an incoming climb', angle => {
    const config = createSkyriverSimConfig(SEED, 'freefly'), specimen = crownSpecimen();
    const tangent = new THREE.Vector3(specimen.direction.z, 0, -specimen.direction.x);
    const direction = specimen.direction.clone().multiplyScalar(Math.cos(angle * Math.PI / 180))
      .addScaledVector(tangent, Math.sin(angle * Math.PI / 180));
    const incoming = crownState();
    const state = { ...incoming, flight: { ...incoming.flight,
      yaw: Math.round(Math.atan2(direction.x, direction.z) / (2 * Math.PI) * 1e6) / 1e6, pitch: 0.05 } };
    const after = advanceState(state, [{ ...SKYRIVER_NEUTRAL_INPUT, throttle: 1 }], config);
    const forward = new THREE.Vector3(Math.sin(after.flight.yaw * Math.PI * 2) * Math.cos(after.flight.pitch * Math.PI * 2),
      Math.sin(after.flight.pitch * Math.PI * 2), Math.cos(after.flight.yaw * Math.PI * 2) * Math.cos(after.flight.pitch * Math.PI * 2));
    expect(after.eventSeq.recent.length, 'LAB-ANGLE-CONTACT-FLOOR: real crown hit').toBeGreaterThanOrEqual(1);
    expect(state.flight.speed, 'LAB-ANGLE-SPEED-FLOOR: fast incoming craft').toBe(260);
    expect(after.flight.speed, 'LAB-ANGLE-SLIDE-FLOOR: moving after contact').toBeGreaterThanOrEqual(60);
    expect(after.flight.speed, 'Each incidence loses at least 35 percent of speed').toBeLessThanOrEqual(169);
    expect(Math.abs(forward.dot(specimen.direction)), 'The heading follows the real surface tangent').toBeLessThanOrEqual(2e-5);
    expect(Math.abs(after.flight.pitch), 'Contact reduces the climb toward horizontal').toBeLessThanOrEqual(0.04);
    expect(config.solids.gap(after.flight.x, after.flight.y, after.flight.z), 'Quantized slide clears the full solid set').toBeGreaterThanOrEqual(FLYER_COLLISION_RADIUS_M);
  });

  it('slows a minimum-throttle crown hit and recovers speed without a jump', () => {
    const config = createSkyriverSimConfig(SEED, 'freefly'), fixture = crownState();
    const incoming = { ...fixture, flight: { ...fixture.flight, speed: 40 } };
    const input = { ...SKYRIVER_NEUTRAL_INPUT, throttle: -1 };
    const after = advanceState(incoming, [input], config);
    const next = advanceState(after, [input], config);
    expect(after.eventSeq.recent.length, 'LAB-LOW-SPEED-CONTACT-FLOOR: real crown hit').toBeGreaterThanOrEqual(1);
    expect(Math.hypot(after.flight.x - incoming.flight.x, after.flight.y - incoming.flight.y, after.flight.z - incoming.flight.z),
      'LAB-LOW-SPEED-MOTION-FLOOR: contact motion continues').toBeGreaterThanOrEqual(0.5);
    expect(after.flight.speed, 'Contact floor retains motion').toBe(10);
    expect(next.flight.speed, 'Normal acceleration recovers speed over time').toBe(12.4);
    expect(config.solids.gap(next.flight.x, next.flight.y, next.flight.z), 'Low-speed slide clears the full solid set').toBeGreaterThanOrEqual(FLYER_COLLISION_RADIUS_M);
  });

  it('T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration', () => {
    const boxes = indexedDrawnBoxes(SEED);
    const { states, contactTicks } = runContactTrace(60, SEED);
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    expect(contactTicks.length, 'LAB-CONTACT-POPULATION: contact ticks present').toBeGreaterThan(0);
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

    // The complete heading changes at a real uploaded crown.
    expect([stateAtContact.flight.yaw, stateAtContact.flight.pitch]).not.toEqual([prev.flight.yaw, prev.flight.pitch]);

    // Verify clearance against all authoritative block boxes
    for (let i = 0; i < states.length; i += 1) {
      const st = states[i]!;
      const hit = nearestDrawnBox(boxes, st.flight);
      expect(hit.gapM - FLYER_COLLISION_RADIUS_M, `tick ${i} clearance`).toBeGreaterThanOrEqual(-1e-5);
    }
  });

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('replay determinism: running the identical trace produces strictly equal states', () => {
    const runA = runContactTrace(60, SEED);
    const runB = runContactTrace(60, SEED);
    expect(runA.contactTicks.length, 'LAB-CONTACT-POPULATION: contact ticks present').toBeGreaterThan(0);

    expect(runA.contactTicks).toEqual(runB.contactTicks);
    for (let tick = 0; tick <= 60; tick += 1) {
      expect(runA.states[tick]).toEqual(runB.states[tick]);
    }
  });

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('rollback determinism: restore-resimulate reproduces identical contact states', () => {
    const config = createSkyriverSimConfig(SEED, 'freefly');
    const { states, inputs, contactTicks } = runContactTrace(60, SEED);
    expect(contactTicks.length, 'LAB-CONTACT-POPULATION: contact ticks present').toBeGreaterThan(0);

    const rollbackTick = contactTicks[0]! - 1;
    let rolled = states[rollbackTick]!;

    for (let tick = rollbackTick + 1; tick <= 60; tick += 1) {
      rolled = advanceState(rolled, [inputs[tick - 1]!], config);
      expect(rolled).toEqual(states[tick]);
    }
  });

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('hydration determinism: encodes and decodes contact state with bounded checkpoint size', () => {
    const { states, contactTicks } = runContactTrace(60, SEED);
    expect(contactTicks.length, 'LAB-CONTACT-POPULATION: contact ticks present').toBeGreaterThan(0);
    const contactTick = contactTicks[0]!;
    const contactState = states[contactTick]!;

    const bytes = encodeSkyriverState(contactState);
    expect(bytes.byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);

    const hydrated = decodeSkyriverState(contactTick, bytes);
    expect(hydrated).toEqual(contactState);
  });

  it('T1 deliberate safe crown re-entry retains tick and events through 65 real contacts', () => {
    const config = createSkyriverSimConfig(SEED, 'freefly'), fixture = crownState(), boxes = indexedDrawnBoxes();
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    let state = fixture;
    const events: SkyriverState['eventSeq']['recent'][number][] = [];
    expect(nearestDrawnBox(boxes, fixture.flight).gapM - FLYER_COLLISION_RADIUS_M).toBeGreaterThan(0.45);
    // Each step returns to the same clear incoming flight and keeps the tick and event history.
    // The old pursuit trace now escapes after contact damping and cannot fill the history.
    for (let tick = 1; tick <= 65; tick += 1) {
      const incoming = { ...state, flight: fixture.flight, contactPath: [], contactSnap: false };
      state = advanceState(incoming, [SKYRIVER_NEUTRAL_INPUT], config);
      assertCrownSlide(incoming, state);
      expect(state.tick).toBe(tick);
      const emitted = state.eventSeq.recent.filter(event => event.tick === tick);
      expect(emitted.length, `real contact tick${tick}`).toBe(1);
      expect(emitted[0]!.kind).toBe(SKYRIVER_EVENT_SHIELD_PULSE);
      expect(emitted[0]!.id).toBe(tick - 1);
      expect(emitted[0]!.value).toBeGreaterThan(0);
      events.push(emitted[0]!);
      expect(state.eventSeq.emitted).toBe(tick);
      expect(nearestDrawnBox(boxes, state.flight).gapM - FLYER_COLLISION_RADIUS_M).toBeGreaterThanOrEqual(-1e-5);
      const bytes = encodeSkyriverState(state);
      expect(bytes.byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
      const restored = decodeSkyriverState(state.tick, bytes);
      expect(restored).toEqual(state);
      expect(encodeSkyriverState(restored)).toEqual(bytes);
      expect(advanceState({ ...restored, flight: fixture.flight, contactPath: [], contactSnap: false }, [SKYRIVER_NEUTRAL_INPUT], config))
        .toEqual(advanceState({ ...state, flight: fixture.flight, contactPath: [], contactSnap: false }, [SKYRIVER_NEUTRAL_INPUT], config));
    }
    expect(events.length).toBe(65);
    expect(state.eventSeq.emitted).toBe(65);
    expect(state.eventSeq.recent.length).toBe(64);
    expect(state.eventSeq.recent).toEqual(events.slice(1));
    expect(state.eventSeq.recent.map(event => ({ id: event.id, tick: event.tick })))
      .toEqual(Array.from({ length: 64 }, (_, index) => ({ id: index + 1, tick: index + 2 })));
  }, 60000);

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('boosted swept-contact trace prevents tunnel-through and guarantees non-negative clearance', () => {
    const boxes = indexedDrawnBoxes(SEED);
    const config = createSkyriverSimConfig(SEED, 'freefly');
    let state = crownState();
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);

    // Max speed boost sweep
    for (let tick = 1; tick <= 80; tick += 1) {
      const input: SkyriverInput = {
        ...SKYRIVER_NEUTRAL_INPUT,
        throttle: 1,
        pitchRate: 0,
        boost: true,
      };
      const previous = state;
      state = advanceState(state, [input], config);
      if (tick === 1) assertCrownSlide(previous, state);

      const hit = nearestDrawnBox(boxes, state.flight);
      expect(hit.gapM - FLYER_COLLISION_RADIUS_M, `boosted sweep tick ${tick}`).toBeGreaterThanOrEqual(-1e-5);
    }
  });

  it('T1 exact affine sphere query rejects a false hit at a clear Float32 corner boundary', () => {
    const specimen = rotatedBoundarySpecimen(true), boxes = indexedDrawnBoxes(), config = createSkyriverSimConfig(SEED, 'freefly');
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    const normal = specimen.direction.clone().negate();
    const face = specimen.start.clone().addScaledVector(specimen.direction, 14.5);
    const start = face.addScaledVector(normal, 14 + 2e-6);
    const tangent = new THREE.Vector3(specimen.box.matrix[8]!, 0, specimen.box.matrix[10]!).normalize();
    const end = start.clone().addScaledVector(normal, 1).addScaledVector(tangent, 0.5);
    expect(nearestDrawnBox(boxes, start).gapM - 14).toBeGreaterThan(1e-6);
    expect(sweptDrawnSphereGap(boxes, start, end, 14)).toBeGreaterThan(1e-6);
    expect(config.solids.sweep(start.x, start.y, start.z, end.x, end.y, end.z, 14),
      `false corner hit:${specimen.box.sourceKind}:${specimen.box.sourceIndex}:ideal-yaw-drift${specimen.driftM}`).toBeNull();
  }, 60000);

  it('T1 exact affine query reaches the uploaded long-part corner at the 14m sphere boundary', () => {
    const specimen = rotatedBoundarySpecimen(), boxes = indexedDrawnBoxes(), config = createSkyriverSimConfig(SEED, 'freefly');
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    expect(specimen.driftM, 'A single ideal yaw loses more than the allowed clearance tolerance here.').toBeGreaterThan(1e-5);
    const end = specimen.start.clone().addScaledVector(specimen.direction, 16);
    const beforeContact = specimen.start.clone().addScaledVector(specimen.direction, 0.5 - 2e-5);
    expect(sweptDrawnSphereGap(boxes, specimen.start, beforeContact, 14)).toBeGreaterThan(1e-5);
    const hit = config.solids.sweep(specimen.start.x, specimen.start.y, specimen.start.z, end.x, end.y, end.z, 14);
    expect(hit, `long-part:${specimen.box.sourceKind}:${specimen.box.sourceIndex}`).not.toBeNull();
    expect(Math.abs(hit!.fraction * 16 - 0.5), `ideal-yaw-drift${specimen.driftM}`).toBeLessThanOrEqual(1e-5);
    const center = specimen.start.clone().addScaledVector(specimen.direction, hit!.fraction * 16);
    expect(Math.abs(nearestDrawnBox(boxes, center).gapM - 14)).toBeLessThanOrEqual(1e-5);
  }, 60000);

  it.each(['diagonal', 'split-crown', 'bridge'] as const)('T1 keeps actual %s air openings free of false shield contacts', kind => {
    const specimen = clearAirSpecimen(kind), boxes = indexedDrawnBoxes(), config = createSkyriverSimConfig(SEED, 'freefly');
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    let state = stateAt(specimen.start, specimen.direction, kind === 'diagonal' ? 40 : 120);
    let travelled = 0;
    for (let tick = 1; tick <= 4; tick += 1) {
      const previous = state;
      state = advanceState(state, [{ ...SKYRIVER_NEUTRAL_INPUT, throttle: 0 }], config);
      expect(state.eventSeq.recent.some(event => event.kind === SKYRIVER_EVENT_SHIELD_PULSE && event.tick === state.tick), specimen.label).toBe(false);
      expect(nearestDrawnBox(boxes, state.flight).gapM - 14, specimen.label).toBeGreaterThanOrEqual(-1e-5);
      expect(sweptDrawnSphereGap(boxes, previous.flight, state.flight, 14), specimen.label).toBeGreaterThanOrEqual(-1e-5);
      const step = new THREE.Vector3(state.flight.x - previous.flight.x, state.flight.y - previous.flight.y, state.flight.z - previous.flight.z);
      expect(step.length(), specimen.label).toBeLessThan(16);
      expect(step.dot(specimen.direction), specimen.label).toBeGreaterThan(0);
      travelled += step.length();
    }
    expect(travelled, specimen.label).toBeGreaterThan(4);
  }, 60000);

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('T1 contact interpolation follows a clear motion path around actual crown corners', () => {
    const boxes = indexedDrawnBoxes(), { states } = runContactTrace();
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    expect(states.length, 'LAB-CONTACT-POPULATION: contact states present').toBeGreaterThan(0);
    for (let tick = 1; tick < states.length; tick += 1) {
      const previous = projectSkyriverState(states[tick - 1]!, null), current = projectSkyriverState(states[tick]!, states[tick - 1]!);
      let from: WorldPoint = previous.flight;
      for (let step = 1; step <= 32; step += 1) {
        const point = interpolateSkyriverFlight(previous, current, step / 32).flight;
        expect(nearestDrawnBox(boxes, point).gapM - FLYER_COLLISION_RADIUS_M, `tick${tick}:alpha${step}/32`).toBeGreaterThanOrEqual(-1e-5);
        expect(sweptDrawnSphereGap(boxes, from, point, FLYER_COLLISION_RADIUS_M), `tick${tick}:motion segment${step}`).toBeGreaterThanOrEqual(-1e-5);
        from = point;
      }
      expect([from.x, from.y, from.z]).toEqual([current.flight.x, current.flight.y, current.flight.z]);
    }
  }, 60000);

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('T1 uses one physical world pose through tour, free flight and interrupted joins', () => {
    const config = createSkyriverSimConfig(SEED, 'autopilot'), boxes = indexedDrawnBoxes(), presenter = createFlightPresenter(SEED);
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    presenter.resetTimeline(1);
    let previous = createInitialState(config);
    const toggles = [60, 100, 110, 150];
    for (let tick = 1; tick <= 180; tick += 1) {
      const current = advanceState(previous, [{ ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, boost: true, modeToggle: toggles.includes(tick) }], config);
      const from = projectSkyriverState(previous, null), to = projectSkyriverState(current, previous);
      expect(Math.hypot(current.flight.x - previous.flight.x, current.flight.y - previous.flight.y, current.flight.z - previous.flight.z), `world step${tick}`).toBeLessThanOrEqual(16);
      for (const alpha of [0.125, 0.5, 0.875]) {
        const frame = { tick: current.tick, previous: from, current: to, ...interpolateSkyriverFlight(from, to, alpha), localSlot: 0, status: 'offline' as const };
        if (from.flight.mode !== to.flight.mode) presenter.observeModeEdge(frame, 1);
        const drawn = presenter.present(frame, 1);
        expect([drawn.x, drawn.y, drawn.z], `one world pose:${tick}:${alpha}`).toEqual([frame.flight.x, frame.flight.y, frame.flight.z]);
        expect(nearestDrawnBox(boxes, drawn).gapM - 14, `world hull:${tick}:${alpha}`).toBeGreaterThanOrEqual(-1e-5);
      }
      previous = current;
    }
  }, 60000);

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('T1 sweeps the final boosted 8m camera sphere against actual crowns and trim members', () => {
    const boxes = indexedDrawnBoxes(), config = createSkyriverSimConfig(SEED, 'freefly'), { states } = runContactTrace(8);
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    expect(states.length, 'LAB-CONTACT-POPULATION: contact states present').toBeGreaterThan(0);
    for (const state of states) for (const orbitYaw of [-0.45, -0.25, 0, 0.25, 0.45])
      for (const orbitPitch of [-0.2, 0, 0.2]) for (const boost of [0, 1]) for (const time of [0, 0.6]) {
        const camera = { orbitYaw, orbitPitch }, effects = { boost, time }, pose = createCameraPoseScratch();
        writeCameraPose(pose, state.flight, camera, effects, config.boxes, cameraHullReachM);
        expect(nearestDrawnBox(boxes, pose.position).gapM - 8, `camera:${state.tick}:${orbitYaw}:${orbitPitch}:${boost}:${time}`).toBeGreaterThanOrEqual(-1e-5);
        expect(sweptDrawnSphereGap(boxes, state.flight, pose.position, 8), `camera boom:${state.tick}:${orbitYaw}:${orbitPitch}:${boost}:${time}`).toBeGreaterThanOrEqual(-1e-5);
        const repeat = createCameraPoseScratch();
        writeCameraPose(repeat, state.flight, camera, effects, config.boxes, cameraHullReachM);
        expect(repeat).toEqual(pose);
      }
  }, 60000);

  // @lab-companion contactDeterminism.test.ts#T1 real uploaded crown skim produces contact, deflection, and a shield event without penetration
  it('quantization clearance recheck invariant holds across all contact states', () => {
    const { states } = runContactTrace(60, SEED);
    const boxes = indexedDrawnBoxes(SEED);
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    expect(states.length, 'LAB-CONTACT-POPULATION: contact states present').toBeGreaterThan(0);

    for (const st of states) {
      const hit = nearestDrawnBox(boxes, st.flight);
      // Gap to box hull must never penetrate beyond rounding tolerance
      expect(hit.gapM - FLYER_COLLISION_RADIUS_M).toBeGreaterThanOrEqual(-1e-5);
    }
  });
});
