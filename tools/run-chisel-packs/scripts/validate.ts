import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { AnimationMixer, Euler, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { z } from 'zod'
import { BUDGETS, propTierForBounds } from '../contracts/budgets'
import { buildManifestSchema, type AvatarPartEntry, type AvatarProportions, type CharacterPreset, type HeldItemEntry, type PackCatalog, type WorldPropEntry } from '../contracts/catalog'
import { propPaletteFor } from '../contracts/colorDirection'
import { fragmentedStructureDefSchema } from '../contracts/destructible'
import { heldCarryClip } from '../contracts/heldCarry'
import { leavesFor, POLY_PACK_KEYS } from '../contracts/packs'
import { PALETTE_REGION_U } from '../contracts/palette'
import { armThicknessFactorFor, heldSocketOffsetFor, isArmShieldHeldItem } from '../contracts/proportions'
import { RAGDOLL_RIG_TEMPLATES } from '../contracts/ragdoll'
import { RIG_SPECS, UAL1_RIG, type RigId } from '../contracts/rig'
import { HUMAN_SCALE } from '../contracts/worldScale'
import {
  auditRigClips,
  createAuditProportionController,
  loadGlbHeadless,
  loadPresetForAudit,
  optimizeClipForAudit,
  serializeReportSummary,
  triTriIntersect,
} from '../src/animationAudit'
import { withConstructionKit } from '../src/constructionKitCatalog'
import { isIdentityTransform, nodeTriangleCount, parseGlb, readAccessor, type ParsedGlb } from '../src/glbInspect'
import { META_DIR, STAGE_DIR, TOOL_ROOT } from '../src/paths'
import { assertPackColorAssignments, assertPropColors } from '../src/propColors'
import { assertPropScale } from '../src/propScale'
import { verifyBuiltEnvironmentLevels } from './export-environment-levels'

function assertFiniteWeightsAndPositions(glb: ParsedGlb, nodeName: string, isSkinned: boolean, jointCount: number): void {
  const node = glb.doc.nodes?.find((n) => n.name === nodeName)
  if (!node || node.mesh === undefined) throw new Error(`Missing mesh node "${nodeName}"`)
  if (isSkinned && !isIdentityTransform(node)) {
    throw new Error(`Skinned node "${nodeName}" must have an identity local transform`)
  }
  const mesh = glb.doc.meshes?.[node.mesh]
  if (!mesh || mesh.primitives.length === 0) throw new Error(`Mesh "${nodeName}" has no primitives`)
  if (mesh.primitives.length > 1) {
    throw new Error(`Mesh "${nodeName}" has ${mesh.primitives.length} primitives (must be 1 shared material for S23 Ultra draw-call budget)`)
  }
  const prim = mesh.primitives[0]!
  const posIdx = prim.attributes.POSITION
  if (posIdx === undefined) throw new Error(`Mesh "${nodeName}" missing POSITION`)
  const positions = readAccessor(glb, posIdx)
  for (const row of positions) {
    if (row.some((v) => !Number.isFinite(v))) throw new Error(`Mesh "${nodeName}" has non-finite position`)
  }
  const normIdx = prim.attributes.NORMAL
  if (normIdx === undefined) throw new Error(`Mesh "${nodeName}" missing NORMAL`)
  const normals = readAccessor(glb, normIdx)
  for (const row of normals) {
    const len = Math.hypot(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0)
    if (!Number.isFinite(len) || Math.abs(len - 1) > 0.05) {
      throw new Error(`Mesh "${nodeName}" has non-unit normal (len=${len})`)
    }
  }
  const uvIdx = prim.attributes.TEXCOORD_0
  if (uvIdx === undefined) throw new Error(`Mesh "${nodeName}" missing TEXCOORD_0 for 6-region UV palette`)
  const uvs = readAccessor(glb, uvIdx)
  for (const [u, v] of uvs) {
    if (!Number.isFinite(u) || !Number.isFinite(v) || u! < -0.01 || u! > 1.01 || v! < -0.01 || v! > 1.01) {
      throw new Error(`Mesh "${nodeName}" has out-of-range UV (${u}, ${v})`)
    }
  }
  if (isSkinned) {
    if (node.skin === undefined) throw new Error(`Part "${nodeName}" must reference a skin`)
    const jIdx = prim.attributes.JOINTS_0
    const wIdx = prim.attributes.WEIGHTS_0
    if (jIdx === undefined || wIdx === undefined) throw new Error(`Part "${nodeName}" missing JOINTS_0 or WEIGHTS_0`)
    const joints = readAccessor(glb, jIdx)
    const weights = readAccessor(glb, wIdx)
    for (let i = 0; i < weights.length; i++) {
      const wRow = weights[i]!
      const jRow = joints[i]!
      const sum = wRow.reduce((a, b) => a + b, 0)
      if (!Number.isFinite(sum) || Math.abs(sum - 1) > 1e-3 || wRow.some((w) => w < -1e-6)) {
        throw new Error(`Part "${nodeName}" vertex ${i} has unnormalized weights (sum=${sum})`)
      }
      if (jRow.some((j) => j < 0 || j >= jointCount)) {
        throw new Error(`Part "${nodeName}" vertex ${i} references out-of-range joint`)
      }
    }
  }
}

const partExtrasSchema = z
  .object({
    polyRegions: z.record(z.string(), z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])).optional(),
    polyCovers: z.array(z.string().min(1)).optional(),
  })
  .passthrough()

/**
 * A part must not carry a region tag that it covers itself. The runtime removes every covered region,
 * so such a part removes its own boots or gauntlets.
 */
function assertNoSelfCover(glb: ParsedGlb, nodeName: string): void {
  const node = glb.doc.nodes?.find((n) => n.name === nodeName)
  if (!node) throw new Error(`Missing mesh node "${nodeName}"`)
  const extras = partExtrasSchema.parse(node.extras ?? {})
  const own = Object.keys(extras.polyRegions ?? {}).filter((tag) => (extras.polyCovers ?? []).includes(tag))
  if (own.length > 0) {
    throw new Error(`Part "${nodeName}" covers its own regions (${own.join(', ')}). The runtime then hides them.`)
  }
}

function collectGlbFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectGlbFiles(full, out)
    else if (entry.name.endsWith('.glb')) out.push(full)
  }
  return out
}

function assertNoOrphanGlbs(manifest: z.infer<typeof buildManifestSchema>, levelPaths: string[]): void {
  const expected = new Set(levelPaths)
  for (const cat of manifest.packs) {
    const charLeafDir = join(STAGE_DIR, leavesFor(cat.pack).find((l) => l.kind === 'characters')!.id)
    const worldLeaf = leavesFor(cat.pack).find((l) => l.kind === 'world')
    const worldLeafDir = worldLeaf ? join(STAGE_DIR, worldLeaf.id) : null
    if (cat.rigModelPath) expected.add(join(charLeafDir, cat.rigModelPath))
    for (const cr of cat.creatureRigs ?? []) expected.add(join(charLeafDir, cr.rigModelPath))
    for (const part of cat.parts) {
      const dir = part.leaf === 'characters' ? charLeafDir : worldLeafDir!
      expected.add(join(dir, part.relativePath))
    }
    for (const held of cat.heldItems) {
      const dir = held.leaf === 'characters' ? charLeafDir : worldLeafDir!
      expected.add(join(dir, held.relativePath))
    }
    for (const prop of cat.props) {
      const dir = prop.leaf === 'characters' ? charLeafDir : worldLeafDir!
      expected.add(join(dir, prop.relativePath))
    }
  }
  const actual = collectGlbFiles(STAGE_DIR)
  const orphans = actual.filter((p) => !expected.has(p)).map((p) => relative(STAGE_DIR, p))
  if (orphans.length > 0) {
    throw new Error(`Found unreferenced stale GLB files in out/jam-stage: ${orphans.join(', ')}`)
  }
}

function assertCoveredRegionContinuity(glb: ParsedGlb, part: AvatarPartEntry): void {
  if ((part.rigId ?? 'ual1') !== 'ual1') return
  const node = glb.doc.nodes?.find((n) => n.name === part.nodeName)
  if (!node || node.mesh === undefined) return
  const extras = partExtrasSchema.parse(node.extras ?? {})
  const covers = extras.polyCovers ?? []
  const positions = readAccessor(glb, glb.doc.meshes![node.mesh]!.primitives[0]!.attributes.POSITION!)
  const hasXBand = (lo: number, hi: number) => positions.some((p) => Math.abs(p[0] ?? 0) >= lo && Math.abs(p[0] ?? 0) <= hi)
  const hasYBand = (lo: number, hi: number) => positions.some((p) => (p[1] ?? 0) >= lo && (p[1] ?? 0) <= hi)
  if (covers.includes('upperarm') && (!hasXBand(0.16, 0.28) || !hasXBand(0.28, 0.40))) {
    throw new Error(`Part "${part.id}" declares cover "upperarm" without covering upperarm X span [0.16..0.40]`)
  }
  if (covers.includes('forearm') && (!hasXBand(0.42, 0.54) || !hasXBand(0.54, 0.65))) {
    throw new Error(`Part "${part.id}" declares cover "forearm" without covering full forearm X span [0.42..0.65]`)
  }
  if (covers.includes('thigh') && (!hasYBand(0.76, 0.94) || !hasYBand(0.58, 0.76))) {
    throw new Error(`Part "${part.id}" declares cover "thigh" without covering full thigh Y span [0.58..0.94]`)
  }
  if (covers.includes('shin') && (!hasYBand(0.32, 0.52) || !hasYBand(0.12, 0.32))) {
    throw new Error(`Part "${part.id}" declares cover "shin" without covering full shin Y span [0.12..0.52]`)
  }
}

function assertChestCollarCoverage(glb: ParsedGlb, nodeName: string): void {
  const node = glb.doc.nodes?.find((n) => n.name === nodeName)
  if (!node || node.mesh === undefined) return
  const extras = partExtrasSchema.parse(node.extras ?? {})
  if (!(extras.polyCovers ?? []).includes('chest')) return
  const positions = readAccessor(glb, glb.doc.meshes![node.mesh]!.primitives[0]!.attributes.POSITION!)
  const maxY = positions.reduce((m, row) => Math.max(m, row[1] ?? -Infinity), -Infinity)
  if (maxY < 1.59) {
    throw new Error(`Part "${nodeName}" covers "chest" (up to neck_base y=1.606) but ends at y=${maxY.toFixed(3)}`)
  }
}

type Vec3Tuple = [number, number, number]

function maxFrontRaycastZ(positions: Vec3Tuple[], tris: number[], x: number, y: number): number | null {
  let best = -Infinity
  for (const t of tris) {
    const base = t * 3
    const p0 = positions[base]!
    const p1 = positions[base + 1]!
    const p2 = positions[base + 2]!
    const minX = Math.min(p0[0], p1[0], p2[0])
    const maxX = Math.max(p0[0], p1[0], p2[0])
    if (x < minX - 1e-5 || x > maxX + 1e-5) continue
    const minY = Math.min(p0[1], p1[1], p2[1])
    const maxY = Math.max(p0[1], p1[1], p2[1])
    if (y < minY - 1e-5 || y > maxY + 1e-5) continue
    const det = (p1[1] - p2[1]) * (p0[0] - p2[0]) + (p2[0] - p1[0]) * (p0[1] - p2[1])
    if (Math.abs(det) < 1e-10) continue
    const w0 = ((p1[1] - p2[1]) * (x - p2[0]) + (p2[0] - p1[0]) * (y - p2[1])) / det
    const w1 = ((p2[1] - p0[1]) * (x - p2[0]) + (p0[0] - p2[0]) * (y - p2[1])) / det
    const w2 = 1 - w0 - w1
    if (w0 >= -1e-5 && w1 >= -1e-5 && w2 >= -1e-5) {
      const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2]
      if (z > 0 && z > best) best = z
    }
  }
  return Number.isFinite(best) ? best : null
}

function assertChestFrontAppliqueClearance(glb: ParsedGlb, part: AvatarPartEntry): void {
  if (part.slot !== 'torso' || (part.rigId ?? 'ual1') !== 'ual1') return
  const node = glb.doc.nodes?.find((n) => n.name === part.nodeName)
  if (!node || node.mesh === undefined) return
  const extras = partExtrasSchema.parse(node.extras ?? {})
  if (!(extras.polyCovers ?? []).includes('chest')) return

  const mesh = glb.doc.meshes![node.mesh]!
  const prim = mesh.primitives[0]!
  const basePos = readAccessor(glb, prim.attributes.POSITION!) as Vec3Tuple[]
  const uvs = readAccessor(glb, prim.attributes.TEXCOORD_0!) as [number, number][]
  const indices = prim.indices !== undefined ? readAccessor(glb, prim.indices).map((r) => r[0]!) : basePos.map((_, i) => i)
  const triCount = Math.floor(indices.length / 3)

  // Group triangles into welded vertex islands (equivalent to polykit groups)
  const parent = Array.from({ length: triCount }, (_, i) => i)
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!
      a = parent[a]!
    }
    return a
  }
  const union = (a: number, b: number): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
  }
  const firstTriByVertKey = new Map<string, number>()
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const p = basePos[indices[t * 3 + k]!]!
      const key = `${Math.round(p[0] * 10000)},${Math.round(p[1] * 10000)},${Math.round(p[2] * 10000)}`
      const prev = firstTriByVertKey.get(key)
      if (prev === undefined) firstTriByVertKey.set(key, t)
      else union(prev, t)
    }
  }

  const islands = new Map<number, number[]>()
  for (let t = 0; t < triCount; t++) {
    const root = find(t)
    let arr = islands.get(root)
    if (!arr) {
      arr = []
      islands.set(root, arr)
    }
    arr.push(t)
  }

  interface IslandBounds {
    tris: number[]
    minX: number
    maxX: number
    minY: number
    maxY: number
    maxZ: number
  }
  const measured: IslandBounds[] = []
  for (const tris of islands.values()) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    let maxZ = -Infinity
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const p = basePos[indices[t * 3 + k]!]!
        if (p[0] < minX) minX = p[0]
        if (p[0] > maxX) maxX = p[0]
        if (p[1] < minY) minY = p[1]
        if (p[1] > maxY) maxY = p[1]
        if (p[2] > maxZ) maxZ = p[2]
      }
    }
    measured.push({ tris, minX, maxX, minY, maxY, maxZ })
  }

  const shell = measured
    .filter((i) => i.minX < -0.1 && i.maxX > 0.1 && i.minY < 1.3 && i.maxY > 1.55)
    .sort((a, b) => b.tris.length - a.tris.length)[0]
  if (!shell) throw new Error(`Torso "${part.id}" missing main torso shell island`)

  // The sleeves share the armhole edges with the chest. Cast only against the chest wall.
  const skin = glb.doc.skins![node.skin!]!
  const armBones = new Set(skin.joints.flatMap((n, i) =>
    /^(upperarm|lowerarm|hand)_/.test(glb.doc.nodes![n]!.name ?? '') ? [i] : [],
  ))
  const joints = readAccessor(glb, prim.attributes.JOINTS_0!)
  const weights = readAccessor(glb, prim.attributes.WEIGHTS_0!)
  const onArm = joints.map((row, i) => row.some((j, k) => armBones.has(j) && weights[i]![k]! > 0))
  const chestTris = shell.tris.filter((t) => indices.slice(t * 3, t * 3 + 3).every((v) => !onArm[v]))

  const frontAppliques = measured.filter(
    (i) =>
      i !== shell &&
      Math.max(Math.abs(i.minX), Math.abs(i.maxX)) <= 0.22 &&
      i.minY < 1.56 &&
      i.maxY > 1.2 &&
      i.maxZ > 0.02 &&
      i.minX < 0.15 &&
      i.maxX > -0.15,
  )

  const targetNames = mesh.extras?.targetNames ?? []
  const targetDeltas = (prim.targets ?? []).map((t) =>
    t.POSITION !== undefined ? (readAccessor(glb, t.POSITION) as Vec3Tuple[]) : null,
  )
  const poses: { label: string; triVerts: Vec3Tuple[] }[] = [
    {
      label: 'base',
      triVerts: indices.map((vi) => basePos[vi]!),
    },
  ]
  for (let mi = 0; mi < targetNames.length; mi++) {
    const delta = targetDeltas[mi]
    if (!delta) continue
    poses.push({
      label: targetNames[mi]!,
      triVerts: indices.map((vi) => {
        const b = basePos[vi]!
        const d = delta[vi]!
        return [b[0] + d[0], b[1] + d[1], b[2] + d[2]]
      }),
    })
  }

  for (const pose of poses) {
    for (const app of frontAppliques) {
      const x0 = Math.max(-0.15, app.minX)
      const x1 = Math.min(0.15, app.maxX)
      const y0 = Math.max(1.2, app.minY)
      const y1 = Math.min(1.56, app.maxY)
      let minClear = Infinity
      let worst: [number, number] = [0, 0]
      let hits = 0
      for (let x = x0; x <= x1 + 1e-5; x += 0.006) {
        for (let y = y0; y <= y1 + 1e-5; y += 0.006) {
          const sz = maxFrontRaycastZ(pose.triVerts, chestTris, x, y)
          const az = maxFrontRaycastZ(pose.triVerts, app.tris, x, y)
          if (sz !== null && az !== null) {
            hits++
            const diff = az - sz
            if (diff < minClear) {
              minClear = diff
              worst = [x, y]
            }
          }
        }
      }
      if (hits > 0 && minClear < 0.0005) {
        throw new Error(
          `Torso "${part.id}" [${pose.label}] chest appliqué penetrates torso shell (minClear=${(minClear * 1000).toFixed(2)}mm at x=${worst[0].toFixed(3)}, y=${worst[1].toFixed(3)})`,
        )
      }
    }

    if (part.id === 'torso_sim_blazer') {
      const shirtTris: number[] = []
      const tieTris: number[] = []
      for (let t = 0; t < triCount; t++) {
        const i0 = indices[t * 3]!
        const u = uvs[i0]![0]!
        const xs = [pose.triVerts[t * 3]![0], pose.triVerts[t * 3 + 1]![0], pose.triVerts[t * 3 + 2]![0]]
        const ys = [pose.triVerts[t * 3]![1], pose.triVerts[t * 3 + 1]![1], pose.triVerts[t * 3 + 2]![1]]
        const maxAbsX = Math.max(...xs.map(Math.abs))
        const minY = Math.min(...ys)
        const maxY = Math.max(...ys)
        if (Math.abs(u - PALETTE_REGION_U.metal) < 0.04 && minY >= 1.28 && maxY <= 1.62 && maxAbsX <= 0.06) {
          shirtTris.push(t)
        } else if (Math.abs(u - PALETTE_REGION_U.accent) < 0.04 && minY >= 1.3 && maxY <= 1.62 && maxAbsX <= 0.03) {
          tieTris.push(t)
        }
      }
      if (shirtTris.length === 0 || tieTris.length === 0) {
        throw new Error(`torso_sim_blazer [${pose.label}] missing chest shirt/tie geometry`)
      }
      let tieHits = 0
      for (let x = -0.02; x <= 0.0201; x += 0.005) {
        for (let y = 1.33; y <= 1.59; y += 0.005) {
          const tz = maxFrontRaycastZ(pose.triVerts, tieTris, x, y)
          const shz = maxFrontRaycastZ(pose.triVerts, shirtTris, x, y)
          if (tz !== null && shz !== null) {
            tieHits++
            const minReq = Math.abs(x) <= 0.008 ? 0.006 : 0
            if (tz - shz < minReq) {
              throw new Error(
                `torso_sim_blazer [${pose.label}] tie clips shirt (diff=${((tz - shz) * 1000).toFixed(2)}mm < ${(minReq * 1000).toFixed(1)}mm at x=${x.toFixed(3)}, y=${y.toFixed(3)})`,
              )
            }
          }
        }
      }
      if (tieHits < 10) {
        throw new Error(`torso_sim_blazer [${pose.label}] tie overlap sample count too small (${tieHits})`)
      }
    }
  }
}

const REQUIRED_BODY_MORPHS = ['body_slim', 'body_heavy', 'body_orc', 'body_troll']
const REQUIRED_HEAD_MORPHS = ['head_orc', 'head_troll']

function assertMorphAndLayerContracts(glb: ParsedGlb, part: AvatarPartEntry): void {
  if ((part.rigId ?? 'ual1') !== 'ual1') return
  const node = glb.doc.nodes?.find((n) => n.name === part.nodeName)
  if (!node || node.mesh === undefined) return
  const mesh = glb.doc.meshes?.[node.mesh]
  const targetNames = new Set(mesh?.extras?.targetNames ?? [])
  const extras = partExtrasSchema.parse(node.extras ?? {})

  if (part.slot === 'torso' || part.slot === 'legs' || part.slot === 'back') {
    const missing = REQUIRED_BODY_MORPHS.filter((name) => !targetNames.has(name))
    if (missing.length > 0) {
      throw new Error(`Part "${part.id}" (${part.slot}) is missing body morph targets: ${missing.join(', ')}`)
    }
  }
  if (part.slot === 'headwear' || (part.slot === 'hair' && part.id !== 'hair_orc_mohawk')) {
    const missing = REQUIRED_HEAD_MORPHS.filter((name) => !targetNames.has(name))
    if (missing.length > 0) {
      throw new Error(`Part "${part.id}" (${part.slot}) is missing head-fit morph targets: ${missing.join(', ')}`)
    }
  }
  if (part.slot === 'hair' && !(extras.polyCovers ?? []).includes('hair')) {
    throw new Error(`Hair part "${part.id}" must cover "hair" so monster head crests are culled`)
  }
  if (part.slot === 'legs' && !('legs_waist' in (extras.polyRegions ?? {}))) {
    throw new Error(`Legs part "${part.id}" must tag its waistband/buckle as "legs_waist"`)
  }
  if (part.id === 'head_troll' && !('hair' in (extras.polyRegions ?? {}))) {
    throw new Error('head_troll must tag its crest tufts as "hair" for hidesHair headwear culling')
  }
}

