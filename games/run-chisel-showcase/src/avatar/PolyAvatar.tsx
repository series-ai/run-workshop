import { useFrame, type GroupProps } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  AnimationMixer,
  Box3,
  BufferGeometry,
  LoopOnce,
  LoopRepeat,
  Matrix4,
  Mesh,
  SkinnedMesh,
  Sphere,
  Vector3,
  type AnimationAction,
  type MeshStandardMaterial,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { AvatarPartEntry, HeldItemEntry, WorldPropEntry } from '@chisel/contracts/catalog'
import { updateBowStringMorphs } from '@chisel/contracts/bowDraw'
import { heldCarryClip } from '@chisel/contracts/heldCarry'
import type { PaletteColors } from '@chisel/contracts/palette'
import { armThicknessFactorFor, isArmShieldHeldItem } from '@chisel/contracts/proportions'
import { UAL1_RIG } from '@chisel/contracts/rig'
import type { AssetRef } from '../assetSource'
import { useAssetUrls } from '../useAssetUrl'
import { assetRefFor, resolveVisibleParts, type PolyAvatarSelection, type PolyPartIndex } from './composePolyAvatar'
import { createPolyMaterial, getSharedBlobShadowResources, updatePolyMaterialPalette } from './polyMaterial'
import {
  acquireMergedGeometry,
  createRigInstance,
  findSkinnedPart,
  findStaticMesh,
  getCoreRig,
  mergeParts,
  readGltf,
  releaseMergedGeometry,
} from './polyRig'
import { applyProportionsToSkeleton, computeHeldSocketPosition, scaleAnimatedPelvis, unscaleAnimatedPelvis } from './proportionRig'

export interface PolyAvatarStats {
  /** Triangles that the avatar draws (covered body regions are not drawn). */
  triangles: number
  /** One skinned draw plus one draw for each held item. */
  drawCalls: number
  activeBones: number
}

/** Mutable level of detail. A scene can change it each frame without a React render. */
export interface PolyAvatarLod {
  /** Mixer steps for each second. 0 steps the mixer on every frame. */
  mixerHz: number
}

/** Mutable counter. The avatar adds the time of each mixer step. */
export interface PolyPerfSink {
  mixerMs: number
}

type Placement = Pick<GroupProps, 'position' | 'rotation' | 'scale'>

export interface PolyAvatarProps extends Placement {
  selection: PolyAvatarSelection
  index: PolyPartIndex
  blobShadow?: boolean
  castShadow?: boolean
  disableGlow?: boolean
  onStats?: (stats: PolyAvatarStats) => void
  /** Shared material for crowds. The avatar then ignores `selection.palette`. */
  material?: MeshStandardMaterial
  lod?: PolyAvatarLod
  perfSink?: PolyPerfSink
  /** Start time in the clip, in seconds. It stops a crowd from moving in step. */
  timeOffset?: number
  /** Hold the clip at this part of its duration (0 to 1). `null` or no value plays the clip. */
  holdPhase?: number | null
  /** Set when parented to a vehicle seat socket so seat-space clips do not add standalone lift. */
  mountedOnSeat?: boolean
}

const IDENTITY = new Matrix4()
const EMPTY_GEOMETRY = new BufferGeometry()
const CROSS_FADE_SECONDS = 0.2
const BLOB_Y = 0.012

const fileKey = (ref: AssetRef) => `${ref.leafId}/${ref.path}`

interface AvatarPlan {
  rigId: PolyAvatarSelection['rigId']
  rigRef: AssetRef
  parts: AvatarPartEntry[]
  extraCovered: string[]
  held: { entry: HeldItemEntry; hand: 'hand_r' | 'hand_l' }[]
  /** Unique GLB files. The selected rig is first. */
  files: AssetRef[]
  geometryKey: string
  heldKey: string
}

