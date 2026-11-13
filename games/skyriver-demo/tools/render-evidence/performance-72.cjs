#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const project=path.resolve(__dirname,'../..'),root=path.resolve(project,'../..');
const {serveDist,localThree,installGpuTimer,quantiles,browserObservers}=require('./frametime.cjs');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
function inputDirectory(value, flag) {
  if (!value) throw Error('Pass ' + flag + ' with an existing directory.');
  if (!fs.existsSync(value) || !fs.statSync(value).isDirectory()) {
    throw Error(flag + ' must name an existing directory: ' + value);
  }
  return value;
}
function inputJson(file, flag) {
  if (!file) throw Error('Pass ' + flag + ' with a JSON file.');
  const bytes = fs.readFileSync(file);
  return { value: JSON.parse(bytes.toString('utf8')), sha256: sha(bytes) };
}
function cameraRecord(file) {
  const record = inputJson(file, '--camera-record');
  if (!record.value || !Array.isArray(record.value.runs)) {
    throw Error('The camera record must contain a runs array.');
  }
  const rows = record.value.runs.filter(row => row && row.tier === 'high');
  if (!rows.length) throw Error('The camera record must contain a High quality run.');
  const ticks = new Set();
  const finiteVector = (value, size) => Array.isArray(value) && value.length === size
    && value.every(number => typeof number === 'number' && Number.isFinite(number));
  const cameras = rows.map(row => {
    const camera = row.before?.camera;
    if (!Number.isSafeInteger(row.targetTick) || row.targetTick < 0 || ticks.has(row.targetTick)
      || !camera || !finiteVector(camera.position, 3) || !finiteVector(camera.quaternion, 4)
      || Math.abs(Math.hypot(...camera.quaternion) - 1) > 1e-5
      || typeof camera.fov !== 'number' || !Number.isFinite(camera.fov)
      || camera.fov <= 0 || camera.fov >= 180) {
      throw Error('Each High quality camera needs a unique tick, finite position, unit quaternion, and valid FOV.');
    }
    ticks.add(row.targetTick);
    return { targetTick: row.targetTick, before: { camera: {
      position: camera.position, quaternion: camera.quaternion, fov: camera.fov,
    } } };
  });
  return { cameras, sha256: record.sha256 };
}
function visualContract(file) {
  const record = inputJson(file, '--visual-contract'), c = record.value;
  const relativeLimit = value => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1;
  if (!c || c.version !== 1 || c.declaredBeforeCandidateReadback !== true
    || c.width !== 1600 || c.height !== 900
    || !relativeLimit(c.globalEnergyRelativeLimit) || !relativeLimit(c.normalizedHdrRmsLimit)
    || !relativeLimit(c.roiEnergyRelativeLimit) || !relativeLimit(c.haloMomentRelativeLimit)
    || typeof c.haloMomentAbsoluteAllowancePx !== 'number' || !Number.isFinite(c.haloMomentAbsoluteAllowancePx)
    || c.haloMomentAbsoluteAllowancePx < 0 || !Array.isArray(c.rois) || !c.rois.length) {
    throw Error('The visual contract needs version 1, the 1600 by 900 probe size, and finite positive limits.');
  }
  const names = new Set();
  for (const roi of c.rois) {
    const b = roi?.bounds;
    if (typeof roi?.name !== 'string' || !roi.name || names.has(roi.name)
      || !Array.isArray(b) || b.length !== 4 || !b.every(Number.isSafeInteger)
      || b[0] < 0 || b[1] < 0 || b[2] > c.width || b[3] > c.height || b[2] <= b[0] || b[3] <= b[1]) {
      throw Error('Each visual ROI needs a unique name and integer bounds inside the probe.');
    }
    names.add(roi.name);
  }
  return { contract: c, sha256: record.sha256 };
}
function options(argv) {
  const o = { mode: 'bloom', out: path.join(root, '.plans/skyriver-72fps-improvements/verification'),
    candidateDir: path.join(project, 'dist'), candidateSource: path.join(project, 'src'), samples: 240 };
  const keys = { '--mode': 'mode', '--out': 'out', '--baseline-dir': 'baselineDir',
    '--candidate-dir': 'candidateDir', '--baseline-source': 'baselineSource', '--candidate-source': 'candidateSource',
    '--samples': 'samples', '--variants': 'variants', '--camera-record': 'cameraRecord', '--visual-contract': 'visualContract' };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i], v = argv[i + 1];
    if (v === undefined) throw Error('Missing value for ' + k);
    if (!Object.hasOwn(keys, k)) throw Error('Unknown option ' + k);
    o[keys[k]] = k === '--samples' ? Number(v) : k === '--variants' ? JSON.parse(v)
      : k === '--mode' ? v : path.resolve(v);
  }
  if (!['traffic', 'bloom', 'normal'].includes(o.mode)) throw Error('Unknown mode.');
  if (!Number.isInteger(o.samples) || o.samples < 180 || o.samples > 1000) throw Error('Samples must be 180 to 1000.');
  if (o.variants !== undefined) {
    if (!['bloom', 'normal'].includes(o.mode)) throw Error('Variants apply only to bloom and normal modes.');
    if (!Array.isArray(o.variants) || !o.variants.length) throw Error('Variants must be a nonempty array.');
    const field = o.mode === 'normal' ? 'dir' : 'source', names = new Set();
    o.variants = o.variants.map(v => {
      if (!v || typeof v !== 'object' || typeof v.name !== 'string' || !/^[-\w]+$/.test(v.name)
        || typeof v[field] !== 'string' || !v[field]) throw Error('Each variant needs a name and ' + field + '.');
      if (o.mode === 'bloom' && (v.name === 'baseline' || names.has(v.name))) {
        throw Error('Bloom variant names must be unique and cannot be baseline.');
      }
      names.add(v.name);
      return { name: v.name, [field]: inputDirectory(path.resolve(v[field]), '--variants ' + field) };
    });
  }
  if (o.mode === 'bloom' || (o.mode === 'normal' && !o.variants)) {
    inputDirectory(o.baselineDir, '--baseline-dir');
  }
  if (o.mode === 'normal' && !o.variants) {
    inputDirectory(o.candidateDir, '--candidate-dir');
  }
  if (o.mode === 'traffic') {
    inputDirectory(o.baselineSource, '--baseline-source');
    inputDirectory(o.candidateSource, '--candidate-source');
  }
  if (o.mode === 'bloom' && !o.variants) inputDirectory(o.candidateSource, '--candidate-source');
  if (o.mode === 'bloom') {
    const record = cameraRecord(o.cameraRecord);
    o.cameras = record.cameras;
    o.cameraRecordSha256 = record.sha256;
  }
  if (o.mode === 'bloom') {
    const record = visualContract(o.visualContract);
    o.contract = record.contract;
    o.visualContractSha256 = record.sha256;
  }
  return o;
}
function write(o,r){fs.mkdirSync(o.out,{recursive:true});fs.writeFileSync(path.join(o.out,'evidence.json'),JSON.stringify(r,null,2)+'\n');const e=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));fs.writeFileSync(path.join(o.out,'report.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>72fps verification</title><style>:root{color-scheme:dark}body{background:#08131f;color:#d8e8ed;max-width:1300px;margin:auto;padding:26px;font:15px/1.55 system-ui}a,h1,h2{color:#77cce4}pre{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%}td,th{padding:8px;border-bottom:1px solid #344a59;text-align:left}table{border-collapse:collapse;width:100%}</style><h1>72fps verification</h1><p>Status: ${r.pass?'PASS':'INCOMPLETE / FAIL'}. Native headless GPU work time does not prove delivered72Hz presentation.</p><table><tr><th>Check</th><th>Result</th><th>Details</th></tr>${r.checks.map(c=>`<tr><th>${e(c.name)}</th><td>${c.pass?'PASS':'FAIL'}</td><td><pre>${e(JSON.stringify(c.detail))}</pre></td></tr>`).join('')}</table><h2>City frames</h2>${r.images.map(i=>`<figure><a href="${e(i)}"><img src="${e(i)}"></a><figcaption>${e(i)}</figcaption></figure>`).join('')}<h2>Errors</h2><pre>${e(JSON.stringify(r.errors,null,2))}</pre><p><a href="evidence.json">Raw record</a></p></html>`);}
function fixedSetup(){const a=window.__skyriver;a.suspend();const state=a.renderState(),tick=state.current.tick,alpha=state.alpha;window.__performance72={tick,alpha,projection:structuredClone(state.current),render(){a.scene.update(this.tick,this.projection,this.alpha);}};return{tick,stats:a.stats(),settings:a.scene.renderSettings(),gl:a.scene.glDiagnostics()};}
async function frames(page,count){await page.evaluate(count=>new Promise(resolve=>{let n=0;const f=()=>{window.__performance72.render();if(++n>=count)resolve();else requestAnimationFrame(f);};requestAnimationFrame(f);}),count);}
async function sample(page,count){return page.evaluate(async count=>{const s=window.__skyriver.scene,gl=s.renderer.getContext(),k=window.__performance72;window.__frameGpu.clear();const cpu=[];const start=performance.now();for(let i=0;i<count;i++)await new Promise(resolve=>requestAnimationFrame(()=>{const t=performance.now();k.render();cpu.push(performance.now()-t);resolve();}));const end=performance.now();for(let i=0;i<8;i++)await new Promise(resolve=>requestAnimationFrame(()=>{k.render();resolve();}));return{start,end,cpu,gpu:window.__frameGpu.read(),settings:s.renderSettings(),bloom:s.bloomEvidence(),calls:s.debug().calls,glError:gl.getError()};},count);}
function hdrPattern(){const T=window.THREE,s=window.__skyriver.scene,r=s.renderer,w=1600,h=900,C=s.bloom3Pass.constructor;if(!r.getContext().getExtension('EXT_float_blend'))throw Error('Float blending is required for the HDR fidelity check.');const target=new T.WebGLRenderTarget(w,h,{type:T.FloatType,depthBuffer:false}),scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,0,1),geometry=new T.PlaneGeometry(2,2),material=new T.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'precision highp float;void main(){vec2 p=gl_FragCoord.xy;vec3 c=vec3(.01,.015,.025);if(p.x>200.&&p.x<500.&&p.y>450.&&p.y<470.)c+=vec3(8.,1.,.3);if(p.x>1000.&&p.x<1003.&&p.y>100.&&p.y<700.)c+=vec3(.2,4.,12.);if(length(p-vec2(850.,450.))<2.)c+=vec3(20.);if(p.x>700.&&p.x<950.&&p.y>680.&&p.y<740.)c+=vec3(5.,1.,6.);if(p.x>250.&&p.x<680.&&p.y>230.&&p.y<234.)c+=vec3(5.,2.,.1);gl_FragColor=vec4(c,1.);}'});scene.add(new T.Mesh(geometry,material));const pass=new C(new T.Vector2(w,h),.85,.45,1.2);pass.smoothWidth=.2;pass.setAnamorphic(true);const prior=r.getRenderTarget(),draw=strength=>{pass.strength=strength;r.setRenderTarget(target);r.clear();r.render(scene,camera);pass.render(r,null,target);const a=new Float32Array(w*h*4);r.readRenderTargetPixels(target,0,0,w,h,a);const bytes=new Uint8Array(a.buffer);let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);};try{return{width:w,height:h,on:draw(.85),off:draw(0),glError:r.getContext().getError()};}finally{r.setRenderTarget(prior);pass.dispose();target.dispose();geometry.dispose();material.dispose();}}
function compareHdr(a,b){if(a.length!==b.length)throw Error('HDR buffer size changed.');let energyA=0,energyB=0,err=0,square=0,referenceSquare=0,max=0;for(let i=0;i<a.length;i+=4)for(let c=0;c<3;c++){const x=a[i+c],y=b[i+c],d=Math.abs(x-y);if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Non-finite HDR output.');energyA+=x;energyB+=y;err+=d;square+=d*d;referenceSquare+=x*x;max=Math.max(max,d);}return{relativeEnergyChange:Math.abs(energyB-energyA)/Math.max(1e-12,energyA),normalizedRmse:Math.sqrt(square/Math.max(1e-12,referenceSquare)),relativeL1:err/Math.max(1e-12,energyA),maxAbs:max,energyA,energyB};}
async function main(){const o=options(process.argv.slice(2));fs.mkdirSync(o.out,{recursive:true});const r={startedAt:new Date().toISOString(),harnessSha256:sha(fs.readFileSync(__filename)),options:o,method:'Real archived/current traffic and native WebGL rendering. The headless clock does not prove delivered72Hz.',checks:[],errors:[],images:[],pass:false};const check=(name,pass,detail)=>{r.checks.push({name,pass:!!pass,detail});console.log(JSON.stringify({name,pass:!!pass}));};try{if(o.mode==='traffic')await runTraffic(o,r,check);else if(o.mode==='bloom')await isolatedBloom(o,r,check);else await normalRoute(o,r,check);r.pass=r.errors.length===0&&r.checks.every(c=>c.pass);}catch(e){r.errors.push(e.stack);}finally{r.completedAt=new Date().toISOString();write(o,r);}console.log(JSON.stringify({pass:r.pass,checks:r.checks.length,errors:r.errors}));if(!r.pass)process.exitCode=1;}
if(require.main===module){if(process.argv.includes('--help'))console.log(usage());else main();}module.exports={compareHdr,compareRois,options,directoryContent,bloomTimingSummary};
function compareRois(a,b,off,contract){const w=contract.width;const result=[];for(const roi of contract.rois){const metric=pixels=>{let energy=0,x=0,y=0,xx=0,yy=0;for(let py=roi.bounds[1];py<roi.bounds[3];py++)for(let px=roi.bounds[0];px<roi.bounds[2];px++){const i=(py*w+px)*4;let weight=0;for(let c=0;c<3;c++)weight+=Math.max(0,pixels[i+c]-off[i+c]);energy+=weight;x+=px*weight;y+=py*weight;xx+=px*px*weight;yy+=py*py*weight;}const cx=x/Math.max(energy,1e-12),cy=y/Math.max(energy,1e-12);return{energy,centroid:[cx,cy],width:[Math.sqrt(Math.max(0,xx/Math.max(energy,1e-12)-cx*cx)),Math.sqrt(Math.max(0,yy/Math.max(energy,1e-12)-cy*cy))]};};const baseline=metric(a),candidate=metric(b),energyChange=Math.abs(candidate.energy-baseline.energy)/Math.max(1e-12,baseline.energy);const widthChange=candidate.width.map((value,i)=>Math.abs(value-baseline.width[i]));const widthsPass=widthChange.every((delta,i)=>delta<=Math.max(contract.haloMomentAbsoluteAllowancePx,baseline.width[i]*contract.haloMomentRelativeLimit));result.push({name:roi.name,baseline,candidate,energyChange,widthChange,pass:baseline.energy>1&&energyChange<=contract.roiEnergyRelativeLimit&&widthsPass});}return result;}
async function bloomBundle(source,label){const esbuild=require(path.join(project,'node_modules/esbuild')),THREE=require(path.join(project,'node_modules/three'));const globalSource=Object.keys(THREE).filter(name=>/^[A-Za-z_$][\w$]*$/.test(name)&&name!=='default').map(name=>`export const ${name}=window.THREE.${name};`).join('\n');const file=path.resolve(source,'render/threeMipBloom.ts');if(!fs.existsSync(file))throw Error('Missing bloom source '+file);const result=await esbuild.build({stdin:{contents:`import {SkyriverThreeMipBloomPass} from ${JSON.stringify(file)};window.__performance72Classes??={};window.__performance72Classes[${JSON.stringify(label)}]=SkyriverThreeMipBloomPass;`,resolveDir:project,loader:'ts'},bundle:true,format:'iife',platform:'browser',target:'es2022',nodePaths:[path.join(project,'node_modules')],write:false,logLevel:'silent',plugins:[{name:'real-window-three',setup(build){build.onResolve({filter:/^three$/},()=>({path:'three',namespace:'real-window-three'}));build.onLoad({filter:/.*/,namespace:'real-window-three'},()=>({contents:globalSource,loader:'js'}));}}]});return{code:result.outputFiles[0].text,sourceSha256:sha(fs.readFileSync(file)),bundleSha256:sha(result.outputFiles[0].text)};}
function directoryContent(directory) {
  const files = [];
  const visit = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) {
        const bytes = fs.readFileSync(file);
        files.push({ path: path.relative(directory, file).split(path.sep).join('/'),
          bytes: bytes.length, sha256: sha(bytes) });
      } else throw Error('Build content must contain regular files and directories: ' + file);
    }
  };
  visit(directory);
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  if (!files.some(file => file.path === 'index.html')) throw Error('The browser build needs index.html.');
  return { directory, sha256: sha(JSON.stringify(files)), files };
}
function bloomTimingSummary(arms, name) {
  const baseline = arms.filter(arm => arm.name === 'baseline');
  const candidate = arms.filter(arm => arm.name === name);
  const samples = arm => arm.gpu.rows.filter(query => !query.disjoint
    && query.startMs >= arm.start && query.startMs <= arm.end).map(query => query.gpuMs);
  const pooled = { baseline: quantiles(baseline.flatMap(samples)), candidate: quantiles(candidate.flatMap(samples)) };
  const baselineP95s = baseline.map(arm => quantiles(samples(arm)).p95);
  const baselineSpreadMs = Math.max(...baselineP95s) - Math.min(...baselineP95s);
  const deltaP95 = pooled.candidate.p95 - pooled.baseline.p95;
  return { pooled, baselineSpreadMs, deltaP95, noiseQualifiedGain: deltaP95 < -baselineSpreadMs };
}
function activateBloom(name){const s=window.__skyriver.scene,k=window.__performance72,p=k.passes[name];s.bloom3Pass=p;s.composer.passes[k.bloomIndex]=p;k.render();return{settings:s.renderSettings(),bloom:s.bloomEvidence()};}
async function isolatedBloom(o,r,check){
 r.baselineArtifact=directoryContent(o.baselineDir);
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),server=await serveDist(o.baselineDir);let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1.25}),page=await context.newPage();
  page.on('pageerror',e=>r.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());});
  await page.addInitScript(()=>{window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
  await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:localThree()}));
  const response=await page.goto(server.url+'?tier=high&frametime=1',{waitUntil:'load',timeout:120000});
  r.baselineServedHtmlSha256=sha(await response.body());
  check('baseline served HTML matches content receipt',r.baselineServedHtmlSha256===r.baselineArtifact.files.find(file=>file.path==='index.html').sha256,{servedHtmlSha256:r.baselineServedHtmlSha256,artifactSha256:r.baselineArtifact.sha256});
  await page.waitForFunction(()=>window.__skyriver?.stats().tick>=720,null,{polling:'raf',timeout:120000});
  r.boot=await page.evaluate(fixedSetup);r.frozenState=await page.evaluate(()=>({tick:window.__performance72.tick,alpha:window.__performance72.alpha,projection:window.__performance72.projection,camera:{position:window.__skyriver.scene.camera.position.toArray(),quaternion:window.__skyriver.scene.camera.quaternion.toArray()}}));
  await page.evaluate(()=>{const s=window.__skyriver.scene,k=window.__performance72;k.passes={baseline:s.bloom3Pass};k.bloomIndex=s.composer.passes.indexOf(s.bloom3Pass);});
  r.variants=[];
  for(const variant of o.variants??[{name:'candidate',source:o.candidateSource}]){
   const bundle=await bloomBundle(variant.source,variant.name);await page.addScriptTag({content:bundle.code});
   await page.evaluate(async name=>{const s=window.__skyriver.scene,k=window.__performance72,b=k.passes.baseline,C=window.__performance72Classes[name],p=new C(b.resolution.clone(),b.strength,b.radius,b.threshold);p.smoothWidth=b.smoothWidth;p.setAnamorphic(b.isAnamorphic());k.passes[name]=p;await p.preparePrograms(s.renderer,s.composer.readBuffer);},variant.name);
   r.variants.push({...variant,sourceSha256:bundle.sourceSha256,bundleSha256:bundle.bundleSha256,arms:[]});
  }
  await page.evaluate(installGpuTimer);
  for(const v of r.variants){
   for(const arm of Array.from({length:3},()=>['baseline',v.name,v.name,'baseline']).flat()){
    const state=await page.evaluate(activateBloom,arm);await frames(page,60);const timed=await sample(page,o.samples),gpuSummary=quantiles(timed.gpu.rows.filter(q=>!q.disjoint&&q.startMs>=timed.start&&q.startMs<=timed.end).map(q=>q.gpuMs));
    v.arms.push({name:arm,state,...timed,gpuSummary,cpuSummary:quantiles(timed.cpu)});check(v.name+' measured arm '+v.arms.length,gpuSummary.count>=o.samples-10&&timed.glError===0&&timed.settings.drawingBufferSize.join(',')==='1600,900'&&timed.settings.rainStreaks,{arm,gpu:gpuSummary,calls:timed.calls});write(o,r);
   }
   Object.assign(v,bloomTimingSummary(v.arms,v.name));
   check(v.name+' GPU gain exceeds baseline spread',v.noiseQualifiedGain,{deltaP95:v.deltaP95,baselineSpreadMs:v.baselineSpreadMs,pooled:v.pooled});
   check(v.name+' fixed view 72fps GPU budget',v.pooled.candidate.p95<=1000/72&&v.pooled.candidate.p99<=1000/72,v.pooled);write(o,r);
  }
  const baselineAfter=directoryContent(o.baselineDir);
  check('baseline content stayed fixed',baselineAfter.sha256===r.baselineArtifact.sha256,{before:r.baselineArtifact.sha256,after:baselineAfter.sha256});
  r.timingCompletedBeforeReadbacks=true;
  const captureHdr=async name=>{await page.evaluate(activateBloom,name);const h=await page.evaluate(hdrPattern),on=Buffer.from(h.on,'base64'),off=Buffer.from(h.off,'base64');fs.writeFileSync(path.join(o.out,name+'-hdr-on.f32.gz'),zlib.gzipSync(on));fs.writeFileSync(path.join(o.out,name+'-hdr-off.f32.gz'),zlib.gzipSync(off));check(name+' native HDR shader and framebuffer',h.glError===0,{on:sha(on),off:sha(off),glError:h.glError});return{on:new Float32Array(on.buffer,on.byteOffset,on.length/4),off:new Float32Array(off.buffer,off.byteOffset,off.length/4)};};
  const baselineHdr=await captureHdr('baseline'),contract=o.contract;r.visualContractSha256=o.visualContractSha256;
  const cameras=o.cameras;
  for(const v of r.variants){
   const candidateHdr=await captureHdr(v.name),fidelity=compareHdr(baselineHdr.on,candidateHdr.on),rois=compareRois(baselineHdr.on,candidateHdr.on,baselineHdr.off,contract),negative=compareHdr(baselineHdr.on,baselineHdr.off);v.fidelity={fidelity,rois,negative};
   check(v.name+' global HDR fidelity',fidelity.relativeEnergyChange<=o.contract.globalEnergyRelativeLimit&&fidelity.normalizedRmse<=o.contract.normalizedHdrRmsLimit,fidelity);for(const roi of rois)check(v.name+' small-emitter '+roi.name,roi.pass,roi);check(v.name+' negative control fails fidelity',negative.normalizedRmse>o.contract.normalizedHdrRmsLimit,negative);
   for(const saved of cameras){
    await page.evaluate(camera=>{const s=window.__skyriver.scene,c=s.camera;c.position.fromArray(camera.position);c.quaternion.fromArray(camera.quaternion);c.fov=camera.fov;c.updateProjectionMatrix();c.updateMatrixWorld(true);s.resetVolumeHistory('explicit');},saved.before.camera);
    for(const arm of ['baseline',v.name]){await page.evaluate(activateBloom,arm);await frames(page,20);const image=v.name+'-'+arm+'-camera-'+saved.targetTick+'.png';await page.screenshot({path:path.join(o.out,image)});r.images.push(image);}
   }
   write(o,r);
  }
  await page.evaluate(()=>{const k=window.__performance72;for(const[name,p]of Object.entries(k.passes))if(name!=='baseline')p.dispose();});
 }finally{await browser?.close();await server.close();}
}
function trafficEntry(source){return `
import {createHash} from 'node:crypto';
import {PerspectiveCamera} from 'three';
import {createSkyriverTraffic,TRAFFIC_QUALITY_TIERS} from ${JSON.stringify(path.join(source,'render/traffic.ts'))};
import {TRAFFIC_WEB_SOURCE_COUNT} from ${JSON.stringify(path.join(source,'render/trafficWebs.ts'))};
import {createTrafficForecast,newTrafficForecastSample} from ${JSON.stringify(path.join(source,'world/trafficForecast.ts'))};
import {idlePlayerEvasion} from ${JSON.stringify(path.join(source,'sim/playerEvasion.ts'))};
import {createSkyriverSimConfig,createInitialState,advanceState} from ${JSON.stringify(path.join(source,'sim/systems.ts'))};
import {createEvasionEvidenceForecast} from ${JSON.stringify(path.join(source,'sim/evasionEvidence.ts'))};
import {SKYRIVER_NEUTRAL_INPUT} from ${JSON.stringify(path.join(source,'sim/input.ts'))};
const hash=x=>createHash('sha256').update(x).digest('hex');
function digestTraffic(traffic){const rows=[];for(const object of traffic.objects){const g=object.geometry;if(!g)continue;const count=object.isInstancedMesh?object.count:g.instanceCount,attrs={};for(const[name,a]of Object.entries(g.attributes)){if(!a.isInstancedBufferAttribute&&!name.startsWith('aTwin'))continue;const n=Math.min(a.array.length,Math.ceil(count/(a.meshPerAttribute||1))*a.itemSize);attrs[name]=hash(Buffer.from(a.array.buffer,a.array.byteOffset,n*a.array.BYTES_PER_ELEMENT));}const m=object.instanceMatrix,c=object.instanceColor;rows.push({name:object.name,count,attrs,matrix:m?hash(Buffer.from(m.array.buffer,m.array.byteOffset,object.count*16*m.array.BYTES_PER_ELEMENT)):null,color:c?hash(Buffer.from(c.array.buffer,c.array.byteOffset,object.count*3*c.array.BYTES_PER_ELEMENT)):null});}return rows;}
export function runTrace(timeOffset=0,canonical=true,accepted=false){const traffic=createSkyriverTraffic({seed:424242,quality:TRAFFIC_QUALITY_TIERS.high,maxCarCount:2400,maxThrusterBudget:2400,maxImpostors:TRAFFIC_QUALITY_TIERS.high.impostors,cityWebCount:TRAFFIC_WEB_SOURCE_COUNT}),forecast=createTrafficForecast(424242),sample=newTrafficForecastSample(),view=new PerspectiveCamera(68,16/9,1,14000),trace=[],idle=idlePlayerEvasion();let acceptedStates=null,acceptedForecast=null;if(accepted){const config=createSkyriverSimConfig(424242,'autopilot');acceptedForecast=createEvasionEvidenceForecast(config,'head-on');const run={...config,trafficForecast:acceptedForecast};acceptedStates=[createInitialState(run)];for(let i=0;i<140;i++)acceptedStates.push(advanceState(acceptedStates.at(-1),[SKYRIVER_NEUTRAL_INPUT],run));}let maxResponse=0,drawn=0,acceptedFrames=0;
try{for(let i=0;i<(accepted?96:64);i++){const t=(accepted?(i+30)/30:24+(i<48?i/60:(95-i)/60))+timeOffset;if(i===16)traffic.setQuality(TRAFFIC_QUALITY_TIERS.low);if(i===28)traffic.setQuality(TRAFFIC_QUALITY_TIERS.medium);if(i===40)traffic.setQuality(TRAFFIC_QUALITY_TIERS.high);forecast.sample(100,t,sample);let player={x:sample.x+25,y:sample.y,z:sample.z},velocity={x:sample.vx,y:sample.vy,z:sample.vz},evasion=canonical?idle:null,liveForecast=forecast;if(accepted){const state=acceptedStates[i+30],previous=acceptedStates[i+29];player=state.flight;velocity={x:(player.x-previous.flight.x)*30,y:(player.y-previous.flight.y)*30,z:(player.z-previous.flight.z)*30};evasion=state.evasion;liveForecast=acceptedForecast;if(evasion.phase!=='idle')acceptedFrames++;if(i>80){evasion=null;liveForecast=forecast;}}const yaw=Math.atan2(velocity.x,velocity.z)/(2*Math.PI);traffic.setAnchor(player.x,player.y,player.z,yaw,Math.hypot(velocity.x,velocity.y,velocity.z));traffic.setPlayerMotion({timeS:t,position:player,velocity,radiusM:14});traffic.setEvasion(evasion,evasion?liveForecast:undefined,evasion?t:undefined);view.position.set(player.x+Math.sin(i*.13)*120,player.y+20,player.z+150);view.lookAt(player.x,player.y,player.z);if(i>=54)view.rotation.y+=Math.PI;view.updateProjectionMatrix();view.updateMatrixWorld(true);traffic.setPixelAngle(2/(view.projectionMatrix.elements[5]*900),2/(view.projectionMatrix.elements[5]*720));if(i>=8)traffic.setCameraFrame(view.matrixWorldInverse.elements,view.near,view.projectionMatrix.elements);traffic.update({tick:Math.floor(t*30),alpha:t*30-Math.floor(t*30)},view.position);const stats=traffic.interactionStats();maxResponse=Math.max(maxResponse,stats.activeResponses);if(i%3===0){view.rotation.y+=.7;view.updateMatrixWorld(true);traffic.setCameraFrame(view.matrixWorldInverse.elements,view.near+.5,view.projectionMatrix.elements);traffic.setPixelAngle(.001,.001);}const evidence=[];for(let id=0;id<2400;id++){const c=traffic.carEvidence(id);if(!c)continue;if(c.drawn)drawn++;const again=traffic.carEvidence(id);if(JSON.stringify(c)!==JSON.stringify(again))throw Error('Repeated evidence read changed '+id);evidence.push(c);}trace.push({timeS:t,buffers:digestTraffic(traffic),cars:hash(JSON.stringify(evidence)),stats:traffic.stats(),interaction:traffic.interactionStats(),passBy:traffic.nearestPassBy()});}return{trace,maxResponse,drawn,acceptedFrames,canonical,webCount:TRAFFIC_WEB_SOURCE_COUNT};}finally{traffic.dispose();}}
`;}
async function runTraffic(o,r,check){const esbuild=require(path.join(project,'node_modules/esbuild'));const load=async source=>{const b=await esbuild.build({stdin:{contents:trafficEntry(source),resolveDir:project,sourcefile:'performance72-oracle.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',target:'node22',nodePaths:[path.join(project,'node_modules')],write:false,logLevel:'silent'});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));};const baseline=await load(o.baselineSource),candidate=await load(o.candidateSource);r.traffic={cases:[]};for(const [canonical,accepted]of [[false,false],[true,false],[true,true]]){const before=baseline.runTrace(0,canonical,accepted),after=candidate.runTrace(0,canonical,accepted),same=JSON.stringify(before.trace)===JSON.stringify(after.trace);const first=before.trace.findIndex((row,i)=>JSON.stringify(row)!==JSON.stringify(after.trace[i]));r.traffic.cases.push({canonical,accepted,equal:same,baselineHash:sha(JSON.stringify(before.trace)),candidateHash:sha(JSON.stringify(after.trace)),firstMismatch:first,baseline:before,candidate:after});check('exact real traffic buffers, diagnostics and poses: canonical='+canonical+',accepted='+accepted,same,{firstMismatch:first,frames:before.trace.length,drawn:before.drawn,responses:before.maxResponse});if(accepted)check('accepted real evasion window is exercised',before.acceptedFrames>0&&after.acceptedFrames===before.acceptedFrames,{baseline:before.acceptedFrames,candidate:after.acceptedFrames});write(o,r);}const positive=baseline.runTrace(0,true),negative=baseline.runTrace(1/60,true);check('traffic oracle detects a real source-time change',sha(JSON.stringify(positive.trace))!==sha(JSON.stringify(negative.trace)),{positive:sha(JSON.stringify(positive.trace)),negative:sha(JSON.stringify(negative.trace))});}

