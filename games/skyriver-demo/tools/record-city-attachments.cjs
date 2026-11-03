#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');
const { PROJECT, PRIOR_DIGEST, RECEIPT_PATH, CHANGED, ADDED, HISTORICAL_FIXTURES,
  hash, read, assertDelta, bindings, assertCityAttachmentSuccessor } = require('./city-attachment-binding.cjs');

async function capture() {
  const esbuild = require(path.join(PROJECT,'node_modules/esbuild'));
  const entry = `
    import {createHash} from 'node:crypto';
    import {deriveCityLayout,presentCityLayout} from './src/world/cityAuthority';
    import {deriveCityAttachmentFamily,deriveBaseDrawnComponents,deriveLegacyTrimReconciliation,
      deriveTowerProfiles,exportCitySnapshot,clearCitySnapshot,installCitySnapshot,readCitySnapshot} from './src/world/cityGeometry';
    import {assertCityAttachmentSupport} from './src/world/cityAttachments';
    import {encodePhysicalComponent} from './src/world/physicalEncoding';
    import {cityLayoutAuthoritySignature,encodeCityGraph,decodeCityGraph} from './src/render/citySnapshotCodec';
    import prior from './tests/fixtures/touch-presentation-source-receipt.json';
    import authoring from './tests/fixtures/r36-d3-authoring-input-migration.json';
    const hash=value=>createHash('sha256').update(value).digest('hex');
    const layout=presentCityLayout(deriveCityLayout(424242));
    const original=deriveBaseDrawnComponents(layout).map(encodePhysicalComponent);
    const family=deriveCityAttachmentFamily(layout), snapshot=exportCitySnapshot(layout);
    assertCityAttachmentSupport(family,original);
    for(let i=0;i<original.length;i++) if(JSON.stringify(original[i])!==JSON.stringify(layout.boxes[i]))throw Error('ORIGINAL_PREFIX_CHANGED');
    const {attachments,...oldFamilies}=snapshot;
    const payload=encodeCityGraph(snapshot);
    const decoded=decodeCityGraph(payload);
    clearCitySnapshot(layout.seed);installCitySnapshot(layout,decoded);
    let rejected=false;try{installCitySnapshot(layout,{...decoded,attachments:{...decoded.attachments,
      parts:decoded.attachments.parts.map((part,i)=>i===0?{...part,x:part.x+1}:part)}});}catch{rejected=true;}
    if(!rejected||readCitySnapshot(layout).attachments!==decoded.attachments)throw Error('ATOMIC_ADMISSION_FAILED');
    const old=prior.verification.processResults[0], legacyRows=[],authoringRows=[];
    for(const expected of old.legacyRows){
      const city=presentCityLayout(deriveCityLayout(expected.seed));
      const inventory=deriveLegacyTrimReconciliation(city).sourceInventory;
      const actual={...expected,sourceCount:inventory.length,sourceInventorySha256:hash(JSON.stringify(inventory))};
      if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('LEGACY_INPUT_CHANGED:'+expected.seed);
      legacyRows.push(actual);
    }
    for(const row of authoring.rows){
      const city=presentCityLayout(deriveCityLayout(row.seed)),profiles=deriveTowerProfiles(city);
      if(profiles.filter(profile=>profile.eligibility.kind==='eligible').length!==row.authoringCount)throw Error('AUTHORING_COUNT_CHANGED');
      for(const tower of row.towers){
        const profile=profiles.find(profile=>profile.towerIndex===tower.towerIndex);
        if(!profile||profile.eligibility.kind!=='eligible'||!('stages' in profile))throw Error('AUTHORING_MISSING');
        const sourceTower=city.towers[tower.towerIndex];
        const actualStageMembers=profile.stages.map(stage=>stage.massIndices.filter(index=>
          exportCitySnapshot(city).masses[index].supportRole!=='yaw-roof-cap').length);
        authoringRows.push({seed:row.seed,towerIndex:tower.towerIndex,inputSha256:hash(JSON.stringify(tower.input)),
          profileBindingSha256:hash(JSON.stringify({towerKey:profile.towerKey,owner:profile.materialOwner,
            anchorV:sourceTower.z,actualStageMembers})),inputStageCount:tower.input.stages.length,profileStageCount:profile.stages.length});
      }
    }
    if(JSON.stringify(authoringRows)!==JSON.stringify(old.authoringRows))throw Error('AUTHORING_INPUT_CHANGED');
    // Keep the frozen layout descriptors in the historical signature.
    const originalLayout=Object.freeze({...layout,boxes:original});
    console.log(JSON.stringify({priorLayoutSignature:cityLayoutAuthoritySignature(originalLayout),
      originalPayloadHash:encodeCityGraph(oldFamilies).hash,layoutSignature:cityLayoutAuthoritySignature(layout),
      payloadHash:payload.hash,originalComponents:original.length,originalTrimCount:snapshot.trims.count,
      sites:family.sites.length,parts:family.parts.length,sourceStart:family.sourceStart,
      rootedSupport:true,admission:true,legacyRows,authoringRows}));
  `;
  const bundle = await esbuild.build({ stdin:{contents:entry,resolveDir:PROJECT,sourcefile:'city-study-verify.ts',loader:'ts'},
    bundle:true,packages:'external',platform:'node',format:'esm',target:'node22',write:false,logLevel:'silent' });
  const file = path.join(PROJECT,'tools',`.city-study-verify-${process.pid}.mjs`);
  try {
    fs.writeFileSync(file,bundle.outputFiles[0].text);
    const run = () => {
      const result=spawnSync(process.execPath,[file],{cwd:PROJECT,encoding:'utf8',maxBuffer:16*1024*1024});
      if(result.status!==0)throw Error(result.stderr||result.stdout||'Fresh process failed');
      return result.stdout.trim();
    };
    const first=run(),second=run();
    if(first!==second)throw Error('Two fresh processes differ');
    return {freshProcesses:2,equalBytes:true,equalValues:true,resultSha256:hash(first),processResults:[JSON.parse(first),JSON.parse(second)]};
  } finally { fs.rmSync(file,{force:true}); }
}
async function main() {
  const current=computeSourceManifest(PROJECT),prior=read('tests/fixtures/touch-presentation-source-receipt.json');
  assertDelta(prior.currentManifest,current);
  const runtimeBindings=bindings(current);
  const verification=await capture();
  if(computeSourceManifest(PROJECT).digest!==current.digest)throw Error('Source changed during capture');
  const receipt={schema:'city-study/physical-successor/v1',stage:'covered-public-links',priorDigest:PRIOR_DIGEST,
    currentDigest:current.digest,currentManifest:current.records,declaration:{changedPaths:CHANGED,addedPaths:ADDED,removedPaths:[]},
    historicalFixtures:HISTORICAL_FIXTURES,bindings:runtimeBindings,verification};
  assertCityAttachmentSuccessor(receipt);
  const target=path.join(PROJECT,RECEIPT_PATH);
  if(process.argv.includes('--check')) {
    if(JSON.stringify(read(RECEIPT_PATH))!==JSON.stringify(receipt))throw Error('Saved receipt differs');
  } else fs.writeFileSync(target,JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({sourceDigest:current.digest,sourceCount:current.records.length,
    layoutSignature:verification.processResults[0].layoutSignature,payloadHash:verification.processResults[0].payloadHash,
    freshProcesses:2,resultSha256:verification.resultSha256,status:process.argv.includes('--check')?'verified':'recorded'},null,2));
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
module.exports={capture};
