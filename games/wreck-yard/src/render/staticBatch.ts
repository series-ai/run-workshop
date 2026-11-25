import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface StaticBoxSpec {
  readonly center: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly color: string;
  readonly rotation?: readonly [number, number, number];
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
}

export interface MergedStaticBatch {
  readonly key: string;
  readonly color: string;
  readonly geometry: THREE.BufferGeometry;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
}

/**
 * Merges static axis-aligned or rotated box meshes that share identical color and shadow flags
 * into one BufferGeometry per bucket, cutting draw calls and shadow-map submissions.
 */
export function mergeStaticBoxes(boxes: readonly StaticBoxSpec[]): readonly MergedStaticBatch[] {
  const buckets = new Map<string, { color: string; castShadow: boolean; receiveShadow: boolean; parts: THREE.BufferGeometry[] }>();
  for (const box of boxes) {
    const castShadow = box.castShadow ?? true;
    const receiveShadow = box.receiveShadow ?? true;
    const key = `${box.color.toLowerCase()}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { color: box.color, castShadow, receiveShadow, parts: [] };
      buckets.set(key, bucket);
    }
    const part = new THREE.BoxGeometry(box.size[0], box.size[1], box.size[2]);
    if (box.rotation) {
      // Match Three.js Object3D default 'XYZ' Euler order: M = Rx * Ry * Rz.
      const mat = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(box.rotation[0], box.rotation[1], box.rotation[2], 'XYZ'),
      );
      part.applyMatrix4(mat);
    }
    part.translate(box.center[0], box.center[1], box.center[2]);
    bucket.parts.push(part);
  }

  const merged: MergedStaticBatch[] = [];
  for (const [key, bucket] of buckets) {
    const geometry = bucket.parts.length === 1
      ? bucket.parts[0]!
      : mergeGeometries(bucket.parts, false);
    if (bucket.parts.length > 1) {
      for (const part of bucket.parts) part.dispose();
    }
    if (!geometry) throw new Error(`WRECK_YARD_STATIC_BATCH_MERGE_FAILED:${key}`);
    merged.push({
      key,
      color: bucket.color,
      geometry,
      castShadow: bucket.castShadow,
      receiveShadow: bucket.receiveShadow,
    });
  }
  return merged;
}

export function disposeStaticBatches(batches: readonly MergedStaticBatch[]): void {
  for (const batch of batches) batch.geometry.dispose();
}
