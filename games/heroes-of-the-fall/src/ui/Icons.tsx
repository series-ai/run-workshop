import type { ReactNode } from 'react'
import type { PlanetThemeId } from '../catalog'
import type { HeroFactionId, PassiveModId, StratagemId } from '../sim/stratagems'

/**
 * Custom geometric inline SVG icon set for the Heroes of the Fall tactical console.
 * All icons use currentColor, so CSS sets the color. No emoji or font glyphs are used.
 */

const S = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'square' as const,
  strokeLinejoin: 'miter' as const,
}

/* ------------------------------------------------------------------ */
/* Stratagem emblems (20x20 viewBox)                                   */
/* ------------------------------------------------------------------ */

const STRATAGEM_PATHS: Record<StratagemId, ReactNode> = {
  'micro-nova': (
    <>
      <circle cx="10" cy="10" r="3.2" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="7.6" {...S} strokeDasharray="2.4 1.6" />
      <path d="M10 1v3M10 16v3M1 10h3M16 10h3M3.6 3.6l2.1 2.1M14.3 14.3l2.1 2.1M3.6 16.4l2.1-2.1M14.3 5.7l2.1-2.1" {...S} />
    </>
  ),
  railcannon: (
    <>
      <path d="M8.5 1h3v10h-3z" fill="currentColor" stroke="none" />
      <path d="M6 1v7M14 1v7" {...S} strokeWidth={1} />
      <ellipse cx="10" cy="15" rx="7" ry="3" {...S} />
      <path d="M10 12.5v5M5.5 15h9" {...S} strokeWidth={1} />
    </>
  ),
  'cluster-airburst': (
    <>
      <circle cx="10" cy="5" r="2.4" fill="currentColor" stroke="none" />
      <circle cx="5" cy="13" r="2.4" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13" r="2.4" fill="currentColor" stroke="none" />
      <path d="M10 9.5v1.5M7.6 7.6l1 1M12.4 7.6l-1 1M8 17.5h4M1.5 9l1.5 1M18.5 9 17 10" {...S} />
    </>
  ),
  'emp-dome': (
    <>
      <path d="M2 16a8 8 0 0 1 16 0" {...S} />
      <path d="M1 17.5h18" {...S} />
      <path d="M11 5 7.5 11h4L9 15.5" {...S} strokeWidth={1.6} />
      <path d="M4.5 12.5a6 6 0 0 1 1-2.5M15.5 12.5a6 6 0 0 0-1-2.5" {...S} strokeWidth={1} />
    </>
  ),
  'autocannon-pod': (
    <>
      <path d="M4 18 6 13h8l2 5z" fill="currentColor" stroke="none" />
      <rect x="5.5" y="7" width="8" height="6" {...S} />
      <path d="M13.5 9h5.5M13.5 11h5.5" {...S} strokeWidth={1.2} />
      <path d="M8 4.5h3v2.5H8z" fill="currentColor" stroke="none" />
    </>
  ),
  'tesla-spire': (
    <>
      <path d="M10 2 7 18h6z" {...S} />
      <circle cx="10" cy="3.5" r="1.8" fill="currentColor" stroke="none" />
      <path d="M8.5 9h3M8 13h4" {...S} strokeWidth={1} />
      <path d="M6 4 3.5 6.5l2 1L2 11M14 4l2.5 2.5-2 1L18 11" {...S} strokeWidth={1.2} />
    </>
  ),
  'marine-pod': (
    <>
      <path d="M6 6h8v7l-4 5-4-5z" {...S} />
      <path d="M6 9 3 12v2M14 9l3 3v2" {...S} strokeWidth={1.2} />
      <path d="M8 9h4" {...S} strokeWidth={1.2} />
      <path d="M7 1v3M10 1v3M13 1v3" {...S} strokeWidth={1} />
    </>
  ),
  'tank-airlift': (
    <>
      <path d="M10 1v3M6 4h8" {...S} strokeWidth={1.2} />
      <path d="M6 4 4 8M14 4l2 4" {...S} strokeWidth={1} />
      <rect x="7" y="9" width="6" height="3.5" fill="currentColor" stroke="none" />
      <path d="M13 10.5h5.5" {...S} strokeWidth={1.4} />
      <path d="M2.5 13h15l-1.5 4.5H4z" {...S} />
    </>
  ),
  'recon-flare': (
    <>
      <path d="M10 1.5 11.6 8.4 18.5 10 11.6 11.6 10 18.5 8.4 11.6 1.5 10 8.4 8.4z" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="5.6" {...S} strokeWidth={1} strokeDasharray="1.6 2" />
    </>
  ),
  'nano-repair': (
    <>
      <path d="M10 1.5 17.4 5.75v8.5L10 18.5 2.6 14.25v-8.5z" {...S} />
      <path d="M8.5 6h3v2.5H14v3h-2.5V14h-3v-2.5H6v-3h2.5z" fill="currentColor" stroke="none" />
    </>
  ),
  'seaf-barrage': (
    <>
      <path d="M4 16.5 9 4l2.5 1-5 12.5zM10.5 16.5 15 6l2.2 1-4.5 10.5z" fill="currentColor" stroke="none" />
      <path d="M2 18h16M5 2.5 7.5 1M12 4.5 14.5 3" {...S} strokeWidth={1.3} />
    </>
  ),
  'hellbomb-nuke': (
    <>
      <circle cx="10" cy="10" r="2.2" fill="currentColor" stroke="none" />
      <path d="M10 1.8 13.4 7.5H6.6z" fill="currentColor" stroke="none" />
      <path d="M2.6 14.2 8.2 11.4 5.4 17z" fill="currentColor" stroke="none" />
      <path d="M17.4 14.2 11.8 11.4 14.6 17z" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="8.2" {...S} strokeWidth={1.1} strokeDasharray="2.2 1.6" />
    </>
  ),
}

