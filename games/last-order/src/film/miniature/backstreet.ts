import { BufferGeometry, Float32BufferAttribute } from "three";
import type { Sculpt, Surface, V } from "./sculpt";
import { createRng } from "../../scene/prng";

const steel: Surface = { color: "#41596c", finish: "iron", density: .48 };
const dark: Surface = { color: "#171c2a", finish: "iron", density: .4 };
const mint: Surface = { color: "#638eaa", finish: "light", glow: .68 };
const violet: Surface = { color: "#927fac", finish: "light", glow: .60 };
const amber: Surface = { color: "#ba9061", finish: "light", glow: .70 };
const tau = Math.PI * 2;

function hangingParasol(m: Sculpt) {
  const center: V = [.67, 4.18, -1.34];
  const tilt = -.64, ct = Math.cos(tilt), st = Math.sin(tilt);
  const mount: Surface = {color:"#394252", finish:"paint"};
  const spar: Surface = {color:"#576478", finish:"wood", glow:.12};
  const binding: Surface = {color:"#8d8392", finish:"cloth", glow:.24};
  const gores = 22;

  function world(x:number,y:number,z:number):V {
    const height=y*ct-z*st;
    return [center[0]+x-.09*height,center[1]+height+.09*x,center[2]+y*st+z*ct];
  }
  function fabric(angle:number,r:number,pleat:number,offset=0):V {
    const radius=r*(1.03-.025*pleat*r);
    const y=.30-.35*r**1.7-.052*pleat*r+offset;
    return world(radius*Math.cos(angle),y,radius*Math.sin(angle));
  }

  // Each paper strip crosses one valley and one ridge. The lining faces the street.
  const bands=[.045,.33,.73,1] as const;
  const lining=["#becce0","#91b7d6","#6482ac"];
  const reverse=["#a4b7d5","#8299c1","#686e99"];
  for(const top of [false,true]){
    for(let band=0;band<bands.length-1;band++){
      for(let fold=0;fold<2;fold++){
        const vertices:number[]=[];
        for(let i=0;i<gores;i++){
          const a=(i+fold*.5)*tau/gores,b=a+.5*tau/gores;
          const p=(angle:number,r:number,pleat:number)=>fabric(angle,r,pleat,top?.032:0);
          const near=bands[band]!,far=bands[band+1]!;
          const p0=p(a,near,fold),p1=p(a,far,fold);
          const p2=p(b,far,1-fold),p3=p(b,near,1-fold);
          if(top)vertices.push(...p0,...p2,...p1,...p0,...p3,...p2);
          else vertices.push(...p0,...p1,...p2,...p0,...p2,...p3);
        }
        const g=new BufferGeometry();
        g.setAttribute("position",new Float32BufferAttribute(vertices,3));
        g.computeVertexNormals();
        const colors=fold ? reverse : lining;
        m.mesh(g,{color:top ? (fold?"#4f5e78":"#67758a") : colors[band]!,
          finish:"paper",glow:top?.20:1.08-band*.12,density:2.6});
      }
    }
  }
  const hub=world(0,-.09,0);
  for(let i=0;i<gores;i++){
    const a=i*tau/gores,b=(i+1)*tau/gores;
    m.tube([.05,.36,.68,.99].map(r=>fabric(a,r,0,-.016)),.009,spar);
    m.tube([fabric(a,1,0,.010),fabric((a+b)*.5,1,1,.010),fabric(b,1,0,.010)],.013,binding);
    if(i%2===0)m.rod(hub,fabric(a,.54,0,-.025),.010,.008,spar);
  }
  m.rod(world(0,-.15,0),world(0,.36,0),.037,.054,mount);
  m.rod(world(0,-.10,0),world(0,-.045,0),.067,.056,binding);
  const cap=world(0,.38,0);
  m.rod(cap,[cap[0],5.25,cap[2]],.018,.018,mount);
  m.rod([cap[0]-.10,5.25,cap[2]],[5.57,5.25,-1.82],.043,.048,mount);
  m.rod([4.35,5.25,-1.69],[5.57,4.61,-1.82],.027,.032,mount);
}

