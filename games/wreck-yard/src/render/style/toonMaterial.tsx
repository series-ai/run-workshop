import { useMemo } from 'react';
import * as THREE from 'three';
import { ART_STYLE } from './artStyle';

let sharedGradientMap: THREE.DataTexture | null = null;
/** Matches yardBand's smoothstep half-width in toonGlsl.ts so mesh and voxel shading agree. */
const TOON_EDGE_WIDTH = 0.025;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getToonGradientMap(): THREE.DataTexture {
  if (!sharedGradientMap) {
    const size = 256;
    const data = new Uint8Array(size);
    const edge0 = ART_STYLE.ramp.edges[0];
    const edge1 = ART_STYLE.ramp.edges[1];
    const halfLevel = ART_STYLE.ramp.halfLevel;

    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size;
      const dotNL = (u - 0.5) * 2.0;
      const level =
        smoothstep(edge0 - TOON_EDGE_WIDTH, edge0 + TOON_EDGE_WIDTH, dotNL) * halfLevel
        + smoothstep(edge1 - TOON_EDGE_WIDTH, edge1 + TOON_EDGE_WIDTH, dotNL) * (1 - halfLevel);
      data[i] = Math.round(level * 255);
    }

    sharedGradientMap = new THREE.DataTexture(
      data,
      size,
      1,
      THREE.RedFormat,
      THREE.UnsignedByteType,
    );
    sharedGradientMap.minFilter = THREE.NearestFilter;
    sharedGradientMap.magFilter = THREE.NearestFilter;
    sharedGradientMap.generateMipmaps = false;
    sharedGradientMap.needsUpdate = true;
  }
  return sharedGradientMap;
}

const materialCache = new Map<string, THREE.MeshToonMaterial>();

export function getToonMaterial(
  color: string | THREE.Color,
  options?: Partial<THREE.MeshToonMaterialParameters>,
): THREE.MeshToonMaterial {
  const hex = typeof color === 'string' ? color.toLowerCase() : `#${color.getHexString()}`;
  const key = `${hex}:${JSON.stringify(options ?? {})}`;
  const existing = materialCache.get(key);
  if (existing) {
    return existing;
  }

  const mat = new THREE.MeshToonMaterial({
    color: hex,
    gradientMap: getToonGradientMap(),
    ...options,
  });
  materialCache.set(key, mat);
  return mat;
}

export type ToonProps = {
  color: string;
} & Partial<THREE.MeshToonMaterialParameters>;

export function Toon({ color, ...options }: ToonProps) {
  const optionsKey = JSON.stringify(options);
  const material = useMemo(() => {
    return getToonMaterial(color, options);
  }, [color, optionsKey]);

  return <primitive object={material} attach="material" />;
}
