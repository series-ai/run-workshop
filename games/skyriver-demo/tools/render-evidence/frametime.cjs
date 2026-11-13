#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const http = require('node:http');
const root = path.resolve(__dirname, '../..');
const evidenceDirectory = () => path.resolve(process.env.SKYRIVER_EVIDENCE_BUILD || path.join(root, 'dist'));
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function localThree() {
  const source = fs.readFileSync(path.join(root, 'node_modules/three/build/three.module.min.js'), 'utf8');
  const start = source.lastIndexOf('export{'), end = source.indexOf('}', start);
  if (start < 0 || end < 0) throw Error('FRAMETIME_THREE_FORMAT');
  const pairs = source.slice(start + 7, end).split(',').map(text => {
    const value = text.trim(), match = value.match(/^(\S+)\s+as\s+(\S+)$/);
    return match ? `${match[2]}:${match[1]}` : `${value}:${value}`;
  });
  return `${source.slice(0, start)};window.THREE={${pairs.join(',')}};`;
}
async function serveDist(directory = evidenceDirectory()) {
  const server = http.createServer((request,response) => {
    const relative = decodeURIComponent(new URL(request.url,'http://localhost').pathname).slice(1) || 'index.html';
    const file = path.resolve(directory,relative);
    if (!file.startsWith(path.resolve(directory)+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {response.writeHead(404);response.end();return;}
    const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.gz':'application/octet-stream','.json':'application/json'};
    response.setHeader('Content-Type',types[path.extname(file)] || 'application/octet-stream');
    response.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:`http://127.0.0.1:${server.address().port}/`,close:()=>new Promise(resolve=>server.close(resolve))};
}
function quantiles(values) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  const at = q => sorted.length ? sorted[Math.min(sorted.length-1, Math.ceil(q * sorted.length)-1)] : null;
  return { count: sorted.length, p50: at(.5), p95: at(.95), p99: at(.99), p999: at(.999), max: sorted.at(-1) ?? null };
}
function browserObservers() {
  const events = new Array(2048); let next = 0, count = 0, overwritten = 0;
  const push = event => { events[next] = event; next = (next + 1) % events.length; if (count < events.length) count++; else overwritten++; };
  window.__frameEvidence = { read: () => ({ events: Array.from({length:count}, (_,i) => events[(next-count+i+events.length)%events.length]), overwritten }), clear: () => { next=0;count=0;overwritten=0; } };
  for(const kind of ['keydown','keyup']) addEventListener(kind,event=>push({kind,code:event.code,startMs:performance.now(),eventTimeMs:event.timeStamp}));
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const proto = window[name]?.prototype; if (!proto) continue;
    for (const method of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'bufferData', 'compileShader', 'linkProgram']) {
      if (!Object.prototype.hasOwnProperty.call(proto, method)) continue;
      const original = proto[method];
      proto[method] = function(...args) {
        const start = performance.now();
        try { return original.apply(this, args); }
        finally { const source = args.find(arg => ArrayBuffer.isView(arg)); push({kind:method, startMs:start, endMs:performance.now(), bytes:source?.byteLength ?? (method === 'bufferData' && typeof args[1] === 'number' ? args[1] : 0)}); }
      };
    }
  }
  for (const type of ['longtask','long-animation-frame']) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
    const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) push({kind:type,startMs:entry.startTime,endMs:entry.startTime+entry.duration, blockingDuration:entry.blockingDuration, scripts:entry.scripts?.map(script => ({url:script.sourceURL,function:script.sourceFunctionName,duration:script.duration,forcedStyleAndLayoutDuration:script.forcedStyleAndLayoutDuration}))}); });
    observer.observe({type,buffered:true});
  }
}
function summarize(row) {
  const frames = row.timeline.frames.map(frame => ({...frame,
    wallMs:frame.rafIntervalMs,cpuMs:frame.totalCpuMs,simMs:frame.sessionUpdateCostMs,
    renderMs:frame.composerCostMs,trafficMs:frame.trafficListenerCostMs,probeMs:frame.probeRingCostMs,
    lightingMs:frame.shuttleLightingCostMs + frame.scenePreparationCostMs,hudMs:frame.hudCostMs,cameraMs:frame.phaseCosts?.cameraCostMs || 0}));
  row.timeline.frames=frames;
  row.metrics = {};
  const keys = ['wallMs','cpuMs','simMs','renderMs','trafficMs','probeMs','lightingMs','hudMs','cameraMs'];
  for (const key of keys) row.metrics[key] = quantiles(frames.map(frame => frame[key]));
  const reversals=frames.filter((frame,index)=>{
    if(index<2)return false;const before=frames[index-1],prior=frames[index-2];
    if(before.alpha!==0 || frame.alpha<=0 || frame.tick!==before.tick || frame.mode!==before.mode || frame.contactPulse || before.contactPulse)return false;
    const dot=(frame.x-before.x)*(before.x-prior.x)+(frame.y-before.y)*(before.y-prior.y)+(frame.z-before.z)*(before.z-prior.z);
    return dot < -.001;
  }).map(frame=>({frameIndex:frame.frameIndex,tick:frame.tick,alpha:frame.alpha,x:frame.x,y:frame.y,z:frame.z}));
  row.motion={alphaBoundaryReversalCount:reversals.length,alphaBoundaryReversals:reversals.slice(0,12),zeroAlphaFrames:frames.filter(frame=>frame.alpha===0).length, sameTickSteps:frames.filter((frame,index)=>index>0 && frame.tick===frames[index-1].tick && Math.hypot(frame.x-frames[index-1].x,frame.y-frames[index-1].y,frame.z-frames[index-1].z)>0).length};
  row.pacing = { over25Ms: frames.filter(frame => frame.wallMs > 25).length, over50Ms: frames.filter(frame => frame.wallMs > 50).length, over100Ms: frames.filter(frame => frame.wallMs > 100).length };
  row.spikes = frames.map((frame,index) => ({...frame,index})).sort((a,b) => b.cpuMs-a.cpuMs).slice(0,12);
  const tail = frames.filter(frame => frame.cpuMs > 1000/60), sums = {};
  for (const key of keys.slice(2)) sums[key] = tail.reduce((sum,frame) => sum+(frame[key] || 0),0);
  const total = tail.reduce((sum,frame) => sum+frame.cpuMs,0);
  row.tail = { note:'Phase timings can be nested. Render includes measured GL uploads and shader calls. Wall gaps include the previous callback and work between callbacks.', frames:tail.length, percent:frames.length ? 100*tail.length/frames.length : 0, sourcePercent:Object.fromEntries(Object.entries(sums).map(([key,value]) => [key,total ? 100*value/total : 0])) };
}
function writeReport(report, output, comparison) {
  fs.mkdirSync(output,{recursive:true});
  for (const row of report.scenarios) summarize(row);
  fs.writeFileSync(path.join(output,'timeline.json'),JSON.stringify(report,null,2)+'\n');
  const fmt = n => Number.isFinite(n) ? n.toFixed(2) : '—';
  const cell = m => `${fmt(m?.p95)} / ${fmt(m?.p99)} / ${fmt(m?.p999)} / ${fmt(m?.max)}`;
  const previous = comparison ? JSON.parse(fs.readFileSync(comparison,'utf8')) : null;
  const rows = report.scenarios.map(row => `<tr><th>${escape(row.name)}</th><td>${row.timeline.frames.length}</td><td>${row.clock}</td><td>${cell(row.metrics.wallMs)}</td><td>${cell(row.metrics.cpuMs)}</td><td>${row.tail.frames}</td></tr>`).join('');
  const details = report.scenarios.map(row => {
    const frames = row.timeline.frames, max = Math.max(34,...frames.map(frame => frame.cpuMs));
    const line = key => frames.map((f,i) => `${(i/Math.max(1,frames.length-1)*1000).toFixed(1)},${(160-Math.min(max,f[key] || 0)/max*150).toFixed(1)}`).join(' ');
    const before = previous?.scenarios.find(item => item.name === row.name);
    const costs=Object.entries(row.metrics).map(([key,metric])=>`<tr><td>${key}</td><td>${fmt(metric.p50)}</td><td>${cell(metric)}</td></tr>`).join('');
    const budget=row.gapTo10Ms ? `<p>CPU margin to 10 ms at p95 / p99 / max: ${fmt(row.gapTo10Ms.p95)} / ${fmt(row.gapTo10Ms.p99)} / ${fmt(row.gapTo10Ms.max)} ms.</p><p>GPU timer supported: ${row.gpu.supported}. GPU p95 / p99 / p999 / max: ${cell(row.gpuMetrics)}.</p><p>CPU work in gl.finish API control: ${cell(row.completionAssay.total)}. gl.finish call duration: ${cell(row.completionAssay.residualWait)}. Fence calibration shows that this API does not wait for GPU completion in this browser.</p>` : '';
    return `<section><h2>${escape(row.name)}</h2>${budget}<table><tr><th>Phase (nested where stated)</th><th>p50</th><th>p95 / p99 / p999 / max</th></tr>${costs}</table><p>${escape(JSON.stringify(row.observation))}</p><p>CPU: white. Render: cyan. Traffic: pink. Sim: yellow. Scale: ${fmt(max)} ms. ${row.clock === 'controlled' ? 'The pilot controls time. Wall gaps include observer work. Use CPU values only.' : 'The browser runs the normal RAF loop.'}</p><svg viewBox="0 0 1000 170" role="img" aria-label="Frame cost timeline"><line x1="0" x2="1000" y1="${160-16.667/max*150}" y2="${160-16.667/max*150}" stroke="#645"/>${[['cpuMs','#fff'],['renderMs','#50deed'],['trafficMs','#ff78a1'],['simMs','#f0d17c']].map(([key,color]) => `<polyline points="${line(key)}" fill="none" stroke="${color}" stroke-width="1"/>`).join('')}</svg>${before ? `<p>Before CPU p95/p99/p999/max: ${cell(before.metrics.cpuMs)}. After: ${cell(row.metrics.cpuMs)}.</p>` : ''}<p>Motion observations: ${escape(JSON.stringify(row.motion))}</p><p>CPU frames over 16.67 ms: ${row.tail.frames}. Source shares are nested where stated by the instrument.</p><pre>${escape(JSON.stringify(row.tail,null,2))}</pre><details><summary>Largest CPU frames and outside work</summary><pre>${escape(JSON.stringify({spikes:row.spikes,events:row.timeline.events,browser:row.browser},null,2))}</pre></details></section>`;
  }).join('');
  fs.writeFileSync(path.join(output,'report.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SkyRiver frame timeline</title><style>body{background:#0b1017;color:#d8e2ef;font:14px/1.5 system-ui;margin:24px}section{border-top:1px solid #345;margin-top:24px}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:8px;border-bottom:1px solid #345}pre{white-space:pre-wrap;overflow-wrap:anywhere}svg{width:100%;background:#101c28}a{color:#8fe3ff}</style><h1>SkyRiver frame timeline</h1><p>All times are ms. Quantiles use nearest rank. Columns show p95 / p99 / p999 / max. A short sample cannot estimate rare tail rates with precision.</p><p>Adapter: ${escape(report.adapter)}. HEAD: ${escape(report.head)}. CPU throttle: ${report.cpuRate}. Host: ${escape(report.hostLoad)}.</p><p><a href="timeline.json">Raw bounded timeline</a></p><table><tr><th>Scenario</th><th>Frames</th><th>Clock</th><th>Wall gap</th><th>CPU callback</th><th>CPU &gt;16.67</th></tr>${rows}</table>${details}<details><summary>Run metadata</summary><pre>${escape(JSON.stringify({...report,scenarios:undefined},null,2))}</pre></details></html>`);
}
async function run(url, output, { count=360, cpuRate=1, comparison }={}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const server = url === 'local' ? await serveDist() : null;
  if(server) url=server.url;
  const report = {head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(), dirty:execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}),hostLoad:execFileSync('uptime',{encoding:'utf8'}).trim(),cpuRate,count,scenarios:[],errors:[],pass:false};
  report.buildDirectory=evidenceDirectory();
  report.buildFiles=fs.readdirSync(path.join(evidenceDirectory(),'assets')).map(name=>({name,sha256:sha(fs.readFileSync(path.join(evidenceDirectory(),'assets',name)))}));
  const browser = await chromium.launch({headless:true,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
    const client = await page.context().newCDPSession(page);
    if(cpuRate !== 1) await client.send('Emulation.setCPUThrottlingRate',{rate:cpuRate});
    page.on('pageerror',error => report.errors.push(error.message));
    await page.addInitScript(browserObservers);
    await page.addInitScript(() => {window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
    const shim=localThree();report.shimSha256=sha(shim);
    await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:shim}));
    const target=new URL(url);target.searchParams.set('tier','high');target.searchParams.set('frametime','1');
    const start=Date.now();await page.goto(target.href,{waitUntil:'load',timeout:120000});
    await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs !== null && window.__skyriver?.timeline,null,{timeout:120000});
    report.bootWallMs=Date.now()-start;
    report.adapter=await page.evaluate(()=>window.__skyriver.stats().adapter);
    const wait = async(n=count)=> {const end=await page.evaluate(n=>window.__skyriver.stats().frames+n,n);await page.waitForFunction(end=>window.__skyriver.stats().frames>=end,end,{polling:'raf',timeout:120000});};
    const clear=()=>page.evaluate(()=>{const a=window.__skyriver;a.suspend();a.timeline.clear();window.__frameEvidence.clear();a.resume();});
    const collect=async(name,clock,observation)=> {await page.evaluate(()=>window.__skyriver.suspend());const data=await page.evaluate(()=>({timeline:window.__skyriver.timeline.read(),browser:window.__frameEvidence.read()}));report.scenarios.push({name,clock,observation,...data});summarize(report.scenarios.at(-1));console.log(name,JSON.stringify(report.scenarios.at(-1).metrics));};
    await wait();await collect('Boot','real',await page.evaluate(()=>({stats:window.__skyriver.stats(),coldStart:window.__skyriverColdStart})));await clear();
    await page.keyboard.press('KeyM');await page.keyboard.down('KeyA');await wait(60);await page.keyboard.up('KeyA');await wait();await collect('Free flight','real');await clear();
    await page.keyboard.down('Shift');await page.keyboard.down('KeyB');await wait();await page.keyboard.up('KeyB');await page.keyboard.up('Shift');await collect('Boost','real');await clear();
    // Use the pilot's drawn tower target and neutral contact approach on the normal RAF clock.
    const contactStart=await page.evaluate(()=>{
      const a=window.__skyriver,T=window.THREE,f=a.renderState().current.flight,p=new T.Vector3(f.x,f.y,f.z);
      const towers=a.scene.scene.getObjectByName('skyriver.city.towers');towers.updateMatrixWorld(true);
      const candidates=[];
      for(let slot=0;slot<towers.count;slot++){
        const matrix=new T.Matrix4().fromArray(towers.instanceMatrix.array,slot*16).premultiply(towers.matrixWorld),inverse=matrix.clone().invert();
        const local=p.clone().applyMatrix4(inverse),nearest=local.clone().clamp(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5)).applyMatrix4(matrix),gap=nearest.distanceTo(p);
        if(Math.abs(local.y)<.35 && gap>80)candidates.push({slot,matrix,inverse,gap});
      }
      candidates.sort((x,y)=>x.gap-y.gap);if(!candidates.length)throw Error('FRAMETIME_CONTACT_TARGET_FLOOR');
      const box=candidates[0],centre=new T.Vector3().setFromMatrixPosition(box.matrix),target={x:centre.x,y:f.y,z:centre.z};
      const state={done:false,contact:null,frames:0,start:{...f},slot:box.slot};window.__frameContact=state;
      const unsubscribe=a.session.runner.subscribeEvents(record=>{if(record.payload.kind==='shield'&&!state.contact)state.contact={...record.payload,tick:record.frame};});
      a.session.setThrottle(-1);
      function guide(){
        const flight=a.renderState().current.flight,point=new T.Vector3(flight.x,flight.y,flight.z),local=point.clone().applyMatrix4(box.inverse);
        const gap=local.clamp(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5)).applyMatrix4(box.matrix).distanceTo(point);
        if(gap<80 || state.contact)a.session.setSteerAxes(0,0);
        else{const dx=target.x-flight.x,dz=target.z-flight.z,dy=target.y-flight.y;let yaw=Math.atan2(dx,dz)/(Math.PI*2)-flight.yaw;yaw-=Math.round(yaw);const pitch=Math.max(-.15,Math.min(.15,Math.atan2(dy,Math.hypot(dx,dz))/(Math.PI*2)))-flight.pitch;a.session.setSteerAxes(Math.max(-1,Math.min(1,yaw/.004)),Math.max(-1,Math.min(1,pitch/.002)));}
        state.frames++;
        if(state.contact){state.after={...flight};state.done=true;unsubscribe();a.session.setThrottle(0);return;}
        if(state.frames>3600){state.done=true;unsubscribe();return;}
        requestAnimationFrame(guide);
      }
      requestAnimationFrame(guide);return{start:state.start,slot:state.slot,gap:box.gap};
    });
    await page.waitForFunction(()=>window.__frameContact.done,null,{polling:'raf',timeout:120000});
    const contact=await page.evaluate(()=>window.__frameContact);if(!contact.contact)throw Error('FRAMETIME_CONTACT_EVENT_FLOOR');
    await wait(90);await collect('Building contact','real',{...contactStart,...contact});await clear();
    const districtBefore=await page.evaluate(()=>{window.__skyriver.session.queueModeToggle();return window.__skyriverDiag.district.at(window.__skyriver.scene.routePosition()).id;});
    await page.waitForFunction(before=>window.__skyriverDiag.district.at(window.__skyriver.scene.routePosition()).id!==before,districtBefore,{polling:'raf',timeout:120000});
    await wait(90);await collect('District crossing','real',{before:districtBefore,after:await page.evaluate(()=>window.__skyriverDiag.district.at(window.__skyriver.scene.routePosition()).id)});await clear();
    await page.evaluate(()=>window.__skyriver.tiers.pin('low'));await page.waitForFunction(()=>window.__skyriver.stats().tier==='low',null,{timeout:120000});await wait();
    await page.evaluate(()=>window.__skyriver.tiers.pin('high'));await page.waitForFunction(()=>window.__skyriver.stats().tier==='high',null,{timeout:120000});await wait();await collect('High Low High','real');await clear();
    const climbBefore=await page.evaluate(()=>{const a=window.__skyriver;if(a.renderState().current.flight.mode!==1)a.session.queueModeToggle();a.session.setThrottle(1);a.session.setSteerAxes(0,1);return{...a.renderState().current.flight};});
    await wait(count*4);
    const climbAfter=await page.evaluate(()=>{const a=window.__skyriver;a.session.setSteerAxes(0,0);return{...a.renderState().current.flight};});
    await collect('Volume climb','real',{before:climbBefore,after:climbAfter});await clear();
    await wait(count*2);await collect('Steady range cruise','real',await page.evaluate(()=>({flight:window.__skyriver.renderState().current.flight,stats:window.__skyriver.stats()})));
    for (const row of report.scenarios) {
      if (row.timeline.frames.length < 1) throw Error('FRAMETIME_POPULATION_FLOOR: '+row.name);
      if (!row.timeline.frames.some(frame => frame.cpuMs > 0 && frame.renderMs > 0 && frame.trafficMs > 0)) throw Error('FRAMETIME_PHASE_WORK_FLOOR: '+row.name);
    }
    if(report.errors.length)throw Error(report.errors.join('\n'));
    report.pass=true;
  } catch(error){report.failure=error.stack;throw error;}
  finally {await browser.close();await server?.close();writeReport(report,output,comparison);}
  return report;
}
function installGpuTimer() {
  const app=window.__skyriver,gl=app.scene.renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const rows=new Array(4096),pending=[];let next=0,count=0,skipped=0,completion=false;
  const original=app.scene.composer.render;
  const push=row=>{rows[next]=row;next=(next+1)%rows.length;if(count<rows.length)count++;};
  const poll=()=>{for(let i=pending.length-1;i>=0;i--){const item=pending[i];if(!gl.getQueryParameter(item.query,gl.QUERY_RESULT_AVAILABLE))continue;const disjoint=gl.getParameter(ext.GPU_DISJOINT_EXT);push({startMs:item.startMs,endMs:performance.now(),gpuMs:gl.getQueryParameter(item.query,gl.QUERY_RESULT)/1e6,disjoint});gl.deleteQuery(item.query);pending.splice(i,1);}};
  app.scene.composer.render=function(...args){
    if(ext)poll();
    const startMs=performance.now();let query=null;
    if(ext && pending.length<32){query=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,query);}else if(ext)skipped++;
    try{return original.apply(this,args);}
    finally{
      if(query){gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push({query,startMs});}
      if(completion){const start=performance.now();gl.finish();app.timeline.addPhaseCost('gpuCompletionWaitCostMs',performance.now()-start);}
    }
  };
  window.__frameGpu={supported:!!ext,read:()=>{if(ext)poll();return{supported:!!ext,skipped,pending:pending.length,rows:Array.from({length:count},(_,i)=>rows[(next-count+i+rows.length)%rows.length])};},complete:value=>{completion=value;},clear:()=>{if(ext)poll();next=0;count=0;skipped=0;}};
}
async function runBudget(output,{count=1000,cpuRate=1,comparison,pinDpr=true,tiers=['high','medium','low'],dprs=[1,1.25]}={}) {
  if(!Number.isInteger(count)||count<1||count>4096)throw Error('BUDGET_FRAME_COUNT_RANGE');
  if(!Number.isFinite(cpuRate)||cpuRate<1)throw Error('BUDGET_CPU_RATE_RANGE');
  if(!Array.isArray(tiers)||!tiers.length||tiers.some(tier=>!['high','medium','low'].includes(tier)))throw Error('BUDGET_TIER_INVALID');
  if(!Array.isArray(dprs)||!dprs.length||dprs.some(dpr=>dpr!==1&&dpr!==1.25))throw Error('BUDGET_DPR_INVALID');
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const server=await serveDist();
  const report={head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),dirty:execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}),hostLoad:execFileSync('uptime',{encoding:'utf8'}).trim(),cpuRate,count,pinDpr,scenarios:[],errors:[],pass:false,kind:pinDpr?'100 FPS feasibility; diagnostic DPR pin holds the requested drawing resolution':'100 FPS feasibility; normal tier DPR caps retained'};
  report.buildDirectory=evidenceDirectory();
  report.buildFiles=fs.readdirSync(path.join(evidenceDirectory(),'assets')).map(name=>({name,sha256:sha(fs.readFileSync(path.join(evidenceDirectory(),'assets',name)))}));
  const browser=await chromium.launch({headless:true,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  try{
    const shim=localThree();
    for(const dpr of dprs)for(const tier of tiers){
      const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:dpr});
      try{
        const page=await context.newPage(),client=await context.newCDPSession(page);
        if(cpuRate!==1)await client.send('Emulation.setCPUThrottlingRate',{rate:cpuRate});
        page.on('pageerror',error=>report.errors.push(error.message));
        await page.addInitScript(browserObservers);
        await page.addInitScript(()=>{window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
        await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:shim}));
        await page.goto(server.url+`?tier=${tier}&frametime=1`,{waitUntil:'load',timeout:120000});
        await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs!=null && window.__skyriver?.timeline,null,{timeout:120000});
        const boot=await page.evaluate(()=>({stats:window.__skyriver.stats(),coldStart:window.__skyriverColdStart,timeline:window.__skyriver.timeline.read()}));
        if(pinDpr)await page.evaluate(({dpr})=>{const a=window.__skyriver;a.scene.maxPixelRatio=dpr;a.scene.resize(1280,720);}, {dpr});
        await page.evaluate(installGpuTimer);
        const wait=async n=>{const end=await page.evaluate(n=>window.__skyriver.stats().frames+n,n);await page.waitForFunction(end=>window.__skyriver.stats().frames>=end,end,{polling:'raf',timeout:120000});};
        await wait(120);
        await page.evaluate(()=>{window.__skyriver.timeline.clear();window.__frameEvidence.clear();window.__frameGpu.clear();});
        await wait(count);
        await page.evaluate(()=>window.__skyriver.suspend());
        const data=await page.evaluate(()=>{const a=window.__skyriver,size=a.scene.renderer.getDrawingBufferSize(new window.THREE.Vector2());return{timeline:a.timeline.read(),browser:window.__frameEvidence.read(),gpu:window.__frameGpu.read(),observation:{stats:a.stats(),devicePixelRatio:devicePixelRatio,pixelRatio:a.scene.renderer.getPixelRatio(),buffer:size.toArray(),renderSettings:a.scene.renderSettings?.(),flight:a.renderState().current.flight}};});
        const row={name:`${tier} device DPR ${dpr}; drawing DPR ${data.observation.pixelRatio}`,clock:'real',tier,dpr,pinDpr,boot,...data};summarize(row);
        row.gpuMetrics=quantiles(row.gpu.rows.filter(item=>!item.disjoint && row.timeline.frames.some(frame=>item.startMs>=frame.startMs && item.startMs<=frame.endMs)).map(item=>item.gpuMs));
        row.gapTo10Ms={p95:10-row.metrics.cpuMs.p95,p99:10-row.metrics.cpuMs.p99,max:10-row.metrics.cpuMs.max};
        await page.evaluate(()=>{window.__skyriver.timeline.clear();window.__frameGpu.complete(true);window.__skyriver.resume();});
        await wait(120);
        const complete=await page.evaluate(()=>window.__skyriver.timeline.read());
        row.completionAssay={note:'API control only. GPU fence calibration shows that gl.finish returns before GPU completion in this browser. These CPU values do not measure completed GPU work.',total:quantiles(complete.frames.map(frame=>frame.totalCpuMs)),residualWait:quantiles(complete.frames.map(frame=>frame.phaseCosts.gpuCompletionWaitCostMs || 0)),frames:complete.frames};
        if(row.timeline.frames.length<count || !row.timeline.frames.some(frame=>frame.activeHullRows>0 && frame.trafficMs>0))throw Error('BUDGET_POPULATION_FLOOR: '+row.name);
        const expectedDpr=pinDpr?dpr:Math.min(dpr,data.observation.stats.tier==='low'?1:dpr);
        if(data.observation.pixelRatio!==expectedDpr || data.observation.buffer[0]!==1280*expectedDpr || data.observation.buffer[1]!==720*expectedDpr)throw Error('BUDGET_RESOLUTION_MISMATCH: '+row.name);
        report.adapter=data.observation.stats.adapter;report.scenarios.push(row);
        console.log(row.name,JSON.stringify({cpu:row.metrics.cpuMs,wall:row.metrics.wallMs,gpu:row.gpuMetrics,completion:row.completionAssay.total,gap:row.gapTo10Ms,calls:data.observation.stats.drawCalls}));
        writeReport(report,output,comparison);
      }finally{await context.close();}
    }
    if(report.errors.length)throw Error(report.errors.join('\n'));
    report.pass=true;
  }catch(error){report.failure=error.stack;throw error;}
  finally{await browser.close();await server.close();writeReport(report,output,comparison);}
  return report;
}
module.exports={evidenceDirectory,run,quantiles,summarize,writeReport,localThree,browserObservers,serveDist,runBudget,installGpuTimer};
if(require.main===module){const [url,out,...args]=process.argv.slice(2);if(!url||!out)throw Error('Use frametime.cjs URL OUTPUT [--count N] [--cpu N] [--compare FILE]');const value=flag=>args[args.indexOf(flag)+1];(args.includes('--budget') ? runBudget(path.resolve(out),{pinDpr:!args.includes('--normal-dpr'),tiers:args.includes('--tier')?[value('--tier')]:undefined,dprs:args.includes('--dpr')?[Number(value('--dpr'))]:undefined,count:args.includes('--count')?Number(value('--count')):1000,cpuRate:args.includes('--cpu')?Number(value('--cpu')):1,comparison:args.includes('--compare')?value('--compare'):undefined}) : run(url,path.resolve(out),{count:args.includes('--count')?Number(value('--count')):360,cpuRate:args.includes('--cpu')?Number(value('--cpu')):1,comparison:args.includes('--compare')?value('--compare'):undefined})).then(report=>{console.log(JSON.stringify({pass:report.pass,scenarios:report.scenarios.length}));}).catch(error=>{console.error(error);process.exitCode=1;});}