function planAvatar(selection: PolyAvatarSelection, index: PolyPartIndex): AvatarPlan {
  const rigId = selection.rigId ?? 'ual1'
  const rigRef = index.rigRefFor(rigId)
  const { parts, extraCovered } = resolveVisibleParts(selection, index)
  const held: AvatarPlan['held'] = []
  if (rigId === 'ual1') {
    if (selection.heldRight) held.push({ entry: index.getHeld(selection.heldRight), hand: 'hand_r' })
    if (selection.heldLeft) held.push({ entry: index.getHeld(selection.heldLeft), hand: 'hand_l' })
  }
  const files = new Map<string, AssetRef>([[fileKey(rigRef), rigRef]])
  for (const item of [...parts, ...held.map((slot) => slot.entry)]) {
    const ref = assetRefFor(item.pack, item.leaf, item.relativePath)
    files.set(fileKey(ref), ref)
  }
  const buildQuant = Math.round((selection.proportions.build ?? 0) * 20) / 20
  const jawQuant = Math.round((selection.proportions.faceJaw ?? 0) * 20) / 20
  const noseQuant = Math.round((selection.proportions.faceNose ?? 0) * 20) / 20
  const browQuant = Math.round((selection.proportions.faceBrow ?? 0) * 20) / 20
  const smileQuant = Math.round((selection.proportions.faceSmile ?? 0) * 20) / 20
  const blinkQuant = Math.round((selection.proportions.faceBlink ?? 0) * 20) / 20
  const faceTag =
    jawQuant || noseQuant || browQuant || smileQuant || blinkQuant
      ? `|f:${jawQuant.toFixed(2)},${noseQuant.toFixed(2)},${browQuant.toFixed(2)},${smileQuant.toFixed(2)},${blinkQuant.toFixed(2)}`
      : ''
  const coverTag = extraCovered.length > 0 ? `|${extraCovered.join(',')}` : ''
  return {
    rigId,
    rigRef,
    parts,
    extraCovered,
    held,
    files: [...files.values()],
    geometryKey: `${rigId}:${selection.body}:${selection.head ?? 'none'}@${buildQuant.toFixed(2)}>${parts.map((part) => part.id).join('+')}${coverTag}${faceTag}`,
    heldKey: held.map((slot) => `${slot.hand}:${slot.entry.id}`).join('+'),
  }
}

/** Every GLB of the catalogs. The list is stable, so a slot change never resets the URLs. */
function catalogFiles(index: PolyPartIndex): AssetRef[] {
  const files = new Map<string, AssetRef>()
  for (const ref of index.rigRefs.values()) {
    files.set(fileKey(ref), ref)
  }
  for (const item of [...index.partsById.values(), ...index.heldById.values()]) {
    const ref = assetRefFor(item.pack, item.leaf, item.relativePath)
    files.set(fileKey(ref), ref)
  }
  return [...files.values()]
}

function loadFiles(files: readonly AssetRef[], urlOf: ReadonlyMap<string, string>): ReadonlyMap<string, GLTF> {
  const pending: unknown[] = []
  const loaded = new Map<string, GLTF>()
  for (const ref of files) {
    const url = urlOf.get(fileKey(ref))
    if (!url) throw new Error(`No URL for "${fileKey(ref)}".`)
    try {
      loaded.set(fileKey(ref), readGltf(url))
    } catch (thrown) {
      // Start all downloads before the component suspends.
      if (!(thrown instanceof Promise)) throw thrown
      pending.push(thrown)
    }
  }
  if (pending.length > 0) throw Promise.all(pending)
  return loaded
}

function gltfFor(loaded: ReadonlyMap<string, GLTF>, item: { pack: AvatarPartEntry['pack']; leaf: AvatarPartEntry['leaf']; relativePath: string }): GLTF {
  const key = fileKey(assetRefFor(item.pack, item.leaf, item.relativePath))
  const gltf = loaded.get(key)
  if (!gltf) throw new Error(`The file "${key}" is not loaded.`)
  return gltf
}

/**
 * One composed avatar: a clone of its skeleton (UAL1 / quadruped / arachnid), one merged skinned mesh,
 * held items on the hand sockets (for UAL1) and one clip. Parts, clips and merged geometry are shared.
 */
export function PolyAvatar(props: PolyAvatarProps) {
  const { selection, index } = props
  const buildQuant = Math.round((selection.proportions.build ?? 0) * 20) / 20
  const jawQuant = Math.round((selection.proportions.faceJaw ?? 0) * 20) / 20
  const noseQuant = Math.round((selection.proportions.faceNose ?? 0) * 20) / 20
  const browQuant = Math.round((selection.proportions.faceBrow ?? 0) * 20) / 20
  const smileQuant = Math.round((selection.proportions.faceSmile ?? 0) * 20) / 20
  const blinkQuant = Math.round((selection.proportions.faceBlink ?? 0) * 20) / 20
  const plan = useMemo(
    () => planAvatar(selection, index),
    // The plan depends on rig, slot ids, continuous body build morph, and face morphs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      index,
      selection.rigId,
      selection.body,
      buildQuant,
      jawQuant,
      noseQuant,
      browQuant,
      smileQuant,
      blinkQuant,
      selection.head,
      selection.hair,
      selection.torso,
      selection.legs,
      selection.headwear,
      selection.back,
      selection.heldRight,
      selection.heldLeft,
    ],
  )
  const files = useMemo(() => catalogFiles(index), [index])
  const urls = useAssetUrls(files)
  const urlOf = useMemo(() => (urls ? new Map(files.map((ref, i) => [fileKey(ref), urls[i]!])) : null), [files, urls])
  if (!urlOf || urlOf.size !== files.length) return null
  return <LoadedAvatar {...props} plan={plan} urlOf={urlOf} />
}

