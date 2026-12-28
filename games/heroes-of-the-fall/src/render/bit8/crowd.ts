import type { SimUnit } from '../../sim/step'
import type { Offset } from './format'

/** Largest offset of a unit from its true position, in world pixels. */
export const MAX_OFFSET = 4
/** Largest speed of an offset, in world pixels in one second. */
export const OFFSET_SPEED = 10
/** Units nearer than this move apart. */
const SPACING = 10
/** Below this distance, the direction between two units comes mostly from their ids. */
const CLOSE = 3
/** A target changes only when the new one is this far away, so a unit that stands does not shake. */
const DEAD_ZONE = 0.75
const PASSES = 4
/** Longest step of time, so an offset does not jump after a slow frame. */
const MAX_STEP_S = 1 / 30

type CrowdUnit = Pick<SimUnit, 'id' | 'kind' | 'isAir' | 'isColossal'>
interface Shift {
  x: number
  y: number
  goalX: number
  goalY: number
}
interface Body {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly air: boolean
  readonly fixed: boolean
  dx: number
  dy: number
}

const ZERO: Offset = [0, 0]

/** Direction for two units on the same point. It depends only on the two ids. */
function pairAngle(low: number, high: number): number {
  const h = Math.imul(Math.imul(low, 374761393) ^ Math.imul(high, 668265263), 1274126177)
  return (((h ^ (h >>> 15)) >>> 0) / 0x100000000) * Math.PI * 2
}

function limit(b: Body): void {
  const len = Math.hypot(b.dx, b.dy)
  if (len <= MAX_OFFSET) return
  b.dx *= MAX_OFFSET / len
  b.dy *= MAX_OFFSET / len
}

/** Offsets that move crowded units apart. The result depends only on ids and positions. */
export function spreadCrowd(bodies: Body[]): void {
  bodies.sort((a, b) => a.id - b.id)
  const pairs: (readonly [a: Body, b: Body, x: number, y: number, space: number])[] = []
  const reach = SPACING + MAX_OFFSET * 2
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]!
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]!
      const x = b.x - a.x
      const y = b.y - a.y
      if (a.air !== b.air || Math.abs(x) >= reach || Math.abs(y) >= reach) continue
      const own = Math.max(0, CLOSE - Math.hypot(x, y))
      const angle = own > 0 ? pairAngle(a.id, b.id) : 0
      pairs.push([a, b, x + Math.cos(angle) * own, y + Math.sin(angle) * own, SPACING + own])
    }
  }
  for (let pass = 0; pass < PASSES; pass++) {
    for (const [a, b, x0, y0, space] of pairs) {
      const x = x0 + b.dx - a.dx
      const y = y0 + b.dy - a.dy
      const d = Math.hypot(x, y)
      if (d >= space) continue
      const push = (space - d) / 2 / Math.max(d, 1)
      if (!a.fixed) {
        a.dx -= x * push
        a.dy -= y * push
        limit(a)
      }
      if (!b.fixed) {
        b.dx += x * push
        b.dy += y * push
        limit(b)
      }
    }
  }
}

/**
 * Render-only offsets of crowded units. They make the units of a dense group easier to see. The
 * simulation, the hits, the danger rings and the input do not use them.
 */
export class CrowdSpread {
  private readonly shifts = new Map<number, Shift>()

  clear(): void {
    this.shifts.clear()
  }

  of(id: number): Offset {
    const s = this.shifts.get(id)
    return s ? [s.x, s.y] : ZERO
  }

  /** `anchorId` is the hero of the player. It keeps its true position, and the others move away from it. */
  update(units: readonly CrowdUnit[], at: (id: number) => { readonly x: number; readonly y: number }, anchorId: number | null, seconds: number): void {
    const bodies: Body[] = []
    for (const u of units) {
      // A titan is much larger than the crowd, so its position does not push the units at its feet.
      if (u.isColossal) continue
      const p = at(u.id)
      const fixed = u.id === anchorId || u.kind === 'turret' || u.kind === 'tesla'
      bodies.push({ id: u.id, x: p.x, y: p.y, air: u.isAir, fixed, dx: 0, dy: 0 })
    }
    spreadCrowd(bodies)
    const step = OFFSET_SPEED * Math.min(MAX_STEP_S, seconds)
    const live = new Set<number>()
    for (const b of bodies) {
      live.add(b.id)
      let s = this.shifts.get(b.id)
      if (!s) {
        s = { x: 0, y: 0, goalX: 0, goalY: 0 }
        this.shifts.set(b.id, s)
      }
      if (Math.hypot(b.dx - s.goalX, b.dy - s.goalY) > DEAD_ZONE || (b.dx === 0 && b.dy === 0)) {
        s.goalX = b.dx
        s.goalY = b.dy
      }
      const x = s.goalX - s.x
      const y = s.goalY - s.y
      const left = Math.hypot(x, y)
      const part = left > step ? step / left : 1
      s.x += x * part
      s.y += y * part
    }
    for (const id of this.shifts.keys()) if (!live.has(id)) this.shifts.delete(id)
  }
}
