#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {localThree,installGpuTimer,quantiles}=require('./frametime.cjs');
const root=path.resolve(__dirname,'../../../..');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function options(argv){
 const result={url:'http://127.0.0.1:5197/',out:path.join(root,'.plans/skyriver-city-holograms-evidence/integration'),samples:360,warmup:90,tiers:['high','medium','low'],mode:'all'};
 for(let i=0;i<argv.length;i+=2){const key=argv[i],value=argv[i+1];if(value===undefined)throw Error('Missing argument value.');
  if(key==='--url')result.url=new URL(value).href;else if(key==='--out')result.out=path.resolve(value);else if(key==='--samples')result.samples=Number(value);else if(key==='--warmup')result.warmup=Number(value);else if(key==='--tiers')result.tiers=value.split(',');else if(key==='--mode')result.mode=value;else throw Error('Unknown argument: '+key);
 }
 if(!['localhost','127.0.0.1','[::1]'].includes(new URL(result.url).hostname))throw Error('Use a local game server.');
 if(!Number.isInteger(result.samples)||result.samples<300||result.samples>1800)throw Error('Samples must be 300 to 1800 frames.');
 if(!Number.isInteger(result.warmup)||result.warmup<60||result.warmup>600)throw Error('Warmup must be 60 to 600 frames.');
 if(!result.tiers.length||result.tiers.some(tier=>!['high','medium','low'].includes(tier)))throw Error('Unknown tier.');
 if(!['all','visual','performance','diagnose','lifecycle'].includes(result.mode))throw Error('Unknown mode.');
 return result;
}
function inspect(){
 const a=window.__skyriver,s=a.scene,c=s.camera,r=s.renderer,gl=r.getContext(),meshes=[];
 s.holograms.group.updateMatrixWorld(true);
 s.holograms.group.traverse(o=>{if(!o.isMesh)return;meshes.push({name:o.name,uuid:o.uuid,visible:o.visible,world:o.matrixWorld.toArray(),role:o.userData.skyriverStageRole,layers:o.layers.mask,material:Array.isArray(o.material)?o.material.map(m=>m.name):o.material.name,geometry:o.geometry.uuid,skinned:!!o.isSkinnedMesh,bones:o.isSkinnedMesh?Array.from(o.skeleton.boneMatrices):null});});
 const mountRenderBindings=s.holograms.evidence().sites.filter(site=>site.mount?.kind==='roof'||site.mount?.kind==='terrace').map(site=>{const host=s.layout.boxes.find(box=>box.id===site.supportId),indices=host?.sourceKind===0?s.city.towerSourceIndices:s.city.trimSourceIndices,mesh=host?.sourceKind===0?s.city.towerMesh:s.city.trimMesh,slot=indices?.indexOf(site.sourceIndex)??-1,instance=slot>=0?Array.from(mesh.instanceMatrix.array.slice(slot*16,slot*16+16)):null;return{siteId:site.id,supportId:site.supportId,sourceIndex:site.sourceIndex,slot,instanceMatrixCpu:instance,physicalMatrix:host?.matrix??null,meshWorldMatrix:mesh?.matrixWorld.toArray()??null,matches:!!host&&!!instance&&instance.every((value,index)=>Object.is(value,Math.fround(host.matrix[index])))};});
 const clubInstances=s.holograms.installations.map(item=>{const selected=[],drawn=[];item.actor.traverse(mesh=>{if(!mesh.isSkinnedMesh||!mesh.visible)return;const row={name:mesh.name,materialUuid:mesh.material.uuid,triangles:(mesh.geometry.index?.count??mesh.geometry.getAttribute('position').count)/3};selected.push(row);let shown=true;for(let parent=mesh.parent;parent;parent=parent.parent)if(!parent.visible)shown=false;if(shown)drawn.push(row);});return{siteId:item.site.id,clubId:item.club.id,clubName:item.club.name,actorName:item.actor.name,marqueeName:item.marquee.group.name,selected,drawn,drawnTriangles:drawn.reduce((n,row)=>n+row.triangles,0)};});
 return {sharedProjectionMaterialUuids:s.holograms.surfaces.map(surface=>surface.material.uuid),clubInstances,mountRenderBindings,holograms:s.holograms.evidence(),meshes,settings:s.renderSettings(),composition:s.compositionEvidence(),camera:{position:c.position.toArray(),quaternion:c.quaternion.toArray(),projection:c.projectionMatrix.toArray()},debug:s.debug(),geometry:window.__skyriverDiag.district.geometryIdentity(),sources:window.__skyriverDiag.district.sourceCounts(),stats:a.stats(),adapter:s.glDiagnostics(),glError:gl.getError(),programs:r.info.programs.map(p=>({name:p.name,linked:gl.getProgramParameter(p.program,gl.LINK_STATUS)}))};
}
function installControl(){
 const a=window.__skyriver,s=a.scene;a.suspend();
 const control={visible:true,timeS:12.5,projection:structuredClone(a.renderState().current)};
 control.render=()=>{s.holograms.group.visible=control.visible;const frame=control.timeS*30;s.update(Math.floor(frame),control.projection,frame-Math.floor(frame));};
 window.__cityHologramEvidenceControl=control;
}
async function setView(page,site,timeS=12.5){
 return page.evaluate(({site,timeS})=>{
  const c=window.__skyriver.scene.camera,k=window.__cityHologramEvidenceControl;
  const tuple=value=>Array.isArray(value)?value:[value.x,value.y,value.z];
  const position=tuple(site.viewPosition),target=tuple(site.target);
  if(position.length!==3||target.length!==3||[...position,...target].some(x=>!Number.isFinite(x)))throw Error('Site view position and target must be finite vectors.');
  c.position.fromArray(position);c.lookAt(...target);c.updateProjectionMatrix();c.updateMatrixWorld(true);k.visible=true;k.timeS=timeS;k.render();
 },{site,timeS});
}
async function settle(page,count=12){await page.evaluate(count=>new Promise(resolve=>{let remaining=count;const frame=()=>{window.__cityHologramEvidenceControl.render();if(--remaining===0)resolve();else requestAnimationFrame(frame);};requestAnimationFrame(frame);}),count);}
function pose(row){return sha(JSON.stringify(row.meshes.filter(m=>m.skinned).map(m=>({name:m.name,world:m.world,bones:m.bones}))));}
async function pixels(page){return page.evaluate(()=>{
 const s=window.__skyriver.scene,k=window.__cityHologramEvidenceControl,gl=s.renderer.getContext(),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
 const read=()=>{const bytes=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);return bytes;};
 k.visible=false;k.render();const off=read(),offCalls=s.debug().calls;
 k.visible=true;k.render();const on=read(),onCalls=s.debug().calls;
 let changed=0,rgbDelta=0;const bounds=[width,height,-1,-1];
 for(let i=0;i<on.length;i+=4){const d=Math.abs(on[i]-off[i])+Math.abs(on[i+1]-off[i+1])+Math.abs(on[i+2]-off[i+2]);rgbDelta+=d;if(d<18)continue;changed++;const p=i/4,x=p%width,y=Math.floor(p/width);bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);}
 return {changedPixels:changed,rgbDelta,boundsBottomOrigin:bounds,buffer:[width,height],onCalls,offCalls,extraDraws:onCalls-offCalls};
 });}
