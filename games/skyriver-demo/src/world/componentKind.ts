/**
 * @file componentKind.ts — which draw batch a physical component belongs to.
 *
 * Its own module so the contact query (world/solidQuery.ts) can type a component row without
 * importing the city recipe, which is what keeps the recipe, the renderer and the camera rig free of
 * a module-initialisation loop.
 */

/** The `skyriver.city.towers` batch: a tower mass. */
export const SKYRIVER_COMPONENT_TOWER = 0;
/** The `skyriver.city.trim` batch: a trim, roof-detail or bridge member. */
export const SKYRIVER_COMPONENT_TRIM = 1;

export type SkyriverComponentSourceKind =
  | typeof SKYRIVER_COMPONENT_TOWER
  | typeof SKYRIVER_COMPONENT_TRIM;
