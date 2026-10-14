import { Box3, Vector3, InstancedMesh, Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import { deriveBlockBoxes } from '../src/sim/derive';
import { createTrafficFullBoxIndex } from './support/trafficFullBoxOracle';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';

const seeds = [424242, 0, 2147483647, 4294967295, 20240917] as const;
function source(seed: number): readonly Box3[] {
  return deriveBlockBoxes(seed).map(box => new Box3(new Vector3(box.minX, box.minY, box.minZ), new Vector3(box.maxX, box.maxY, box.maxZ)));
}
function brute(boxes: readonly Box3[], bounds: Box3) {
  const near: number[] = [], intersections: number[] = [], candidates: number[] = [];
  for (const [id, box] of boxes.entries()) {
    const close = bounds.max.x > box.min.x - 30 && bounds.min.x < box.max.x + 30
      && bounds.max.z > box.min.z - 30 && bounds.min.z < box.max.z + 30;
    const contact = bounds.max.x >= box.min.x && bounds.min.x <= box.max.x
      && bounds.max.z >= box.min.z && bounds.min.z <= box.max.z;
    if (close || contact) candidates.push(id);
    if (close) near.push(id);
    if (bounds.intersectsBox(box)) intersections.push(id);
  }
  return { candidates, near, intersections };
}
function indexed(boxes: readonly Box3[], bounds: Box3, ids: readonly number[]) {
  const near: number[] = [], intersections: number[] = [];
  for (const id of ids) {
    const box = boxes[id]!;
    if (bounds.max.x > box.min.x - 30 && bounds.min.x < box.max.x + 30
      && bounds.max.z > box.min.z - 30 && bounds.min.z < box.max.z + 30) near.push(id);
    if (bounds.intersectsBox(box)) intersections.push(id);
  }
  return { candidates: ids, near, intersections };
}

describe('exact full traffic collision oracle', () => {
  it.each(seeds)('covers every source ID in every touched cell at seed %i', seed => {
    const boxes = source(seed), index = createTrafficFullBoxIndex(boxes);
    expect(boxes.length, 'traffic box source population floor').toBeGreaterThan(0);
    const seen = new Set<number>();
    let assignments = 0;
    for (const [id, box] of boxes.entries()) {
      for (let z = Math.floor(box.min.z / index.cellM); z <= Math.floor(box.max.z / index.cellM); z++) {
        for (let x = Math.floor(box.min.x / index.cellM); x <= Math.floor(box.max.x / index.cellM); x++) {
          expect(index.cells.get(`${x},${z}`)?.includes(id), `missing source ${seed}/${id}/${x}/${z}`).toBe(true);
          assignments++;
        }
      }
      seen.add(id);
    }
    expect(seen.size).toBe(boxes.length);
    expect([...index.cells.values()].reduce((sum, ids) => sum + ids.length, 0)).toBe(assignments);
    console.log(`FULL BOX INDEX seed=${seed} sources=${boxes.length} cells=${index.cells.size} assignments=${assignments}`);
  }, 120000);

  it('matches full brute outcomes at all occupied cell edges and real source contacts', () => {
    const boxes = source(424242), index = createTrafficFullBoxIndex(boxes);
    expect(boxes.length, 'traffic box source population floor').toBeGreaterThan(0);
    const queries: Box3[] = [];
    for (const key of index.cells.keys()) {
      const [x, z] = key.split(',').map(Number), px = x! * index.cellM, pz = z! * index.cellM;
      queries.push(new Box3(new Vector3(px, -2600, pz), new Vector3(px, 14000, pz)));
    }
    const largest = [...boxes].sort((a, b) => (b.max.x - b.min.x) * (b.max.z - b.min.z) - (a.max.x - a.min.x) * (a.max.z - a.min.z))[0]!;
    for (const box of [boxes[0]!, largest, boxes.at(-1)!]) {
      queries.push(box.clone());
      queries.push(new Box3(new Vector3(box.max.x, box.min.y, box.min.z), new Vector3(box.max.x, box.max.y, box.max.z)));
      queries.push(new Box3(new Vector3(box.max.x + 30, box.min.y, box.min.z), new Vector3(box.max.x + 30, box.max.y, box.max.z)));
      queries.push(new Box3(new Vector3(box.min.x - 30, box.min.y, box.min.z), new Vector3(box.min.x - 30, box.max.y, box.max.z)));
    }
    queries.push(new Box3(new Vector3(-512, -2600, -512), new Vector3(-512, 14000, -512)));
    queries.push(new Box3(new Vector3(-30000, -30000, -30000), new Vector3(30000, 30000, 30000)));
    let candidates = 0;
    for (const query of queries) {
      const ids = index.query(query), expected = brute(boxes, query), actual = indexed(boxes, query, ids);
      expect(actual).toEqual(expected);
      expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
      candidates += ids.length;
    }
    expect(queries.length, 'collision oracle query count floor').toBeGreaterThan(0);
    expect(queries.length).toBe(index.cells.size + 14);
    console.log(`FULL BOX EQUIVALENCE queries=${queries.length} bruteRows=${queries.length * boxes.length} candidateRows=${candidates}`);
  }, 120000);
  it('matches the complete brute audit on actual uploaded traffic hull queries', () => {
    const boxes = source(424242), index = createTrafficFullBoxIndex(boxes);
    expect(boxes.length, 'traffic box source population floor').toBeGreaterThan(0);
    const traffic = createSkyriverTraffic({ seed: 424242, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 32, thrusterBudget: 32 },
      maxCarCount: 32, maxThrusterBudget: 32, maxImpostors: 64 });
    const meshes = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
    for (const mesh of meshes) mesh.geometry.computeBoundingBox();
    let queries = 0, candidates = 0;
    try {
      for (const time of [0, 1, 29.7, 60]) {
        traffic.update(time, new Vector3(0, 1500, 0));
        for (let id = 0; id < 32; id++) {
          const car = traffic.carEvidence(id);
          if (!car?.prospectiveHullMatrix) throw new Error('FULL_BOX_REAL_HULL_QUERY_MISSING');
          const bounds = meshes[car.profileIndex]!.geometry.boundingBox!.clone().applyMatrix4(new Matrix4().fromArray(car.prospectiveHullMatrix));
          const ids = index.query(bounds);
          expect(indexed(boxes, bounds, ids)).toEqual(brute(boxes, bounds));
          queries++; candidates += ids.length;
        }
      }
      expect(queries, 'traffic hull query count floor').toBeGreaterThan(0);
      expect(queries).toBe(128);
      console.log(`FULL BOX REAL TRAFFIC queries=${queries} bruteRows=${queries * boxes.length} candidateRows=${candidates}`);
    } finally { traffic.dispose(); }
  });

});
