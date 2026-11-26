import { ART_STYLE, deriveLightRig, YARD_LIGHTING } from "./style/artStyle";
import { Toon } from "./style/toonMaterial";
import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WaterTankSpec } from 'voxel-kit';
import { FLOOR_Y, getTerrainHeightAt, TANK, TANK_SPEC, TERRAIN_COLS, TERRAIN_ROWS, TERRAIN_SPACING } from '../sim/constants';
import { SHELL_BOXES } from '../sim/shell';
import { openTankFrameBoxes, TANK_RIM, VEHICLE_RAMP } from '../sim/setPieces';
import { RAMP_PARTS } from './rampParts';
import { disposeStaticBatches, mergeColoredStaticBoxes, mergeColoredStaticGeometries, type StaticBoxSpec, type StaticGeometrySpec } from './staticBatch';
import { SkyDome } from './SkyDome';
import { Skyline } from './Skyline';
import { AtmosphereDust } from './AtmosphereDust';
import { WaterCaustics, WaterSurface } from './Water';
import { isMobileDevice } from './DynamicDpr';
import type { YardRender } from './presentation';
import { FloodlightMasts, yardLightLevel } from './Floodlights';
import { brokenLampIds } from '../sim/floodlights';

const noRaycast = () => null;
const tuple3 = (x: number, y: number, z: number): [number, number, number] => [x, y, z];

function DemolitionTerrainMesh() {
  const geom = useMemo(() => {
    const plane = new THREE.PlaneGeometry((TERRAIN_COLS - 1) * TERRAIN_SPACING, (TERRAIN_ROWS - 1) * TERRAIN_SPACING, TERRAIN_COLS - 1, TERRAIN_ROWS - 1);
    plane.rotateX(-Math.PI / 2);
    const pos = plane.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const color = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const vy = FLOOR_Y + getTerrainHeightAt(vx, vz);
      pos.setY(i, vy);

      const centerDist = Math.hypot(vx, vz);
      const waterDist = Math.hypot(vx - 11, vz - (-11));

      if (waterDist < 7.0) {
        // Wet quarry basin & shoreline
        color.set(ART_STYLE.palette.floor);
      } else if (centerDist < 6.5) {
        // Central work pad / concrete apron
        color.set(ART_STYLE.palette.concreteShade);
      } else if (vy > FLOOR_Y + 0.7) {
        // Sloped berms & ridges
        color.set(ART_STYLE.palette.concreteLit);
      } else {
        // Main yard floor: dark asphalt, so props and orange steel read against it
        color.set(ART_STYLE.palette.floor);
      }
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    plane.computeVertexNormals();
    return plane;
  }, []);

  return (
    <mesh geometry={geom} receiveShadow raycast={noRaycast}>
      <Toon color="#ffffff" vertexColors />
    </mesh>
  );
}

export type WaterVisualLayout = {
  tankHeight: number;
  tankCenterY: number;
  fillDepth: number;
  fillCenterY: number;
  fillTopY: number;
  surfaceY: number;
  surfaceClearance: number;
  fillSize: [number, number, number];
  surfaceSize: [number, number];
};

function getWaveAmplitudeBudget(tank: WaterTankSpec): number {
  return (tank.waveAmplitude ?? 0.035) + (tank.secondaryWaveAmplitude ?? 0.02);
}

export function computeWaterVisualLayout(tank: WaterTankSpec): WaterVisualLayout {
  const tankHeight = tank.surfaceY - tank.bottomY;
  const tankCenterY = tank.bottomY + tankHeight * 0.5;
  const surfaceClearance = Math.max(0.07, getWaveAmplitudeBudget(tank) + 0.01);
  const fillDepth = Math.max(0.02, tankHeight - surfaceClearance);
  const fillCenterY = tank.bottomY + fillDepth * 0.5;
  const fillTopY = tank.bottomY + fillDepth;

  return {
    tankHeight,
    tankCenterY,
    fillDepth,
    fillCenterY,
    fillTopY,
    surfaceY: tank.surfaceY,
    surfaceClearance,
    fillSize: [tank.innerSize[0] - 0.06, fillDepth, tank.innerSize[2] - 0.06],
    surfaceSize: [tank.innerSize[0] - 0.12, tank.innerSize[2] - 0.12],
  };
}


