import type { GeneratedSector } from '../sim/sectorGen'
import { ENEMY_FRONT_BY_THEME, type HeroesFallState, type SimUnit } from '../sim/step'
import { STRATAGEM_BY_ID, type StratagemId } from '../sim/stratagems'

/**
 * Dev-only visual test scene. It puts one of each sprite of the sector front around the hero and
 * writes synthetic render states (walk, attack, hit, death). It never runs in a build and it never
 * goes through the simulation: the caller disposes the session first.
 */
export interface StagedFight {
  readonly at: (tick: number) => HeroesFallState
}

type Pose = 'idle' | 'walk' | 'attack' | 'hit' | 'die'
interface Slot {
  readonly unit: SimUnit
  readonly pose: Pose
  readonly cx: number
  readonly cy: number
}

const POSES: readonly Pose[] = ['walk', 'attack', 'idle', 'attack', 'hit', 'walk', 'die']
const FX = 256
const DIR_X = [0, 1, 1, 1, 0, -1, -1, -1] as const
const DIR_Y = [-1, -1, 0, 1, 1, 1, 0, -1] as const

export function stageFight(
  base: HeroesFallState,
  sector: GeneratedSector,
  at: { readonly x: number; readonly y: number },
  boss: boolean,
): StagedFight {
  const front = ENEMY_FRONT_BY_THEME[sector.theme]
  const template = base.units.find((u) => u.kind === 'hero')
  if (!template) throw new Error('stageFight: the state has no hero')
  const slots: Slot[] = []
  let id = 900_000
  const add = (over: Partial<SimUnit>, x: number, y: number, pose: Pose) => {
    slots.push({
      unit: {
        ...template,
        id: id++,
        hp: 60,
        maxHp: 100,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        ...over,
      },
      pose,
      cx: x,
      cy: y,
    })
  }
  const ally = { team: 'ally', seatIndex: 0, twoLayer: false, isAir: false, hullDir: 2, turretDir: 2 } as const
  for (let i = 0; i < 4; i++) {
    add({ ...ally, kind: 'trooper', spriteId: 'V04' }, at.x - 34 + (i % 2) * 16, at.y - 22 + i * 15, POSES[i]!)
  }
  add({ ...ally, kind: 'tank', spriteId: 'V16', twoLayer: true, turretDir: 1 }, at.x - 62, at.y + 24, 'attack')
  add({ ...ally, kind: 'turret', spriteId: 'V16', twoLayer: true, turretDir: 1 }, at.x - 60, at.y - 26, 'attack')
  add({ ...ally, kind: 'tesla', spriteId: 'S16' }, at.x - 92, at.y, 'idle')
  add({ ...ally, kind: 'harvester', spriteId: 'V02', carryResources: 5 }, at.x - 88, at.y + 34, 'walk')
  const kinds = ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08'] as const
  for (let i = 0; i < 24; i++) {
    const kind = kinds[i % 8]!
    const big = kind === 'E07' || kind === 'E08'
    add(
      {
        team: 'eldritch',
        seatIndex: -1,
        kind,
        spriteId: front.troopSpriteMap[kind],
        twoLayer: big,
        isAir: kind === 'E05' || kind === 'E06',
        hullDir: (6 + (i % 3) - 1) & 7,
        turretDir: (i * 3) & 7,
      },
      at.x + 28 + (i >> 3) * 26 + (i % 2) * 11,
      at.y - 62 + (i % 8) * 17,
      POSES[(i * 5 + (i >> 3)) % POSES.length]!,
    )
  }
  if (boss) {
    front.bosses.forEach((b, i) =>
      add(
        { team: 'eldritch', seatIndex: -1, kind: b, spriteId: b, twoLayer: true, isColossal: true, isAir: false, hullDir: 6, turretDir: 5, ...(b === 'S25' ? { bossShieldHp: 210, bossMaxShieldHp: 300 } : {}) },
        at.x + 118,
        at.y - 34 + i * 62,
        i === 0 ? 'attack' : 'walk',
      ),
    )
  }
  const fogLive = new Uint8Array(base.fogLive.length).fill(2)

  const poseUnit = (s: Slot, tick: number): SimUnit | null => {
    const u = s.unit
    const phase = tick + (u.id % 11) * 3
    if (s.pose === 'walk') {
      const leg = phase % 96
      const d = leg < 48 ? leg * 0.32 : (96 - leg) * 0.32
      const hullDir = leg < 48 ? u.hullDir : (u.hullDir + 4) & 7
      return {
        ...u,
        hullDir,
        xFx: Math.round((s.cx + DIR_X[u.hullDir]! * d) * FX),
        yFx: Math.round((s.cy + DIR_Y[u.hullDir]! * d) * FX),
      }
    }
    const still = { ...u, xFx: s.cx * FX, yFx: s.cy * FX }
    if (s.pose === 'attack') {
      const left = 8 - (phase % 24)
      return { ...still, atkAnim: Math.max(0, left) }
    }
    if (s.pose === 'hit') return { ...still, hitFlash: Math.max(0, 6 - (phase % 20)) }
    if (s.pose === 'die') return phase % 90 < 45 ? still : null
    return still
  }

  return {
    at: (tick) => {
      const units = slots.map((s) => poseUnit(s, tick)).filter((u): u is SimUnit => u !== null)
      const hero: SimUnit = { ...template, xFx: at.x * FX, yFx: at.y * FX, hullDir: 2, turretDir: 2, atkAnim: Math.max(0, 8 - (tick % 24)), hitFlash: 0 }
      const others = base.units.filter((u) => u.kind === 'hero' && u.id !== template.id)
      return {
        ...base,
        frame: base.frame + 1 + tick,
        phase: 'active',
        units: [hero, ...others, ...units],
        events: [],
        fogLive,
        fogExplored: fogLive,
        projectiles: units
          .filter((u) => u.atkAnim >= 6)
          .map((u) => ({
            id: u.id,
            team: u.team,
            kind: u.twoLayer ? ('shell' as const) : u.team === 'ally' ? ('bullet' as const) : ('eldritch-bolt' as const),
            xFx: u.xFx + DIR_X[u.turretDir]! * 14 * FX,
            yFx: u.yFx + DIR_Y[u.turretDir]! * 14 * FX - 4 * FX,
            txFx: u.xFx + DIR_X[u.turretDir]! * 50 * FX,
            tyFx: u.yFx + DIR_Y[u.turretDir]! * 50 * FX,
            vxFx: DIR_X[u.turretDir]! * 6 * FX,
            vyFx: DIR_Y[u.turretDir]! * 6 * FX,
            ticksLeft: 5,
            damage: 1,
            armorPen: 'light' as const,
            color: u.team === 'ally' ? '#ffd24c' : front.accent,
            overkillsHusk: false,
          })),
      }
    },
  }
}

/** Dev-only: put a stratagem beacon in a staged state so that its telegraph and impact show. */
export function stageBeacon(state: HeroesFallState, id: StratagemId, x: number, y: number, ticksLeft: number): HeroesFallState {
  const def = STRATAGEM_BY_ID[id]
  return {
    ...state,
    beacons: [
      ...state.beacons,
      { id: 990_000, stratagemId: id, seatIndex: 0, x, y, radiusPx: def.radiusPx, ticksLeft: Math.max(1, ticksLeft), totalTicks: 60 },
    ],
  }
}

/** Dev-only: add the impact event of a stratagem to a staged state. */
export function stageImpact(state: HeroesFallState, id: StratagemId, x: number, y: number): HeroesFallState {
  return {
    ...state,
    events: [{ kind: 'pod-land', stratagemId: id, x, y, radius: STRATAGEM_BY_ID[id].radiusPx }],
  }
}

export interface StageFightOptions {
  /** Puts the hero at the field refinery. The default place is the extraction pad. */
  readonly refinery?: boolean
  readonly boss?: boolean
  readonly beacon?: StratagemId
  /** Puts the state in the extraction phase, so the hero stands at a terminal. */
  readonly extracting?: boolean
}
