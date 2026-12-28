import { useFrame } from '@react-three/fiber';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import {
  portalExitClipPlane3D,
  portalTransformMatrix3D,
  type PortalPlane4,
} from '@series-inc/rundot-syncplay/physics/3d';
import { makeDemoMaterialParams, makeDemoPalette } from 'voxel-kit';
import { ART_STYLE, type PaletteKey } from './style/artStyle';
import { BuggyWheels } from './BuggyWheels';
import { HEAT, VOXEL_SIZE } from '../sim/constants';
import { rotate, type Vec3 } from '../sim/math';
import { PROP_COLOR, type PropColor } from '../sim/props';
import type { YardBody } from '../sim/state';
import {
  InstancedVoxelVolumeRenderer,
  voxelBytesEqual,
  voxelContentKey,
  VoxelVolumeRenderer,
  type InstancedVoxelVolumeRendererProps,
  type VoxelPortalCopy,
} from './VoxelVolumeRenderer';
import type { RenderPose, YardRender } from './presentation';
import type { WorldOcclusionRuntime } from './OcclusionUpdater';
import { COLD_AGE, heatAge, heatedBodies, heatGlow, heatOfBody, type BodyHeatLook } from './heatLook';
import { RETURNS_PAIR } from '../sim/returns';
import { portalEndClipPlane } from './portalScene';
import { CRATE_APPEARANCE } from './crateAppearance';
import { crateTone } from '../sim/crateArt';
import { instancedShippingCrateIds, isCrateArtPiece } from './ShippingCrates';
import { useReducedMotionRef } from './reducedMotion';
import { ROAD_WORKER_LABEL, ROAD_WORKER_PARTS } from '../sim/roadWorker';
import { RoadWorkerBot, ROAD_WORKER_COLORS, roadWorkerLook } from './avatars/RoadWorkerBot';

/** Heat lights: a fixed pool, so a new scorch never changes the light count (and recompiles shaders). */
const HEAT_LIGHTS = 3;
const HEAT_LIGHT_PEAK = 9;

