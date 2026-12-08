import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { INITIAL_FAN } from '../sim/airTest';
import { AIR_TEST, FAN_SOLIDS } from '../sim/airTestSite';
import type { YardRender } from './presentation';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';

const { ink, metal, mustard, teal, signalOrange } = ART_STYLE.palette;
const SOLID = FAN_SOLIDS[0]!;
const PARTICLES = 32;
const noRaycast = () => null;
const blades = Array.from({ length: 6 }, (_, index) => index * Math.PI / 3);
const grilleBars = [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9];
const SPIN = { off: 0, low: 8, high: 15 };
const FLOW = { off: 0, low: 0.38, high: 0.7 };

function useFanPanel() {
  const panel = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('WRECK_YARD_CANVAS_2D_UNAVAILABLE');
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    let shown = '';
    const draw = (mode: string, passes: number) => {
      const key = mode + passes;
      if (shown === key) return;
      shown = key;
      context.fillStyle = '#11191e';
      context.fillRect(0, 0, 384, 128);
      context.font = 'bold 24px sans-serif';
      context.fillStyle = '#efe4cc';
      context.fillText('AIR TEST', 18, 34);
      context.fillText('RING PASSES', 176, 34);
      context.font = 'bold 55px monospace';
      context.fillStyle = mode === 'HIGH' ? '#ec8a3c' : '#79d4b7';
      context.fillText(mode, 18, 99);
      context.fillStyle = '#efe4cc';
      context.fillText(String(passes), 176, 99);
      map.needsUpdate = true;
    };
    draw('OFF', 0);
    return { map, draw };
  }, []);
  useEffect(() => () => panel.map.dispose(), [panel]);
  return panel;
}

export const AirTest = memo(function AirTest({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const rotor = useRef<THREE.Group>(null);
  const flow = useRef<THREE.InstancedMesh>(null);
  const ring = useRef<THREE.MeshBasicMaterial>(null);
  const scratch = useMemo(() => new THREE.Object3D(), []);
  const panel = useFanPanel();
  const time = useRef(0);
  const shownPasses = useRef(0);
  const flash = useRef(0);
  const ringHeight = AIR_TEST.ringY - AIR_TEST.grilleY;
  const merged = useMemo(() => {
    const bladeParts = blades.map((angle) => {
      const part = new THREE.BoxGeometry(0.83, 0.042, 0.23);
      part.rotateZ(0.16);
      part.rotateY(-0.24);
      part.translate(0.54, 0, 0.08);
      part.rotateY(angle);
      return part;
    });
    const bladesGeom = mergeGeometries(bladeParts, false)!;
    bladeParts.forEach((p) => p.dispose());

    const grilleParts = grilleBars.map((offset) => {
      const part = new THREE.BoxGeometry(0.037, 0.033, 2 * Math.sqrt(1.12 ** 2 - offset ** 2));
      part.translate(offset, 0.085, 0);
      return part;
    });
    const grilleGeom = mergeGeometries(grilleParts, false)!;
    grilleParts.forEach((p) => p.dispose());

    const postParts = ([-1, 1] as const).map((side) => {
      const part = new THREE.BoxGeometry(0.09, ringHeight, 0.09);
      part.translate(0, ringHeight / 2, side * 1.27);
      return part;
    });
    const postsGeom = mergeGeometries(postParts, false)!;
    postParts.forEach((p) => p.dispose());
    return { bladesGeom, grilleGeom, postsGeom };
  }, [ringHeight]);
  useEffect(() => () => {
    merged.bladesGeom.dispose();
    merged.grilleGeom.dispose();
    merged.postsGeom.dispose();
  }, [merged]);
  useFrame((_, delta) => {
    const state = renderRef.current?.showcase?.fan ?? INITIAL_FAN;
    panel.draw(state.mode.toUpperCase(), state.passes);
    if (state.passes !== shownPasses.current) {
      shownPasses.current = state.passes;
      flash.current = 0.4;
    }
    flash.current = Math.max(0, flash.current - delta);
    if (ring.current) ring.current.color.set(flash.current > 0 ? mustard : teal);
    if (rotor.current) rotor.current.rotation.y += delta * SPIN[state.mode];
    if (!flow.current) return;
    flow.current.visible = state.mode !== 'off';
    if (!flow.current.visible) return;
    time.current += delta * FLOW[state.mode];
    for (let index = 0; index < PARTICLES; index += 1) {
      const height = (time.current + index / PARTICLES) % 1;
      const angle = index * 2.39996 + height * 1.1;
      const radius = 0.22 + ((index * 13) % PARTICLES) / PARTICLES * 1.05;
      scratch.position.set(Math.cos(angle) * radius, height * AIR_TEST.fieldHeight, Math.sin(angle) * radius);
      scratch.scale.set(0.016, 0.08 + 0.05 * height, 0.016);
      scratch.updateMatrix();
      flow.current.setMatrixAt(index, scratch.matrix);
    }
    flow.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="air-test" position={[AIR_TEST.x, AIR_TEST.grilleY, AIR_TEST.z]}>
      <mesh name="air-test-plinth" position={[0, -SOLID.size[1] / 2, 0]} raycast={noRaycast} castShadow receiveShadow>
        <boxGeometry args={SOLID.size} />
        <Toon color="#35424a" />
      </mesh>
      <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <circleGeometry args={[1.18, 48]} />
        <Toon color={ink} />
      </mesh>
      <group ref={rotor} position={[0, 0.025, 0]} name="air-test-rotor">
        <mesh geometry={merged.bladesGeom} raycast={noRaycast}>
          <Toon color={signalOrange} />
        </mesh>
        <mesh raycast={noRaycast}>
          <cylinderGeometry args={[0.22, 0.22, 0.08, 18]} />
          <Toon color={metal} />
        </mesh>
      </group>
      <mesh geometry={merged.grilleGeom} raycast={noRaycast}>
        <Toon color={metal} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <torusGeometry args={[1.16, 0.075, 8, 48]} />
        <Toon color={mustard} />
      </mesh>
      <mesh geometry={merged.postsGeom} raycast={noRaycast}>
        <Toon color="#495862" />
      </mesh>
      <mesh name="air-test-ring" position={[0, ringHeight, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <torusGeometry args={[AIR_TEST.ringRadius, 0.027, 8, 48]} />
        <meshBasicMaterial ref={ring} color={teal} toneMapped={false} />
      </mesh>
      <mesh position={[-1.37, 0.62, 0]} rotation={[0, Math.PI / 2, 0]} raycast={noRaycast}>
        <planeGeometry args={[1.8, 0.6]} />
        <meshBasicMaterial map={panel.map} toneMapped={false} />
      </mesh>
      <instancedMesh name="air-test-airflow" ref={flow} args={[undefined, undefined, PARTICLES]} visible={false} frustumCulled={false} raycast={noRaycast}>
        <boxGeometry />
        <meshBasicMaterial color="#95e2cf" transparent opacity={0.62} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
});
