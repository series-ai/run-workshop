import type { SimUnit } from '../../sim/step'
import { clipFrame, clipMs, contactMs, walkMs, type Bit8Art } from './art'
import type { Bit8Clip, Bit8Manifest, Bit8Sprite, Offset } from './format'

/** Height of an air unit above its shadow, in world pixels. */
export const AIR_LIFT = 9

/** Drawing offset of an air unit. A sprite that floats in its own frame needs less. */
export function liftOf(isAir: boolean, s: Pick<Bit8Sprite, 'hover'> | undefined): number {
  return isAir ? Math.max(0, AIR_LIFT - (s?.hover ?? 0)) : 0
}
/** A body stays on the ground for this time after its death clip. */
const CORPSE_MS = 1100
const CORPSE_BLINK_MS = 350
const MAX_CORPSES = 40
/** The white frame at the start of a hit. */
const FLASH_MS = 70
/** Shortest time between two flashes. Without it, a unit under constant fire stays white. */
const FLASH_GAP_MS = 320

type UnitLook = Pick<SimUnit, 'id' | 'kind' | 'team' | 'spriteId' | 'hullDir' | 'turretDir' | 'atkAnim' | 'hitFlash' | 'isAir' | 'carryResources'>

/**
 * Art id of a unit. Some units borrow the sprite id of another unit in the state, so the kind and the
 * team come first: a turret is not a tank, and a rogue trooper is not an ally.
 */
export function unitArtId(u: Pick<SimUnit, 'kind' | 'team' | 'spriteId' | 'carryResources'>, manifest: Pick<Bit8Manifest, 'sprites' | 'missing'>): string {
  const known = (id: string) => id in manifest.sprites || manifest.missing.includes(id)
  const loaded = u.kind === 'harvester' && (u.carryResources ?? 0) > 0 ? [`${u.spriteId}.loaded`] : []
  const ids = u.team === 'ally' ? [...loaded, `kind:${u.kind}`, u.spriteId] : [`${u.spriteId}.rogue`, `${u.spriteId}.enemy`, u.spriteId]
  const id = ids.find(known)
  if (!id) throw new Error(`Unit ${u.kind} (${u.team}, ${u.spriteId}) is not in the art table`)
  return id
}

interface Motion {
  artId: string
  x: number
  y: number
  /** Distance on the ground since the unit appeared, in world pixels. */
  travel: number
  dir: number
  air: boolean
  atkAnim: number
  hitFlash: number
  attackAt: number
  hitAt: number
  flashAt: number
  /** Turret direction on the screen, 0..15. It turns to `turretDir` one step at a time. */
  aim: number
  aimAt: number
}

export interface Corpse {
  readonly artId: string
  readonly x: number
  readonly y: number
  readonly dir: number
  readonly aim: number
  readonly air: boolean
  readonly at: number
}

interface Pose {
  readonly clip: Bit8Clip
  readonly frame: number
}

const NEVER = -1e9
/** Time for a turret to turn by one of its 16 directions. */
const AIM_STEP_MS = 40
/** Time of the flash at the muzzle after a shot. */
const MUZZLE_MS = 110

/** A shot leaves in the direction of the state, so a turret that fires goes there immediately. */
function turnAim(m: Motion, target: number, fires: boolean, ms: number): void {
  if (fires || m.aim === target) {
    m.aim = target
    m.aimAt = ms
    return
  }
  while (m.aim !== target && ms - m.aimAt >= AIM_STEP_MS) {
    m.aim = (m.aim + (((target - m.aim + 16) % 16) <= 8 ? 1 : 15)) % 16
    m.aimAt += AIM_STEP_MS
  }
}

const MUZZLE: Readonly<Record<string, string>> = {
  V: 'vanguard', HV: 'vanguard', E: 'hollow', HE: 'hollow', K: 'kraxen', HK: 'kraxen', S: 'solaris', HS: 'solaris', HN: 'frontier', kind: 'vanguard',
}

function socketAt(id: string, s: Bit8Sprite, dir: number, pose: Pose): Offset {
  const socket = s.mount?.[dir]?.[pose.clip.col + pose.frame]
  if (!socket) throw new Error(`${id} has a turret and no socket for direction ${dir}`)
  return socket
}

