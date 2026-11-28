/**
 * Published jam-ready-assets pack versions per leaf ID.
 * Generated via `npm --prefix ../../tools/micro-rts run sync-pins -- --target ~/dev/jam-ready-assets`
 * (manifest commit: f5ee0b5b96291ce91b619fb432ee7ba7b3b7e5b5).
 */
export const LEAF_2D = 'run-micro-rts/2D/space-scifi' as const
export const LEAF_UI = 'run-micro-rts/ui' as const

export const REQUIRED_LEAVES = [LEAF_2D, LEAF_UI] as const

export const PINS: Readonly<Record<string, string>> = {
  'run-micro-rts/2D/space-scifi': '46ea4fa69b0b',
  'run-micro-rts/ui': '9a46097abccc',
}
