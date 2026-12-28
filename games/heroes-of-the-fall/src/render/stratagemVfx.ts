import { STRATAGEM_BY_ID, STRATAGEM_DOCTRINE_BY_ID, type StratagemId } from '../sim/stratagems'
import type { StratagemBeacon } from '../sim/step'
import {
  drawPixelCircle,
  drawPixelDitherDisc,
  drawPixelLine,
  drawPixelParabola,
  drawPixelReticle,
} from '../spriteCache'
import type { Bit8Art } from './bit8/art'
import { drawBeam, drawBlast, drawEdgeDither, drawSkyBeam, fadeRing } from './bit8/effects'

export type DrawTagFn = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  by: number,
  text: string,
  textColor: string,
  borderColor: string,
  bgColor?: string,
) => void

interface PixelParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  fadeColor?: string
  kind: 'spark' | 'smoke' | 'debris' | 'plus' | 'ember'
  age: number
  duration: number
  gravity: number
  drag: number
}

interface ThrownOrbFx {
  fromX: number
  fromY: number
  toX: number
  toY: number
  color: string
  age: number
  duration: number
}

interface DelayedBurst {
  delay: number
  age: number
  x: number
  y: number
  radius: number
  kind: 'cluster-sub' | 'seaf-shell' | 'pod-slam' | 'tesla-arc'
  color: string
  fired: boolean
}

interface ActiveImpactFx {
  kind:
    | 'micro-nova'
    | 'hellbomb-nuke'
    | 'railcannon'
    | 'emp-dome'
    | 'recon-flare'
    | 'nano-repair'
    | 'tank-airlift'
    | 'pod-slam'
    | 'cluster-sub'
    | 'seaf-shell'
    | 'tesla-ignition'
  x: number
  y: number
  radius: number
  age: number
  duration: number
  seed: number
}

interface ScreenFlash {
  color: string
  alpha: number
  age: number
  duration: number
}

function fastRand(seed: number): () => number {
  let s = (seed * 2654435761 + 1013904223) >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return (s >>> 8) / 16777216
  }
}

const EAST = 0

function drawJet(ctx: CanvasRenderingContext2D, art: Bit8Art, x: number, y: number, now: number): void {
  art.drawAimed(ctx, 'fx:strike-jet', x, y, EAST, Math.floor(now / 60))
}

function drawDropship(ctx: CanvasRenderingContext2D, art: Bit8Art, x: number, y: number, now: number): void {
  art.drawAimed(ctx, 'fx:dropship', x, y, EAST, Math.floor(now / 60))
}

/** Pod that falls with a tail of fire. `y` is the ground point of the pod. */
function drawPod(ctx: CanvasRenderingContext2D, art: Bit8Art, x: number, y: number, trail: string, now: number): void {
  const ix = Math.round(x)
  const iy = Math.round(y)
  const tail = 20 + (Math.floor(now / 40) % 8)
  ctx.fillStyle = trail
  ctx.fillRect(ix - 4, iy - 18 - (tail >> 1), 8, tail >> 1)
  ctx.fillRect(ix - 2, iy - 18 - tail, 4, tail)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(ix - 1, iy - 18 - (tail >> 1), 2, tail >> 1)
  const s = art.need('fx:pod')
  art.drawBody(ctx, s, art.clip(s, 'idle'), 0, 0, ix, iy)
}

/** Arc spire that falls from orbit. It uses the art of the spire when the pack has it. */
function drawFallingSpire(ctx: CanvasRenderingContext2D, art: Bit8Art, x: number, y: number, now: number): void {
  const ix = Math.round(x)
  const iy = Math.round(y)
  drawSkyBeam(ctx, ix, iy - 14, 4, 28 + (Math.floor(now / 35) % 10), '#4df8ff', '#ffffff')
  const sprite = art.sprite('kind:tesla')
  if (sprite) {
    art.drawObject(ctx, sprite, ix, iy, now)
    return
  }
  ctx.fillStyle = '#1c1528'
  ctx.fillRect(ix - 6, iy - 15, 12, 16)
  ctx.fillStyle = '#e0a030'
  ctx.fillRect(ix - 5, iy - 14, 10, 14)
  ctx.fillStyle = '#ffe08a'
  ctx.fillRect(ix - 5, iy - 14, 3, 14)
  ctx.fillStyle = '#4df8ff'
  ctx.fillRect(ix - 2, iy - 10, 4, 7)
}

/** Draw a jagged branching 16-bit pixel lightning bolt between two points (with optional sub-fork!). */
export function drawPixelLightning(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  seed: number,
  opts?: { width?: number; jitter?: number; segments?: number; fork?: boolean },
): void {
  const rnd = fastRand(seed)
  const segs = opts?.segments ?? 5
  const jitter = opts?.jitter ?? 10
  const width = opts?.width ?? 2
  let px = x0
  let py = y0
  for (let i = 1; i <= segs; i++) {
    const t = i / segs
    const nx = i === segs ? x1 : x0 + (x1 - x0) * t + (rnd() - 0.5) * jitter
    const ny = i === segs ? y1 : y0 + (y1 - y0) * t + (rnd() - 0.5) * jitter
    drawPixelLine(ctx, px, py, nx, ny, color, width)
    drawPixelLine(ctx, px, py, nx, ny, '#ffffff', Math.max(1, width - 1))
    if (opts?.fork && i >= 2 && i < segs && rnd() > 0.45) {
      const fx = nx + (rnd() - 0.5) * jitter * 2.1
      const fy = ny + (rnd() - 0.5) * jitter * 2.1
      drawPixelLine(ctx, nx, ny, fx, fy, color, 1)
    }
    px = nx
    py = ny
  }
}

