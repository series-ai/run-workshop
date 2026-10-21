import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3, Vector4 } from 'three';

const require = createRequire(import.meta.url);
const enabled = process.env.SKYRIVER_FOG_GPU === '1';
const tiers = ['high', 'medium'] as const;
type Tier = typeof tiers[number];
type Mutation = 'none' | 'temporal-phase' | 'screen-noise' | 'cone-noise' | 'zero-fog';

interface FogFrame {
  frameIndex: number;
  lastWallDeltaS: number;
  selectedCount: number;
  uploadedLightCount: number;
  uploadedLightEnergy: number;
  activeSearchlights: number;
  uploadedSearchlightCount: number;
  uploadedSearchlightEnergy: number;
  volumeSize: readonly [number, number];
  altitudeY: number;
  scatter: readonly [number, number, number];
  transmittance: number;
  worldTarget: readonly [number, number, number];
  cameraPosition: readonly [number, number, number];
  quaternion: readonly [number, number, number, number];
  ordinaryUv: readonly [number, number];
  sampledPixel: readonly [number, number];
  sampledUv: readonly [number, number];
  projectionMatrix: readonly number[];
  simTimeS: number;
  worldHitErrorM: number;
  depthSample: number;
  cameraNearM: number;
  cameraFarM: number;
  gpuCameraRange: readonly [number, number];
  gpuWorldEndpoint: readonly [number, number, number];
  gpuWorldHitErrorM: number;
  gpuDepthSample: number;
  analyticDepthSample: number;
}
interface FogRun {
  tier: Tier;
  steps: number;
  ascent: FogFrame[];
  descent: FogFrame[];
  hold: FogFrame[];
  warmupHold: FogFrame[];
  frozen: FogFrame[];
  volumeSize: readonly [number, number];
  screenAscent: FogFrame[];
  screenDescent: FogFrame[];
}
interface RasterWitness {
  maxDelta: number;
  deltaS: number;
  deltaA: number;
  frameA: FogFrame;
  frameB: FogFrame;
  rasterA: number[];
  rasterB: number[];
  dimensions: readonly [number, number];
}
interface SpatialControl {
  frame: FogFrame;
  dimensions: readonly [number, number];
  raster: number[];
  distinctSamples: number;
}
interface FogReport {
  overallPass: boolean;
  results: Record<Tier, { worstPair: RasterWitness }>;
  mutationMode: Mutation;
  sourceManifestDigest: string;
  sourceShaderSha256: { originalRaymarchFragment: string; executedRaymarchFragment: string; endpointFragment: string };
  glError: number;
  rawData: {
    runs: Record<Tier, FogRun>;
    beamControls: Record<Tier, { withBeam: FogFrame; withoutBeam: FogFrame }>;
    spatialControls: Record<Tier, SpatialControl>;
  };
}
interface FogCapture {
  captureAltitudeFog(options: {
    outDir: string;
    mutation: Mutation;
    altitudeStart: number;
    altitudeEnd: number;
    stepM: number;
    holdFrames: number;
    holdAltitude: number;
  }): Promise<unknown>;
}

function frames(value: unknown, name: string): asserts value is FogFrame[] {
  assert(Array.isArray(value), `LAB-ALTITUDE-RAW-FRAMES:${name}`);
  for (const frame of value) {
    assert(frame && typeof frame === 'object', 'LAB-ALTITUDE-RAW-FRAME');
    assert(Number.isFinite(frame.altitudeY) && Number.isFinite(frame.transmittance), 'LAB-ALTITUDE-FINITE-SIGNAL');
    for (const [key, length] of [['scatter', 3], ['worldTarget', 3], ['cameraPosition', 3], ['quaternion', 4], ['ordinaryUv', 2], ['sampledPixel', 2], ['sampledUv', 2], ['projectionMatrix', 16], ['volumeSize', 2], ['gpuCameraRange', 2], ['gpuWorldEndpoint', 3]] as const) {
      assert(Array.isArray(frame[key]) && frame[key].length === length && frame[key].every(Number.isFinite), `LAB-ALTITUDE-RAW-VECTOR:${key}`);
    }
    assert(Number.isInteger(frame.frameIndex) && Number.isFinite(frame.lastWallDeltaS) && Number.isFinite(frame.selectedCount)
      && Number.isFinite(frame.uploadedLightCount) && Number.isFinite(frame.uploadedLightEnergy)
      && Number.isFinite(frame.activeSearchlights) && Number.isFinite(frame.uploadedSearchlightCount)
      && Number.isFinite(frame.uploadedSearchlightEnergy), 'LAB-ALTITUDE-ACTUAL-UPLOAD-TRACE');
    assert(Number.isFinite(frame.cameraNearM) && Number.isFinite(frame.cameraFarM)
      && Number.isFinite(frame.gpuWorldHitErrorM) && Number.isFinite(frame.gpuDepthSample)
      && Number.isFinite(frame.analyticDepthSample), 'LAB-ALTITUDE-ACTUAL-GPU-ENDPOINT-TRACE');
    assert(Number.isFinite(frame.simTimeS) && Number.isFinite(frame.worldHitErrorM) && Number.isFinite(frame.depthSample), 'LAB-ALTITUDE-FINITE-GEOMETRY-TRACE');
  }
}

