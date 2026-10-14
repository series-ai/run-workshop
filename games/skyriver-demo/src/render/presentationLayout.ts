/**
 * @file presentationLayout.ts — compatibility surface for the presented city layout.
 *
 * The loop tiling moved to src/world/layout.ts with the raw lot grid, so the physical recipe can
 * reach it without importing a render module (plan open-city D8, "a neutral src/world recipe
 * boundary"). `presentCityLayout` keeps its public `boxes` authority (plan D2) through
 * src/world/cityAuthority.ts. Every existing `render/presentationLayout` import keeps resolving.
 */
export { presentCityLayout } from '../world/cityAuthority';
export type { SkyriverAuthoritativeCityLayout } from '../world/cityAuthority';
export {
  SKYRIVER_PRESENTED_MAX_HEIGHT_M,
  SKYRIVER_ROOFLINE_MIN_M,
  podiumLotHeight,
} from '../world/layout';
