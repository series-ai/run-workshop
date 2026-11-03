import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

interface SkyriverSignDepthOptions {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly signMesh: () => THREE.Mesh;
  readonly depthMesh: () => THREE.Mesh;
}

/** Adds sign face depth after transparent colour, without changing the opaque depth copy. */
export class SkyriverSignDepthPass extends Pass {
  private readonly depthScene = new THREE.Scene();
  private completedDepth: THREE.DepthTexture | null = null;
  private targetUuid: string | null = null;
  private draws = 0;

  constructor(private readonly options: SkyriverSignDepthOptions) {
    super();
    this.needsSwap = false;
  }

  setActive(active: boolean): void {
    this.enabled = active;
    this.completedDepth = null;
    this.targetUuid = null;
  }

  private syncScene(): void {
    const source = this.options.signMesh();
    const mesh = this.options.depthMesh();
    if (mesh.parent !== this.depthScene) this.depthScene.add(mesh);
    source.updateWorldMatrix(true, false);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(source.matrixWorld);
    mesh.visible = source.visible;
    for (let parent = source.parent; parent !== null; parent = parent.parent) {
      mesh.visible = mesh.visible && parent.visible;
    }
    this.depthScene.fog = this.options.scene.fog;
  }

  render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.completedDepth = null;
    this.targetUuid = null;
    if (!readBuffer.depthTexture) return;
    this.syncScene();
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousMask = this.options.camera.layers.mask;
    const before = renderer.info.render.calls;
    try {
      renderer.autoClear = false;
      this.options.camera.layers.set(0);
      renderer.setRenderTarget(readBuffer);
      renderer.render(this.depthScene, this.options.camera);
      this.completedDepth = readBuffer.depthTexture;
      this.targetUuid = readBuffer.texture.uuid;
      this.draws = renderer.info.autoReset ? renderer.info.render.calls : renderer.info.render.calls - before;
    } finally {
      this.options.camera.layers.mask = previousMask;
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }

  depthTexture(): THREE.DepthTexture | null {
    return this.enabled ? this.completedDepth : null;
  }

  stats(): { readonly depthTextureUuid: string | null; readonly targetUuid: string | null; readonly draws: number } {
    return { depthTextureUuid: this.depthTexture()?.uuid ?? null, targetUuid: this.targetUuid, draws: this.enabled ? this.draws : 0 };
  }

  async preparePrograms(renderer: THREE.WebGLRenderer): Promise<void> {
    this.syncScene();
    const previousMask = this.options.camera.layers.mask;
    try {
      this.options.camera.layers.set(0);
      await renderer.compileAsync(this.depthScene, this.options.camera);
    } finally {
      this.options.camera.layers.mask = previousMask;
    }
  }

  dispose(): void {
    this.depthScene.clear();
    this.completedDepth = null;
  }
}
