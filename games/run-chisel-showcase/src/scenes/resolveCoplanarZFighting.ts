import { Euler, Matrix3, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'
import { isFloorTileId, type PropPlacement } from './sceneLayouts'

export interface CoplanarInputEntry {
  placementIndex: number
  placement: PropPlacement
  geometry: BufferGeometry
}

interface LocalPlanePatch {
  nx: number
  ny: number
  nz: number
  d: number
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  area: number
}

interface WorldPlanePatch {
  nx: number
  ny: number
  nz: number
  d: number
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  bucket: 0 | 1 | 2 | 3 // 0=X, 1=Y, 2=Z, 3=oblique
}

interface ConflictConstraint {
  neighbor: number
  nx: number
  ny: number
  nz: number
  deltaD: number
}

const GROUND_LIKE_RE =
  /_(meadow|paving|ground_tile|gravel|crop_|furrow|wheat|asphalt|slab|deck|race|terrazzo|cleft_pavement|bluff|horizon|treeline|backdrop)/

const MIN_PATCH_AREA = 0.01
const GRID_CELL_M = 8
const NEAR_BAND_M = 0.042
const ZERO_CONFLICT_M = 0.0055
const OVERLAP_MIN_M = 0.025
const MIN_SEPARATION_M = 0.0044
const OFFSET_STEP_M = 0.0048

const localPatchCache = new WeakMap<BufferGeometry, readonly LocalPlanePatch[]>()

function isGroundLikeProp(id: string): boolean {
  return isFloorTileId(id) || GROUND_LIKE_RE.test(id)
}

function extractLocalPlanePatches(geometry: BufferGeometry): readonly LocalPlanePatch[] {
  const cached = localPatchCache.get(geometry)
  if (cached) return cached

  const pos = geometry.getAttribute('position')
  if (!pos) return []
  const index = geometry.getIndex()
  const triCount = (index ? index.count : pos.count) / 3
  const patches = new Map<string, LocalPlanePatch>()

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2

    const ax = pos.getX(i0)
    const ay = pos.getY(i0)
    const az = pos.getZ(i0)
    const bx = pos.getX(i1)
    const by = pos.getY(i1)
    const bz = pos.getZ(i1)
    const cx = pos.getX(i2)
    const cy = pos.getY(i2)
    const cz = pos.getZ(i2)

    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    const len = Math.hypot(nx, ny, nz)
    if (len < 1e-5) continue
    nx /= len
    ny /= len
    nz /= len

    // Downward bottom caps resting on y=0 are never visible from stage cameras.
    if (ny < -0.95 && Math.max(ay, by, cy) <= 0.02) continue

    const d = nx * ax + ny * ay + nz * az
    const key = `${Math.round(nx * 25)},${Math.round(ny * 25)},${Math.round(nz * 25)},${Math.round(d * 500)}`
    const minX = Math.min(ax, bx, cx)
    const maxX = Math.max(ax, bx, cx)
    const minY = Math.min(ay, by, cy)
    const maxY = Math.max(ay, by, cy)
    const minZ = Math.min(az, bz, cz)
    const maxZ = Math.max(az, bz, cz)

    const existing = patches.get(key)
    if (!existing) {
      patches.set(key, { nx, ny, nz, d, minX, maxX, minY, maxY, minZ, maxZ, area: len * 0.5 })
    } else {
      if (minX < existing.minX) existing.minX = minX
      if (maxX > existing.maxX) existing.maxX = maxX
      if (minY < existing.minY) existing.minY = minY
      if (maxY > existing.maxY) existing.maxY = maxY
      if (minZ < existing.minZ) existing.minZ = minZ
      if (maxZ > existing.maxZ) existing.maxZ = maxZ
      existing.area += len * 0.5
    }
  }

  const out = [...patches.values()].filter((patch) => patch.area >= MIN_PATCH_AREA)
  localPatchCache.set(geometry, out)
  return out
}