function LoadedAvatar({
  selection,
  plan,
  urlOf,
  blobShadow = false,
  castShadow = false,
  disableGlow = false,
  onStats,
  material: sharedMaterial,
  lod,
  perfSink,
  timeOffset = 0,
  holdPhase = null,
  mountedOnSeat = false,
  position,
  rotation,
  scale,
}: PolyAvatarProps & { plan: AvatarPlan; urlOf: ReadonlyMap<string, string> }) {
  const loaded = loadFiles(plan.files, urlOf)
  const core = getCoreRig(loaded.get(fileKey(plan.rigRef))!, plan.rigId)
  const rig = useMemo(() => createRigInstance(core, plan.rigId), [core, plan.rigId])

  // Material: own palette material, or the shared one of a crowd.
  // Cyberpunk avatars automatically emit subtle neon glow on their `accent` region (visors, energy blades, shields, optics) at zero extra draw calls.
  const hasCyberGlow = !disableGlow && (
    plan.parts.some((p) => p.pack === 'cyberpunk' || p.pack === 'space') ||
    plan.held.some((h) => h.entry.pack === 'cyberpunk' || h.entry.pack === 'space')
  )
  const ownMaterial = useMemo(
    () => (sharedMaterial ? null : createPolyMaterial(selection.palette, hasCyberGlow ? { glow: { region: 'accent', strength: 0.56 } } : undefined)),
    [sharedMaterial, hasCyberGlow], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const material = sharedMaterial ?? ownMaterial!
  const { skin, hair, primary, secondary, accent, metal, eye } = selection.palette
  useEffect(() => {
    if (ownMaterial) updatePolyMaterialPalette(ownMaterial, { skin, hair, primary, secondary, accent, metal, eye })
  }, [ownMaterial, skin, hair, primary, secondary, accent, metal, eye])
  useEffect(() => () => ownMaterial?.dispose(), [ownMaterial])

  // One skinned mesh for all parts. It is a child of the rig root, so the proportion rig finds it.
  const skin_ = useMemo(() => {
    const mesh = new SkinnedMesh(EMPTY_GEOMETRY, material)
    mesh.name = 'PolyAvatarSkin'
    mesh.bind(rig.skeleton, IDENTITY)
    // Frustum culling reads SkinnedMesh.boundingSphere directly; keep an explicit generous sphere rather than caching frame-1 rest bounds.
    mesh.boundingSphere = new Sphere(new Vector3(0, 1.2, 0), 3.2)
    rig.root.add(mesh)
    return mesh
  }, [rig]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    skin_.material = material
    skin_.castShadow = castShadow
  }, [skin_, material, castShadow])
  useEffect(() => () => rig.skeleton.dispose(), [rig])

  const {
    height,
    legRatio = 1,
    build = 0,
    shoulderWidth,
    torsoBulk,
    waistScale,
    headScale,
    limbThickness,
    armLength = 1,
    bodyLength = 1,
    neckScale = 1,
    handScale = 1,
    footScale = 1,
    faceJaw = 0,
    faceNose = 0,
    faceBrow = 0,
    faceSmile = 0,
    faceBlink = 0,
  } = selection.proportions
  const buildQuant = Math.round(build * 20) / 20
  const jawQuant = Math.round(faceJaw * 20) / 20
  const noseQuant = Math.round(faceNose * 20) / 20
  const browQuant = Math.round(faceBrow * 20) / 20
  const smileQuant = Math.round(faceSmile * 20) / 20
  const blinkQuant = Math.round(faceBlink * 20) / 20

  useLayoutEffect(() => {
    const geometry = acquireMergedGeometry(plan.geometryKey, () =>
      mergeParts(
        plan.parts.map((part) => findSkinnedPart(gltfFor(loaded, part), part.nodeName, plan.rigId)),
        selection.body,
        buildQuant,
        selection.head,
        plan.extraCovered,
        {
          faceJaw: jawQuant,
          faceNose: noseQuant,
          faceBrow: browQuant,
          faceSmile: smileQuant,
          faceBlink: blinkQuant,
        },
      ),
    )
    skin_.geometry = geometry
    return () => {
      skin_.geometry = EMPTY_GEOMETRY
      releaseMergedGeometry(plan.geometryKey)
    }
  }, [skin_, plan.geometryKey, plan.rigId]) // eslint-disable-line react-hooks/exhaustive-deps

  const proportionsRef = useRef(selection.proportions)
  proportionsRef.current = {
    height,
    legRatio,
    build: buildQuant,
    shoulderWidth,
    torsoBulk,
    waistScale,
    headScale,
    limbThickness,
    armLength,
    bodyLength,
    neckScale,
    handScale,
    footScale,
  }
  const pelvisScaleRef = useRef(new Vector3(1, 1, 1))
  useLayoutEffect(() => {
    pelvisScaleRef.current.set(1, 1, 1)
  }, [rig])

  useLayoutEffect(() => {
    unscaleAnimatedPelvis(rig.pelvis, rig.restPelvis, pelvisScaleRef.current)
    applyProportionsToSkeleton(rig.root, proportionsRef.current, plan.rigId)
    scaleAnimatedPelvis(rig.pelvis, rig.restPelvis, proportionsRef.current, plan.rigId, pelvisScaleRef.current)
    const reach = Math.max(1, height, armLength, bodyLength)
    skin_.boundingSphere ??= new Sphere()
    skin_.boundingSphere.center.set(0, 1.2 * Math.max(1, height), 0)
    skin_.boundingSphere.radius = 2.8 * reach
  }, [rig, skin_, plan.rigId, height, legRatio, buildQuant, shoulderWidth, torsoBulk, waistScale, headScale, limbThickness, armLength, bodyLength, neckScale, handScale, footScale])

  // Held items: rigid meshes on the hand sockets of the rig contract (rule M3).
  const heldMeshesRef = useRef<Mesh[]>([])
  const drawFingerWorldRef = useRef(new Vector3())
  useLayoutEffect(() => {
    const armFactor = armThicknessFactorFor(selection.body, buildQuant)
    const lowerMass = armFactor * (1 + 0.8 * (limbThickness - 1))
    const added: Mesh[] = []
    for (const { entry, hand } of plan.held) {
      const bone = hand === 'hand_r' ? rig.handR : rig.handL
      if (!bone) continue
      const socket = UAL1_RIG.heldSockets[hand]
      const srcMesh = findStaticMesh(gltfFor(loaded, entry), entry.nodeName)
      const mesh = new Mesh(srcMesh.geometry, material)
      if (srcMesh.morphTargetDictionary) {
        mesh.morphTargetDictionary = { ...srcMesh.morphTargetDictionary }
        mesh.morphTargetInfluences = srcMesh.morphTargetInfluences?.slice() ?? Object.keys(srcMesh.morphTargetDictionary).map(() => 0)
      }
      mesh.name = entry.id
      computeHeldSocketPosition(socket.palmOffset, armFactor, limbThickness, mesh.position, handScale)
      mesh.rotation.set(socket.rotationEuler[0], socket.rotationEuler[1], socket.rotationEuler[2], 'XYZ')
      if (isArmShieldHeldItem(entry.id)) {
        mesh.translateX(Math.max(0, lowerMass - 1) * 0.085)
      }
      mesh.castShadow = castShadow
      bone.add(mesh)
      added.push(mesh)
    }
    heldMeshesRef.current = added
    return () => {
      added.forEach((mesh) => mesh.removeFromParent())
      heldMeshesRef.current = []
    }
  }, [rig, material, castShadow, plan.heldKey, selection.body, buildQuant, limbThickness, handScale]) // eslint-disable-line react-hooks/exhaustive-deps

  // Animation: shared clips, one mixer for each avatar.
  const mixer = useMemo(() => new AnimationMixer(rig.root), [rig])
  const action = useRef<AnimationAction | null>(null)
  const activeSourceClip = useRef<string | null>(null)
  useEffect(() => {
    const baseClip = core.clips.get(selection.clip) ?? core.clips.values().next().value
    if (!baseClip) throw new Error(`The ${plan.rigId} rig has no clip "${selection.clip}".`)
    const clip = plan.rigId === 'ual1'
      ? heldCarryClip(baseClip, core.template, selection.heldLeft, selection.heldRight)
      : baseClip
    const next = mixer.clipAction(clip)
    const previous = action.current
    const isDeath = clip.name === 'Death' || clip.name.startsWith('Death')
    const isTransitionOneShot = ONE_SHOT_AVATAR_CLIPS.has(clip.name)
    const isOneShot = isDeath || isTransitionOneShot
    const followUpName = FOLLOW_UP_AVATAR_CLIP[clip.name]
    const inFollowUp =
      !!followUpName &&
      activeSourceClip.current === selection.clip &&
      previous !== null &&
      previous.getClip().name === followUpName

    if (inFollowUp && holdPhase === null) {
      const followBase = core.clips.get(followUpName)
      if (followBase) {
        const followClip = plan.rigId === 'ual1'
          ? heldCarryClip(followBase, core.template, selection.heldLeft, selection.heldRight)
          : followBase
        const followAction = mixer.clipAction(followClip)
        if (followAction !== previous) {
          followAction.reset()
          followAction.setLoop(LoopRepeat, Infinity)
          followAction.clampWhenFinished = false
          if (followClip.duration > 0) followAction.time = previous.time % followClip.duration
          followAction.play()
          followAction.crossFadeFrom(previous, CROSS_FADE_SECONDS, false)
          action.current = followAction
        } else {
          previous.paused = false
        }
      } else {
        previous.paused = false
      }
      return
    }

    activeSourceClip.current = selection.clip

    if (previous !== next) {
      next.reset()
      if (isOneShot) {
        next.setLoop(LoopOnce, 1)
        next.clampWhenFinished = true
        if (clip.duration > 0) {
          if (holdPhase !== null) {
            next.time = holdPhase * clip.duration
          } else if (previous?.getClip().name === clip.name) {
            next.time = Math.min(clip.duration, previous.time)
          } else if (isTransitionOneShot) {
            next.time = 0
          } else {
            next.time = Math.min(clip.duration, timeOffset % clip.duration)
          }
        }
      } else {
        next.setLoop(LoopRepeat, Infinity)
        next.clampWhenFinished = false
        if (clip.duration > 0) {
          next.time = previous?.getClip().name === clip.name ? previous.time : timeOffset % clip.duration
        }
      }
      next.play()
      if (previous) {
        if (holdPhase !== null) next.paused = true
        next.crossFadeFrom(previous, CROSS_FADE_SECONDS, false)
      } else {
        // Apply the first posed frame immediately so avatars never flash a bind T-pose on frame 0.
        if (holdPhase !== null) {
          next.paused = true
          next.time = holdPhase * clip.duration
        }
        unscaleAnimatedPelvis(rig.pelvis, rig.restPelvis, pelvisScaleRef.current)
        mixer.update(0)
        scaleAnimatedPelvis(rig.pelvis, rig.restPelvis, proportionsRef.current, plan.rigId, pelvisScaleRef.current)
      }
      action.current = next
    } else if (holdPhase !== null) {
      next.paused = true
      if (clip.duration > 0) next.time = holdPhase * clip.duration
    } else {
      next.paused = false
    }

    if (!followUpName || holdPhase !== null) return
    const startFollowUp = () => {
      const followBase = core.clips.get(followUpName)
      if (!followBase) return
      const followClip = plan.rigId === 'ual1'
        ? heldCarryClip(followBase, core.template, selection.heldLeft, selection.heldRight)
        : followBase
      const followAction = mixer.clipAction(followClip)
      followAction.reset()
      followAction.setLoop(LoopRepeat, Infinity)
      followAction.clampWhenFinished = false
      followAction.play()
      followAction.crossFadeFrom(next, 0.12, false)
      action.current = followAction
    }
    if (clip.duration > 0 && next.time >= clip.duration - 1e-4) {
      startFollowUp()
      return
    }
    const onFinished = (event: { action: AnimationAction }) => {
      if (event.action !== next) return
      startFollowUp()
    }
    mixer.addEventListener('finished', onFinished)
    return () => {
      mixer.removeEventListener('finished', onFinished)
    }
  }, [mixer, core, plan.rigId, selection.clip, selection.heldLeft, selection.heldRight, timeOffset, holdPhase, rig])
  useEffect(
    () => () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(rig.root)
      action.current = null
      activeSourceClip.current = null
    },
    [mixer, rig],
  )

  const syncHeldBowStrings = (currentAction: AnimationAction | null) => {
    if (!heldMeshesRef.current.length) return
    const clip = currentAction?.getClip()
    const clipName = clip?.name ?? selection.clip
    const phase = clip && clip.duration > 0 ? (currentAction!.time / clip.duration) : 0
    const drawBone = rig.root.getObjectByName('middle_02_r') ?? rig.handR
    let drawPos: Vector3 | null = null
    if (drawBone && (clipName === 'Bow_Shoot' || clipName === 'Bow_Draw_Hold')) {
      rig.root.updateMatrixWorld(true)
      drawBone.getWorldPosition(drawFingerWorldRef.current)
      drawPos = drawFingerWorldRef.current
    }
    for (const mesh of heldMeshesRef.current) {
      if (mesh.morphTargetDictionary?.['Draw'] !== undefined) {
        updateBowStringMorphs(mesh, clipName, phase, drawPos)
      }
    }
  }

  const pending = useRef(0)
  useFrame((_, delta) => {
    const current = action.current
    if (holdPhase !== null) {
      // A paused action keeps its time. The mixer still advances, so a cross-fade to this clip completes.
      if (current) {
        current.paused = true
        current.time = holdPhase * current.getClip().duration
      }
      unscaleAnimatedPelvis(rig.pelvis, rig.restPelvis, pelvisScaleRef.current)
      mixer.update(delta)
      scaleAnimatedPelvis(rig.pelvis, rig.restPelvis, proportionsRef.current, plan.rigId, pelvisScaleRef.current)
      syncHeldBowStrings(current)
      pending.current = 0
      return
    }
    if (current?.paused) current.paused = false
    pending.current += delta
    const hz = lod ? lod.mixerHz : 0
    if (hz > 0 && pending.current < 1 / hz) return
    unscaleAnimatedPelvis(rig.pelvis, rig.restPelvis, pelvisScaleRef.current)
    if (perfSink) {
      const start = performance.now()
      mixer.update(pending.current)
      scaleAnimatedPelvis(rig.pelvis, rig.restPelvis, proportionsRef.current, plan.rigId, pelvisScaleRef.current)
      syncHeldBowStrings(current)
      perfSink.mixerMs += performance.now() - start
    } else {
      mixer.update(pending.current)
      scaleAnimatedPelvis(rig.pelvis, rig.restPelvis, proportionsRef.current, plan.rigId, pelvisScaleRef.current)
      syncHeldBowStrings(current)
    }
    pending.current = 0
  })

  useEffect(() => {
    if (!onStats) return
    const skinned = (skin_.geometry.getIndex()?.count ?? 0) / 3
    const heldTriangles = plan.held.reduce((sum, slot) => sum + slot.entry.triangles, 0)
    onStats({ triangles: skinned + heldTriangles, drawCalls: 1 + plan.held.length, activeBones: rig.bones.length })
  }, [onStats, skin_, rig, plan])

  const blob = blobShadow ? getSharedBlobShadowResources() : null
  const footprint =
    plan.rigId === 'arachnid'
      ? 1.75 * height * (0.4 + 0.6 * legRatio)
      : plan.rigId === 'dragon'
        ? 2.2 * height * (0.45 + 0.3 * shoulderWidth + 0.25 * bodyLength)
        : plan.rigId === 'avian'
          ? 1.55 * height * (0.5 + 0.5 * shoulderWidth)
          : plan.rigId === 'kaiju' || plan.rigId === 'quadruped' || plan.rigId === 'serpent' || plan.rigId === 'aquatic'
            ? 1.45 * height * (0.45 + 0.3 * torsoBulk + 0.25 * bodyLength)
            : 1.25 * (0.5 + 0.5 * shoulderWidth) * (1 + 0.1 * buildQuant)
  // Vehicle_Enter_L/R and Vehicle_Exit_L/R are authored in seat space (seat.y = +0.11 m
  // above road level) so standing feet meet y = 0 when mounted on a vehicle seat. Lift standalone
  // showcase previews by the same seat height so standing poses rest flush on the preview floor,
  // unless already parented to a vehicle seat socket (`mountedOnSeat`).
  const standaloneSeatLift =
    !mountedOnSeat && plan.rigId === 'ual1' && VEHICLE_SEAT_MOUNTED_CLIPS.has(selection.clip) ? VEHICLE_SEAT_HEIGHT : 0
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <group position={[0, standaloneSeatLift, 0]}>
        <primitive object={rig.root} />
      </group>
      {blob && (
        <mesh
          geometry={blob.geometry}
          material={blob.material}
          userData={{ isBlobShadow: true }}
          position={[0, BLOB_Y, 0]}
          scale={[footprint, 1, footprint]}
        />
      )}
    </group>
  )
}

