import * as THREE from 'three';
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

  it('matches Three.js XYZ Euler rotation order for multi-axis rotations', () => {
    const rotation: readonly [number, number, number] = [0.35, -0.7, 0.5];
    const center: readonly [number, number, number] = [1, 2, 3];
    const batches = mergeStaticBoxes([{ center, size: [1, 2, 3], color: '#ffffff', rotation }]);
    const expected = new THREE.BoxGeometry(1, 2, 3);
    const refObj = new THREE.Object3D();
    refObj.position.set(...center);
    refObj.rotation.set(rotation[0], rotation[1], rotation[2], 'XYZ');
    refObj.updateMatrix();
    expected.applyMatrix4(refObj.matrix);

    const actualPos = batches[0]!.geometry.getAttribute('position');
    const expectedPos = expected.getAttribute('position');
    for (let i = 0; i < actualPos.count; i += 1) {
      expect(actualPos.getX(i)).toBeCloseTo(expectedPos.getX(i), 5);
      expect(actualPos.getY(i)).toBeCloseTo(expectedPos.getY(i), 5);
      expect(actualPos.getZ(i)).toBeCloseTo(expectedPos.getZ(i), 5);
    }

    expected.dispose();
    disposeStaticBatches(batches);
  });
});
