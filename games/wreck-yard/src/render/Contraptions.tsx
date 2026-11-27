import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BUTTON_PEDESTAL,
  buttonResetLeft,
  BUTTONS,
  CATAPULT,
  CATAPULT_ARM_REST,
  CONVEYOR,
  DUNK_SIGN,
  HOOP,
  type ButtonId,
} from '../sim/contraptions';
import { drawLedText } from './pixelFont';
import type { YardRender } from './presentation';
import { disposeStaticBatches, mergeColoredStaticBoxes, type StaticBoxSpec } from './staticBatch';
import { ART_STYLE } from './style/artStyle';
import { glowTexture } from './style/glowTexture';
import { Toon } from './style/toonMaterial';

type V3 = readonly [number, number, number];
const noRaycast = () => null;
const palette = ART_STYLE.palette;
const LED = { lit: '#ffb547', unlit: '#2b1b14', background: '#0b0c0f' } as const;

function MergedBlocks({ boxes }: { boxes: readonly StaticBoxSpec[] }) {
  const batches = useMemo(() => mergeColoredStaticBoxes(boxes), [boxes]);
  useEffect(() => () => disposeStaticBatches(batches), [batches]);
  return (
    <>
      {batches.map((batch) => (
        <mesh
          key={batch.key}
          geometry={batch.geometry}
          castShadow={batch.castShadow}
          receiveShadow={batch.receiveShadow}
          raycast={noRaycast}
        >
          <Toon color="#ffffff" vertexColors />
        </mesh>
      ))}
    </>
  );
}

function Block({ center, size, color, rotation }: { center: V3; size: V3; color: string; rotation?: V3 }) {
  return (
    <mesh position={[...center]} rotation={rotation ? [...rotation] : undefined} castShadow receiveShadow raycast={noRaycast}>
      <boxGeometry args={[...size]} />
      <Toon color={color} />
    </mesh>
  );
}

/** An LED text panel: a canvas texture redrawn only when its lines change. */
function useLedPanel(width: number, height: number, cell: number) {
  const panel = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('WRECK_YARD_CANVAS_2D_UNAVAILABLE');
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    let shown = '';
    const draw = (lines: readonly string[]) => {
      const key = lines.join('\n');
      if (key === shown) return;
      shown = key;
      drawLedText(context, lines, { cell, lit: LED.lit, unlit: LED.unlit, background: LED.background, lineGap: 2 });
      texture.needsUpdate = true;
    };
    return { material, texture, draw };
  }, [width, height, cell]);
  useEffect(() => () => {
    panel.material.dispose();
    panel.texture.dispose();
  }, [panel]);
  return panel;
}

/** Seconds since `frame` changed to a recent value; tracks sim events by the render clock so animations run smoothly. */
function useEventClock() {
  const state = useRef({ frame: Number.NaN, at: -Infinity });
  return (frame: number, nowFrame: number, clock: number): number => {
    if (frame !== state.current.frame) {
      // A late joiner sees old events as long finished.
      state.current = { frame, at: nowFrame - frame < 15 ? clock : -Infinity };
    }
    return clock - state.current.at;
  };
}

// ---------------------------------------------------------------------------

