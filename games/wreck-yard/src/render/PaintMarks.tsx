import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { MAX_PAINT_MARKS, type PaintMark } from '../sim/state';
import type { YardRender } from './presentation';
import { paintColor } from './ToolModels';

const NONE: readonly PaintMark[] = [];
const WALL_OFFSET = 0.015;
const LAYER_STEP = 0.00018;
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

/** Replace static marks when the list changes, and track body-attached marks as their bodies move. */
export function PaintMarks({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const shown = useRef<readonly PaintMark[]>(NONE);
  const prevRender = useRef<YardRender | null>(null);
  const hasDynamicMarks = useRef(false);
  const scratch = useMemo(() => ({
    transform: new THREE.Object3D(),
    position: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    color: new THREE.Color(),
  }), []);

  // Pre-allocate instanceColor before warmSceneShaders so the first spray never triggers a shader recompile.
  useLayoutEffect(() => {
    const current = mesh.current;
    if (!current) return;
    const white = scratch.color.set('#ffffff');
    for (let index = 0; index < MAX_PAINT_MARKS; index += 1) {
      current.setColorAt(index, white);
    }
    if (current.instanceColor) current.instanceColor.needsUpdate = true;
  }, [scratch]);

  useFrame(() => {
    const current = mesh.current;
    const render = renderRef.current;
    const marks = render?.paint ?? NONE;
    if (!current) return;
    const marksChanged = marks !== shown.current;
    if (!marksChanged && (!hasDynamicMarks.current || render === prevRender.current)) return;
    shown.current = marks;
    prevRender.current = render;

    const { transform, position, normal, quat, color } = scratch;
    let dynamicCount = 0;
    for (let index = 0; index < marks.length; index += 1) {
      const mark = marks[index]!;
      const offset = WALL_OFFSET + (index % 64) * LAYER_STEP;
      if (mark.bodyId !== undefined) {
        dynamicCount += 1;
        const pose = render?.poses.get(mark.bodyId);
        if (!pose) {
          transform.position.set(0, -1000, 0);
          transform.quaternion.identity();
          transform.scale.setScalar(0);
          transform.updateMatrix();
          current.setMatrixAt(index, transform.matrix);
          if (marksChanged) current.setColorAt(index, color.set(paintColor(mark.slot)));
          continue;
        }
        quat.set(pose.rotation[0], pose.rotation[1], pose.rotation[2], pose.rotation[3]);
        normal.set(mark.normal[0], mark.normal[1], mark.normal[2]).applyQuaternion(quat).normalize();
        position.set(mark.position[0], mark.position[1], mark.position[2])
          .applyQuaternion(quat)
          .add({ x: pose.position[0], y: pose.position[1], z: pose.position[2] });
        transform.position.copy(position).addScaledVector(normal, offset);
        transform.quaternion.setFromUnitVectors(FORWARD, normal);
        transform.scale.setScalar(1);
      } else {
        normal.set(mark.normal[0], mark.normal[1], mark.normal[2]).normalize();
        transform.position.set(mark.position[0], mark.position[1], mark.position[2]).addScaledVector(normal, offset);
        transform.quaternion.setFromUnitVectors(FORWARD, normal);
        transform.scale.setScalar(1);
      }
      transform.updateMatrix();
      current.setMatrixAt(index, transform.matrix);
      if (marksChanged) current.setColorAt(index, color.set(paintColor(mark.slot)));
    }
    hasDynamicMarks.current = dynamicCount > 0;
    current.count = marks.length;
    current.visible = marks.length > 0;
    current.instanceMatrix.needsUpdate = true;
    if (marksChanged && current.instanceColor) current.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} name="wall-paint-marks" args={[undefined, undefined, MAX_PAINT_MARKS]} count={0} visible={false} frustumCulled={false}>
      <planeGeometry args={[MARK_SIZE, MARK_SIZE]} />
      <meshBasicMaterial map={sprayStamp()} side={THREE.DoubleSide} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </instancedMesh>
  );
}
