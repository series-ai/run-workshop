import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { WorldPropEntry } from '@chisel/contracts/catalog'
import { PALETTE_REGION_U, type PaletteColors } from '@chisel/contracts/palette'
import { mergeStaticPlacements, pickStaticBatchPlacement, type StaticMergeEntry } from './mergeStaticProps'

const PALETTE_A: PaletteColors = {
  skin: '#d9b59a',
  hair: '#3a2c22',
  primary: '#8a4a3c',
  secondary: '#4c5a68',
  accent: '#d4a33b',
  metal: '#7c848c',
  eye: '#22c55e',
}

const PALETTE_B: PaletteColors = {
  skin: '#c4a890',
  hair: '#1e1b18',
  primary: '#2d5c4e',
  secondary: '#6b4e3d',
  accent: '#e0533c',
  metal: '#9ba3ab',
  eye: '#38bdf8',
}

function makeRegionBox(region: keyof PaletteColors, size = 1): BoxGeometry {
  const geo = new BoxGeometry(size, size, size)
  const uv = geo.getAttribute('uv')
  const u = PALETTE_REGION_U[region]
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u, 0.5)
  }
  return geo
}

const prop = (id: string) => ({ id }) as unknown as WorldPropEntry

describe('mergeStaticPlacements', () => {
  it('merges distinct props with per-vertex linear palette colors, optics, and unit normals', () => {
    const boxA = makeRegionBox('primary', 1)
    const boxB = makeRegionBox('eye', 1)

    const entries: StaticMergeEntry[] = [
      {
        placementIndex: 0,
        placement: { id: 'prop_crate', position: [0, 0.5, 0], rotationY: Math.PI / 2, scale: [2, 1, 0.5] },
        item: prop('prop_crate'),
        geometry: boxA,
        palette: PALETTE_A,
      },
      {
        placementIndex: 5,
        placement: { id: 'prop_lantern', position: [10, 0.5, 0] },
        item: prop('prop_lantern'),
        geometry: boxB,
        palette: PALETTE_B,
        optics: { glass: 0.42, glow: { region: 'eye', strength: 1.5 } },
      },
    ]

    const merged = mergeStaticPlacements(entries)
    try {
      expect(merged.triangles).toBe(24) // 12 tris per box
      expect(merged.ranges).toHaveLength(2)
      expect(merged.ranges[0]).toMatchObject({ startTri: 0, endTri: 12, placementIndex: 0 })
      expect(merged.ranges[1]).toMatchObject({ startTri: 12, endTri: 24, placementIndex: 5 })

      // Uses Uint16Array index when vertex count < 65536.
      expect(merged.geometry.getIndex()!.array).toBeInstanceOf(Uint16Array)

      // Normals remain unit length even under non-uniform scale [2, 1, 0.5].
      const norm = merged.geometry.getAttribute('normal')
      for (let i = 0; i < norm.count; i++) {
        const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i))
        expect(len).toBeCloseTo(1, 5)
      }

      // First box carries PALETTE_A.primary in linear RGB and zero optics.
      const baseAttr = merged.geometry.getAttribute('aPolyBase')
      const opticsAttr = merged.geometry.getAttribute('aPolyOptics')
      const expectedA = new Color(PALETTE_A.primary)
      expect(baseAttr.getX(0)).toBeCloseTo(expectedA.r, 5)
      expect(baseAttr.getY(0)).toBeCloseTo(expectedA.g, 5)
      expect(baseAttr.getZ(0)).toBeCloseTo(expectedA.b, 5)
      expect(opticsAttr.getX(0)).toBe(0)
      expect(opticsAttr.getY(0)).toBe(0)

      // Second box carries PALETTE_B.eye in linear RGB + glass=0.42 + glow=1.5.
      const firstB = boxA.getAttribute('position').count
      const expectedB = new Color(PALETTE_B.eye)
      expect(baseAttr.getX(firstB)).toBeCloseTo(expectedB.r, 5)
      expect(baseAttr.getY(firstB)).toBeCloseTo(expectedB.g, 5)
      expect(baseAttr.getZ(firstB)).toBeCloseTo(expectedB.b, 5)
      expect(opticsAttr.getX(firstB)).toBeCloseTo(0.42, 5)
      expect(opticsAttr.getY(firstB)).toBeCloseTo(1.5, 5)
    } finally {
      merged.geometry.dispose()
      boxA.dispose()
      boxB.dispose()
    }
  })

  it('supports real Three.js Raycaster picking back to each source placement', () => {
    const box = makeRegionBox('primary', 1)
    const entries: StaticMergeEntry[] = [
      { placementIndex: 10, placement: { id: 'prop_west', position: [-6, 0.5, 0] }, item: prop('prop_west'), geometry: box, palette: PALETTE_A },
      { placementIndex: 20, placement: { id: 'prop_mid', position: [0, 0.5, 0] }, item: prop('prop_mid'), geometry: box, palette: PALETTE_B },
      { placementIndex: 30, placement: { id: 'prop_east', position: [6, 0.5, 0] }, item: prop('prop_east'), geometry: box, palette: PALETTE_A },
    ]
    const merged = mergeStaticPlacements(entries)
    const mesh = new Mesh(merged.geometry, new MeshBasicMaterial())
    const raycaster = new Raycaster()
    try {
      for (const [x, expectedId, expectedIdx] of [[-6, 'prop_west', 10], [0, 'prop_mid', 20], [6, 'prop_east', 30]] as const) {
        raycaster.set(new Vector3(x, 0.5, 5), new Vector3(0, 0, -1))
        const hits = raycaster.intersectObject(mesh, false)
        expect(hits.length).toBeGreaterThan(0)
        const picked = pickStaticBatchPlacement(merged.ranges, hits[0]!.faceIndex!)
        expect(picked?.item.id).toBe(expectedId)
        expect(picked?.placementIndex).toBe(expectedIdx)
      }
      expect(pickStaticBatchPlacement(merged.ranges, -1)).toBeNull()
      expect(pickStaticBatchPlacement(merged.ranges, 9999)).toBeNull()
    } finally {
      merged.geometry.dispose()
      mesh.material.dispose()
      box.dispose()
    }
  })

  it('switches to Uint32Array index when merged vertex count reaches 65,536', () => {
    const box = makeRegionBox('primary', 1) // 24 vertices
    const count = Math.ceil(65_536 / 24)
    const entries: StaticMergeEntry[] = Array.from({ length: count }, (_, i) => ({
      placementIndex: i,
      placement: { id: 'prop_crate', position: [i * 0.1, 0, 0] as const },
      item: prop('prop_crate'),
      geometry: box,
      palette: PALETTE_A,
    }))
    const merged = mergeStaticPlacements(entries)
    try {
      expect(merged.geometry.getIndex()!.array).toBeInstanceOf(Uint32Array)
      expect(merged.triangles).toBe(count * 12)
    } finally {
      merged.geometry.dispose()
      box.dispose()
    }
  })

  it('bakes 2-region emissives and translucent optics into aPolyOptics', () => {
    const boxA = makeRegionBox('accent', 1)
    const boxB = makeRegionBox('eye', 1)
    const merged = mergeStaticPlacements([
      {
        placementIndex: 0,
        placement: { id: 'prop_dual_a', position: [0, 2, 0] },
        item: prop('prop_dual_a'),
        geometry: boxA,
        palette: PALETTE_A,
        optics: { glows: [{ region: 'accent', strength: 1.4 }, { region: 'eye', strength: 0.9 }] },
      },
      {
        placementIndex: 1,
        placement: { id: 'prop_dual_b', position: [2, 2, 0] },
        item: prop('prop_dual_b'),
        geometry: boxB,
        palette: PALETTE_B,
        optics: { glows: [{ region: 'accent', strength: 1.4 }, { region: 'eye', strength: 0.9 }] },
      },
    ])
    const holo = mergeStaticPlacements([
      {
        placementIndex: 2,
        placement: { id: 'prop_holo', position: [0, 2, 0] },
        item: prop('prop_holo'),
        geometry: boxA,
        palette: PALETTE_A,
        optics: { translucent: { opacity: 0.55, fresnel: 1.1 } },
      },
    ])
    try {
      const opt = merged.geometry.getAttribute('aPolyOptics')
      expect(opt.getY(0)).toBeCloseTo(1.4, 5)
      expect(opt.getY(boxA.getAttribute('position').count)).toBeCloseTo(0.9, 5)
      const hOpt = holo.geometry.getAttribute('aPolyOptics')
      expect(hOpt.getX(0)).toBeCloseTo(0.55, 5)
      expect(hOpt.getY(0)).toBeCloseTo(1.1, 5)
    } finally {
      merged.geometry.dispose()
      holo.geometry.dispose()
      boxA.dispose()
      boxB.dispose()
    }
  })

  it('throws loudly on empty input or missing required attributes', () => {
    expect(() => mergeStaticPlacements([])).toThrow(/empty/i)
    const broken = new BufferGeometry()
    broken.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
    expect(() =>
      mergeStaticPlacements([
        { placementIndex: 0, placement: { id: 'prop_bad', position: [0, 0, 0] }, item: prop('prop_bad'), geometry: broken, palette: PALETTE_A },
      ]),
    ).toThrow(/prop_bad/)
    broken.dispose()
  })
})
