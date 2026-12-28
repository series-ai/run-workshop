/**
 * The one table of the Bit8 port: game id -> pack art. The exporter reads it, the game never does.
 *
 * `art` is a list in order of preference. The first source that exists wins. Use more than one
 * source only when each of them is Bit8 art that is correct for the id. An id with no source that
 * exists is "missing": the asset check fails, and the game draws a marker with the id.
 */
export interface ArtSource {
  /** Pack slug without the `run-bit8-` prefix. */
  readonly pack: string
  /** Entity id, or the name of a file in `decals/` when `decal` is true. */
  readonly asset: string
  readonly decal?: boolean
  /** Hand weapon that the exporter draws into the body frames. */
  readonly weapon?: { readonly pack: string; readonly asset: string }
  /** Palette remap group and variant. */
  readonly remap?: { readonly group: string; readonly variant: string }
  /** Color of the pack -> color in the game, for a pack that has no remap group. */
  readonly recolor?: Readonly<Record<string, string>>
  /** Clips to use: name in the game -> clip of the asset, or a list of clips to join in a loop. All clips when absent. */
  readonly clips?: Readonly<Record<string, string | readonly string[]>>
  /** Use one frame of each clip only. */
  readonly frame?: number
  /** Keep one direction only. The game reads it as a sprite with no direction. */
  readonly dir?: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW'
}

export interface SpriteSpec {
  readonly id: string
  readonly sheet: string
  readonly art: readonly ArtSource[]
  /** Second layer that aims alone, from the same pack as the body. Until it exists, `<id>#turret` is a missing id and the hull is alone. */
  readonly turret?: string
  /** 16 rows for a sprite that turns in small steps, such as a shot. The default is the 8 game directions. */
  readonly aims?: 16
  /** Clips that the game must have. The exporter fails when the art does not have them. */
  readonly needs: readonly string[]
}

type Themed = 'temperate' | 'tundra' | 'volcanic' | 'desert'

const at = (ref: string, extra: Partial<ArtSource> = {}): ArtSource => {
  const [pack, asset] = ref.split('/')
  if (!pack || !asset) throw new Error(`Bad art reference ${ref}`)
  return { pack, asset, ...extra }
}

const LOOK = ['idle', 'walk', 'attack', 'hit', 'death'] as const
const HULL = ['idle', 'walk', 'hit', 'death'] as const

const unit = (id: string, sheet: string, art: readonly ArtSource[]): SpriteSpec => ({ id, sheet, art, needs: LOOK })
const vehicle = (id: string, sheet: string, ref: string, extra: Partial<ArtSource> = {}): SpriteSpec => ({
  id,
  sheet,
  art: [at(ref, extra)],
  turret: `${ref.split('/')[1]}-turret`,
  needs: HULL,
})
const still = (id: string, sheet: string, ...art: readonly ArtSource[]): SpriteSpec => ({ id, sheet, art, needs: ['idle'] })

/** Building with its lights in a loop, a damaged state and rubble. */
const building = (id: string, ref: string): SpriteSpec => ({
  id,
  sheet: 'common',
  art: [at(ref, { clips: { idle: ['idle', 'active_0', 'active_1', 'active_0'], damaged: 'damaged', destroyed: 'rubble' } })],
  needs: ['idle', 'damaged', 'destroyed'],
})
/** Effect of the field pack. The first clip of the list is `idle`. */
const fx = (id: string, asset: string, clips: ArtSource['clips'] = { idle: 'burst' }, aims?: 16): SpriteSpec => ({
  id: `fx:${id}`,
  sheet: 'common',
  art: [at(`rts-field/${asset}`, { clips })],
  needs: Object.keys(clips ?? {}),
  ...(aims ? { aims } : {}),
})
const SHOTS = ['bullet', 'shell', 'missile', 'plasma', 'bone', 'psi', 'acid', 'quill'] as const
const FACTIONS = ['vanguard', 'solaris', 'kraxen', 'hollow', 'frontier'] as const

