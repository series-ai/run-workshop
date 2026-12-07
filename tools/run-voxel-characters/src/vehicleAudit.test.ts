import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Box3, Matrix4, Mesh, PropertyBinding, Quaternion, Vector3, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STAGE_DIR } from './paths'

interface XTri {
  x: number
  y0: number
  z0: number
  y1: number
  z1: number
  y2: number
  z2: number
}

interface SolidMesh {
  name: string
  node: Object3D
  box: Box3
  xTris: XTri[]
  insetSamples: Vector3[]
}

function collectVehicleGlbs(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectVehicleGlbs(full, out)
    } else if (entry.isFile() && entry.name.endsWith('.glb') && dir.endsWith('/vehicles')) {
      out.push(full)
    }
  }
  return out.sort()
}

/**
 * Extract axis-aligned ±X triangles and slightly inset surface sample points from a Mesh
 * in either world space (when `matrix` is provided) or mesh-local space (`matrix = null`).
 */
function buildSolid(mesh: Mesh, matrix: Matrix4 | null): SolidMesh {
  const geom = mesh.geometry
  const pos = geom.getAttribute('position')
  const index = geom.getIndex()
  const triCount = index ? index.count / 3 : pos.count / 3

  const xTris: XTri[] = []
  const box = new Box3()
  const insetSamples: Vector3[] = []
  const seenSamples = new Set<string>()

  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const ab = new Vector3()
  const ac = new Vector3()
  const normal = new Vector3()
  const center = new Vector3()

  for (let i = 0; i < triCount; i++) {
    const i0 = index ? index.getX(i * 3) : i * 3
    const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1
    const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    if (matrix) {
      a.applyMatrix4(matrix)
      b.applyMatrix4(matrix)
      c.applyMatrix4(matrix)
    }
    box.expandByPoint(a)
    box.expandByPoint(b)
    box.expandByPoint(c)

    ab.subVectors(b, a)
    ac.subVectors(c, a)
    normal.crossVectors(ab, ac)
    const area2 = normal.length()
    if (area2 < 1e-9) continue
    normal.divideScalar(area2)

    // For orthogonal voxel meshes, faces with |nx| > 0.99 carry the exact +X ray parity.
    if (Math.abs(normal.x) > 0.99) {
      xTris.push({
        x: (a.x + b.x + c.x) / 3,
        y0: a.y,
        z0: a.z,
        y1: b.y,
        z1: b.z,
        y2: c.y,
        z2: c.z,
      })
    }

    // Add face centroid inset by 5 mm along -normal so flush grazing (0 mm) does not count as penetration.
    center.copy(a).add(b).add(c).multiplyScalar(1 / 3).addScaledVector(normal, -0.005)
    const key = `${Math.round(center.x * 200)},${Math.round(center.y * 200)},${Math.round(center.z * 200)}`
    if (!seenSamples.has(key)) {
      seenSamples.add(key)
      insetSamples.push(center.clone())
    }
  }

  return { name: mesh.name || mesh.parent?.name || 'mesh', node: mesh, box, xTris, insetSamples }
}

/** Exact +X ray-casting parity test against a closed orthogonal voxel solid. */
function pointInsideSolid(p: Vector3, solid: SolidMesh): boolean {
  if (
    p.x < solid.box.min.x - 1e-4 ||
    p.x > solid.box.max.x + 1e-4 ||
    p.y < solid.box.min.y - 1e-4 ||
    p.y > solid.box.max.y + 1e-4 ||
    p.z < solid.box.min.z - 1e-4 ||
    p.z > solid.box.max.z + 1e-4
  ) {
    return false
  }
  // Irrational sub-millimetre jitter avoids hitting grid-aligned triangle edges/vertices.
  const py = p.y + 1.37e-5
  const pz = p.z + 2.71e-5
  let crossings = 0
  for (const t of solid.xTris) {
    if (t.x <= p.x) continue
    const v0y = t.y2 - t.y0
    const v0z = t.z2 - t.z0
    const v1y = t.y1 - t.y0
    const v1z = t.z1 - t.z0
    const v2y = py - t.y0
    const v2z = pz - t.z0
    const dot00 = v0y * v0y + v0z * v0z
    const dot01 = v0y * v1y + v0z * v1z
    const dot02 = v0y * v2y + v0z * v2z
    const dot11 = v1y * v1y + v1z * v1z
    const dot12 = v1y * v2y + v1z * v2z
    const denom = dot00 * dot11 - dot01 * dot01
    if (Math.abs(denom) < 1e-12) continue
    const u = (dot11 * dot02 - dot01 * dot12) / denom
    const v = (dot00 * dot12 - dot01 * dot02) / denom
    if (u >= 0 && v >= 0 && u + v <= 1) crossings++
  }
  return (crossings & 1) === 1
}

