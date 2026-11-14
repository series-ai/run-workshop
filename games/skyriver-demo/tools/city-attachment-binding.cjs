'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');
const PROJECT = path.resolve(__dirname, '..');
const PRIOR_DIGEST = 'e0bb177022627fc8639fa7093a644f070f88688426645a150b0d056587cb3067';
const PRIOR_LAYOUT = 'd96d2886d8a9cdedff573a7f88c2def37654c4916b79df10ed13e9e933584a49';
const PRIOR_PAYLOAD = '74bc256c9355c78eab9cfc026db6fd7900dd3ca53f08ad31c25924a1d33a9250';
const COVERED_LAYOUT = 'e91ccd451194038c69b79bc19627204f6701f70ded0675728e9cac53fc322141';
const COVERED_PAYLOAD = '5e7c49b0a2e0e048752aefc27b670aa44317d99c2bd5e273057d1204b823e94c';
const TERRACE_LAYOUT = '79c1b0daac31786927c3e35eebd1d7a8f04a929b1b974da7501e51ea2841b375';
const TERRACE_PAYLOAD = '5ba36691caf907f837f18eee2ffd17892d677ab63d8e58a020f3469f40a361b2';
// These signatures bind the admitted roof-place suffix.
const CURRENT_LAYOUT = '03b98673b1dbe10f7d83e8be83303d923a7c3b29a09b78c98cbb8a0a1584f11c';
const CURRENT_PAYLOAD = '086029e7adb8d9b5395224235744e98561bad627dd50fe03311dab53495e3225';
const PARENT_RECEIPT_PATH = 'tests/fixtures/city-terraces-physical-successor.json';
const PARENT_RECEIPT_SHA256 = 'e14546b8733c252a076906896d2598d7fd10e2192cb55f905ba3f78cf12d9258';
const COVERED_RECEIPT_PATH = 'tests/fixtures/city-covered-links-physical-successor.json';
const COVERED_RECEIPT_SHA256 = 'bb90037ee948a8896b0b1fc5cc66883085ace097aadd365d75452846853fe8b3';
const PLACE_BINDINGS = [
  {id:'terrace-roof-4746-stage-2-negative-z',purpose:'club',hostId:9492,floorRef:{sourceKind:0,sourceIndex:4746},
    upperMassIndices:[4747],partCount:10,hasDisplay:true,hasEquipment:true},
  {id:'terrace-roof-4584-stage-0-negative-x',purpose:'quiet-court',hostId:9168,floorRef:{sourceKind:0,sourceIndex:4584},
    upperMassIndices:[4585],partCount:8,hasDisplay:false,hasEquipment:false},
];
const PLACE_PART_ROLES = ['wall','wall','wall','wall','wall','wall','roof','rail','rail','rail',
  'wall','wall','wall','wall','wall','wall','roof','rail'];
const RECEIPT_PATH = 'tests/fixtures/city-study-physical-successor.json';
const CHANGED = ['node_modules/@series-inc/rundot-syncplay/package.json','package-lock.json','package.json',
  'src/audio/flightAudio.ts','src/diagnostics/frameTimeline.ts',
  'src/main.ts','src/render/atmosphere.ts','src/render/cameraRig.ts','src/render/city.ts','src/render/citySnapshotSchema.ts',
  'src/render/flightPresentation.ts','src/render/lightFixtures.ts','src/render/mouseFlight.ts','src/render/scene.ts',
  'src/render/signCampaignArt.ts','src/render/signDesign.ts','src/render/signMedia.ts','src/render/signShaders.ts',
  'src/render/threeMipBloom.ts','src/render/traffic.ts','src/render/trafficAppearance.ts','src/render/trafficBlockClearance.ts',
  'src/render/trafficInteraction.ts','src/render/trafficStreams.ts','src/render/trafficTypes.ts','src/render/trafficWebs.ts',
  'src/sim/identity.ts','src/sim/module-manifest.ts','src/sim/presentation.ts','src/sim/runtime.ts','src/sim/session.ts',
  'src/sim/systems.ts','src/sim/systemsCore.ts','src/world/cityGeometry.ts','src/world/solids.ts',
  'tools/generate-city-snapshot.cjs'];
