import { joint } from "./handoff";
import * as THREE from "three";
import type { Sculpt, Surface, V } from "./sculpt";

const indigo: Surface = { color: "#334670", finish: "cloth" };
const navy: Surface = { color: "#222e48", finish: "cloth" };
const apron: Surface = { color: "#516d78", finish: "cloth" };
const seam: Surface = { color: "#8c9da4", finish: "cloth" };
const linen: Surface = { color: "#ead8ae", finish: "cloth" };
const linenFold: Surface = { color: "#b7a486", finish: "cloth" };
const skin: Surface = { color: "#c48458", finish: "skin", density: 1.7 };
const warmSkin: Surface = { color: "#d6976d", finish: "skin", density: 1.7 };
const hair: Surface = { color: "#585457", finish: "cloth" };
const silver: Surface = { color: "#99938d", finish: "cloth" };
const eye: Surface = { color: "#36242a", finish: "paint", density: 2.2 };
const lips: Surface = { color: "#955c4f", finish: "skin", density: 2 };
const sole: Surface = { color: "#332c37", finish: "iron" };
const cobalt: Surface = { color: "#244e79", finish: "ceramic", density: 2.3 };
const glaze: Surface = { color: "#ebe5c6", finish: "ceramic", density: 2.2 };
const yaw = 1.055;
const cos = Math.cos(yaw);
const sin = Math.sin(yaw);

function stage([x, y, z]: V): V {
  return [-1.13 + x * cos + z * sin, .25 + y, .86 - x * sin + z * cos];
}

function orientation(rotation: V): V {
  const base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  base.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)));
  const euler = new THREE.Euler().setFromQuaternion(base);
  return [euler.x, euler.y, euler.z];
}

// Each section gives height, half-width, half-depth, and the forward shift of its center.
type Section = readonly [number, number, number, number];

