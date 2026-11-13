#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {serveDist,localThree}=require('./frametime.cjs');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function options(argv){const o={name:'candidate'};for(let i=0;i<argv.length;i+=2){const k=argv[i],v=argv[i+1];if(!v||!['--dist','--out','--name','--held-tick','--dense','--pose-proof'].includes(k))throw Error('Use --dist DIR --out DIR [--name NAME].');o[k.slice(2)]=k==='--name'?v:k==='--held-tick'||k==='--dense'||k==='--pose-proof'?Number(v):path.resolve(v);}if(!o.dist||!o.out||!fs.existsSync(path.join(o.dist,'index.html')))throw Error('Pass an existing build and an output directory.');if(o['held-tick']!==undefined&&(!Number.isInteger(o['held-tick'])||o['held-tick']<1||o['held-tick']>600))throw Error('Held tick must be 1 to 600.');if(o.dense!==undefined&&o.dense!==1)throw Error('Use --dense 1 for the supplementary13–17s check.');if(o['pose-proof']!==undefined&&(o['pose-proof']!==1||o['held-tick']!==undefined))throw Error('Use --pose-proof 1 without --held-tick.');return o;}
function installScan(){
 const a=window.__skyriver,s=a.scene,T=window.THREE,rows=[];let prior=-1;
 const point=new T.Vector3(),eye=new T.Vector3(),front=new T.Vector3(),toward=new T.Vector3();
 window.__giantScan={rows,done:false};
 const sample=()=>{
  const state=a.renderState(),tick=state.current.tick,timeS=(tick+state.alpha)/30;
  if(tick>=600){window.__giantScan.done=true;return;}
  if(tick-prior>=(window.__giantDense&&tick>=390&&tick<=510?1:3)){
   prior=tick;const sites=[];s.holograms.group.updateMatrixWorld(true);
   for(const item of s.holograms.installations){
    const active=item.group.visible&&item.actor.visible&&item.detail==='full';
    if(!active){sites.push({id:item.site.id,active:false,detail:item.detail});continue;}
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,minWorldY=Infinity,maxWorldY=-Infinity,vertices=0;
    const center=new T.Vector3();
    item.actor.traverse(mesh=>{
     if(!mesh.isMesh||!mesh.visible)return;
     for(let parent=mesh.parent;parent&&parent!==item.actor;parent=parent.parent)if(!parent.visible)return;
     for(let i=0;i<mesh.geometry.getAttribute('position').count;i++){
      mesh.getVertexPosition(i,point);point.applyMatrix4(mesh.matrixWorld);
      minWorldY=Math.min(minWorldY,point.y);maxWorldY=Math.max(maxWorldY,point.y);center.add(point);vertices++;
      eye.copy(point).applyMatrix4(s.camera.matrixWorldInverse);if(eye.z>=-s.camera.near)continue;
      point.project(s.camera);minX=Math.min(minX,point.x);maxX=Math.max(maxX,point.x);minY=Math.min(minY,point.y);maxY=Math.max(maxY,point.y);
     }
    });
    center.multiplyScalar(1/Math.max(1,vertices));item.actor.getWorldDirection(front);toward.copy(s.camera.position).sub(center).normalize();
    const width=Math.max(0,maxX-minX),height=Math.max(0,maxY-minY),clippedWidth=Math.max(0,Math.min(1,maxX)-Math.max(-1,minX)),clippedHeight=Math.max(0,Math.min(1,maxY)-Math.max(-1,minY));
    const row={id:item.site.id,active:true,detail:item.detail,vertices,worldHeightM:maxWorldY-minWorldY,heightPx:height*450,visibleHeightPx:clippedWidth>0?clippedHeight*450:0,onscreenFraction:clippedWidth*clippedHeight/Math.max(1e-9,width*height),frontDot:front.dot(toward),ndc:[minX,minY,maxX,maxY],distance:s.camera.position.distanceTo(center)};
    row.geometryQualified=row.visibleHeightPx>=200&&row.onscreenFraction>=.85&&row.frontDot>=.85;sites.push(row);
   }
   rows.push({tick,alpha:state.alpha,timeS,camera:{position:s.camera.position.toArray(),quaternion:s.camera.quaternion.toArray(),fov:s.camera.fov},sites});
  }
  requestAnimationFrame(sample);
 };requestAnimationFrame(sample);
}
function save(o,r){fs.writeFileSync(path.join(o.out,'evidence.json'),JSON.stringify(r,null,2));const esc=x=>String(x).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));fs.writeFileSync(path.join(o.out,'report.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Normal route hologram scan</title><style>body{background:#08131f;color:#d8e8ed;font:16px system-ui;max-width:1200px;margin:auto;padding:24px}img{max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#77cce4}</style><h1>'+esc(o.name)+' normal route scan</h1><p>Read-only geometry and actual normal-flight images. Image occlusion and actor-off results appear below when a held frame is requested. This tool does not measure GPU time.</p><pre>'+esc(JSON.stringify({geometryGatePass:r.geometryGatePass,best:r.best,longestQualifiedSeconds:r.longestQualifiedSeconds,held:r.held,poseProof:r.poseProof,errors:r.errors},null,2))+'</pre>'+r.captures.map(c=>'<figure><img src="'+c.file+'"><figcaption>'+esc(JSON.stringify(c))+'</figcaption></figure>').join('')+'<p><a href="evidence.json">Raw normal frames</a></p>');}
function heldProof(){
 const a=window.__skyriver,s=a.scene,T=window.THREE,r=s.renderer,gl=r.getContext(),size=r.getDrawingBufferSize(new T.Vector2()),w=size.x,h=size.y;
 const actors=s.holograms.installations.filter(item=>item.group.visible&&item.actor.visible&&item.detail==='full');
 if(!actors.length)throw Error('No actual figure is active at this held route frame.');
 const depth=s.depthFade.depthTexture();if(!depth?.isDepthTexture)throw Error('The actual opaque depth snapshot is unavailable.');
 const target=new T.WebGLRenderTarget(w,h,{depthBuffer:true,stencilBuffer:false,depthTexture:depth}),white=new T.MeshBasicMaterial({color:0xffffff,depthTest:true,depthWrite:false,side:T.FrontSide,toneMapped:false});
 const prior={target:r.getRenderTarget(),autoClear:r.autoClear,color:r.getClearColor(new T.Color()),alpha:r.getClearAlpha(),grain:s.outputPass.frameCounter};
 const png=bytes=>{const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const image=new ImageData(w,h);for(let y=0;y<h;y++)image.data.set(bytes.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4);canvas.getContext('2d').putImageData(image,0,0);return canvas.toDataURL('image/png').split(',')[1];};
 const measure=bytes=>{let pixels=0,minX=w,minY=h,maxX=-1,maxY=-1;for(let i=0;i<bytes.length;i+=4)if(bytes[i]>127){const p=i/4,x=p%w,y=Math.floor(p/w);pixels++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}return{pixels,heightPx:Math.max(0,maxY-minY+1),bounds:[minX,minY,maxX,maxY]};};
 const masks=[];const projection=structuredClone(a.renderState().current);const hull=s.scene.getObjectByName('skyriver.shuttle.hull');let shuttleRoot=hull;while(shuttleRoot?.parent&&shuttleRoot.parent!==s.scene)shuttleRoot=shuttleRoot.parent;const shuttleMatrix=shuttleRoot?.matrix.toArray()??null;
 try{
  r.autoClear=false;r.setClearColor(0,1);
  for(const item of actors){
   const pose={vertices:0,outsideVertices:0,maxOutsideM:0};const inverse=item.site.projectionVolumeMatrix?new T.Matrix4().fromArray(item.site.projectionVolumeMatrix).invert():null;const point=new T.Vector3();const e=inverse?.elements;const normal=e?[Math.hypot(e[0],e[4],e[8]),Math.hypot(e[1],e[5],e[9]),Math.hypot(e[2],e[6],e[10])]:null;
   if(inverse)item.actor.traverse(mesh=>{if(!mesh.isMesh||!mesh.visible)return;for(let i=0;i<mesh.geometry.getAttribute('position').count;i++){mesh.getVertexPosition(i,point);point.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);const excess=Math.max(0,(Math.abs(point.x)-.5)/normal[0],(Math.abs(point.y)-.5)/normal[1],(Math.abs(point.z)-.5)/normal[2]);pose.vertices++;if(excess>1e-4)pose.outsideVertices++;pose.maxOutsideM=Math.max(pose.maxOutsideM,excess);}});
   const materials=[];item.actor.traverse(mesh=>{if(mesh.isMesh&&mesh.visible){materials.push([mesh,mesh.material]);mesh.material=white;}});
   try{
    const draw=depthTest=>{white.depthTest=depthTest;r.setRenderTarget(target);r.clear(true,false,false);r.render(item.actor,s.camera);const bytes=new Uint8Array(w*h*4);r.readRenderTargetPixels(target,0,0,w,h,bytes);return bytes;};
    const visible=draw(true),full=draw(false);item.actor.visible=false;const absent=draw(false);item.actor.visible=true;
    masks.push({id:item.site.id,poseContainment:inverse?pose:null,visible:measure(visible),unoccluded:measure(full),negative:measure(absent),visibleFraction:measure(visible).pixels/Math.max(1,measure(full).pixels),visiblePng:png(visible),unoccludedPng:png(full),bytes:visible});
   }finally{for(const[mesh,material]of materials)mesh.material=material;item.actor.visible=true;}
  }
  const traffic=[];s.scene.traverse(object=>{if(object.isMesh&&object.name.startsWith('skyriver.traffic.')){traffic.push([object,object.visible]);object.visible=false;}});
  try{
   for(const item of actors)item.actor.visible=false;r.autoClear=prior.autoClear;r.setClearColor(prior.color,prior.alpha);s.outputPass.frameCounter=(prior.grain+4095)%4096;s.resetVolumeHistory('explicit');s.composer.render();r.autoClear=false;r.setClearColor(0,1);
   for(let index=0;index<actors.length;index++){
    const item=actors[index],materials=[];item.actor.visible=true;item.actor.traverse(mesh=>{if(mesh.isMesh&&mesh.visible){materials.push([mesh,mesh.material]);mesh.material=white;}});
    try{white.depthTest=true;r.setRenderTarget(target);r.clear(true,false,false);r.render(item.actor,s.camera);const bytes=new Uint8Array(w*h*4);r.readRenderTargetPixels(target,0,0,w,h,bytes);const metric=measure(bytes);masks[index].staticVisible=metric;masks[index].staticVisibleFraction=metric.pixels/Math.max(1,masks[index].unoccluded.pixels);masks[index].movingTrafficOcclusionPixels=metric.pixels-masks[index].visible.pixels;masks[index].staticVisiblePng=png(bytes);}finally{for(const[mesh,material]of materials)mesh.material=material;item.actor.visible=false;}
   }
  }finally{for(const[object,visible]of traffic)object.visible=visible;for(const item of actors)item.actor.visible=true;}
  r.setRenderTarget(null);r.autoClear=prior.autoClear;r.setClearColor(prior.color,prior.alpha);
  const render=visible=>{for(const item of actors)item.actor.visible=visible;s.outputPass.frameCounter=(prior.grain+4095)%4096;s.resetVolumeHistory('explicit');s.composer.render();const bytes=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);return bytes;};
  const on=render(true),repeat=render(true),off=render(false);for(const item of actors)item.actor.visible=true;
  for(const mask of masks){let changed=0,noise=0;for(let i=0;i<on.length;i+=4)if(mask.bytes[i]>127){const delta=Math.abs(on[i]-off[i])+Math.abs(on[i+1]-off[i+1])+Math.abs(on[i+2]-off[i+2]),aa=Math.abs(on[i]-repeat[i])+Math.abs(on[i+1]-repeat[i+1])+Math.abs(on[i+2]-repeat[i+2]);if(delta>=18)changed++;if(aa>=18)noise++;}mask.actorOffChangedPixels=changed;mask.repeatNoisePixels=noise;delete mask.bytes;}
  return{tick:a.stats().tick,alpha:a.renderState().alpha,projection,shuttleMatrix,camera:{position:s.camera.position.toArray(),quaternion:s.camera.quaternion.toArray(),fov:s.camera.fov},staticDiagnosticExcludedMeshes:traffic.map(([object])=>object.name),settings:s.renderSettings(),masks,onPng:png(on),offPng:png(off),glError:gl.getError()};
 }finally{target.depthTexture=null;target.dispose();white.dispose();r.setRenderTarget(prior.target);r.autoClear=prior.autoClear;r.setClearColor(prior.color,prior.alpha);s.outputPass.frameCounter=prior.grain;for(const item of actors)item.actor.visible=true;}
}
function poseProof(cases){
 const s=window.__skyriver.scene,T=window.THREE,owner=s.holograms,rows=[],point=new T.Vector3();
 for(const item of owner.installations)for(const cue of cases){
  item.stance.restore();item.instance.sample(cue.phase*owner.clipDuration);item.stance.apply(cue.stance,item.actor,item.origin);owner.group.updateWorldMatrix(true,true);
  const inverse=new T.Matrix4().fromArray(item.site.projectionVolumeMatrix).invert(),e=inverse.elements,normal=[Math.hypot(e[0],e[4],e[8]),Math.hypot(e[1],e[5],e[9]),Math.hypot(e[2],e[6],e[10])];let vertices=0,outsideVertices=0,maxOutsideM=0;
  item.actor.traverse(mesh=>{if(!mesh.isMesh||!mesh.visible)return;for(let i=0;i<mesh.geometry.getAttribute('position').count;i++){mesh.getVertexPosition(i,point);point.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);const excess=Math.max(0,(Math.abs(point.x)-.5)/normal[0],(Math.abs(point.y)-.5)/normal[1],(Math.abs(point.z)-.5)/normal[2]);vertices++;if(excess>1e-4)outsideVertices++;maxOutsideM=Math.max(maxOutsideM,excess);}});
  rows.push({id:item.site.id,...cue,vertices,outsideVertices,maxOutsideM});
 }
 return{scope:'Real loaded CC0 avatar. Production sampling and stance methods. Every distinct production signal phase/stance pair is tested at all three sites.',cases,rows,pass:cases.length===6&&new Set(cases.map(c=>c.phase)).size===4&&rows.length===owner.installations.length*cases.length&&rows.every(row=>row.vertices>0&&row.outsideVertices===0)};
}
async function productionPoseCases(){
 const project=path.resolve(__dirname,'../..'),esbuild=require(path.join(project,'node_modules/esbuild')),cadence=path.join(project,'src/render/holograms/cadence.ts'),stance=path.join(project,'src/render/holograms/stance.ts');
 const result=await esbuild.build({stdin:{contents:`import {sampleSignal,SIGNAL_SECONDS} from ${JSON.stringify(cadence)};import {stanceIndex} from ${JSON.stringify(stance)};const found=new Map();for(let time=0;time<SIGNAL_SECONDS;time+=.0025){const frame=sampleSignal(time,'signal',1),stance=stanceIndex(frame,'signal'),key=frame.samplePhase+':'+stance;if(!found.has(key))found.set(key,{phase:frame.samplePhase,stance,firstSourceTimeS:time});}module.exports=[...found.values()];`,resolveDir:project,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'});
 const loaded={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(loaded,loaded.exports,require);return{cases:loaded.exports,sourceSha256:{cadence:sha(fs.readFileSync(cadence)),stance:sha(fs.readFileSync(stance))}};
}
async function main(){
 const o=options(process.argv.slice(2));fs.mkdirSync(o.out,{recursive:true});const r={scope:'Fresh default autopilot0–20s. No camera, source clock, or simulation setters. Geometry gate only; image occlusion is pending.',options:o,harnessSha256:sha(fs.readFileSync(__filename)),captures:[],errors:[]},server=await serveDist(o.dist);let browser;
 try{
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1.25}),page=await context.newPage();page.on('pageerror',e=>r.errors.push(e.message));
  await page.addInitScript(()=>{window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
  const shim=localThree();r.threeShimSha256=sha(shim);await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:shim}));
  const response=await page.goto(server.url+'?tier=high&frametime=1',{waitUntil:'load',timeout:120000});r.htmlSha256=sha(await response.body());
  await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs!=null&&window.__skyriver.scene.holograms.evidence().status==='ready',null,{timeout:120000});
  r.boot=await page.evaluate(()=>({stats:window.__skyriver.stats(),settings:window.__skyriver.scene.renderSettings(),adapter:window.__skyriver.scene.glDiagnostics(),holograms:window.__skyriver.scene.holograms.evidence()}));await page.evaluate(dense=>{window.__giantDense=dense;},o.dense===1);await page.evaluate(installScan);save(o,r);
  if(o['pose-proof']){await page.evaluate(()=>window.__skyriver.suspend());const input=await productionPoseCases();r.poseInputs=input;r.poseProof=await page.evaluate(poseProof,input.cases);if(!r.poseProof.pass)process.exitCode=1;return;}
  if(o['held-tick']){r.scope='Actual normal autopilot held at its current frame. Camera and source clock are unchanged. Raster masks and actor-off pairs are diagnostics.';await page.waitForFunction(tick=>window.__skyriver.stats().tick>=tick,o['held-tick'],{polling:'raf',timeout:120000});await page.evaluate(()=>window.__skyriver.suspend());await page.screenshot({path:path.join(o.out,'held-native.png')});r.captures.push({file:'held-native.png'});const held=await page.evaluate(heldProof);for(const key of ['onPng','offPng']){const file=key==='onPng'?'held-on.png':'held-off.png';fs.writeFileSync(path.join(o.out,file),Buffer.from(held[key],'base64'));r.captures.push({file});delete held[key];}for(let i=0;i<held.masks.length;i++)for(const key of ['visiblePng','unoccludedPng','staticVisiblePng']){const file='mask-'+i+'-'+key+'.png';fs.writeFileSync(path.join(o.out,file),Buffer.from(held.masks[i][key],'base64'));r.captures.push({file});delete held.masks[i][key];}held.imageGatePass=held.glError===0&&held.masks.some(mask=>mask.visible.heightPx>=200&&mask.visibleFraction>=.85&&mask.actorOffChangedPixels>=128&&mask.repeatNoisePixels<=mask.visible.pixels*.02&&mask.negative.pixels===0);held.staticPlacementGatePass=held.glError===0&&held.masks.some(mask=>mask.staticVisible.heightPx>=200&&mask.staticVisibleFraction>=.85&&mask.actorOffChangedPixels>=128&&mask.repeatNoisePixels<=mask.visible.pixels*.02&&mask.negative.pixels===0);r.held=held;return;}
  let captured=0,lastImageHeight=0;
  while(!(await page.evaluate(()=>window.__giantScan.done))){
   await page.waitForTimeout(250);
   const rows=await page.evaluate(()=>window.__giantScan.rows),best=rows.flatMap(frame=>frame.sites.filter(site=>site.active).map(site=>({...site,tick:frame.tick,timeS:frame.timeS,camera:frame.camera}))).sort((a,b)=>b.visibleHeightPx-a.visibleHeightPx)[0];
   if(!o.dense&&best&&best.visibleHeightPx>Math.max(40,lastImageHeight*1.15)&&captured<8){const file='normal-'+(++captured)+'.png',before=await page.evaluate(()=>({stats:window.__skyriver.stats(),sample:window.__giantScan.rows.at(-1)}));await page.screenshot({path:path.join(o.out,file)});const after=await page.evaluate(()=>window.__skyriver.stats());r.captures.push({file,before,after});lastImageHeight=best.visibleHeightPx;save(o,r);}
  }
  r.frames=await page.evaluate(()=>window.__giantScan.rows);r.best=r.frames.flatMap(frame=>frame.sites.filter(site=>site.active).map(site=>({...site,tick:frame.tick,timeS:frame.timeS,camera:frame.camera}))).sort((a,b)=>b.visibleHeightPx-a.visibleHeightPx)[0]??null;
  const spans=new Map();r.longestQualifiedSeconds=0;for(const frame of r.frames)for(const site of frame.sites){if(site.geometryQualified){const start=spans.get(site.id)??frame.timeS;spans.set(site.id,start);r.longestQualifiedSeconds=Math.max(r.longestQualifiedSeconds,frame.timeS-start);}else spans.delete(site.id);}r.geometryGatePass=r.longestQualifiedSeconds>=2;r.scanComplete=true;r.final=await page.evaluate(()=>({settings:window.__skyriver.scene.renderSettings(),stats:window.__skyriver.stats(),glError:window.__skyriver.scene.renderer.getContext().getError()}));
 }catch(e){r.errors.push(e.stack);process.exitCode=1;}finally{await browser?.close();await server.close();save(o,r);}console.log(JSON.stringify({geometryGatePass:r.geometryGatePass,best:r.best,longestQualifiedSeconds:r.longestQualifiedSeconds,held:r.held,poseProof:r.poseProof,errors:r.errors}));
}
if(require.main===module)main();
