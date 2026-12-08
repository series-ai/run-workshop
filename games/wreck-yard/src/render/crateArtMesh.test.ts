import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BURNT_MATERIAL, SCORCH_MATERIAL } from '../sim/constants';
import { boxFaceUv, crateArtGeometry, INSIDE_SHADE, type CrateArtCells, type FaceDirection } from './crateArtMesh';

const CELLS: CrateArtCells = { outside: ({ axis, side }) => [axis * 0.2 + (side > 0 ? 0.1 : 0), axis * 0.2 + (side > 0 ? 0.2 : 0.1)], inside: [0.9, 1], v: [0, 1] };

describe('boxFaceUv', () => {
  it('matches the texture coordinates of three.js BoxGeometry on every face, so piece art lines up with the whole crate', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const position = box.getAttribute('position');
    const normal = box.getAttribute('normal');
    const uv = box.getAttribute('uv');
    for (let index = 0; index < position.count; index += 1) {
      const n = [normal.getX(index), normal.getY(index), normal.getZ(index)];
      const axis = n.findIndex((value) => Math.abs(value) > 0.5) as FaceDirection['axis'];
      const side = Math.sign(n[axis]!) as FaceDirection['side'];
      const [u, v] = boxFaceUv({ axis, side }, [position.getX(index), position.getY(index), position.getZ(index)]);
      expect(u).toBeCloseTo(uv.getX(index), 6);
      expect(v).toBeCloseTo(uv.getY(index), 6);
    }
  });
});

describe('crateArtGeometry', () => {
  it('draws only exposed faces, with outward normals, and shades inside faces darker than the art', () => {
    // A 1 x 2 x 1 board on the +x side of the crate, at rows 4 and 5.
    const geometry = crateArtGeometry({ x: 1, y: 2, z: 1 }, new Uint8Array([2, 2]), [11, 4, 6], 0.08, CELLS);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const color = geometry.getAttribute('color');
    // Two voxels share one face: 10 exposed faces, 4 corners each.
    expect(position.count).toBe(40);
    let outside = 0;
    for (let quad = 0; quad < 10; quad += 1) {
      const corner = quad * 4;
      const a = new THREE.Vector3().fromBufferAttribute(position, corner);
      const b = new THREE.Vector3().fromBufferAttribute(position, corner + 1);
      const c = new THREE.Vector3().fromBufferAttribute(position, corner + 3);
      const winding = b.sub(a).cross(c.sub(a)).normalize();
      expect(winding.dot(new THREE.Vector3().fromBufferAttribute(normal, corner))).toBeCloseTo(1, 6);
      if (normal.getX(corner) > 0.5) { outside += 1; expect(color.getX(corner)).toBe(1); }
      else expect(color.getX(corner)).toBeCloseTo(INSIDE_SHADE, 6);
    }
    // Only the +x faces lie on the outside of the crate.
    expect(outside).toBe(2);
  });

  it('centers the mesh on the voxel grid, as the collider does', () => {
    const geometry = crateArtGeometry({ x: 12, y: 2, z: 1 }, new Uint8Array(24).fill(2), [0, 0, 11], 0.08, CELLS);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.min.x).toBeCloseTo(-0.48, 6);
    expect(box.max.x).toBeCloseTo(0.48, 6);
    expect(box.max.y).toBeCloseTo(0.08, 6);
  });

  it('tags scorch and burnt voxels with heat markers and voxel coordinates without altering normal wood', () => {
    const geometry = crateArtGeometry(
      { x: 3, y: 1, z: 1 },
      new Uint8Array([2, SCORCH_MATERIAL, BURNT_MATERIAL]),
      [0, 0, 11],
      0.08,
      CELLS,
    );
    const heat = geometry.getAttribute('aHeat');
    const voxelPos = geometry.getAttribute('aVoxelPos');
    expect(heat.count).toBe(geometry.getAttribute('position').count);
    const byX = new Map<number, Set<number>>();
    for (let i = 0; i < heat.count; i += 1) {
      const x = voxelPos.getX(i);
      const set = byX.get(x) ?? new Set<number>();
      set.add(heat.getX(i));
      byX.set(x, set);
    }
    expect([...(byX.get(0) ?? [])]).toEqual([0]);
    expect([...(byX.get(1) ?? [])]).toEqual([1]);
    expect([...(byX.get(2) ?? [])]).toEqual([2]);
  });
});
