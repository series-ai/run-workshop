// @lab-runtime labTrafficState.test.ts#observes admitted hull rows through tier changes
// The state case checks admitted traffic rows after real tier changes. Pure geometry and path controls remain separate.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';


import { advanceState, createInitialState, createSkyriverSimConfig } from '../src/sim/systems';
import { SKYRIVER_NEUTRAL_INPUT } from '../src/sim/input';
import { projectSkyriverState } from '../src/sim/runtime';
import { interpolateSkyriverFlight, type SkyriverRenderState } from '../src/sim/session';

import { CANYON_LOOP_LENGTH_M } from '../src/render/canyonWarp';
import {
  autopilotTrackPose,
  createWorldWakeSamples,
  sampleWorldWake,
  SHUTTLE_DRAW_PITCH_SHARE,
  SHUTTLE_WAKE_WELD_BLEND_M,
  type ShuttleWakePose,
  type TrackPose,
} from '../src/render/flightPresentation';
import {
  createSkyriverShuttle,
  SHUTTLE_NOZZLE_ROOTS_LOCAL,
  SHUTTLE_WING_TIPS_LOCAL,
  SHUTTLE_WAKE_SAMPLE_COUNT,
} from '../src/render/shuttle';

function makeWakePose(overrides: Partial<ShuttleWakePose> = {}): ShuttleWakePose {
  return {
    x: 12,
    y: 28,
    z: -340,
    yaw: 0.17,
    pitch: -0.045,
    roll: 0.035,
    mode: 0,
    boostVisual: 0,
    canyonV: 820,
    wakeTrackV: 820,
    wakeTrackWeight: 1,
    ...overrides,
  };
}

