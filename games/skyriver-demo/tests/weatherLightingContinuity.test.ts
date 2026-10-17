import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
// These substitutes omit canvas texture generation. They do not change geometry or lighting state.
vi.mock('../src/render/signAtlas', async original => ({ ...await original<typeof import('../src/render/signAtlas')>(), createSignAtlas: () => ({ texture: new THREE.Texture(), vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const), horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) }));
vi.mock('../src/render/interiorAtlas', async original => ({ ...await original<typeof import('../src/render/interiorAtlas')>(), createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/impostorAtlas', async original => ({ ...await original<typeof import('../src/render/impostorAtlas')>(), createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/signMedia', async original => { const module = await original<typeof import('../src/render/signMedia')>(); return { ...module, createSignMediaAtlas: () => ({ ...module.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) }; });
import { SkyriverCity, deriveFarTowers } from '../src/render/city';
import { SkyriverAtmosphere } from '../src/render/atmosphere';
import type { SkyriverDepthSnapshot } from '../src/render/depthFade';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveSkyriverDistrictModel, SkyriverDistrictColourSwitch } from '../src/render/districts';
import { skyriverQualityFor, SkyriverQualityTier, type SkyriverFrame } from '../src/render/scene';
import { warpCanyon } from '../src/render/canyonWarp';

const seed = 424242;
const quality = skyriverQualityFor(SkyriverQualityTier.High);
const layout = () => presentCityLayout(deriveCityLayout(seed));

// The state checks do not render. Any attempt to capture GPU depth must fail.
function noRenderDepthBoundary(): SkyriverDepthSnapshot {
  return { uniforms: {}, capture() { throw new Error('LAB-NO-RENDER-DEPTH'); } } as unknown as SkyriverDepthSnapshot;
}

function frame(camera: THREE.PerspectiveCamera, tick: number, alpha = 0, routeV = 0, dt = 1 / 60): SkyriverFrame {
  camera.updateMatrixWorld(true);
  return { camera, tick, alpha, routeV, dt, time: (tick + alpha) / 30, projection: null, quality };
}

function bytes(array: THREE.TypedArray, length: number): string {
  return createHash('sha256').update(new Uint8Array(array.buffer, array.byteOffset, length * array.BYTES_PER_ELEMENT)).digest('hex');
}

describe('weather and fixed building continuity', () => {
  it('keeps canonical far surface rows fixed across the former card boundary', () => {
    const sourceLayout = layout();
    const city = new SkyriverCity({ layout: sourceLayout, quality, colourSwitch: new SkyriverDistrictColourSwitch(true) });
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 1, 22000);
    try {
      const far = deriveFarTowers(sourceLayout).filter(tower => tower.layer >= 2 && tower.layer < 4);
      expect(far.length, 'LAB-FAR-BUILDING-POPULATION').toBeGreaterThanOrEqual(60);
      expect(city.towerMesh.count, 'LAB-CANONICAL-SURFACE-POPULATION').toBeGreaterThanOrEqual(100);
      const layers = city.towerMesh.geometry.getAttribute('aLayer');
      let farRows = 0;
      for (let row = 0; row < city.towerMesh.count; row += 1) if (layers.getX(row) >= 2 && layers.getX(row) < 4) farRows += 1;
      expect(farRows, 'LAB-FAR-CANONICAL-SURFACE-POPULATION').toBeGreaterThanOrEqual(100);
      const count = city.towerMesh.count;
      const matrices = bytes(city.towerMesh.instanceMatrix.array, count * 16);
      const attributes = Object.entries(city.towerMesh.geometry.attributes)
        .filter(([, value]) => value instanceof THREE.InstancedBufferAttribute)
        .map(([name, value]) => ({ name, values: bytes(value.array, count * value.itemSize) }));
      let sampledFrames = 0;
      for (const tower of far.filter((_, index) => index % 11 === 0)) {
        const world = { x: 0, z: 0, heading: 0 };
        warpCanyon(tower.x, tower.v, world);
        for (const distance of [1800, 1600.01, 1600, 1599.99, 1200.01, 1200, 1199.99, 800]) {
          camera.position.set(world.x + tower.width * 0.75 + distance, tower.top / 2, world.z);
          city.update(frame(camera, 360));
          sampledFrames += 1;
          expect(city.impostorMesh.visible, 'LAB-CARD-LIGHTING-PATH-OFF').toBe(false);
          expect(city.towerMesh.count, 'LAB-SAME-SURFACE-ROW-COUNT').toBe(count);
          expect(bytes(city.towerMesh.instanceMatrix.array, count * 16), 'LAB-SAME-SURFACE-MATRICES').toBe(matrices);
          for (const entry of attributes) {
            const current = city.towerMesh.geometry.getAttribute(entry.name);
            expect(bytes(current.array, count * current.itemSize), `LAB-SAME-SURFACE-${entry.name}`).toBe(entry.values);
          }
        }
      }
      expect(sampledFrames, 'LAB-CITY-BOUNDARY-FRAME-POPULATION').toBeGreaterThanOrEqual(40);
    } finally { city.dispose(); }
  }, 180000);

  it('keeps a fixed surface haze tint continuous through district and second boundaries', () => {
    const sourceLayout = layout();
    const colourSwitch = new SkyriverDistrictColourSwitch(true);
    const city = new SkyriverCity({ layout: sourceLayout, quality, colourSwitch });
    const atmosphere = new SkyriverAtmosphere({ layout: sourceLayout, quality, colourSwitch, depthFade: noRenderDepthBoundary() });
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 1, 22000);
    camera.position.set(12000, 1200, 12000);
    const boundaries = deriveSkyriverDistrictModel(seed).districts.slice(1).map(district => district.startM);
    try {
      const fixedSurfaceCount = city.towerMesh.count;
      expect(fixedSurfaceCount, 'LAB-HAZE-FIXED-SURFACE-POPULATION').toBeGreaterThanOrEqual(100);
      let maxStep = 0, pathRange = 0, frames = 0, changedBoundaries = 0;
      for (const boundary of boundaries) {
        const tints: number[][] = [];
        for (let sample = 0; sample <= 240; sample += 1) {
          const phase = 300 + sample / 2;
          const routeV = boundary - 520 + sample * 260 / 60;
          const world = { x: 0, z: 0, heading: 0 };
          warpCanyon(0, routeV, world);
          camera.position.set(world.x, 1200, world.z);
          const current = frame(camera, Math.floor(phase), phase % 1, routeV);
          city.update(current);
          atmosphere.update(current);
          tints.push([...atmosphere.heldHazeTint().tintLinear]);
          frames += 1;
          expect(city.towerMesh.count, 'LAB-HAZE-SAME-SURFACE-COUNT').toBe(fixedSurfaceCount);
        }
        let boundaryRange = 0;
        for (let index = 1; index < tints.length; index += 1) for (let channel = 0; channel < 3; channel += 1) {
          maxStep = Math.max(maxStep, Math.abs(tints[index]![channel]! - tints[index - 1]![channel]!));
          boundaryRange = Math.max(boundaryRange, Math.abs(tints[index]![channel]! - tints[0]![channel]!));
        }
        if (boundaryRange > 0.02) changedBoundaries += 1;
        pathRange = Math.max(pathRange, boundaryRange);
      }
      expect(frames, 'LAB-DISTRICT-TRANSITION-FRAME-POPULATION').toBeGreaterThanOrEqual(960);
      expect(changedBoundaries, 'LAB-CHANGED-DISTRICT-BOUNDARY-POPULATION').toBeGreaterThanOrEqual(4);
      expect(pathRange, 'LAB-DISTRICT-TINT-CHANGE-FLOOR').toBeGreaterThan(0.02);
      expect(maxStep, 'LAB-DISTRICT-SINGLE-FRAME-TINT-LIMIT').toBeLessThan(0.02);
      const boundary = boundaries[2]!;
      const alphaWorld = { x: 0, z: 0, heading: 0 };
      warpCanyon(0, boundary - 30, alphaWorld);
      camera.position.set(alphaWorld.x, 1200, alphaWorld.z);
      atmosphere.update(frame(camera, 500, 0, boundary - 30, 0));
      const alphaStart = [...atmosphere.heldHazeTint().tintLinear];
      warpCanyon(0, boundary + 30, alphaWorld);
      camera.position.set(alphaWorld.x, 1200, alphaWorld.z);
      atmosphere.update(frame(camera, 500, 0.5, boundary + 30, 0));
      const alphaEnd = [...atmosphere.heldHazeTint().tintLinear];
      const alphaTravel = Math.max(...alphaEnd.map((value, channel) => Math.abs(value - alphaStart[channel]!)));
      expect(alphaTravel, 'LAB-SAME-TICK-ROUTE-TINT-CHANGE-FLOOR').toBeGreaterThan(0.01);
      for (const dt of [0, 1 / 240, 0.2]) {
        atmosphere.update(frame(camera, 500, 0.5, boundary + 30, dt));
        expect([...atmosphere.heldHazeTint().tintLinear], 'LAB-TINT-DT-INDEPENDENCE').toEqual(alphaEnd);
      }
      console.log(`LAB WEATHER district frames=${frames} changedBoundaries=${changedBoundaries} range=${pathRange} maxStep=${maxStep}`);
    } finally { atmosphere.dispose(); city.dispose(); }
  }, 180000);
});
