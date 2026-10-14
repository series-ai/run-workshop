/**
 * @file corridor.ts — the straight canyon stretch the lots and the traffic swarm are built in.
 *
 * Plan anchors (.plans/open-city.html): D2 "keep the old visual corridor constants separate from the
 * sim flight bounds so raw towers are not pushed thousands of metres away by the new bounds".
 *
 * `CHASM_BOUNDS` named one box that meant two things: the straight stretch at the origin that the
 * seeded lot grid and the traffic swarm are laid out inside, and the volume free flight was clamped
 * to. Once the simulated craft started flying the whole 12.8 km loop in world coordinates the second
 * meaning had to grow to the loop while the first had to stay exactly where it was. This is the
 * first meaning, unchanged, in its own leaf module so the lot grid can read it without importing the
 * flight volume that is derived from the lot bands.
 */
export const SKYRIVER_VISUAL_CORRIDOR = Object.freeze({
  minX: -364,
  maxX: 364,
  minY: 122,
  maxY: 2000,
  minZ: -400,
  maxZ: 400,
});
