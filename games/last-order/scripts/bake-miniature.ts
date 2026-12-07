import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import * as THREE from "three";
import { Sculpt, type Surface, type V } from "../src/film/miniature/sculpt";
import { buildWisteria } from "../src/film/miniature/wisteria";
import { buildBackstreet } from "../src/film/miniature/backstreet";
import { buildAlley } from "../src/film/miniature/alley";
import { buildKitchen } from "../src/film/miniature/kitchen";
import { buildCourier } from "../src/film/miniature/courier";
import { buildChef } from "../src/film/miniature/chef";
import { createRng } from "../src/scene/prng";

const model = new Sculpt();
for (const [subject, build] of [["backstreet",buildBackstreet],["wisteria",buildWisteria],["alley",buildAlley],["kitchen",buildKitchen],["courier",buildCourier],["chef",buildChef]] as const) {
  model.subject = subject;
  build(model);
}
interface Sample {
  x:number; y:number; z:number; nx:number; ny:number; nz:number;
  radius:number; color: THREE.Color; surface:Surface; subject:string; motion:number;
}
const rng = createRng(1855);
const samples: Sample[] = [];
const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), ab = a.clone(), ac = a.clone();
const na = a.clone(), nb = a.clone(), nc = a.clone(), normal = a.clone(), p = a.clone();
const densityBySubject: Record<string,number> = {wisteria:1250,backstreet:320,alley:420,kitchen:810,courier:1750,helmet:1750,chef:4200};
for (const part of model.parts) {
  const g = part.geometry;
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const points = g.getAttribute("position"), normals = g.getAttribute("normal");
  const index = g.index, count = index ? index.count : points.count;
  const color = new THREE.Color(part.surface.color);
  const density = (part.surface.density ?? 1) * Math.max(densityBySubject[part.subject]!, Math.min(22000,.58/(g.userData.strandRadius ?? 1)**2));
  const areas = new Float64Array(count/3);
  let area = 0;
  for (let i=0; i<count; i+=3) {
    a.fromBufferAttribute(points,index?index.getX(i):i);
    b.fromBufferAttribute(points,index?index.getX(i+1):i+1);
    c.fromBufferAttribute(points,index?index.getX(i+2):i+2);
    area += ab.subVectors(b,a).cross(ac.subVectors(c,a)).length()*.5;
    areas[i/3] = area;
  }
  if (!area) continue;
  const n = Math.max(26,Math.ceil(area*density));
  const spacing = Math.sqrt(area/n);
  // Give each triangle its share of samples. A golden-ratio sequence
  // places one point in each equal-area band across that triangle.
  const areaShift=rng.next();
  let first=0;
  for(let tri=0;tri<areas.length;tri++) {
    const end=Math.min(n,Math.floor(areas[tri]!/area*n+areaShift));
    const inTriangle=end-first;
    if(!inTriangle)continue;
    first=end;
    const vi=tri*3, ia=index?index.getX(vi):vi, ib=index?index.getX(vi+1):vi+1, ic=index?index.getX(vi+2):vi+2;
    a.fromBufferAttribute(points,ia); b.fromBufferAttribute(points,ib); c.fromBufferAttribute(points,ic);
    na.fromBufferAttribute(normals,ia); nb.fromBufferAttribute(normals,ib); nc.fromBufferAttribute(normals,ic);
    const edgeShift=rng.next(),bandShift=.22+.56*rng.next();
    for(let site=0;site<inTriangle;site++) {
      const root=Math.sqrt((site+bandShift)/inTriangle);
      const alongEdge=(edgeShift+site*.618033988749895)%1;
      const u=1-root, v=root*alongEdge, w=root-v;
      p.copy(a).multiplyScalar(u).addScaledVector(b,v).addScaledVector(c,w);
      normal.copy(na).multiplyScalar(u).addScaledVector(nb,v).addScaledVector(nc,w).normalize();
      samples.push({x:p.x,y:p.y,z:p.z,nx:normal.x,ny:normal.y,nz:normal.z,
      radius:spacing*rng.range(1.005,1.055),color,surface:part.surface,subject:part.subject,motion:part.motion});
    }
  }
  g.dispose();
}

