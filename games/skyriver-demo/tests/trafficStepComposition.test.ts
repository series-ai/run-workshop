/**
 * Quality-step composition of the GPU impostor rows (task T8e).
 *
 * Each step keeps a table count of tour rows and every web row that the total leaves. The web rows
 * lead the block, the tour rows follow it, and the row order and the simulation forecast never change.
 * These tests use the real traffic system with the production options (seed 424242).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three';
import { createSkyriverTraffic } from '../src/render/traffic';
import {
  createImpostorTierTransition,
  IMPOSTOR_TIER_FADE_S,
  impostorDrawnBound,
  impostorRowPresent,
  type ImpostorStepTarget,
} from '../src/render/lightHandover';
import { deriveIndependentAttributes } from '../src/render/trafficStreams';
import { createTrafficForecast } from '../src/world/trafficForecast';
import type { SkyriverTraffic, SkyriverTrafficOptions, TrafficQuality } from '../src/render/trafficTypes';
import type { SkyriverQualityStepSpec } from '../src/main';

const SEED = 424242;
const CPU_TWINS = 2400;
const WEB_ROWS = 86000;
/** Tour rows of the production tour budget (`totalImpostors` 106,000 minus twins minus web rows). */
const TOUR_ROWS = 17600;
const CAMERA = { x: 0, y: 1500, z: 0 };
const TICK_RATE_HZ = 30;
/**
 * Tour rows per step, as the planner set them (T8n). The web rows are the total minus twins minus this.
 * T8n lowered the four lower steps: low 8,000 -> 5,000, low-plus 10,000 -> 7,500, medium 12,000 -> 10,000,
 * medium-high 15,000 -> 14,000. The High steps are unchanged.
 */
const TOUR_TABLE: Readonly<Record<string, number>> = {
  low: 5000,
  'low-plus': 7500,
  medium: 10000,
  'medium-high': 14000,
  'high-balanced': 17600,
  high: 17600,
};
/** Recorded at commit 9fb3b00f, before the tour-count change. The forecast reads no quality step. */
const FORECAST_DIGEST_AT_9FB3B00F = '3ab3e2ec201da112cae0d5fee66910854547ffa56564e3818ce59c6733cbac3f';
/** Recorded at commit 9fb3b00f: per-row path, arc, phase and seed of the first 1,000 web and tour rows. */
const ROW_DIGEST_AT_9FB3B00F = '7703e3958e7f1b556b07da38b41def0d4c389e83dc829d65d20c0a2f47cceb26';

/**
 * TypeScript twin of the GLSL rule in traffic.ts (`rowPresent`). `uTargetCount` is the present
 * independent rows, web plus tour. Keep the same shape as the shader expression.
 */
function shaderRowPresent(localID: number, webCohortCount: number, uTargetCount: number, uTourTarget: number): boolean {
  return localID < webCohortCount ? localID < uTargetCount - uTourTarget : localID - webCohortCount < uTourTarget;
}

function impostorField(traffic: SkyriverTraffic): { geometry: InstancedBufferGeometry; material: ShaderMaterial } {
  const object = traffic.objects.find(candidate => candidate.name === 'skyriver.traffic.impostors');
  if (!(object instanceof Mesh) || !(object.geometry instanceof InstancedBufferGeometry)
    || !(object.material instanceof ShaderMaterial)) throw new Error('STEP_COMPOSITION_IMPOSTOR_FIELD_MISSING');
  return { geometry: object.geometry, material: object.material };
}

function uniformNumber(material: ShaderMaterial, name: string): number {
  const uniform = material.uniforms[name];
  const value: unknown = uniform?.value;
  if (typeof value !== 'number') throw new Error(`STEP_COMPOSITION_UNIFORM_MISSING:${name}`);
  return value;
}

function floatAttribute(geometry: InstancedBufferGeometry, name: string): InstancedBufferAttribute {
  const attribute = geometry.getAttribute(name);
  if (!(attribute instanceof InstancedBufferAttribute)) throw new Error(`STEP_COMPOSITION_ATTRIBUTE_MISSING:${name}`);
  return attribute;
}

