import type { CSSProperties } from 'react'
import iconSheet from '../assets/bit8/icons.png'
import iconNames from '../assets/bit8/icons.json'
import type { PlanetThemeId } from '../catalog'
import type { HeroFactionId, PassiveModId, StratagemId } from '../sim/stratagems'

/**
 * The icon set of the tactical console. Each icon is one 16 px cell of the
 * Bit8 icon strip. An icon draws at 16 px or at 32 px, so its pixels stay whole.
 */

const CELL = 16
const COLUMN_BY_NAME: ReadonlyMap<string, number> = new Map(iconNames.map((name, column) => [name, column]))

function Bit8Icon({ name, size, className }: { readonly name: string; readonly size: number; readonly className?: string }) {
  const column = COLUMN_BY_NAME.get(name)
  if (column === undefined) throw new Error(`The Bit8 icon sheet has no icon "${name}".`)
  const scale = size > 20 ? 2 : 1
  const side = CELL * scale
  const style: CSSProperties = {
    width: side,
    height: side,
    backgroundImage: `url(${iconSheet})`,
    backgroundPosition: `${-column * side}px 0`,
    backgroundSize: `${iconNames.length * side}px ${side}px`,
  }
  return <span className={className ? `bit8-icon ${className}` : 'bit8-icon'} style={style} aria-hidden="true" />
}

export function StratagemIcon({ id, size = 20, className }: { readonly id: StratagemId; readonly size?: number; readonly className?: string }) {
  return <Bit8Icon name={`stratagem/${id}`} size={size} className={className} />
}

export type HudIconName =
  | 'monolith-eye'
  | 'threat'
  | 'reinforce'
  | 'kills'
  | 'hazard'
  | 'charge'
  | 'zoom'
  | 'pause'
  | 'play'
  | 'redeploy'
  | 'guide'
  | 'close'
  | 'arrow-right'
  | 'check'
  | 'extract'
  | 'hero'
  | 'skull'
  | 'timer'
  | 'drop'
  | 'menu'
  | 'crystal'
  | 'salvage'
  | 'harvester'
  | 'rearm'
  | 'rig'
  | 'seaf'
  | 'squad'
  | 'share'
  | 'copy'
  | 'terminal'
  | 'arrow-up'
  | 'arrow-down'
  | 'arrow-left'
  | 'star'
  | 'bridge'
  | 'cruiser'
  | 'comms'
  | 'armory'
  | 'lock'
  | 'medal'
  | 'sound'
  | 'mute'
  | 'link'

export function HudIcon({ name, size = 16, className }: { readonly name: HudIconName; readonly size?: number; readonly className?: string }) {
  return <Bit8Icon name={`hud/${name}`} size={size} className={className} />
}

/** One arrow on an 8 x 8 grid. The text color of the parent sets its color. */
const ARROW_PATH: Record<'U' | 'D' | 'L' | 'R', string> = {
  U: 'M3 0h2v1h1v1h1v1h1v1H5v4H3V4H0V3h1V2h1V1h1z',
  D: 'M3 8h2V7h1V6h1V5h1V4H5V0H3v4H0v1h1v1h1v1h1z',
  L: 'M0 3v2h1v1h1v1h1v1h1V5h4V3H4V0H3v1H2v1H1v1z',
  R: 'M8 3v2H7v1H6v1H5v1H4V5H0V3h4V0h1v1h1v1h1v1z',
}

export function ArrowGlyph({
  dir,
  size = 16,
  className,
}: {
  readonly dir: 'U' | 'D' | 'L' | 'R'
  readonly size?: number
  readonly className?: string
}) {
  const side = Math.max(1, Math.round(size / 8)) * 8
  return (
    <svg className={className} width={side} height={side} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={ARROW_PATH[dir]} fill="currentColor" />
    </svg>
  )
}

export function BiomeIcon({ theme, size = 16, className }: { readonly theme: PlanetThemeId; readonly size?: number; readonly className?: string }) {
  return <Bit8Icon name={`faction/${theme}`} size={size} className={className} />
}

export function FactionIcon({ id, size = 14, className }: { readonly id: HeroFactionId; readonly size?: number; readonly className?: string }) {
  return <Bit8Icon name={`faction/${id}`} size={size} className={className} />
}

export function PassiveIcon({ id, size = 13, className }: { readonly id: PassiveModId; readonly size?: number; readonly className?: string }) {
  return <Bit8Icon name={`passive/${id}`} size={size} className={className} />
}

export function BrandMark({ size = 22 }: { readonly size?: number }) {
  return <Bit8Icon name="faction/brand" size={size} />
}