function trailingLeaves(m:Sculpt,x:number,y:number,z:number,length:number,seed:number) {
  const rng=createRng(seed);
  const leaves:Surface[]=["#457976","#31675f","#538076","#33526b"].map(color=>({color,finish:"cloth",density:.8}));
  for(let j=0;j<5;j++){
    const sx=x+rng.signed(.28),sz=z+rng.signed(.16),l=length*rng.range(.49,1.05),phase=rng.range(0,tau);
    const p=(u:number):V=>[sx+.08*Math.sin(phase+u*6)+u*.12,y-u*l,sz+.075*Math.cos(phase+u*5)];
    m.tube([p(0),p(.32),p(.68),p(1)],.011,steel);
    for(let k=0;k<10;k++){
      const u=(k+.4)/10,[px,py,pz]=p(u),s=k%2?1:-1;
      const size=(1-u*.55)*rng.range(.063,.113);
      m.oval([px+s*size*.46,py-.034,pz+.018],[size*.48,size,.018],leaves[(k+j)%leaves.length]!,[.32,phase,s*.75]);
    }
  }
}

export function buildBackstreet(m:Sculpt) {
  const rng=createRng(7259);
  // A doorway and blade signs mark successive distances into the lane.
  for(const [x,y,z,mat] of [[2.18,3.25,-4.01,violet],[-2.21,2.84,-5.03,amber]] as const) {
    m.box([x,y,z],[.40,1.03,.14],dark,.038);
    m.rod([x-.14,y-.45,z+.09],[x-.14,y+.44,z+.09],.013,.013,mat);
    for(let k=0;k<3;k++){
      const h=y+.29-k*.27;
      m.tube([[x-.073,h,z+.086],[x+.10,h,z+.086],[x+.061,h-.10,z+.086],[x-.023,h-.16,z+.086]],.014,mat);
    }
  }
  for(let j=0;j<2;j++){
    const z=-2.8-j*1.36,h=4.69+.23*j;
    m.tube([[-3.58,h,z],[-2.15,h-.45,z-.10],[.14,h-.65-rng.next()*.29,z+.16],[2.07,h-.49,z],[3.53,h+.13,z+.13]],j===0?.014:.010,dark);
  }
  trailingLeaves(m,3.07,4.48,-1.61,1.29,4237);
  trailingLeaves(m,-3.62,3.68,-1.79,.99,1234);
  // Wet weeds collect in cracks around the low marker lights.
  for (const [x,z,light] of [[2.63,1.34,violet],[-3.47,1.50,amber],[2.92,-1.00,mint]] as const) {
    m.lathe([x,.11,z],[[.094,0],[.100,.07],[.067,.09],[.063,.26],[.102,.27],[.104,.31],[.069,.36],[0,.36]],steel);
    m.ring([x,.39,z],[0,1,0],.080,.021,light);
    for(let j=0;j<12;j++){
      const a=rng.range(0,tau),r=rng.range(.16,.42),h=rng.range(.065,.187);
      const px=x+r*Math.cos(a),pz=z+r*Math.sin(a);
      m.oval([px,.14+h*.6,pz],[.020,h,.014],{color:j%3?"#327877":"#578881",finish:"cloth"},[.42*Math.cos(a),a,.52*Math.sin(a)]);
    }
  }
  m.tube([[-3.78,.24,1.05],[-3.76,2.20,1.03],[-3.79,3.97,.68],[-3.71,4.33,.36],[-3.64,4.39,-1.45]],.097,steel);
  for(let k=0;k<4;k++)m.ring([-3.77,.80+k*.77,1.02-k*.071],[0,1,0],.105,.026,steel);
  trailingLeaves(m,-3.75,4.08,.69,1.11,6553);
  hangingParasol(m);
}