function beaconShortTag(shortName: string): string {
  const word = shortName.split(/\s+/).find((w) => !/\d/.test(w)) ?? shortName
  return word.toUpperCase()
}

/**
 * Draw an active incoming Stratagem Beacon with custom inbound drama
 * (Eagle jet flybys, blazing Hellpods, Dropship sweep, Railcannon laser lock, Hellbomb warhead!).
 */
export function drawJuicyStratagemBeacon(
  ctx: CanvasRenderingContext2D,
  b: StratagemBeacon,
  now: number,
  marchPhase: number,
  drawTag: DrawTagFn,
  tagOffsetY: number,
  art: Bit8Art,
): void {
  const def = STRATAGEM_BY_ID[b.stratagemId]
  const doc = STRATAGEM_DOCTRINE_BY_ID[def.faction]
  const pct = 1 - b.ticksLeft / Math.max(1, b.totalTicks)
  const isDanger = def.friendlyFire === 'lethal'
  // Use faction-consistent ring & laser colors (lethal still gets cardinal ticks + crimson inner hazard pulse!)
  const ringCol = def.faction === 'solaris' ? '#ffd24c' : def.faction === 'neutral' ? '#ff7c2e' : '#4db8ff'
  const showBlastRadius = isDanger || b.stratagemId === 'emp-dome' || b.stratagemId === 'nano-repair'
  const displayRadius = showBlastRadius ? b.radiusPx : Math.min(b.radiusPx, 14)

  // 1. Ground target perimeter + pulsing inner warning ring
  // A solid dark ring under the dashes keeps the exact radius clear on each ground.
  drawPixelCircle(ctx, b.x, b.y, displayRadius, '#12101c')
  drawPixelCircle(ctx, b.x, b.y, displayRadius, isDanger ? '#ff5c42' : ringCol, {
    dashOn: isDanger ? 6 : 4,
    dashOff: 3,
    phase: marchPhase,
    cardinalTicks: isDanger,
  })
  // Contracting inner lock-on ring in faction secondary hue
  const innerR = Math.max(3, Math.round(displayRadius * (1 - pct)))
  drawPixelCircle(ctx, b.x, b.y, innerR, doc.secondary, {
    dashOn: 2,
    dashOff: 2,
    phase: -marchPhase,
  })

  // Ground orb emitter + dither shadow
  const dropShadowR = Math.max(2, Math.round((1 - pct) * 14))
  drawPixelDitherDisc(ctx, b.x, b.y, dropShadowR, '#0a0c1a', 2)
  if (b.stratagemId !== 'hellbomb-nuke') art.drawFxLoop(ctx, `fx:beacon-${def.faction}`, b.x, b.y, now)

  // 2. Vertical orbital sky laser beam (widens & intensifies near touchdown!)
  drawSkyBeam(ctx, b.x, b.y, pct > 0.8 ? 4 : 2, 250, ringCol, '#ffffff')

  // Rising energy ticks climbing the laser column
  const tickY = Math.floor(now / 28) % 24
  ctx.fillStyle = doc.secondary
  for (let sy = b.y - tickY; sy > b.y - 220; sy -= 24) {
    ctx.fillRect(b.x - 2, sy, 4, 1)
  }

  // 3. Faction-consistent Stratagem-specific inbound theatrical telegraph!
  if (b.stratagemId === 'micro-nova' || b.stratagemId === 'cluster-airburst') {
    // FRONTIER: Eagle Strike Wing
    const startPct = b.stratagemId === 'cluster-airburst' ? 0.56 : 0.64
    if (pct >= startPct) {
      const flyT = (pct - startPct) / (1 - startPct)
      const jetX = b.x - 190 + flyT * 360
      const jetY = b.y - 65
      drawPixelDitherDisc(ctx, jetX, jetY + 62, 9, '#0a0c1a', 2, 1)
      drawJet(ctx, art, jetX, jetY, now)

      if (flyT > 0.45) {
        const dropT = Math.min(1, (flyT - 0.45) / 0.55)
        if (b.stratagemId === 'micro-nova') {
          const bx = b.x - 12 * (1 - dropT)
          art.drawFxLoop(ctx, 'fx:shell', bx, b.y - 72 * (1 - dropT * dropT), now)
        } else {
          for (let i = -2; i <= 2; i++) {
            const ct = Math.max(0, Math.min(1, dropT * 1.15 - (i + 2) * 0.05))
            const cx = b.x + i * 11 - 10 * (1 - ct)
            const cy = b.y + i * 3 - 64 * (1 - ct * ct)
            ctx.fillStyle = '#ff9642'
            ctx.fillRect(Math.round(cx - 1), Math.round(cy - 2), 3, 3)
            ctx.fillStyle = '#fff2c2'
            ctx.fillRect(Math.round(cx), Math.round(cy - 1), 1, 1)
          }
        }
      }
    }
  } else if (b.stratagemId === 'railcannon') {
    // SOLARIS: 3 converging golden prism sightlines tightening to a white-gold lock!
    const spread = Math.max(2, Math.round((1 - pct) * 44))
    const spin = now * 0.008
    for (let i = 0; i < 3; i++) {
      const a = spin + (i * Math.PI * 2) / 3
      const sx = b.x + Math.cos(a) * spread
      const sy = b.y + Math.sin(a) * spread * 0.65
      drawPixelLine(ctx, sx, sy - 220, sx, sy, '#ffd24c', 1)
      drawPixelReticle(ctx, sx, sy, '#4df8ff', 3)
    }
    if (pct > 0.78) {
      drawPixelCircle(ctx, b.x, b.y, Math.max(4, Math.round((1 - pct) * 55)), '#ffffff', { pixelSize: 2 })
    }
  } else if (b.stratagemId === 'emp-dome') {
    // SOLARIS: Descending sun-gold prism orb crackling with electric cyan sky-bolts!
    const orbY = b.y - (1 - pct * pct) * 160
    if (pct > 0.25) {
      drawPixelLightning(ctx, b.x, orbY - 40, b.x + Math.sin(now * 0.04) * 7, b.y, '#4df8ff', Math.floor(now / 55) + b.id, {
        width: 2,
        fork: true,
      })
    }
    ctx.fillStyle = '#ffd24c'
    ctx.fillRect(Math.round(b.x - 3), Math.round(orbY - 3), 6, 6)
    ctx.fillStyle = '#4df8ff'
    ctx.fillRect(Math.round(b.x - 2), Math.round(orbY - 2), 4, 4)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(Math.round(b.x - 1), Math.round(orbY - 1), 2, 2)
  } else if (b.stratagemId === 'tesla-spire') {
    // SOLARIS TESLA ARC SPIRE (REDONE!): Spinning golden-cyan charge rings + sky-lightning + Arc Obelisk drop!
    const spin = now * 0.01
    for (let r = 0; r < 3; r++) {
      const rr = Math.max(5, Math.round((1 - pct * 0.72) * (18 + r * 10)))
      drawPixelCircle(ctx, b.x, b.y, rr, r === 1 ? '#ffd24c' : '#4df8ff', {
        dashOn: 4,
        dashOff: 3,
        phase: r % 2 === 0 ? marchPhase : -marchPhase,
      })
    }
    // Pre-strike storm lightning snapping down the ionized column!
    if (pct > 0.22) {
      const fSeed = Math.floor(now / 50) + b.id * 13
      drawPixelLightning(ctx, b.x - 4, b.y - 230, b.x + Math.cos(spin) * 5, b.y, '#4df8ff', fSeed, {
        width: 2,
        jitter: 14,
        segments: 7,
        fork: true,
      })
      if (pct > 0.55) {
        drawPixelLightning(ctx, b.x + 6, b.y - 210, b.x - Math.sin(spin) * 6, b.y, '#ffd24c', fSeed + 71, {
          width: 2,
          jitter: 12,
          segments: 6,
          fork: true,
        })
      }
    }
    // Sculpted Solaris Sun-Gold & Cyan Arc Obelisk plummeting from orbit!
    if (pct >= 0.48) {
      const pt = (pct - 0.48) / 0.52
      const py = b.y - (1 - pt * pt) * 235
      drawFallingSpire(ctx, art, b.x, py, now)
    }
  } else if (b.stratagemId === 'marine-pod') {
    // VANGUARD: 3 cobalt-steel orbital Hellpods streaking down
    if (pct >= 0.5) {
      const offsets: ReadonlyArray<readonly [number, number, number]> = [
        [-8, -6, 0],
        [8, -6, 0.08],
        [0, 8, 0.16],
      ]
      for (const [ox, oy, delay] of offsets) {
        const pt = Math.max(0, Math.min(1, (pct - 0.5 - delay) / (0.5 - delay)))
        if (pt <= 0) continue
        const py = b.y + oy - (1 - pt * pt) * 210
        drawPod(ctx, art, b.x + ox, py, '#4db8ff', now)
      }
    }
  } else if (b.stratagemId === 'autocannon-pod' || b.stratagemId === 'nano-repair') {
    // VANGUARD: Armored Turret Pod / Med-Pod
    if (pct >= 0.52) {
      const pt = (pct - 0.52) / 0.48
      const py = b.y - (1 - pt * pt) * 220
      drawPod(ctx, art, b.x, py, b.stratagemId === 'nano-repair' ? '#4df5b4' : '#4db8ff', now)
    }
  } else if (b.stratagemId === 'tank-airlift') {
    // VANGUARD: Heavy Cobalt-Steel VTOL Dropship
    if (pct >= 0.35) {
      const dt = (pct - 0.35) / 0.65
      const shipX = b.x - 110 * Math.pow(1 - dt, 1.4)
      const shipY = b.y - 38 - 95 * Math.pow(1 - dt, 1.8)
      drawPixelDitherDisc(ctx, shipX, b.y + 4, 16, '#0a0c1a', 2, 1)
      if (dt > 0.65) {
        drawPixelCircle(ctx, b.x, b.y, Math.round(12 + (dt - 0.65) * 45), '#82ceff', {
          dashOn: 3,
          dashOff: 2,
          phase: marchPhase,
        })
      }
      drawDropship(ctx, art, shipX, shipY, now)
    }
  } else if (b.stratagemId === 'recon-flare') {
    // SOLARIS: Descending Sun-Gold Astral Prism Lantern!
    const fy = b.y - (1 - pct) * 115
    drawPixelCircle(ctx, b.x, fy, 7, '#ffd24c', { dashOn: 2, dashOff: 2, phase: marchPhase })
    art.drawFxLoop(ctx, 'fx:flare', b.x, fy, now)
  } else if (b.stratagemId === 'seaf-barrage') {
    // FRONTIER: Blazing incendiary 155mm artillery shell
    if (pct >= 0.45) {
      const st = (pct - 0.45) / 0.55
      const sx = b.x - 95 * (1 - st)
      const sy = b.y - 190 * (1 - st)
      art.drawFxLoop(ctx, 'fx:shell', sx, sy, now)
    }
  } else if (b.stratagemId === 'hellbomb-nuke') {
    // FRONTIER: Armed chunky pixel Hellbomb warhead with hazard-orange stripes + accelerating strobe!
    const blinkHz = pct > 0.7 ? 75 : pct > 0.4 ? 140 : 240
    const strobe = (Math.floor(now / blinkHz) & 1) === 0
    art.drawFx(ctx, 'fx:bomb', b.x, b.y - 4, 0)
    ctx.fillStyle = strobe ? '#ff3b30' : '#4a0b14'
    ctx.fillRect(b.x - 2, b.y - 17, 4, 3)
    if (strobe) drawPixelCircle(ctx, b.x, b.y - 15, 7, '#ff7830')
  }

  // 4. Compact pixel countdown pill colored by Faction!
  const secStr = `${(b.ticksLeft / 30).toFixed(1)}s`
  const label = isDanger ? `${beaconShortTag(def.shortName)} ${secStr}` : `${def.shortName.toUpperCase()} ${secStr}`
  drawTag(
    ctx,
    b.x,
    b.y - (b.stratagemId === 'hellbomb-nuke' ? 16 : 8) - tagOffsetY,
    label,
    isDanger ? '#ffd0a8' : doc.secondary,
    isDanger ? '#ff6438' : doc.accent,
  )
}

