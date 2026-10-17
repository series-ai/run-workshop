import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { captureBuildingSurface } = require('./support/building-surface-capture.cjs');
const labUrl = process.env.SKYRIVER_LAB_URL;

interface Hit { actualSource: number | null; distanceErrorM: number | null; }
interface Light { colour: number[]; weight: number; }
interface Frame {
  index: number; tick: number; alpha: number; rafTime: number;
  camera: number[]; routeV: number; rainVisible: boolean; surfaceHit: Hit;
  patch: { rawRgba: number[]; screen: number[]; };
  boundLights: Light[];
}
interface Warmup { tick: number; alpha: number; rafTime: number; rainVisible: boolean; }
interface Trace {
  warmup: Warmup[]; rows: Frame[]; firstHit: Hit; lastHit: Hit;
  resetCounts: Record<string, number>; glError: number;
}

function readTrace(envelope: unknown): Trace {
  assert(envelope && typeof envelope === 'object' && 'trace' in envelope, 'LAB_SURFACE_FRESH_GPU_REPORT');
  assert('errors' in envelope && Array.isArray(envelope.errors), 'LAB_SURFACE_CAPTURE_ERROR_ARRAY');
  assert.deepEqual(envelope.errors, [], 'LAB_SURFACE_CAPTURE_ERRORS');
  assert(!('failure' in envelope), 'LAB_SURFACE_CAPTURE_FAILURE');
  const trace: unknown = envelope.trace;
  assert(trace && typeof trace === 'object', 'LAB_SURFACE_TRACE_OBJECT');
  for (const key of ['warmup', 'rows']) assert(key in trace && Array.isArray(Reflect.get(trace, key)), `LAB_SURFACE_TRACE_ARRAY:${key}`);
  return trace as Trace;
}

