import { createRng } from "../../scene/prng";
import { pushSplatRaw } from "../../splat/splat-buffer";
import { SPLAT_GROUP_ID, type SplatBuffers, type Vec3Tuple } from "../../splat/types";

type Triple = Vec3Tuple;

const iron: Triple = [.014,.022,.037];
const sill: Triple = [.035,.044,.068];
const recess: Triple = [.003,.005,.012];
const zinc: Triple = [.036,.056,.086];
const oxide: Triple = [.060,.031,.030];
const straw: Triple = [.62,.31,.115];
const paleBlue: Triple = [.13,.28,.36];

export function buildLane(frame: SplatBuffers): void {
  const rng = createRng(817104);

  function sample(x:number,y:number,z:number,sx:number,sy:number,sz:number,color:Triple,light=1) {
    light *= .23 + .19*Math.exp(-.08*z*z-.09*(y-2.4)**2);
    pushSplatRaw(frame,x,y,z,sx,sy,sz,0,0,0,1,color[0]*light,color[1]*light,color[2]*light,
      .96,SPLAT_GROUP_ID.alley,false);
  }

  // Draw only exposed faces. Small returns let the window frames cast a dark edge.
  function block(x:number,y:number,z:number,w:number,h:number,d:number,color:Triple,side:number,step=.115) {
    const u=Math.ceil(w/step),v=Math.ceil(h/step),n=Math.ceil(d/step);
    const dx=w/u,dy=h/v,dz=d/n;
    const x0=x-w/2,y0=y-h/2,z0=z-d/2;
    for(let j=0;j<v;j++) for(let k=0;k<n;k++) {
      sample(x-side*w/2,y0+(j+.5)*dy,z0+(k+.5)*dz,.012,dy*.76,dz*.76,color,rng.range(.91,1.07));
    }
    for(const end of [-1,1]) for(let i=0;i<u;i++) for(let j=0;j<v;j++) {
      sample(x0+(i+.5)*dx,y0+(j+.5)*dy,z+end*d/2,dx*.78,dy*.76,.010,color,end>0?.77:.60);
    }
    for(const end of [-1,1]) for(let i=0;i<u;i++) for(let k=0;k<n;k++) {
      sample(x0+(i+.5)*dx,y+end*h/2,z0+(k+.5)*dz,dx*.78,.010,dz*.78,color,end>0?1.15:.44);
    }
  }

  function pipe(a:Triple,b:Triple,r:number,color:Triple) {
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    const length=Math.hypot(dx,dy,dz);
    const steps=Math.max(1,Math.ceil(length/.19)), span=length/steps;
    const qw=Math.sqrt(Math.max(0,(1+dy/length)/2));
    const qx=qw>.0001?dz/(2*length*qw):1;
    const qz=qw>.0001?-dx/(2*length*qw):0;
    for(let k=0;k<steps;k++) {
      const f=(k+.5)/steps;
      pushSplatRaw(frame,a[0]+f*dx,a[1]+f*dy,a[2]+f*dz,r,span*.73,r,qx,0,qz,qw,
        color[0]*.31,color[1]*.31,color[2]*.31,.98,SPLAT_GROUP_ID.alley,false);
    }
  }

  function cable(a:Triple,b:Triple,sag:number,r:number) {
    let start=a;
    for(let j=1;j<=14;j++) {
      const f=j/14;
      const end:Triple=[a[0]+(b[0]-a[0])*f, a[1]+(b[1]-a[1])*f-4*f*(1-f)*sag, a[2]+(b[2]-a[2])*f];
      pipe(start,end,r,iron);
      start=end;
    }
  }

  // Each bay has its own setback, storey height, finish, and ground-floor opening.
  for(const side of [-1,1]) {
    const limits=side<0?[-28,-21,-14,-8,-2.1,3.6,9.3,15.5]:[-28,-23.4,-17,-10.3,-4.4,1.9,6.9,15.5];
    for(let bay=0;bay<limits.length-1;bay++) {
      const back=limits[bay]!,front=limits[bay+1]!,span=front-back,mid=(back+front)/2;
      const x=side*(side<0?4.32+rng.range(0,.25):3.97+rng.range(0,.26));
      const height=rng.range(9.8,13.4),storey=rng.range(3.2,3.9);
      const redBrick=(bay+(side<0?1:0))%3===0;
      const wall:Triple=redBrick?[.038,.026,.039]:side>0?[.019,.028,.048]:[.029,.028,.047];
      const step=back < -10 ? .217 : .145;
      const rows=Math.ceil(height/step), cols=Math.ceil(span/step);
      const dh=height/rows,dz=span/cols;
      const shade=rng.range(.58,1.04);
      const drainZ=front-.32;
      for(let j=0;j<rows;j++) for(let k=0;k<cols;k++) {
        const y=(j+.5)*dh,z=back+(k+.5)*dz;
        const brickRow=Math.floor(y/.26);
        const jointY=y/.26-brickRow;
        const jointZ=(z-back)/.72+brickRow*.5;
        const mortar=redBrick && (jointY<.12 || jointZ-Math.floor(jointZ)<.07);
        const streak=Math.max(0,Math.sin(17*z+.38*Math.sin(y*.8)+Math.cos(z*4.7)));
        const leak=Math.exp(-5*(z-drainZ+.09*Math.sin(y))**2);
        const stain=.88+.15*Math.cos(z*1.8+y*.21)-.13*streak**4-.41*leak;
        const ledgeShadow=y<storey ? 1-.44*Math.exp(-3.2*(storey-y)) : 1;
        const foot=.45+.55*Math.min(1,y/.84);
        // The hood cuts off the pool above the lamp. The beam widens down the render.
        const below=2.96-y;
        const lamp=below>0 ? Math.exp(-((z-mid-.24)**2)/(.10+.53*below)**2-.49*below) : 0;
        const bounce=Math.exp(-.11*z*z-.26*(y-1.2)**2);
        const value=shade*stain*foot*ledgeShadow*(mortar?.60:1)*rng.range(.81,1.11);
        const c:Triple=[wall[0]*value+lamp*(side>0?.031:.18)+bounce*(side>0?.005:.040),
          wall[1]*value+lamp*(side>0?.065:.085)+bounce*(side>0?.014:.018),
          wall[2]*value+lamp*(side>0?.102:.033)+bounce*(side>0?.036:.010)];
        sample(x,y,z,.025,dh*.86,dz*.86,c);
      }

      // Pilasters and the raised base carry the wall past the edge of each unit.
      block(x-side*.045,.28,mid,.12,.55,span,iron,side,.18);
      block(x-side*.055,height/2,front-.07,.17,height,.15,sill,side,.20);
      block(x-side*.10,storey-.08,mid,.25,.18,span+.08,sill,side,.17);

      const shutter=(bay+(side>0?0:1))%3!==0;
      const doorZ=mid+(shutter?0:-.49), doorW=shutter?Math.min(span-.96,3.50):1.26;
      block(x-side*.035,1.40,doorZ,.10,2.80,doorW+.15,recess,side,.16);
      if(shutter) {
        for(let j=0;j<26;j++) {
          const y=.10+j*.096;
          const color:Triple=side>0?[.015,.029,.047]:[.035,.026,.036];
          const steps=Math.ceil(doorW/.115);
          for(let k=0;k<steps;k++) {
            const u=(k+.5)/steps, z=mid+(u-.5)*doorW;
            const lamp=Math.exp(-2.7*(z-mid-.24)**2-1.1*(2.70-y)**2);
            const scuff=.66+.14*Math.sin(27*u+.2*y)+.17*Math.sin(j*.97)+.13*y;
            const patina:Triple=[color[0]*scuff+lamp*(side>0?.016:.100),
              color[1]*scuff+lamp*(side>0?.035:.053),color[2]*scuff+lamp*(side>0?.055:.022)];
            sample(x-side*.116,y,z,.019,.043,.118,patina,rng.range(.93,1.09));
          }
        }
        block(x-side*.17,2.73,mid,.34,.28,doorW+.37,zinc,side);
      } else {
        block(x-side*.10,1.26,doorZ,.085,2.49,doorW-.12,side>0?iron:oxide,side,.15);
        block(x-side*.15,1.80,doorZ,.034,.82,doorW*.69,bay%2?paleBlue:recess,side);
        block(x-side*.18,1.80,doorZ,.028,.82,.048,iron,side);
        pipe([x-side*.20,.85,doorZ+.46],[x-side*.20,1.14,doorZ+.46],.031,sill);
        for(let j=0;j<6;j++) block(x-side*.16,.46+j*.059,doorZ,.03,.028,.44,iron,side);
      }
      for(const end of [-1,1]) block(x-side*.125,1.38,doorZ+end*(doorW/2+.07),.15,2.74,.09,sill,side,.17);

      const lit=side>0?paleBlue:straw;
      block(x-side*.21,2.96,doorZ+.24,.38,.12,.64,iron,side);
      block(x-side*.24,2.91,doorZ+.24,.33,.035,.49,lit,side);
      const pipeZ=front-.32;
      pipe([x-side*.21,.10,pipeZ],[x-side*.21,storey+.48,pipeZ],.065,side>0?zinc:oxide);
      pipe([x-side*.21,storey+.48,pipeZ],[x-side*.35,storey+.79,pipeZ-.18],.063,side>0?zinc:oxide);
      pipe([x-side*.35,storey+.79,pipeZ-.18],[x-side*.35,height,pipeZ-.18],.063,side>0?zinc:oxide);
      for(let j=0;j<5;j++) block(x-side*.20,.36+j*.80,pipeZ,.19,.056,.14,iron,side);

      for(let level=0;level<3;level++) {
        const cy=storey+1.06+level*2.54;
        if(cy+.8>=height) continue;
        for(let j=0;j<2;j++) {
          const wz=mid+(j===0?-.23:.23)*span,width=rng.range(1.12,1.64);
          block(x-side*.045,cy,wz,.13,1.38,width+.16,recess,side,.14);
          const occupied=rng.next()<(bay%3===1?.36:.19);
          const pane:Triple=occupied?(rng.next()<.50?[.18,.089,.044]:[.048,.095,.145]):[.009,.019,.038];
          block(x-side*.114,cy,wz,.026,1.18,width-.04,pane,side,.145);
          block(x-side*.14,cy,wz,.05,1.34,.067,iron,side,.135);
          block(x-side*.14,cy+.23,wz,.047,.063,width,iron,side,.135);
          block(x-side*.17,cy-.69,wz,.36,.10,width+.30,sill,side,.145);
          if(occupied) {
            const edge=wz+width*.25, curtain:Triple=[pane[0]*.33,pane[1]*.38,pane[2]*.45];
            block(x-side*.135,cy+.04,edge,.025,1.09,width*.27,curtain,side);
          }
        }
      }
      // A galvanized rain hood and bent stays shelter the nearer service doors.
      if((side>0 && bay===5) || (side<0 && bay===4)) {
        const wy=3.06, wz=mid-.14, width=doorW+.69;
        for(let slat=0;slat<9;slat++) {
          const run=(slat+.5)*.111;
          const color:Triple=side>0?[.021,.075,.084]:[.082,.047,.050];
          block(x-side*(.18+run),wy+.16-run*.23,wz,.128,.052,width,color,side,.18);
        }
        block(x-side*1.18,wy-.09,wz,.073,.12,width+.08,zinc,side);
        for(const end of [-1,1]) {
          const z=wz+end*(width*.5-.20);
          pipe([x-side*.14,wy-.56,z],[x-side*1.15,wy-.08,z],.023,zinc);
        }
      }
      if((side<0 && bay===5) || (side>0 && (bay===4 || bay===6))) {
        const sz=back+.48;
        block(x-side*.14,1.24,sz,.28,.77,.59,oxide,side,.095);
        block(x-side*.30,1.23,sz,.055,.69,.53,[.047,.060,.065],side,.095);
        block(x-side*.34,1.38,sz+.038,.022,.108,.215,[.21,.183,.126],side,.047);
        block(x-side*.35,1.21,sz-.18,.05,.118,.033,iron,side);
        for(const offset of [-.12,.04,.16]) {
          pipe([x-side*.14,.075,sz+offset],[x-side*.14,.84,sz+offset],.018,zinc);
        }
      }
      // Shallow compressor boxes, their louvers and lines break up the roofline.
      if(bay%2===0) {
        const z=mid-span*.28,y=storey+.26;
        block(x-side*.33,y,z,.68,.59,1.11,zinc,side);
        for(let j=0;j<6;j++) block(x-side*.69,y-.19+j*.075,z,.019,.031,.80,iron,side,.14);
        pipe([x-side*.36,y-.27,z-.44],[x-side*.36,y-.66,z-.44],.032,oxide);
      }
    }
  }

  for(const [z,h,offset,sag] of [[4.75,4.63,-1.04,.44],[-1.5,5.4,-.32,.63],[-7.5,4.83,1.1,.87],[-14.4,5.8,-1.4,.64],[-20.2,4.9,.65,.47]]) {
    for(let i=0;i<2;i++) cable([-4.3,h!+i*.12,z!+i*.17],[4.13,h!+.27+i*.11,z!+offset!+i*.21],sag!+i*.069,i?.017:.024);
  }

  // A high service crossing leaves an open passage beneath its girders.
  const bridgeZ=-12.6;
  block(0,4.62,bridgeZ,8.42,.26,1.15,iron,1,.18);
  for(const offset of [-.52,.52]) {
    const z=bridgeZ+offset;
    pipe([-4.2,5.59,z],[4.2,5.59,z],.045,zinc);
    pipe([-4.2,4.96,z],[4.2,4.96,z],.032,sill);
    for(let i=0;i<12;i++) pipe([-4.05+i*.74,4.67,z],[-4.05+i*.74,5.59,z],.024,sill);
  }

  // The lane turns in front of a shaded apartment block.
  for(let j=0;j<44;j++) for(let i=0;i<59;i++) {
    const x=(i-29)*.28,y=(j+.5)*.28;
    const col=Math.floor((x+10)/2.16),row=Math.floor(y/2.50);
    const window=(x+10)%2.16>.40 && (x+10)%2.16<1.61 && y%2.5>.64 && y%2.5<1.80;
    const lit=window && (row*7+col*3)%5===1;
    const color:Triple=lit?[.20,.13,.089]:window?[.052,.087,.12]:[.043,.058,.089];
    sample(x,y,-29,.23,.23,.02,color,rng.range(.88,1.10));
  }
}