function assertCreatureLegSides(glb: ParsedGlb, nodeName: string, rigId: RigId): void {
  if (rigId === 'ual1' || rigId === 'serpent') return
  const node = glb.doc.nodes?.find((n) => n.name === nodeName)
  if (!node || node.mesh === undefined || node.skin === undefined) return
  const skin = glb.doc.skins?.[node.skin]
  if (!skin) return
  const jointNames = skin.joints.map((idx) => glb.doc.nodes?.[idx]?.name ?? '')
  const prim = glb.doc.meshes![node.mesh]!.primitives[0]!
  const positions = readAccessor(glb, prim.attributes.POSITION!)
  const joints = readAccessor(glb, prim.attributes.JOINTS_0!)
  const weights = readAccessor(glb, prim.attributes.WEIGHTS_0!)
  const leftPattern =
    rigId === 'quadruped'
      ? /^leg_[fb]l_/
      : rigId === 'arachnid'
        ? /^leg_\d+_l_/
        : rigId === 'avian'
          ? /^(?:wing|leg)_.*_l$|^foot_l$/
          : rigId === 'dragon'
            ? /^(?:wing|foreleg|hindleg)_.*_l$/
            : rigId === 'kaiju'
              ? /^(?:arm|leg)_.*_l$|^(?:hand|foot)_l$/
              : /^(?:pelvic_)?fin_l$/
  const rightPattern =
    rigId === 'quadruped'
      ? /^leg_[fb]r_/
      : rigId === 'arachnid'
        ? /^leg_\d+_r_/
        : rigId === 'avian'
          ? /^(?:wing|leg)_.*_r$|^foot_r$/
          : rigId === 'dragon'
            ? /^(?:wing|foreleg|hindleg)_.*_r$/
            : rigId === 'kaiju'
              ? /^(?:arm|leg)_.*_r$|^(?:hand|foot)_r$/
              : /^(?:pelvic_)?fin_r$/
  let checkedLeft = 0
  let checkedRight = 0
  for (let i = 0; i < positions.length; i++) {
    const x = positions[i]![0]!
    const jRow = joints[i]!
    const wRow = weights[i]!
    for (let slot = 0; slot < 4; slot++) {
      if ((wRow[slot] ?? 0) < 0.5) continue
      const jName = jointNames[jRow[slot] ?? -1] ?? ''
      if (leftPattern.test(jName)) {
        checkedLeft++
        if (x <= 0.01) {
          throw new Error(`Part "${nodeName}" left limb vertex (${jName}) has non-positive x=${x.toFixed(3)}`)
        }
      } else if (rightPattern.test(jName)) {
        checkedRight++
        if (x >= -0.01) {
          throw new Error(`Part "${nodeName}" right limb vertex (${jName}) has non-negative x=${x.toFixed(3)}`)
        }
      }
    }
  }
  if (checkedLeft === 0 || checkedRight === 0) {
    throw new Error(`Part "${nodeName}" (${rigId}) missing left/right limb vertices (L=${checkedLeft}, R=${checkedRight})`)
  }
}

function assertHeldPalmClearance(glb: ParsedGlb, held: HeldItemEntry): void {
  if (isArmShieldHeldItem(held.id)) return
  const node = glb.doc.nodes?.find((n) => n.name === held.nodeName)
  if (!node || node.mesh === undefined) return
  const posIdx = glb.doc.meshes![node.mesh]!.primitives[0]!.attributes.POSITION!
  const positions = readAccessor(glb, posIdx)
  let minX = Infinity
  let maxX = -Infinity
  for (const [x, y, z] of positions) {
    if (Math.abs(y!) <= 0.078 && z! >= -0.080 && z! <= 0.025) {
      if (x! < minX) minX = x!
      if (x! > maxX) maxX = x!
    }
  }
  if (held.hand === 'hand_r' && minX < -0.032) {
    throw new Error(`Held "${held.id}" (${held.hand}) penetrates palm back (minX=${minX.toFixed(4)} < -0.032)`)
  }
  if (held.hand === 'hand_l' && maxX > 0.032) {
    throw new Error(`Held "${held.id}" (${held.hand}) penetrates palm back (maxX=${maxX.toFixed(4)} > 0.032)`)
  }
}

async function assertHeldPresetClips(
  presets: CharacterPreset[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
): Promise<void> {
  const heldPresets = presets.filter((p) => (p.rigId ?? 'ual1') === 'ual1' && (p.heldRight || p.heldLeft))
  if (heldPresets.length === 0) return
  const coreRel = '3D/characters/core-rig.glb'
  const corePath = join(STAGE_DIR, 'run-chisel-core', coreRel)
  let coreGltf = auditCache.get(corePath)
  if (!coreGltf) {
    coreGltf = await loadGlbHeadless(corePath)
    auditCache.set(corePath, coreGltf)
  }
  const root = coreGltf.scene
  const handR = root.getObjectByName('hand_r')
  const handL = root.getObjectByName('hand_l')
  const mid3R = root.getObjectByName('middle_03_r')
  const mid3L = root.getObjectByName('middle_03_l')
  if (!handR || !handL || !mid3R || !mid3L) throw new Error('core-rig.glb missing hand/finger bones for held audit')
  const sockets = UAL1_RIG.heldSockets
  const dummyR = new Mesh()
  dummyR.position.fromArray(sockets.hand_r.palmOffset)
  dummyR.rotation.set(sockets.hand_r.rotationEuler[0], sockets.hand_r.rotationEuler[1], sockets.hand_r.rotationEuler[2], 'XYZ')
  const dummyL = new Mesh()
  dummyL.position.fromArray(sockets.hand_l.palmOffset)
  dummyL.rotation.set(sockets.hand_l.rotationEuler[0], sockets.hand_l.rotationEuler[1], sockets.hand_l.rotationEuler[2], 'XYZ')
  handR.add(dummyR)
  handL.add(dummyL)
  const mixer = new AnimationMixer(root)
  const pR = new Vector3()
  const pL = new Vector3()
  const tip = new Vector3()
  try {
    for (const preset of heldPresets) {
      const clip = coreGltf.animations.find((c) => c.name === preset.clip)
      if (!clip) throw new Error(`Preset "${preset.id}" references missing clip "${preset.clip}"`)
      for (let step = 0; step < 8; step++) {
        mixer.stopAllAction()
        mixer.clipAction(clip).reset().play()
        mixer.setTime((clip.duration * step) / 8)
        root.updateMatrixWorld(true)
        dummyR.getWorldPosition(pR)
        dummyL.getWorldPosition(pL)
        if (preset.heldRight) {
          mid3R.getWorldPosition(tip).applyMatrix4(dummyR.matrixWorld.clone().invert())
          if (tip.z > 0.05) {
            throw new Error(`Preset "${preset.id}" holds ${preset.heldRight} in open-hand clip "${preset.clip}" (mid3.z=${tip.z.toFixed(3)})`)
          }
        }
        if (preset.heldLeft && !isArmShieldHeldItem(preset.heldLeft)) {
          mid3L.getWorldPosition(tip).applyMatrix4(dummyL.matrixWorld.clone().invert())
          if (tip.z > 0.05) {
            throw new Error(`Preset "${preset.id}" holds ${preset.heldLeft} in open-hand clip "${preset.clip}" (mid3.z=${tip.z.toFixed(3)})`)
          }
        }
        if (preset.heldRight && preset.heldLeft) {
          const dist = pR.distanceTo(pL)
          if (dist < 0.25) {
            throw new Error(`Preset "${preset.id}" two-handed clip "${preset.clip}" brings held sockets too close (${dist.toFixed(3)}m < 0.25m)`)
          }
        }
      }
    }
  } finally {
    mixer.stopAllAction()
    handR.remove(dummyR)
    handL.remove(dummyL)
  }
}

function assertShoulderSocketUniformity(glb: ParsedGlb, part: AvatarPartEntry): void {
  if ((part.rigId ?? 'ual1') !== 'ual1') return
  if (part.slot !== 'body' && part.slot !== 'torso') return
  const node = glb.doc.nodes?.find((n) => n.name === part.nodeName)
  if (!node || node.mesh === undefined || node.skin === undefined) return
  const skin = glb.doc.skins?.[node.skin]
  if (!skin) return
  const jointNames = skin.joints.map((idx) => glb.doc.nodes?.[idx]?.name ?? '')
  const prim = glb.doc.meshes![node.mesh]!.primitives[0]!
  const positions = readAccessor(glb, prim.attributes.POSITION!)
  const joints = readAccessor(glb, prim.attributes.JOINTS_0!)
  const weights = readAccessor(glb, prim.attributes.WEIGHTS_0!)
  if (part.slot === 'body') {
    // Flat shading splits vertices. Match both position and weights at each edge.
    const keys = positions.map((p, i) => [p, joints[i], weights[i]].join('/'))
    const indices = prim.indices === undefined ? positions.map((_, i) => i) : readAccessor(glb, prim.indices).map((r) => r[0]!)
    const regions = partExtrasSchema.parse(node.extras ?? {}).polyRegions
    const edges = (region: string) => {
      const [start, length] = regions?.[region] ?? [0, 0]
      const result = new Set<string>()
      for (let t = start; t < start + length; t += 3) {
        for (let j = 0; j < 3; j++) {
          const a = keys[indices[t + j]!]!
          const b = keys[indices[t + (j + 1) % 3]!]!
          result.add(a < b ? a + '|' + b : b + '|' + a)
        }
      }
      return result
    }
    const chestEdges = edges('chest')
    const socketEdges = [...edges('upperarm')].filter((edge) => chestEdges.has(edge))
    if (socketEdges.length !== 12) {
      throw new Error(`Body "${part.id}" has an open or split shoulder seam`)
    }
  }
  const rings = new Map<string, number[]>()
  for (let i = 0; i < positions.length; i++) {
    const [x, y] = positions[i]!
    if (Math.abs(x!) < 0.08 || Math.abs(x!) > 0.25 || y! < 1.38 || y! > 1.62) continue
    let upperW = 0
    let hasArm = false
    for (let s = 0; s < 4; s++) {
      const w = weights[i]![s]!
      if (w < 1e-4) continue
      const jn = jointNames[joints[i]![s]!] ?? ''
      if (jn.startsWith('upperarm_')) {
        upperW += w
        hasArm = true
      }
    }
    if (!hasArm) continue
    const side = x! >= 0 ? 'L' : 'R'
    const key = `${side}:${(Math.round(Math.abs(x!) * 200) / 200).toFixed(3)}`
    const arr = rings.get(key) ?? []
    arr.push(upperW)
    rings.set(key, arr)
  }
  for (const [ringKey, ws] of rings) {
    if (ws.length < 4) continue
    const minW = Math.min(...ws)
    const maxW = Math.max(...ws)
    if (maxW - minW > 0.15) {
      throw new Error(
        `Part "${part.id}" shoulder socket ring ${ringKey} has non-uniform upperarm weights [${minW.toFixed(2)}..${maxW.toFixed(2)}]`,
      )
    }
  }
}

interface UniqueVert {
  pos: Vec3Tuple
  weights: Map<string, number>
}

function collectUniquePartVerts(glb: ParsedGlb, nodeName: string): UniqueVert[] {
  const node = glb.doc.nodes?.find((n) => n.name === nodeName)
  if (!node || node.mesh === undefined || node.skin === undefined) return []
  const skin = glb.doc.skins?.[node.skin]
  if (!skin) return []
  const jointNames = skin.joints.map((idx) => glb.doc.nodes?.[idx]?.name ?? '')
  const prim = glb.doc.meshes![node.mesh]!.primitives[0]!
  const positions = readAccessor(glb, prim.attributes.POSITION!)
  const joints = readAccessor(glb, prim.attributes.JOINTS_0!)
  const weights = readAccessor(glb, prim.attributes.WEIGHTS_0!)
  const seen = new Set<string>()
  const out: UniqueVert[] = []
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i]!
    const key = `${Math.round(p[0]! * 1e4)},${Math.round(p[1]! * 1e4)},${Math.round(p[2]! * 1e4)}`
    if (seen.has(key)) continue
    seen.add(key)
    const wMap = new Map<string, number>()
    for (let s = 0; s < 4; s++) {
      const w = weights[i]![s]!
      if (w < 1e-4) continue
      const jn = jointNames[joints[i]![s]!] ?? ''
      if (jn) wMap.set(jn, (wMap.get(jn) ?? 0) + w)
    }
    out.push({ pos: [p[0]!, p[1]!, p[2]!], weights: wMap })
  }
  return out
}

function assertHingeJointRingProximity(glb: ParsedGlb, part: AvatarPartEntry, fail: (msg: string) => void): void {
  if ((part.rigId ?? 'ual1') !== 'ual1') return
  const node = glb.doc.nodes?.find((n) => n.name === part.nodeName)
  if (!node || node.mesh === undefined) return
  const extras = partExtrasSchema.parse(node.extras ?? {})
  const covers = extras.polyCovers ?? []
  const verts = collectUniquePartVerts(glb, part.nodeName)
  if (verts.length === 0) return

  // 1. Ankle rings & leg cuffs on bodies and shin-covering legs
  if (part.slot === 'body' || (part.slot === 'legs' && covers.includes('shin'))) {
    const leftLegVerts = verts.filter((v) => v.pos[0] > 0.025 && !(v.pos[2] > 0.015 && v.pos[1] < 0.148))
    const ankleHi = leftLegVerts.filter((v) => v.pos[1] >= 0.180 && v.pos[1] <= 0.245)
    const ankle = leftLegVerts.filter((v) => v.pos[1] >= 0.140 && v.pos[1] < 0.180)
    const ankleIn = leftLegVerts.filter((v) => v.pos[1] >= 0.106 && v.pos[1] < 0.140)
    if (ankleHi.length < 6) {
      fail(`Part "${part.id}" missing upper ankle ring in y=[0.180..0.245] (found ${ankleHi.length} verts)`)
    } else {
      const meanCalf = ankleHi.reduce((acc, v) => acc + (v.weights.get('calf_l') ?? 0), 0) / ankleHi.length
      if (meanCalf < 0.68) {
        fail(`Part "${part.id}" upper ankle ring mean calf_l weight ${meanCalf.toFixed(2)} < 0.68`)
      }
    }
    if (ankle.length < 6) {
      fail(`Part "${part.id}" missing ankle hinge ring in y=[0.140..0.180] (found ${ankle.length} verts)`)
    }
    if (ankleIn.length < 6) {
      fail(`Part "${part.id}" missing tucked lower ankle ring in y=[0.106..0.140] (found ${ankleIn.length} verts)`)
    } else {
      const minZ = Math.min(...ankleIn.map((v) => v.pos[2]))
      if (minZ < -0.092) {
        fail(`Part "${part.id}" lower ankle ring protrudes behind heel (minZ=${minZ.toFixed(4)} < -0.092)`)
      }
    }
    if (part.slot === 'legs' && (!covers.includes('foot') || part.id === 'legs_sim_jeans')) {
      const hemBand = leftLegVerts.filter((v) => v.pos[1] >= 0.115 && v.pos[1] <= 0.165)
      if (hemBand.length >= 8) {
        const cx = 0.09428
        const cz = -0.06148
        const radii = hemBand.map((v) => Math.hypot(v.pos[0] - cx, v.pos[2] - cz))
        const diff = Math.max(...radii) - Math.min(...radii)
        if (diff < 0.005) {
          fail(`Part "${part.id}" shin cuff has no closed inward return ring (maxR-minR=${(diff * 1000).toFixed(1)}mm < 5mm)`)
        }
      }
    }
  }

  // 2. Wrist centering, closed forearm cuffs, elbow rings, and pelvis-thigh containment
  if (part.slot === 'body' || (part.slot === 'torso' && covers.includes('forearm'))) {
    const leftArm = verts.filter((v) => v.pos[0] > 0.05 && v.pos[1] >= 1.38 && v.pos[1] <= 1.64)
    const wristArmVerts = leftArm.filter(
      (v) => v.pos[0] >= 0.630 && v.pos[0] <= 0.680 && (v.weights.get('lowerarm_l') ?? 0) >= 0.45,
    )
    if (wristArmVerts.length === 0) {
      fail(`Part "${part.id}" missing forearm wrist ring in x=[0.630..0.680]`)
    } else {
      const meanZ = wristArmVerts.reduce((acc, v) => acc + v.pos[2], 0) / wristArmVerts.length
      if (Math.abs(meanZ - 0.04765) > 0.003) {
        fail(`Part "${part.id}" wrist centerline Z=${meanZ.toFixed(4)} off WRIST.z=0.04765 by ${((meanZ - 0.04765) * 1000).toFixed(1)}mm`)
      }
    }

    if (part.slot === 'torso' && covers.includes('forearm') && !covers.includes('hand')) {
      const distalCuff = leftArm.filter((v) => v.pos[0] >= 0.635)
      if (distalCuff.length < 6) {
        fail(`Part "${part.id}" distal sleeve cuff too short/missing (verts x>=0.635: ${distalCuff.length})`)
      } else {
        const minLowerW = Math.min(...distalCuff.map((v) => v.weights.get('lowerarm_l') ?? 0))
        if (minLowerW < 0.98) {
          fail(`Part "${part.id}" distal sleeve cuff blends with hand_l (min lowerarm_l=${minLowerW.toFixed(2)} < 0.98)`)
        }
        const maxX = Math.max(...distalCuff.map((v) => v.pos[0]))
        const endVerts = distalCuff.filter((v) => v.pos[0] >= maxX - 0.025)
        const radii = endVerts.map((v) => Math.hypot(v.pos[1] - 1.52357, v.pos[2] - 0.04765))
        const diff = radii.length > 0 ? Math.max(...radii) - Math.min(...radii) : 0
        if (diff < 0.005) {
          fail(`Part "${part.id}" sleeve cuff is an open hollow tube (maxR-minR=${(diff * 1000).toFixed(1)}mm < 5mm)`)
        }
      }
    }

    if (part.slot === 'body' || (part.slot === 'torso' && covers.includes('upperarm') && covers.includes('forearm'))) {
      const aboveElbow = leftArm.filter((v) => v.pos[0] >= 0.365 && v.pos[0] <= 0.412)
      const belowElbow = leftArm.filter((v) => v.pos[0] >= 0.426 && v.pos[0] <= 0.468)
      if (aboveElbow.length < 6) {
        fail(`Part "${part.id}" missing above-elbow ring in x=[0.365..0.412] (${aboveElbow.length} verts)`)
      } else {
        const meanU = aboveElbow.reduce((acc, v) => acc + (v.weights.get('upperarm_l') ?? 0), 0) / aboveElbow.length
        if (meanU < 0.70) fail(`Part "${part.id}" above-elbow ring mean upperarm_l=${meanU.toFixed(2)} < 0.70`)
      }
      if (belowElbow.length < 6) {
        fail(`Part "${part.id}" missing below-elbow ring in x=[0.426..0.468] (${belowElbow.length} verts)`)
      } else {
        const meanL = belowElbow.reduce((acc, v) => acc + (v.weights.get('lowerarm_l') ?? 0), 0) / belowElbow.length
        if (meanL < 0.70) fail(`Part "${part.id}" below-elbow ring mean lowerarm_l=${meanL.toFixed(2)} < 0.70`)
      }
    }
  }

  if (part.slot === 'body') {
    const handRoot = verts.filter((v) => v.pos[0] > 0.60 && (v.weights.get('hand_l') ?? 0) >= 0.90)
    const forearmEnd = verts.filter(
      (v) => v.pos[0] >= 0.660 && v.pos[0] <= 0.685 && (v.weights.get('lowerarm_l') ?? 0) >= 0.90,
    )
    if (handRoot.length === 0) {
      fail(`Body "${part.id}" missing 100% hand_l hand root`)
    } else {
      const handMinX = Math.min(...handRoot.map((v) => v.pos[0]))
      if (handMinX > 0.662) {
        fail(`Body "${part.id}" hand root not tucked inside forearm (minX=${handMinX.toFixed(4)} > 0.662)`)
      }
      if (forearmEnd.length >= 6) {
        const handRootVerts = handRoot.filter((v) => v.pos[0] <= handMinX + 0.010)
        const handMaxR = Math.max(...handRootVerts.map((v) => Math.hypot(v.pos[1] - 1.52357, v.pos[2] - 0.04765)))
        const armMinR = Math.min(...forearmEnd.map((v) => Math.hypot(v.pos[1] - 1.52357, v.pos[2] - 0.04765)))
        if (armMinR < handMaxR - 0.001) {
          fail(`Body "${part.id}" forearm end (${(armMinR * 1000).toFixed(1)}mm) narrower than hand root (${(handMaxR * 1000).toFixed(1)}mm)`)
        }
      }
    }

    const hipsVerts = verts.filter((v) => v.pos[1] >= 1.035 && v.pos[1] <= 1.055 && Math.abs(v.pos[0]) > 0.04 && (v.weights.get('pelvis') ?? 0) >= 0.5)
    const thighTop = verts.filter((v) => v.pos[1] >= 1.050 && v.pos[1] <= 1.070 && v.pos[0] > 0.03 && (v.weights.get('thigh_l') ?? 0) >= 0.5)
    if (hipsVerts.length >= 6 && thighTop.length >= 6) {
      const hipsMaxX = Math.max(...hipsVerts.map((v) => v.pos[0]))
      const hipsMinZ = Math.min(...hipsVerts.map((v) => v.pos[2]))
      const thighMaxX = Math.max(...thighTop.map((v) => v.pos[0]))
      const thighMinZ = Math.min(...thighTop.map((v) => v.pos[2]))
      if (thighMaxX > hipsMaxX + 0.002) {
        fail(`Body "${part.id}" thigh top X=${thighMaxX.toFixed(4)} protrudes outside pelvis hips X=${hipsMaxX.toFixed(4)}`)
      }
      if (thighMinZ < hipsMinZ - 0.002) {
        fail(`Body "${part.id}" thigh top Z=${thighMinZ.toFixed(4)} protrudes behind pelvis hips Z=${hipsMinZ.toFixed(4)}`)
      }
    }
  }
}