type PolyPropLook =
  | { palette: PaletteColors; material?: undefined }
  | { material: MeshStandardMaterial; palette?: undefined }

const ONE_SHOT_PROP_CLIPS = new Set([
  'Boom_Lowering', 'Boom_Raising', 'Cargo_Close', 'Cargo_Opening', 'Close', 'Deploy', 'Disable', 'Dispense',
  'Door_L_Opening', 'Door_R_Opening', 'Drop', 'Erupt', 'Hatch', 'Hit', 'Land', 'Launch', 'Opening', 'Pop',
  'Raise', 'Ramp_Close', 'Ramp_Opening', 'Reset', 'Score', 'Shatter', 'SlideOpen', 'Snap',
])
const ONE_SHOT_PROP_CLIPS_BY_ASSET = new Set([
  'prop_catapult/Fire',
  'prop_mailbox/Open',
  'prop_parachute_crate/Open',
])

export type PolyPropProps = Placement &
  PolyPropLook & {
    item: WorldPropEntry | HeldItemEntry
    blobShadow?: boolean
    castShadow?: boolean
    /** Optional animation clip name for animated props. */
    clip?: string
    /** Start time in the clip, in seconds. */
    timeOffset?: number
    /** Hold the clip at this part of its duration (0 to 1). `null` or no value plays the clip. */
    holdPhase?: number | null
  }

