import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ELEVATOR, STORAGE_SOLIDS, type AttractionState, type ElevatorFloor } from '../sim/attractions';
import { FLOOR_Y } from '../sim/constants';
import { STORAGE_ELEVATOR_CAR_FIXTURE, STORAGE_FIXTURE_SOLIDS, STORAGE_INFO_SIGN, STORAGE_LANDING_SIGN_X, STORAGE_RESTACK_SIGN, STORAGE_SHAFT_TOP_Y } from '../sim/storageFixtures';
import type { YardRender } from './presentation';
import { disposeStaticBatches, mergeColoredStaticBoxes, type StaticBoxSpec } from './staticBatch';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';

type V3 = readonly [number, number, number];
const noRaycast = () => null;
const TOP_Y = STORAGE_SHAFT_TOP_Y;
const STEEL = '#53636b';
const DARK_STEEL = '#28343a';
const ORANGE = ART_STYLE.palette.signalOrange;
const FLOOR_BTN_ACTIVE = new THREE.Color('#f6a64f');
const FLOOR_BTN_IDLE = new THREE.Color('#61757b');

/**
 * The top of the ground landing, which sits level with the yard floor. The offset
 * draws this top over the floor and over the box beneath it. The box sides keep
 * their depth, so they cannot show through the floor.
 */
function LandingTop({ center, size, color }: { center: V3; size: V3; color: string }) {
  return (
    <mesh position={[center[0], center[1] + size[1] / 2, center[2]]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={noRaycast}>
      <planeGeometry args={[size[0], size[2]]} />
      <Toon color={color} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
  );
}

function groundLanding(): (typeof STORAGE_SOLIDS)[number] {
  const solid = STORAGE_SOLIDS.find((entry) => entry.id === 'storage-landing-0');
  if (!solid) throw new Error('WRECK_YARD_GROUND_LANDING_MISSING');
  return solid;
}
const GROUND_LANDING = groundLanding();

interface CanvasPanel {
  readonly context: CanvasRenderingContext2D;
  readonly material: THREE.MeshBasicMaterial;
  readonly texture: THREE.CanvasTexture;
}

function createCanvasPanel(width: number, height: number): CanvasPanel {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('WRECK_YARD_STORAGE_PANEL_CONTEXT');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide });
  return { context, material, texture };
}

function useCanvasPanel(width: number, height: number): CanvasPanel {
  const panel = useMemo(() => createCanvasPanel(width, height), [width, height]);
  useEffect(() => () => {
    panel.material.dispose();
    panel.texture.dispose();
  }, [panel]);
  return panel;
}

function paintStorageInfo(context: CanvasRenderingContext2D) {
  const { width, height } = context.canvas;
  context.fillStyle = '#1c282f';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#121a1f';
  context.lineWidth = Math.max(8, width * 0.018);
  context.strokeRect(7, 7, width - 14, height - 14);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#f0d7a5';
  context.font = `bold ${Math.round(height * 0.24)}px Arial, sans-serif`;
  context.fillText('STACK LIMIT: 4', width / 2, height * 0.5, width * 0.9);
}

function StorageInfoSign() {
  const panel = useCanvasPanel(900, 240);

  useEffect(() => {
    paintStorageInfo(panel.context);
    panel.texture.needsUpdate = true;
  }, [panel]);

  const [x, y, z] = STORAGE_INFO_SIGN.center;
  const [width, height, depth] = STORAGE_INFO_SIGN.size;
  return (
    <group name="StorageInfoSign">
      <mesh position={[x, y, z + depth / 2 + 0.006]} material={panel.material} raycast={noRaycast}>
        <planeGeometry args={[width - 0.2, height - 0.2]} />
      </mesh>
    </group>
  );
}

function paintLanding(context: CanvasRenderingContext2D, floor: ElevatorFloor) {
  const { width, height } = context.canvas;
  context.fillStyle = '#25323a';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#c87536';
  context.fillRect(0, 0, width, height * 0.17);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#f0d7a5';
  context.font = `bold ${Math.round(height * 0.56)}px Arial, sans-serif`;
  context.fillText(floor === 0 ? 'G' : String(floor), width / 2, height * 0.58);
  context.fillStyle = '#d2d7d3';
  context.font = `bold ${Math.round(height * 0.14)}px Arial, sans-serif`;
  context.fillText(floor === 0 ? 'GROUND' : `FLOOR ${floor}`, width / 2, height * 0.88);
}