async function capture(mutation: Mutation): Promise<FogReport> {
  const { captureAltitudeFog } = require('./support/altitude-fog-capture.cjs') as FogCapture;
  const value = await captureAltitudeFog({ outDir: mkdtempSync(join(tmpdir(), `skyriver-fog-${mutation}-`)), mutation,
    altitudeStart: 100, altitudeEnd: 2000, stepM: 1, holdFrames: 120, holdAltitude: 500 });
  assert(value && typeof value === 'object', 'LAB-ALTITUDE-ACTUAL-PASS-REPORT');
  assert('rawData' in value && value.rawData && typeof value.rawData === 'object' && 'runs' in value.rawData,
    'LAB-ALTITUDE-ACTUAL-PASS-RAW-READBACK');
  const report = value as FogReport;
  assert.equal(report.mutationMode, mutation, 'LAB-ALTITUDE-MUTATION-MODE');
  for (const tier of tiers) {
    const run = report.rawData.runs[tier];
    assert(run && typeof run === 'object', `LAB-ALTITUDE-TIER-TRACE:${tier}`);
    for (const key of ['ascent', 'descent', 'warmupHold', 'hold', 'frozen', 'screenAscent', 'screenDescent'] as const) frames(run[key], `${tier}/${key}`);
    const beam = report.rawData.beamControls[tier];
    frames([beam.withBeam, beam.withoutBeam, report.rawData.spatialControls[tier].frame], `${tier}/controls`);
  }
  return report;
}

function signalStep(before: FogFrame, after: FogFrame): number {
  return Math.max(Math.abs(after.transmittance - before.transmittance),
    ...after.scatter.map((value, channel) => Math.abs(value - before.scatter[channel]!)));
}
function adjacent(rows: readonly FogFrame[]): number[] {
  return rows.slice(1).map((row, index) => signalStep(rows[index]!, row));
}
function maximum(values: readonly number[]): number { return Math.max(0, ...values); }
function p95(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.95)] ?? 0;
}

