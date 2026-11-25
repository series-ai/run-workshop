import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { MAX_PAINT_MARKS, type PaintMark } from '../sim/state';
import type { YardRender } from './presentation';
import { paintColor } from './ToolModels';

const NONE: readonly PaintMark[] = [];
const WALL_OFFSET = 0.015;
const MARK_SIZE = 0.34;
const FORWARD = new THREE.Vector3(0, 0, 1);

let sharedStamp: THREE.DataTexture | undefined;

function sprayStamp(): THREE.DataTexture {
  if (sharedStamp) return sharedStamp;
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  pixels.fill(255);
  let seed = 0x37dfe184;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const radius = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const noise = (seed >>> 0) / 0x100000000;
      // Keep the center dense. Show small drops near the edge.
      const density = THREE.MathUtils.smoothstep(1 - radius, 0.04, 0.72);
      pixels[4 * (y * size + x) + 3] = Math.round(255 * density * (0.66 + 0.34 * noise));
    }
  }
  sharedStamp = new THREE.DataTexture(pixels, size, size);
  sharedStamp.magFilter = THREE.LinearFilter;
  sharedStamp.minFilter = THREE.LinearMipmapLinearFilter;
  sharedStamp.generateMipmaps = true;
  sharedStamp.needsUpdate = true;
  return sharedStamp;
}

/** Replace the draw data only when the simulation publishes a new list of marks. */
export function PaintMarks({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const shown = useRef<readonly PaintMark[]>(NONE);
  const scratch = useMemo(() => ({ transform: new THREE.Object3D(), normal: new THREE.Vector3(), color: new THREE.Color() }), []);
  useFrame(() => {
    const current = mesh.current;
    const marks = renderRef.current?.paint ?? NONE;
    if (!current || marks === shown.current) return;
    shown.current = marks;
    const { transform, normal, color } = scratch;
    for (let index = 0; index < marks.length; index += 1) {
      const mark = marks[index]!;
      normal.set(...mark.normal).normalize();
      transform.position.set(...mark.position).addScaledVector(normal, WALL_OFFSET);
      transform.quaternion.setFromUnitVectors(FORWARD, normal);
      transform.updateMatrix();
      current.setMatrixAt(index, transform.matrix);
      current.setColorAt(index, color.set(paintColor(mark.slot)));
    }
    current.count = marks.length;
    current.visible = marks.length > 0;
    current.instanceMatrix.needsUpdate = true;
    if (current.instanceColor) current.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} name="wall-paint-marks" args={[undefined, undefined, MAX_PAINT_MARKS]} count={0} visible={false} frustumCulled={false}>
      <planeGeometry args={[MARK_SIZE, MARK_SIZE]} />
      <meshBasicMaterial map={sprayStamp()} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </instancedMesh>
  );
}