const ADDED = ['node_modules/three/examples/fonts/droid/droid_sans_mono_regular.typeface.json',
  'node_modules/three/examples/fonts/helvetiker_bold.typeface.json','node_modules/three/examples/fonts/optimer_bold.typeface.json',
  'src/avatar/avatar.ts',
  'src/render/architecturalDetails.ts','src/render/buildingIdentity.ts',
  'src/render/cityHologramSites.ts','src/render/cityHolograms.ts','src/render/cityOccupation.ts','src/render/cityTransit.ts',
  'src/render/holograms/cadence.ts','src/render/holograms/clubs.ts','src/render/holograms/marquee.ts','src/render/holograms/projection-medium.ts',
  'src/render/holograms/projection.ts','src/render/holograms/projectors.ts','src/render/holograms/stance.ts',
  'src/render/signOrder.ts','src/render/signPresentation.ts','src/render/transitMotion.ts',
  'src/sim/evasionCorridor.ts','src/sim/evasionEvidence.ts','src/sim/evasionThreat.ts','src/sim/playerEvasion.ts',
  'src/world/cityAttachments.ts','src/world/cityTerraces.ts','src/world/fixtureReservations.ts','src/world/physicalEncoding.ts',
  'src/world/trafficForecast.ts','src/world/trafficMath.ts','src/world/trafficNeighborhood.ts'];