function minorAxisRmsRadius(points: Vec3Tuple[]): number {
  const n = points.length
  if (n < 4) return 0
  let cx = 0
  let cy = 0
  let cz = 0
  for (const p of points) {
    cx += p[0]
    cy += p[1]
    cz += p[2]
  }
  cx /= n
  cy /= n
  cz /= n
  const a = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  for (const p of points) {
    const dx = p[0] - cx
    const dy = p[1] - cy
    const dz = p[2] - cz
    a[0]![0]! += dx * dx
    a[0]![1]! += dx * dy
    a[0]![2]! += dx * dz
    a[1]![1]! += dy * dy
    a[1]![2]! += dy * dz
    a[2]![2]! += dz * dz
  }
  a[1]![0] = a[0]![1]!
  a[2]![0] = a[0]![2]!
  a[2]![1] = a[1]![2]!
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i]![j]! /= n

  // 3x3 Jacobi eigenvalue iteration
  for (let iter = 0; iter < 24; iter++) {
    let p = 0
    let q = 1
    let maxOff = Math.abs(a[0]![1]!)
    if (Math.abs(a[0]![2]!) > maxOff) {
      maxOff = Math.abs(a[0]![2]!)
      p = 0
      q = 2
    }
    if (Math.abs(a[1]![2]!) > maxOff) {
      maxOff = Math.abs(a[1]![2]!)
      p = 1
      q = 2
    }
    if (maxOff < 1e-14) break
    const app = a[p]![p]!
    const aqq = a[q]![q]!
    const apq = a[p]![q]!
    const tau = (aqq - app) / (2 * apq)
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau))
    const c = 1 / Math.sqrt(1 + t * t)
    const s = t * c
    a[p]![p] = app - t * apq
    a[q]![q] = aqq + t * apq
    a[p]![q] = 0
    a[q]![p] = 0
    for (let r = 0; r < 3; r++) {
      if (r === p || r === q) continue
      const arp = a[r]![p]!
      const arq = a[r]![q]!
      a[r]![p] = c * arp - s * arq
      a[p]![r] = a[r]![p]!
      a[r]![q] = s * arp + c * arq
      a[q]![r] = a[r]![q]!
    }
  }
  const eigs = [a[0]![0]!, a[1]![1]!, a[2]![2]!].sort((x, y) => x - y)
  return Math.sqrt(Math.max(0, eigs[1]!))
}