const gun = (asset: string) => ({ weapon: { pack: 'scifi', asset } })
const rogue = { remap: { group: 'team', variant: 'crimson' } } as const
/** The titans pack has no team colors. These are the cobalt colors of its palette and the crimson ones of the Vanguard pack. */
const rogueTitan = { recolor: { '#2f448f': '#7a2440', '#5590d6': '#c4424e', '#8fb6f2': '#f2907c', '#35d8ec': '#e8791a' } } as const

const HEROES: ReadonlyArray<readonly [id: string, asset: string]> = [
  ['HV2', 'jump-captain'], ['HV3', 'ghost-marksman'], ['HV5', 'flame-medic'],
  ['HS1', 'sun-archon'], ['HS3', 'eclipse-blade'], ['HS4', 'star-oracle'], ['HS5', 'sun-bulwark'],
  ['HK1', 'brood-alpha'], ['HK2', 'venom-matriarch'], ['HK4', 'sting-stalker'], ['HK5', 'spore-shaman'],
  ['HN2', 'dust-runner'], ['HN3', 'forge-smith'], ['HN4', 'scrap-tinker'], ['HN5', 'canyon-falconer'],
  ['HE1', 'rift-exorcist'], ['HE3', 'abyss-seraph'], ['HE4', 'bell-cantor'], ['HE5', 'grave-knight'],
]
/** Heroes with a turret on a hull. */
const HULL_HEROES: ReadonlyArray<readonly [id: string, asset: string]> = [
  ['HV4', 'shield-walker'], ['HS2', 'dish-strider'], ['HK3', 'cyst-juggernaut'], ['HN1', 'iron-warden'], ['HE2', 'bone-sovereign'],
]

const prop = (theme: Themed | 'common', id: string, ...art: readonly ArtSource[]) =>
  still(`prop:${id}`, theme === 'common' ? 'common' : `props-${theme}`, ...art)