function tankFrameGeometry(thickness: number, height: number, centerY: number) {
  const parts = openTankFrameBoxes(TANK.innerSize[0], TANK.innerSize[2], thickness, height).map(({ center, size }) => {
    const part = new THREE.BoxGeometry(...size);
    part.translate(TANK.center[0] + center[0], centerY, TANK.center[2] + center[2]);
    return part;
  });
  const geometry = BufferGeometryUtils.mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return geometry;
}

const AQUARIUM_BASE_HEIGHT = 0.18;
function aquariumGlassGeometry() {
  const clearance = 0.004;
  const bottom = TANK.bottomY + AQUARIUM_BASE_HEIGHT + clearance;
  const height = TANK.surfaceY - bottom;
  const parts = openTankFrameBoxes(TANK.innerSize[0], TANK.innerSize[2], TANK.wallThickness, height).map(({ center, size }) => {
    // Keep each glass panel between the posts and above the lower rail.
    const panelSize: [number, number, number] = center[2] !== 0
      ? [TANK.innerSize[0] - clearance * 2, height, size[2]]
      : [size[0], height, TANK.innerSize[2] - clearance * 2];
    const panel = new THREE.BoxGeometry(...panelSize);
    panel.translate(TANK.center[0] + center[0], bottom + height / 2, TANK.center[2] + center[2]);
    return panel;
  });
  const geometry = BufferGeometryUtils.mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return geometry;
}
const TANK_WALL_GEOMETRY = aquariumGlassGeometry();
const TANK_RIM_GEOMETRY = tankFrameGeometry(TANK_RIM.thickness, TANK_RIM.height, TANK_RIM.centerY);
const TANK_FLOOR_BOX = (() => {
  const floor = SHELL_BOXES.find((box) => box.id === 'tank-floor');
  if (!floor) throw new Error('WRECK_YARD_TANK_FLOOR_MISSING');
  return floor;
})();

/** Solid lower rail and corner posts, inside the existing tank walls. */
function aquariumFrameGeometry() {
  const baseHeight = AQUARIUM_BASE_HEIGHT;
  const parts = [tankFrameGeometry(TANK.wallThickness, baseHeight, TANK.bottomY + baseHeight / 2)];
  const height = TANK.surfaceY - TANK.bottomY;
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      const post = new THREE.BoxGeometry(TANK.wallThickness, height, TANK.wallThickness);
      post.translate(
        TANK.center[0] + sideX * (TANK.innerSize[0] + TANK.wallThickness) / 2,
        (TANK.surfaceY + TANK.bottomY) / 2,
        TANK.center[2] + sideZ * (TANK.innerSize[2] + TANK.wallThickness) / 2,
      );
      parts.push(post);
    }
  }
  const geometry = BufferGeometryUtils.mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return geometry;
}
const AQUARIUM_FRAME_GEOMETRY = aquariumFrameGeometry();


/** Pilaster offsets along each wall (m). */
const WALL_PILASTERS = Array.from({ length: 13 }, (_, i) => -24 + i * 4);
/**
 * The cap band is the only top surface of a wall: it sits WALL_CAP_LIFT above
 * the wall box and runs a little past its ends, so no two faces share a plane
 * (coplanar faces z-fight). The pilasters stop under the cap.
 */
const WALL_CAP = { height: 0.3, width: 0.62, lift: 0.03, overhang: 0.05 } as const;
const wallTrimCache = new Map<string, THREE.BufferGeometry>();

