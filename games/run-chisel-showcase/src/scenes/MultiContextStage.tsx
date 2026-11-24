import { LanternExchangeSet } from './LanternExchangeSet'
import { Html, OrbitControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { Color, MathUtils, OrthographicCamera, PerspectiveCamera as ThreePerspectiveCamera, Vector3 } from 'three'
import type { ConstructionLayout } from '@chisel/contracts/constructionKit'
import type { PackCatalog, WorldPropEntry } from '@chisel/contracts/catalog'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from '@chisel/contracts/packs'
import { PALETTE_REGIONS } from '@chisel/contracts/palette'
import { PolyAvatar, PolyProp } from '../avatar/PolyAvatar'
import { selectionFromPreset, type PolyPartIndex } from '../avatar/composePolyAvatar'
import { createMergedPolyMaterial, createPolyMaterial, setPolyMaterialSpecular, type PolyOptics } from '../avatar/polyMaterial'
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
import { layoutHalos, propEmissive } from './stageLightMap'
import { StageHalos } from './StageHalos'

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

const AMBIENT_CLIP_ORDER = ['Idle', 'Hover', 'Spin', 'Sweep', 'Swing', 'Loop', 'Pulse', 'Active', 'Open', 'Closed', 'Down', 'Armed']
/** Glazing of the props with large windows. The pack light maps set the emissive regions. */
const STAGE_GLASS: Readonly<Partial<Record<string, number>>> = {
  prop_city_bus: 0.75,
  prop_corner_bistro: 0.42,
  prop_market_bakery: 0.40,
}

function stageOptics(context: ContextPackKey, id: string): PolyOptics | undefined {
  const glass = STAGE_GLASS[id]
  const glow = propEmissive(LIGHT_MAPS[context], id)
  return glass === undefined && !glow ? undefined : { glass, glow }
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
  label,
  showBackdrop,
  kitLayout,
  showRoofs,
  specular,
}: {
  catalog: PackCatalog
  index: PolyPartIndex
  blobShadow: boolean
  label: boolean
  showBackdrop: boolean
  kitLayout?: ConstructionLayout
  showRoofs?: boolean
  /** Specular scale of every prop material of the diorama (see `StageLighting.specular`). */
  specular: number
}) {
  const context = catalog.pack as ContextPackKey
  const allLayoutProps = useMemo<readonly StagePropPlacement[]>(
    () => (kitLayout ? kitLayout.props : SCENE_LAYOUTS[context].props),
    [context, kitLayout],
  )
  const visibleLayoutProps = useMemo<readonly StagePropPlacement[]>(
    () => (kitLayout && !showRoofs ? allLayoutProps.filter(({ hideWithRoof }) => !hideWithRoof) : allLayoutProps),
    [allLayoutProps, kitLayout, showRoofs],
  )
  const layout = useMemo<ContextSceneLayout>(
    () => (kitLayout ? { ...kitLayout, props: visibleLayoutProps, avatars: [] } : SCENE_LAYOUTS[context]),
    [context, kitLayout, visibleLayoutProps],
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
      return {
        key: `${preset.id}-${i}`,
        slot,
        selection: {
          ...base,
          clip: slot.clip ?? base.clip,
          palette: slot.palette ? { ...base.palette, ...slot.palette } : base.palette,
          heldRight: slot.unarmed ? null : base.heldRight,
          heldLeft: slot.heldLeft ?? (slot.unarmed ? null : base.heldLeft),
        },
      }
    })
  }, [catalog, context, layout.avatars])
  const propById = useMemo(() => new Map(catalog.props.map((p) => [p.id, p])), [catalog.props])
  const partitioned = useMemo(
    () => partitionStagePlacements({ placements: allPlacements, props: propById, layoutPropCount: allLayoutProps.length }),
    [allLayoutProps.length, allPlacements, propById],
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
  useEffect(() => () => mergedMaterial.dispose(), [mergedMaterial])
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
  // A uniform, so a look change compiles no shader and keeps the materials.
  useLayoutEffect(() => {
    setPolyMaterialSpecular(mergedMaterial, specular)
    for (const material of Object.values(animatedMaterials)) setPolyMaterialSpecular(material, specular)
  }, [animatedMaterials, mergedMaterial, specular])
  useEffect(() => () => Object.values(animatedMaterials).forEach((material) => material.dispose()), [animatedMaterials])
  // The halos of the visible layout props. The tinted backdrop pieces have none.
  const halos = useMemo(() => layoutHalos(visibleLayoutProps, LIGHT_MAPS[context]), [context, visibleLayoutProps])

  return (
    <group>
      {!kitLayout && <ContextTerrain context={context} width={layout.width} depth={layout.depth} />}
      {showBackdrop && (
        <mesh position={[0, -0.025, -50]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[160, 160]} />
          <meshStandardMaterial color={STAGE_LOOK[context].ground[0]} roughness={1} />
        </mesh>
      )}
      {context === 'cyberpunk' && showBackdrop && <LanternExchangeSet />}
      {context === 'sim' && showBackdrop && <CornerCafeSkyline />}
      {blobShadow && <StagePropShadows placements={visibleLayoutProps} props={propById} />}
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
        showRoofs={Boolean(showRoofs)}
        lookFor={lookFor}
      />
      {partitioned.animated.map(({ key, item, placement, placementIndex, hideWithRoof, isBackdrop }) => {
        if (kitLayout && hideWithRoof && !showRoofs) return null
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

/** The lights of the stage, from the look data. The key is the first directional light, so the palette shader reads it as the sun. */
function StageLights({ context, lighting }: { context: StageContext; lighting: StageLighting }) {
  const { hemisphere, key, directionals } = lighting
  const practicals = context === 'all' || !lighting.practicals ? [] : COLOR_DIRECTION.packs[context].stage.practicals
  return (
    <>
      <hemisphereLight args={[hemisphere.sky, hemisphere.ground, hemisphere.intensity]} />
      <directionalLight position={[...key.position]} intensity={key.intensity} color={key.color} />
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
    const placements: readonly PropPlacement[] = layout.props
    for (const placement of placements) {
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
    () => isClose ? new ThreePerspectiveCamera(50, 1, 0.06, 140) : new OrthographicCamera(-1, 1, 1, -1, 0.1, 220),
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
  const camera = useMemo(() => new ThreePerspectiveCamera(ROUTE_FOV_DEG, 1, 0.04, 160), [])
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
  const atmosphere = useMemo(() => {
    if (!kitLayout || !environment || activeContext === 'all') return null
    if (!kitCatalog) throw new Error(`The "${activeContext}" pack catalog is missing.`)
    const props = new Map(kitCatalog.props.map((prop) => [prop.id, prop]))
    return routeAtmosphere(packLookFor(activeContext, kitLayout).route, environment.groundPatch, layoutGroundRect(kitLayout.props, props))
  }, [activeContext, environment, kitCatalog, kitLayout])
  // A kit layout keeps a fog with no effect in the overview, so the route view compiles no shader.
  const fog: StageFogSettings | null = closeView && environment ? { color: look.glow, near: environment.fog[0], far: environment.fog[1] }
    : atmosphere ? (preview ? atmosphere.fog : NO_FOG(look.glow))
      : null

  return (
    <>
      <StageFog fog={fog} />
      <StageExposure exposure={lighting.exposure} />
      {preview && atmosphere && <RouteAtmosphereSet atmosphere={atmosphere} specular={lighting.specular} sun={lighting.key.position} />}
      <StageLights context={activeContext} lighting={lighting} />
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
            <Diorama catalog={catalog} index={index} blobShadow={shadowMode === 'blob'} label={shown.length > 1} showBackdrop={closeView && activeContext !== 'all'} kitLayout={kitLayout} showRoofs={showRoofs} specular={lighting.specular} />
          </group>
        )
      })}
    </>
  )
}