export const SPRITES: readonly SpriteSpec[] = [
  // Heroes
  unit('HV1', 'heroes', [at('rts-vanguard/marshal')]),
  ...HEROES.map(([id, asset]) => unit(id, 'heroes', [at(`rts-heroes/${asset}`)])),
  ...HULL_HEROES.map(([id, asset]) => vehicle(id, 'heroes', `rts-heroes/${asset}`)),

  // Allies. `turret` and `tesla` are unit kinds that borrow the sprite id of a tank in the state.
  unit('V04', 'common', [at('scifi/trooper', gun('carbine'))]),
  // The harvester has no weapon, so its attack clip has no contact frame.
  ...([['V02', 'hover-mule'], ['V02.loaded', 'hover-mule-loaded']] as const).map(
    ([id, asset]): SpriteSpec => ({ id, sheet: 'common', art: [at(`rts-vanguard/${asset}`)], needs: ['idle', 'walk', 'hit', 'death'] }),
  ),
  vehicle('V16', 'common', 'rts-vanguard/siege-tank'),
  unit('kind:turret', 'common', [at('spacederelict/turret-bot')]),
  vehicle('kind:tesla', 'common', 'rts-solaris/prism-colossus'),

  // Hollow front (temperate)
  unit('E01', 'enemy-temperate', [at('creatures/zombie')]),
  unit('E02', 'enemy-temperate', [at('rts-hollow/rift-crawler')]),
  unit('E03', 'enemy-temperate', [at('creatures/skeleton')]),
  unit('E04', 'enemy-temperate', [at('heroes-and-villains/cultist', { weapon: { pack: 'fantasy', asset: 'dagger' } })]),
  unit('E05', 'enemy-temperate', [at('rts-hollow/void-wraith')]),
  unit('E06', 'enemy-temperate', [at('heroes-and-villains/lich', { weapon: { pack: 'fantasy', asset: 'staff' } })]),
  unit('E07', 'enemy-temperate', [at('rts-hollow/gaze-abomination')]),
  unit('E08', 'enemy-temperate', [at('rts-hollow/dread-behemoth')]),
  { ...vehicle('E09', 'enemy-temperate', 'rts-hollow/ossuary-stilter'), turret: 'ossuary-stilter-tower' },
  vehicle('E10', 'enemy-temperate', 'rts-titans/dredge-mother'),

  // Rogue Vanguard front (tundra): the same art as the allies with the crimson team ramps
  unit('V04.rogue', 'enemy-tundra', [at('scifi/trooper', { ...gun('carbine'), ...rogue })]),
  unit('V05.rogue', 'enemy-tundra', [at('scifi/engineer', { ...gun('shotgun'), ...rogue })]),
  unit('V07.rogue', 'enemy-tundra', [at('scifi/heavy', { ...gun('minigun'), ...rogue })]),
  unit('V08.rogue', 'enemy-tundra', [at('scifi/sniper', { ...gun('railgun'), ...rogue })]),
  unit('V11.rogue', 'enemy-tundra', [at('spacederelict/drone', rogue)]),
  unit('V19.rogue', 'enemy-tundra', [at('rts-titans/dart-fighter', rogueTitan)]),
  vehicle('V16.rogue', 'enemy-tundra', 'rts-vanguard/siege-tank', rogue),
  vehicle('V17.rogue', 'enemy-tundra', 'rts-vanguard/goliath-walker', rogue),
  vehicle('V25.rogue', 'enemy-tundra', 'rts-titans/siege-strider', rogueTitan),
  vehicle('V26.rogue', 'enemy-tundra', 'rts-titans/colossus-mech', rogueTitan),

  // Kraxen front (volcanic)
  unit('K04', 'enemy-volcanic', [at('rts-kraxen/swarmling')]),
  unit('K05', 'enemy-volcanic', [at('rts-kraxen/mantis-ripper')]),
  unit('K07', 'enemy-volcanic', [at('rts-kraxen/brood-stalker')]),
  unit('K08', 'enemy-volcanic', [at('rts-kraxen/quill-fiend')]),
  unit('K11', 'enemy-volcanic', [at('rts-kraxen/leech-weaver')]),
  vehicle('K16', 'enemy-volcanic', 'rts-kraxen/shell-behemoth'),
  vehicle('K17', 'enemy-volcanic', 'rts-kraxen/artillery-beetle'),
  unit('K19', 'enemy-volcanic', [at('rts-kraxen/bio-wyvern')]),
  vehicle('K25', 'enemy-volcanic', 'rts-titans/acid-strider'),
  vehicle('K26', 'enemy-volcanic', 'rts-titans/impaler-matriarch'),

  // Solaris front (desert)
  unit('S04', 'enemy-desert', [at('rts-solaris/dawn-blade')]),
  unit('S05', 'enemy-desert', [at('rts-solaris/sun-lancer')]),
  unit('S07', 'enemy-desert', [at('rts-solaris/solar-arcanist')]),
  unit('S08', 'enemy-desert', [at('rts-solaris/solar-archer')]),
  unit('S10', 'enemy-desert', [at('rts-solaris/orrery-weaver')]),
  vehicle('S16.enemy', 'enemy-desert', 'rts-solaris/prism-colossus'),
  vehicle('S17', 'enemy-desert', 'rts-solaris/sun-golem'),
  unit('S19', 'enemy-desert', [at('rts-solaris/crescent-dart')]),
  vehicle('S25', 'enemy-desert', 'rts-titans/zenith-tripod'),
  vehicle('S26', 'enemy-desert', 'rts-titans/astrolabe-titan'),

  // Structures and field objects
  building('eldritch-monolith', 'rts-hollow/rift-monolith'),
  building('eldritch-obelisk', 'rts-hollow/gaze-obelisk'),
  building('eldritch-reliquary', 'rts-hollow/reliquary'),
  building('vanguard-refinery', 'rts-vanguard/refinery'),
  building('vanguard-turret', 'rts-vanguard/gun-emplacement'),
  building('neutral-watchtower', 'rts-vanguard/watchtower'),
  building('neutral-medpad', 'rts-vanguard/medpad'),
  still('mineral-gold', 'common', at('rts-field/mineral-gold', { clips: { idle: 'full', damaged: 'low', destroyed: 'depleted' } })),
  { id: 'risen-husk', sheet: 'common', art: [at('rts-hollow/fallen-husk')], needs: ['idle', 'rise'] },

  // Props on each front
  prop('common', 'wreck-tank', at('rts-field/wreck-tank')),
  prop('common', 'wreck-droppod', at('rts-field/wreck-droppod')),
  prop('common', 'prop-crates', at('scifi/crate')),
  prop('temperate', 'brush-reeds', at('silentswamp/cattail-reeds')),
  prop('temperate', 'river-boulders', at('rts-field/river-boulders')),
  prop('temperate', 'tree-pine', at('rts-field/low-pine')),
  prop('temperate', 'tree-oak', at('rts-field/low-oak')),
  prop('temperate', 'stump-mossy', at('forests/hollow-trunk')),
  prop('temperate', 'fern-cluster', at('forests/fern-clump')),
  prop('temperate', 'fallen-log', at('forests/fallen-log')),
  prop('temperate', 'rock-mossy', at('forests/mossy-boulder')),
  prop('temperate', 'ruin-wall-moss', at('forests/mossy-ruin')),
  prop('tundra', 'ice-crystal-cluster', at('icywilderness/ice-crystal')),
  prop('tundra', 'ice-spire', at('rts-field/low-ice-spire')),
  prop('tundra', 'tree-frost-pine', at('rts-field/low-frost-pine')),
  prop('tundra', 'snow-drift', at('icywilderness/snow-mound')),
  prop('tundra', 'frozen-stump', at('rts-field/frozen-stump')),
  prop('tundra', 'rock-frozen', at('icywilderness/frost-boulder')),
  prop('tundra', 'tundra-cairn', at('rts-field/tundra-cairn')),
  prop('volcanic', 'sulfur-chimney', at('rts-field/sulfur-chimney')),
  prop('volcanic', 'lava-pool-crack', at('rts-field/lava-pool-crack')),
  prop('volcanic', 'obsidian-spire', at('rts-field/low-obsidian-spire')),
  prop('volcanic', 'tree-charred', at('rts-field/charred-tree')),
  prop('volcanic', 'ash-crater', at('rts-field/ash-crater')),
  prop('volcanic', 'scorched-ribs', at('rts-field/scorched-ribs')),
  prop('volcanic', 'basalt-columns', at('rts-field/basalt-columns')),
  prop('volcanic', 'basalt-arch', at('rts-field/basalt-arch')),
  prop('desert', 'tree-palm', at('rts-field/low-palm')),
  prop('desert', 'dune-scrub', at('desolatedesert/dry-shrub')),
  prop('desert', 'desert-cactus', at('rts-field/low-cactus')),
  prop('desert', 'fossil-leviathan', at('rts-field/fossil-leviathan')),
  prop('desert', 'buried-statue', at('rts-field/buried-statue')),
  prop('desert', 'mesa-spire', at('rts-field/mesa-spire')),
  prop('desert', 'ruin-obelisk', at('rts-field/low-ruin-obelisk')),
  prop('desert', 'sun-brazier', at('desolatedesert/brazier-bowl')),
  prop('desert', 'ruin-arch', at('rts-field/ruin-arch')),

  // Marks on the ground
  ...(
    [
      ['crater-lg', 'crater-large'], ['crater-sm', 'crater-small'], ['scorch', 'scorch-streak'],
      ['ichor', 'ichor-splat'], ['crystal-flecks', 'crystal-flecks'],
    ] as const
  ).map(([id, asset]) => still(`mark:${id}`, 'common', at(`rts-field/${asset}`, { clips: { idle: 'variant' } }))),
  still('mark:fallen-trooper', 'common', at('rts-field/fallen-trooper')),
  still('mark:signpost', 'common', at('rts-field/signpost', { dir: 'E' })),
  still('pad:dropzone', 'common', at('rts-field/landing-pad')),
  still('pad:extraction', 'common', at('rts-field/extraction-pad')),
  still('pad:ritual', 'common', at('rts-field/ritual-ground')),
  ...(
    [['temperate', 'forests'], ['tundra', 'icywilderness'], ['volcanic', 'hellscape'], ['desert', 'desolatedesert']] as const
  ).flatMap(([theme, biome]) => [
    still(`bridge:${theme}:h`, `props-${theme}`, at(`rts-field/bridge-${biome}-h`, { clips: { idle: 'start', middle: 'repeat', end: 'end' } })),
    still(`bridge:${theme}:v`, `props-${theme}`, at(`rts-field/bridge-${biome}-v`, { clips: { idle: 'start', middle: 'repeat', end: 'end' } })),
    still(`ramp:${theme}`, `props-${theme}`, at(`rts-field/ramp-${biome}`, { clips: { idle: 'S', S: 'S', N: 'N', E: 'E', W: 'W' } })),
  ]),

  // Effects
  fx('explosion', 'explosion-sm'),
  fx('explosion-lg', 'explosion-lg'),
  fx('nova', 'nova'),
  fx('emp', 'emp-dome'),
  fx('plasma', 'plasma-burst'),
  fx('psi', 'psi-burst'),
  fx('acid', 'acid-splash'),
  fx('toxic', 'acid-pool', { idle: 'idle' }),
  fx('barrage', 'barrage-blast'),
  fx('shell', 'barrage-shell', { idle: 'fall' }),
  fx('hit', 'hit-spark', { idle: 'hit' }),
  fx('heal', 'heal', { idle: 'idle' }),
  fx('smoke', 'smoke-puff', { idle: 'puff' }),
  fx('dust', 'dust-puff', { idle: 'puff' }),
  fx('impact', 'beam-impact', { idle: 'idle' }),
  fx('beam', 'orbital-beam', { idle: 'fire', charge: 'charge', fade: 'fade' }),
  fx('sun-pillar', 'sun-pillar', { idle: 'strike' }),
  fx('tentacle', 'tentacle-spike', { idle: 'strike' }),
  fx('flare', 'recon-flare', { idle: 'idle' }),
  fx('rift', 'rift-portal', { idle: 'idle' }),
  fx('warp', 'warp', { idle: 'warp' }),
  fx('pod', 'drop-pod-landing', { idle: 'stand', land: 'land' }),
  fx('strike-jet', 'strike-jet', { idle: 'fly' }, 16),
  fx('dropship', 'dropship', { idle: 'fly' }, 16),
  fx('order-move', 'order-move', { idle: 'ping' }),
  fx('beacon-vanguard', 'beacon-vanguard', { idle: 'idle' }),
  fx('beacon-solaris', 'beacon-solaris', { idle: 'idle' }),
  fx('beacon-neutral', 'beacon-frontier', { idle: 'idle' }),
  ...SHOTS.map((s) => fx(`shot-${s}`, `shot-${s}`, { idle: 'fly' }, 16)),
  ...FACTIONS.map((f) => fx(`muzzle-${f}`, `muzzle-${f}`, { idle: 'flash' }, 16)),
  still('fx:bomb', 'common', at('rts-field/icon-stratagem', { clips: { idle: 'hellbomb-nuke' } })),
  still('fx:fire', 'common', at('spells/fire-burst', { clips: { idle: 'burst' } })),
  still('fx:electric', 'common', at('spells/electric-burst', { clips: { idle: 'burst' } })),
  still('fx:stun', 'common', at('spells/status-fx', { clips: { idle: 'shock' } })),
  still('fx:burn', 'common', at('spells/status-fx', { clips: { idle: 'burn' } })),
]