async function assertJointRingPreservation(
  presets: CharacterPreset[],
  packs: PackCatalog[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
  fail: (msg: string) => void,
): Promise<void> {
  const targetPresetIds = ['core_athletic', 'medieval_knight', 'ww2_rifleman', 'ww2_officer', 'sim_executive', 'monster_orc_warlord', 'monster_troll_brute']
  const checkClips = ['Sword_Attack', 'Ranged_2H_Aiming', 'Ranged_2H_Shoot', 'Pistol_Idle_Loop', 'Melee_Hook', 'Jog_Fwd_Loop', 'Sitting_Idle_Loop', 'Shield_Dash']

  for (const presetId of targetPresetIds) {
    const preset = presets.find((p) => p.id === presetId)
    if (!preset) continue
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, auditCache)
    const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, 'ual1', preset.proportions)

    interface MonitoredRing {
      mesh: SkinnedMesh
      label: string
      indices: number[]
      restMinor: number
    }
    const monitored: MonitoredRing[] = []

    const addRings = (mesh: SkinnedMesh | undefined, kind: 'body' | 'torso' | 'legs') => {
      if (!mesh) return
      const pos = mesh.geometry.getAttribute('position')
      const ji = mesh.geometry.getAttribute('skinIndex')
      const wi = mesh.geometry.getAttribute('skinWeight')
      const bones = mesh.skeleton.bones
      const uniqueByPos = new Map<string, number>()
      for (let i = 0; i < pos.count; i++) {
        const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`
        if (!uniqueByPos.has(key)) uniqueByPos.set(key, i)
      }
      const weightOf = (vi: number, prefix: string) => {
        let w = 0
        for (let s = 0; s < 4; s++) {
          if (bones[ji.getComponent(vi, s)]?.name.startsWith(prefix)) w += wi.getComponent(vi, s)
        }
        return w
      }
      const makeRing = (label: string, pred: (vi: number, x: number, y: number, z: number) => boolean) => {
        const idxs: number[] = []
        for (const vi of uniqueByPos.values()) {
          if (pred(vi, pos.getX(vi), pos.getY(vi), pos.getZ(vi))) idxs.push(vi)
        }
        if (idxs.length < 5) return
        // Group tightly along primary axis if multiple rings landed in band: take slice closest to median
        const pts: Vec3Tuple[] = idxs.map((vi) => [pos.getX(vi), pos.getY(vi), pos.getZ(vi)])
        const minor = minorAxisRmsRadius(pts)
        if (minor > 0.008) monitored.push({ mesh, label: `${mesh.name}:${label}`, indices: idxs, restMinor: minor })
      }
      if (kind === 'body' || kind === 'torso') {
        for (const [side, sgn] of [['L', 1], ['R', -1]] as const) {
          makeRing(`wrist_${side}`, (vi, x, y) => x * sgn >= 0.658 && x * sgn <= 0.680 && y >= 1.45 && y <= 1.60 && weightOf(vi, 'lowerarm_') >= 0.45)
          makeRing(`elbow_hi_${side}`, (vi, x, y) => x * sgn >= 0.370 && x * sgn <= 0.405 && y >= 1.45 && y <= 1.60 && weightOf(vi, 'upperarm_') >= 0.5)
          makeRing(`elbow_lo_${side}`, (vi, x, y) => x * sgn >= 0.440 && x * sgn <= 0.470 && y >= 1.45 && y <= 1.60 && weightOf(vi, 'lowerarm_') >= 0.5)
        }
      }
      if (kind === 'body' || kind === 'legs') {
        for (const [side, sgn] of [['L', 1], ['R', -1]] as const) {
          makeRing(`ankle_${side}`, (vi, x, y, z) => x * sgn >= 0.025 && y >= 0.145 && y <= 0.178 && z <= 0.015 && weightOf(vi, 'calf_') >= 0.40)
          makeRing(`knee_hi_${side}`, (_vi, x, y) => x * sgn >= 0.025 && y >= 0.670 && y <= 0.700)
          makeRing(`knee_lo_${side}`, (_vi, x, y) => x * sgn >= 0.025 && y >= 0.570 && y <= 0.600)
        }
      }
    }

    addRings(loaded.meshes.find((m) => m.name.startsWith('body_')), 'body')
    addRings(loaded.meshes.find((m) => m.name.startsWith('torso_')), 'torso')
    addRings(loaded.meshes.find((m) => m.name.startsWith('legs_')), 'legs')
    if (monitored.length === 0) continue

    // Recompute restMinor in scaled/morphed bind pose so proportions don't skew rest radius
    propCtrl.restoreRest()
    propCtrl.scalePelvis()
    loaded.root.updateMatrixWorld(true)
    const restSkinned = new Map<SkinnedMesh, Vec3Tuple[]>()
    for (const m of new Set(monitored.map((r) => r.mesh))) restSkinned.set(m, skinMeshPositions(m))
    for (const r of monitored) {
      const sk = restSkinned.get(r.mesh)!
      r.restMinor = minorAxisRmsRadius(r.indices.map((vi) => sk[vi]!))
    }

    const restBones = new Map<string, Object3D>()
    loaded.root.traverse((obj) => {
      if (obj.name && obj.type === 'Bone') restBones.set(obj.name, obj)
    })
    const mixer = new AnimationMixer(loaded.root)
    try {
      for (const clipName of checkClips) {
        const rawClip = loaded.clips.find((c) => c.name === clipName)
        if (!rawClip) continue
        const clip = optimizeClipForAudit(rawClip, restBones)
        for (let step = 0; step < 8; step++) {
          propCtrl.unscalePelvis()
          mixer.stopAllAction()
          mixer.clipAction(clip).reset().play()
          const t = (clip.duration * step) / 8
          mixer.setTime(t)
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          const animCache = new Map<SkinnedMesh, Vec3Tuple[]>()
          for (const r of monitored) {
            let sk = animCache.get(r.mesh)
            if (!sk) {
              sk = skinMeshPositions(r.mesh)
              animCache.set(r.mesh, sk)
            }
            const animMinor = minorAxisRmsRadius(r.indices.map((vi) => sk[vi]!))
            const ratio = animMinor / Math.max(r.restMinor, 1e-6)
            if (ratio < 0.75) {
              fail(
                `Preset "${presetId}" [${clipName}@${t.toFixed(2)}s] ${r.label} collapses/pinches (minorRatio=${ratio.toFixed(2)} < 0.75)`,
              )
              break
            }
          }
        }
      }
    } finally {
      mixer.stopAllAction()
    }
  }
}

async function assertConnectionSeamContainment(
  presets: CharacterPreset[],
  packs: PackCatalog[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
  fail: (msg: string) => void,
): Promise<void> {
  const heldById = new Map<string, HeldItemEntry>()
  for (const pack of packs) {
    for (const h of pack.heldItems) heldById.set(h.id, h)
  }
  const loadHeldPositions = (entry: HeldItemEntry): Vec3Tuple[] => {
    const leafDir = join(STAGE_DIR, leavesFor(entry.pack).find((l) => l.kind === entry.leaf)!.id)
    const glb = parseGlb(join(leafDir, entry.relativePath))
    const node = glb.doc.nodes!.find((n) => n.name === entry.nodeName)!
    return readAccessor(glb, glb.doc.meshes![node.mesh!]!.primitives[0]!.attributes.POSITION!) as Vec3Tuple[]
  }

  const ual1Presets = presets.filter((p) => (p.rigId ?? 'ual1') === 'ual1')
  for (const preset of ual1Presets) {
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, auditCache)
    const bodyMesh = loaded.meshes.find((m) => m.name.startsWith('body_'))
    const torsoMesh = loaded.meshes.find((m) => m.name.startsWith('torso_'))
    const legsMesh = loaded.meshes.find((m) => m.name.startsWith('legs_'))
    if (!bodyMesh) continue

    // 1. Sleeve cuff vs hand root overlap & radial containment
    if (torsoMesh) {
      const tPos = torsoMesh.geometry.getAttribute('position')
      const bPos = bodyMesh.geometry.getAttribute('position')
      const bJi = bodyMesh.geometry.getAttribute('skinIndex')
      const bWi = bodyMesh.geometry.getAttribute('skinWeight')
      const bBones = bodyMesh.skeleton.bones
      let sleeveMaxX = -Infinity
      const sleeveCuffRadii: number[] = []
      for (let i = 0; i < tPos.count; i++) {
        const x = tPos.getX(i)
        if (x > 0.635 && x < 0.72) {
          sleeveMaxX = Math.max(sleeveMaxX, x)
          if (x >= 0.655) sleeveCuffRadii.push(Math.hypot(tPos.getY(i) - 1.52357, tPos.getZ(i) - 0.04765))
        }
      }
      let handMinX = Infinity
      const handRootRadii: number[] = []
      for (let i = 0; i < bPos.count; i++) {
        const x = bPos.getX(i)
        if (x < 0.60) continue
        let hw = 0
        for (let s = 0; s < 4; s++) {
          if (bBones[bJi.getComponent(i, s)]?.name === 'hand_l') hw += bWi.getComponent(i, s)
        }
        if (hw >= 0.90) {
          handMinX = Math.min(handMinX, x)
          if (x <= 0.665) handRootRadii.push(Math.hypot(bPos.getY(i) - 1.52357, bPos.getZ(i) - 0.04765))
        }
      }
      if (sleeveMaxX > -Infinity && handMinX < Infinity && sleeveCuffRadii.length >= 4 && handRootRadii.length >= 4) {
        if (sleeveMaxX < handMinX + 0.004) {
          fail(`Preset "${preset.id}" sleeve cuff (maxX=${sleeveMaxX.toFixed(4)}) does not overlap hand root (minX=${handMinX.toFixed(4)}) by >= 4mm`)
        }
        const outerSleeveR = Math.max(...sleeveCuffRadii)
        const maxHandR = Math.max(...handRootRadii)
        if (outerSleeveR < maxHandR) {
          fail(`Preset "${preset.id}" sleeve cuff radius (${(outerSleeveR * 1000).toFixed(1)}mm) < hand root (${(maxHandR * 1000).toFixed(1)}mm)`)
        }
      }
    }

    // 2. Ankle/leg vs foot heel containment
    if (legsMesh) {
      const legsCovers = (legsMesh.userData?.polyCovers as string[] | undefined) ?? []
      const footSourceMesh = legsCovers.includes('foot') ? legsMesh : bodyMesh
      const lPos = legsMesh.geometry.getAttribute('position')
      const fPos = footSourceMesh.geometry.getAttribute('position')
      let minLegZ = Infinity
      let minFootZ = Infinity
      for (let i = 0; i < lPos.count; i++) {
        if (lPos.getX(i) < 0.025) continue
        const y = lPos.getY(i)
        const z = lPos.getZ(i)
        if (y >= 0.100 && y <= 0.145 && z <= 0.015) minLegZ = Math.min(minLegZ, z)
      }
      for (let i = 0; i < fPos.count; i++) {
        if (fPos.getX(i) < 0.025) continue
        if (fPos.getY(i) < 0.095) minFootZ = Math.min(minFootZ, fPos.getZ(i))
      }
      if (minLegZ < Infinity && minFootZ < Infinity && minLegZ < minFootZ + 0.002) {
        fail(`Preset "${preset.id}" shin/ankle (minZ=${minLegZ.toFixed(4)}) sticks behind boot/foot heel (minZ=${minFootZ.toFixed(4)})`)
      }
    }

    // 3. Held-item grip contact & back-of-hand protrusion across base + handScale extremes
    for (const [hand, heldId] of [['hand_r', preset.heldRight], ['hand_l', preset.heldLeft]] as const) {
      if (!heldId || isArmShieldHeldItem(heldId)) continue
      const entry = heldById.get(heldId)
      if (!entry) continue
      const heldVerts = loadHeldPositions(entry)
      const gripVerts = heldVerts.filter((v) => Math.abs(v[1]) <= 0.045 && Math.abs(v[2]) <= 0.035)
      if (gripVerts.length === 0) continue

      const sock = UAL1_RIG.heldSockets[hand]
      const sockQuat = new Quaternion().setFromEuler(new Euler(sock.rotationEuler[0], sock.rotationEuler[1], sock.rotationEuler[2], 'XYZ'))
      const handSideSign = hand === 'hand_r' ? -1 : 1
      const baseHandScale = preset.proportions.handScale ?? 1

      for (const hScale of [baseHandScale, 0.8, 1.3]) {
        const testProps: AvatarProportions = { ...preset.proportions, handScale: hScale }
        const loadedTest =
          hScale === baseHandScale ? loaded : await loadPresetForAudit(preset, packs, STAGE_DIR, auditCache)
        const testBodyMesh = loadedTest.meshes.find((m) => m.name.startsWith('body_'))!
        const testTorsoMesh = loadedTest.meshes.find((m) => m.name.startsWith('torso_'))
        const testHandMesh: SkinnedMesh =
          hand === 'hand_r' || !testTorsoMesh
            ? testBodyMesh
            : testTorsoMesh
        const propCtrl = createAuditProportionController(loadedTest.root, loadedTest.meshes, 'ual1', testProps)
        propCtrl.restoreRest()
        propCtrl.scalePelvis()
        loadedTest.root.updateMatrixWorld(true)

        const handBone = loadedTest.root.getObjectByName(hand)!
        const armFactor = armThicknessFactorFor(preset.body, testProps.build ?? 0)
        const offset = heldSocketOffsetFor(sock.palmOffset, armFactor, testProps.limbThickness, new Vector3(), hScale)
        const localMat = new Matrix4().compose(offset, sockQuat, new Vector3(1, 1, 1))
        const gripWorldMat = new Matrix4().multiplyMatrices(handBone.matrixWorld, localMat)
        const gripInvMat = gripWorldMat.clone().invert()

        const checkPalmMesh = (mesh: SkinnedMesh) => {
          const pos = skinMeshPositions(mesh)
          const ji = mesh.geometry.getAttribute('skinIndex')
          const wi = mesh.geometry.getAttribute('skinWeight')
          const bones = mesh.skeleton.bones
          const palmPts: Vec3Tuple[] = []
          const v = new Vector3()
          for (let i = 0; i < pos.length; i++) {
            let hw = 0
            for (let s = 0; s < 4; s++) {
              const bn = bones[ji.getComponent(i, s)]?.name ?? ''
              if (bn === hand || bn.endsWith(`_${hand === 'hand_r' ? 'r' : 'l'}`)) {
                if (/^(hand|thumb|index|middle|ring|pinky)/.test(bn)) hw += wi.getComponent(i, s)
              }
            }
            if (hw < 0.5) continue
            v.set(pos[i]![0], pos[i]![1], pos[i]![2]).applyMatrix4(gripInvMat)
            if (Math.abs(v.y) <= 0.045 && Math.abs(v.z) <= 0.040 && v.x * handSideSign > -0.05) {
              palmPts.push([v.x, v.y, v.z])
            }
          }
          return palmPts
        }

        const palmPts = checkPalmMesh(testBodyMesh)
        if (palmPts.length < 4 && testHandMesh !== testBodyMesh) palmPts.push(...checkPalmMesh(testHandMesh))
        if (palmPts.length < 4) continue

        // In grip space: for hand_r, palm is on -X side of handle (handle center x=0), back of hand is further -X.
        // Wait: in hand_r grip space, +X is toward body (thumb/index? Wait: check signed X of palm vs handle).
        const gripMinX = Math.min(...gripVerts.map((p) => p[0]))
        const gripMaxX = Math.max(...gripVerts.map((p) => p[0]))
        const palmXs = palmPts.map((p) => p[0])
        const palmMinX = Math.min(...palmXs)
        const palmMaxX = Math.max(...palmXs)
        // Compute air gap or back-of-hand protrusion depending on side
        if (hand === 'hand_r') {
          // On hand_r: palm surface facing handle is palmMaxX (closer to 0 from -X), dorsal back is palmMinX
          const gap = gripMinX - palmMaxX
          const backProtrusion = palmMinX - gripMinX
          if (gap > 0.008) {
            fail(`Preset "${preset.id}" (handScale=${hScale}) ${heldId} handle floats ${(gap * 1000).toFixed(1)}mm off right palm`)
          }
          if (backProtrusion > 0.003) {
            fail(`Preset "${preset.id}" (handScale=${hScale}) ${heldId} protrudes ${(backProtrusion * 1000).toFixed(1)}mm through back of right hand`)
          }
        } else {
          // On hand_l: handle is on -X side or +X side? Let's measure distance between intervals
          const gap = palmMinX - gripMaxX
          const backProtrusion = gripMaxX - palmMaxX
          if (gap > 0.008) {
            fail(`Preset "${preset.id}" (handScale=${hScale}) ${heldId} handle floats ${(gap * 1000).toFixed(1)}mm off left palm`)
          }
          if (backProtrusion > 0.003) {
            fail(`Preset "${preset.id}" (handScale=${hScale}) ${heldId} protrudes ${(backProtrusion * 1000).toFixed(1)}mm through back of left hand`)
          }
        }
      }
    }
  }
}

function maxArmRayX(tris: [Vec3Tuple, Vec3Tuple, Vec3Tuple][], sideSign: number, y: number, z: number): number | null {
  let best = -Infinity
  for (const [p0, p1, p2] of tris) {
    const minY = Math.min(p0[1], p1[1], p2[1])
    const maxY = Math.max(p0[1], p1[1], p2[1])
    if (y < minY - 1e-5 || y > maxY + 1e-5) continue
    const minZ = Math.min(p0[2], p1[2], p2[2])
    const maxZ = Math.max(p0[2], p1[2], p2[2])
    if (z < minZ - 1e-5 || z > maxZ + 1e-5) continue
    const det = (p1[2] - p2[2]) * (p0[1] - p2[1]) + (p2[1] - p1[1]) * (p0[2] - p2[2])
    if (Math.abs(det) < 1e-10) continue
    const w0 = ((p1[2] - p2[2]) * (y - p2[1]) + (p2[1] - p1[1]) * (z - p2[2])) / det
    const w1 = ((p2[2] - p0[2]) * (y - p2[1]) + (p0[1] - p2[1]) * (z - p2[2])) / det
    const w2 = 1 - w0 - w1
    if (w0 >= -1e-5 && w1 >= -1e-5 && w2 >= -1e-5) {
      const x = (w0 * p0[0] + w1 * p1[0] + w2 * p2[0]) * sideSign
      if (x > best) best = x
    }
  }
  return Number.isFinite(best) ? best : null
}

function rayZSpan(tris: [Vec3Tuple, Vec3Tuple, Vec3Tuple][], x: number, y: number): [number, number] | null {
  let lo = Infinity
  let hi = -Infinity
  for (const [p0, p1, p2] of tris) {
    const minX = Math.min(p0[0], p1[0], p2[0])
    const maxX = Math.max(p0[0], p1[0], p2[0])
    if (x < minX - 1e-5 || x > maxX + 1e-5) continue
    const minY = Math.min(p0[1], p1[1], p2[1])
    const maxY = Math.max(p0[1], p1[1], p2[1])
    if (y < minY - 1e-5 || y > maxY + 1e-5) continue
    const det = (p1[1] - p2[1]) * (p0[0] - p2[0]) + (p2[0] - p1[0]) * (p0[1] - p2[1])
    if (Math.abs(det) < 1e-10) continue
    const w0 = ((p1[1] - p2[1]) * (x - p2[0]) + (p2[0] - p1[0]) * (y - p2[1])) / det
    const w1 = ((p2[1] - p0[1]) * (x - p2[0]) + (p0[0] - p2[0]) * (y - p2[1])) / det
    const w2 = 1 - w0 - w1
    if (w0 >= -1e-5 && w1 >= -1e-5 && w2 >= -1e-5) {
      const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2]
      if (z < lo) lo = z
      if (z > hi) hi = z
    }
  }
  return Number.isFinite(hi) ? [lo, hi] : null
}

function skinMeshPositions(mesh: SkinnedMesh): Vec3Tuple[] {
  mesh.skeleton.update()
  const pos = mesh.geometry.getAttribute('position')
  const ji = mesh.geometry.getAttribute('skinIndex')
  const wi = mesh.geometry.getAttribute('skinWeight')
  const morphPos = mesh.geometry.morphAttributes.position
  const infl = mesh.morphTargetInfluences
  const activeMorphs: { attr: NonNullable<typeof morphPos>[number]; weight: number }[] = []
  if (morphPos && infl) {
    for (let m = 0; m < morphPos.length; m++) {
      const weight = infl[m] ?? 0
      if (Math.abs(weight) > 1e-6) activeMorphs.push({ attr: morphPos[m]!, weight })
    }
  }
  const boneMats = mesh.skeleton.boneMatrices
  const out: Vec3Tuple[] = []
  const mat = new Matrix4()
  const v = new Vector3()
  const acc = new Vector3()
  for (let i = 0; i < pos.count; i++) {
    let bx = pos.getX(i)
    let by = pos.getY(i)
    let bz = pos.getZ(i)
    for (const { attr, weight } of activeMorphs) {
      bx += attr.getX(i) * weight
      by += attr.getY(i) * weight
      bz += attr.getZ(i) * weight
    }
    v.set(bx, by, bz).applyMatrix4(mesh.bindMatrix)
    bx = v.x
    by = v.y
    bz = v.z
    acc.set(0, 0, 0)
    for (let s = 0; s < 4; s++) {
      const w = wi.getComponent(i, s)
      if (w <= 0) continue
      mat.fromArray(boneMats, ji.getComponent(i, s) * 16)
      v.set(bx, by, bz).applyMatrix4(mat).multiplyScalar(w)
      acc.add(v)
    }
    out.push([acc.x, acc.y, acc.z])
  }
  return out
}

async function assertAdultReferenceScale(
  preset: CharacterPreset,
  packs: PackCatalog[],
  cache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
): Promise<void> {
  const [body, head] = HUMAN_SCALE.referenceParts
  const reference = { ...preset, body, head, hair: null, torso: null, legs: null, headwear: null, back: null }
  const { root, meshes, clips, rigId } = await loadPresetForAudit(reference, packs, STAGE_DIR, cache)
  const bones = new Map<string, Object3D>()
  root.traverse((object) => {
    if (object.type === 'Bone') bones.set(object.name, object)
  })
  const idle = clips.find(({ name }) => name === HUMAN_SCALE.referenceClip)
  if (!idle) throw new Error(`Missing adult reference clip ${HUMAN_SCALE.referenceClip}`)
  const clip = optimizeClipForAudit(idle, bones)
  const controller = createAuditProportionController(root, meshes, rigId, preset.proportions)
  const mixer = new AnimationMixer(root)
  mixer.clipAction(clip).play()
  mixer.setTime(HUMAN_SCALE.referencePhase * clip.duration)
  controller.scalePelvis()
  root.updateMatrixWorld(true)

  let sole = Infinity
  let crown = -Infinity
  for (const mesh of meshes) {
    const positions = skinMeshPositions(mesh)
    const indices = mesh.geometry.getIndex()?.array ?? positions.keys()
    for (const index of indices) {
      const y = positions[index]![1]
      sole = Math.min(sole, y)
      crown = Math.max(crown, y)
    }
  }
  if (Math.abs(sole) > 0.015 || Math.abs(crown - sole - HUMAN_SCALE.referenceHeightM) > 0.015) {
    throw new Error(`Adult reference measures ${(crown - sole).toFixed(3)} m with soles at ${sole.toFixed(3)} m`)
  }
}

function buildMeshVertClassification(mesh: SkinnedMesh, side?: 'r' | 'l') {
  const posAttr = mesh.geometry.getAttribute('position')
  const jiAttr = mesh.geometry.getAttribute('skinIndex')
  const wiAttr = mesh.geometry.getAttribute('skinWeight')
  const idxAttr = mesh.geometry.getIndex()
  const bones = mesh.skeleton.bones
  const excludeIdx = new Set<number>()
  if (side) {
    const handRe = new RegExp(`^(hand|thumb_0[1-3]|index_0[1-3]|middle_0[1-3]|ring_0[1-3]|pinky_0[1-3])_${side}$`)
    bones.forEach((b, idx) => {
      if (handRe.test(b.name)) excludeIdx.add(idx)
    })
  }
  const isExcludedVert = new Uint8Array(posAttr.count)
  for (let i = 0; i < posAttr.count; i++) {
    let w = 0
    for (let s = 0; s < 4; s++) {
      if (excludeIdx.has(jiAttr.getComponent(i, s))) w += wiAttr.getComponent(i, s)
    }
    if (w >= 0.25) isExcludedVert[i] = 1
  }
  const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3
  const tris: [number, number, number][] = []
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2
    if (isExcludedVert[i0] || isExcludedVert[i1] || isExcludedVert[i2]) continue
    tris.push([i0, i1, i2])
  }
  return tris
}

async function assertAnimatedShoulderSleeveIntegrity(
  presets: CharacterPreset[],
  packs: PackCatalog[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
): Promise<void> {
  const basePresets = [
    'sim_varsity',
    'ww2_sapper',
    'medieval_guard',
    'sim_executive',
    'sim_student',
    'ww2_rifleman',
    'ww2_officer',
    'medieval_squire',
    'monster_troll_brute',
  ]
  const cases: { preset: CharacterPreset; label: string; proportions: AvatarProportions }[] = basePresets.map((id) => {
    const p = presets.find((x) => x.id === id)
    if (!p) throw new Error(`Missing sleeve-audit preset "${id}"`)
    return { preset: p, label: p.id, proportions: p.proportions }
  })
  const varsity = presets.find((p) => p.id === 'sim_varsity')!
  cases.push({
    preset: { ...varsity, proportions: { ...varsity.proportions, build: 1, shoulderWidth: 0.8, torsoBulk: 1.5, limbThickness: 0.8 } },
    label: 'sim_varsity(extreme_bulk_narrow_shoulder)',
    proportions: { ...varsity.proportions, build: 1, shoulderWidth: 0.8, torsoBulk: 1.5, limbThickness: 0.8 },
  })

  const checkClips = ['Dance_Loop', 'Walk_Loop', 'Idle_Loop', 'Jog_Fwd_Loop']
  for (const item of cases) {
    const loaded = await loadPresetForAudit(item.preset, packs, STAGE_DIR, auditCache)
    const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, loaded.rigId, item.proportions)
    const mesh = loaded.meshes.find((m) => m.name.startsWith('torso_'))
    if (!mesh) continue
    const posAttr = mesh.geometry.getAttribute('position')
    const jiAttr = mesh.geometry.getAttribute('skinIndex')
    const wiAttr = mesh.geometry.getAttribute('skinWeight')
    const idxAttr = mesh.geometry.getIndex()
    const bones = mesh.skeleton.bones
    const armJointIdx = new Set<number>()
    bones.forEach((b, idx) => {
      if (/^(upperarm|lowerarm|hand)_[lr]$/.test(b.name)) armJointIdx.add(idx)
    })
    const isArmVert = new Uint8Array(posAttr.count)
    const isDistalArmVert = new Uint8Array(posAttr.count)
    const sideVerts: number[] = []
    const distalSleeveVerts: number[] = []
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i)
      const y = posAttr.getY(i)
      let armW = 0
      for (let s = 0; s < 4; s++) {
        if (armJointIdx.has(jiAttr.getComponent(i, s))) armW += wiAttr.getComponent(i, s)
      }
      if (armW >= 0.45) isArmVert[i] = 1
      if (armW >= 0.55 && Math.abs(x) >= 0.165) isDistalArmVert[i] = 1
      if (armW < 0.25 && Math.abs(x) >= 0.12 && Math.abs(x) <= 0.25 && y >= 1.34 && y <= 1.58) sideVerts.push(i)
      if (armW >= 0.55 && Math.abs(x) >= 0.165 && Math.abs(x) <= 0.28 && y >= 1.32 && y <= 1.60) {
        distalSleeveVerts.push(i)
      }
    }
    const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3
    const sleeveTris: [number, number, number, number][] = []
    const torsoTris: [number, number, number][] = []
    const torsoChestTris: [number, number, number][] = []
    const distalSleeveTris: [number, number, number][] = []
    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2
      const c = isArmVert[i0]! + isArmVert[i1]! + isArmVert[i2]!
      if (c >= 2) {
        const avgX = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3
        sleeveTris.push([i0, i1, i2, avgX >= 0 ? 1 : -1])
        if (isDistalArmVert[i0] && isDistalArmVert[i1] && isDistalArmVert[i2]) {
          distalSleeveTris.push([i0, i1, i2])
        }
      } else if (c === 0) {
        torsoTris.push([i0, i1, i2])
        const minY = Math.min(posAttr.getY(i0), posAttr.getY(i1), posAttr.getY(i2))
        const maxY = Math.max(posAttr.getY(i0), posAttr.getY(i1), posAttr.getY(i2))
        if (maxY >= 1.30 && minY <= 1.58) {
          torsoChestTris.push([i0, i1, i2])
        }
      }
    }
    if (sleeveTris.length === 0) continue

    const restBones = new Map<string, Object3D>()
    loaded.root.traverse((obj) => {
      if (obj.name && obj.type === 'Bone') restBones.set(obj.name, obj)
    })
    const mixer = new AnimationMixer(loaded.root)
    try {
      for (const clipName of checkClips) {
        const rawClip = loaded.clips.find((c) => c.name === clipName)
        if (!rawClip) continue
        const clip = optimizeClipForAudit(rawClip, restBones)
        propCtrl.restoreRest()
        let firstFrame: Vec3Tuple[] | null = null
        let movedVerts = 0
        for (let step = 0; step < 12; step++) {
          propCtrl.unscalePelvis()
          mixer.stopAllAction()
          mixer.clipAction(clip).reset().play()
          mixer.setTime((clip.duration * step) / 12)
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          const skinned = skinMeshPositions(mesh)
          if (!firstFrame) {
            firstFrame = skinned
          } else if (movedVerts === 0) {
            for (let vi = 0; vi < skinned.length; vi++) {
              const a = firstFrame[vi]!
              const b = skinned[vi]!
              if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.015) movedVerts++
            }
          }
          const trisL: [Vec3Tuple, Vec3Tuple, Vec3Tuple][] = []
          const trisR: [Vec3Tuple, Vec3Tuple, Vec3Tuple][] = []
          for (const [i0, i1, i2, s] of sleeveTris) {
            const tri: [Vec3Tuple, Vec3Tuple, Vec3Tuple] = [skinned[i0]!, skinned[i1]!, skinned[i2]!]
            if (s > 0) trisL.push(tri)
            else trisR.push(tri)
          }
          const tTris: [Vec3Tuple, Vec3Tuple, Vec3Tuple][] = torsoTris.map(([i0, i1, i2]) => [
            skinned[i0]!,
            skinned[i1]!,
            skinned[i2]!,
          ])
          for (const vi of sideVerts) {
            const sideSign = posAttr.getX(vi) >= 0 ? 1 : -1
            const p = skinned[vi]!
            const sleeveMaxX = maxArmRayX(sideSign > 0 ? trisL : trisR, sideSign, p[1], p[2])
            if (sleeveMaxX !== null && p[0] * sideSign - sleeveMaxX > 0.002) {
              const msg = `Preset "${item.label}" [${clipName}] torso side wall pierces outside sleeve (+${((p[0] * sideSign - sleeveMaxX) * 1000).toFixed(1)}mm)`
              if (process.env.VALIDATE_ALL === '1') {
                console.error('SLEEVE:', msg)
                break
              }
              throw new Error(msg)
            }
          }
          for (const vi of distalSleeveVerts) {
            const p = skinned[vi]!
            const zb = rayZSpan(tTris, p[0], p[1])
            if (zb && p[2] > zb[0] + 0.004 && p[2] < zb[1] - 0.004) {
              const msg = `Preset "${item.label}" [${clipName}] sleeve vertex buried inside chest wall at (${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)})`
              if (process.env.VALIDATE_ALL === '1') {
                console.error('SLEEVE:', msg)
                break
              }
              throw new Error(msg)
            }
          }
          let hitTri = false
          for (const [si0, si1, si2] of distalSleeveTris) {
            if (hitTri) break
            const a0 = skinned[si0]!
            const a1 = skinned[si1]!
            const a2 = skinned[si2]!
            const sxMin = Math.min(a0[0], a1[0], a2[0])
            const sxMax = Math.max(a0[0], a1[0], a2[0])
            const syMin = Math.min(a0[1], a1[1], a2[1])
            const syMax = Math.max(a0[1], a1[1], a2[1])
            const szMin = Math.min(a0[2], a1[2], a2[2])
            const szMax = Math.max(a0[2], a1[2], a2[2])
            for (const [ti0, ti1, ti2] of torsoChestTris) {
              const b0 = skinned[ti0]!
              const b1 = skinned[ti1]!
              const b2 = skinned[ti2]!
              if (
                sxMax < Math.min(b0[0], b1[0], b2[0]) ||
                sxMin > Math.max(b0[0], b1[0], b2[0]) ||
                syMax < Math.min(b0[1], b1[1], b2[1]) ||
                syMin > Math.max(b0[1], b1[1], b2[1]) ||
                szMax < Math.min(b0[2], b1[2], b2[2]) ||
                szMin > Math.max(b0[2], b1[2], b2[2])
              ) {
                continue
              }
              if (triTriIntersect(a0, a1, a2, b0, b1, b2)) {
                const msg = `Preset "${item.label}" [${clipName}] sleeve triangle intersects torso chest triangle`
                if (process.env.VALIDATE_ALL === '1') {
                  console.error('SLEEVE:', msg)
                  hitTri = true
                  break
                }
                throw new Error(msg)
              }
            }
          }
        }
        if (clipName !== 'Idle_Loop' && movedVerts === 0) {
          throw new Error(`Preset "${item.label}" [${clipName}] skinning audit saw 0 moving vertices`)
        }
      }
    } finally {
      mixer.stopAllAction()
    }
  }
}

function heldComparisonPresets(packs: PackCatalog[], presets: CharacterPreset[]): CharacterPreset[] {
  const equipped = new Set(presets.flatMap(({ heldLeft, heldRight }) => [heldLeft, heldRight]))
  const packReferences: Readonly<Record<string, string>> = {
    medieval: 'medieval_guard',
    ww2: 'ww2_officer',
    sim: 'sim_firefighter',
    cyberpunk: 'cyber_heavy_trooper',
    monsters: 'monster_orc_warlord',
  }
  const clips: Readonly<Record<string, string>> = {
    held_repeating_crossbow: 'Ranged_2H_Aiming',
    held_blunderbuss: 'Ranged_2H_Aiming',
    held_siege_hand_mortar: 'Ranged_2H_Aiming',
    held_pistol_crossbow: 'Pistol_Idle_Loop',
    held_medieval_crown_mace: 'Sword_Idle',
    held_wrench_tool: 'Sword_Idle',
  }
  const core = presets.find((preset) => preset.id === 'core_athletic')!
  const comparisons: CharacterPreset[] = []
  for (const pack of packs) {
    const reference = presets.find((preset) => preset.id === packReferences[pack.pack])
    const bodies = reference ? [reference, core] : [core]
    for (const held of pack.heldItems) {
      if (equipped.has(held.id)) continue
      for (const base of bodies) {
        comparisons.push({
          ...base,
          id: `${base.id}_with_${held.id}`,
          heldLeft: held.hand === 'hand_l' ? held.id : null,
          heldRight: held.hand === 'hand_r' ? held.id : null,
          clip: clips[held.id] ?? 'Idle_Loop',
        })
      }
    }
  }
  return comparisons
}

async function assertHeldBodyCollisionFree(
  presets: CharacterPreset[],
  packs: PackCatalog[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
): Promise<void> {
  const heldById = new Map<string, HeldItemEntry>()
  for (const pack of packs) {
    for (const h of pack.heldItems) heldById.set(h.id, h)
  }
  const heldMeshTrisCache = new Map<string, [Vec3Tuple, Vec3Tuple, Vec3Tuple][]>()
  const loadHeldTris = (entry: HeldItemEntry): [Vec3Tuple, Vec3Tuple, Vec3Tuple][] => {
    let cached = heldMeshTrisCache.get(entry.id)
    if (cached) return cached
    const leafDir = join(STAGE_DIR, leavesFor(entry.pack).find((l) => l.kind === entry.leaf)!.id)
    const glb = parseGlb(join(leafDir, entry.relativePath))
    const node = glb.doc.nodes!.find((n) => n.name === entry.nodeName)!
    const prim = glb.doc.meshes![node.mesh!]!.primitives[0]!
    const positions = readAccessor(glb, prim.attributes.POSITION!) as Vec3Tuple[]
    const indices = prim.indices !== undefined ? readAccessor(glb, prim.indices).map((r) => r[0]!) : positions.map((_, i) => i)
    cached = []
    for (let t = 0; t + 2 < indices.length; t += 3) {
      cached.push([positions[indices[t]!]!, positions[indices[t + 1]!]!, positions[indices[t + 2]!]!])
    }
    heldMeshTrisCache.set(entry.id, cached)
    return cached
  }

  const ual1HeldPresets = presets.filter((p) => (p.rigId ?? 'ual1') === 'ual1' && (p.heldRight || p.heldLeft))
  const vTmp = new Vector3()
  const handPosR = new Vector3()
  const handPosL = new Vector3()
  const upVec = new Vector3()

  for (const preset of ual1HeldPresets) {
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, auditCache)
    const restRig = loaded.root.clone()
    const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, loaded.rigId, preset.proportions)
    const handR = loaded.root.getObjectByName('hand_r')
    const handL = loaded.root.getObjectByName('hand_l')
    if (!handR || !handL) throw new Error(`Preset "${preset.id}" missing hand bones`)

    const restBones = new Map<string, Object3D>()
    loaded.root.traverse((obj) => {
      if (obj.name && obj.type === 'Bone') restBones.set(obj.name, obj)
    })

    const clipsForHeld = (heldId: string): Set<string> => {
      const set = new Set<string>([preset.clip])
      if (isArmShieldHeldItem(heldId) || /sword|katana|cleaver|club|halberd|staff|hammer|wrench|axe|pan|blade|baton/.test(heldId)) {
        set.add('Sword_Idle')
        set.add('Sword_Attack')
      } else if (heldId === 'held_torch') {
        set.add('Idle_Torch_Loop')
      } else if (
        heldId === 'held_rifle'
        || heldId === 'held_sniper_rifle'
        || heldId === 'held_bazooka'
        || heldId === 'held_cyber_plasma_rifle'
        || heldId === 'held_repeating_crossbow'
        || heldId === 'held_heavy_arbalest'
        || heldId === 'held_handgonne'
        || heldId === 'held_blunderbuss'
        || heldId === 'held_siege_hand_mortar'
      ) {
        set.add('Idle_Loop')
        set.add('Walk_Loop')
        set.add('Ranged_2H_Aiming')
        set.add('Ranged_2H_Shoot')
        set.add('Ranged_2H_Shooting')
        set.add('Ranged_2H_Reload')
      } else if (
        heldId === 'held_smg'
        || heldId === 'held_smart_smg'
        || heldId === 'held_pistol'
        || heldId === 'held_pistol_crossbow'
        || heldId === 'held_cyber_energy_pistol'
        || heldId === 'held_cyber_med_injector'
      ) {
        set.add('Idle_Loop')
        set.add('Walk_Loop')
        set.add('Pistol_Idle_Loop')
        set.add('Pistol_Aim_Neutral')
        set.add('Pistol_Aim_Up')
        set.add('Pistol_Aim_Down')
        set.add('Pistol_Shoot')
      } else {
        set.add('Idle_Loop')
        set.add('Walk_Loop')
        set.add('Jog_Fwd_Loop')
        set.add('Walk_Formal_Loop')
      }
      return set
    }
    const rightClips = preset.heldRight ? clipsForHeld(preset.heldRight) : new Set<string>()
    const leftClips = preset.heldLeft ? clipsForHeld(preset.heldLeft) : new Set<string>()
    const clipNames = new Set<string>([...rightClips, ...leftClips])

    const meshBodyTrisR = loaded.meshes.map((m) => buildMeshVertClassification(m, 'r'))
    const meshBodyTrisL = loaded.meshes.map((m) => buildMeshVertClassification(m, 'l'))
    const armFactor = armThicknessFactorFor(preset.body, preset.proportions.build ?? 0)
    const limbThickness = preset.proportions.limbThickness
    const lowerMass = armFactor * (1 + 0.8 * (limbThickness - 1))

    const buildHeldMat = (hand: 'hand_r' | 'hand_l', heldId: string): Matrix4 => {
      const sock = UAL1_RIG.heldSockets[hand]
      const offset = heldSocketOffsetFor(sock.palmOffset, armFactor, limbThickness, new Vector3(), preset.proportions.handScale ?? 1)
      const quat = new Quaternion().setFromEuler(new Euler(sock.rotationEuler[0], sock.rotationEuler[1], sock.rotationEuler[2], 'XYZ'))
      const localMat = new Matrix4().compose(offset, quat, new Vector3(1, 1, 1))
      if (isArmShieldHeldItem(heldId)) {
        localMat.multiply(new Matrix4().makeTranslation(Math.max(0, lowerMass - 1) * 0.085, 0, 0))
      }
      const bone = hand === 'hand_r' ? handR : handL
      return new Matrix4().multiplyMatrices(bone.matrixWorld, localMat)
    }

    const transformTris = (tris: [Vec3Tuple, Vec3Tuple, Vec3Tuple][], mat: Matrix4): [Vec3Tuple, Vec3Tuple, Vec3Tuple][] =>
      tris.map(([a, b, c]) => {
        const va = vTmp.set(a[0], a[1], a[2]).applyMatrix4(mat)
        const ta: Vec3Tuple = [va.x, va.y, va.z]
        const vb = vTmp.set(b[0], b[1], b[2]).applyMatrix4(mat)
        const tb: Vec3Tuple = [vb.x, vb.y, vb.z]
        const vc = vTmp.set(c[0], c[1], c[2]).applyMatrix4(mat)
        const tc: Vec3Tuple = [vc.x, vc.y, vc.z]
        return [ta, tb, tc]
      })

    const mixer = new AnimationMixer(loaded.root)
    try {
      for (const clipName of clipNames) {
        const rawClip = loaded.clips.find((c) => c.name === clipName)
        if (!rawClip) continue
        const clip = heldCarryClip(optimizeClipForAudit(rawClip, restBones), restRig, preset.heldLeft, preset.heldRight)
        propCtrl.restoreRest()
        const samples = 32
        for (let step = 0; step < samples; step++) {
          propCtrl.unscalePelvis()
          mixer.stopAllAction()
          mixer.clipAction(clip).reset().play()
          const t = (clip.duration * step) / samples
          mixer.setTime(t)
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          handR.getWorldPosition(handPosR)
          handL.getWorldPosition(handPosL)
          const skinnedMeshes = loaded.meshes.map((m) => skinMeshPositions(m))

          for (const [hand, heldId, bodyTrisList, handWorldPos, itemClips] of [
            ['hand_r', preset.heldRight, meshBodyTrisR, handPosR, rightClips] as const,
            ['hand_l', preset.heldLeft, meshBodyTrisL, handPosL, leftClips] as const,
          ]) {
            if (!heldId || !itemClips.has(clipName)) continue
            const entry = heldById.get(heldId)
            if (!entry) continue
            const worldMat = buildHeldMat(hand, heldId)
            if (heldId === 'held_coffee_cup' && (clipName === 'Idle_Loop' || clipName === 'Jog_Fwd_Loop')) {
              upVec.set(0, 0.8660254, -0.5).transformDirection(worldMat)
              if (upVec.y < 0.45) {
                const msg = `Preset "${preset.id}" [${clipName}] held_coffee_cup is tilted sideways/downward (up.y=${upVec.y.toFixed(3)} < 0.45)`
                if (process.env.VALIDATE_ALL === '1') {
                  console.error('HELD TILT:', msg)
                  break
                }
                throw new Error(msg)
              }
            }
            const hTris = transformTris(loadHeldTris(entry), worldMat)
            let hxMin = Infinity
            let hyMin = Infinity
            let hzMin = Infinity
            let hxMax = -Infinity
            let hyMax = -Infinity
            let hzMax = -Infinity
            for (const [a, b, c] of hTris) {
              for (const p of [a, b, c]) {
                if (p[0] < hxMin) hxMin = p[0]
                if (p[1] < hyMin) hyMin = p[1]
                if (p[2] < hzMin) hzMin = p[2]
                if (p[0] > hxMax) hxMax = p[0]
                if (p[1] > hyMax) hyMax = p[1]
                if (p[2] > hzMax) hzMax = p[2]
              }
            }
            let hits = 0
            let sampleHit = ''
            const hitMeshes = new Map<string, number>()
            for (let mi = 0; mi < loaded.meshes.length; mi++) {
              const sk = skinnedMeshes[mi]!
              const meshName = loaded.meshes[mi]!.name
              for (const [i0, i1, i2] of bodyTrisList[mi]!) {
                const b0 = sk[i0]!
                const b1 = sk[i1]!
                const b2 = sk[i2]!
                // Ignore wrist seam within 6.5cm centroid or any vertex within 5.5cm of palm bone
                const cx = (b0[0] + b1[0] + b2[0]) / 3 - handWorldPos.x
                const cy = (b0[1] + b1[1] + b2[1]) / 3 - handWorldPos.y
                const cz = (b0[2] + b1[2] + b2[2]) / 3 - handWorldPos.z
                if (cx * cx + cy * cy + cz * cz <= 0.065 * 0.065) continue
                const d0Sq = (b0[0] - handWorldPos.x) ** 2 + (b0[1] - handWorldPos.y) ** 2 + (b0[2] - handWorldPos.z) ** 2
                const d1Sq = (b1[0] - handWorldPos.x) ** 2 + (b1[1] - handWorldPos.y) ** 2 + (b1[2] - handWorldPos.z) ** 2
                const d2Sq = (b2[0] - handWorldPos.x) ** 2 + (b2[1] - handWorldPos.y) ** 2 + (b2[2] - handWorldPos.z) ** 2
                if (Math.min(d0Sq, d1Sq, d2Sq) <= 0.055 * 0.055) continue
                if (
                  hxMax < Math.min(b0[0], b1[0], b2[0]) ||
                  hxMin > Math.max(b0[0], b1[0], b2[0]) ||
                  hyMax < Math.min(b0[1], b1[1], b2[1]) ||
                  hyMin > Math.max(b0[1], b1[1], b2[1]) ||
                  hzMax < Math.min(b0[2], b1[2], b2[2]) ||
                  hzMin > Math.max(b0[2], b1[2], b2[2])
                ) {
                  continue
                }
                const bxMin = Math.min(b0[0], b1[0], b2[0])
                const bxMax = Math.max(b0[0], b1[0], b2[0])
                const byMin = Math.min(b0[1], b1[1], b2[1])
                const byMax = Math.max(b0[1], b1[1], b2[1])
                const bzMin = Math.min(b0[2], b1[2], b2[2])
                const bzMax = Math.max(b0[2], b1[2], b2[2])
                for (const [a0, a1, a2] of hTris) {
                  if (
                    bxMax < Math.min(a0[0], a1[0], a2[0]) ||
                    bxMin > Math.max(a0[0], a1[0], a2[0]) ||
                    byMax < Math.min(a0[1], a1[1], a2[1]) ||
                    byMin > Math.max(a0[1], a1[1], a2[1]) ||
                    bzMax < Math.min(a0[2], a1[2], a2[2]) ||
                    bzMin > Math.max(a0[2], a1[2], a2[2])
                  ) {
                    continue
                  }
                  if (triTriIntersect(a0, a1, a2, b0, b1, b2)) {
                    hits++
                    hitMeshes.set(meshName, (hitMeshes.get(meshName) ?? 0) + 1)
                    if (!sampleHit) {
                      const hc = [
                        ((a0[0] + a1[0] + a2[0]) / 3).toFixed(3),
                        ((a0[1] + a1[1] + a2[1]) / 3).toFixed(3),
                        ((a0[2] + a1[2] + a2[2]) / 3).toFixed(3),
                      ].join(',')
                      sampleHit = ` @(${hc})`
                    }
                  }
                }
              }
            }
            if (hits > 0) {
              const detail = [...hitMeshes.entries()].map(([n, c]) => `${n}:${c}`).join(', ')
              const msg = `Preset "${preset.id}" [${clipName}@${t.toFixed(2)}s] ${heldId} intersects body/garment (${hits} tris: ${detail}${sampleHit})`
              if (process.env.VALIDATE_ALL === '1') {
                console.error('HELD COLLISION:', msg)
                break
              }
              throw new Error(msg)
            }
          }
        }
      }
    } finally {
      mixer.stopAllAction()
    }
  }
}

function collectRestYBandTriangles(mesh: SkinnedMesh, restYMin: number, restYMax: number): [number, number, number][] {
  const pos = mesh.geometry.getAttribute('position')
  const idx = mesh.geometry.getIndex()
  const triCount = idx ? idx.count / 3 : pos.count / 3
  const tris: [number, number, number][] = []
  for (let t = 0; t < triCount; t++) {
    const a = idx ? idx.getX(t * 3) : t * 3
    const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    const minY = Math.min(pos.getY(a), pos.getY(b), pos.getY(c))
    const maxY = Math.max(pos.getY(a), pos.getY(b), pos.getY(c))
    if (minY >= restYMin && maxY <= restYMax) tris.push([a, b, c])
  }
  return tris
}

function countTriangleIntersections(
  posA: Vec3Tuple[],
  trisA: [number, number, number][],
  posB: Vec3Tuple[],
  trisB: [number, number, number][],
): number {
  let hits = 0
  for (const [a0, a1, a2] of trisA) {
    const p0 = posA[a0]!
    const p1 = posA[a1]!
    const p2 = posA[a2]!
    const axMin = Math.min(p0[0], p1[0], p2[0])
    const axMax = Math.max(p0[0], p1[0], p2[0])
    const ayMin = Math.min(p0[1], p1[1], p2[1])
    const ayMax = Math.max(p0[1], p1[1], p2[1])
    const azMin = Math.min(p0[2], p1[2], p2[2])
    const azMax = Math.max(p0[2], p1[2], p2[2])
    for (const [b0, b1, b2] of trisB) {
      const q0 = posB[b0]!
      const q1 = posB[b1]!
      const q2 = posB[b2]!
      if (
        axMax < Math.min(q0[0], q1[0], q2[0]) ||
        axMin > Math.max(q0[0], q1[0], q2[0]) ||
        ayMax < Math.min(q0[1], q1[1], q2[1]) ||
        ayMin > Math.max(q0[1], q1[1], q2[1]) ||
        azMax < Math.min(q0[2], q1[2], q2[2]) ||
        azMin > Math.max(q0[2], q1[2], q2[2])
      ) {
        continue
      }
      if (triTriIntersect(p0, p1, p2, q0, q1, q2)) {
        hits++
        break
      }
    }
  }
  return hits
}

function splitSkirtAndLegTriangles(mesh: SkinnedMesh): {
  skirtTris: [number, number, number][]
  legShaftTris: [number, number, number][]
} {
  const pos = mesh.geometry.getAttribute('position')
  const index = mesh.geometry.getIndex()
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3)
  const tris: [number, number, number][] = []
  const weldMap = new Map<string, number>()
  const vertWeld = new Int32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`
    let id = weldMap.get(key)
    if (id === undefined) {
      id = weldMap.size
      weldMap.set(key, id)
    }
    vertWeld[i] = id
  }
  const parent = new Int32Array(weldMap.size)
  for (let i = 0; i < parent.length; i++) parent[i] = i
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!
      x = parent[x]!
    }
    return x
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }
  for (let t = 0; t < triCount; t++) {
    const a = index ? index.getX(t * 3) : t * 3
    const b = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const c = index ? index.getX(t * 3 + 2) : t * 3 + 2
    tris.push([a, b, c])
    union(vertWeld[a]!, vertWeld[b]!)
    union(vertWeld[b]!, vertWeld[c]!)
  }
  const compBounds = new Map<number, { minY: number; maxY: number }>()
  for (const [a, b, c] of tris) {
    const root = find(vertWeld[a]!)
    const lo = Math.min(pos.getY(a), pos.getY(b), pos.getY(c))
    const hi = Math.max(pos.getY(a), pos.getY(b), pos.getY(c))
    const cur = compBounds.get(root)
    if (!cur) compBounds.set(root, { minY: lo, maxY: hi })
    else {
      cur.minY = Math.min(cur.minY, lo)
      cur.maxY = Math.max(cur.maxY, hi)
    }
  }
  const skirtTris: [number, number, number][] = []
  const legShaftTris: [number, number, number][] = []
  for (const tri of tris) {
    const root = find(vertWeld[tri[0]]!)
    const b = compBounds.get(root)!
    const triMaxY = Math.max(pos.getY(tri[0]), pos.getY(tri[1]), pos.getY(tri[2]))
    const triMinY = Math.min(pos.getY(tri[0]), pos.getY(tri[1]), pos.getY(tri[2]))
    if (b.minY < 0.22 && b.maxY > 0.90) {
      if (triMaxY > 0.22 && triMinY < 1.10) legShaftTris.push(tri)
    } else if (b.minY >= 0.22 && b.minY < 0.98 && b.maxY > 0.85) {
      if (triMinY < 1.12) skirtTris.push(tri)
    }
  }
  return { skirtTris, legShaftTris }
}

