import { z } from 'zod'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from '@chisel/contracts/packs'
import { isLargeLayout } from '@chisel/contracts/routeView'
import type { StageContext } from './stageLook'

/**
 * The light, exposure and route sky of the Context Stage, as data.
 *
 * Each pack has a `base` look. A pack can patch it for every large layout (`large`) and for one
 * layout (`layouts`, by layout id). A patch replaces only the fields it names; a layout patch goes
 * on top of the large patch. The base values of a pack with no patch give the stage its old look.
 *
 * The data is parsed once at module load, so a bad color, a negative intensity or an unknown field
 * fails at start, not as a wrong look.
 */

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a #rrggbb color.')
const vec3 = z.tuple([z.number(), z.number(), z.number()])
const intensity = z.number().nonnegative()

const directional = z.strictObject({ position: vec3, color: hex, intensity })
const hemisphere = z.strictObject({ sky: hex, ground: hex, intensity })

const lighting = z.strictObject({
  hemisphere,
  /** The sun. It is the first directional light, so the palette shader reads it as the key. */
  key: directional,
  /** Fill and rim lights after the key, in draw order. */
  directionals: z.array(directional).max(3).refine(
    (lights) => new Set(lights.map(({ position }) => position.join(','))).size === lights.length,
    'Two lights at one position are one light twice.',
  ),
  /** Draw the pack practicals of `color-direction.json` (point lights of the small scenes). */
  practicals: z.boolean(),
  /** Tone-mapping exposure of the stage canvas. Emissive regions and halos skip tone mapping, so it moves lit surfaces only. */
  exposure: z.number().min(0.5).max(2),
  /**
   * Scale of the direct specular light on the prop palette material (1 is the plain finish). A matte
   * value stops the white sheen of the sun and rim lights on large flat roofs at a grazing view.
   */
  specular: z.number().min(0).max(1),
  /** Optional roughness override for the `metal` palette region (default 0.34). */
  metalRoughness: z.number().min(0.08).max(1).optional(),
})

/** A ring of faceted low-poly clouds in the route sky. */
const clouds = z.strictObject({
  /** Number of cloud clusters around the horizon. */
  count: z.number().int().min(1).max(24),
  /** Sunlit top and shaded underside colors (sRGB). */
  light: hex,
  shade: hex,
  /** Elevation band of the cluster centers, in degrees above the horizon. */
  elevation: z.tuple([z.number().min(2).max(60), z.number().min(2).max(60)]).refine(([low, high]) => low <= high, 'Elevation must be [low, high].'),
  /** Seed of the cluster layout, so a pack has the same sky on every load. */
  seed: z.number().int().nonnegative(),
})

const fogOverride = z.strictObject({
  color: hex.optional(),
  near: z.number().positive().optional(),
  far: z.number().positive().optional(),
}).refine(
  (f) => f.near === undefined || f.far === undefined || f.far > f.near,
  'Fog far distance must exceed near distance.',
)

const route = z.strictObject({
  /** sRGB sky colors. The fog defaults to the horizon color, so the far ground meets the sky without a seam. */
  sky: z.strictObject({ horizon: hex, zenith: hex }),
  clouds: clouds.nullable(),
  /** Optional biome fog color/range override for this pack or layout. */
  fog: fogOverride.optional(),
})

const look = z.strictObject({ lighting, route })

const patch = z.strictObject({
  lighting: z.strictObject({
    hemisphere: hemisphere.partial().optional(),
    key: directional.partial().optional(),
    directionals: lighting.shape.directionals.optional(),
    practicals: z.boolean().optional(),
    exposure: lighting.shape.exposure.optional(),
    specular: lighting.shape.specular.optional(),
    metalRoughness: lighting.shape.metalRoughness,
  }).optional(),
  route: z.strictObject({
    sky: route.shape.sky.optional(),
    clouds: clouds.nullable().optional(),
    fog: fogOverride.optional(),
  }).optional(),
})

