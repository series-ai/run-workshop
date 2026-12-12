import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { VoxelDims } from 'voxel-kit';
import { BURNT_MATERIAL, SCORCH_MATERIAL, VOXEL_SIZE } from '../sim/constants';
import { breakCrate } from '../sim/crateBreak';
import { IDENTITY_QUAT } from '../sim/math';
import { createCrateSpawns } from '../sim/storage';
import { boxFaceUv, CRATE_CELLS, crateArtGeometry, INSIDE_SHADE, type CrateArtCells, type FaceDirection } from './crateArtMesh';

const CELLS: CrateArtCells = {
  outside: ({ axis, side }) => [axis * 0.2 + (side > 0 ? 0.1 : 0), axis * 0.2 + (side > 0 ? 0.2 : 0.1)],
  inside: [0.9, 1],
  v: [0, 1],
};

function geometryByteSize(geometry: THREE.BufferGeometry): number {
  let bytes = 0;
  for (const attribute of Object.values(geometry.attributes)) {
    bytes += attribute.array.byteLength;
  }
  if (geometry.index) bytes += geometry.index.array.byteLength;
  return bytes;
}

/** Verifies every exposed voxel face is covered by exactly one quad with exact UVs, winding, shading, and heat. */
function assertMatchesPerVoxelSpec(
  dims: VoxelDims,
  voxels: Uint8Array,
  origin: readonly [number, number, number],
  voxelSize: number,
  cells: CrateArtCells,
  tint?: THREE.Color,
): void {
  const geometry = crateArtGeometry(dims, voxels, origin, voxelSize, cells, tint);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const color = geometry.getAttribute('color');
  const heat = geometry.getAttribute('aHeat');
  const voxelPos = geometry.getAttribute('aVoxelPos');
  const index = geometry.getIndex()!;
  const quadCount = position.count / 4;
  expect(index.count).toBe(quadCount * 6);

  interface QuadInfo {
    readonly axis: 0 | 1 | 2;
    readonly side: -1 | 1;
    readonly plane: number;
    readonly min: [number, number, number];
    readonly max: [number, number, number];
    readonly corners: readonly [number, number, number][];
    readonly uvs: readonly [number, number][];
    readonly color: readonly [number, number, number];
    readonly heat: number;
    readonly voxelPos: readonly [number, number, number];
  }

  const quads: QuadInfo[] = [];
  let totalArea = 0;
  for (let q = 0; q < quadCount; q += 1) {
    const base = q * 4;
    const n = [normal.getX(base), normal.getY(base), normal.getZ(base)] as const;
    const axis = n.findIndex((val) => Math.abs(val) > 0.5) as 0 | 1 | 2;
    const side = Math.sign(n[axis]!) as -1 | 1;
    const a = new THREE.Vector3().fromBufferAttribute(position, base);
    const b = new THREE.Vector3().fromBufferAttribute(position, base + 1);
    const c = new THREE.Vector3().fromBufferAttribute(position, base + 2);
    const d = new THREE.Vector3().fromBufferAttribute(position, base + 3);
    const cross = b.clone().sub(a).cross(d.clone().sub(a));
    totalArea += cross.length();
    const winding = cross.clone().normalize();
    expect(winding.dot(new THREE.Vector3(n[0], n[1], n[2]))).toBeCloseTo(1, 6);

    const corners: [number, number, number][] = [];
    const quadUvs: [number, number][] = [];
    for (let k = 0; k < 4; k += 1) {
      const idx = base + k;
      corners.push([position.getX(idx), position.getY(idx), position.getZ(idx)]);
      quadUvs.push([uv.getX(idx), uv.getY(idx)]);
      expect(heat.getX(idx)).toBe(heat.getX(base));
      expect(color.getX(idx)).toBeCloseTo(color.getX(base), 6);
      expect(color.getY(idx)).toBeCloseTo(color.getY(base), 6);
      expect(color.getZ(idx)).toBeCloseTo(color.getZ(base), 6);
      if (heat.getX(base) === 1) {
        expect(voxelPos.getX(idx)).toBe(voxelPos.getX(base));
        expect(voxelPos.getY(idx)).toBe(voxelPos.getY(base));
        expect(voxelPos.getZ(idx)).toBe(voxelPos.getZ(base));
      }
    }
    const min: [number, number, number] = [
      Math.min(...corners.map((p) => p[0])),
      Math.min(...corners.map((p) => p[1])),
      Math.min(...corners.map((p) => p[2])),
    ];
    const max: [number, number, number] = [
      Math.max(...corners.map((p) => p[0])),
      Math.max(...corners.map((p) => p[1])),
      Math.max(...corners.map((p) => p[2])),
    ];
    // Scorched quads must remain 1x1 unit quads.
    if (heat.getX(base) === 1) {
      expect(cross.length()).toBeCloseTo(voxelSize * voxelSize, 6);
    }
    quads.push({
      axis,
      side,
      plane: corners[0]![axis]!,
      min,
      max,
      corners,
      uvs: quadUvs,
      color: [color.getX(base), color.getY(base), color.getZ(base)],
      heat: heat.getX(base),
      voxelPos: [voxelPos.getX(base), voxelPos.getY(base), voxelPos.getZ(base)],
    });
    // Keep c used for triangle area sanity check.
    expect(c.clone().sub(b).cross(d.clone().sub(b)).length()).toBeGreaterThan(0);
  }

  // Verify every exposed voxel face is covered by exactly one quad with exact UVs, color, and heat.
  const { x: dx, y: dy, z: dz } = dims;
  const layer = dx * dy;
  let exposedFaces = 0;
  const tintR = tint ? tint.r : 1;
  const tintG = tint ? tint.g : 1;
  const tintB = tint ? tint.b : 1;

  for (let z = 0; z < dz; z += 1) {
    for (let y = 0; y < dy; y += 1) {
      for (let x = 0; x < dx; x += 1) {
        const mat = voxels[x + y * dx + z * layer]!;
        if (mat === 0) continue;
        const expectedHeat = mat === SCORCH_MATERIAL ? 1 : mat === BURNT_MATERIAL ? 2 : 0;
        for (const face of [
          { axis: 0, side: -1 }, { axis: 0, side: 1 },
          { axis: 1, side: -1 }, { axis: 1, side: 1 },
          { axis: 2, side: -1 }, { axis: 2, side: 1 },
        ] as const) {
          const tx = x + (face.axis === 0 ? face.side : 0);
          const ty = y + (face.axis === 1 ? face.side : 0);
          const tz = z + (face.axis === 2 ? face.side : 0);
          if (tx >= 0 && ty >= 0 && tz >= 0 && tx < dx && ty < dy && tz < dz && voxels[tx + ty * dx + tz * layer] !== 0) {
            continue;
          }
          exposedFaces += 1;
          const shift = face.side > 0 ? 1 : 0;
          const center: [number, number, number] = [
            ((face.axis === 0 ? x + shift : x + 0.5) - dx * 0.5) * voxelSize,
            ((face.axis === 1 ? y + shift : y + 0.5) - dy * 0.5) * voxelSize,
            ((face.axis === 2 ? z + shift : z + 0.5) - dz * 0.5) * voxelSize,
          ];
          const hits = quads.filter((q) => {
            if (q.axis !== face.axis || q.side !== face.side) return false;
            if (Math.abs(q.plane - center[face.axis]!) > 1e-5) return false;
            for (const a of [0, 1, 2] as const) {
              if (a === face.axis) continue;
              if (center[a]! < q.min[a]! - 1e-5 || center[a]! > q.max[a]! + 1e-5) return false;
            }
            return true;
          });
          expect(hits).toHaveLength(1);
          const hit = hits[0]!;
          expect(hit.heat).toBe(expectedHeat);
          if (expectedHeat === 1) {
            expect(hit.voxelPos).toEqual([x, y, z]);
          }
          const crateNext = face.axis === 0 ? origin[0] + tx : face.axis === 1 ? origin[1] + ty : origin[2] + tz;
          const outside = crateNext < 0 || crateNext >= CRATE_CELLS;
          const expectedShade = outside ? 1 : INSIDE_SHADE;
          expect(hit.color[0]).toBeCloseTo(expectedShade * tintR, 5);
          expect(hit.color[1]).toBeCloseTo(expectedShade * tintG, 5);
          expect(hit.color[2]).toBeCloseTo(expectedShade * tintB, 5);

          // Bilinearly interpolate quad UV at `center` and verify it matches `boxFaceUv`.
          const [u0, u1] = outside ? cells.outside(face) : cells.inside;
          const [v0, v1] = cells.v;
          const p: [number, number, number] = [
            (origin[0] + (face.axis === 0 ? x + shift : x + 0.5)) / CRATE_CELLS - 0.5,
            (origin[1] + (face.axis === 1 ? y + shift : y + 0.5)) / CRATE_CELLS - 0.5,
            (origin[2] + (face.axis === 2 ? z + shift : z + 0.5)) / CRATE_CELLS - 0.5,
          ];
          const [fu, fv] = boxFaceUv(face, p);
          const expectedU = u0 + (u1 - u0) * fu;
          const expectedV = v0 + (v1 - v0) * fv;

          // Map center into quad's bilinear coordinates (s, t) along edges (corner0->corner1, corner0->corner3).
          const c0 = new THREE.Vector3(...hit.corners[0]!);
          const e1 = new THREE.Vector3(...hit.corners[1]!).sub(c0);
          const e2 = new THREE.Vector3(...hit.corners[3]!).sub(c0);
          const rel = new THREE.Vector3(...center).sub(c0);
          const s = rel.dot(e1) / e1.lengthSq();
          const t = rel.dot(e2) / e2.lengthSq();
          const interpU = hit.uvs[0]![0] * (1 - s) * (1 - t)
            + hit.uvs[1]![0] * s * (1 - t)
            + hit.uvs[2]![0] * s * t
            + hit.uvs[3]![0] * (1 - s) * t;
          const interpV = hit.uvs[0]![1] * (1 - s) * (1 - t)
            + hit.uvs[1]![1] * s * (1 - t)
            + hit.uvs[2]![1] * s * t
            + hit.uvs[3]![1] * (1 - s) * t;
          expect(interpU).toBeCloseTo(expectedU, 5);
          expect(interpV).toBeCloseTo(expectedV, 5);
        }
      }
    }
  }
  expect(totalArea).toBeCloseTo(exposedFaces * voxelSize * voxelSize, 6);
  geometry.dispose();
}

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
  it('merges a 1x2x1 board into 6 quads with exact area, outward normals, and inside shading', () => {
    // A 1 x 2 x 1 board on the +x side of the crate, at rows 4 and 5.
    const geometry = crateArtGeometry({ x: 1, y: 2, z: 1 }, new Uint8Array([2, 2]), [11, 4, 6], 0.08, CELLS);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const color = geometry.getAttribute('color');
    // Greedy merging collapses the 10 exposed voxel faces into 6 quads (24 vertices, 12 triangles).
    expect(position.count).toBe(24);
    expect(geometry.getIndex()!.count).toBe(36);
    let outside = 0;
    for (let quad = 0; quad < 6; quad += 1) {
      const corner = quad * 4;
      const a = new THREE.Vector3().fromBufferAttribute(position, corner);
      const b = new THREE.Vector3().fromBufferAttribute(position, corner + 1);
      const c = new THREE.Vector3().fromBufferAttribute(position, corner + 3);
      const winding = b.sub(a).cross(c.sub(a)).normalize();
      expect(winding.dot(new THREE.Vector3().fromBufferAttribute(normal, corner))).toBeCloseTo(1, 6);
      if (normal.getX(corner) > 0.5) { outside += 1; expect(color.getX(corner)).toBe(1); }
      else expect(color.getX(corner)).toBeCloseTo(INSIDE_SHADE, 6);
    }
    expect(outside).toBe(1);
    geometry.dispose();
    assertMatchesPerVoxelSpec({ x: 1, y: 2, z: 1 }, new Uint8Array([2, 2]), [11, 4, 6], 0.08, CELLS);
  });

  it('centers the mesh on the voxel grid, as the collider does', () => {
    const geometry = crateArtGeometry({ x: 12, y: 2, z: 1 }, new Uint8Array(24).fill(2), [0, 0, 11], 0.08, CELLS);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.min.x).toBeCloseTo(-0.48, 6);
    expect(box.max.x).toBeCloseTo(0.48, 6);
    expect(box.max.y).toBeCloseTo(0.08, 6);
    geometry.dispose();
  });

  it('tags scorch and burnt voxels without merging across heat boundaries or losing exact scorch coordinates', () => {
    const dims = { x: 4, y: 2, z: 1 };
    const voxels = new Uint8Array([
      2, SCORCH_MATERIAL, SCORCH_MATERIAL, BURNT_MATERIAL,
      2, 2, BURNT_MATERIAL, BURNT_MATERIAL,
    ]);
    assertMatchesPerVoxelSpec(dims, voxels, [2, 3, 11], VOXEL_SIZE, CELLS, new THREE.Color(0xf2efeb).multiplyScalar(0.964));
  });

  it('preserves exact UVs and shading across partial offsets, holes, irregular splintered boards, and shells', () => {
    // Holed slab at a non-zero offset inside the crate.
    const holeVoxels = new Uint8Array(3 * 3 * 2).fill(2);
    holeVoxels[1 + 1 * 3 + 0 * 9] = 0;
    holeVoxels[1 + 1 * 3 + 1 * 9] = 0;
    assertMatchesPerVoxelSpec({ x: 3, y: 3, z: 2 }, holeVoxels, [4, 2, 10], VOXEL_SIZE, CELLS);

    // Real smashed shell and splintered boards from breakCrate.
    const source = createCrateSpawns('storage')[0]!.body;
    const pose = { position: [0, 0, 0] as const, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as const, angularVelocity: [0, 0, 0] as const };
    const broken = breakCrate(source, pose, [11.4, 6, 6], 0, 0);
    for (const { body } of broken.fragments) {
      assertMatchesPerVoxelSpec(body.dims, body.voxels, body.crateOrigin!, VOXEL_SIZE, CELLS);
    }
  });

  it('keeps a clean five-sided shell well inside A3 geometry budgets (<= 100 triangles, <= 20 KB buffers)', () => {
    const source = createCrateSpawns('storage')[0]!.body;
    const pose = { position: [0, 0, 0] as const, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as const, angularVelocity: [0, 0, 0] as const };
    const shell = breakCrate(source, pose, [11.4, 6, 6], 0, 0).fragments[0]!.body;
    const geometry = crateArtGeometry(shell.dims, shell.voxels, shell.crateOrigin!, VOXEL_SIZE, CELLS);
    const triangles = geometry.getIndex()!.count / 3;
    const bytes = geometryByteSize(geometry);
    expect(triangles).toBeLessThanOrEqual(100);
    expect(bytes).toBeLessThanOrEqual(20 * 1024);
    geometry.dispose();
  });
});
