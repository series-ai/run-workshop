/**
 * @file cityAuthority.ts — the public city layout: lots plus the full authoritative solid set.
 *
 * Plan anchors (.plans/open-city.html): D2 names three consumers that must read one authority —
 * `createSkyriverSimConfig(...).boxes`, `deriveCityLayout(seed).boxes` and
 * `presentCityLayout(...).boxes`.
 *
 * The attachment lives in its own module for one structural reason: the solid set is derived *from*
 * the layout (world/solids.ts reads the presented lots), so world/layout.ts cannot import it back
 * without a module-initialisation loop. Keeping the raw lots solid-free and attaching the authority
 * one level up is what breaks the old generation recursion by construction rather than by care.
 */
import {
  deriveRawCityLayout,
  presentRawCityLayout,
  type SkyriverAuthoritativeCityLayout,
  type SkyriverCityLayout,
} from './layout';
import { deriveBlockBoxes } from './solids';

export type { SkyriverAuthoritativeCityLayout, SkyriverCityLayout } from './layout';

/** The seeded lot grid, with the authoritative component set for the same seed. */
export function deriveCityLayout(seed: number): SkyriverAuthoritativeCityLayout {
  const raw = deriveRawCityLayout(seed);
  return Object.freeze({ ...raw, boxes: deriveBlockBoxes(seed) });
}

/** The loop-tiled layout the city is drawn from, carrying the same authoritative component set. */
export function presentCityLayout(layout: SkyriverCityLayout): SkyriverAuthoritativeCityLayout {
  const presented = presentRawCityLayout(layout);
  return Object.freeze({ ...presented, boxes: deriveBlockBoxes(layout.seed) });
}
