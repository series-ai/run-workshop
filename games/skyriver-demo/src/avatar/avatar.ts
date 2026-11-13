import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// The host owns placement, time, visibility, and replacement materials.
export interface AvatarInstance {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  selectClip(name: string): THREE.AnimationAction;
  sample(timeSeconds: number): void;
  dispose(): void;
}

// Dispose all instances before disposing the shared asset.
export interface AvatarAsset {
  readonly scene: THREE.Group;
  readonly animations: THREE.AnimationClip[];
  createInstance(): AvatarInstance;
  dispose(): void;
}

type Playback = { clip: THREE.AnimationClip; action: THREE.AnimationAction };

function sourceResources(scenes: THREE.Group[]) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  for (const scene of scenes) scene.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
    if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
  });
  return { geometries, materials, textures, skeletons };
}

function validateAsset(gltf: GLTF): void {
  let meshes = 0;
  gltf.scene.traverse(node => { if (node instanceof THREE.Mesh) meshes++; });
  if (!meshes) throw new Error('The avatar asset contains no mesh.');
  const names = gltf.animations.map(clip => clip.name);
  if (names.some(name => !name.trim()) || new Set(names).size !== names.length) {
    throw new Error('Avatar clips must have unique, nonempty names.');
  }
  if (gltf.animations.some(clip => !Number.isFinite(clip.duration) || clip.duration < 0)) {
    throw new Error('Avatar clip durations must be finite and nonnegative.');
  }
}

function createInstance(scene: THREE.Group, animations: THREE.AnimationClip[]): AvatarInstance {
  // Geometry, materials, and textures stay shared. Skeletons are cloned.
  const root = clone(scene);
  const mixer = new THREE.AnimationMixer(root);
  const clips = new Map(animations.map(clip => [clip.name, clip]));
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse(node => { if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton); });
  let playback: Playback | null = null;
  let disposed = false;
  return {
    root,
    mixer,
    selectClip(name) {
      if (disposed) throw new Error('The avatar instance was disposed.');
      const clip = clips.get(name);
      if (!clip) throw new Error(`Unknown avatar clip: ${name}`);
      mixer.stopAllAction();
      const action = mixer.clipAction(clip).reset().play();
      playback = { clip, action };
      return action;
    },
    sample(timeSeconds) {
      if (disposed) throw new Error('The avatar instance was disposed.');
      if (!Number.isFinite(timeSeconds)) throw new Error('Avatar time must be finite.');
      if (!playback) throw new Error('Select an avatar clip before sampling it.');
      playback.action.time = Math.min(Math.max(0, timeSeconds), playback.clip.duration);
      mixer.update(0);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      skeletons.forEach(skeleton => skeleton.dispose());
      playback = null;
    },
  };
}

export async function loadAvatarAsset(url: string): Promise<AvatarAsset> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const resources = sourceResources(gltf.scenes);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    resources.skeletons.forEach(skeleton => skeleton.dispose());
    resources.materials.forEach(material => material.dispose());
    resources.textures.forEach(texture => texture.dispose());
    resources.geometries.forEach(geometry => geometry.dispose());
  };
  try { validateAsset(gltf); }
  catch (cause) { dispose(); throw cause; }
  return {
    scene: gltf.scene,
    animations: gltf.animations,
    createInstance() {
      if (disposed) throw new Error('The avatar asset was disposed.');
      return createInstance(gltf.scene, gltf.animations);
    },
    dispose,
  };
}