// @lab-runtime buildingSurfaceContinuity.test.ts#keeps a lit building surface continuous across a route branch during real RAF flight
// @lab-companion buildingSurfaceContinuity.test.ts#keeps a lit building surface continuous across a route branch during real RAF flight
it.skipIf(!labUrl)('keeps a lit building surface continuous across a route branch during real RAF flight', async () => {
  // Capture a fresh browser. Hide only foreground rain so it cannot cover the facade patch.
  const report: unknown = await captureBuildingSurface(labUrl, process.env.SKYRIVER_SURFACE_CAPTURE_OUT);
  const trace = readTrace(report);
  expect(trace.warmup.length, 'LAB-SURFACE-NATIVE-WARMUP-FRAME-FLOOR').toBeGreaterThanOrEqual(31);
  expect(trace.rows.length, 'LAB-SURFACE-REAL-RAF-FRAME-FLOOR').toBeGreaterThanOrEqual(31);
  expect(trace.rows.length, 'LAB-SURFACE-REAL-RAF-FRAME-COUNT').toBe(31);
  for (const [index, frame] of trace.warmup.entries()) {
    expect(frame.tick, 'LAB-SURFACE-NATIVE-WARMUP-TICK').toBe(269 + index);
    expect(frame.alpha, 'LAB-SURFACE-NATIVE-WARMUP-ALPHA').toBe(0);
    expect(frame.rainVisible, 'LAB-SURFACE-WARMUP-FOREGROUND-RAIN-HIDDEN').toBe(false);
  }
  let travelM = 0, routeJumps = 0, maxRgbStep = 0;
  let minimumPositivePixels = Infinity, minimumLitPixels = Infinity, minimumLuma = Infinity, minimumLightCount = Infinity;
  let totalSamples = 0, validSurfaceFrames = 0;
  let previousRgb: number[] | null = null;
  for (const [index, frame] of trace.rows.entries()) {
    expect(frame.tick, 'LAB-SURFACE-MOVING-TICK').toBe(300 + index);
    expect(frame.alpha, 'LAB-SURFACE-MOVING-ALPHA').toBe(0);
    expect(frame.rainVisible, 'LAB-SURFACE-FOREGROUND-RAIN-HIDDEN').toBe(false);
    expect(frame.patch.rawRgba.length, 'LAB-SURFACE-ACTUAL-PIXEL-SAMPLE-FLOOR').toBeGreaterThanOrEqual(900);
    expect(frame.patch.rawRgba.length, 'LAB-SURFACE-ACTUAL-PIXEL-SAMPLE-COUNT').toBe(900);
    expect(frame.patch.rawRgba.every(value => Number.isInteger(value) && value >= 0 && value <= 255), 'LAB-SURFACE-RAW-BYTE-RANGE').toBe(true);
    expect(frame.surfaceHit.actualSource, 'LAB-SURFACE-ACTUAL-SOURCE-IDENTITY').toBe(4116);
    expect(frame.surfaceHit.distanceErrorM, 'LAB-SURFACE-RAY-ENDPOINT-ERROR').not.toBeNull();
    expect(frame.surfaceHit.distanceErrorM!, 'LAB-SURFACE-RAY-ENDPOINT-LIMIT').toBeLessThan(0.1);
    validSurfaceFrames += 1;
    expect(Math.abs(frame.patch.screen[0]! - 800), 'LAB-SURFACE-FIXED-WORLD-POINT-X').toBeLessThan(0.02);
    expect(Math.abs(frame.patch.screen[1]! - 450), 'LAB-SURFACE-FIXED-WORLD-POINT-Y').toBeLessThan(0.02);
    const rgb = [0, 0, 0];
    let positivePixels = 0, litPixels = 0;
    for (let pixel = 0; pixel < 225; pixel += 1) {
      const offset = pixel * 4;
      const luma = 0.2126 * frame.patch.rawRgba[offset]! + 0.7152 * frame.patch.rawRgba[offset + 1]! + 0.0722 * frame.patch.rawRgba[offset + 2]!;
      if (luma > 0) positivePixels += 1;
      if (luma >= 24) litPixels += 1;
      for (let channel = 0; channel < 3; channel += 1) rgb[channel]! += frame.patch.rawRgba[offset + channel]! / 225;
    }
    totalSamples += 225;
    minimumPositivePixels = Math.min(minimumPositivePixels, positivePixels);
    minimumLitPixels = Math.min(minimumLitPixels, litPixels);
    minimumLuma = Math.min(minimumLuma, 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!);
    minimumLightCount = Math.min(minimumLightCount, frame.boundLights.filter(light => light.weight > 0 && light.colour.some(value => value > 0)).length);
    if (previousRgb) maxRgbStep = Math.max(maxRgbStep, ...rgb.map((value, channel) => Math.abs(value - previousRgb![channel]!)));
    previousRgb = rgb;
    if (index > 0) {
      const previous = trace.rows[index - 1]!;
      expect(frame.rafTime - previous.rafTime, 'LAB-SURFACE-DISTINCT-RAF-CALLBACK').toBeGreaterThan(0);
      const distanceM = Math.hypot(...frame.camera.map((value, axis) => value - previous.camera[axis]!));
      travelM += distanceM;
      expect(distanceM, 'LAB-SURFACE-CONSECUTIVE-CAMERA-STEP').toBeLessThan(0.14);
      if (Math.abs(frame.routeV - previous.routeV) >= 1000) routeJumps += 1;
    }
  }
  expect(totalSamples, 'LAB-SURFACE-RASTER-SAMPLE-POPULATION').toBeGreaterThanOrEqual(6975);
  expect(validSurfaceFrames, 'LAB-SURFACE-VALID-SOURCE-FRAME-FLOOR').toBeGreaterThanOrEqual(31);
  expect(travelM, 'LAB-SURFACE-WORLD-TRAVEL-FLOOR').toBeGreaterThanOrEqual(3.99);
  expect(routeJumps, 'LAB-SURFACE-ROUTE-BRANCH-CROSSING-FLOOR').toBeGreaterThanOrEqual(1);
  expect(minimumPositivePixels, 'LAB-SURFACE-POSITIVE-PIXEL-FLOOR').toBeGreaterThanOrEqual(180);
  expect(minimumLitPixels, 'LAB-SURFACE-LIT-PIXEL-FLOOR').toBeGreaterThanOrEqual(1);
  expect(minimumLuma, 'LAB-SURFACE-DISPLAY-LUMINANCE-FLOOR').toBeGreaterThanOrEqual(4);
  expect(minimumLightCount, 'LAB-SURFACE-BOUND-EMITTING-LIGHT-FLOOR').toBeGreaterThanOrEqual(1);
  console.log('LAB SURFACE RASTER ' + JSON.stringify({ frames: trace.rows.length, samples: totalSamples, validSurfaceFrames, travelM, routeJumps, minimumPositivePixels, minimumLitPixels, minimumLuma, minimumLightCount, maxRgbStep, resetCounts: trace.resetCounts }));
  expect(maxRgbStep, 'LAB-SURFACE-SINGLE-FRAME-RGB-STEP-LIMIT').toBeLessThanOrEqual(1);
  expect(trace.resetCounts.district ?? 0, 'LAB-SURFACE-NO-ROUTE-METADATA-HISTORY-RESET').toBe(0);
  expect(trace.resetCounts['frame-pause'] ?? 0, 'LAB-SURFACE-NO-PAUSED-CAPTURE').toBe(0);
  expect(trace.glError, 'LAB-SURFACE-GL-ERROR').toBe(0);
}, 240000);
