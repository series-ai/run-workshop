import { joint } from "./handoff";
import * as THREE from "three";
import type { Sculpt, Surface, V } from "./sculpt";

const ivory: Surface = { color: "#e5cfac", finish: "ceramic" };
const chine: Surface = { color: "#a89e84", finish: "paint" };
const ochre: Surface = { color: "#d18a40", finish: "paint" };
const red: Surface = { color: "#b85032", finish: "paint" };
const rubber: Surface = { color: "#19292e", finish: "iron" };
const iron: Surface = { color: "#455356", finish: "iron" };
const silver: Surface = { color: "#adb5a7", finish: "iron" };
const brass: Surface = { color: "#cb9e61", finish: "brass" };
const cloak: Surface = { color: "#2a5d59", finish: "cloth" };
const edge: Surface = { color: "#70817a", finish: "cloth" };
const strap: Surface = { color: "#573b2e", finish: "cloth" };
const canvas: Surface = { color: "#c98c56", finish: "cloth" };
const jade: Surface = { color: "#65ecd7", finish: "light", glow: .85 };
const lens: Surface = { color: "#178c8d", finish: "glass", glow: .34 };
const chalk: Surface = { color: "#eee0bb", finish: "paper" };
const tau = Math.PI * 2;
const up: V = [0, 1, 0];
const origin: V = [0, 0, 0];

function tuple(v: THREE.Vector3): V { return [v.x, v.y, v.z]; }
function vector(p: V) { return new THREE.Vector3(...p); }
function rotation(p: V) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(...p)); }

/** Positions in each assembly use its hinge as the origin. Forward is local +Z. */
class Assembly {
  constructor(readonly m: Sculpt, readonly center: THREE.Vector3, readonly q: THREE.Quaternion) {}
  pos(p: V): V { return tuple(vector(p).applyQuaternion(this.q).add(this.center)); }
  axis(p: V): V { return tuple(vector(p).applyQuaternion(this.q)); }
  angles(turn: V = origin): V {
    const e = new THREE.Euler().setFromQuaternion(this.q.clone().multiply(rotation(turn)));
    return [e.x, e.y, e.z];
  }
  child(p: V, turn: V = origin) {
    return new Assembly(this.m, vector(this.pos(p)), this.q.clone().multiply(rotation(turn)));
  }
  oval(p: V, radii: V, skin: Surface, turn: V = origin) {
    this.m.oval(this.pos(p), radii, skin, this.angles(turn));
  }
  box(p: V, size: V, skin: Surface, bevel: number, turn: V = origin) {
    this.m.box(this.pos(p), size, skin, bevel, this.angles(turn));
  }
  rod(a: V, b: V, ra: number, rb: number, skin: Surface) {
    this.m.rod(this.pos(a), this.pos(b), ra, rb, skin);
  }
  ring(p: V, axis: V, r: number, thickness: number, skin: Surface) {
    this.m.ring(this.pos(p), this.axis(axis), r, thickness, skin);
  }
  tube(points: V[], r: number, skin: Surface) {
    this.m.tube(points.map(p => this.pos(p)), r, skin);
  }
  mesh(g: THREE.BufferGeometry, skin: Surface) {
    g.applyQuaternion(this.q);
    g.translate(this.center.x, this.center.y, this.center.z);
    this.m.mesh(g, skin);
  }
}

function bandPoint(radii: V, latitude: number, longitude: number, scale = 1): V {
  return [scale * radii[0] * Math.sin(latitude) * Math.sin(longitude),
    scale * radii[1] * Math.cos(latitude),
    scale * radii[2] * Math.sin(latitude) * Math.cos(longitude)];
}

