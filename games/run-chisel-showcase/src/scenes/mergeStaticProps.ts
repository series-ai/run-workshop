import { BufferAttribute, BufferGeometry, Color, Euler, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import type { WorldPropEntry } from '@chisel/contracts/catalog'
import { PALETTE_REGIONS, type PaletteColors } from '@chisel/contracts/palette'
import type { PolyOptics } from '../avatar/polyMaterial'
import { isFloorTileId, type PropPlacement } from './sceneLayouts'

export interface StaticMergeEntry {
  placementIndex: number
  placement: PropPlacement
  item: WorldPropEntry
  geometry: BufferGeometry
  palette: PaletteColors
  optics?: PolyOptics
  /** Tiny deterministic micro-offset (in meters) to separate coplanar overlapping static faces. */
  positionOffset?: readonly [number, number, number]
}

/** Triangle index range `[startTri, endTri)` inside a merged static chunk, for raycast picking. */
export interface StaticBatchRange {
  startTri: number
  endTri: number
  placementIndex: number
  placement: PropPlacement
  item: WorldPropEntry
}

export interface MergedStaticBatch {
  geometry: BufferGeometry
  ranges: readonly StaticBatchRange[]
  triangles: number
}

const DEFAULT_FALLBACK_COLOR = '#1f2634'

function regionIndexFromU(u: number): number {
  return Math.max(0, Math.min(PALETTE_REGIONS.length - 1, Math.floor(u * PALETTE_REGIONS.length)))
}

/**
 * Merges static world-prop placements into a single indexed `BufferGeometry` in diorama space,
 * baking each vertex's linear palette color (`aPolyBase`) and optics (`aPolyOptics`: glass,
 * emissive strength on its glowing region) so distinct props and palette overrides share one
 * material and one draw call. Returns sorted triangle ranges so raycast `faceIndex` picks back
 * to the exact placement.
 */
export function mergeStaticPlacements(entries: readonly StaticMergeEntry[]): MergedStaticBatch {
  if (entries.length === 0) {
    throw new Error('Cannot merge an empty static prop batch.')
  }

  let totalVertices = 0
  let totalIndices = 0
  for (const { geometry, item } of entries) {
    const pos = geometry.getAttribute('position')
    const norm = geometry.getAttribute('normal')
    const uv = geometry.getAttribute('uv')
    if (!pos || !norm || !uv) {
      throw new Error(`Static prop "${item.id}" is missing position, normal, or uv attribute.`)
    }
    const index = geometry.getIndex()
    const indexCount = index ? index.count : pos.count
    if (indexCount % 3 !== 0) {
      throw new Error(`Static prop "${item.id}" has non-triangular index count (${indexCount}).`)
    }
    totalVertices += pos.count
    totalIndices += indexCount
  }

  const positions = new Float32Array(totalVertices * 3)
  const normals = new Float32Array(totalVertices * 3)
  const uvs = new Float32Array(totalVertices * 2)
  const polyBase = new Float32Array(totalVertices * 3)
  const polyOptics = new Float32Array(totalVertices * 2)
  const indices = totalVertices < 65_536 ? new Uint16Array(totalIndices) : new Uint32Array(totalIndices)

  const matrix = new Matrix4()
  const normalMatrix = new Matrix3()
  const posVec = new Vector3()
  const normVec = new Vector3()
  const scaleVec = new Vector3()
  const quat = new Quaternion()
  const euler = new Euler(0, 0, 0, 'XYZ')
  const paletteColors = Array.from({ length: PALETTE_REGIONS.length }, () => new Color())

  const ranges: StaticBatchRange[] = []
  let vertexOffset = 0
  let indexOffset = 0

  for (const { placementIndex, placement, item, geometry, palette, optics, positionOffset } of entries) {
    const pos = geometry.getAttribute('position')
    const norm = geometry.getAttribute('normal')
    const uv = geometry.getAttribute('uv')
    const index = geometry.getIndex()

    euler.set(0, placement.rotationY ?? 0, 0)
    quat.setFromEuler(euler)
    const [sx, sy, sz] = placement.scale ?? [1, 1, 1]
    scaleVec.set(sx, sy, sz)
    posVec.set(
      placement.position[0] + (positionOffset ? positionOffset[0] : 0),
      placement.position[1] + (positionOffset ? positionOffset[1] : 0),
      placement.position[2] + (positionOffset ? positionOffset[2] : 0),
    )
    matrix.compose(posVec, quat, scaleVec)
    normalMatrix.getNormalMatrix(matrix)
    const flipWinding = matrix.determinant() < 0

    for (let r = 0; r < PALETTE_REGIONS.length; r++) {
      paletteColors[r]!.set(palette[PALETTE_REGIONS[r]!] ?? DEFAULT_FALLBACK_COLOR)
    }
    const glass = optics?.glass ?? 0
    const translucent = optics?.translucent
    const glows = optics?.glows && optics.glows.length > 0
      ? optics.glows
      : optics?.glow
        ? [optics.glow]
        : []
    const glowByRegion = new Float32Array(PALETTE_REGIONS.length)
    for (const { region, strength } of glows) {
      const idx = PALETTE_REGIONS.indexOf(region)
      if (idx >= 0) glowByRegion[idx] = Math.max(glowByRegion[idx]!, strength)
    }
    const floorTile = isFloorTileId(item.id)
    const propHeight = item.bounds ? item.bounds.size[1] : 0
    const applySeamAo = !floorTile && !translucent && propHeight > 0.65
    const uvMin = COLOR_DIRECTION.shade.uvMin

    for (let i = 0; i < pos.count; i++) {
      const dst = vertexOffset + i
      posVec.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(matrix)
      positions[dst * 3] = posVec.x
      positions[dst * 3 + 1] = posVec.y
      positions[dst * 3 + 2] = posVec.z

      normVec.set(norm.getX(i), norm.getY(i), norm.getZ(i)).applyMatrix3(normalMatrix).normalize()
      normals[dst * 3] = normVec.x
      normals[dst * 3 + 1] = normVec.y
      normals[dst * 3 + 2] = normVec.z

      const u = uv.getX(i)
      let v = uv.getY(i)
      const region = regionIndexFromU(u)
      const glowStrength = glowByRegion[region]!
      // Ground-seam contact darkening where walls/columns/structures meet y = 0 tiles across separate modules.
      if (applySeamAo && glowStrength === 0 && posVec.y >= -0.02 && posVec.y < 0.26 && Math.abs(normVec.y) < 0.65) {
        const contact = 1 - posVec.y / 0.26
        v = Math.max(uvMin, v - 0.065 * contact)
      }
      uvs[dst * 2] = u
      uvs[dst * 2 + 1] = v

      const color = paletteColors[region]!
      polyBase[dst * 3] = color.r
      polyBase[dst * 3 + 1] = color.g
      polyBase[dst * 3 + 2] = color.b

      if (translucent) {
        polyOptics[dst * 2] = translucent.opacity
        polyOptics[dst * 2 + 1] = translucent.fresnel ?? 0.85
      } else {
        polyOptics[dst * 2] = glass
        polyOptics[dst * 2 + 1] = glowStrength
      }
    }

    const startTri = indexOffset / 3
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        indices[indexOffset] = vertexOffset + index.getX(i)
        if (flipWinding) {
          indices[indexOffset + 1] = vertexOffset + index.getX(i + 2)
          indices[indexOffset + 2] = vertexOffset + index.getX(i + 1)
        } else {
          indices[indexOffset + 1] = vertexOffset + index.getX(i + 1)
          indices[indexOffset + 2] = vertexOffset + index.getX(i + 2)
        }
        indexOffset += 3
      }
    } else {
      for (let i = 0; i < pos.count; i += 3) {
        indices[indexOffset] = vertexOffset + i
        if (flipWinding) {
          indices[indexOffset + 1] = vertexOffset + i + 2
          indices[indexOffset + 2] = vertexOffset + i + 1
        } else {
          indices[indexOffset + 1] = vertexOffset + i + 1
          indices[indexOffset + 2] = vertexOffset + i + 2
        }
        indexOffset += 3
      }
    }
    const endTri = indexOffset / 3
    ranges.push({ startTri, endTri, placementIndex, placement, item })
    vertexOffset += pos.count
  }

  const merged = new BufferGeometry()
  merged.setAttribute('position', new BufferAttribute(positions, 3))
  merged.setAttribute('normal', new BufferAttribute(normals, 3))
  merged.setAttribute('uv', new BufferAttribute(uvs, 2))
  merged.setAttribute('aPolyBase', new BufferAttribute(polyBase, 3))
  merged.setAttribute('aPolyOptics', new BufferAttribute(polyOptics, 2))
  merged.setIndex(new BufferAttribute(indices, 1))
  merged.computeBoundingBox()
  merged.computeBoundingSphere()

  return { geometry: merged, ranges, triangles: totalIndices / 3 }
}

/**
 * Resolves a Three.js raycast `faceIndex` on a merged static chunk back to its source placement.
 * Uses binary search over sorted non-overlapping triangle ranges.
 */
export function pickStaticBatchPlacement(
  ranges: readonly StaticBatchRange[],
  faceIndex: number,
): StaticBatchRange | null {
  if (!Number.isInteger(faceIndex) || faceIndex < 0 || ranges.length === 0) return null
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const range = ranges[mid]!
    if (faceIndex < range.startTri) hi = mid - 1
    else if (faceIndex >= range.endTri) lo = mid + 1
    else return range
  }
  return null
}
