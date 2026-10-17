import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SkyriverAtmosphere } from '../src/render/atmosphere';
import type { SkyriverDepthSnapshot } from '../src/render/depthFade';
import { deriveCityLayout } from '../src/sim/derive';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';

describe('world rain continuity', () => {
  it('keeps world drop placement and tick time fixed through pitch and frame duration changes', () => {
    const quality = skyriverQualityFor(SkyriverQualityTier.High);
    // This check does not render. GPU depth capture must not enter the state oracle.
    const depthFade = { uniforms: {}, capture() { throw Error('LAB-NO-RENDER-RAIN-DEPTH'); } } as unknown as SkyriverDepthSnapshot;
    const atmosphere = new SkyriverAtmosphere({ layout: deriveCityLayout(424242), quality, colourSwitch: new SkyriverDistrictColourSwitch(true), depthFade });
    const scene = new THREE.Scene(); scene.add(atmosphere.group);
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 1, 22000);
    camera.position.set(6400, 1200, 6800);
    try {
      const geometry = atmosphere.rainMesh.geometry;
      const origins = geometry.getAttribute('aRainOrigin');
      const count = origins?.count ?? 0;
      expect(count, 'LAB-WORLD-RAIN-DROP-POPULATION').toBeGreaterThanOrEqual(16384);
      expect(geometry instanceof THREE.InstancedBufferGeometry, 'LAB-WORLD-RAIN-INSTANCED-REGIME').toBe(true);
      const material = atmosphere.rainMesh.material;
      if (!(material instanceof THREE.ShaderMaterial)) throw Error('LAB-WORLD-RAIN-MATERIAL');
      const initialOrigins = origins.array.slice();
      let samples = 0;
      for (const pitch of [-60, -30, -0.001, 0, 0.001, 30, 60]) for (const dt of [0, 1 / 240, 1 / 60, 0.2]) {
        camera.rotation.set(pitch * Math.PI / 180, 0, 0); camera.updateMatrixWorld(true);
        atmosphere.update({ tick: 361, alpha: 0.5, time: 12.05, dt, camera, quality, projection: null, routeV: 0 });
        expect(material.uniforms.uRainTime.value, 'LAB-RAIN-CONFIRMED-TIME').toBe(12.05);
        expect((material.uniforms.uRainCamera.value as THREE.Vector3).toArray(), 'LAB-RAIN-WORLD-CAMERA-ANCHOR').toEqual([6400, 1200, 6800]);
        expect(origins.array, 'LAB-RAIN-PITCH-INDEPENDENT-PLACEMENT').toEqual(initialOrigins);
        samples += 1;
      }
      expect(samples, 'LAB-RAIN-PITCH-DT-SAMPLE-POPULATION').toBeGreaterThanOrEqual(28);
      atmosphere.update({ tick: 361, alpha: 0.75, time: 12.058333333333334, dt: 0, camera, quality, projection: null, routeV: 0 });
      expect(material.uniforms.uRainTime.value, 'LAB-RAIN-ALPHA-TIME').toBe(12.058333333333334);
    } finally { atmosphere.dispose(); }
  });
});

interface RainReport {
  pass: boolean;
  population: number;
  pitchFrames: number;
  worldLength: number;
  fallAlignment: number;
  maxEndpointPitchResidual: number;
  maxWorldDisplacementResidual: number;
  maxProjectedVelocityResidualPxPerSecond: number;
  maxAdjacentSpeedFraction: number;
  maxAdjacentAngleDeg: number;
  maxDtResidual: number;
  visibleKeyframes: unknown[];
  nearControlOpacity: number;
  maxNearClipOpacity: number;
  failures: string[];
}

async function observeRainInBrowser<T>(observer: () => T | Promise<T>): Promise<T> {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const source = readFileSync(resolve('node_modules/three/build/three.module.min.js'), 'utf8');
  const exportStart = source.lastIndexOf('export{'), exportEnd = source.indexOf('}', exportStart);
  if (exportStart < 0 || exportEnd < 0) throw Error('LAB-RAIN-THREE-EXPORT-BOUNDARY');
  const exports = source.slice(exportStart + 7, exportEnd).split(',').map(value => {
    const symbol = value.trim(), alias = symbol.match(/^(\S+)\s+as\s+(\S+)$/);
    return alias ? `${alias[2]}:${alias[1]}` : `${symbol}:${symbol}`;
  });
  const localThree = `${source.slice(0, exportStart)};window.THREE={${exports.join(',')}};`;
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  try {
    await page.addInitScript(() => {
      (window as unknown as { __rundotGameLibrariesConfig: unknown }).__rundotGameLibrariesConfig = {
        enabled: true, required: ['three@0.170.0'],
        manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } },
        cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false,
      };
    });
    await page.route('**/three/r170/three.min.js', (route: { fulfill(value: unknown): Promise<void> }) => route.fulfill({ status: 200, contentType: 'text/javascript', body: localThree }));
    const target = new URL(process.env.SKYRIVER_LAB_URL!); target.searchParams.set('tier', 'high');
    await page.goto(target.href);
    await page.waitForFunction(() => (window as unknown as { __skyriver?: { stats(): { firstFrameMs: number | null } } }).__skyriver?.stats().firstFrameMs != null, null, { timeout: 90000 });
    await page.evaluate(() => (window as unknown as { __skyriver: { suspend(): void } }).__skyriver.suspend());
    return await page.evaluate(observer) as T;
  } finally { await browser.close(); }
}