async function assertGarmentLegClearance(
  presets: CharacterPreset[],
  packs: PackCatalog[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
): Promise<void> {
  const ual1Presets = presets.filter((p) => (p.rigId ?? 'ual1') === 'ual1')
  const presetClips = [
    'Idle_Loop',
    'Walk_Loop',
    'Jog_Fwd_Loop',
    'Sitting_Idle_Loop',
    'Sword_Idle',
    'Sword_Attack',
    'Pistol_Idle_Loop',
    'Ranged_2H_Aiming',
    'Dance_Loop',
  ]
  const failOrLog = (msg: string) => {
    if (process.env.VALIDATE_ALL === '1') console.error('GARMENT CLIP:', msg)
    else throw new Error(msg)
  }

  for (const preset of ual1Presets) {
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, auditCache)
    const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, loaded.rigId, preset.proportions)
    const torso = loaded.meshes.find((m) => m.name.startsWith('torso_'))
    const legs = loaded.meshes.find((m) => m.name.startsWith('legs_'))
    const body = loaded.meshes.find((m) => m.name.startsWith('body_'))
    if (!torso || !legs || !body) continue

    const tp = torso.geometry.getAttribute('position')
    let minY = Infinity
    for (let i = 0; i < tp.count; i++) minY = Math.min(minY, tp.getY(i))
    const tTris = collectRestYBandTriangles(torso, minY - 0.01, 1.16)
    const lTris = collectRestYBandTriangles(legs, Math.max(0.60, minY + 0.012), 1.135)
    const bTris = collectRestYBandTriangles(body, Math.max(0.60, minY + 0.012), 1.135)

    propCtrl.restoreRest()
    propCtrl.scalePelvis()
    loaded.root.updateMatrixWorld(true)
    const bindTorso = skinMeshPositions(torso)
    const bindLegs = skinMeshPositions(legs)
    const bindBody = skinMeshPositions(body)
    const bindLegHits = countTriangleIntersections(bindLegs, lTris, bindTorso, tTris)
    const bindBodyHits = countTriangleIntersections(bindBody, bTris, bindTorso, tTris)
    if (bindLegHits > 0 || bindBodyHits > 0) {
      failOrLog(`Preset "${preset.id}" [bind] torso clips lower body (legs=${bindLegHits}, body=${bindBodyHits})`)
    }

    const checkMonsterKilt = preset.id === 'monster_orc_warlord' || preset.id === 'monster_troll_brute'
    const kiltBodyTris = checkMonsterKilt ? collectRestYBandTriangles(body, 0.0, 1.14) : []
    const kiltLegTris = checkMonsterKilt ? collectRestYBandTriangles(legs, 0.55, 1.14) : []
    const isSkirtedLegs = /(kilt|wraps|skirt)/.test(legs.name)
    const { skirtTris: innerSkirtTris, legShaftTris: innerLegShaftTris } = isSkirtedLegs
      ? splitSkirtAndLegTriangles(legs)
      : { skirtTris: [], legShaftTris: [] }
    if (checkMonsterKilt) {
      const bindKiltHits = countTriangleIntersections(bindBody, kiltBodyTris, bindLegs, kiltLegTris)
      if (bindKiltHits > 0) {
        failOrLog(`Preset "${preset.id}" [bind] kilt/wraps clips body (${bindKiltHits} tris)`)
      }
    }
    if (isSkirtedLegs && innerSkirtTris.length > 0 && innerLegShaftTris.length > 0) {
      const bindSelfHits = countTriangleIntersections(bindLegs, innerSkirtTris, bindLegs, innerLegShaftTris)
      if (bindSelfHits > 0) {
        failOrLog(`Preset "${preset.id}" [bind] skirt/kilt clips inner legs (${bindSelfHits} tris)`)
      }
    }

    const restBones = new Map<string, Object3D>()
    loaded.root.traverse((obj) => {
      if (obj.name && obj.type === 'Bone') restBones.set(obj.name, obj)
    })
    const mixer = new AnimationMixer(loaded.root)
    try {
      for (const clipName of presetClips) {
        const rawClip = loaded.clips.find((c) => c.name === clipName)
        if (!rawClip) continue
        const clip = optimizeClipForAudit(rawClip, restBones)
        for (let step = 0; step < 8; step++) {
          propCtrl.unscalePelvis()
          mixer.stopAllAction()
          mixer.clipAction(clip).reset().play()
          const t = (clip.duration * step) / 8
          mixer.setTime(t)
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          const pLegs = skinMeshPositions(legs)
          const pTorso = skinMeshPositions(torso)
          const hits = countTriangleIntersections(pLegs, lTris, pTorso, tTris)
          if (hits > 0) {
            failOrLog(`Preset "${preset.id}" [${clipName}@${t.toFixed(2)}s] torso clips legs (${hits} tris)`)
            break
          }
          if (checkMonsterKilt) {
            const pBody = skinMeshPositions(body)
            const kh = countTriangleIntersections(pBody, kiltBodyTris, pLegs, kiltLegTris)
            if (kh > 0) {
              failOrLog(`Preset "${preset.id}" [${clipName}@${t.toFixed(2)}s] kilt/wraps clips body (${kh} tris)`)
              break
            }
          }
          if (isSkirtedLegs && innerSkirtTris.length > 0 && innerLegShaftTris.length > 0) {
            const sh = countTriangleIntersections(pLegs, innerSkirtTris, pLegs, innerLegShaftTris)
            const innerLimit = clipName === 'Jog_Fwd_Loop' || clipName === 'Sitting_Idle_Loop' ? 8 : 0
            if (sh > innerLimit) {
              failOrLog(`Preset "${preset.id}" [${clipName}@${t.toFixed(2)}s] skirt/kilt clips inner legs (${sh} tris)`)
              break
            }
          }
        }
      }
    } finally {
      mixer.stopAllAction()
    }
  }

  // Cross-pack garment compatibility matrix (bind + animated poses across bodies, legs, and build slider).
  const template = ual1Presets[0]!
  const baseProp: AvatarProportions = {
    height: 1,
    legRatio: 1,
    build: 0,
    shoulderWidth: 1,
    torsoBulk: 1,
    waistScale: 1,
    headScale: 1,
    limbThickness: 1,
    armLength: 1,
    bodyLength: 1,
  }
  const matrixTorsos = ['torso_medieval_tunic', 'torso_ww2_trenchcoat', 'torso_medieval_knight']
  const matrixBodies = ['body_athletic', 'body_heavy', 'body_slim', 'body_orc', 'body_troll']
  const matrixLegs = [
    'legs_core_shorts',
    'legs_medieval_greaves',
    'legs_medieval_breeches',
    'legs_ww2_field_trousers',
    'legs_sim_jeans',
    'legs_sim_shorts',
  ]
  const animLegsSet = new Set(['legs_medieval_greaves', 'legs_ww2_field_trousers'])
  const animClips = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sitting_Idle_Loop', 'Sword_Idle']

  for (const torsoId of matrixTorsos) {
    for (const bodyId of matrixBodies) {
      for (const legsId of matrixLegs) {
        const builds = bodyId === 'body_orc' || bodyId === 'body_troll' ? [0] : [0, -1, 1]
        for (const build of builds) {
          const custom: CharacterPreset = {
            ...template,
            id: `${torsoId}+${bodyId}+${legsId}+b${build}`,
            rigId: 'ual1',
            body: bodyId,
            head: 'head_hero',
            hair: 'hair_short_part',
            torso: torsoId,
            legs: legsId,
            heldRight: null,
            heldLeft: null,
            proportions: { ...baseProp, build },
          }
          const loaded = await loadPresetForAudit(custom, packs, STAGE_DIR, auditCache)
          const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, 'ual1', custom.proportions)
          const torso = loaded.meshes.find((m) => m.name.startsWith('torso_'))!
          const legs = loaded.meshes.find((m) => m.name.startsWith('legs_'))!
          const body = loaded.meshes.find((m) => m.name.startsWith('body_'))!
          const tp = torso.geometry.getAttribute('position')
          let minY = Infinity
          for (let i = 0; i < tp.count; i++) minY = Math.min(minY, tp.getY(i))
          const tTris = collectRestYBandTriangles(torso, minY - 0.01, 1.16)
          const lTris = collectRestYBandTriangles(legs, Math.max(0.60, minY + 0.012), 1.135)
          const bTris = collectRestYBandTriangles(body, Math.max(0.60, minY + 0.012), 1.135)

          propCtrl.restoreRest()
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          const pTorso = skinMeshPositions(torso)
          const bl = countTriangleIntersections(skinMeshPositions(legs), lTris, pTorso, tTris)
          const bb = countTriangleIntersections(skinMeshPositions(body), bTris, pTorso, tTris)
          if (bl > 0 || bb > 0) {
            failOrLog(`Cross-pack [bind] ${custom.id}: torso clips lower body (legs=${bl}, body=${bb})`)
          }

          if (build === 0 && animLegsSet.has(legsId) && bodyId !== 'body_slim') {
            const restBones = new Map<string, Object3D>()
            loaded.root.traverse((obj) => {
              if (obj.name && obj.type === 'Bone') restBones.set(obj.name, obj)
            })
            const mixer = new AnimationMixer(loaded.root)
            try {
              for (const clipName of animClips) {
                const rawClip = loaded.clips.find((c) => c.name === clipName)
                if (!rawClip) continue
                const clip = optimizeClipForAudit(rawClip, restBones)
                for (let step = 0; step < 8; step++) {
                  propCtrl.unscalePelvis()
                  mixer.stopAllAction()
                  mixer.clipAction(clip).reset().play()
                  const t = (clip.duration * step) / 8
                  mixer.setTime(t)
                  propCtrl.scalePelvis()
                  loaded.root.updateMatrixWorld(true)
                  const hits = countTriangleIntersections(skinMeshPositions(legs), lTris, skinMeshPositions(torso), tTris)
                  if (hits > 0) {
                    failOrLog(`Cross-pack [${clipName}@${t.toFixed(2)}s] ${custom.id}: torso clips legs (${hits} tris)`)
                    break
                  }
                }
              }
            } finally {
              mixer.stopAllAction()
            }
          }
        }
      }
    }
  }
}