export interface TerrainSpec {
  readonly theme: Themed
  /** Pack of the ground, and id of its layer stack in the field pack. */
  readonly base: string
  readonly liquid: 'water' | 'lava'
  /** Plateau edges: an entity with one frame for each corner mask from 1 to 14. */
  readonly rim: { readonly pack: string; readonly asset: string }
  /** Ground color -> color of the same pixel on a plateau. The pack palette has no room for these colors. */
  readonly top: Readonly<Record<string, string>>
}

export const TERRAINS: readonly TerrainSpec[] = [
  {
    theme: 'temperate',
    base: 'forests',
    liquid: 'water',
    rim: { pack: 'rts-field', asset: 'rim-forests' },
    top: { '#23583a': '#3b713d', '#2f7643': '#448944', '#45934a': '#559f4a', '#72b854': '#78bc51' },
  },
  {
    theme: 'tundra',
    base: 'icywilderness',
    liquid: 'water',
    rim: { pack: 'rts-field', asset: 'rim-icywilderness' },
    top: { '#bcc8ec': '#b4cded', '#dce4f9': '#c9dff5', '#eef2fe': '#d4e8f8', '#fafcff': '#dceff9' },
  },
  {
    theme: 'volcanic',
    base: 'hellscape',
    liquid: 'lava',
    rim: { pack: 'rts-field', asset: 'rim-hellscape' },
    top: { '#1f1524': '#372b3e', '#2d2836': '#413a4c', '#3a3445': '#4c4358', '#4d4659': '#5a5167' },
  },
  {
    theme: 'desert',
    base: 'desolatedesert',
    liquid: 'water',
    rim: { pack: 'rts-field', asset: 'rim-desolatedesert' },
    top: { '#bb8c50': '#caa269', '#dcb56c': '#e4c27e', '#edd18c': '#f1d897', '#f9e8b4': '#faeab7' },
  },
]