/** The two shader uniforms that carry the step target. */
function shaderUniforms(material: ShaderMaterial): { uTargetCount: number; uTourTarget: number } {
  return { uTargetCount: uniformNumber(material, 'uTargetCount'), uTourTarget: uniformNumber(material, 'uTourTarget') };
}

/** The step target the shader holds now, in the cohort form (web rows and tour rows). */
function shaderTarget(material: ShaderMaterial): ImpostorStepTarget {
  const u = shaderUniforms(material);
  return { webCount: u.uTargetCount - u.uTourTarget, tourCount: u.uTourTarget };
}

/** Rows the shader keeps at full fade, counted over the whole block with the GLSL twin. */
function countShaderRows(material: ShaderMaterial): { web: number; tour: number } {
  const u = shaderUniforms(material);
  let web = 0;
  for (let i = 0; i < WEB_ROWS; i += 1) if (shaderRowPresent(i, WEB_ROWS, u.uTargetCount, u.uTourTarget)) web += 1;
  let tour = 0;
  for (let j = 0; j < TOUR_ROWS; j += 1) {
    if (shaderRowPresent(WEB_ROWS + j, WEB_ROWS, u.uTargetCount, u.uTourTarget)) tour += 1;
  }
  return { web, tour };
}

function webRowsOf(step: SkyriverQualityStepSpec): number {
  return step.totalImpostors - CPU_TWINS - step.tourImpostors;
}

/** The production step table and option set, loaded the way the app builds them. */
async function loadProduction(): Promise<{
  steps: readonly SkyriverQualityStepSpec[];
  options: SkyriverTrafficOptions;
  quality: (step: SkyriverQualityStepSpec) => TrafficQuality;
}> {
  const main = await import('../src/main');
  return {
    steps: main.SKYRIVER_QUALITY_STEPS,
    options: main.skyriverAppTrafficOptions(SEED) as SkyriverTrafficOptions,
    quality: main.trafficQualityForStep,
  };
}

/** Sets a step, then advances the clock past the fade so the step has settled. Returns the last tick. */
function settleStep(traffic: SkyriverTraffic, quality: TrafficQuality, tick: number): number {
  traffic.setQuality(quality);
  traffic.update({ tick, alpha: 0 }, CAMERA);
  traffic.update({ tick: tick + 40, alpha: 0 }, CAMERA);
  return tick + 40;
}

