import type { HaloKind, LightMap } from '@chisel/contracts/lightMap'
import type { PaletteRegion } from '@chisel/contracts/palette'
import type { PropPlacement } from './sceneLayouts'

/** One halo of one placement, in layout space. */
export interface HaloInstance {
  kind: HaloKind
  position: readonly [number, number, number]
  /** Rotation about +Y of the placement. A `wall` halo faces the rotated +Z direction. */
  rotationY: number
  radius: number
  /** sRGB color of the light. */
  color: string
  /** Peak strength, with the pack gain applied. */
  intensity: number
}

/**
 * The halos of every placement of a mapped prop. The prop-space offset turns with the placement
 * rotation and stretches with the placement scale. The radius follows the larger horizontal scale.
 */
export function layoutHalos(placements: readonly PropPlacement[], map: LightMap): HaloInstance[] {
  const halos: HaloInstance[] = []
  for (const placement of placements) {
    const entry = map.props[placement.id]
    if (!entry) continue
    const rotationY = placement.rotationY ?? 0
    const sin = Math.sin(rotationY)
    const cos = Math.cos(rotationY)
    const [sx, , sz] = placement.scale ?? [1, 1, 1]
    const [px, py, pz] = placement.position
    for (const halo of entry.halos) {
      const [ox, oy, oz] = halo.offset
      const x = ox * sx
      const z = oz * sz
      halos.push({
        kind: halo.kind,
        position: [px + cos * x + sin * z, py + oy, pz - sin * x + cos * z],
        rotationY,
        radius: halo.radius * Math.max(sx, sz),
        color: halo.color,
        intensity: halo.intensity * map.gain.halo,
      })
    }
  }
  return halos
}

/** The emissive region and strength of a mapped prop, with the pack gain applied. */
export function propEmissive(map: LightMap, id: string): { region: PaletteRegion; strength: number } | undefined {
  const emissive = map.props[id]?.emissive
  return emissive && { region: emissive.region, strength: emissive.strength * map.gain.emissive }
}
