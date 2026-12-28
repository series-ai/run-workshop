import { LanternExchangeSet } from './LanternExchangeSet'
import { Html, OrbitControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Color, DirectionalLight as ThreeDirectionalLight, MathUtils, OrthographicCamera, PerspectiveCamera as ThreePerspectiveCamera, Vector3 } from 'three'
import { BUDGETS } from '@chisel/contracts/budgets'
import type { ConstructionLayout, InteriorVolume } from '@chisel/contracts/constructionKit'
import type { PackCatalog, WorldPropEntry } from '@chisel/contracts/catalog'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from '@chisel/contracts/packs'
import { PALETTE_REGIONS } from '@chisel/contracts/palette'
import { PolyAvatar, PolyProp } from '../avatar/PolyAvatar'
import { selectionFromPreset, type PolyPartIndex } from '../avatar/composePolyAvatar'
import {
  createMergedPolyMaterial,
  createMergedTranslucentPolyMaterial,
  createPolyMaterial,
  setPolyMaterialGrain,
  setPolyMaterialInteriorVolumes,
  setPolyMaterialMetalRoughness,
  setPolyMaterialSpecular,
  setPolyMaterialWetness,
  type PolyOptics,
} from '../avatar/polyMaterial'
import { DIORAMA_SPACING, isFloorTileId, SCENE_BACKDROPS, SCENE_DEPTH, SCENE_LAYOUTS, SCENE_WIDTH, type ContextSceneLayout, type PropPlacement } from './sceneLayouts'
import { SCENE_CAMERAS, stagePropKind, stagePropPalette, STAGE_LOOK, type StageContext } from './stageLook'
import { packLookFor, stageLightingFor, type StageLighting } from './stageLighting'
import { ContextTerrain } from './sceneTerrain'
import { CornerCafeSkyline } from './CornerCafeSkyline'
import { StageStaticChunks, type StaticChunkLook } from './StageStaticBatch'
import { StagePropShadows } from './StagePropShadows'
import { COLOR_DIRECTION, propPaletteFor } from '@chisel/contracts/colorDirection'
import { isLargeLayout, ROUTE_FOV_DEG, type routeView } from '@chisel/contracts/routeView'
import { partitionStagePlacements, type StagePropPlacement, type StaticChunkItem } from './stageBatches'
import { layoutGroundRect, NO_FOG, routeAtmosphere, type StageFogSettings } from './stageAtmosphere'
import { RouteAtmosphereSet, StageFog } from './AtmosphereSet'
import { LIGHT_MAPS } from '@chisel/contracts/lightMap'
import { layoutHalos, propEmissives, propTranslucent } from './stageLightMap'
import { StageHalos } from './StageHalos'
import { StagePostProcessing } from './StagePostProcessing'
import { StageParticles } from './StageParticles'
import { StageDecals } from './StageDecals'
import { routeCastFor, routeLightsFor } from './routeCast'

export interface MultiContextStageProps {
  catalogs: PackCatalog[]
  index: PolyPartIndex
  activeContext: StageContext
  shadowMode: 'blob' | 'none'
  closeView: boolean
  kitLayout?: ConstructionLayout
  showRoofs?: boolean
  preview?: ReturnType<typeof routeView>
}

interface ShadowBounds {
  center: readonly [number, number, number]
  halfSpan: number
}

const AMBIENT_CLIP_ORDER = ['Idle', 'Hover', 'Spin', 'Sweep', 'Swing', 'Loop', 'Pulse', 'Active', 'Open', 'Closed', 'Down', 'Armed']
/** Glazing of the props with large windows. The pack light maps set the emissive regions. */
const STAGE_GLASS: Readonly<Partial<Record<string, number>>> = {
  prop_city_bus: 0.75,
  prop_corner_bistro: 0.42,
  prop_market_bakery: 0.40,
}

