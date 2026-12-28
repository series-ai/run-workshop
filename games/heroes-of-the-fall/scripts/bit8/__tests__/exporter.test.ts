import { describe, expect, it } from 'vitest'
import { composeSprite, dirRows, MissingArtError, type FrameGrid } from '../compose.ts'
import { SPRITES } from '../config.ts'
import { assertComplete, groundLayers, hullRise, idleExtent, packSheet, pickArt, rimPixels, turretOf } from '../export.ts'
import { encodeTtf } from '../font.ts'
import { checkEntity, DIR_ORDER, type Entity } from '../pack.ts'
import { decodeRedChannel, encodePng } from '../png.ts'
import { ANCHOR, CELL, colorOf, entity, inkOf, pack } from './synthetic.ts'

const NEEDS = ['idle', 'walk', 'attack', 'hit', 'death'] as const
const walker = () =>
  entity('walker', 'd8', [
    { name: 'walk', frames: 2, stride: 2048 },
    { name: 'idle', frames: 1 },
    { name: 'attack', frames: 3, contact: 1, sockets: { muzzle: (r, f) => [r, -f] } },
    { name: 'hit', frames: 1 },
    { name: 'death', frames: 1 },
  ])
const finder = (...entities: readonly Entity[]) => {
  const p = pack('run-bit8-test', entities)
  return (slug: string) => (slug === p.slug ? p : null)
}
const compose = (e: Entity, needs: readonly string[] = NEEDS) => composeSprite({ id: 'T1', needs }, { pack: 'test', asset: e.id }, finder(e))

/** Color of the pixel on the anchor of one frame. */
const anchorPixel = (g: FrameGrid, row: number, col: number): number =>
  g.data[(row * g.cellH + g.ay) * g.cellW * g.cols + col * g.cellW + g.ax]!

describe('ground stack', () => {
  const material = (id: string, walk: boolean) => ({ id, materialCode: 1, order: 2, ramp: id, walk })
  const layer = (slug: string, name: string, order: number) => ({ pack: slug, terrainSet: `${slug}-set`, material: name, order })
  const land = { ...pack('land', []), terrain: [{ id: 'land-set', layers: [], materials: [material('water', false), material('road', true), material('grass', true)] }] }
  const LAYERS = [layer('land', 'water', 3), layer('field', 'creep', 2), layer('land', 'road', 1), layer('land', 'grass', 0)]
  const read = (layers: readonly ReturnType<typeof layer>[], id = 'land') => {
    const field = { ...pack('field', []), terrain: [{ id: 'field-set', layers: [], materials: [material('creep', true)], stacks: [{ id: 'land', layers }] }] }
    return groundLayers(field, id, (slug) => (slug === 'field' ? field : slug === 'land' ? land : null))
  }

  it('uses the order of the stack and not the order of the material', () => {
    expect(Object.entries(read(LAYERS)).map(([role, l]) => [role, l.material, l.order])).toEqual([
      ['primary', 'grass', 0], ['secondary', 'road', 1], ['accent', 'creep', 2], ['hazard', 'water', 3],
    ])
  })

  it('refuses a stack that is not there, not complete, or with a wrong order', () => {
    expect(() => read(LAYERS, 'moon')).toThrow(/no ground stack moon/)
    expect(() => read(LAYERS.slice(1))).toThrow(/expected 4 layers/)
    expect(() => read([layer('land', 'water', 2), ...LAYERS.slice(1)])).toThrow(/4 different orders/)
    expect(() => read([layer('land', 'lava', 3), ...LAYERS.slice(1)])).toThrow(/has no lava/)
    expect(() => read([layer('land', 'water', 2), layer('field', 'creep', 3), ...LAYERS.slice(2)])).toThrow(/water is not the highest layer/)
  })
})

