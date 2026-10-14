/**
 * @file contactRadii.ts — the two contact spheres, defined once.
 *
 * Plan anchors (.plans/open-city.html): D3 "swept sphere narrow phase for radius 14", D8 "chase
 * camera radius 8 must sweep ... against the same set".
 *
 * These numbers were written out in three places (the simulation's FLYER_COLLISION_RADIUS_M, the
 * clearance audit's CLEARANCE_SHUTTLE_RADIUS_M, and a local `cameraRadiusM = 8` inside the old block
 * derivation). A radius is a domain invariant, so it lives in one module that the simulation, the
 * camera rig, the recipe's route planner and the clearance audit all read — and it sits in
 * src/world so none of those four has to import another's module to get it.
 */

/** Shuttle contact sphere: the hull's half length plus margin, metres. */
export const SKYRIVER_SHUTTLE_CONTACT_RADIUS_M = 14;

/** Chase-camera contact sphere: the near plane and its corners, plus margin, metres. */
export const SKYRIVER_CAMERA_CONTACT_RADIUS_M = 8;
