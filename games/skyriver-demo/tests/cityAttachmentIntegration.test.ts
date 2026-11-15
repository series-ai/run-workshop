import { deriveAvenueBoxRows } from '../src/world/cityGeometry';
import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveBaseDrawnComponents, deriveCityAttachmentFamily, deriveCityTrims, deriveDrawnComponents, deriveCityTerraceFamily,
  citySnapshotFamilyPresence, clearCitySnapshot, exportCitySnapshot, installCitySnapshot, readCitySnapshot,
  type SkyriverCitySnapshot } from '../src/world/cityGeometry';
import { encodePhysicalComponent } from '../src/world/physicalEncoding';
import { decodeCityGraph, encodeCityGraph } from '../src/render/citySnapshotCodec';
import { assertCityAttachmentSupport } from '../src/world/cityAttachments';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';

function physicalDigest(rows: readonly SkyriverSolidComponent[]): string {
  const bytes = new ArrayBuffer(rows.length * 124), view = new DataView(bytes);
  let offset = 0;
  for (const row of rows) {
    for (const value of [row.id, row.sourceKind, row.sourceIndex]) { view.setUint32(offset, value, true); offset += 4; }
    for (const value of row.matrix) { view.setFloat32(offset, value === 0 ? 0 : value, true); offset += 4; }
    for (const key of ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'] as const) {
      view.setFloat64(offset, row[key] === 0 ? 0 : row[key], true); offset += 8;
    }
  }
  return createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
}

function originalFamilies(snapshot: SkyriverCitySnapshot) {
  const { attachments: _attachments, terraces: _terraces, ...original } = snapshot;
  return original;
}

