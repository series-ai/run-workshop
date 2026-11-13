#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { serveDist,evidenceDirectory, localThree, browserObservers, installGpuTimer, quantiles, summarize } = require('./frametime.cjs');
const root = path.resolve(__dirname, '../..');
const escape = value => String(value).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

function annotateViewEntry(trace) {
  const {Matrix4}=require('three');
  for(let index=0;index<trace.length;index++) {
    const row=trace[index];
    row.depthMismatchPixelsEstimate ??= row.entryPixelsEstimate;
    if(index===0){row.entryPixelsEstimate=0;continue;}
    const matrix=new Matrix4().fromArray(trace[index-1].viewProjection).multiply(new Matrix4().fromArray(row.viewProjection).invert()).elements;
    const {near,far}=row.camera;
    const depth=(far+near)/(far-near)-2*far*near/(far-near)/1000;
    let polygon=[[-1,-1],[1,-1],[1,1],[-1,1]];
    for(const axis of [0,1,2])for(const sign of [-1,1]) {
      const A=matrix[3]+sign*matrix[axis],B=matrix[7]+sign*matrix[axis+4],C=(matrix[11]+sign*matrix[axis+8])*depth+matrix[15]+sign*matrix[axis+12];
      const next=[];
      for(let i=0;i<polygon.length;i++) {
        const p=polygon[i],q=polygon[(i+1)%polygon.length],u=A*p[0]+B*p[1]+C,v=A*q[0]+B*q[1]+C;
        if(u>=0)next.push(p);
        if((u>=0)!==(v>=0)){const k=u/(u-v);next.push([p[0]+k*(q[0]-p[0]),p[1]+k*(q[1]-p[1])]);}
      }
      polygon=next;
    }
    let twiceArea=0;
    for(let i=0;i<polygon.length;i++){const p=polygon[i],q=polygon[(i+1)%polygon.length];twiceArea+=p[0]*q[1]-q[0]*p[1];}
    row.entryPixelsEstimate=Math.max(0,Math.min(1280*720,(1-Math.abs(twiceArea)/8)*1280*720));
  }
  return trace;
}

// Depth readback runs only during trace capture. Timed replay has no readback.
async function capture(page, count) {
  return page.evaluate(count => new Promise((resolve, reject) => {
    const a = window.__skyriver, s = a.scene, T = window.THREE;
    a.suspend();
    const update = s.update, sessionUpdate = a.session.update;
    const rows = [];
    const controls=[0,.25,.5,1,0,-.25,-.5,-1,0,.5];
    a.session.update = () => {
      const block=Math.floor(rows.length/90);
      a.session.setSteerAxes(controls[block],0);
      a.session.setBoost(block>=4&&block<8);
      return sessionUpdate.call(a.session, 1000 / 60);
    };
    let previousDepth=null;
    s.depthProbe.setSize(64, 36);
    s.update = function(...args) {
      try {
        const state = structuredClone(a.session.runner.getRenderState());
        const result = update.apply(this, args), c = s.camera;
        const camera = {position:c.position.toArray(), quaternion:c.quaternion.toArray(), up:c.up.toArray(), fov:c.fov, near:c.near, far:c.far};
        const depth = s.probeOpaqueDepthContent();
        if (!depth) throw Error('MOVEMENT_DEPTH_FLOOR');
        const inverse = new T.Matrix4().multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
        const samples = [], depths=new Float64Array(2304);
        for (let y=0;y<36;y++) for (let x=0;x<64;x++) {
          const k=(y*64+x)*4, b=depth.bytes;
          const d=b[k]/255+b[k+1]/65025+b[k+2]/16581375;
          depths[y*64+x]=d;
          const p=new T.Vector3((x+.5)/32-1,(y+.5)/18-1,d*2-1).applyMatrix4(inverse);
          samples.push([p.x,p.y,p.z]);
        }
        let newlyVisible=0;
        if(rows.length) {
          const previous=rows.at(-1), matrix=new T.Matrix4().fromArray(previous.viewProjection);
          for(let index=0;index<samples.length;index++) {
            if(depths[index]===0)continue;
            const sample=samples[index];
            const p=new T.Vector3(...sample).applyMatrix4(matrix);
            if(p.x < -1 || p.x > 1 || p.y < -1 || p.y > 1 || p.z < -1 || p.z > 1) newlyVisible++;
            else {
              const x=Math.max(0,Math.min(63,Math.floor((p.x+1)*32))),y=Math.max(0,Math.min(35,Math.floor((p.y+1)*18)));
              const before=previousDepth[y*64+x];
              if(before>0 && (p.z+1)*.5>before+1e-6)newlyVisible++;
            }
          }
        }
        const previous=rows.at(-1);
        const flight=state.flight,before=previous?.state.flight;
        rows.push({state,camera,viewProjection:new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse).toArray(),newlyVisibleSamples:newlyVisible,entryPixelsEstimate:newlyVisible/2304*1280*720,travelM:previous?Math.hypot(...camera.position.map((v,i)=>v-previous.camera.position[i])):0,playerTravelM:before?Math.hypot(flight.x-before.x,flight.y-before.y,flight.z-before.z):0,rotationRad:previous?2*Math.acos(Math.min(1,Math.abs(camera.quaternion.reduce((sum,v,i)=>sum+v*previous.camera.quaternion[i],0)))):0});
        previousDepth=depths;
        if(rows.length===count) {a.suspend();s.update=update;a.session.update=sessionUpdate;resolve(rows);}
        return result;
      } catch(error) {a.suspend();s.update=update;a.session.update=sessionUpdate;reject(error);throw error;}
    };
    a.resume();
  }), count);
}

