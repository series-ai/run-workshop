'use strict';
function observeFacadeParity(options = {}) {
  const app=window.__skyriver,s=app.scene,T=window.THREE,towers=s.city.towerMesh,city=s.city;
  app.suspend();
  const stations=options.stations??window.__facadeParitySpatial.stations;
  const depths=options.depths??[150,300,900,1800],tiers=options.tiers??['high','medium','low'];
  const sourceIds=options.sourceIds??[1,3302,3432,3498,6357],referenceSourceIndex=options.referenceSourceIndex??1;
  const referenceSlot=city.towerSourceIndices.indexOf(referenceSourceIndex);
  if(referenceSlot<0)throw Error('FACADE_REFERENCE_SOURCE_MISSING');
  const renderer=s.renderer,camera=s.camera,originalMaterial=towers.material;
  const shader=originalMaterial.fragmentShader;
  const farWrite='gl_FragColor = vec4( farColor, 1.0 );';
  const fullWrite='gl_FragColor = vec4( max( color, vec3( 0.0 ) ), 1.0 );';
  if(!shader.includes(fullWrite))throw Error('FACADE_COMMON_SHADER_WRITE_MISSING');
  const farReplacement=`gl_FragColor = uParityAuditMode < 0.5 ? vec4(1.0,layerDim,farResolve,vEmissionAllowed) : vec4(vFogDepth,farPixels,-1.0,-1.0); return;`;
  const fullReplacement=`gl_FragColor = uParityAuditMode < 0.5 ? vec4(0.0,detail,fineDetail,S) : vec4(viewDepth,cellPixels,interiorDepthMix,F); return;`;
  const diagnostic='uniform float uParityAuditMode;\n'+shader.replace(farWrite,farReplacement).replace(fullWrite,fullReplacement);
  const geometry=towers.geometry.clone(),refAttrs={};
  for(const [name,old]of Object.entries(towers.geometry.attributes))if(old.isInstancedBufferAttribute){
    const attribute=geometry.getAttribute(name),values=[];
    for(let k=0;k<old.itemSize;k++){const value=old.array[referenceSlot*old.itemSize+k];attribute.array[k]=value;values.push(value);}
    attribute.needsUpdate=true;refAttrs[name]=values;
  }
  const classRows=sourceIds.map((id,layer)=>{
    const slot=city.towerSourceIndices.indexOf(id);if(slot<0)throw Error('FACADE_CLASS_SOURCE_MISSING:'+id);
    const attrs={};for(const [name,a]of Object.entries(towers.geometry.attributes))if(a.isInstancedBufferAttribute)attrs[name]=Array.from(a.array.slice(slot*a.itemSize,(slot+1)*a.itemSize));
    if(attrs.aLayer[0]!==layer)throw Error('FACADE_SOURCE_LAYER_CHANGED:'+id);
    return{sourceIndex:id,slot,layer,attributes:attrs,instanceMatrix:Array.from(towers.instanceMatrix.array.slice(slot*16,(slot+1)*16))};
  });
  const logicalInputs=Object.fromEntries(Object.entries(refAttrs).filter(([name])=>!['aLayer','aEmissionAllowed'].includes(name)));let hash=0x811c9dc5;for(const ch of JSON.stringify(logicalInputs))hash=Math.imul(hash^ch.charCodeAt(0),0x01000193)>>>0;let logicalSignature=hash.toString(16).padStart(8,'0');
  const populations={};for(let i=0;i<towers.count;i++){const layer=towers.geometry.getAttribute('aLayer').getX(i);populations[layer]=(populations[layer]??0)+1;}
  const material=originalMaterial.clone();material.fragmentShader=diagnostic;material.uniforms={...originalMaterial.uniforms,uParityAuditMode:{value:0}};material.fog=true;
  const probe=new T.InstancedMesh(geometry,material,1);probe.frustumCulled=false;probe.name='facade.parity.actual-packed-reference';
  const stage=new T.Scene();stage.fog=s.scene.fog;stage.add(probe);
  const target=new T.WebGLRenderTarget(1600,900,{type:T.FloatType,format:T.RGBAFormat,depthBuffer:true,stencilBuffer:false});
  target.texture.colorSpace=T.LinearSRGBColorSpace;target.scissor.set(793,442,15,15);target.scissorTest=true;
  const referenceMatrix=new T.Matrix4().fromArray(towers.instanceMatrix.array,referenceSlot*16),normal=new T.Vector3(referenceMatrix.elements[8],0,referenceMatrix.elements[10]).normalize();
  const position=camera.position.clone(),quaternion=camera.quaternion.clone(),fov=camera.fov,aspect=camera.aspect,oldTarget=renderer.getRenderTarget(),oldTier=s.tier;
  const selectionStates=[],sourceSets={},rows=[],errors=[],read0=new Float32Array(4),read1=new Float32Array(4),projected=new T.Vector3(),pixelScale=900/(2*Math.tan(62*Math.PI/360));
  const snapshot={selectionStates,sourceSets,sampleCadence:"80 sampled path states per tier; not consecutive60Hzframes",referenceLogicalInputs:logicalInputs,logicalSignature,population:{byLayer:populations},stations,rows,tierSettings:[],sourceShaders:{vertex:originalMaterial.vertexShader,fragment:shader,diagnostic},referenceSourceIndex,referenceSlot,referenceAttributes:refAttrs,classRows,populations,packedCount:towers.count,defaultFarMode:city.currentFarMode(),farBranchInstrumented:shader.includes(farWrite),uniformsByTier:{},observations:rows,errors};
  try{
    camera.fov=62;camera.aspect=1600/900;camera.updateProjectionMatrix();material.uniforms.uProjScale.value=pixelScale;
    for(const tier of tiers){
      s.setTier(tier,1);city.setInteriorMode(s.currentQuality.interiors,true);s.resize(1600,900);
      material.uniforms.uInteriorStrength.value=originalMaterial.uniforms.uInteriorStrength.value;
      material.uniforms.uInteriorFade.value.copy(originalMaterial.uniforms.uInteriorFade.value);
      snapshot.uniformsByTier[tier]={strength:material.uniforms.uInteriorStrength.value,fade:material.uniforms.uInteriorFade.value.toArray()};snapshot.tierSettings.push({tier,farMode:city.currentFarMode(),interiorStrength:material.uniforms.uInteriorStrength.value,interiorFade:material.uniforms.uInteriorFade.value.toArray()});
      for(const station of stations)for(const depth of depths){
        camera.position.set(station.x,station.y,station.z);camera.lookAt(camera.position.clone().addScaledVector(normal,-1));camera.updateMatrixWorld(true);
        const tick=600+station.index,frame={...s.frame,camera,quality:s.currentQuality,tick,alpha:0,time:tick/30,dt:1/30,routeV:station.routeV};
        city.update(frame);
        const currentReferenceSlot=city.towerSourceIndices.indexOf(referenceSourceIndex);
        if(currentReferenceSlot<0)throw Error('FACADE_REFERENCE_REMOVED_AFTER_UPDATE');
        for(const [name,attribute]of Object.entries(geometry.attributes))if(attribute.isInstancedBufferAttribute){const actual=towers.geometry.getAttribute(name);for(let k=0;k<actual.itemSize;k++)attribute.array[k]=actual.array[currentReferenceSlot*actual.itemSize+k];attribute.needsUpdate=true;}
        referenceMatrix.fromArray(towers.instanceMatrix.array,currentReferenceSlot*16);
        const currentLogicalInputs={};for(const[name,a]of Object.entries(geometry.attributes))if(a.isInstancedBufferAttribute&&!['aLayer','aEmissionAllowed'].includes(name))currentLogicalInputs[name]=Array.from(a.array.slice(0,a.itemSize));let currentHash=0x811c9dc5;for(const char of JSON.stringify(currentLogicalInputs))currentHash=Math.imul(currentHash^char.charCodeAt(0),0x01000193)>>>0;logicalSignature=currentHash.toString(16).padStart(8,'0');
        const currentClassRows=sourceIds.map((id,layer)=>{const slot=city.towerSourceIndices.indexOf(id);if(slot<0)throw Error('FACADE_CLASS_REMOVED_AFTER_UPDATE:'+id);const attrs={};for(const[name,a]of Object.entries(towers.geometry.attributes))if(a.isInstancedBufferAttribute)attrs[name]=Array.from(a.array.slice(slot*a.itemSize,(slot+1)*a.itemSize));return{sourceIndex:id,slot,layer,attributes:attrs};});
        const indices=Array.from(city.towerSourceIndices),sourceSetKey=JSON.stringify(indices);let sourceSetHash=0x811c9dc5;for(const char of sourceSetKey)sourceSetHash=Math.imul(sourceSetHash^char.charCodeAt(0),0x01000193)>>>0;const sourceSetId=sourceSetHash.toString(16);sourceSets[sourceSetId]=indices;
        const selectionStateIndex=selectionStates.length;selectionStates.push({tier,depthM:depth,drawnCount:towers.count,updateCalled:true,classSources:currentClassRows.map(r=>({sourceIndex:r.sourceIndex,slot:r.slot,layer:r.attributes.aLayer[0],emissionAllowed:r.attributes.aEmissionAllowed[0]})),stationIndex:station.index,camera:camera.position.toArray(),routeV:station.routeV,tick,alpha:0,time:frame.time,cityUpdateCalled:true,farMode:city.currentFarMode(),sourceCount:indices.length,sourceSetId,towerCount:towers.count,cardVisible:city.impostorMesh.visible,cardCount:city.impostorMesh.count,referenceSlot:currentReferenceSlot,referenceLogicalInputs:currentLogicalInputs,logicalSignature,classRows:currentClassRows});
        material.uniforms.uInteriorStrength.value=originalMaterial.uniforms.uInteriorStrength.value;material.uniforms.uInteriorFade.value.copy(originalMaterial.uniforms.uInteriorFade.value);
        const facePoint=camera.position.clone().addScaledVector(normal,-depth);
        camera.lookAt(facePoint);camera.updateMatrixWorld(true);
        const matrix=referenceMatrix.clone();
        matrix.elements[12]=facePoint.x-referenceMatrix.elements[8]*.5;
        matrix.elements[14]=facePoint.z-referenceMatrix.elements[10]*.5;
        matrix.elements[13]=referenceMatrix.elements[13]+station.y-1050;
        probe.setMatrixAt(0,matrix);probe.instanceMatrix.needsUpdate=true;
        const packedMatrix=new T.Matrix4().fromArray(probe.instanceMatrix.array),screenCorners=[-.5,.5].flatMap(x=>[-.5,.5].map(y=>{const p=new T.Vector3(x,y,.5).applyMatrix4(packedMatrix).project(camera);return[(p.x+1)*800,(1-p.y)*450];}));
        const footprintPx=[Math.max(...screenCorners.map(p=>p[0]))-Math.min(...screenCorners.map(p=>p[0])),Math.max(...screenCorners.map(p=>p[1]))-Math.min(...screenCorners.map(p=>p[1]))];
        for(const source of currentClassRows){
          geometry.getAttribute('aLayer').setX(0,source.attributes.aLayer[0]);geometry.getAttribute('aLayer').needsUpdate=true;
          geometry.getAttribute('aEmissionAllowed').setX(0,source.attributes.aEmissionAllowed[0]);geometry.getAttribute('aEmissionAllowed').needsUpdate=true;
          for(let mode=0;mode<2;mode++){
            material.uniforms.uParityAuditMode.value=mode;renderer.setRenderTarget(target);renderer.clear();renderer.render(stage,camera);
            renderer.readRenderTargetPixels(target,800,449,1,1,mode===0?read0:read1);
          }
          const common=read0[0]<.5;
          rows.push({selectionStateIndex,cityUpdateCalled:true,farMode:city.currentFarMode(),sourceCount:indices.length,sourceSetId,station:station.id,stationIndex:station.index??station.id,tier,depth,depthM:depth,layer:source.layer,sourceIndex:source.sourceIndex,referenceSourceIndex,pixelSamples:1,auditPatchPx:[15,15],footprintPx,logicalSignature,instanceMatrix:Array.from(probe.instanceMatrix.array),projectionFov:camera.fov,projectionAspect:camera.aspect,projectionScale:pixelScale,interiorWeight:common?read0[3]:null,emissionAllowed:source.attributes.aEmissionAllowed[0],packedEmission:source.attributes.aEmissionAllowed[0],classSourceIndex:source.sourceIndex,
            branch:common?'common':'static-layer',detail:common?read0[1]:null,fineDetail:common?read0[2]:null,S:common?read0[3]:null,
            layerDim:common?null:read0[1],farResolve:common?null:read0[2],gpuEmission:common?null:read0[3],
            viewDepth:read1[0],cellPixels:read1[1],interiorDepthMix:common?read1[2]:null,F:common?read1[3]:null,
            camera:[station.x,station.y,station.z],facePoint:facePoint.toArray(),raw0:Array.from(read0),raw1:Array.from(read1)});
        }
      }
    }
    snapshot.glError=renderer.getContext().getError();
  }finally{
    renderer.setRenderTarget(oldTarget);camera.position.copy(position);camera.quaternion.copy(quaternion);camera.fov=fov;camera.aspect=aspect;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
    s.setTier(oldTier,1);geometry.dispose();material.dispose();target.dispose();
  }
  snapshot.stationCount=stations.length;snapshot.observationCount=rows.length;
  snapshot.branchCounts=rows.reduce((counts,row)=>(counts[row.branch]=(counts[row.branch]??0)+1,counts),{});
  snapshot.parityViolations=rows.filter(row=>row.layer>0&&row.branch!=='common').length;
  return snapshot;
}
module.exports={observeFacadeParity};
