import { describe, expect, it } from 'vitest';
import { disposeStaticBatches, mergeStaticBoxes } from './staticBatch';

describe('mergeStaticBoxes', () => {
  it('merges boxes that share color and shadow flags into one BufferGeometry per bucket', () => {
    const batches = mergeStaticBoxes([
      { center: [0, 0, 0], size: [1, 1, 1], color: '#ff0000' },
      { center: [2, 0, 0], size: [1, 2, 1], color: '#FF0000' },
      { center: [4, 0, 0], size: [1, 1, 1], color: '#00ff00', castShadow: false, receiveShadow: true },
      { center: [6, 0, 0], size: [1, 1, 1], color: '#ff0000', castShadow: false, receiveShadow: false },
    ]);

    expect(batches).toHaveLength(3);
    const redShadow = batches.find((b) => b.color.toLowerCase() === '#ff0000' && b.castShadow);
    expect(redShadow).toBeDefined();
    // Each BoxGeometry has 12 triangles (36 indices); 2 merged boxes = 72 indices.
    expect(redShadow!.geometry.index!.count).toBe(72);

    const redNoShadow = batches.find((b) => b.color.toLowerCase() === '#ff0000' && !b.castShadow);
    expect(redNoShadow!.geometry.index!.count).toBe(36);

    disposeStaticBatches(batches);
  });
});