async function replay(page, trace, arm) {
  return page.evaluate(({trace,arm}) => new Promise((resolve,reject) => {
    const a=window.__skyriver,s=a.scene,c=s.camera,T=window.THREE,runner=a.session.runner;
    a.suspend();
    const projectionScale=s.renderer.getContext().drawingBufferHeight/(2*Math.tan(trace[0].camera.fov*Math.PI/360));
    s.city.setProjectionScale(projectionScale);
    s.atmosphere.fixtures.setProjectionScale?.(projectionScale);
    const update=s.update,sessionUpdate=a.session.update,getState=runner.getRenderState,raf=window.requestAnimationFrame;
    let index=0;const records=[];
    const stateAt = i => {
      const row=trace[i], anchor=trace[Math.floor(i/90)*90+45];
      if(arm==='full' || arm==='travel')return row.state;
      const frozen=structuredClone(anchor.state);
      frozen.previous.flight=structuredClone(frozen.current.flight);
      frozen.flight=structuredClone(frozen.current.flight);
      if(arm!=='static') {
        frozen.previous.tick=row.state.previous.tick;frozen.current.tick=row.state.current.tick;
        frozen.alpha=row.state.alpha;
      }
      return frozen;
    };
    // The runner still performs the same fixed simulation work in every arm.
    a.session.update=()=>sessionUpdate.call(a.session,1000/60);
    runner.getRenderState=()=>stateAt(Math.min(index,trace.length-1));
    s.update=function(...args) {
      const row=trace[index],anchor=trace[Math.floor(index/90)*90+45];
      const camera=arm==='full'||arm==='view'?row.camera:anchor.camera;
      c.position.fromArray(camera.position);c.quaternion.fromArray(camera.quaternion);c.up.fromArray(camera.up);
      c.fov=camera.fov;c.near=camera.near;c.far=camera.far;c.updateProjectionMatrix();c.updateMatrixWorld(true);
      return update.apply(this,args);
    };
    const finish=()=>{a.suspend();s.update=update;a.session.update=sessionUpdate;runner.getRenderState=getState;window.requestAnimationFrame=raf;resolve({timeline:a.timeline.read(),browser:window.__frameEvidence.read(),gpu:window.__frameGpu.read(),motion:records,stats:a.stats()});};
    window.requestAnimationFrame=callback=>raf.call(window,timestamp=>{
      try {
        const before=a.stats().frames;callback(timestamp);
        if(a.stats().frames>before) {
          const row=trace[index];
          records.push({index,sample:index%90>=30,entryPixelsEstimate:arm==='full'||arm==='view'?row.entryPixelsEstimate:0,cameraTravelM:arm==='full'||arm==='view'?row.travelM:0,playerTravelM:arm==='full'||arm==='travel'?row.playerTravelM:0,rotationRad:arm==='full'||arm==='view'?row.rotationRad:0});
          index++;
          if(index===trace.length)finish();
        }
      }catch(error){a.suspend();reject(error);}
    });
    a.timeline.clear();window.__frameEvidence.clear();window.__frameGpu.clear();a.resume();
  }),{trace,arm});
}

