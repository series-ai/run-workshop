import { useThree } from '@react-three/fiber';
import { useCallback, useRef } from 'react';
import { beginPhase, endPhase, perfCount } from '../perf/recorder';
import { beginGpu, endGpu } from '../perf/render';
import {
  createThreePortalStencilHooks3D,
  portalExitClipPlane3D,
  renderPortalViews3D,
  type PortalPlane4,
  type PortalRenderEndName,
  type PortalStencilHooks3D,
  type PortalStencilRenderOptions3D,
} from '@series-inc/rundot-syncplay/physics/3d';
import * as THREE from 'three';
import { RETURNS_PAIR } from '../sim/returns';

export const PORTAL_SURFACE_LAYER = 31;
export const PORTAL_VIEW_CLIP_UNIFORMS = 'portalViewClipUniforms';

export function updateReturnsCameraNear(camera: THREE.PerspectiveCamera, defaultNear: number): void {
  const { x, y, z } = camera.position;
  const { portalA, portalB } = RETURNS_PAIR;
  // The two upright frames face along -Z and +Z.
  const frontOfA = portalA.position.z - z;
  const frontOfB = z - portalB.position.z;
  const portal = frontOfA < frontOfB ? portalA : portalB;
  const distance = Math.min(frontOfA, frontOfB);
  let near = defaultNear;
  if (distance > 0) {
    const projection = camera.projectionMatrix.elements;
    const width = (1 + Math.abs(projection[8]!)) / projection[0]!;
    const height = (1 + Math.abs(projection[9]!)) / projection[5]!;
    // Keep the corners of the near plane in front of the opening at any view angle.
    const cornerDistance = Math.hypot(width, height, 1);
    const reach = defaultNear * cornerDistance;
    if (distance < reach
      && Math.abs(x - portal.position.x) < portal.opening.width / 2 + reach
      && Math.abs(y - portal.position.y) < portal.opening.height / 2 + reach) {
      near = 0.9 * distance / cornerDistance;
    }
  }
  if (camera.near !== near) {
    camera.near = near;
    camera.updateProjectionMatrix();
  }
}

export interface PortalViewClipUniforms {
  readonly enabled: THREE.IUniform<number>;
  readonly plane: THREE.IUniform<THREE.Vector4>;
}

export interface ReturnsPortalSurfaces {
  get(pairId: number, end: PortalRenderEndName): THREE.Mesh;
  dispose(): void;
}

function makeSurface(endName: PortalRenderEndName): THREE.Mesh {
  const end = endName === 'A' ? RETURNS_PAIR.portalA : RETURNS_PAIR.portalB;
  const geometry = new THREE.PlaneGeometry(end.opening.width, end.opening.height);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.FrontSide, toneMapped: false });
  const surface = new THREE.Mesh(geometry, material);
  surface.name = `returns-portal-surface-${endName.toLowerCase()}`;
  surface.layers.set(PORTAL_SURFACE_LAYER);
  surface.frustumCulled = false;
  surface.position.set(end.position.x, end.position.y, end.position.z);
  surface.quaternion.set(end.rotation.x, end.rotation.y, end.rotation.z, end.rotation.w);
  surface.updateMatrix();
  surface.updateMatrixWorld(true);
  return surface;
}