export function StratagemIcon({ id, size = 20, className }: { readonly id: StratagemId; readonly size?: number; readonly className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      shapeRendering="geometricPrecision"
    >
      {STRATAGEM_PATHS[id]}
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Tactical HUD icons (16x16 viewBox)                                  */
/* ------------------------------------------------------------------ */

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

const HUD_PATHS: Record<HudIconName, ReactNode> = {
  // Orbital Bridge: cruiser hull silhouette over a planet arc
  bridge: (
    <>
      <path d="M1.5 14.5a9 4 0 0 1 13 0" {...S} strokeWidth={1.2} />
      <path d="M2 7.5 8 4l6 3.5-6 2.2z" fill="currentColor" stroke="none" />
      <path d="M8 1.5V4M5 9.8 3.5 12M11 9.8l1.5 2.2" {...S} strokeWidth={1.2} />
    </>
  ),
  // Orbital Cruiser module bay: hex engine core
  cruiser: (
    <>
      <path d="M8 1.5 13.6 4.7v6.6L8 14.5 2.4 11.3V4.7z" {...S} strokeWidth={1.3} />
      <path d="M8 5 10.6 6.5v3L8 11 5.4 9.5v-3z" fill="currentColor" stroke="none" />
    </>
  ),
  // Comms: antenna mast + signal arcs
  comms: (
    <>
      <path d="M8 7v7.5M5.5 14.5h5" {...S} strokeWidth={1.4} />
      <circle cx="8" cy="6" r="1.4" fill="currentColor" stroke="none" />
      <path d="M4.6 2.8a4.8 4.8 0 0 0 0 6.4M11.4 2.8a4.8 4.8 0 0 1 0 6.4" {...S} strokeWidth={1.2} />
    </>
  ),
  // Skycall Armory: 4-slot rack
  armory: (
    <>
      <rect x="1.5" y="3" width="5.5" height="4.5" rx="0.8" fill="currentColor" stroke="none" />
      <rect x="9" y="3" width="5.5" height="4.5" rx="0.8" {...S} strokeWidth={1.2} />
      <rect x="1.5" y="9" width="5.5" height="4.5" rx="0.8" {...S} strokeWidth={1.2} />
      <rect x="9" y="9" width="5.5" height="4.5" rx="0.8" fill="currentColor" stroke="none" />
    </>
  ),
  lock: (
    <>
      <rect x="3" y="7" width="10" height="7.5" rx="1.2" fill="currentColor" stroke="none" />
      <path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" {...S} strokeWidth={1.5} />
      <rect x="7.2" y="9.6" width="1.6" height="2.6" fill="#05060c" stroke="none" />
    </>
  ),
  // Rank medal: ribbon + star disc
  medal: (
    <>
      <path d="M4.5 1.5h2.5L8 5 9 1.5h2.5L9.5 6.5h-3z" fill="currentColor" stroke="none" opacity="0.7" />
      <circle cx="8" cy="10.5" r="4" fill="currentColor" stroke="none" />
      <path d="M8 8.2 8.7 9.7 10.3 9.9 9.1 11 9.4 12.6 8 11.8 6.6 12.6 6.9 11 5.7 9.9 7.3 9.7z" fill="#05060c" stroke="none" />
    </>
  ),
  link: (
    <>
      <path d="M6.8 9.2 9.2 6.8" {...S} strokeWidth={1.5} />
      <path d="M7.4 4.6 8.8 3.2a2.6 2.6 0 0 1 3.7 3.7L11 8.4M8.6 11.4 7.2 12.8a2.6 2.6 0 0 1-3.7-3.7L5 7.6" {...S} strokeWidth={1.5} />
    </>
  ),
  star: (
    <path
      d="M8 1.6 9.9 5.6 14.3 6.2 11.1 9.3 11.9 13.7 8 11.6 4.1 13.7 4.9 9.3 1.7 6.2 6.1 5.6z"
      fill="currentColor"
      stroke="none"
    />
  ),
  'monolith-eye': (
    <>
      <path d="M5 15 6 3l2-2 2 2 1 12z" {...S} strokeWidth={1.2} />
      <path d="M5.8 8.5Q8 6 10.2 8.5 8 11 5.8 8.5z" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8.5" r="0.9" fill="#05060c" stroke="none" />
      <path d="M2 15h12" {...S} strokeWidth={1.2} />
    </>
  ),
  threat: (
    <>
      <path d="M3 9.5 8 4.5l5 5" {...S} strokeWidth={1.8} />
      <path d="M3 14 8 9l5 5" {...S} strokeWidth={1.8} />
    </>
  ),
  reinforce: (
    <>
      <path d="M5 5h6v5l-3 4-3-4z" fill="currentColor" stroke="none" />
      <path d="M5.5 1v2.5M8 1v2.5M10.5 1v2.5" {...S} strokeWidth={1} />
      <path d="M5 7 3 9M11 7l2 2" {...S} strokeWidth={1} />
    </>
  ),
  kills: (
    <>
      <circle cx="8" cy="8" r="5" {...S} />
      <path d="M8 1v4M8 11v4M1 8h4M11 8h4" {...S} />
      <rect x="7" y="7" width="2" height="2" fill="currentColor" stroke="none" />
    </>
  ),
  hazard: (
    <>
      <path d="M8 1.5 15 14.5H1z" fill="currentColor" stroke="none" />
      <path d="M7.1 5.5h1.8l-.4 5h-1z" fill="#14060a" stroke="none" />
      <rect x="7.1" y="11.5" width="1.8" height="1.8" fill="#14060a" stroke="none" />
    </>
  ),
  charge: <path d="M9.5 1 3 9h4l-1 6 7-8.5H9z" fill="currentColor" stroke="none" />,
  zoom: (
    <>
      <circle cx="6.5" cy="6.5" r="4.5" {...S} />
      <path d="M10 10l4.5 4.5" {...S} strokeWidth={2} />
      <path d="M4.5 6.5h4M6.5 4.5v4" {...S} strokeWidth={1.2} />
    </>
  ),
  pause: (
    <>
      <rect x="3.5" y="2.5" width="3" height="11" fill="currentColor" stroke="none" />
      <rect x="9.5" y="2.5" width="3" height="11" fill="currentColor" stroke="none" />
    </>
  ),
  play: <path d="M4 2.5v11L13.5 8z" fill="currentColor" stroke="none" />,
  redeploy: (
    <>
      <path d="M13 8a5 5 0 1 1-1.5-3.6" {...S} />
      <path d="M12.5 1.5v3.5H9" {...S} />
      <path d="M8 6v3.5M6.5 8.2 8 9.8l1.5-1.6" {...S} strokeWidth={1.2} />
    </>
  ),
  guide: (
    <>
      <path d="M1.5 4.5Q5 3.5 8 5.5v9Q5 12.5 1.5 13.5z" {...S} strokeWidth={1.2} />
      <path d="M14.5 4.5Q11 3.5 8 5.5v9q3-2 6.5-1z" {...S} strokeWidth={1.2} />
      <circle cx="8" cy="1.8" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  close: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" {...S} strokeWidth={1.8} />,
  'arrow-right': <path d="M2.5 8h10M8.5 3.5 13 8l-4.5 4.5" {...S} strokeWidth={1.8} />,
  check: <path d="M2.5 8.5 6 12l7.5-8" {...S} strokeWidth={2} />,
  extract: (
    <>
      <path d="M8 1.5 14.5 8 8 14.5 1.5 8z" {...S} strokeWidth={1.3} />
      <path d="M5.5 8.5 8 6l2.5 2.5M5.5 11 8 8.5l2.5 2.5" {...S} strokeWidth={1.3} />
    </>
  ),
  hero: (
    <>
      <path d="M8 1.5 13 4v4.5c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z" fill="currentColor" stroke="none" />
      <path d="M5.5 7 8 9.5 10.5 7" fill="none" stroke="#05060c" strokeWidth={1.4} />
    </>
  ),
  skull: (
    <>
      <path d="M2.5 7a5.5 5.5 0 0 1 11 0v3l-2 1v3h-7v-3l-2-1z" fill="currentColor" stroke="none" />
      <rect x="4.6" y="6.6" width="2.4" height="2.4" fill="#05060c" stroke="none" />
      <rect x="9" y="6.6" width="2.4" height="2.4" fill="#05060c" stroke="none" />
      <path d="M6.5 12v2M9.5 12v2" stroke="#05060c" strokeWidth={1} />
    </>
  ),
  timer: (
    <>
      <circle cx="8" cy="9" r="5.5" {...S} />
      <path d="M8 6v3.5h2.5M6 1.5h4" {...S} strokeWidth={1.3} />
    </>
  ),
  drop: (
    <>
      <path d="M8 1.5v9M4.5 7.5 8 11l3.5-3.5" {...S} strokeWidth={1.6} />
      <path d="M2 14.5h12" {...S} strokeWidth={1.4} />
    </>
  ),
  // Mission menu: three slider rails with offset knobs
  menu: (
    <>
      <path d="M1.5 3.5h13M1.5 8h13M1.5 12.5h13" {...S} strokeWidth={1.3} />
      <rect x="9" y="1.8" width="3" height="3.4" rx="0.8" fill="currentColor" stroke="none" />
      <rect x="3.5" y="6.3" width="3" height="3.4" rx="0.8" fill="currentColor" stroke="none" />
      <rect x="7.5" y="10.8" width="3" height="3.4" rx="0.8" fill="currentColor" stroke="none" />
    </>
  ),
  // Crystal resource shard
  crystal: (
    <>
      <path d="M8 1 13.5 6.5 8 15 2.5 6.5z" fill="currentColor" stroke="none" />
      <path d="M8 1v14M2.5 6.5h11" stroke="#080a12" strokeWidth={1} />
    </>
  ),
  // Spendable Salvage alloy nut/gear (distinct from objective crystal!)
  salvage: (
    <>
      <path d="M8 1.5 13.5 4.7v6.6L8 14.5 2.5 11.3V4.7z" {...S} strokeWidth={1.5} />
      <circle cx="8" cy="8" r="2.2" fill="currentColor" stroke="none" />
    </>
  ),
  // Hover-Mule Harvester icon
  harvester: (
    <>
      <path d="M2 9h12v4H2z" {...S} strokeWidth={1.3} />
      <path d="M5 9 6.5 4h3L11 9" {...S} strokeWidth={1.3} />
      <circle cx="5" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="11" cy="11" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  // Eagle Strike Wing Rearm loop
  rearm: (
    <>
      <path d="M13 7a5 5 0 1 0-1.5 4.2" {...S} strokeWidth={1.5} />
      <path d="M13 3v4H9" {...S} strokeWidth={1.5} />
    </>
  ),
  // Passive / Rig Slot lock icon
  rig: (
    <>
      <rect x="3" y="4" width="10" height="9" {...S} strokeWidth={1.3} />
      <path d="M6 4V2.5h4V4M6 8.5h4" {...S} strokeWidth={1.3} />
    </>
  ),
  // SEAF Artillery cannon
  seaf: (
    <>
      <path d="M3 13h10M5 13l2-5 5-5 1.5 1.5-5 5" {...S} strokeWidth={1.5} />
      <circle cx="6.5" cy="10.5" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  squad: (
    <>
      <circle cx="5.5" cy="5.5" r="2" {...S} strokeWidth={1.3} />
      <path d="M2 13v-1.2c0-1.6 1.5-2.6 3.5-2.6s3.5 1 3.5 2.6V13" {...S} strokeWidth={1.3} />
      <circle cx="11" cy="6.2" r="1.6" {...S} strokeWidth={1.2} />
      <path d="M9.6 13v-1c0-1.1 1-1.9 2.4-1.9 1.2 0 2 .8 2 1.9v1" {...S} strokeWidth={1.2} />
    </>
  ),
  sound: (
    <>
      <path d="M2.5 6h2.8L9 3v10L5.3 10H2.5z" {...S} strokeWidth={1.3} />
      <path d="M11.2 5.6a3.4 3.4 0 0 1 0 4.8M13 3.8a5.8 5.8 0 0 1 0 8.4" {...S} strokeWidth={1.3} />
    </>
  ),
  mute: (
    <>
      <path d="M2.5 6h2.8L9 3v10L5.3 10H2.5z" {...S} strokeWidth={1.3} />
      <path d="M11 6l3.5 4M14.5 6L11 10" {...S} strokeWidth={1.4} />
    </>
  ),
  share: (
    <>
      <path d="M8 2.5v7.5M5 5.5 8 2.5l3 3" {...S} strokeWidth={1.4} />
      <path d="M3 9.5v3.5h10V9.5" {...S} strokeWidth={1.4} />
    </>
  ),
  copy: (
    <>
      <rect x="5.5" y="5.5" width="7.5" height="8" {...S} strokeWidth={1.3} />
      <path d="M10.5 5.5V3H3v8h2.5" {...S} strokeWidth={1.3} />
    </>
  ),
  terminal: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" {...S} strokeWidth={1.3} />
      <path d="M4.5 6.5 7 8.5 4.5 10.5M8.5 10.5h3" {...S} strokeWidth={1.4} />
    </>
  ),
  'arrow-up': <path d="M8 2.5 3 8h3.2v5.5h3.6V8H13z" fill="currentColor" stroke="none" />,
  'arrow-down': <path d="M8 13.5 13 8H9.8V2.5H6.2V8H3z" fill="currentColor" stroke="none" />,
  'arrow-left': <path d="M2.5 8 8 13V9.8h5.5V6.2H8V3z" fill="currentColor" stroke="none" />,
}

export function ArrowGlyph({
  dir,
  size = 14,
  className,
}: {
  readonly dir: 'U' | 'D' | 'L' | 'R'
  readonly size?: number
  readonly className?: string
}) {
  const path =
    dir === 'U'
      ? 'M8 2 2.5 8h3.5v6h4V8h3.5z'
      : dir === 'D'
        ? 'M8 14 13.5 8H10V2H6v6H2.5z'
        : dir === 'L'
          ? 'M2 8 8 13.5V10h6V6H8V2.5z'
          : 'M14 8 8 2.5V6H2v4h6v3.5z'
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={path} fill="currentColor" />
    </svg>
  )
}

export function HudIcon({ name, size = 16, className }: { readonly name: HudIconName; readonly size?: number; readonly className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {HUD_PATHS[name]}
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Biome icons (16x16 viewBox)                                         */
/* ------------------------------------------------------------------ */

const BIOME_PATHS: Record<PlanetThemeId, ReactNode> = {
  // Frontier: twin pines on a ridge line
  temperate: (
    <>
      <path d="M5 2 1.5 9H3.5L1 13h8L6.5 9h2z" fill="currentColor" stroke="none" />
      <path d="M11.5 5 9.5 9.5h1.3L9 13h5l-1.8-3.5h1.3z" fill="currentColor" stroke="none" opacity="0.72" />
      <path d="M0.5 14.5h15" {...S} strokeWidth={1.2} />
    </>
  ),
  // Tundra: six-arm ice crystal
  tundra: (
    <>
      <path d="M8 1v14M1.9 4.5l12.2 7M1.9 11.5l12.2-7" {...S} strokeWidth={1.3} />
      <path d="M6.3 2.4 8 4l1.7-1.6M6.3 13.6 8 12l1.7 1.6" {...S} strokeWidth={1.1} />
    </>
  ),
  // Ashlands: volcano with ash plume
  volcanic: (
    <>
      <path d="M1 14.5 6 6.5h4l5 8z" fill="currentColor" stroke="none" />
      <path d="M7 6.5 8 9l1-2.5" fill="#05060c" stroke="none" />
      <path d="M8 5V3.5M6 4 4.5 2.5M10 4l1.5-1.5" {...S} strokeWidth={1.2} />
    </>
  ),
  // Sun-Dunes: low sun over dune waves
  desert: (
    <>
      <path d="M4 9a4 4 0 0 1 8 0z" fill="currentColor" stroke="none" />
      <path d="M8 1.5v2M2.7 3.7l1.4 1.4M13.3 3.7l-1.4 1.4" {...S} strokeWidth={1.2} />
      <path d="M0.5 11.5q3.75-2 7.5 0t7.5 0M0.5 14.5q3.75-2 7.5 0t7.5 0" {...S} strokeWidth={1.2} />
    </>
  ),
}

export function BiomeIcon({ theme, size = 16, className }: { readonly theme: PlanetThemeId; readonly size?: number; readonly className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {BIOME_PATHS[theme]}
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Faction Crest emblems (16x16 viewBox)                              */
/* ------------------------------------------------------------------ */

const FACTION_PATHS: Record<HeroFactionId, ReactNode> = {
  // Vanguard: rank shield with double chevron
  vanguard: (
    <>
      <path d="M8 1 14 3.5V8c0 3.5-2.6 5.8-6 7-3.4-1.2-6-3.5-6-7V3.5z" {...S} strokeWidth={1.3} />
      <path d="M4.5 6.5 8 9l3.5-2.5M4.5 9.5 8 12l3.5-2.5" {...S} strokeWidth={1.3} />
    </>
  ),
  // Solaris: radiant halo cross
  solaris: (
    <>
      <circle cx="8" cy="8" r="5.6" {...S} strokeWidth={1.1} />
      <path d="M6.6 1h2.8v5.6H15v2.8H9.4V15H6.6V9.4H1V6.6h5.6z" fill="currentColor" stroke="none" />
    </>
  ),
  // Kraxen: horned mantis claw crest
  kraxen: (
    <>
      <path d="M2 13 4.5 5 8 8.5 11.5 5 14 13 11 10.5 8 14 5 10.5z" fill="currentColor" stroke="none" />
      <path d="M3 3 6.2 6.2M13 3 9.8 6.2M8 1.5v4" {...S} strokeWidth={1.4} />
    </>
  ),
  // Frontier (Neutral): armored forge hexagon
  neutral: (
    <>
      <path d="M8 1 14 4.5v7L8 15l-6-3.5v-7z" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="2.6" fill="#05060c" stroke="none" />
      <path d="M8 5.4v5.2M5.4 8h5.2" stroke="currentColor" strokeWidth={1} />
    </>
  ),
  // Hollow Choir (Eldritch): fractured rift halo & void scythe
  eldritch: (
    <>
      <path d="M3.5 12.5A6 6 0 1 1 12.5 12.5" {...S} strokeWidth={1.2} />
      <path d="M8 2.5v11.5" {...S} strokeWidth={1.4} />
      <path d="M8 3.5Q13 3 14.5 7.5 11.5 6 8 6.5z" fill="currentColor" stroke="none" />
      <circle cx="8" cy="9.5" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
}

export function FactionIcon({ id, size = 14, className }: { readonly id: HeroFactionId; readonly size?: number; readonly className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {FACTION_PATHS[id]}
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Universal Passive Mod icons (16x16 viewBox)                        */
/* ------------------------------------------------------------------ */

const PASSIVE_PATHS: Record<PassiveModId, ReactNode> = {
  // Tactical Cadence: twin forward chevron pulse
  'command-aura': (
    <>
      <path d="M2.5 4.5 7 8l-4.5 3.5M8.5 4.5 13 8l-4.5 3.5" {...S} strokeWidth={1.7} />
    </>
  ),
  // Orbital Relay: satellite dish + downlink waves
  'fast-uplink': (
    <>
      <path d="M8 2v9M5 8l3 3 3-3" {...S} strokeWidth={1.6} />
      <path d="M3 13.5h10M4.5 3.5a5 5 0 0 1 7 0" {...S} strokeWidth={1.2} />
    </>
  ),
  // Servo-Thrower: parabolic throw arc + target ring
  'servo-arm': (
    <>
      <path d="M2 12.5Q8 2.5 13.5 9.5" {...S} strokeWidth={1.5} />
      <circle cx="13.5" cy="11" r="2" fill="currentColor" stroke="none" />
      <path d="M1.5 14h4" {...S} strokeWidth={1.4} />
    </>
  ),
  // Reactive Plating: armored hex shield + repair cross
  'nano-plating': (
    <>
      <path d="M8 1.5 14 4.5v5c0 2.6-2.5 4.5-6 5.5-3.5-1-6-2.9-6-5.5v-5z" {...S} strokeWidth={1.3} />
      <path d="M8 5.2v5.6M5.2 8h5.6" {...S} strokeWidth={1.6} />
    </>
  ),
  // Overcharge Rounds: jagged piercing bolt
  'overcharge-core': (
    <>
      <path d="M1.5 8h9M7.5 4.5 11.5 8l-4 3.5" {...S} strokeWidth={1.7} />
      <path d="M13 3.5v9" {...S} strokeWidth={1.6} />
    </>
  ),
  // Kinetic Stride: winged boot / speed streak
  'thruster-pack': (
    <>
      <path d="M1.5 5h6M3 8h7M1.5 11h5" {...S} strokeWidth={1.4} />
      <path d="M9.5 3.5 14.5 8l-5 4.5z" fill="currentColor" stroke="none" />
    </>
  ),
}

export function PassiveIcon({ id, size = 13, className }: { readonly id: PassiveModId; readonly size?: number; readonly className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {PASSIVE_PATHS[id]}
    </svg>
  )
}

/** Sharp brand mark: falling star piercing a broken ring. */
export function BrandMark({ size = 22 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3.5 6.5A8 8 0 0 1 16.5 6.5M16.5 13.5A8 8 0 0 1 3.5 13.5" fill="none" stroke="currentColor" strokeWidth={1.4} />
      <path d="M10 1 12 8 10 19 8 8z" fill="currentColor" />
      <path d="M1 10h4M15 10h4" stroke="currentColor" strokeWidth={1.4} />
    </svg>
  )
}
