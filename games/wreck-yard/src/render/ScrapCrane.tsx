import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLOOR_Y } from '../sim/constants';
import type { CraneState } from '../sim/scrapCrane';
import { CRANE, CRANE_SOLIDS } from '../sim/scrapCraneSite';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';
import type { YardRender } from './presentation';

const COLORS = ART_STYLE.palette;
const TROLLEY_Y = CRANE.railY - 0.26;
const STATUS: Readonly<Record<CraneState['phase'], string>> = {
  pickup: 'USE · PICK UP',
  'no-metal': 'PLACE STEEL BELOW',
  hoisting: 'LIFTING',
  traversing: 'MOVING LOAD',
  release: 'USE · RELEASE',
  returning: 'RETURNING',
  lowering: 'LOWERING',
};

function supportGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const color = new THREE.Color();
  const box = (center: readonly [number, number, number], size: readonly [number, number, number], shade: string) => {
    const geometry = new THREE.BoxGeometry(...size);
    geometry.translate(...center);
    color.set(shade);
    const data = new Float32Array(geometry.attributes.position!.count * 3);
    for (let index = 0; index < data.length; index += 3) color.toArray(data, index);
    geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
    parts.push(geometry);
  };
  for (const solid of CRANE_SOLIDS) {
    const color = solid.id.includes('bin') ? COLORS.teal
      : solid.id.endsWith('rail') ? COLORS.signalOrange : COLORS.ink;
    box(solid.center, solid.size, color);
  }
  for (const { center: [x] } of CRANE_SOLIDS.filter((part) => part.id.startsWith('scrap-crane-post-'))) {
    box([x, FLOOR_Y + 0.1, CRANE.trackZ], [0.78, 0.2, 0.82], COLORS.metal);
    box([x, CRANE.railY - 0.47, CRANE.trackZ], [0.53, 0.16, 0.59], COLORS.mustard);
  }
  for (const side of [-1, 1]) {
    box([CRANE.pickupX + side * 0.95, FLOOR_Y + 0.009, CRANE.trackZ], [0.06, 0.018, 2.65], COLORS.mustard);
    box([CRANE.pickupX, FLOOR_Y + 0.009, CRANE.trackZ + side * 1.32], [1.96, 0.018, 0.06], COLORS.mustard);
  }
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('WRECK_YARD_CRANE_GEOMETRY');
  return merged;
}

function makeBoard() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('WRECK_YARD_CRANE_BOARD');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  let previous: CraneState['phase'] | undefined;
  function update(phase: CraneState['phase']) {
    if (!context || phase === previous) return false;
    previous = phase;
    context.fillStyle = COLORS.ink;
    context.fillRect(0, 0, 512, 144);
    context.fillStyle = COLORS.signalOrange;
    context.fillRect(0, 0, 512, 11);
    context.font = 'bold 32px monospace';
    context.fillText('09  SCRAP CRANE', 22, 65);
    context.fillStyle = '#f6ead5';
    context.font = 'bold 27px monospace';
    context.fillText(STATUS[phase], 22, 108);
    texture.needsUpdate = true;
    return true;
  }
  update('pickup');
  return { texture, material, update };
}

export function ScrapCrane({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const support = useMemo(supportGeometry, []);
  const board = useMemo(makeBoard, []);
  const machine = useRef<THREE.Group>(null);
  const trolley = useRef<THREE.Mesh>(null);
  const magnet = useRef<THREE.Group>(null);
  const cable = useRef<THREE.Mesh>(null);
  const lamp = useRef<THREE.MeshBasicMaterial>(null);
  const points = useMemo(() => ({
    top: new THREE.Vector3(), hook: new THREE.Vector3(), axis: new THREE.Vector3(),
    up: new THREE.Vector3(0, 1, 0),
  }), []);
  useEffect(() => () => {
    support.dispose();
    board.material.dispose();
    board.texture.dispose();
  }, [board, support]);

  useFrame(() => {
    const render = renderRef.current;
    const anchor = render?.poses.get(CRANE.anchorId);
    const head = render?.poses.get(CRANE.magnetId);
    if (!trolley.current || !magnet.current || !cable.current) return;
    trolley.current.visible = magnet.current.visible = cable.current.visible = Boolean(anchor && head);
    if (!anchor || !head) return;
    const phase = render?.showcase?.crane.phase ?? 'pickup';
    if (board.update(phase) && lamp.current) lamp.current.color.set(phase === 'no-metal' ? '#f26956'
      : phase === 'release' || phase === 'hoisting' || phase === 'traversing' ? '#87ffad' : '#566875');
    if (machine.current) machine.current.userData.phase = phase;
    trolley.current.position.set(anchor.position[0], TROLLEY_Y, anchor.position[2]);
    magnet.current.position.set(...head.position);
    magnet.current.quaternion.set(...head.rotation);
    const { top, hook, axis, up } = points;
    top.copy(trolley.current.position).addScaledVector(up, -0.13);
    hook.copy(up).multiplyScalar(CRANE.magnetHalfHeight).applyQuaternion(magnet.current.quaternion).add(magnet.current.position);
    axis.subVectors(top, hook);
    cable.current.position.copy(top).lerp(hook, 0.5);
    cable.current.scale.y = axis.length();
    cable.current.quaternion.setFromUnitVectors(up, axis.normalize());
  });

  return (
    <group name="scrap-crane" ref={machine}>
      <mesh geometry={support} castShadow receiveShadow>
        <Toon color="#ffffff" vertexColors />
      </mesh>
      <mesh name="scrap-crane-trolley" ref={trolley} visible={false} castShadow>
        <boxGeometry args={[0.86, 0.28, 0.8]} />
        <Toon color={COLORS.mustard} />
      </mesh>
      <mesh name="scrap-crane-cable" ref={cable} visible={false}>
        <cylinderGeometry args={[0.025, 0.025, 1, 6]} />
        <Toon color={COLORS.metal} />
      </mesh>
      <group name="scrap-crane-magnet" ref={magnet} visible={false}>
        <mesh castShadow>
          <cylinderGeometry args={[CRANE.magnetRadius, CRANE.magnetRadius, CRANE.magnetHalfHeight * 2, 16]} />
          <Toon color={COLORS.signalOrange} />
        </mesh>
        <mesh position={[0, CRANE.magnetHalfHeight, 0]}>
          <cylinderGeometry args={[0.22, 0.25, 0.08, 12]} />
          <Toon color={COLORS.ink} />
        </mesh>
        <mesh position={[0, 0.02, -CRANE.magnetRadius]}>
          <boxGeometry args={[0.18, 0.07, 0.04]} />
          <meshBasicMaterial ref={lamp} color="#566875" />
        </mesh>
      </group>
      <mesh name="scrap-crane-status" position={[(CRANE.pickupX + CRANE.binX) / 2, CRANE.railY + 0.06, CRANE.trackZ - 0.312]} rotation={[0, Math.PI, 0]} material={board.material}>
        <planeGeometry args={[2.45, 0.6]} />
      </mesh>
    </group>
  );
}
