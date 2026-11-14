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
  Object.freeze({ path: 'render/cameraRig.ts', digest: 'e1fbbde14282151b41c68c03bbab38f3a2af796c008b56dbb50d55d1da9836a9' }),
  Object.freeze({ path: 'render/canyonWarp.ts', digest: '734fa1c35eae68bf281b2ec6c6a35d76ab3394e32b29ed10e9b43897a902815d' }),
  Object.freeze({ path: 'render/citySnapshotSchema.ts', digest: '418854daf2b7a18ee76c5047af7338af233833d761653a16dfbd0cebaa01361f' }),
  Object.freeze({ path: 'render/clearance.ts', digest: '3142762ba0a7073fa3d5e8710a86bce8f5d26cb72940a1321a3ca48a1c15686f' }),
  Object.freeze({ path: 'render/districts.ts', digest: '43d786ea2239cf669d41ce48ece225c3b44e3957b2bf8a2bfbb8378baeccb31e' }),
  Object.freeze({ path: 'render/facadeGeometry.ts', digest: '51710466c70bc29cf7b56f115138da248503def98a7ea9c6fb2e5b8ebd8feb27' }),
  Object.freeze({ path: 'render/flightConstants.ts', digest: '3b50a33cc0dd89629f783f361626422430799158d2aecf86556c78db4527580f' }),
  Object.freeze({ path: 'render/flightPresentation.ts', digest: '52f241c7db6a26f5ba7629bf71bdab93f8c002fa1bcca32584d6e69a601b04d4' }),
  Object.freeze({ path: 'render/interiorResponse.ts', digest: '104203bb157f48f731735956ce6eaffe738438d4df52ed8cb023340a69e66f8c' }),
  Object.freeze({ path: 'render/presentationLayout.ts', digest: '20c053f87403f657aec4ef6a6a6d246e4868391f4b778788f5e7ff2d9c14b07c' }),
  Object.freeze({ path: 'render/routeProfile.ts', digest: 'a679aeed4b0739bfe821ac49447a9fe83dd233e10e18f4f97f2f195500882003' }),
  Object.freeze({ path: 'render/signDesign.ts', digest: '55d0adfbeb1eb4c8469fdc92d1ee4e4bfbe9675590cf99d8dbf707e410fef58c' }),
  Object.freeze({ path: 'render/trafficAppearance.ts', digest: 'e7ff14ce6fe9f60dfe4c2f2f9922543c5a7d0116410e00a137f33f992a56e2ff' }),
  Object.freeze({ path: 'render/trafficBlockClearance.ts', digest: '19ed8261909afde83e7e155a010f5aba3c2eb37c4aa1891b26edd09e6999e466' }),
  Object.freeze({ path: 'render/trafficProjection.ts', digest: 'cf850921dd82d17bd2952f74dee35cd7a415b35020b110ab76648baf5c267bd4' }),
  Object.freeze({ path: 'render/trafficStreams.ts', digest: 'edb784ec6464a1b52f921f50a7af9d50f919231488a6b5fcdd7408e97a5acdf6' }),
  Object.freeze({ path: 'render/trafficWebs.ts', digest: 'ba87b4cdb3a480d372e4a720efb56828cbcd3a5ed77c1bab52a54e1f34126444' }),
  Object.freeze({ path: 'render/vehicles/playerVehicleAnchors.ts', digest: '1ddb49ddbd48a851c176bcf7f8024392074981fccd93ba42f8920ac1b446f841' }),
  Object.freeze({ path: 'render/vehicles/vehicleCatalog.ts', digest: '5dee433e3ae8f040ae5ab2cc1f9c0a3d1df6b7328cd4b8cbf1b70cedefd9090c' }),
  Object.freeze({ path: 'render/vehicles/vehicleFinish.ts', digest: 'e39c44855e08bf81ca23aa29026d802fe3f19c82ad5affd69d46619a13b2feb2' }),
  Object.freeze({ path: 'render/vehicles/vehicleTypes.ts', digest: 'ebef6e9b85521ae41f5d38daaba0f34884be7be109d13aa6242164597309182c' }),
  Object.freeze({ path: 'sim/bounds.ts', digest: '3ff0f9e279d89a2ffabcda6a9110a8aed5cb79cee9ed8830e46e87fe74fff4e8' }),
  Object.freeze({ path: 'sim/derive.ts', digest: 'c895a82838063baeae6e8be2968f9ee56d1d4e40de6891723a6cc299903880e7' }),
  Object.freeze({ path: 'sim/evasionCorridor.ts', digest: 'c719dca09152796ba2bb30e8107aa687bbf7616d5a800301f30301bde1554a84' }),
  Object.freeze({ path: 'sim/evasionEvidence.ts', digest: '0fb8e43d01d664f3d0f63a6b50640737a25a6ea761a8444caf52866ec4168080' }),
  Object.freeze({ path: 'sim/evasionThreat.ts', digest: '61701c3d4bd79342ceddb4081d22137f75a682703f8589374cf9927b563f019b' }),
  Object.freeze({ path: 'sim/identity.ts', digest: '41a5516ca9f74ab973999ad30c69f784de6b23266addcece6cc15f669661647c' }),
  Object.freeze({ path: 'sim/input.ts', digest: '418a7571332f12de982ac9d8fe8cd55d8a46eed611d505d0ce9ea60f2dad967e' }),
  Object.freeze({ path: 'sim/playerEvasion.ts', digest: '0088746aa736c990a53768dc9f9201d3506c5202bb5acecd65eae3d1581c95bc' }),
  Object.freeze({ path: 'sim/presentation.ts', digest: '56191f10f6788aa7b233a4f44ec44dd585121cc9f03160b5f1ab34c1056dc0c2' }),
  Object.freeze({ path: 'sim/runtime.ts', digest: '560b771a72c450987e77b8d160dba5baf5f8d2c043f5072484db17555b809930' }),
  Object.freeze({ path: 'sim/session.ts', digest: '248fc515d74c9a80208557d28562f221cdfd02392304a0c0ac1262a42c23db35' }),
  Object.freeze({ path: 'sim/systems.ts', digest: '9fee944385c12bdfd14b601f1b1f152d8be40b5b0b6530adf490180b6ecf0a7c' }),
  Object.freeze({ path: 'sim/systemsCore.ts', digest: 'b8f56dec1411106bcc436c04f6a478e14d8b3fbe0fce4c6ba5338d088487eb90' }),
  Object.freeze({ path: 'world/affine.ts', digest: '2b97cc5a08ea98ed4018f261b0f231bfac915367582daf241249331927fbf989' }),
  Object.freeze({ path: 'world/affineContact.ts', digest: 'cfc75dfbb50c5a1fafccbe944e9ab80738e90fe38c3729bc7d135eaae26c3699' }),
  Object.freeze({ path: 'world/cityAttachments.ts', digest: '28e742d0c5d68d00b38012bd2e80e6584ee2d67469085051d1055291a8c211ea' }),
  Object.freeze({ path: 'world/cityAuthority.ts', digest: '97d2eba4091bb90196e44043ba16827762a4e3d6183af75ea149b62e37d24fc6' }),
  Object.freeze({ path: 'world/cityGeometry.ts', digest: 'abd1b08cedc557db68f4770c90ad4d54991d54b9ac62eb377c772828f67bae8a' }),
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
  Object.freeze({ path: 'world/trafficForecast.ts', digest: '45eb8418a362e0cffcf22c60eff9d3435c3940cb837e4b544df22e987c3e9f41' }),
  Object.freeze({ path: 'world/trafficMath.ts', digest: 'ba52e0f742a87c129b951b197ced821bd5bc23a5c12c963225dee024a0a87685' }),
  Object.freeze({ path: 'world/trafficNeighborhood.ts', digest: 'c698e575cdc4636a714762f370170c8b32d2e9a89c372ca466287679bd6ade27' }),
]);

export const SKYRIVER_RUNTIME_IDENTITY: KinetixRuntimeIdentity = Object.freeze({
  abiVersion: 1,
  tickRate: 30,
  inputSchemaId: '7fdd7f2c1569174475f2d75fc26f199ff0166a60c39ddaf881ec226ce3f19910',
  stateSchemaId: '81229b89f3b92f53da37163c2360115f9f0b796c19fd6ffbec30b6d99b10ad10',
  deterministicVersion: 'syncplay-6.0.0-rc.51-skyriver-7',
  engineIdentityHash: '03c724c0df3420bcb19daa11906af21989531e9000a13a78a967147bdf5f998f',
});