export class StratagemVfxSystem {
  private particles: PixelParticle[] = []
  private orbs: ThrownOrbFx[] = []
  private delayed: DelayedBurst[] = []
  private impacts: ActiveImpactFx[] = []
  private flashes: ScreenFlash[] = []
  private seq = 1

  clear(): void {
    this.particles = []
    this.orbs = []
    this.delayed = []
    this.impacts = []
    this.flashes = []
  }

  spawnThrownOrb(fromX: number, fromY: number, toX: number, toY: number, stratagemId: StratagemId): void {
    const def = STRATAGEM_BY_ID[stratagemId]
    this.orbs.push({
      fromX,
      fromY,
      toX,
      toY,
      color: def.friendlyFire === 'lethal' ? '#ff5464' : def.accentColor,
      age: 0,
      duration: 0.34,
    })
  }

  /** Subtle grounded pixel footstep dust puff when Hero marches across terrain. */
  spawnFootstepDust(x: number, y: number, color = '#b8b09a'): void {
    const rnd = fastRand(this.seq++ * 1301)
    for (let i = 0; i < 2; i++) {
      this.pushParticle({
        x: x + (rnd() - 0.5) * 4,
        y: y + 2 + (rnd() - 0.5) * 2,
        vx: (rnd() - 0.5) * 14,
        vy: -(5 + rnd() * 9),
        size: 2,
        color,
        fadeColor: '#3a353c',
        kind: 'smoke',
        age: 0,
        duration: 0.28 + rnd() * 0.14,
        gravity: -2,
        drag: 0.9,
      })
    }
  }

