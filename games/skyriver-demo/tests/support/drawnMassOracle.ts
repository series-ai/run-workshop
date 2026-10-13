import * as THREE from 'three';
import { deriveBlockBoxes, type SkyriverBlockBox } from '../../src/sim/derive';

export function authoritativeBlockBoxes(seed = 424242): readonly SkyriverBlockBox[] {
  return deriveBlockBoxes(seed);
}

export function indexedDrawnBoxes(seed = 424242) {
  return authoritativeBlockBoxes(seed).map((box, index) => {
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const cz = (box.minZ + box.maxZ) / 2;
    const hx = (box.maxX - box.minX) / 2;
    const hy = (box.maxY - box.minY) / 2;
    const hz = (box.maxZ - box.minZ) / 2;
    const inverse = new THREE.Matrix4().makeTranslation(-cx, -cy, -cz);
    return {
      index,
      id: box.id,
      inverse,
      half: new THREE.Vector3(hx, hy, hz),
    };
  });
}

export function nearestDrawnBox(boxes: ReturnType<typeof indexedDrawnBoxes>, point: { readonly x: number; readonly y: number; readonly z: number }) {
  let nearest = { index: -1, gapM: Infinity };
  for (const box of boxes) {
    const e = box.inverse.elements;
    const x = point.x * e[0]! + point.z * e[8]! + e[12]!;
    const y = point.y + e[13]!;
    const z = point.x * e[2]! + point.z * e[10]! + e[14]!;
    const dx = Math.abs(x) - box.half.x, dy = Math.abs(y) - box.half.y, dz = Math.abs(z) - box.half.z;
    const outside = Math.hypot(Math.max(0, dx), Math.max(0, dy), Math.max(0, dz));
    const gapM = outside > 0 ? outside : Math.max(dx, dy, dz);
    if (gapM < nearest.gapM) nearest = { index: box.index, gapM };
  }
  return nearest;
}