async function measure(page,visible,opt){
 await page.evaluate(visible=>{window.__cityHologramEvidenceControl.visible=visible;},visible);await settle(page,opt.warmup);
 return page.evaluate(async count=>{
  const k=window.__cityHologramEvidenceControl,s=window.__skyriver.scene,gl=s.renderer.getContext();
  window.__frameGpu.clear();const frames=[];
  for(let i=0;i<count;i++)await new Promise(resolve=>requestAnimationFrame(now=>{const priorError=gl.getError(),start=performance.now();k.render();const end=performance.now(),glError=gl.getError();frames.push({rafMs:now,startMs:start,endMs:end,cpuMs:end-start,calls:s.debug().calls,priorError,glError});resolve();}));
  for(let i=0;i<8;i++)await new Promise(resolve=>requestAnimationFrame(()=>{k.render();resolve();}));
  return {visible:k.visible,frames,gpu:window.__frameGpu.read(),settings:s.renderSettings(),camera:{position:s.camera.position.toArray(),quaternion:s.camera.quaternion.toArray(),projection:s.camera.projectionMatrix.toArray()},holograms:s.holograms.evidence(),glError:s.renderer.getContext().getError()};
 },opt.samples);
}
function diagnoseMarquee(){
 const s=window.__skyriver.scene,k=window.__cityHologramEvidenceControl,gl=s.renderer.getContext(),c=s.camera,meshes=[],objects=[];
 s.holograms.group.traverse(o=>{if(o.isMesh&&o.name.startsWith('marquee.'))objects.push(o);});
 const value=v=>{if(v==null||typeof v==='number'||typeof v==='boolean'||typeof v==='string')return v;if(v.isMatrix4||v.isColor||v.isVector2||v.isVector3)return v.toArray();if(v.isTexture)return{name:v.name,uuid:v.uuid,width:v.image?.width,height:v.image?.height};return String(v);};
 for(const o of objects){const g=o.geometry;if(!g.boundingBox)g.computeBoundingBox();const box=g.boundingBox,points=[];
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){const p=o.position.clone().set(x,y,z).applyMatrix4(o.matrixWorld),ndc=p.clone().project(c);points.push({world:p.toArray(),ndc:ndc.toArray()});}
  const m=o.material;meshes.push({name:o.name,visible:o.visible,role:o.userData.skyriverStageRole,layers:o.layers.mask,renderOrder:o.renderOrder,points,material:{name:m.name,visible:m.visible,colorWrite:m.colorWrite,depthTest:m.depthTest,depthWrite:m.depthWrite,depthFunc:m.depthFunc,blending:m.blending,side:m.side,transparent:m.transparent,forceSinglePass:m.forceSinglePass,fog:m.fog,toneMapped:m.toneMapped,uniforms:Object.fromEntries(Object.entries(m.uniforms).map(([key,u])=>[key,value(u.value)]))}});
 }
 const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight,errors=[{phase:'before',error:gl.getError()}],prior=objects.map(o=>o.visible);
 const read=()=>{const bytes=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);return bytes;};
 objects.forEach(o=>{o.visible=false;});k.render();errors.push({phase:'hidden-render',error:gl.getError()});const off=read();errors.push({phase:'hidden-read',error:gl.getError()});
 objects.forEach((o,i)=>{o.visible=prior[i];});k.render();errors.push({phase:'shown-render',error:gl.getError()});const on=read();errors.push({phase:'shown-read',error:gl.getError()});
 let changed=0,amber=0,rgbDelta=0;
 for(let i=0;i<on.length;i+=4){const dr=on[i]-off[i],dg=on[i+1]-off[i+1],db=on[i+2]-off[i+2],d=Math.abs(dr)+Math.abs(dg)+Math.abs(db);rgbDelta+=d;if(d>=18)changed++;if(dr>6&&dg>1&&on[i]>on[i+2]*1.3)amber++;}
 return{meshes,pixels:{changedPixels:changed,amberPixels:amber,rgbDelta,buffer:[width,height]},errors,framebufferBound:gl.getParameter(gl.FRAMEBUFFER_BINDING)!==null,readFormat:gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT),readType:gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE),renderTarget:s.renderer.getRenderTarget()?.texture.name??null};
}
async function validateAndDispose(){
 const s=window.__skyriver.scene,C=s.holograms.constructor,owner=new C(s.layout,s.atmosphere.fog.density);
 await owner.ready;
 const asset=owner.asset,geometries=new Set(),materials=new Set(),textures=new Set(),events=[];
 asset.scene.traverse(o=>{if(!o.isMesh)return;geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}});
 const projectorOwners=Array.isArray(owner.projectors)?owner.projectors:owner.projectors?[owner.projectors]:[];const projectorOwnerCount=projectorOwners.length;const projectorGeometries=new Set(),projectorMaterials=new Set();
 for(const projector of projectorOwners)projector.group.traverse(o=>{if(!o.isMesh)return;projectorGeometries.add(o.geometry);geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material]){projectorMaterials.add(m);materials.add(m);}});
 const marqueeOwners=owner.marquees.slice(),marqueeGeometries=new Set(),marqueeMaterials=new Set(),marqueeTextures=new Set();
 for(const marquee of marqueeOwners)marquee.group.traverse(o=>{if(!o.isMesh)return;marqueeGeometries.add(o.geometry);geometries.add(o.geometry);for(const material of Array.isArray(o.material)?o.material:[o.material]){marqueeMaterials.add(material);materials.add(material);for(const uniform of Object.values(material.uniforms??{})){if(uniform.value?.isTexture){marqueeTextures.add(uniform.value);textures.add(uniform.value);}}}});
 const projectionMaterials=new Set(owner.surfaces.map(surface=>surface.material)),selectedMeshMaterials=new Set();for(const item of owner.installations)item.actor.traverse(mesh=>{if(!mesh.isMesh)return;geometries.add(mesh.geometry);for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){materials.add(material);if(mesh.visible)selectedMeshMaterials.add(material);}});for(const material of projectionMaterials)materials.add(material);const medium=owner.medium;if(medium)textures.add(medium);
 for(const [kind,resources] of [['geometry',geometries],['material',materials],['texture',textures]])for(const resource of resources)resource.addEventListener('dispose',()=>events.push({kind,uuid:resource.uuid}));
 const first=asset.createInstance(),second=asset.createInstance(),invalid={};
 for(const [key,run] of [['unknownClip',()=>first.selectClip('missing-evidence-clip')],['nonfiniteSample',()=>first.sample(NaN)]]){try{run();invalid[key]=null;}catch(e){invalid[key]=e.message;}}
 first.selectClip('Dance_Loop');second.selectClip('Dance_Loop');first.sample(.25);second.sample(.5);
 const firstGeometry=[],secondGeometry=[],firstSkeleton=[],secondSkeleton=[];
 first.root.traverse(o=>{if(o.isMesh)firstGeometry.push(o.geometry.uuid);if(o.isSkinnedMesh)firstSkeleton.push(o.skeleton.uuid);});
 second.root.traverse(o=>{if(o.isMesh)secondGeometry.push(o.geometry.uuid);if(o.isSkinnedMesh)secondSkeleton.push(o.skeleton.uuid);});
 first.dispose();first.dispose();const disposedAfterFirst=events.length;
 second.sample(.75);second.root.updateMatrixWorld(true);let secondFinite=true;second.root.traverse(o=>{if(o.isSkinnedMesh){o.skeleton.update();secondFinite&&=Array.from(o.skeleton.boneMatrices).every(Number.isFinite);}});
 second.dispose();second.dispose();const disposedAfterInstances=events.length;
 owner.dispose();owner.dispose();let assetClosed=null;try{asset.createInstance();}catch(e){assetClosed=e.message;}
 const counts={};for(const e of events){const key=e.kind+':'+e.uuid;counts[key]=(counts[key]??0)+1;}
 return{invalid,sharedGeometry:JSON.stringify(firstGeometry)===JSON.stringify(secondGeometry),independentSkeletons:firstSkeleton.every(id=>!secondSkeleton.includes(id)),secondFinite,disposedAfterFirst,disposedAfterInstances,resources:{geometries:geometries.size,materials:materials.size,textures:textures.size},projectorResources:{owners:projectorOwnerCount,geometries:projectorGeometries.size,materials:projectorMaterials.size},marqueeResources:{owners:marqueeOwners.length,geometries:marqueeGeometries.size,materials:marqueeMaterials.size,textures:marqueeTextures.size},projectionResources:{materials:projectionMaterials.size,selectedMeshMaterials:selectedMeshMaterials.size,allSelectedMaterialsShared:[...selectedMeshMaterials].every(material=>projectionMaterials.has(material)),mediumTextures:medium?1:0},events,eachResourceDisposedOnce:Object.values(counts).every(n=>n===1)&&events.length===geometries.size+materials.size+textures.size,owner:owner.evidence(),groupChildren:owner.group.children.length,assetClosed};
}
async function pendingLoadDisposal(page){
 let readyRoute,releaseRoute;const received=new Promise(resolve=>{readyRoute=resolve;}),released=new Promise(resolve=>{releaseRoute=resolve;});
 const handler=async route=>{const response=await route.fetch();const bytes=await response.body();readyRoute({url:route.request().url(),bytes:bytes.length,sha256:sha(bytes),status:response.status()});await released;await route.fulfill({response,body:bytes});};
 await page.route('**/assets/avatars/jill-stage.glb',handler);
 try{
  await page.evaluate(()=>{
   const T=window.THREE,s=window.__skyriver.scene,events=[],restores=[];
   for(const [kind,type] of [['geometry',T.BufferGeometry],['material',T.Material],['texture',T.Texture],['skeleton',T.Skeleton]]){const original=type.prototype.dispose;type.prototype.dispose=function(...args){events.push({kind,uuid:this.uuid});return original.apply(this,args);};restores.push(()=>{type.prototype.dispose=original;});}
   const C=s.holograms.constructor;window.__cityPendingLoad={owner:new C(s.layout,s.atmosphere.fog.density),events,restore:()=>restores.forEach(fn=>fn())};
  });
  let timer,asset;try{asset=await Promise.race([received,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Pending asset request did not arrive.')),30000);})]);}finally{clearTimeout(timer);}
  const before=await page.evaluate(()=>{const p=window.__cityPendingLoad;p.owner.dispose();const firstDisposeEvents=p.events.length;p.owner.dispose();return{evidence:p.owner.evidence(),groupChildren:p.owner.group.children.length,firstDisposeEvents,repeatDisposeEvents:p.events.length,disposeEvents:p.events.slice()};});
  releaseRoute();
  const after=await page.evaluate(async()=>{const p=window.__cityPendingLoad;await p.owner.ready;const counts={};for(const e of p.events){const key=e.kind+':'+e.uuid;counts[key]=(counts[key]??0)+1;}return{evidence:p.owner.evidence(),groupChildren:p.owner.group.children.length,resourceResidue:{marquees:p.owner.marquees.length,surfaces:p.owner.surfaces.length,projectors:p.owner.projectors.length,medium:p.owner.medium!==null},disposeEvents:p.events.slice(),eachResourceDisposedOnce:Object.values(counts).every(n=>n===1)};});
  return{asset,before,after};
 }finally{releaseRoute();await page.unroute('**/assets/avatars/jill-stage.glb',handler);await page.evaluate(()=>{window.__cityPendingLoad?.restore();delete window.__cityPendingLoad;});}
}
function moreVisibleThanFigures(){
 const s=window.__skyriver.scene,k=window.__cityHologramEvidenceControl,T=window.THREE,c=s.camera,e=s.holograms.evidence(),centers=e.sites.map(site=>new T.Vector3(...site.bounds.center)),targets=[];
 targets.push(centers.reduce((sum,p)=>sum.add(p),new T.Vector3()).divideScalar(centers.length));
 for(let i=0;i<centers.length;i++)for(let j=i+1;j<centers.length;j++)targets.push(centers[i].clone().add(centers[j]).multiplyScalar(.5));
 const signRange=e.quality==='high'?2600:e.quality==='medium'?2100:1600,rigRange=e.quality==='high'?1800:e.quality==='medium'?1400:1000;
 const frustum=new T.Frustum(),matrix=new T.Matrix4();let best=null;
 for(const target of targets)for(const radius of [0,400,800,1200,1600,2000])for(const y of [-400,0,400,800,1200,1600])for(let angle=0;angle<8;angle++){
  c.position.set(target.x+Math.cos(angle*Math.PI/4)*radius,target.y+y,target.z+Math.sin(angle*Math.PI/4)*radius);if(c.position.distanceTo(target)<1)continue;c.lookAt(target);c.updateMatrixWorld(true);matrix.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse);frustum.setFromProjectionMatrix(matrix);
  let visible=0,rigs=0;for(let i=0;i<centers.length;i++){const distance=c.position.distanceTo(centers[i]);if(distance<=signRange&&frustum.intersectsSphere(new T.Sphere(centers[i],e.sites[i].bounds.radius))){visible++;if(distance<=rigRange)rigs++;}}
  if(rigs===0||visible<=Math.min(e.activeLimit,rigs))continue;
  const score=visible*100+Math.min(e.activeLimit,rigs)*10-rigs*.001;
  if(!best||score>best.score)best={score,visible,rigs,position:c.position.toArray(),target:target.toArray()};
 }
 if(!best)throw Error('No camera covers more signs than active figures.');
 c.position.fromArray(best.position);c.lookAt(...best.target);c.updateMatrixWorld(true);k.visible=true;k.timeS=12.5;k.render();
 return{candidate:best,evidence:s.holograms.evidence(),camera:{position:c.position.toArray(),quaternion:c.quaternion.toArray()},glError:s.renderer.getContext().getError()};
}
function summarize(row){
 const start=row.frames[0].startMs,end=row.frames.at(-1).endMs;
 row.cpu=quantiles(row.frames.map(f=>f.cpuMs));row.gpuTiming=quantiles(row.gpu.rows.filter(q=>!q.disjoint&&q.startMs>=start&&q.startMs<=end).map(q=>q.gpuMs));
 row.raf=quantiles(row.frames.slice(1).map((f,i)=>f.rafMs-row.frames[i].rafMs));row.draws=Math.max(...row.frames.map(f=>f.calls));return row;
}
function reportHtml(report,out){
 const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const f=x=>Number.isFinite(x)?x.toFixed(3):'—';
 const checks=report.checks.map(c=>`<tr><th>${esc(c.name)}</th><td>${c.pass?'PASS':'FAIL'}</td><td><pre>${esc(JSON.stringify(c.detail))}</pre></td></tr>`).join('');
 const pairs=report.tiers.map(t=>`<tr><th>${t.tier}</th><td>${f(t.performance?.offP95)}</td><td>${f(t.performance?.onP95)}</td><td>${f(t.performance?.deltaP95)}</td><td>${t.performance?.extraDraws??'—'}</td></tr>`).join('');
 const images=report.captures.map(c=>`<figure><a href="${esc(c.file)}"><img src="${esc(c.file)}" alt="${esc(c.name)}"></a><figcaption>${esc(c.name)}</figcaption></figure>`).join('');
 fs.writeFileSync(path.join(out,'report.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>City hologram evidence</title><style>body{background:#08111a;color:#d7e6ed;font:15px/1.5 system-ui;margin:24px;max-width:1400px}a{color:#79d9f3}table{border-collapse:collapse;width:100%}td,th{text-align:left;border-bottom:1px solid #345;padding:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}figure{display:inline-block;vertical-align:top;margin:12px 12px 12px 0;width:min(100%,620px)}img{width:100%}.scroll{overflow:auto}</style><h1>City hologram evidence</h1><p>Status: ${report.pass?'PASS':'FAIL'}. Mode: ${esc(report.options.mode)}. ${esc(report.method)}</p><p>Head: ${esc(report.head)}. Browser: ${esc(report.browser)}.</p><p>GPU times use milliseconds. On and off use the same fixed source tick, camera, normal tier settings, drawing buffer, rain, and bloom. The native RAF drives each real scene update. GPU queries cover the composer. CPU raw data measures scene update and submission. It does not measure the full game callback. Order is off, on, on, off.</p><div class="scroll"><table><tr><th>Tier</th><th>Off GPU p95</th><th>On GPU p95</th><th>Added GPU p95</th><th>Added draws</th></tr>${pairs}</table></div><p>The added GPU limit is 1.5 ms. The added draw limit is 32 on high and 28 on medium or low. Short host samples do not prove a sustained device budget. Separate route evidence measures the normal game loop.</p><h2>Checks</h2><table><tr><th>Check</th><th>Result</th><th>Evidence</th></tr>${checks}</table><h2>Frames</h2>${images}<h2>Errors</h2><pre>${esc(JSON.stringify(report.errors,null,2))}</pre><p><a href="evidence.json">Raw evidence</a></p></html>`);
}
async function main(){
 const opt=options(process.argv.slice(2));fs.mkdirSync(opt.out,{recursive:true});
 const report={startedAt:new Date().toISOString(),options:opt,head:cp.execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),host:cp.execFileSync('uptime',{encoding:'utf8'}).trim(),method:'Actual city placements, source-time replay, culling, stage coverage, and fixed near-view native GPU pairs.',tiers:[],captures:[],checks:[],errors:[],pass:false};
 const check=(name,pass,detail)=>{report.checks.push({name,pass:!!pass,detail});console.log(JSON.stringify({name,pass:!!pass}));};
 const save=()=>{fs.writeFileSync(path.join(opt.out,'evidence.json'),JSON.stringify(report,null,2)+'\n');reportHtml(report,opt.out);};
 const capture=async(page,name)=>{const file=name+'.png';await page.screenshot({path:path.join(opt.out,file)});report.captures.push({name,file});save();};
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});report.browser=browser.version();
  for(const tier of opt.tiers){
   const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1.25});
   try{
    const page=await context.newPage();page.on('pageerror',e=>report.errors.push(tier+': '+e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(tier+': '+m.text());});
    await page.addInitScript(()=>{window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
    const shim=localThree();report.shimSha256=sha(shim);await page.route('**/three/r170/three.min.js',r=>r.fulfill({status:200,contentType:'text/javascript',body:shim}));
    const target=new URL(opt.url);target.searchParams.set('tier',tier);target.searchParams.set('frametime','1');
    const response=await page.goto(target.href,{waitUntil:'load',timeout:120000}),html=await response.text();
    if(!html.includes('<title>Skyriver</title>'))throw Error('Server identity mismatch.');
    await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs!=null&&window.__skyriver.scene.holograms,null,{timeout:120000});
    let normalFlight=null;
    if(tier==='high'&&opt.mode!=='performance'&&opt.mode!=='diagnose'&&opt.mode!=='lifecycle'){
     await page.waitForFunction(()=>window.__skyriver.stats().tick>=60&&window.__skyriver.scene.holograms.evidence().activeRigCount>0,null,{polling:'raf',timeout:90000});
     normalFlight=await page.evaluate(inspect);await capture(page,'high-normal-flight-approach');
     check('high normal flight activates a figure',normalFlight.holograms.activeRigCount>0&&normalFlight.holograms.activeRigCount<=2,{tick:normalFlight.stats.tick,camera:normalFlight.camera,holograms:normalFlight.holograms});
    }
    await page.evaluate(installControl);
    const initial=await page.evaluate(inspect),sites=initial.holograms.sites;
    if(!Array.isArray(sites)||!sites.length)throw Error('No supported city hologram sites.');
    const row={tier,initial,normalFlight,visual:[],pairs:[],htmlSha256:sha(html)};report.tiers.push(row);
    row.assets=await page.evaluate(async()=>Promise.all([...document.scripts].filter(s=>s.src&&new URL(s.src).origin===location.origin).map(async s=>{const bytes=await(await fetch(s.src,{cache:'no-store'})).arrayBuffer(),hash=await crypto.subtle.digest('SHA-256',bytes);return{url:s.src,sha256:[...new Uint8Array(hash)].map(v=>v.toString(16).padStart(2,'0')).join('')};})));
    check(tier+' stage coverage',initial.composition.coverage.unregistered.length===0&&initial.composition.coverage.detached.length===0,initial.composition.coverage);
    check(tier+' mount renderer and physical support agree',initial.mountRenderBindings.length===sites.length&&initial.mountRenderBindings.every(row=>row.matches),initial.mountRenderBindings);
    check(tier+' real shader links',initial.glError===0&&initial.programs.every(p=>p.linked),{adapter:initial.adapter,programs:initial.programs});
    check(tier+' supported fixture margins',sites.every(site=>site.fixtures.length===7&&site.fixtures.every(f=>f.marginM>=1&&f.gapM>=-.001&&f.gapM<=.05)),sites.map(site=>({id:site.id,supportId:site.supportId,fixtures:site.fixtures})));
    check(tier+' three unique club identities',sites.length===3&&new Set(sites.map(site=>site.clubId)).size===3&&new Set(sites.map(site=>site.clubName)).size===3&&['AFTERHOURS','CIRCUIT','LOW ORBIT'].every(name=>sites.some(site=>site.clubName===name)),sites.map(site=>({id:site.id,clubId:site.clubId,clubName:site.clubName,outfitNodes:site.outfitNodes})));
    const wardrobeByName={'AFTERHOURS':['Stage_Outfit','Stage_Trim'],'CIRCUIT':['Club_Circuit_Outfit','Club_Circuit_Trim'],'LOW ORBIT':['Club_LowOrbit_Outfit','Club_LowOrbit_Trim']};
    check(tier+' distinct planned wardrobe pairs',new Set(sites.map(site=>site.outfitNodes.join(':'))).size===3&&sites.every(site=>JSON.stringify(site.outfitNodes)===JSON.stringify(wardrobeByName[site.clubName])),sites.map(site=>({club:site.clubName,outfitNodes:site.outfitNodes})));
    check(tier+' four selected meshes per club',initial.clubInstances.every(item=>item.selected.length===4&&item.selected.some(mesh=>mesh.name==='Stage_Skin')&&item.selected.some(mesh=>mesh.name==='Stage_Hair')&&sites.find(site=>site.id===item.siteId).outfitNodes.every(name=>item.selected.some(mesh=>mesh.name===name))&&item.selected.reduce((n,mesh)=>n+mesh.triangles,0)<=6800),initial.clubInstances);
    if(opt.mode==='lifecycle'){
     row.lifecycle=await page.evaluate(validateAndDispose);
     check(tier+' actual avatar validation',!!row.lifecycle.invalid.unknownClip&&!!row.lifecycle.invalid.nonfiniteSample,row.lifecycle.invalid);
     check(tier+' instance disposal preserves shared asset',row.lifecycle.sharedGeometry&&row.lifecycle.independentSkeletons&&row.lifecycle.secondFinite&&row.lifecycle.disposedAfterFirst===0&&row.lifecycle.disposedAfterInstances===0,row.lifecycle);
     check(tier+' owner disposal releases resources once',row.lifecycle.eachResourceDisposedOnce&&row.lifecycle.owner.status==='disposed'&&row.lifecycle.groupChildren===0&&!!row.lifecycle.assetClosed,row.lifecycle);
     check(tier+' per-site projector ownership',row.lifecycle.projectorResources.owners===row.initial.holograms.siteCount&&row.lifecycle.projectorResources.geometries>0&&row.lifecycle.projectorResources.materials>0,row.lifecycle.projectorResources);
     check(tier+' per-club marquee and shared projection disposal census',row.lifecycle.marqueeResources.owners===sites.length&&row.lifecycle.marqueeResources.geometries===sites.length*4&&row.lifecycle.marqueeResources.materials===sites.length*4&&row.lifecycle.marqueeResources.textures===sites.length&&row.lifecycle.projectionResources.materials===4&&row.lifecycle.projectionResources.selectedMeshMaterials===4&&row.lifecycle.projectionResources.allSelectedMaterialsShared&&row.lifecycle.projectionResources.mediumTextures===1,{marquees:row.lifecycle.marqueeResources,projection:row.lifecycle.projectionResources,resources:row.lifecycle.resources});
     row.pending=await pendingLoadDisposal(page);
     check(tier+' pending actual GLB disposal',row.pending.asset.status===200&&row.pending.asset.bytes>0&&row.pending.before.evidence.status==='disposed'&&row.pending.before.groupChildren===0&&row.pending.after.evidence.status==='disposed'&&row.pending.after.evidence.sharedAssetCount===0&&row.pending.after.groupChildren===0&&row.pending.after.disposeEvents.some(e=>e.kind==='geometry')&&row.pending.after.eachResourceDisposedOnce,row.pending);
     check(tier+' pending cancellation leaves no club resources',row.pending.before.firstDisposeEvents===row.pending.before.repeatDisposeEvents&&row.pending.after.resourceResidue.marquees===0&&row.pending.after.resourceResidue.surfaces===0&&row.pending.after.resourceResidue.projectors===0&&!row.pending.after.resourceResidue.medium,row.pending.after.resourceResidue);
     save();continue;
    }
    if(opt.mode==='diagnose'){
     await setView(page,sites[0]);await settle(page);row.marquee=await page.evaluate(diagnoseMarquee);await capture(page,tier+'-marquee-diagnostic');check(tier+' marquee-only pixels',row.marquee.pixels.amberPixels>=64,row.marquee);save();continue;
    }
    if(opt.mode!=='performance'){
     for(let index=0;index<sites.length;index++){
      await setView(page,sites[index]);const heldBefore=await page.evaluate(()=>window.__skyriver.scene.holograms.evidence());await settle(page);const view=await page.evaluate(inspect),difference=await pixels(page),marquee=await page.evaluate(diagnoseMarquee);
      check(tier+' held pose sampling site '+index,heldBefore.sites.every((s,i)=>s.poseSamples===view.holograms.sites[i].poseSamples),{before:heldBefore.sites.map(s=>s.poseSamples),after:view.holograms.sites.map(s=>s.poseSamples)});
      check(tier+' marquee-only pixels site '+index,marquee.pixels.amberPixels>=64&&marquee.errors.every(e=>e.error===0),{pixels:marquee.pixels,errors:marquee.errors});
      row.visual.push({siteIndex:index,site:sites[index],view,difference,marquee});
      check(tier+' near site '+index+' visible',view.holograms.activeCount>0&&difference.changedPixels>=64&&difference.extraDraws>0,difference);
      check(tier+' active figure cap site '+index,view.holograms.activeLimit===(tier==='high'?2:1)&&view.holograms.activeRigCount>0&&view.holograms.activeRigCount<=(tier==='high'?2:1),{activeLimit:view.holograms.activeLimit,activeRigCount:view.holograms.activeRigCount});
      const club=view.clubInstances.find(item=>item.siteId===sites[index].id);
      check(tier+' four actual visible meshes site '+index,club.drawn.length===4&&club.drawn.every(mesh=>view.sharedProjectionMaterialUuids.includes(mesh.materialUuid))&&club.drawnTriangles===view.holograms.sites[index].modelTriangles&&club.drawnTriangles<=6800,club);
      check(tier+' near site '+index+' draw limit',difference.extraDraws<=(tier==='high'?32:28),difference);
      await capture(page,tier+'-site-'+index+'-near');
     }
     if(tier==='high'){
      await setView(page,sites[0],.5);row.fault=await page.evaluate(diagnoseMarquee);check('high sign fault keeps visible text',row.fault.meshes.some(m=>m.material.uniforms.uSignAmount>0)&&row.fault.pixels.amberPixels>=64&&row.fault.errors.every(e=>e.error===0),{pixels:row.fault.pixels,amount:row.fault.meshes[0].material.uniforms.uSignAmount});await capture(page,'high-site-0-signal-fault');
     }
     await setView(page,sites[0],12.5);await settle(page);const first=await page.evaluate(inspect);
     await page.evaluate(()=>{const k=window.__cityHologramEvidenceControl;k.timeS=18.2;k.render();});const other=await page.evaluate(inspect);
     await page.evaluate(()=>{const k=window.__cityHologramEvidenceControl;k.timeS=12.5;k.render();});const restored=await page.evaluate(inspect);
     row.replay={first,other,restored,hashes:[pose(first),pose(other),pose(restored)]};
     check(tier+' reverse seek restores pose',pose(first)===pose(restored)&&pose(first)!==pose(other),row.replay.hashes);
     const hidden=await page.evaluate(()=>{const s=window.__skyriver.scene,k=window.__cityHologramEvidenceControl;s.camera.position.set(1000000,1000000,1000000);s.camera.lookAt(1000001,1000000,1000000);s.camera.updateMatrixWorld(true);k.render();return s.holograms.evidence();});
     await page.evaluate(()=>{const k=window.__cityHologramEvidenceControl;k.timeS=30;k.render();});const hiddenAfter=await page.evaluate(inspect);
     row.culling={hidden,hiddenAfter};
     check(tier+' distance culling',hidden.activeCount===0&&hiddenAfter.holograms.activeCount===0,{before:hidden,after:hiddenAfter.holograms});
     check(tier+' hidden pose sampling stops',hidden.sites.every((site,i)=>site.poseSamples===hiddenAfter.holograms.sites[i].poseSamples),{before:hidden.sites.map(s=>s.poseSamples),after:hiddenAfter.holograms.sites.map(s=>s.poseSamples)});
     await setView(page,sites[0],12.5);const afterCull=await page.evaluate(inspect);
     check(tier+' cull then reverse restores pose',pose(first)===pose(afterCull),{before:pose(first),after:pose(afterCull)});
     await page.evaluate(()=>{const c=window.__skyriver.scene.camera;c.lookAt(c.position.x,c.position.y+10000,c.position.z);c.updateMatrixWorld(true);window.__cityHologramEvidenceControl.render();});row.culling.frustum=await page.evaluate(inspect);
     check(tier+' frustum culling',row.culling.frustum.holograms.activeCount===0,row.culling.frustum.holograms);
     await setView(page,sites[0],12.5);await page.evaluate(site=>{const c=window.__skyriver.scene.camera,v=Array.isArray(site.viewPosition)?site.viewPosition:[site.viewPosition.x,site.viewPosition.y,site.viewPosition.z],t=Array.isArray(site.target)?site.target:[site.target.x,site.target.y,site.target.z];c.position.set(2*t[0]-v[0],v[1],2*t[2]-v[2]);c.lookAt(...t);c.updateMatrixWorld(true);window.__cityHologramEvidenceControl.render();},sites[0]);await settle(page);await capture(page,tier+'-site-0-reverse');
     await setView(page,sites[0],12.5);await page.setViewportSize({width:390,height:844});await settle(page);await capture(page,tier+'-site-0-mobile');await page.setViewportSize({width:1280,height:720});await settle(page);
     row.stress=await page.evaluate(moreVisibleThanFigures);row.stress.difference=await pixels(page);
     check(tier+' more visible signs than figures',row.stress.evidence.activeCount>row.stress.evidence.activeRigCount&&row.stress.evidence.activeRigCount>0&&row.stress.evidence.activeRigCount<=row.stress.evidence.activeLimit&&row.stress.glError===0,row.stress);
     check(tier+' wider view draw limit',row.stress.difference.extraDraws<=(tier==='high'?32:28),row.stress.difference);await capture(page,tier+'-more-signs-than-figures');
    }
    if(opt.mode!=='visual'){
     await page.evaluate(installGpuTimer);
     await setView(page,sites[0],12.5);
     for(const visible of [false,true,true,false]){const pair=summarize(await measure(page,visible,opt));row.pairs.push(pair);console.log(JSON.stringify({tier,visible,gpu:pair.gpuTiming,cpu:pair.cpu,draws:pair.draws}));save();}
     const on=row.pairs.filter(p=>p.visible),off=row.pairs.filter(p=>!p.visible),meanP95=arms=>arms.reduce((n,p)=>n+p.gpuTiming.p95,0)/arms.length;
     row.performance={onP95:meanP95(on),offP95:meanP95(off),deltaP95:meanP95(on)-meanP95(off),extraDraws:Math.max(...on.map(p=>p.draws))-Math.max(...off.map(p=>p.draws))};
     check(tier+' native GPU samples',row.pairs.every(p=>p.gpu.supported&&p.gpuTiming.count>=opt.samples-16&&p.glError===0&&p.frames.every(f=>f.glError===0&&f.priorError===0)),row.pairs.map(p=>({visible:p.visible,samples:p.gpuTiming.count,supported:p.gpu.supported,glError:p.glError,frameErrors:p.frames.filter(f=>f.glError!==0||f.priorError!==0).length})));
     const key=p=>JSON.stringify({camera:p.camera,buffer:p.settings.drawingBufferSize,rain:p.settings.rainStreaks,bloom:p.settings.bloomEnabled,tier:p.settings.tier});
     check(tier+' pair settings match',row.pairs.every(p=>key(p)===key(row.pairs[0])),row.pairs.map(p=>({visible:p.visible,camera:p.camera,buffer:p.settings.drawingBufferSize,rain:p.settings.rainStreaks,bloom:p.settings.bloomEnabled})));
     check(tier+' added GPU p95 below 1.5 ms',row.performance.deltaP95<1.5,row.performance);
     check(tier+' added draw limit',row.performance.extraDraws>0&&row.performance.extraDraws<=(tier==='high'?32:28),row.performance);
    }
    save();
   }finally{await context.close();}
  }
  const bundleHashes=[...new Set(report.tiers.flatMap(t=>t.assets.filter(a=>/\/assets\/index-/.test(a.url)).map(a=>a.sha256)))];check('served game bundle stayed fixed',bundleHashes.length===1,bundleHashes);
  report.pass=!report.errors.length&&report.checks.every(c=>c.pass);
 }catch(e){report.errors.push(e.stack);report.pass=false;}
 finally{if(browser)await browser.close();report.completedAt=new Date().toISOString();save();console.log(JSON.stringify({pass:report.pass,errors:report.errors,checks:report.checks.length}));if(!report.pass)process.exitCode=1;}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={options,quantiles};
