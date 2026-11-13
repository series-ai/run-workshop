import { afterAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createDeterministicMath } from '@series-inc/rundot-syncplay';
import { advanceState, createSkyriverSimConfig, FLYER_COLLISION_RADIUS_M, SKYRIVER_EVENT_SHIELD_PULSE, type SkyriverState } from '../src/sim/systems';
import { SKYRIVER_CHECKPOINT_MAX_BYTES, createSkyriverRuntime, encodeSkyriverState, decodeSkyriverState, projectSkyriverState } from '../src/sim/runtime';
import { createSkyriverIdentity } from '../src/sim/identity';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../src/sim/input';
import { interpolateSkyriverFlight } from '../src/sim/session';
import { indexedDrawnBoxes, nearestDrawnBox, sweptDrawnSphereGap, type WorldPoint } from './support/drawnMassOracle';
import { boundaryFaceById, boundaryFaceSpecimen, boundaryState, boundaryQuantize, CONTACT_BOUNDARY_SEED } from './support/contactBoundarySpecimens';

const config = createSkyriverSimConfig(CONTACT_BOUNDARY_SEED, 'freefly');
const trig = createDeterministicMath(1e6);
const nearFaceWitness: unknown[] = [];
afterAll(() => {
  if (process.env.SKYRIVER_SAVE_NEAR_FACE_WITNESS !== '1') return;
  mkdirSync('../../.plans/t2-evidence/physical-regressions', { recursive: true });
  writeFileSync('../../.plans/t2-evidence/physical-regressions/contact-near-face-final.json', JSON.stringify(nearFaceWitness, null, 2));
});