const HISTORICAL_FIXTURES = [{"path":"tests/fixtures/box-surface-shader-deltas.json","sha256":"cbf6371860d342722a0902f9ee46bd8ddd5fe8816efbaafb1919c6e9d9724144"},{"path":"tests/fixtures/city-life-shader-deltas.json","sha256":"646a08b912c6844d434a9a3a58f35b23f4de771ddda43608071e1a8358b6f311"},{"path":"tests/fixtures/facade-work-guards.json","sha256":"23bef8b107c3a5e86dd12d19f2df9752b5bf62fea26a220b2da52f4a0b028ac8"},{"path":"tests/fixtures/fixture-light-shader-deltas.json","sha256":"251750c497b1539c9d79d28043507df5b2062e1140cb9a88be8210e37ec6d72d"},{"path":"tests/fixtures/fleet-lamp-profiles.json","sha256":"3c22c0806e4ddc7f021fa886556cc2807a63dfb203aa83fb09cf08e5d4f3f70d"},{"path":"tests/fixtures/fleet-vehicle-geometry.json","sha256":"50ebfd744ae0aa9941bc7963d73b706fc3d1e7c13ae3d9314bd5e148cbbef6a4"},{"path":"tests/fixtures/fleet-vehicle-meshes.json","sha256":"b586aff926434db9e4022e8629b08747324a013370b09cff339a11c32531c744"},{"path":"tests/fixtures/frame-edge-shader-deltas.json","sha256":"8883ba7ed1a367f3d1eb75be84fe53208404c4f14b36ff7cf6e59b4c8824bb3b"},{"path":"tests/fixtures/open-city-facade-deletion.json","sha256":"032836c91dc32aaf6971558bf89d5eda00ea36cb9156cf12b2791ad2f5625af7"},{"path":"tests/fixtures/r29-baseline.json","sha256":"dc45f562abdaa6cc7cedc713e74fec352d0a2b40cb85354bdd817ef1deb7ff8c"},{"path":"tests/fixtures/r29-camera-baseline.json","sha256":"333e8fdac2c1cfdff4619850a91473c9c73b770f1bc0b887133b7917f42c2c56"},{"path":"tests/fixtures/r29-city-baseline.json","sha256":"74e2beb6b59e96ad2987ae4e9628b3031e6cd0d80b086b524daafb7c299fb774"},{"path":"tests/fixtures/r29-exports.json","sha256":"429dbc5c83b5acc8ab59fd1ea2ce75be84bab5932488397abe1fb2531a215502"},{"path":"tests/fixtures/r29-traffic-geometry.json","sha256":"d274b187c5220d0e8f88d6040efdb164b09208672d2d485dabcae203423cb63a"},{"path":"tests/fixtures/r29b-material-baseline.json","sha256":"aa7d924940d3941285c4cc5a0f1a434cd0ea4902ab9b3733108a33412d20249c"},{"path":"tests/fixtures/r29b-sim-control.json","sha256":"a31083afd40f6a2a4fca5ee5f6efa8d056b919c866ca129d41ea9e18f3e805e6"},{"path":"tests/fixtures/r31-city-policy-baseline.json","sha256":"6497770170476e464c9a12d6f9b7c7195b5bbc6eda6211bdbc378ec879037330"},{"path":"tests/fixtures/r32-deck-roof-baseline.json","sha256":"deee616071ea12e36981492c33b37babd67af67e563683f7e484b3e65c182c14"},{"path":"tests/fixtures/r32-pop-css.json","sha256":"745a517b6a1b2325336b119283751e00956efe1e168db58dfea2cea865e27c06"},{"path":"tests/fixtures/r35-roof-baseline.json","sha256":"12789e0ffef7dc6c37950585b509b35177e1a5180589eca59adfb1f441d7f399"},{"path":"tests/fixtures/r36-d3-authoring-input-migration.json","sha256":"fd0c832d308b27f18ff970f9c066a87d56d41e0fabffd8fe1cd1b01b4c02a240"},{"path":"tests/fixtures/r36-d3-legacy-input-migration.json","sha256":"194fb3cbc9142f27c82eac3eaca2850ed88a21cfc72788aa3ee4d56645277296"},{"path":"tests/fixtures/r36-legacy-prefix-before.json","sha256":"61c9f140267889bb8c7ace995a283e9dd74affbce20753b849ad0c330b406ded"},{"path":"tests/fixtures/r36-legacy-roof-source-before.json","sha256":"8f5712431323de28d559da95d75816309238a0708b5bc635e87dafdb7c4dc51a"},{"path":"tests/fixtures/r36-legacy-span-world-before.json","sha256":"b1998e384cddb7ddbc2abe846fef681d0bf2fbd870963f676acc6a0f10f13e2b"},{"path":"tests/fixtures/r36-legacy-trim-support-before.json","sha256":"e8a5893f07df44469f3e200988ceddd55070778a53d6c387b1e758f8948c3115"},{"path":"tests/fixtures/r36-packed-before.json","sha256":"57bb1187fea97afcb5f78591e70684cddddf106713838a9dc4973a957c04f595"},{"path":"tests/fixtures/r36-preserved-before.json","sha256":"dab439edcf4511ff4039a6189384de94c5cad38d3e4a05f2eaed09fb73b14cf9"},{"path":"tests/fixtures/r36-protected-packed-before.json","sha256":"02c5a0fc10844cc82f7439593baae430b25161fa6ddd14b4f97520a63ede0629"},{"path":"tests/fixtures/r36-r27-fixed-before.json","sha256":"8ee439bea995954ac80af34994fe6d8687f4baec1d2a4c00b29a168f344c0e3f"},{"path":"tests/fixtures/r36-resolved-art-before.json","sha256":"d196e2f0feff1d5fe5bbf086d493eba2569d1dfb42c6ddfbc9f54ddfb64f88a6"},{"path":"tests/fixtures/r36-retained-c6-d3-migration.json","sha256":"fd32bfebc9c5633726eb7d49992a6cae2fc1d3b92adb13d1b5b3525ce945bf38"},{"path":"tests/fixtures/r36-retained-child-support-before.json","sha256":"194e0609b0bd4e173820935672091a4d6d6fae0320cc59132258d49a6f7e8878"},{"path":"tests/fixtures/r36-retained-support-c6-physical.json","sha256":"021236ae7724cd09c16e865795bf0618399edb033e3d13bbbc116b8725d3588b"},{"path":"tests/fixtures/r36-span-contact-before.json","sha256":"6f2663f8b4c6653070f1c7861d9a2b3d507508b408b475df3d81cd39bd5d7263"},{"path":"tests/fixtures/r36-ten-before.json","sha256":"c81175e1e02db61c3337456351d58439d7cc04e232d4d5a90be5cca295ceb3c8"},{"path":"tests/fixtures/r36-unaffected-before.json","sha256":"c2021f0c2a80508eb7540a61cbcc396697e5dda8bfd3c80855e1345969e5d149"},{"path":"tests/fixtures/r41-d3-source-input-migration.json","sha256":"29700c32e7839794488ba885450b996578dcc149fad5f898b14167762b29178d"},{"path":"tests/fixtures/r42-main-path-geometry.json","sha256":"6fb0dc85f52455666c2414107f62deaf1e17abb7948bb45a84508925522741d0"},{"path":"tests/fixtures/r43b-material-chroma-shader-deltas.json","sha256":"f0dc53e55da09d0dee3b469c9ba94656e0c1a2a9c7996d67ab98f10c1d551171"},{"path":"tests/fixtures/r43b-window-shader-deltas.json","sha256":"d1dd81b1a8095b98cbeab7cb5f433641c713f71ba5f85b3f0cde9b646c0c41ac"},{"path":"tests/fixtures/r43c-pane-shader-deltas.json","sha256":"6dc13e0c1317eef3c6b4dc8c9de3a9e9c004ddbcf638ca2e9fc72a7f2848bb65"},{"path":"tests/fixtures/touch-presentation-source-receipt.json","sha256":"19cbba15e469cee3fd7f41febcfcb4cb2bed390b77382c8340bf428fa8a75bf8"}];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = relative => JSON.parse(fs.readFileSync(path.join(PROJECT, relative), 'utf8'));
function check(value, label) { if (!value) throw Error('CITY_ATTACHMENT_SUCCESSOR:' + label); }
function equal(a,b,label) { check(JSON.stringify(a) === JSON.stringify(b), label); }
function manifest(rows) {
  check(Array.isArray(rows), 'manifest array'); const seen = new Set();
  for (const row of rows) {
    check(row && typeof row.path === 'string' && !path.isAbsolute(row.path) && !row.path.includes('..')
      && !seen.has(row.path) && /^[a-f0-9]{64}$/.test(row.sha256)
      && Number.isSafeInteger(row.byteLength) && row.byteLength >= 0, 'manifest row'); seen.add(row.path);
  }
  return hash(JSON.stringify(rows));
}
function assertDelta(prior, current) {
  check(manifest(prior) === PRIOR_DIGEST && manifest(current.records) === current.digest, 'manifest digest');
  const before = new Map(prior.map(row => [row.path,row]));
  const now = new Map(current.records.map(row => [row.path,row]));
  equal([...now.keys()].filter(key => !before.has(key)).sort(), ADDED.slice().sort(), 'exact added paths');
  equal([...before.keys()].filter(key => !now.has(key)), [], 'no removed paths');
  equal(current.records.filter(row => before.has(row.path)
    && JSON.stringify(row) !== JSON.stringify(before.get(row.path))).map(row => row.path).sort(), CHANGED.slice().sort(), 'exact changed paths');
  check(current.records.length === 137, 'source count');
}
function bindings(current) {
  const results = [];
  for (const runtime of ['node','browser']) {
    const prefix = `src/data/${runtime}/`, binding = read(prefix+'city-snapshot-424242.binding.json');
    const bytes = fs.readFileSync(path.join(PROJECT,prefix+'city-snapshot-424242.json.gz'));
    const plain = zlib.gunzipSync(bytes), envelope = JSON.parse(plain.toString('utf8'));
    check(binding.runtime === runtime && binding.canonicalSeed === 424242 && binding.codecVersion === 2, 'binding tags');
    check(binding.sourceManifestDigest === current.digest && manifest(read(prefix+'source-manifest.json')) === current.digest, 'source seal');
    check(binding.gzipSha256 === hash(bytes) && binding.gzipBytes === bytes.length
      && binding.payloadSha256 === hash(plain) && binding.payloadBytes === plain.length, 'artifact bytes');
    check(envelope.runtime === runtime && envelope.canonicalSeed === 424242
      && envelope.sourceManifestDigest === current.digest && envelope.layoutSignature === binding.layoutSignature
      && envelope.payload.hash === binding.payloadHash, 'envelope seal');
    results.push(binding);
  }
  equal(results[0].layoutSignature,results[1].layoutSignature,'runtime physical parity');
  equal(results[0].payloadHash,results[1].payloadHash,'runtime graph parity');
  equal(results[0].layoutSignature,CURRENT_LAYOUT,'current city physical signature');
  equal(results[0].payloadHash,CURRENT_PAYLOAD,'current city graph signature');
  return results;
}
function assertCityAttachmentSuccessor(optionalReceipt) {
  const current = computeSourceManifest(PROJECT), prior = read('tests/fixtures/touch-presentation-source-receipt.json');
  check(prior.currentDigest === PRIOR_DIGEST, 'historical prior digest');
  assertDelta(prior.currentManifest,current);
  const artifacts = bindings(current), receipt = optionalReceipt === undefined ? read(RECEIPT_PATH) : optionalReceipt;
  check(receipt && receipt.schema === 'city-study/physical-successor/v3' && receipt.stage === 'architectural-roof-places', 'receipt stage');
  check(receipt.priorDigest === PRIOR_DIGEST && receipt.currentDigest === current.digest, 'receipt source digests');
  equal(receipt.currentManifest,current.records,'receipt actual source rows');
  equal(receipt.declaration,{ changedPaths:CHANGED,addedPaths:ADDED,removedPaths:[] },'declared scope');
  equal(receipt.bindings,artifacts,'recorded runtime seals');
  equal(receipt.historicalFixtures,HISTORICAL_FIXTURES,'historical fixture census');
  for (const row of HISTORICAL_FIXTURES) check(hash(fs.readFileSync(path.join(PROJECT,row.path))) === row.sha256,'historical fixture bytes');
  check(receipt.parentReceiptSha256 === PARENT_RECEIPT_SHA256
    && hash(fs.readFileSync(path.join(PROJECT,PARENT_RECEIPT_PATH))) === PARENT_RECEIPT_SHA256, 'frozen terrace predecessor');
  const parent = read(PARENT_RECEIPT_PATH);
  check(parent.schema === 'city-study/physical-successor/v2' && parent.stage === 'architectural-terraces'
    && parent.priorDigest === PRIOR_DIGEST && parent.currentDigest === 'd2dd6c800e4cef871dbb7e4f382c21fc3d55ad7d7c6b4598508a9aeec58eac18', 'terrace predecessor stage');
  check(manifest(parent.currentManifest) === parent.currentDigest, 'terrace predecessor manifest');
  check(parent.bindings.length === 2 && parent.bindings.every(value => value.layoutSignature === TERRACE_LAYOUT
    && value.payloadHash === TERRACE_PAYLOAD), 'terrace predecessor physical signatures');
  equal(parent.historicalFixtures,HISTORICAL_FIXTURES,'terrace predecessor historical fixtures');
  check(parent.parentReceiptSha256 === COVERED_RECEIPT_SHA256
    && hash(fs.readFileSync(path.join(PROJECT,COVERED_RECEIPT_PATH))) === COVERED_RECEIPT_SHA256, 'frozen covered-link predecessor');
  const covered = read(COVERED_RECEIPT_PATH);
  check(covered.schema === 'city-study/physical-successor/v1' && covered.stage === 'covered-public-links', 'covered-link predecessor stage');
  check(covered.bindings.length === 2 && covered.bindings.every(value => value.layoutSignature === COVERED_LAYOUT
    && value.payloadHash === COVERED_PAYLOAD), 'covered-link predecessor physical signatures');
  const proof = receipt.verification;
  check(proof && proof.freshProcesses === 2 && proof.equalBytes === true && proof.equalValues === true, 'two fresh processes');
  check(Array.isArray(proof.processResults) && proof.processResults.length === 2,'process population');
  equal(proof.processResults[0],proof.processResults[1],'equal process values');
  check(proof.resultSha256 === hash(JSON.stringify(proof.processResults[0])),'result hash');
  const result = proof.processResults[0];
  check(result.priorLayoutSignature === PRIOR_LAYOUT && result.originalPayloadHash === PRIOR_PAYLOAD,'original physical and graph prefix');
  check(result.layoutSignature === artifacts[0].layoutSignature && result.payloadHash === artifacts[0].payloadHash,'fresh runtime seals');
  check(result.originalComponents === 22112 && result.originalTrimCount === 15700
    && result.sites === 8 && result.parts === 250 && result.sourceStart === 15700
    && result.rootedSupport === true && result.admission === true, 'bounded physical successor');
  check(result.terracePrefixComponents === 22362 && result.terracePrefixSignature === COVERED_LAYOUT
    && result.previousPayloadHash === COVERED_PAYLOAD && result.terraceSourceStart === 15950
    && result.terraceSites === 2 && result.terraceParts === 18 && result.terraceSupport === true
    && result.terraceAdmission === true && result.snapshotFamilies === 17, 'bounded roof-place successor');
  equal(result.placeBindings,PLACE_BINDINGS,'exact roof-place bindings');
  equal(result.placePartRoles,PLACE_PART_ROLES,'exact roof-place parts without slabs');
  check(result.placeFloorAdmission === true && result.placeMediaAdmission === true, 'atomic roof-place admission');
  check(result.replacedTerraceLayout === TERRACE_LAYOUT && result.replacedTerracePayload === TERRACE_PAYLOAD
    && result.replacedTerraceSites === 3 && result.replacedTerraceParts === 40, 'explicit terrace replacement');
  const previous = prior.verification.processResults[0];
  equal(result.legacyRows,previous.legacyRows,'five-seed legacy source preservation');
  equal(result.authoringRows,previous.authoringRows,'five-seed authoring preservation');
  check(result.legacyRows.length >= 5 && result.legacyRows.reduce((sum,row)=>sum+row.sourceCount,0) >= 69540
    && result.authoringRows.length >= 64, 'physical census floors');
  return receipt;
}
module.exports = { PROJECT, PRIOR_DIGEST, PRIOR_LAYOUT, PRIOR_PAYLOAD, RECEIPT_PATH, CHANGED, ADDED,
  hash, read, assertDelta, bindings, assertCityAttachmentSuccessor, HISTORICAL_FIXTURES, PARENT_RECEIPT_SHA256, PARENT_RECEIPT_PATH };