describe('direction order', () => {
  it('uses the N-first clockwise order of the pack', () => {
    expect(dirRows({ id: 'a', dirs: 'd8' })).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(dirRows({ id: 'a', dirs: 'd16' })).toEqual([0, 2, 4, 6, 8, 10, 12, 14])
    expect(dirRows({ id: 'a', dirs: 'd1' })).toEqual([0])
  })

  it('keeps each direction of the sheet in its own row', () => {
    const { body } = compose(walker())
    for (let row = 0; row < 8; row++) expect(anchorPixel(body, row, 0)).toBe(colorOf(inkOf(row, 2)))
  })

  it('changes the colors that the art source names, and refuses a color that the palette does not have', () => {
    const e = walker()
    const draw = (recolor: Record<string, string>) => composeSprite({ id: 'T1', needs: ['idle'] }, { pack: 'test', asset: e.id, recolor }, finder(e)).body
    // The idle frame of row 0 has ink 3 and the one of row 1 has ink 11.
    const body = draw({ '#030303': '#c4424e' })
    expect([anchorPixel(body, 0, 0), anchorPixel(body, 1, 0)]).toEqual([0xc4424eff, colorOf(11)])
    expect(() => draw({ '#123456': '#000000' })).toThrow(/no color #123456/)
  })

  it('takes one row for an art source with one direction', () => {
    const e = walker()
    const { body } = composeSprite({ id: 'T1', needs: ['idle'] }, { pack: 'test', asset: e.id, dir: 'S' }, finder(e))
    expect(body.rows).toBe(1)
    expect(anchorPixel(body, 0, 0)).toBe(colorOf(inkOf(4, 2)))
  })

  it('exports all 16 aims of a turret', () => {
    const turret = entity('gun', 'd16', [{ name: 'idle', frames: 1 }])
    const { body } = composeSprite({ id: 'T#turret', needs: ['idle'], aims: 16 }, { pack: 'test', asset: 'gun' }, finder(turret))
    expect(body.rows).toBe(DIR_ORDER.d16.length)
    expect(anchorPixel(body, 5, 0)).toBe(colorOf(inkOf(5, 0)))
  })

  it('refuses a turret with 8 directions and a walk clip with one direction', () => {
    const e = walker()
    expect(() => composeSprite({ id: 'T1', needs: ['idle'], aims: 16 }, { pack: 'test', asset: e.id }, finder(e))).toThrow(/no 16 directions/)
    expect(() => compose(entity('post', 'd1', [{ name: 'idle', frames: 1 }, { name: 'walk', frames: 1 }]), ['idle', 'walk'])).toThrow(/no directions/)
  })
})

describe('anchors', () => {
  it('trims the cell and keeps the anchor on the same pixel', () => {
    const { body } = compose(walker())
    expect([body.cellW, body.cellH, body.ax, body.ay]).toEqual([2, 2, 0, 1])
  })

  it('refuses an anchor out of the cell or between pixels', () => {
    expect(() => checkEntity({ ...walker(), anchor: { x: CELL, y: ANCHOR.y } }, 'test')).toThrow(/anchor 8,6 is out of the 8x8 cell/)
    expect(() => checkEntity({ ...walker(), anchor: { x: 2.5, y: 1 } }, 'test')).toThrow(/not an integer/)
  })
})

describe('frames and sockets', () => {
  it('gives the stride of the walk clip in pixels, and refuses a walk clip with none', () => {
    expect(compose(walker()).clips.map((c) => c.stride)).toEqual([undefined, 8, undefined, undefined, undefined])
    const e = entity('slider', 'd8', [{ name: 'idle', frames: 1 }, { name: 'walk', frames: 2 }])
    expect(() => compose(e, ['idle', 'walk'])).toThrow(/slider\/walk: the walk clip has no stride/)
  })
  it('accepts a correct entity', () => expect(checkEntity(walker(), 'test').id).toBe('walker'))

  it('puts idle first and keeps the count and the contact frame of each clip', () => {
    const { clips, body } = compose(walker())
    expect(clips.map((c) => [c.name, c.ticks.length])).toEqual([['idle', 1], ['walk', 2], ['attack', 3], ['hit', 1], ['death', 1]])
    expect(clips.find((c) => c.name === 'attack')?.contact).toBe(1)
    expect(body.cols).toBe(8)
  })

  it('reads the muzzle at the contact frame', () => {
    expect(compose(walker()).muzzle).toEqual(DIR_ORDER.d8.map((_, r) => [r, -1]))
  })

  it('refuses a tick list, an event or a socket table of the wrong size', () => {
    const e = walker()
    const change = (patch: object) => ({ ...e, clips: e.clips.map((c) => (c.name === 'attack' ? { ...c, ...patch } : c)) })
    expect(() => checkEntity(change({ ticks: [6, 6] }), 'test')).toThrow(/3 frames but 2 tick values/)
    expect(() => checkEntity(change({ events: [{ frame: 3, name: 'contact' }] }), 'test')).toThrow(/at frame 3 of 3/)
    expect(() => checkEntity(change({ sockets: { muzzle: [[[0, 0]]] } }), 'test')).toThrow(/not a 8x3 table/)
  })

  it('refuses a clip that is out of its sheet', () => {
    const e = walker()
    const wide = { ...e, clips: e.clips.map((c) => (c.name === 'death' ? { ...c, block: { ...c.block, col: 8 } } : c)) }
    const p = pack('run-bit8-test', [e])
    const find = () => ({ ...p, entities: new Map([[wide.id, wide]]) })
    expect(() => composeSprite({ id: 'T1', needs: NEEDS }, { pack: 'test', asset: e.id }, find)).toThrow(/out of the 64x64 sheet/)
  })

  it('refuses art without a clip or a contact event that the game needs', () => {
    expect(() => compose(entity('mute', 'd8', [{ name: 'idle', frames: 1 }]))).toThrow(/has no clip walk/)
    const noEvent = entity('mute', 'd8', [{ name: 'idle', frames: 1 }, { name: 'attack', frames: 2 }])
    expect(() => compose(noEvent, ['idle', 'attack'])).toThrow(/no contact event/)
  })

  it('measures the float of a sprite, and the height of a hull with its turret', () => {
    const e = walker()
    expect(idleExtent(compose(e))).toEqual({ rise: 1, reach: 1, hover: 0 })
    const flyer = { ...e, anchor: { x: ANCHOR.x, y: ANCHOR.y + 1 } }
    const art = { pack: 'test', asset: e.id }
    const p = pack('run-bit8-test', [e])
    const flying = composeSprite({ id: 'T1', needs: ['idle'] }, art, () => ({ ...p, entities: new Map([[e.id, flyer]]) }))
    expect(idleExtent(flying).hover).toBe(1)
    const hull = entity('hull', 'd8', [{ name: 'idle', frames: 1, sockets: { turret: () => [0, -5] } }])
    const both = composeSprite({ id: 'T2', needs: ['idle'] }, { pack: 'test', asset: 'hull' }, finder(hull), 'turret')
    expect(hullRise(both, compose(e))).toBe(6)
  })

  it('refuses a hull without a turret socket', () => {
    const e = walker()
    expect(() => composeSprite({ id: 'T1', needs: NEEDS }, { pack: 'test', asset: e.id }, finder(e), 'turret')).toThrow(/no turret socket/)
  })
})

describe('plateau rims', () => {
  it('reads frame 0 as mask 1 and measures from the anchor', () => {
    const p = pack('run-bit8-test', [entity('rim', 'd1', [{ name: 'mask', frames: 14 }])])
    const pixels = rimPixels(p, 'rim', 'mask', 'base')
    expect(new Set(pixels.map((q) => q.mask))).toEqual(new Set(Array.from({ length: 14 }, (_, i) => i + 1)))
    expect(pixels.filter((q) => q.mask === 5 && q.x === 0 && q.y === 0).map((q) => q.color)).toEqual([inkOf(0, 4)])
  })

  it('refuses a rim without all masks, and an id that does not exist', () => {
    const p = pack('run-bit8-test', [entity('rim', 'd1', [{ name: 'mask', frames: 13 }])])
    expect(() => rimPixels(p, 'rim', 'mask', 'base')).toThrow(/expected 14 frames, got 13/)
    expect(() => rimPixels(p, 'rim', 'alt', 'base')).toThrow(/got no clip/)
    expect(() => rimPixels(p, 'other', 'mask', 'base')).toThrow(MissingArtError)
  })
})

describe('missing art', () => {
  const spec = { id: 'T1', sheet: 'common', needs: ['idle'], art: [{ pack: 'later', asset: 'a' }, { pack: 'test', asset: 'walker' }] }

  it('uses the first source that exists', () => {
    expect(pickArt(spec, finder(walker()))?.asset).toBe('walker')
    expect(pickArt({ ...spec, art: spec.art.slice(0, 1) }, finder(walker()))).toBeNull()
  })

  it('lists a turret that is not in the pack, and uses it when it arrives', () => {
    const tank = { id: 'T9', sheet: 'common', needs: ['idle'], art: [{ pack: 'test', asset: 'walker' }], turret: 'gun' }
    const gun = entity('gun', 'd16', [{ name: 'idle', frames: 1 }])
    expect(turretOf(tank, tank.art[0]!, finder(walker()))).toEqual({ id: 'T9#turret', wants: 'run-bit8-test/gun', art: null })
    expect(turretOf(tank, tank.art[0]!, finder(walker(), gun))?.art).toEqual({ pack: 'test', asset: 'gun' })
    expect(turretOf(spec, spec.art[1]!, finder(walker()))).toBeNull()
  })

  it('fails with each id in strict mode', () => {
    expect(() => assertComplete({ missing: [] })).not.toThrow()
    const missing = [{ id: 'V3', wants: 'run-bit8-later/a' }, { id: 'K9', wants: 'run-bit8-later/b' }]
    expect(() => assertComplete({ missing })).toThrow(MissingArtError)
    expect(() => assertComplete({ missing })).toThrow(/2 ids[\s\S]*V3 needs run-bit8-later\/a[\s\S]*K9 needs/)
  })

  it('has each id one time in the table', () => {
    const ids = SPRITES.map((s) => s.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })
})

describe('files', () => {
  it('packs grids with no shared pixel', () => {
    const grids = [compose(walker()).body, compose(walker()).body]
    const { image, at } = packSheet(grids)
    for (const g of grids) {
      const p = at.get(g)!
      for (let y = 0; y < g.cellH * g.rows; y++) {
        for (let x = 0; x < g.cellW * g.cols; x++) expect(image.data[(p.y + y) * image.w + p.x + x]).toBe(g.data[y * g.cellW * g.cols + x])
      }
    }
  })

  it('writes a PNG that decodes to the same pixels', () => {
    const data = Uint32Array.from({ length: 12 }, (_, i) => ((i * 20) << 24 | 0xff) >>> 0)
    expect([...decodeRedChannel(encodePng({ w: 4, h: 3, data }), 'test')]).toEqual(Array.from({ length: 12 }, (_, i) => i * 20))
  })

  it('writes a font with a complete maxp table', () => {
    const ttf = Buffer.from(encodeTtf({ rows: 8, glyphs: { ' ': [3, 0, 0, 0, 0, 0, 0, 0, 0], A: [3, 2, 5, 7, 5, 5, 0, 0, 0] } }))
    const tables = new Map(Array.from({ length: ttf.readUInt16BE(4) }, (_, i) => [ttf.toString('latin1', 12 + i * 16, 16 + i * 16), ttf.readUInt32BE(24 + i * 16)]))
    expect(tables.get('maxp')).toBe(32)
    for (const name of ['cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'name', 'post', 'OS/2']) expect(tables.has(name), name).toBe(true)
  })
})