// Orthographic depth maps retain the silhouettes of adjacent parts for the lighting bake.
class DepthMap {
  readonly d:THREE.Vector3; readonly u:THREE.Vector3; readonly v:THREE.Vector3;
  readonly size=552;
  readonly depths=new Float32Array(this.size*this.size).fill(-100);
  constructor(direction:V) {
    this.d=new THREE.Vector3(...direction).normalize();
    this.u=new THREE.Vector3(0,1,0).cross(this.d).normalize();
    this.v=this.d.clone().cross(this.u);
    for(const s of samples) {
      const {x,y,z,depth}=this.project(s);
      const radius=Math.min(4,Math.max(1,Math.ceil(s.radius*32)));
      for(let j=-radius;j<=radius;j++) for(let i=-radius;i<=radius;i++) {
        if(i*i+j*j>radius*radius || x+i<0 || x+i>=this.size || y+j<0 || y+j>=this.size)continue;
        const at=(y+j)*this.size+x+i;
        if(depth>this.depths[at]!) this.depths[at]=depth;
      }
    }
  }
  private project(s:Sample) {
    const x=s.x,y=s.y-1.55,z=s.z;
    return {x:Math.floor(this.size/2+32*(x*this.u.x+y*this.u.y+z*this.u.z)),
      y:Math.floor(this.size/2+32*(x*this.v.x+y*this.v.y+z*this.v.z)),
      z,depth:x*this.d.x+y*this.d.y+z*this.d.z};
  }
  visibility(s:Sample) {
    const {x,y,depth}=this.project(s);
    const delta=this.depths[y*this.size+x]!-depth;
    return THREE.MathUtils.clamp(1-(delta-.065-s.radius)*8,0,1);
  }
}
const key = new DepthMap([-.42,.86,.72]);
const rim = new DepthMap([.75,.68,-.88]);
const skies = Array.from({length:12},(_,i)=>{
  const yaw=i*Math.PI/6;
  return new DepthMap([Math.sin(yaw), i%2===0?.20:.82, Math.cos(yaw)]);
});
const lights: {at:V; color:V; power:number}[] = [
  {at:[-1.54,2.10,1.44],color:[1,.56,.32],power:.98},
  {at:[-2.98,2.27,1.63],color:[1,.40,.27],power:.46},
  {at:[-.34,1.68,1.44],color:[1,.68,.45],power:.58},
  {at:[.65,4.30,-.91],color:[.19,.39,1],power:3.0},
  {at:[2.80,2.67,-1.42],color:[.060,.40,1],power:1.1},
  {at:[-3.5,3.21,.84],color:[.23,.34,.89],power:.84},
  {at:[1.86,3.33,-3.81],color:[.52,.24,1],power:.74},
  {at:[-2.56,2.69,-4.68],color:[1,.18,.07],power:.41},
  {at:[1.12,3.85,2.47],color:[.12,.37,1],power:.73},
  {at:[-2.79,3.67,1.84],color:[.59,.29,.88],power:.49},

];
// Each light sees six depth maps. Store the closest sampled surface on each ray.
class LampShadow {
  private readonly size=112;
  private readonly depths=new Float32Array(6*this.size*this.size).fill(Infinity);
  private index=0;
  private faceDepth=0;
  constructor(private readonly at:V) {
    for(const sample of samples) {
      this.project(sample);
      const radius=Math.min(3,Math.max(0,Math.floor(sample.radius*this.size/(2*Math.max(.12,this.faceDepth)))));
      const col=this.index%this.size,row=Math.floor(this.index/this.size)%this.size;
      for(let j=-radius;j<=radius;j++)for(let i=-radius;i<=radius;i++){
        if(col+i<0 || col+i>=this.size || row+j<0 || row+j>=this.size)continue;
        const k=this.index+j*this.size+i;
        this.depths[k]=Math.min(this.depths[k]!,this.faceDepth);
      }
    }
  }
  private project(s:Sample) {
    const x=s.x-this.at[0],y=s.y-this.at[1],z=s.z-this.at[2];
    const ax=Math.abs(x),ay=Math.abs(y),az=Math.abs(z);
    let face,u,v;
    if(ax>=ay && ax>=az){face=x>0?0:1;u=z;v=y;this.faceDepth=ax;}
    else if(ay>=az){face=y>0?2:3;u=x;v=z;this.faceDepth=ay;}
    else {face=z>0?4:5;u=x;v=y;this.faceDepth=az;}
    const half=this.size*.5/Math.max(.001,this.faceDepth);
    const col=THREE.MathUtils.clamp(Math.floor(this.size*.5+u*half),0,this.size-1);
    const row=THREE.MathUtils.clamp(Math.floor(this.size*.5+v*half),0,this.size-1);
    this.index=(face*this.size+row)*this.size+col;
  }
  visibility(s:Sample) {
    this.project(s);
    const bias=.074+s.radius*1.7+.012*this.faceDepth;
    const threshold=this.faceDepth-bias;
    let total=0;
    for(const offset of [0,-1,1,-this.size,this.size]){
      const closest=this.depths[this.index+offset]??Infinity;
      total+=THREE.MathUtils.clamp(1+(closest-threshold)*6,0,1);
    }
    return total/5;
  }
}

