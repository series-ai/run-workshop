// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { decodeCityGraph } from '../src/render/citySnapshotCodec';
import {
  clearCitySnapshot,
  deriveDrawnComponents,
  installCitySnapshot,
  readCitySnapshot,
  type SkyriverCitySnapshot,
} from '../src/world/cityGeometry';

describe('snapshot physical admission', () => {
  let layout: ReturnType<typeof presentCityLayout>;
  let snapshot: SkyriverCitySnapshot;

  beforeAll(() => {
    layout = presentCityLayout(deriveCityLayout(424242));
    const bytes = readFileSync(new URL('../src/data/node/city-snapshot-424242.json.gz', import.meta.url));
    const envelope = JSON.parse(gunzipSync(bytes).toString('utf8')) as { payload: unknown };
    snapshot = decodeCityGraph(envelope.payload) as SkyriverCitySnapshot;
  });

  function rejectsWithoutWrite(candidate: SkyriverCitySnapshot): void {
    installCitySnapshot(layout, snapshot);
    const before = readCitySnapshot(layout);
    const parts = deriveDrawnComponents(layout);
    const boxes = layout.boxes;
    expect(layout.boxes.length, 'layout authoritative box population').toBeGreaterThan(0);
    expect(() => installCitySnapshot(layout, candidate)).toThrow(/PHYSICAL|AUTHORITY/u);
    expect(readCitySnapshot(layout)).toStrictEqual(before);
    expect(deriveDrawnComponents(layout)).toBe(parts);
    expect(deriveCityLayout(424242).boxes).toBe(boxes);
  }

  it('rejects a finite tower placement change before cache writes', () => {
    expect(snapshot.masses.length, 'snapshot mass record population').toBeGreaterThan(0);
    const first = snapshot.masses[0]!;
    const masses = [{ ...first, y0: first.y0 + 0.5 }, ...snapshot.masses.slice(1)];
    rejectsWithoutWrite({ ...snapshot, masses });
  });

  it('rejects a finite trim placement change before cache writes', () => {
    expect(snapshot.trims.cy.length, 'snapshot trim coordinate population').toBeGreaterThan(0);
    const cy = snapshot.trims.cy.slice();
    cy[0] = cy[0]! + 1;
    rejectsWithoutWrite({ ...snapshot, trims: { ...snapshot.trims, cy } });
  });

  it('clears derived placement views and preserves the immutable sim authority', () => {
    installCitySnapshot(layout, snapshot);
    const before = deriveDrawnComponents(layout);
    const boxes = layout.boxes;
    clearCitySnapshot(layout.seed);
    installCitySnapshot(layout, snapshot);
    const after = deriveDrawnComponents(layout);
    expect(layout.boxes.length, 'layout authoritative box population').toBeGreaterThan(0);
    expect(after).not.toBe(before);
    expect(after).toStrictEqual(before);
    expect(deriveCityLayout(layout.seed).boxes).toBe(boxes);
  });
});
