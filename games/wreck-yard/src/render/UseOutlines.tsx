import { usePortalViewGroup } from './portalScene';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { VOXEL_SIZE } from '../sim/constants';
import { BUTTONS, BUTTON_PEDESTAL } from '../sim/contraptions';
import type { YardBody } from '../sim/state';
import { STORAGE_FIXTURE_SOLIDS } from '../sim/storageFixtures';
import type { YardRender } from './presentation';

const WIDTH = 0.015;
const RESTACK_BUTTON = STORAGE_FIXTURE_SOLIDS.find((box) => box.id === 'storage-restack-button')!;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const;
const noRaycast = () => null;

/** Draw the outer faces of the chassis, with a small increase in size. */
function chassisOutline({ dims, voxels }: YardBody): THREE.BufferGeometry {
  const size = [dims.x, dims.y, dims.z];
  const stride = [1, dims.x, dims.x * dims.y];
  const points: number[] = [];
  for (let index = 0; index < voxels.length; index++) {
    if (!voxels[index]) continue;
    const cell = [index % dims.x, Math.floor(index / dims.x) % dims.y, Math.floor(index / stride[2]!)];
    const center = cell.map((coordinate, axis) => (coordinate + 0.5 - size[axis]! / 2) * VOXEL_SIZE);
    const edge = VOXEL_SIZE / 2 + WIDTH;
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      for (const side of [-1, 1]) {
        const next = cell[axis]! + side;
        if (next >= 0 && next < size[axis]! && voxels[index + side * stride[axis]!]) continue;
        for (const [a, b] of CORNERS) {
          const point = [...center];
          point[axis]! += side * edge;
          point[u]! += a * side * edge;
          point[v]! += b * edge;
          points.push(...point);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

export function UseOutlines({ renderRef, enabled, chassis }: {
  renderRef: MutableRefObject<YardRender | null>;
  enabled: boolean;
  chassis?: YardBody;
}) {
  const shapes = useRef(new Map<string, THREE.Mesh>());
  const selected = useRef<THREE.Mesh | null>(null);
  const geometry = useMemo(() => chassis && chassisOutline(chassis), [chassis]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  const material = useMemo(() => new THREE.MeshBasicMaterial({
    color: '#fff8ed', side: THREE.BackSide, toneMapped: false, depthWrite: false, transparent: true,
  }), []);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    const render = renderRef.current;
    const local = render?.players.some((player) => player.slot === render.localSlot);
    const target = enabled && local ? render?.useTarget : null;
    const key = target?.kind === 'button' ? `button-${target.id}` : target?.kind;
    const outline = key ? shapes.current.get(key) ?? null : null;
    const pose = key === 'buggy' ? render?.poses.get('vehicle-chassis') : undefined;
    const next = key === 'buggy' && !pose ? null : outline;
    if (next !== selected.current) {
      if (selected.current) selected.current.visible = false;
      if (next) next.visible = true;
      selected.current = next;
    }
    if (next && pose) {
      next.position.set(...pose.position);
      next.quaternion.set(...pose.rotation);
    }
  });

  const meshProps = (key: string) => ({
    name: `use-outline-${key}`, material, raycast: noRaycast, visible: false,
    ref: (mesh: THREE.Mesh | null) => {
      if (mesh) shapes.current.set(key, mesh);
      else shapes.current.delete(key);
    },
  });
  const { size, capHeight, capRadius } = BUTTON_PEDESTAL;
  const { ref: portalGroupRef } = usePortalViewGroup();
  return (
    <group ref={portalGroupRef} userData={{ portalViewHidden: true }}>
      {BUTTONS.map(({ id, base }) => (
        <mesh key={id} {...meshProps(`button-${id}`)} position={[base[0], base[1] + size[1] + capHeight / 2, base[2]]}>
          <cylinderGeometry args={[capRadius + WIDTH, capRadius + WIDTH, capHeight + 2 * WIDTH, 20]} />
        </mesh>
      ))}
      <mesh {...meshProps('restack')} position={RESTACK_BUTTON.center}>
        <boxGeometry args={[RESTACK_BUTTON.size[0] + 2 * WIDTH, RESTACK_BUTTON.size[1] + 2 * WIDTH, RESTACK_BUTTON.size[2] + 2 * WIDTH]} />
      </mesh>
      {geometry && <mesh {...meshProps('buggy')} geometry={geometry} />}
    </group>
  );
}
