import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { FLOOR_Y } from '../sim/constants';
import type { DropState } from '../sim/dropTest';
import { DROP_HEIGHT, DROP_LANES, DROP_PAD_SIZE, DROP_REST_Y, DROP_SOLIDS } from '../sim/dropTestSite';
import type { YardRender } from './presentation';
import { disposeStaticBatches, mergeColoredStaticBoxes, type StaticBoxSpec } from './staticBatch';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';

const COLORS = [ART_STYLE.palette.signalOrange, ART_STYLE.palette.teal] as const;
const PANEL: readonly [number, number, number] = [-10.425, FLOOR_Y + 2.1, 17.66];

function readPeak(drop: DropState | undefined, index: 0 | 1): number | null {
  if (drop?.kind === 'result') return drop.peaks[index];
  if (drop?.kind !== 'measuring') return null;
  const rebound = drop.rebounds[index];
  return rebound.kind === 'falling' ? null : rebound.peak;
}

function makeBoard() {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 224;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('WRECK_YARD_DROP_BOARD_CONTEXT');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { ctx, texture };
}

export const DropTest = memo(function DropTest({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const board = useMemo(makeBoard, []);
  const observed = useRef<DropState | null | undefined>(null);
  const shown = useRef('');
  const bars = useRef<(THREE.Mesh | null)[]>([]);
  const staticBatches = useMemo(() => {
    const boxes: StaticBoxSpec[] = [
      ...DROP_SOLIDS.flatMap((pad, index): StaticBoxSpec[] => [
        { center: pad.center, size: pad.size, color: index === 0 ? ART_STYLE.palette.metal : ART_STYLE.palette.ink, castShadow: false, receiveShadow: true },
        { center: [pad.center[0], pad.center[1], pad.center[2] - (DROP_PAD_SIZE + 0.01) / 2], size: [1.28, 0.06, 0.024], color: COLORS[index]!, castShadow: false, receiveShadow: false },
      ]),
      ...DROP_LANES.flatMap(({ x, z }, index): StaticBoxSpec[] => {
        const railX = x + (index === 0 ? -0.62 : 0.62);
        const railZ = z + 0.51;
        return [
          { center: [railX, DROP_REST_Y + DROP_HEIGHT / 2, railZ], size: [0.07, DROP_HEIGHT, 0.06], color: ART_STYLE.palette.concreteShade, castShadow: false, receiveShadow: false },
          { center: [railX, DROP_REST_Y + DROP_HEIGHT, railZ], size: [0.31, 0.06, 0.07], color: ART_STYLE.palette.mustard, castShadow: false, receiveShadow: false },
        ];
      }),
      { center: PANEL, size: [2.64, 0.97, 0.11], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false },
      { center: [PANEL[0] - 1.2, FLOOR_Y + 1.05, PANEL[2]], size: [0.1, 2.1, 0.1], color: ART_STYLE.palette.concreteShade, castShadow: false, receiveShadow: false },
      { center: [PANEL[0] + 1.2, FLOOR_Y + 1.05, PANEL[2]], size: [0.1, 2.1, 0.1], color: ART_STYLE.palette.concreteShade, castShadow: false, receiveShadow: false },
    ];
    return mergeColoredStaticBoxes(boxes);
  }, []);
  useEffect(() => () => {
    board.texture.dispose();
    disposeStaticBatches(staticBatches);
  }, [board, staticBatches]);

  useFrame(() => {
    const drop = renderRef.current?.showcase?.drop;
    if (drop === observed.current) return;
    observed.current = drop;
    const peaks = [readPeak(drop, 0), readPeak(drop, 1)];
    for (const [index, bar] of bars.current.entries()) {
      if (!bar) continue;
      const height = peaks[index] ?? 0;
      bar.visible = height > 0.005;
      bar.position.y = DROP_REST_Y + height / 2;
      bar.scale.y = height;
    }
    const values = peaks.map((height) => height === null ? '—' : `${height.toFixed(2)} m`);
    const results = drop?.kind === 'result' ? drop.peaks.map((height, index) => {
      if (height === null) return 'CHECK THE FLOOR';
      const other = drop.peaks[index === 0 ? 1 : 0];
      if (other === null) return 'NO CONTEST';
      if (values[0] === values[1]) return 'SHARED BONUS';
      return height > other ? 'PROMOTED' : 'FLOOR DUTY';
    }) : [];
    const status = drop?.kind === 'measuring' ? 'MEASURING' : drop?.kind === 'result' ? 'E · DROP AGAIN' : 'E · RELEASE BOTH BALLS';
    const stamp = [status, ...values, ...results].join('|');
    if (stamp === shown.current) return;
    shown.current = stamp;

    const { ctx, texture } = board;
    ctx.fillStyle = '#141a21';
    ctx.fillRect(0, 0, 640, 224);
    ctx.fillStyle = ART_STYLE.palette.mustard;
    ctx.fillRect(0, 0, 640, 8);
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('FIRST REBOUND', 320, 43);
    for (const [index, label] of ['STEEL PAD', 'RUBBER PAD'].entries()) {
      const x = index === 0 ? 480 : 160;
      ctx.fillStyle = '#28303a';
      ctx.fillRect(x - 144, 53, 288, 125);
      ctx.fillStyle = COLORS[index]!;
      ctx.font = 'bold 25px sans-serif';
      ctx.fillText(label, x, 84);
      ctx.fillStyle = '#efe4cc';
      ctx.font = 'bold 47px monospace';
      ctx.fillText(values[index]!, x, 134);
      ctx.fillStyle = COLORS[index]!;
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(results[index] ?? '', x, 163);
    }
    ctx.fillStyle = '#efe4cc';
    ctx.font = 'bold 19px sans-serif';
    ctx.fillText(status, 320, 207);
    texture.needsUpdate = true;
  });

  return <group name="showcase-drop-test">
    {staticBatches.map((batch) => (
      <mesh key={batch.key} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow}>
        <Toon color="#ffffff" vertexColors />
      </mesh>
    ))}
    {DROP_LANES.map(({ material, x, z }, index) => {
      const railX = x + (index === 0 ? -0.62 : 0.62);
      const railZ = z + 0.51;
      return <mesh key={material} ref={(mesh) => { bars.current[index] = mesh; }} visible={false} position={[railX, DROP_REST_Y, railZ - 0.06]}>
        <boxGeometry args={[0.17, 1, 0.04]} />
        <Toon color={COLORS[index]!} />
      </mesh>;
    })}
    <mesh name="drop-test-result-board" position={[PANEL[0], PANEL[1], PANEL[2] - 0.06]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[2.56, 0.896]} />
      <meshBasicMaterial map={board.texture} toneMapped={false} />
    </mesh>
  </group>;
});
