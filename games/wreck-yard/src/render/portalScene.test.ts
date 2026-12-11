import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createReturnsPortalHooks,
  createReturnsPortalSurfaces,
  renderReturnsPortalViews,
  withoutMultisampleResolve,
} from './portalScene';

function makeMockRenderer(onRender: () => void): THREE.WebGLRenderer {
  const noop = () => {};
  const gl = { EQUAL: 514, INCR: 7682, DECR: 7683, KEEP: 7680 };
  return {
    getContext: () => gl,
    state: {
      buffers: {
        color: { setLocked: noop, setMask: noop },
        depth: { setLocked: noop, setMask: noop },
        stencil: { setLocked: noop, setMask: noop, setTest: noop, setFunc: noop, setOp: noop },
      },
    },
    shadowMap: { autoUpdate: true, needsUpdate: false },
    clippingPlanes: [],
    localClippingEnabled: false,
    render: () => onRender(),
    getScissor: () => new THREE.Vector4(),
    getScissorTest: () => false,
    getRenderTarget: () => null,
    setRenderTarget: noop,
    getViewport: (target: THREE.Vector4) => target.set(0, 0, 1280, 720),
    setViewport: noop,
    setScissor: noop,
    setScissorTest: noop,
    getDrawingBufferSize: (target: THREE.Vector2) => target.set(1280, 720),
    getPixelRatio: () => 1,
  } as unknown as THREE.WebGLRenderer;
}

