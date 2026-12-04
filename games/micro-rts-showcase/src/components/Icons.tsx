import type { CSSProperties, ReactNode } from 'react'
import type { BiomeEntry, FactionId } from '../catalog'
import { LEAF_UI } from '../pins'
import { SpriteCellCanvas } from './SpriteCanvas'

/**
 * Custom geometric icon set for the Micro-RTS showcase.
 * All glyphs use a 16x16 grid, square caps, mitred joins and `currentColor`,
 * so they inherit text color and stay crisp at 12..24 px.
 */

export type IconName =
  // navigation tabs
  | 'tab-skirmish'
  | 'tab-roster'
  | 'tab-buildings'
  | 'tab-biomes'
  | 'tab-vfx'
  | 'tab-ui'
  // faction crests
  | 'crest-all'
  | 'crest-vanguard'
  | 'crest-kraxen'
  | 'crest-solaris'
  | 'crest-eldritch'
  | 'crest-neutral'
  // playback / view controls
  | 'play'
  | 'pause'
  | 'reinforce'
  | 'reset'
  | 'dice'
  | 'grid'
  | 'zoom'
  | 'turntable'
  | 'muzzle'
  | 'layers'
  | 'ground'
  | 'air'
  | 'search'
  | 'arrow-right'
  | 'loop'
  | 'alert'
  // biome emblems
  | 'biome-temperate'
  | 'biome-tundra'
  | 'biome-volcanic'
  | 'biome-desert'
  // stat badges
  | 'stat-units'
  | 'stat-twolayer'
  | 'stat-buildings'
  | 'stat-objects'
  | 'stat-neutral'
  | 'stat-vfx'
  | 'stat-attacks'
  | 'stat-ui'
  | 'stat-fps'
  | 'stat-select'