it.skipIf(!process.env.SKYRIVER_LAB_URL)('executes the rain shader across the full camera pitch range', async () => {
  const require = createRequire(import.meta.url);
  const { observeRainVertexContinuity } = require('./support/rainVertexContinuity.cjs');
  const report = await observeRainInBrowser(observeRainVertexContinuity) as RainReport;
  expect(report.population, 'LAB-RAIN-SHADER-DROP-POPULATION').toBeGreaterThanOrEqual(16384);
  expect(report.pitchFrames, 'LAB-RAIN-SHADER-PITCH-POPULATION').toBeGreaterThanOrEqual(121);
  expect(report.visibleKeyframes.length, 'LAB-RAIN-VISIBLE-KEYFRAME-POPULATION').toBeGreaterThanOrEqual(3);
  expect(report.worldLength, 'LAB-RAIN-SHADER-STREAK-LENGTH-FLOOR').toBeGreaterThan(0.1);
  expect(report.fallAlignment, 'LAB-RAIN-SHADER-WORLD-DOWN').toBeGreaterThan(0.98);
  expect(report.maxEndpointPitchResidual, 'LAB-RAIN-SHADER-PITCH-CONTINUITY').toBeLessThan(0.1);
  expect(report.maxWorldDisplacementResidual, 'LAB-RAIN-SHADER-WORLD-VELOCITY').toBeLessThan(0.02);
  expect(report.maxProjectedVelocityResidualPxPerSecond, 'LAB-RAIN-SHADER-PROJECTED-VELOCITY').toBeLessThan(2);
  expect(report.maxAdjacentSpeedFraction, 'LAB-RAIN-SHADER-PITCH-SPEED-CONTINUITY').toBeLessThan(0.1);
  expect(report.maxAdjacentAngleDeg, 'LAB-RAIN-SHADER-PITCH-ANGLE-CONTINUITY').toBeLessThan(5);
  expect(report.maxDtResidual, 'LAB-RAIN-SHADER-FIXED-TIME').toBeLessThan(1e-6);
  expect(report.nearControlOpacity, 'LAB-RAIN-NEAR-CONTROL-OPACITY-FLOOR').toBeGreaterThan(0.9);
  expect(report.maxNearClipOpacity, 'LAB-RAIN-NEAR-CLIP-CONTINUITY').toBeLessThan(1e-6);
  expect(report.failures).toEqual([]);
  expect(report.pass).toBe(true);
}, 180000);

interface RainRasterReport {
  pass: boolean;
  frameCount: number;
  minRainPixels: number;
  minRgbEnergy: number;
  maxAdjacentDifference: number;
  motionDifference: number;
  motion: { rainPixels: number; rgbEnergy: number };
  failures: string[];
}

it.skipIf(!process.env.SKYRIVER_LAB_URL)('executes actual rain pixels across the horizon', async () => {
  const require = createRequire(import.meta.url);
  const { observeRainRasterContinuity } = require('./support/rainVertexContinuity.cjs');
  const report = await observeRainInBrowser(observeRainRasterContinuity) as RainRasterReport;
  if (process.env.SKYRIVER_RAIN_RASTER_REPORT) writeFileSync(process.env.SKYRIVER_RAIN_RASTER_REPORT, JSON.stringify(report, null, 2) + '\n');
  console.log('LAB-RAIN-RASTER-REPORT ' + JSON.stringify(report));
  expect(report.frameCount, 'LAB-RAIN-RASTER-FRAME-POPULATION').toBeGreaterThanOrEqual(3);
  expect(report.minRainPixels, 'LAB-RAIN-RASTER-PIXEL-POPULATION').toBeGreaterThanOrEqual(1000);
  expect(report.minRgbEnergy, 'LAB-RAIN-RASTER-ENERGY').toBeGreaterThan(0);
  expect(report.motion.rainPixels, 'LAB-RAIN-RASTER-MOTION-PIXEL-POPULATION').toBeGreaterThanOrEqual(1000);
  expect(report.motion.rgbEnergy, 'LAB-RAIN-RASTER-MOTION-ENERGY').toBeGreaterThan(0);
  expect(report.motionDifference, 'LAB-RAIN-RASTER-MOTION-CONTROL').toBeGreaterThan(0.01);
  expect(report.maxAdjacentDifference, 'LAB-RAIN-RASTER-HORIZON-CONTINUITY').toBeLessThan(0.2);
  expect(report.failures).toEqual([]);
  expect(report.pass).toBe(true);
}, 180000);