/** Draw a unit that stands, with its turret, for the menus. `dir` is one of the 8 game directions. */
export function drawStill(ctx: CanvasRenderingContext2D, art: Bit8Art, id: string, dir: number, x: number, y: number, scale: number): void {
  const s = art.need(id)
  const pose = { clip: art.clip(s, 'idle'), frame: 0 }
  art.drawBody(ctx, s, pose.clip, pose.frame, dir, x, y, scale)
  const turret = art.sprite(`${id}#turret`)
  if (!turret) return
  const [tx, ty] = socketAt(id, s, dir, pose)
  art.drawBody(ctx, turret, art.clip(turret, 'idle'), 0, dir * 2, x + tx * scale, y + ty * scale, scale)
}

/** Muzzle flash of a unit from the letters at the start of its id. The arc spire is a Solaris machine. */
export function muzzleOf(artId: string): string {
  if (artId === 'kind:tesla') return 'fx:muzzle-solaris'
  const faction = MUZZLE[/^[a-zA-Z]+/.exec(artId)?.[0] ?? '']
  if (!faction) throw new Error(`${artId} has no faction`)
  return `fx:muzzle-${faction}`
}

/**
 * Render-only animation state. It reads changes in the state of the simulation (a shot, a hit, a unit
 * that is gone) and gives each one a clip. It never writes to the simulation.
 */
export class UnitAnimator {
  private readonly motion = new Map<number, Motion>()
  corpses: Corpse[] = []

  clear(): void {
    this.motion.clear()
    this.corpses = []
  }

  /** Read one state. `ms` is the render clock of the fight: it stops when the game is paused. */
  observe(
    units: readonly UnitLook[],
    artId: (u: UnitLook) => string,
    at: (u: UnitLook) => { readonly x: number; readonly y: number },
    ms: number,
    rises: (x: number, y: number) => boolean,
    /** Drawing offset of a unit. The body of a dead unit stays where the unit was drawn. */
    shift: (id: number) => Offset = () => [0, 0],
  ): void {
    const live = new Set<number>()
    for (const u of units) {
      live.add(u.id)
      const p = at(u)
      const m = this.motion.get(u.id)
      if (!m) {
        this.motion.set(u.id, {
          artId: artId(u), x: p.x, y: p.y, travel: 0, dir: u.hullDir, air: u.isAir,
          atkAnim: u.atkAnim, hitFlash: u.hitFlash,
          attackAt: u.atkAnim > 0 ? ms : NEVER, hitAt: NEVER, flashAt: NEVER,
          aim: u.turretDir * 2, aimAt: ms,
        })
        continue
      }
      if (u.atkAnim > m.atkAnim) m.attackAt = ms
      if (u.hitFlash > m.hitFlash) {
        m.hitAt = ms
        if (ms - m.flashAt >= FLASH_GAP_MS) m.flashAt = ms
      }
      m.travel += Math.hypot(p.x - m.x, p.y - m.y)
      m.x = p.x
      m.y = p.y
      m.dir = u.hullDir
      turnAim(m, u.turretDir * 2, u.atkAnim > 0, ms)
      m.atkAnim = u.atkAnim
      m.hitFlash = u.hitFlash
    }
    if (this.motion.size > live.size) {
      for (const [id, m] of this.motion) {
        if (live.has(id)) continue
        this.motion.delete(id)
        // A husk rises from this body: the husk is the corpse.
        if (rises(m.x, m.y)) continue
        const [dx, dy] = shift(id)
        this.corpses.push({ artId: m.artId, x: m.x + dx, y: m.y + dy, dir: m.dir, aim: m.aim, air: m.air, at: ms })
      }
      if (this.corpses.length > MAX_CORPSES) this.corpses.splice(0, this.corpses.length - MAX_CORPSES)
    }
  }

  /** Time since the last hit started. */
  sinceHit(id: number, ms: number): number {
    return ms - (this.motion.get(id)?.hitAt ?? NEVER)
  }

  /** True for the white frame of a hit. */
  flashes(id: number, ms: number): boolean {
    return ms - (this.motion.get(id)?.flashAt ?? NEVER) < FLASH_MS
  }

  private attackPose(art: Bit8Art, s: Bit8Sprite, id: number, ms: number): Pose | null {
    const clip = s.clips.attack
    if (!clip) return null
    // The state changes when the shot leaves, so the clip starts on its contact frame.
    const t = ms - (this.motion.get(id)?.attackAt ?? NEVER) + contactMs(clip)
    return t < clipMs(clip) ? { clip, frame: clipFrame(clip, t) } : null
  }