describe('createReturnsPortalHooks portal culling', () => {
  it('draws the eye view without changing transparent materials when the portals are off screen', () => {
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    scene.add(mesh);
    const eyeCamera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    eyeCamera.position.set(0, 1, 0);
    eyeCamera.lookAt(1, 1, 0);
    const blending: THREE.Blending[] = [];
    const views = renderReturnsPortalViews({
      renderer: makeMockRenderer(() => {}), scene, eyeCamera, maxDepth: 1,
      hooks: {
        clear() {},
        drawPortalSurface() { throw new Error('Unexpected portal surface'); },
        drawScene() { blending.push(material.blending); },
      },
    });
    expect(views).toHaveLength(0);
    expect(blending).toEqual([THREE.AdditiveBlending]);
    mesh.geometry.dispose();
    material.dispose();
  });

  it('never culls dynamic instanced meshes with frustumCulled=false even if boundingSphere is stale', () => {
    const scene = new THREE.Scene();

    // Dynamic instanced voxel batch (e.g. bowling pins) whose stale boundingSphere sits behind the portal camera.
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.28, 0.5), new THREE.MeshBasicMaterial(), 4);
    instanced.frustumCulled = false;
    instanced.count = 2;
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-6, 0, 14));
    instanced.computeBoundingSphere(); // Stale sphere at (-6, 0, 14) outside the portal view frustum
    // Instance 1 has moved through the portal directly in front of the portal camera at (7, 0, -17)
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(7, 0, -17));
    scene.add(instanced);

    // Rigid mesh outside the portal frustum (should be culled during portal pass and restored after).
    const farOutside = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    farOutside.position.set(-50, 0, -50);
    farOutside.updateMatrixWorld(true);
    scene.add(farOutside);

    // Rigid mesh inside the portal frustum (should remain visible during portal pass).
    const inside = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    inside.position.set(7, 0, -17);
    inside.updateMatrixWorld(true);
    scene.add(inside);

    scene.updateMatrixWorld(true);

    // Portal camera sitting at (7, 1, -24) looking along +Z toward (7, 0, -17).
    const virtualCam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    virtualCam.position.set(7, 1, -24);
    virtualCam.lookAt(7, 0, -17);
    virtualCam.updateMatrixWorld(true);
    virtualCam.updateProjectionMatrix();

    const visibilityDuringRender: { instanced: boolean; farOutside: boolean; inside: boolean }[] = [];
    const renderer = makeMockRenderer(() => {
      visibilityDuringRender.push({
        instanced: instanced.visible,
        farOutside: farOutside.visible,
        inside: inside.visible,
      });
    });

    const surfaces = createReturnsPortalSurfaces();
    const portalCamera = new THREE.PerspectiveCamera();
    const eyeCamera = new THREE.PerspectiveCamera();
    const hooks = createReturnsPortalHooks({
      renderer,
      scene,
      camera: portalCamera,
      eyeCamera,
      surfaces,
      afterView: () => {},
    });

    try {
      hooks.drawScene({
        cameraWorldMatrix: virtualCam.matrixWorld.elements,
        projection: virtualCam.projectionMatrix.elements,
        stencil: { colorWrite: true, depthWrite: true, depthTest: 'less-equal', ref: 1, pass: 'keep' },
        view: {
          depth: 1,
          path: [{ pairId: 1, entered: 'A' }],
          cameraWorldMatrix: virtualCam.matrixWorld.elements,
          clipPlane: [0, 0, 1, 21],
          stencilRef: 1,
          usePreviousFrame: false,
          screenRect: { minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 },
        },
      });
    } finally {
      surfaces.dispose();
      instanced.geometry.dispose();
      (instanced.material as THREE.Material).dispose();
      farOutside.geometry.dispose();
      (farOutside.material as THREE.Material).dispose();
      inside.geometry.dispose();
      (inside.material as THREE.Material).dispose();
    }

    expect(visibilityDuringRender).toEqual([
      { instanced: true, farOutside: false, inside: true },
    ]);
    // Restored after the portal view draw finishes.
    expect(farOutside.visible).toBe(true);
    expect(instanced.visible).toBe(true);
  });

  it('suppresses multisample resolves during drawPortalSurface and restores target samples', () => {
    const target = { samples: 4 } as THREE.WebGLRenderTarget;
    const samplesDuringRender: number[] = [];
    const renderer = {
      ...makeMockRenderer(() => { samplesDuringRender.push(target.samples); }),
      getRenderTarget: () => target,
      getSize: (out: THREE.Vector2) => out.set(1280, 720),
    } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const surfaces = createReturnsPortalSurfaces();
    const portalCamera = new THREE.PerspectiveCamera();
    const eyeCamera = new THREE.PerspectiveCamera();
    const hooks = createReturnsPortalHooks({
      renderer,
      scene,
      camera: portalCamera,
      eyeCamera,
      surfaces,
      afterView: () => {},
    });

    try {
      hooks.drawPortalSurface({
        pairId: 1,
        end: 'A',
        cameraWorldMatrix: eyeCamera.matrixWorld.elements,
        projection: eyeCamera.projectionMatrix.elements,
        stencil: { colorWrite: false, depthWrite: false, ref: 0, pass: 'increment' },
      });
    } finally {
      surfaces.dispose();
    }

    expect(samplesDuringRender).toEqual([0]);
    expect(target.samples).toBe(4);
  });

  it('restores target samples even if withoutMultisampleResolve callback throws', () => {
    const target = { samples: 4 } as THREE.WebGLRenderTarget;
    const renderer = { getRenderTarget: () => target } as unknown as THREE.WebGLRenderer;
    expect(() => withoutMultisampleResolve(renderer, () => {
      expect(target.samples).toBe(0);
      throw new Error('boom');
    })).toThrow('boom');
    expect(target.samples).toBe(4);
  });

  it('renders at most one portal view when standing close to a portal with maxDepth 1', () => {
    const scene = new THREE.Scene();
    const eyeCamera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    // 3m in front of Portal B (7, 2.2, -21), facing -Z directly through it.
    eyeCamera.position.set(7, 2.2, -18);
    eyeCamera.lookAt(7, 2.2, -21);
    eyeCamera.updateMatrixWorld(true);
    eyeCamera.updateProjectionMatrix();

    const views = renderReturnsPortalViews({
      renderer: makeMockRenderer(() => {}),
      scene,
      eyeCamera,
      maxDepth: 1,
      hooks: {
        clear() {},
        drawPortalSurface() {},
        drawScene() {},
      },
    });
    expect(views).toHaveLength(1);
    expect(views[0]!.depth).toBe(1);
  });
});
