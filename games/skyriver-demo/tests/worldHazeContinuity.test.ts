import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SkyriverAtmosphere } from '../src/render/atmosphere';
import type { SkyriverDepthSnapshot } from '../src/render/depthFade';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { CANYON_LOOP_LENGTH_M, unwarpCanyon } from '../src/render/canyonWarp';
import { SkyriverScene, skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { SKYRIVER_NEUTRAL_FOG_PROFILE, type SkyriverDistrictFogProfile } from '../src/render/volumeFog';
import { deriveCityLayout } from '../src/sim/derive';
import { SKYRIVER_FLIGHT_BOUNDS } from '../src/world/flightBounds';

const quality = skyriverQualityFor(SkyriverQualityTier.High);

function create() {
  // The state oracle does not render. Any GPU capture must fail.
  const depthFade = { uniforms: {}, capture() { throw Error('LAB-WORLD-HAZE-NO-RENDER'); } } as unknown as SkyriverDepthSnapshot;
  const colourSwitch = new SkyriverDistrictColourSwitch(true);
  const atmosphere = new SkyriverAtmosphere({ layout: deriveCityLayout(424242), quality, colourSwitch, depthFade });
  const scene = new THREE.Scene(); scene.add(atmosphere.group);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 1, 22000);
  return { atmosphere, scene, camera, colourSwitch };
}

type Fixture = ReturnType<typeof create>;
function sample(fixture: Fixture, x: number, z: number, phase: number, dt = 1 / 60, routeLabel?: number) {
  fixture.camera.position.set(x, 1050, z);
  fixture.camera.updateMatrixWorld(true);
  const projected = unwarpCanyon(x, z, { v: 0, lateral: 0, distanceM: 0, residualM: 0, converged: false });
  fixture.atmosphere.update({ tick: Math.floor(phase), alpha: phase % 1, time: phase / 30, dt,
    camera: fixture.camera, quality, projection: null, routeV: routeLabel ?? projected.v });
  const evidence = fixture.atmosphere.hazeEvidence();
  return { routeV: projected.v, tint: [...evidence.boundTint],
    held: [...fixture.atmosphere.heldHazeTint().tintLinear], evidence };
}
function tintStep(a: readonly number[], b: readonly number[]): number {
  return Math.max(...a.map((value, channel) => Math.abs(value - b[channel]!)));
}
function routeStep(a: number, b: number): number {
  const difference = Math.abs(a - b);
  return Math.min(difference, CANYON_LOOP_LENGTH_M - difference);
}
function luminance(tint: readonly number[]): number { return 0.2126 * tint[0]! + 0.7152 * tint[1]! + 0.0722 * tint[2]!; }
function assertRuntimePopulation(fixture: Fixture): void {
  expect(fixture.scene.children.length, 'LAB-WORLD-HAZE-RUNTIME-POPULATION').toBeGreaterThanOrEqual(1);
}

