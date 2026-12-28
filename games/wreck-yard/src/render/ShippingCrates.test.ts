import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BURNT_MATERIAL, SCORCH_MATERIAL } from '../sim/constants';
import { breakCrate } from '../sim/crateBreak';
import { IDENTITY_QUAT } from '../sim/math';
import { RETURNS_PAIR } from '../sim/returns';
import { createCrateSpawns } from '../sim/storage';
import type { CrateFaces, YardBody } from '../sim/state';
import type { RenderPose, YardRender } from './presentation';
import { cellUv, CratePieceStore, createPortalPieceConfigs, crateSkin, groupCrates, isCrateArtPiece, skinnedBox, stabilizeCrateGroups } from './ShippingCrates';

function returnsCrate(): YardBody {
  const [spawn] = createCrateSpawns('returns');
  if (!spawn) throw new Error('TEST_NO_RETURNS_CRATE');
  return spawn.body;
}

function crateWith(crateFaces: CrateFaces): YardBody {
  const body = returnsCrate();
  if (!body.storageBay) throw new Error('TEST_RETURNS_CRATE_HAS_NO_BAY');
  return { ...body, crateFaces };
}

describe('crateSkin', () => {
  it('draws each visible face with its own arrow and the other faces as plain light boards', () => {
    const skin = crateSkin(crateWith({ east: { tone: 'light', arrow: 'left' }, south: { tone: 'light', arrow: 'up' }, frame: 'light' }));
    expect(skin).toEqual({ east: 'light-left', south: 'light-up', rest: 'plain-light', frame: 'light' });
  });

  it('draws a maze wall with plain dark boards on the other faces and a dark frame', () => {
    const skin = crateSkin(crateWith({ east: { tone: 'dark' }, south: { tone: 'light', arrow: 'up' }, frame: 'dark' }));
    expect(skin).toEqual({ east: 'dark', south: 'light-up', rest: 'dark', frame: 'dark' });
  });

  it('uses the frame that the faces carry, which the sim sets to the front art on the front row', () => {
    const skin = crateSkin(crateWith({ east: { tone: 'dark' }, south: { tone: 'light', arrow: 'up' }, frame: 'light' }));
    expect(skin).toEqual({ east: 'dark', south: 'light-up', rest: 'dark', frame: 'light' });
  });

  it('refuses a body that has no faces', () => {
    const bare: YardBody = { ...returnsCrate(), renderModel: undefined, storageBay: undefined, crateFaces: undefined, crateOrigin: undefined, crateShell: undefined };
    expect(() => crateSkin(bare)).toThrow('WRECK_YARD_CRATE_FACES_MISSING');
  });
});

describe('skinnedBox', () => {
  it('gives the east and south faces their art cells, and every other face the plain tone of the crate', () => {
    const geometry = skinnedBox(new THREE.BoxGeometry(1, 1, 1), { east: 'dark', south: 'light-up', rest: 'dark' });
    const uv = geometry.getAttribute('uv');
    const normal = geometry.getAttribute('normal');
    if (!(uv instanceof THREE.BufferAttribute) || !(normal instanceof THREE.BufferAttribute)) throw new Error('TEST_BOX_ATTRIBUTES');
    const inset = 16 / 512;
    for (let index = 0; index < uv.count; index += 1) {
      const nx = normal.getX(index);
      const nz = normal.getZ(index);
      const cell = nx > 0.5 ? 'dark' : nz > 0.5 ? 'light-up' : 'dark';
      const [start, end] = cellUv(cell);
      // UVs are stored as 32-bit floats, so the edges carry a rounding error of about 1e-8.
      expect(uv.getX(index)).toBeGreaterThanOrEqual(start - 1e-6);
      expect(uv.getX(index)).toBeLessThanOrEqual(end + 1e-6);
      expect(uv.getY(index)).toBeGreaterThanOrEqual(inset);
      expect(uv.getY(index)).toBeLessThanOrEqual(1 - inset);
    }
  });
});

describe('isCrateArtPiece', () => {
  it('keeps scorched and burnt crate pieces on the crate art renderer instead of falling back to untextured voxels', () => {
    const whole = returnsCrate();
    if (!whole.storageBay) throw new Error('TEST_RETURNS_CRATE_HAS_NO_BAY');
    expect(isCrateArtPiece(whole)).toBe(false);
    const scorched: YardBody = {
      ...whole,
      renderModel: undefined,
      crateOrigin: [0, 0, 0],
      crateShell: true,
      voxels: new Uint8Array([2, SCORCH_MATERIAL, BURNT_MATERIAL]),
      dims: { x: 3, y: 1, z: 1 },
    };
    expect(isCrateArtPiece(scorched)).toBe(true);
  });
});