  /** Crisp particle burst + optional micro-flash for non-Skycall combat kills, armor cracks, and Monolith collapses. */
  spawnCombatBurst(x: number, y: number, kind: 'kill-sm' | 'kill-lg' | 'boss-crack' | 'monolith-down'): void {
    const rnd = fastRand(this.seq++ * 4219)
    if (kind === 'kill-sm') {
      this.emitRadialBurst(x, y, 7, 14, 48, ['#2df0b8', '#c85cff', '#ff9642', '#fff0a8'], 'spark', 0.34, 1, rnd)
      return
    }
    if (kind === 'kill-lg') {
      this.emitRadialBurst(x, y, 16, 20, 68, ['#ffffff', '#ffd24c', '#ff6e2e', '#c85cff'], 'spark', 0.52, 2, rnd)
      this.emitSmokeColumn(x, y, 4, 10, rnd)
      return
    }
    if (kind === 'boss-crack') {
      this.flashes.push({ color: '#ffd24c', alpha: 0.26, age: 0, duration: 0.11 })
      this.emitRadialBurst(x, y - 4, 24, 30, 102, ['#ffffff', '#ffd24c', '#ff9642', '#4df8ff'], 'debris', 0.62, 2, rnd)
      return
    }
    // monolith-down
    this.flashes.push({ color: '#f2b8ff', alpha: 0.42, age: 0, duration: 0.16 })
    this.emitRadialBurst(x, y, 36, 30, 114, ['#ffffff', '#e07cff', '#5cf2ff', '#ffd24c'], 'spark', 0.85, 2, rnd)
    this.emitSmokeColumn(x, y, 12, 20, rnd)
  }

