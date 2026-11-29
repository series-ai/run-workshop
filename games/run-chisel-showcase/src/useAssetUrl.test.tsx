// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetRef } from './assetSource'

vi.mock('./assetSource', () => ({
  resolveAssetUrl: (ref: AssetRef) => Promise.resolve(`jam/${ref.leafId}/${ref.path}`),
}))

const { useAssetUrl, useAssetUrls } = await import('./useAssetUrl')

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const WINDMILL: AssetRef = { leafId: 'run-chisel-medieval-props', path: 'Models/prop_windmill.glb' }
const LANTERN: AssetRef = { leafId: 'run-chisel-medieval-props', path: 'Models/prop_lantern.glb' }

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
})

/** Renders `read(ref)` and records every value it returns, render by render. */
function track<T>(read: (ref: AssetRef) => T) {
  const seen: { ref: AssetRef; value: T }[] = []
  function Probe({ asset }: { asset: AssetRef }) {
    seen.push({ ref: asset, value: read(asset) })
    return null
  }
  root = createRoot(document.createElement('div'))
  return {
    seen,
    show: async (asset: AssetRef) => {
      await act(async () => root!.render(<Probe asset={asset} />))
    },
  }
}

const urlOf = (ref: AssetRef) => `jam/${ref.leafId}/${ref.path}`

describe('asset URL hooks', () => {
  it.each([
    ['useAssetUrls', (ref: AssetRef) => useAssetUrls([ref])?.[0] ?? null],
    ['useAssetUrl', (ref: AssetRef) => useAssetUrl(ref)],
  ] as const)('%s never returns the URL of the previous asset when a reused element gets a new one', async (_, read) => {
    const { seen, show } = track(read)
    await show(WINDMILL)
    await show(LANTERN)
    // Every render sees either no URL yet or the URL of the asset it rendered with. A reused
    // PolyProp that reads the old URL looks up the new node name in the old GLB and throws.
    for (const { ref, value } of seen) expect(value === null || value === urlOf(ref)).toBe(true)
    expect(seen.at(-1)).toEqual({ ref: LANTERN, value: urlOf(LANTERN) })
  })
})
