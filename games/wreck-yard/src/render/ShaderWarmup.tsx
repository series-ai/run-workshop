import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';

/** Frames to wait, so the scene has mounted its effect pools before the warm-up runs. */
const WARMUP_FRAME = 2;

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

/**
 * Compiles every material in the scene once, hidden ones and zero-count InstancedMeshes included,
 * and pre-uploads all 2D/3D textures so frustum-culled bodies behind the spawn camera do not hitch
 * the GPU on the player's first turn.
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
  const zeroInstanced: THREE.InstancedMesh[] = [];
  const textures = new Set<THREE.Texture>();
  scene.traverse((object) => {
    if (!object.visible) {
      hidden.push(object);
      object.visible = true;
    }
    const instanced = object as THREE.InstancedMesh;
    if (instanced.isInstancedMesh && instanced.count === 0) {
      zeroInstanced.push(instanced);
      instanced.count = 1;
    }
    const mat = (object as THREE.Mesh).material;
    if (Array.isArray(mat)) {
      for (const entry of mat) if (entry) collectMaterialTextures(entry, textures);
    } else if (mat) {
      collectMaterialTextures(mat, textures);
    }
  });
  const previousTarget = gl.getRenderTarget();
  const previousLocalClipping = gl.localClippingEnabled;
  try {
    gl.setRenderTarget(target);
    gl.localClippingEnabled = true;
    gl.compile(scene, camera);
    for (const tex of textures) {
      gl.initTexture(tex);
    }
  } finally {
    gl.setRenderTarget(previousTarget);
    gl.localClippingEnabled = previousLocalClipping;
    for (const instanced of zeroInstanced) instanced.count = 0;
    for (const object of hidden) object.visible = false;
  }
}

export function ShaderWarmup() {
  const { gl, scene, camera } = useThree();
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current !== WARMUP_FRAME) return;
    warmSceneShaders(gl, scene, camera, null);
  });
  return null;
}