async function assertNeckHeadAlignment(
  presets: CharacterPreset[],
  packs: PackCatalog[],
  auditCache: Map<string, Awaited<ReturnType<typeof loadGlbHeadless>>>,
): Promise<void> {
  const ual1Presets = presets.filter((p) => (p.rigId ?? 'ual1') === 'ual1')
  const template = ual1Presets[0]
  if (!template) return
  const baseProp: AvatarProportions = {
    height: 1,
    legRatio: 1,
    build: 0,
    shoulderWidth: 1,
    torsoBulk: 1,
    waistScale: 1,
    headScale: 1,
    limbThickness: 1,
    armLength: 1,
    bodyLength: 1,
  }
  const bodies = ['body_athletic', 'body_heavy', 'body_slim', 'body_orc', 'body_troll']
  const heads = ['head_hero', 'head_stern', 'head_cheerful', 'head_mustache', 'head_trimmed_beard', 'head_angular', 'head_orc', 'head_troll']

  const outerHeadBaseTris = (headMesh: SkinnedMesh) => {
    const pos = headMesh.geometry.getAttribute('position')
    return collectRestYBandTriangles(headMesh, 1.676, 1.770).filter(([a, b, c]) => {
      const y0 = pos.getY(a)
      const y1 = pos.getY(b)
      const y2 = pos.getY(c)
      const minY = Math.min(y0, y1, y2)
      const maxY = Math.max(y0, y1, y2)
      return maxY >= 1.690 || maxY - minY > 0.003
    })
  }

  for (const bodyId of bodies) {
    for (const headId of heads) {
      const builds = bodyId === 'body_orc' || bodyId === 'body_troll' ? [0] : [0, -1, 1]
      for (const build of builds) {
        const custom: CharacterPreset = {
          ...template,
          id: `${bodyId}+${headId}+b${build}`,
          rigId: 'ual1',
          body: bodyId,
          head: headId,
          hair: null,
          headwear: null,
          torso: null,
          legs: null,
          back: null,
          heldRight: null,
          heldLeft: null,
          proportions: { ...baseProp, build },
        }
        const loaded = await loadPresetForAudit(custom, packs, STAGE_DIR, auditCache)
        const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, 'ual1', custom.proportions)
        const bodyMesh = loaded.meshes.find((m) => m.name === bodyId)
        const headMesh = loaded.meshes.find((m) => m.name === headId)
        if (!bodyMesh || !headMesh) throw new Error(`Missing ${bodyId} or ${headId} in neck-head alignment audit`)

        const neckTris = collectRestYBandTriangles(bodyMesh, 1.608, 1.700)
        const headTris = outerHeadBaseTris(headMesh)
        const jawIdx = headMesh.morphTargetDictionary?.['jaw']

        for (const jaw of jawIdx !== undefined ? [0, -1] : [0]) {
          if (jawIdx !== undefined && headMesh.morphTargetInfluences) {
            headMesh.morphTargetInfluences[jawIdx] = jaw
          }
          propCtrl.restoreRest()
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          const hits = countTriangleIntersections(skinMeshPositions(bodyMesh), neckTris, skinMeshPositions(headMesh), headTris)
          if (hits > 0) {
            throw new Error(`Neck/head polygon mismatch on ${custom.id} (jaw=${jaw}): ${hits} intersecting tris`)
          }
        }
      }
    }
  }

  const headMotionClips = ['Idle_Loop', 'Walk_Loop', 'Sword_Attack', 'Dance_Loop']
  for (const preset of ual1Presets) {
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, auditCache)
    const propCtrl = createAuditProportionController(loaded.root, loaded.meshes, 'ual1', preset.proportions)
    const bodyMesh = loaded.meshes.find((m) => m.name.startsWith('body_'))
    const headMesh = loaded.meshes.find((m) => m.name.startsWith('head_'))
    if (!bodyMesh || !headMesh) continue

    const neckTris = collectRestYBandTriangles(bodyMesh, 1.608, 1.700)
    const headTris = outerHeadBaseTris(headMesh)
    const restBones = new Map<string, Object3D>()
    loaded.root.traverse((obj) => {
      if (obj.name && obj.type === 'Bone') restBones.set(obj.name, obj)
    })
    const mixer = new AnimationMixer(loaded.root)
    try {
      for (const clipName of headMotionClips) {
        const rawClip = loaded.clips.find((c) => c.name === clipName)
        if (!rawClip) continue
        const clip = optimizeClipForAudit(rawClip, restBones)
        for (let step = 0; step < 4; step++) {
          propCtrl.unscalePelvis()
          mixer.stopAllAction()
          mixer.clipAction(clip).reset().play()
          const t = (clip.duration * step) / 4
          mixer.setTime(t)
          propCtrl.scalePelvis()
          loaded.root.updateMatrixWorld(true)
          const hits = countTriangleIntersections(skinMeshPositions(bodyMesh), neckTris, skinMeshPositions(headMesh), headTris)
          if (hits > 0) {
            throw new Error(`Preset "${preset.id}" [${clipName}@${t.toFixed(2)}s] neck intersects outer head shell (${hits} tris)`)
          }
        }
      }
    } finally {
      mixer.stopAllAction()
    }
  }
}

function assertDestructibleProp(glb: ParsedGlb, prop: WorldPropEntry, leafDir: string): void {
  if (!prop.fragmentsMetadataPath) {
    throw new Error(`Destructible prop "${prop.id}" is missing fragmentsMetadataPath`)
  }
  const metaPath = join(leafDir, prop.fragmentsMetadataPath)
  if (!existsSync(metaPath)) {
    throw new Error(`Destructible prop "${prop.id}" missing sibling metadata file ${metaPath}`)
  }
  const def = fragmentedStructureDefSchema.parse(JSON.parse(readFileSync(metaPath, 'utf8')))
  if (def.id !== prop.id || def.pack !== prop.pack || def.glbPath !== prop.relativePath) {
    throw new Error(`Destructible "${prop.id}" metadata identity mismatch in ${metaPath}`)
  }
  if (prop.fragmentCount !== undefined && prop.fragmentCount !== def.fragmentCount) {
    throw new Error(`Destructible "${prop.id}" catalog fragmentCount (${prop.fragmentCount}) != metadata (${def.fragmentCount})`)
  }
  if ((glb.doc.materials?.length ?? 0) !== 1) {
    throw new Error(`Destructible "${prop.id}" must use exactly 1 material (got ${glb.doc.materials?.length ?? 0})`)
  }
  const skin = glb.doc.skins?.[0]
  if (!skin) throw new Error(`Destructible "${prop.id}" is missing glTF skin`)
  const expectedJointNames = ['root', ...def.fragments.map((f) => f.boneName)]
  const actualJointNames = skin.joints.map((ni) => glb.doc.nodes?.[ni]?.name ?? '')
  if (
    actualJointNames.length !== expectedJointNames.length ||
    actualJointNames.some((name, idx) => name !== expectedJointNames[idx])
  ) {
    throw new Error(
      `Destructible "${prop.id}" skin joints mismatch: expected [${expectedJointNames.join(', ')}], got [${actualJointNames.join(', ')}]`,
    )
  }
  // Verify every fragment joint is directly parented to `root` and matches its authored/centroid pivot
  const rootNodeIdx = skin.joints[0]!
  const rootNode = glb.doc.nodes?.[rootNodeIdx]
  const rootChildren = new Set(rootNode?.children ?? [])
  const rootT = rootNode?.translation ?? [0, 0, 0]
  for (let i = 0; i < def.fragments.length; i++) {
    const frag = def.fragments[i]!
    const jNodeIdx = skin.joints[i + 1]!
    if (!rootChildren.has(jNodeIdx)) {
      throw new Error(`Destructible "${prop.id}" joint "${frag.boneName}" is not directly parented to "root"`)
    }
    if (frag.pivot) {
      const jt = glb.doc.nodes?.[jNodeIdx]?.translation ?? [0, 0, 0]
      for (const a of [0, 1, 2] as const) {
        const worldPos = (rootT[a] ?? 0) + (jt[a] ?? 0)
        if (Math.abs(worldPos - frag.pivot[a]!) > 0.002) {
          throw new Error(
            `Destructible "${prop.id}" joint "${frag.boneName}" rest pivot axis ${a} (${worldPos.toFixed(4)}) != metadata pivot (${frag.pivot[a]})`,
          )
        }
      }
    }
  }
  const node = glb.doc.nodes?.find((n) => n.name === prop.nodeName)
  if (!node || node.mesh === undefined) throw new Error(`Destructible "${prop.id}" missing mesh node`)
  const mesh = glb.doc.meshes?.[node.mesh]
  if (!mesh || mesh.primitives.length !== 1) {
    throw new Error(`Destructible "${prop.id}" must have exactly 1 primitive (1 draw call)`)
  }
  const prim = mesh.primitives[0]!
  const positions = readAccessor(glb, prim.attributes.POSITION!)
  const joints = readAccessor(glb, prim.attributes.JOINTS_0!)
  const weights = readAccessor(glb, prim.attributes.WEIGHTS_0!)
  const mins = new Map<number, [number, number, number]>()
  const maxs = new Map<number, [number, number, number]>()
  const counts = new Map<number, number>()
  const ptsByBone = new Map<number, [number, number, number][]>()
  const boneOfVert = new Int32Array(positions.length)

  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i]!
    const j = joints[i]!
    const w = weights[i]!
    let primaryBone = -1
    for (let slot = 0; slot < 4; slot++) {
      const ws = w[slot]!
      if (ws > 1e-4) {
        if (Math.abs(ws - 1.0) > 1e-4 || primaryBone !== -1) {
          throw new Error(`Destructible "${prop.id}" vertex ${i} is not rigid-weighted (1.0) to a single fragment bone`)
        }
        primaryBone = j[slot]!
      }
    }
    if (primaryBone < 1 || primaryBone > def.fragmentCount) {
      throw new Error(`Destructible "${prop.id}" vertex ${i} weighted to invalid boneIndex ${primaryBone}`)
    }
    boneOfVert[i] = primaryBone
    counts.set(primaryBone, (counts.get(primaryBone) ?? 0) + 1)
    let bucket = ptsByBone.get(primaryBone)
    if (!bucket) {
      bucket = []
      ptsByBone.set(primaryBone, bucket)
    }
    bucket.push([pos[0]!, pos[1]!, pos[2]!])
    let lo = mins.get(primaryBone)
    let hi = maxs.get(primaryBone)
    if (!lo || !hi) {
      lo = [pos[0]!, pos[1]!, pos[2]!]
      hi = [pos[0]!, pos[1]!, pos[2]!]
      mins.set(primaryBone, lo)
      maxs.set(primaryBone, hi)
    } else {
      for (const a of [0, 1, 2] as const) {
        if (pos[a]! < lo[a]!) lo[a] = pos[a]!
        if (pos[a]! > hi[a]!) hi[a] = pos[a]!
      }
    }
  }

  for (const frag of def.fragments) {
    const vCount = counts.get(frag.boneIndex) ?? 0
    if (vCount < 3) {
      throw new Error(`Destructible "${prop.id}" fragment ${frag.boneName} has fewer than 3 vertices (${vCount})`)
    }
    const lo = mins.get(frag.boneIndex)!
    const hi = maxs.get(frag.boneIndex)!
    for (const a of [0, 1, 2] as const) {
      if (Math.abs(lo[a]! - frag.aabb.min[a]!) > 0.002 || Math.abs(hi[a]! - frag.aabb.max[a]!) > 0.002) {
        throw new Error(`Destructible "${prop.id}" fragment ${frag.boneName} AABB axis ${a} differs from GLB geometry`)
      }
    }
  }

  // Build per-fragment triangle lists for exact vertex-to-triangle surface contact checks
  type Tri3 = [[number, number, number], [number, number, number], [number, number, number]]
  const trisByBone = new Map<number, Tri3[]>()
  const rawIndices = prim.indices !== undefined ? readAccessor(glb, prim.indices).map((r) => r[0]!) : Array.from({ length: positions.length }, (_, k) => k)
  for (let t = 0; t + 2 < rawIndices.length; t += 3) {
    const i0 = rawIndices[t]!
    const i1 = rawIndices[t + 1]!
    const i2 = rawIndices[t + 2]!
    const b = boneOfVert[i0]!
    let list = trisByBone.get(b)
    if (!list) {
      list = []
      trisByBone.set(b, list)
    }
    const p0 = positions[i0]!
    const p1 = positions[i1]!
    const p2 = positions[i2]!
    list.push([[p0[0]!, p0[1]!, p0[2]!], [p1[0]!, p1[1]!, p1[2]!], [p2[0]!, p2[1]!, p2[2]!]])
  }

  // Exact Ericson §5.1.5 7-region closest-point-on-triangle (face, 3 edges, 3 vertices)
  const pointToTriSq = (p: [number, number, number], [a, b, c]: Tri3): number => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2]
    const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2]
    const d1 = abx * apx + aby * apy + abz * apz
    const d2 = acx * apx + acy * apy + acz * apz
    let cx: number, cy: number, cz: number
    if (d1 <= 0 && d2 <= 0) {
      cx = a[0]; cy = a[1]; cz = a[2]
    } else {
      const bpx = p[0] - b[0], bpy = p[1] - b[1], bpz = p[2] - b[2]
      const d3 = abx * bpx + aby * bpy + abz * bpz
      const d4 = acx * bpx + acy * bpy + acz * bpz
      if (d3 >= 0 && d4 <= d3) {
        cx = b[0]; cy = b[1]; cz = b[2]
      } else {
        const vc = d1 * d4 - d3 * d2
        if (vc <= 0 && d1 >= 0 && d3 <= 0) {
          const v = d1 / (d1 - d3)
          cx = a[0] + v * abx; cy = a[1] + v * aby; cz = a[2] + v * abz
        } else {
          const cpx = p[0] - c[0], cpy = p[1] - c[1], cpz = p[2] - c[2]
          const d5 = abx * cpx + aby * cpy + abz * cpz
          const d6 = acx * cpx + acy * cpy + acz * cpz
          if (d6 >= 0 && d5 <= d6) {
            cx = c[0]; cy = c[1]; cz = c[2]
          } else {
            const vb = d5 * d2 - d1 * d6
            if (vb <= 0 && d2 >= 0 && d6 <= 0) {
              const w = d2 / (d2 - d6)
              cx = a[0] + w * acx; cy = a[1] + w * acy; cz = a[2] + w * acz
            } else {
              const va = d3 * d6 - d5 * d4
              if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
                const w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
                cx = b[0] + w * (c[0] - b[0]); cy = b[1] + w * (c[1] - b[1]); cz = b[2] + w * (c[2] - b[2])
              } else {
                const denom = 1 / (va + vb + vc)
                const v = vb * denom
                const w = vc * denom
                cx = a[0] + abx * v + acx * w
                cy = a[1] + aby * v + acy * w
                cz = a[2] + abz * v + acz * w
              }
            }
          }
        }
      }
    }
    const dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz
    return dx * dx + dy * dy + dz * dz
  }

  // Verify every declared structural support edge physically contacts its fragment:
  // fast AABB rejection + exact vertex-to-triangle surface proximity check (<= 0.08 m)
  const MAX_SUPPORT_GAP = 0.08
  for (const frag of def.fragments) {
    const aLo = mins.get(frag.boneIndex)!
    const aHi = maxs.get(frag.boneIndex)!
    const aPts = ptsByBone.get(frag.boneIndex)!
    const aTris = trisByBone.get(frag.boneIndex)!
    for (const supIdx of frag.supportedBy) {
      const bLo = mins.get(supIdx)!
      const bHi = maxs.get(supIdx)!
      let sq = 0
      for (const a of [0, 1, 2] as const) {
        if (aHi[a]! < bLo[a]!) sq += (bLo[a]! - aHi[a]!) ** 2
        else if (bHi[a]! < aLo[a]!) sq += (aLo[a]! - bHi[a]!) ** 2
      }
      const boxGap = Math.sqrt(sq)
      if (boxGap > MAX_SUPPORT_GAP) {
        throw new Error(
          `Destructible "${prop.id}" fragment ${frag.boneName} declares support boneIndex ${supIdx} across ${boxGap.toFixed(3)} m AABB gap (max ${MAX_SUPPORT_GAP} m)`,
        )
      }
      const bPts = ptsByBone.get(supIdx)!
      const bTris = trisByBone.get(supIdx)!
      let minSq = Infinity
      for (let i = 0; i < aPts.length && minSq > 1e-8; i++) {
        for (let k = 0; k < bTris.length; k++) {
          const d2 = pointToTriSq(aPts[i]!, bTris[k]!)
          if (d2 < minSq) minSq = d2
        }
      }
      for (let i = 0; i < bPts.length && minSq > 1e-8; i++) {
        for (let k = 0; k < aTris.length; k++) {
          const d2 = pointToTriSq(bPts[i]!, aTris[k]!)
          if (d2 < minSq) minSq = d2
        }
      }
      const meshGap = Math.sqrt(minSq)
      if (meshGap > MAX_SUPPORT_GAP) {
        throw new Error(
          `Destructible "${prop.id}" fragment ${frag.boneName} declares support boneIndex ${supIdx} across ${meshGap.toFixed(3)} m mesh surface gap (max ${MAX_SUPPORT_GAP} m)`,
        )
      }
    }
  }
}

interface RiggedSiegeChannelCheck {
  readonly joint: string
  readonly path: 'rotation' | 'translation' | 'scale'
  readonly minFinalAngleRad?: number
  /** Expected world direction of local +Y (upright panel) after final Open rotation. */
  readonly expectedFinalUpDir?: readonly [number, number, number]
  readonly requireScaleHide?: boolean
}

interface RiggedSiegeContract {
  readonly parents: Readonly<Record<string, string | null>>
  readonly clips: Readonly<Record<string, readonly RiggedSiegeChannelCheck[]>>
  readonly groundedWheels?: readonly string[]
}

const RIGGED_SIEGE_CONTRACTS: Readonly<Record<string, RiggedSiegeContract>> = {
  prop_siege_ballista_rigged: {
    parents: {
      root: null,
      chassis: 'root',
      wheel_fl: 'root',
      wheel_fr: 'root',
      wheel_rl: 'root',
      wheel_rr: 'root',
      turret_yaw: 'chassis',
      turret_pitch: 'turret_yaw',
      bow_arm_l: 'turret_pitch',
      bow_arm_r: 'turret_pitch',
      bolt_slide: 'turret_pitch',
      projectile: 'turret_pitch',
    },
    groundedWheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
    clips: {
      Idle: [
        { joint: 'turret_yaw', path: 'rotation' },
        { joint: 'turret_pitch', path: 'rotation' },
      ],
      Fire: [
        { joint: 'bow_arm_l', path: 'rotation' },
        { joint: 'bow_arm_r', path: 'rotation' },
        { joint: 'bolt_slide', path: 'translation' },
        { joint: 'projectile', path: 'translation' },
        { joint: 'projectile', path: 'scale', requireScaleHide: true },
      ],
      Drive: [
        { joint: 'wheel_fl', path: 'rotation' },
        { joint: 'wheel_fr', path: 'rotation' },
        { joint: 'wheel_rl', path: 'rotation' },
        { joint: 'wheel_rr', path: 'rotation' },
      ],
    },
  },
  prop_siege_trebuchet_rigged: {
    parents: {
      root: null,
      frame: 'root',
      throw_arm: 'frame',
      counterweight: 'throw_arm',
      sling_pouch: 'throw_arm',
      projectile: 'sling_pouch',
      windlass_drum: 'frame',
    },
    clips: {
      Idle: [
        { joint: 'throw_arm', path: 'rotation' },
        { joint: 'counterweight', path: 'rotation' },
        { joint: 'sling_pouch', path: 'rotation' },
      ],
      Fire: [
        { joint: 'throw_arm', path: 'rotation' },
        { joint: 'counterweight', path: 'rotation' },
        { joint: 'sling_pouch', path: 'rotation' },
        { joint: 'projectile', path: 'scale', requireScaleHide: true },
        { joint: 'windlass_drum', path: 'rotation' },
      ],
    },
  },
  prop_siege_ram_rigged: {
    parents: {
      root: null,
      chassis: 'root',
      wheel_fl: 'root',
      wheel_fr: 'root',
      wheel_rl: 'root',
      wheel_rr: 'root',
      ram_beam: 'chassis',
      sling_front: 'chassis',
      sling_mid: 'chassis',
      sling_rear: 'chassis',
    },
    groundedWheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
    clips: {
      Idle: [
        { joint: 'ram_beam', path: 'translation' },
        { joint: 'sling_front', path: 'rotation' },
        { joint: 'sling_mid', path: 'rotation' },
        { joint: 'sling_rear', path: 'rotation' },
      ],
      Fire: [
        { joint: 'ram_beam', path: 'translation' },
        { joint: 'sling_front', path: 'rotation' },
        { joint: 'sling_mid', path: 'rotation' },
        { joint: 'sling_rear', path: 'rotation' },
      ],
      Drive: [
        { joint: 'wheel_fl', path: 'rotation' },
        { joint: 'wheel_fr', path: 'rotation' },
        { joint: 'wheel_rl', path: 'rotation' },
        { joint: 'wheel_rr', path: 'rotation' },
        { joint: 'ram_beam', path: 'translation' },
      ],
    },
  },
  prop_wagon_rigged: {
    parents: {
      root: null,
      chassis: 'root',
      wheel_fl: 'root',
      wheel_fr: 'root',
      wheel_rl: 'root',
      wheel_rr: 'root',
      tailgate: 'chassis',
    },
    groundedWheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
    clips: {
      Idle: [{ joint: 'chassis', path: 'translation' }],
      Drive: [
        { joint: 'chassis', path: 'translation' },
        { joint: 'wheel_fl', path: 'rotation' },
        { joint: 'wheel_fr', path: 'rotation' },
        { joint: 'wheel_rl', path: 'rotation' },
        { joint: 'wheel_rr', path: 'rotation' },
      ],
      Open: [{ joint: 'tailgate', path: 'rotation', minFinalAngleRad: 1.40, expectedFinalUpDir: [0, 0, -1] }],
    },
  },
  prop_siege_tower_rigged: {
    parents: {
      root: null,
      chassis: 'root',
      wheel_fl: 'root',
      wheel_fr: 'root',
      wheel_rl: 'root',
      wheel_rr: 'root',
      boarding_ramp: 'chassis',
      banner_flag: 'chassis',
    },
    groundedWheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
    clips: {
      Idle: [{ joint: 'banner_flag', path: 'rotation' }],
      Open: [
        { joint: 'boarding_ramp', path: 'rotation', minFinalAngleRad: 1.50, expectedFinalUpDir: [0, 0, 1] },
        { joint: 'banner_flag', path: 'rotation' },
      ],
      Drive: [
        { joint: 'wheel_fl', path: 'rotation' },
        { joint: 'wheel_fr', path: 'rotation' },
        { joint: 'wheel_rl', path: 'rotation' },
        { joint: 'wheel_rr', path: 'rotation' },
        { joint: 'banner_flag', path: 'rotation' },
      ],
    },
  },
}

