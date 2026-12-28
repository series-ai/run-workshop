import { Matrix4, Quaternion, Vector3 } from "three";
import { dissolve } from "../direction";
import type { SplatBuffers } from "../../splat/types";

// Each moving part has one owner in the bake and the player.
export const joint = {
  still:0, bowl:1, helmet:2, iris:3, cookHead:4,
  leftSleeve:5,leftForearm:6,leftHand:7,rightSleeve:8,rightForearm:9,rightHand:10,
  upperArm:11,forearm:12,palm:13, curtainLeft:14,curtainMiddle:15,curtainRight:16,
} as const;
export type Joint = typeof joint[keyof typeof joint];

// A single crosswind reaches the counter before it reaches the bowl.
export function crosswind(t:number) {
  return dissolve(5.84,6.34,t)*(1-dissolve(6.61,7.68,t));
}

export function handoffPose(seconds:number) {
  const t=((seconds%15)+15)%15;
  const reach=dissolve(1.15,4.68,t)*(1-dissolve(13.4,14.92,t));
  const lift=dissolve(5.12,7.23,t)*(1-dissolve(10.95,13.32,t));
  const release=dissolve(4.85,6.18,t)*(1-dissolve(11.83,13.31,t));
  const settle=dissolve(4.65,4.99,t)*(1-dissolve(5.02,5.49,t));
  const cook=new Vector3(-.33,.068,-.125).multiplyScalar(1-reach);
  cook.y+=.085*Math.sin(reach*Math.PI);
  cook.addScaledVector(new Vector3(-.28,-.087,-.115),release);
  const waiting=1-dissolve(2.24,4.65,t)*(1-dissolve(13.38,14.75,t));
  const palm=new Vector3(.23,-.16,-.07).multiplyScalar(waiting);
  palm.addScaledVector(new Vector3(.405,.395,-.14),lift);
  const inspect=dissolve(7.31,8.38,t)*(1-dissolve(8.86,9.73,t));
  palm.addScaledVector(new Vector3(.142,.119,-.052),inspect);
  palm.y-=.045*settle;
  const bowl=(t<4.7||t>=13.35?cook:palm).clone();
  const accept=dissolve(4.75,6.60,t)*(1-dissolve(10.7,12.7,t));
  const gaze=dissolve(1.65,4.6,t)*.25+accept*.75-dissolve(12.8,14.9,t)*.25;
  return {time:t,bowl,cook,palm,accept,gaze,inspect};
}

const v=(x:number,y:number,z:number)=>new Vector3(x,y,z);
const identity=new Quaternion();
function inFrame(p:Vector3,angle:number,x:number,y:number,z:number) {
  return p.applyAxisAngle(v(0,1,0),angle).add(v(x,y,z));
}
const chef=(x:number,y:number,z:number)=>inFrame(v(x,y,z),1.055,-1.13,.25,.86);
const mech=(x:number,y:number,z:number)=>inFrame(v(x,y,z),-1.08,1.83,0,.04);
const unit=v(1,1,1);
const bowlBase=v(-.30,1.31,1.34);
const wristAxis=v(-.30,0,-.95).normalize();

export function steamOrigin(pose:ReturnType<typeof handoffPose>) {
  return v(0,.24,0).applyAxisAngle(wristAxis,.095*pose.inspect).add(bowlBase).add(pose.bowl);
}

function around(from:Vector3,to:Vector3,q:Quaternion) {
  const translation=to.clone().sub(from.clone().applyQuaternion(q));
  return new Matrix4().compose(translation,q,unit);
}

// Solve a two-link arm in its rest bending plane. Keep the palm level under the bowl.
function arm(shoulder:Vector3,elbow:Vector3,wrist:Vector3,offset:Vector3) {
  const upper=elbow.clone().sub(shoulder),lower=wrist.clone().sub(elbow);
  const end=wrist.clone().add(offset),aim=end.clone().sub(shoulder);
  const length=Math.min(upper.length()+lower.length()-.00001,Math.max(Math.abs(upper.length()-lower.length())+.00001,aim.length()));
  aim.normalize();
  const along=(upper.lengthSq()-lower.lengthSq()+length*length)/(2*length);
  const restAim=wrist.clone().sub(shoulder).normalize();
  const bend=upper.clone().addScaledVector(restAim,-upper.dot(restAim)).normalize();
  bend.applyQuaternion(new Quaternion().setFromUnitVectors(restAim,aim));
  const middle=shoulder.clone().addScaledVector(aim,along).addScaledVector(bend,Math.sqrt(Math.max(0,upper.lengthSq()-along*along)));
  const spin=(a:Vector3,b:Vector3)=>new Quaternion().setFromUnitVectors(a.normalize(),b.normalize());
  return [
    around(shoulder,shoulder,spin(upper,middle.clone().sub(shoulder))),
    around(elbow,middle,spin(lower,end.clone().sub(middle))),
    around(wrist,end,identity),
  ];
}