function assertCheckpoint(state: SkyriverState) {
  const bytes = encodeSkyriverState(state);
  expect(bytes.byteLength, 'encoded state byte length').toBeGreaterThan(0);
  expect(state.contactPath.length).toBeLessThanOrEqual(3);
  for (let index = 0; index < state.contactPath.length; index += 1) {
    const corner = state.contactPath[index]!;
    expect(corner.t).toBeGreaterThan(index === 0 ? 0 : state.contactPath[index - 1]!.t);
    expect(corner.t).toBeLessThanOrEqual(1);
  }
  expect(bytes.byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
  const decoded = decodeSkyriverState(state.tick, bytes);
  expect(decoded).toEqual(state);
  expect(encodeSkyriverState(decoded)).toEqual(bytes);
  return bytes;
}
function assertMotion(previous: SkyriverState, current: SkyriverState) {
  const boxes = indexedDrawnBoxes(), from = projectSkyriverState(previous, null), to = projectSkyriverState(current, previous);
  expect(boxes.length, 'indexed collision box count').toBeGreaterThan(0);
  expect(nearestDrawnBox(boxes, current.flight).gapM - FLYER_COLLISION_RADIUS_M, `final clearance:${current.tick}`).toBeGreaterThanOrEqual(-1e-5);
  expect(to.contactSnap).toBe(current.contactSnap);
  if (current.contactSnap) {
    expect(current.contactPath).toEqual([]);
    for (let step = 0; step <= 32; step += 1)
      expect(interpolateSkyriverFlight(from, to, step / 32).flight, `snap:${current.tick}:${step}/32`).toEqual(current.flight);
    return;
  }
  expect(nearestDrawnBox(boxes, previous.flight).gapM - FLYER_COLLISION_RADIUS_M).toBeGreaterThanOrEqual(-1e-5);
  const alphas = [...new Set([...Array.from({ length: 32 }, (_, index) => (index + 1) / 32), ...current.contactPath.map(corner => corner.t)])].sort((a, b) => a - b);
  let last: WorldPoint = previous.flight;
  for (const alpha of alphas) {
    const point = interpolateSkyriverFlight(from, to, alpha).flight;
    expect(nearestDrawnBox(boxes, point).gapM - FLYER_COLLISION_RADIUS_M, `drawn point:${current.tick}:${alpha}`).toBeGreaterThanOrEqual(-1e-5);
    expect(sweptDrawnSphereGap(boxes, last, point, FLYER_COLLISION_RADIUS_M), `drawn sweep:${current.tick}:${alpha}`).toBeGreaterThanOrEqual(-1e-5);
    last = point;
  }
  expect([last.x, last.y, last.z]).toEqual([current.flight.x, current.flight.y, current.flight.z]);
}
function assertRuntimeTrace(initial: SkyriverState, length = 12, neutralOnly = false) {
  const states = [initial], inputs: SkyriverInput[] = [];
  expect(states.length, 'runtime trace state population').toBeGreaterThan(0);
  const runtime = createSkyriverRuntime(createSkyriverIdentity(CONTACT_BOUNDARY_SEED, 'freefly'));
  const imported = runtime.hydrateCheckpoint(initial.tick, assertCheckpoint(initial));
  runtime.restore(imported); runtime.release(imported);
  for (let index = 0; index < length; index += 1) {
    const previous = states.at(-1)!, input = neutralOnly ? SKYRIVER_NEUTRAL_INPUT : { ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, boost: index > 5 };
    const expected = advanceState(previous, [input], config);
    const result = runtime.advance([{ frame: expected.tick, inputs: [input], commands: [], checksum: true }])[0]!;
    const state = runtime.inspect(result.checkpoint), bytes = runtime.serializeCheckpoint(result.checkpoint);
    expect(state).toEqual(expected);
    expect(bytes).toEqual(assertCheckpoint(state));
    expect(bytes.byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
    const restored = runtime.hydrateCheckpoint(state.tick, bytes);
    expect(runtime.inspect(restored)).toEqual(state);
    expect(runtime.checksum(restored)).toBe(runtime.checksum(result.checkpoint));
    runtime.release(restored); runtime.release(result.checkpoint);
    assertMotion(previous, state); states.push(state); inputs.push(input);
  }
  // Restore the actual runtime checkpoint, then replay the complete remaining input trace.
  const start = states[1]!, checkpoint = runtime.hydrateCheckpoint(start.tick, assertCheckpoint(start));
  runtime.restore(checkpoint); runtime.release(checkpoint);
  for (let index = 1; index < inputs.length; index += 1) {
    const result = runtime.advance([{ frame: states[index + 1]!.tick, inputs: [inputs[index]!], commands: [], checksum: true }])[0]!;
    expect(runtime.inspect(result.checkpoint)).toEqual(states[index + 1]);
    expect(runtime.serializeCheckpoint(result.checkpoint)).toEqual(assertCheckpoint(states[index + 1]!));
    runtime.release(result.checkpoint);
  }
  return states;
}
function secondBoundaryState(): SkyriverState {
  const initial = boundaryState({ x: 3764.4359, y: 1375.699829, z: -1286.318599 }, new THREE.Vector3(0, 0, 1));
  return { ...initial, flight: { ...initial.flight, yaw: -0.222206 } };
}
function measuredSecondContact(initial: SkyriverState) {
  const yaw = trig.wrapTurns(Math.round(initial.flight.yaw * 1e6)), dx = trig.sinTurns(yaw) / 1e6, dz = trig.cosTurns(yaw) / 1e6;
  const speed = 251.2; // Neutral input advances speed 260 toward 150 by 0.08.
  const p = initial.flight, firstRaw = config.solids.sweep(p.x, p.y, p.z, p.x + dx * speed / 30, p.y, p.z + dz * speed / 30, 14);
  expect(firstRaw).not.toBeNull();
  const first = { ...firstRaw! }, dot = dx * first.nx + dz * first.nz;
  const reflected = new THREE.Vector3(dx - 2 * dot * first.nx, -2 * dot * first.ny, dz - 2 * dot * first.nz).normalize();
  const distance = speed * 0.9 / 30 * (1 - first.fraction);
  const secondRaw = config.solids.sweep(first.x, first.y, first.z, first.x + reflected.x * distance, first.y + reflected.y * distance, first.z + reflected.z * distance, 14);
  expect(secondRaw).not.toBeNull();
  return { first, second: { ...secondRaw! } };
}

describe('real uploaded contact path boundary', () => {
  it.each([118, 142, 144].flatMap(id => [1e-6, 3e-7].map(airM => ({ id, airM }))))('D2 slide successor: clears uploaded face $id with $airM m air without a repeated pulse', ({ id, airM }) => {
    const specimen = boundaryFaceById(id, airM), initial = specimen.state;
    const incomingYaw = trig.wrapTurns(Math.round(initial.flight.yaw * 1e6));
    const rawHit = config.solids.sweep(initial.flight.x, initial.flight.y, initial.flight.z,
      initial.flight.x + trig.sinTurns(incomingYaw) / 1e6 * 251.2 / 30, initial.flight.y,
      initial.flight.z + trig.cosTurns(incomingYaw) / 1e6 * 251.2 / 30, 14);
    expect(rawHit).not.toBeNull(); expect(rawHit!.componentId).toBe(id); expect(rawHit!.interior).toBe(false);
    expect(rawHit!.fraction).toBeGreaterThan(0); expect(rawHit!.fraction).toBeLessThan(0.5e-6);
    let previous = initial, pulses = 0;
    const pulseRecords: { tick: number; componentId: number; feature: number }[] = [];
    const states = [initial];
    // This replaces the reflection law: outward heading >0.9 and retained speed 0.9.
    // Keep the clearance, motion, pulse, replay, and checkpoint limits.
    // Use 24 ticks because contact now removes at least 35 percent of speed.
    for (let tick = 1; tick <= 24; tick += 1) {
      const current = advanceState(previous, [SKYRIVER_NEUTRAL_INPUT], config);
      const pulse = current.eventSeq.recent.some(event => event.tick === tick && event.kind === SKYRIVER_EVENT_SHIELD_PULSE);
      if (pulse) {
        pulses += 1;
        const p = previous.flight, speed = p.speed + (150 - p.speed) * 0.08;
        const cp = Math.cos(p.pitch * Math.PI * 2);
        const hit = config.solids.sweep(p.x, p.y, p.z, p.x + Math.sin(p.yaw * Math.PI * 2) * cp * speed / 30,
          p.y + Math.sin(p.pitch * Math.PI * 2) * speed / 30, p.z + Math.cos(p.yaw * Math.PI * 2) * cp * speed / 30, 14);
        expect(hit, `face${id}:pulse has a real surface`).not.toBeNull();
        pulseRecords.push({ tick, componentId: hit!.componentId, feature: hit!.feature });
      }
      assertCheckpoint(current); assertMotion(previous, current);
      if (tick === 1) {
        expect(pulse).toBe(true);
        const outward = Math.sin(current.flight.yaw * 2 * Math.PI) * specimen.normal.x + Math.cos(current.flight.yaw * 2 * Math.PI) * specimen.normal.z;
        expect(outward, `face${id}:quantized heading stays outside`).toBeGreaterThan(0);
        expect(outward, `face${id}:surface tangent heading`).toBeLessThanOrEqual(2e-5);
        expect(current.flight.speed, `face${id}:positive slide speed floor`).toBeGreaterThanOrEqual(60);
        expect(current.flight.speed, `face${id}:strong head-on drag`).toBeLessThanOrEqual(65);
      }
      if (tick >= 3) expect(Math.hypot(current.flight.x - previous.flight.x, current.flight.y - previous.flight.y, current.flight.z - previous.flight.z), `face${id}:escape tick${tick}`).toBeGreaterThan(1);
      expect(Math.hypot(current.flight.x - previous.flight.x, current.flight.y - previous.flight.y, current.flight.z - previous.flight.z)).toBeLessThan(16);
      states.push(current); previous = current;
    }
    expect(pulseRecords.length, 'LAB-SLIDE-SURFACE-FLOOR: real contacts present').toBeGreaterThanOrEqual(1);
    // Slides from faces 118 and 142 reach a second component. Each surface pulses once.
    expect(pulseRecords.map(row => row.componentId), `face${id}:distinct surface sequence`).toEqual(id === 118 ? [118, 120] : id === 142 ? [142, 8096] : [id]);
    expect(pulses, `face${id}:no stationary pulse loop`).toBe(id === 144 ? 1 : 2);
    expect(Math.hypot(previous.flight.x - initial.flight.x, previous.flight.y - initial.flight.y, previous.flight.z - initial.flight.z)).toBeGreaterThan(40);
    let replay = decodeSkyriverState(states[1]!.tick, assertCheckpoint(states[1]!));
    for (let tick = 2; tick <= 24; tick += 1) {
      replay = advanceState(replay, [SKYRIVER_NEUTRAL_INPUT], config);
      expect(replay).toEqual(states[tick]);
    }
    expect(assertRuntimeTrace(initial, 24, true)).toEqual(states);
    expect(states.length, 'face escape state sequence population').toBeGreaterThan(0);
    nearFaceWitness.push({ id, airM, initialClearanceM: specimen.clearanceM, normal: specimen.normal,
      firstSweep: { ...rawHit! }, pulses, displacementM: Math.hypot(previous.flight.x - initial.flight.x, previous.flight.y - initial.flight.y, previous.flight.z - initial.flight.z), states });
  }, 60000);
  it.each(['tower', 'trim'] as const)('declares and encodes a snap for an overlapping uploaded %s', kind => {
    const specimen = boundaryFaceSpecimen(kind);
    expect(indexedDrawnBoxes().length, 'drawn collision box population').toBeGreaterThan(0);
    const start = specimen.face.clone().addScaledVector(specimen.normal, FLYER_COLLISION_RADIUS_M - 0.25);
    const initial = boundaryState(start, specimen.direction);
    expect(nearestDrawnBox(indexedDrawnBoxes(), initial.flight).gapM - 14).toBeLessThan(-0.24);
    const current = advanceState(initial, [SKYRIVER_NEUTRAL_INPUT], config);
    expect(current.contactSnap).toBe(true);
    assertCheckpoint(initial); assertCheckpoint(current); assertMotion(initial, current);
    const restored = decodeSkyriverState(current.tick, encodeSkyriverState(current));
    expect(advanceState(restored, [SKYRIVER_NEUTRAL_INPUT], config)).toEqual(advanceState(current, [SKYRIVER_NEUTRAL_INPUT], config));
    assertRuntimeTrace(initial);
  }, 60000);

  it.each([0.5, 8e-6])('keeps the safe path for a lawful face contact with %s m air', gap => {
    const specimen = boundaryFaceSpecimen(), initial = boundaryState(specimen.face.clone().addScaledVector(specimen.normal, 14 + gap), specimen.direction);
    expect(nearestDrawnBox(indexedDrawnBoxes(), initial.flight).gapM - 14).toBeGreaterThan(0);
    const current = advanceState(initial, [SKYRIVER_NEUTRAL_INPUT], config);
    expect(current.contactSnap).toBe(false);
    expect(current.contactPath.length).toBeGreaterThan(0);
    assertCheckpoint(initial); assertCheckpoint(current); assertMotion(initial, current);
    assertRuntimeTrace(initial);
  }, 60000);

  it('declares the snap for a lawful first fraction below the time grid', () => {
    const specimen = boundaryFaceSpecimen(), initial = boundaryState(specimen.face.clone().addScaledVector(specimen.normal, 14 + 1e-6), specimen.direction);
    expect(nearestDrawnBox(indexedDrawnBoxes(), initial.flight).gapM - 14).toBeGreaterThan(0);
    const target = new THREE.Vector3(initial.flight.x, initial.flight.y, initial.flight.z).addScaledVector(specimen.direction, 8);
    const raw = config.solids.sweep(initial.flight.x, initial.flight.y, initial.flight.z, target.x, target.y, target.z, 14);
    expect(raw).not.toBeNull(); expect(raw!.interior).toBe(false);
    expect(raw!.fraction).toBeGreaterThan(0); expect(raw!.fraction).toBeLessThan(0.5e-6);
    const current = advanceState(initial, [SKYRIVER_NEUTRAL_INPUT], config);
    expect(current.contactSnap).toBe(true);
    assertCheckpoint(initial); assertCheckpoint(current); assertMotion(initial, current); assertRuntimeTrace(initial);
  }, 60000);

  it('D2 slide successor: replays the former equal-time reflection corner without crossing solid mass', () => {
    const initial = secondBoundaryState(), boxes = indexedDrawnBoxes();
    expect(nearestDrawnBox(boxes, initial.flight).gapM - 14).toBeGreaterThan(0.00018);
    const { first, second } = measuredSecondContact(initial);
    if (process.env.SKYRIVER_SAVE_METRE_CONTACT_WITNESS === '1') {
      mkdirSync('../../.plans/t2-evidence/physical-regressions', { recursive: true });
      writeFileSync('../../.plans/t2-evidence/physical-regressions/contact-second-metre-back-off.json', JSON.stringify({
        sourceLaw: 'A fixed 0.0001 m back-off along the actual segment', initial, first, second,
        clearanceM: nearestDrawnBox(boxes, initial.flight).gapM - 14,
        firstT: boundaryQuantize(first.fraction), secondT: boundaryQuantize(1 - (1 - first.fraction) * (1 - second.fraction)),
        current: advanceState(initial, [SKYRIVER_NEUTRAL_INPUT], config) }, null, 2));
    }
    expect([first.componentId, second.componentId]).toEqual([112, 9508]);
    expect(second.interior).toBe(false);
    expect(second.fraction).toBeGreaterThan(0); expect(second.fraction).toBeLessThan(1e-6);
    expect(boundaryQuantize(first.fraction)).toBe(boundaryQuantize(1 - (1 - first.fraction) * (1 - second.fraction)));
    const current = advanceState(initial, [SKYRIVER_NEUTRAL_INPUT], config);
    assertCheckpoint(initial); assertCheckpoint(current); assertMotion(initial, current);
    expect(advanceState(decodeSkyriverState(current.tick, encodeSkyriverState(current)), [SKYRIVER_NEUTRAL_INPUT], config))
      .toEqual(advanceState(current, [SKYRIVER_NEUTRAL_INPUT], config));
    assertRuntimeTrace(initial);
  }, 60000);
});
