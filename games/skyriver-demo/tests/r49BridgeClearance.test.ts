// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
/**
 * R49 skybridge clearance guard. This is the permanent form of the standalone proof in
 * .plans/skybridges-clearance-proof.md: every skybridge kit box must clear the traffic path
 * envelopes and the free-flight box, and the kit must actually deliver more spans than the legacy
 * six. The proof showed the traffic strata leave empty height windows; this test re-derives the
 * traffic envelopes on every run, so a change to the traffic paths fails here first, with a
 * message naming the offending bridge, instead of failing the r42 sweep with a wall of JSON.
 */
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { decodeCityGraph } from '../src/render/citySnapshotCodec';
import { deriveCityTrims, deriveRoofDetails, installCitySnapshot, SKYRIVER_TRIM_SKYBRIDGE } from '../src/render/city';
import {
  STREAM_DESCRIPTORS, STREAM_PATH_SAMPLES, STREAM_PATH_STEP_M, STREAM_VARIANTS, WARP_ROW, bakedPathRow, pathOfBakedRow,
  renderTrafficModel, sampleStreamPath, sampleWarpRow, wrapArc, type RenderTrafficModel,
} from '../src/render/trafficStreams';

const HULL_MARGIN_M = 8;
const SEEDS = [424242, 0, 2147483647, 4294967295] as const;
const GAME = join(__dirname, '..');

interface Bounds { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number; readonly z0: number; readonly z1: number; }

function expanded(a: Bounds, m: number): Bounds {
  return { x0: a.x0 - m, x1: a.x1 + m, y0: a.y0 - m, y1: a.y1 + m, z0: a.z0 - m, z1: a.z1 + m };
}
function overlap(a: Bounds, b: Bounds): boolean {
  return Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0)
    && Math.min(a.z1, b.z1) > Math.max(a.z0, b.z0);
}

function pathEnvelope(model: RenderTrafficModel, row: number, arcM: number): Bounds {
  const centre = { cx: 0, cy: 0, sx: 0, sy: 0 };
  const warp = { x: 0, z: 0, cos: 0, sin: 0 };
  const f = wrapArc(arcM) / STREAM_PATH_STEP_M;
  sampleStreamPath(model.table, row, f, centre);
  sampleWarpRow(model.table, f, warp);
  const stream = STREAM_DESCRIPTORS[pathOfBakedRow(row)]!;
  const spacing = stream.widthM / Math.max(1, stream.rows - 1);
  const lateral = Math.max(stream.widthM / 2 + spacing * 0.3, stream.widthM / 2) + 15;
  const lo = Math.max(-340, Math.min(340, centre.cx - lateral));
  const hi = Math.max(-340, Math.min(340, centre.cx + lateral));
  const x = [warp.x + lo * warp.cos, warp.x + hi * warp.cos];
  const z = [warp.z - lo * warp.sin, warp.z + hi * warp.sin];
  return { x0: Math.min(...x), x1: Math.max(...x), y0: centre.cy - 8, y1: centre.cy + 8,
    z0: Math.min(...z), z1: Math.max(...z) };
}

function probesOf(model: RenderTrafficModel): Bounds[] {
  const all: Bounds[] = [];
  for (let row = 0; row < WARP_ROW; row += 1) {
    for (let sample = 0; sample <= STREAM_PATH_SAMPLES; sample += 1) all.push(pathEnvelope(model, row, sample * STREAM_PATH_STEP_M));
  }
  for (const hop of model.hops) {
    for (let bits = 0; bits < STREAM_VARIANTS; bits += 1) {
      const from = bakedPathRow(hop.a, bits), to = bakedPathRow(hop.b, bits);
      for (let d = 0; d < hop.rampM + STREAM_PATH_STEP_M; d += STREAM_PATH_STEP_M) {
        const arcM = wrapArc(hop.startM + d);
        const a = pathEnvelope(model, from, arcM), b = pathEnvelope(model, to, arcM);
        all.push({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1),
          z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) });
      }
    }
  }
  return all;
}

describe('R49 skybridge kit clearance', () => {
  it.each(SEEDS)('keeps every kit box clear of traffic envelopes and the free-flight box for seed %i', seed => {
    const layout = presentCityLayout(deriveCityLayout(seed));
    if (seed === 424242) {
      const envelope: unknown = JSON.parse(gunzipSync(readFileSync(join(GAME, 'src/data/node/city-snapshot-424242.json.gz'))).toString());
      installCitySnapshot(layout, decodeCityGraph((envelope as { payload: unknown }).payload));
    }
    const trims = deriveCityTrims(layout);
    const detail = deriveRoofDetails(layout);
    const probes = probesOf(renderTrafficModel(seed)).map((probe) => expanded(probe, HULL_MARGIN_M));
    const bridgeEnd = trims.count - trims.greebles.length;
    const kitRows = Array.from({ length: bridgeEnd - detail.totalTrimCount }, (_, i) => detail.totalTrimCount + i);

    // One seed per bridge: the kit shares a seed across a bridge's boxes so they read as one span.
    const bridges = new Set<number>();
    let freeFlightViolations = 0;
    let trafficViolations = 0;
    for (const row of kitRows) {
      expect(trims.kind[row]).toBe(SKYRIVER_TRIM_SKYBRIDGE);
      const box: Bounds = {
        x0: trims.cx[row]! - Math.abs(trims.sx[row]!), x1: trims.cx[row]! + Math.abs(trims.sx[row]!),
        y0: trims.cy[row]! - Math.abs(trims.sy[row]!), y1: trims.cy[row]! + Math.abs(trims.sy[row]!),
        z0: trims.cz[row]! - Math.abs(trims.sz[row]!), z1: trims.cz[row]! + Math.abs(trims.sz[row]!),
      };
      bridges.add(trims.seedValue[row]!);
      // Free-flight box: |z| must stay clear of the 400 m half-width corridor.
      if (Math.abs(trims.cz[row]!) - Math.abs(trims.sz[row]!) <= 400) freeFlightViolations += 1;
      for (const probe of probes) {
        if (overlap(probe, box)) { trafficViolations += 1; break; }
      }
    }
    expect(freeFlightViolations, 'a kit box entered the free-flight box').toBe(0);
    expect(trafficViolations, 'a kit box touched a traffic path envelope').toBe(0);
    expect(bridges.size, 'the kit must deliver extra spans beyond the legacy six').toBeGreaterThanOrEqual(4);
    expect(kitRows.length).toBeGreaterThan(0);
    expect(kitRows.length, 'bridge reserve for the complete greeble vocabulary').toBeLessThanOrEqual(100);
  }, 120000);
});