const lampShadows=lights.map(l=>new LampShadow(l.at));
const localVisibility=new Float32Array(lights.length);
const bytes=Buffer.alloc(8+samples.length*20);
bytes.write("MGS3",0);

let written=0;
const hemi = new Float32Array(skies.length);
for(const s of samples) {
  let open=0, weight=0, visible=0;
  for(let i=0;i<skies.length;i++){
    const sky=skies[i]!, d=sky.d, facing=Math.max(.05,s.nx*d.x+s.ny*d.y+s.nz*d.z);
    hemi[i]=sky.visibility(s); open+=facing*hemi[i]!; weight+=facing; visible+=hemi[i]!;
  }
  const keyLight=key.visibility(s), rimLight=rim.visibility(s);
  if(visible===0 && keyLight===0 && rimLight===0 && s.subject!=="chef" && s.surface.glow===undefined) continue;
  const ao=.24+.76*open/weight;
  const diffuse=(d:THREE.Vector3)=>Math.max(0,s.nx*d.x+s.ny*d.y+s.nz*d.z);
  const warm=(.07+.93*keyLight)*diffuse(key.d)*.112;
  const cool=(.06+.94*rimLight)*diffuse(rim.d)*.71;
  let r=.019*ao+.58*warm+.11*cool, g=.030*ao+.53*warm+.31*cool, b=.078*ao+warm+.91*cool;
  for(const [index,l] of lights.entries()) {
    const visibility=lampShadows[index]!.visibility(s);
    localVisibility[index]=visibility;
    const dx=l.at[0]-s.x,dy=l.at[1]-s.y,dz=l.at[2]-s.z, ds=dx*dx+dy*dy+dz*dz;
    const f=Math.max(0,.12+.88*(dx*s.nx+dy*s.ny+dz*s.nz)/Math.sqrt(Math.max(.001,ds)));
    const v=l.power*f*(.18+.82*visibility)/(.19+ds*(1+.23*ds));
    r+=v*l.color[0];g+=v*l.color[1];b+=v*l.color[2];
  }
  const finish=s.surface.finish;
  const metal=finish==="iron" || finish==="brass" || finish==="glass" || finish==="ceramic" || finish==="paint";
  const fiber=Math.sin(94*s.y+11*s.z+2.5*Math.sin(3*s.x+2*s.z));
  const mottle=.5+.5*Math.cos(16*s.z+14*s.y+3*Math.sin(11*s.x-7*s.z));
  let grain=rng.range(.978,1.022);
  if(finish==="wood") {
    const growth=.5+.5*Math.cos(33*s.z+56*s.y+3.2*Math.sin(5*s.x+1.6*s.z));
    grain*=.82+.16*growth+.045*fiber;
  } else if(finish==="cloth") {
    grain*=.92+.05*Math.cos(88*s.x+29*s.z)*Math.sin(80*s.y)+.04*mottle;
  } else if(finish==="iron" || finish==="brass") {
    grain*=.92+.085*mottle+.025*fiber;
  } else if(finish==="paint" || finish==="stone") {
    grain*=.92+.09*mottle;
  }
  // Warm light spreads under skin. Glazed porcelain carries a soft blue
  // reflection along its upper edge while bare metal has a narrower highlight.
  if(finish==="skin"){
    const scatter=(.19+.13*Math.max(0,s.ny))*ao;
    r+=scatter;g+=scatter*.43;b+=scatter*.36;
  }
  const strongest=Math.max(r,g,b);
  const shoulder=strongest>1.45?(1.45+Math.log1p(strongest-1.45))/strongest:1;
  const glow=s.surface.glow??0;
  const depth=Math.exp(-.12*Math.max(0,-s.z-1));
  r=s.color.r*(r*shoulder*grain+glow)*depth;
  g=s.color.g*(g*shoulder*grain+glow)*depth;
  b=s.color.b*(b*shoulder*grain+glow)*depth;
  if(metal || finish==="stone") {
    const lobe=Math.max(0,-.43*s.nx+.79*s.ny+.43*s.nz);
    const exponent=finish==="ceramic"?9:finish==="stone"?21:16;
    const bounce=Math.pow(lobe,exponent)*(.22+.78*rimLight)*ao*depth;
    r+=.016*bounce;g+=.052*bounce;b+=.105*bounce;
  }
  if (!Number.isFinite(r+g+b)) throw new Error("Invalid baked light at "+[s.x,s.y,s.z]);
  const at=8+written*20;
  [s.x,s.y,s.z].forEach((n,i)=>bytes.writeInt16LE(Math.round(n*5000),at+2*i));
  bytes.writeUInt16LE(Math.min(65535,Math.max(1,Math.round(s.radius*120000))),at+6);
  // Octahedral encoding stores the surfel normal in two bytes.
  const length=Math.abs(s.nx)+Math.abs(s.ny)+Math.abs(s.nz)||1;
  let nx=s.nx/length,ny=s.ny/length;
  if(s.nz<0){const old=nx;nx=(1-Math.abs(ny))*(nx>=0?1:-1);ny=(1-Math.abs(old))*(ny>=0?1:-1);}
  bytes[at+8]=Math.round((nx+1)*127.5);bytes[at+9]=Math.round((ny+1)*127.5);
  [r,g,b].forEach((n,i)=>bytes.writeUInt16LE(THREE.DataUtils.toHalfFloat(Math.min(12,n)),at+10+2*i));
  bytes[at+16]=s.surface.finish==="glass"?194:250;
  const polish=metal?180:s.surface.finish==="stone"?46:s.surface.finish==="food"?78:0;
  bytes[at+17]=Math.round(polish*localVisibility[3]!);
  bytes[at+18]=Math.round(polish*localVisibility[0]!);
  bytes[at+19]=s.motion;
  written++;
}
bytes.writeUInt32LE(written,4);
const blob=gzipSync(bytes.subarray(0,8+written*20),{level:9});
writeFileSync(new URL("../src/film/miniature/night.bin",import.meta.url),blob);
console.log(`${model.parts.length} modeled parts; ${samples.length} surface samples; ${written} exterior splats; ${blob.length} packed bytes.`);
