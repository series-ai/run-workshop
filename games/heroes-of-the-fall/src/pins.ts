/**
 * Published jam-ready-assets pack versions per leaf ID.
 * Generated via `npm --prefix ../../tools/micro-rts run sync-pins -- --target ~/dev/jam-ready-assets`
 * (manifest commit: dae889f2c41baa72c1ad2f7655a0cf325b34b6f3).
 */
export const LEAF_2D = 'run-micro-rts/2D/space-scifi' as const
export const LEAF_UI = 'run-micro-rts/ui' as const

export const REQUIRED_LEAVES = [LEAF_2D, LEAF_UI] as const

export const PINS: Readonly<Record<string, string>> = {
  'run-micro-rts/2D/space-scifi': 'ce72d4b279ed',
  'run-micro-rts/ui': '9a46097abccc',
}