function assertRiggedSiegeProp(glb: ParsedGlb, prop: WorldPropEntry): void {
  const spec = RIGGED_SIEGE_CONTRACTS[prop.id]
  if (!spec) return
  const skin = glb.doc.skins?.[0]
  if (!skin) throw new Error(`Rigged siege prop "${prop.id}" missing skin`)
  const nodes = glb.doc.nodes ?? []
  const parentOf = new Map<number, number>()
  for (let i = 0; i < nodes.length; i++) {
    for (const c of nodes[i]?.children ?? []) parentOf.set(c, i)
  }
  const jointIdxByName = new Map<string, number>()
  for (const ni of skin.joints) {
    const name = nodes[ni]?.name ?? ''
    jointIdxByName.set(name, ni)
  }
  for (const [bone, expectedParent] of Object.entries(spec.parents)) {
    const ni = jointIdxByName.get(bone)
    if (ni === undefined) {
      throw new Error(`Rigged siege prop "${prop.id}" missing required joint "${bone}"`)
    }
    if (expectedParent !== null) {
      const pIdx = parentOf.get(ni)
      const actualParent = pIdx !== undefined ? nodes[pIdx]?.name : null
      if (actualParent !== expectedParent) {
        throw new Error(
          `Rigged siege prop "${prop.id}" joint "${bone}" parent is "${actualParent}", expected "${expectedParent}"`,
        )
      }
    }
  }
  const anims = glb.doc.animations ?? []
  for (const [clipName, reqChecks] of Object.entries(spec.clips)) {
    const anim = anims.find((a) => a.name === clipName)
    if (!anim) {
      throw new Error(`Rigged siege prop "${prop.id}" missing required clip "${clipName}"`)
    }
    const channelsByKey = new Map<string, { times: number[]; vals: number[][] }>()
    const rawChannels: { node: number; path: string; times: number[]; vals: number[][] }[] = []
    for (const ch of anim.channels ?? []) {
      const targetNode = ch.target.node
      if (targetNode === undefined) continue
      const jName = nodes[targetNode]?.name
      if (!jName) continue
      const sampler = anim.samplers?.[ch.sampler]
      if (!sampler) continue
      const times = readAccessor(glb, sampler.input).map((r) => r[0]!)
      const vals = readAccessor(glb, sampler.output)
      channelsByKey.set(`${jName}:${ch.target.path}`, { times, vals })
      rawChannels.push({ node: targetNode, path: ch.target.path, times, vals })
    }

    // Evaluate full world hierarchy across playback timestamps for grounded wheel hubs & ramp direction
    const clipDuration = Math.max(0, ...rawChannels.map((c) => c.times[c.times.length - 1] ?? 0))
    const evalWorldPose = (t: number): Object3D[] => {
      const objs = nodes.map((n) => {
        const o = new Object3D()
        if (n.translation) o.position.fromArray(n.translation)
        if (n.rotation) o.quaternion.fromArray(n.rotation)
        if (n.scale) o.scale.fromArray(n.scale)
        return o
      })
      for (let i = 0; i < nodes.length; i++) {
        for (const c of nodes[i]?.children ?? []) objs[i]!.add(objs[c]!)
      }
      const rootObj = new Object3D()
      for (let i = 0; i < nodes.length; i++) if (!parentOf.has(i)) rootObj.add(objs[i]!)
      for (const ch of rawChannels) {
        if (ch.times.length === 0) continue
        let idx = 0
        while (idx + 1 < ch.times.length && ch.times[idx + 1]! < t) idx++
        const t0 = ch.times[idx]!
        const t1 = ch.times[Math.min(idx + 1, ch.times.length - 1)]!
        const alpha = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 0
        const v0 = ch.vals[idx]!
        const v1 = ch.vals[Math.min(idx + 1, ch.vals.length - 1)]!
        const obj = objs[ch.node]!
        if (ch.path === 'translation') {
          obj.position.set(
            v0[0]! + alpha * (v1[0]! - v0[0]!),
            v0[1]! + alpha * (v1[1]! - v0[1]!),
            v0[2]! + alpha * (v1[2]! - v0[2]!),
          )
        } else if (ch.path === 'rotation') {
          const q0 = new Quaternion(v0[0]!, v0[1]!, v0[2]!, v0[3]!).normalize()
          const q1 = new Quaternion(v1[0]!, v1[1]!, v1[2]!, v1[3]!).normalize()
          obj.quaternion.copy(q0).slerp(q1, alpha)
        } else if (ch.path === 'scale') {
          obj.scale.set(
            v0[0]! + alpha * (v1[0]! - v0[0]!),
            v0[1]! + alpha * (v1[1]! - v0[1]!),
            v0[2]! + alpha * (v1[2]! - v0[2]!),
          )
        }
      }
      rootObj.updateMatrixWorld(true)
      return objs
    }

    // Verify evaluated WORLD-space wheel hub height never bounces vertically in Drive (catches parent lifts too!)
    if (clipName === 'Drive' && spec.groundedWheels && clipDuration > 0) {
      const wheelSamples = 25
      const minY = new Map<string, number>()
      const maxY = new Map<string, number>()
      for (const wh of spec.groundedWheels) {
        minY.set(wh, Infinity)
        maxY.set(wh, -Infinity)
      }
      const wPos = new Vector3()
      for (let s = 0; s <= wheelSamples; s++) {
        const objs = evalWorldPose((s / wheelSamples) * clipDuration)
        for (const wh of spec.groundedWheels) {
          const ni = jointIdxByName.get(wh)!
          wPos.setFromMatrixPosition(objs[ni]!.matrixWorld)
          minY.set(wh, Math.min(minY.get(wh)!, wPos.y))
          maxY.set(wh, Math.max(maxY.get(wh)!, wPos.y))
        }
      }
      for (const wh of spec.groundedWheels) {
        const dy = maxY.get(wh)! - minY.get(wh)!
        if (dy > 0.001) {
          throw new Error(`Rigged siege prop "${prop.id}" Drive wheel "${wh}" world hub bounces vertically by ${dy.toFixed(4)} m`)
        }
      }
    }

    for (const check of reqChecks) {
      const entry = channelsByKey.get(`${check.joint}:${check.path}`)
      const vals = entry?.vals
      if (!vals || vals.length < 2) {
        throw new Error(
          `Rigged siege prop "${prop.id}" clip "${clipName}" missing ${check.path} channel on "${check.joint}"`,
        )
      }
      const first = vals[0]!
      let maxDelta = 0
      for (let k = 1; k < vals.length; k++) {
        const cur = vals[k]!
        for (let c = 0; c < first.length; c++) {
          const d = Math.abs((cur[c] ?? 0) - (first[c] ?? 0))
          if (d > maxDelta) maxDelta = d
        }
      }
      if (maxDelta <= 1e-4) {
        throw new Error(
          `Rigged siege prop "${prop.id}" clip "${clipName}" has no ${check.path} motion on "${check.joint}"`,
        )
      }
      if (check.minFinalAngleRad !== undefined && check.path === 'rotation') {
        const q0 = new Quaternion(first[0]!, first[1]!, first[2]!, first[3]!).normalize()
        const last = vals[vals.length - 1]!
        const q1 = new Quaternion(last[0]!, last[1]!, last[2]!, last[3]!).normalize()
        const dot = Math.min(1, Math.abs(q0.dot(q1)))
        const angle = 2 * Math.acos(dot)
        if (angle < check.minFinalAngleRad) {
          throw new Error(
            `Rigged siege prop "${prop.id}" clip "${clipName}" "${check.joint}" final rotation ${angle.toFixed(3)} rad < ${check.minFinalAngleRad} rad`,
          )
        }
        if (check.expectedFinalUpDir) {
          // Verify the evaluated world-space opening direction of the panel's upright +Y axis!
          const startObjs = evalWorldPose(0)
          const endObjs = evalWorldPose(clipDuration)
          const ni = jointIdxByName.get(check.joint)!
          const wq0 = new Quaternion().setFromRotationMatrix(startObjs[ni]!.matrixWorld)
          const wq1 = new Quaternion().setFromRotationMatrix(endObjs[ni]!.matrixWorld)
          const relWorld = wq1.clone().multiply(wq0.clone().invert())
          const finalUp = new Vector3(0, 1, 0).applyQuaternion(relWorld).normalize()
          const expDir = new Vector3(...check.expectedFinalUpDir).normalize()
          const align = finalUp.dot(expDir)
          if (align < 0.95) {
            throw new Error(
              `Rigged siege prop "${prop.id}" clip "${clipName}" "${check.joint}" opens toward (${finalUp.x.toFixed(2)}, ${finalUp.y.toFixed(2)}, ${finalUp.z.toFixed(2)}), expected (${expDir.x}, ${expDir.y}, ${expDir.z}) (dot=${align.toFixed(3)})`,
            )
          }
        }
      }
      if (check.requireScaleHide && check.path === 'scale') {
        // Ordered 3-axis projectile release handoff using absolute scale magnitude:
        // visible at start (>=0.95) -> all 3 axes hidden mid-clip (<=0.01) -> visible at reload (>=0.95)
        const startMin = Math.min(Math.abs(first[0]!), Math.abs(first[1]!), Math.abs(first[2]!))
        const last = vals[vals.length - 1]!
        const endMin = Math.min(Math.abs(last[0]!), Math.abs(last[1]!), Math.abs(last[2]!))
        let hasFullMidHide = false
        for (let k = 1; k < vals.length - 1; k++) {
          const cur = vals[k]!
          if (Math.max(Math.abs(cur[0]!), Math.abs(cur[1]!), Math.abs(cur[2]!)) <= 0.01) {
            hasFullMidHide = true
            break
          }
        }
        if (startMin < 0.95 || !hasFullMidHide || endMin < 0.95) {
          throw new Error(
            `Rigged siege prop "${prop.id}" clip "${clipName}" "${check.joint}" fails ordered 3-axis release handoff (startMin=${startMin.toFixed(3)}, midAllHidden=${hasFullMidHide}, endMin=${endMin.toFixed(3)})`,
          )
        }
      }
    }
  }
}

function assertEquippedBowStringContact(coreGlb: ParsedGlb, bowGlb: ParsedGlb): void {
  const bowNode = bowGlb.doc.nodes?.find((n) => n.name === 'held_recurve_bow')
  const bowMeshDef = bowNode?.mesh !== undefined ? bowGlb.doc.meshes?.[bowNode.mesh] : undefined
  const bowPrim = bowMeshDef?.primitives[0]
  if (!bowPrim) throw new Error('held_recurve_bow missing mesh primitive')
  const targetNames = (bowMeshDef?.extras as { targetNames?: string[] } | undefined)?.targetNames ?? []
  for (const req of ['Draw', 'NockX', 'NockY', 'NockZ']) {
    if (!targetNames.includes(req)) {
      throw new Error(`held_recurve_bow missing required morph target "${req}" (found: ${targetNames.join(', ')})`)
    }
  }
  const drawIdx = targetNames.indexOf('Draw')
  const bowBasePos = readAccessor(bowGlb, bowPrim.attributes.POSITION!)
  const drawDeltas = readAccessor(bowGlb, bowPrim.targets![drawIdx]!.POSITION!)
  const nockXIdx = targetNames.indexOf('NockX')
  const nockXDeltas = readAccessor(bowGlb, bowPrim.targets![nockXIdx]!.POSITION!)
  const nockVertIndices: number[] = []
  for (let i = 0; i < nockXDeltas.length; i++) {
    if (Math.abs(nockXDeltas[i]![0] ?? 0) > 0.5) nockVertIndices.push(i)
  }
  if (nockVertIndices.length < 4) {
    throw new Error(`held_recurve_bow has only ${nockVertIndices.length} movable center nock vertices (expected >= 4)`)
  }

  // Verify embedded glTF morph-weight animations match core-rig durations
  const bowAnims = bowGlb.doc.animations ?? []
  const coreNodes = coreGlb.doc.nodes ?? []
  const coreJoints = coreGlb.doc.skins?.[0]?.joints ?? []
  const invBinds = readAccessor(coreGlb, coreGlb.doc.skins![0]!.inverseBindMatrices!).map((m) => new Matrix4().fromArray(m))
  const bodyNode = coreNodes.find((n) => n.name === 'body_athletic')!
  const bodyPrim = coreGlb.doc.meshes![bodyNode.mesh!]!.primitives[0]!
  const bodyPos = readAccessor(coreGlb, bodyPrim.attributes.POSITION!)
  const bodyJnts = readAccessor(coreGlb, bodyPrim.attributes.JOINTS_0!)
  const bodyWgts = readAccessor(coreGlb, bodyPrim.attributes.WEIGHTS_0!)
  const jNameToIdx = new Map<string, number>()
  coreJoints.forEach((ni, ji) => jNameToIdx.set(coreNodes[ni]?.name ?? '', ji))
  const rHandJoints = new Set(
    ['hand_r', 'index_01_r', 'index_02_r', 'index_03_r', 'middle_01_r', 'middle_02_r', 'middle_03_r',
      'ring_01_r', 'ring_02_r', 'ring_03_r', 'thumb_01_r', 'thumb_02_r', 'thumb_03_r']
      .map((s) => jNameToIdx.get(s)!),
  )

  const evalBowWeight = (clipName: string, t: number): number => {
    const anim = bowAnims.find((a) => a.name === clipName)
    if (!anim) throw new Error(`held_recurve_bow missing embedded glTF animation "${clipName}"`)
    const ch = anim.channels?.find((c) => c.target.path === 'weights')
    if (!ch) throw new Error(`held_recurve_bow clip "${clipName}" missing weights channel`)
    const sampler = anim.samplers?.[ch.sampler]!
    const times = readAccessor(bowGlb, sampler.input).map((r) => r[0]!)
    const flatW = readAccessor(bowGlb, sampler.output).map((r) => r[0]!)
    const nT = targetNames.length
    let idx = 0
    while (idx + 1 < times.length && times[idx + 1]! < t) idx++
    const t0 = times[idx]!, t1 = times[Math.min(idx + 1, times.length - 1)]!
    const a = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 0
    const w0 = flatW[idx * nT + drawIdx]!
    const w1 = flatW[Math.min(idx + 1, times.length - 1) * nT + drawIdx]!
    return w0 + a * (w1 - w0)
  }

  for (const clipName of ['Bow_Draw_Hold', 'Bow_Shoot'] as const) {
    const cAnim = (coreGlb.doc.animations ?? []).find((a) => a.name === clipName)
    if (!cAnim) throw new Error(`core-rig.glb missing clip "${clipName}"`)
    const bAnim = bowAnims.find((a) => a.name === clipName)
    if (!bAnim) throw new Error(`held_recurve_bow missing clip "${clipName}"`)
    const cChannels = (cAnim.channels ?? []).map((ch) => {
      const s = cAnim.samplers![ch.sampler]!
      return { node: ch.target.node!, path: ch.target.path, times: readAccessor(coreGlb, s.input).map((r) => r[0]!), vals: readAccessor(coreGlb, s.output) }
    })
    const cDur = Math.max(...cChannels.map((c) => c.times[c.times.length - 1]!))
    const bTimes = readAccessor(bowGlb, bAnim.samplers![0]!.input).map((r) => r[0]!)
    const bDur = bTimes[bTimes.length - 1]!
    if (Math.abs(cDur - bDur) > 0.002) {
      throw new Error(`held_recurve_bow "${clipName}" duration ${bDur.toFixed(3)}s != core-rig ${cDur.toFixed(3)}s`)
    }

    const holdPhases = clipName === 'Bow_Draw_Hold' ? [0.0, 0.25, 0.5, 0.75] : [0.0, 0.09, 0.18]
    for (const ph of holdPhases) {
      const t = ph * cDur
      const objs = coreNodes.map((n) => {
        const o = new Object3D()
        o.name = n.name ?? ''
        if (n.translation) o.position.fromArray(n.translation)
        if (n.rotation) o.quaternion.fromArray(n.rotation)
        if (n.scale) o.scale.fromArray(n.scale)
        return o
      })
      const coreParentOf = new Set<number>()
      for (let i = 0; i < coreNodes.length; i++) {
        for (const c of coreNodes[i]?.children ?? []) {
          objs[i]!.add(objs[c]!)
          coreParentOf.add(c)
        }
      }
      const rootObj = new Object3D()
      for (let i = 0; i < coreNodes.length; i++) if (!coreParentOf.has(i)) rootObj.add(objs[i]!)
      for (const ch of cChannels) {
        let idx = 0
        while (idx + 1 < ch.times.length && ch.times[idx + 1]! < t) idx++
        const t0 = ch.times[idx]!, t1 = ch.times[Math.min(idx + 1, ch.times.length - 1)]!
        const a = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 0
        const v0 = ch.vals[idx]!, v1 = ch.vals[Math.min(idx + 1, ch.vals.length - 1)]!
        if (ch.path === 'translation') objs[ch.node]!.position.set(v0[0]! + a * (v1[0]! - v0[0]!), v0[1]! + a * (v1[1]! - v0[1]!), v0[2]! + a * (v1[2]! - v0[2]!))
        else if (ch.path === 'rotation') objs[ch.node]!.quaternion.set(v0[0]!, v0[1]!, v0[2]!, v0[3]!).normalize().slerp(new Quaternion(v1[0]!, v1[1]!, v1[2]!, v1[3]!).normalize(), a)
      }
      const handL = objs.find((o) => o.name === 'hand_l')!
      const sock = UAL1_RIG.heldSockets.hand_l
      const bowFrame = new Object3D()
      bowFrame.position.fromArray(sock.palmOffset)
      bowFrame.rotation.set(sock.rotationEuler[0], sock.rotationEuler[1], sock.rotationEuler[2], 'XYZ')
      handL.add(bowFrame)
      rootObj.updateMatrixWorld(true)

      const skinMats = coreJoints.map((ni, ji) => objs[ni]!.matrixWorld.clone().multiply(invBinds[ji]!))
      const rHandVerts: Vector3[] = []
      const tmp = new Vector3()
      for (let vi = 0; vi < bodyPos.length; vi++) {
        if (!rHandJoints.has(bodyJnts[vi]![0]!)) continue
        const p = bodyPos[vi]!
        const out = new Vector3()
        for (let k = 0; k < 4; k++) {
          const w = bodyWgts[vi]![k]!
          if (w > 1e-6) out.add(tmp.set(p[0]!, p[1]!, p[2]!).applyMatrix4(skinMats[bodyJnts[vi]![k]!]!).multiplyScalar(w))
        }
        rHandVerts.push(out)
      }

      const wDraw = evalBowWeight(clipName, t)
      let minDist = Infinity
      for (const vi of nockVertIndices) {
        const bp = bowBasePos[vi]!
        const dp = drawDeltas[vi]!
        const wNock = new Vector3(bp[0]! + wDraw * dp[0]!, bp[1]! + wDraw * dp[1]!, bp[2]! + wDraw * dp[2]!).applyMatrix4(bowFrame.matrixWorld)
        for (const hv of rHandVerts) {
          const d = wNock.distanceTo(hv)
          if (d < minDist) minDist = d
        }
      }
      if (minDist > 0.015) {
        throw new Error(
          `held_recurve_bow drawn string nock in "${clipName}" @ph=${ph.toFixed(2)} is ${(minDist * 1000).toFixed(1)} mm from draw hand (max 15.0 mm)`,
        )
      }
    }

    if (clipName === 'Bow_Shoot') {
      // Verify string snaps cleanly back to straight rest after release (ph = 0.50)
      const wRest = evalBowWeight('Bow_Shoot', 0.50 * cDur)
      if (Math.abs(wRest) > 0.01) {
        throw new Error(`held_recurve_bow "Bow_Shoot" post-release Draw weight is ${wRest.toFixed(3)} (expected ~0.0)`)
      }
    }
  }
}

function assertRigSkeleton(glb: ParsedGlb, fileLabel: string, rigId: RigId): void {
  const expected = RIG_SPECS[rigId].joints
  const skins = glb.doc.skins ?? []
  if (skins.length !== 1) throw new Error(`${fileLabel}: expected exactly 1 skin, found ${skins.length}`)
  const joints = skins[0]!.joints.map((idx) => glb.doc.nodes?.[idx]?.name ?? '')
  if (joints.length !== expected.length) {
    throw new Error(`${fileLabel} (${rigId}): expected ${expected.length} joints, found ${joints.length}`)
  }
  for (let i = 0; i < expected.length; i++) {
    if (joints[i] !== expected[i]) {
      throw new Error(`${fileLabel} (${rigId}): joint[${i}] is "${joints[i]}", expected "${expected[i]}"`)
    }
  }
}

interface BudgetPart {
  part: AvatarPartEntry
  triangles: number
  covers: string[]
  regions: [string, number][]
}

function assertComposedSlotBudget(parts: BudgetPart[], held: HeldItemEntry[]): void {
  const slots = ['body', 'headwear', 'hair', 'head', 'torso', 'legs', 'back']
  const options = slots.map((slot) => parts.filter((p) => p.part.slot === slot))
  const heldTriangles = ['hand_l', 'hand_r'].reduce(
    (sum, hand) => sum + Math.max(0, ...held.filter((h) => h.hand === hand).map((h) => h.triangles)), 0,
  )
  const chosen: BudgetPart[] = []
  let worst = 0
  let worstParts: string[] = []
  function visit(slot: number, covered: Set<string>, hideHair: boolean): void {
    if (slot === slots.length) {
      let total = heldTriangles
      for (const p of chosen) {
        total += p.triangles
        for (const [tag, triangles] of p.regions) if (covered.has(tag)) total -= triangles
      }
      if (total > worst) {
        worst = total
        worstParts = chosen.map((p) => p.part.id)
      }
      return
    }
    if (slots[slot] !== 'body') visit(slot + 1, covered, hideHair)
    if (hideHair && slots[slot] === 'hair') return
    for (const p of options[slot]!) {
      chosen.push(p)
      visit(slot + 1, new Set([...covered, ...p.covers]), hideHair || p.part.rules.hidesHair)
      chosen.pop()
    }
  }
  visit(0, new Set(), false)
  const limit = BUDGETS.mobilePolicy.maxTrianglesPerComposedAvatar
  if (worst > limit) throw new Error(`Composed slot mix exceeds ${limit}: ${worst} triangles (${worstParts.join(', ')})`)
  console.log(`Worst visible UAL1 slot mix with both hands: ${worst} / ${limit} triangles`)
}