const palette = makeDemoPalette();
const materialParams = makeDemoMaterialParams();
/** Prop and buggy palette band (sim/props.ts PROP_COLOR) to art colors. */
const PROP_ART: Record<PropColor, PaletteKey> = {
  orange: 'signalOrange', orangeShade: 'orangeShade', white: 'concreteLit', grey: 'concreteShade', teal: 'teal',
  mustard: 'mustard', rust: 'rust', ink: 'ink', spark: 'spark', glow: 'glow', metal: 'metal', red: 'dangerRed',
  burnt: 'burnt',
};
for (const [name, code] of Object.entries(PROP_COLOR) as [PropColor, number][]) {
  const color = new THREE.Color(ART_STYLE.palette[PROP_ART[name]]).convertLinearToSRGB();
  const offset = code * 4;
  palette.set([Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255), 255], offset);
  // Only the lens colors (spark, glow) emit light. Ink stays matte.
  const emissive = name === 'spark' || name === 'glow' ? 60 : 0;
  materialParams.set([190, name === 'ink' ? 20 : 70, emissive, 40], offset);
}
for (const part of ROAD_WORKER_PARTS) {
  const color = new THREE.Color(ROAD_WORKER_COLORS[part.finish]).convertLinearToSRGB();
  palette.set([Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255), 255], part.code * 4);
  materialParams.set([190, part.finish === 'ink' ? 20 : 70, 0, 40], part.code * 4);
}
/** The palette with the crate wood slot set to one stain. */
function cratePaletteWith(stain: string): typeof palette {
  const colors = palette.slice();
  const wood = new THREE.Color(stain).convertLinearToSRGB();
  colors.set([Math.round(wood.r * 255), Math.round(wood.g * 255), Math.round(wood.b * 255), 255], 2 * 4);
  return colors;
}
const lightCratePalette = cratePaletteWith(CRATE_APPEARANCE.wood);
const darkCratePalette = cratePaletteWith(CRATE_APPEARANCE.darkWood);
/** The palette for a body. A storage body keeps its crate tone, also after a cut. */
export function bodyPalette(body: YardBody): typeof palette {
  if (!body.storageBay) return palette;
  return crateTone(body.crateFaces) === 'dark' ? darkCratePalette : lightCratePalette;
}
// Scorch voxels (SCORCH_MATERIAL) take their color and glow from the heat age in the shader.
const VoxelBody = memo(function VoxelBody({ body, renderRef, worldOcclusion, reducedMotion, frameRegistry }: {
  body: YardBody;
  renderRef: MutableRefObject<YardRender | null>;
  worldOcclusion: WorldOcclusionRuntime;
  reducedMotion: { readonly current: boolean };
  frameRegistry: Set<(elapsed: number) => void>;
}) {
  const group = useRef<THREE.Group>(null);
  const copiedWheels = useRef<THREE.Group>(null);
  const volumeSyncRef = useRef<(() => void) | null>(null);
  const lastPoseRef = useRef<RenderPose | undefined>(undefined);
  const heatRef = useRef<BodyHeatLook>({ age: COLD_AGE, at: [0, 0, 0] });
  const gravityRef = useRef({ held: false, time: 0 });
  const portalClipRef = useRef<PortalPlane4 | null>(null);
  const wheelCopyClipRef = useRef<PortalPlane4 | null>(null);
  const portalCopyRef = useRef<VoxelPortalCopy | null>(null);
  const workerLook = useMemo(() => body.label === ROAD_WORKER_LABEL ? roadWorkerLook(body) : null,
    [body.label, body.voxels, body.dims.x, body.dims.y, body.dims.z]);

  const syncGroupPose = (syncWorldMatrix: boolean) => {
    const pose = renderRef.current?.poses.get(body.id);
    if (!pose || !group.current) return false;
    // Wait for React to commit matching cropped dims before moving the group to a re-centered pose.
    if (pose.dims && (pose.dims.x !== body.dims.x || pose.dims.y !== body.dims.y || pose.dims.z !== body.dims.z)) {
      return false;
    }
    if (pose !== lastPoseRef.current) {
      lastPoseRef.current = pose;
      group.current.position.set(pose.position[0], pose.position[1], pose.position[2]);
      group.current.quaternion.set(pose.rotation[0], pose.rotation[1], pose.rotation[2], pose.rotation[3]);
      group.current.updateMatrix();
      if (syncWorldMatrix) group.current.updateWorldMatrix(true, true);
    }
    return true;
  };

  // Position newly spawned fragments and re-centered fractured bodies atomically with their voxel dims.
  useLayoutEffect(() => {
    syncGroupPose(true);
  }, [body.id, body.dims.x, body.dims.y, body.dims.z]);

  const tickBody = (elapsed: number) => {
    const render = renderRef.current;
    let held = false;
    if (render) {
      for (let i = 0; i < render.players.length; i += 1) {
        const player = render.players[i]!;
        if (player.grabbing === body.id && !player.ridingVehicle) { held = true; break; }
      }
    }
    gravityRef.current.held = held;
    gravityRef.current.time = held && !reducedMotion.current ? elapsed : 0;
    const heat = render ? heatOfBody(render.bodies, body.id) : null;
    heatRef.current.age = render ? heatAge(render.frame, heat) : COLD_AGE;
    if (heat) heatRef.current.at = [heat.at[0], heat.at[1], heat.at[2]];

    const straddlers = render?.portalStraddlers;
    const straddler = straddlers && straddlers.length > 0
      ? straddlers.find((entry) => entry.bodyId === body.id && entry.pairId === RETURNS_PAIR.id)
      : undefined;
    const portalCopy = straddler ? PORTAL_PIECES.copy[straddler.end] : null;
    portalClipRef.current = straddler ? PORTAL_PIECES.entryClip[straddler.end] : null;
    portalCopyRef.current = portalCopy;
    wheelCopyClipRef.current = portalCopy?.clipPlane ?? null;

    if (syncGroupPose(false) && group.current && copiedWheels.current) {
      const showCopied = Boolean(portalCopy && body.id === 'vehicle-chassis');
      copiedWheels.current.visible = showCopied;
      if (showCopied && portalCopy) {
        group.current.updateWorldMatrix(true, false);
        copiedWheels.current.matrix.copy(group.current.matrixWorld).invert()
          .multiply(portalCopy.transform)
          .multiply(group.current.matrixWorld);
      }
    }
    volumeSyncRef.current?.();
  };
  const tickBodyRef = useRef(tickBody);
  tickBodyRef.current = tickBody;

  useLayoutEffect(() => {
    const runner = (elapsed: number) => tickBodyRef.current(elapsed);
    frameRegistry.add(runner);
    return () => { frameRegistry.delete(runner); };
  }, [frameRegistry]);

  return (
    <group ref={group} name={`voxel-body-${body.id}`}>
      {body.id === 'vehicle-chassis' && <BuggyWheels renderRef={renderRef} clipPlaneRef={portalClipRef} />}
      {body.id === 'vehicle-chassis' && (
        <group ref={copiedWheels} matrixAutoUpdate={false} visible={false}>
          <BuggyWheels renderRef={renderRef} clipPlaneRef={wheelCopyClipRef} />
        </group>
      )}
      {workerLook && <RoadWorkerBot parts={workerLook.parts} gravityRef={gravityRef} portalClipRef={portalClipRef} portalCopyRef={portalCopyRef} />}
      {(!workerLook || workerLook.hasVoxels) && <VoxelVolumeRenderer
        dims={body.dims}
        voxels={workerLook?.voxels ?? body.voxels}
        palette={bodyPalette(body)}
        materialParams={materialParams}
        voxelSize={VOXEL_SIZE}
        heatRef={heatRef}
        gravityRef={gravityRef}
        worldOcclusion={worldOcclusion}
        portalClipRef={portalClipRef}
        portalCopyRef={portalCopyRef}
        syncRef={volumeSyncRef}
      />}
    </group>
  );
}, (prev, next) =>
  prev.body.id === next.body.id
  && prev.body.voxels === next.body.voxels
  && prev.body.dims.x === next.body.dims.x
  && prev.body.dims.y === next.body.dims.y
  && prev.body.dims.z === next.body.dims.z
  && prev.body.crateFaces === next.body.crateFaces
  && prev.body.label === next.body.label
  && prev.renderRef === next.renderRef
  && prev.worldOcclusion === next.worldOcclusion
  && prev.reducedMotion === next.reducedMotion
  && prev.frameRegistry === next.frameRegistry,
);

