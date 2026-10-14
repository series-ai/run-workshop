/**
 * @file signAtlasLayout.ts — the sign atlas cell counts, as a leaf.
 *
 * Plan anchors (.plans/open-city.html): D8 "a neutral src/world recipe boundary"; ARCH-4 of the dual
 * review.
 *
 * The physical recipe picks a hero blade's atlas cell, so it needs the cell counts. It used to read
 * them from render/signAtlas.ts, which imports three, signDesign and signArt. That pulled Three.js
 * and the atlas canvas into the simulation module graph through sim/systems, world/solids and
 * world/cityGeometry, against the boundary the recipe header claims.
 *
 * The counts are plain numbers, so they live here instead. This module imports nothing. Both the
 * recipe and the atlas read them from here, so the two can never disagree about the cell grid.
 */

/** Vertical hero cells in the atlas. The recipe wraps a blade's slot through this count. */
export const HERO_VERTICAL_CELLS = 16;

/** Horizontal hero cells in the atlas. */
export const HERO_HORIZONTAL_CELLS = 4;
