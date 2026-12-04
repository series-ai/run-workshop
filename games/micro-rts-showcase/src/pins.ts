/**
 * Published jam-ready-assets pack versions per leaf ID.
 * Generated via `npm --prefix ../../tools/micro-rts run sync-pins -- --target ~/dev/jam-ready-assets`
 * (manifest commit: 4b1ab0656b57e5fd12b599ec509ea5d2a4a385d9).
 */
export const LEAF_2D = 'run-micro-rts/2D/space-scifi' as const
export const LEAF_UI = 'run-micro-rts/ui' as const

export const REQUIRED_LEAVES = [LEAF_2D, LEAF_UI] as const

export const PINS: Readonly<Record<string, string>> = {
  'run-micro-rts/2D/space-scifi': '2345defa2493',
  'run-micro-rts/ui': '030db6b7f667',
}
