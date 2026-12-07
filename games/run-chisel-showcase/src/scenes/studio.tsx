import { NeutralToneMapping } from 'three'

/**
 * Studio look that the lab, the context stage and the perf bench share.
 *
 * Three directional lights make each flat facet read: a warm key from the front right, a cool
 * fill from the front left and a cool rim from behind. No light casts a shadow (performance rule P2).
 */

/** Renderer options for each showcase canvas. Neutral tone mapping keeps the palette colors true. */
export const STUDIO_GL = { toneMapping: NeutralToneMapping } as const

export interface StudioLightsProps {
  /** Distance scale of the light positions. Use the approximate radius of the scene. */
  reach?: number
  /** The fill light. The perf bench turns it off to keep the fragment cost low. */
  fill?: boolean
}

export function StudioLights({ reach = 1, fill = true }: StudioLightsProps) {
  return (
    <>
      <hemisphereLight args={['#dce8ff', '#2c2c38', 0.68]} />
      <directionalLight position={[3.2 * reach, 5.2 * reach, 4.6 * reach]} intensity={2.05} color="#fff0d8" />
      {fill && <directionalLight position={[-5 * reach, 2.0 * reach, 3.0 * reach]} intensity={0.48} color="#b4ccf2" />}
      <directionalLight position={[-2.4 * reach, 3.8 * reach, -5.8 * reach]} intensity={1.35} color="#a8d2ff" />
    </>
  )
}