const ONE_SHOT_AVATAR_CLIPS = new Set([
  'Vehicle_Enter_L', 'Vehicle_Exit_L', 'Vehicle_Enter_R', 'Vehicle_Exit_R',
  'Vehicle_Bike_Mount_L', 'Vehicle_Bike_Dismount_L', 'HandsUp_Enter',
])
const FOLLOW_UP_AVATAR_CLIP: Readonly<Record<string, string>> = {
  Vehicle_Enter_L: 'Driving_Loop',
  Vehicle_Enter_R: 'Vehicle_Passenger_Idle_Loop',
  Vehicle_Bike_Mount_L: 'Bike_Ride_Loop',
  HandsUp_Enter: 'HandsUp_Idle_Loop',
}
const VEHICLE_SEAT_MOUNTED_CLIPS = new Set(['Vehicle_Enter_L', 'Vehicle_Exit_L', 'Vehicle_Enter_R', 'Vehicle_Exit_R'])
const VEHICLE_SEAT_HEIGHT = 0.11

/** A pack model (world prop, static or animated, or held item) with the palette shader. */
export function PolyProp(props: PolyPropProps) {
  const ref = useMemo(
    () => [assetRefFor(props.item.pack, props.item.leaf, props.item.relativePath)],
    [props.item.pack, props.item.leaf, props.item.relativePath],
  )
  const urls = useAssetUrls(ref)
  if (!urls?.[0]) return null
  return <LoadedProp {...props} url={urls[0]} />
}