function buildOffsetCandidates(groundLike: boolean): readonly (readonly [number, number, number])[] {
  const candidates: [number, number, number][] = [[0, 0, 0]]
  const ys = groundLike ? [0, -1, -2, -3, -4, 1, 2] : [0, 1, -1, 2, -2, 3, -3]
  const xzs = [0, 1, -1, 2, -2, 3, -3, 4, -4]
  for (const dy of ys) {
    for (const dx of xzs) {
      for (const dz of xzs) {
        if (dx === 0 && dy === 0 && dz === 0) continue
        if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 5) continue
        candidates.push([dx * OFFSET_STEP_M, dy * OFFSET_STEP_M, dz * OFFSET_STEP_M])
      }
    }
  }
  candidates.sort((a, b) => {
    const ma = a[0] * a[0] + a[1] * a[1] + a[2] * a[2]
    const mb = b[0] * b[0] + b[1] * b[1] + b[2] * b[2]
    return ma - mb
  })
  return candidates
}

const STRUCT_CANDIDATES = buildOffsetCandidates(false)
const GROUND_CANDIDATES = buildOffsetCandidates(true)

/**
 * Computes tiny, watertight per-placement position micro-offsets (typically 0 mm for clean
 * placements, 4.8–19 mm for overlapping coplanar pairs) so abutting or layered modular kit
 * pieces never share identical depth planes and z-fight when orbiting or moving the camera.
 *
 * Returns a map keyed by `placementIndex` containing only placements that require a non-zero offset.
 */