function assertNativeState(row: FogFrame, dimensions: readonly [number, number], beamActive = true): void {
  expect(maximum(row.scatter), 'LAB-ALTITUDE-SCATTER-SAMPLE-FLOOR').toBeGreaterThanOrEqual(0.000001);
  expect(1 - row.transmittance, 'LAB-ALTITUDE-ABSORPTION-SAMPLE-FLOOR').toBeGreaterThanOrEqual(0.05);
  expect(Math.min(...row.scatter), 'LAB-ALTITUDE-PHYSICAL-SCATTER-RANGE').toBeGreaterThanOrEqual(0);
  expect(row.transmittance, 'LAB-ALTITUDE-PHYSICAL-TRANSMITTANCE-RANGE').toBeGreaterThanOrEqual(0);
  expect(row.selectedCount, 'LAB-ALTITUDE-SELECTED-LIGHT-FLOOR').toBeGreaterThanOrEqual(1);
  expect(row.uploadedLightCount, 'LAB-ALTITUDE-UPLOADED-LIGHT-FLOOR').toBeGreaterThanOrEqual(1);
  expect(row.uploadedLightEnergy, 'LAB-ALTITUDE-UPLOADED-LIGHT-ENERGY-FLOOR').toBeGreaterThan(0);
  expect(row.uploadedSearchlightCount, 'LAB-ALTITUDE-UPLOADED-SEARCHLIGHT-FLOOR').toBeGreaterThanOrEqual(1);
  if (beamActive) {
    expect(row.activeSearchlights, 'LAB-ALTITUDE-ACTIVE-SEARCHLIGHT-FLOOR').toBeGreaterThanOrEqual(1);
    expect(row.uploadedSearchlightEnergy, 'LAB-ALTITUDE-UPLOADED-BEAM-ENERGY-FLOOR').toBeGreaterThan(0);
  } else {
    expect(row.activeSearchlights, 'LAB-ALTITUDE-BEAM-OFF-CONTROL').toBe(0);
    expect(row.uploadedSearchlightEnergy, 'LAB-ALTITUDE-BEAM-OFF-ENERGY').toBe(0);
  }
  expect(row.cameraNearM, 'LAB-ALTITUDE-PRECISION-FIXTURE-NEAR').toBe(400);
  expect(row.cameraFarM, 'LAB-ALTITUDE-PRECISION-FIXTURE-FAR').toBe(14000);
  expect(row.gpuCameraRange, 'LAB-ALTITUDE-ACTUAL-BOUND-CAMERA-RANGE').toEqual([400, 14000]);
  expect(row.lastWallDeltaS, 'LAB-ALTITUDE-ACTUAL-PASS-FRAME-DELTA').toBe(1 / 60);
  expect(row.volumeSize, 'LAB-ALTITUDE-ACTUAL-TARGET-DIMENSIONS').toEqual(dimensions);
}

function assertRasterWitness(witness: RasterWitness, rows: readonly FogFrame[], dimensions: readonly [number, number]): void {
  expect(rows.length, 'LAB-ALTITUDE-RASTER-WITNESS-FRAME-FLOOR').toBeGreaterThanOrEqual(1901);
  expect(witness.dimensions, 'LAB-ALTITUDE-RASTER-WITNESS-DIMENSIONS').toEqual(dimensions);
  const frameA = rows[witness.frameA.frameIndex];
  const frameB = rows[witness.frameB.frameIndex];
  expect(witness.frameB.frameIndex - witness.frameA.frameIndex, 'LAB-ALTITUDE-RASTER-ADJACENT-FRAMES').toBe(1);
  expect(witness.frameA, 'LAB-ALTITUDE-RASTER-FIRST-RAW-FRAME').toEqual(frameA);
  expect(witness.frameB, 'LAB-ALTITUDE-RASTER-SECOND-RAW-FRAME').toEqual(frameB);
  assert(frameA && frameB, 'LAB-ALTITUDE-RASTER-WITNESS-INDEX');
  expect(witness.maxDelta, 'LAB-ALTITUDE-RASTER-WORST-RAW-DELTA').toBe(maximum(adjacent(rows)));
  expect(witness.maxDelta, 'LAB-ALTITUDE-RASTER-PAIR-SIGNAL-DELTA').toBe(signalStep(frameA, frameB));
  expect(witness.deltaA, 'LAB-ALTITUDE-RASTER-PAIR-ABSORPTION-DELTA').toBe(Math.abs(frameB.transmittance - frameA.transmittance));
  expect(witness.deltaS, 'LAB-ALTITUDE-RASTER-PAIR-SCATTER-DELTA')
    .toBe(maximum(frameB.scatter.map((value, channel) => Math.abs(value - frameA.scatter[channel]!))));
  for (const [raster, frame] of [[witness.rasterA, frameA], [witness.rasterB, frameB]] as const) {
    expect(raster.length, 'LAB-ALTITUDE-ACTUAL-RASTER-CHANNEL-FLOOR').toBeGreaterThanOrEqual(900);
    expect(raster.length, 'LAB-ALTITUDE-ACTUAL-RASTER-SIZE').toBe(dimensions[0] * dimensions[1] * 4);
    expect(raster.every(Number.isFinite), 'LAB-ALTITUDE-ACTUAL-RASTER-FINITE').toBe(true);
    let positivePixels = 0;
    for (let offset = 0; offset < raster.length; offset += 4) {
      if (raster[offset]! > 0 || raster[offset + 1]! > 0 || raster[offset + 2]! > 0 || 1 - raster[offset + 3]! > 0.05) positivePixels += 1;
    }
    expect(positivePixels, 'LAB-ALTITUDE-ACTUAL-RASTER-SIGNAL-FLOOR').toBeGreaterThanOrEqual(1);
    const offset = (frame.sampledPixel[1] * dimensions[0] + frame.sampledPixel[0]) * 4;
    expect(raster.slice(offset, offset + 4), 'LAB-ALTITUDE-RASTER-LOCKED-WORLD-SAMPLE').toEqual([...frame.scatter, frame.transmittance]);
  }
  const rasterDelta = maximum(witness.rasterA.map((value, index) => Math.abs(value - witness.rasterB[index]!)));
  expect(rasterDelta, 'LAB-ALTITUDE-RASTER-CONTAINS-MEASURED-DELTA').toBeGreaterThanOrEqual(witness.maxDelta);
}