describe('world haze continuity', () => {
  it('keeps bound and held tint continuous across a nearest-route branch change', () => {
    const fixture = create();
    const rows: ReturnType<typeof sample>[] = [];
    try {
      assertRuntimePopulation(fixture);
      for (let index = 0; index <= 100; index += 1) rows.push(sample(fixture, 700, -1620 + index * 4, 360 + index / 2));
      let maxStep = 0, tintRange = 0, routeJumps = 0, maxBoundHeldError = 0, maxLuminanceError = 0;
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]!;
        tintRange = Math.max(tintRange, tintStep(rows[0]!.tint, row.tint));
        maxBoundHeldError = Math.max(maxBoundHeldError, tintStep(row.tint, row.held));
        maxLuminanceError = Math.max(maxLuminanceError, Math.abs(luminance(row.tint) - 1));
        if (!index) continue;
        maxStep = Math.max(maxStep, tintStep(rows[index - 1]!.tint, row.tint));
        if (routeStep(rows[index - 1]!.routeV, row.routeV) >= 1000) routeJumps += 1;
      }
      expect(rows.length, 'LAB-MEDIAL-WORLD-FRAME-POPULATION').toBeGreaterThanOrEqual(101);
      expect(routeJumps, 'LAB-MEDIAL-REMOTE-ROUTE-JUMP-POPULATION').toBeGreaterThanOrEqual(1);
      expect(tintRange, 'LAB-MEDIAL-OBSERVED-TINT-RANGE').toBeGreaterThan(0.02);
      expect(maxStep, 'LAB-MEDIAL-WORLD-TINT-STEP-LIMIT').toBeLessThan(0.02);
      expect(maxBoundHeldError, 'LAB-MEDIAL-BOUND-HELD-AGREEMENT').toBeLessThan(1e-12);
      expect(maxLuminanceError, 'LAB-MEDIAL-UNIT-LUMINANCE').toBeLessThan(1e-9);
      expect(rows[0]!.evidence.spatialSampleCount, 'LAB-WORLD-HAZE-SPATIAL-SITE-POPULATION').toBeGreaterThanOrEqual(64);
      expect(rows[0]!.evidence.basis).toBe('world-xz');
      expect(rows[0]!.evidence.worldPosition).toEqual([700, -1620]);

      for (const index of [100, 75, 50, 25, 0, 50, 100]) for (const dt of [0, 1 / 240, 0.2]) {
        const replay = sample(fixture, 700, -1620 + index * 4, 360 + index / 2, dt);
        expect(replay.tint, 'LAB-MEDIAL-DT-REPLAY-INDEPENDENCE').toEqual(rows[index]!.tint);
        expect(replay.held, 'LAB-MEDIAL-HELD-DT-REPLAY-INDEPENDENCE').toEqual(rows[index]!.held);
      }
      const firstLabel = sample(fixture, 700, -1419, 500.5, 0, -3278);
      const remoteLabel = sample(fixture, 700, -1419, 500.5, 0.2, 6000);
      expect(remoteLabel.tint, 'LAB-WORLD-HAZE-ROUTE-LABEL-INDEPENDENCE').toEqual(firstLabel.tint);
      expect(remoteLabel.held, 'LAB-WORLD-HAZE-HELD-ROUTE-LABEL-INDEPENDENCE').toEqual(firstLabel.held);
      fixture.colourSwitch.set(false);
      fixture.colourSwitch.set(true);
      expect(fixture.atmosphere.hazeEvidence().boundTint, 'LAB-WORLD-HAZE-FROZEN-COLOUR-REPLAY').toEqual(firstLabel.tint);
      expect(fixture.atmosphere.heldHazeTint().tintLinear, 'LAB-WORLD-HAZE-FROZEN-HELD-REPLAY').toEqual(firstLabel.held);
      expect(fixture.atmosphere.hazeEvidence().worldPosition).toEqual([700, -1419]);

      const fresh = create();
      try {
        assertRuntimePopulation(fresh);
        for (let index = 100; index >= 0; index -= 1) {
          const reversed = sample(fresh, 700, -1620 + index * 4, 360 + index / 2, 0);
          expect(reversed.tint, 'LAB-WORLD-HAZE-FRESH-REVERSE-PATH').toEqual(rows[index]!.tint);
          expect(reversed.held, 'LAB-WORLD-HAZE-FRESH-HELD-REVERSE-PATH').toEqual(rows[index]!.held);
        }
      } finally { fresh.atmosphere.dispose(); }
      console.log(`LAB WORLD HAZE frames=${rows.length} routeJumps=${routeJumps} range=${tintRange} maxStep=${maxStep}`);
    } finally { fixture.atmosphere.dispose(); }
  });

  it('keeps four-metre X and Z tint steps bounded across the S2 volume', () => {
    const fixture = create();
    let points = 0, comparisons = 0, changedSteps = 0, maxStep = 0, tintRange = 0, maxBoundHeldError = 0;
    let first: number[] | undefined;
    try {
      assertRuntimePopulation(fixture);
      for (let row = 0; row < 50; row += 1) for (let column = 0; column < 50; column += 1) {
        const x = SKYRIVER_FLIGHT_BOUNDS.minX + 4 + (SKYRIVER_FLIGHT_BOUNDS.maxX - SKYRIVER_FLIGHT_BOUNDS.minX - 8) * column / 49;
        const z = SKYRIVER_FLIGHT_BOUNDS.minZ + 4 + (SKYRIVER_FLIGHT_BOUNDS.maxZ - SKYRIVER_FLIGHT_BOUNDS.minZ - 8) * row / 49;
        const center = sample(fixture, x, z, 600.5, 0);
        first ??= center.tint;
        tintRange = Math.max(tintRange, tintStep(first, center.tint));
        points += 1;
        for (const [dx, dz] of [[4, 0], [0, 4]]) {
          const adjacent = sample(fixture, x + dx!, z + dz!, 600.5, 0);
          const step = tintStep(center.tint, adjacent.tint);
          maxStep = Math.max(maxStep, step);
          maxBoundHeldError = Math.max(maxBoundHeldError, tintStep(adjacent.tint, adjacent.held));
          if (step > 1e-9) changedSteps += 1;
          comparisons += 1;
        }
      }
      expect(points, 'LAB-S2-WORLD-HAZE-GRID-POPULATION').toBeGreaterThanOrEqual(2500);
      expect(comparisons, 'LAB-S2-WORLD-HAZE-STEP-POPULATION').toBeGreaterThanOrEqual(5000);
      expect(changedSteps, 'LAB-S2-WORLD-HAZE-NONZERO-STEP-POPULATION').toBeGreaterThanOrEqual(1000);
      expect(tintRange, 'LAB-S2-WORLD-HAZE-OBSERVED-RANGE').toBeGreaterThan(0.02);
      expect(maxStep, 'LAB-S2-WORLD-HAZE-FOUR-METRE-STEP-LIMIT').toBeLessThan(0.02);
      expect(maxBoundHeldError, 'LAB-S2-WORLD-HAZE-BOUND-HELD-AGREEMENT').toBeLessThan(1e-12);
      expect(fixture.atmosphere.hazeEvidence().spatialSampleCount, 'LAB-S2-WORLD-HAZE-SPATIAL-SITE-POPULATION').toBeGreaterThanOrEqual(64);
      console.log(`LAB WORLD HAZE GRID points=${points} comparisons=${comparisons} changed=${changedSteps} range=${tintRange} maxStep=${maxStep}`);
    } finally { fixture.atmosphere.dispose(); }
  });
});

