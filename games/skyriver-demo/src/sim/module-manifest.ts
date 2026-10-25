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
  Object.freeze({ path: 'render/cameraRig.ts', digest: '7e1f9767be8a1db1654df3f90558add99e9bf62983cdc9d70f79c7aa95455be8' }),
  Object.freeze({ path: 'render/canyonWarp.ts', digest: '734fa1c35eae68bf281b2ec6c6a35d76ab3394e32b29ed10e9b43897a902815d' }),
  Object.freeze({ path: 'render/citySnapshotSchema.ts', digest: '42a4c5181b402400d5a60c432557d86fbb337dda493575e850570e7dc6d0d610' }),
  Object.freeze({ path: 'render/clearance.ts', digest: '3142762ba0a7073fa3d5e8710a86bce8f5d26cb72940a1321a3ca48a1c15686f' }),
  Object.freeze({ path: 'render/districts.ts', digest: '1b5172a6e860c0d1cdb6356b286557c5df45e06698ae217429b4da2ea111d0e0' }),
  Object.freeze({ path: 'render/facadeGeometry.ts', digest: '51710466c70bc29cf7b56f115138da248503def98a7ea9c6fb2e5b8ebd8feb27' }),
  Object.freeze({ path: 'render/flightConstants.ts', digest: '3b50a33cc0dd89629f783f361626422430799158d2aecf86556c78db4527580f' }),
  Object.freeze({ path: 'render/flightPresentation.ts', digest: 'c3d0e76bbeac24183e3782910cbf6d672640e7f305f34df20a4988868c0b0a4e' }),
  Object.freeze({ path: 'render/interiorResponse.ts', digest: '104203bb157f48f731735956ce6eaffe738438d4df52ed8cb023340a69e66f8c' }),
  Object.freeze({ path: 'render/presentationLayout.ts', digest: '20c053f87403f657aec4ef6a6a6d246e4868391f4b778788f5e7ff2d9c14b07c' }),
  Object.freeze({ path: 'render/routeProfile.ts', digest: 'a619bde375896950bef55d144d3064c20427275d143ef939678640a1106b326a' }),
  Object.freeze({ path: 'sim/bounds.ts', digest: '3ff0f9e279d89a2ffabcda6a9110a8aed5cb79cee9ed8830e46e87fe74fff4e8' }),
  Object.freeze({ path: 'sim/derive.ts', digest: 'c895a82838063baeae6e8be2968f9ee56d1d4e40de6891723a6cc299903880e7' }),
  Object.freeze({ path: 'sim/identity.ts', digest: 'cf5cff1586477853e6572027e41b65b3ee3b0aee556ed3bc01b42e1babcf5e35' }),
  Object.freeze({ path: 'sim/input.ts', digest: '418a7571332f12de982ac9d8fe8cd55d8a46eed611d505d0ce9ea60f2dad967e' }),
  Object.freeze({ path: 'sim/presentation.ts', digest: 'eb78a185e2dae525d9171690f4e5bd74d6320cf07393986d80520c9f00385ee2' }),
  Object.freeze({ path: 'sim/runtime.ts', digest: '90d071be4c78d6e283ae524e7b3a27736a7ef8a27560b4665fcaf61b89f08af0' }),
  Object.freeze({ path: 'sim/session.ts', digest: 'a7bc628bff7f42c46e8e083ecc6a9b7eec2cbb205dde41ba86f205e7c3890b9e' }),
  Object.freeze({ path: 'sim/systems.ts', digest: 'd4000bbeb69d1ae19ce546b8ea29660293a30c159222642baccc671c95356647' }),
  Object.freeze({ path: 'sim/systemsCore.ts', digest: 'db74ff73d9d64c8b9784de467d6a2fb87b661164c0c9859689986bea4bee17e9' }),
  Object.freeze({ path: 'world/affine.ts', digest: '2b97cc5a08ea98ed4018f261b0f231bfac915367582daf241249331927fbf989' }),
  Object.freeze({ path: 'world/affineContact.ts', digest: 'cfc75dfbb50c5a1fafccbe944e9ab80738e90fe38c3729bc7d135eaae26c3699' }),
  Object.freeze({ path: 'world/cityAuthority.ts', digest: '97d2eba4091bb90196e44043ba16827762a4e3d6183af75ea149b62e37d24fc6' }),
  Object.freeze({ path: 'world/cityGeometry.ts', digest: 'defdf55b38b3ace98dbf8a9182fefd6af7826f37f096fdce71e1fc85138538d1' }),
  Object.freeze({ path: 'world/componentKind.ts', digest: '015e87a8f9105a82c727a55f5705c9b56259af4daae977ee5e1cba1faef00252' }),
  Object.freeze({ path: 'world/contactRadii.ts', digest: '34f9c6ef3995bff6bcadb00730815d2bb0dbd6dabe917e294dbcd100bc862608' }),
  Object.freeze({ path: 'world/corridor.ts', digest: '3f899030c4d61cbc52de242e19255347eac4077165d1ab4dd6700c8f3a804cd5' }),
  Object.freeze({ path: 'world/flightBounds.ts', digest: 'a7ef214014a94ac97b5d026c8ba57a3097b5786a7bfc5ac5eb346d0b6b847729' }),
  Object.freeze({ path: 'world/greebleKit.ts', digest: 'a6d8800e7479b53ea37be4d1e9db4268ab686df9e105affe6210b89819f279f0' }),
  Object.freeze({ path: 'world/layout.ts', digest: '1217729048d1f6f34b71bde9afc52d0f767ac2dbc0710a196d8c4a1fe24812aa' }),
  Object.freeze({ path: 'world/pinnedMath.ts', digest: 'cc7f216a1ebd437f0bee808777e56e265d1b99b348e01965446b92e8ad5f5444' }),
  Object.freeze({ path: 'world/signAtlasLayout.ts', digest: 'd0492f7231cf8c110ff5e3e9c7a178d64ada73ac2ecc0487f142cc973d613760' }),
  Object.freeze({ path: 'world/solidQuery.ts', digest: '795ac2f376acf4c17827d6573acc8d8b12dbf15a8172d45678649bf7ee3e8f22' }),
  Object.freeze({ path: 'world/solids.ts', digest: 'e3d1176305413b2dfa404bb9e33b020c1c3d63b9912794f37a9a94585c3b9d7f' }),
]);

export const SKYRIVER_RUNTIME_IDENTITY: KinetixRuntimeIdentity = Object.freeze({
  abiVersion: 1,
  tickRate: 30,
  inputSchemaId: '7fdd7f2c1569174475f2d75fc26f199ff0166a60c39ddaf881ec226ce3f19910',
  stateSchemaId: '56ef42d13e93a47ee625b50e21161614d02ecd10df0b5f548d52f2ce4a6521b2',
  deterministicVersion: 'syncplay-6.0.0-rc.51-skyriver-3',
  engineIdentityHash: 'fc1ef86011e26cf3fe193890ef2b2668ab6348f08eda45b521a7dd037e1f666b',
});