function assertWorldRay(row: FogFrame): void {
  const inverse = new Matrix4().fromArray([...row.projectionMatrix]).invert();
  const viewPoint = new Vector4(row.sampledUv[0] * 2 - 1, row.sampledUv[1] * 2 - 1, -1, 1).applyMatrix4(inverse);
  const divisor = Math.max(viewPoint.w, 1e-6);
  const viewDirection = new Vector3(viewPoint.x / divisor, viewPoint.y / divisor, viewPoint.z / divisor);
  const viewUnit = viewDirection.multiplyScalar(1 / Math.max(viewDirection.length(), 1e-6));
  const cosForward = Math.max(-viewUnit.z, 1e-4);
  const direction = viewUnit.clone().applyQuaternion(new Quaternion(...row.quaternion)).normalize();
  const origin = new Vector3(...row.cameraPosition);
  const target = new Vector3(...row.worldTarget);
  const distance = (row.worldTarget[2] - origin.z) / direction.z;
  const idealEndpoint = origin.clone().addScaledVector(direction, distance);
  expect(distance, 'LAB-ALTITUDE-OPAQUE-RAY-LENGTH-FLOOR').toBeGreaterThanOrEqual(500);
  expect(idealEndpoint.distanceTo(target), 'LAB-ALTITUDE-FIXED-WORLD-RAY-ENDPOINT').toBeLessThan(0.0001);
  expect(row.worldHitErrorM, 'LAB-ALTITUDE-INSTRUMENT-ENDPOINT-ERROR').toBeLessThan(0.0001);
  expect(row.depthSample, 'LAB-ALTITUDE-ACTUAL-DEPTH-FLOOR').toBeGreaterThan(0);
  expect(row.depthSample, 'LAB-ALTITUDE-ACTUAL-OPAQUE-DEPTH').toBeLessThan(0.9999999);

  const worldToCamera = new Matrix4().compose(origin, new Quaternion(...row.quaternion), new Vector3(1, 1, 1)).invert();
  const targetInView = target.clone().applyMatrix4(worldToCamera);
  const fixedPointViewDepth = -targetInView.z;
  expect(fixedPointViewDepth, 'LAB-ALTITUDE-ANALYTIC-DEPTH-TARGET-FLOOR').toBeGreaterThan(400);
  const encodedDepth = Math.fround((14000 - 400 * 14000 / fixedPointViewDepth) / (14000 - 400));
  expect(row.analyticDepthSample, 'LAB-ALTITUDE-INDEPENDENT-FIXED-POINT-DEPTH').toBe(encodedDepth);
  expect(row.gpuDepthSample, 'LAB-ALTITUDE-EXECUTED-FIXED-POINT-DEPTH').toBe(encodedDepth);

  const [near, far] = row.gpuCameraRange;
  const viewDepth = near * far / Math.max(far - row.depthSample * (far - near), 1e-6);
  const rayLength = Math.max(0, Math.min(viewDepth / cosForward, far / cosForward));
  const decodedEndpoint = origin.clone().addScaledVector(direction, rayLength);
  const gpuEndpoint = new Vector3(...row.gpuWorldEndpoint);
  const gpuError = gpuEndpoint.distanceTo(target);
  expect(gpuError, 'LAB-ALTITUDE-GPU-FIXED-WORLD-ENDPOINT').toBeLessThan(0.01);
  expect(decodedEndpoint.distanceTo(target), 'LAB-ALTITUDE-DEPTH-FIXED-WORLD-ENDPOINT').toBeLessThan(0.01);
  expect(decodedEndpoint.distanceTo(gpuEndpoint), 'LAB-ALTITUDE-DECODED-GPU-ENDPOINT-AGREEMENT').toBeLessThan(0.01);
  expect(Math.abs(row.gpuWorldHitErrorM - gpuError), 'LAB-ALTITUDE-RECORDED-GPU-ENDPOINT-ERROR').toBeLessThan(1e-9);
  expect(row.gpuDepthSample, 'LAB-ALTITUDE-SHADER-SAMPLED-DEPTH-AGREEMENT').toBe(row.depthSample);
}

