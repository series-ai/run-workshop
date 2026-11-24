import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';

/** Frames to wait, so the scene has mounted its effect pools before the warm-up runs. */
const WARMUP_FRAME = 2;

/**
 * Compiles every material in the scene once, hidden ones included. Three.js compiles a shader the
 * first time it draws a material, and `compile` visits visible objects only. The explosion pool and
 * the smashed-crate piece material stay hidden until a blast, so the first blast compiled them and
 * froze that frame (about 150 ms with a cold shader cache).
 */
export function ShaderWarmup() {
  const { gl, scene, camera } = useThree();
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current !== WARMUP_FRAME) return;
    const hidden: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (object.visible) return;
      hidden.push(object);
      object.visible = true;
    });
    try {
      gl.compile(scene, camera);
    } finally {
      for (const object of hidden) object.visible = false;
    }
  });
  return null;
}
