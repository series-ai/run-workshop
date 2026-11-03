import * as THREE from 'three';

export const SKYRIVER_DETAIL_KIND = { fixture: 0, identity: 1, occupation: 2, transit: 3 } as const;

/** Shared world-space vertex data for one opaque detail draw. */
export const SKYRIVER_DETAIL_ATTRIBUTES = {
  position: 3,
  normal: 3,
  aDetailLocal: 3,
  aDetailKind: 1,
  aDetailSlot: 1,
  aDetailLens: 1,
  aDetailColor: 3,
  aDetailGlow: 3,
  aDetailStroke: 1,
} as const;

export function createArchitecturalDetailGeometry(vertices: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(SKYRIVER_DETAIL_ATTRIBUTES)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(vertices * size), size));
  }
  return geometry;
}

/** Copy transferred static vertices after the existing prefix, then dispose both inputs. */
export function takeArchitecturalDetailGeometry(
  prefix: THREE.BufferGeometry,
  input: THREE.BufferGeometry,
): THREE.BufferGeometry {
  if (input === prefix || input.index !== null || input.groups.length !== 0) {
    throw new Error('SKYRIVER_DETAIL_GEOMETRY_FORM');
  }
  const count = input.getAttribute('position')?.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count % 3 !== 0) throw new Error('SKYRIVER_DETAIL_GEOMETRY_TRIANGLES');
  for (const [name, size] of Object.entries(SKYRIVER_DETAIL_ATTRIBUTES)) {
    const attribute = input.getAttribute(name);
    if (!(attribute instanceof THREE.BufferAttribute) || attribute.itemSize !== size
      || attribute.count !== count || !(attribute.array instanceof Float32Array)
      || attribute.normalized || attribute.array.some(value => !Number.isFinite(value))) {
      throw new Error(`SKYRIVER_DETAIL_ATTRIBUTE:${name}`);
    }
  }
  const offset = prefix.getAttribute('position').count;
  const merged = createArchitecturalDetailGeometry(offset + count);
  for (const name of Object.keys(SKYRIVER_DETAIL_ATTRIBUTES)) {
    const target = merged.getAttribute(name) as THREE.BufferAttribute;
    const first = prefix.getAttribute(name) as THREE.BufferAttribute;
    target.array.set(first.array);
    target.array.set(input.getAttribute(name).array, first.array.length);
  }
  (merged.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  (merged.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  prefix.dispose();
  input.dispose();
  return merged;
}