/** Packs all 4 static landing signs (G, 1, 2, 3) into one atlas texture and one draw call. */
function LandingSignsMesh() {
  const assets = useMemo(() => {
    const cellW = 256;
    const cellH = 159;
    const floors: readonly ElevatorFloor[] = [0, 1, 2, 3];
    const canvas = document.createElement('canvas');
    canvas.width = cellW * 2;
    canvas.height = cellH * 2;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('WRECK_YARD_STORAGE_PANEL_CONTEXT');
    const sub = document.createElement('canvas');
    sub.width = cellW;
    sub.height = cellH;
    const subCtx = sub.getContext('2d');
    if (!subCtx) throw new Error('WRECK_YARD_STORAGE_PANEL_CONTEXT');

    const z = ELEVATOR.z + 1.88 + 0.006;
    const parts: THREE.BufferGeometry[] = [];
    floors.forEach((floor, index) => {
      paintLanding(subCtx, floor);
      const col = index % 2;
      const row = Math.floor(index / 2);
      context.drawImage(sub, col * cellW, row * cellH);

      const g = new THREE.PlaneGeometry(0.74, 0.46);
      const uv = g.getAttribute('uv');
      const uMin = col * 0.5;
      const uMax = (col + 1) * 0.5;
      const vMax = 1 - row * 0.5;
      const vMin = 1 - (row + 1) * 0.5;
      for (let i = 0; i < uv.count; i += 1) {
        uv.setXY(i, uMin + uv.getX(i) * (uMax - uMin), vMin + uv.getY(i) * (vMax - vMin));
      }
      g.translate(STORAGE_LANDING_SIGN_X, ELEVATOR.floors[floor] + 0.92, z);
      parts.push(g);
    });

    const geometry = mergeGeometries(parts, false)!;
    parts.forEach((g) => g.dispose());
    geometry.computeBoundingSphere();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide });
    return { geometry, texture, material };
  }, []);

  useEffect(() => () => {
    assets.geometry.dispose();
    assets.texture.dispose();
    assets.material.dispose();
  }, [assets]);

  return <mesh name="ElevatorLandings" geometry={assets.geometry} material={assets.material} raycast={noRaycast} />;
}

function floorNumber(floor: ElevatorFloor): string {
  return floor === 0 ? 'G' : String(floor);
}

function nearestFloor(y: number): ElevatorFloor {
  let nearest: ElevatorFloor = 0;
  for (const floor of [1, 2, 3] as const) {
    if (Math.abs(y - ELEVATOR.floors[floor]) < Math.abs(y - ELEVATOR.floors[nearest])) nearest = floor;
  }
  return nearest;
}

function paintElevatorControl(context: CanvasRenderingContext2D, state: AttractionState['elevator']) {
  const { width, height } = context.canvas;
  context.fillStyle = '#18252c';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#10181d';
  context.lineWidth = 8;
  context.strokeRect(4, 4, width - 8, height - 8);
  context.fillStyle = '#c87536';
  context.fillRect(12, 12, width - 24, 96);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#19232a';
  context.font = 'bold 30px Arial, sans-serif';
  context.fillText('FLOORS', width / 2, 60);

  const floor = nearestFloor(state.y);
  context.fillStyle = state.status === 'blocked' ? '#ee684d' : '#f0d7a5';
  context.font = 'bold 25px Arial, sans-serif';
  const status = state.status === 'moving'
    ? `MOVING TO ${floorNumber(state.target)}`
    : state.status === 'blocked'
      ? `BLOCKED AT ${floorNumber(floor)}`
      : `AT FLOOR ${floorNumber(floor)}`;
  context.fillText(status, width / 2, 152, width - 24);

  context.textAlign = 'left';
  context.fillStyle = '#dce1dd';
  context.font = 'bold 26px Arial, sans-serif';
  for (const selected of [0, 1, 2, 3] as const) {
    const y = 260 + selected * 106;
    context.fillStyle = selected === state.target ? '#f6a64f' : '#dce1dd';
    context.fillText(selected === 0 ? 'G   GROUND' : `${selected}   FLOOR ${selected}`, 34, y, width - 48);
    context.fillStyle = '#3b4a51';
    context.fillRect(26, y + 38, width - 52, 2);
  }
}