async function normalRoute(o,r,check){
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');let browser;
 const builds=o.variants??[{name:'baseline',dir:o.baselineDir},{name:'candidate',dir:o.candidateDir}];
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  r.normalRuns=[];
  for(const build of builds){
   const server=await serveDist(path.resolve(build.dir)),context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1.25});
   try{
    const page=await context.newPage();page.on('pageerror',e=>r.errors.push(build.name+': '+e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(build.name+': '+m.text());});
    await page.addInitScript(browserObservers);
    await page.addInitScript(()=>{window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
    await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:localThree()}));
    await page.goto(server.url+'?tier=high&frametime=1',{waitUntil:'load',timeout:120000});
    await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs!=null,null,{timeout:120000});
    await page.evaluate(installGpuTimer);
    const row={...build,boot:await page.evaluate(()=>{const a=window.__skyriver;return{stats:a.stats(),gl:a.scene.glDiagnostics(),settings:a.scene.renderSettings()};}),windows:[]};r.normalRuns.push(row);
    check(build.name+' native High adapter',/Apple M5 Max/.test(row.boot.gl.renderer)&&row.boot.settings.tier==='high'&&row.boot.settings.drawingBufferSize.join(',')==='1600,900'&&row.boot.settings.rainStreaks,row.boot);
    for(const target of [246,720,1200]){
     await page.waitForFunction(end=>window.__skyriver.stats().tick>=end,target+45,{polling:'raf',timeout:120000});
     const record=await page.evaluate(({start,end})=>{const a=window.__skyriver,frames=a.timeline.read().frames.filter(f=>f.tick>=start&&f.tick<end);const first=frames[0]?.startMs??Infinity,last=frames.at(-1)?.endMs??-Infinity;return{frames,gpu:window.__frameGpu.read().rows.filter(q=>!q.disjoint&&q.startMs>=first&&q.startMs<=last),settings:a.scene.renderSettings(),stats:a.stats(),camera:{position:a.scene.camera.position.toArray(),quaternion:a.scene.camera.quaternion.toArray()},flight:a.renderState().current.flight};},{start:target-45,end:target+45});
     const metrics={};for(const key of ['totalCpuMs','trafficListenerCostMs','scenePreparationCostMs','composerCostMs','rafIntervalMs'])metrics[key]=quantiles(record.frames.map(f=>f[key]));
     metrics.gpuMs=quantiles(record.gpu.map(q=>q.gpuMs));
     const phases=[...new Set(record.frames.flatMap(f=>Object.keys(f.phaseCosts)))];metrics.phaseCosts=Object.fromEntries(phases.map(name=>[name,quantiles(record.frames.map(f=>f.phaseCosts[name]??0))]));
     row.windows.push({target,startTick:target-45,endTick:target+45,...record,metrics});
     check(build.name+' actual moving route '+target,record.frames.length>=90&&record.gpu.length>=90&&record.frames.every(f=>f.tier==='high')&&record.settings.drawingBufferSize.join(',')==='1600,900'&&record.settings.rainStreaks,{samples:record.frames.length,gpuSamples:record.gpu.length,metrics});
     check(build.name+' moving route GPU budget '+target,metrics.gpuMs.p95<=1000/72&&metrics.gpuMs.p99<=1000/72,metrics.gpuMs);write(o,r);
    }
    await page.evaluate(()=>window.__skyriver.suspend());row.final=await page.evaluate(()=>({gpu:window.__frameGpu.read(),glError:window.__skyriver.scene.renderer.getContext().getError(),bloom:window.__skyriver.scene.bloomEvidence(),settings:window.__skyriver.scene.renderSettings()}));check(build.name+' normal route GL',row.final.glError===0,row.final.glError);write(o,r);
   }finally{await context.close();await server.close();}
  }
  r.normalPooled=Object.fromEntries([...new Set(r.normalRuns.map(x=>x.name))].map(name=>[name,[246,720,1200].map(target=>{const windows=r.normalRuns.filter(x=>x.name===name).flatMap(x=>x.windows.filter(w=>w.target===target));return{target,gpuMs:quantiles(windows.flatMap(w=>w.gpu.map(q=>q.gpuMs))),totalCpuMs:quantiles(windows.flatMap(w=>w.frames.map(f=>f.totalCpuMs))),trafficListenerCostMs:quantiles(windows.flatMap(w=>w.frames.map(f=>f.trafficListenerCostMs)))};})]));
 }finally{await browser?.close();}
}