const packLook = z.strictObject({
  base: look,
  large: patch.optional(),
  layouts: z.record(z.string().regex(/^[a-z0-9_-]+$/), patch).optional(),
})

export type StageLighting = z.infer<typeof lighting>
export type DirectionalLight = z.infer<typeof directional>
export type CloudLayer = z.infer<typeof clouds>
export type RouteLook = z.infer<typeof route>
export type StageLookSpec = z.infer<typeof look>
export type StageLookPatch = z.infer<typeof patch>
export type PackLook = z.infer<typeof packLook>

const { packs, ambientGround, overview } = COLOR_DIRECTION
const pack = (key: ContextPackKey) => packs[key].stage.look

/** Parses the look of every pack. It throws on a missing pack, a bad value or an unknown field. */
export function parsePackLooks(raw: unknown): Record<ContextPackKey, PackLook> {
  return z.record(z.enum(CONTEXT_PACK_KEYS), packLook).parse(raw)
}

/** The old shared light rig: a day rig and a night rig, with the pack key, fill and rim colors. */
const SUN = [-5, 9, 4] as const
const RIM = [4, 6, -6] as const
const FILL = [4, 3, 3] as const
function dayLighting(colors: { key: string; fill: string; rim: string }): StageLighting {
  return {
    hemisphere: { sky: colors.fill, ground: ambientGround, intensity: 1.15 },
    key: { position: [...SUN], color: colors.key, intensity: 2.9 },
    directionals: [
      { position: [...FILL], color: colors.fill, intensity: 0.56 },
      { position: [...RIM], color: colors.rim, intensity: 1.4 },
    ],
    practicals: true,
    exposure: 1,
    specular: 1,
  }
}
function nightLighting(colors: { key: string; fill: string }): StageLighting {
  return {
    hemisphere: { sky: colors.fill, ground: ambientGround, intensity: 0.82 },
    key: { position: [...SUN], color: colors.key, intensity: 1.65 },
    directionals: [],
    practicals: true,
    exposure: 1,
    specular: 1,
  }
}

/** Faceted cumulus for the day packs: a warm white top and a cool blue-grey underside. */
const DAY_CLOUDS = { count: 9, light: '#fbf6ea', shade: '#a9bccf', elevation: [6, 20] } as const

/**
 * Round-nine parity look. The day packs (Medieval, WW2, Sim) get a stronger warm sun against a weaker
 * cool sky fill, so lit and shaded faces separate, a matte finish against roof glare, and clouds.
 * Cyberpunk gets a purple city haze and a magenta and cyan rim on its large layouts. The Monsters
 * Skullgate canyon gets a dusty day sky and a warm sun.
 */