function ElevatorControl({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const panel = useCanvasPanel(250, 700);
  const buttonsRef = useRef<THREE.InstancedMesh>(null);
  const lastState = useRef('');
  const lastTarget = useRef(-1);
  const position: V3 = [
    STORAGE_ELEVATOR_CAR_FIXTURE.center[0],
    STORAGE_ELEVATOR_CAR_FIXTURE.center[1] - ELEVATOR.size[1] / 2,
    STORAGE_ELEVATOR_CAR_FIXTURE.center[2],
  ];

  useLayoutEffect(() => {
    const mesh = buttonsRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    dummy.rotation.set(Math.PI / 2, 0, 0);
    for (let floor = 0; floor < 4; floor += 1) {
      const y = (0.5 - (260 + floor * 106) / 700) * 2.18;
      dummy.position.set(0.37, y, 0.108);
      dummy.updateMatrix();
      mesh.setMatrixAt(floor, dummy.matrix);
      mesh.setColorAt(floor, floor === 0 ? FLOOR_BTN_ACTIVE : FLOOR_BTN_IDLE);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, []);

  useFrame(() => {
    const elevator = renderRef.current?.attractions.elevator;
    if (!elevator) return;
    const key = `${nearestFloor(elevator.y)}:${elevator.target}:${elevator.status}`;
    if (lastState.current !== key) {
      lastState.current = key;
      paintElevatorControl(panel.context, elevator);
      panel.texture.needsUpdate = true;
    }
    if (lastTarget.current !== elevator.target && buttonsRef.current) {
      lastTarget.current = elevator.target;
      for (let index = 0; index < 4; index += 1) {
        buttonsRef.current.setColorAt(index, index === elevator.target ? FLOOR_BTN_ACTIVE : FLOOR_BTN_IDLE);
      }
      if (buttonsRef.current.instanceColor) buttonsRef.current.instanceColor.needsUpdate = true;
    }
  });

  useEffect(() => {
    paintElevatorControl(panel.context, { y: ELEVATOR.floors[0], velocity: 0, target: 0, status: 'ready' });
    panel.texture.needsUpdate = true;
  }, [panel]);

  return (
    <group name="ElevatorControlPanel">
      <group position={[...position]}>
        <mesh position={[-0.12, 0, 0.086]} material={panel.material} raycast={noRaycast}>
          <planeGeometry args={[0.78, 2.18]} />
        </mesh>
        <instancedMesh ref={buttonsRef} args={[undefined, undefined, 4]} castShadow raycast={noRaycast}>
          <cylinderGeometry args={[0.105, 0.105, 0.055, 16]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </instancedMesh>
      </group>
    </group>
  );
}

function paintRestackPanel(context: CanvasRenderingContext2D, status: AttractionState['resetStatus']) {
  const { width, height } = context.canvas;
  context.fillStyle = '#1c282f';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#111a20';
  context.lineWidth = 8;
  context.strokeRect(4, 4, width - 8, height - 8);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#f0d7a5';
  context.font = 'bold 52px Arial, sans-serif';
  context.fillText('RESTACK', width / 2, height * 0.42);
  context.fillStyle = status === 'blocked' ? '#ef7256' : '#89b17b';
  context.font = 'bold 24px Arial, sans-serif';
  context.fillText(status === 'blocked' ? 'CLEAR THE BAY' : 'READY', width / 2, height * 0.79);
}

function RestackControl({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const panel = useCanvasPanel(360, 176);
  const lastStatus = useRef<AttractionState['resetStatus'] | null>(null);
  const [x, y, z] = STORAGE_RESTACK_SIGN.center;

  useFrame(() => {
    const status = renderRef.current?.attractions.resetStatus;
    if (!status || status === lastStatus.current) return;
    lastStatus.current = status;
    paintRestackPanel(panel.context, status);
    panel.texture.needsUpdate = true;
  });

  useEffect(() => {
    paintRestackPanel(panel.context, 'ready');
    panel.texture.needsUpdate = true;
  }, [panel]);

  return (
    <group name="RestackControl">
      <mesh position={[x, y, z + STORAGE_RESTACK_SIGN.size[2] / 2 + 0.007]} material={panel.material} raycast={noRaycast}>
        <planeGeometry args={[1.39, 0.68]} />
      </mesh>
    </group>
  );
}

function ElevatorCar({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const car = useRef<THREE.Group>(null);
  const cables = useRef<THREE.Mesh>(null);

  useFrame(() => {
    const render = renderRef.current;
    const pose = render?.poses.get(ELEVATOR.id);
    const platformCenterY = pose?.position[1] ?? (render?.attractions.elevator.y ?? ELEVATOR.floors[0]) - ELEVATOR.size[1] / 2;
    const platformTopY = platformCenterY + ELEVATOR.size[1] / 2;
    if (car.current) car.current.position.set(ELEVATOR.x, platformTopY, ELEVATOR.z);
    const roofBottomY = TOP_Y - 0.09;
    const cableLength = Math.max(0.04, roofBottomY - platformTopY - 0.02);
    const cableCenterY = platformTopY + cableLength / 2;
    if (cables.current) {
      cables.current.position.y = cableCenterY;
      cables.current.scale.y = cableLength;
    }
  });

  const cablesGeom = useMemo(() => {
    const a = new THREE.CylinderGeometry(0.024, 0.024, 1, 8).translate(0, 0, -1.12);
    const b = new THREE.CylinderGeometry(0.024, 0.024, 1, 8).translate(0, 0, 1.12);
    const merged = mergeGeometries([a, b], false)!;
    a.dispose();
    b.dispose();
    return merged;
  }, []);
  useEffect(() => () => cablesGeom.dispose(), [cablesGeom]);

  const carToonBatches = useMemo(() => mergeColoredStaticBoxes([
    { center: [0, -ELEVATOR.size[1] / 2, 0], size: [...ELEVATOR.size], color: STEEL },
    { center: [-1.4, 0.009, 0], size: [0.16, 0.006, 2.75], color: ORANGE },
    { center: [1.4, 0.009, 0], size: [0.16, 0.006, 2.75], color: ORANGE },
    { center: [0, 0.009, -1.4], size: [2.75, 0.006, 0.16], color: ORANGE },
    { center: [0, 0.009, 1.4], size: [2.75, 0.006, 0.16], color: ORANGE },
    {
      center: [
        STORAGE_ELEVATOR_CAR_FIXTURE.center[0],
        STORAGE_ELEVATOR_CAR_FIXTURE.center[1] - ELEVATOR.size[1] / 2,
        STORAGE_ELEVATOR_CAR_FIXTURE.center[2],
      ],
      size: [...STORAGE_ELEVATOR_CAR_FIXTURE.size],
      color: DARK_STEEL,
    },
  ]), []);
  useEffect(() => () => disposeStaticBatches(carToonBatches), [carToonBatches]);

  return (
    <>
      <mesh
        ref={cables}
        position={[ELEVATOR.x, TOP_Y / 2 + FLOOR_Y / 2, ELEVATOR.z]}
        geometry={cablesGeom}
        raycast={noRaycast}
        userData={{ nonSolidDecoration: true }}
      >
        <Toon color={STEEL} />
      </mesh>
      <group ref={car} name="ElevatorPlatform" position={[ELEVATOR.x, ELEVATOR.floors[0], ELEVATOR.z]}>
        {/* Deck layers 4 mm apart: 1 mm gaps z-fight at a distance. */}
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
          <planeGeometry args={[3.02, 3.02]} />
          <meshBasicMaterial color="#343d3e" toneMapped={false} />
        </mesh>
        {carToonBatches.map((batch) => (
          <mesh key={batch.key} geometry={batch.geometry} castShadow receiveShadow raycast={noRaycast}>
            <Toon color="#ffffff" vertexColors />
          </mesh>
        ))}
        <ElevatorControl renderRef={renderRef} />
      </group>
    </>
  );
}

function ElevatorShaft({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  return (
    <group name="ElevatorShaft">
      <LandingTop center={GROUND_LANDING.center} size={GROUND_LANDING.size} color="#756b57" />
      <LandingSignsMesh />
      <ElevatorCar renderRef={renderRef} />
    </group>
  );
}

export const StorageAttraction = memo(function StorageAttraction({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const staticBatches = useMemo(() => {
    const boxes: StaticBoxSpec[] = [
      ...STORAGE_SOLIDS.map((solid): StaticBoxSpec => ({
        center: solid.center,
        size: solid.size,
        color: solid.id.startsWith('storage-guide') ? STEEL : '#756b57',
      })),
      { center: [ELEVATOR.x, TOP_Y, ELEVATOR.z], size: [3.5, 0.18, 3.5], color: DARK_STEEL },
      ...STORAGE_FIXTURE_SOLIDS.map((solid): StaticBoxSpec => ({
        center: solid.center,
        size: solid.size,
        color: solid.id === 'storage-restack-button'
          ? ORANGE
          : solid.id === 'storage-restack-pedestal'
            ? STEEL
            : DARK_STEEL,
      })),
    ];
    return mergeColoredStaticBoxes(boxes);
  }, []);
  useEffect(() => () => disposeStaticBatches(staticBatches), [staticBatches]);

  return (
    <group name="StorageAttraction">
      {staticBatches.map((batch) => (
        <mesh key={batch.key} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow} raycast={noRaycast}>
          <Toon color="#ffffff" vertexColors />
        </mesh>
      ))}
      <StorageInfoSign />
      <RestackControl renderRef={renderRef} />
      <ElevatorShaft renderRef={renderRef} />
    </group>
  );
});
