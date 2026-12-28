import type { Mesh } from 'three'
import { Vector3 } from 'three'

/** Rest center nock point on `held_recurve_bow` in bow-local meters. */
export const BOW_REST_NOCK_LOCAL: readonly [number, number, number] = [0.0, 0.0, -0.055]

/** Canonical full-draw center nock point (draw-hand finger contact in bow-local meters during `Bow_Shoot`/`Bow_Draw_Hold`). */
export const BOW_DRAW_NOCK_LOCAL: readonly [number, number, number] = [-0.0484, 0.0257, -0.5393]

function smoothstep(x: number): number {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

/**
 * Compute `(holdWeight, twangWeight)` for `held_recurve_bow`'s movable center nock at a clip phase `[0, 1]`.
 * - `Bow_Draw_Hold`: continuous full draw (`hold = 1`).
 * - `Bow_Shoot`: full draw on `[0, 0.18]`, rapid snap release `[0.18, 0.25]`, damped string twang `[0.25, 0.42]`,
 *   taut rest `[0.42, 0.84]`, and smooth re-draw `[0.84, 1.0]`.
 * - Any other clip: taut straight rest (`0, 0`).
 */
export function bowStringDrawEnvelope(clipName: string, phase: number): { hold: number; twang: number } {
  const u = ((phase % 1) + 1) % 1
  if (clipName === 'Bow_Draw_Hold') return { hold: 1, twang: 0 }
  if (clipName !== 'Bow_Shoot') return { hold: 0, twang: 0 }
  if (u <= 0.18) return { hold: 1, twang: 0 }
  if (u < 0.25) return { hold: 1 - smoothstep((u - 0.18) / 0.07), twang: 0 }
  if (u < 0.42) {
    const k = (u - 0.25) / 0.17
    const twang = -0.06 * Math.sin(k * Math.PI * 2) * (1 - k)
    return { hold: 0, twang }
  }
  if (u < 0.84) return { hold: 0, twang: 0 }
  return { hold: smoothstep((u - 0.84) / 0.16), twang: 0 }
}

const _tmpLocal = new Vector3()

/**
 * Drive `held_recurve_bow` morph targets (`Draw`, `NockX`, `NockY`, `NockZ`) from the live draw-hand
 * finger position in world space across hold, release, and rest.
 */
export function updateBowStringMorphs(
  bowMesh: Mesh,
  clipName: string,
  phase: number,
  drawHandWorldPos?: Vector3 | null,
): void {
  const dict = bowMesh.morphTargetDictionary
  const infl = bowMesh.morphTargetInfluences
  if (!dict || !infl) return
  const iDraw = dict['Draw']
  if (iDraw === undefined) return

  const { hold, twang } = bowStringDrawEnvelope(clipName, phase)
  const iX = dict['NockX']
  const iY = dict['NockY']
  const iZ = dict['NockZ']

  if (hold > 1e-4 && drawHandWorldPos && iX !== undefined && iY !== undefined && iZ !== undefined) {
    bowMesh.updateWorldMatrix(true, false)
    _tmpLocal.copy(drawHandWorldPos)
    bowMesh.worldToLocal(_tmpLocal)
    infl[iDraw] = hold
    // Exact residual correction so the movable center nock tracks live draw-hand contact under any proportions!
    infl[iX] = hold * (_tmpLocal.x - BOW_DRAW_NOCK_LOCAL[0])
    infl[iY] = hold * (_tmpLocal.y - BOW_DRAW_NOCK_LOCAL[1])
    infl[iZ] = hold * (_tmpLocal.z - BOW_DRAW_NOCK_LOCAL[2])
  } else {
    infl[iDraw] = hold > 1e-4 ? hold : twang
    if (iX !== undefined) infl[iX] = 0
    if (iY !== undefined) infl[iY] = 0
    if (iZ !== undefined) infl[iZ] = 0
  }
}
