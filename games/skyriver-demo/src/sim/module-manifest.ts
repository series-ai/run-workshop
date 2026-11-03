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
  Object.freeze({ path: 'render/citySnapshotSchema.ts', digest: '9cf7f4d2fef6e313358477b51da1f4f6658b0d9d0fdf6d229eb9a4994f1b25b5' }),
  Object.freeze({ path: 'render/clearance.ts', digest: '3142762ba0a7073fa3d5e8710a86bce8f5d26cb72940a1321a3ca48a1c15686f' }),
  Object.freeze({ path: 'render/districts.ts', digest: '43d786ea2239cf669d41ce48ece225c3b44e3957b2bf8a2bfbb8378baeccb31e' }),
  Object.freeze({ path: 'render/facadeGeometry.ts', digest: '51710466c70bc29cf7b56f115138da248503def98a7ea9c6fb2e5b8ebd8feb27' }),
  Object.freeze({ path: 'render/flightConstants.ts', digest: '3b50a33cc0dd89629f783f361626422430799158d2aecf86556c78db4527580f' }),
  Object.freeze({ path: 'render/flightPresentation.ts', digest: 'c175a885253c8fcaa190ee006457288b9950aa02eaea592230b120042865891e' }),
  Object.freeze({ path: 'render/interiorResponse.ts', digest: '104203bb157f48f731735956ce6eaffe738438d4df52ed8cb023340a69e66f8c' }),
  Object.freeze({ path: 'render/presentationLayout.ts', digest: '20c053f87403f657aec4ef6a6a6d246e4868391f4b778788f5e7ff2d9c14b07c' }),
  Object.freeze({ path: 'render/routeProfile.ts', digest: 'a679aeed4b0739bfe821ac49447a9fe83dd233e10e18f4f97f2f195500882003' }),
  Object.freeze({ path: 'render/signDesign.ts', digest: '55d0adfbeb1eb4c8469fdc92d1ee4e4bfbe9675590cf99d8dbf707e410fef58c' }),
  Object.freeze({ path: 'sim/bounds.ts', digest: '3ff0f9e279d89a2ffabcda6a9110a8aed5cb79cee9ed8830e46e87fe74fff4e8' }),
  Object.freeze({ path: 'sim/derive.ts', digest: 'c895a82838063baeae6e8be2968f9ee56d1d4e40de6891723a6cc299903880e7' }),
  Object.freeze({ path: 'sim/identity.ts', digest: '149a3436fffbdfa708bafc39153968c91a959e28c7da9431ce1128d0ea8a1ebf' }),
  Object.freeze({ path: 'sim/input.ts', digest: '418a7571332f12de982ac9d8fe8cd55d8a46eed611d505d0ce9ea60f2dad967e' }),
  Object.freeze({ path: 'sim/presentation.ts', digest: 'dac86e5827860a9f9cf20cc3bec2754d88b606a7cdb6bb71343b7395162a1863' }),
  Object.freeze({ path: 'sim/runtime.ts', digest: '90d071be4c78d6e283ae524e7b3a27736a7ef8a27560b4665fcaf61b89f08af0' }),
  Object.freeze({ path: 'sim/session.ts', digest: 'a7bc628bff7f42c46e8e083ecc6a9b7eec2cbb205dde41ba86f205e7c3890b9e' }),
  Object.freeze({ path: 'sim/systems.ts', digest: 'd4000bbeb69d1ae19ce546b8ea29660293a30c159222642baccc671c95356647' }),
  Object.freeze({ path: 'sim/systemsCore.ts', digest: 'e8741ad43a951dcf74fe109d772c2192d7255c6f76f91d9a575dc00fd25f6277' }),
  Object.freeze({ path: 'world/affine.ts', digest: '2b97cc5a08ea98ed4018f261b0f231bfac915367582daf241249331927fbf989' }),
  Object.freeze({ path: 'world/affineContact.ts', digest: 'cfc75dfbb50c5a1fafccbe944e9ab80738e90fe38c3729bc7d135eaae26c3699' }),
  Object.freeze({ path: 'world/cityAttachments.ts', digest: '28e742d0c5d68d00b38012bd2e80e6584ee2d67469085051d1055291a8c211ea' }),
  Object.freeze({ path: 'world/cityAuthority.ts', digest: '97d2eba4091bb90196e44043ba16827762a4e3d6183af75ea149b62e37d24fc6' }),
  Object.freeze({ path: 'world/cityGeometry.ts', digest: 'ca34acdae01df4012a1e3cf97bb2af80edccef775332afe7ed0fa21cf897c081' }),
  Object.freeze({ path: 'world/componentKind.ts', digest: '015e87a8f9105a82c727a55f5705c9b56259af4daae977ee5e1cba1faef00252' }),
  Object.freeze({ path: 'world/contactRadii.ts', digest: '34f9c6ef3995bff6bcadb00730815d2bb0dbd6dabe917e294dbcd100bc862608' }),
  Object.freeze({ path: 'world/corridor.ts', digest: '3f899030c4d61cbc52de242e19255347eac4077165d1ab4dd6700c8f3a804cd5' }),
  Object.freeze({ path: 'world/fixtureReservations.ts', digest: '6c8f831005004378ea923d279fafe90f8d2b2a0ae9eb17280e8718daf1dacbbd' }),
  Object.freeze({ path: 'world/flightBounds.ts', digest: '3968287d5a17a8aa79c88bdd379988cc1159930c935f8daf93f27c647d8ba335' }),
  Object.freeze({ path: 'world/greebleKit.ts', digest: 'a6d8800e7479b53ea37be4d1e9db4268ab686df9e105affe6210b89819f279f0' }),
  Object.freeze({ path: 'world/layout.ts', digest: '1217729048d1f6f34b71bde9afc52d0f767ac2dbc0710a196d8c4a1fe24812aa' }),
  Object.freeze({ path: 'world/physicalEncoding.ts', digest: 'f38b9533b6038eb4b0292d1372c89664abc51adb262b6899a9d7ff1cb24e0b49' }),
  Object.freeze({ path: 'world/pinnedMath.ts', digest: 'cc7f216a1ebd437f0bee808777e56e265d1b99b348e01965446b92e8ad5f5444' }),
  Object.freeze({ path: 'world/signAtlasLayout.ts', digest: 'd0492f7231cf8c110ff5e3e9c7a178d64ada73ac2ecc0487f142cc973d613760' }),
  Object.freeze({ path: 'world/solidQuery.ts', digest: '6c89e5f6a30da454f5332ac21110d94a31c040dd7e39cc4ce392d34a968accaa' }),
  Object.freeze({ path: 'world/solids.ts', digest: 'af13d07115d2e94c8f52a7a896d86706b9b7ae541881b61a9ba73097f4daca72' }),
]);

export const SKYRIVER_RUNTIME_IDENTITY: KinetixRuntimeIdentity = Object.freeze({
  abiVersion: 1,
  tickRate: 30,
  inputSchemaId: '7fdd7f2c1569174475f2d75fc26f199ff0166a60c39ddaf881ec226ce3f19910',
  stateSchemaId: '56ef42d13e93a47ee625b50e21161614d02ecd10df0b5f548d52f2ce4a6521b2',
  deterministicVersion: 'syncplay-6.0.0-rc.51-skyriver-4',
  engineIdentityHash: 'b4ba10a6c7af8123b072af6298e3337a9791e5c24d70f8c5944c855d0059df7d',
});