function installMotionPhases() {
  const a=window.__skyriver,s=a.scene;
  for(const [owner,method,phase] of [[s.city,'promoteFarRepresentation','cityPromotionCostMs'],[s.city,'update','cityUpdateCostMs'],[s.atmosphere,'update','atmosphereCostMs'],[s.lightSelection,'update','lightSelectionCostMs'],[s.smog,'update','smogCostMs'],[s.volumePass,'update','volumeUpdateCostMs']]) {
    if(!owner||typeof owner[method]!=='function')continue;
    const original=owner[method];
    owner[method]=function(...args){
      const start=performance.now();let result;
      try{return result=original.apply(this,args);}
      finally {
        const end=performance.now();a.timeline.addPhaseCost(phase,end-start);
        if(phase==='cityPromotionCostMs'&&result===true)a.timeline.recordEvent('city-promotion',start,end,{position:args,stats:s.city.stats()});
      }
    };
  }
}

function writeMovementReport(report,output) {
  const f=value=>Number.isFinite(value)?value.toFixed(2):'—';
  const q=value=>['p95','p99','p999','max'].map(key=>f(value[key])).join(' / ');
  const summary=report.scenarios.map(row=>`<tr><th>${escape(row.name)}</th><td>${row.timeline.frames.length}</td><td>${q(row.metrics.cpuMs)}</td><td>${q(row.metrics.trafficMs)}</td><td>${q(row.gpuMetrics)}</td><td>${row.activation.hullCountChanges}</td></tr>`).join('');
  const plots=report.scenarios.map(row=>{
    const frames=row.timeline.frames,max=Math.max(25,...frames.map(frame=>frame.cpuMs));
    const line=key=>frames.map((frame,i)=>`${i/Math.max(1,frames.length-1)*1000},${170-(frame[key]||0)/max*160}`).join(' ');
    const phases=['cityPromotionCostMs','cityUpdateCostMs','atmosphereCostMs','lightSelectionCostMs','smogCostMs','volumeUpdateCostMs'].filter(key=>frames.some(frame=>frame.phaseCosts[key]!==undefined)).map(key=>({phase:key,ms:quantiles(frames.map(frame=>frame.phaseCosts[key]||0))}));
    return `<section><h2>${escape(row.name)}</h2><p>CPU: white. Traffic: pink. Scene preparation: cyan. Scale: ${f(max)} ms. These CPU lines can contain nested source phases.</p><svg viewBox="0 0 1000 180" role="img" aria-label="Frame cost by source"><line x1="0" x2="1000" y1="${170-10/max*160}" y2="${170-10/max*160}" stroke="#826939"/>${[['cpuMs','#fff'],['trafficMs','#ff78a1'],['lightingMs','#50deed']].map(([key,color])=>`<polyline points="${line(key)}" fill="none" stroke="${color}" stroke-width="1"/>`).join('')}</svg><details><summary>Movement curve, source phases, and peak frames</summary><pre>${escape(JSON.stringify({movement:row.movement,playerMovement:row.playerMovement,rotation:row.rotation,entry:row.entry,activation:row.activation,entryBins:row.bins,travelBins:row.travelBins,phases,spikes:row.spikes.slice(0,6)},null,2))}</pre></details></section>`;
  }).join('');
  fs.writeFileSync(path.join(output,'report.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Movement cost curve</title><style>body{background:#0b1017;color:#d8e2ef;font:14px/1.5 system-ui;margin:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#8fe3ff}table{border-collapse:collapse;width:100%}td,th{text-align:left;border-bottom:1px solid #345;padding:8px}.scroll{overflow:auto}svg{width:100%;background:#101c28}section{border-top:1px solid #345;margin-top:24px}</style><h1>Movement cost curve</h1><p>Tier: ${report.tier}. DPR: ${report.dpr}. Pass: ${report.pass}. All times use ms. Quantiles show p95 / p99 / p999 / max.</p><p>Same bounded 900-frame trace. Ten path anchors. First 30 of each 90 frames excluded. Static freezes time and pose. Time advances traffic time with a fixed player pose. View adds camera motion. Travel adds player travel with a fixed camera. Full uses the recorded player and camera. Every arm performs the same real simulation update. Each arm has a fresh page and the same tier, density, shaders, and drawing resolution.</p><p>View entry is a finite-depth camera footprint estimate. It clips the current image at 1,000 m depth against the previous camera frustum. Polygon area gives CSS pixels per frame at 1280 × 720. It measures camera view change. It does not count actual new fragments, disocclusion, animated traffic, or transparent lights. The separate coarse depth mismatch probe runs only during untimed capture. Its edge error prevents an exact content-entry claim.</p><p>Each measured frame runs at native RAF. GPU queries cover the composer and can include device contention. CPU and GPU quantiles must not be added. Warm-up exclusions also apply to GPU rows.</p><p><a href="timeline.json">Raw bounded timeline</a> · <a href="trace.json">Matched path</a></p><div class="scroll"><table><tr><th>Arm</th><th>Frames</th><th>CPU</th><th>Traffic</th><th>GPU</th><th>Hull count changes</th></tr>${summary}</table></div>${plots}</html>`);
}

async function main() {
  const output=path.resolve(process.argv[2]||'../../.plans/frametime/movement-before');
  const dpr=Number(process.argv[3]||1.25),tier=process.argv[4]||'high';
  const width=Number(process.env.SKYRIVER_EVIDENCE_WIDTH||1280),height=Number(process.env.SKYRIVER_EVIDENCE_HEIGHT||720);
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<390||width>3840||height<390||height>2160)throw Error('MOVEMENT_VIEWPORT');
  if(![1,1.25].includes(dpr)||!['high','medium','low'].includes(tier))throw Error('MOVEMENT_OPTIONS');
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
  const server=await serveDist(),browser=await chromium.launch({headless:true,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
  const report={head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),host:execFileSync('uptime',{encoding:'utf8'}).trim(),dpr,tier,buildDirectory:evidenceDirectory(),buildFiles:fs.readdirSync(path.join(evidenceDirectory(),'assets')).map(name=>({name,sha256:digest(fs.readFileSync(path.join(evidenceDirectory(),'assets',name)))})),scenarios:[],pass:false};
  fs.mkdirSync(output,{recursive:true});
  const open=async()=>{
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr});
    const page=await context.newPage();
    await page.addInitScript(browserObservers);
    await page.addInitScript(()=>window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false});
    await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:localThree()}));
    await page.goto(server.url+`?tier=${tier}&frametime=1`);
    await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs!=null,null,{timeout:120000});
    await page.evaluate(({dpr,width,height})=>{const a=window.__skyriver;a.scene.maxPixelRatio=dpr;a.scene.resize(width,height);},{dpr,width,height});
    return{context,page};
  };
  try {
    let trace;
    if(process.argv[5]) trace=JSON.parse(fs.readFileSync(path.resolve(process.argv[5]),'utf8'));
    else {const source=await open();trace=await capture(source.page,900);await source.context.close();}
    if(trace.length<900||trace.length>4096||trace.length%90!==0)throw Error('MOVEMENT_TRACE_LENGTH');
    report.totalTraceFrames=trace.length;
    annotateViewEntry(trace);
    report.traceSha256=digest(JSON.stringify(trace));
    fs.writeFileSync(path.join(output,'trace.json'),JSON.stringify(trace));
    const arms=(process.argv[6]||'static,time,view,travel,full').split(',');
    if(arms.some(arm=>!['static','time','view','travel','full'].includes(arm)))throw Error('MOVEMENT_ARM');
    for(const arm of arms) {
      const {context,page}=await open();
      try {
        await page.evaluate(installGpuTimer);
        await page.evaluate(installMotionPhases);
        const data=await replay(page,trace,arm);
        data.renderSettings=await page.evaluate(()=>{
          const scene=window.__skyriver.scene,gl=scene.renderer.getContext();
          return{...scene.renderSettings(),viewportCss:[window.innerWidth,window.innerHeight],
            drawingBuffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],pixelRatio:scene.renderer.getPixelRatio()};
        });
        data.completeTimeline=data.timeline.frames.slice();
        // The first 30 frames at each anchor are a warm-up for every arm.
        const sampled=new Set(data.timeline.frames.filter((_,i)=>i%90>=30).map(f=>f.frameIndex));
        data.timeline.frames=data.timeline.frames.filter(f=>sampled.has(f.frameIndex));
        const row={name:arm,clock:'real',...data,motionFrames:data.motion};summarize(row);
        row.gpuMetrics=quantiles(data.gpu.rows.filter(q=>!q.disjoint && row.timeline.frames.some(f=>q.startMs>=f.startMs&&q.startMs<=f.endMs)).map(q=>q.gpuMs));
        row.movement=quantiles(data.motion.filter(r=>r.sample).map(r=>r.cameraTravelM));
        row.entry=quantiles(data.motion.filter(r=>r.sample).map(r=>r.entryPixelsEstimate));
        row.playerMovement=quantiles(data.motion.filter(r=>r.sample).map(r=>r.playerTravelM));
        row.rotation=quantiles(data.motion.filter(r=>r.sample).map(r=>r.rotationRad));
        row.activation={hullCountChanges:row.timeline.frames.filter(f=>f.countsChanged).length,bufferAllocations:row.browser.events.filter(e=>e.kind==='bufferData').length,programLinks:row.browser.events.filter(e=>e.kind==='linkProgram').length,atlasEvents:row.timeline.events.filter(e=>/atlas|media/i.test(e.name)).length};
        row.bins=[];
        for(const [low,high] of [[0,1],[1,1000],[1000,10000],[10000,20000],[20000,Infinity]]) {
          const frames=row.timeline.frames.filter((_,i)=>{const m=data.motion.filter(r=>r.sample)[i];return m.entryPixelsEstimate>=low&&m.entryPixelsEstimate<high;});
          row.bins.push({entryPixels:[low,Number.isFinite(high)?high:null],cpu:quantiles(frames.map(f=>f.cpuMs)),traffic:quantiles(frames.map(f=>f.trafficMs))});
        }
        row.travelBins=[];
        for(const [low,high] of [[0,.01],[.01,2],[2,5],[5,10],[10,Infinity]]) {
          const motion=data.motion.filter(r=>r.sample);
          const frames=row.timeline.frames.filter((_,i)=>motion[i].cameraTravelM>=low&&motion[i].cameraTravelM<high);
          row.travelBins.push({travelM:[low,Number.isFinite(high)?high:null],cpu:quantiles(frames.map(f=>f.cpuMs)),traffic:quantiles(frames.map(f=>f.trafficMs))});
        }
        report.scenarios.push(row);
        console.log(arm,JSON.stringify({cpu:row.metrics.cpuMs,traffic:row.metrics.trafficMs,gpu:row.gpuMetrics,travel:row.movement,entry:row.entry,activation:row.activation,bins:row.bins}));
      }finally{await context.close();}
    }
    const expectedSamples=trace.length/90*60;
    report.pass=report.scenarios.every(row=>row.timeline.frames.length===expectedSamples && row.metrics.trafficMs.p95>0)&&report.scenarios.at(-1).movement.p95>0;
    if(!report.pass)throw Error('MOVEMENT_POPULATION_FLOOR');
  }finally{
    await browser.close();await server.close();
    fs.writeFileSync(path.join(output,'timeline.json'),JSON.stringify(report,null,2));
    writeMovementReport(report,output);
  }
}
module.exports={annotateViewEntry,writeMovementReport,capture,replay,installMotionPhases};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