function LoadedProp(props: PolyPropProps & { url: string }) {
  const gltf = readGltf(props.url)
  let hasSkinned = false
  gltf.scene.traverse((obj) => {
    if ((obj as SkinnedMesh).isSkinnedMesh) hasSkinned = true
  })
  if (gltf.animations.length > 0 || hasSkinned) {
    return <LoadedAnimatedProp {...props} gltf={gltf} />
  }
  return <LoadedStaticProp {...props} gltf={gltf} />
}

function LoadedStaticProp({
  item,
  gltf,
  palette,
  material: sharedMaterial,
  blobShadow = false,
  castShadow = false,
  position,
  rotation,
  scale,
}: PolyPropProps & { gltf: GLTF }) {
  const geometry = findStaticMesh(gltf, item.nodeName).geometry
  const ownMaterial = useMemo(() => (sharedMaterial ? null : createPolyMaterial(palette)), [sharedMaterial]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (ownMaterial && palette) updatePolyMaterialPalette(ownMaterial, palette)
  }, [ownMaterial, palette])
  useEffect(() => () => ownMaterial?.dispose(), [ownMaterial])
  const footprint = useMemo(() => {
    const size = new Box3().setFromBufferAttribute(geometry.getAttribute('position') as Parameters<Box3['setFromBufferAttribute']>[0]).getSize(new Vector3())
    return [size.x * 1.5 + 0.2, 1, size.z * 1.5 + 0.2] as const
  }, [geometry])
  const blob = blobShadow ? getSharedBlobShadowResources() : null
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} material={sharedMaterial ?? ownMaterial!} castShadow={castShadow} />
      {blob && (
        <mesh
          geometry={blob.geometry}
          material={blob.material}
          userData={{ isBlobShadow: true }}
          position={[0, BLOB_Y, 0]}
          scale={footprint}
        />
      )}
    </group>
  )
}