function stageOptics(context: ContextPackKey, id: string): PolyOptics | undefined {
  const glows = propEmissives(LIGHT_MAPS[context], id)
  const translucent = propTranslucent(LIGHT_MAPS[context], id)
  const eyeEmits = glows.some((g) => g.region === 'eye')
  // Give every non-emissive glazed prop subtle Fresnel sky reflection by default so windshields,
  // storefronts, conservatories, and casement windows catch crisp Synty-style highlights.
  const glass = STAGE_GLASS[id] ?? (eyeEmits || translucent ? undefined : 0.68)
  return glass === undefined && glows.length === 0 && !translucent
    ? undefined
    : {
        glass,
        ...(glows.length > 0 ? { glows } : {}),
        ...(translucent ? { translucent } : {}),
      }
}

function pickAmbientClip(prop: WorldPropEntry): string | undefined {
  const clips = prop.clips
  if (!clips || clips.length === 0) return undefined
  for (const candidate of AMBIENT_CLIP_ORDER) {
    if (clips.includes(candidate)) return candidate
  }
  return clips[0]
}

function Diorama({
  catalog,
  index,
  blobShadow,
  sunShadows,
  label,
  showBackdrop,
  showBackdropLayer,
  kitLayout,
  showRoofs,
  specular,
  metalRoughness,
  interiorVolumes,
  onChunksCommitted,
}: {
  catalog: PackCatalog
  index: PolyPartIndex
  blobShadow: boolean
  sunShadows: boolean
  label: boolean
  showBackdrop: boolean
  showBackdropLayer: boolean
  kitLayout?: ConstructionLayout
  showRoofs?: boolean
  /** Specular scale of every prop material of the diorama (see `StageLighting.specular`). */
  specular: number
  metalRoughness: number
  interiorVolumes?: readonly InteriorVolume[]
  onChunksCommitted?: () => void
}) {
  const context = catalog.pack as ContextPackKey
  const allLayoutProps = useMemo<readonly StagePropPlacement[]>(
    () => (kitLayout ? kitLayout.props : SCENE_LAYOUTS[context].props),
    [context, kitLayout],
  )
  const visibleLayoutProps = useMemo<readonly StagePropPlacement[]>(
    () => allLayoutProps.filter((p) => {
      if (kitLayout && !showRoofs && p.hideWithRoof) return false
      if (kitLayout && !showBackdropLayer && p.backdrop) return false
      return true
    }),
    [allLayoutProps, kitLayout, showRoofs, showBackdropLayer],
  )
  const layout = useMemo<ContextSceneLayout>(
    () => (kitLayout
      ? { ...kitLayout, props: visibleLayoutProps, avatars: showBackdropLayer ? routeCastFor(context, kitLayout.id) : [] }
      : SCENE_LAYOUTS[context]),
    [context, kitLayout, showBackdropLayer, visibleLayoutProps],
  )
  const allPlacements = useMemo<readonly StagePropPlacement[]>(
    () => (showBackdrop ? [...allLayoutProps, ...SCENE_BACKDROPS[context]] : allLayoutProps),
    [allLayoutProps, context, showBackdrop],
  )
  const avatarPlans = useMemo(() => {
    const byId = new Map(catalog.presets.map((p) => [p.id, p]))
    return layout.avatars.map((slot, i) => {
      const preset = slot.presetId !== undefined ? byId.get(slot.presetId) : catalog.presets[i]
      if (!preset) throw new Error(`Missing avatar preset "${slot.presetId ?? i}" in "${context}" catalog.`)
      const base = selectionFromPreset(preset)
      const isHumanoidRouteCast = Boolean(kitLayout) && context !== 'monsters' && preset.rigId === 'ual1'
      const proportions = isHumanoidRouteCast
        ? {
            ...base.proportions,
            headScale: base.proportions.headScale * 1.07,
            shoulderWidth: base.proportions.shoulderWidth * 1.07,
            torsoBulk: base.proportions.torsoBulk * 1.08,
            limbThickness: base.proportions.limbThickness * 1.14,
            handScale: (base.proportions.handScale ?? 1) * 1.08,
            footScale: (base.proportions.footScale ?? 1) * 1.08,
          }
        : base.proportions
      return {
        key: `${preset.id}-${i}`,
        slot,
        selection: {
          ...base,
          proportions,
          clip: slot.clip ?? base.clip,
          palette: slot.palette ? { ...base.palette, ...slot.palette } : base.palette,
          heldRight: slot.unarmed ? null : base.heldRight,
          heldLeft: slot.heldLeft ?? (slot.unarmed ? null : base.heldLeft),
        },
      }
    })
  }, [catalog, context, kitLayout, layout.avatars])
  const propById = useMemo(() => new Map(catalog.props.map((p) => [p.id, p])), [catalog.props])
  const isTranslucent = useCallback(
    (id: string) => Boolean(propTranslucent(LIGHT_MAPS[context], id)),
    [context],
  )
  const isSmooth = useCallback(
    (id: string) => /(?:missile|booster|humvee|mlrs|sub_vls|jet_fighter|destroyer|sam_battery|record_flag)/.test(id),
    [],
  )
  const partitioned = useMemo(
    () => partitionStagePlacements({
      placements: allPlacements,
      props: propById,
      layoutPropCount: allLayoutProps.length,
      isTranslucent,
      isSmooth,
    }),
    [allLayoutProps.length, allPlacements, isSmooth, isTranslucent, propById],
  )
  const lookFor = useMemo(() => {
    const overrides = COLOR_DIRECTION.packs[context].props.overrides
    const tint = new Color(STAGE_LOOK[context].glow)
    const { backdropTint } = COLOR_DIRECTION.packs[context].stage.environment
    const cache = new Map<string, StaticChunkLook>()
    return ({ item, isBackdrop }: Pick<StaticChunkItem, 'item' | 'isBackdrop'>): StaticChunkLook => {
      const cacheKey = isBackdrop ? `backdrop:${item.id}` : item.id
      const cached = cache.get(cacheKey)
      if (cached) return cached
      let look: StaticChunkLook
      if (isBackdrop) {
        const kind = stagePropKind(item.id, isFloorTileId(item.id))
        const source = overrides[item.id] ? propPaletteFor(context, item.id) : stagePropPalette(context, kind)
        const palette = { ...source }
        for (const role of PALETTE_REGIONS) {
          palette[role] = `#${new Color(source[role]).lerp(tint, backdropTint).getHexString()}`
        }
        look = { palette }
      } else {
        const palette = kitLayout || overrides[item.id]
          ? propPaletteFor(context, item.id)
          : stagePropPalette(context, stagePropKind(item.id, isFloorTileId(item.id)))
        look = { palette, optics: stageOptics(context, item.id) }
      }
      cache.set(cacheKey, look)
      return look
    }
  }, [context, kitLayout])
  const mergedMaterial = useMemo(() => createMergedPolyMaterial(), [])
  const smoothMaterial = useMemo(() => createMergedPolyMaterial(), [])
  const translucentMaterial = useMemo(() => createMergedTranslucentPolyMaterial(), [])
  useEffect(() => () => {
    mergedMaterial.dispose()
    smoothMaterial.dispose()
    translucentMaterial.dispose()
  }, [mergedMaterial, smoothMaterial, translucentMaterial])
  const animatedMaterials = useMemo(() => {
    const result: Record<string, ReturnType<typeof createPolyMaterial>> = {}
    for (const entry of partitioned.animated) {
      const key = entry.isBackdrop ? `backdrop:${entry.item.id}` : entry.item.id
      if (result[key]) continue
      const { palette, optics } = lookFor(entry)
      result[key] = createPolyMaterial(palette, optics)
    }
    return result
  }, [lookFor, partitioned.animated])
  const interiorWeight = !kitLayout || showRoofs ? 1 : 0.35
  // Uniforms only, so a look or roof change compiles no shader and keeps the materials.
  const wetness = context === 'cyberpunk' ? 1 : 0
  const grain = context === 'sim' ? 0.14 : 1
  useLayoutEffect(() => {
    setPolyMaterialSpecular(mergedMaterial, specular)
    setPolyMaterialMetalRoughness(mergedMaterial, metalRoughness)
    setPolyMaterialGrain(mergedMaterial, grain)
    setPolyMaterialWetness(mergedMaterial, wetness)
    setPolyMaterialInteriorVolumes(mergedMaterial, interiorVolumes, interiorWeight)
    setPolyMaterialSpecular(smoothMaterial, specular)
    setPolyMaterialMetalRoughness(smoothMaterial, metalRoughness)
    setPolyMaterialGrain(smoothMaterial, 0)
    setPolyMaterialWetness(smoothMaterial, wetness)
    setPolyMaterialInteriorVolumes(smoothMaterial, interiorVolumes, interiorWeight)
    for (const material of Object.values(animatedMaterials)) {
      setPolyMaterialSpecular(material, specular)
      setPolyMaterialMetalRoughness(material, metalRoughness)
      setPolyMaterialGrain(material, grain)
      setPolyMaterialWetness(material, wetness)
      setPolyMaterialInteriorVolumes(material, interiorVolumes, interiorWeight)
    }
  }, [animatedMaterials, grain, interiorVolumes, interiorWeight, mergedMaterial, metalRoughness, smoothMaterial, specular, wetness])
  useEffect(() => () => Object.values(animatedMaterials).forEach((material) => material.dispose()), [animatedMaterials])
  // When sun shadows are active, static chunks cast true sun shadows, so blob discs render only for animated props.
  const blobShadowPlacements = useMemo(
    () => (sunShadows
      ? partitioned.animated.filter((a) => !a.isBackdrop && (!kitLayout || showRoofs || !a.hideWithRoof)).map((a) => a.placement)
      : visibleLayoutProps),
    [kitLayout, partitioned.animated, showRoofs, sunShadows, visibleLayoutProps],
  )
  // The halos of the visible layout props. The tinted backdrop pieces have none.
  const halos = useMemo(() => layoutHalos(visibleLayoutProps, LIGHT_MAPS[context]), [context, visibleLayoutProps])

  return (
    <group>
      {!kitLayout && <ContextTerrain context={context} width={layout.width} depth={layout.depth} />}
      {showBackdrop && (
        <mesh position={[0, -0.045, -50]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={sunShadows}>
          <planeGeometry args={[160, 160]} />
          <meshStandardMaterial color={STAGE_LOOK[context].ground[0]} roughness={1} />
        </mesh>
      )}
      {context === 'cyberpunk' && showBackdrop && <LanternExchangeSet />}
      {context === 'sim' && showBackdrop && <CornerCafeSkyline />}
      {blobShadow && blobShadowPlacements.length > 0 && <StagePropShadows placements={blobShadowPlacements} props={propById} />}
      {avatarPlans.map(({ key, slot, selection }, i) => (
        <PolyAvatar
          key={key}
          selection={selection}
          index={index}
          blobShadow={blobShadow && !slot.insideProp && slot.position[1] < 0.6}
          position={[slot.position[0], slot.position[1], slot.position[2]]}
          rotation={[0, slot.rotationY, 0]}
          timeOffset={slot.timeOffset ?? i * 0.7}
          holdPhase={slot.holdPhase}
        />
      ))}
      <StageStaticChunks
        chunks={partitioned.staticChunks}
        material={mergedMaterial}
        smoothMaterial={smoothMaterial}
        translucentMaterial={translucentMaterial}
        showRoofs={Boolean(showRoofs)}
        showBackdrop={showBackdropLayer}
        castShadows={sunShadows}
        receiveShadows={sunShadows}
        lookFor={lookFor}
        onChunksCommitted={onChunksCommitted}
      />
      {partitioned.animated.map(({ key, item, placement, placementIndex, hideWithRoof, isBackdrop }) => {
        if (kitLayout && hideWithRoof && !showRoofs) return null
        if (kitLayout && placement.backdrop && !showBackdropLayer) return null
        const matKey = isBackdrop ? `backdrop:${item.id}` : item.id
        const material = animatedMaterials[matKey]
        if (!material) throw new Error(`Missing animated stage material "${matKey}" for "${item.id}".`)
        return (
          <PolyProp
            key={key}
            item={item}
            material={material}
            position={[placement.position[0], placement.position[1], placement.position[2]]}
            rotation={[0, placement.rotationY ?? 0, 0]}
            // Always set the scale. A reused element keeps an old scale when the prop is undefined.
            scale={placement.scale ? [...placement.scale] : [1, 1, 1]}
            clip={placement.clip ?? pickAmbientClip(item)}
            timeOffset={placement.timeOffset ?? placementIndex * 0.45}
          />
        )
      })}
      <StageHalos halos={halos} />
      {label && (
        <Html position={[0, -0.45, layout.depth / 2 + 0.45]} center className="stage-scene-label" style={{ pointerEvents: 'none' }}>
          {catalog.label}
        </Html>
      )}
    </group>
  )
}

/**
 * The lights of the stage, from the look data, plus event-driven static-baked sun shadows.
 * The key is the first directional light, so the palette shader reads it as the sun.
 * `gl.shadowMap.autoUpdate` stays `false` so steady-state frames pay 0 shadow-pass draw calls;
 * any terrain, chunk, or roof mutation bumps `shadowRevision` to trigger a single clean rebake.
 */
function StageLights({
  context,
  lighting,
  sunShadows,
  shadowBounds,
  shadowRevision,
}: {
  context: StageContext
  lighting: StageLighting
  sunShadows: boolean
  shadowBounds: ShadowBounds
  shadowRevision: string
}) {
  const { hemisphere, key, directionals } = lighting
  const practicals = context === 'all' || !lighting.practicals ? [] : COLOR_DIRECTION.packs[context].stage.practicals
  const gl = useThree((state) => state.gl)
  const size = useThree((state) => state.size)
  const keyLightRef = useRef<ThreeDirectionalLight>(null)
  const bakesRef = useRef(0)

  const mobileMapSize = BUDGETS.mobilePolicy.staticShadowMapSize ?? 1024
  const mapSize = size.width <= 640 ? mobileMapSize : 3072
  const keyPosition = useMemo<[number, number, number]>(() => {
    const dir = new Vector3(...key.position).normalize()
    const dist = 48
    return [
      shadowBounds.center[0] + dir.x * dist,
      shadowBounds.center[1] + dir.y * dist,
      shadowBounds.center[2] + dir.z * dist,
    ]
  }, [key.position, shadowBounds.center])

  const lightTarget = useMemo(() => new Vector3(), [])
  useLayoutEffect(() => {
    const prevAutoUpdate = gl.shadowMap.autoUpdate
    const prevEnabled = gl.shadowMap.enabled
    gl.shadowMap.enabled = sunShadows
    gl.shadowMap.autoUpdate = false
    const light = keyLightRef.current
    if (light) {
      if (light.parent && light.target.parent !== light.parent) {
        light.parent.add(light.target)
      }
      lightTarget.set(...shadowBounds.center)
      light.target.position.copy(lightTarget)
      light.target.updateMatrixWorld(true)
      light.updateMatrixWorld(true)
      if (light.shadow.mapSize.width !== mapSize || light.shadow.mapSize.height !== mapSize) {
        light.shadow.mapSize.set(mapSize, mapSize)
        light.shadow.map?.dispose()
        light.shadow.map = null
      }
      const cam = light.shadow.camera
      cam.left = -shadowBounds.halfSpan
      cam.right = shadowBounds.halfSpan
      cam.top = shadowBounds.halfSpan
      cam.bottom = -shadowBounds.halfSpan
      cam.near = 2
      cam.far = 140
      cam.updateProjectionMatrix()
    }
    if (sunShadows) {
      gl.shadowMap.needsUpdate = true
      bakesRef.current += 1
    }
    ;(globalThis as unknown as { __chiselShadowState?: unknown }).__chiselShadowState = {
      enabled: sunShadows,
      autoUpdate: gl.shadowMap.autoUpdate,
      mapSize,
      bakes: bakesRef.current,
    }
    return () => {
      gl.shadowMap.autoUpdate = prevAutoUpdate
      gl.shadowMap.enabled = prevEnabled
    }
  }, [gl, lightTarget, mapSize, shadowBounds, shadowRevision, sunShadows, keyPosition])

  return (
    <>
      <hemisphereLight args={[hemisphere.sky, hemisphere.ground, hemisphere.intensity]} />
      <directionalLight
        ref={keyLightRef}
        position={keyPosition}
        intensity={key.intensity}
        color={key.color}
        castShadow={sunShadows}
        shadow-mapSize-width={mapSize}
        shadow-mapSize-height={mapSize}
        shadow-bias={-0.00035}
        shadow-normalBias={0.025}
        shadow-radius={1.5}
      />
      {practicals.map((light) => <pointLight key={light.position.join(',')} {...light} />)}
      {directionals.map((light) => <directionalLight key={light.position.join(',')} position={[...light.position]} intensity={light.intensity} color={light.color} />)}
    </>
  )
}

/** The only writer of the tone-mapping exposure of the stage canvas. It restores the old value on unmount. */
function StageExposure({ exposure }: { exposure: number }) {
  const gl = useThree((state) => state.gl)
  useLayoutEffect(() => {
    const previous = gl.toneMappingExposure
    gl.toneMappingExposure = exposure
    return () => { gl.toneMappingExposure = previous }
  }, [exposure, gl])
  return null
}

const ROW_GAP = SCENE_DEPTH + 5
const STAGE_BOTTOM = -0.8

function stageFrame(context: StageContext, columns: number, catalog?: PackCatalog, kitLayout?: ConstructionLayout) {
  const direction = new Vector3(...(kitLayout?.view ?? STAGE_LOOK[context].view)).normalize()
  const right = new Vector3(0, 1, 0).cross(direction).normalize()
  const up = new Vector3().crossVectors(direction, right)
  const point = new Vector3()
  let left = Infinity
  let low = Infinity
  let rightmost = -Infinity
  let high = -Infinity

  const include = (
    min: readonly [number, number, number],
    max: readonly [number, number, number],
    position: readonly [number, number, number] = [0, 0, 0],
    rotation = 0,
    scale: readonly [number, 1, number] = [1, 1, 1],
  ) => {
    const sin = Math.sin(rotation)
    const cos = Math.cos(rotation)
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          point.set(
            position[0] + cos * x * scale[0] + sin * z * scale[2],
            position[1] + y,
            position[2] - sin * x * scale[0] + cos * z * scale[2],
          )
          const horizontal = right.dot(point)
          const vertical = up.dot(point)
          left = Math.min(left, horizontal)
          rightmost = Math.max(rightmost, horizontal)
          low = Math.min(low, vertical)
          high = Math.max(high, vertical)
        }
      }
    }
  }

  if (context === 'all') {
    const rows = Math.ceil(CONTEXT_PACK_KEYS.length / columns)
    const width = (columns - 1) * DIORAMA_SPACING + SCENE_WIDTH
    const depth = (rows - 1) * ROW_GAP + SCENE_DEPTH + 1
    include([-width / 2, STAGE_BOTTOM, -depth / 2], [width / 2, 5, depth / 2])
  } else {
    const layout = kitLayout ?? SCENE_LAYOUTS[context]
    if (!kitLayout || !catalog) {
      const x = layout.width / 2 + 0.15
      const z = layout.depth / 2 + 0.15
      include([-x, STAGE_BOTTOM, -z], [x, 0, z])
    }
    const props = new Map(catalog?.props.map((prop) => [prop.id, prop.bounds]))
    const placements: readonly StagePropPlacement[] = layout.props
    for (const placement of placements) {
      // Distant backdrop skyline pieces never shrink the overview camera framing.
      if (placement.backdrop) continue
      const bounds = props.get(placement.id)
      if (bounds) include(bounds.min, bounds.max, placement.position, placement.rotationY, placement.scale)
    }
    if ('avatars' in layout) {
      for (const avatar of layout.avatars) include([-0.8, 0, -0.8], [0.8, 2.55, 0.8], avatar.position)
    }
  }

  const center = right.multiplyScalar((left + rightmost) / 2).addScaledVector(up, (low + high) / 2)
  return { center, direction, width: rightmost - left, height: high - low }
}