const GLYPHS: Record<IconName, ReactNode> = {
  // ---------- tabs ----------
  'tab-skirmish': (
    <>
      <circle cx="8" cy="8" r="4.5" />
      <path d="M8 1v3M8 12v3M1 8h3M12 8h3" />
      <rect x="7.25" y="7.25" width="1.5" height="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  'tab-roster': (
    <>
      <path d="M3 6.5 8 3l5 3.5" />
      <path d="M3 10 8 6.5l5 3.5" />
      <path d="M3 13.5 8 10l5 3.5" />
    </>
  ),
  'tab-buildings': (
    <>
      <path d="M2 14h12" />
      <path d="M3.5 14V7.5L8 4.5l4.5 3V14" />
      <path d="M6.5 14v-3.5h3V14" />
      <path d="M8 4.5V1.5h2.5" />
    </>
  ),
  'tab-biomes': (
    <>
      <path d="M1.5 12.5 6 6l3 4 2-2.5 3.5 5z" />
      <circle cx="11.5" cy="3.75" r="1.5" />
    </>
  ),
  'tab-vfx': (
    <>
      <path d="M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8 6.6 6.6z" />
      <path d="M13 2.5l-1.25 1.25M3 13.5l1.25-1.25" />
    </>
  ),
  'tab-ui': (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <path d="M1.5 5.5h13M5.5 5.5v8" />
      <path d="M8 8.5h4.5M8 11h3" />
    </>
  ),

  // ---------- faction crests ----------
  'crest-all': (
    <>
      <rect x="2" y="2" width="5" height="5" />
      <rect x="9" y="2" width="5" height="5" />
      <rect x="2" y="9" width="5" height="5" />
      <rect x="9" y="9" width="5" height="5" />
    </>
  ),
  'crest-vanguard': (
    <>
      <path d="M8 1.5 13.5 3.5V8c0 3.2-2.4 5.4-5.5 6.5C4.9 13.4 2.5 11.2 2.5 8V3.5z" />
      <path d="M5 6.5 8 9l3-2.5" />
      <path d="M5 9.5 8 12l3-2.5" />
    </>
  ),
  'crest-kraxen': (
    <>
      <path d="M3 2.5c.5 4 1.8 7.5 5 11.5 3.2-4 4.5-7.5 5-11.5" />
      <path d="M8 2v6.5" />
      <path d="M5.25 4.5 6.5 8M10.75 4.5 9.5 8" />
    </>
  ),
  'crest-solaris': (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1v2.25M8 12.75V15M1 8h2.25M12.75 8H15M3.05 3.05l1.6 1.6M11.35 11.35l1.6 1.6M3.05 12.95l1.6-1.6M11.35 4.65l1.6-1.6" />
    </>
  ),
  'crest-eldritch': (
    <>
      <path d="M8 1.75 14.5 13.5h-13z" />
      <path d="M4.25 10c1-1.5 2.25-2.25 3.75-2.25S10.75 8.5 11.75 10c-1 1.5-2.25 2.25-3.75 2.25S5.25 11.5 4.25 10z" />
      <rect x="7.25" y="9.25" width="1.5" height="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  'crest-neutral': (
    <>
      <path d="M8 1.5 14.5 8 8 14.5 1.5 8z" />
      <path d="M8 5 11 8 8 11 5 8z" />
    </>
  ),

  // ---------- controls ----------
  play: <path d="M4.5 2.5v11L13 8z" fill="currentColor" />,
  pause: (
    <>
      <rect x="3.5" y="2.5" width="3" height="11" fill="currentColor" stroke="none" />
      <rect x="9.5" y="2.5" width="3" height="11" fill="currentColor" stroke="none" />
    </>
  ),
  reinforce: (
    <>
      <rect x="2" y="2" width="12" height="12" rx="1" />
      <path d="M8 5v6M5 8h6" />
    </>
  ),
  reset: (
    <>
      <path d="M13 8a5 5 0 1 1-1.5-3.55" />
      <path d="M12 1.5v3.25H8.75" />
    </>
  ),
  dice: (
    <>
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <rect x="4.5" y="4.5" width="1.75" height="1.75" fill="currentColor" stroke="none" />
      <rect x="7.125" y="7.125" width="1.75" height="1.75" fill="currentColor" stroke="none" />
      <rect x="9.75" y="9.75" width="1.75" height="1.75" fill="currentColor" stroke="none" />
    </>
  ),
  grid: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" />
      <path d="M5.83 1.5v13M10.17 1.5v13M1.5 5.83h13M1.5 10.17h13" />
    </>
  ),
  zoom: (
    <>
      <circle cx="6.75" cy="6.75" r="4.25" />
      <path d="M10 10l4.5 4.5M4.75 6.75h4M6.75 4.75v4" />
    </>
  ),
  turntable: (
    <>
      <ellipse cx="8" cy="11" rx="6" ry="2.5" />
      <path d="M8 2.5v6" />
      <path d="M5.5 4.5 8 2.5l2.5 2" />
    </>
  ),
  muzzle: (
    <>
      <path d="M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4" />
      <rect x="6.5" y="6.5" width="3" height="3" />
    </>
  ),
  layers: (
    <>
      <path d="M8 2 14.5 5.5 8 9 1.5 5.5z" />
      <path d="M1.5 9 8 12.5 14.5 9" />
    </>
  ),
  ground: (
    <>
      <path d="M1.5 13.5h13" />
      <rect x="4" y="7" width="8" height="4" />
      <path d="M6.5 7V4.5h3" />
    </>
  ),
  air: (
    <>
      <path d="M8 1.5 9.5 6.5l5 2.5-5 1-1.5 4.5-1.5-4.5-5-1 5-2.5z" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5 14.5 14.5" />
    </>
  ),
  'arrow-right': <path d="M2 8h11M9 4l4 4-4 4" />,
  loop: (
    <>
      <path d="M2.5 7V5.5a2 2 0 0 1 2-2h8.5" />
      <path d="M11 1.5 13 3.5 11 5.5" />
      <path d="M13.5 9v1.5a2 2 0 0 1-2 2H3" />
      <path d="M5 14.5 3 12.5 5 10.5" />
    </>
  ),
  alert: (
    <>
      <path d="M8 1.75 14.5 13.5h-13z" />
      <path d="M8 6v3.5" />
      <rect x="7.25" y="11" width="1.5" height="1.5" fill="currentColor" stroke="none" />
    </>
  ),

  // ---------- biome emblems ----------
  'biome-temperate': (
    <>
      <path d="M8 1.5 12.5 8h-2.5l3 4.5h-10l3-4.5H3.5z" />
      <path d="M8 12.5v2" />
    </>
  ),
  'biome-tundra': (
    <>
      <path d="M8 1.5v13M2.37 4.75l11.26 6.5M2.37 11.25l11.26-6.5" />
      <path d="M6.25 2.75 8 4.25l1.75-1.5M6.25 13.25 8 11.75l1.75 1.5" />
    </>
  ),
  'biome-volcanic': (
    <>
      <path d="M1.5 14 6 6.5h4l4.5 7.5z" />
      <path d="M6.75 1.5c.5 1-.5 1.5 0 2.5M9.25 1.5c.5 1-.5 1.5 0 2.5" />
      <path d="M6.5 10.5 8 9l1.5 1.5" />
    </>
  ),
  'biome-desert': (
    <>
      <circle cx="11" cy="4.5" r="2.25" />
      <path d="M1.5 12c2-2.5 4-3 6.5-1.5S12.5 12 14.5 10" />
      <path d="M1.5 14.5h13" />
    </>
  ),

  // ---------- stat badges ----------
  'stat-units': (
    <>
      <circle cx="8" cy="5" r="2.75" />
      <path d="M2.5 14.5c.5-3 2.75-4.75 5.5-4.75s5 1.75 5.5 4.75" />
    </>
  ),
  'stat-twolayer': (
    <>
      <rect x="2" y="8" width="12" height="5.5" rx="1" />
      <rect x="5" y="4.5" width="6" height="3.5" />
      <path d="M11 6.25h3.5" />
    </>
  ),
  'stat-buildings': (
    <>
      <path d="M1.5 14.5h13" />
      <rect x="2.5" y="6" width="5" height="8.5" />
      <rect x="8.5" y="2.5" width="5" height="12" />
      <path d="M10.5 5.5h1M10.5 8.5h1M4.5 9h1" />
    </>
  ),
  'stat-objects': (
    <>
      <path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" />
      <path d="M2 5l6 3.5L14 5M8 8.5v6" />
    </>
  ),
  'stat-neutral': (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M5 8h6" />
    </>
  ),
  'stat-vfx': (
    <>
      <path d="M8 1.5 9 6l4-2.5L10 7l4.5 1L10 9l3 3.5-4-2.5-1 4.5-1-4.5-4 2.5L6 9 1.5 8 6 7 3 3.5 7 6z" />
    </>
  ),
  'stat-attacks': (
    <>
      <path d="M2 14 11 5" />
      <path d="M9 2.5h4.5V7" />
      <path d="M3 9.5l3.5 3.5" />
    </>
  ),
  'stat-ui': (
    <>
      <ellipse cx="8" cy="10" rx="6" ry="3" />
      <path d="M4 3l3.5 7L9 7.5 12 6.5z" />
    </>
  ),
  'stat-fps': (
    <>
      <path d="M1.5 12.5h3l2-7 3 9 2-5h3" />
    </>
  ),
  'stat-select': (
    <>
      <path d="M1.5 5V1.5H5M11 1.5h3.5V5M14.5 11v3.5H11M5 14.5H1.5V11" />
      <rect x="6" y="6" width="4" height="4" />
    </>
  ),
}