describe('city attachment integration', () => {
  let layout: ReturnType<typeof presentCityLayout>;
  let snapshot: SkyriverCitySnapshot;
  beforeAll(() => {
    layout = presentCityLayout(deriveCityLayout(424242));
    snapshot = exportCitySnapshot(layout);
  }, 120000);

  it('produces useful supported links without changing any original physical row', () => {
    const base = deriveBaseDrawnComponents(layout), family = deriveCityAttachmentFamily(layout);
    expect(base).toHaveLength(22112);
    expect(family.sites).toHaveLength(8);
    expect(family.parts).toHaveLength(250);
    expect(family.sites.filter(site => site.floorY < 450), 'lower covered links').toHaveLength(4);
    expect(family.sites.filter(site => site.floorY > 2200), 'upper covered links').toHaveLength(4);
    expect(deriveCityTrims(layout).count).toBe(15700);
    expect(family.sourceStart).toBe(15700);
    const baseSolids = base.map(encodePhysicalComponent);
    // Checkpoint23881cef: saved JSON bounds and IDs; raw matrix hashes retain signed zero.
    expect(physicalDigest(baseSolids)).toBe('835c527b2b18ad7199b76984244730a3a942049d11f5580b015711c3bdfc3400');
    const matrixHash = (kind: number) => createHash('sha256').update(new Uint8Array(
      new Float32Array(baseSolids.filter(row => row.sourceKind === kind).flatMap(row => [...row.matrix])).buffer)).digest('hex');
    expect(matrixHash(0)).toBe('7e5ff0ce8ccbddfd16a3455974a2bcfeb4dfc61160ad6288a40468f8d31a4661');
    expect(matrixHash(1)).toBe('af861a45e296cf676dad9f5bafae7c88618257885baef1785ca9461b8995e7d1');
    expect(layout.boxes.slice(0, base.length)).toEqual(baseSolids);
    const places = deriveCityTerraceFamily(layout);
    expect(places.sites).toHaveLength(2);
    expect(places.parts).toHaveLength(18);
    expect(deriveAvenueBoxRows(layout).slice(base.length + family.parts.length)).toEqual(places.parts.map(part =>
      encodePhysicalComponent({ ...part, sourceKind: 1 })));
    expect(deriveAvenueBoxRows(layout), 'avenue rows').toHaveLength(base.length + family.parts.length + places.parts.length);
    expect(layout.boxes.length - deriveAvenueBoxRows(layout).length, 'urban rows').toBe(15509);
    expect(layout.boxes.slice(base.length, base.length + family.parts.length).map(row => row.sourceIndex)).toEqual(family.parts.map(row => row.sourceIndex));
    expect(() => assertCityAttachmentSupport(family, baseSolids)).not.toThrow();
  });

  it('preserves all original fifteen snapshot payloads', () => {
    const original = originalFamilies(snapshot);
    expect(Object.keys(original)).toHaveLength(15);
    // Checkpoint23881cef: the complete original graph, including shared references and descriptors.
    expect(encodeCityGraph(original).hash).toBe('74bc256c9355c78eab9cfc026db6fd7900dd3ca53f08ad31c25924a1d33a9250');
  });

  function rejectsWithoutWrite(candidate: unknown, expected: RegExp): void {
    installCitySnapshot(layout, snapshot);
    const before = readCitySnapshot(layout), parts = deriveDrawnComponents(layout), boxes = layout.boxes;
    expect(before?.attachments.parts, 'installed physical attachment population').toHaveLength(250);
    const urbanRows = boxes.length - deriveAvenueBoxRows(layout).length;
    expect(urbanRows, 'urban rows').toBe(15509);
    expect(parts.length - urbanRows, 'avenue drawn component population').toBe(22362 + snapshot.terraces.parts.length);
    expect(boxes.length - urbanRows, 'avenue authority population').toBe(22362 + snapshot.terraces.parts.length);
    expect(() => installCitySnapshot(layout, candidate)).toThrow(expected);
    expect(readCitySnapshot(layout)).toEqual(before);
    expect(deriveDrawnComponents(layout)).toBe(parts);
    expect(layout.boxes).toBe(boxes);
  }

  it('requires the family and rejects malformed indices and support IDs before writes', () => {
    const { attachments: _attachments, ...withoutAttachments } = snapshot;
    rejectsWithoutWrite(withoutAttachments, /attachments/u);
    rejectsWithoutWrite({ ...snapshot, attachments: { ...snapshot.attachments, sourceStart: 15593 } }, /attachments/u);
    const parts = snapshot.attachments.parts;
    rejectsWithoutWrite({ ...snapshot, attachments: { ...snapshot.attachments,
      parts: [{ ...parts[0]!, sourceIndex: 0 }, ...parts.slice(1)] } }, /attachments/u);
    rejectsWithoutWrite({ ...snapshot, attachments: { ...snapshot.attachments,
      parts: [{ ...parts[0]!, supportParent: 999999 }, ...parts.slice(1)] } }, /attachments/u);
  });

  it('rejects finite changed boxes and false root paths against actual authority', () => {
    const parts = snapshot.attachments.parts;
    rejectsWithoutWrite({ ...snapshot, attachments: { ...snapshot.attachments,
      parts: [{ ...parts[0]!, x: parts[0]!.x + 1 }, ...parts.slice(1)] } }, /PHYSICAL/u);
    const sites = snapshot.attachments.sites, first = sites[0]!;
    const badRoot = [...first.supportPaths[0], sites[1]!.supportIds[0]];
    rejectsWithoutWrite({ ...snapshot, attachments: { ...snapshot.attachments,
      sites: [{ ...first, supportPaths: [badRoot, first.supportPaths[1]] }, ...sites.slice(1)] } }, /PHYSICAL|attachments/u);
  });

  it('clears, decodes, and installs all families without regenerating physical authority', () => {
    const encoded = encodeCityGraph(snapshot), decoded = decodeCityGraph(encoded);
    const boxes = layout.boxes, before = deriveDrawnComponents(layout);
    clearCitySnapshot(layout.seed);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed)).every(value => value === false)).toBe(true);
    installCitySnapshot(layout, decoded);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed))).toHaveLength(17);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed)).every(Boolean)).toBe(true);
    expect(deriveDrawnComponents(layout)).toEqual(before);
    expect(layout.boxes).toBe(boxes);
    expect(deriveCityAttachmentFamily(layout)).toBe((decoded as SkyriverCitySnapshot).attachments);
  });
});
