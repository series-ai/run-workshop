import { beginPhase, endPhase, perfCount } from '../perf/recorder';
import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { portalExitClipPlane3D, portalTransformMatrix3D, type PortalRenderEndName } from '@series-inc/rundot-syncplay/physics/3d';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VOXEL_SIZE } from '../sim/constants';
import { CRATE_BREAK } from '../sim/crateBreak';
import { crateArtGeometry, type CrateArtCells } from './crateArtMesh';
import { CratePieceBatcher } from './cratePieceBatch';
import { crateTone, toneOfFaces } from '../sim/crateArt';
import { isCrateSplinter, voxelStats } from '../sim/physics';
import type { CrateArrow, CrateFace, YardBody } from '../sim/state';
import type { RenderPose, YardRender } from './presentation';
import { ART_STYLE } from './style/artStyle';
import { getToonGradientMap } from './style/toonMaterial';
import { CRATE_APPEARANCE } from './crateAppearance';
import { COLD_AGE, HEAT_GLSL, heatAge, heatOfBody } from './heatLook';
import { RETURNS_PAIR } from '../sim/returns';
import { isStorageCrateFused, STORAGE_CRATE_INDEX_BY_ID, STORAGE_CRATE_SPAWNS } from '../sim/storageStack';
import { portalEndClipPlane } from './portalScene';
import { createGravitySurfaceUniforms, createGravityToonMaterial, type GravitySurfaceUniforms } from './gravitySurface';
import { isMobileDevice } from './DynamicDpr';
import { useReducedMotionRef } from './reducedMotion';

const CRATE_VOXELS = 12;
const MAX_INSTANCED_CRATES = 512;
const CRATE_SIZE = CRATE_VOXELS * VOXEL_SIZE;
const CRATE_BODY_SIZE = CRATE_SIZE - 0.016;
const FRAME_WIDTH = 0.064;
/** One atlas cell is this many pixels square. */
const CELL_PX = 512;
/** Cells are inset this far from their UV edges on both axes, so that mip levels do not bleed a neighbour in. */
const CELL_INSET_PX = 16;
const noRaycast = () => null;

/** The look of one face. Each cell of the crate atlas draws one look. */
export type CrateCell = 'plain-light' | 'dark' | `light-${CrateArrow}`;
/** The cells that one crate shows: its east and south faces, and its plain faces. */
export interface CrateSkin {
  readonly east: CrateCell;
  readonly south: CrateCell;
  readonly rest: CrateCell;
  /** The frame follows the face that carries the art: the south face on the front row. */
  readonly frame: 'light' | 'dark';
}
type SkinShape = Pick<CrateSkin, 'east' | 'south' | 'rest'>;

interface BoardColors { readonly wood: string; readonly grain: string; readonly seam: string; readonly frame: string }
/** Arrow rotation in radians, clockwise from up. */
interface CrateMarking { readonly turn: number }
interface CellStyle { readonly boards: BoardColors; readonly marking?: CrateMarking }

const LIGHT_BOARDS: BoardColors = {
  wood: CRATE_APPEARANCE.wood, grain: CRATE_APPEARANCE.grain, seam: CRATE_APPEARANCE.seam, frame: CRATE_APPEARANCE.frame,
};
const DARK_BOARDS: BoardColors = {
  wood: CRATE_APPEARANCE.darkWood, grain: CRATE_APPEARANCE.darkGrain, seam: CRATE_APPEARANCE.darkSeam, frame: CRATE_APPEARANCE.darkFrame,
};
/** One style per cell. A cell without a marking reads as plain boards. */
const CELL_STYLE: Record<CrateCell, CellStyle> = {
  'plain-light': { boards: LIGHT_BOARDS },
  dark: { boards: DARK_BOARDS },
  'light-up': { boards: LIGHT_BOARDS, marking: { turn: 0 } },
  'light-left': { boards: LIGHT_BOARDS, marking: { turn: -Math.PI / 2 } },
  'light-right': { boards: LIGHT_BOARDS, marking: { turn: Math.PI / 2 } },
};
/** The atlas order. The position of a cell here is its place in the texture. */
const CRATE_CELLS = ['plain-light', 'dark', 'light-up', 'light-left', 'light-right'] as const;
/** Fails to compile when a cell has no place in the atlas. */
const ATLAS_HOLDS_EVERY_CELL: [Exclude<CrateCell, (typeof CRATE_CELLS)[number]>] extends [never] ? true : false = true;
void ATLAS_HOLDS_EVERY_CELL;
/** The V range of a cell, inset on the same terms as the U range, so that the art keeps its proportions. */
const CELL_V_RANGE: readonly [number, number] = [CELL_INSET_PX / CELL_PX, 1 - CELL_INSET_PX / CELL_PX];

/** True only for a whole, solid 12-cubed shipping crate. */
export function isIntactShippingCrate(body: YardBody): boolean {
  if (body.renderModel !== 'shipping-crate') return false;
  if (body.dims.x !== CRATE_VOXELS || body.dims.y !== CRATE_VOXELS || body.dims.z !== CRATE_VOXELS) return false;
  const volume = CRATE_VOXELS ** 3;
  return body.voxels.length === volume && voxelStats(body.voxels, body.dims).occupiedCount === volume;
}

/** The cell that draws one visible face. */
function cellOf(face: CrateFace): CrateCell {
  return face.tone === 'dark' ? 'dark' : `light-${face.arrow}`;
}

/** The cells of one storage crate. Its plain faces follow the crate tone. */
export function crateSkin(body: YardBody): CrateSkin {
  const faces = body.crateFaces;
  if (!faces) throw new Error(`WRECK_YARD_CRATE_FACES_MISSING:${body.id}`);
  return {
    east: cellOf(faces.east),
    south: cellOf(faces.south),
    rest: crateTone(faces) === 'dark' ? 'dark' : 'plain-light',
    frame: faces.frame,
  };
}

/** Keep the GPU instance count bounded. Crates above this limit use the voxel renderer. */
export function instancedShippingCrateIds(bodies: readonly YardBody[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const body of bodies) {
    if (ids.size >= MAX_INSTANCED_CRATES) break;
    if (isIntactShippingCrate(body)) ids.add(body.id);
  }
  return ids;
}

/** The U range of one atlas cell. The range is inset so that neighbouring cells do not bleed in. */
export function cellUv(cell: CrateCell): readonly [number, number] {
  const index = CRATE_CELLS.indexOf(cell);
  if (index < 0) throw new Error(`WRECK_YARD_CRATE_CELL_MISSING:${cell}`);
  const width = CRATE_CELLS.length * CELL_PX;
  return [(index * CELL_PX + CELL_INSET_PX) / width, ((index + 1) * CELL_PX - CELL_INSET_PX) / width];
}