function LoadedAnimatedProp({
  item,
  gltf,
  palette,
  material: sharedMaterial,
  blobShadow = false,
  castShadow = false,
  clip: clipName,
  timeOffset = 0,
  holdPhase = null,
  position,
  rotation,
  scale,
}: PolyPropProps & { gltf: GLTF }) {
  const ownMaterial = useMemo(() => (sharedMaterial ? null : createPolyMaterial(palette)), [sharedMaterial]) // eslint-disable-line react-hooks/exhaustive-deps
  const material = sharedMaterial ?? ownMaterial!
  const { skin, hair, primary, secondary, accent, metal, eye } = palette ?? {
    skin: '#ffffff',
    hair: '#ffffff',
    primary: '#ffffff',
    secondary: '#ffffff',
    accent: '#ffffff',
    metal: '#ffffff',
    eye: '#ffffff',
  }
  useEffect(() => {
    if (ownMaterial && palette) updatePolyMaterialPalette(ownMaterial, { skin, hair, primary, secondary, accent, metal, eye })
  }, [ownMaterial, palette, skin, hair, primary, secondary, accent, metal, eye])
  useEffect(() => () => ownMaterial?.dispose(), [ownMaterial])

  const root = useMemo(() => cloneSkeleton(gltf.scene), [gltf])
  useLayoutEffect(() => {
    root.traverse((obj) => {
      if ((obj as Mesh).isMesh) {
        const m = obj as Mesh
        m.material = material
        m.castShadow = castShadow
        if ((obj as SkinnedMesh).isSkinnedMesh) {
          m.frustumCulled = false
        }
      }
    })
  }, [root, material, castShadow])

  const footprint = useMemo(() => {
    if ('bounds' in item) {
      return [item.bounds.size[0] * 1.5 + 0.2, 1, item.bounds.size[2] * 1.5 + 0.2] as const
    }
    return [1.0, 1, 1.0] as const
  }, [item])

  const mixer = useMemo(() => new AnimationMixer(root), [root])
  const actionRef = useRef<AnimationAction | null>(null)
  // Clear the old mixer before the layout effect starts the new action.
  useLayoutEffect(
    () => () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(root)
      actionRef.current = null
    },
    [mixer, root],
  )
  useLayoutEffect(() => {
    const selected = (clipName ? gltf.animations.find((c) => c.name === clipName) : undefined) ?? gltf.animations[0]
    if (!selected) return
    const next = mixer.clipAction(selected)
    const previous = actionRef.current
    if (previous !== next) {
      const playOnce = ONE_SHOT_PROP_CLIPS.has(selected.name)
        || ONE_SHOT_PROP_CLIPS_BY_ASSET.has(`${item.id}/${selected.name}`)
      next.reset()
      next.setLoop(playOnce ? LoopOnce : LoopRepeat, playOnce ? 1 : Infinity)
      next.clampWhenFinished = playOnce
      if (selected.duration > 0) next.time = timeOffset % selected.duration
      next.play()
      if (previous) previous.stop()
      actionRef.current = next
    }
    if (holdPhase !== null) {
      next.paused = false
      next.time = holdPhase * selected.duration
    }
    mixer.update(0)
  }, [mixer, gltf, item.id, clipName, timeOffset, holdPhase])

  useFrame((_, delta) => {
    if (holdPhase === null && actionRef.current) mixer.update(delta)
  })

  const blob = blobShadow ? getSharedBlobShadowResources() : null
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <primitive object={root} />
      {blob && (
        <mesh
          geometry={blob.geometry}
          material={blob.material}
          userData={{ isBlobShadow: true }}
          position={[0, BLOB_Y, 0]}
          scale={footprint}
        />
      )}
    </group>
  )
}