  spawnImpact(stratagemId: StratagemId, x: number, y: number, radius: number): number {
    const seed = this.seq++
    const rnd = fastRand(seed * 7919)

    switch (stratagemId) {
      case 'hellbomb-nuke': {
        this.flashes.push({ color: '#fff8e0', alpha: 0.78, age: 0, duration: 0.24 })
        this.impacts.push({ kind: 'hellbomb-nuke', x, y, radius: Math.max(radius, 64), age: 0, duration: 1.5, seed })
        this.emitRadialBurst(x, y, 56, 38, 130, ['#ffffff', '#fff08a', '#ff8c32', '#ff3b4d'], 'spark', 0.95, 2, rnd)
        this.emitSmokeColumn(x, y, 22, 34, rnd)
        return 16
      }
      case 'micro-nova': {
        this.flashes.push({ color: '#ffecc2', alpha: 0.58, age: 0, duration: 0.16 })
        this.impacts.push({ kind: 'micro-nova', x, y, radius: Math.max(radius, 46), age: 0, duration: 1.15, seed })
        this.emitRadialBurst(x, y, 42, 30, 105, ['#ffffff', '#ffe474', '#ff7b2b', '#ff3e4e'], 'spark', 0.8, 2, rnd)
        this.emitSmokeColumn(x, y, 16, 24, rnd)
        return 12
      }
      case 'cluster-airburst': {
        this.flashes.push({ color: '#ffd596', alpha: 0.3, age: 0, duration: 0.1 })
        // 9 staggered sweeping sub-munition bursts along a carpet line!
        for (let i = 0; i < 9; i++) {
          const t = i / 8 - 0.5
          const ox = t * radius * 1.65 + (rnd() - 0.5) * 14
          const oy = t * radius * 0.45 + (rnd() - 0.5) * 16
          this.delayed.push({
            delay: i * 0.052,
            age: 0,
            x: x + ox,
            y: y + oy,
            radius: 16 + (i % 3) * 4,
            kind: 'cluster-sub',
            color: '#ff8a3d',
            fired: false,
          })
        }
        return 8
      }
      case 'seaf-barrage': {
        this.flashes.push({ color: '#ffdba0', alpha: 0.42, age: 0, duration: 0.14 })
        // 3 heavy staggered 155mm artillery shell detonations!
        const offsets: ReadonlyArray<readonly [number, number, number]> = [
          [0, 0, 0],
          [-18, 12, 0.2],
          [20, -10, 0.4],
        ]
        for (const [ox, oy, delay] of offsets) {
          this.delayed.push({
            delay,
            age: 0,
            x: x + ox,
            y: y + oy,
            radius: Math.max(38, radius * 0.82),
            kind: 'seaf-shell',
            color: '#ffb84d',
            fired: false,
          })
        }
        return 12
      }
      case 'railcannon': {
        this.flashes.push({ color: '#ffe588', alpha: 0.48, age: 0, duration: 0.14 })
        this.impacts.push({ kind: 'railcannon', x, y, radius: Math.max(radius, 26), age: 0, duration: 0.72, seed })
        this.emitRadialBurst(x, y, 36, 48, 135, ['#ffffff', '#fff0a0', '#ffae33', '#ff642e'], 'spark', 0.65, 2, rnd)
        return 9
      }
      case 'emp-dome': {
        this.flashes.push({ color: '#4df8ff', alpha: 0.36, age: 0, duration: 0.14 })
        this.impacts.push({ kind: 'emp-dome', x, y, radius: Math.max(radius, 44), age: 0, duration: 1.45, seed })
        this.emitRadialBurst(x, y, 30, 22, 82, ['#ffffff', '#4df8ff', '#ffd24c'], 'spark', 0.72, 2, rnd)
        return 6
      }
      case 'marine-pod': {
        const pods: ReadonlyArray<readonly [number, number, number]> = [
          [-8, -6, 0],
          [8, -6, 0.08],
          [0, 8, 0.16],
        ]
        for (const [ox, oy, delay] of pods) {
          this.delayed.push({
            delay,
            age: 0,
            x: x + ox,
            y: y + oy,
            radius: 16,
            kind: 'pod-slam',
            color: '#4db8ff',
            fired: false,
          })
        }
        return 6
      }
      case 'autocannon-pod': {
        this.impacts.push({ kind: 'pod-slam', x, y, radius: 22, age: 0, duration: 0.65, seed })
        this.emitRadialBurst(x, y, 20, 18, 66, ['#ffffff', '#4db8ff', '#9ad8ff', '#7d92aa'], 'debris', 0.55, 2, rnd)
        return 5
      }
      case 'tesla-spire': {
        // REDONE SOLARIS TESLA ARC SPIRE: Massive orbital sky-bolt + dual aftershock storm pulses!
        this.flashes.push({ color: '#c4fbff', alpha: 0.56, age: 0, duration: 0.18 })
        this.impacts.push({ kind: 'tesla-ignition', x, y, radius: Math.max(radius, 42), age: 0, duration: 1.45, seed })
        this.emitRadialBurst(x, y, 52, 28, 124, ['#ffffff', '#4df8ff', '#ffd24c', '#7ef8ff'], 'spark', 0.85, 2, rnd)
        // Two staggered high-voltage chain-arc aftershock pulses!
        for (const delay of [0.22, 0.46]) {
          this.delayed.push({
            delay,
            age: 0,
            x,
            y,
            radius: Math.max(radius, 42),
            kind: 'tesla-arc',
            color: '#4df8ff',
            fired: false,
          })
        }
        return 11
      }
      case 'tank-airlift': {
        this.flashes.push({ color: '#b4e4ff', alpha: 0.28, age: 0, duration: 0.12 })
        this.impacts.push({ kind: 'tank-airlift', x, y, radius: 32, age: 0, duration: 0.95, seed })
        this.emitRadialBurst(x, y, 32, 20, 76, ['#b6c9de', '#4db8ff', '#d8c59e', '#ffffff'], 'debris', 0.78, 2, rnd)
        return 9
      }
      case 'recon-flare': {
        this.flashes.push({ color: '#fff2b0', alpha: 0.3, age: 0, duration: 0.14 })
        this.impacts.push({ kind: 'recon-flare', x, y, radius: Math.max(radius, 115), age: 0, duration: 1.55, seed })
        this.emitRadialBurst(x, y, 28, 16, 58, ['#ffffff', '#ffd24c', '#4df8ff'], 'ember', 1.15, 2, rnd)
        return 3
      }
      case 'nano-repair': {
        this.flashes.push({ color: '#8ceaff', alpha: 0.24, age: 0, duration: 0.14 })
        this.impacts.push({ kind: 'nano-repair', x, y, radius: Math.max(radius, 42), age: 0, duration: 1.35, seed })
        // 24 rising pixel '+' heal particles in Vanguard Cobalt + Med-Emerald!
        for (let i = 0; i < 24; i++) {
          const a = rnd() * Math.PI * 2
          const d = rnd() * Math.max(24, radius * 0.85)
          this.pushParticle({
            x: x + Math.cos(a) * d,
            y: y + Math.sin(a) * d * 0.7,
            vx: (rnd() - 0.5) * 10,
            vy: -(18 + rnd() * 26),
            size: 2,
            color: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#4df5b4' : '#4db8ff',
            fadeColor: '#4db8ff',
            kind: 'plus',
            age: 0,
            duration: 0.75 + rnd() * 0.55,
            gravity: -6,
            drag: 0.96,
          })
        }
        return 3
      }
    }
  }