export const PACK_LOOKS: Readonly<Record<ContextPackKey, PackLook>> = parsePackLooks({
  medieval: {
    base: {
      lighting: {
        ...dayLighting(pack('medieval')),
        hemisphere: { sky: pack('medieval').fill, ground: '#6b5f55', intensity: 0.95 },
        key: { position: [-5, 8, 5], color: pack('medieval').key, intensity: 3.35 },
        specular: 0.45,
        metalRoughness: 0.30,
      },
      route: {
        sky: { horizon: '#d6dfd8', zenith: '#4c86c6' },
        clouds: { ...DAY_CLOUDS, seed: 11 },
      },
    },
    layouts: {
      harrowgate: {
        lighting: {
          // Front-left (+X) golden-hour 3/4 sun carrying crisp cast shadows against a cool cerulean-lavender
          // sky hemisphere, with disciplined unshadowed fill/rim so shadowed limestone keeps rich violet-slate depth.
          hemisphere: { sky: '#94c0f4', ground: '#5c526e', intensity: 1.04 },
          key: { position: [9.0, 7.6, -10.5], color: '#ffe0ab', intensity: 4.35 },
          directionals: [
            { position: [-9, 4.8, -5], color: '#a8c8f4', intensity: 0.44 },
            { position: [-5, 7, 9], color: '#ffe4b5', intensity: 0.92 },
          ],
          exposure: 1.08,
          specular: 0.42,
          metalRoughness: 0.28,
        },
        route: {
          sky: { horizon: '#f2dec6', zenith: '#3c78c2' },
          clouds: { count: 24, light: '#fffcf4', shade: '#a8b8da', elevation: [13, 25], seed: 12 },
          fog: { color: '#e3dce4', near: 22, far: 98 },
        },
      },
    },
  },
  ww2: {
    base: {
      lighting: {
        ...dayLighting(pack('ww2')),
        hemisphere: { sky: pack('ww2').fill, ground: '#6e6452', intensity: 0.95 },
        key: { position: [-6, 7, 5], color: pack('ww2').key, intensity: 3.65 },
        directionals: [
          { position: [...FILL], color: pack('ww2').fill, intensity: 0.56 },
          { position: [...RIM], color: pack('ww2').rim, intensity: 1.05 },
        ],
        specular: 0.48,
        metalRoughness: 0.28,
      },
      route: {
        sky: { horizon: '#c6d0d2', zenith: '#6790b6' },
        clouds: { ...DAY_CLOUDS, count: 11, light: '#f4efe4', shade: '#9fadb8', seed: 23 },
      },
    },
    layouts: {
      'kestrel-head-front': {
        route: { fog: { color: '#c6d0d2', near: 42, far: 118 } },
      },
      'terncombe-strand': {
        route: { fog: { color: '#c6d0d2', near: 36, far: 105 } },
      },
    },
  },
  sim: {
    base: {
      lighting: {
        ...dayLighting(pack('sim')),
        hemisphere: { sky: pack('sim').fill, ground: ambientGround, intensity: 1.0 },
        key: { position: [...SUN], color: pack('sim').key, intensity: 3.35 },
        specular: 0.65,
        metalRoughness: 0.28,
      },
      route: {
        sky: { horizon: '#b8d7f0', zenith: '#3a7fd0' },
        clouds: { ...DAY_CLOUDS, seed: 37 },
      },
    },
  },
  cyberpunk: {
    base: {
      lighting: { ...nightLighting(pack('cyberpunk')), metalRoughness: 0.22 },
      route: { sky: { horizon: '#361a54', zenith: '#0a0618' }, clouds: null },
    },
    large: {
      lighting: {
        hemisphere: { sky: '#586ca8', ground: '#1c1230', intensity: 0.92 },
        key: { color: '#a8c0ff', intensity: 1.45 },
        directionals: [
          { position: [5, 5, -7], color: '#38e8ff', intensity: 1.55 },
          { position: [6, 4, 6], color: '#ff3ec8', intensity: 1.15 },
        ],
        practicals: false,
        exposure: 0.96,
        specular: 0.72,
        metalRoughness: 0.22,
      },
      route: {
        fog: { color: '#2b1546', near: 12, far: 52 },
      },
    },
  },
  monsters: {
    base: {
      lighting: {
        ...nightLighting(pack('monsters')),
        directionals: [{ position: [...RIM], color: pack('monsters').rim, intensity: 1.35 }],
        metalRoughness: 0.30,
      },
      route: { sky: { horizon: '#2b2630', zenith: '#0f0c13' }, clouds: null },
    },
    layouts: {
      'skullgate-ossuary': {
        lighting: {
          hemisphere: { sky: '#cdc6bb', ground: '#6a5546', intensity: 0.95 },
          key: { position: [-6, 7, 3], color: '#ffdcb0', intensity: 2.2 },
          directionals: [{ position: [...RIM], color: '#c3cde0', intensity: 1.1 }],
          specular: 0.2,
        },
        route: {
          sky: { horizon: '#c99a70', zenith: '#5a6f8f' },
          clouds: { count: 7, light: '#f2dcc0', shade: '#9a8072', elevation: [5, 16], seed: 5 },
          fog: { color: '#b88d65', near: 22, far: 74 },
        },
      },
      'ash-king-colonnade': {
        lighting: {
          // Neutral graphite foreground illumination vs. luminous emerald mid/back mist & rim light
          hemisphere: { sky: '#a2bcb2', ground: '#343739', intensity: 1.92 },
          key: { position: [-6, 10, 5], color: '#f2ece0', intensity: 2.05 },
          directionals: [{ position: [0, 8, -14], color: '#64ff9c', intensity: 2.35 }],
          specular: 0.62,
          metalRoughness: 0.32,
        },
        route: {
          fog: { color: '#2c6e4e', near: 7.0, far: 27 },
        },
      },
      'lanternroot-grotto': {
        route: { fog: { color: '#162d26', near: 11, far: 40 } },
      },
      'glimmerdeep-hoard': {
        route: { fog: { color: '#1c1b30', near: 12, far: 42 } },
      },
      'cinderfall-chasm': {
        route: { fog: { color: '#3b2118', near: 14, far: 54 } },
      },
      'hammerfall-ledges': {
        route: { fog: { color: '#3a2219', near: 12, far: 46 } },
      },
      'bellfounders-vigil': {
        route: { fog: { color: '#2c2020', near: 12, far: 48 } },
      },
      'three-lamp-gallery': {
        route: { fog: { color: '#2a1f1c', near: 9, far: 32 } },
      },
      'jawbone-sound': {
        route: { fog: { color: '#212530', near: 12, far: 44 } },
      },
      'mine_branch': {
        route: { fog: { color: '#232028', near: 8, far: 28 } },
      },
      'brood_shrine': {
        route: { fog: { color: '#1e2824', near: 8, far: 28 } },
      },
    },
  },
})

