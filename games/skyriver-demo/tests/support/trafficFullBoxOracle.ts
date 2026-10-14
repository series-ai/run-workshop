import type { Box3 } from 'three';

export interface TrafficFullBoxIndex {
  readonly boxes: readonly Box3[];
  readonly cellM: number;
  readonly cells: ReadonlyMap<string, readonly number[]>;
  query(bounds: Box3, paddingM?: number): readonly number[];
}
const bits = new DataView(new ArrayBuffer(8));
function outward(value: number, up: boolean): number {
  if (value === 0) return up ? Number.MIN_VALUE : -Number.MIN_VALUE;
  bits.setFloat64(0, value);
  let word = bits.getBigUint64(0);
  word = (value > 0) === up ? word + 1n : word - 1n;
  bits.setBigUint64(0, word);
  return bits.getFloat64(0);
}

/** Keep exact Box3 contacts and the old strict near-box test. No geometry tolerance is used. */
export function createTrafficFullBoxIndex(boxes: readonly Box3[], cellM = 512): TrafficFullBoxIndex {
  if (!Number.isFinite(cellM) || cellM <= 0) throw new Error('TRAFFIC_ORACLE_CELL');
  const cells = new Map<string, number[]>();
  for (const [id, box] of boxes.entries()) {
    if (![box.min.x, box.max.x, box.min.z, box.max.z].every(Number.isFinite)
      || box.min.x > box.max.x || box.min.z > box.max.z) throw new Error('TRAFFIC_ORACLE_BOX');
    for (let z = Math.floor(box.min.z / cellM); z <= Math.floor(box.max.z / cellM); z++) {
      for (let x = Math.floor(box.min.x / cellM); x <= Math.floor(box.max.x / cellM); x++) {
        const key = `${x},${z}`, bucket = cells.get(key);
        if (bucket) bucket.push(id); else cells.set(key, [id]);
      }
    }
  }
  for (const bucket of cells.values()) Object.freeze(bucket);
  const stamps = new Uint32Array(boxes.length);
  let epoch = 0;
  return Object.freeze({ boxes, cellM, cells,
    query(bounds: Box3, paddingM = 30): readonly number[] {
      if (!Number.isFinite(paddingM) || paddingM < 0 || ![bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z].every(Number.isFinite)
        || bounds.min.x > bounds.max.x || bounds.min.z > bounds.max.z) throw new Error('TRAFFIC_ORACLE_QUERY');
      // Round cell selection outwards. The final predicate uses the original arithmetic.
      const x0 = Math.floor(outward(bounds.min.x - paddingM, false) / cellM);
      const x1 = Math.floor(outward(bounds.max.x + paddingM, true) / cellM);
      const z0 = Math.floor(outward(bounds.min.z - paddingM, false) / cellM);
      const z1 = Math.floor(outward(bounds.max.z + paddingM, true) / cellM);
      const eligible = (id: number) => {
        const box = boxes[id]!;
        const near = bounds.max.x > box.min.x - paddingM && bounds.min.x < box.max.x + paddingM
          && bounds.max.z > box.min.z - paddingM && bounds.min.z < box.max.z + paddingM;
        const contact = bounds.max.x >= box.min.x && bounds.min.x <= box.max.x
          && bounds.max.z >= box.min.z && bounds.min.z <= box.max.z;
        return near || contact;
      };
      const ids: number[] = [];
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > cells.size) {
        for (let id = 0; id < boxes.length; id++) if (eligible(id)) ids.push(id);
        return ids;
      }
      if (epoch === 0xffffffff) { stamps.fill(0); epoch = 0; }
      epoch++;
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const bucket = cells.get(`${x},${z}`);
        if (!bucket) continue;
        for (const id of bucket) {
          if (stamps[id] === epoch) continue;
          stamps[id] = epoch;
          if (eligible(id)) ids.push(id);
        }
      }
      ids.sort((a, b) => a - b);
      return ids;
    },
  });
}
