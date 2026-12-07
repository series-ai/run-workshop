import { describe, expect, it } from 'vitest';
import { makeEmptyVoxelField, stampBox } from 'voxel-kit';
import { assertCrateBodyFields } from './codec';
import { fractureBody, type FractureContact } from './fracture';
import { SCORCH_MATERIAL, TORCH_RADIUS } from './constants';
import { IDENTITY_QUAT } from './math';
import type { YardBody } from './state';
import { createCrateSpawns } from './storage';

function bar(motion: 'dynamic' | 'fixed'): YardBody {
  // 30 long, 12 deep in y and z: thick enough that a cut must span a real
  // cross-section, which is the case the torch has to handle.
  const dims = { x: 30, y: 12, z: 12 };
  const voxels = makeEmptyVoxelField(dims);
  stampBox(voxels, dims, { x: 0, y: 0, z: 0 }, { x: 29, y: 11, z: 11 }, 3);
  return { id: 'bar', label: 'Bar', material: 'steel', dims, voxels, motion, buoyancy: 0.1, anchorFaces: motion === 'fixed' ? ['-x'] : [], impactCooldownUntil: 0, heat: null };
}

const pose = { position: [0, 1, 0] as const, rotation: IDENTITY_QUAT, linearVelocity: [0.01, 0, 0] as const, angularVelocity: [0, 0, 0] as const };

function cutThrough(x: number): FractureContact {
  // A torch stroke that severs the bar across its length: the visible stroke
  // down the front face, plus the same stroke carried out the far side.
  return {
    start: [x, 13, 10.65],
    end: [x, -2, 10.65],
    through: [x, 13, -3],
    throughEnd: [x, -2, -3],
    radius: 2.15,
    worldPoint: [0, 1, 0],
    impulseBoost: 0,
  };
}

