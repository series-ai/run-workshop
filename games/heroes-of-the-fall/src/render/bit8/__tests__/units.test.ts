import { describe, expect, it } from 'vitest'
import { Bit8Art, clipFrame, contactMs } from '../art'
import { BIT8_SCHEMA, type Bit8Clip, type Bit8Manifest, type Bit8Sprite, type Offset } from '../format'
import { AIR_LIFT, liftOf, muzzleOf, unitArtId, UnitAnimator } from '../units'

const clip = (col: number, frames: number, extra: Partial<Bit8Clip> = {}): Bit8Clip => ({
  col, ticks: Array.from({ length: frames }, () => 6), loop: 'loop', contact: 0, ...extra,
})
const sprite = (extra: Partial<Bit8Sprite>): Bit8Sprite => ({
  sheet: 'common', dirs: 8, body: { x: 0, y: 0, w: 8, h: 8, ax: 4, ay: 7 }, shadow: null, clips: { idle: clip(0, 1) },
  rise: 7, reach: 4, hover: 0, muzzle: null, mount: null, ...extra,
})
const TANK_SOCKET: Offset = [1, -5]
const manifest = {
  schema: BIT8_SCHEMA,
  sheets: { common: 'common.png' },
  sprites: {
    V1: sprite({ clips: { idle: clip(0, 1), attack: clip(1, 3, { loop: 'once', contact: 1 }), death: clip(4, 2, { loop: 'hold' }) }, muzzle: Array.from({ length: 8 }, (_, d) => [d, -3] as const) }),
    V6: sprite({ mount: Array.from({ length: 8 }, () => [TANK_SOCKET]) }),
    'V6#turret': sprite({ dirs: 16, muzzle: Array.from({ length: 16 }, (_, d) => [d, 0] as const) }),
    E1: sprite({}),
    'S16.enemy': sprite({}),
  },
  terrain: {} as Bit8Manifest['terrain'],
  font: { rows: 8, glyphs: {} },
  missing: ['V19.rogue'],
} satisfies Bit8Manifest
const art = new Bit8Art(manifest, new Map())

type Look = Parameters<UnitAnimator['muzzleAt']>[2]
const look = (extra: Partial<Look>): Look => ({
  id: 1, kind: 'trooper', team: 'ally', spriteId: 'V1', hullDir: 2, turretDir: 2, atkAnim: 0, hitFlash: 0, isAir: false, ...extra,
}) as Look

const scene = (id: string) => {
  const anim = new UnitAnimator()
  const see = (units: readonly Look[], ms: number, rises = false) => anim.observe(units, () => id, () => ({ x: 50, y: 60 }), ms, () => rises)
  return { anim, see }
}

describe('unit art id', () => {
  const id = (team: string, spriteId: string) => unitArtId({ kind: 'trooper', team, spriteId, carryResources: 0 } as Parameters<typeof unitArtId>[0], manifest)
  it('gives an enemy its own look first', () => {
    expect(id('ally', 'V1')).toBe('V1')
    expect(id('eldritch', 'S16')).toBe('S16.enemy')
    expect(id('eldritch', 'V19')).toBe('V19.rogue')
  })
  it('refuses an id that is not in the table', () => expect(() => id('ally', 'X9')).toThrow(/not in the art table/))
})

describe('clips', () => {
  it('holds the last frame of a clip that does not loop', () => {
    const c = clip(0, 3, { loop: 'hold', contact: 2 })
    expect([0, 100, 200, 900].map((ms) => clipFrame(c, ms))).toEqual([0, 1, 2, 2])
    expect(clipFrame({ ...c, loop: 'loop' }, 300)).toBe(0)
    expect(contactMs(c)).toBe(200)
  })
  it('knows the faction of each muzzle flash', () => {
    expect([muzzleOf('V1'), muzzleOf('HK3'), muzzleOf('kind:turret'), muzzleOf('kind:tesla')]).toEqual(['fx:muzzle-vanguard', 'fx:muzzle-kraxen', 'fx:muzzle-vanguard', 'fx:muzzle-solaris'])
    expect(() => muzzleOf('Q1')).toThrow(/no faction/)
  })
})

describe('muzzle', () => {
  it('uses the hull direction of a unit with no turret, and the lift of an air unit', () => {
    const { anim } = scene('V1')
    expect(anim.muzzleAt(art, 'V1', look({}), 50, 60, 0)).toEqual([52, 57])
    expect(anim.muzzleAt(art, 'V1', look({ isAir: true }), 50, 60, 0)).toEqual([52, 57 - AIR_LIFT])
  })
  it('uses the turret socket and the turret aim of a hull', () => {
    const { anim } = scene('V6')
    expect(anim.muzzleAt(art, 'V6', look({ hullDir: 0, turretDir: 3 }), 50, 60, 0)).toEqual([50 + 1 + 6, 55])
  })
})

/** Row of the turret sheet that `draw` uses. */
function drawnAim(anim: UnitAnimator, u: Look, ms: number): number {
  const rows: number[] = []
  const ctx = { drawImage: (_: unknown, __: number, sy: number) => rows.push(sy / 8) } as unknown as CanvasRenderingContext2D
  const loaded = new Bit8Art(manifest, new Map([['common', {} as HTMLImageElement]]))
  anim.draw(ctx, loaded, 'V6', u, 50, 60, false, ms)
  return rows.at(-1)!
}

describe('air lift', () => {
  it('adds only the height that the sprite does not have', () => {
    expect([0, 5, 12].map((hover) => liftOf(true, { hover }))).toEqual([AIR_LIFT, AIR_LIFT - 5, 0])
    expect(liftOf(false, { hover: 5 })).toBe(0)
  })
})

describe('turret aim', () => {
  it('turns one step at a time on the short side', () => {
    const { anim, see } = scene('V6')
    see([look({ turretDir: 0 })], 0)
    const u = look({ turretDir: 7 })
    see([u], 40)
    expect(drawnAim(anim, u, 40)).toBe(15)
    see([u], 80)
    expect(drawnAim(anim, u, 80)).toBe(14)
  })
  it('goes to the target immediately when it fires', () => {
    const { anim, see } = scene('V6')
    see([look({ turretDir: 0 })], 0)
    const u = look({ turretDir: 4, atkAnim: 1 })
    see([u], 16)
    // The last call of `draw` is the turret here only because the flash sprite is not in this manifest.
    expect(() => drawnAim(anim, u, 1000)).not.toThrow()
    expect(drawnAim(anim, u, 1000)).toBe(8)
  })
})

describe('corpses', () => {
  it('leaves one body for a unit that is gone, and none when a husk rises from it', () => {
    const a = scene('V1')
    a.see([look({ hullDir: 5 })], 0)
    a.see([], 16)
    expect(a.anim.corpses).toEqual([{ artId: 'V1', x: 50, y: 60, dir: 5, aim: 4, air: false, at: 16 }])
    const b = scene('V1')
    b.see([look({})], 0)
    b.see([], 16, true)
    expect(b.anim.corpses).toEqual([])
  })
  it('does not change the units that it reads', () => {
    const { see } = scene('V1')
    const u = Object.freeze(look({ atkAnim: 3, hitFlash: 2 }))
    expect(() => { see([u], 0); see([u], 16) }).not.toThrow()
  })
})