export interface IconProps {
  name: IconName
  size?: number
  className?: string
  title?: string
  style?: CSSProperties
  strokeWidth?: number
}

export function Icon({ name, size = 14, className, title, style, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg
      className={`ico${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      style={style}
    >
      {title && <title>{title}</title>}
      {GLYPHS[name]}
    </svg>
  )
}

export const FACTION_CREST: Record<FactionId | 'all', IconName> = {
  all: 'crest-all',
  vanguard: 'crest-vanguard',
  kraxen: 'crest-kraxen',
  solaris: 'crest-solaris',
  eldritch: 'crest-eldritch',
  neutral: 'crest-neutral',
}

export const BIOME_EMBLEM: Record<BiomeEntry['theme'], IconName> = {
  temperate: 'biome-temperate',
  tundra: 'biome-tundra',
  volcanic: 'biome-volcanic',
  desert: 'biome-desert',
}

/** Beveled crest tile tinted with the faction color variable. */
export function FactionCrest({ faction, size = 14 }: { faction: FactionId | 'all'; size?: number }) {
  return (
    <span className={`crest crest-${faction}`} aria-hidden>
      <Icon name={FACTION_CREST[faction]} size={size} />
    </span>
  )
}

/** Native pixel-art HUD icon from the run-micro-rts/ui pack (12x9 cells). */
export type PixelIconId =
  | 'mineral'
  | 'gold'
  | 'gas'
  | 'supply'
  | 'move'
  | 'stop'
  | 'hold'
  | 'attack'
  | 'patrol'
  | 'build'
  | 'repair'
  | 'rally'

export function PixelIcon({ id, scale = 2 }: { id: PixelIconId; scale?: number }) {
  return (
    <span className="pixel-icon" aria-hidden>
      <SpriteCellCanvas leafId={LEAF_UI} path={`icons/icon-${id}.png`} cellW={12} cellH={9} scale={scale} />
    </span>
  )
}