function assertEndpointSteps(rows: readonly FogFrame[]): void {
  expect(rows.length, 'LAB-ALTITUDE-GPU-ENDPOINT-PAIR-FLOOR').toBeGreaterThanOrEqual(2);
  for (let index = 1; index < rows.length; index += 1) {
    const before = new Vector3(...rows[index - 1]!.gpuWorldEndpoint);
    const after = new Vector3(...rows[index]!.gpuWorldEndpoint);
    expect(after.distanceTo(before), 'LAB-ALTITUDE-GPU-ENDPOINT-STEP-LIMIT').toBeLessThan(0.01);
  }
}

function assertSweep(rows: readonly FogFrame[], direction: 1 | -1, fixedRotation: boolean, dimensions: readonly [number, number]): void {
  expect(rows.length, 'LAB-ALTITUDE-MOVING-FRAME-FLOOR').toBeGreaterThanOrEqual(1901);
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  const travel = Math.abs(last.altitudeY - first.altitudeY);
  expect(travel, 'LAB-ALTITUDE-VERTICAL-TRAVEL-FLOOR').toBeGreaterThanOrEqual(1900);
  let positiveScatter = 0, positiveAbsorption = 0, tileCrossings = 0;
  for (const [index, row] of rows.entries()) {
    if (row.scatter.some(value => value >= 0.000001)) positiveScatter += 1;
    if (1 - row.transmittance >= 0.05) positiveAbsorption += 1;
    expect(row.worldTarget, 'LAB-ALTITUDE-FIXED-WORLD-POINT').toEqual(first.worldTarget);
    expect(row.cameraPosition, 'LAB-ALTITUDE-PURE-VERTICAL-CAMERA').toEqual([first.cameraPosition[0], row.altitudeY, first.cameraPosition[2]]);
    expect(row.worldTarget, 'LAB-ALTITUDE-DECLARED-WORLD-POINT').toEqual(fixedRotation ? [0, 1100, -3000] : [0, 50, -500]);
    assertWorldRay(row);
    assertNativeState(row, dimensions);
    expect(row.frameIndex, 'LAB-ALTITUDE-CONSECUTIVE-FRAME-INDEX').toBe(index);
    if (fixedRotation) expect(row.quaternion, 'LAB-ALTITUDE-FIXED-ROTATION').toEqual(first.quaternion);
    if (index === 0) continue;
    const previous = rows[index - 1]!;
    expect(row.altitudeY - previous.altitudeY, 'LAB-ALTITUDE-SMOOTH-CAMERA-STEP').toBe(direction);
    expect(Math.abs(row.simTimeS - previous.simTimeS - 1 / 60), 'LAB-ALTITUDE-FIXED-SAMPLE-INTERVAL').toBeLessThan(1e-12);
    if (row.sampledPixel.some((value, axis) => value !== previous.sampledPixel[axis])) tileCrossings += 1;
  }
  expect(positiveScatter, 'LAB-ALTITUDE-SCATTER-SAMPLE-FLOOR').toBeGreaterThanOrEqual(1901);
  expect(positiveAbsorption, 'LAB-ALTITUDE-ABSORPTION-SAMPLE-FLOOR').toBeGreaterThanOrEqual(1901);
  if (fixedRotation) {
    expect(tileCrossings, 'LAB-ALTITUDE-SCREEN-TILE-CROSSING-FLOOR').toBeGreaterThanOrEqual(8);
    expect(Math.abs(last.ordinaryUv[1] - first.ordinaryUv[1]), 'LAB-ALTITUDE-WORLD-POINT-PROJECTION-TRAVEL-FLOOR').toBeGreaterThan(0.05);
  }
  assertEndpointSteps(rows);
  const absorptionRange = Math.max(...rows.map(row => row.transmittance)) - Math.min(...rows.map(row => row.transmittance));
  expect(absorptionRange, 'LAB-ALTITUDE-CHANGING-FOG-FIELD-FLOOR').toBeGreaterThan(0.01);
  const deltas = adjacent(rows);
  console.log('LAB ALTITUDE FOG DELTAS ' + JSON.stringify({ direction, fixedRotation, frames: rows.length, tileCrossings,
    max: maximum(deltas), p95: p95(deltas) }));
  expect(maximum(deltas), 'LAB-ALTITUDE-FOG-CONTINUITY').toBeLessThanOrEqual(0.005);
}

