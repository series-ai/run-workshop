/**
 * @file pinnedMath.ts — the pinned numeric boundary for every physics-affecting derivation.
 *
 * Plan anchors (.plans/open-city.html): D8 "numeric boundary" — one pinned transcendental profile,
 * installed into an isolated realm, shared by the node derivation, the browser derivation and the
 * pure fallback, so one seed has exactly one physical digest.
 *
 * WHY AN ISOLATED REALM RATHER THAN THE GLOBAL Math
 * -------------------------------------------------
 * JS engines agree bitwise on IEEE-754 + - * / and sqrt but not on the transcendentals. The SDK ships
 * an fdlibm profile for exactly that reason, and `installDeterministicMath` can install it into any
 * object that carries a `Math` property (core/deterministic-math.d.ts
 * `DeterministicMathInstallOptions.target`). Installing it into `globalThis` would change the meaning
 * of `Math.sin` for three.js, for the shader-string builders and for every unrelated module in the
 * process — a global side effect this game must not take. So the realm here is a plain object whose
 * `Math` *inherits* from the native one: the exact primitives (sqrt, abs, round, floor, min, max,
 * fround, sign, trunc) resolve through the prototype and stay native, the 22 shimmed transcendentals
 * become own properties of the realm, and the global `Math` is never touched.
 *
 * The realm is attested after installation (known-answer vectors plus function provenance) and then
 * frozen, so no later code can swap an implementation under a running derivation.
 *
 * Use `skyMath` for every value that reaches physical placement: layout hashes, warp tables, route
 * samples, packed instance matrices, contact geometry. Presentation-only values may use the global
 * `Math`; a value that feeds the authoritative solid set may not.
 */
import {
  DETERMINISTIC_MATH_PROFILE,
  DETERMINISTIC_MATH_VERSION,
  installDeterministicMath,
  isDeterministicMathInstalled,
} from '@series-inc/rundot-syncplay/core/deterministic-math';

/** The pinned profile and version this build is bound to. Folded into the sim identity. */
export const SKYRIVER_PINNED_MATH_PROFILE = DETERMINISTIC_MATH_PROFILE;
export const SKYRIVER_PINNED_MATH_VERSION = DETERMINISTIC_MATH_VERSION;

function fail(code: string): never {
  throw new Error(code);
}

function installPinnedRealm(): typeof Math {
  // Inherit the native exact primitives; the shim then shadows only the transcendentals.
  const realm: { Math: typeof Math } = { Math: Object.create(Math) as typeof Math };
  installDeterministicMath({
    target: realm,
    profile: SKYRIVER_PINNED_MATH_PROFILE,
    version: SKYRIVER_PINNED_MATH_VERSION,
  });
  // Attest before freezing: a silent no-op install would otherwise leave native trig in place.
  if (!isDeterministicMathInstalled({
    target: realm,
    profile: SKYRIVER_PINNED_MATH_PROFILE,
    version: SKYRIVER_PINNED_MATH_VERSION,
  })) {
    fail('SKYRIVER_PINNED_MATH_NOT_INSTALLED');
  }
  if (Object.getOwnPropertyNames(realm.Math).length === 0) fail('SKYRIVER_PINNED_MATH_EMPTY');
  if (realm.Math.sin === Math.sin) fail('SKYRIVER_PINNED_MATH_NOT_ISOLATED');
  Object.freeze(realm.Math);
  if (!Object.isFrozen(realm.Math)) fail('SKYRIVER_PINNED_MATH_NOT_FROZEN');
  return realm.Math;
}

/**
 * The frozen pinned math object. Shaped exactly like `Math`: the transcendentals are the pinned
 * fdlibm profile, everything else is the native exact primitive reached through the prototype.
 */
export const skyMath: typeof Math = installPinnedRealm();

/** Re-attests the live object. Cheap; a caller may assert it before a long derivation. */
export function attestSkyMath(): void {
  if (!Object.isFrozen(skyMath)) fail('SKYRIVER_PINNED_MATH_NOT_FROZEN');
  if (skyMath.sin === Math.sin) fail('SKYRIVER_PINNED_MATH_NOT_ISOLATED');
}