describe('stabilizeCrateGroups', () => {
  it('reuses unchanged batch references across non-crate body updates and replaces only modified batches', () => {
    const storage = createCrateSpawns('storage').map((spawn) => spawn.body);
    const first = stabilizeCrateGroups([], groupCrates(storage));
    const repeated = stabilizeCrateGroups(first, groupCrates(storage.slice()));
    expect(repeated.length).toBe(first.length);
    for (let i = 0; i < first.length; i += 1) {
      expect(repeated[i]).toBe(first[i]);
      expect(repeated[i]!.crates).toBe(first[i]!.crates);
    }
    const removedOne = storage.slice(1);
    const afterRemove = stabilizeCrateGroups(first, groupCrates(removedOne));
    const unchangedCount = afterRemove.filter((group) => first.includes(group)).length;
    expect(unchangedCount).toBe(first.length - 1);
  });
});

function makeRenderStub(
  bodies: readonly YardBody[],
  poses: ReadonlyMap<string, RenderPose>,
  options: { readonly grabbing?: string | null; readonly straddler?: { readonly bodyId: string; readonly end: 'A' | 'B' } } = {},
): YardRender {
  return {
    frame: 10,
    bodies,
    poses,
    players: [{
      slot: 0,
      position: [0, 1, 5],
      yaw: 0,
      pitch: 0,
      fuel: 100,
      activeTool: 'gravity',
      jetpackActive: false,
      grabbing: options.grabbing ?? null,
      ridingVehicle: false,
      feedback: null,
    }],
    portalStraddlers: options.straddler
      ? [{ bodyId: options.straddler.bodyId, pairId: RETURNS_PAIR.id, end: options.straddler.end }]
      : [],
    localSlot: 0,
    stats: { torchCuts: 0, throws: 0, fractures: 0, dunks: 0, explosions: 0, lampsSmashed: 0 },
    contraptions: {} as YardRender['contraptions'],
    attractions: {} as YardRender['attractions'],
    impacts: [],
  };
}