function assertHold(rows: readonly FogFrame[], warmup: readonly FogFrame[], dimensions: readonly [number, number]): void {
  expect(warmup.length, 'LAB-ALTITUDE-HOLD-WARMUP-FRAME-FLOOR').toBeGreaterThanOrEqual(120);
  expect(rows.length, 'LAB-ALTITUDE-HOLD-FRAME-FLOOR').toBeGreaterThanOrEqual(120);
  const first = rows[0]!;
  for (const row of warmup) {
    assertNativeState(row, dimensions);
    assertWorldRay(row);
    expect(row.altitudeY, 'LAB-ALTITUDE-WARMUP-FIXED-HEIGHT').toBe(500);
    expect(row.cameraPosition, 'LAB-ALTITUDE-WARMUP-MATCHED-CAMERA').toEqual(first.cameraPosition);
    expect(row.quaternion, 'LAB-ALTITUDE-WARMUP-MATCHED-ROTATION').toEqual(first.quaternion);
  }
  let positiveScatter = 0, positiveAbsorption = 0;
  for (const row of rows) {
    assertNativeState(row, dimensions);
    assertWorldRay(row);
    if (row.scatter.some(value => value >= 0.000001)) positiveScatter += 1;
    if (1 - row.transmittance >= 0.05) positiveAbsorption += 1;
    expect(row.altitudeY, 'LAB-ALTITUDE-HOLD-FIXED-HEIGHT').toBe(500);
    expect(row.worldTarget, 'LAB-ALTITUDE-HOLD-FIXED-WORLD-POINT').toEqual(first.worldTarget);
    expect(row.cameraPosition, 'LAB-ALTITUDE-HOLD-FIXED-CAMERA').toEqual(first.cameraPosition);
    expect(row.quaternion, 'LAB-ALTITUDE-HOLD-FIXED-ROTATION').toEqual(first.quaternion);
  }
  expect(positiveScatter, 'LAB-ALTITUDE-HOLD-SCATTER-FLOOR').toBeGreaterThanOrEqual(120);
  expect(positiveAbsorption, 'LAB-ALTITUDE-HOLD-ABSORPTION-FLOOR').toBeGreaterThanOrEqual(120);
  assertEndpointSteps([...warmup, ...rows]);
  const steady = rows;
  const deltas = adjacent(steady);
  const drift = maximum(steady.map(row => signalStep(steady[0]!, row)));
  expect(steady.length, 'LAB-ALTITUDE-STEADY-HOLD-FRAME-FLOOR').toBeGreaterThanOrEqual(120);
  console.log('LAB ALTITUDE FOG HOLD ' + JSON.stringify({ frames: steady.length, max: maximum(deltas), p95: p95(deltas), drift }));
  expect(maximum(deltas), 'LAB-ALTITUDE-FOG-HOLD').toBeLessThanOrEqual(0.0001);
  expect(drift, 'LAB-ALTITUDE-FOG-HOLD-TOTAL-DRIFT').toBeLessThanOrEqual(0.0001);
}