function StageCamera({
  context, columns, reset, catalog, closeView, kitLayout,
}: { context: StageContext; columns: number; reset: number; catalog?: PackCatalog; closeView: boolean; kitLayout?: ConstructionLayout }) {
  const set = useThree((state) => state.set)
  const size = useThree((state) => state.size)
  const frame = useMemo(() => stageFrame(context, columns, catalog, kitLayout), [catalog, columns, context, kitLayout])
  const sceneCamera = context !== 'all' && closeView ? SCENE_CAMERAS[context] : null
  const portrait = size.width < size.height ? sceneCamera?.portrait : undefined
  const close = portrait ?? sceneCamera
  const target = useMemo(() => close ? new Vector3(...close.target) : frame.center, [close, frame])
  const isClose = close !== null
  const camera = useMemo(
    () => isClose ? new ThreePerspectiveCamera(50, 1, 0.22, 140) : new OrthographicCamera(-1, 1, 1, -1, 1, 220),
    [isClose],
  )

  useLayoutEffect(() => {
    if (close && camera instanceof ThreePerspectiveCamera) {
      camera.position.set(...close.position)
      camera.lookAt(target)
      camera.aspect = size.width / Math.max(size.height, 1)
      const aspect = MathUtils.clamp(size.width / Math.max(size.height, 1), 0.4, 1)
      const halfAngle = Math.atan(Math.tan(MathUtils.degToRad(portrait?.halfAngle ?? 22)) / aspect)
      camera.fov = Math.min(73, 2 * MathUtils.radToDeg(halfAngle))
    } else if (camera instanceof OrthographicCamera) {
      camera.position.copy(frame.center).addScaledVector(frame.direction, 100)
      camera.lookAt(frame.center)
      camera.left = -size.width / 2
      camera.right = size.width / 2
      camera.top = size.height / 2
      camera.bottom = -size.height / 2
      const margin = isLargeLayout(kitLayout) ? 1.035 : context === 'all' ? 1.13 : 1.15
      camera.zoom = Math.min(size.width / frame.width, size.height / frame.height) / margin
    }
    camera.updateProjectionMatrix()
    set({ camera })
  }, [camera, close, context, frame, kitLayout, portrait, reset, set, size.width, size.height, target])

  return (
    <OrbitControls
      key={`${context}-${kitLayout?.id ?? ''}-${reset}-${closeView}-${size.width}-${size.height}`}
      camera={camera}
      target={target}
      enablePan={false}
      minZoom={4}
      maxZoom={160}
      minDistance={3}
      maxDistance={close ? 35 : Infinity}
      maxPolarAngle={Math.PI / 2.1}
    />
  )
}