describe('T8e quality-step composition of impostor rows', () => {
  it('ST-a: each step keeps its table tour count and the web rows the total leaves', async () => {
    const production = await loadProduction();
    const traffic = createSkyriverTraffic(production.options);
    try {
      const { geometry, material } = impostorField(traffic);
      let tick = 300;
      for (const step of production.steps) {
        const expectedTour = TOUR_TABLE[step.id];
        if (expectedTour === undefined) throw new Error(`STEP_COMPOSITION_NO_TABLE_ROW:${step.id}`);
        expect(step.tourImpostors, `${step.id} tourImpostors`).toBe(expectedTour);
        tick = settleStep(traffic, production.quality(step), tick);

        const counted = countShaderRows(material);
        const expectedWeb = webRowsOf(step);
        expect(counted.tour, `${step.id} present tour rows`).toBe(expectedTour);
        expect(counted.web, `${step.id} present web rows`).toBe(expectedWeb);
        expect(counted.tour).toBeGreaterThanOrEqual(5000);

        const target = shaderTarget(material);
        expect(geometry.instanceCount - CPU_TWINS, `${step.id} drawn rows cover the highest present row`)
          .toBe(impostorDrawnBound(WEB_ROWS, target));

        const rows = traffic.stats().impostorRows;
        expect(rows.webTarget).toBe(expectedWeb);
        expect(rows.tourTarget).toBe(expectedTour);
        expect(rows.webPresent).toBe(expectedWeb);
        expect(rows.tourPresent).toBe(expectedTour);
        expect(rows.drawn).toBe(geometry.instanceCount - CPU_TWINS);
      }
    } finally {
      traffic.dispose();
    }
  }, 300000);

  it('ST-b: the CPU presence and the shader rule agree on 2,000 sampled rows per cohort and step', async () => {
    const source = readFileSync(new URL('../src/render/traffic.ts', import.meta.url), 'utf8');
    // The GLSL expression in the vertex shader. The TypeScript twin above must match it.
    expect(source).toContain('bool rowPresent = localID < uWebCohortCount ? localID < uTargetCount - uTourTarget : localID - uWebCohortCount < uTourTarget;');
    // The hull upload tests presence with impostorRowPresent, the function this test calls.
    expect(source).toContain('(impostorRowPresent(i, webCohortCount, target) ? k : 0)');

    const production = await loadProduction();
    const sampleWeb = Array.from({ length: 2000 }, (_, k) => Math.floor((k * WEB_ROWS) / 2000));
    const sampleTour = Array.from({ length: 2000 }, (_, k) => WEB_ROWS + Math.floor((k * TOUR_ROWS) / 2000));
    let compared = 0;
    for (const step of production.steps) {
      const target: ImpostorStepTarget = { webCount: webRowsOf(step), tourCount: step.tourImpostors };
      const boundaries = [target.webCount - 1, target.webCount, WEB_ROWS + target.tourCount - 1, WEB_ROWS + target.tourCount]
        .filter(row => row >= 0 && row < WEB_ROWS + TOUR_ROWS);
      for (const row of [...sampleWeb, ...sampleTour, ...boundaries]) {
        const cpu = impostorRowPresent(row, WEB_ROWS, target);
        const shader = shaderRowPresent(row, WEB_ROWS, target.webCount + target.tourCount, target.tourCount);
        expect(cpu, `${step.id} row ${row}`).toBe(shader);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(production.steps.length * 4000);
  });

  it('ST-c: a Low step thins every stream path and lane evenly', async () => {
    const production = await loadProduction();
    const traffic = createSkyriverTraffic(production.options);
    try {
      const low = production.steps.find(step => step.id === 'low');
      if (low === undefined) throw new Error('STEP_COMPOSITION_LOW_STEP_MISSING');
      const { geometry, material } = impostorField(traffic);
      settleStep(traffic, production.quality(low), 300);
      const u = shaderUniforms(material);
      const aImp = floatAttribute(geometry, 'aImp');
      const total = new Map<number, number>();
      const present = new Map<number, number>();
      for (let j = 0; j < TOUR_ROWS; j += 1) {
        const path = Math.round(aImp.getX(CPU_TWINS + WEB_ROWS + j));
        total.set(path, (total.get(path) ?? 0) + 1);
        if (shaderRowPresent(WEB_ROWS + j, WEB_ROWS, u.uTargetCount, u.uTourTarget)) {
          present.set(path, (present.get(path) ?? 0) + 1);
        }
      }
      const expectedShare = 5000 / TOUR_ROWS;
      expect(total.size, 'stream paths and lanes in the tour block').toBe(14);
      for (const [path, count] of total) {
        const share = (present.get(path) ?? 0) / count;
        const ratio = share / expectedShare;
        expect(ratio, `path ${path}: ${share.toFixed(4)} of ${count} sprites present`).toBeGreaterThanOrEqual(0.8);
        expect(ratio, `path ${path}: ${share.toFixed(4)} of ${count} sprites present`).toBeLessThanOrEqual(1.2);
      }
    } finally {
      traffic.dispose();
    }
  }, 300000);

  it('ST-d: the simulation forecast positions are unchanged since commit 9fb3b00f', () => {
    const forecast = createTrafficForecast(SEED);
    const ids: number[] = [];
    for (let k = 0; k < 2000; k += 1) ids.push(Math.floor((k * forecast.count) / 2000));
    const hash = createHash('sha256');
    const out = { x: 0, y: 0, z: 0 };
    for (const t of [30, 90, 300]) {
      for (const id of ids) {
        forecast.position(id, t, out);
        hash.update(Float64Array.of(out.x, out.y, out.z));
      }
    }
    expect(hash.digest('hex')).toBe(FORECAST_DIGEST_AT_9FB3B00F);
  }, 300000);

  it('ST-e: High to Low to High keeps every alpha in [0, 1], fades in the set time, and ends in the ST-a state', async () => {
    const production = await loadProduction();
    const traffic = createSkyriverTraffic(production.options);
    try {
      const high = production.steps.find(step => step.id === 'high');
      const low = production.steps.find(step => step.id === 'low');
      if (high === undefined || low === undefined) throw new Error('STEP_COMPOSITION_STEP_MISSING');
      const { geometry, material } = impostorField(traffic);
      const fromAlpha = floatAttribute(geometry, 'aFromAlpha');
      const rowCount = fromAlpha.count - CPU_TWINS;
      let tick = settleStep(traffic, production.quality(high), 300);

      for (const next of [low, high]) {
        const changeTick = tick;
        traffic.setQuality(production.quality(next));
        let previousAlpha: Float64Array | null = null;
        let previousK = 0;
        for (let offset = 0; offset <= 42; offset += 6) {
          traffic.update({ tick: changeTick + offset, alpha: 0 }, CAMERA);
          const fadeK = uniformNumber(material, 'uFadeK');
          const elapsedS = offset / TICK_RATE_HZ;
          // The fade runs for IMPOSTOR_TIER_FADE_S (1.2 s) and is complete inside that time.
          if (offset <= 30) expect(fadeK, `progress at ${offset} ticks`).toBeLessThan(1);
          if (offset >= 36) expect(fadeK, `progress at ${offset} ticks`).toBeGreaterThan(1 - 1e-6);
          expect(fadeK).toBeCloseTo(Math.min(1, elapsedS / IMPOSTOR_TIER_FADE_S), 6);

          const u = shaderUniforms(material);
          const alphas = new Float64Array(rowCount);
          for (let i = 0; i < rowCount; i += 1) {
            const toAlpha = shaderRowPresent(i, WEB_ROWS, u.uTargetCount, u.uTourTarget) ? 1 : 0;
            const alpha = fromAlpha.getX(CPU_TWINS + i) * (1 - fadeK) + toAlpha * fadeK;
            if (!(alpha >= 0 && alpha <= 1)) throw new Error(`STEP_COMPOSITION_ALPHA_OUT_OF_RANGE:${i}:${alpha}`);
            // alpha moves by at most |to - from| times the change in progress. Both are at most 1.
            if (previousAlpha !== null && Math.abs(alpha - previousAlpha[i]!) > (fadeK - previousK) + 1e-9) {
              throw new Error(`STEP_COMPOSITION_ALPHA_POP:${i}:${offset}`);
            }
            alphas[i] = alpha;
          }
          previousAlpha = alphas;
          previousK = fadeK;
        }
        tick = changeTick + 42;
        const counted = countShaderRows(material);
        expect(counted.tour, `${next.id} tour rows after the fade`).toBe(next.tourImpostors);
        expect(counted.web, `${next.id} web rows after the fade`).toBe(webRowsOf(next));
      }
    } finally {
      traffic.dispose();
    }
  }, 600000);

  it('ST-f: the first 1,000 web rows and the first 1,000 tour rows keep their attributes', () => {
    const attrs = deriveIndependentAttributes(SEED, WEB_ROWS, TOUR_ROWS, undefined, 'city');
    const hash = createHash('sha256');
    for (const first of [0, WEB_ROWS]) {
      for (let i = first; i < first + 1000; i += 1) {
        hash.update(Float32Array.from(attrs.streamArcPhaseSeed.subarray(i * 4, i * 4 + 4)));
      }
    }
    expect(hash.digest('hex')).toBe(ROW_DIGEST_AT_9FB3B00F);
  }, 300000);

  it('keeps the single-number transition exact for a prefix target', () => {
    const transition = createImpostorTierTransition(1000, 0, IMPOSTOR_TIER_FADE_S);
    expect(transition.retarget(0, 600)).toBe(true);
    transition.evaluate(IMPOSTOR_TIER_FADE_S + 1);
    expect(transition.targetCount).toBe(600);
    expect(transition.drawnCount).toBe(600);
    expect(transition.instanceAlpha(599)).toBe(1);
    expect(transition.instanceAlpha(600)).toBe(0);
  });
});