function assertBeamControl(report: FogReport, tier: Tier): void {
  const { withBeam, withoutBeam } = report.rawData.beamControls[tier];
  const dimensions = report.rawData.runs[tier].volumeSize;
  assertNativeState(withBeam, dimensions);
  assertNativeState(withoutBeam, dimensions, false);
  assertWorldRay(withBeam);
  assertWorldRay(withoutBeam);
  expect(withBeam.altitudeY, 'LAB-ALTITUDE-BEAM-CONTROL-HEIGHT').toBe(800);
  expect(withBeam.worldTarget, 'LAB-ALTITUDE-BEAM-CONTROL-WORLD-POINT').toEqual([0, 1100, -3000]);
  for (const key of ['cameraPosition', 'quaternion', 'projectionMatrix', 'worldTarget', 'sampledPixel', 'sampledUv', 'simTimeS', 'lastWallDeltaS', 'volumeSize', 'depthSample', 'uploadedLightCount', 'uploadedLightEnergy', 'cameraNearM', 'cameraFarM', 'gpuCameraRange', 'gpuDepthSample', 'analyticDepthSample'] as const) {
    expect(withoutBeam[key], 'LAB-ALTITUDE-BEAM-CONTROL-MATCHED-INPUT').toEqual(withBeam[key]);
  }
  assertEndpointSteps([withBeam, withoutBeam]);
  const difference = withBeam.scatter.map((value, channel) => value - withoutBeam.scatter[channel]!);
  expect(difference.every(Number.isFinite), 'LAB-ALTITUDE-EXECUTED-CONE-FINITE-SIGNAL').toBe(true);
  expect(maximum(difference), 'LAB-ALTITUDE-EXECUTED-CONE-SIGNAL-FLOOR').toBeGreaterThanOrEqual(0.01);
  expect(Math.min(...difference), 'LAB-ALTITUDE-BEAM-POSITIVE-SCATTER').toBeGreaterThanOrEqual(0);
  expect(withBeam.transmittance, 'LAB-ALTITUDE-BEAM-INDEPENDENT-ABSORPTION').toBe(withoutBeam.transmittance);
}

function assertSpatialControl(report: FogReport, tier: Tier): void {
  const control = report.rawData.spatialControls[tier];
  const dimensions = report.rawData.runs[tier].volumeSize;
  assertNativeState(control.frame, dimensions);
  assertWorldRay(control.frame);
  expect(control.dimensions, 'LAB-ALTITUDE-SPATIAL-CONTROL-DIMENSIONS').toEqual(dimensions);
  expect(control.raster.length, 'LAB-ALTITUDE-SPATIAL-RASTER-CHANNEL-FLOOR').toBeGreaterThanOrEqual(900);
  expect(control.raster.length, 'LAB-ALTITUDE-SPATIAL-RASTER-SIZE').toBe(dimensions[0] * dimensions[1] * 4);
  expect(control.raster.every(Number.isFinite), 'LAB-ALTITUDE-SPATIAL-RASTER-FINITE').toBe(true);
  const distinct = new Set<string>();
  for (let offset = 3; offset < control.raster.length; offset += 4) distinct.add(control.raster[offset]!.toFixed(5));
  expect(distinct.size, 'LAB-ALTITUDE-SPATIAL-SIGNAL-FLOOR').toBeGreaterThanOrEqual(50);
  expect(control.distinctSamples, 'LAB-ALTITUDE-SPATIAL-SIGNAL-AGREEMENT').toBe(distinct.size);
  const offset = (control.frame.sampledPixel[1] * dimensions[0] + control.frame.sampledPixel[0]) * 4;
  expect(control.raster.slice(offset, offset + 4), 'LAB-ALTITUDE-SPATIAL-CONTROL-RAW-SAMPLE')
    .toEqual([...control.frame.scatter, control.frame.transmittance]);
}