  /** `attacks` is false for a hull that moves: its turret fires, and its legs continue to walk. */
  private bodyPose(art: Bit8Art, s: Bit8Sprite, id: number, moving: boolean, ms: number, attacks: boolean): Pose {
    const attack = attacks ? this.attackPose(art, s, id, ms) : null
    if (attack) return attack
    const hit = s.clips.hit
    const t = this.sinceHit(id, ms)
    if (hit && !moving && t < clipMs(hit)) return { clip: hit, frame: clipFrame(hit, t) }
    const offset = (id % 13) * 97
    const walk = moving ? s.clips.walk : undefined
    if (walk) return { clip: walk, frame: clipFrame(walk, walkMs(walk, this.motion.get(id)?.travel ?? 0) + offset) }
    const clip = art.clip(s, 'idle')
    return { clip, frame: clipFrame(clip, ms + offset) }
  }

  draw(ctx: CanvasRenderingContext2D, art: Bit8Art, id: string, u: UnitLook, x: number, y: number, moving: boolean, ms: number): void {
    const s = art.need(id)
    const turret = art.sprite(`${id}#turret`)
    const pose = this.bodyPose(art, s, u.id, moving, ms, !turret || !moving)
    const top = y - liftOf(u.isAir, s)
    const flash = this.flashes(u.id, ms)
    art.drawShadow(ctx, s, pose.clip, pose.frame, u.hullDir, x, y)
    const put = flash ? art.drawFlash.bind(art) : art.drawBody.bind(art)
    put(ctx, s, pose.clip, pose.frame, u.hullDir, x, top)
    if (turret) {
      const [tx, ty] = socketAt(id, s, u.hullDir, pose)
      const idle = art.clip(turret, 'idle')
      const t = this.attackPose(art, turret, u.id, ms) ?? { clip: idle, frame: clipFrame(idle, ms) }
      put(ctx, turret, t.clip, t.frame, this.aimOf(u), x + tx, top + ty)
    }
    const since = ms - (this.motion.get(u.id)?.attackAt ?? NEVER)
    if (since < 0 || since >= MUZZLE_MS) return
    const at = this.muzzleAt(art, id, u, x, y, ms)
    if (at) art.drawAimed(ctx, muzzleOf(id), at[0], at[1], (((turret ? u.turretDir : u.hullDir) - 2) * Math.PI) / 4, Math.floor(since / 40))
  }

  private aimOf(u: UnitLook): number {
    return this.motion.get(u.id)?.aim ?? u.turretDir * 2
  }

  /** Muzzle of the weapon that aims at the target, for a unit at a point on the ground. */
  muzzleAt(art: Bit8Art, id: string, u: UnitLook, x: number, y: number, ms: number): Offset | null {
    const s = art.sprite(id)
    if (!s) return null
    const top = y - liftOf(u.isAir, s)
    const turret = art.sprite(`${id}#turret`)
    if (!turret) {
      const m = s.muzzle?.[u.hullDir]
      return m ? [x + m[0], top + m[1]] : null
    }
    const m = turret.muzzle?.[u.turretDir * 2]
    if (!m) return null
    const [tx, ty] = socketAt(id, s, u.hullDir, this.bodyPose(art, s, u.id, false, ms, true))
    return [x + tx + m[0], top + ty + m[1]]
  }

  drawCorpses(ctx: CanvasRenderingContext2D, art: Bit8Art, ms: number, visible: (x: number, y: number) => boolean): void {
    let kept = 0
    for (const c of this.corpses) {
      const s = art.sprite(c.artId)
      const clip = s?.clips.death
      if (!s || !clip) continue
      const t = ms - c.at
      const total = clipMs(clip) + CORPSE_MS
      if (t >= total) continue
      this.corpses[kept++] = c
      if (!visible(c.x, c.y) || (t > total - CORPSE_BLINK_MS && Math.floor(t / 60) % 2 === 1)) continue
      const x = Math.round(c.x)
      const y = Math.round(c.y)
      const frame = clipFrame(clip, t)
      const fall = c.air ? Math.max(0, Math.round(liftOf(true, s) * (1 - t / clipMs(clip)))) : 0
      art.drawShadow(ctx, s, clip, frame, c.dir, x, y)
      art.drawBody(ctx, s, clip, frame, c.dir, x, y - fall)
      const turret = art.sprite(`${c.artId}#turret`)
      if (!turret) continue
      const [tx, ty] = socketAt(c.artId, s, c.dir, { clip, frame })
      const fallen = art.clip(turret, 'death')
      art.drawBody(ctx, turret, fallen, clipFrame(fallen, t), c.aim, x + tx, y - fall + ty)
    }
    this.corpses.length = kept
  }
}