describe('fractureBody', () => {
  it('splits a fixed bar and keeps the anchored piece fixed under the parent id', () => {
    const result = fractureBody(bar('fixed'), pose, cutThrough(15), 7, 0);
    expect(result.fragments).toHaveLength(2);
    const anchored = result.fragments.find((f) => f.body.motion === 'fixed');
    const loose = result.fragments.find((f) => f.body.motion === 'dynamic');
    expect(anchored?.body.id).toBe('bar');
    expect(anchored?.body.anchorFaces).toEqual(['-x']);
    expect(loose?.body.id).toBe('bar-p7');
    expect(loose?.physics.body.kind).toBe('dynamic');
    expect(result.nextSerial).toBe(8);
  });

  it('splits a dynamic bar into two dynamic pieces that inherit velocity', () => {
    const result = fractureBody(bar('dynamic'), pose, cutThrough(15), 0, 0);
    expect(result.fragments).toHaveLength(2);
    for (const fragment of result.fragments) {
      expect(fragment.body.motion).toBe('dynamic');
      expect(fragment.physics.body.linearVelocity?.x).toBeCloseTo(0.3, 6);
    }
  });

  it('detaches a severed fixed piece instead of freezing it under the parent id', () => {
    // Cut the body just in front of its anchor face, so nothing anchored
    // survives. The remaining piece must become dynamic under a new id rather
    // than keep 'bar' frozen to an anchor it is no longer attached to.
    const removedAnchor = fractureBody(bar('fixed'), pose, cutThrough(1.5), 42, 0);
    expect(removedAnchor.fragments.length).toBeGreaterThan(0);
    for (const fragment of removedAnchor.fragments) {
      expect(fragment.body.anchorFaces).toEqual([]);
    }
    expect(removedAnchor.fragments.some((f) => f.body.motion === 'dynamic')).toBe(true);
    expect(removedAnchor.nextSerial).toBeGreaterThan(42);
  });

  it('scatters fragments when an impulse boost is given', () => {
    const result = fractureBody(bar('dynamic'), pose, { ...cutThrough(15), impulseBoost: 2 }, 0, 0);
    const speeds = result.fragments.map((fragment) => {
      const velocity = fragment.physics.body.linearVelocity!;
      return Math.abs(velocity.x) + Math.abs(velocity.y) + Math.abs(velocity.z);
    });
    expect(Math.max(...speeds)).toBeGreaterThan(0.3);
  });

  it('does not launch a body that a blast only chips', () => {
    // A blast at the edge of its break range carves a small crater but leaves one piece. Scatter
    // exists to push pieces apart; on a single piece it is a false bounce.
    const chipped = fractureBody(bar('dynamic'), pose, {
      start: [15, 0, 6], end: [15, 0, 6], through: [15, 0, 6], throughEnd: [15, 0, 6],
      radius: 1.5, worldPoint: [0, 0.4, 0], impulseBoost: 2.2,
    }, 0, 0);
    expect(chipped.fragments).toHaveLength(1);
    const [piece] = chipped.fragments;
    expect(piece!.body.voxels.filter((v) => v !== 0).length).toBeLessThan(30 * 12 * 12);
    expect(piece!.physics.body.linearVelocity).toEqual({ x: 0.3, y: 0, z: 0 });
    expect(piece!.physics.body.angularVelocity).toEqual({ x: 0, y: 0, z: 0 });
    expect(piece!.physics.body.position).toEqual({ x: 0, y: 1, z: 0 });
  });

  it('returns no fragments when the cut removes everything', () => {
    const tiny: YardBody = { ...bar('dynamic'), dims: { x: 3, y: 3, z: 3 }, voxels: new Uint8Array(27).fill(2) };
    const result = fractureBody(tiny, pose, {
      start: [1, 1, 1], end: [1, 1, 1], through: [1, 1, 1], throughEnd: [1, 1, 1], radius: 5, worldPoint: [0, 1, 0], impulseBoost: 0,
    }, 0, 0);
    expect(result.fragments).toEqual([]);
  });

  it('separates a body on either axis, not just the one the stroke happens to cross', () => {
    // Explicit cuts across the full depth must separate either axis.
    // Start at the current half-cell inset from the front cell boundary.
    const slab = bar('dynamic');
    const zIn = 12 - 0.5 - 0.5;
    const vertical: FractureContact = {
      start: [15, 13, zIn], end: [15, -2, zIn], through: [15, 13, -3], throughEnd: [15, -2, -3],
      radius: TORCH_RADIUS, worldPoint: [0, 1, 0], impulseBoost: 0,
    };
    const horizontal: FractureContact = {
      start: [-1, 6, zIn], end: [31, 6, zIn], through: [-1, 6, -3], throughEnd: [31, 6, -3],
      radius: TORCH_RADIUS, worldPoint: [0, 1, 0], impulseBoost: 0,
    };
    expect(fractureBody(slab, pose, vertical, 0, 0).fragments.length).toBeGreaterThan(1);
    expect(fractureBody(slab, pose, horizontal, 0, 0).fragments.length).toBeGreaterThan(1);
  });

  it('does not separate a body when the stroke is only a surface gouge', () => {
    // A surface stroke must leave the material behind it connected.
    const gouge: FractureContact = {
      start: [15, 13, 10.65], end: [15, -2, 10.65], through: [15, 13, 10.65], throughEnd: [15, -2, 10.65],
      radius: TORCH_RADIUS, worldPoint: [0, 1, 0], impulseBoost: 0,
    };
    expect(fractureBody(bar('dynamic'), pose, gouge, 0, 0).fragments).toHaveLength(1);
  });

  it('leaves a thin cut and preserves the majority of the body volume', () => {
    const original = bar('dynamic');
    const result = fractureBody(original, pose, cutThrough(15), 0, 0);
    expect(result.fragments).toHaveLength(2);
    let survivingVoxels = 0;
    for (const frag of result.fragments) {
      for (let i = 0; i < frag.body.voxels.length; i += 1) {
        if (frag.body.voxels[i] !== 0) survivingVoxels += 1;
      }
    }
    const originalVoxels = 30 * 12 * 12; // 4320
    expect(survivingVoxels).toBeGreaterThan(originalVoxels * 0.8);
  });

  it('splits an anchored bar horizontally and yields exactly one fixed piece and dynamic piece', () => {
    const fixedBar = bar('fixed');
    const zIn = 12 - 0.5 - 0.5;
    const horizontalCut: FractureContact = {
      start: [-1, 6, zIn], end: [31, 6, zIn], through: [-1, 6, -3], throughEnd: [31, 6, -3],
      radius: TORCH_RADIUS, worldPoint: [0, 1, 0], impulseBoost: 0,
    };
    const result = fractureBody(fixedBar, pose, horizontalCut, 10, 0);
    expect(result.fragments).toHaveLength(2);
    const fixedFragments = result.fragments.filter((f) => f.body.motion === 'fixed');
    const dynamicFragments = result.fragments.filter((f) => f.body.motion === 'dynamic');
    expect(fixedFragments).toHaveLength(1);
    expect(fixedFragments[0]!.body.id).toBe('bar');
    expect(dynamicFragments).toHaveLength(1);
    expect(dynamicFragments[0]!.body.id).toBe('bar-p10');
    expect(dynamicFragments[0]!.physics.body.kind).toBe('dynamic');
  });

  it('keeps the storage bay and the crate faces on every fragment of a dark crate', () => {
    const crate: YardBody = {
      ...bar('dynamic'),
      storageBay: 'storage',
      crateFaces: { east: { tone: 'dark' }, south: { tone: 'light', arrow: 'up' }, frame: 'dark' },
    };
    const result = fractureBody(crate, pose, cutThrough(15), 0, 0);
    expect(result.fragments.length).toBeGreaterThan(1);
    for (const fragment of result.fragments) {
      expect(fragment.body.material).toBe(crate.material);
      expect(fragment.body.storageBay).toBe('storage');
      expect(fragment.body.crateFaces).toEqual(crate.crateFaces);
    }
  });

  it('hollows a whole shipping crate into a textured shell when torched and keeps crate origins when sliced apart', () => {
    const whole = createCrateSpawns('storage')[0]!.body;
    const faceCut: FractureContact = {
      start: [6, 6, 11], end: [6, 6, 11], through: [6, 6, 11], throughEnd: [6, 6, 11],
      radius: TORCH_RADIUS, worldPoint: [0, 1, 0.44], impulseBoost: 0,
    };
    const opened = fractureBody(whole, pose, faceCut, 1, 10);
    expect(opened.fragments).toHaveLength(1);
    const shell = opened.fragments[0]!.body;
    expect(shell.renderModel).toBeUndefined();
    expect(shell.storageBay).toBe('storage');
    expect(shell.crateFaces).toEqual(whole.crateFaces);
    expect(shell.crateOrigin).toEqual([0, 0, 0]);
    expect(shell.crateShell).toBe(true);
    expect(shell.dims).toEqual({ x: 12, y: 12, z: 12 });
    // Interior is hollowed out, struck face has a cut hole + scorch rim, opposite wall stays intact.
    const at = (body: YardBody, x: number, y: number, z: number) => body.voxels[x + y * body.dims.x + z * body.dims.x * body.dims.y]!;
    expect(at(shell, 6, 6, 6)).toBe(0);
    expect(at(shell, 6, 6, 11)).toBe(0);
    expect(at(shell, 6, 6, 0)).toBeGreaterThan(0);
    expect([...shell.voxels]).toContain(SCORCH_MATERIAL);
    expect(() => assertCrateBodyFields(shell)).not.toThrow();

    // Slicing completely across x = 6 splits the hollow shell into two valid textured halves.
    const splitCut: FractureContact = {
      start: [6, -1, 11], end: [6, 12, 11], through: [6, -1, 0], throughEnd: [6, 12, 0],
      radius: TORCH_RADIUS, worldPoint: [0, 1, 0], impulseBoost: 0,
    };
    const halved = fractureBody(shell, pose, splitCut, opened.nextSerial, 15);
    expect(halved.fragments).toHaveLength(2);
    for (const { body } of halved.fragments) {
      expect(body.crateOrigin).toBeDefined();
      expect(body.crateFaces).toEqual(whole.crateFaces);
      expect(body.crateShell).toBe(true);
      expect(() => assertCrateBodyFields(body)).not.toThrow();
    }
  });

  it('carves cold without scorch heat and ejects the knocked-out chunk when requested', () => {
    const source = bar('dynamic');
    const result = fractureBody(source, pose, {
      start: [15, 6, 10.8],
      end: [15, 6, 10.8],
      through: [15, 6, 10.8],
      throughEnd: [15, 6, 10.8],
      radius: 2.8,
      worldPoint: [0, 1, 0.48],
      impulseBoost: 2.2,
      scorch: false,
      ejectChunk: { normal: [0, 0, 1], speed: 3.2 },
    }, 3, 20);
    expect(result.fragments).toHaveLength(2);
    const parent = result.fragments.find((f) => f.body.id === 'bar')!;
    const chunk = result.fragments.find((f) => f.body.id === 'bar-p3')!;
    expect(parent).toBeDefined();
    expect(chunk).toBeDefined();
    expect(parent.body.heat).toBeNull();
    expect(chunk.body.heat).toBeNull();
    expect([...parent.body.voxels]).not.toContain(SCORCH_MATERIAL);
    expect([...chunk.body.voxels]).not.toContain(SCORCH_MATERIAL);
    expect(parent.body.voxels.filter((v) => v !== 0).length).toBeLessThan(30 * 12 * 12);
    expect(chunk.body.voxels.filter((v) => v !== 0).length).toBeGreaterThanOrEqual(28);
    // Peels sideways into view with a modest outward component instead of shooting straight back past the camera.
    const vel = chunk.physics.body.linearVelocity!;
    expect(vel.z).toBeGreaterThan(0);
    expect(Math.abs(vel.x)).toBeGreaterThan(vel.z);
  });

  it('still ejects a visible chunk when hammering a thin 1-voxel plate', () => {
    const dims = { x: 15, y: 1, z: 11 };
    const plate: YardBody = {
      ...bar('dynamic'),
      id: 'plate',
      dims,
      voxels: new Uint8Array(dims.x * dims.y * dims.z).fill(3),
    };
    const result = fractureBody(plate, pose, {
      start: [7, -0.35, 5],
      end: [7, -0.35, 5],
      through: [7, -0.35, 5],
      throughEnd: [7, -0.35, 5],
      radius: 2.5,
      worldPoint: [0, 1.04, 0],
      impulseBoost: 2.2,
      scorch: false,
      ejectChunk: { normal: [0, 1, 0], speed: 2.6 },
    }, 5, 25);
    expect(result.fragments).toHaveLength(2);
    const chunk = result.fragments.find((f) => f.body.id === 'plate-p5')!;
    expect(chunk).toBeDefined();
    const chunkVoxels = chunk.body.voxels.filter((v) => v !== 0).length;
    expect(chunkVoxels).toBeGreaterThanOrEqual(8);
    expect(chunkVoxels).toBeLessThan(28);
  });

  it('launches corner chips outward on the struck corner side regardless of serial parity', () => {
    const fixed = bar('fixed');
    for (const [side, xCell] of [[1, 28.5], [-1, 0.5]] as const) {
      for (const serial of [0, 1] as const) {
        const result = fractureBody(fixed, pose, {
          start: [xCell, 10.5, 10.65],
          end: [xCell, 10.5, 10.65],
          through: [xCell, 10.5, 10.65],
          throughEnd: [xCell, 10.5, 10.65],
          radius: 3.2,
          worldPoint: [side * 1.1, 1.4, 0.48],
          impulseBoost: 6.5,
          strikeDirection: [0, 0, -1],
          scorch: false,
          ejectChunk: { normal: [0, 0, 1], speed: 7.2 },
        }, serial, 30);
        const chunk = result.fragments.find((f) => f.body.id === `bar-p${serial}`)!;
        expect(chunk).toBeDefined();
        const vel = chunk.physics.body.linearVelocity!;
        expect(vel.x * side).toBeGreaterThan(2.5);
        expect(vel.y).toBeGreaterThan(2.0);
      }
    }
  });

  it('carries a punched-through thin corner forward along the hammer strike direction', () => {
    const dims = { x: 12, y: 12, z: 3 };
    const wall: YardBody = {
      ...bar('fixed'),
      id: 'thin-wall',
      dims,
      voxels: new Uint8Array(dims.x * dims.y * dims.z).fill(3),
    };
    const result = fractureBody(wall, pose, {
      start: [10.5, 10.5, 1.65],
      end: [10.5, 10.5, 1.65],
      through: [10.5, 10.5, 1.65],
      throughEnd: [10.5, 10.5, 1.65],
      radius: 3.2,
      worldPoint: [0.4, 1.4, 0.12],
      impulseBoost: 6.5,
      strikeDirection: [0, 0, -1],
      scorch: false,
      ejectChunk: { normal: [0, 0, 1], speed: 7.2 },
    }, 2, 35);
    const chunk = result.fragments.find((f) => f.body.id === 'thin-wall-p2')!;
    expect(chunk).toBeDefined();
    const vel = chunk.physics.body.linearVelocity!;
    // Punched all the way through: flies outward (+X) and forward with the swing (-Z).
    expect(vel.x).toBeGreaterThan(3);
    expect(vel.z).toBeLessThan(-1.5);
  });
});