/** Draws one atlas cell at the origin of the context. */
function drawCrateCell(context: CanvasRenderingContext2D, { boards, marking }: CellStyle): void {
  context.fillStyle = boards.wood;
  context.fillRect(0, 0, CELL_PX, CELL_PX);
  context.fillStyle = boards.seam;
  // One seam between each pair of boards, on the voxel rows where a smashed face splits
  // (sim/crateBreak.ts). The canvas top is the top of the texture (V = 1).
  const boards6 = CRATE_VOXELS / CRATE_BREAK.boardVoxels;
  for (let board = 1; board < boards6; board += 1) {
    const v = CELL_V_RANGE[0] + (CELL_V_RANGE[1] - CELL_V_RANGE[0]) * board / boards6;
    context.fillRect(0, (1 - v) * CELL_PX - 1.5, CELL_PX, 3);
  }
  context.globalAlpha = 0.12;
  context.fillStyle = boards.grain;
  for (let y = 10; y < CELL_PX; y += 24) context.fillRect(0, y, CELL_PX, 2);
  context.globalAlpha = 1;

  context.strokeStyle = boards.frame;
  context.lineWidth = 12;
  context.strokeRect(13, 13, 486, 486);
  context.strokeStyle = boards.seam;
  context.lineWidth = 3;
  context.strokeRect(28, 28, 456, 456);

  if (!marking) return;
  context.fillStyle = CRATE_APPEARANCE.label;
  context.fillRect(46, 40, 420, 96);
  context.fillStyle = CRATE_APPEARANCE.fragile;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 58px Arial, sans-serif';
  context.fillText('FRAGILE', 256, 88, 396);

  // The arrow spans about 40% of the face height, with its caps. It turns about its own centre.
  context.save();
  context.translate(256, 250);
  context.rotate(marking.turn);
  context.translate(-256, -250);
  context.strokeStyle = CRATE_APPEARANCE.ink;
  context.lineWidth = 28;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(256, 340);
  context.lineTo(256, 160);
  context.lineTo(180, 236);
  context.moveTo(256, 160);
  context.lineTo(332, 236);
  context.stroke();
  context.restore();

  context.fillStyle = CRATE_APPEARANCE.ink;
  for (let index = 0; index < 15; index += 1) {
    const width = index % 3 === 0 ? 5 : 2;
    context.fillRect(106 + index * 20, 466, width, 10);
  }
}