async function main(): Promise<void> {
  const manifestPath = join(META_DIR, 'manifest.json')
  if (!existsSync(manifestPath)) throw new Error(`Missing build manifest: ${manifestPath}. Run npm run build first.`)
  const manifest = buildManifestSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')))
  const levelPaths = await verifyBuiltEnvironmentLevels(TOOL_ROOT)
  assertNoOrphanGlbs(manifest, levelPaths)
  for (const catalog of manifest.packs) assertPackColorAssignments(withConstructionKit(catalog))

  let totalModels = 0
  let totalParts = 0

  for (const pack of POLY_PACK_KEYS) {
    for (const leaf of leavesFor(pack)) {
      const licPath = join(STAGE_DIR, leaf.id, 'License.txt')
      if (!existsSync(licPath)) throw new Error(`Missing License.txt in ${leaf.id}`)
    }
  }

  const budgetParts: BudgetPart[] = []
  const allParts = manifest.packs.flatMap((p) => p.parts)
  const allHeld = manifest.packs.flatMap((p) => p.heldItems)

  for (const cat of manifest.packs) {
    const charLeafDir = join(STAGE_DIR, leavesFor(cat.pack).find((l) => l.kind === 'characters')!.id)
    if (cat.pack === 'core') {
      if (!cat.rigModelPath) throw new Error('core pack missing rigModelPath')
      const rigPath = join(charLeafDir, cat.rigModelPath)
      const glb = parseGlb(rigPath)
      assertRigSkeleton(glb, rigPath, 'ual1')
      const anims = new Set((glb.doc.animations ?? []).map((a) => a.name ?? ''))
      for (const reqClip of RIG_SPECS.ual1.clips) {
        if (!anims.has(reqClip)) throw new Error(`core-rig.glb missing required UAL1 clip "${reqClip}"`)
      }
      if ((glb.doc.materials?.length ?? 0) > 1) {
        throw new Error(`core-rig.glb has ${glb.doc.materials?.length} materials; S23 Ultra budget allows 1`)
      }
    }

    for (const creatureRig of cat.creatureRigs ?? []) {
      const rigPath = join(charLeafDir, creatureRig.rigModelPath)
      const glb = parseGlb(rigPath)
      assertRigSkeleton(glb, rigPath, creatureRig.rigId)
      const anims = new Set((glb.doc.animations ?? []).map((a) => a.name ?? ''))
      for (const reqClip of RIG_SPECS[creatureRig.rigId].clips) {
        if (!anims.has(reqClip)) {
          throw new Error(`${creatureRig.rigModelPath} missing required ${creatureRig.rigId} clip "${reqClip}"`)
        }
      }
      if ((glb.doc.materials?.length ?? 0) > 1) {
        throw new Error(`${creatureRig.rigModelPath} has ${glb.doc.materials?.length} materials; S23 Ultra budget allows 1`)
      }
    }

    const glbCache = new Map<string, ParsedGlb>()
    const loadCached = (leafKind: 'characters' | 'world', rel: string): ParsedGlb => {
      const leafDir = join(STAGE_DIR, leavesFor(cat.pack).find((l) => l.kind === leafKind)!.id)
      const full = join(leafDir, rel)
      let hit = glbCache.get(full)
      if (!hit) {
        hit = parseGlb(full)
        glbCache.set(full, hit)
      }
      return hit
    }

    for (const part of cat.parts) {
      totalParts++
      const rigId = part.rigId ?? 'ual1'
      const glb = loadCached(part.leaf, part.relativePath)
      assertRigSkeleton(glb, part.relativePath, rigId)
      assertFiniteWeightsAndPositions(glb, part.nodeName, true, RIG_SPECS[rigId].joints.length)
      assertNoSelfCover(glb, part.nodeName)
      assertCoveredRegionContinuity(glb, part)
      assertChestCollarCoverage(glb, part.nodeName)
      assertChestFrontAppliqueClearance(glb, part)
      assertMorphAndLayerContracts(glb, part)
      assertCreatureLegSides(glb, part.nodeName, rigId)
      assertShoulderSocketUniformity(glb, part)
      const failPart = (msg: string) => {
        if (process.env.VALIDATE_ALL === '1') console.error('PART STRUCT:', msg)
        else throw new Error(msg)
      }
      assertHingeJointRingProximity(glb, part, failPart)
      if (!part.ragdollColliders || Object.keys(part.ragdollColliders).length === 0) {
        throw new Error(`Part "${part.id}" is missing mesh-measured ragdollColliders`)
      }
      if (part.slot === 'body') {
        const expectedBodies = RAGDOLL_RIG_TEMPLATES[rigId].bodies.length
        const foundBodies = Object.keys(part.ragdollColliders).length
        if (foundBodies !== expectedBodies) {
          throw new Error(`Body part "${part.id}" (${rigId}) has ${foundBodies} ragdollColliders, expected ${expectedBodies}`)
        }
      }
      const node = glb.doc.nodes!.find((n) => n.name === part.nodeName)!
      const tris = nodeTriangleCount(glb, node)
      const budget = BUDGETS.classes[part.slot]
      if (tris > budget.maxTriangles) {
        throw new Error(`Part "${part.id}" has ${tris} tris > budget ${budget.maxTriangles}`)
      }
      if (rigId === 'ual1') {
        const extras = partExtrasSchema.parse(node.extras ?? {})
        const covers = extras.polyCovers ?? []
        if (part.rules.hidesLegsUpper) covers.push('legs_waist')
        if (part.rules.hidesHair) covers.push('hair')
        budgetParts.push({
          part, triangles: tris, covers,
          regions: Object.entries(extras.polyRegions ?? {}).map(([tag, [, count]]) => [tag, count / 3]),
        })
      }
    }

    for (const held of cat.heldItems) {
      totalModels++
      const glb = loadCached(held.leaf, held.relativePath)
      assertFiniteWeightsAndPositions(glb, held.nodeName, false, 0)
      assertHeldPalmClearance(glb, held)
      if (held.id === 'held_bandage_roll') {
        const hNode = glb.doc.nodes!.find((n) => n.name === held.nodeName)!
        const prim = glb.doc.meshes![hNode.mesh!]!.primitives[0]!
        const uvs = readAccessor(glb, prim.attributes.TEXCOORD_0!)
        for (const uv of uvs) {
          if (uv[0]! < 0.143) {
            throw new Error(`Held "${held.id}" assigns linen vertices to "skin" region (u=${uv[0]!.toFixed(3)}) — use cloth/accent region`)
          }
        }
      }
      if (held.id === 'held_recurve_bow') {
        const coreRigGlb = parseGlb(join(STAGE_DIR, 'run-chisel-core/3D/characters/core-rig.glb'))
        assertEquippedBowStringContact(coreRigGlb, glb)
      }
      const node = glb.doc.nodes!.find((n) => n.name === held.nodeName)!
      const tris = nodeTriangleCount(glb, node)
      if (tris > BUDGETS.classes.held.maxTriangles) {
        throw new Error(`Held "${held.id}" has ${tris} tris > budget ${BUDGETS.classes.held.maxTriangles}`)
      }
      const bytes = statSync(join(STAGE_DIR, leavesFor(cat.pack).find((l) => l.kind === held.leaf)!.id, held.relativePath)).size
      if (bytes > (BUDGETS.classes.held.maxBytes ?? Infinity)) {
        throw new Error(`Held "${held.id}" is ${bytes} bytes > budget`)
      }
    }

    for (const prop of cat.props) {
      totalModels++
      const glb = loadCached(prop.leaf, prop.relativePath)
      const isAnimated = Boolean(prop.clips && prop.clips.length > 0)
      const isDestructible = Boolean(prop.isDestructible)
      const isSkinned = isAnimated || isDestructible
      const jointCount = isSkinned ? (glb.doc.skins?.[0]?.joints.length ?? 0) : 0
      if (isSkinned && jointCount === 0) {
        throw new Error(`Skinned prop "${prop.id}" has no glTF skin`)
      }
      assertFiniteWeightsAndPositions(glb, prop.nodeName, isSkinned, jointCount)
      const node = glb.doc.nodes!.find((n) => n.name === prop.nodeName)!
      assertPropColors(glb, prop.nodeName, propPaletteFor(prop.pack, prop.id))
      assertPropScale(glb, prop)
      const leafDir = join(STAGE_DIR, leavesFor(cat.pack).find((l) => l.kind === prop.leaf)!.id)
      if (isDestructible) {
        assertDestructibleProp(glb, prop, leafDir)
      }
      assertRiggedSiegeProp(glb, prop)
      const tris = nodeTriangleCount(glb, node)
      const propBudget = propTierForBounds(prop.bounds.size)
      if (tris > propBudget.maxTriangles) {
        throw new Error(`Prop "${prop.id}" (${propBudget.tier} tier) has ${tris} tris > budget ${propBudget.maxTriangles}`)
      }
      const bytes = statSync(join(leafDir, prop.relativePath)).size
      if (bytes > propBudget.maxBytes) {
        throw new Error(`Prop "${prop.id}" (${propBudget.tier} tier) is ${bytes} bytes > budget ${propBudget.maxBytes}`)
      }
      if (isAnimated) {
        const animNames = new Set((glb.doc.animations ?? []).map((a) => a.name).filter((n): n is string => Boolean(n)))
        for (const clip of prop.clips!) {
          if (!animNames.has(clip)) {
            throw new Error(`Animated prop "${prop.id}" is missing clip "${clip}" in GLB`)
          }
        }
      }
      if (Math.abs(prop.bounds.min[1]) > 0.015) {
        throw new Error(`Prop "${prop.id}" not grounded on y=0 (min.y=${prop.bounds.min[1]})`)
      }
    }

    // Check composed avatar triangle budget INCLUDING held items and complete ragdoll metadata for every preset
    for (const preset of cat.presets) {
      const rigId = preset.rigId ?? 'ual1'
      if (!preset.ragdoll) {
        throw new Error(`Preset "${preset.id}" is missing ragdoll physics metadata`)
      }
      const expectedBodies = RAGDOLL_RIG_TEMPLATES[rigId].bodies.length
      if (preset.ragdoll.rigId !== rigId || preset.ragdoll.bodies.length !== expectedBodies) {
        throw new Error(
          `Preset "${preset.id}" ragdoll has ${preset.ragdoll.bodies.length} bodies (${preset.ragdoll.rigId}), expected ${expectedBodies} (${rigId})`,
        )
      }
      const seenBodies = new Set<string>()
      for (const body of preset.ragdoll.bodies) {
        if (body.parentBody && !seenBodies.has(body.parentBody)) {
          throw new Error(`Preset "${preset.id}" ragdoll body "${body.bone}" references unknown/out-of-order parent "${body.parentBody}"`)
        }
        seenBodies.add(body.bone)
      }

      const headwear = preset.headwear ? allParts.find((p) => p.id === preset.headwear) : undefined
      const hideHair = headwear?.rules.hidesHair ?? false
      const partIds = [
        preset.body,
        preset.head,
        hideHair ? null : preset.hair,
        preset.torso,
        preset.legs,
        preset.headwear,
        preset.back,
      ].filter((x): x is string => Boolean(x))
      let sum = partIds.reduce((acc, id) => {
        const found = allParts.find((p) => p.id === id)
        if (!found) throw new Error(`Preset "${preset.id}" references missing part "${id}"`)
        return acc + found.triangles
      }, 0)
      for (const heldId of [preset.heldRight, preset.heldLeft]) {
        if (!heldId) continue
        const found = allHeld.find((h) => h.id === heldId)
        if (!found) throw new Error(`Preset "${preset.id}" references missing held item "${heldId}"`)
        sum += found.triangles
      }
      if (sum > BUDGETS.mobilePolicy.maxTrianglesPerComposedAvatar) {
        throw new Error(
          `Preset "${preset.id}" composed triangles with held (${sum}) exceed S23 Ultra cap (${BUDGETS.mobilePolicy.maxTrianglesPerComposedAvatar})`,
        )
      }
    }
  }

  assertComposedSlotBudget(budgetParts, allHeld)

  // Geometry-accurate animation audits on creature clips and UAL1 presets
  const auditCache = new Map<string, Awaited<ReturnType<typeof import('../src/animationAudit').loadGlbHeadless>>>()
  const allPresets = manifest.packs.flatMap((p) => p.presets)
  const coreAthletic = allPresets.find(({ id }) => id === HUMAN_SCALE.referencePreset)
  if (!coreAthletic) throw new Error(`Missing adult reference preset ${HUMAN_SCALE.referencePreset}`)
  await assertAdultReferenceScale(coreAthletic, manifest.packs, auditCache)
  await assertHeldPresetClips(allPresets, auditCache)
  await assertHeldBodyCollisionFree(
    [...allPresets, ...heldComparisonPresets(manifest.packs, allPresets)],
    manifest.packs,
    auditCache,
  )
  await assertAnimatedShoulderSleeveIntegrity(allPresets, manifest.packs, auditCache)
  await assertGarmentLegClearance(allPresets, manifest.packs, auditCache)
  await assertNeckHeadAlignment(allPresets, manifest.packs, auditCache)
  const failAudit = (tag: string) => (msg: string) => {
    if (process.env.VALIDATE_ALL === '1') console.error(`${tag}:`, msg)
    else throw new Error(msg)
  }
  await assertJointRingPreservation(allPresets, manifest.packs, auditCache, failAudit('RING PRESERVE'))
  await assertConnectionSeamContainment(allPresets, manifest.packs, auditCache, failAudit('SEAM CONTAIN'))

  const GROUNDED_EVERY_FRAME_CLIPS = new Set([
    'Idle',
    'Walk',
    'Howl',
    'A_TPose',
    'Idle_Loop',
    'Walk_Loop',
    'Walk_Formal_Loop',
    'Sword_Idle',
    'Pistol_Idle_Loop',
    'Crouch_Idle_Loop',
    'Ranged_2H_Aiming',
    'Ranged_2H_Shooting',
    'Ranged_2H_Reload',
    'Idle_Shield_Loop',
    'Idle_TalkingPhone_Loop',
    'Idle_FoldArms_Loop',
    'Zombie_Idle_Loop',
  ])
  const cleanClipChecks: { presetId: string; clips?: string[] }[] = [
    { presetId: 'monster_dire_wolf' },
    { presetId: 'monster_warhorse' },
    { presetId: 'monster_giant_spider' },
    { presetId: 'monster_frost_eagle' },
    { presetId: 'monster_ember_drake' },
    { presetId: 'monster_tyrant_rex' },
    { presetId: 'monster_basilisk' },
    { presetId: 'monster_abyssal_shark' },
    {
      presetId: 'core_athletic',
      clips: [
        'A_TPose',
        'Idle_Loop',
        'Walk_Loop',
        'Jog_Fwd_Loop',
        'Crouch_Idle_Loop',
        'Sword_Idle',
        'Sword_Attack',
        'Spell_Simple_Idle_Loop',
        'Spell_Simple_Shoot',
        'Pistol_Idle_Loop',
        'Death01',
        'Consume',
        'Farm_Harvest',
        'Idle_Shield_Loop',
        'Idle_TalkingPhone_Loop',
        'LayToIdle',
        'Shield_OneShot',
        'Sword_Regular_A',
        'Sword_Regular_B',
        'TreeChopping_Loop',
        'Zombie_Idle_Loop',
        'Zombie_Walk_Fwd_Loop',
        'Ranged_2H_Aiming',
        'Ranged_2H_Reload',
        'Ranged_2H_Shoot',
        'Ranged_2H_Shooting',
        'Prone_Idle_Loop',
        'Prone_Crawl_Fwd',
        'Downed_Idle_Loop',
        'Drag_Ally_Loop',
        'Bow_Draw_Hold',
        'Bow_Shoot',
      ],
    },
    { presetId: 'medieval_knight', clips: ['A_TPose', 'Sword_Idle', 'Sword_Attack', 'Sword_Regular_A_Rec', 'Idle_Shield_Loop', 'Idle_Loop', 'Walk_Loop'] },
    { presetId: 'medieval_squire', clips: ['A_TPose', 'Sword_Idle', 'Sword_Attack', 'Jog_Fwd_Loop', 'Idle_Loop', 'Walk_Loop'] },
    { presetId: 'medieval_guard', clips: ['A_TPose', 'Sword_Idle', 'Idle_Shield_Loop', 'Idle_Loop', 'Walk_Loop'] },
    { presetId: 'ww2_rifleman', clips: ['A_TPose', 'Ranged_2H_Aiming', 'Ranged_2H_Shoot', 'Ranged_2H_Shooting', 'Ranged_2H_Reload', 'Pistol_Idle_Loop', 'Walk_Loop'] },
    { presetId: 'ww2_sapper', clips: ['A_TPose', 'Ranged_2H_Aiming', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    {
      presetId: 'ww2_officer',
      clips: [
        'A_TPose',
        'Pistol_Idle_Loop',
        'Pistol_Aim_Neutral',
        'Pistol_Aim_Up',
        'Pistol_Aim_Down',
        'Pistol_Shoot',
        'Pistol_Reload',
        'Walk_Loop',
        'Idle_Loop',
      ],
    },
    { presetId: 'sim_executive', clips: ['A_TPose', 'Walk_Formal_Loop', 'Idle_TalkingPhone_Loop', 'Idle_Loop'] },
    { presetId: 'sim_varsity', clips: ['A_TPose', 'Dance_Loop', 'Walk_Loop', 'Idle_Loop'] },
    { presetId: 'sim_student', clips: ['A_TPose', 'Jog_Fwd_Loop', 'Idle_TalkingPhone_Loop', 'Idle_Loop'] },
    { presetId: 'cyber_edgerunner', clips: ['A_TPose', 'Sword_Idle', 'Sword_Attack', 'Idle_Loop', 'Walk_Loop'] },
    { presetId: 'cyber_netrunner', clips: ['A_TPose', 'Idle_TalkingPhone_Loop', 'Jog_Fwd_Loop', 'Idle_Loop', 'Walk_Loop'] },
    { presetId: 'cyber_enforcer', clips: ['A_TPose', 'Pistol_Idle_Loop', 'Pistol_Shoot', 'Idle_Loop', 'Walk_Loop'] },
    { presetId: 'cyber_ronin', clips: ['A_TPose', 'Sword_Attack', 'Sword_Idle', 'Jog_Fwd_Loop', 'Idle_Loop'] },
    { presetId: 'monster_orc_warlord', clips: ['A_TPose', 'Sword_Attack', 'Idle_Shield_Loop', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_orc_raider', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_troll_brute', clips: ['A_TPose', 'Sword_Idle', 'Sword_Attack', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_goblin_sapper', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_goblin_swarmer', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_dark_elf_archer', clips: ['A_TPose', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_dark_elf_assassin', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_skeleton_warrior', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_lich_lord', clips: ['A_TPose', 'Idle_Shield_Loop', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_ogre_siege', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_kobold_sapper', clips: ['A_TPose', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_lizardman_phalanx', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
    { presetId: 'monster_demon_fiend', clips: ['A_TPose', 'Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'] },
  ]
  const STATIONARY_GROUNDED_CLIPS = new Set([
    'A_TPose',
    'Idle_Loop',
    'Sword_Idle',
    'Pistol_Idle_Loop',
    'Crouch_Idle_Loop',
    'Ranged_2H_Aiming',
    'Idle_Shield_Loop',
    'Idle_TalkingPhone_Loop',
    'Idle_FoldArms_Loop',
    'Zombie_Idle_Loop',
  ])
  for (const check of cleanClipChecks) {
    const preset = allPresets.find((p) => p.id === check.presetId)
    if (!preset) throw new Error(`Missing audit preset "${check.presetId}"`)
    const loaded = await loadPresetForAudit(preset, manifest.packs, STAGE_DIR, auditCache)
    const clips = check.clips ? loaded.clips.filter((c) => check.clips!.includes(c.name)) : loaded.clips
    const reports = auditRigClips(loaded.root, loaded.meshes, clips, {
      rigId: loaded.rigId,
      ragdoll: loaded.ragdoll,
      proportions: preset.proportions,
      sampleHz: 24,
    })
    for (const report of reports) {
      if (report.errors > 0 || (preset.id.startsWith('monster_') && (preset.rigId ?? 'ual1') === 'ual1' && report.warnings > 0)) {
        const msg = `Animation audit failed on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('CLIP ERROR:', msg)
        else throw new Error(msg)
      }
      const floorLimit = STATIONARY_GROUNDED_CLIPS.has(report.clip) ? -0.008 : -0.025
      if (report.minVertexY < floorLimit) {
        const msg = `Animation floor penetration on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('FLOOR PEN:', msg)
        else throw new Error(msg)
      }
      if (loaded.rigId !== 'aquatic' && GROUNDED_EVERY_FRAME_CLIPS.has(report.clip) && report.maxFrameMinY > 0.018) {
        const msg = `Animation floating above y=0 on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('FLOATING:', msg)
        else throw new Error(msg)
      }
      if (report.clip === 'Attack' && (report.minVertexY > 0.018 || Math.abs(report.endFrameMinY) > 0.025)) {
        const msg = `Attack clip not grounded on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('ATTACK FLOAT:', msg)
        else throw new Error(msg)
      }
      if (report.clip === 'Run' && report.minVertexY > 0.018) {
        const msg = `Run clip never touches y=0 on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('RUN FLOAT:', msg)
        else throw new Error(msg)
      }
      if ((report.clip === 'Death' || report.clip.startsWith('Death')) && Math.abs(report.endFrameMinY) > 0.025) {
        const msg = `Death clip end frame not grounded on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('DEATH END:', msg)
        else throw new Error(msg)
      }
    }
  }

  // Also audit creature and UAL1 animations under extreme parametric sliders.
  const extremeCreatureProportions = {
    height: 1.45,
    legRatio: 0.75,
    build: 0,
    shoulderWidth: 1.55,
    torsoBulk: 1.55,
    waistScale: 0.75,
    headScale: 1.4,
    limbThickness: 1.5,
    armLength: 1,
    bodyLength: 1.4,
  }
  for (const presetId of [
    'monster_dire_wolf',
    'monster_warhorse',
    'monster_giant_spider',
    'monster_frost_eagle',
    'monster_ember_drake',
    'monster_tyrant_rex',
    'monster_basilisk',
    'monster_abyssal_shark',
  ]) {
    const preset = allPresets.find((p) => p.id === presetId)!
    const loaded = await loadPresetForAudit(preset, manifest.packs, STAGE_DIR, auditCache)
    const reports = auditRigClips(loaded.root, loaded.meshes, loaded.clips, {
      rigId: loaded.rigId,
      ragdoll: loaded.ragdoll,
      proportions: extremeCreatureProportions,
      sampleHz: 12,
    })
    for (const report of reports) {
      if (report.errors > 0 || report.minVertexY < -0.04) {
        const msg = `Extreme proportion animation audit failed on ${preset.id} ${serializeReportSummary(report)}`
        if (process.env.VALIDATE_ALL === '1') console.error('EXTREME CREATURE:', msg)
        else throw new Error(msg)
      }
    }
  }

  const extremeUal1Proportions = {
    height: 1.45,
    legRatio: 0.75,
    build: 1,
    shoulderWidth: 1.55,
    torsoBulk: 1.55,
    waistScale: 0.75,
    headScale: 1.4,
    limbThickness: 1.5,
    armLength: 1.3,
    bodyLength: 1,
  }
  const coreLoaded = await loadPresetForAudit(coreAthletic, manifest.packs, STAGE_DIR, auditCache)
  const extremeUal1Reports = auditRigClips(
    coreLoaded.root,
    coreLoaded.meshes,
    coreLoaded.clips.filter((c) => ['Idle_Loop', 'Walk_Loop', 'Crouch_Idle_Loop', 'Death01'].includes(c.name)),
    {
      rigId: coreLoaded.rigId,
      ragdoll: coreLoaded.ragdoll,
      proportions: extremeUal1Proportions,
      sampleHz: 12,
    },
  )
  for (const report of extremeUal1Reports) {
    if (report.errors > 0 || report.minVertexY < -0.03) {
      const msg = `Extreme UAL1 proportion animation audit failed on core_athletic ${serializeReportSummary(report)}`
      if (process.env.VALIDATE_ALL === '1') console.error('EXTREME UAL1:', msg)
      else throw new Error(msg)
    }
  }

  console.log(`Validation passed: ${manifest.packs.length} packs, ${totalParts} avatar parts, ${totalModels} held/world models, ${allPresets.length} presets audited.`)
}

void main()