/** One merged mesh per wall size: pilasters and a panel line on the local +x face. */
function wallTrimGeometry(size: readonly [number, number, number]): THREE.BufferGeometry {
  const key = size.join(',');
  const cached = wallTrimCache.get(key);
  if (cached) return cached;
  // Pilasters protrude 7 cm, within the wall collider's contact margin, and end at the cap's underside.
  const pilasterHeight = size[1] - WALL_CAP.height + WALL_CAP.lift;
  const parts = WALL_PILASTERS.map((z) => new THREE.BoxGeometry(0.1, pilasterHeight, 0.35).translate(size[0] / 2 + 0.02, (pilasterHeight - size[1]) / 2, z));
  parts.push(new THREE.BoxGeometry(0.04, 0.08, size[2]).translate(size[0] / 2 + 0.02, size[1] * 0.2, 0));
  const merged = BufferGeometryUtils.mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  wallTrimCache.set(key, merged);
  return merged;
}

function GravityHopper({ position }: { position: [number, number, number] }) {
  const frameBatches = useMemo(() => mergeColoredStaticBoxes([
    ...([
      [-1.8, -1.8],
      [-1.8, 1.8],
      [1.8, -1.8],
      [1.8, 1.8],
    ] as const).map(([lx, lz]): StaticBoxSpec => ({
      center: [lx, 0, lz], size: [0.3, 5.0, 0.3], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false,
    })),
    ...([-1.5, 0.5] as const).flatMap((yOffset): StaticBoxSpec[] => [
      { center: [0, yOffset, 1.8], size: [3.8, 0.16, 0.16], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false },
      { center: [0, yOffset, -1.8], size: [3.8, 0.16, 0.16], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false },
      { center: [1.8, yOffset, 0], size: [3.8, 0.16, 0.16], rotation: [0, Math.PI / 2, 0], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false },
      { center: [-1.8, yOffset, 0], size: [3.8, 0.16, 0.16], rotation: [0, Math.PI / 2, 0], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: false },
    ]),
    { center: [0, 2.45, 0], size: [4.1, 0.22, 4.1], color: ART_STYLE.palette.rust, castShadow: true, receiveShadow: true },
    { center: [0, 2.9, 1.95], size: [3.9, 0.8, 0.1], rotation: [-0.25, 0, 0], color: ART_STYLE.palette.signalOrange, castShadow: false, receiveShadow: false },
    { center: [0, 2.9, -1.95], size: [3.9, 0.8, 0.1], rotation: [0.25, 0, 0], color: ART_STYLE.palette.signalOrange, castShadow: false, receiveShadow: false },
    { center: [-1.95, 2.9, 0], size: [0.1, 0.8, 3.9], rotation: [0, 0, 0.25], color: ART_STYLE.palette.signalOrange, castShadow: false, receiveShadow: false },
    { center: [-0.8, 2.85, 2.0], size: [2.4, 0.55, 0.08], color: ART_STYLE.palette.mustard, castShadow: false, receiveShadow: false },
  ]), []);
  const chuteBatches = useMemo(() => mergeColoredStaticBoxes([
    { center: [0, 0, 0], size: [2.8, 0.12, 1.4], color: ART_STYLE.palette.concreteShade, castShadow: false, receiveShadow: true },
    { center: [0, 0.22, -0.65], size: [2.8, 0.32, 0.08], color: ART_STYLE.palette.mustard, castShadow: false, receiveShadow: false },
    { center: [0, 0.22, 0.65], size: [2.8, 0.32, 0.08], color: ART_STYLE.palette.mustard, castShadow: false, receiveShadow: false },
  ]), []);
  useEffect(() => () => {
    disposeStaticBatches(frameBatches);
    disposeStaticBatches(chuteBatches);
  }, [frameBatches, chuteBatches]);
  return (
    <group position={position}>
      {frameBatches.map((batch) => (
        <mesh key={batch.key} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow} raycast={noRaycast}>
          <Toon color="#ffffff" vertexColors />
        </mesh>
      ))}
      <group position={[2.5, 1.4, 0]} rotation={[0, 0, -0.42]}>
        {chuteBatches.map((batch) => (
          <mesh key={batch.key} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow} raycast={noRaycast}>
            <Toon color="#ffffff" vertexColors />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export const YardShell = memo(function YardShell({ renderRef }: { renderRef?: React.MutableRefObject<YardRender | null> }) {
  const isMobile = isMobileDevice();
  const waterLayout = useMemo(() => computeWaterVisualLayout(TANK_SPEC), []);
  const lightRig = useMemo(() => deriveLightRig(ART_STYLE), []);

  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const skyLightRef = useRef<THREE.HemisphereLight>(null);
  const lightLevel = useRef({ key: 1, sky: 1 });

  // The yard dims as lamps break (Floodlights.tsx yardLightLevel). The change eases in over about half a second.
  useFrame((_, delta) => {
    const render = renderRef?.current;
    const lit = render ? render.contraptions.lamps.length - brokenLampIds(render.contraptions).length : 4;
    const target = yardLightLevel(lit);
    const ease = 1 - Math.exp(-delta * 4);
    const level = lightLevel.current;
    level.key += (target.key - level.key) * ease;
    level.sky += (target.sky - level.sky) * ease;
    if (dirLightRef.current) dirLightRef.current.intensity = Math.PI * 1.05 * level.key;
    if (skyLightRef.current) skyLightRef.current.intensity = Math.PI * 0.5 * level.sky;
  });
  const lastPoseBuffer = useRef<Float32Array>(new Float32Array(64 * 3));
  const lastVoxelsRef = useRef<Uint8Array[]>([]);
  const lastBodiesRef = useRef<YardRender['bodies'] | null>(null);
  const lastBodyCount = useRef(-1);
  const lastShadowFrame = useRef(-1);
  const lastShadowRender = useRef<YardRender | null>(null);
  const framesSinceUpdate = useRef(0);

  useFrame(() => {
    if (isMobile || !dirLightRef.current) return;
    const shadow = dirLightRef.current.shadow;
    if (!shadow) return;
    shadow.autoUpdate = false;

    const render = renderRef?.current;
    if (!render) {
      if (framesSinceUpdate.current === 0) {
        shadow.needsUpdate = true;
        framesSinceUpdate.current = 1;
      }
      return;
    }

    const bodyCountChanged = lastBodyCount.current !== render.bodies.length;
    if (!bodyCountChanged && render === lastShadowRender.current && framesSinceUpdate.current <= 60) {
      framesSinceUpdate.current += 1;
      return;
    }
    // Cap dynamic shadow-map re-renders to the simulation rate (30 Hz) instead of 60-120 Hz display frames.
    if (!bodyCountChanged && render.frame === lastShadowFrame.current && framesSinceUpdate.current <= 60) {
      framesSinceUpdate.current += 1;
      return;
    }

    let needsUpdate = bodyCountChanged;
    if (bodyCountChanged) lastBodyCount.current = render.bodies.length;

    // Refresh immediately when any stationary body's voxels are carved or edited.
    if (!needsUpdate && render.bodies !== lastBodiesRef.current) {
      const prevVoxels = lastVoxelsRef.current;
      const bodies = render.bodies;
      if (prevVoxels.length !== bodies.length) {
        needsUpdate = true;
      } else {
        for (let i = 0; i < bodies.length; i += 1) {
          if (prevVoxels[i] !== bodies[i]!.voxels) {
            needsUpdate = true;
            break;
          }
        }
      }
    }

    if (!needsUpdate) {
      const bodies = render.bodies;
      if (lastPoseBuffer.current.length < bodies.length * 3) {
        lastPoseBuffer.current = new Float32Array(bodies.length * 3);
        needsUpdate = true;
      }
      const buf = lastPoseBuffer.current;
      let offset = 0;
      for (let i = 0; i < bodies.length; i++) {
        const pose = render.poses.get(bodies[i]!.id);
        if (!pose) continue;
        const dx = buf[offset]! - pose.position[0];
        const dy = buf[offset + 1]! - pose.position[1];
        const dz = buf[offset + 2]! - pose.position[2];
        if (dx * dx + dy * dy + dz * dz > 0.0001) {
          needsUpdate = true;
          break;
        }
        offset += 3;
      }
    }

    lastShadowRender.current = render;
    lastBodiesRef.current = render.bodies;
    if (needsUpdate || framesSinceUpdate.current > 60) {
      shadow.needsUpdate = true;
      lastShadowFrame.current = render.frame;
      framesSinceUpdate.current = 0;
      const bodies = render.bodies;
      const prevVoxels = lastVoxelsRef.current;
      prevVoxels.length = bodies.length;
      if (lastPoseBuffer.current.length < bodies.length * 3) {
        lastPoseBuffer.current = new Float32Array(bodies.length * 3);
      }
      const buf = lastPoseBuffer.current;
      let offset = 0;
      for (let i = 0; i < bodies.length; i++) {
        prevVoxels[i] = bodies[i]!.voxels;
        const pose = render.poses.get(bodies[i]!.id);
        if (!pose) continue;
        buf[offset] = pose.position[0];
        buf[offset + 1] = pose.position[1];
        buf[offset + 2] = pose.position[2];
        offset += 3;
      }
    } else {
      framesSinceUpdate.current += 1;
    }
  });

  const { staticShellBatches, wallTrimBatches, rampBatches } = useMemo(() => {
    const walls = SHELL_BOXES.filter((box) => box.id.startsWith('wall-')).map((box) => {
      const alongX = box.size[0] > box.size[2];
      // Local +x is the wall normal. Turn it so +x faces the yard.
      const inward = alongX ? -Math.sign(box.center[2]) : -Math.sign(box.center[0]);
      return {
        pos: box.center as readonly [number, number, number],
        rot: alongX ? (inward > 0 ? -Math.PI / 2 : Math.PI / 2) : (inward > 0 ? 0 : Math.PI),
        size: tuple3(alongX ? box.size[2] : box.size[0], box.size[1], alongX ? box.size[0] : box.size[2]),
      };
    });
    const shellBoxes: StaticBoxSpec[] = [
      // Demolition Yard Sub-Base: Cool Blue-Charcoal Asphalt
      { center: [0, FLOOR_Y - 0.25, 0], size: [52.4, 0.2, 52.4], color: ART_STYLE.palette.ink, castShadow: false, receiveShadow: true },
      // Plinths
      ...SHELL_BOXES.filter((box) => box.id.startsWith('plinth-')).map((box): StaticBoxSpec => ({
        center: box.center, size: box.size, rotation: box.rotation, color: ART_STYLE.palette.concreteLit, castShadow: true, receiveShadow: true,
      })),
      // Elevated Concrete Loading Deck & Yellow Retaining Curb
      { center: [-21, FLOOR_Y + 0.5, 0], size: [6, 1.0, 30], color: ART_STYLE.palette.concreteLit, castShadow: true, receiveShadow: true },
      { center: [-21 + 3.02, FLOOR_Y + 0.5 + 0.35, 0], size: [0.04, 0.3, 30], color: ART_STYLE.palette.mustard, castShadow: false, receiveShadow: false },
      // Perimeter Concrete Retaining Divider Bays
      ...([-12, -4, 4, 12] as const).map((bz): StaticBoxSpec => ({
        center: [-19.5, FLOOR_Y + 0.6, bz], size: [5.0, 1.2, 0.4], color: ART_STYLE.palette.concreteLit, castShadow: true, receiveShadow: true,
      })),
      // Concrete Retaining Walls & Cap Bands
      ...walls.flatMap((wall): StaticBoxSpec[] => [
        { center: wall.pos, size: wall.size, rotation: [0, wall.rot, 0], color: ART_STYLE.palette.concreteLit, castShadow: true, receiveShadow: true },
        {
          center: [wall.pos[0], wall.pos[1] + wall.size[1] / 2 + WALL_CAP.lift - WALL_CAP.height / 2, wall.pos[2]],
          size: [WALL_CAP.width, WALL_CAP.height, wall.size[2] + WALL_CAP.overhang * 2],
          rotation: [0, wall.rot, 0],
          color: ART_STYLE.palette.concreteShade,
          castShadow: true,
          receiveShadow: false,
        },
      ]),
      // Seesaw Fulcrum Pivot Base
      { center: [-14, FLOOR_Y + 0.45, -6], size: [1.2, 0.9, 1.2], color: ART_STYLE.palette.concreteShade, castShadow: true, receiveShadow: true },
      // Vehicle Test Staging Slab
      { center: [12, FLOOR_Y + 0.02, 12], size: [5.2, 0.04, 7.2], color: ART_STYLE.palette.concreteShade, castShadow: true, receiveShadow: true },
      // Aquarium Base
      { center: TANK_FLOOR_BOX.center, size: TANK_FLOOR_BOX.size, color: ART_STYLE.palette.concreteLit, castShadow: true, receiveShadow: true },
    ];
    const trimSpecs: StaticGeometrySpec[] = walls.map((wall) => ({
      geometry: wallTrimGeometry(wall.size),
      color: ART_STYLE.palette.concreteShade,
      position: wall.pos,
      rotation: [0, wall.rot, 0],
      castShadow: false,
      receiveShadow: false,
    }));
    const rampSpecs: StaticBoxSpec[] = RAMP_PARTS.map((part) => ({
      center: part.center,
      size: part.size,
      color: ART_STYLE.palette[part.color],
      castShadow: part.name === 'deck',
      receiveShadow: true,
    }));
    return {
      staticShellBatches: mergeColoredStaticBoxes(shellBoxes),
      wallTrimBatches: mergeColoredStaticGeometries(trimSpecs),
      rampBatches: mergeColoredStaticBoxes(rampSpecs),
    };
  }, []);
  useEffect(() => () => {
    disposeStaticBatches(staticShellBatches);
    disposeStaticBatches(wallTrimBatches);
    disposeStaticBatches(rampBatches);
  }, [staticShellBatches, wallTrimBatches, rampBatches]);

  return (
    <>
      {/* Retro-industrial stepped Sky Dome */}
      <SkyDome />

      {/* Retro-industrial 2-layer silhouette skyline backdrop */}
      <Skyline />

      {/* Ambient atmospheric dust motes & diesel haze */}
      <AtmosphereDust />

      {/* Retro-industrial cel light rig derived from ART_STYLE */}
      <fog attach="fog" args={[ART_STYLE.palette.haze, 30, 150]} />
      {/* Astra Teardown Lighting Rig: Dual-Hemisphere Skylight & Ground Bounce + Low-Angle Sun */}
      <ambientLight
        intensity={Math.PI * 0.42}
        color={new THREE.Color(...YARD_LIGHTING.ambientFloor)}
      />
      <hemisphereLight
        ref={skyLightRef}
        args={[
          new THREE.Color(...YARD_LIGHTING.sky),
          new THREE.Color(...YARD_LIGHTING.ground),
          Math.PI * 0.5,
        ]}
        position={[0, 1, 0]}
      />
      <directionalLight
        ref={dirLightRef}
        position={[...lightRig.key.position]}
        intensity={Math.PI * 1.05}
        color={new THREE.Color(...YARD_LIGHTING.sun)}
        castShadow={!isMobile}
        shadow-mapSize-width={isMobile ? 512 : 1024}
        shadow-mapSize-height={isMobile ? 512 : 1024}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-far={70}
        shadow-bias={-0.0003}
        shadow-normalBias={0.035}
      />

      {/* DEMOLITION YARD TERRAIN: Syncplay Heightfield Topography */}
      <DemolitionTerrainMesh />

      {/* Merged static concrete shell: sub-base, plinths, loading deck, divider bays, walls, caps, bases */}
      {staticShellBatches.map((batch) => (
        <mesh key={`shell-${batch.key}`} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow} raycast={noRaycast}>
          <Toon color="#ffffff" vertexColors />
        </mesh>
      ))}
      {wallTrimBatches.map((batch) => (
        <mesh key={`trim-${batch.key}`} geometry={batch.geometry} raycast={noRaycast}>
          <Toon color="#ffffff" vertexColors />
        </mesh>
      ))}

      {/* High-mast floodlights at the four corners. A hit can break each lens. */}
      <FloodlightMasts renderRef={renderRef} />

      {/* Stunt launch ramp: safety-orange deck with inset hazard curbs */}
      <group position={[...VEHICLE_RAMP.center]} rotation={[VEHICLE_RAMP.pitch, 0, 0]}>
        {rampBatches.map((batch) => (
          <mesh key={`ramp-${batch.key}`} geometry={batch.geometry} castShadow={batch.castShadow} receiveShadow={batch.receiveShadow} raycast={noRaycast}>
            <Toon color="#ffffff" vertexColors />
          </mesh>
        ))}
      </group>

      {/* Seesaw Fulcrum Pivot Cylinder */}
      <mesh position={[-14, FLOOR_Y + 0.93, -6]} rotation={[0, 0, Math.PI / 2]} raycast={noRaycast}>
        <cylinderGeometry args={[0.12, 0.12, 1.3, 12]} />
        <Toon color={ART_STYLE.palette.ink} />
      </mesh>

      {/* SECTOR C: OPEN GRAVITY BALL HOPPER & ROLLER CHUTE [-12, FLOOR_Y + 2.5, 12] */}
      <GravityHopper position={[-12, FLOOR_Y + 2.5, 12]} />

      {/* Yellow Chevron Staging Pad Border Stripe */}
      <mesh position={[12, FLOOR_Y + 0.045, 12]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <planeGeometry args={[5.0, 0.25]} />
        <Toon color={ART_STYLE.palette.mustard} />
      </mesh>

      {/* Open aquarium tank with a solid base (in staticShellBatches) and clear side panels. */}
      <mesh name="aquarium-frame" geometry={AQUARIUM_FRAME_GEOMETRY} castShadow receiveShadow raycast={noRaycast}>
        <Toon color={ART_STYLE.palette.metal} />
      </mesh>
      <mesh name="aquarium-glass" geometry={TANK_WALL_GEOMETRY} raycast={noRaycast}>
        <meshLambertMaterial color="#b8e1de" transparent opacity={0.24} depthWrite={false} />
      </mesh>
      <mesh name="aquarium-rim" geometry={TANK_RIM_GEOMETRY} castShadow receiveShadow raycast={noRaycast}>
        <Toon color={ART_STYLE.palette.metal} />
      </mesh>
      {/* Luminous Subsurface Water Mass */}
      <mesh position={[TANK.center[0], waterLayout.fillCenterY, TANK.center[2]]} raycast={noRaycast}>
        <boxGeometry args={waterLayout.fillSize} />
        <meshLambertMaterial
          color="#0d9488"
          transparent
          opacity={0.38}
          depthWrite={false}
        />
      </mesh>
      <WaterCaustics position={tuple3(TANK.center[0], TANK.bottomY + 0.018, TANK.center[2])} size={waterLayout.surfaceSize} />
      <WaterSurface position={tuple3(TANK.center[0], waterLayout.surfaceY, TANK.center[2])} size={waterLayout.surfaceSize} />
    </>
  );
});