/** Interface parts for the style sheets: name of the file -> clip of an entity in the field pack. */
export const UI_PARTS: ReadonlyArray<readonly [name: string, asset: string, clip: string]> = [
  ...(['steel', 'dark', 'alert', 'victory'] as const).map((c) => [`panel-${c}`, 'hud-panel', c] as const),
  ...(['steel', 'blue', 'red'] as const).map((c) => [`header-${c}`, 'hud-header', c] as const),
  ...(['normal', 'hover', 'pressed', 'disabled', 'primary', 'confirm', 'danger', 'active'] as const).flatMap((c) => [
    [`button-${c}`, 'hud-button', c] as const,
    [`key-${c}`, 'hud-icon-button', c] as const,
  ]),
  ...(['normal', 'ready', 'active', 'cooldown', 'locked'] as const).map((c) => [`card-${c}`, 'hud-card', c] as const),
  ...(['steel', 'blue', 'green', 'red', 'amber'] as const).map((c) => [`chip-${c}`, 'hud-chip', c] as const),
  ['tab-idle', 'hud-tab', 'idle'],
  ['tab-active', 'hud-tab', 'active'],
  ['minimap', 'hud-minimap', 'idle'],
  ['bar', 'hud-bar', 'frame'],
  ['bar-boss', 'hud-bar', 'boss-frame'],
  ...(['hp', 'hp-low', 'enemy', 'shield', 'xp', 'boss', 'cooldown', 'gold'] as const).map((c) => [`fill-${c}`, 'hud-bar-fill', c] as const),
  ...(['default', 'move', 'attack', 'ability', 'invalid'] as const).map((c) => [`cursor-${c}`, `cursor-${c}`, 'idle'] as const),
  ['cursor-terminal', 'cursor-repair', 'idle'],
]

/** Icon sheets of the field pack. The game names an icon with its clip name. */
export const ICON_SHEETS = ['icon-stratagem', 'icon-hud', 'icon-faction', 'icon-passive', 'icon-upgrade', 'icon-order'] as const