/** One texture with every cell side by side. Each face picks its cell with its UVs. */
function crateAtlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = CELL_PX * CRATE_CELLS.length;
  canvas.height = CELL_PX;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('WRECK_YARD_CRATE_TEXTURE_CONTEXT');
  CRATE_CELLS.forEach((cell, index) => {
    context.save();
    context.translate(index * CELL_PX, 0);
    drawCrateCell(context, CELL_STYLE[cell]);
    context.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

interface CrateMaterials {
  readonly atlas: THREE.CanvasTexture;
  readonly body: THREE.MeshToonMaterial;
  /** Smashed pieces: the atlas, darkened per vertex on inside and broken faces. */
  readonly piece: THREE.MeshToonMaterial;
  readonly frame: Record<'light' | 'dark', THREE.MeshToonMaterial>;
}

function createCrateMaterials(): CrateMaterials {
  const atlas = crateAtlasTexture();
  return {
    atlas,
    body: new THREE.MeshToonMaterial({ color: '#ffffff', map: atlas, gradientMap: getToonGradientMap() }),
    piece: new THREE.MeshToonMaterial({ color: '#ffffff', map: atlas, vertexColors: true, gradientMap: getToonGradientMap() }),
    frame: {
      light: new THREE.MeshToonMaterial({ color: CRATE_APPEARANCE.frame, gradientMap: getToonGradientMap() }),
      dark: new THREE.MeshToonMaterial({ color: CRATE_APPEARANCE.darkFrame, gradientMap: getToonGradientMap() }),
    },
  };
}

function skinKey(skin: SkinShape): string {
  return `${skin.east}|${skin.south}|${skin.rest}`;
}

/**
 * The cell of one face, from its outward normal. The east and south faces carry
 * the art. Every other face takes the plain tone of the crate, so that a cut dark
 * crate keeps its tone on all faces.
 */
function cellOfNormal(skin: SkinShape, nx: number, nz: number): CrateCell {
  if (nx > 0.5) return skin.east;
  if (nz > 0.5) return skin.south;
  return skin.rest;
}

/** A copy of the box. Each face samples the cell that its normal selects. */
export function skinnedBox(base: THREE.BoxGeometry, skin: SkinShape): THREE.BufferGeometry {
  const geometry = base.clone();
  const uv = geometry.getAttribute('uv');
  const normal = geometry.getAttribute('normal');
  if (!(uv instanceof THREE.BufferAttribute) || !(normal instanceof THREE.BufferAttribute)) {
    throw new Error('WRECK_YARD_CRATE_BOX_ATTRIBUTES');
  }
  const [vStart, vEnd] = CELL_V_RANGE;
  for (let index = 0; index < uv.count; index += 1) {
    const cell = cellOfNormal(skin, normal.getX(index), normal.getZ(index));
    const [uStart, uEnd] = cellUv(cell);
    uv.setXY(index, uStart + (uEnd - uStart) * uv.getX(index), vStart + (vEnd - vStart) * uv.getY(index));
  }
  uv.needsUpdate = true;
  return geometry;
}

/** Builds one geometry for every skin that the cells allow, once at mount. The GPU uploads a geometry only when a batch draws it. */
function allSkinGeometries(base: THREE.BoxGeometry): Map<string, THREE.BufferGeometry> {
  const geometries = new Map<string, THREE.BufferGeometry>();
  for (const east of CRATE_CELLS) {
    for (const south of CRATE_CELLS) {
      // The plain faces follow the crate tone, by the same rule that crateSkin uses.
      const tone = toneOfFaces(east === 'dark' ? 'dark' : 'light', south === 'dark' ? 'dark' : 'light');
      const rest: CrateCell = tone === 'dark' ? 'dark' : 'plain-light';
      const skin = { east, south, rest };
      geometries.set(skinKey(skin), skinnedBox(base, skin));
    }
  }
  return geometries;
}

function crateFrameGeometry(): THREE.BufferGeometry {
  const half = CRATE_SIZE / 2;
  const inset = half - FRAME_WIDTH / 2;
  const parts: { size: readonly [number, number, number]; position: readonly [number, number, number] }[] = [];

  for (const x of [-inset, inset]) {
    for (const z of [-inset, inset]) parts.push({ size: [FRAME_WIDTH, CRATE_SIZE, FRAME_WIDTH], position: [x, 0, z] });
  }
  for (const y of [-inset, inset]) {
    for (const z of [-inset, inset]) parts.push({ size: [CRATE_SIZE, FRAME_WIDTH, FRAME_WIDTH], position: [0, y, z] });
    for (const x of [-inset, inset]) parts.push({ size: [FRAME_WIDTH, FRAME_WIDTH, CRATE_SIZE], position: [x, y, 0] });
  }
  for (const z of [-inset, inset]) parts.push({ size: [CRATE_SIZE * 0.88, FRAME_WIDTH * 0.52, FRAME_WIDTH * 0.28], position: [0, 0, z] });

  const geometries = parts.map(({ size, position }) => {
    const geometry = new THREE.BoxGeometry(...size);
    geometry.translate(...position);
    return geometry;
  });
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) throw new Error('WRECK_YARD_CRATE_FRAME_GEOMETRY');
  merged.computeBoundingSphere();
  return merged;
}

function crateTint(body: YardBody): THREE.Color {
  let hash = 2166136261;
  for (let index = 0; index < body.id.length; index += 1) {
    hash = Math.imul(hash ^ body.id.charCodeAt(index), 16777619);
  }
  const variation = (hash >>> 0) % 5;
  const base = 0xf2efeb;
  const shade = 1 - variation * 0.018;
  return new THREE.Color(base).multiplyScalar(shade);
}

export interface CrateGroup { readonly key: string; readonly skin: CrateSkin; readonly crates: readonly YardBody[] }

/** One batch per storage bay and skin. Each batch is two instanced meshes. */
export function groupCrates(crates: readonly YardBody[]): CrateGroup[] {
  const groups = new Map<string, { readonly key: string; readonly skin: CrateSkin; readonly crates: YardBody[] }>();
  for (const body of crates) {
    const skin = crateSkin(body);
    const bay = body.storageBay === 'returns' ? 'returns' : 'storage';
    const key = `${bay}|${skinKey(skin)}|${skin.frame}`;
    const group = groups.get(key) ?? { key, skin, crates: [] };
    group.crates.push(body);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Reuses each previous CrateGroup's `crates` array reference whenever its member IDs are unchanged,
 * so non-crate voxel edits (torch cuts on steel props, lava erosion, drum dents) never invalidate
 * CrateBatch instance caches or re-upload 400+ crate matrices.
 */
export function stabilizeCrateGroups(previous: readonly CrateGroup[], next: readonly CrateGroup[]): CrateGroup[] {
  if (previous.length === 0) return [...next];
  const prevByKey = new Map(previous.map((group) => [group.key, group]));
  return next.map((group) => {
    const prev = prevByKey.get(group.key);
    if (!prev || prev.crates.length !== group.crates.length) return group;
    for (let i = 0; i < prev.crates.length; i += 1) {
      if (prev.crates[i]!.id !== group.crates[i]!.id) return group;
    }
    return prev;
  });
}

/** Static spawn poses for untouched fused storage crates (reused by reference so fused crates do 0 matrix writes). */
const FUSED_STORAGE_POSES: ReadonlyMap<string, RenderPose> = new Map(
  STORAGE_CRATE_SPAWNS.map((spawn) => [
    spawn.body.id,
    Object.freeze({
      dims: spawn.body.dims,
      position: spawn.position,
      rotation: spawn.rotation,
    }),
  ]),
);

const STORAGE_CRATE_BODIES: readonly YardBody[] = Object.freeze(STORAGE_CRATE_SPAWNS.map((spawn) => spawn.body));
const INTACT_IDS_CACHE = new WeakMap<readonly YardBody[], ReadonlySet<string>>();

function cachedIntactCrateIds(bodies: readonly YardBody[]): ReadonlySet<string> {
  let ids = INTACT_IDS_CACHE.get(bodies);
  if (ids === undefined) {
    ids = instancedShippingCrateIds(bodies);
    INTACT_IDS_CACHE.set(bodies, ids);
  }
  return ids;
}

export const ShippingCrates = memo(function ShippingCrates({ bodies, renderRef }: {
  bodies: readonly YardBody[];
  renderRef: MutableRefObject<YardRender | null>;
}) {
  const boxGeometry = useMemo(() => new THREE.BoxGeometry(CRATE_BODY_SIZE, CRATE_BODY_SIZE, CRATE_BODY_SIZE), []);
  const frameGeometry = useMemo(crateFrameGeometry, []);
  const materials = useMemo(createCrateMaterials, []);
  const skinGeometries = useMemo(() => allSkinGeometries(boxGeometry), [boxGeometry]);
  const ids = useMemo(() => cachedIntactCrateIds(bodies), [bodies]);
  // Keep all 400 storage crates in stable InstancedMesh slots whether fused or detached so detaching,
  // smashing, or restacking never invalidates CrateBatch caches or flickers for a frame.
  const crates = useMemo(() => [
    ...STORAGE_CRATE_BODIES,
    ...bodies.filter((body) => ids.has(body.id) && !STORAGE_CRATE_INDEX_BY_ID.has(body.id)),
  ], [bodies, ids]);
  const previousGroupsRef = useRef<readonly CrateGroup[]>([]);
  const groups = useMemo(() => {
    const stabilized = stabilizeCrateGroups(previousGroupsRef.current, groupCrates(crates));
    previousGroupsRef.current = stabilized;
    return stabilized;
  }, [crates]);
  useEffect(() => () => {
    boxGeometry.dispose();
    frameGeometry.dispose();
    materials.atlas.dispose();
    materials.body.dispose();
    materials.piece.dispose();
    materials.frame.light.dispose();
    materials.frame.dark.dispose();
    for (const geometry of skinGeometries.values()) geometry.dispose();
  }, [boxGeometry, frameGeometry, materials, skinGeometries]);

  return (
    <group name="ShippingCrates">
      {groups.map((group) => {
        const geometry = skinGeometries.get(skinKey(group.skin));
        if (!geometry) throw new Error(`WRECK_YARD_CRATE_SKIN_MISSING:${skinKey(group.skin)}`);
        return <CrateBatch key={group.key} crates={group.crates} renderRef={renderRef}
          bodyGeometry={geometry} frameGeometry={frameGeometry} bodyMaterial={materials.body} frameMaterial={materials.frame[group.skin.frame]} />;
      })}
      <PortalCrateCopies crates={crates} renderRef={renderRef} skinGeometries={skinGeometries}
        frameGeometry={frameGeometry} materials={materials} />
      <CratePieces bodies={bodies} renderRef={renderRef} material={materials.piece} />
    </group>
  );
});

const CrateBatch = memo(function CrateBatch({ crates, renderRef, bodyGeometry, frameGeometry, bodyMaterial, frameMaterial }: {
  crates: readonly YardBody[];
  renderRef: MutableRefObject<YardRender | null>;
  bodyGeometry: THREE.BufferGeometry;
  frameGeometry: THREE.BufferGeometry;
  bodyMaterial: THREE.MeshToonMaterial;
  frameMaterial: THREE.MeshToonMaterial;
}) {
  const showFrames = !isMobileDevice();
  const reducedMotion = useReducedMotionRef();
  const gravity = useMemo(createGravitySurfaceUniforms, []);
  const heldMaterials = useMemo(() => ({
    body: createGravityToonMaterial(bodyMaterial, gravity),
    frame: showFrames ? createGravityToonMaterial(frameMaterial, gravity) : null,
  }), [bodyMaterial, frameMaterial, gravity, showFrames]);
  useEffect(() => () => {
    heldMaterials.body.dispose();
    heldMaterials.frame?.dispose();
  }, [heldMaterials]);
  const bodyMesh = useRef<THREE.InstancedMesh>(null);
  const frameMesh = useRef<THREE.InstancedMesh>(null);
  const transform = useMemo(() => new THREE.Object3D(), []);
  const crateIndexById = useMemo(() => new Map(crates.map((body, index) => [body.id, index])), [crates]);
  const previousRender = useMemo(() => ({ current: null as YardRender | null }), [crates]);
  const previousPoseRefs = useMemo(() => new Array<RenderPose | undefined>(MAX_INSTANCED_CRATES), [crates]);
  const previousHidden = useMemo(() => new Uint8Array(MAX_INSTANCED_CRATES).fill(2), [crates]);
  const previousPoses = useMemo(() => new Float64Array(MAX_INSTANCED_CRATES * 7).fill(NaN), [crates]);
  const previousMatrices = useMemo(() => new Float32Array(MAX_INSTANCED_CRATES * 16).fill(NaN), [crates]);

  useLayoutEffect(() => {
    if (!bodyMesh.current) return;
    crates.forEach((body, index) => {
      const color = crateTint(body);
      bodyMesh.current!.setColorAt(index, color);
      frameMesh.current?.setColorAt(index, color);
    });
    if (bodyMesh.current.instanceColor) bodyMesh.current.instanceColor.needsUpdate = true;
    if (frameMesh.current?.instanceColor) frameMesh.current.instanceColor.needsUpdate = true;
  }, [crates]);

  useFrame(({ clock }) => {
    const render = renderRef.current;
    gravity.uGravityTime.value = reducedMotion.current ? 0 : clock.elapsedTime;
    gravity.uGravityHeldIndices.value.set(-1, -1, -1, -1);
    let heldCount = 0;
    if (render) {
      for (let i = 0; i < render.players.length; i += 1) {
        const player = render.players[i]!;
        if (!player.grabbing || !render.poses.has(player.grabbing)) continue;
        const index = crateIndexById.get(player.grabbing);
        if (index !== undefined && heldCount < 4) gravity.uGravityHeldIndices.value.setComponent(heldCount++, index);
      }
    }
    const bodyInstances = bodyMesh.current;
    const frameInstances = frameMesh.current;
    if (!bodyInstances) return;

    const timing = beginPhase('crates.upload');
    bodyInstances.count = crates.length;
    if (frameInstances) frameInstances.count = crates.length;
    if (render && render === previousRender.current) {
      perfCount('crates.instanceWrites', 0);
      endPhase('crates.upload', timing);
      return;
    }
    previousRender.current = render;
    const straddlers = render?.portalStraddlers;
    const hasReturnsStraddlers = Boolean(straddlers?.length && straddlers.some((entry) => entry.pairId === RETURNS_PAIR.id));
    const renderIntactIds = render ? cachedIntactCrateIds(render.bodies) : null;
    const storageHeights = render?.attractions.storageHeights;
    const pending = render?.attractions.pendingStorageCrates;
    const pendingIndices = pending?.length ? new Set(pending) : undefined;
    let writes = 0;
    let firstChanged = crates.length;
    let lastChanged = -1;
    for (let index = 0; index < crates.length; index += 1) {
      const crate = crates[index]!;
      const crateId = crate.id;
      const pose = isStorageCrateFused(storageHeights, crateId)
        || pendingIndices?.has(STORAGE_CRATE_INDEX_BY_ID.get(crateId) ?? -1)
        ? FUSED_STORAGE_POSES.get(crateId)
        : (renderIntactIds?.has(crateId) ? render?.poses.get(crateId) : undefined);
      if (pose?.dims && (pose.dims.x !== crate.dims.x || pose.dims.y !== crate.dims.y || pose.dims.z !== crate.dims.z)) continue;
      const straddlingPortal = hasReturnsStraddlers && straddlers!.some((entry) => entry.bodyId === crateId && entry.pairId === RETURNS_PAIR.id);
      const hidden = !pose || straddlingPortal;
      const hiddenFlag = hidden ? 1 : 0;
      if (previousHidden[index] === hiddenFlag && (hidden || pose === previousPoseRefs[index])) continue;
      const poseOffset = index * 7;
      if (previousHidden[index] === hiddenFlag && !hidden
        && pose!.position[0] === previousPoses[poseOffset]
        && pose!.position[1] === previousPoses[poseOffset + 1]
        && pose!.position[2] === previousPoses[poseOffset + 2]
        && pose!.rotation[0] === previousPoses[poseOffset + 3]
        && pose!.rotation[1] === previousPoses[poseOffset + 4]
        && pose!.rotation[2] === previousPoses[poseOffset + 5]
        && pose!.rotation[3] === previousPoses[poseOffset + 6]) {
        previousPoseRefs[index] = pose;
        continue;
      }
      previousHidden[index] = hiddenFlag;
      previousPoseRefs[index] = hidden ? undefined : pose;
      if (pose) {
        previousPoses[poseOffset] = pose.position[0];
        previousPoses[poseOffset + 1] = pose.position[1];
        previousPoses[poseOffset + 2] = pose.position[2];
        previousPoses[poseOffset + 3] = pose.rotation[0];
        previousPoses[poseOffset + 4] = pose.rotation[1];
        previousPoses[poseOffset + 5] = pose.rotation[2];
        previousPoses[poseOffset + 6] = pose.rotation[3];
      }
      if (hidden) {
        transform.position.set(0, -1000, 0);
        transform.quaternion.identity();
        transform.scale.setScalar(0);
      } else {
        transform.position.set(pose.position[0], pose.position[1], pose.position[2]);
        transform.quaternion.set(pose.rotation[0], pose.rotation[1], pose.rotation[2], pose.rotation[3]);
        transform.scale.setScalar(1);
      }
      transform.updateMatrix();
      const offset = index * 16;
      const elements = transform.matrix.elements;
      let changed = false;
      for (let component = 0; component < 16; component += 1) {
        if (previousMatrices[offset + component] !== Math.fround(elements[component]!)) { changed = true; break; }
      }
      if (!changed) continue;
      previousMatrices.set(elements, offset);
      bodyInstances.setMatrixAt(index, transform.matrix);
      if (frameInstances) frameInstances.setMatrixAt(index, transform.matrix);
      firstChanged = Math.min(firstChanged, index);
      lastChanged = index;
      writes += frameInstances ? 2 : 1;
    }
    if (lastChanged >= 0) {
      const meshes = frameInstances ? [bodyInstances, frameInstances] : [bodyInstances];
      for (const mesh of meshes) {
        mesh.computeBoundingSphere();
        const pending = mesh.instanceMatrix.updateRanges[0];
        const start = Math.min(firstChanged * 16, pending?.start ?? Infinity);
        const end = Math.max((lastChanged + 1) * 16, pending ? pending.start + pending.count : -1);
        // Keep changes from frames where this batch was outside the view.
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(start, end - start);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    perfCount('crates.instanceWrites', writes);
    endPhase('crates.upload', timing);
  });

  return (
    <>
      <instancedMesh
        ref={bodyMesh}
        args={[bodyGeometry, heldMaterials.body, MAX_INSTANCED_CRATES]}
        count={crates.length}
        castShadow
        receiveShadow
        frustumCulled
        raycast={noRaycast}
      />
      {heldMaterials.frame ? (
        <instancedMesh
          ref={frameMesh}
          args={[frameGeometry, heldMaterials.frame, MAX_INSTANCED_CRATES]}
          count={crates.length}
          receiveShadow
          frustumCulled
          raycast={noRaycast}
        />
      ) : null}
    </>
  );
});

interface PortalCrateHalf {
  readonly group: THREE.Group;
  readonly plane: THREE.Plane;
  readonly materials: readonly THREE.MeshToonMaterial[];
}

interface PortalCrateCopy {
  readonly gravity: GravitySurfaceUniforms;
  readonly skin: string;
  readonly entry: PortalCrateHalf;
  readonly exit: PortalCrateHalf;
}

function createPortalCrateHalf(
  name: string,
  bodyGeometry: THREE.BufferGeometry,
  frameGeometry: THREE.BufferGeometry,
  materials: CrateMaterials,
  skin: CrateSkin,
  tint: THREE.Color,
  gravity: GravitySurfaceUniforms,
): PortalCrateHalf {
  const plane = new THREE.Plane();
  const bodyMaterial = createGravityToonMaterial(materials.body, gravity);
  const frameMaterial = createGravityToonMaterial(materials.frame[skin.frame], gravity);
  const group = new THREE.Group();
  group.name = name;
  for (const [geometry, material] of [[bodyGeometry, bodyMaterial], [frameGeometry, frameMaterial]] as const) {
    material.color.multiply(tint);
    material.clippingPlanes = [plane];
    material.clipShadows = true;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.raycast = noRaycast;
    group.add(mesh);
  }
  return { group, plane, materials: [bodyMaterial, frameMaterial] };
}

function disposePortalCrateCopy(copy: PortalCrateCopy): void {
  for (const half of [copy.entry, copy.exit]) {
    half.group.removeFromParent();
    for (const material of half.materials) material.dispose();
  }
}

/** Allocate copies only for active whole crates. Both halves share the batch geometry and atlas. */
function PortalCrateCopies({ crates, renderRef, skinGeometries, frameGeometry, materials }: {
  crates: readonly YardBody[];
  renderRef: MutableRefObject<YardRender | null>;
  skinGeometries: ReadonlyMap<string, THREE.BufferGeometry>;
  frameGeometry: THREE.BufferGeometry;
  materials: CrateMaterials;
}) {
  const reducedMotion = useReducedMotionRef();
  const root = useRef<THREE.Group>(null);
  const copies = useMemo(() => new Map<string, PortalCrateCopy>(), []);
  const crateById = useMemo(() => new Map(crates.map((body) => [body.id, body])), [crates]);
  const portalPieces = useMemo(() => {
    const pieces = new Map<PortalRenderEndName, { entry: THREE.Plane; exit: THREE.Plane; transform: THREE.Matrix4 }>();
    for (const end of ['A', 'B'] as const) {
      const entry = portalEndClipPlane(end);
      const exit = portalExitClipPlane3D(RETURNS_PAIR, end);
      pieces.set(end, {
        entry: new THREE.Plane(new THREE.Vector3(entry[0], entry[1], entry[2]), entry[3]),
        exit: new THREE.Plane(new THREE.Vector3(exit[0], exit[1], exit[2]), exit[3]),
        transform: new THREE.Matrix4().fromArray(portalTransformMatrix3D(RETURNS_PAIR, end)),
      });
    }
    return pieces;
  }, []);

  useEffect(() => () => {
    for (const copy of copies.values()) disposePortalCrateCopy(copy);
    copies.clear();
  }, [copies]);

  useFrame(({ clock }) => {
    const render = renderRef.current;
    if (!root.current) return;
    const straddlers = render?.portalStraddlers;
    if ((!straddlers || straddlers.length === 0) && copies.size === 0) return;
    const active = new Map((straddlers ?? [])
      .filter((entry) => entry.pairId === RETURNS_PAIR.id && crateById.has(entry.bodyId) && render?.poses.has(entry.bodyId))
      .map((entry) => [entry.bodyId, entry]));
    for (const [id, copy] of copies) {
      if (active.has(id)) continue;
      disposePortalCrateCopy(copy);
      copies.delete(id);
    }
    for (const [id, straddler] of active) {
      const body = crateById.get(id)!;
      const pose = render!.poses.get(id)!;
      const skin = crateSkin(body);
      const key = `${skinKey(skin)}|${skin.frame}`;
      let copy = copies.get(id);
      if (copy && copy.skin !== key) {
        disposePortalCrateCopy(copy);
        copies.delete(id);
        copy = undefined;
      }
      if (!copy) {
        const geometry = skinGeometries.get(skinKey(skin));
        if (!geometry) throw new Error(`WRECK_YARD_CRATE_SKIN_MISSING:${skinKey(skin)}`);
        const tint = crateTint(body);
        const gravity = createGravitySurfaceUniforms();
        copy = {
          gravity,
          skin: key,
          entry: createPortalCrateHalf(`crate-${id}-entry`, geometry, frameGeometry, materials, skin, tint, gravity),
          exit: createPortalCrateHalf(`crate-${id}-exit`, geometry, frameGeometry, materials, skin, tint, gravity),
        };
        copy.exit.group.matrixAutoUpdate = false;
        root.current.add(copy.entry.group, copy.exit.group);
        copies.set(id, copy);
      }
      copy.gravity.uGravityHeld.value = render!.players.some((player) => player.grabbing === id) ? 1 : 0;
      copy.gravity.uGravityTime.value = reducedMotion.current ? 0 : clock.elapsedTime;
      const pieces = portalPieces.get(straddler.end)!;
      copy.entry.plane.copy(pieces.entry);
      copy.exit.plane.copy(pieces.exit);
      copy.entry.group.position.fromArray(pose.position);
      copy.entry.group.quaternion.fromArray(pose.rotation);
      copy.entry.group.updateMatrix();
      copy.exit.group.matrix.copy(pieces.transform).multiply(copy.entry.group.matrix);
      copy.exit.group.matrixWorldNeedsUpdate = true;
    }
  });

  return <group ref={root} name="PortalCrateCopies" />;
}

/**
 * A broken or torched crate piece keeps its crate art (outside faces) and shaded plain
 * wood inside, while scorched and burnt voxels along torch cuts glow and cool in place.
 */
export function isCrateArtPiece(body: YardBody): boolean {
  return body.crateOrigin !== undefined && body.crateFaces !== undefined;
}

interface CrateHeatUniforms {
  readonly uHeatAge: THREE.IUniform<number>;
  readonly uHeatAt: THREE.IUniform<THREE.Vector3>;
  readonly uBurntColor: THREE.IUniform<THREE.Color>;
}

function createCrateHeatUniforms(): CrateHeatUniforms {
  return {
    uHeatAge: { value: COLD_AGE },
    uHeatAt: { value: new THREE.Vector3() },
    uBurntColor: { value: new THREE.Color(ART_STYLE.palette.burnt) },
  };
}

/** Toon piece material with gravity-gun glow plus live scorch/burnt torch-cut shading. */
function createCratePieceMaterial(
  baseMaterial: THREE.MeshToonMaterial,
  gravity: GravitySurfaceUniforms,
  heat: CrateHeatUniforms,
): THREE.MeshToonMaterial {
  const material = createGravityToonMaterial(baseMaterial, gravity);
  const gravityCompile = material.onBeforeCompile;
  const gravityKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    gravityCompile.call(material, shader, renderer);
    Object.assign(shader.uniforms, heat);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        attribute float aHeat;
        attribute vec3 aVoxelPos;
        varying float vCrateHeat;
        varying vec3 vCrateVoxelPos;
      `)
      .replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vCrateHeat = aHeat;
        vCrateVoxelPos = aVoxelPos;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        uniform float uHeatAge;
        uniform vec3 uHeatAt;
        uniform vec3 uBurntColor;
        varying float vCrateHeat;
        varying vec3 vCrateVoxelPos;
        ${HEAT_GLSL}
      `)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        float crateHeatCells = 0.0;
        float crateHeatAge = 0.0;
        if (vCrateHeat > 1.5) {
          diffuseColor.rgb = uBurntColor;
        } else if (vCrateHeat > 0.5) {
          crateHeatCells = distance(vCrateVoxelPos, uHeatAt);
          crateHeatAge = heatAgeAt(uHeatAge, crateHeatCells);
          diffuseColor.rgb = heatAlbedo(crateHeatAge, uBurntColor);
        }
      `)
      .replace('#include <opaque_fragment>', /* glsl */ `
        if (vCrateHeat > 0.5 && vCrateHeat < 1.5) {
          outgoingLight += heatEmission(crateHeatAge, crateHeatCells);
        }
        #include <opaque_fragment>
      `);
  };
  material.customProgramCacheKey = () => `${gravityKey}|crate-heat-v1`;
  return material;
}

/** The atlas ranges for a piece: each outside face takes the art that the whole crate shows there. */
function pieceCells(body: YardBody): CrateArtCells {
  const skin = crateSkin(body);
  return {
    outside: ({ axis, side }) => cellUv(side > 0 && axis === 0 ? skin.east : side > 0 && axis === 2 ? skin.south : skin.rest),
    inside: cellUv(skin.rest),
    v: CELL_V_RANGE,
  };
}

interface PortalPieceConfig {
  readonly entry: THREE.Plane;
  readonly exit: THREE.Plane;
  readonly transform: THREE.Matrix4;
}

interface PrivatePieceState {
  readonly gravity: GravitySurfaceUniforms;
  readonly heat: CrateHeatUniforms;
  readonly material: THREE.MeshToonMaterial;
  readonly entryPlane: THREE.Plane;
  readonly exitPlane: THREE.Plane;
  portalCopy: { readonly mesh: THREE.Mesh; readonly material: THREE.MeshToonMaterial } | null;
}

interface CratePieceRecord {
  body: YardBody;
  geometry: THREE.BufferGeometry;
  readonly mesh: THREE.Mesh;
  lastPose: RenderPose | undefined;
  stationaryRenders: number;
  privateState: PrivatePieceState | null;
}

const STATIONARY_RENDERS_TO_BATCH = 2;

function samePoseValues(a: RenderPose | undefined, b: RenderPose): boolean {
  if (a === b) return true;
  if (!a) return false;
  return a.teleportCounter === b.teleportCounter
    && a.position[0] === b.position[0]
    && a.position[1] === b.position[1]
    && a.position[2] === b.position[2]
    && a.rotation[0] === b.rotation[0]
    && a.rotation[1] === b.rotation[1]
    && a.rotation[2] === b.rotation[2]
    && a.rotation[3] === b.rotation[3];
}

function sameOrigin(
  a?: readonly [number, number, number],
  b?: readonly [number, number, number],
): boolean {
  return a === b || (a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
}

function pieceGeometryChanged(prev: YardBody, next: YardBody): boolean {
  return prev.voxels !== next.voxels
    || prev.dims.x !== next.dims.x
    || prev.dims.y !== next.dims.y
    || prev.dims.z !== next.dims.z
    || !sameOrigin(prev.crateOrigin, next.crateOrigin)
    || prev.crateFaces !== next.crateFaces
    || prev.crateShell !== next.crateShell;
}

/**
 * Single imperative owner for all broken crate art pieces.
 * Cold, unheld, non-portal pieces share one neutral MeshToonMaterial (with per-crate tint
 * baked into vertex colors), while held/heated/portal-straddling pieces lazily allocate and
 * dispose a private material only while in that active state.
 */
export class CratePieceStore {
  readonly sharedMaterial: THREE.MeshToonMaterial;
  readonly records = new Map<string, CratePieceRecord>();
  readonly batcher: CratePieceBatcher;
  private readonly root: THREE.Group;
  private readonly baseMaterial: THREE.MeshToonMaterial;
  private readonly portalPieces: ReadonlyMap<PortalRenderEndName, PortalPieceConfig>;
  private readonly warmupGeometry: THREE.BufferGeometry;
  private readonly warmupMesh: THREE.Mesh;
  private readonly heldIds = new Set<string>();
  private readonly straddlerById = new Map<string, PortalRenderEndName>();
  private lastTickRender: YardRender | null = null;
  private disposed = false;

  constructor(
    root: THREE.Group,
    baseMaterial: THREE.MeshToonMaterial,
    portalPieces: ReadonlyMap<PortalRenderEndName, PortalPieceConfig>,
  ) {
    this.root = root;
    this.baseMaterial = baseMaterial;
    this.portalPieces = portalPieces;

    const sharedGravity = createGravitySurfaceUniforms();
    const sharedHeat = createCrateHeatUniforms();
    this.sharedMaterial = createCratePieceMaterial(baseMaterial, sharedGravity, sharedHeat);
    this.sharedMaterial.clipShadows = true;
    this.batcher = new CratePieceBatcher(root, this.sharedMaterial);

    // Hidden warmup piece sharing the piece shader so warmSceneShaders compiles before the first smash/cut.
    this.warmupGeometry = crateArtGeometry(
      { x: 1, y: 1, z: 1 },
      new Uint8Array([2]),
      [0, 0, 0],
      VOXEL_SIZE,
      { outside: () => cellUv('plain-light'), inside: cellUv('plain-light'), v: CELL_V_RANGE },
    );
    this.warmupMesh = new THREE.Mesh(this.warmupGeometry, this.sharedMaterial);
    this.warmupMesh.name = 'crate-piece-shader-warmup';
    this.warmupMesh.visible = false;
    this.warmupMesh.castShadow = true;
    this.warmupMesh.receiveShadow = true;
    this.warmupMesh.raycast = noRaycast;
    this.root.add(this.warmupMesh);
  }

  private disposePortalCopy(state: PrivatePieceState): void {
    const copy = state.portalCopy;
    if (!copy) return;
    copy.mesh.removeFromParent();
    copy.material.dispose();
    state.portalCopy = null;
  }

  private releasePrivateState(record: CratePieceRecord): void {
    const state = record.privateState;
    if (!state) return;
    this.disposePortalCopy(state);
    if (record.mesh.material === state.material) record.mesh.material = this.sharedMaterial;
    state.material.dispose();
    record.privateState = null;
  }

  private disposeRecord(record: CratePieceRecord): void {
    this.batcher.remove(record.body.id);
    this.releasePrivateState(record);
    record.mesh.removeFromParent();
    record.geometry.dispose();
  }

  private ensurePrivateState(record: CratePieceRecord): PrivatePieceState {
    if (record.privateState) return record.privateState;
    const gravity = createGravitySurfaceUniforms();
    const heat = createCrateHeatUniforms();
    const material = createCratePieceMaterial(this.baseMaterial, gravity, heat);
    material.clipShadows = true;
    const state: PrivatePieceState = {
      gravity,
      heat,
      material,
      entryPlane: new THREE.Plane(),
      exitPlane: new THREE.Plane(),
      portalCopy: null,
    };
    record.privateState = state;
    record.mesh.material = material;
    return state;
  }

  syncBodies(pieces: readonly YardBody[], render: YardRender | null): void {
    if (this.disposed) return;
    const nextIds = new Set<string>();
    for (let i = 0; i < pieces.length; i += 1) {
      const body = pieces[i]!;
      nextIds.add(body.id);
      const existing = this.records.get(body.id);
      if (!existing) {
        const geometry = crateArtGeometry(body.dims, body.voxels, body.crateOrigin!, VOXEL_SIZE, pieceCells(body), crateTint(body));
        const mesh = new THREE.Mesh(geometry, this.sharedMaterial);
        mesh.name = `crate-piece-${body.id}`;
        mesh.castShadow = !isCrateSplinter(body);
        mesh.receiveShadow = true;
        mesh.raycast = noRaycast;
        mesh.visible = false;
        this.root.add(mesh);
        this.records.set(body.id, { body, geometry, mesh, lastPose: undefined, stationaryRenders: 0, privateState: null });
      } else if (pieceGeometryChanged(existing.body, body)) {
        this.batcher.remove(body.id);
        const geometry = crateArtGeometry(body.dims, body.voxels, body.crateOrigin!, VOXEL_SIZE, pieceCells(body), crateTint(body));
        existing.geometry.dispose();
        existing.geometry = geometry;
        existing.mesh.geometry = geometry;
        existing.mesh.castShadow = !isCrateSplinter(body);
        if (existing.privateState?.portalCopy) {
          existing.privateState.portalCopy.mesh.geometry = geometry;
          existing.privateState.portalCopy.mesh.castShadow = existing.mesh.castShadow;
        }
        existing.body = body;
        existing.lastPose = undefined;
        existing.stationaryRenders = 0;
      } else {
        existing.body = body;
      }
    }

    for (const [id, record] of this.records) {
      if (nextIds.has(id)) continue;
      this.disposeRecord(record);
      this.records.delete(id);
    }

    if (render && this.records.size > 0) this.tick(render, 0, false);
    else this.batcher.flush();
  }

  tick(render: YardRender | null, elapsed: number, reducedMotion: boolean): void {
    if (this.disposed) return;
    if (this.records.size === 0) {
      this.batcher.flush();
      return;
    }
    if (!render) {
      for (const [id, record] of this.records) {
        this.batcher.remove(id);
        record.mesh.visible = false;
        record.lastPose = undefined;
        record.stationaryRenders = 0;
        if (record.privateState?.portalCopy) record.privateState.portalCopy.mesh.visible = false;
      }
      this.lastTickRender = null;
      this.batcher.flush();
      return;
    }

    const advancedRender = render !== this.lastTickRender;
    this.lastTickRender = render;

    this.heldIds.clear();
    for (let i = 0; i < render.players.length; i += 1) {
      const grabbing = render.players[i]!.grabbing;
      if (grabbing) this.heldIds.add(grabbing);
    }
    this.straddlerById.clear();
    const straddlers = render.portalStraddlers;
    if (straddlers && straddlers.length > 0) {
      for (let i = 0; i < straddlers.length; i += 1) {
        const entry = straddlers[i]!;
        if (entry.pairId === RETURNS_PAIR.id) this.straddlerById.set(entry.bodyId, entry.end);
      }
    }

    for (const [id, record] of this.records) {
      const pose = render.poses.get(id);
      if (!pose) {
        this.batcher.remove(id);
        record.mesh.visible = false;
        record.lastPose = undefined;
        record.stationaryRenders = 0;
        if (record.privateState?.portalCopy) record.privateState.portalCopy.mesh.visible = false;
        continue;
      }
      if (pose.dims && (pose.dims.x !== record.body.dims.x || pose.dims.y !== record.body.dims.y || pose.dims.z !== record.body.dims.z)) {
        this.batcher.remove(id);
        record.mesh.visible = false;
        record.lastPose = undefined;
        record.stationaryRenders = 0;
        if (record.privateState?.portalCopy) record.privateState.portalCopy.mesh.visible = false;
        continue;
      }

      const unchangedPose = samePoseValues(record.lastPose, pose);
      if (!unchangedPose) {
        this.batcher.remove(id);
        record.lastPose = pose;
        record.stationaryRenders = 0;
        record.mesh.position.fromArray(pose.position);
        record.mesh.quaternion.fromArray(pose.rotation);
        record.mesh.updateMatrix();
      } else {
        record.lastPose = pose;
        if (advancedRender) record.stationaryRenders += 1;
      }

      const held = this.heldIds.has(id);
      const bodyHeat = heatOfBody(render.bodies, id);
      const straddlerEnd = this.straddlerById.get(id);
      const portal = straddlerEnd ? this.portalPieces.get(straddlerEnd) : undefined;

      if (held || bodyHeat !== null || portal !== undefined) {
        this.batcher.remove(id);
        record.stationaryRenders = 0;
        record.mesh.visible = true;
        const state = this.ensurePrivateState(record);
        if (record.mesh.material !== state.material) record.mesh.material = state.material;
        state.gravity.uGravityHeld.value = held ? 1 : 0;
        state.gravity.uGravityTime.value = held && !reducedMotion ? elapsed : 0;
        state.heat.uHeatAge.value = heatAge(render.frame, bodyHeat);
        if (bodyHeat) state.heat.uHeatAt.value.set(bodyHeat.at[0], bodyHeat.at[1], bodyHeat.at[2]);

        if (portal) {
          state.entryPlane.copy(portal.entry);
          state.exitPlane.copy(portal.exit);
          if (state.material.clippingPlanes?.length !== 1) state.material.clippingPlanes = [state.entryPlane];
          let copy = state.portalCopy;
          if (!copy) {
            const copyMaterial = createCratePieceMaterial(this.baseMaterial, state.gravity, state.heat);
            copyMaterial.clipShadows = true;
            copyMaterial.clippingPlanes = [state.exitPlane];
            const copyMesh = new THREE.Mesh(record.geometry, copyMaterial);
            copyMesh.name = `crate-piece-portal-${id}`;
            copyMesh.matrixAutoUpdate = false;
            copyMesh.castShadow = record.mesh.castShadow;
            copyMesh.receiveShadow = true;
            copyMesh.raycast = noRaycast;
            this.root.add(copyMesh);
            copy = { mesh: copyMesh, material: copyMaterial };
            state.portalCopy = copy;
          }
          copy.mesh.matrix.copy(portal.transform).multiply(record.mesh.matrix);
          copy.mesh.matrixWorldNeedsUpdate = true;
          copy.mesh.visible = true;
        } else {
          if (state.material.clippingPlanes?.length) state.material.clippingPlanes = [];
          this.disposePortalCopy(state);
        }
      } else {
        if (record.privateState) this.releasePrivateState(record);
        if (record.stationaryRenders >= STATIONARY_RENDERS_TO_BATCH) {
          const drawnByBatch = this.batcher.add({
            id,
            geometry: record.geometry,
            position: pose.position,
            rotation: pose.rotation,
            castShadow: record.mesh.castShadow,
          });
          record.mesh.visible = !drawnByBatch;
        } else {
          record.mesh.visible = true;
        }
      }
    }

    this.batcher.flush((hiddenIds) => {
      for (const hid of hiddenIds) {
        const record = this.records.get(hid);
        if (record) record.mesh.visible = false;
      }
    });
  }

  get privateMaterialCount(): number {
    let count = 0;
    for (const record of this.records.values()) {
      if (record.privateState) {
        count += 1;
        if (record.privateState.portalCopy) count += 1;
      }
    }
    return count;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const record of this.records.values()) this.disposeRecord(record);
    this.records.clear();
    this.batcher.dispose();
    this.warmupMesh.removeFromParent();
    this.warmupGeometry.dispose();
    this.sharedMaterial.dispose();
  }
}

export function createPortalPieceConfigs(): ReadonlyMap<PortalRenderEndName, PortalPieceConfig> {
  return new Map((['A', 'B'] as const).map((end) => {
    const entry = portalEndClipPlane(end);
    const exit = portalExitClipPlane3D(RETURNS_PAIR, end);
    return [end, {
      entry: new THREE.Plane(new THREE.Vector3(entry[0], entry[1], entry[2]), entry[3]),
      exit: new THREE.Plane(new THREE.Vector3(exit[0], exit[1], exit[2]), exit[3]),
      transform: new THREE.Matrix4().fromArray(portalTransformMatrix3D(RETURNS_PAIR, end)),
    }] as const;
  }));
}

function CratePieces({ bodies, renderRef, material }: {
  bodies: readonly YardBody[];
  renderRef: MutableRefObject<YardRender | null>;
  material: THREE.MeshToonMaterial;
}) {
  const pieces = useMemo(() => bodies.filter(isCrateArtPiece), [bodies]);
  const reducedMotion = useReducedMotionRef();
  const rootRef = useRef<THREE.Group>(null);
  const storeRef = useRef<CratePieceStore | null>(null);
  const portalPieces = useMemo(createPortalPieceConfigs, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const store = new CratePieceStore(root, material, portalPieces);
    storeRef.current = store;
    return () => {
      store.dispose();
      storeRef.current = null;
    };
  }, [material, portalPieces]);

  useLayoutEffect(() => {
    storeRef.current?.syncBodies(pieces, renderRef.current);
  }, [pieces, renderRef, material]);

  useFrame(({ clock }) => {
    storeRef.current?.tick(renderRef.current, clock.elapsedTime, reducedMotion.current);
  });

  return <group ref={rootRef} name="CratePieces" />;
}