/** Body-local position of a voxel-space point (voxel centers, as the collider and the volume use). */
function voxelToLocal(at: Vec3, dims: YardBody['dims']): Vec3 {
  return [(at[0] - (dims.x - 1) * 0.5) * VOXEL_SIZE, (at[1] - (dims.y - 1) * 0.5) * VOXEL_SIZE, (at[2] - (dims.z - 1) * 0.5) * VOXEL_SIZE];
}

/** Red light at the freshest scorches while they glow (heatLook.ts heatGlow). */
function HeatLights({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const lights = useRef<(THREE.PointLight | null)[]>([]);

  useFrame(() => {
    const render = renderRef.current;
    const heated = render ? heatedBodies(render.bodies) : null;
    if (!render || !heated || heated.length === 0) {
      for (let index = 0; index < HEAT_LIGHTS; index += 1) {
        const light = lights.current[index];
        if (light && light.intensity !== 0) light.intensity = 0;
      }
      return;
    }
    const glowing = heated
      .map((body) => ({ body, age: heatAge(render.frame, body.heat) }))
      .filter((entry) => entry.age < HEAT.glowSeconds)
      .sort((a, b) => a.age - b.age);
    for (let index = 0; index < HEAT_LIGHTS; index += 1) {
      const light = lights.current[index];
      if (!light) continue;
      const entry = glowing[index];
      const pose = entry ? render.poses.get(entry.body.id) : undefined;
      if (!entry || !pose) {
        light.intensity = 0;
        continue;
      }
      const offset = rotate(voxelToLocal(entry.body.heat!.at, entry.body.dims), pose.rotation);
      light.position.set(pose.position[0] + offset[0], pose.position[1] + offset[1], pose.position[2] + offset[2]);
      light.intensity = HEAT_LIGHT_PEAK * heatGlow(entry.age);
    }
  });

  return (
    <>
      {Array.from({ length: HEAT_LIGHTS }, (_, index) => (
        <pointLight key={index} ref={(light) => { lights.current[index] = light; }} intensity={0} distance={3.5} decay={1.8} color="#ff3b14" />
      ))}
    </>
  );
}

const PORTAL_PIECES = (() => {
  const ends = ['A', 'B'] as const;
  const entryClip: Record<(typeof ends)[number], PortalPlane4> = {
    A: portalEndClipPlane('A'),
    B: portalEndClipPlane('B'),
  };
  const copy: Record<(typeof ends)[number], VoxelPortalCopy> = {} as Record<(typeof ends)[number], VoxelPortalCopy>;
  for (const end of ends) {
    const exitPlane = portalExitClipPlane3D(RETURNS_PAIR, end);
    copy[end] = {
      transform: new THREE.Matrix4().fromArray(portalTransformMatrix3D(RETURNS_PAIR, end)),
      clipPlane: exitPlane,
    };
  }
  return { copy, entryClip };
})();

function paletteTag(body: YardBody): string {
  if (!body.storageBay) return 'base';
  return crateTone(body.crateFaces) === 'dark' ? 'dark' : 'light';
}

/** Bodies that keep dedicated scene nodes (wheels, robot skin, or direct E2E scene lookups). */
function needsDedicatedBodyNode(body: YardBody): boolean {
  return body.id === 'vehicle-chassis'
    || body.id === 'lava-hand'
    || body.label === ROAD_WORKER_LABEL;
}

interface VoxelInstanceGroupSpec {
  readonly key: string;
  readonly sample: YardBody;
  readonly bodies: readonly YardBody[];
}

const InstancedVoxelGroup = memo(function InstancedVoxelGroup({
  group,
  renderRef,
  worldOcclusion,
  reducedMotion,
  frameRegistry,
}: {
  group: VoxelInstanceGroupSpec;
  renderRef: MutableRefObject<YardRender | null>;
  worldOcclusion: WorldOcclusionRuntime;
  reducedMotion: { readonly current: boolean };
  frameRegistry: Set<(elapsed: number) => void>;
}) {
  const lastPoses = useRef<(RenderPose | undefined)[]>([]);
  const lastDynamic = useRef(true);
  const bodies = group.bodies;
  const bodyIdsKey = bodies.map((b) => b.id).join(',');

  // Force a fresh upload whenever the membership changes.
  useLayoutEffect(() => {
    lastPoses.current = new Array(bodies.length);
    lastDynamic.current = true;
  }, [bodyIdsKey, bodies.length]);

  const fillFrame = useCallback<InstancedVoxelVolumeRendererProps['fillFrame']>((write, clockElapsed) => {
    const render = renderRef.current;
    if (!render) return -1;

    const prevPoses = lastPoses.current;
    let dirty = lastDynamic.current || prevPoses.length !== bodies.length;
    let hasDynamic = false;

    for (let i = 0; i < bodies.length; i += 1) {
      const body = bodies[i]!;
      const pose = render.poses.get(body.id);
      if (pose !== prevPoses[i]) dirty = true;
      if (heatOfBody(render.bodies, body.id)) hasDynamic = true;
    }
    if (!hasDynamic) {
      for (let i = 0; i < render.players.length; i += 1) {
        const player = render.players[i]!;
        if (!player.grabbing || player.ridingVehicle) continue;
        for (let j = 0; j < bodies.length; j += 1) {
          if (bodies[j]!.id === player.grabbing) { hasDynamic = true; break; }
        }
        if (hasDynamic) break;
      }
    }
    const straddlers = render.portalStraddlers;
    if (!hasDynamic && straddlers && straddlers.length > 0) {
      for (let s = 0; s < straddlers.length; s += 1) {
        if (straddlers[s]!.pairId !== RETURNS_PAIR.id) continue;
        const sid = straddlers[s]!.bodyId;
        for (let j = 0; j < bodies.length; j += 1) {
          if (bodies[j]!.id === sid) { hasDynamic = true; break; }
        }
        if (hasDynamic) break;
      }
    }

    if (!dirty && !hasDynamic) return -1;
    lastDynamic.current = hasDynamic;

    let slot = 0;
    for (let i = 0; i < bodies.length; i += 1) {
      const body = bodies[i]!;
      const pose = render.poses.get(body.id);
      prevPoses[i] = pose;
      if (!pose) continue;
      if (pose.dims && (pose.dims.x !== body.dims.x || pose.dims.y !== body.dims.y || pose.dims.z !== body.dims.z)) {
        continue;
      }

      let held = 0;
      for (let p = 0; p < render.players.length; p += 1) {
        const player = render.players[p]!;
        if (player.grabbing === body.id && !player.ridingVehicle) { held = 1; break; }
      }
      const gTime = held && !reducedMotion.current ? clockElapsed : 0;
      const heat = heatOfBody(render.bodies, body.id);
      const hAge = heatAge(render.frame, heat);
      const hX = heat ? heat.at[0] : 0;
      const hY = heat ? heat.at[1] : 0;
      const hZ = heat ? heat.at[2] : 0;

      const straddler = straddlers && straddlers.length > 0
        ? straddlers.find((entry) => entry.bodyId === body.id && entry.pairId === RETURNS_PAIR.id)
        : undefined;
      const entryClip = straddler ? PORTAL_PIECES.entryClip[straddler.end] : null;
      const portalCopy = straddler ? PORTAL_PIECES.copy[straddler.end] : null;

      write(slot, pose.position, pose.rotation, hX, hY, hZ, hAge, held, gTime, entryClip, null);
      slot += 1;

      if (portalCopy) {
        write(slot, pose.position, pose.rotation, hX, hY, hZ, hAge, held, gTime, portalCopy.clipPlane, portalCopy.transform);
        slot += 1;
      }
    }
    return slot;
  }, [bodies, reducedMotion, renderRef]);

  return (
    <InstancedVoxelVolumeRenderer
      dims={group.sample.dims}
      voxels={group.sample.voxels}
      palette={bodyPalette(group.sample)}
      materialParams={materialParams}
      voxelSize={VOXEL_SIZE}
      capacity={bodies.length * 2}
      worldOcclusion={worldOcclusion}
      frameRegistry={frameRegistry}
      fillFrame={fillFrame}
    />
  );
});

export const VoxelBodies = memo(function VoxelBodies({ bodies, renderRef, worldOcclusion }: {
  bodies: readonly YardBody[];
  renderRef: MutableRefObject<YardRender | null>;
  worldOcclusion: WorldOcclusionRuntime;
}) {
  const crateIds = useMemo(() => instancedShippingCrateIds(bodies), [bodies]);
  const reducedMotion = useReducedMotionRef();
  const frameRegistry = useMemo(() => new Set<(elapsed: number) => void>(), []);

  // Single centralized useFrame coordinator for all single + instanced voxel bodies.
  useFrame(({ clock }) => {
    const elapsed = clock.elapsedTime;
    for (const tick of frameRegistry) tick(elapsed);
  });

  const { singles, instancedGroups } = useMemo(() => {
    const singles: YardBody[] = [];
    const buckets = new Map<string, YardBody[][]>();
    for (const body of bodies) {
      if (crateIds.has(body.id) || isCrateArtPiece(body)) continue;
      if (needsDedicatedBodyNode(body)) {
        singles.push(body);
        continue;
      }
      const key = `${voxelContentKey(body.voxels, body.dims)}|${paletteTag(body)}`;
      let list = buckets.get(key);
      if (!list) {
        list = [[body]];
        buckets.set(key, list);
      } else {
        // Verify exact byte equality in case of hash collision.
        let matched = false;
        for (const group of list) {
          if (voxelBytesEqual(group[0]!.voxels, body.voxels)) {
            group.push(body);
            matched = true;
            break;
          }
        }
        if (!matched) list.push([body]);
      }
    }

    const instancedGroups: VoxelInstanceGroupSpec[] = [];
    for (const [baseKey, subGroups] of buckets) {
      subGroups.forEach((groupBodies, subIndex) => {
        if (groupBodies.length >= 2) {
          instancedGroups.push({
            key: subIndex === 0 ? baseKey : `${baseKey}#${subIndex}`,
            sample: groupBodies[0]!,
            bodies: groupBodies,
          });
        } else {
          singles.push(groupBodies[0]!);
        }
      });
    }
    return { singles, instancedGroups };
  }, [bodies, crateIds]);

  return (
    <>
      <HeatLights renderRef={renderRef} />
      {instancedGroups.map((group) => (
        <InstancedVoxelGroup
          key={group.key}
          group={group}
          renderRef={renderRef}
          worldOcclusion={worldOcclusion}
          reducedMotion={reducedMotion}
          frameRegistry={frameRegistry}
        />
      ))}
      {singles.map((body) => (
        <VoxelBody
          key={body.id}
          body={body}
          renderRef={renderRef}
          worldOcclusion={worldOcclusion}
          reducedMotion={reducedMotion}
          frameRegistry={frameRegistry}
        />
      ))}
    </>
  );
});