/** A pressed shell has an outer face, an inner face, and a folded edge on each cut. */
function shell(part: Assembly, radii: V, top: number, bottom: number, from: number, to: number, skin: Surface) {
  const cols = Math.max(5, Math.ceil((to - from) / .17));
  const rows = Math.max(3, Math.ceil((bottom - top) / .15));
  const width = cols + 1, side = width * (rows + 1);
  const points: number[] = [], triangles: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => triangles.push(a, b, c, a, c, d);
  for (const scale of [1, .94]) {
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      points.push(...bandPoint(radii, top + (bottom - top) * j / rows, from + (to - from) * i / cols, scale));
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * width + i;
    quad(a, a + width, a + width + 1, a + 1);
    quad(a + side, a + 1 + side, a + width + 1 + side, a + width + side);
  }
  for (let i = 0; i < cols; i++) {
    quad(i, i + 1, side + i + 1, side + i);
    const k = rows * width + i;
    quad(k + 1, k, side + k, side + k + 1);
  }
  for (let j = 0; j < rows; j++) {
    const a = j * width, b = a + cols;
    quad(a + width, a, a + side, a + side + width);
    quad(b, b + width, b + side + width, b + side);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  part.mesh(geometry, skin);
}

function bearing(part: Assembly, p: V, side: number, radius: number) {
  const joint = part.child(p);
  joint.rod([0,0,0], [side*.07,0,0], radius, radius*.94, rubber);
  joint.rod([side*.07,0,0], [side*.093,0,0], radius*.82, radius*.77, iron);
  joint.ring([side*.096,0,0], [1,0,0], radius*.53, radius*.085, brass);
  joint.rod([side*.09,0,0], [side*.115,0,0], radius*.28, radius*.21, silver);
}

function helmet(body: Assembly) {
  const head = body.child([0,2.66,.87], [.34,.42,-.07]);
  const r: V = [.51,.48,.54];
  head.oval([0,0,-.005], [.49,.455,.512], rubber);
  const panels = [[-.53,.53,ivory],[.55,1.85,ivory],[1.87,3.12,chine],
    [3.15,4.41,chine],[4.44,5.73,ivory]] as const;
  for (const [a,b,skin] of panels) shell(head,r,.055,1.71,a,b,skin);
  head.oval([0,.467,0], [.126,.026,.127], ivory);

  // The cheek plates leave a gap around the optical mount.
  for (const side of [-1,1]) {
    const a = side < 0 ? -2.49 : .65;
    const b = side < 0 ? -.65 : 2.49;
    shell(head, [.495,.458,.52], 1.765,2.43,a,b, side > 0 ? ivory : chine);
    bearing(head,[side*.478,-.024,-.055],side,.183);
    head.tube([[side*.36,-.27,-.12],[side*.33,-.42,-.24],[side*.21,-.51,-.29]],.044,rubber);
  }
  const optic = head.child([0,-.082,.438],[.22,0,0]);
  optic.rod([0,0,-.082],[0,0,.071],.285,.271,rubber);
  optic.ring([0,0,.065],[0,0,1],.244,.033,brass);
  optic.rod([0,0,.064],[0,0,.093],.222,.211,iron);
  body.m.motion=joint.iris;
  optic.ring([0,0,.096],[0,0,1],.189,.021,jade);
  body.m.motion=joint.helmet;
  optic.oval([0,0,.092],[.169,.172,.071],lens);
  for(let i=0;i<9;i++){
    const a=i*Math.PI*2/9;
    optic.tube([[.135*Math.cos(a),.135*Math.sin(a),.145],[.095*Math.cos(a+.27),.095*Math.sin(a+.27),.162],[.071*Math.cos(a+.46),.071*Math.sin(a+.46),.166]],.0065,brass);
  }
  body.m.motion=joint.iris;
  optic.ring([0,0,.165],[0,0,1],.067,.009,jade);
  body.m.motion=joint.helmet;
  optic.oval([0,0,.16],[.054,.054,.015],rubber);
  optic.oval([-.047,.051,.158],[.029,.025,.007],chalk);
  // The split postal stripe crosses the crown and remains visible from above.
  shell(head,[.516,.487,.546],.26,1.18,-.33,-.12,red);
  shell(head,[.516,.487,.546],.26,1.18,-.075,-.015,ochre);
  for (let i = 0; i < 3; i++)
    head.box([(i-1)*.106,.042,-.514],[.071,.026,.022],rubber,.008);
}

function torso(body: Assembly) {
  const core=body.child([0,1.98,.20],[.21,0,0]);
  core.oval([0,0,0],[.53,.65,.40],iron);
  shell(core,[.571,.668,.447],.41,1.91,-1.25,1.25,ivory);
  for(let i=0;i<4;i++) {
    const y=-.37+i*.09;
    core.box([0,y,.346+i*.018],[.56+.036*i,.042,.047],rubber,.014);
  }
  core.box([-.18,.14,.430],[.20,.134,.027],red,.015);
  core.box([-.18,.14,.447],[.117,.029,.014],chalk,.004);
  body.oval([0,1.18,0],[.49,.33,.36],rubber);
  body.rod([0,1.23,.05],[0,1.60,.13],.31,.32,iron);
  for (let i=0;i<4;i++) body.ring([0,1.29+i*.075,.063+i*.019],up,.309,.028,rubber);
  body.rod([0,2.33,.37],[0,2.64,.70],.205,.193,iron);
  for(const s of [-1,1]) body.tube([[s*.25,2.13,.22],[s*.25,2.38,.42],[s*.17,2.48,.67]],.047,rubber);
}

function legs(body: Assembly) {
  for(const s of [-1,1]) {
    // One boot is planted. The other shin folds underneath the load.
    const planted = s > 0;
    const hip: V = [s*.33,1.19,.02];
    const knee: V = [s*(planted?.49:.39),planted?.73:.39,planted?.52:.42];
    const ankle: V = [s*(planted?.50:.43),.30,planted?.56:-.42];
    body.rod(hip,knee,.205,.253,rubber);
    body.rod([hip[0],hip[1]-.04,hip[2]+.01],[knee[0],knee[1]+.09,knee[2]-.08],.251,.279,chine);
    body.oval([knee[0],knee[1]+.04,knee[2]+.082],[.288,.258,.261],ivory,[-.19,0,s*.08]);
    bearing(body,[knee[0]+s*.242,knee[1],knee[2]],s,.146);
    body.rod(knee,ankle,.151,.149,rubber);
    body.rod([knee[0],knee[1]-.028,knee[2]-.063],ankle,.192,.178,ochre);
    for(const rib of [-1,1]) body.rod([knee[0]+rib*.114,knee[1]-.033,knee[2]-.083],
      [ankle[0]+rib*.113,ankle[1],ankle[2]-.089],.027,.034,silver);
    const foot = body.child([ankle[0],.195,ankle[2]+.09],[0,s*.12,0]);
    foot.box([0,-.019,0],[.446,.113,.627],rubber,.050);
    foot.box([0,.069,.038],[.412,.17,.568],chine,.067);
    foot.box([0,.085,.19],[.416,.145,.296],ivory,.055);
    for(const x of [-.12,0,.12]) foot.box([x,.035,.32],[.045,.052,.026],iron,.009);
  }
}

function shoulders(body: Assembly) {
  for (const s of [-1,1]) {
    const shoulder=body.child([s*.53,2.27,.23],[.12,0,s*-.13]);
    shoulder.oval(origin,[.315,.314,.316],rubber);
    shell(shoulder,[.355,.367,.381],.065,1.73,-Math.PI,Math.PI,ochre);
    shell(shoulder,[.358,.371,.385],1.29,1.48,-Math.PI,Math.PI,ivory);
  }
}

function arms(body: Assembly) {
  // The forearm sits below the bowl. The other hand braces on the raised knee.
  const fingers = body.child([.23,1.231,2.40],[-.07,.063,-.04]);
  const elbow: V = [.62,1.45,.94];
  body.m.motion=joint.upperArm;
  body.rod([.52,2.23,.25],elbow,.147,.138,rubber);
  body.rod([.535,2.11,.35],[.594,1.64,.766],.172,.145,chine);
  for(const x of [.48,.665]) {
    body.rod([x,2.09,.36],[x,1.68,.72],.035,.041,iron);
    body.rod([x,1.72,.69],[x,1.48,.91],.027,.027,silver);
  }
  body.oval(elbow,[.192,.187,.18],iron);
  bearing(body,[.77,1.45,.94],1,.122);
  body.m.motion=joint.forearm;
  body.rod(elbow,[.24,1.23,2.31],.136,.119,rubber);

  const cuffStart = vector([.605,1.45,.98]);
  const cuffEnd = vector([.313,1.27,1.98]);
  const axis = cuffEnd.clone().sub(cuffStart);
  const length = axis.length();
  const profile = [
    [0,0],[.155,0],[.216,.075],[.228,.17],[.208,.43],
    [.174,.74],[.166,.82],[.128,.963],[.119,1],[0,1],
  ];
  const cuff = new THREE.LatheGeometry(profile.map(([r,t]) =>
    new THREE.Vector2(r!,t!*length)), 20);
  cuff.scale(.91,1,1.08);
  cuff.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(vector(up),axis.normalize()));
  cuff.translate(cuffStart.x,cuffStart.y,cuffStart.z);
  body.mesh(cuff,ivory);
  const stripeStart=tuple(cuffStart.clone().lerp(cuffEnd,.65));
  const stripeEnd=tuple(cuffStart.clone().lerp(cuffEnd,.73));
  body.rod(stripeStart,stripeEnd,.198,.192,red);
  body.rod([.318,1.276,1.965],[.245,1.23,2.24],.131,.142,iron);
  body.rod([.264,1.24,2.17],[.23,1.23,2.32],.145,.147,chine);
  body.tube([[.785,1.44,.99],[.744,1.43,1.25],[.565,1.33,1.75],[.404,1.27,2.12]],.031,rubber);
  body.m.motion=joint.palm;
  fingers.box(origin,[.37,.145,.39],iron,.047);
  fingers.box([0,.016,.018],[.355,.104,.325],ivory,.039);
  for (let i=0;i<4;i++) {
    const x=(i-1.5)*.092;
    const reach=.25+.08*Math.sin((i+.5)*Math.PI/4);
    fingers.box([x,.003,.205],[.078,.096,.12],rubber,.026);
    fingers.box([x,.035,reach],[.083,.093,.144],ivory,.028,[-.15,0,-x*.08]);
    fingers.box([x,.078,reach+.088],[.074,.084,.103],chine,.027,[-.38,0,0]);
  }
  fingers.rod([-.15,.015,-.11],[-.245,.084,.014],.075,.066,ivory);
  fingers.oval([-.25,.109,.072],[.059,.064,.086],chine);

  body.m.motion=joint.still;
  const backElbow: V=[-.59,1.63,-.13], backWrist: V=[-.48,1.02,.43];
  body.rod([-.53,2.16,.20],backElbow,.157,.131,iron);
  body.rod([-.55,2.09,.16],[-.59,1.78,-.065],.18,.146,chine);
  body.oval(backElbow,[.159,.153,.16],rubber);
  bearing(body,[-.72,1.63,-.13],-1,.11);
  body.rod(backElbow,backWrist,.172,.134,ivory);
  body.box([-.46,.95,.47],[.243,.182,.231],iron,.047);
  for(let i=0;i<4;i++)
    body.oval([-.564+i*.066,.844,.515+Math.sin(i)*.022],[.039,.131,.055],chine,[.30,0,0]);
}