export function poseSurfaces(frame:SplatBuffers,ids:Uint8Array) {
  const spans:{id:number;first:number;last:number}[]=[];
  for(let i=0;i<ids.length;){
    const first=i,id=ids[i]!;
    while(i<ids.length && ids[i]===id)i++;
    if(id)spans.push({id,first,last:i});
  }
  const positions=frame.positions.slice(0,ids.length*3);
  const rotations=frame.quaternions.slice(0,ids.length*4);
  const colors=frame.colors.slice(0,ids.length*3);
  const quat=new Quaternion(),normal=new Quaternion(),point=new Vector3();
  return (pose:ReturnType<typeof handoffPose>)=>{
    const mats:Matrix4[]=[];
    const wristTurn=new Quaternion().setFromAxisAngle(wristAxis,.095*pose.inspect);
    mats[joint.bowl]=around(bowlBase,bowlBase.clone().add(pose.bowl),wristTurn);
    const curtainWinds=[0,1,2].map(panel=>crosswind(pose.time-panel*.12));
    for(let panel=0;panel<curtainWinds.length;panel++) {
      const t=pose.time-panel*.12;
      const gust=curtainWinds[panel]!;
      const flutter=1+.13*Math.sin((t-5.84)*15-panel);
      const angle=gust*flutter*(.96-.09*panel);
      const pin=v(-3.22+panel*.462+.21,2.31,1.275);
      mats[joint.curtainLeft+panel]=around(pin,pin,new Quaternion().setFromAxisAngle(v(-1,0,0),angle));
    }
    const hinge=mech(0,2.32,.64);
    mats[joint.helmet]=around(hinge,hinge,new Quaternion().setFromAxisAngle(v(.4713,0,.882).normalize(),.22*pose.gaze+.16*pose.inspect));
    mats[joint.iris]=mats[joint.helmet]!;
    const neck=chef(0,1.30,.16);
    mats[joint.cookHead]=around(neck,neck,new Quaternion().setFromAxisAngle(v(.493,0,-.87).normalize(),-.29*pose.accept+.08*(1-pose.gaze)));
    for(const side of [-1,1]){
      const base=side<0?joint.leftSleeve:joint.rightSleeve;
      const links=arm(chef(side*.157,1.185,.108),chef(side*.236,1.012,.409),chef(side*.137,1.088,.735),pose.cook);
      links.forEach((m,i)=>{mats[base+i]=m;});
    }
    arm(mech(.52,2.23,.25),mech(.62,1.45,.94),mech(.23,1.231,2.40),pose.palm).forEach((m,i)=>{mats[joint.upperArm+i]=m;});
    mats[joint.palm]=around(bowlBase,bowlBase.clone().add(pose.palm),wristTurn);
    for(const {id,first,last} of spans){
      const mat=mats[id]!;
      quat.setFromRotationMatrix(mat);
      const curtainWind=curtainWinds[id-joint.curtainLeft]??0;
      for(let i=first;i<last;i++){
        const k=i*3;
        point.fromArray(positions,k).applyMatrix4(mat);
        if(curtainWind>0) {
          const hem=Math.max(0,2.31-positions[k+1]!);
          point.x+=.47*hem*curtainWind;
        }
        point.toArray(frame.positions,k);
        normal.fromArray(rotations,i*4).premultiply(quat).toArray(frame.quaternions,i*4);
        if(id===joint.iris){
          const a=pose.accept*.37;
          frame.colors[k]=colors[k]!*(1-a)+1.28*a;
          frame.colors[k+1]=colors[k+1]!*(1-a)+.88*a;
          frame.colors[k+2]=colors[k+2]!*(1-a)+.21*a;
        }
      }
    }
  };
}
