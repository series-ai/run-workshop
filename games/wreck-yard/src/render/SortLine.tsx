import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { FLOOR_Y } from '../sim/constants';
import { FEED_RACK, GATE_UP, SORT_BINS, SORT_GATE, SORT_SOLIDS, type SortLane } from '../sim/sortLineSite';
import type { YardRender } from './presentation';
import { disposeStaticBatches, mergeColoredStaticBoxes, type StaticBoxSpec } from './staticBatch';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';

const LANE_COLORS = { open: ART_STYLE.palette.metal, north: ART_STYLE.palette.teal, south: ART_STYLE.palette.mustard } as const;
const PANEL_X = -8.05;
const PANEL_Y = FLOOR_Y + 1.34;
const PANEL_Z = 21.92;

function makeBoard() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('WRECK_YARD_SORT_BOARD_CONTEXT');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { ctx, texture };
}

export const SortLine = memo(function SortLine({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const board = useMemo(makeBoard, []);
  const shown = useRef<SortLane | null>(null);
  const gate = useRef<THREE.Group>(null);
  const shaft = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  const staticBatches = useMemo(() => mergeColoredStaticBoxes([
    ...SORT_SOLIDS.map((part): StaticBoxSpec => ({
      center: part.center,
      size: part.size,
      color: part === FEED_RACK ? ART_STYLE.palette.concreteShade : ART_STYLE.palette.metal,
      castShadow: true,
      receiveShadow: true,
    })),
    { center: [SORT_GATE.x, GATE_UP + 0.68, SORT_GATE.z + 0.49], size: [0.22, 0.19, 1.23], color: ART_STYLE.palette.concreteShade, castShadow: false, receiveShadow: false },
    { center: [PANEL_X, PANEL_Y, PANEL_Z], size: [1.85, 0.66, 0.11], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false },
  ]), []);
  useEffect(() => () => {
    board.texture.dispose();
    disposeStaticBatches(staticBatches);
  }, [board, staticBatches]);

  useFrame(() => {
    const render = renderRef.current;
    const pose = render?.poses.get(SORT_GATE.id);
    if (pose && gate.current) {
      gate.current.position.set(...pose.position);
      gate.current.quaternion.set(...pose.rotation);
      if (shaft.current) {
        const bottom = pose.position[1] + SORT_GATE.size[1] * 0.49;
        const top = GATE_UP + 0.66;
        shaft.current.position.y = (top + bottom) / 2;
        shaft.current.scale.y = Math.max(0.01, top - bottom);
      }
    }
    const route = render?.showcase?.sort.lane ?? 'open';
    if (route === shown.current) return;
    shown.current = route;
    if (material.current) material.current.color.set(LANE_COLORS[route]);
    const { ctx, texture } = board;
    ctx.fillStyle = '#141a21';
    ctx.fillRect(0, 0, 512, 176);
    ctx.fillStyle = LANE_COLORS[route];
    ctx.fillRect(0, 0, 512, 7);
    ctx.textAlign = 'center';
    ctx.font = 'bold 25px sans-serif';
    ctx.fillText('SORT LINE', 256, 41);
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText(route === 'open' ? 'STRAIGHT' : `${route.toUpperCase()} BIN`, 256, 99);
    ctx.fillStyle = '#efe4cc';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('LOAD BELT · E SWITCH GATE', 256, 150);
    texture.needsUpdate = true;
  });

  const [x, y, z] = SORT_GATE.size;
  return <group name="showcase-sort-line">
    {staticBatches.map((batch) => (
      <mesh key={batch.key} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow}>
        <Toon color="#ffffff" vertexColors />
      </mesh>
    ))}
    {SORT_BINS.map(({ lane, x: binX, z: binZ }) => <group key={lane} name={`sort-${lane}-bin`}>
      <mesh position={[binX, FLOOR_Y + 0.063, binZ]}>
        <boxGeometry args={[1.85, 0.005, 1.04]} />
        <Toon color={LANE_COLORS[lane]} />
      </mesh>
    </group>)}
    <group name="sort-gate" ref={gate} position={[SORT_GATE.x, GATE_UP, SORT_GATE.z]}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[x, y, z]} />
        <Toon color={ART_STYLE.palette.concreteShade} />
      </mesh>
      <mesh position={[0, y * 0.31, 0]}>
        <boxGeometry args={[x * 0.91, 0.08, z + 0.012]} />
        <meshBasicMaterial ref={material} color={LANE_COLORS.open} toneMapped={false} />
      </mesh>
    </group>
    <mesh ref={shaft} position={[SORT_GATE.x, GATE_UP + 0.5, SORT_GATE.z]}>
      <cylinderGeometry args={[0.095, 0.095, 1, 10]} />
      <Toon color={ART_STYLE.palette.metal} />
    </mesh>
    <mesh name="sort-line-status-board" position={[PANEL_X, PANEL_Y, PANEL_Z - 0.06]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[1.78, 0.61]} />
      <meshBasicMaterial map={board.texture} toneMapped={false} />
    </mesh>
  </group>;
});
