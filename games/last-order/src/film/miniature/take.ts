import * as THREE from "three";
import { crosswind, handoffPose, poseSurfaces, steamOrigin } from "./handoff";
import { rainImpact as drip, layPavement, puddleCoverage } from "./pavement";
import { alignStreet, limitStreetDistance } from "./street";
import { buildLane } from "./lane";
import { mountShopSigns } from "./shop-signs";
import { frameHandoff } from "./camera";
import source from "./night.bin?url";
import { GaussianSplatRenderer } from "../../renderer/splat-renderer";
import { createSplatBuffers, pushSplatRaw } from "../../splat/splat-buffer";
import { SPLAT_GROUP_ID, type SplatBuffers } from "../../splat/types";
import { createRng } from "../../scene/prng";
import { LOOP_DURATION } from "../direction";

const TAU = 2 * Math.PI;
async function readModel() {
  const response = await fetch(source);
  if (!response.ok || !response.body) throw new Error("Could not read the miniature.");
  const data = new DataView(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const count = data.getUint32(4,true);
  if (data.getUint32(0) !== 0x4d475333 || data.byteLength !== 8 + count*20) throw new Error("Invalid miniature surface data.");
  const frame = createSplatBuffers(Math.ceil(count * 1.55) + 228000);
  const gloss=new Uint16Array(count), ids=new Uint8Array(count);
  for(let i=0;i<count;i++) {
    const a=8+20*i;
    ids[i]=data.getUint8(a+19);
    gloss[i]=data.getUint16(a+17,true);
    let nx=data.getUint8(a+8)/127.5-1, ny=data.getUint8(a+9)/127.5-1;
    const nz=1-Math.abs(nx)-Math.abs(ny);
    if(nz<0){const old=nx;nx=(1-Math.abs(ny))*(nx>=0?1:-1);ny=(1-Math.abs(old))*(ny>=0?1:-1);}
    const n=Math.hypot(nx,ny,nz);
    const qw=Math.sqrt(Math.max(0,(1+nz/n)/2));
    const radius=data.getUint16(a+6,true)/120000;
    pushSplatRaw(frame, data.getInt16(a,true)/5000,data.getInt16(a+2,true)/5000,data.getInt16(a+4,true)/5000,
      radius*1.10,radius*1.10,radius*.36,qw>1e-5?-ny/(2*n*qw):1,qw>1e-5?nx/(2*n*qw):0,0,qw,
      THREE.DataUtils.fromHalfFloat(data.getUint16(a+10,true)),THREE.DataUtils.fromHalfFloat(data.getUint16(a+12,true)),
      THREE.DataUtils.fromHalfFloat(data.getUint16(a+14,true)),data.getUint8(a+16)/255,SPLAT_GROUP_ID.stall,true);
  }
  return {frame,gloss,ids};
}

function mirror(frame:SplatBuffers,camera:THREE.Vector3,t:number,count:number,time:number) {
  const p=frame.positions, q=frame.quaternions, s=frame.scales, c=frame.colors;
  for(let i=0;i<count;i+=2) {
    const k=i*3, x=p[k]!,y=p[k+1]!,z=p[k+2]!;
    if(y<=.017)continue;
    const v=camera.y/(camera.y+y);
    const hx=camera.x+(x-camera.x)*v, hz=camera.z+(z-camera.z)*v;
    const edge=puddleCoverage(hx,hz);
    if(edge<=0)continue;
    const radius=Math.hypot(hx-drip.x,hz-drip.z);
    const age=time-drip.time;
    const delta=radius-age*1.28;
    const wake=age>0 && age<3 && Math.abs(delta)<.43
      ? Math.cos(delta*35)*Math.exp(-delta*delta*45-age*.70) : 0;
    const cross = Math.sin(hx*3.7 - hz*2.4 + t);
    const crest = Math.sin(hz*18.4 + 1.4*cross + hx*1.7 - 2*t);
    const chop = Math.sin(hz*27 - hx*5.3 + 1.9*cross + 3*t);
    const slope = .64*crest + .36*chop + wake*1.24;
    const lobe = THREE.MathUtils.clamp((slope+.25)*1.45, 0, 1);
    const peak = lobe*lobe;

    // Keep the broad light behind the counter soft. Break up the nearer lights.
    const detail = .18 + .82*THREE.MathUtils.smoothstep(z, -.45, .74);
    const red = c[k]!, green = c[k+1]!, blue = c[k+2]!;
    const hot = Math.min(1, Math.max(red, green, blue)*1.8);
    const gain = (.79 + detail*(-.17 + peak*(.30+.27*hot))) / (1+y*.06);
    const opacity = frame.opacities[i]!*edge*(.87 + detail*(-.68+.84*peak));
    const xOffset = slope*(.017+y*.024)*detail;
    const yOffset = (crest+.4*chop)*(.012+y*.019)*detail + wake*.088;
    const rot = i*4;
    pushSplatRaw(frame, x+xOffset, -y+yOffset, z,
      s[k]!*(1.94+detail*(-.46+.62*peak)), s[k+1]!*(1.63+detail*(-.70+.42*peak)), s[k+2]!*(1.32-.20*detail),
      -q[rot]!, q[rot+1]!, -q[rot+2]!, q[rot+3]!,
      red*gain*.76, green*gain*.90, blue*gain*1.10, opacity, SPLAT_GROUP_ID.reflection, false);

    // Keep the same samples on each crest as the camera moves.
    const seed = (Math.imul(i+17, 1597334677) >>> 0) / 4294967296;
    if (seed>.92 && hot>.24 && slope>.18) {
      const glint = Math.min(1, (slope-.18)*1.8)*hot*detail*detail;
      const size = .013+.045*seed*hot;
      pushSplatRaw(frame, hx+.052*(seed-.5), .003, hz, size*1.6, .004, size*.47, 0, 0, 0, 1,
        red*1.49+.015, green*1.42+.021, blue*1.53+.044, .75*glint*edge, SPLAT_GROUP_ID.reflection, false);
    }
  }
}

const rng=createRng(71204);
const motes=Array.from({length:330},()=>[rng.next(),rng.next(),rng.next(),rng.next()] as const);
const floor: [number,number,number,number,number][]=[];
for(let z=-2.55;z<10.21;z+=.086)for(let x=-4.06;x<3.91;x+=.086) {
  const px=x+rng.signed(.022),pz=z+rng.signed(.022);
  const wet=puddleCoverage(px,pz);
  if(wet>0)floor.push([px,pz,rng.next(),rng.next(),wet]);
}
function waterDrop(frame:SplatBuffers,x:number,y:number,z:number,width:number,length:number,light:number) {
  // A dark body crosses bright surfaces. One narrow edge catches the light.
  pushSplatRaw(frame,x,y,z,width,length,width,0,0,-.023,1,
    .012,.016,.021,.64,SPLAT_GROUP_ID.rain,false);
  pushSplatRaw(frame,x+width*.57,y-length*.22,z,width*.62,length*.70,width*.62,0,0,-.023,1,
    .132*light,.141*light,.148*light,.68,SPLAT_GROUP_ID.rain,false);
}

function waterRing(frame:SplatBuffers,cx:number,cz:number,radius:number,strength:number,segments:number) {
  for(let j=0;j<segments;j++){
    const angle=j*TAU/segments;
    const x=cx+radius*Math.cos(angle), z=cz+radius*Math.sin(angle);
    const wet=puddleCoverage(x,z);
    if(wet<=0)continue;
    // Opposite slopes reflect the dark wall and the open sky.
    const facing=.5+.5*Math.cos(angle*2-.65);
    const shade=.008+.103*facing*facing;
    const width=.009+radius*.018;
    pushSplatRaw(frame,x,.005,z,width,.004,width,0,0,0,1,
      shade*.87,shade,shade*1.12,strength*wet,SPLAT_GROUP_ID.ripples,false);
  }
}

function weather(frame:SplatBuffers,time:number,phase:number,camera:THREE.Vector3,bowlPosition:THREE.Vector3) {
  // Reflect the lamps in narrow patches where the wet surface faces the eye.
  const lights=[
    [-2.98,2.27,1.63,1.65,.34,.05],
    [.67,4.22,-1.34,.023,.98,1.48],
    [2.63,.39,1.34,.87,.20,1.45],
    [bowlPosition.x,bowlPosition.y,bowlPosition.z,1.20,.39,.09],
  ] as const;
  for(const [x,z,a,b,wet] of floor) {
    const wav=.5+.5*Math.sin(z*26+x*2-phase*3+.9*Math.sin(x*7+phase));
    const lamp=Math.exp(-3.3*Math.abs(x+3+.17*Math.sin(z*7+phase*2)));
    const blue=Math.exp(-2.6*Math.abs(x-1.35+.14*Math.sin(z*5-phase*2)));
    const rim=wet*(1-wet)*(.36+.64*wav);
    pushSplatRaw(frame,x,-.008,z,.086,.012,.085,0,0,0,1,
      .003+.007*lamp+.044*rim,.006+.008*lamp+.002*blue+.068*rim,.019+.017*blue+.112*rim,.22*wet+.48*rim,SPLAT_GROUP_ID.ripples,false);
    if(a>.55 && wav>.39){
      let red=0,green=0,blue=0;
      const vx=camera.x-x,vy=camera.y,vz=camera.z-z,vl=Math.hypot(vx,vy,vz);
      for(const [lx,ly,lz,r,g,bl] of lights){
        const dx=lx-x,dz=lz-z,ll=Math.hypot(dx,ly,dz);
        const hy=ly/ll+vy/vl;
        const slopeX=(dx/ll+vx/vl)/hy+.043*Math.sin(z*26+x*4+phase*2);
        const slopeZ=(dz/ll+vz/vl)/hy+.078*Math.sin(x*14-z*17-phase*3);
        const shininess=1/(1+110*slopeX*slopeX+11*slopeZ*slopeZ);
        const spec=shininess*shininess*wav*wav;
        red+=r*spec;green+=g*spec;blue+=bl*spec;
      }
      pushSplatRaw(frame,x,.001,z,.041+.057*b,.005,.019,0,0,0,1,
        red*.064+.002,green*.064+.004,blue*.064+.007,.44*wet,SPLAT_GROUP_ID.ripples,false);
    }
  }
  // Petals settle on the slabs and drift on the water.
  for(let i=0;i<37;i++){
    const [a,b,c,d]=motes[i]!;
    const side=i%3===0?1:-1;
    const px=side*(1.25+b*1.68), pz=2.08+4.64*a;
    const wet=puddleCoverage(px,pz);
    const x=px+.045*wet*Math.sin(phase+c*TAU);
    const z=pz+.065*wet*Math.cos(phase+b*TAU);
    const angle=c*TAU+.16*wet*Math.sin(phase+d*TAU),r=.012+.012*d;
    const dx=r*.78*Math.cos(angle),dz=r*.78*Math.sin(angle);
    for(const l of [-1,1]){
      pushSplatRaw(frame,x+l*dx,.009,z+l*dz,r,.004,r*.67,0,Math.sin(angle*.5),0,Math.cos(angle*.5),
        .16+.16*b,.12+.09*c,.26+.20*d,.73,SPLAT_GROUP_ID.ripples,false);
    }
  }
  // One raindrop sends three rings across the puddle.
  const impact=time-drip.time;
  if(impact<0 && impact>-.50){
    const h=2.16*(1-((impact+.50)/.50)**2);
    waterDrop(frame,drip.x,h,drip.z,.014,.039,1.15);
  }
  for(let ring=0;ring<3;ring++){
    const age=impact-ring*.085;
    if(age<=0 || age>=1.65)continue;
    waterRing(frame,drip.x,drip.z,age*1.28,.39*(1-age/1.65)/(1+ring*.8),132);
  }
  // Cool air catches the shade light. Long, faint layers leave clear water between the lamps.
  for(let i=0;i<200;i++){
    const [a,b,c,d]=motes[i]!;
    const drift=Math.sin(phase+b*TAU);
    const low=i<120;
    const x=low?-3.4+6.9*b+.29*drift:.62+(b-.5)*(1.3+a)+.12*drift;
    const y=low?.09+.21*c+.042*Math.sin(phase+d*TAU):1.42+2.75*a;
    const z=low?.69+2.14*d:-1.34+(d-.5)*1.1;
    const radius=low?.30+c*.22:.085+.22*(1-a);
    pushSplatRaw(frame,x,y,z,radius*(low?2.42:1),radius*(low?.19:1.52),radius,0,0,0,1,
      .049+.025*c,.092+.03*a,.24+.06*d,low?.008:.023,SPLAT_GROUP_ID.steam,false);
  }
  // Each section of steam rises from the place where the bowl was when that vapour left it.
  for(let section=0;section<46;section++) {
    const u=(section+.5)/46;
    const origin=steamOrigin(handoffPose(time-u*1.05));
    const wind=crosswind(time-.52-.44*u);
    const bend=wind*u*u;
    const moon=wind*THREE.MathUtils.smoothstep(u,.34,.85);
    const sway=.042*Math.sin(phase*3-u*6.5)+.09*u*Math.sin(phase*2+u*7);
    for(let strand=0;strand<3;strand++) {
      const twist=phase*(strand===2?2:3)+u*(8.5+strand*.9)+2.09*strand;
      const w=(.032+.052*u+.065*moon)*(strand===2?.52:1);
      const radius=(.010+.036*u)*(1-.23*moon);
      const x=origin.x+sway+u*u*(.14+.035*Math.sin(phase))+w*Math.cos(twist)+bend*(.84+.070*Math.sin(twist));
      const y=origin.y+u*(.57+.09*Math.sin(phase+strand))-.095*bend+.040*bend*Math.cos(twist);
      const z=origin.z+w*Math.sin(twist)-.17*bend;
      const pockets=.5+.5*Math.cos(twist*2.3-u*9);
      const density=(.081+.060*moon)*Math.pow(Math.sin(Math.PI*u),.75)*(1-.42*u)*(1-.67*moon*pockets);
      pushSplatRaw(frame,x,y,z,radius,radius*1.9,radius,0,0,0,1,
        .88-.42*u-.23*moon,.56+.08*u+.26*moon,.28+.40*u+.89*moon,density,SPLAT_GROUP_ID.steam,false);
    }
  }
  for(let i=0;i<motes.length;i++){
    const [a,b,c]=motes[i]!;
    const age=(a+time*4/15)%1;
    const spread=.105*(1+age*1.6);
    const curl=Math.sin(age*9+phase*2+b*2.2)*age*age;
    const x=-2.45+(b-.5)*spread+.25*curl+age*.10;
    const z=.86+(c-.5)*spread+.065*age*Math.cos(age*7+phase*2+b);
    const radius=.023+age*.093;
    pushSplatRaw(frame,x,1.4+age*.7,z,radius,radius*1.35,radius,0,0,0,1,
      .72,.36+age*.17,.22+age*.43,.052*Math.sin(Math.PI*age)*(1-age*.68),SPLAT_GROUP_ID.steam,false);
  }
  // Every tenth drop falls between the counter and the camera.
  for(let i=0;i<74;i++){
    const [a,b,c,d]=motes[i]!;
    const period=15/(7+Math.floor(c*3));
    const fall=(a+time/period)%1;
    const near=i%10===0;
    const dx=near ? (b-.5)*4.6 : -3.6+b*7.4;
    const dz=near ? 2.6+d*2.3 : -1.8+d*4.3;
    if(dx<-.44 && dz<1.45)continue;
    const height=4.9*(1-fall);
    const cone=Math.exp(-1.1*((dx-.67)**2+(dz+1.34)**2));
    const width=near ? .014 : .006;
    waterDrop(frame,dx-.13*fall,height,dz,width,(near ? .037 : .027)+.016*c,.72+.48*cone+.22*b);

    const sinceImpact=fall*period;
    const hitX=dx-.13;
    if(sinceImpact>=.74 || puddleCoverage(hitX,dz)<=0)continue;
    // The phase wraps when the previous drop reaches the water.
    const fade=1-sinceImpact/.74;
    waterRing(frame,hitX,dz,.014+.49*sinceImpact,.58*fade,48);
    if(sinceImpact>.10){
      waterRing(frame,hitX,dz,.49*(sinceImpact-.10),.21*fade,40);
    }else{
      const splashHeight=2.2*sinceImpact*(1-sinceImpact/.10);
      waterDrop(frame,hitX,splashHeight+.006,dz,.012,.013,1.05);
    }
  }
}

export async function createMiniature(canvas:HTMLCanvasElement) {
  const {frame,gloss,ids}=await readModel();
  const moveJoints=poseSurfaces(frame,ids);
  const storefrontStart=frame.count;
  await mountShopSigns(frame);
  const modelCount=frame.count;
  buildLane(frame);
  alignStreet(frame,storefrontStart);
  layPavement(frame);
  const solid=frame.count;
  const renderer=new GaussianSplatRenderer(canvas,frame.capacity,480,[
    {position:new THREE.Vector3(.67,4.22,-1.34),color:new THREE.Vector3(.24,.65,1.17)},
    {position:new THREE.Vector3(-1.36,2.05,1.23),color:new THREE.Vector3(1.34,.73,.41)},
  ]);
  renderer.setMoonlight();
  renderer.webgl.setClearColor(0x080e20,1);
  const camera=new THREE.PerspectiveCamera(46,1.5,.14,75);
  const center=new THREE.Vector3(-.08,2.02,-.06);
  let baseYaw=-.12,basePitch=.265,distance=14.55;
  let cinematic=true, aspect=1.5, visibleDistance=distance;
  let filmed=frameHandoff(0);
  const detach=()=>{
    if(!cinematic)return;
    baseYaw=filmed.yaw;basePitch=filmed.pitch;distance=filmed.distance;
    center.set(...filmed.focus);
    cinematic=false;
  };
  return {
    get count(){return frame.count;},
    detach,
    direct(){cinematic=true;},
    orbit(yaw:number,elevation:number,range:number,focus:readonly number[]){
      baseYaw=yaw; basePitch=elevation; distance=THREE.MathUtils.clamp(range,3.4,24);
      center.set(focus[0]??0,focus[1]??1.5,focus[2]??0);
      cinematic=false;
    },
    zoom(factor:number){detach();distance=THREE.MathUtils.clamp(visibleDistance*factor,3.4,24);},
    resize(w:number,h:number) {
      aspect=w/h;
      const rows=w<500?320:385,cols=Math.max(1,Math.round(rows*aspect));
      renderer.setGridSize(cols,rows);
      renderer.webgl.setSize(cols,rows,false);
      camera.aspect=aspect;
      camera.updateProjectionMatrix();
    },
    draw(seconds:number,look:THREE.Vector2) {
      const time=seconds%LOOP_DURATION;
      const phase=time*TAU/LOOP_DURATION;
      if(cinematic){
        filmed=frameHandoff(phase);
        baseYaw=filmed.yaw;basePitch=filmed.pitch;distance=filmed.distance;
        center.set(...filmed.focus);
      }
      const yaw=baseYaw+look.x*.116;
      const fit=aspect<.98?1.16:1;
      const requested=distance*fit;
      const floorAngle=Math.asin(THREE.MathUtils.clamp((.18-center.y)/requested,-1,1));
      const tilt=THREE.MathUtils.clamp(basePitch+look.y*.063,Math.max(-.32,floorAngle),1.16);
      const dx=Math.sin(yaw)*Math.cos(tilt), dz=Math.cos(yaw)*Math.cos(tilt);
      const r=limitStreetDistance(center.x,center.z,dx,dz,requested);
      visibleDistance=r/fit;
      camera.position.set(center.x+r*dx,center.y+r*Math.sin(tilt),center.z+r*dz);
      camera.lookAt(center);
      frame.count=solid;
      const pose=handoffPose(time);
      const broth=steamOrigin(pose);
      moveJoints(pose);
      mirror(frame,camera.position,phase,modelCount,time);
      weather(frame,time,phase,camera.position,broth);
      renderer.setFocus(r, distance<9?22:10);
      renderer.render(frame,camera,gloss);
    }
  };
}
