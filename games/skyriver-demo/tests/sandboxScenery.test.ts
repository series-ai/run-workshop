/**
 * @file sandboxScenery.test.ts - T5d. Scenery with no collision must not stand where a player can fly.
 *
 * Scenery kinds 1 to 5 (infill towers, outer bands, crowns, bridges and signs) have no collision.
 * The plan emits one of them only when its box lies clear of the reachable region. The reachable
 * region is the flight bounds grown by 200 m in x and z, and the urban rim square. Kinds 0, 6, 7 and
 * 8 (abyss deck, landing pads, pad pylons, sky gates) keep their rows from commit 96d29439.
 *
 * The digests below come from the unchanged code at commit 96d29439. They were made by
 * `.plans/skyriver-full-city/evidence/t5d/probe/digest-sandbox.ts` before the change.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { deriveCityLayout } from '../src/sim/derive';
import {
  SANDBOX_KIND_ABYSS_DECK,
  SANDBOX_KIND_LANDING_PAD,
  SANDBOX_KIND_PAD_PYLON,
  SANDBOX_KIND_SKY_GATE,
  SANDBOX_SCENERY_FLIGHT_CLEARANCE_M,
  SKYRIVER_SANDBOX_GATE_COUNT,
  SKYRIVER_SANDBOX_PAD_COUNT,
  deriveSandboxCityPlan,
  type SkyriverSandboxInstance,
} from '../src/render/sandboxCity';
import { SKYRIVER_FLIGHT_BOUNDS } from '../src/world/flightBounds';
import { URBAN_GRID_RIM_EXTENT_M } from '../src/world/urbanGrid';

const SEEDS = [424242, 0, 2147483647] as const;
const KEPT_KINDS: readonly number[] = [SANDBOX_KIND_ABYSS_DECK, SANDBOX_KIND_LANDING_PAD, SANDBOX_KIND_PAD_PYLON, SANDBOX_KIND_SKY_GATE];

// Commit 96d29439, before T5d. Keyed by seed.
const BASELINE_96D29439: Record<number, { readonly pads: string; readonly gates: string; readonly keptKinds: string }> = {
  424242: {
    pads: '7dd54b27a5d6506d4b82f66233d1a85e573caa8cd1abe42c794d722b3b35187c',
    gates: '401b191781e1a2031cf585e36c460f3630f00f38747c72e1ed1790a09b56077b',
    keptKinds: '8f4c19a96b0b3a29ae52b22746401128a5a117d11fe3e88e4939edf7f22158fd',
  },
  0: {
    pads: '4fb62a12f060c37f86fda5bf46946985d149b24405a42a12e123cf723d390b1e',
    gates: '42125c1d4c2cde6b6671021630f2298e028ee002b10398348588d55dff0dafca',
    keptKinds: '29582ab0d080913645f7178c6abe028f10cc0038f1897da11481a8aa05ffebf7',
  },
  2147483647: {
    pads: '498ca96efee96477a10bf1c2c9cb424f9af48cc7755f3de9279497ff647ffe1b',
    gates: 'a446e791591730a5b6845d1daacd90ec649e6c7710c78fc023550ad7bdc7cb95',
    keptKinds: '4c3323212dc0752d323be59d179651b3eac954159ee1c544cfc1c0d9e2360e59',
  },
};

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function instanceRow(i: SkyriverSandboxInstance): unknown[] {
  return [i.x, i.y, i.z, i.sx, i.sy, i.sz, i.headingRad, i.kind, i.paletteId, i.seed, i.landmarkIndex, i.rgb];
}

// The axis-aligned bound of a rectangle of sx by sz turned by headingRad about Y, from its corners.
function footprintBound(i: SkyriverSandboxInstance): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const c = Math.cos(i.headingRad);
  const s = Math.sin(i.headingRad);
  const corners: [number, number][] = [
    [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5],
  ].map(([u, v]) => [u * i.sx, v * i.sz] as [number, number]).map(([u, v]) => [i.x + u * c + v * s, i.z - u * s + v * c] as [number, number]);
  const xs = corners.map((p) => p[0]);
  const zs = corners.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

describe('T5d sandbox scenery stays out of the reachable region', () => {
  it.each(SEEDS)('SB-a: no scenery box of kinds 1 to 5 meets the reachable region, seed %i', (seed) => {
    const plan = deriveSandboxCityPlan(deriveCityLayout(seed));
    const b = SKYRIVER_FLIGHT_BOUNDS;
    const m = SANDBOX_SCENERY_FLIGHT_CLEARANCE_M;
    const r = URBAN_GRID_RIM_EXTENT_M;
    for (const inst of plan.instances) {
      if (inst.kind < 1 || inst.kind > 5) continue;
      const box = footprintBound(inst);
      // Open-interval overlap test against the flight bounds grown by the clearance.
      const meetsFlight = box.maxX > b.minX - m && box.minX < b.maxX + m && box.maxZ > b.minZ - m && box.minZ < b.maxZ + m;
      // Overlap test against the urban rim square of half-size r about the origin.
      const meetsRim = box.maxX > -r && box.minX < r && box.maxZ > -r && box.minZ < r;
      expect(meetsFlight, `kind ${inst.kind} at (${inst.x}, ${inst.z}) meets the flight bounds`).toBe(false);
      expect(meetsRim, `kind ${inst.kind} at (${inst.x}, ${inst.z}) meets the rim square`).toBe(false);
    }
    // The filter acted. Without it the generated scenery would be emitted.
    expect(plan.counts.removedSceneryInstances).toBeGreaterThan(0);
  });

  it.each(SEEDS)('SB-b: landing pads and sky-gates keep the positions of commit 96d29439, seed %i', (seed) => {
    const plan = deriveSandboxCityPlan(deriveCityLayout(seed));
    expect(plan.landingPads.length).toBe(SKYRIVER_SANDBOX_PAD_COUNT);
    expect(plan.skyGates.length).toBe(SKYRIVER_SANDBOX_GATE_COUNT);
    const pads = plan.landingPads.map((p) => [p.index, p.id, p.x, p.roofY, p.z, p.radiusM, p.headingRad, p.paletteId, p.districtLabel, p.stratumLabel, p.label]);
    const gates = plan.skyGates.map((g) => [g.index, g.id, g.x, g.y, g.z, g.headingRad, g.triggerRadiusM, g.paletteId, g.districtLabel, g.stratumLabel, g.label]);
    expect(sha256(JSON.stringify(pads))).toBe(BASELINE_96D29439[seed]!.pads);
    expect(sha256(JSON.stringify(gates))).toBe(BASELINE_96D29439[seed]!.gates);
  });

  it.each(SEEDS)('SB-c: instances of kinds 0, 6, 7 and 8 match commit 96d29439, seed %i', (seed) => {
    const plan = deriveSandboxCityPlan(deriveCityLayout(seed));
    const rows = plan.instances.filter((i) => KEPT_KINDS.includes(i.kind)).map(instanceRow);
    expect(sha256(JSON.stringify(rows))).toBe(BASELINE_96D29439[seed]!.keptKinds);
  });

  it.each(SEEDS)('SB-d: every sandbox light source belongs to a kept instance, a pad or a gate, seed %i', (seed) => {
    const plan = deriveSandboxCityPlan(deriveCityLayout(seed));
    const padLightIds = new Set(plan.landingPads.map((p) => `sandbox-pad:${p.id}`));
    for (const light of plan.lightSources) {
      if (padLightIds.has(light.id)) continue;
      // A sign light sits at the centre of its sign instance. The sign instance must be emitted.
      expect(light.id.startsWith('sandbox-sign:'), `unexpected light source ${light.id}`).toBe(true);
      const host = plan.instances.find((i) => i.kind === 5 && i.x === light.x && i.y === light.y && i.z === light.z);
      expect(host, `light ${light.id} has no kept sign instance`).toBeDefined();
    }
  });
});