function cape(body: Assembly) {
  // Double the hem to give the cloth a thickness and an inside color at the corners.
  const sections=26, rows=5;
  const points: number[]=[], indices: number[]=[];
  const hem: V[]=[];
  for(let j=0;j<=rows;j++) {
    const t=j/rows;
    for(let i=0;i<=sections;i++) {
      const a=1.05+4.18*i/sections;
      const drape=Math.sin((a-1.05)/4.18*Math.PI);
      const pleat=.042*Math.sin(a*11)*t;
      const x=(.39+.35*Math.sin(t*Math.PI*.76)+pleat)*Math.sin(a);
      const z=.34+(.35+t*.62+pleat)*Math.cos(a);
      const y=2.63-t*(.46+1.18*drape)+.038*Math.sin(a*8+.4)*t;
      points.push(x,y,z);
      if(j===rows) hem.push([x,y,z]);
    }
  }
  const count=points.length/3;
  for(let i=0;i<count;i++) points.push(points[i*3]!*.975,points[i*3+1]!-.013,points[i*3+2]!*.975);
  const quad=(a:number,b:number,c:number,d:number)=>indices.push(a,b,c,a,c,d);
  for(let j=0;j<rows;j++) for(let i=0;i<sections;i++) {
    const a=j*(sections+1)+i,b=a+sections+1;
    quad(a,b,b+1,a+1); quad(a+count,a+count+1,b+count+1,b+count);
  }
  for(let i=0;i<sections;i++) {
    const a=rows*(sections+1)+i;
    quad(a+1,a,a+count,a+count+1); quad(i,i+1,i+count+1,i+count);
  }
  for(let j=0;j<rows;j++) {
    const a=j*(sections+1), b=a+sections, w=sections+1;
    quad(a,a+count,a+w+count,a+w); quad(b,b+w,b+w+count,b+count);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  body.mesh(geometry,cloak);
  body.tube(hem,.019,edge);
}

function parcels(body: Assembly) {
  for (const side of [-1,1]) {
    body.tube([[side*.37,1.64,-.12],[side*.39,1.54,-.43],
      [side*.45,1.43,-.64],[side*.45,1.46,-.97]],.054,iron);
    body.rod([side*.34,2.44,-.13],[side*.423,2.59,-.73],.066,.07,rubber);
    body.tube([[side*.27,2.43,.46],[side*.33,2.58,.28],[side*.34,2.64,-.12],
      [side*.37,2.60,-.35],[side*.41,2.47,-.64]],.052,strap);
  }
  const rack=body.child([0,2.15,-.59],[-.12,0,0]);
  for(const s of [-1,1]) {
    rack.tube([[s*.449,-.57,.10],[s*.449,-.72,-.04],[s*.449,-.72,-.54],
      [s*.449,-.61,-.64],[s*.449,.54,-.64]],.041,iron);
    rack.rod([s*.455,-.61,.04],[s*.455,.66,-.12],.037,.037,silver);
  }
  function parcel(p: V, size: V, skin: Surface, angle:number) {
    const pack=rack.child(p,[0,angle,0]),[w,h,d]=size;
    pack.box(origin,size,skin,.060);
    for(const x of [-.27*w,.27*w]) {
      pack.box([x,0,0],[.053,h+.012,d+.015],strap,.014);
      pack.box([x,h*.2,-d*.5-.009],[.082,.093,.023],brass,.009);
      pack.box([x,h*.2,-d*.5-.023],[.044,.058,.012],strap,.004);
    }
    pack.box([-.019,h*.11,-d*.5-.007],[w*.28,h*.29,.018],chalk,.005,[0,0,-.08]);
    for(let i=0;i<3;i++) pack.box([-.055,h*(.09+.041*i),-d*.5-.018],[.072-i*.012,.008,.009],iron,.003);
  }
  parcel([0,-.36,-.31],[.95,.49,.63],canvas,.026);
  parcel([-.095,.099,-.31],[.80,.405,.60],ochre,-.066);
  parcel([.005,.445,-.30],[.83,.29,.515],canvas,.075);
  rack.rod([.49,-.57,-.34],[.49,.27,-.34],.088,.088,iron);
  rack.ring([.49,.21,-.34],up,.091,.02,brass);
  rack.rod([-.414,.51,-.58],[-.43,.77,-.6],.027,.014,iron);
  rack.oval([-.43,.773,-.6],[.025,.035,.025],red);
}

export function buildCourier(m: Sculpt): void {
  const body=new Assembly(m,vector([1.83,0,.04]),rotation([0,-1.08,0]));
  legs(body);
  torso(body);
  shoulders(body);
  arms(body);
  m.subject = "helmet";
  m.motion=joint.helmet;
  helmet(body);
  m.motion=joint.still;
  m.subject = "courier";
  cape(body);
  parcels(body);
}
