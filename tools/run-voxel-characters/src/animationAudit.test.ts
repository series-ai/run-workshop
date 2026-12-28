import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AnimationClip,
  AnimationMixer,
  Euler,
  LoopOnce,
  Matrix4,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
  type Bone,
} from 'three'
import { type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { packCatalogSchema, type CharacterPreset, type PackCatalog } from '../contracts/catalog'
import { UAL1_RIG } from '../contracts/rig'
import { auditRigClips, jointSurfacesIntersect, loadPresetForAudit, mergeSkinnedGeometriesForAudit } from './animationAudit'
import { auditClipMotion } from './creatureAudit'
import { META_DIR, STAGE_DIR } from './paths'

const MANIFEST_PATH = join(META_DIR, 'manifest.json')
const HAS_BUILT_MANIFEST = existsSync(MANIFEST_PATH)

function loadBuiltPacks(): PackCatalog[] {
  const raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as { packs: unknown[] }
  return raw.packs.map((p) => packCatalogSchema.parse(p))
}

function findPreset(packs: PackCatalog[], id: string): CharacterPreset {
  for (const pack of packs) {
    const hit = pack.presets.find((p) => p.id === id)
    if (hit) return hit
  }
  throw new Error(`Missing preset "${id}"`)
}

/** Rotate a bone cleanly around a world-space axis from its rest orientation. */
function localQuatFromWorldDelta(bone: Bone, worldAxis: Vector3, angleRad: number): Quaternion {
  const worldQ = bone.getWorldQuaternion(new Quaternion())
  const parentWorldQ = bone.parent ? bone.parent.getWorldQuaternion(new Quaternion()) : new Quaternion()
  const deltaWorld = new Quaternion().setFromAxisAngle(worldAxis.clone().normalize(), angleRad)
  const targetWorld = deltaWorld.multiply(worldQ)
  return parentWorldQ.invert().multiply(targetWorld).normalize()
}

describe.skipIf(!HAS_BUILT_MANIFEST)('geometry-accurate animation audit engine', () => {
  const cache = new Map<string, GLTF>()

  it('keeps the Runner shoe connected in the kneeling repair clip', async () => {
    const packs = loadBuiltPacks()
    const runner = findPreset(packs, 'core_runner')
    const { root, meshes, clips, ragdoll } = await loadPresetForAudit(runner, packs, STAGE_DIR, cache)
    const rig = clone(root)
    const merged = mergeSkinnedGeometriesForAudit(meshes, runner.body, 0, runner.head ?? null)
    const mesh = new SkinnedMesh(merged.geometry, merged.material)
    const bones = merged.skeleton.bones.map((bone) => rig.getObjectByName(bone.name) as Bone)
    mesh.bind(new Skeleton(bones, merged.skeleton.boneInverses), new Matrix4())
    rig.add(mesh)
    const clip = clips.find((entry) => entry.name === 'Fixing_Kneeling')!
    const [motion] = auditClipMotion(rig, mesh, [clip], 1, 24).clips
    const [report] = auditRigClips(root, meshes, [clip], {
      rigId: 'ual1',
      ragdoll,
      proportions: runner.proportions,
      sampleHz: 24,
    })
    expect(report!.minVertexY).toBeGreaterThan(-0.04)
    expect(motion!.gap, motion!.gapPair).toBeLessThan(0.015)
    for (const time of [4.44, 4.4408, 4.451]) {
      expect(jointSurfacesIntersect(root, meshes, clip, time, ['foot_r', 'calf_r'], runner.proportions, 'ual1'),
        `Runner right ankle at ${time}s`).toBe(true)
    }
  })

  it('sets the Shepherd paws under the sides of the chest and hips in the bind pose', async () => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, 'creature_k9_gsd')
    const { root } = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    for (const [leftName, rightName] of [['pawL', 'pawR'], ['hind_pawL', 'hind_pawR']] as const) {
      const left = root.getObjectByName(leftName)!.getWorldPosition(new Vector3())
      const right = root.getObjectByName(rightName)!.getWorldPosition(new Vector3())
      expect(Math.abs(left.z - right.z)).toBeGreaterThan(0.20)
    }
  })

  it.each(['walk', 'trot', 'run'])('keeps a narrow hind-paw stance in the Shepherd %s', async (name) => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, 'creature_k9_gsd')
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const clip = loaded.clips.find((entry) => entry.name === name)!
    const root = clone(loaded.root)
    const left = root.getObjectByName('hind_pawL')!
    const right = root.getObjectByName('hind_pawR')!
    const mixer = new AnimationMixer(root)
    mixer.clipAction(clip).play()
    for (let i = 0; i < 60; i++) {
      mixer.setTime(i * clip.duration / 60)
      const width = Math.abs(left.getWorldPosition(new Vector3()).z - right.getWorldPosition(new Vector3()).z)
      expect(width).toBeLessThan(0.24)
    }
  })

  it.each(['creature_k9_gsd', 'apoc_infected_hound'])('keeps %s grounded and its legs clear in trot', async (id) => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, id)
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const clip = loaded.clips.find((entry) => entry.name === 'trot')!
    const [report] = auditRigClips(loaded.root, loaded.meshes, [clip], {
      rigId: loaded.rigId,
      ragdoll: loaded.ragdoll,
      proportions: preset.proportions,
      sampleHz: 240,
    })
    const front = /^(upperarm|forearm|wrist|paw)\./
    const rear = /^(thigh|shin|hock|hind_paw)\./
    const crossing = report!.findings.filter((finding) => finding.kind === 'self_collision' &&
      finding.pair.some((bone) => front.test(bone)) &&
      finding.pair.some((bone) => rear.test(bone)))
    expect(report!.minVertexY).toBeGreaterThan(-0.025)
    expect(report!.airborneSamples / report!.samples).toBeLessThan(0.46)
    expect(crossing).toEqual([])
  })

  it.each(['creature_k9_gsd', 'apoc_infected_hound'])('keeps %s grounded with clear legs in walk and run', async (id) => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, id)
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const reports = auditRigClips(loaded.root, loaded.meshes,
      loaded.clips.filter((clip) => clip.name === 'walk' || clip.name === 'run'), {
        rigId: loaded.rigId, ragdoll: loaded.ragdoll, proportions: preset.proportions, sampleHz: 240,
      })
    expect(reports).toHaveLength(2)
    const front = /^(upperarm|forearm|wrist|paw)[.]/
    const rear = /^(thigh|shin|hock|hind_paw)[.]/
    for (const report of reports) {
      expect(report.minVertexY, report.clip).toBeGreaterThan(-0.025)
      expect(report.findings.filter((finding) => finding.kind === 'self_collision' &&
        finding.pair.some((bone) => front.test(bone)) &&
        finding.pair.some((bone) => rear.test(bone))), report.clip).toEqual([])
    }
  })

  it.each(['core_rookie', 'core_veteran'])('keeps the thighs clear of the torso when %s crouches', async (id) => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, id)
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const clip = loaded.clips.find((entry) => entry.name === 'Crouch_Idle_Loop')!
    const [report] = auditRigClips(loaded.root, loaded.meshes, [clip], {
      rigId: loaded.rigId, ragdoll: loaded.ragdoll, proportions: preset.proportions, sampleHz: 240,
    })
    expect(report!.findings.filter((finding) => finding.kind === 'self_collision' &&
      finding.pair.includes('spine_03') && finding.pair.some((bone) => bone.startsWith('thigh_')))).toEqual([])
    expect(report!.minVertexY).toBeGreaterThan(-0.025)
    for (const time of [0.221, 0.345, 0.591, 0.778]) {
      for (const thigh of ['thigh_l', 'thigh_r']) {
        expect(jointSurfacesIntersect(loaded.root, loaded.meshes, clip, time,
          ['spine_02', thigh], preset.proportions, 'ual1'), `${thigh} at ${time}s`).toBe(false)
      }
    }
  })

  it('places the Pug paws toward the sides of the chest and hips', async () => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, 'creature_chonky_pug')
    const { root } = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    for (const [leftName, rightName, width] of [['handL', 'handR', 0.22], ['footL', 'footR', 0.20]] as const) {
      const left = root.getObjectByName(leftName)!.getWorldPosition(new Vector3())
      const right = root.getObjectByName(rightName)!.getWorldPosition(new Vector3())
      expect(Math.abs(left.x - right.x)).toBeGreaterThan(width)
    }
  })

  it('keeps cat paw rotations on the same timeline as the wrists and hocks in run', async () => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, 'creature_ginger_cat')
    const { clips } = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const clip = clips.find((entry) => entry.name === 'run')!
    for (const [paw, parent] of [['paw', 'wrist'], ['hind_paw', 'hock']]) {
      for (const side of ['L', 'R']) {
        const pawTrack = clip.tracks.find((track) => track.name === `${paw}${side}.quaternion`)!
        const parentTrack = clip.tracks.find((track) => track.name === `${parent}${side}.quaternion`)!
        expect(pawTrack.times, pawTrack.name).toEqual(parentTrack.times)
      }
    }
  })

  it.each([
    { id: 'creature_chonky_pug', names: ['walk', 'trot', 'run', 'gallop'], front: /^(upperarm|forearm|hand)[.]/, hind: /^(thigh|shin|foot)[.]/ },
    { id: 'creature_ginger_cat', names: ['run'], front: /^(upperarm|forearm|wrist|paw)[.]/, hind: /^(thigh|shin|hock|hind_paw)[.]/ },
    { id: 'creature_timber_wolf', names: ['AnimalArmature|Gallop'], front: /^Front/, hind: /^Back(Leg|UpperLeg|LowerLeg|Shoulder)/ },
  ].flatMap(({ names, ...check }) => names.map((name) => ({ ...check, name }))))(
    'keeps $id clear in $name', async ({ id, name, front, hind }) => {
      const packs = loadBuiltPacks()
      const preset = findPreset(packs, id)
      const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
      const clip = loaded.clips.find((entry) => entry.name === name)!
      const [report] = auditRigClips(loaded.root, loaded.meshes, [clip], {
        rigId: loaded.rigId, ragdoll: loaded.ragdoll, proportions: preset.proportions, sampleHz: 240,
      })
      expect(report!.findings.filter((finding) => finding.kind === 'self_collision' &&
        finding.pair.some((bone) => front.test(bone)) &&
        finding.pair.some((bone) => hind.test(bone)))).toEqual([])
      expect(report!.minVertexY).toBeGreaterThan(-0.025)
    },
  )

  it.each([
    ['creature_chestnut_horse', ['Trot'], -0.018, 0],
    ['creature_guard_hound', ['Walk', 'Run'], -0.018, 0.008],
  ] as const)('keeps %s in contact with the floor', async (id, names, minimum, maximum) => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, id)
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const reports = auditRigClips(loaded.root, loaded.meshes,
      loaded.clips.filter((clip) => names.some((name) => name === clip.name)), {
        rigId: loaded.rigId, ragdoll: loaded.ragdoll, proportions: preset.proportions, sampleHz: 240,
      })
    expect(reports).toHaveLength(names.length)
    for (const report of reports) {
      expect(report.minVertexY, report.clip).toBeGreaterThan(minimum)
      expect(report.minVertexY, report.clip).toBeLessThan(maximum)
      if (id === 'creature_guard_hound') {
        expect(report.airborneSamples / report.samples, report.clip).toBeLessThan(report.clip === 'Walk' ? 0.1 : 0.8)
      }
    }
  })

  it.each(['Walk', 'Run'])('keeps the horse %s continuous across its loop seam', async (name) => {
    const packs = loadBuiltPacks()
    const preset = findPreset(packs, 'creature_chestnut_horse')
    const loaded = await loadPresetForAudit(preset, packs, STAGE_DIR, cache)
    const clip = loaded.clips.find((entry) => entry.name === name)!
    const [report] = auditRigClips(loaded.root, loaded.meshes, [clip], {
      rigId: loaded.rigId,
      ragdoll: loaded.ragdoll,
      proportions: preset.proportions,
      sampleHz: 48,
    })
    expect(report!.findings.filter((finding) => finding.kind === 'loop_seam_break')).toEqual([])
    expect(Math.max(...clip.tracks.map((track) => track.times[0]!))).toBe(0)
    const mixer = new AnimationMixer(loaded.root)
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play()
    const hooves = ['front_leg_foot_r', 'front_leg_foot_l', 'back_leg_toe_r', 'back_leg_toe_l']
      .map((bone) => loaded.root.getObjectByName(bone)!)
    const frame = 1 / 60
    const [start, next, previous, end] = [0, frame, clip.duration - frame, clip.duration - 1e-7].map((time) => {
      action.time = time
      mixer.update(0)
      return hooves.map((hoof) => hoof.getWorldPosition(new Vector3()))
    })
    hooves.forEach((hoof, index) => {
      const before = end![index]!.clone().sub(previous![index]!).divideScalar(frame)
      const after = next![index]!.clone().sub(start![index]!).divideScalar(frame)
      expect(before.distanceTo(after), `${hoof.name} velocity change at wrap`).toBeLessThan(1)
    })
    mixer.stopAllAction()
  })

  it('detects synthetic bad animations: arm-through-torso, arm-through-arm, floor plunge, loop seam break, and velocity pop', async () => {
    const packs = loadBuiltPacks()
    const athletic = findPreset(packs, 'core_rookie')
    const loaded = await loadPresetForAudit(athletic, packs, STAGE_DIR, cache)
    loaded.root.updateMatrixWorld(true)

    const boneByName = new Map<string, Bone>()
    loaded.root.traverse((obj) => {
      if ((obj as Bone).isBone) boneByName.set(obj.name, obj as Bone)
    })

    const pelvis = boneByName.get('pelvis')!
    const upperarmL = boneByName.get('upperarm_l')!
    const upperarmR = boneByName.get('upperarm_r')!
    const lowerarmL = boneByName.get('lowerarm_l')!
    const lowerarmR = boneByName.get('lowerarm_r')!

    // Helper: swing limb along world direction towards target world position using rest-pose limb vector
    const swingToDirection = (bone: Bone, child: Bone, targetDirWorld: Vector3): Quaternion => {
      const p0 = bone.getWorldPosition(new Vector3())
      const p1 = child.getWorldPosition(new Vector3())
      const curDir = p1.sub(p0).normalize()
      const dstDir = targetDirWorld.clone().normalize()
      const axis = new Vector3().crossVectors(curDir, dstDir)
      const angle = Math.acos(Math.max(-1, Math.min(1, curDir.dot(dstDir))))
      if (axis.lengthSq() < 1e-8) return bone.quaternion.clone()
      return localQuatFromWorldDelta(bone, axis, angle)
    }

    // 1. Arm-through-torso: drive left arm straight through center chest (+Y down slightly and -X inward)
    const qUA_L0 = upperarmL.quaternion.clone()
    const qUA_L_torso = swingToDirection(upperarmL, lowerarmL, new Vector3(-1, -0.15, 0.02))
    const armTorsoClip = new AnimationClip('Synth_Arm_Through_Torso', 0.5, [
      new QuaternionKeyframeTrack(
        'upperarm_l.quaternion',
        [0, 0.25, 0.5],
        [
          qUA_L0.x, qUA_L0.y, qUA_L0.z, qUA_L0.w,
          qUA_L_torso.x, qUA_L_torso.y, qUA_L_torso.z, qUA_L_torso.w,
          qUA_L0.x, qUA_L0.y, qUA_L0.z, qUA_L0.w,
        ],
      ),
    ])

    // 2. Arm-through-arm: swing both upper arms forward (+Z) and inward across midline so forearms cross inside each other
    const qUA_R0 = upperarmR.quaternion.clone()
    const qLA_L0 = lowerarmL.quaternion.clone()
    const qLA_R0 = lowerarmR.quaternion.clone()
    const qUA_L_fwd = swingToDirection(upperarmL, lowerarmL, new Vector3(-0.35, -0.2, 0.92))
    const qUA_R_fwd = swingToDirection(upperarmR, lowerarmR, new Vector3(0.35, -0.2, 0.92))
    const qLA_L_bend = localQuatFromWorldDelta(lowerarmL, new Vector3(0, 1, 0), -0.9)
    const qLA_R_bend = localQuatFromWorldDelta(lowerarmR, new Vector3(0, 1, 0), 0.9)
    const armArmClip = new AnimationClip('Synth_Arm_Through_Arm', 0.5, [
      new QuaternionKeyframeTrack(
        'upperarm_l.quaternion',
        [0, 0.25, 0.5],
        [
          qUA_L0.x, qUA_L0.y, qUA_L0.z, qUA_L0.w,
          qUA_L_fwd.x, qUA_L_fwd.y, qUA_L_fwd.z, qUA_L_fwd.w,
          qUA_L0.x, qUA_L0.y, qUA_L0.z, qUA_L0.w,
        ],
      ),
      new QuaternionKeyframeTrack(
        'upperarm_r.quaternion',
        [0, 0.25, 0.5],
        [
          qUA_R0.x, qUA_R0.y, qUA_R0.z, qUA_R0.w,
          qUA_R_fwd.x, qUA_R_fwd.y, qUA_R_fwd.z, qUA_R_fwd.w,
          qUA_R0.x, qUA_R0.y, qUA_R0.z, qUA_R0.w,
        ],
      ),
      new QuaternionKeyframeTrack(
        'lowerarm_l.quaternion',
        [0, 0.25, 0.5],
        [
          qLA_L0.x, qLA_L0.y, qLA_L0.z, qLA_L0.w,
          qLA_L_bend.x, qLA_L_bend.y, qLA_L_bend.z, qLA_L_bend.w,
          qLA_L0.x, qLA_L0.y, qLA_L0.z, qLA_L0.w,
        ],
      ),
      new QuaternionKeyframeTrack(
        'lowerarm_r.quaternion',
        [0, 0.25, 0.5],
        [
          qLA_R0.x, qLA_R0.y, qLA_R0.z, qLA_R0.w,
          qLA_R_bend.x, qLA_R_bend.y, qLA_R_bend.z, qLA_R_bend.w,
          qLA_R0.x, qLA_R0.y, qLA_R0.z, qLA_R0.w,
        ],
      ),
    ])

    // 3. Floor penetration: sink pelvis by 0.5m in world Y mid-clip
    const p0 = pelvis.position.clone()
    const p0World = pelvis.getWorldPosition(new Vector3())
    const pDropLocal = pelvis.parent!.worldToLocal(p0World.clone().add(new Vector3(0, -0.5, 0)))
    const floorClip = new AnimationClip('Synth_Floor_Plunge', 0.5, [
      new VectorKeyframeTrack(
        'pelvis.position',
        [0, 0.25, 0.5],
        [p0.x, p0.y, p0.z, pDropLocal.x, pDropLocal.y, pDropLocal.z, p0.x, p0.y, p0.z],
      ),
    ])

    // 4. Cyclic loop seam break (name ends in _Loop, start != end by 35 deg)
    const qSeamEnd = localQuatFromWorldDelta(upperarmL, new Vector3(0, 0, 1), (35 * Math.PI) / 180)
    const loopSeamClip = new AnimationClip('Synth_Bad_Loop', 0.5, [
      new QuaternionKeyframeTrack(
        'upperarm_l.quaternion',
        [0, 0.5],
        [qUA_L0.x, qUA_L0.y, qUA_L0.z, qUA_L0.w, qSeamEnd.x, qSeamEnd.y, qSeamEnd.z, qSeamEnd.w],
      ),
    ])

    // 5. Velocity / quaternion pop: single-step 150 deg snap between sample frames
    const qPop = localQuatFromWorldDelta(upperarmR, new Vector3(0, 0, 1), (150 * Math.PI) / 180)
    const popClip = new AnimationClip('Synth_Velocity_Pop', 0.5, [
      new QuaternionKeyframeTrack(
        'upperarm_r.quaternion',
        [0, 0.22, 0.23, 0.5],
        [
          qUA_R0.x, qUA_R0.y, qUA_R0.z, qUA_R0.w,
          qUA_R0.x, qUA_R0.y, qUA_R0.z, qUA_R0.w,
          qPop.x, qPop.y, qPop.z, qPop.w,
          qPop.x, qPop.y, qPop.z, qPop.w,
        ],
      ),
    ])

    const reports = auditRigClips(
      loaded.root,
      loaded.meshes,
      [armTorsoClip, armArmClip, floorClip, loopSeamClip, popClip],
      {
        rigId: 'ual1',
        ragdoll: loaded.ragdoll,
        proportions: athletic.proportions,
        sampleHz: 24,
      },
    )

    const byName = new Map(reports.map((r) => [r.clip, r]))

    const rTorso = byName.get('Synth_Arm_Through_Torso')!
    expect(rTorso.errors).toBeGreaterThanOrEqual(1)
    expect(
      rTorso.findings.some(
        (f) =>
          f.kind === 'self_collision' &&
          f.severity === 'error' &&
          f.pair.some((b) => b === 'lowerarm_l' || b === 'upperarm_l' || b === 'hand_l') &&
          f.pair.some((b) => b.startsWith('spine_') || b === 'pelvis'),
      ),
    ).toBe(true)

    const rArms = byName.get('Synth_Arm_Through_Arm')!
    expect(rArms.errors).toBeGreaterThanOrEqual(1)
    expect(
      rArms.findings.some(
        (f) =>
          f.kind === 'self_collision' &&
          f.severity === 'error' &&
          f.pair.some((b) => b.endsWith('_l')) &&
          f.pair.some((b) => b.endsWith('_r')),
      ),
    ).toBe(true)

    const rFloor = byName.get('Synth_Floor_Plunge')!
    expect(rFloor.errors).toBeGreaterThanOrEqual(1)
    expect(rFloor.minVertexY).toBeLessThan(-0.3)
    expect(rFloor.findings.some((f) => f.kind === 'floor_penetration' && f.severity === 'error')).toBe(true)

    const rSeam = byName.get('Synth_Bad_Loop')!
    expect(rSeam.errors).toBeGreaterThanOrEqual(1)
    expect(rSeam.findings.some((f) => f.kind === 'loop_seam_break' && f.severity === 'error' && f.maxJointDeg > 25)).toBe(true)

    const rPop = byName.get('Synth_Velocity_Pop')!
    expect(rPop.errors).toBeGreaterThanOrEqual(1)
    expect(rPop.findings.some((f) => f.kind === 'velocity_pop' && f.severity === 'error' && f.angularStepDeg > 75)).toBe(true)
  })

  it('passes all Dire Wolf (6 clips) and Giant Spider (5 clips) animations cleanly with zero errors', async () => {
    const packs = loadBuiltPacks()

    const wolf = findPreset(packs, 'creature_guard_hound')
    const wolfLoaded = await loadPresetForAudit(wolf, packs, STAGE_DIR, cache)
    const wolfReports = auditRigClips(wolfLoaded.root, wolfLoaded.meshes, wolfLoaded.clips, {
      rigId: wolfLoaded.rigId,
      ragdoll: wolfLoaded.ragdoll,
      proportions: wolf.proportions,
      sampleHz: 24,
    })
    expect(wolfReports.map((r) => r.clip).sort()).toEqual(['Attack', 'Death', 'Howl', 'Idle', 'Run', 'Walk'])
    for (const report of wolfReports) {
      expect(report.errors, `Wolf clip ${report.clip}: ${JSON.stringify(report.findings)}`).toBe(0)
      expect(report.minVertexY, `Wolf clip ${report.clip} minVertexY`).toBeGreaterThanOrEqual(-0.025)
    }

    const spider = findPreset(packs, 'creature_scrap_spider')
    const spiderLoaded = await loadPresetForAudit(spider, packs, STAGE_DIR, cache)
    const spiderReports = auditRigClips(spiderLoaded.root, spiderLoaded.meshes, spiderLoaded.clips, {
      rigId: spiderLoaded.rigId,
      ragdoll: spiderLoaded.ragdoll,
      proportions: spider.proportions,
      sampleHz: 24,
    })
    expect(spiderReports.map((r) => r.clip).sort()).toEqual(['Attack', 'Death', 'Idle', 'Run', 'Walk'])
    for (const report of spiderReports) {
      expect(report.errors, `Spider clip ${report.clip}: ${JSON.stringify(report.findings)}`).toBe(0)
      expect(report.minVertexY, `Spider clip ${report.clip} minVertexY`).toBeGreaterThanOrEqual(-0.025)
    }
  }, 15_000)

  it('passes clean UAL1 baseline clips and catches known-bad UAL1 clips (Roll, Sitting_Idle_Loop)', async () => {
    const packs = loadBuiltPacks()
    const athletic = findPreset(packs, 'core_rookie')
    const loaded = await loadPresetForAudit(athletic, packs, STAGE_DIR, cache)
    const wanted = new Set(['A_TPose', 'Idle_Loop', 'Walk_Formal_Loop', 'Idle_Torch_Loop', 'Sword_Idle', 'Roll', 'Sitting_Idle_Loop'])
    const clips = loaded.clips.filter((c) => wanted.has(c.name))

    const reports = auditRigClips(loaded.root, loaded.meshes, clips, {
      rigId: 'ual1',
      ragdoll: loaded.ragdoll,
      proportions: athletic.proportions,
      sampleHz: 24,
    })
    const byName = new Map(reports.map((r) => [r.clip, r]))

    for (const cleanName of ['A_TPose', 'Idle_Loop', 'Walk_Formal_Loop', 'Idle_Torch_Loop', 'Sword_Idle']) {
      const r = byName.get(cleanName)!
      expect(r.errors, `Expected clean UAL1 clip ${cleanName} to have 0 errors`).toBe(0)
      expect(r.minVertexY).toBeGreaterThanOrEqual(-0.025)
    }

    const roll = byName.get('Roll')!
    expect(roll.errors).toBeGreaterThan(0)
    expect(roll.minVertexY).toBeLessThan(-0.03)
    expect(roll.findings.some((f) => f.kind === 'floor_penetration')).toBe(true)

    const sit = byName.get('Sitting_Idle_Loop')!
    expect(sit.errors).toBeGreaterThan(0)
    expect(sit.findings.some((f) => f.kind === 'self_collision' && f.severity === 'error')).toBe(true)
  })

  it('keeps long held weapons clear of chin, beard, and head across Jog_Fwd_Loop and Sprint_Loop', async () => {
    const packs = loadBuiltPacks()
    const archmage = findPreset(packs, 'fantasy_arcane_mage')
    const loaded = await loadPresetForAudit(archmage, packs, STAGE_DIR, cache)

    const boneByName = new Map<string, Bone>()
    loaded.root.traverse((obj) => {
      if ((obj as Bone).isBone) boneByName.set(obj.name, obj as Bone)
    })
    const handR = boneByName.get('hand_r')!
    const head = boneByName.get('Head')!

    const socket = UAL1_RIG.heldSockets.hand_r
    const socketMat = new Matrix4().compose(
      new Vector3(...socket.palmOffset),
      new Quaternion().setFromEuler(new Euler(...socket.rotationEuler, 'XYZ')),
      new Vector3(1, 1, 1),
    )

    const mixer = new AnimationMixer(loaded.root)
    const chinOffset = new Vector3(0, -0.08, 0.16)
    const headOffset = new Vector3(0, 0.05, 0.05)
    const worldMat = new Matrix4()
    const weaponPt = new Vector3()
    const chinPt = new Vector3()
    const headPt = new Vector3()

    for (const clipName of ['Jog_Fwd_Loop', 'Sprint_Loop'] as const) {
      const clip = loaded.clips.find((c) => c.name === clipName)
      expect(clip, `Missing clip ${clipName}`).toBeDefined()

      const action = mixer.clipAction(clip!)
      action.reset().play()

      let minChinDist = Infinity
      let minHeadDist = Infinity
      const steps = Math.max(12, Math.ceil(clip!.duration * 24))

      for (let step = 0; step <= steps; step++) {
        mixer.setTime((clip!.duration * step) / steps)
        loaded.root.updateMatrixWorld(true)

        worldMat.copy(handR.matrixWorld).multiply(socketMat)
        chinPt.copy(chinOffset).applyMatrix4(head.matrixWorld)
        headPt.copy(headOffset).applyMatrix4(head.matrixWorld)

        // Sample along a 1.34 m long staff/spear shaft (+Y in held-socket space).
        for (let s = 0.15; s <= 1.35; s += 0.05) {
          weaponPt.set(0, s, 0).applyMatrix4(worldMat)
          const dChin = weaponPt.distanceTo(chinPt)
          const dHead = weaponPt.distanceTo(headPt)
          if (dChin < minChinDist) minChinDist = dChin
          if (dHead < minHeadDist) minHeadDist = dHead
        }
      }
      action.stop()

      expect(minChinDist, `${clipName} staff-to-chin clearance`).toBeGreaterThanOrEqual(0.22)
      expect(minHeadDist, `${clipName} staff-to-head clearance`).toBeGreaterThanOrEqual(0.26)
    }
    mixer.uncacheRoot(loaded.root)
  })
})
