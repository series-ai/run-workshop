import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { disposeStaticBatches, mergeColoredStaticBoxes, mergeColoredStaticGeometries } from './staticBatch';

describe('mergeColoredStaticBoxes and mergeColoredStaticGeometries', () => {
  it('merges multi-color boxes by shadow flags alone and bakes per-vertex RGB colors', () => {
    const batches = mergeColoredStaticBoxes([
      { center: [0, 0, 0], size: [1, 1, 1], color: '#ff0000' },
      { center: [2, 0, 0], size: [1, 1, 1], color: '#00ff00' },
      { center: [4, 0, 0], size: [1, 1, 1], color: '#0000ff', castShadow: false, receiveShadow: false },
    ]);

    expect(batches).toHaveLength(2);
    const shadowed = batches.find((b) => b.castShadow && b.receiveShadow)!;
    expect(shadowed.geometry.index!.count).toBe(72);
    const colors = shadowed.geometry.getAttribute('color');
    expect(colors.count).toBe(48);
    expect(colors.getX(0)).toBeCloseTo(1, 5);
    expect(colors.getY(0)).toBeCloseTo(0, 5);
    expect(colors.getX(24)).toBeCloseTo(0, 5);
    expect(colors.getY(24)).toBeCloseTo(1, 5);
    disposeStaticBatches(batches);
  });

  it('matches Three.js XYZ Euler rotation order for multi-axis rotations', () => {
    const rotation: readonly [number, number, number] = [0.35, -0.7, 0.5];
    const center: readonly [number, number, number] = [1, 2, 3];
    const batches = mergeColoredStaticBoxes([{ center, size: [1, 2, 3], color: '#ffffff', rotation }]);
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

  it('merges arbitrary geometries with position/rotation without mutating inputs', () => {
    const input = new THREE.CylinderGeometry(0.5, 0.5, 2, 8);
    const beforeY = input.getAttribute('position').getY(0);
    const batches = mergeColoredStaticGeometries([
      { geometry: input, color: '#ffffff', position: [0, 5, 0], rotation: [0, Math.PI / 2, 0] },
      { geometry: input, color: '#333333', position: [3, 5, 0], rotation: [0, 0, 0] },
    ]);
    expect(input.getAttribute('position').getY(0)).toBeCloseTo(beforeY, 6);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.geometry.getAttribute('position').count).toBe(input.getAttribute('position').count * 2);
    expect(batches[0]!.geometry.getAttribute('color').count).toBe(input.getAttribute('position').count * 2);
    input.dispose();
    disposeStaticBatches(batches);
  });
});