export function createReturnsPortalSurfaces(): ReturnsPortalSurfaces {
  const surfaces = new Map<PortalRenderEndName, THREE.Mesh>([
    ['A', makeSurface('A')],
    ['B', makeSurface('B')],
  ]);
  return {
    get(pairId, end) {
      if (pairId !== RETURNS_PAIR.id) throw new Error(`WRECK_YARD_UNKNOWN_PORTAL_PAIR:${pairId}`);
      const surface = surfaces.get(end);
      if (!surface) throw new Error(`WRECK_YARD_UNKNOWN_PORTAL_END:${end}`);
      return surface;
    },
    dispose() {
      for (const surface of surfaces.values()) {
        surface.geometry.dispose();
        const material = surface.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
      surfaces.clear();
    },
  };
}

const registeredClipMaterials = new WeakSet<THREE.Material>();
const clipMaterialRefs = new Set<WeakRef<THREE.Material>>();
const activeClipMaterials = new Set<THREE.Material>();

export function markPortalViewClipMaterial(
  material: THREE.Material,
  uniforms: PortalViewClipUniforms,
): void {
  material.userData[PORTAL_VIEW_CLIP_UNIFORMS] = uniforms;
  if (!registeredClipMaterials.has(material)) {
    registeredClipMaterials.add(material);
    const reference = new WeakRef(material);
    clipMaterialRefs.add(reference);
  }
}

function setPortalViewClip(plane: PortalPlane4 | null): void {
  if (plane === null) {
    for (const material of activeClipMaterials) {
      const uniforms = material.userData[PORTAL_VIEW_CLIP_UNIFORMS] as PortalViewClipUniforms;
      uniforms.enabled.value = 0;
      if (material instanceof THREE.ShaderMaterial) material.uniformsNeedUpdate = true;
    }
    activeClipMaterials.clear();
    return;
  }
  for (const reference of clipMaterialRefs) {
    const material = reference.deref();
    if (!material) {
      clipMaterialRefs.delete(reference);
      continue;
    }
    const uniforms = material.userData[PORTAL_VIEW_CLIP_UNIFORMS] as PortalViewClipUniforms;
    uniforms.enabled.value = 1;
    uniforms.plane.value.set(...plane);
    activeClipMaterials.add(material);
    if (material instanceof THREE.ShaderMaterial) material.uniformsNeedUpdate = true;
  }
}

const portalGroups = new WeakMap<THREE.Scene, Set<THREE.Group>>();

export function usePortalViewGroup() {
  const scene = useThree((state) => state.scene);
  const group = useRef<THREE.Group | null>(null);
  const ref = useCallback((next: THREE.Group | null) => {
    let groups = portalGroups.get(scene);
    if (!groups) {
      groups = new Set();
      portalGroups.set(scene, groups);
    }
    if (group.current) groups.delete(group.current);
    group.current = next;
    if (next) groups.add(next);
  }, [scene]);
  return { group, ref };
}

function applyPortalViewObjects(objects: readonly THREE.Object3D[], saved: boolean[]): void {
  saved.length = objects.length;
  for (let i = 0; i < objects.length; i += 1) {
    const object = objects[i]!;
    saved[i] = object.visible;
    object.visible = object.userData.portalLocalAvatar === true;
  }
}

function restorePortalViewObjects(objects: readonly THREE.Object3D[], saved: readonly boolean[]): void {
  for (let i = 0; i < objects.length; i += 1) {
    objects[i]!.visible = saved[i]!;
  }
}

const scratchClipPlane = new THREE.Plane();
const scratchPrevScissor = new THREE.Vector4();
const scratchPrevViewport = new THREE.Vector4();
const scratchPortalObjects: THREE.Object3D[] = [];
const scratchPortalVisibility: boolean[] = [];

function asThreePlane(plane: PortalPlane4): THREE.Plane {
  scratchClipPlane.normal.set(plane[0], plane[1], plane[2]);
  scratchClipPlane.constant = plane[3];
  return scratchClipPlane;
}

interface SavedAlphaEntry {
  material: THREE.Material | null;
  blending: THREE.Blending;
  src: THREE.BlendingSrcFactor;
  dst: THREE.BlendingDstFactor;
  equation: THREE.BlendingEquation;
  srcAlpha: number | null;
  dstAlpha: number | null;
  equationAlpha: number | null;
}

const savedAlphaEntries: SavedAlphaEntry[] = [];
const savedAlphaMaterials = new Set<THREE.Material>();
let savedAlphaCount = 0;

function preserveMaterialAlpha(material: THREE.Material): void {
  if ((!material.transparent && material.blending === THREE.NormalBlending)
    || material.blending === THREE.NoBlending || savedAlphaMaterials.has(material)) return;
  savedAlphaMaterials.add(material);
  let entry = savedAlphaEntries[savedAlphaCount];
  if (!entry) {
    entry = {
      material: null,
      blending: THREE.NormalBlending,
      src: THREE.SrcAlphaFactor,
      dst: THREE.OneMinusSrcAlphaFactor,
      equation: THREE.AddEquation,
      srcAlpha: null,
      dstAlpha: null,
      equationAlpha: null,
    };
    savedAlphaEntries.push(entry);
  }
  entry.material = material;
  entry.blending = material.blending;
  entry.src = material.blendSrc;
  entry.dst = material.blendDst;
  entry.equation = material.blendEquation;
  entry.srcAlpha = material.blendSrcAlpha;
  entry.dstAlpha = material.blendDstAlpha;
  entry.equationAlpha = material.blendEquationAlpha;
  savedAlphaCount += 1;

  switch (material.blending) {
    case THREE.NormalBlending:
      material.blendSrc = material.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
      material.blendDst = THREE.OneMinusSrcAlphaFactor;
      break;
    case THREE.AdditiveBlending:
      material.blendSrc = material.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
      material.blendDst = THREE.OneFactor;
      break;
    case THREE.SubtractiveBlending:
      material.blendSrc = THREE.ZeroFactor;
      material.blendDst = THREE.OneMinusSrcColorFactor;
      break;
    case THREE.MultiplyBlending:
      material.blendSrc = THREE.ZeroFactor;
      material.blendDst = THREE.SrcColorFactor;
      break;
    case THREE.CustomBlending:
      break;
  }
  if (material.blending !== THREE.CustomBlending) material.blendEquation = THREE.AddEquation;
  material.blending = THREE.CustomBlending;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  material.blendEquationAlpha = THREE.AddEquation;
}

/**
 * Preserve alpha on transparent materials when the scene has a visible portal.
 * Include the local avatar when it is hidden in the eye view.
 */
function preparePortalScene(object: THREE.Object3D, parentVisible: boolean, inPortalAvatar: boolean): void {
  const isPortalAvatar = inPortalAvatar || object.userData.portalLocalAvatar === true;
  const visible = parentVisible && object.visible;
  if (!visible && !isPortalAvatar) return;
  if (object instanceof THREE.Mesh || object instanceof THREE.Sprite || object instanceof THREE.Points || object instanceof THREE.Line) {
    const mat = object.material;
    if (Array.isArray(mat)) {
      for (let i = 0; i < mat.length; i += 1) preserveMaterialAlpha(mat[i]!);
    } else if (mat) {
      preserveMaterialAlpha(mat);
    }
  }
  const children = object.children;
  for (let i = 0; i < children.length; i += 1) {
    preparePortalScene(children[i]!, visible, isPortalAvatar);
  }
}

function restorePreservedPortalAlpha(): void {
  for (let i = 0; i < savedAlphaCount; i += 1) {
    const entry = savedAlphaEntries[i]!;
    const material = entry.material!;
    material.blending = entry.blending;
    material.blendSrc = entry.src;
    material.blendDst = entry.dst;
    material.blendEquation = entry.equation;
    material.blendSrcAlpha = entry.srcAlpha;
    material.blendDstAlpha = entry.dstAlpha;
    material.blendEquationAlpha = entry.equationAlpha;
    entry.material = null;
  }
  savedAlphaCount = 0;
  savedAlphaMaterials.clear();
}

function hasCustomShaderMaterial(mat: THREE.Material | THREE.Material[]): boolean {
  if (Array.isArray(mat)) {
    for (let i = 0; i < mat.length; i += 1) {
      const entry = mat[i]!;
      if (entry instanceof THREE.ShaderMaterial && !(entry instanceof THREE.RawShaderMaterial)) return true;
    }
    return false;
  }
  return mat instanceof THREE.ShaderMaterial && !(mat instanceof THREE.RawShaderMaterial);
}

/**
 * Runs a render pass into the currently bound multisampled render target
 * without triggering Three.js's end-of-render MSAA blitFramebuffer resolve.
 * Safe only when the target is already bound and the pass does not switch
 * render targets (e.g. portal stencil surfaces or stencil-masked copy passes).
 */
export function withoutMultisampleResolve<T>(renderer: THREE.WebGLRenderer, fn: () => T): T {
  const target = renderer.getRenderTarget();
  if (!target || target.samples <= 0) return fn();
  const previousSamples = target.samples;
  target.samples = 0;
  try {
    return fn();
  } finally {
    target.samples = previousSamples;
  }
}

export function createReturnsPortalHooks({
  renderer,
  scene,
  camera,
  eyeCamera,
  surfaces,
  afterView,
}: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** A separate camera. The SDK overwrites its matrices for each view. */
  camera: THREE.PerspectiveCamera;
  eyeCamera: THREE.Camera;
  surfaces: ReturnsPortalSurfaces;
  afterView: (draw: Parameters<PortalStencilHooks3D['drawScene']>[0]) => void;
}): PortalStencilHooks3D {
  const base = createThreePortalStencilHooks3D({
    renderer,
    scene,
    camera,
    portalSurface: (pairId, end) => surfaces.get(pairId, end),
  });
  const portalLayerMask = 1 << PORTAL_SURFACE_LAYER;
  const portalFrustum = new THREE.Frustum();
  const crop = new THREE.Matrix4();
  const projection = new THREE.Matrix4();
  const inverseView = new THREE.Matrix4();
  const hiddenMeshes: THREE.Mesh[] = [];
  let activePreviousBeforeRender: typeof scene.onBeforeRender | null = null;
  const unlockDepthBeforeRender: typeof scene.onBeforeRender = function unlockDepthBeforeRender(
    this: THREE.Object3D,
    ...args
  ) {
    activePreviousBeforeRender?.apply(this, args);
    renderer.state.buffers.depth.setLocked(false);
  };

  function cullVisibleSubtree(object: THREE.Object3D): void {
    if (!object.visible) return;
    const children = object.children;
    if (children.length === 0) {
      // These bounds are current for rigid leaf meshes. Keep meshes that opt out of frustum culling
      // (dynamic instanced batches, portal copies), deforming meshes, and unindexed instanced meshes.
      if (!(object instanceof THREE.Mesh) || !object.frustumCulled
        || (object instanceof THREE.InstancedMesh && object.boundingSphere === null)
        || object instanceof THREE.SkinnedMesh) return;
      // Water and effects can move vertices outside their geometry bounds.
      if (hasCustomShaderMaterial(object.material)) return;
      if (!portalFrustum.intersectsObject(object)) {
        hiddenMeshes.push(object);
        object.visible = false;
      }
      return;
    }
    for (let i = 0; i < children.length; i += 1) {
      cullVisibleSubtree(children[i]!);
    }
  }

  function cullPortalMeshes(draw: Parameters<PortalStencilHooks3D['drawScene']>[0]): void {
    hiddenMeshes.length = 0;
    const rect = draw.view?.screenRect;
    if (!rect) return;
    const width = rect.maxX - rect.minX;
    const height = rect.maxY - rect.minY;
    if (width <= 0 || height <= 0) return;
    crop.set(
      2 / width, 0, 0, -(rect.maxX + rect.minX) / width,
      0, 2 / height, 0, -(rect.maxY + rect.minY) / height,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    projection.fromArray(draw.projection);
    inverseView.fromArray(draw.cameraWorldMatrix).invert();
    portalFrustum.setFromProjectionMatrix(crop.multiply(projection).multiply(inverseView));
    cullVisibleSubtree(scene);
  }

  function restoreCulledMeshes(): void {
    for (let i = 0; i < hiddenMeshes.length; i += 1) {
      hiddenMeshes[i]!.visible = true;
    }
    hiddenMeshes.length = 0;
  }

  return {
    clear() {
      base.clear();
    },
    drawPortalSurface(draw) {
      const oldLayers = camera.layers.mask;
      camera.layers.mask = portalLayerMask;
      try {
        withoutMultisampleResolve(renderer, () => base.drawPortalSurface(draw));
      } finally {
        camera.layers.mask = oldLayers;
      }
    },
    drawScene(draw) {
      const oldLayers = camera.layers.mask;
      const oldClippingPlanes = renderer.clippingPlanes;
      const oldLocalClippingEnabled = renderer.localClippingEnabled;
      const viewPlane = draw.view?.clipPlane ?? null;
      const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
      const shadowNeedsUpdate = renderer.shadowMap.needsUpdate;
      const isPortalView = draw.view !== undefined;
      const previousBeforeRender = scene.onBeforeRender;
      try {
        if (isPortalView) {
          applyPortalViewObjects(scratchPortalObjects, scratchPortalVisibility);
          renderer.shadowMap.autoUpdate = false;
          renderer.shadowMap.needsUpdate = false;
          const cullTiming = beginPhase('portal.cull');
          cullPortalMeshes(draw);
          endPhase('portal.cull', cullTiming);
          perfCount('portal.views', 1);
        }
        camera.layers.mask = eyeCamera.layers.mask;
        renderer.localClippingEnabled = true;
        renderer.clippingPlanes = viewPlane ? [asThreePlane(viewPlane)] : [];
        if (isPortalView) setPortalViewClip(viewPlane);
        const phase = isPortalView ? 'portal.render' : 'render.main';
        const timing = beginPhase(phase);
        const gpu = beginGpu(renderer, phase);
        // The SDK locks the scene depth mask. Let each material keep its own
        // depthWrite value so transparent effects do not fill the depth buffer.
        activePreviousBeforeRender = previousBeforeRender;
        scene.onBeforeRender = unlockDepthBeforeRender;
        try {
          base.drawScene(draw);
          if (isPortalView) afterView(draw);
        }
        finally { endGpu(renderer, gpu); endPhase(phase, timing); }
      } finally {
        setPortalViewClip(null);
        renderer.shadowMap.autoUpdate = shadowAutoUpdate;
        renderer.shadowMap.needsUpdate = shadowNeedsUpdate;
        if (isPortalView) {
          restoreCulledMeshes();
          restorePortalViewObjects(scratchPortalObjects, scratchPortalVisibility);
        }
        activePreviousBeforeRender = null;
        scene.onBeforeRender = previousBeforeRender;
        renderer.clippingPlanes = oldClippingPlanes;
        renderer.localClippingEnabled = oldLocalClippingEnabled;
        camera.layers.mask = oldLayers;
      }
    },
  };
}

export function renderReturnsPortalViews({
  renderer,
  scene,
  eyeCamera,
  hooks,
  maxDepth,
}: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  eyeCamera: THREE.Camera;
  hooks: PortalStencilHooks3D;
  maxDepth: number;
}) {
  eyeCamera.updateWorldMatrix(true, false);
  const options: PortalStencilRenderOptions3D = {
    cameraWorldMatrix: eyeCamera.matrixWorld.elements,
    projection: eyeCamera.projectionMatrix.elements,
    pairs: [RETURNS_PAIR],
    maxDepth,
    maxViews: 2,
    screenClip: true,
    hooks,
  };

  const previousAutoClear = renderer.autoClear;
  const previousTarget = renderer.getRenderTarget();
  const previousScissor = renderer.getScissor(scratchPrevScissor);
  const previousScissorTest = renderer.getScissorTest();
  const previousViewport = renderer.getViewport(scratchPrevViewport);
  const previousClippingPlanes = renderer.clippingPlanes;
  const previousLocalClippingEnabled = renderer.localClippingEnabled;
  const previousMatrixWorldAutoUpdate = scene.matrixWorldAutoUpdate;
  try {
    const timing = beginPhase('portal.plan');
    try {
      // All views in this frame use the same scene transforms.
      scene.updateMatrixWorld(false);
      scene.matrixWorldAutoUpdate = false;
      let prepared = false;
      return renderPortalViews3D({
        ...options,
        hooks: {
          ...hooks,
          drawPortalSurface(draw) {
            if (!prepared) {
              prepared = true;
              for (const group of portalGroups.get(scene) ?? []) {
                if (group.userData.portalViewHidden || group.userData.portalLocalAvatar) scratchPortalObjects.push(group);
              }
              preparePortalScene(scene, true, false);
            }
            hooks.drawPortalSurface(draw);
          },
        },
      });
    }
    finally { endPhase('portal.plan', timing); }
  } finally {
    restorePreservedPortalAlpha();
    scratchPortalObjects.length = 0;
    scratchPortalVisibility.length = 0;
    scene.matrixWorldAutoUpdate = previousMatrixWorldAutoUpdate;
    setPortalViewClip(null);
    renderer.setRenderTarget(previousTarget);
    renderer.setViewport(previousViewport);
    renderer.setScissor(previousScissor);
    renderer.setScissorTest(previousScissorTest);
    renderer.clippingPlanes = previousClippingPlanes;
    renderer.localClippingEnabled = previousLocalClippingEnabled;
    renderer.autoClear = previousAutoClear;
  }
}

export function portalEndClipPlane(end: PortalRenderEndName): PortalPlane4 {
  // The SDK returns the linked exit plane. Ask from the opposite end to get
  // the plane at this end, with its normal facing the aperture front.
  return portalExitClipPlane3D(RETURNS_PAIR, end === 'A' ? 'B' : 'A');
}