function RouteCamera({ position, target }: ReturnType<typeof routeView>) {
  const set = useThree((state) => state.set)
  const size = useThree((state) => state.size)
  const camera = useMemo(() => new ThreePerspectiveCamera(ROUTE_FOV_DEG, 1, 0.22, 160), [])
  useLayoutEffect(() => {
    camera.position.set(...position)
    camera.lookAt(...target)
    camera.aspect = size.width / Math.max(1, size.height)
    camera.updateProjectionMatrix()
    set({ camera })
  }, [camera, position, target, set, size.width, size.height])
  return null
}

export function MultiContextStage({
  catalogs, index, activeContext, shadowMode, reset, closeView, kitLayout, showRoofs, preview,
}: MultiContextStageProps & { reset: number }) {
  const shown = activeContext === 'all' ? CONTEXT_PACK_KEYS : [activeContext]
  const width = useThree((state) => state.size.width)
  const columns = width < 710 ? 2 : 3
  const rows = Math.ceil(shown.length / columns)
  const environment = activeContext === 'all' ? undefined : COLOR_DIRECTION.packs[activeContext].stage.environment
  const look = STAGE_LOOK[activeContext]
  const kitCatalog = kitLayout && catalogs.find((item) => item.pack === activeContext)
  const lighting = useMemo(() => stageLightingFor(activeContext, kitLayout), [activeContext, kitLayout])
  const groundRect = useMemo(() => {
    if (!kitLayout || !kitCatalog || activeContext === 'all') return null
    const props = new Map(kitCatalog.props.map((prop) => [prop.id, prop]))
    return layoutGroundRect(kitLayout.props, props)
  }, [activeContext, kitCatalog, kitLayout])
  const atmosphere = useMemo(() => {
    if (!kitLayout || !environment || !groundRect || activeContext === 'all') return null
    return routeAtmosphere(packLookFor(activeContext, kitLayout).route, environment.groundPatch, groundRect)
  }, [activeContext, environment, groundRect, kitLayout])
  const shadowBounds = useMemo<ShadowBounds>(() => {
    // In route view, anchor a tight 64m shadow box around the active corridor (quantized to 4m steps
    // to match our scrolling-world contract) so even 100m+ coastal maps keep crisp texel density.
    if (preview) {
      const dx = preview.target[0] - preview.position[0]
      const dz = preview.target[2] - preview.position[2]
      const len = Math.hypot(dx, dz) || 1
      const focusX = preview.position[0] + (dx / len) * 14
      const focusZ = preview.position[2] + (dz / len) * 14
      const snap = (v: number) => Math.round(v / 4) * 4
      return { center: [snap(focusX), 0, snap(focusZ)], halfSpan: 24 }
    }
    if (!groundRect) return { center: [0, 0, 0], halfSpan: 11 }
    const cx = (groundRect.minX + groundRect.maxX) / 2
    const cz = (groundRect.minZ + groundRect.maxZ) / 2
    const halfW = (groundRect.maxX - groundRect.minX) / 2
    const halfD = (groundRect.maxZ - groundRect.minZ) / 2
    return {
      center: [cx, 0, cz],
      halfSpan: Math.min(56, Math.max(10, Math.max(halfW, halfD) + 5)),
    }
  }, [groundRect, preview])
  const sunShadows = shadowMode !== 'none' && activeContext !== 'all' && BUDGETS.mobilePolicy.shadowMaps
  const shadowRevision = `${activeContext}:${kitLayout?.id ?? 'default'}:${Boolean(showRoofs)}:${shadowBounds.center.join(',')}:${shadowBounds.halfSpan}`
  // A kit layout keeps a fog with no effect in the overview, so the route view compiles no shader.
  const fog: StageFogSettings | null = closeView && environment ? { color: look.glow, near: environment.fog[0], far: environment.fog[1] }
    : atmosphere ? (preview ? atmosphere.fog : NO_FOG(look.glow))
      : null

  const useDesktopPost = Boolean(preview) && width > 640
  const routeLights = useDesktopPost && activeContext !== 'all' ? routeLightsFor(activeContext, kitLayout?.id) : []

  return (
    <>
      <StageFog fog={fog} />
      <StageExposure exposure={lighting.exposure} />
      {useDesktopPost && <StagePostProcessing context={activeContext} />}
      {useDesktopPost && activeContext !== 'all' && <StageParticles context={activeContext} layoutId={kitLayout?.id} />}
      {Boolean(preview) && activeContext !== 'all' && <StageDecals context={activeContext} layoutId={kitLayout?.id} />}
      {routeLights.map((pl, idx) => (
        <pointLight key={`rpl-${idx}`} position={[...pl.position]} color={pl.color} intensity={pl.intensity} distance={pl.distance} decay={2} />
      ))}
      {preview && atmosphere && <RouteAtmosphereSet atmosphere={atmosphere} specular={lighting.specular} sun={lighting.key.position} />}
      <StageLights
        context={activeContext}
        lighting={lighting}
        sunShadows={sunShadows}
        shadowBounds={shadowBounds}
        shadowRevision={shadowRevision}
      />
      {preview ? <RouteCamera {...preview} /> : (
        <StageCamera
          context={activeContext}
          columns={columns}
          reset={reset}
          closeView={closeView}
          kitLayout={kitLayout}
          catalog={catalogs.find((item) => item.pack === activeContext)}
        />
      )}
      {shown.map((key, i) => {
        const catalog = catalogs.find((item) => item.pack === key)
        if (!catalog) throw new Error(`The "${key}" pack catalog is missing.`)
        const row = Math.floor(i / columns)
        const count = Math.min(columns, shown.length - row * columns)
        const x = (i % columns - (count - 1) / 2) * DIORAMA_SPACING
        const z = (row - (rows - 1) / 2) * ROW_GAP
        return (
          <group key={key} position={[x, 0, z]}>
            <Diorama
              catalog={catalog}
              index={index}
              blobShadow={shadowMode === 'blob'}
              sunShadows={sunShadows}
              label={shown.length > 1}
              showBackdrop={closeView && activeContext !== 'all'}
              showBackdropLayer={Boolean(preview)}
              kitLayout={kitLayout}
              showRoofs={showRoofs}
              specular={lighting.specular}
              metalRoughness={lighting.metalRoughness ?? 0.34}
              interiorVolumes={kitLayout?.interiorVolumes}
            />
          </group>
        )
      })}
    </>
  )
}
