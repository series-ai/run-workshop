import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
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

import { writeFileSync } from 'node:fs';
import { advanceState, createInitialState, createSkyriverSimConfig, CHASM_BOUNDS, type SkyriverState } from '../src/sim/systems';
import { quantizeAxis, SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../src/sim/input';
import { decodeSkyriverState, encodeSkyriverState, projectSkyriverState } from '../src/sim/runtime';
import { interpolateSkyriverFlight, type SkyriverRenderState } from '../src/sim/session';
import { createFlightPresenter } from '../src/render/flightPresentation';
import { createSkyriverShuttle } from '../src/render/shuttle';
import { createCameraPoseScratch, writeCameraPose, CHASE_MIN_ALTITUDE_M } from '../src/render/cameraRig';
import { indexedDrawnBoxes, nearestDrawnBox, sweptDrawnSphereGap } from './support/drawnMassOracle';


const cameraHullReachM = (() => {
  const shuttle = createSkyriverShuttle();
  try { return shuttle.hullReachM; } finally { shuttle.dispose(); }
})();

describe('D2/D3 successor: R29b drawn-world free-flight bounds', () => {
  it.each([424242, 0, 2147483647, 4294967295])('keeps the hull and actual rig clear at all six world bounds for seed%s', seed => {
    const boxes = indexedDrawnBoxes(seed), touched = new Set<string>(), observedModeEdges = new Set<number>(), records = [];
    let minHullGapM = Infinity, minCameraGapM = Infinity, maxBoomM = 0, maxOrbitPitch = 0, maxOrbitYaw = 0, samples = 0;
    for (const direction of [-1, 1]) {
      const config = createSkyriverSimConfig(seed, 'autopilot'), presenter = createFlightPresenter(seed), camera = createCameraPoseScratch();
      presenter.resetTimeline(1);
      let previous = createInitialState(config);
      const states = [previous], inputs: SkyriverInput[] = [], modeEdges: number[] = [];
      for (let tick = 1; tick <= 720; tick += 1) {
        const yawGoal = direction * (tick < 550 ? 0.25 : -0.25), yawDelta = yawGoal - previous.flight.yaw;
        const wrappedYaw = yawDelta - Math.round(yawDelta);
        const input: SkyriverInput = tick <= 62
          ? { ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, yawRate: direction, pitchRate: 1 }
          : tick >= 620
            ? { ...SKYRIVER_NEUTRAL_INPUT, modeToggle: tick === 630 }
            : { ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, yawRate: quantizeAxis(wrappedYaw / 0.004), pitchRate: quantizeAxis(((tick < 550 ? -0.15 : 0.15) - previous.flight.pitch) / 0.002), boost: tick <= 600, modeToggle: tick === 63 };
        const current = advanceState(previous, [input], config);
        inputs.push(input); states.push(current);
        const p = projectSkyriverState(previous, null), c = projectSkyriverState(current, previous);
        const frame: SkyriverRenderState = { tick: c.tick, previous: p, current: c, ...interpolateSkyriverFlight(p, c, 0.5), localSlot: 0, status: 'offline' };
        const modeChanged = p.flight.mode !== c.flight.mode;
        if (modeChanged) {
          modeEdges.push(c.tick); observedModeEdges.add(c.tick);
          presenter.observeModeEdge(frame, 1);
        }
        const pose = { ...presenter.present(frame, 1) };
        writeCameraPose(camera, pose, frame.camera, { boost: pose.boostVisual, time: (c.tick + frame.alpha) / 30 }, config.boxes, cameraHullReachM);
        const hull = nearestDrawnBox(boxes, pose), rig = nearestDrawnBox(boxes, camera.position);
        minHullGapM = Math.min(minHullGapM, hull.gapM - 14); minCameraGapM = Math.min(minCameraGapM, rig.gapM - 8);
        maxBoomM = Math.max(maxBoomM, camera.distance); maxOrbitPitch = Math.max(maxOrbitPitch, Math.abs(frame.camera.orbitPitch)); maxOrbitYaw = Math.max(maxOrbitYaw, Math.abs(frame.camera.orbitYaw)); samples += 1;
        {
          expect(hull.gapM - 14, `seed${seed} direction${direction} drawn hull tick${tick} mass${hull.index}`).toBeGreaterThanOrEqual(0);
        }
        expect(rig.gapM - 8, `camera sphere seed${seed} tick${tick}`).toBeGreaterThanOrEqual(0);
        expect(sweptDrawnSphereGap(boxes, pose, camera.position, 8), `camera boom seed${seed} tick${tick}`).toBeGreaterThanOrEqual(0);
        expect([pose.x, pose.y, pose.z]).toEqual([frame.flight.x, frame.flight.y, frame.flight.z]);
        if (current.flight.mode === 1) {
          const raw = nearestDrawnBox(boxes, frame.flight);
          expect(raw.gapM - 14, `raw free-flight hull tick${tick}`).toBeGreaterThanOrEqual(0);
          for (const [key, value] of [['minX', current.flight.x], ['maxX', current.flight.x], ['minY', current.flight.y], ['maxY', current.flight.y], ['minZ', current.flight.z], ['maxZ', current.flight.z]] as const) if (value === CHASM_BOUNDS[key]) touched.add(key);
        }
        if (modeChanged || tick === 720 || current.flight.y === CHASM_BOUNDS.minY) records.push({ direction, tick, flight: frame.flight, camera: { ...camera, position: { ...camera.position }, target: { ...camera.target } }, hullSphereGapM: hull.gapM - 14, cameraSphereGapM: rig.gapM - 8 });
        previous = current;
      }
      expect(modeEdges).toEqual([63, 630]);
      let restored = states[500]!;
      for (let tick = 501; tick <= 720; tick += 1) { restored = advanceState(restored, [inputs[tick - 1]!], config); expect(restored, `real sim replay tick${tick}`).toEqual(states[tick]); }
    }
    const nearComponents = boxes.filter(box => box.layer === 0);
    expect(nearComponents.length).toBeGreaterThan(5000);
    const highestNearCrown = Math.max(...nearComponents.map(box => box.maxY));
    expect(CHASM_BOUNDS.maxY - 14).toBeGreaterThan(highestNearCrown);
    for (const [axis, minimum, maximum] of [['x', 'minX', 'maxX'], ['z', 'minZ', 'maxZ']] as const) {
      const lower = axis === 'x' ? Math.min(...nearComponents.map(box => box.minX)) : Math.min(...nearComponents.map(box => box.minZ));
      const upper = axis === 'x' ? Math.max(...nearComponents.map(box => box.maxX)) : Math.max(...nearComponents.map(box => box.maxZ));
      expect(lower - 14, `near-city ${axis} minimum`).toBeGreaterThanOrEqual(CHASM_BOUNDS[minimum]);
      expect(upper + 14, `near-city ${axis} maximum`).toBeLessThanOrEqual(CHASM_BOUNDS[maximum]);
    }
    expect(CHASM_BOUNDS.maxX - CHASM_BOUNDS.minX).toBeGreaterThan(6000);
    expect(CHASM_BOUNDS.maxZ - CHASM_BOUNDS.minZ).toBeGreaterThan(6000);
    // Each fixture starts in measured open air. Only real 30 Hz inputs reach the limit.
    const faces = ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'] as const;
    for (const face of faces) {
      const config = createSkyriverSimConfig(seed, 'freefly'), initial = createInitialState(config);
      const axis = face.slice(3).toLowerCase() as 'x' | 'y' | 'z';
      const sign = face.startsWith('min') ? -1 : 1;
      let start: { x: number; y: number; z: number } | undefined;
      for (let row = 0; row < 9 && !start; row += 1) for (let col = 0; col < 9 && !start; col += 1) {
        const candidate = {
          x: CHASM_BOUNDS.minX + 80 + row / 8 * (CHASM_BOUNDS.maxX - CHASM_BOUNDS.minX - 160),
          y: CHASM_BOUNDS.maxY - 60,
          z: CHASM_BOUNDS.minZ + 80 + col / 8 * (CHASM_BOUNDS.maxZ - CHASM_BOUNDS.minZ - 160),
        };
        candidate[axis] = CHASM_BOUNDS[face] - sign * 20;
        if (nearestDrawnBox(boxes, candidate).gapM > 160) start = candidate;
      }
      expect(start, `clear actual ${face} approach seed${seed}`).toBeDefined();
      let previous: SkyriverState = Object.freeze({ ...initial, flight: Object.freeze({
        ...initial.flight, ...start!, yaw: axis === 'x' ? sign * 0.25 : axis === 'z' && sign < 0 ? -0.5 : 0,
        pitch: axis === 'y' ? sign * 0.2 : 0, speed: 260,
      }) });
      const states = [previous], input = { ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, boost: true };
      const presenter = createFlightPresenter(seed), camera = createCameraPoseScratch();
      presenter.resetTimeline(1);
      for (let tick = 1; tick <= 30; tick += 1) {
        const current = advanceState(previous, [input], config);
        states.push(current);
        const p = projectSkyriverState(previous, null), c = projectSkyriverState(current, previous);
        const frame: SkyriverRenderState = { tick: c.tick, previous: p, current: c,
          ...interpolateSkyriverFlight(p, c, 0.5), localSlot: 0, status: 'offline' };
        const pose = { ...presenter.present(frame, 1) };
        expect(Math.hypot(current.flight.x - previous.flight.x, current.flight.y - previous.flight.y, current.flight.z - previous.flight.z)).toBeLessThan(16);
        for (const [component, minimum, maximum] of [['x', 'minX', 'maxX'], ['y', 'minY', 'maxY'], ['z', 'minZ', 'maxZ']] as const) {
          expect(current.flight[component]).toBeGreaterThanOrEqual(CHASM_BOUNDS[minimum]);
          expect(current.flight[component]).toBeLessThanOrEqual(CHASM_BOUNDS[maximum]);
        }
        expect(nearestDrawnBox(boxes, pose).gapM - 14, `${face} actual hull seed${seed} tick${tick}`).toBeGreaterThanOrEqual(0);
        expect(sweptDrawnSphereGap(boxes, previous.flight, current.flight, 14), `${face} actual swept hull`).toBeGreaterThanOrEqual(0);
        writeCameraPose(camera, pose, frame.camera, { boost: pose.boostVisual, time: (c.tick + frame.alpha) / 30 }, config.boxes, cameraHullReachM);
        expect(nearestDrawnBox(boxes, camera.position).gapM - 8, `${face} actual camera`).toBeGreaterThanOrEqual(0);
        expect(sweptDrawnSphereGap(boxes, pose, camera.position, 8), `${face} actual camera boom`).toBeGreaterThanOrEqual(0);
        if (current.flight[axis] === CHASM_BOUNDS[face]) touched.add(face);
        // T3 flight proof: save the real input result at each new volume face.
        if (tick === 30) records.push({ direction: sign, tick: current.tick, face,
          flight: frame.flight, previous: p, current: c, alpha: frame.alpha,
          camera: { ...camera, position: { ...camera.position }, target: { ...camera.target } },
          hullSphereGapM: nearestDrawnBox(boxes, pose).gapM - 14,
          cameraSphereGapM: nearestDrawnBox(boxes, camera.position).gapM - 8 });
        previous = current;
      }
      expect(previous.flight[axis], `${face} must be reached by actual inputs`).toBe(CHASM_BOUNDS[face]);
      const bytes = encodeSkyriverState(states[15]!);
      expect(bytes.byteLength).toBeLessThanOrEqual(1380);
      let restored = decodeSkyriverState(states[15]!.tick, bytes);
      expect(restored).toStrictEqual(states[15]);
      for (let tick = 16; tick <= 30; tick += 1) {
        restored = advanceState(restored, [input], config);
        expect(restored, `${face} checkpoint replay tick${tick}`).toStrictEqual(states[tick]);
      }
    }
    expect([...touched].sort()).toEqual([...faces].sort());
    expect(maxBoomM).toBeGreaterThan(32);
    expect(maxOrbitPitch).toBeCloseTo(0.2, 6);
    expect(maxOrbitYaw).toBeGreaterThanOrEqual(0.29);
    if (process.env.SKYRIVER_FREE_BOUNDS_OUT) writeFileSync(`${process.env.SKYRIVER_FREE_BOUNDS_OUT}-${seed}.json`, JSON.stringify({ seed, bounds: CHASM_BOUNDS, cameraMinimumAltitudeM: CHASE_MIN_ALTITUDE_M, hullRadiusM: 14, cameraRadiusM: 8, samples, touched: [...touched], minHullGapM, minCameraGapM, maxBoomM, maxOrbitPitch, maxOrbitYaw, realReplaySteps: 440, modeEdges: [...observedModeEdges], scope: 'Two actual input traces. All720 frames each. Full drawn boxes. No proxy camera or inherited exemption.', records }, null, 2));
  }, 60_000);
});
