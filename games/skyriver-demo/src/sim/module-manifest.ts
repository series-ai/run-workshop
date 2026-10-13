/**
 * @file module-manifest.ts — GENERATED. Do not edit by hand.
 *
 * Regenerate with:
 *   npx vite-node tests/generate-identity.ts
 *
 * Holds the build-time identity artifact for the Skyriver sim: the sha256 digests of the sim sources
 * and the KinetixRuntimeIdentity derived from them. Both are produced by node-only helpers
 * (kinetixRuntimeModuleManifest reads files; deriveCustomRuntimeIdentity uses node:crypto), so they
 * are committed as plain data and read from here at runtime, which keeps the browser bundle free of
 * node builtins. See the long comment in ./identity.ts for the full reasoning.
 *
 * tests/determinism.test.ts re-derives both on every run and fails if this file has drifted, so the
 * identity stays genuinely bound to the sim sources.
 */
import type { KinetixRuntimeIdentity } from '@series-inc/rundot-syncplay/core/runtime';

export interface SkyriverModuleDigest {
  readonly path: string;
  readonly digest: string;
}

export const SKYRIVER_SIM_MODULE_MANIFEST: readonly SkyriverModuleDigest[] = Object.freeze([
  Object.freeze({ path: 'render/cameraRig.ts', digest: 'ea56ae6200637c5ad660d4000bc4ebee4eaa77a839e8a5a1398d2c567849ff3b' }),
  Object.freeze({ path: 'render/canyonWarp.ts', digest: '3c4bbdf99588244d3681d2ce438d5b19b03395769c0e624af5f632e700b55670' }),
  Object.freeze({ path: 'render/flightConstants.ts', digest: '3b50a33cc0dd89629f783f361626422430799158d2aecf86556c78db4527580f' }),
  Object.freeze({ path: 'render/flightPresentation.ts', digest: '55982bbd4d8c7b43d3648305189ed138bda932f8a76575cf6ee98449bfc74241' }),
  Object.freeze({ path: 'render/routeProfile.ts', digest: 'b38925d9c74da62980b473b77b7002f6e23fe02a8e7f79d30e690e8407e11e2f' }),
  Object.freeze({ path: 'sim/bounds.ts', digest: '44bdeaa6017c15bddba523a54a95068b5054fceb7f725edb9f55d8a58b92d8f8' }),
  Object.freeze({ path: 'sim/derive.ts', digest: '4662866da717a81c8e00b8ec12f415a77077913a7f127d937b47a23467d760e0' }),
  Object.freeze({ path: 'sim/identity.ts', digest: '8bc2a81cc0f1d7da5e2c83d8c97a335d313e9190cc78a552e8b9dc118e618d0c' }),
  Object.freeze({ path: 'sim/input.ts', digest: 'd6e11404707d6535fe1581b077ad251b771fe56408976fae9a381283dcdc7b8a' }),
  Object.freeze({ path: 'sim/presentation.ts', digest: '344b50f8573eb3b4d271d0241903a73ad8c621034ff6b52b46d358111c30c0c9' }),
  Object.freeze({ path: 'sim/runtime.ts', digest: '56a499a3bdb2ebceb882dbcc5c556a02f90033dcce036b8966d3c3cefca7ea76' }),
  Object.freeze({ path: 'sim/session.ts', digest: '3206c7e9ceeb4dfff110980b2e8934ec9f66b2db3b96aa086361b0986fdcb47f' }),
  Object.freeze({ path: 'sim/systems.ts', digest: '0a3ce67ca8fb1e04b5279167c83ff828b8f95b6e65239379b1f349661c56a9b3' }),
  Object.freeze({ path: 'sim/systemsCore.ts', digest: 'e5f0807427e1a4b0047ca4d3e3ed776d132ceab866ca4eaf5612d6c01cab0eff' }),
]);

export const SKYRIVER_RUNTIME_IDENTITY: KinetixRuntimeIdentity = Object.freeze({
  abiVersion: 1,
  tickRate: 30,
  inputSchemaId: 'c85bba6866218cf441ed2fbfeaf7baed178fb1adcbb748a54d3beefb46528c8e',
  stateSchemaId: '1bcfdb69de5d385e0f5d9acfed7139c67319d9a7daa4e186820a5ae50feb1e72',
  deterministicVersion: 'syncplay-6.0.0-rc.33-skyriver-1',
  engineIdentityHash: 'af2d08b63920620bb9cf80c4407f1fd7ace6ae4464a434fb6649871c1a58c681',
});