  private pushParticle(p: PixelParticle): void {
    if (this.particles.length >= 280) {
      this.particles.shift()
    }
    this.particles.push(p)
  }

  private emitRadialBurst(
    x: number,
    y: number,
    count: number,
    minSpd: number,
    maxSpd: number,
    colors: readonly string[],
    kind: PixelParticle['kind'],
    duration: number,
    size: number,
    rnd: () => number,
  ): void {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2
      const spd = minSpd + rnd() * (maxSpd - minSpd)
      this.pushParticle({
        x: x + (rnd() - 0.5) * 4,
        y: y + (rnd() - 0.5) * 4,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.8 - (kind === 'debris' ? 24 : 10),
        size: rnd() > 0.65 ? size + 1 : size,
        color: colors[Math.floor(rnd() * colors.length)]!,
        fadeColor: '#542622',
        kind,
        age: 0,
        duration: duration * (0.65 + rnd() * 0.55),
        gravity: kind === 'debris' ? 95 : kind === 'ember' ? -12 : 42,
        drag: 0.94,
      })
    }
  }

  private emitSmokeColumn(x: number, y: number, count: number, spread: number, rnd: () => number): void {
    for (let i = 0; i < count; i++) {
      this.pushParticle({
        x: x + (rnd() - 0.5) * spread,
        y: y + (rnd() - 0.5) * (spread * 0.5),
        vx: (rnd() - 0.5) * 14,
        vy: -(16 + rnd() * 28),
        size: 3 + Math.floor(rnd() * 4),
        color: i % 3 === 0 ? '#ff9442' : '#4a4042',
        fadeColor: '#1e1c24',
        kind: 'smoke',
        age: 0,
        duration: 0.9 + rnd() * 0.75,
        gravity: -4,
        drag: 0.97,
      })
    }
  }

  update(dt: number, addShake: (amount: number) => void): void {
    // Zero-allocation in-place compaction across all 5 active FX pools (prevents 300-600 array allocs/sec on mobile!)
    let w = 0
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!
      o.age += dt
      if (o.age < o.duration) this.orbs[w++] = o
    }
    this.orbs.length = w

    w = 0
    for (let i = 0; i < this.flashes.length; i++) {
      const f = this.flashes[i]!
      f.age += dt
      if (f.age < f.duration) this.flashes[w++] = f
    }
    this.flashes.length = w

    w = 0
    for (let i = 0; i < this.delayed.length; i++) {
      const d = this.delayed[i]!
      d.age += dt
      if (!d.fired && d.age >= d.delay) {
        d.fired = true
        const seed = this.seq++
        const rnd = fastRand(seed * 3571)
        if (d.kind === 'cluster-sub') {
          this.impacts.push({ kind: 'cluster-sub', x: d.x, y: d.y, radius: d.radius, age: 0, duration: 0.48, seed })
          this.emitRadialBurst(d.x, d.y, 12, 22, 74, ['#ffffff', '#ffd966', '#ff6e2e'], 'spark', 0.48, 2, rnd)
          this.emitSmokeColumn(d.x, d.y, 4, 10, rnd)
          addShake(4)
        } else if (d.kind === 'seaf-shell') {
          this.flashes.push({ color: '#ffe5a8', alpha: 0.34, age: 0, duration: 0.1 })
          this.impacts.push({ kind: 'seaf-shell', x: d.x, y: d.y, radius: d.radius, age: 0, duration: 0.95, seed })
          this.emitRadialBurst(d.x, d.y, 28, 28, 98, ['#ffffff', '#ffe57a', '#ff7c2e', '#d63638'], 'spark', 0.72, 2, rnd)
          this.emitSmokeColumn(d.x, d.y, 10, 18, rnd)
          addShake(10)
        } else if (d.kind === 'pod-slam') {
          this.impacts.push({ kind: 'pod-slam', x: d.x, y: d.y, radius: d.radius, age: 0, duration: 0.55, seed })
          this.emitRadialBurst(d.x, d.y, 16, 18, 60, ['#ffffff', '#4db8ff', '#9ad8ff', '#d8c298'], 'debris', 0.48, 2, rnd)
          addShake(4)
        } else if (d.kind === 'tesla-arc') {
          this.flashes.push({ color: '#62f4ff', alpha: 0.2, age: 0, duration: 0.08 })
          this.emitRadialBurst(d.x, d.y, 20, 26, 98, ['#ffffff', '#4df8ff', '#ffd24c'], 'spark', 0.52, 2, rnd)
          addShake(5)
        }
      }
      if (!d.fired) this.delayed[w++] = d
    }
    this.delayed.length = w

    w = 0
    for (let i = 0; i < this.impacts.length; i++) {
      const imp = this.impacts[i]!
      imp.age += dt
      if (imp.age < imp.duration) this.impacts[w++] = imp
    }
    this.impacts.length = w

    const dt60 = dt * 60
    w = 0
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]!
      p.age += dt
      if (p.age < p.duration) {
        const damp = p.drag === 1 ? 1 : Math.pow(p.drag, dt60)
        p.vx *= damp
        p.vy = p.vy * damp + p.gravity * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        this.particles[w++] = p
      }
    }
    this.particles.length = w
  }

  drawWorld(ctx: CanvasRenderingContext2D, art: Bit8Art, now: number): void {
    const marchPhase = Math.floor(now / 90)

    // 1. Thrown Stratagem Beacon Orbs arcing from Hero hand -> drop spot!
    for (const o of this.orbs) {
      const t = Math.min(1, o.age / o.duration)
      const midX = (o.fromX + o.toX) / 2
      const midY = (o.fromY + o.toY) / 2 - Math.min(38, 14 + Math.hypot(o.toX - o.fromX, o.toY - o.fromY) * 0.18)
      drawPixelParabola(ctx, o.fromX, o.fromY - 4, midX, midY, o.toX, o.toY, o.color, '#0a0c1a', t)
      const mt = 1 - t
      const ox = Math.round(mt * mt * o.fromX + 2 * mt * t * midX + t * t * o.toX)
      const oy = Math.round(mt * mt * (o.fromY - 4) + 2 * mt * t * midY + t * t * o.toY)
      ctx.fillStyle = o.color
      ctx.fillRect(ox - 2, oy - 2, 4, 4)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(ox - 1, oy - 1, 2, 2)
    }

    // 2. Signature Stratagem Impact VFX!
    for (const imp of this.impacts) {
      const t = Math.min(1, imp.age / imp.duration)

      if (imp.kind === 'hellbomb-nuke' || imp.kind === 'micro-nova' || imp.kind === 'seaf-shell') {
        const isNuke = imp.kind === 'hellbomb-nuke'
        if (imp.kind === 'seaf-shell') art.drawFx(ctx, 'fx:barrage', imp.x, imp.y, t)
        else drawBlast(ctx, art, 'fx:explosion', imp.x, imp.y, imp.radius, t)
        if (isNuke) {
          // Mushroom: a stem of bursts that rises, and a cap on it.
          for (let i = 1; i <= 4; i++) art.drawFx(ctx, 'fx:fire', imp.x, imp.y - i * 11 * Math.min(1, t * 3), t * 0.9 + i * 0.03)
          drawBlast(ctx, art, 'fx:fire', imp.x, imp.y - 10 - Math.min(1, t * 2.4) * 42, 24, t)
          fadeRing(ctx, imp.x, imp.y, imp.radius * (0.4 + t * 1.6), '#ffffff', t, 2)
        }
        fadeRing(ctx, imp.x, imp.y, imp.radius * (0.25 + t * 1.35), '#ffe8a0', t, 2)
        fadeRing(ctx, imp.x, imp.y, imp.radius * (0.1 + t * 1.05), '#ff6e38', t)
      } else if (imp.kind === 'cluster-sub') {
        drawBlast(ctx, art, 'fx:explosion', imp.x, imp.y, 13, t)
        fadeRing(ctx, imp.x, imp.y, 6 + t * imp.radius, '#ffae48', t)
      } else if (imp.kind === 'railcannon') {
        drawBlast(ctx, art, 'fx:fire', imp.x, imp.y, imp.radius, t)
        drawBeam(ctx, art, imp.x, imp.y, 280, t)
        fadeRing(ctx, imp.x, imp.y, 6 + t * (imp.radius + 16), '#fff5c8', t, 2)
      } else if (imp.kind === 'emp-dome') {
        const domeR = Math.round(imp.radius * Math.min(1, 0.25 + t * 2.4))
        art.drawFx(ctx, 'fx:emp', imp.x, imp.y, t)
        fadeRing(ctx, imp.x, imp.y, domeR, '#ffd24c', t, 2)
        fadeRing(ctx, imp.x, imp.y, Math.max(4, domeR - 4), '#4df8ff', t)
        const boltCount = t < 0.45 ? 8 : 4
        const frameSeed = imp.seed * 31 + Math.floor(now / 65)
        for (let i = 0; i < boltCount && t < 0.8; i++) {
          const a = (i * Math.PI * 2) / boltCount + (frameSeed % 7) * 0.2
          const tx = imp.x + Math.cos(a) * domeR * 0.92
          const ty = imp.y + Math.sin(a) * domeR * 0.92
          drawPixelLightning(ctx, imp.x, imp.y, tx, ty, i % 2 === 0 ? '#4df8ff' : '#ffd24c', frameSeed + i * 17, { width: 1, fork: true })
        }
      } else if (imp.kind === 'tesla-ignition') {
        const frameSeed = imp.seed * 19 + Math.floor(now / 45)
        if (t < 0.5) {
          drawSkyBeam(ctx, imp.x, imp.y - 6, Math.max(2, Math.round(10 * (1 - t / 0.5))), 260, '#4df8ff', '#ffffff')
          drawPixelLightning(ctx, imp.x, imp.y - 260, imp.x, imp.y - 6, '#4df8ff', frameSeed + 1, { width: 3, jitter: 18, segments: 8, fork: true })
        }
        drawBlast(ctx, art, 'fx:electric', imp.x, imp.y, imp.radius, t)
        fadeRing(ctx, imp.x, imp.y, imp.radius * (0.25 + t * 1.25), '#ffd24c', t, 2)
        fadeRing(ctx, imp.x, imp.y, imp.radius * Math.min(1.08, 0.28 + t * 2.1), '#4df8ff', t, 2)
        const arcCount = t < 0.55 ? 8 : 4
        for (let i = 0; i < arcCount && t < 0.8; i++) {
          const a = (i * Math.PI * 2) / arcCount + t * 2.4
          const reach = imp.radius * (0.62 + ((i * 37 + frameSeed) % 10) * 0.048)
          drawPixelLightning(ctx, imp.x, imp.y - 6, imp.x + Math.cos(a) * reach, imp.y + Math.sin(a) * reach, i % 3 === 0 ? '#ffd24c' : '#4df8ff', frameSeed + i * 13, {
            width: 2,
            jitter: 12,
            segments: 5,
            fork: true,
          })
        }
      } else if (imp.kind === 'pod-slam') {
        art.drawFx(ctx, 'fx:dust', imp.x, imp.y, t)
        fadeRing(ctx, imp.x, imp.y, 5 + t * (imp.radius + 10), '#b4e4ff', t, 2)
      } else if (imp.kind === 'tank-airlift') {
        fadeRing(ctx, imp.x, imp.y, 10 + t * (imp.radius + 22), '#a0d4f5', t, 2)
        fadeRing(ctx, imp.x, imp.y, 6 + t * imp.radius, '#4db8ff', t)
        if (t < 0.7) drawDropship(ctx, art, imp.x + t * 48, imp.y - 42 - (t / 0.7) * 160, now)
      } else if (imp.kind === 'recon-flare') {
        art.drawFxLoop(ctx, 'fx:flare', imp.x, imp.y, now)
        for (let ring = 0; ring < 3; ring++) {
          const rt = t * 1.35 - ring * 0.22
          if (rt > 0 && rt < 1) fadeRing(ctx, imp.x, imp.y, 8 + rt * imp.radius, ring % 2 === 0 ? '#ffd24c' : '#4df8ff', rt)
        }
      } else if (imp.kind === 'nano-repair') {
        const domeR = Math.round(imp.radius * Math.min(1, 0.2 + t * 1.9))
        for (const [ox, oy] of [[0, 0], [-22, -6], [22, -6], [-12, 14], [12, 14]] as const) {
          if (Math.hypot(ox, oy) <= domeR) art.drawFx(ctx, 'fx:heal', imp.x + ox, imp.y + oy, (t * 2) % 1)
        }
        fadeRing(ctx, imp.x, imp.y, domeR, '#4db8ff', t, 2)
        fadeRing(ctx, imp.x, imp.y, domeR * 0.72, '#4df5b4', t)
      }
    }

    // 3. Crisp Pixel Particles (sparks, embers, dirt clods, rising smoke, '+' heal crosses!)
    for (const p of this.particles) {
      const t = p.age / p.duration
      const ix = Math.round(p.x)
      const iy = Math.round(p.y)
      // A particle blinks at the end of its life. It has no transparent state.
      if (t > 0.7 && (Math.floor(p.age * 40) & 1) === 1) continue
      ctx.fillStyle = t > 0.55 && p.fadeColor ? p.fadeColor : p.color
      if (p.kind === 'plus') {
        ctx.fillRect(ix - 2, iy, 5, 1)
        ctx.fillRect(ix, iy - 2, 1, 5)
      } else {
        const sz = p.kind === 'smoke' ? Math.max(2, Math.round(p.size * (0.7 + t * 0.8))) : p.size
        ctx.fillRect(ix - Math.floor(sz / 2), iy - Math.floor(sz / 2), sz, sz)
      }
    }
  }

  drawScreenFlash(ctx: CanvasRenderingContext2D, width: number, height: number, reducedMotion = false): void {
    if (reducedMotion) return
    for (const f of this.flashes) {
      const left = 1 - Math.min(1, f.age / f.duration)
      if (left > 0.08) drawEdgeDither(ctx, width, height, f.color, f.alpha * left * 1.6)
    }
  }
}
