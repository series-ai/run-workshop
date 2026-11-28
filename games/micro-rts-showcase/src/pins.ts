/**
 * Published jam-ready-assets pack versions per leaf ID.
 * Generated via `npm --prefix ../../tools/micro-rts run sync-pins -- --target ~/dev/jam-ready-assets`
 * (manifest commit: 0c804f44d6e6c08b5eaa03d77ca69d15f0eb380c).
 */
export const LEAF_2D = 'run-micro-rts/2D/space-scifi' as const
export const LEAF_UI = 'run-micro-rts/ui' as const

export const REQUIRED_LEAVES = [LEAF_2D, LEAF_UI] as const

export const PINS: Readonly<Record<string, string>> = {
  'run-micro-rts/2D/space-scifi': '0477ae5cc9e7',
  'run-micro-rts/ui': '9a46097abccc',
}