function netGeometry(): THREE.BufferGeometry {
  const top = HOOP.ringRadius - 0.04;
  const bottom = 0.8;
  const depth = 1.1;
  const count = 14;
  const points: number[] = [];
  const at = (radius: number, angle: number, y: number) => [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
  for (let index = 0; index < count; index += 1) {
    const a = (index / count) * Math.PI * 2;
    const b = ((index + 1) / count) * Math.PI * 2;
    const mid = (a + b) / 2;
    const midRadius = (top + bottom) / 2;
    // Diamond mesh: top to middle to bottom, crossing between neighbors.
    points.push(...at(top, a, 0), ...at(midRadius, mid, -depth / 2));
    points.push(...at(top, b, 0), ...at(midRadius, mid, -depth / 2));
    points.push(...at(midRadius, mid, -depth / 2), ...at(bottom, a, -depth));
    points.push(...at(midRadius, mid, -depth / 2), ...at(bottom, b, -depth));
    points.push(...at(bottom, a, -depth), ...at(bottom, b, -depth));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

function DunkHoop({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const net = useMemo(netGeometry, []);
  useEffect(() => () => net.dispose(), [net]);
  const sign = useLedPanel(460, 250, 10);
  const lastDunks = useRef(0);
  const flashAt = useRef(-Infinity);
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const dunks = renderRef.current?.stats.dunks ?? 0;
    if (dunks !== lastDunks.current) {
      if (dunks > lastDunks.current) flashAt.current = clock.elapsedTime;
      lastDunks.current = dunks;
    }
    sign.draw(['DUNKS', String(dunks)]);
    const since = clock.elapsedTime - flashAt.current;
    // The board flares and blinks for a second after a dunk.
    const flare = since < 1.2 ? (Math.floor(since * 8) % 2 === 0 ? 3.2 : 1.4) : 1.6;
    sign.material.color.setScalar(flare);
    if (ring.current) ring.current.scale.setScalar(since < 0.3 ? 1 + (0.3 - since) * 0.25 : 1);
  });
  const [cx, cy, cz] = HOOP.center;
  const [bx, by, bz] = HOOP.backboard.center;
  const front = bz + HOOP.backboard.size[2] / 2 + 0.01;
  const panel = DUNK_SIGN.panel;
  const staticBlocks = useMemo<readonly StaticBoxSpec[]>(() => [
    { center: [cx, cy, cz - HOOP.ringRadius - 0.25], size: [0.4, 0.16, 0.5], color: palette.signalOrange },
    { center: HOOP.backboard.center, size: HOOP.backboard.size, color: palette.concreteLit },
    { center: [bx, cy + 0.9, front], size: [1.3, 0.08, 0.02], color: palette.signalOrange },
    { center: [bx, cy + 0.05, front], size: [1.3, 0.08, 0.02], color: palette.signalOrange },
    { center: [bx - 0.61, cy + 0.475, front], size: [0.08, 0.93, 0.02], color: palette.signalOrange },
    { center: [bx + 0.61, cy + 0.475, front], size: [0.08, 0.93, 0.02], color: palette.signalOrange },
    { center: [bx, by + HOOP.backboard.size[1] / 2 - 0.06, front], size: [HOOP.backboard.size[0], 0.12, 0.02], color: palette.ink },
    { center: HOOP.pole.center, size: HOOP.pole.size, color: palette.ink },
    { center: [cx, by, -24.75], size: [0.3, 0.3, 0.8], color: palette.ink },
    { center: panel.center, size: panel.size, color: palette.ink },
    ...DUNK_SIGN.posts.map((post): StaticBoxSpec => ({ center: post.center, size: post.size, color: palette.ink })),
  ], [bx, by, cx, cy, cz, front, panel.center, panel.size]);
  return (
    <group name="DunkHoop">
      <mesh ref={ring} position={[cx, cy, cz]} rotation={[Math.PI / 2, 0, 0]} castShadow raycast={noRaycast}>
        <torusGeometry args={[HOOP.ringRadius, HOOP.tube, 10, 48]} />
        <Toon color={palette.signalOrange} />
      </mesh>
      <lineSegments geometry={net} position={[cx, cy - HOOP.tube, cz]} raycast={noRaycast}>
        <lineBasicMaterial color={palette.concreteLit} />
      </lineSegments>
      <MergedBlocks boxes={staticBlocks} />
      <mesh position={[panel.center[0], panel.center[1], panel.center[2] + panel.size[2] / 2 + 0.01]} material={sign.material} raycast={noRaycast}>
        <planeGeometry args={[4.4, 2.4]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------

const BELT_TILE = 0.8;

function beltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('WRECK_YARD_CANVAS_2D_UNAVAILABLE');
  context.fillStyle = '#1b1f24';
  context.fillRect(0, 0, 32, 32);
  context.fillStyle = '#3a4048';
  // A chevron pointing along the belt's travel.
  context.beginPath();
  context.moveTo(0, 20); context.lineTo(16, 8); context.lineTo(32, 20); context.lineTo(32, 26); context.lineTo(16, 14); context.lineTo(0, 26);
  context.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.repeat.set(1, (CONVEYOR.zEnd - CONVEYOR.zStart) / BELT_TILE);
  return texture;
}

function SkyConveyor({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const texture = useMemo(beltTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  const beacon = useRef<THREE.Sprite>(null);
  const since = useEventClock();
  useFrame(({ clock }, delta) => {
    // The plane's +V runs toward -Z, so a belt moving +Z scrolls V down.
    texture.offset.y = (texture.offset.y + (CONVEYOR.speed * delta) / BELT_TILE) % 1;
    const render = renderRef.current;
    if (!render || !beacon.current) return;
    const age = since(render.contraptions.lastDropFrame, render.frame, clock.elapsedTime);
    const active = age < 4;
    beacon.current.visible = active && Math.floor(age * 6) % 2 === 0;
  });
  const length = CONVEYOR.zEnd - CONVEYOR.zStart;
  const midZ = (CONVEYOR.zStart + CONVEYOR.zEnd) / 2;
  const { x, topY } = CONVEYOR;
  const staticBlocks = useMemo<readonly StaticBoxSpec[]>(() => [
    { center: [x, topY - 0.15, midZ], size: [CONVEYOR.width + 0.2, 0.3, length], color: palette.ink },
    ...([-1, 1] as const).map((side): StaticBoxSpec => ({
      center: [x + side * (CONVEYOR.width / 2 + 0.12), topY + 0.2, midZ],
      size: [0.12, 0.5, length - 0.04],
      color: palette.mustard,
    })),
    ...CONVEYOR.legZ.flatMap((z) => ([-1, 1] as const).map((side): StaticBoxSpec => ({
      center: [x + side * 0.9, (-0.86 + topY - 0.3) / 2, z],
      size: [0.28, topY - 0.3 + 0.86, 0.28],
      color: palette.concreteShade,
    }))),
    ...CONVEYOR.legZ.map((z): StaticBoxSpec => ({
      center: [x, topY - 0.45, z],
      size: [2.1, 0.2, 0.3],
      color: palette.concreteShade,
    })),
    { center: [x, topY + 2.1, -28], size: [2.4, 0.2, 2.2], color: palette.signalOrange },
    ...([-1, 1] as const).map((side): StaticBoxSpec => ({
      center: [x + side * 1.1, topY + 1.0, -28],
      size: [0.2, 2.2, 2.2],
      color: palette.signalOrange,
    })),
    { center: [x, topY + 1.9, -26.95], size: [1.98, 0.2, 0.1], color: palette.ink },
    { center: [x, topY + 2.35, -28], size: [0.3, 0.3, 0.3], color: palette.mustard },
  ], [length, midZ, topY, x]);
  return (
    <group name="SkyConveyor">
      <MergedBlocks boxes={staticBlocks} />
      <mesh position={[x, topY + 0.005, midZ]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <planeGeometry args={[CONVEYOR.width, length]} />
        <meshLambertMaterial map={texture} />
      </mesh>
      <mesh position={[x, topY - 0.15, CONVEYOR.zEnd - 0.16]} rotation={[0, 0, Math.PI / 2]} raycast={noRaycast}>
        <cylinderGeometry args={[0.16, 0.16, CONVEYOR.width + 0.1, 12]} />
        <Toon color={palette.metal} />
      </mesh>
      <sprite ref={beacon} position={[x, topY + 2.4, -28]} scale={[2.2, 2.2, 1]} visible={false}>
        <spriteMaterial map={glowTexture()} color={new THREE.Color(palette.glow).multiplyScalar(3)} transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
    </group>
  );
}

// ---------------------------------------------------------------------------

/** Ready: a red cap that pulses. Resetting: pressed down, dull amber, no glow. */
const BUTTON_READY = new THREE.Color('#ff3b2f').multiplyScalar(1.4);
const BUTTON_RESETTING = new THREE.Color('#8a5a1c');
const BUTTON_FLASH = new THREE.Color('#fff1ca').multiplyScalar(1.6);
/** How far the cap sinks while the button resets (m). */
const BUTTON_TRAVEL = 0.1;
/** Share of the reset time at its end in which the cap rises back. */
const BUTTON_RISE = 0.15;
/** Distance (m) from the cap top toward the camera at which the button glow is drawn. */
const BUTTON_GLOW_LIFT = 0.3;

const SHARED_BUTTON_CAP_GEOM = new THREE.CylinderGeometry(BUTTON_PEDESTAL.capRadius, BUTTON_PEDESTAL.capRadius, BUTTON_PEDESTAL.capHeight, 20);
const BUTTON_GLOW_COLOR = new THREE.Color('#ff3b2f').multiplyScalar(2);

/** Packs all static button LED signs into one atlas texture and one merged mesh (8 draw calls + 8 textures -> 1). */
function ButtonSignsMesh() {
  const assets = useMemo(() => {
    const cellW = 400;
    const cellH = 88;
    const cols = 2;
    const rows = Math.ceil(BUTTONS.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = cellW * cols;
    canvas.height = cellH * rows;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('WRECK_YARD_CANVAS_2D_UNAVAILABLE');
    const subCanvas = document.createElement('canvas');
    subCanvas.width = cellW;
    subCanvas.height = cellH;
    const subCtx = subCanvas.getContext('2d');
    if (!subCtx) throw new Error('WRECK_YARD_CANVAS_2D_UNAVAILABLE');

    const [sx, sy, sz] = BUTTON_PEDESTAL.size;
    const w = sx * 0.9;
    const h = w * (cellH / cellW);
    const offset = sz / 2 + 0.01;
    const parts: THREE.BufferGeometry[] = [];

    BUTTONS.forEach((button, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      drawLedText(subCtx, [button.label], { cell: 8, lit: LED.lit, unlit: LED.unlit, background: LED.background, lineGap: 2 });
      context.drawImage(subCanvas, col * cellW, row * cellH);

      const uMin = col / cols;
      const uMax = (col + 1) / cols;
      // Canvas row 0 is at v=1 in WebGL Texture coordinates.
      const vMax = 1 - row / rows;
      const vMin = 1 - (row + 1) / rows;
      const mapUv = (g: THREE.BufferGeometry) => {
        const uv = g.getAttribute('uv');
        for (let i = 0; i < uv.count; i += 1) {
          uv.setXY(i, uMin + uv.getX(i) * (uMax - uMin), vMin + uv.getY(i) * (vMax - vMin));
        }
        return g;
      };
      const front = mapUv(new THREE.PlaneGeometry(w, h).translate(0, 0, offset));
      const back = mapUv(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(0, 0, -offset));
      const tx = button.base[0];
      const ty = button.base[1] + sy * 0.62;
      const tz = button.base[2];
      front.translate(tx, ty, tz);
      back.translate(tx, ty, tz);
      parts.push(front, back);
    });

    const geometry = mergeGeometries(parts, false)!;
    parts.forEach((g) => g.dispose());
    geometry.computeBoundingSphere();

    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    return { geometry, texture, material };
  }, []);

  useEffect(() => () => {
    assets.geometry.dispose();
    assets.texture.dispose();
    assets.material.dispose();
  }, [assets]);

  return <mesh name="ButtonSigns" geometry={assets.geometry} material={assets.material} raycast={noRaycast} />;
}

/** Draws all 8 contraption button glows in a single instanced billboard draw call (8 sprites -> 1). */
function ButtonGlows({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const glowAt = useMemo(() => new THREE.Vector3(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const eventStates = useRef(BUTTONS.map(() => ({ frame: Number.NaN, at: -Infinity })));
  const [, sy] = BUTTON_PEDESTAL.size;

  useFrame(({ clock, camera }) => {
    const mesh = meshRef.current;
    const render = renderRef.current;
    if (!mesh || !render) return;
    for (let index = 0; index < BUTTONS.length; index += 1) {
      const button = BUTTONS[index]!;
      const left = buttonResetLeft(button.id, render.contraptions, render.frame);
      const pressedAt = button.id === 'dropper' ? render.contraptions.lastDropFrame : render.contraptions.lastLaunchFrame;
      const state = eventStates.current[index]!;
      if (pressedAt !== state.frame) {
        state.frame = pressedAt;
        state.at = render.frame - pressedAt < 15 ? clock.elapsedTime : -Infinity;
      }
      const flash = left > 0 && (clock.elapsedTime - state.at) < 0.15;
      const down = left <= 0 ? 0 : Math.min(1, left / BUTTON_RISE);
      const capY = button.base[1] + sy + BUTTON_PEDESTAL.capHeight / 2 - BUTTON_TRAVEL * down;
      const visible = left <= 0 || flash;
      if (visible) {
        glowAt.set(button.base[0], capY + BUTTON_PEDESTAL.capHeight / 2, button.base[2]);
        dummy.position.copy(camera.position).sub(glowAt).setLength(BUTTON_GLOW_LIFT).add(glowAt);
        dummy.quaternion.copy(camera.quaternion);
        dummy.scale.setScalar(flash ? 1.6 : 0.55 + 0.25 * Math.sin(clock.elapsedTime * 3));
      } else {
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} name="ButtonGlows" args={[undefined, undefined, BUTTONS.length]} frustumCulled={false} renderOrder={12} raycast={noRaycast}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={glowTexture()} color={BUTTON_GLOW_COLOR} transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}

function ContraptionButton({ id, base, renderRef }: { id: ButtonId; base: V3; renderRef: MutableRefObject<YardRender | null> }) {
  const cap = useRef<THREE.Mesh>(null);
  const capMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const since = useEventClock();
  const [, sy] = BUTTON_PEDESTAL.size;
  const capY = base[1] + sy + BUTTON_PEDESTAL.capHeight / 2;
  useFrame(({ clock }) => {
    const render = renderRef.current;
    if (!render || !cap.current || !capMaterial.current) return;
    // The sim refuses a press while the reset runs (sim/contraptions.ts buttonResetLeft).
    const left = buttonResetLeft(id, render.contraptions, render.frame);
    const pressedAt = id === 'dropper' ? render.contraptions.lastDropFrame : render.contraptions.lastLaunchFrame;
    const flash = left > 0 && since(pressedAt, render.frame, clock.elapsedTime) < 0.15;
    // Down for the whole reset; it rises back over the last BUTTON_RISE of it.
    const down = left <= 0 ? 0 : Math.min(1, left / BUTTON_RISE);
    cap.current.position.y = capY - BUTTON_TRAVEL * down;
    capMaterial.current.color.copy(left > 0 ? (flash ? BUTTON_FLASH : BUTTON_RESETTING) : BUTTON_READY);
  });
  return (
    <group name={`Button-${id}`}>
      <mesh ref={cap} position={[base[0], capY, base[2]]} geometry={SHARED_BUTTON_CAP_GEOM} castShadow raycast={noRaycast}>
        <meshBasicMaterial ref={capMaterial} color={BUTTON_READY} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------

/** Arm angle about X relative to rest while firing: fast swing, short hold, slow return. */
function armSwing(seconds: number): number {
  const FIRED = -2.52;
  if (seconds < 0 || seconds > 2.2) return 0;
  if (seconds < 0.18) return FIRED * (1 - (1 - seconds / 0.18) ** 3);
  if (seconds < 0.6) return FIRED;
  const t = (seconds - 0.6) / 1.6;
  return FIRED * (1 - t * t * (3 - 2 * t));
}

function Catapult({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const arm = useRef<THREE.Group>(null);
  const since = useEventClock();
  useFrame(({ clock }) => {
    const render = renderRef.current;
    if (!render || !arm.current) return;
    arm.current.rotation.x = CATAPULT_ARM_REST.pitch + armSwing(since(render.contraptions.lastLaunchFrame, render.frame, clock.elapsedTime));
  });
  const [ax, ay, az] = CATAPULT.axle;
  const [, by, bz] = CATAPULT.bucket;
  const reach = CATAPULT_ARM_REST.length - 0.15;
  // The bucket in the arm's frame, level at rest.
  const bucketLocal = useMemo(
    () => new THREE.Vector3(0, by - ay, bz - az).applyAxisAngle(new THREE.Vector3(1, 0, 0), -CATAPULT_ARM_REST.pitch),
    [ay, az, by, bz],
  );
  const half = CATAPULT.bucketHalf;
  const outer = half * 2 + 0.2;
  const wall = CATAPULT.wallHeight;
  const frameBlocks = useMemo<readonly StaticBoxSpec[]>(() => [
    ...([-1, 1] as const).map((side): StaticBoxSpec => ({ center: [ax + side * 1.25, -0.86 + 0.15, 22.6], size: [0.3, 0.3, 5.4], color: palette.rust })),
    ...([-1, 1] as const).map((side): StaticBoxSpec => ({ center: [ax + side * 1.25, (-0.86 + ay + 0.9) / 2, az], size: [0.26, ay + 0.9 + 0.86, 0.3], color: palette.ink })),
    { center: [ax, ay + 0.75, az - 0.25], size: [2.7, 0.25, 0.25], color: palette.mustard },
    { center: [ax, (-0.86 + by - 0.12) / 2, bz], size: [0.9, by - 0.12 + 0.86, 0.9], color: palette.concreteShade },
  ], [ax, ay, az, by, bz]);
  const bucketBlocks = useMemo<readonly StaticBoxSpec[]>(() => [
    { center: [0, -0.06, 0], size: [outer, 0.12, outer], color: palette.rust },
    ...([-1, 1] as const).map((side): StaticBoxSpec => ({ center: [side * (half + 0.05), wall / 2, 0], size: [0.1, wall, outer], color: palette.signalOrange })),
    ...([-1, 1] as const).map((side): StaticBoxSpec => ({ center: [0, wall / 2, side * (half + 0.05)], size: [outer, wall, 0.1], color: palette.signalOrange })),
  ], [half, outer, wall]);
  return (
    <group name="Catapult">
      <MergedBlocks boxes={frameBlocks} />
      <mesh position={[ax, ay, az]} rotation={[0, 0, Math.PI / 2]} raycast={noRaycast}>
        <cylinderGeometry args={[0.08, 0.08, 2.5, 10]} />
        <Toon color={palette.metal} />
      </mesh>
      <group ref={arm} position={[ax, ay, az]} rotation={[CATAPULT_ARM_REST.pitch, 0, 0]}>
        <Block center={[0, 0, reach / 2 - 0.075]} size={[0.3, 0.3, reach + 0.15]} color={palette.orangeShade} />
        <group position={bucketLocal} rotation={[-CATAPULT_ARM_REST.pitch, 0, 0]}>
          <MergedBlocks boxes={bucketBlocks} />
        </group>
      </group>
    </group>
  );
}

export const Contraptions = memo(function Contraptions({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const buttonPedestalBlocks = useMemo<readonly StaticBoxSpec[]>(() => {
    const [sx, sy, sz] = BUTTON_PEDESTAL.size;
    return BUTTONS.flatMap((button): StaticBoxSpec[] => [
      { center: [button.base[0], button.base[1] + sy / 2, button.base[2]], size: BUTTON_PEDESTAL.size, color: palette.concreteShade },
      // The trim top sits 3 mm under the pedestal top. Equal tops z-fight.
      { center: [button.base[0], button.base[1] + sy - 0.033, button.base[2]], size: [sx + 0.04, 0.06, sz + 0.04], color: palette.mustard },
    ]);
  }, []);
  return (
    <group name="Contraptions">
      <DunkHoop renderRef={renderRef} />
      <SkyConveyor renderRef={renderRef} />
      <Catapult renderRef={renderRef} />
      <MergedBlocks boxes={buttonPedestalBlocks} />
      <ButtonSignsMesh />
      <ButtonGlows renderRef={renderRef} />
      {BUTTONS.map((button) => <ContraptionButton key={button.id} id={button.id} base={button.base} renderRef={renderRef} />)}
    </group>
  );
});
