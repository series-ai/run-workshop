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

export interface MergedColoredStaticBatch {
  readonly key: string;
  readonly geometry: THREE.BufferGeometry;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
}

export interface StaticGeometrySpec {
  readonly geometry: THREE.BufferGeometry;
  readonly color: string;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
}

function applyVertexColor(geometry: THREE.BufferGeometry, cssColor: string): THREE.BufferGeometry {
  const color = new THREE.Color(cssColor);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = color.r;
    colors[i + 1] = color.g;
    colors[i + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/**
 * Merges static box meshes of arbitrary colors into one vertex-colored BufferGeometry per
 * (castShadow, receiveShadow) bucket, minimizing draw calls and shadow submissions.
 */
export function mergeColoredStaticBoxes(boxes: readonly StaticBoxSpec[]): readonly MergedColoredStaticBatch[] {
  const buckets = new Map<string, { castShadow: boolean; receiveShadow: boolean; parts: THREE.BufferGeometry[] }>();
  for (const box of boxes) {
    const castShadow = box.castShadow ?? true;
    const receiveShadow = box.receiveShadow ?? true;
    const key = `${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { castShadow, receiveShadow, parts: [] };
      buckets.set(key, bucket);
    }
    const part = new THREE.BoxGeometry(box.size[0], box.size[1], box.size[2]);
    if (box.rotation) {
      const mat = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(box.rotation[0], box.rotation[1], box.rotation[2], 'XYZ'),
      );
      part.applyMatrix4(mat);
    }
    part.translate(box.center[0], box.center[1], box.center[2]);
    applyVertexColor(part, box.color);
    bucket.parts.push(part);
  }
  return finalizeColoredBuckets(buckets);
}

/**
 * Merges arbitrary static geometries (cloning each input) into one vertex-colored BufferGeometry
 * per (castShadow, receiveShadow) bucket.
 */
export function mergeColoredStaticGeometries(specs: readonly StaticGeometrySpec[]): readonly MergedColoredStaticBatch[] {
  const buckets = new Map<string, { castShadow: boolean; receiveShadow: boolean; parts: THREE.BufferGeometry[] }>();
  for (const spec of specs) {
    const castShadow = spec.castShadow ?? true;
    const receiveShadow = spec.receiveShadow ?? true;
    const key = `${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { castShadow, receiveShadow, parts: [] };
      buckets.set(key, bucket);
    }
    const part = spec.geometry.clone();
    if (spec.rotation) {
      const mat = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(spec.rotation[0], spec.rotation[1], spec.rotation[2], 'XYZ'),
      );
      part.applyMatrix4(mat);
    }
    if (spec.position) {
      part.translate(spec.position[0], spec.position[1], spec.position[2]);
    }
    applyVertexColor(part, spec.color);
    bucket.parts.push(part);
  }
  return finalizeColoredBuckets(buckets);
}

function finalizeColoredBuckets(
  buckets: Map<string, { castShadow: boolean; receiveShadow: boolean; parts: THREE.BufferGeometry[] }>,
): readonly MergedColoredStaticBatch[] {
  const merged: MergedColoredStaticBatch[] = [];
  for (const [key, bucket] of buckets) {
    const geometry = bucket.parts.length === 1
      ? bucket.parts[0]!
      : mergeGeometries(bucket.parts, false);
    if (bucket.parts.length > 1) {
      for (const part of bucket.parts) part.dispose();
    }
    if (!geometry) throw new Error(`WRECK_YARD_STATIC_BATCH_MERGE_FAILED:${key}`);
    geometry.computeBoundingSphere();
    merged.push({
      key,
      geometry,
      castShadow: bucket.castShadow,
      receiveShadow: bucket.receiveShadow,
    });
  }
  return merged;
}

export function disposeStaticBatches(batches: readonly { readonly geometry: THREE.BufferGeometry }[]): void {
  for (const batch of batches) batch.geometry.dispose();
}