function trackScratch(): TrackPose {
  return { cutFade: 0, v: 0, lateral: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
}

function poseAtTrack(v: number, overrides: Partial<ShuttleWakePose> = {}): ShuttleWakePose {
  const track = autopilotTrackPose(v, trackScratch());
  return makeWakePose({
    x: track.x,
    y: track.y,
    z: track.z,
    yaw: track.yaw,
    pitch: track.pitch,
    roll: track.roll,
    canyonV: v,
    wakeTrackV: v,
    ...overrides,
  });
}

function maxArrayDelta(a: Float32Array, b: Float32Array): number {
  let max = 0;
  for (let i = 0; i < a.length; i += 1) max = Math.max(max, Math.abs(a[i]! - b[i]!));
  return max;
}

describe('shuttle wing streams and engine effects', () => {
  // @lab-companion labTrafficState.test.ts#observes admitted hull rows through tier changes
  it('welds both world ribbons to the actual wing tips at nonzero pitch and bank', () => {
    const pose = makeWakePose();
    const wake = createWorldWakeSamples();
    sampleWorldWake(pose, 3.25, wake);

    const shuttle = createSkyriverShuttle();
    shuttle.setPose(
      pose.x,
      pose.y,
      pose.z,
      pose.yaw,
      pose.pitch * SHUTTLE_DRAW_PITCH_SHARE,
      pose.roll,
    );
    const hull = shuttle.objects[0]!;
    hull.updateMatrixWorld(true);

    for (let nozzle = 0; nozzle < 2; nozzle += 1) {
      const local = SHUTTLE_WING_TIPS_LOCAL[nozzle]!;
      const expected = new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(hull.matrixWorld);
      const centers = nozzle === 0 ? wake.leftCenters : wake.rightCenters;
      expect(centers[0]).toBeCloseTo(expected.x, 4);
      expect(centers[1]).toBeCloseTo(expected.y, 4);
      expect(centers[2]).toBeCloseTo(expected.z, 4);
    }
    shuttle.dispose();
  });

  // @lab-companion labTrafficState.test.ts#observes admitted hull rows through tier changes
  it('uses the exact autopilot route mapping after the weld', () => {
    const pose = poseAtTrack(2345.75, { boostVisual: 0.7 });
    const wake = createWorldWakeSamples();
    sampleWorldWake(pose, 1.75, wake);

    const probe = trackScratch();
    const shuttle = createSkyriverShuttle();
    const hull = shuttle.objects[0]!;
    for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
      const distance = wake.lengthM * i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
      if (distance < SHUTTLE_WAKE_WELD_BLEND_M + 0.01) continue;
      autopilotTrackPose(pose.canyonV - distance, probe);
      const offset = i * 3;
      expect(wake.routeCenters[offset]).toBeCloseTo(probe.x, 3);
      expect(wake.routeCenters[offset + 1]).toBeCloseTo(probe.y, 3);
      expect(wake.routeCenters[offset + 2]).toBeCloseTo(probe.z, 3);
      shuttle.setPose(wake.centers[offset]!, wake.centers[offset + 1]!, wake.centers[offset + 2]!,
        probe.yaw, probe.pitch * SHUTTLE_DRAW_PITCH_SHARE, probe.roll);
      hull.updateMatrixWorld(true);
      for (const [wing, centers] of [[0, wake.leftCenters], [1, wake.rightCenters]] as const) {
        const expected = new THREE.Vector3(...SHUTTLE_WING_TIPS_LOCAL[wing]).applyMatrix4(hull.matrixWorld);
        expect(centers[offset]).toBeCloseTo(expected.x, 3);
        expect(centers[offset + 1]).toBeCloseTo(expected.y, 3);
        expect(centers[offset + 2]).toBeCloseTo(expected.z, 3);
      }
      const left = new THREE.Vector3().fromArray(wake.leftCenters, offset);
      const right = new THREE.Vector3().fromArray(wake.rightCenters, offset);
      const span = new THREE.Vector3(...SHUTTLE_WING_TIPS_LOCAL[0]).distanceTo(new THREE.Vector3(...SHUTTLE_WING_TIPS_LOCAL[1]));
      expect(left.distanceTo(right)).toBeCloseTo(span, 3);
    }
    shuttle.dispose();
  });

  it('retains distinct accepted wing paths from the real simulation across repeat and rewind', () => {
    const config = createSkyriverSimConfig(424242, 'autopilot');
    let state = createInitialState(config);
    const history: SkyriverRenderState[] = [];
    for (let tick = 1; tick <= 240; tick += 1) {
      const next = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], config);
      const previous = projectSkyriverState(state, null), current = projectSkyriverState(next, state);
      history.push({ tick: current.tick, previous, current, ...interpolateSkyriverFlight(previous, current, 1), localSlot: 0, status: 'offline' });
      state = next;
    }
    const flight = history.at(-1)!.current.flight;
    const route = autopilotTrackPose(flight.routeU, trackScratch());
    const pose = makeWakePose({ x: flight.x, y: flight.y, z: flight.z, yaw: flight.yaw, pitch: flight.pitch,
      roll: route.roll, canyonV: flight.routeU, wakeTrackV: flight.routeU });
    const wake = createWorldWakeSamples();
    sampleWorldWake(pose, 8, wake, history, 240);
    expect(wake.lengthM).toBe(80);
    const shuttle = createSkyriverShuttle(), hull = shuttle.objects[0]!;
    const centers = [new THREE.Vector3(pose.x, pose.y, pose.z)];
    const wings: THREE.Vector3[][] = [[], []];
    const distances = [0];
    const add = (position: THREE.Vector3, yaw: number, pitch: number, roll: number): void => {
      shuttle.setPose(position.x, position.y, position.z, yaw, pitch * SHUTTLE_DRAW_PITCH_SHARE, roll);
      hull.updateMatrixWorld(true);
      for (let wing = 0; wing < 2; wing += 1) wings[wing]!.push(new THREE.Vector3(...SHUTTLE_WING_TIPS_LOCAL[wing]!).applyMatrix4(hull.matrixWorld));
    };
    add(centers[0]!, pose.yaw, pose.pitch, pose.roll);
    for (let index = history.length - 2; index >= 0 && distances.at(-1)! < wake.lengthM; index -= 1) {
      const row = history[index]!.current, past = row.flight;
      expect(past.freeWeight).toBe(0);
      expect(row.contactSnap).toBe(false);
      expect(row.contactPath).toHaveLength(0);
      const position = new THREE.Vector3(past.x, past.y, past.z);
      distances.push(distances.at(-1)! + position.distanceTo(centers.at(-1)!));
      centers.push(position);
      const track = autopilotTrackPose(past.routeU, trackScratch());
      add(position, past.yaw, past.pitch, track.roll);
    }
    let checked = 0;
    for (let sample = 1; sample < SHUTTLE_WAKE_SAMPLE_COUNT; sample += 1) {
      const distance = wake.lengthM * sample / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
      if (distance < SHUTTLE_WAKE_WELD_BLEND_M) continue;
      const end = distances.findIndex(d => d >= distance), start = end - 1;
      expect(end).toBeGreaterThan(0);
      const weight = (distance - distances[start]!) / (distances[end]! - distances[start]!);
      for (const [wing, actual] of [[0, wake.leftCenters], [1, wake.rightCenters]] as const) {
        const expected = wings[wing]![start]!.clone().lerp(wings[wing]![end]!, weight);
        expect(new THREE.Vector3().fromArray(actual, sample * 3).distanceTo(expected)).toBeLessThan(0.001);
      }
      expect(new THREE.Vector3().fromArray(wake.leftCenters, sample * 3)
        .distanceTo(new THREE.Vector3().fromArray(wake.rightCenters, sample * 3))).toBeGreaterThan(7);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(20);
    const left = wake.leftCenters.slice(), right = wake.rightCenters.slice();
    sampleWorldWake(pose, 8, wake, history, 240);
    expect(wake.leftCenters).toEqual(left); expect(wake.rightCenters).toEqual(right);
    sampleWorldWake(pose, 9, wake, history, 240);
    sampleWorldWake(pose, 8, wake, history, 240);
    expect(wake.leftCenters).toEqual(left); expect(wake.rightCenters).toEqual(right);
    shuttle.dispose();
  });

  // @lab-companion labTrafficState.test.ts#observes admitted hull rows through tier changes
  it('repeats after rewind and keeps the tail independent of current bank', () => {
    const pose = poseAtTrack(1960.5, { boostVisual: 0.8 });
    const wake = createWorldWakeSamples();
    const leftBuffer = wake.leftCenters;
    const rightBuffer = wake.rightCenters;
    sampleWorldWake(pose, 4.5, wake);
    const firstLeft = wake.leftCenters.slice();
    const firstRight = wake.rightCenters.slice();
    sampleWorldWake(pose, 9, wake);
    sampleWorldWake(pose, 4.5, wake);
    expect(wake.leftCenters).toBe(leftBuffer);
    expect(wake.rightCenters).toBe(rightBuffer);
    expect(wake.leftCenters).toEqual(firstLeft);
    expect(wake.rightCenters).toEqual(firstRight);

    const banked = createWorldWakeSamples();
    const unbanked = createWorldWakeSamples();
    sampleWorldWake({ ...pose, roll: 0.12 }, 4.5, banked);
    sampleWorldWake({ ...pose, roll: -0.09 }, 4.5, unbanked);
    const tailIndex = 12 * 3;
    expect(banked.leftCenters[tailIndex]).toBe(unbanked.leftCenters[tailIndex]);
    expect(banked.leftCenters[tailIndex + 1]).toBe(unbanked.leftCenters[tailIndex + 1]);
    expect(banked.leftCenters[tailIndex + 2]).toBe(unbanked.leftCenters[tailIndex + 2]);
    expect(banked.leftCenters[0]).not.toBe(unbanked.leftCenters[0]);
  });

  // @lab-companion labTrafficState.test.ts#observes admitted hull rows through tier changes
  it('stays continuous across the canyon loop seam', () => {
    const epsilon = 0.02;
    const before = createWorldWakeSamples();
    const after = createWorldWakeSamples();
    sampleWorldWake(poseAtTrack(CANYON_LOOP_LENGTH_M / 2 - epsilon, { boostVisual: 0.5 }), 2.1, before);
    sampleWorldWake(poseAtTrack(-CANYON_LOOP_LENGTH_M / 2 + epsilon, { boostVisual: 0.5 }), 2.1, after);
    expect(maxArrayDelta(before.centers, after.centers)).toBeLessThan(0.1);
    const firstUnweldedSample = Math.ceil(SHUTTLE_WAKE_WELD_BLEND_M / (before.lengthM / (SHUTTLE_WAKE_SAMPLE_COUNT - 1)));
    const tailOffset = firstUnweldedSample * 3;
    expect(maxArrayDelta(before.leftCenters.subarray(tailOffset), after.leftCenters.subarray(tailOffset))).toBeLessThan(0.1);
    expect(maxArrayDelta(before.rightCenters.subarray(tailOffset), after.rightCenters.subarray(tailOffset))).toBeLessThan(0.1);
  });

  it('shares boost width with the plume and keeps both ribbons in one plume draw', () => {
    const shuttle = createSkyriverShuttle();
    const wake = createWorldWakeSamples();
    sampleWorldWake(makeWakePose({ boostVisual: 0 }), 0, wake);
    expect(wake.lengthM).toBe(80);
    expect(wake.rootWidthM).toBe(2.5);
    sampleWorldWake(makeWakePose({ boostVisual: 1 }), 0, wake);
    expect(wake.lengthM).toBe(160);
    expect(wake.rootWidthM).toBe(4.5);
    expect(wake.tailWidthM).toBe(0.5);
    shuttle.update({ boostVisual: 1, time: 0, wake });

    const hull = shuttle.objects[0]!;
    const meshes: THREE.Mesh[] = [];
    hull.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(2);
    const plume = meshes.find((mesh) => mesh.name === 'skyriver.shuttle.plume');
    expect(plume).toBeDefined();
    const material = plume!.material as THREE.ShaderMaterial;
    expect(material.uniforms.uWakeRootWidth!.value).toBe(wake.rootWidthM);
    expect(material.uniforms.uWakeTailWidth!.value).toBe(wake.tailWidthM);
    expect(material.uniforms.uWidth!.value).toBe(1.1);

    const kind = plume!.geometry.getAttribute('aKind') as THREE.BufferAttribute;
    let ribbonVertices = 0;
    for (let i = 0; i < kind.count; i += 1) if (kind.getX(i) === 3) ribbonVertices += 1;
    expect(ribbonVertices).toBe(SHUTTLE_WAKE_SAMPLE_COUNT * 4);
    const nozzle = plume!.geometry.getAttribute('aNozzle') as THREE.BufferAttribute;
    for (let engine = 0; engine < 2; engine += 1) {
      const root = new THREE.Vector3(...SHUTTLE_NOZZLE_ROOTS_LOCAL[engine]!);
      expect(root.distanceTo(new THREE.Vector3(...SHUTTLE_WING_TIPS_LOCAL[engine]!))).toBeGreaterThan(1);
      for (const selector of [0, 4]) {
        const attached = Array.from({ length: kind.count }, (_, i) => i).filter(i => kind.getX(i) === selector
          && Math.sign(nozzle.getX(i)) === Math.sign(root.x));
        expect(attached).toHaveLength(22);
        for (const i of attached) {
          expect(nozzle.getX(i)).toBeCloseTo(root.x, 5);
          expect(nozzle.getY(i)).toBeCloseTo(root.y, 5);
          expect(nozzle.getZ(i)).toBeCloseTo(root.z, 5);
        }
      }
    }
    shuttle.dispose();
  });
});