function garment(m: Sculpt, rings: readonly Section[], surface: Surface, pleat = 0) {
  const sides = 32;
  const vertices: number[] = [];
  const indices: number[] = [];
  rings.forEach(([height, width, depth, shift], row) => {
    for (let i = 0; i < sides; i++) {
      const angle = 2 * Math.PI * i / sides;
      const fold = 1 + pleat * Math.cos(7 * angle + .3 * row);
      vertices.push(...stage([width * Math.sin(angle) * fold, height, shift + depth * Math.cos(angle) * fold]));
      if (row + 1 === rings.length) continue;
      const a = row * sides + i;
      const b = row * sides + (i + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  });
  for (let i = 1; i < sides - 1; i++) {
    const top = (rings.length - 1) * sides;
    indices.push(0, i + 1, i, top, top + i, top + i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  m.mesh(geometry, surface);
}

function serveRamen(m: Sculpt) {
  const center: V = [-.30, 1.31, 1.34];
  const garnish = (x: number, y: number, z: number): V => [center[0] + x, center[1] + y, center[2] + z];
  const broth: Surface = { color: "#aa511a", finish: "food", density: 2 };
  const wheat: Surface = { color: "#f2c371", finish: "food", density: 2.4 };
  const yolk: Surface = { color: "#ed8c29", finish: "food", density: 2.5 };
  const scallion: Surface = { color: "#799a4f", finish: "food", density: 2 };
  const nori: Surface = { color: "#344b3e", finish: "food" };

  m.lathe(center, [[0, 0], [.074, 0], [.083, .012], [.083, .025], [.112, .039], [.157, .087],
    [.195, .151], [.221, .213], [.222, .225], [.217, .230], [.209, .227], [.202, .207],
    [.183, .163], [.144, .102], [.091, .052], [0, .047]], glaze);
  m.ring(garnish(0, .217, 0), [0, 1, 0], .219, .006, cobalt);
  m.ring(garnish(0, .198, 0), [0, 1, 0], .214, .0035, cobalt);
  m.ring(garnish(0, .017, 0), [0, 1, 0], .083, .005, cobalt);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const vine: V[] = [];
    for (let j = 0; j < 9; j++) {
      const u = j / 8;
      const y = .115 + .065 * Math.sin(u * Math.PI);
      const r = .176 + (y - .115) * .55;
      const t = a + u * .39;
      vine.push(garnish(r * Math.cos(t), y, r * Math.sin(t)));
    }
    m.tube(vine, .005, cobalt);
  }
  m.oval(garnish(0, .203, 0), [.201, .014, .201], broth);
  for (let row = 0; row < 6; row++) {
    const noodle: V[] = [];
    for (let i = 0; i < 15; i++) {
      const u = i / 14;
      noodle.push(garnish(-.146 + u * .27, .217 + .0025 * Math.sin(i),
        -.045 + row * .018 + .015 * Math.sin(u * Math.PI * 4 + row * .8)));
    }
    m.tube(noodle, .0065, wheat);
  }
  m.oval(garnish(-.069, .229, -.075), [.064, .025, .047], glaze, [0, .46, -.14]);
  m.oval(garnish(-.069, .251, -.075), [.029, .009, .026], yolk, [0, .46, -.14]);
  m.box(garnish(.087, .25, -.081), [.077, .108, .013], nori, .004, [-.31, -.46, .16]);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    m.ring(garnish(.051 + .031 * Math.cos(a), .226, .078 + .025 * Math.sin(a)),
      [.13 * Math.cos(a), 1, .16], .0095, .0034, scallion);
  }
  const bamboo: Surface = { color: "#a66132", finish: "wood" };
  for (const offset of [0, .020]) {
    m.rod(garnish(-.14, .222, .145 + offset), garnish(.197, .256, .026 + offset), .0032, .006, bamboo);
  }
}

export function buildChef(m: Sculpt): void {
  function oval(p: V, r: V, surface: Surface, rotation: V = [0, 0, 0]) {
    m.oval(stage(p), r, surface, orientation(rotation));
  }
  function rod(a: V, b: V, r1: number, r2: number, surface: Surface) {
    m.rod(stage(a), stage(b), r1, r2, surface);
  }
  function tube(points: readonly V[], radius: number, surface: Surface) {
    m.tube(points.map(stage), radius, surface);
  }

  for (const s of [-1, 1]) {
    const step = s < 0 ? .08 : -.055;
    oval([s * .112, .047, step + .045], [.095, .045, .161], sole);
    oval([s * .112, .095, step + .027], [.091, .066, .139], navy);
    rod([s * .105, .52, .004], [s * .112, .145, step], .113, .082, navy);
  }
  garment(m, [[.294,.225,.143,-.025],[.38,.236,.148,-.03],[.66,.221,.156,-.01],
    [.85,.19,.145,.028]], indigo, .033);
  garment(m, [[.79,.19,.149,.025],[.89,.205,.166,.044],[1.05,.213,.169,.068],
    [1.19,.203,.155,.10],[1.27,.124,.104,.142]], indigo);
  // The apron curves around the hips. Its hem stays separate from the robe.
  const apronRows: Section[] = [[.31,.244,.171,-.012],[.57,.241,.177,-.009],[.82,.215,.17,.043]];
  const apronPositions: number[] = [];
  const apronIndices: number[] = [];
  apronRows.forEach(([h,w,d,z], row) => {
    for (let i = 0; i <= 15; i++) {
      const a = (i / 15 - .5) * 2.65;
      apronPositions.push(...stage([w * Math.sin(a), h + (row === 0 ? .012 * Math.cos(3*a) : 0),
        z + d * Math.cos(a) + .014]));
      if (row === 2 || i === 15) continue;
      const k = row * 16 + i;
      apronIndices.push(k,k+1,k+16,k+1,k+17,k+16);
    }
  });
  const panel = new THREE.BufferGeometry();
  panel.setAttribute("position", new THREE.Float32BufferAttribute(apronPositions,3));
  panel.setIndex(apronIndices);
  panel.computeVertexNormals();
  m.mesh(panel, apron);
  garment(m, [[.786,.216,.172,.028],[.831,.214,.175,.033]], linenFold);
  oval([.008,.811,-.152],[.043,.043,.043],linen);
  for (const s of [-1,1]) {
    tube([[.009,.813,-.164],[s*.093,.868,-.164],[s*.103,.825,-.172],[.009,.81,-.169]],.021,linen);
    tube([[.001,.811,-.162],[s*.058,.746,-.185],[s*.093,.66,-.181]],.018,linenFold);
  }
  tube([[-.086,1.264,.16],[-.079,1.19,.246],[.018,1.10,.254],[.119,.959,.205]],.024,linenFold);
  tube([[.083,1.259,.171],[.061,1.175,.257],[-.038,1.12,.259],[-.131,1.046,.218]],.031,indigo);
  tube([[.077,1.255,.184],[.055,1.179,.266],[-.046,1.127,.267],[-.139,1.05,.224]],.006,seam);

  for (const s of [-1,1]) {
    m.motion=s<0?joint.leftSleeve:joint.rightSleeve;
    const elbow: V = [s*.249,.974,.276 + (s<0 ? .026 : 0)];
    const shoulder: V = [s*.157,1.185,.108];
    const cuff: V = [s*.236,1.012,.409];
    oval(shoulder,[.109,.124,.112],indigo);
    rod(shoulder,elbow,.113,.104,indigo);
    oval(elbow,[.111,.106,.11],indigo);
    rod(elbow,cuff,.108,.093,indigo);
    rod([s*.241,1.005,.377],cuff,.104,.101,linenFold);
    m.motion=s<0?joint.leftForearm:joint.rightForearm;
    rod(cuff,[s*.137,1.088,.735],.071,.043,skin);
    m.motion=s<0?joint.leftHand:joint.rightHand;
    oval([s*.113,1.099,.804],[.067,.043,.096],warmSkin,[-.08,s*.17,s*.25]);
    for (let finger=0;finger<4;finger++) {
      const x = s*(.063 + finger*.026);
      const reach = [.935,.954,.951,.927][finger]!;
      tube([[x,1.095,.844],[x+s*.003,1.079,.889],[x+s*.009,1.091,reach],
        [x+s*.011,1.106,reach+.007]], .0127-finger*.0008,warmSkin);
    }
    tube([[s*.147,1.108,.795],[s*.171,1.139,.829],[s*.179,1.16,.868],
      [s*.174,1.165,.883]],.018,warmSkin);
  }

  m.motion=joint.cookHead;
  rod([0,1.21,.14],[0,1.354,.183],.088,.078,skin);
  garment(m, [[1.278,.066,.074,.192],[1.303,.097,.108,.196],[1.361,.125,.127,.194],
    [1.435,.145,.141,.191],[1.502,.146,.135,.18],[1.566,.126,.118,.17],[1.594,.081,.073,.166]], skin);
  oval([0,1.477,.120],[.155,.163,.146],hair);
  oval([0,1.427,-.005],[.099,.098,.098],hair);
  for(const s of [-1,1]) {
    oval([s*.141,1.404,.164],[.033,.055,.031],warmSkin);
    oval([s*.159,1.408,.168],[.011,.027,.015],lips);
    oval([s*.088,1.392,.272],[.054,.037,.027],skin);
    oval([s*.068,1.439,.308],[.020,.011,.013],eye);
    oval([s*.065,1.443,.319],[.005,.004,.003],linen);
    tube([[s*.037,1.451,.322],[s*.063,1.459,.313],[s*.095,1.452,.296]],.0062,eye);
    tube([[s*.037,1.480,.316],[s*.066,1.491,.303],[s*.099,1.482,.286]],.0085,hair);
    tube([[s*.090,1.438,.302],[s*.105,1.434,.296],[s*.115,1.438,.280]],.0048,lips);
    tube([[s*.095,1.415,.307],[s*.108,1.412,.295],[s*.12,1.414,.278]],.0044,skin);
    oval([s*.119,1.467,.211],[.032,.075,.039],silver,[.16,0,s*.30]);
  }
  oval([0,1.429,.32],[.026,.051,.03],skin,[-.18,0,0]);
  oval([0,1.399,.349],[.042,.028,.039],warmSkin);
  tube([[-.052,1.355,.3],[-.028,1.346,.317],[.006,1.343,.321],[.036,1.349,.312],[.054,1.359,.3]],.0075,lips);
  oval([0,1.324,.281],[.056,.022,.024],skin);

  garment(m, [[1.496,.146,.14,.129],[1.532,.164,.17,.132],[1.604,.146,.154,.135],
    [1.651,.084,.087,.151],[1.666,.025,.029,.158]], linen, .021);
  // The seam follows the scarf from the nape, over the ear, to the forehead.
  const headband: V[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = i * Math.PI / 12;
    headband.push([.157 * Math.sin(a), 1.525 + .020 * Math.cos(a) + .008 * Math.sin(a),
      .132 + .163 * Math.cos(a)]);
  }
  tube(headband, .013, linenFold);
  for (const s of [-1,1]) {
    tube([[s*.083,1.597,.235],[s*.139,1.555,.199],[s*.156,1.519,.13],
      [s*.125,1.485,.054],[s*.060,1.456,-.008]],.010,linen);
    const knotSide: V = [s*.041,1.45,-.008];
    oval(knotSide,[.048,.039,.046],linen);
    oval([s*.074,1.401,-.037],[.037,.086,.019],linen,[-.33,s*.1,-s*.48]);
  }
  const frame:Surface={color:"#936b43",finish:"brass",density:2};
  for(const s of [-1,1]){
    const rim:V[]=Array.from({length:21},(_,i)=>{
      const a=i*Math.PI/10;
      return [s*.068+.057*Math.cos(a),1.437+.042*Math.sin(a),.327-.018*s*Math.cos(a)] as V;
    });
    tube(rim,.0055,frame);
    tube([[s*.12,1.442,.309],[s*.148,1.448,.25],[s*.161,1.439,.166]],.005,frame);
  }
  tube([[-.013,1.446,.335],[0,1.454,.346],[.013,1.446,.335]],.006,frame);
  m.motion=joint.bowl;
  serveRamen(m);
  m.motion=joint.still;
}
