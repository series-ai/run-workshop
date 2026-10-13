import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
// These texture substitutes allow CPU geometry checks. They do not provide pixel evidence.
vi.mock('../src/render/signAtlas', async original => ({ ...await original<typeof import('../src/render/signAtlas')>(), createSignAtlas: () => ({ texture: new THREE.Texture(), vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const), horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) }));
vi.mock('../src/render/interiorAtlas', async original => ({ ...await original<typeof import('../src/render/interiorAtlas')>(), createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/impostorAtlas', async original => ({ ...await original<typeof import('../src/render/impostorAtlas')>(), createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/signMedia', async original => { const module = await original<typeof import('../src/render/signMedia')>(); return { ...module, createSignMediaAtlas: () => ({ ...module.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) }; });
import { SkyriverCity } from '../src/render/city';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';

interface Structure { facades: number; landmarks: number; bridges: number; signs: number; worldSpanM: number }
const require = createRequire(import.meta.url);
const { observeStructure } = require('../tools/render-evidence/lab-observe.cjs') as { observeStructure(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Structure };
const { structureFailures } = require('../tools/render-evidence/lab-gates.cjs') as { structureFailures(structure: Structure): string[] };

describe('Lab real scene guards', () => {
  it('detects real uploaded city state mutations after updates', () => {
    const quality = skyriverQualityFor(SkyriverQualityTier.High);
    const city = new SkyriverCity({ layout: presentCityLayout(deriveCityLayout(424242)), quality, colourSwitch: new SkyriverDistrictColourSwitch(true) });
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1280 / 720, 1, 8000);
    scene.add(city.group);
    const measure = () => observeStructure(scene, camera);
    try {
      for (const tick of [0, 30, 120]) city.update({ tick, alpha: 0, time: tick / 30, dt: 1 / 30, projection: null, routeV: 0, camera, quality });
      const healthy = measure();
      expect(structureFailures(healthy), JSON.stringify(healthy)).toEqual([]);
      expect(healthy.facades).toBeGreaterThan(100);
      expect(healthy.landmarks).toBeGreaterThan(3);
      expect(healthy.bridges).toBeGreaterThan(3);
      expect(healthy.signs).toBeGreaterThan(20);
      expect(healthy.worldSpanM).toBeGreaterThan(10000);
      const sign = city.group.getObjectByName('skyriver.city.signs');
      if (!sign) throw new Error('LAB_REAL_SIGN_MISSING');
      city.group.remove(sign);
      expect(structureFailures(measure())).toContain('SKYRIVER_LAB_SIGNS_FLOOR');
      city.group.add(sign);
      expect(structureFailures(measure())).toEqual([]);
      city.group.scale.setScalar(.05);
      expect(structureFailures(measure())).toContain('SKYRIVER_LAB_WORLD_FOOTPRINT');
      city.group.scale.setScalar(1);
      expect(structureFailures(measure())).toEqual([]);
      scene.remove(city.group);
      expect(structureFailures(measure())).toContain('SKYRIVER_LAB_FACADES_FLOOR');
      scene.add(city.group);
      expect(structureFailures(measure())).toEqual([]);
    } finally { city.dispose(); }
  }, 180000);
});

interface BrowserReport {
  pass: boolean;
  healthy: { pass: boolean; observation: { calls: number; neonPixels: number; windowPixels: number; resolvedCars: number } }[];
  mutations: { name: string; expectedFailureDetected: boolean; failures: string[] }[];
}
const { runMutations } = require('../tools/render-evidence/lab-mutation.cjs') as { runMutations(url: string, prefix?: string): Promise<BrowserReport> };
it.skipIf(!process.env.SKYRIVER_LAB_URL)('rejects real browser scene and emission mutations with healthy frame controls', async () => {
  const report = await runMutations(process.env.SKYRIVER_LAB_URL!);
  expect(report.pass).toBe(true);
  expect(report.healthy).toHaveLength(3);
  for (const healthy of report.healthy) {
    expect(healthy.pass).toBe(true);
    expect(healthy.observation.calls).toBeGreaterThan(0);
    expect(healthy.observation.neonPixels).toBeGreaterThan(0);
    expect(healthy.observation.windowPixels).toBeGreaterThan(0);
    expect(healthy.observation.resolvedCars).toBeGreaterThan(0);
  }
  const emission = report.mutations.find(row => row.name === 'zero-emissive');
  expect(emission?.expectedFailureDetected).toBe(true);
  expect(emission?.failures).toContain('SKYRIVER_LAB_LIT_WINDOW_FLOOR');
  expect(report.mutations.every(row => row.expectedFailureDetected)).toBe(true);
}, 240000);
