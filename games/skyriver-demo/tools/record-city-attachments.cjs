#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');
const { PROJECT, PRIOR_DIGEST, RECEIPT_PATH, CHANGED, ADDED, HISTORICAL_FIXTURES,
  hash, read, assertDelta, bindings, assertCityAttachmentSuccessor, PARENT_RECEIPT_SHA256 } = require('./city-attachment-binding.cjs');

async function capture() {
  const esbuild = require(path.join(PROJECT,'node_modules/esbuild'));
  const entry = `
    import {createHash} from 'node:crypto';
    import {deriveCityLayout,presentCityLayout} from './src/world/cityAuthority';
    import {deriveCityAttachmentFamily,deriveBaseDrawnComponents,deriveLegacyTrimReconciliation,
      deriveTowerProfiles,deriveCityTerraceFamily,deriveDrawnComponents,exportCitySnapshot,clearCitySnapshot,installCitySnapshot,readCitySnapshot} from './src/world/cityGeometry';
    import {assertCityAttachmentSupport} from './src/world/cityAttachments';
    import {encodePhysicalComponent} from './src/world/physicalEncoding';
    import {cityLayoutAuthoritySignature,encodeCityGraph,decodeCityGraph} from './src/render/citySnapshotCodec';
    import prior from './tests/fixtures/touch-presentation-source-receipt.json';
    import authoring from './tests/fixtures/r36-d3-authoring-input-migration.json';
    import predecessor from './tests/fixtures/city-terraces-physical-successor.json';
    const hash=value=>createHash('sha256').update(value).digest('hex');
    const layout=presentCityLayout(deriveCityLayout(424242));
    const original=deriveBaseDrawnComponents(layout).map(encodePhysicalComponent);
    const family=deriveCityAttachmentFamily(layout), snapshot=exportCitySnapshot(layout);
    assertCityAttachmentSupport(family,original);
    for(let i=0;i<original.length;i++) if(JSON.stringify(original[i])!==JSON.stringify(layout.boxes[i]))throw Error('ORIGINAL_PREFIX_CHANGED');
    const {attachments,terraces,...oldFamilies}=snapshot;
    const {terraces: ignoredTerraces,...previousFamilies}=snapshot;
    const prefixRows=layout.boxes.slice(0,22362);
    const terraceFamily=deriveCityTerraceFamily(layout);
    const prefixExpected=[...original,...family.parts.map(part=>encodePhysicalComponent({...part,sourceKind:1}))];
    if(JSON.stringify(prefixRows)!==JSON.stringify(prefixExpected))throw Error('TERRACE_PREFIX_CHANGED');
    const payload=encodeCityGraph(snapshot);
    const decoded=decodeCityGraph(payload);
    clearCitySnapshot(layout.seed);installCitySnapshot(layout,decoded);
    let rejected=false;try{installCitySnapshot(layout,{...decoded,attachments:{...decoded.attachments,
      parts:decoded.attachments.parts.map((part,i)=>i===0?{...part,x:part.x+1}:part)}});}catch{rejected=true;}
    if(!rejected||readCitySnapshot(layout).attachments!==decoded.attachments)throw Error('ATOMIC_ADMISSION_FAILED');
    let terraceRejected=false;
    try{installCitySnapshot(layout,{...decoded,terraces:{...decoded.terraces,parts:decoded.terraces.parts.map((part,i)=>i===0?{...part,y:part.y+1}:part)}});}catch{terraceRejected=true;}
    if(!terraceRejected||readCitySnapshot(layout).terraces!==decoded.terraces)throw Error('TERRACE_ATOMIC_ADMISSION_FAILED');
    const rejectPlaceMutation=sites=>{
      let rejected=false;
      try{installCitySnapshot(layout,{...decoded,terraces:{...decoded.terraces,sites}});}catch{rejected=true;}
      if(!rejected||readCitySnapshot(layout).terraces!==decoded.terraces)throw Error('PLACE_ATOMIC_ADMISSION_FAILED');
    };
    rejectPlaceMutation(decoded.terraces.sites.map((site,i)=>i===0?{...site,
      floorRef:{...site.floorRef,sourceIndex:site.floorRef.sourceIndex+1}}:site));
    const club=decoded.terraces.sites.find(site=>site.purpose==='club');
    if(!club||club.display===null)throw Error('PLACE_CLUB_MISSING');
    rejectPlaceMutation(decoded.terraces.sites.map(site=>site.purpose==='quiet-court'?{...site,
      display:club.display,equipmentZone:club.equipmentZone}:site));
    if(JSON.stringify(deriveDrawnComponents(layout).slice(22362).map(encodePhysicalComponent))!==JSON.stringify(terraceFamily.parts.map(part=>encodePhysicalComponent({...part,sourceKind:1}))))throw Error('TERRACE_SUFFIX_CHANGED');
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
      rootedSupport:true,admission:true,terracePrefixComponents:prefixRows.length,
      terracePrefixSignature:cityLayoutAuthoritySignature(Object.freeze({...layout,boxes:prefixRows})),
      previousPayloadHash:encodeCityGraph(previousFamilies).hash,terraceSourceStart:terraceFamily.sourceStart,
      terraceSites:terraceFamily.sites.length,terraceParts:terraceFamily.parts.length,terraceSupport:true,
      terraceAdmission:true,snapshotFamilies:Object.keys(snapshot).length,
      placeBindings:terraceFamily.sites.map(site=>({id:site.id,purpose:site.purpose,hostId:site.hostId,
        floorRef:site.floorRef,upperMassIndices:site.origin.upperMassIndices,partCount:site.partCount,
        hasDisplay:site.display!==null,hasEquipment:site.equipmentZone!==null})),
      placePartRoles:terraceFamily.parts.map(part=>part.role),placeFloorAdmission:true,placeMediaAdmission:true,
      replacedTerraceLayout:predecessor.bindings[0].layoutSignature,replacedTerracePayload:predecessor.bindings[0].payloadHash,
      replacedTerraceSites:predecessor.verification.processResults[0].terraceSites,
      replacedTerraceParts:predecessor.verification.processResults[0].terraceParts,legacyRows,authoringRows}));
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
  const receipt={schema:'city-study/physical-successor/v3',stage:'architectural-roof-places',parentReceiptSha256:PARENT_RECEIPT_SHA256,priorDigest:PRIOR_DIGEST,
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
