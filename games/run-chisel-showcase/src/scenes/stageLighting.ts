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
        hemisphere: { sky: '#96c0f0', ground: '#635868', intensity: 1.0 },
        key: { position: [7.5, 8.2, -8.5], color: '#ffe2b2', intensity: 3.85 },
        directionals: [
          { position: [-8, 4.8, -5], color: '#a8c8f2', intensity: 0.46 },
          { position: [-5, 7, 8], color: '#ffe6bc', intensity: 0.90 },
        ],
        exposure: 1.04,
        specular: 0.42,
        metalRoughness: 0.28,
      },
      route: {
        sky: { horizon: '#eadcc6', zenith: '#3e7cc4' },
        clouds: { count: 16, light: '#fffbf2', shade: '#a4b4d4', elevation: [12, 25], seed: 11 },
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
        hemisphere: { sky: '#9cb2c4', ground: '#514a40', intensity: 0.90 },
        key: { position: [8.5, 7.0, -8.5], color: '#ffdaa4', intensity: 3.95 },
        directionals: [
          { position: [-8, 4.5, 5], color: '#a8bfd4', intensity: 0.48 },
          { position: [...RIM], color: '#e6d8be', intensity: 0.92 },
        ],
        exposure: 1.02,
        specular: 0.36,
        metalRoughness: 0.28,
      },
      route: {
        sky: { horizon: '#c0c9cb', zenith: '#547796' },
        clouds: { count: 14, light: '#ebe6da', shade: '#83919c', elevation: [10, 24], seed: 23 },
      },
    },
    layouts: {
      'kestrel-head-front': {
        lighting: {
          hemisphere: { sky: '#92a8be', ground: '#453e37', intensity: 0.88 },
          key: { position: [9.5, 6.2, -9.5], color: '#ffd39c', intensity: 4.25 },
          directionals: [
            { position: [-8, 4.2, 6], color: '#9ab2c8', intensity: 0.45 },
            { position: [-4, 6.5, 10], color: '#f0cfa4', intensity: 0.96 },
          ],
          exposure: 1.03,
          specular: 0.34,
        },
        route: {
          sky: { horizon: '#b6bec2', zenith: '#4a6a88' },
          clouds: { count: 16, light: '#e4ddd0', shade: '#798794', elevation: [9, 23], seed: 29 },
          fog: { color: '#b2b9bc', near: 24, far: 86 },
        },
      },
      'alderwick-exchange': {
        lighting: {
          hemisphere: { sky: '#9cb2c6', ground: '#4e463d', intensity: 0.92 },
          key: { position: [8.5, 6.8, -8.5], color: '#ffd8a2', intensity: 4.1 },
          exposure: 1.04,
          specular: 0.35,
        },
        route: {
          sky: { horizon: '#c4c8c2', zenith: '#547898' },
          clouds: { count: 15, light: '#eee8dc', shade: '#86939e', elevation: [11, 24], seed: 21 },
          fog: { color: '#bfc3be', near: 26, far: 94 },
        },
      },
      'terncombe-strand': {
        lighting: {
          hemisphere: { sky: '#a2b2ba', ground: '#4e504c', intensity: 1.05 },
          key: { position: [7.5, 8.0, -6.5], color: '#e6e0d2', intensity: 3.05 },
          directionals: [
            { position: [-7, 4.5, 6], color: '#9cb0bc', intensity: 0.52 },
            { position: [3, 6.0, 9], color: '#d4dce0', intensity: 0.82 },
          ],
          exposure: 1.0,
          specular: 0.32,
        },
        route: {
          sky: { horizon: '#b4bec2', zenith: '#687c8a' },
          clouds: { count: 18, light: '#d6dcde', shade: '#788690', elevation: [8, 22], seed: 41 },
          fog: { color: '#b0bac0', near: 18, far: 74 },
        },
      },
      'bramley-parcel-yard': {
        lighting: {
          hemisphere: { sky: '#9ec4be', ground: '#564b3c', intensity: 0.94 },
          key: { position: [8.5, 6.5, -8.0], color: '#ffdca4', intensity: 4.15 },
          exposure: 1.05,
          specular: 0.35,
        },
        route: {
          sky: { horizon: '#c8dcd4', zenith: '#3e7d8a' },
          clouds: { count: 14, light: '#f4efe2', shade: '#8ea8a6', elevation: [11, 25], seed: 31 },
          fog: { color: '#c4d4cc', near: 24, far: 94 },
        },
      },
      'ashfold-mail-field': {
        lighting: {
          hemisphere: { sky: '#a2bac4', ground: '#524b42', intensity: 0.96 },
          key: { position: [8.0, 7.2, -7.5], color: '#ffdfb0', intensity: 3.95 },
          exposure: 1.04,
          specular: 0.36,
        },
        route: {
          sky: { horizon: '#c4d2d6', zenith: '#4e7e98' },
          clouds: { count: 13, light: '#f0ece2', shade: '#889aa6', elevation: [10, 24], seed: 19 },
          fog: { color: '#becbce', near: 24, far: 92 },
        },
      },
    },
  },
  sim: {
    base: {
      lighting: {
        ...dayLighting(pack('sim')),
        hemisphere: { sky: '#9cd2ff', ground: '#6e6a78', intensity: 1.18 },
        key: { position: [-6.5, 9.2, 5.5], color: '#ffebc6', intensity: 4.05 },
        directionals: [
          { position: [7, 4.5, 4], color: '#b0d8ff', intensity: 0.52 },
          { position: [5, 7, -7], color: '#ffeed2', intensity: 0.96 },
        ],
        exposure: 1.06,
        specular: 0.36,
        metalRoughness: 0.24,
      },
      route: {
        sky: { horizon: '#c8e8ff', zenith: '#228ae4' },
        clouds: { count: 16, light: '#ffffff', shade: '#a2c6ea', elevation: [12, 26], seed: 37 },
        fog: { color: '#cae4fa', near: 30, far: 112 },
      },
    },
    layouts: {
      bellwater_cut: {
        lighting: {
          hemisphere: { sky: '#9ad4ff', ground: '#6d6d78', intensity: 1.18 },
          key: { position: [9.0, 8.2, -7.0], color: '#ffedc8', intensity: 4.10 },
          exposure: 1.06,
          specular: 0.34,
        },
        route: {
          sky: { horizon: '#cceaff', zenith: '#208ce2' },
          clouds: { count: 16, light: '#ffffff', shade: '#9ec4ea', elevation: [12, 26], seed: 39 },
          fog: { color: '#cce6fa', near: 30, far: 114 },
        },
      },
      lantern_steps: {
        lighting: {
          hemisphere: { sky: '#9ed4ff', ground: '#726c78', intensity: 1.18 },
          key: { position: [-7.0, 9.2, 6.0], color: '#ffebc6', intensity: 3.98 },
          exposure: 1.05,
          specular: 0.14,
        },
        route: {
          sky: { horizon: '#d2ecff', zenith: '#2490e6' },
          clouds: { count: 16, light: '#ffffff', shade: '#a4caee', elevation: [12, 25], seed: 43 },
          fog: { color: '#d0e8fa', near: 30, far: 112 },
        },
      },
      alder_exchange: {
        lighting: {
          hemisphere: { sky: '#9ad0ff', ground: '#6a6a78', intensity: 1.18 },
          key: { position: [-6.5, 9.4, 5.5], color: '#ffebc6', intensity: 4.02 },
          exposure: 1.06,
          specular: 0.36,
        },
        route: {
          sky: { horizon: '#c4e4fc', zenith: '#2286e0' },
          clouds: { count: 16, light: '#ffffff', shade: '#9cc2e8', elevation: [13, 26], seed: 47 },
          fog: { color: '#c6e0f8', near: 30, far: 110 },
        },
      },
      kestrel_cross: {
        lighting: {
          hemisphere: { sky: '#9ed4ff', ground: '#6c7076', intensity: 1.18 },
          key: { position: [-6.5, 9.5, 5.5], color: '#ffedc8', intensity: 4.08 },
          exposure: 1.06,
          specular: 0.36,
        },
        route: {
          sky: { horizon: '#cae8ff', zenith: '#248ce4' },
          clouds: { count: 17, light: '#ffffff', shade: '#a2c8ec', elevation: [12, 26], seed: 51 },
          fog: { color: '#cae6fa', near: 30, far: 112 },
        },
      },
      halden_viaduct: {
        lighting: {
          hemisphere: { sky: '#9cccf8', ground: '#726a78', intensity: 1.18 },
          key: { position: [9.5, 7.2, -8.0], color: '#ffe2b6', intensity: 4.20 },
          directionals: [
            { position: [-8, 4.8, 5], color: '#acd2fc', intensity: 0.56 },
            { position: [-5, 7, 9], color: '#ffe8c2', intensity: 0.98 },
          ],
          exposure: 1.07,
          specular: 0.36,
        },
        route: {
          sky: { horizon: '#f2e2ce', zenith: '#2882dc' },
          clouds: { count: 18, light: '#fffdf6', shade: '#a8c2e4', elevation: [12, 26], seed: 55 },
          fog: { color: '#dce4f0', near: 32, far: 116 },
        },
      },
      marrow_interchange: {
        lighting: {
          hemisphere: { sky: '#9cccf8', ground: '#746a76', intensity: 1.18 },
          key: { position: [9.0, 6.8, 8.5], color: '#ffe0b0', intensity: 4.20 },
          directionals: [
            { position: [-8, 4.8, -5], color: '#aed4fc', intensity: 0.58 },
            { position: [-5, 7, -8], color: '#ffe6bc', intensity: 0.98 },
          ],
          exposure: 1.07,
          specular: 0.36,
        },
        route: {
          sky: { horizon: '#f4e0c8', zenith: '#2a80d8' },
          clouds: { count: 18, light: '#fffcf4', shade: '#acc2e4', elevation: [12, 26], seed: 59 },
          fog: { color: '#e0e6f0', near: 32, far: 116 },
        },
      },
    },
  },
  cyberpunk: {
    base: {
      lighting: { ...nightLighting(pack('cyberpunk')), metalRoughness: 0.18 },
      route: { sky: { horizon: '#441e6e', zenith: '#0b061a' }, clouds: null },
    },
    large: {
      lighting: {
        hemisphere: { sky: '#725ad0', ground: '#341952', intensity: 1.12 },
        key: { color: '#b6cbff', intensity: 1.68 },
        directionals: [
          { position: [5, 5, -7], color: '#2cf0ff', intensity: 1.85 },
          { position: [6, 4, 6], color: '#ff38b8', intensity: 1.55 },
        ],
        practicals: false,
        exposure: 1.06,
        specular: 0.94,
        metalRoughness: 0.16,
      },
      route: {
        fog: { color: '#38195c', near: 14, far: 54 },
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
  space: {
    base: {
      lighting: {
        ...nightLighting(pack('space')),
        hemisphere: { sky: '#8ab4f8', ground: '#343a54', intensity: 1.05 },
        key: { position: [6.5, 9.0, 5.5], color: '#fff0d6', intensity: 2.85 },
        directionals: [
          { position: [-7, 5, -6], color: '#58f2e2', intensity: 1.45 },
          { position: [5, 4, -7], color: '#ff8a70', intensity: 0.72 },
        ],
        exposure: 1.06,
        specular: 0.68,
        metalRoughness: 0.24,
      },
      route: {
        sky: { horizon: '#2a3460', zenith: '#0b0e24' },
        clouds: null,
        fog: { color: '#20284c', near: 20, far: 74 },
      },
    },
  },
  school: {
    base: {
      lighting: {
        ...dayLighting(pack('school')),
        hemisphere: { sky: '#a8d8ff', ground: '#8c7e70', intensity: 1.22 },
        key: { position: [-6.5, 9.5, 6.0], color: '#fff2d2', intensity: 3.95 },
        directionals: [
          { position: [7, 5, 4], color: '#c4e2ff', intensity: 0.56 },
          { position: [5, 7, -7], color: '#ffe6d8', intensity: 0.92 },
        ],
        exposure: 1.06,
        specular: 0.32,
        metalRoughness: 0.26,
      },
      route: {
        sky: { horizon: '#dceeff', zenith: '#3a90e0' },
        clouds: { count: 14, light: '#fffdf8', shade: '#b4cce6', elevation: [12, 26], seed: 61 },
        fog: { color: '#d8e8f8', near: 26, far: 100 },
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