export function resolveCoplanarOffsets(
  entries: readonly CoplanarInputEntry[],
): ReadonlyMap<number, readonly [number, number, number]> {
  const n = entries.length
  if (n < 2) return new Map()

  const worldAABBs: [number, number, number, number, number, number][] = new Array(n)
  const worldPatches: [WorldPlanePatch[], WorldPlanePatch[], WorldPlanePatch[], WorldPlanePatch[]][] = new Array(n)

  const matrix = new Matrix4()
  const normalMatrix = new Matrix3()
  const quat = new Quaternion()
  const euler = new Euler(0, 0, 0, 'XYZ')
  const posVec = new Vector3()
  const scaleVec = new Vector3()
  const pointVec = new Vector3()
  const normVec = new Vector3()

  for (let i = 0; i < n; i++) {
    const { placement, geometry } = entries[i]!
    const localPatches = extractLocalPlanePatches(geometry)
    if (localPatches.length === 0) {
      worldAABBs[i] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]
      worldPatches[i] = [[], [], [], []]
      continue
    }

    euler.set(0, placement.rotationY ?? 0, 0)
    quat.setFromEuler(euler)
    const [sx, sy, sz] = placement.scale ?? [1, 1, 1]
    scaleVec.set(sx, sy, sz)
    posVec.set(...placement.position)
    matrix.compose(posVec, quat, scaleVec)
    normalMatrix.getNormalMatrix(matrix)
    const te = matrix.elements

    let pMinX = Infinity
    let pMaxX = -Infinity
    let pMinY = Infinity
    let pMaxY = -Infinity
    let pMinZ = Infinity
    let pMaxZ = -Infinity
    const buckets: [WorldPlanePatch[], WorldPlanePatch[], WorldPlanePatch[], WorldPlanePatch[]] = [[], [], [], []]

    for (const lp of localPatches) {
      normVec.set(lp.nx, lp.ny, lp.nz).applyMatrix3(normalMatrix).normalize()

      const cx = (lp.minX + lp.maxX) * 0.5
      const cy = (lp.minY + lp.maxY) * 0.5
      const cz = (lp.minZ + lp.maxZ) * 0.5
      const ex = (lp.maxX - lp.minX) * 0.5
      const ey = (lp.maxY - lp.minY) * 0.5
      const ez = (lp.maxZ - lp.minZ) * 0.5

      const wx = te[0]! * cx + te[4]! * cy + te[8]! * cz + te[12]!
      const wy = te[1]! * cx + te[5]! * cy + te[9]! * cz + te[13]!
      const wz = te[2]! * cx + te[6]! * cy + te[10]! * cz + te[14]!
      const rx = Math.abs(te[0]!) * ex + Math.abs(te[4]!) * ey + Math.abs(te[8]!) * ez
      const ry = Math.abs(te[1]!) * ex + Math.abs(te[5]!) * ey + Math.abs(te[9]!) * ez
      const rz = Math.abs(te[2]!) * ex + Math.abs(te[6]!) * ey + Math.abs(te[10]!) * ez

      const minX = wx - rx
      const maxX = wx + rx
      const minY = wy - ry
      const maxY = wy + ry
      const minZ = wz - rz
      const maxZ = wz + rz

      const proj = lp.d - (lp.nx * cx + lp.ny * cy + lp.nz * cz)
      pointVec.set(cx + lp.nx * proj, cy + lp.ny * proj, cz + lp.nz * proj).applyMatrix4(matrix)
      const d = normVec.x * pointVec.x + normVec.y * pointVec.y + normVec.z * pointVec.z

      const ax = Math.abs(normVec.x)
      const ay = Math.abs(normVec.y)
      const az = Math.abs(normVec.z)
      // Oblique normals (e.g. 45-degree rotated walls/hedges or pitched roofs) share bucket 3 so
      // floating-point rounding near |nx| === |nz| never splits matching faces into different buckets.
      const bucket: 0 | 1 | 2 | 3 = ay >= 0.85 ? 1 : ax >= 0.85 ? 0 : az >= 0.85 ? 2 : 3

      buckets[bucket].push({
        nx: normVec.x,
        ny: normVec.y,
        nz: normVec.z,
        d,
        minX,
        maxX,
        minY,
        maxY,
        minZ,
        maxZ,
        bucket,
      })

      if (minX < pMinX) pMinX = minX
      if (maxX > pMaxX) pMaxX = maxX
      if (minY < pMinY) pMinY = minY
      if (maxY > pMaxY) pMaxY = maxY
      if (minZ < pMinZ) pMinZ = minZ
      if (maxZ > pMaxZ) pMaxZ = maxZ
    }

    worldAABBs[i] = [pMinX, pMaxX, pMinY, pMaxY, pMinZ, pMaxZ]
    worldPatches[i] = buckets
  }

  // Broad-phase 2D spatial grid on XZ.
  const grid = new Map<string, number[]>()
  for (let i = 0; i < n; i++) {
    const box = worldAABBs[i]!
    if (box[0] === Infinity) continue
    const gx0 = Math.floor((box[0] - NEAR_BAND_M) / GRID_CELL_M)
    const gx1 = Math.floor((box[1] + NEAR_BAND_M) / GRID_CELL_M)
    const gz0 = Math.floor((box[4] - NEAR_BAND_M) / GRID_CELL_M)
    const gz1 = Math.floor((box[5] + NEAR_BAND_M) / GRID_CELL_M)
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = `${gx},${gz}`
        let cell = grid.get(key)
        if (!cell) {
          cell = []
          grid.set(key, cell)
        }
        cell.push(i)
      }
    }
  }

  const conflicts: ConflictConstraint[][] = Array.from({ length: n }, () => [])
  const hasZeroConflict = new Uint8Array(n)
  const seenPairs = new Set<number>()

  for (const cell of grid.values()) {
    for (let ai = 0; ai < cell.length; ai++) {
      const i = cell[ai]!
      const a = worldAABBs[i]!
      const wpa = worldPatches[i]!
      for (let bi = ai + 1; bi < cell.length; bi++) {
        const j = cell[bi]!
        const pairKey = i < j ? i * n + j : j * n + i
        if (seenPairs.has(pairKey)) continue
        seenPairs.add(pairKey)

        const b = worldAABBs[j]!
        if (a[1] < b[0] - NEAR_BAND_M || b[1] < a[0] - NEAR_BAND_M) continue
        if (a[3] < b[2] - NEAR_BAND_M || b[3] < a[2] - NEAR_BAND_M) continue
        if (a[5] < b[4] - NEAR_BAND_M || b[5] < a[4] - NEAR_BAND_M) continue

        const wpb = worldPatches[j]!
        const pairSeen = new Set<string>()
        for (const bucket of [0, 1, 2, 3] as const) {
          const listA = wpa[bucket]
          const listB = wpb[bucket]
          if (listA.length === 0 || listB.length === 0) continue
          for (const pa of listA) {
            for (const pb of listB) {
              const dot = pa.nx * pb.nx + pa.ny * pb.ny + pa.nz * pb.nz
              if (dot < 0.992) continue
              const dd = pa.d - pb.d
              if (Math.abs(dd) > NEAR_BAND_M) continue

              const ox = Math.min(pa.maxX, pb.maxX) - Math.max(pa.minX, pb.minX)
              const oy = Math.min(pa.maxY, pb.maxY) - Math.max(pa.minY, pb.minY)
              const oz = Math.min(pa.maxZ, pb.maxZ) - Math.max(pa.minZ, pb.minZ)
              let tangentOk: boolean
              if (bucket === 1) {
                tangentOk = ox > OVERLAP_MIN_M && oz > OVERLAP_MIN_M
              } else if (bucket === 0) {
                tangentOk = oy > OVERLAP_MIN_M && oz > OVERLAP_MIN_M
              } else if (bucket === 2) {
                tangentOk = ox > OVERLAP_MIN_M && oy > OVERLAP_MIN_M
              } else {
                // Oblique face: require real overlap on at least 2 axes and non-disjoint on the 3rd.
                const wideAxes = Number(ox > OVERLAP_MIN_M) + Number(oy > OVERLAP_MIN_M) + Number(oz > OVERLAP_MIN_M)
                tangentOk = wideAxes >= 2 && ox > -NEAR_BAND_M && oy > -NEAR_BAND_M && oz > -NEAR_BAND_M
              }
              if (!tangentOk) continue

              const fk = `${Math.round(pa.nx * 10)},${Math.round(pa.ny * 10)},${Math.round(pa.nz * 10)},${Math.round(dd * 200)}`
              if (pairSeen.has(fk)) continue
              pairSeen.add(fk)

              conflicts[i]!.push({ neighbor: j, nx: pa.nx, ny: pa.ny, nz: pa.nz, deltaD: dd })
              conflicts[j]!.push({ neighbor: i, nx: pb.nx, ny: pb.ny, nz: pb.nz, deltaD: -dd })
              if (Math.abs(dd) < ZERO_CONFLICT_M) {
                hasZeroConflict[i] = 1
                hasZeroConflict[j] = 1
              }
            }
          }
        }
      }
    }
  }

  // Non-ground structures stay anchored first; ground/floor slabs drop downward when overlapping.
  const order = Array.from({ length: n }, (_, i) => i)
  order.sort(
    (a, b) =>
      Number(isGroundLikeProp(entries[a]!.placement.id)) - Number(isGroundLikeProp(entries[b]!.placement.id)) ||
      a - b,
  )

  const offsets: (readonly [number, number, number])[] = Array.from({ length: n }, () => [0, 0, 0])
  const placed = new Uint8Array(n)
  // Fix non-conflicting placements at [0,0,0] first so shifted neighbors never land on their planes.
  for (let i = 0; i < n; i++) {
    if (!hasZeroConflict[i]) placed[i] = 1
  }

  const result = new Map<number, readonly [number, number, number]>()
  for (const i of order) {
    if (placed[i]) continue
    const active = conflicts[i]!.filter((c) => placed[c.neighbor] === 1)
    if (active.length === 0) {
      placed[i] = 1
      continue
    }

    const candidates = isGroundLikeProp(entries[i]!.placement.id) ? GROUND_CANDIDATES : STRUCT_CANDIDATES
    let chosen: readonly [number, number, number] = [0, 0, 0]
    let bestWorstGap = -1

    for (const cand of candidates) {
      let worstGap = Infinity
      for (const c of active) {
        const nb = offsets[c.neighbor]!
        const sep = Math.abs(
          c.deltaD + c.nx * (cand[0] - nb[0]) + c.ny * (cand[1] - nb[1]) + c.nz * (cand[2] - nb[2]),
        )
        if (sep < worstGap) worstGap = sep
        if (worstGap < MIN_SEPARATION_M) break
      }
      if (worstGap >= MIN_SEPARATION_M) {
        chosen = cand
        break
      }
      if (worstGap > bestWorstGap) {
        bestWorstGap = worstGap
        chosen = cand
      }
    }

    offsets[i] = chosen
    placed[i] = 1
    if (chosen[0] !== 0 || chosen[1] !== 0 || chosen[2] !== 0) {
      result.set(entries[i]!.placementIndex, chosen)
    }
  }

  return result
}