function usage() {
  return `Usage: node tools/render-evidence/performance-72.cjs --mode MODE [options]

Modes: traffic, bloom, normal

Archive inputs have no default. Pass each required path explicitly.
  --baseline-dir DIR      Browser build used as the baseline.
  --candidate-dir DIR     Candidate browser build. Default: project dist.
  --baseline-source DIR   Baseline src tree. Required by traffic.
  --candidate-source DIR  Candidate src tree. Default: project src.
  --camera-record FILE    JSON with runs[].tier=high, targetTick, and before.camera.
                          Required by bloom.
                          Each camera needs position[3], unit quaternion[4], and fov.
  --visual-contract FILE  Frozen version-1 HDR limits and ROI bounds at 1600 by 900.
                          Required by bloom.
  --variants JSON         Bloom: [{"name":"candidate","source":"/path/to/src"}].
                          Normal: [{"name":"baseline","dir":"/path/to/dist"}].
                          Normal variants replace the baseline/candidate build paths.
  --samples N             180 to 1000 frames per fixed-view arm. Default: 240.
  --out DIR               Output directory. Default: repository .plans verification.
  --help                  Show this text. Do not start a browser.

Traffic needs --baseline-source. Bloom needs --baseline-dir and both image inputs.
Normal needs --baseline-dir, or explicit --variants. It needs no image inputs.
Bloom mode does not prove normal moving presentation. Use normal mode too.`;
}