describe('CratePieceStore', () => {
  it('shares one neutral material for cold pieces, disables splinter shadows, and disposes private/superseded resources cleanly', () => {
    const root = new THREE.Group();
    const baseMaterial = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true });
    const store = new CratePieceStore(root, baseMaterial, createPortalPieceConfigs());
    const source = returnsCrate();
    const pose = { position: [1, 0, 2] as const, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as const, angularVelocity: [0, 0, 0] as const };
    const broken = breakCrate(source, pose, [11.4, 6, 6], 0, 0);
    const shell = broken.fragments[0]!.body;
    const splinter = broken.fragments[1]!.body;

    const poses = new Map<string, RenderPose>([
      [shell.id, { dims: shell.dims, position: [1, 0, 2], rotation: IDENTITY_QUAT }],
      [splinter.id, { dims: splinter.dims, position: [2, 0, 2], rotation: IDENTITY_QUAT }],
    ]);

    const coldRender = makeRenderStub([shell, splinter], poses);
    store.syncBodies([shell, splinter], coldRender);

    expect(store.records.size).toBe(2);
    expect(store.privateMaterialCount).toBe(0);
    const shellRec = store.records.get(shell.id)!;
    const splinterRec = store.records.get(splinter.id)!;
    // Cold pieces share one neutral material; shells cast shadows, splinters do not.
    expect(shellRec.mesh.material).toBe(store.sharedMaterial);
    expect(splinterRec.mesh.material).toBe(store.sharedMaterial);
    expect(store.sharedMaterial.color.getHex()).toBe(0xffffff);
    expect(shellRec.mesh.castShadow).toBe(true);
    expect(shellRec.mesh.receiveShadow).toBe(true);
    expect(splinterRec.mesh.castShadow).toBe(false);
    expect(splinterRec.mesh.receiveShadow).toBe(true);

    // Transition splinter to held + portal-straddling: private material + portal copy allocated with neutral color & matching shadow flag.
    const activeRender = makeRenderStub([shell, splinter], poses, {
      grabbing: splinter.id,
      straddler: { bodyId: splinter.id, end: 'A' },
    });
    store.tick(activeRender, 1.25, false);
    expect(store.privateMaterialCount).toBe(2);
    expect(splinterRec.mesh.material).not.toBe(store.sharedMaterial);
    expect((splinterRec.mesh.material as THREE.MeshToonMaterial).color.getHex()).toBe(0xffffff);
    expect(splinterRec.privateState?.portalCopy?.mesh.castShadow).toBe(false);
    expect(shellRec.mesh.material).toBe(store.sharedMaterial);

    const privateMatDispose = vi.spyOn(splinterRec.privateState!.material, 'dispose');
    const portalCopyMatDispose = vi.spyOn(splinterRec.privateState!.portalCopy!.material, 'dispose');

    // Return to cold unheld non-portal state: private material & portal copy are disposed immediately.
    store.tick(coldRender, 2.0, false);
    expect(store.privateMaterialCount).toBe(0);
    expect(splinterRec.mesh.material).toBe(store.sharedMaterial);
    expect(privateMatDispose).toHaveBeenCalledTimes(1);
    expect(portalCopyMatDispose).toHaveBeenCalledTimes(1);

    // Geometry update disposes superseded buffer geometry.
    const oldGeoDispose = vi.spyOn(shellRec.geometry, 'dispose');
    const heatedShell: YardBody = { ...shell, voxels: shell.voxels.slice(), heat: { frame: 10, at: [6, 6, 6] } };
    const heatedRender = makeRenderStub([heatedShell, splinter], poses);
    store.syncBodies([heatedShell, splinter], heatedRender);
    expect(oldGeoDispose).toHaveBeenCalledTimes(1);
    expect(store.privateMaterialCount).toBe(1);

    // Removal of retired/restacked pieces removes meshes and disposes buffers & materials.
    const newShellGeoDispose = vi.spyOn(shellRec.geometry, 'dispose');
    const splinterGeoDispose = vi.spyOn(splinterRec.geometry, 'dispose');
    store.syncBodies([], makeRenderStub([], new Map()));
    expect(store.records.size).toBe(0);
    expect(store.privateMaterialCount).toBe(0);
    expect(newShellGeoDispose).toHaveBeenCalledTimes(1);
    expect(splinterGeoDispose).toHaveBeenCalledTimes(1);

    // Unmount disposes shared material and removes warmup mesh.
    const sharedDispose = vi.spyOn(store.sharedMaterial, 'dispose');
    store.dispose();
    expect(sharedDispose).toHaveBeenCalledTimes(1);
    expect(root.children).toHaveLength(0);
    baseMaterial.dispose();
  });

  it('merges stationary cold pieces into <= 32-member spatial groups split by shadow policy and evicts immediately on movement or removal', () => {
    const root = new THREE.Group();
    const baseMaterial = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true });
    const store = new CratePieceStore(root, baseMaterial, createPortalPieceConfigs());
    const source = returnsCrate();
    const basePose = { position: [0, 0, 0] as const, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as const, angularVelocity: [0, 0, 0] as const };
    const broken = breakCrate(source, basePose, [11.4, 6, 6], 0, 0);
    const shellTemplate = broken.fragments[0]!.body;
    const splinterTemplate = broken.fragments[1]!.body;

    const bodies: YardBody[] = [];
    const poses = new Map<string, RenderPose>();
    for (let i = 0; i < 40; i += 1) {
      const id = `batch-splinter-${i}`;
      const body = { ...splinterTemplate, id };
      bodies.push(body);
      poses.set(id, { dims: body.dims, position: [0.5 + (i % 4) * 0.5, 0, 0.5 + Math.floor(i / 4) * 0.2], rotation: IDENTITY_QUAT });
    }
    for (let i = 0; i < 2; i += 1) {
      const id = `batch-shell-${i}`;
      const body = { ...shellTemplate, id };
      bodies.push(body);
      poses.set(id, { dims: body.dims, position: [1 + i, 0, 1], rotation: IDENTITY_QUAT });
    }

    store.syncBodies(bodies, makeRenderStub(bodies, poses));
    // First render: nothing batched yet.
    expect(store.batcher.groupCount).toBe(0);

    // Two consecutive identical renders admit pieces into spatial groups (40 non-shadow -> 2 groups of <= 32; 2 shadow -> 1 group).
    store.tick(makeRenderStub(bodies, poses), 0.1, false);
    store.tick(makeRenderStub(bodies, poses), 0.2, false);
    expect(store.batcher.groupCount).toBe(3);
    expect(store.batcher.batchedMemberCount).toBe(42);
    for (const id of poses.keys()) {
      expect(store.batcher.isDrawnByBatch(id)).toBe(true);
      expect(store.records.get(id)!.mesh.visible).toBe(false);
    }

    // Moving one piece evicts it immediately from its batch and reveals its individual mesh.
    const movedPoses = new Map(poses);
    movedPoses.set('batch-splinter-0', { dims: splinterTemplate.dims, position: [3, 1, 3], rotation: IDENTITY_QUAT });
    store.tick(makeRenderStub(bodies, movedPoses), 0.3, false);
    expect(store.batcher.isDrawnByBatch('batch-splinter-0')).toBe(false);
    expect(store.records.get('batch-splinter-0')!.mesh.visible).toBe(true);
    expect(store.batcher.batchedMemberCount).toBe(41);

    // Clearing all pieces disposes all batch meshes cleanly.
    store.syncBodies([], makeRenderStub([], new Map()));
    expect(store.batcher.groupCount).toBe(0);
    expect(store.batcher.batchedMemberCount).toBe(0);
    store.dispose();
    expect(root.children).toHaveLength(0);
    baseMaterial.dispose();
  });
});
