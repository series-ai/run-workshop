#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {serveDist,localThree}=require('./frametime.cjs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(__dirname,'../..');
function sourceMapper(map){
  const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',lines=[];let source=0,line=0,column=0,name=0;
  for(const text of map.mappings.split(';')){
    let generated=0;const entries=[];
    for(const segment of text.split(',')){
      if(!segment)continue;const values=[];let value=0,shift=0;
      for(const char of segment){const n=chars.indexOf(char);if(n<0)throw Error('PROFILE_SOURCE_MAP_FORMAT');value|=(n&31)<<shift;if(n&32){shift+=5;continue;}values.push(value&1?-(value>>>1):value>>>1);value=0;shift=0;}
      generated+=values[0];if(values.length<4)continue;source+=values[1];line+=values[2];column+=values[3];if(values.length>4)name+=values[4];entries.push({generated,source:map.sources[source],line:line+1,column,name:map.names[name]});
    }
    lines.push(entries);
  }
  return (line,column)=>{const entries=lines[line] || [];let lo=0,hi=entries.length-1,found=null;while(lo<=hi){const mid=(lo+hi)>>1;if(entries[mid].generated<=column){found=entries[mid];lo=mid+1;}else hi=mid-1;}return found;};
}
async function run(directory,output){
 const server=await serveDist(directory),browser=await chromium.launch({headless:true,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
 const report={directory,stages:[],note:'CPU sampling supports source attribution. Use the frame timeline for frame budget claims.'};let timer;
 try{
  timer=setTimeout(()=>void browser.close(),180000);
  const page=await browser.newPage({viewport:{width:1280,height:720}}),client=await page.context().newCDPSession(page);
  await page.addInitScript(()=>{window.__rundotGameLibrariesConfig={enabled:true,required:['three@0.170.0'],manifest:{'three@0.170.0':{assetKey:'library:three@0.170.0',cdnPath:'three/r170/three.min.js',globalVar:'THREE',loadStage:0}},cdnBase:'https://venus-static-01293ak.web.app/libs',useHost:false,debug:false};});
  await page.route('**/three/r170/three.min.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:localThree()}));
  await client.send('Profiler.enable');await client.send('Profiler.setSamplingInterval',{interval:1000});await client.send('Profiler.start');
  await page.goto(server.url+'?tier=high&frametime=1',{waitUntil:'load',timeout:120000});
  await page.waitForFunction(()=>window.__skyriver?.stats().firstFrameMs!=null,null,{timeout:120000});
  const boot=await client.send('Profiler.stop');report.stages.push({name:'boot',profile:boot.profile,stats:await page.evaluate(()=>({stats:window.__skyriver.stats(),cold:window.__skyriverColdStart}))});
  await client.send('Profiler.start');
  for(const tier of ['low','high','low','high']){await page.evaluate(tier=>window.__skyriver.tiers.pin(tier),tier);await page.waitForFunction(tier=>window.__skyriver.stats().tier===tier,tier,{timeout:30000});await page.waitForTimeout(1800);}
  const runtime=await client.send('Profiler.stop');report.stages.push({name:'tier cycle',profile:runtime.profile,timeline:await page.evaluate(()=>window.__skyriver.timeline.read())});
  const maps=new Map();
  for(const file of fs.readdirSync(path.join(directory,'assets')).filter(file=>file.endsWith('.js.map')))maps.set(file.slice(0,-4),sourceMapper(JSON.parse(fs.readFileSync(path.join(directory,'assets',file),'utf8'))));
  for(const stage of report.stages){
    const nodes=new Map(stage.profile.nodes.map(node=>[node.id,node])),totals=new Map();let totalUs=0;
    stage.profile.samples.forEach((id,index)=>{const frame=nodes.get(id).callFrame,us=stage.profile.timeDeltas[index] || 0;totalUs+=us;const file=path.basename(frame.url),mapped=maps.get(file)?.(frame.lineNumber,frame.columnNumber);const key=mapped?`${mapped.source}:${mapped.line} ${frame.functionName}`:`${file}:${frame.lineNumber+1} ${frame.functionName}`;totals.set(key,(totals.get(key)||0)+us);});
    stage.selfTime=Array.from(totals,([source,us])=>({source,ms:us/1000,percent:us/totalUs*100})).sort((a,b)=>b.ms-a.ms).slice(0,40);
    console.log(stage.name,JSON.stringify(stage.selfTime.slice(0,18)));
  }
 }catch(error){report.failure=error.stack;throw error;}
 finally{clearTimeout(timer);await browser.close();await server.close();fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'profile.json'),JSON.stringify(report,null,2));}
 return report;
}
module.exports={run,sourceMapper};
if(require.main===module){const [directory,output]=process.argv.slice(2);if(!directory||!output)throw Error('Use frame-profile.cjs BUILD_DIRECTORY OUTPUT_DIRECTORY');run(path.resolve(directory),path.resolve(output)).catch(error=>{console.error(error);process.exitCode=1;});}
