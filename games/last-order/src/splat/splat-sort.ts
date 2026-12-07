const BUCKET_COUNT = 65536;

export interface SorterState {
  readonly capacity: number;
  readonly depths: Float32Array;
  readonly keys: Uint16Array;
  readonly counts: Uint32Array;
}

export function createSorterState(capacity: number): SorterState {
  if (!Number.isInteger(capacity) || capacity <= 0) {
    throw new Error(`Expected positive integer sorter capacity, received ${capacity}`);
  }
  return {
    capacity,
    depths: new Float32Array(capacity),
    keys: new Uint16Array(capacity),
    counts: new Uint32Array(BUCKET_COUNT),
  };
}

/**
 * O(N) 16-bit counting sort of splat indices from back (furthest, most negative camera Z)
 * to front (nearest, least negative camera Z) in right-handed OpenGL/Three.js camera space.
 *
 * `viewMatrixElements` is the 16-element column-major Three.js Matrix4.elements array.
 */
export function sortSplatsBackToFront(
  positions: Float32Array,
  count: number,
  viewMatrixElements: ArrayLike<number>,
  outIndices: Uint32Array,
  state: SorterState,
): void {
  if (count === 0) return;
  if (count > state.capacity) {
    throw new Error(`Sort count (${count}) exceeds sorter capacity (${state.capacity})`);
  }
  if (outIndices.length < count) {
    throw new Error(`outIndices length (${outIndices.length}) < count (${count})`);
  }

  const m2 = viewMatrixElements[2]!;
  const m6 = viewMatrixElements[6]!;
  const m10 = viewMatrixElements[10]!;
  const m14 = viewMatrixElements[14]!;

  const depths = state.depths;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const zCam =
      m2 * positions[i3]! + m6 * positions[i3 + 1]! + m10 * positions[i3 + 2]! + m14;
    depths[i] = zCam;
    if (zCam < minZ) minZ = zCam;
    if (zCam > maxZ) maxZ = zCam;
  }

  const span = maxZ - minZ;
  if (span <= 1e-7) {
    for (let i = 0; i < count; i++) {
      outIndices[i] = i;
    }
    return;
  }

  const counts = state.counts;
  counts.fill(0);

  const keys = state.keys;
  const invSpan = (BUCKET_COUNT - 1) / span;

  for (let i = 0; i < count; i++) {
    const k = ((depths[i]! - minZ) * invSpan) | 0;
    keys[i] = k;
    counts[k] = counts[k]! + 1;
  }

  // Exclusive prefix sum -> starting offset for each bucket (ascending zCam = back-to-front)
  let sum = 0;
  for (let b = 0; b < BUCKET_COUNT; b++) {
    const c = counts[b]!;
    counts[b] = sum;
    sum += c;
  }

  for (let i = 0; i < count; i++) {
    const k = keys[i]!;
    const dst = counts[k]!;
    outIndices[dst] = i;
    counts[k] = dst + 1;
  }
}
