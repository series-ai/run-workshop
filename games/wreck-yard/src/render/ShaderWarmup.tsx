import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';

/** Frames to wait, so the scene has mounted its effect pools before the warm-up runs. */
const WARMUP_FRAME = 2;

/**
 * Compiles every material in the scene once, hidden ones included. Three.js compiles a shader the
 * first time it draws a material, and `compile` visits visible objects only. The explosion pool,
 * torch jet/sparks, and smashed-crate piece material stay hidden until first use.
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
  scene.traverse((object) => {
    if (object.visible) return;
    hidden.push(object);
    object.visible = true;
  });
  const previousTarget = gl.getRenderTarget();
  const previousLocalClipping = gl.localClippingEnabled;
  try {
    gl.setRenderTarget(target);
    gl.localClippingEnabled = true;
    gl.compile(scene, camera);
  } finally {
    gl.setRenderTarget(previousTarget);
    gl.localClippingEnabled = previousLocalClipping;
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