/** The light of the five-pack overview. It keeps the old day rig with the overview colors. */
const OVERVIEW_LIGHTING: StageLighting = lighting.parse({ ...dayLighting(overview), practicals: false })

function applyPatch(base: StageLookSpec, change: StageLookPatch | undefined): StageLookSpec {
  if (!change) return base
  const light = change.lighting ?? {}
  const metalRoughness = light.metalRoughness ?? base.lighting.metalRoughness
  const fog = change.route?.fog ? { ...base.route.fog, ...change.route.fog } : base.route.fog
  return {
    lighting: {
      hemisphere: { ...base.lighting.hemisphere, ...light.hemisphere },
      key: { ...base.lighting.key, ...light.key },
      directionals: light.directionals ?? base.lighting.directionals,
      practicals: light.practicals ?? base.lighting.practicals,
      exposure: light.exposure ?? base.lighting.exposure,
      specular: light.specular ?? base.lighting.specular,
      ...(metalRoughness !== undefined ? { metalRoughness } : {}),
    },
    route: {
      sky: change.route?.sky ?? base.route.sky,
      clouds: change.route?.clouds !== undefined ? change.route.clouds : base.route.clouds,
      ...(fog !== undefined ? { fog } : {}),
    },
  }
}

/** The look of a pack and layout: the base, then the large patch for a large layout, then the layout patch. */
export function packLookFor(packKey: ContextPackKey, layout?: { id: string; width: number; depth: number }): StageLookSpec {
  const entry = PACK_LOOKS[packKey]
  const large = isLargeLayout(layout) ? entry.large : undefined
  return applyPatch(applyPatch(entry.base, large), layout ? entry.layouts?.[layout.id] : undefined)
}

/** The stage light of a context. The five-pack overview has no route look. */
export function stageLightingFor(context: StageContext, layout?: { id: string; width: number; depth: number }): StageLighting {
  return context === 'all' ? OVERVIEW_LIGHTING : packLookFor(context, layout).lighting
}

/** Every layout id that a pack look patches. The tests check that each one is a real layout. */
export function patchedLayoutIds(packKey: ContextPackKey): string[] {
  return Object.keys(PACK_LOOKS[packKey].layouts ?? {})
}