interface DistrictHistoryBoundary {
  atmosphere: SkyriverAtmosphere;
  districtProfileVersion: number;
  districtProfile: SkyriverDistrictFogProfile;
  volumePass: { resetHistory(reason: string): void };
}
type SyncDistrictProfile = (this: DistrictHistoryBoundary) => SkyriverDistrictFogProfile;

it('keeps volume history across continuous world tint and route metadata changes', () => {
  const fixture = create();
  let resets = 0;
  const reasons: string[] = [];
  const boundary: DistrictHistoryBoundary = {
    atmosphere: fixture.atmosphere,
    districtProfileVersion: -1,
    districtProfile: SKYRIVER_NEUTRAL_FOG_PROFILE,
    volumePass: { resetHistory(reason: string) { resets += 1; reasons.push(reason); } },
  };
  const sync = (SkyriverScene.prototype as unknown as { syncDistrictProfile: SyncDistrictProfile }).syncDistrictProfile;
  let frames = 0, labelChanges = 0, maxProfileError = 0;
  try {
    assertRuntimePopulation(fixture);
    sample(fixture, 700, -1620, 360, 0);
    let previousLabel = fixture.atmosphere.heldHazeTint().districtId;
    let profile = sync.call(boundary);
    frames += 1;
    maxProfileError = tintStep(profile.tintLinear, fixture.atmosphere.heldHazeTint().tintLinear);
    const initialResets = resets;
    for (let index = 1; index <= 100; index += 1) {
      sample(fixture, 700, -1620 + index * 4, 360 + index / 2);
      const held = fixture.atmosphere.heldHazeTint();
      if (held.districtId !== previousLabel) labelChanges += 1;
      previousLabel = held.districtId;
      profile = sync.call(boundary);
      maxProfileError = Math.max(maxProfileError, tintStep(profile.tintLinear, held.tintLinear));
      frames += 1;
    }
    const medialResets = resets - initialResets;
    const beforeRemoteLabels = resets;
    sample(fixture, 700, -1220, 500.5, 0, 1000);
    sync.call(boundary);
    sample(fixture, 700, -1220, 500.5, 0, 5000);
    sync.call(boundary);
    const remoteLabelResets = resets - beforeRemoteLabels;
    const beforeOff = resets;
    fixture.colourSwitch.set(false);
    sync.call(boundary);
    const offResets = resets - beforeOff;
    const beforeOn = resets;
    fixture.colourSwitch.set(true);
    sync.call(boundary);
    const onResets = resets - beforeOn;

    expect(frames, 'LAB-HISTORY-MEDIAL-FRAME-POPULATION').toBeGreaterThanOrEqual(101);
    expect(labelChanges, 'LAB-HISTORY-HELD-LABEL-CHANGE-POPULATION').toBeGreaterThanOrEqual(1);
    expect(resets, 'LAB-HISTORY-POSITIVE-RESET-CONTROL-POPULATION').toBeGreaterThanOrEqual(3);
    expect(initialResets, 'LAB-HISTORY-INITIAL-NEUTRAL-RESET').toBe(1);
    expect(medialResets, 'LAB-HISTORY-CONTINUOUS-WORLD-TINT-RETAINS-HISTORY').toBe(0);
    expect(remoteLabelResets, 'LAB-HISTORY-REMOTE-ROUTE-LABEL-RETAINS-HISTORY').toBe(0);
    expect(offResets, 'LAB-HISTORY-COLOUR-OFF-RESET').toBe(1);
    expect(onResets, 'LAB-HISTORY-COLOUR-ON-RESET').toBe(1);
    expect(maxProfileError, 'LAB-HISTORY-ACTUAL-HELD-PROFILE-AGREEMENT').toBeLessThan(1e-12);
    expect(reasons.every(reason => reason === 'district'), 'LAB-HISTORY-DECLARED-RESET-REASON').toBe(true);
  } finally { fixture.atmosphere.dispose(); }
});