function assertHealthy(report: FogReport): void {
  expect(tiers.length, 'LAB-ALTITUDE-TIER-POPULATION').toBeGreaterThanOrEqual(2);
  expect(report.sourceManifestDigest, 'LAB-ALTITUDE-SOURCE-BINDING').toMatch(/^[a-f0-9]{64}$/);
  expect(report.sourceShaderSha256.executedRaymarchFragment, 'LAB-ALTITUDE-LIVE-SHADER-BINDING').toMatch(/^[a-f0-9]{64}$/);
  expect(report.sourceShaderSha256.endpointFragment, 'LAB-ALTITUDE-GPU-ENDPOINT-SHADER-BINDING').toMatch(/^[a-f0-9]{64}$/);
  expect(report.glError, 'LAB-ALTITUDE-GPU-ERROR').toBe(0);
  for (const tier of tiers) {
    const run = report.rawData.runs[tier];
    expect(run.steps, 'LAB-ALTITUDE-MARCH-STEP-FLOOR').toBeGreaterThanOrEqual(6);
    expect(run.steps, 'LAB-ALTITUDE-TIER-MARCH-REGIME').toBe(tier === 'high' ? 8 : 6);
    expect(run.volumeSize, 'LAB-ALTITUDE-ODD-CENTER-TEXEL-REGIME').toEqual(tier === 'high' ? [31, 31] : [15, 15]);
    assertSweep(run.ascent, 1, false, run.volumeSize);
    assertRasterWitness(report.results[tier].worstPair, run.ascent, run.volumeSize);
    assertSweep(run.descent, -1, false, run.volumeSize);
    assertSweep(run.screenAscent, 1, true, run.volumeSize);
    assertSweep(run.screenDescent, -1, true, run.volumeSize);
    assertHold(run.hold, run.warmupHold, run.volumeSize);
    assertSweep(run.frozen, 1, false, run.volumeSize);
    assertSpatialControl(report, tier);
    assertBeamControl(report, tier);
  }
  expect(report.overallPass, 'LAB-ALTITUDE-HELPER-VERDICT').toBe(true);
}

// The helper gives an analytic R32F world-point depth input to the unchanged product fog shader.
// It reads the real GPU history target and the exact shader preamble endpoint diagnostic.
// This law computes bounds from raw S,T samples and checks depth from the recorded camera pose.
// Separate near-1 raster captures check the product geometry depth path.
describe.skipIf(!enabled)('actual volume fog altitude continuity', () => {
  it('keeps ascending and descending world samples continuous and fixed altitude stable', async () => {
    assertHealthy(await capture('none'));
  }, 240000);

  it.each(['temporal-phase', 'screen-noise', 'cone-noise'] as const)('rejects the %s runtime sampling fault', async mutation => {
    const healthy = await capture('none');
    assertHealthy(healthy);
    const mutated = await capture(mutation);
    expect(mutated.sourceShaderSha256.endpointFragment, 'LAB-ALTITUDE-MUTATION-KEEPS-ENDPOINT-DIAGNOSTIC')
      .toBe(healthy.sourceShaderSha256.endpointFragment);
    expect(mutated.sourceShaderSha256.executedRaymarchFragment, 'LAB-ALTITUDE-EXECUTED-MUTATION-SOURCE').not.toBe(healthy.sourceShaderSha256.executedRaymarchFragment);
    expect(mutated.rawData.runs.high.ascent.length, 'LAB-ALTITUDE-MUTATION-RAW-FRAME-FLOOR').toBeGreaterThanOrEqual(1901);
    expect(() => assertHealthy(mutated), 'LAB-ALTITUDE-MUTATION-MUST-BE-RED').toThrow('LAB-ALTITUDE-FOG-CONTINUITY');
    assertHealthy(await capture('none'));
  }, 600000);

  it('rejects zero fog even when its frame deltas are zero', async () => {
    const healthy = await capture('none');
    assertHealthy(healthy);
    const mutated = await capture('zero-fog');
    expect(mutated.sourceShaderSha256.endpointFragment, 'LAB-ALTITUDE-ZERO-FOG-KEEPS-ENDPOINT-DIAGNOSTIC')
      .toBe(healthy.sourceShaderSha256.endpointFragment);
    expect(mutated.sourceShaderSha256.executedRaymarchFragment, 'LAB-ALTITUDE-ZERO-FOG-EXECUTED-SOURCE').not.toBe(healthy.sourceShaderSha256.executedRaymarchFragment);
    expect(mutated.rawData.runs.high.ascent.length, 'LAB-ALTITUDE-ZERO-FOG-FRAME-FLOOR').toBeGreaterThanOrEqual(1901);
    expect(() => assertHealthy(mutated), 'LAB-ALTITUDE-ZERO-FOG-MUST-BE-RED').toThrow('LAB-ALTITUDE-SCATTER-SAMPLE-FLOOR');
    assertHealthy(await capture('none'));
  }, 600000);
});