function isWheelSpinNode(name: string): boolean {
  return name.endsWith('_spin') && !name.startsWith('propeller_')
}

function findAncestor(node: Object3D, predicate: (obj: Object3D) => boolean): Object3D | null {
  let cur: Object3D | null = node.parent
  while (cur) {
    if (predicate(cur)) return cur
    cur = cur.parent
  }
  return null
}

const VEHICLE_FILES = collectVehicleGlbs(STAGE_DIR)

describe.skipIf(VEHICLE_FILES.length === 0)('staged vehicle wheel drivability & animated part hierarchy audit', () => {
  it('audits every staged vehicle GLB for round centered wheels, grounding, zero spin/steer collisions, and separated animated parts', async () => {
    expect(VEHICLE_FILES.length).toBeGreaterThanOrEqual(40)
    const loader = new GLTFLoader()
    const failures: string[] = []

    for (const filePath of VEHICLE_FILES) {
      const label = relative(STAGE_DIR, filePath)
      const bytes = Uint8Array.from(readFileSync(filePath))
      const { scene, animations } = await loader.parseAsync(bytes.buffer, '')
      scene.updateMatrixWorld(true)

      const root = scene.getObjectByName('vehicle_root') ?? scene
      const clipTargets = new Map<string, Set<string>>()
      const steerClipQuats = new Map<string, Quaternion[]>()
      for (const clip of animations) {
        const targets = new Set<string>()
        for (const track of clip.tracks) {
          const parsed = PropertyBinding.parseTrackName(track.name)
          targets.add(parsed.nodeName)
          if (clip.name === 'Steer' && parsed.propertyName === 'quaternion') {
            const quats: Quaternion[] = []
            for (let i = 0; i + 3 < track.values.length; i += 4) {
              const q = new Quaternion(
                track.values[i]!,
                track.values[i + 1]!,
                track.values[i + 2]!,
                track.values[i + 3]!,
              ).normalize()
              if (!quats.some((prev) => prev.angleTo(q) < 1e-3)) quats.push(q)
            }
            steerClipQuats.set(parsed.nodeName, quats)
          }
        }
        clipTargets.set(clip.name, targets)
      }

      const allTargetedNodes = new Set<string>()
      for (const set of clipTargets.values()) {
        for (const name of set) allTargetedNodes.add(name)
      }

      const wheelNodes: Object3D[] = []
      const gearHinges: Object3D[] = []
      const steerNodes: Object3D[] = []
      let turretNode: Object3D | null = null

      root.traverse((obj) => {
        if (isWheelSpinNode(obj.name)) wheelNodes.push(obj)
        if (/^gear_\d+_hinge$/.test(obj.name)) gearHinges.push(obj)
        if (obj.name.endsWith('_steer')) steerNodes.push(obj)
        if (obj.name === 'turret_yaw') turretNode = obj
      })

      // 1. Aircraft landing-gear wheel separation & Taxi clip
      if (gearHinges.length > 0) {
        const taxiTargets = clipTargets.get('Taxi')
        if (!taxiTargets) {
          failures.push(`${label}: aircraft with landing gear is missing a "Taxi" wheel-spin clip`)
        }
        for (const hinge of gearHinges) {
          const wheelChild = hinge.children.find((child) => isWheelSpinNode(child.name))
          if (!wheelChild) {
            failures.push(`${label}: landing gear "${hinge.name}" has no separate *_wheel_spin child node`)
          } else if (taxiTargets && !taxiTargets.has(wheelChild.name)) {
            failures.push(`${label}: Taxi clip does not animate "${wheelChild.name}"`)
          }
        }
      }

      // 2. Turret barrel separation
      if (turretNode) {
        const barrel = (turretNode as Object3D).getObjectByName('barrel_pitch')
        if (!barrel) {
          failures.push(`${label}: turret_yaw is missing a separate child barrel_pitch node`)
        } else if (!allTargetedNodes.has('barrel_pitch')) {
          failures.push(`${label}: barrel_pitch is not animated by any clip`)
        }
      }

      // 3. Steer pivot hierarchy
      for (const steer of steerNodes) {
        const steerClip = clipTargets.get('Steer')
        if (!steerClip?.has(steer.name)) {
          failures.push(`${label}: steer pivot "${steer.name}" is not targeted by Steer clip`)
        }
        if (!steer.children.some((c) => isWheelSpinNode(c.name))) {
          failures.push(`${label}: steer pivot "${steer.name}" has no wheel _spin child`)
        }
      }

      if (wheelNodes.length === 0) continue

      // Collect static body solids (exclude wheels, tracks, and lamps/lenses).
      const wheelNodeSet = new Set(wheelNodes)
      const staticSolids: SolidMesh[] = []
      const rootChassisMeshes: Mesh[] = []

      root.traverse((obj) => {
        if (!(obj instanceof Mesh)) return
        if (wheelNodeSet.has(obj) || findAncestor(obj, (a) => wheelNodeSet.has(a))) return
        const lower = `${obj.name} ${obj.parent?.name ?? ''}`.toLowerCase()
        if (lower.includes('track') || lower.includes('lens') || lower.includes('light')) return
        staticSolids.push(buildSolid(obj, obj.matrixWorld))
        if (obj.parent === root || obj.parent?.name === 'vehicle_travel') {
          rootChassisMeshes.push(obj)
        }
      })

      const hasRoadwheels = wheelNodes.some((w) => w.name.includes('roadwheel'))
      const hasGearWheels = wheelNodes.some((w) => w.name.includes('gear_'))

      // 4. Chassis ground clearance on wheeled non-tracked, non-aircraft vehicles
      if (!hasRoadwheels && !hasGearWheels && rootChassisMeshes.length > 0) {
        let minChassisY = Infinity
        for (const mesh of rootChassisMeshes) {
          mesh.geometry.computeBoundingBox()
          const b = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld)
          if (b.min.y < minChassisY) minChassisY = b.min.y
        }
        if (minChassisY < 0.03) {
          failures.push(`${label}: chassis drags too close to ground (minY=${minChassisY.toFixed(3)} m < 0.030 m)`)
        }
      }

      // 5. Per-wheel roundness, centering, grounding, clip targeting, and spin/steer collision checks
      const spinAngles = [0, 15, 30, 45, 60, 75].map((d) => (d * Math.PI) / 180)
      const steerClipTargets = clipTargets.get('Steer') ?? new Set<string>()

      for (const wheelNode of wheelNodes) {
        if (!allTargetedNodes.has(wheelNode.name)) {
          failures.push(`${label}: wheel "${wheelNode.name}" is not animated by any clip`)
        }

        const wheelMeshes: Mesh[] = []
        wheelNode.traverse((child) => {
          if (child instanceof Mesh) wheelMeshes.push(child)
        })
        if (wheelMeshes.length === 0) {
          failures.push(`${label}: wheel "${wheelNode.name}" has no mesh geometry`)
          continue
        }

        // Compute wheel geometry in wheelNode local space.
        const invWheelWorld = wheelNode.matrixWorld.clone().invert()
        const localBox = new Box3()
        let maxYZRadius = 0
        const wheelLocalSolids: SolidMesh[] = []
        const pt = new Vector3()

        for (const mesh of wheelMeshes) {
          const relMat = invWheelWorld.clone().multiply(mesh.matrixWorld)
          wheelLocalSolids.push(buildSolid(mesh, relMat))
          const pos = mesh.geometry.getAttribute('position')
          for (let i = 0; i < pos.count; i++) {
            pt.fromBufferAttribute(pos, i).applyMatrix4(relMat)
            localBox.expandByPoint(pt)
            const r = Math.hypot(pt.y, pt.z)
            if (r > maxYZRadius) maxYZRadius = r
          }
        }

        const dy = localBox.max.y - localBox.min.y
        const dz = localBox.max.z - localBox.min.z
        const cy = (localBox.min.y + localBox.max.y) / 2
        const cz = (localBox.min.z + localBox.max.z) / 2
        const cornerR = Math.hypot(dy / 2, dz / 2)

        if (Math.abs(dy - dz) > 0.015) {
          failures.push(`${label}: wheel "${wheelNode.name}" is non-circular (dy=${dy.toFixed(3)}, dz=${dz.toFixed(3)})`)
        }
        if (maxYZRadius >= cornerR - 0.012) {
          failures.push(
            `${label}: wheel "${wheelNode.name}" is an un-chamfered square block (maxR=${maxYZRadius.toFixed(3)} vs cornerR=${cornerR.toFixed(3)})`,
          )
        }
        if (Math.abs(cy) > 0.015 || Math.abs(cz) > 0.015) {
          failures.push(
            `${label}: wheel "${wheelNode.name}" pivot is off-center (cy=${cy.toFixed(3)}, cz=${cz.toFixed(3)})`,
          )
        }

        const worldBox = new Box3().setFromObject(wheelNode)
        const isRoadwheel = wheelNode.name.includes('roadwheel')
        if (isRoadwheel) {
          if (worldBox.min.y < 0.06 || worldBox.min.y > 0.14) {
            failures.push(
              `${label}: tracked roadwheel "${wheelNode.name}" minY=${worldBox.min.y.toFixed(3)} m outside [0.06, 0.14]`,
            )
          }
        } else if (worldBox.min.y < -0.015 || worldBox.min.y > 0.025) {
          failures.push(
            `${label}: wheel "${wheelNode.name}" is not grounded (minY=${worldBox.min.y.toFixed(3)} m)`,
          )
        }

        // Determine if this wheel is steered by a parent pivot (e.g., *_steer or front_axle_yaw),
        // and test every unique keyframe orientation authored in the Steer clip (e.g. ±27° knuckle, ±24° fork, ±22° wagon).
        const steerParent = findAncestor(wheelNode, (a) => steerClipTargets.has(a.name))
        const restWheelQuat = wheelNode.quaternion.clone()
        const restSteerQuat = steerParent ? steerParent.quaternion.clone() : null
        const steerPoses: Quaternion[] =
          steerParent && restSteerQuat
            ? (steerClipQuats.get(steerParent.name)?.length ? steerClipQuats.get(steerParent.name)! : [restSteerQuat])
            : [new Quaternion()]

        const spinAxis = new Vector3(1, 0, 0)
        const qSpin = new Quaternion()
        const worldSample = new Vector3()
        const localStaticPt = new Vector3()
        const invMat = new Matrix4()

        let hitFound: string | null = null
        for (const steerQuat of steerPoses) {
          if (hitFound) break
          const steerDeg = steerParent && restSteerQuat ? Math.round((steerQuat.angleTo(restSteerQuat) * 180) / Math.PI) : 0
          const isRestSteer = steerDeg === 0
          if (steerParent) {
            steerParent.quaternion.copy(steerQuat)
          }
          for (const spinRad of spinAngles) {
            if (hitFound) break
            qSpin.setFromAxisAngle(spinAxis, spinRad)
            wheelNode.quaternion.copy(restWheelQuat).multiply(qSpin)
            root.updateMatrixWorld(true)
            invMat.copy(wheelNode.matrixWorld).invert()

            // Test wheel inset samples inside static body solids.
            // Meshes belonging to steerParent co-rotate with the wheel during steering, so test them at rest steer only.
            for (const wSolid of wheelLocalSolids) {
              for (const sample of wSolid.insetSamples) {
                worldSample.copy(sample).applyMatrix4(wheelNode.matrixWorld)
                for (const sSolid of staticSolids) {
                  if (
                    !isRestSteer &&
                    steerParent &&
                    (sSolid.node === steerParent || findAncestor(sSolid.node, (a) => a === steerParent))
                  ) {
                    continue
                  }
                  if (pointInsideSolid(worldSample, sSolid)) {
                    hitFound = `wheel "${wheelNode.name}" penetrates "${sSolid.name}" at steer=${steerDeg}° spin=${Math.round((spinRad * 180) / Math.PI)}°`
                    break
                  }
                }
                if (hitFound) break
              }
              if (hitFound) break
            }
            if (hitFound) break

            // Symmetric check: test static body inset samples inside rotated wheel solid (catches axles/struts piercing tire).
            for (const sSolid of staticSolids) {
              if (
                !isRestSteer &&
                steerParent &&
                (sSolid.node === steerParent || findAncestor(sSolid.node, (a) => a === steerParent))
              ) {
                continue
              }
              for (const sample of sSolid.insetSamples) {
                localStaticPt.copy(sample).applyMatrix4(invMat)
                for (const wSolid of wheelLocalSolids) {
                  if (pointInsideSolid(localStaticPt, wSolid)) {
                    hitFound = `"${sSolid.name}" penetrates wheel "${wheelNode.name}" at steer=${steerDeg}° spin=${Math.round((spinRad * 180) / Math.PI)}°`
                    break
                  }
                }
                if (hitFound) break
              }
              if (hitFound) break
            }
          }
        }

        wheelNode.quaternion.copy(restWheelQuat)
        if (steerParent && restSteerQuat) steerParent.quaternion.copy(restSteerQuat)
        root.updateMatrixWorld(true)

        if (hitFound) failures.push(`${label}: ${hitFound}`)
      }
    }

    expect(failures, failures.join('\n')).toEqual([])
  }, 30_000)
})
