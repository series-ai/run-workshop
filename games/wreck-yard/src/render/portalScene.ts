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
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.FrontSide });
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

export function setPortalViewClipOnScene(scene: THREE.Scene, plane: PortalPlane4 | null): void {
  // Marked materials can move between scenes without a new registration.
  // Weak references do not retain resources from an abandoned React render.
  // A disposed material can be used again during React effect setup.
  void scene;
  for (const reference of clipMaterialRefs) {
    const material = reference.deref();
    if (!material) { clipMaterialRefs.delete(reference); continue; }
    const uniforms = material.userData[PORTAL_VIEW_CLIP_UNIFORMS] as PortalViewClipUniforms;
    const enabled = plane ? 1 : 0;
    const vector = uniforms.plane.value;
    let changed = uniforms.enabled.value !== enabled;
    uniforms.enabled.value = enabled;
    if (plane) {
      changed ||= vector.x !== plane[0] || vector.y !== plane[1] || vector.z !== plane[2] || vector.w !== plane[3];
      vector.set(plane[0], plane[1], plane[2], plane[3]);
    }
    if (changed && material instanceof THREE.ShaderMaterial) material.uniformsNeedUpdate = true;
  }
}

function collectPortalViewObjects(scene: THREE.Scene, out: THREE.Object3D[]): void {
  out.length = 0;
  scene.traverse((object) => {
    if (object.userData.portalViewHidden === true || object.userData.portalLocalAvatar === true) {
      out.push(object);
    }
  });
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

interface SavedAlphaState {
  blending: THREE.Blending;
  src: THREE.BlendingSrcFactor;
  dst: THREE.BlendingDstFactor;
  equation: THREE.BlendingEquation;
  srcAlpha: THREE.BlendingSrcFactor | null;
  dstAlpha: THREE.BlendingDstFactor | null;
  equationAlpha: THREE.BlendingEquation | null;
}

const savedAlphaPool = new Map<THREE.Material, SavedAlphaState>();

function preservePortalAlpha(scene: THREE.Scene, portalObjects: readonly THREE.Object3D[]): () => void {
  savedAlphaPool.clear();
  const visit = (object: THREE.Object3D) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Sprite || object instanceof THREE.Points || object instanceof THREE.Line)) return;
    const mat = object.material;
    const count = Array.isArray(mat) ? mat.length : 1;
    for (let i = 0; i < count; i += 1) {
      const material = Array.isArray(mat) ? mat[i]! : mat;
      if ((!material.transparent && material.blending === THREE.NormalBlending)
        || material.blending === THREE.NoBlending || savedAlphaPool.has(material)) continue;
      savedAlphaPool.set(material, {
        blending: material.blending, src: material.blendSrc, dst: material.blendDst, equation: material.blendEquation,
        srcAlpha: material.blendSrcAlpha, dstAlpha: material.blendDstAlpha, equationAlpha: material.blendEquationAlpha,
      });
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
  };
  scene.traverseVisible(visit);
  // Local avatar is hidden in first-person main view but shown inside portal views; include its materials too.
  for (let i = 0; i < portalObjects.length; i += 1) {
    const root = portalObjects[i]!;
    if (root.userData.portalLocalAvatar === true && !root.visible) {
      root.traverse(visit);
    }
  }
  return () => {
    for (const [material, state] of savedAlphaPool) {
      material.blending = state.blending;
      material.blendSrc = state.src;
      material.blendDst = state.dst;
      material.blendEquation = state.equation;
      material.blendSrcAlpha = state.srcAlpha;
      material.blendDstAlpha = state.dstAlpha;
      material.blendEquationAlpha = state.equationAlpha;
    }
    savedAlphaPool.clear();
  };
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

  function cullPortalMeshes(draw: Parameters<PortalStencilHooks3D['drawScene']>[0]): () => void {
    const rect = draw.view?.screenRect;
    if (!rect) return () => {};
    const width = rect.maxX - rect.minX;
    const height = rect.maxY - rect.minY;
    if (width <= 0 || height <= 0) return () => {};
    crop.set(
      2 / width, 0, 0, -(rect.maxX + rect.minX) / width,
      0, 2 / height, 0, -(rect.maxY + rect.minY) / height,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    projection.fromArray(draw.projection);
    inverseView.fromArray(draw.cameraWorldMatrix).invert();
    portalFrustum.setFromProjectionMatrix(crop.multiply(projection).multiply(inverseView));
    const hidden: THREE.Mesh[] = [];
    scene.traverseVisible((object) => {
      // These bounds are current for rigid leaf meshes. Keep deforming and instanced meshes.
      if (!(object instanceof THREE.Mesh) || (object instanceof THREE.InstancedMesh && object.boundingSphere === null)
        || object instanceof THREE.SkinnedMesh || object.children.length !== 0) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      // Water and effects can move vertices outside their geometry bounds.
      if (materials.some((material) => material instanceof THREE.ShaderMaterial
        && !(material instanceof THREE.RawShaderMaterial))) return;
      if (!portalFrustum.intersectsObject(object)) {
        hidden.push(object);
        object.visible = false;
      }
    });
    return () => { for (const mesh of hidden) mesh.visible = true; };
  }

  return {
    clear() {
      base.clear();
    },
    drawPortalSurface(draw) {
      const oldLayers = camera.layers.mask;
      camera.layers.mask = portalLayerMask;
      try {
        base.drawPortalSurface(draw);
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
      let restoreCulling = () => {};
      const previousBeforeRender = scene.onBeforeRender;
      try {
        if (isPortalView) {
          applyPortalViewObjects(scratchPortalObjects, scratchPortalVisibility);
          renderer.shadowMap.autoUpdate = false;
          renderer.shadowMap.needsUpdate = false;
          const cullTiming = beginPhase('portal.cull');
          restoreCulling = cullPortalMeshes(draw);
          endPhase('portal.cull', cullTiming);
          perfCount('portal.views', 1);
        }
        camera.layers.mask = eyeCamera.layers.mask;
        renderer.localClippingEnabled = true;
        renderer.clippingPlanes = viewPlane ? [asThreePlane(viewPlane)] : [];
        setPortalViewClipOnScene(scene, viewPlane);
        const phase = isPortalView ? 'portal.render' : 'render.main';
        const timing = beginPhase(phase);
        const gpu = beginGpu(renderer, phase);
        // The SDK locks the scene depth mask. Let each material keep its own
        // depthWrite value so transparent effects do not fill the depth buffer.
        scene.onBeforeRender = (...args) => {
          previousBeforeRender.apply(scene, args);
          renderer.state.buffers.depth.setLocked(false);
        };
        try {
          base.drawScene(draw);
          if (isPortalView) afterView(draw);
        }
        finally { endGpu(renderer, gpu); endPhase(phase, timing); }
      } finally {
        setPortalViewClipOnScene(scene, null);
        renderer.shadowMap.autoUpdate = shadowAutoUpdate;
        renderer.shadowMap.needsUpdate = shadowNeedsUpdate;
        restoreCulling();
        if (isPortalView) restorePortalViewObjects(scratchPortalObjects, scratchPortalVisibility);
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
    maxViews: 4,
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
  let restoreAlpha = () => {};
  try {
    const timing = beginPhase('portal.plan');
    try {
      // All views in this frame use the same scene transforms.
      scene.updateMatrixWorld(false);
      scene.matrixWorldAutoUpdate = false;
      collectPortalViewObjects(scene, scratchPortalObjects);
      restoreAlpha = preservePortalAlpha(scene, scratchPortalObjects);
      return renderPortalViews3D(options);
    }
    finally { endPhase('portal.plan', timing); }
  } finally {
    restoreAlpha();
    scratchPortalObjects.length = 0;
    scratchPortalVisibility.length = 0;
    scene.matrixWorldAutoUpdate = previousMatrixWorldAutoUpdate;
    setPortalViewClipOnScene(scene, null);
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
