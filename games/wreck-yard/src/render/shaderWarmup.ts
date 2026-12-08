import * as THREE from 'three';

function collectMaterialTextures(material: THREE.Material, out: Set<THREE.Texture>): void {
  const rec = material as unknown as Record<string, unknown>;
  for (const key of ['map', 'alphaMap', 'gradientMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap']) {
    const val = rec[key];
    if (val instanceof THREE.Texture) out.add(val);
  }
  const uniforms = (material as THREE.ShaderMaterial).uniforms;
  if (uniforms) {
    for (const uniform of Object.values(uniforms)) {
      if (uniform?.value instanceof THREE.Texture) out.add(uniform.value);
    }
  }
}

const WARMUP_CLIP_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
const scratchViewport = new THREE.Vector4();
const scratchScissor = new THREE.Vector4();

/**
 * Compiles every material in the scene once, hidden ones and zero-count InstancedMeshes included,
 * pre-uploads all 2D/3D textures and BufferGeometry VBOs, and warms both shadow-depth and
 * portal-clipped (`NUM_CLIPPING_PLANES = 1`) shader variants so frustum-culled bodies, first
 * camera turns, portal views, and first crate smashes do not hitch the GPU.
 *
 * Pass the HDR render target used by InkComposer (and enable local clipping) so Three.js compiles
 * the exact `srgb-linear` shader variants used at runtime instead of duplicate default-FB variants.
 */
export function warmSceneShaders(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null = null,
): void {
  const hidden: THREE.Object3D[] = [];
  const portalHidden: THREE.Object3D[] = [];
  const zeroInstanced: THREE.InstancedMesh[] = [];
  const culled: THREE.Object3D[] = [];
  const clipShadowMats: { material: THREE.Material; previous: THREE.Plane[] | null }[] = [];
  const seenClipShadowMats = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const uploadBuffers = target !== null;
  const trackMaterial = (entry: THREE.Material) => {
    collectMaterialTextures(entry, textures);
    if (entry.clipShadows && !seenClipShadowMats.has(entry) && (!entry.clippingPlanes || entry.clippingPlanes.length === 0)) {
      seenClipShadowMats.add(entry);
      clipShadowMats.push({ material: entry, previous: entry.clippingPlanes });
    }
  };
  scene.traverse((object) => {
    if (object.userData.portalViewHidden === true) {
      portalHidden.push(object);
    }
    if (!object.visible) {
      hidden.push(object);
      object.visible = true;
    }
    const instanced = object as THREE.InstancedMesh;
    if (instanced.isInstancedMesh && instanced.count === 0) {
      zeroInstanced.push(instanced);
      instanced.count = 1;
    }
    if (uploadBuffers && object.frustumCulled) {
      culled.push(object);
      object.frustumCulled = false;
    }
    const mat = (object as THREE.Mesh).material;
    if (Array.isArray(mat)) {
      for (const entry of mat) if (entry) trackMaterial(entry);
    } else if (mat) {
      trackMaterial(mat);
    }
  });
  const previousTarget = gl.getRenderTarget();
  const previousLocalClipping = gl.localClippingEnabled;
  const previousClippingPlanes = gl.clippingPlanes;
  const previousAutoClear = gl.autoClear;
  const previousShadowAutoUpdate = gl.shadowMap.autoUpdate;
  const previousShadowNeedsUpdate = gl.shadowMap.needsUpdate;
  gl.getViewport(scratchViewport);
  gl.getScissor(scratchScissor);
  const previousScissorTest = gl.getScissorTest();
  try {
    gl.setRenderTarget(target);
    gl.localClippingEnabled = true;
    gl.clippingPlanes = [];
    if (uploadBuffers) {
      // 1x1 offscreen draws compile shadow-map depth shaders (when shadows are enabled),
      // portal-clipped (NUM_CLIPPING_PLANES = 1) forward variants for portal-visible objects,
      // and upload every geometry VBO/IBO with negligible fragment work.
      gl.setViewport(0, 0, 1, 1);
      gl.setScissor(0, 0, 1, 1);
      gl.setScissorTest(true);
      gl.autoClear = false;
      if (gl.shadowMap.enabled) {
        gl.shadowMap.autoUpdate = true;
        gl.shadowMap.needsUpdate = true;
      }
      gl.render(scene, camera);

      // Objects marked portalViewHidden (first-person tool, beams, outlines) never render in portal
      // views, so skip compiling redundant NUM_CLIPPING_PLANES=1 shader programs for them.
      for (const object of portalHidden) object.visible = false;
      for (const entry of clipShadowMats) entry.material.clippingPlanes = [WARMUP_CLIP_PLANE];
      gl.clippingPlanes = [WARMUP_CLIP_PLANE];
      if (gl.shadowMap.enabled) gl.shadowMap.needsUpdate = true;
      gl.render(scene, camera);
      for (const object of portalHidden) object.visible = true;
    } else {
      gl.compile(scene, camera);
    }
    for (const tex of textures) {
      gl.initTexture(tex);
    }
  } finally {
    for (const entry of clipShadowMats) entry.material.clippingPlanes = entry.previous;
    gl.setRenderTarget(previousTarget);
    gl.setViewport(scratchViewport);
    gl.setScissor(scratchScissor);
    gl.setScissorTest(previousScissorTest);
    gl.autoClear = previousAutoClear;
    gl.shadowMap.autoUpdate = previousShadowAutoUpdate;
    gl.shadowMap.needsUpdate = previousShadowNeedsUpdate || uploadBuffers;
    gl.clippingPlanes = previousClippingPlanes;
    gl.localClippingEnabled = previousLocalClipping;
    for (const object of culled) object.frustumCulled = true;
    for (const instanced of zeroInstanced) instanced.count = 0;
    for (const object of hidden) object.visible = false;
  }
}
