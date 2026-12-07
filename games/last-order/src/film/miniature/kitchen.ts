import { joint } from "./handoff";
import * as THREE from "three";
import type { Sculpt, Surface, V } from "./sculpt";

const timber: Surface = { color: "#683a29", finish: "wood" };
const darkTimber: Surface = { color: "#442b25", finish: "wood" };
const endGrain: Surface = { color: "#a0603d", finish: "wood" };
const oak: Surface = { color: "#bd7542", finish: "wood" };
const lacquer: Surface = { color: "#a03928", finish: "paint" };
const ebon: Surface = { color: "#232b2c", finish: "iron" };
const metal: Surface = { color: "#536269", finish: "iron" };
const copper: Surface = { color: "#ac6a42", finish: "brass" };
const brass: Surface = { color: "#c39658", finish: "brass" };
const enamel: Surface = { color: "#355957", finish: "paint" };
const tealRoof: Surface = { color: "#305752", finish: "paint" };
const ridge: Surface = { color: "#558079", finish: "paint" };
const celadon: Surface = { color: "#9baea0", finish: "ceramic" };
const china: Surface = { color: "#eee0b9", finish: "ceramic" };
const cobalt: Surface = { color: "#294b65", finish: "ceramic" };
const canvas: Surface = { color: "#a82c22", finish: "cloth" };
const ochreCloth: Surface = { color: "#eccb83", finish: "cloth" };
const lamp: Surface = { color: "#ffd492", finish: "light", glow: 1.4 };
const pilot: Surface = { color: "#93c0c9", finish: "light", glow: 1.6 };

function beam(m: Sculpt, start: V, end: V, width: number, depth: number, ink: Surface) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const geometry = new THREE.BoxGeometry(width, a.distanceTo(b), depth);
  const direction = b.clone().sub(a).normalize();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
  const center = a.add(b).multiplyScalar(.5);
  geometry.translate(center.x, center.y, center.z);
  m.mesh(geometry, ink);
}

// Four bent copper sheets meet at the hip rafters. Each sheet has a folded edge.
function roof(m: Sculpt) {
  const cx = -1.925, cz = -.035;
  const rings = [
    [1.62, 1.43, 2.55],
    [1.56, 1.36, 2.56],
    [1.46, 1.07, 2.63],
    [1.31, .64, 2.80],
    [1.15, .28, 2.98],
    [1.02, .045, 3.10],
  ] as const;
  function corner(level: number, side: number): V {
    const [w, d, h] = rings[level]!;
    return [cx + (side === 0 || side === 3 ? -w : w), h, cz + (side < 2 ? d : -d)];
  }
  function point(level: number, side: number, fraction: number): V {
    const a = corner(level, side);
    const b = corner(level, (side + 1) % 4);
    const upturn = .048 * Math.pow(Math.abs(2 * fraction - 1), 3) * (1 - level / 5);
    return [a[0] + (b[0] - a[0]) * fraction, a[1] + upturn, a[2] + (b[2] - a[2]) * fraction];
  }
  for (let side = 0; side < 4; side++) {
    const strips = side % 2 === 0 ? 14 : 9;
    const geometry = new THREE.BufferGeometry();
    const vertices: number[] = [], indices: number[] = [];
    for (let face = 0; face < 2; face++) {
      for (let l = 0; l < rings.length; l++) {
        for (let j = 0; j <= strips; j++) {
          const [x, y, z] = point(l, side, j / strips);
          vertices.push(x, y - face * .047, z);
        }
      }
    }
    const row = strips + 1, shell = rings.length * row;
    function quad(a: number, b: number, c: number, d: number) {
      indices.push(a, b, d, b, c, d);
    }
    for (let l = 0; l < rings.length - 1; l++) {
      for (let j = 0; j < strips; j++) {
        const i = l * row + j;
        quad(i, i + 1, i + row + 1, i + row);
        quad(shell + i + row, shell + i + row + 1, shell + i + 1, shell + i);
      }
      const a = l * row, b = a + strips;
      quad(a, a + row, shell + a + row, shell + a);
      quad(b + row, b, shell + b, shell + b + row);
    }
    for (let j = 0; j < strips; j++) {
      quad(j + 1, j, shell + j, shell + j + 1);
      const i = (rings.length - 1) * row + j;
      quad(i, i + 1, shell + i + 1, shell + i);
    }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    m.mesh(geometry, tealRoof);
    for (let j = 0; j < strips; j++) {
      const path = rings.map((_, l) => {
        const [x, y, z] = point(l, side, j / strips);
        return [x, y + .008, z] as V;
      });
      m.tube(path, j === 0 ? .029 : .014, j === 0 ? ridge : tealRoof);
    }
    const eave = Array.from({ length: 7 }, (_, i) => point(0, side, i / 6));
    m.tube(eave, .026, copper);
  }
  m.box([cx, 3.105, cz], [2.15, .09, .14], ridge, .038);
  m.box([cx, 2.51, cz], [2.96, .10, 2.61], darkTimber, .025);
  for (let i = 0; i < 10; i++) {
    const x = -3.23 + i * .29;
    m.box([x, 2.47, cz], [.08, .11, 2.71], timber, .014);
  }
}

function frame(m: Sculpt) {
  const sill = .27;
  for (const [x, z] of [[-3.25, -1.15], [-.61, -1.15], [-3.25, 1.16], [-.60, -.26]] as const) {
    m.box([x, (2.5 + sill) / 2, z], [.115, 2.5 - sill, .115], timber, .014);
    m.box([x, .37, z], [.143, .18, .143], ebon, .014);
    m.box([x, 2.36, z], [.185, .10, .185], endGrain, .014);
  }
  for (const z of [-1.15, 1.16]) {
    m.box([-1.925, 2.41, z], [2.87, .15, .125], timber, .02);
    m.box([-1.925, 2.45, z], [2.9, .027, .146], endGrain, .006);
  }
  for (const x of [-3.25, -.60]) {
    m.box([x, 2.39, 0], [.15, .15, 2.54], timber, .015);
  }
  // The front corner stays open above the cook's shoulder.
  beam(m, [-.60, 2.03, -.26], [-.60, 2.39, .28], .085, .085, timber);
  beam(m, [-3.25, 2.02, 1.16], [-2.94, 2.40, 1.16], .075, .09, timber);
  beam(m, [-3.25, 2.02, -1.15], [-2.93, 2.40, -1.15], .075, .09, timber);
}

function noren(m: Sculpt) {
  const z = 1.275;
  m.rod([-3.29, 2.35, z], [-1.75, 2.35, z], .024, .024, brass);
  const widths = [.44, .44, .40];
  for (const [panel, w] of widths.entries()) {
    const x0 = -3.22 + panel * .462;
    const bottom = [1.94, 1.91, 2.00][panel]!;
    const vertices: number[] = [], indices: number[] = [];
    const cols = 9, rows = 4;
    function cloth(u: number, v: number): V {
      const fold = .021 * Math.sin((u * 2.1 + .17 * panel) * Math.PI * 2);
      const hem = bottom + .027 * Math.cos(2.3 * Math.PI * u) + .023 * u;
      return [x0 + u * w + .025 * v * v, 2.31 + v * (hem - 2.31), z + fold + .040 * v * v];
    }
    for (let face = 0; face < 2; face++) {
      for (let iy = 0; iy <= rows; iy++) for (let ix = 0; ix <= cols; ix++) {
        const p = cloth(ix / cols, iy / rows);
        vertices.push(p[0], p[1], p[2] - .012 * face);
      }
    }
    const stride = cols + 1, back = stride * (rows + 1);
    function edge(a: number, b: number) {
      indices.push(a, b, back + a, b, back + b, back + a);
    }
    for (let iy = 0; iy < rows; iy++) for (let ix = 0; ix < cols; ix++) {
      const a = iy * stride + ix, b = a + 1, c = a + stride, d = c + 1;
      indices.push(a, c, b, b, c, d, back + a, back + b, back + c, back + b, back + d, back + c);
      if (iy === 0) edge(a, b);
      if (iy === rows - 1) edge(d, c);
      if (ix === 0) edge(c, a);
      if (ix === cols - 1) edge(b, d);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const hinge=[joint.curtainLeft,joint.curtainMiddle,joint.curtainRight][panel]!;
    m.motion=hinge;
    m.mesh(geometry, canvas);
    m.motion=joint.still;
    for (const u of [.17, .8]) {
      m.box([x0 + u * w, 2.328, z], [.054, .098, .047], canvas, .012);
    }
    const mark = (u: number, v: number): V => {
      const [x, y, depth] = cloth(u, v);
      return [x, y, depth + .011];
    };
    m.motion=hinge;
    // Each curtain carries the shop's simple bowl mark in stitched thread.
    m.tube([mark(.23,.55), mark(.31,.69), mark(.49,.76), mark(.68,.69), mark(.78,.55)], .012, ochreCloth);
    m.tube([mark(.23,.55), mark(.49,.57), mark(.78,.55)], .012, ochreCloth);
    m.tube([mark(.44,.46), mark(.50,.37), mark(.45,.29)], .011, ochreCloth);
    m.motion=joint.still;
  }
}

function crock(m: Sculpt, x: number, y: number, z: number, radius: number, wall: Surface) {
  m.lathe([x, y, z], [[0,0], [.52*radius,0], [.56*radius,.13*radius],
    [.84*radius,.36*radius], [radius,.67*radius], [.995*radius,.73*radius],
    [.9*radius,.73*radius], [.75*radius,.4*radius], [.40*radius,.17*radius], [0,.17*radius]], wall);
  m.ring([x,y+.61*radius,z],[0,1,0],radius*.949,.009,cobalt);
}

function stockpot(m: Sculpt) {
  const x = -2.45, z = .86;
  m.box([x, .93, z], [.68, .19, .64], ebon, .055);
  m.ring([x, 1.04, z], [0,1,0], .225, .024, { color: "#e3a474", finish: "light", glow: .85 });
  m.lathe([x,1.048,z], [[0,0],[.17,0],[.22,.026],[.23,.082],[.23,.294],
    [.247,.312],[.248,.343],[.226,.343],[.219,.315],[.212,.093],[.18,.044],[0,.044]], metal);
  m.ring([x,1.384,z],[0,1,0],.238,.015,brass);
  m.oval([x,1.352,z],[.214,.013,.214], { color: "#a76b29", finish: "food" });
  for (const sign of [-1, 1]) {
    m.tube([[x+sign*.218,1.29,z-.064],[x+sign*.298,1.31,z-.08],
      [x+sign*.304,1.31,z+.08],[x+sign*.219,1.29,z+.064]], .024, ebon);
  }
  for (let i=0;i<6;i++) {
    const a=i*2.38;
    m.oval([x+.125*Math.cos(a),1.365,z+.125*Math.sin(a)],[.024,.008,.016],
      i%2===0?{color:"#689a57",finish:"food"}:{color:"#f2bf71",finish:"food"});
  }
  m.rod([x-.09,1.32,z-.08],[x-.22,1.62,z-.17],.013,.023,timber);
}

function kitchen(m: Sculpt) {
  // The heavy stove cabinet and the narrow serving leaf have separate carcases.
  m.box([-2.54,.579,.84],[1.53,.654,.79],lacquer,.028);
  for (let i=0;i<9;i++) {
    m.box([-3.24+i*.173,.57,1.251],[.055,.53,.033],timber,.008);
  }
  m.box([-2.53,.89,.84],[1.64,.092,.94],oak,.028);
  m.box([-2.52,.77,1.275],[1.6,.065,.054],endGrain,.011);
  m.box([-1.21,.944,1.215],[1.33,.087,.33],oak,.033);
  m.box([-.69,.58,1.18],[.075,.69,.12],timber,.014);
  beam(m, [-1.72,.66,1.16],[-1.41,.913,1.16],.055,.067,darkTimber);
  m.box([-2.99,.586,1.282],[.29,.21,.035],ebon,.015);
  for (let i=0;i<5;i++) {
    m.box([-3.09+i*.049,.587,1.306],[.018,.128,.019],{color:"#df721e",finish:"light",glow:.8},.006);
  }
  stockpot(m);
  for (let i = 0; i < 3; i++) crock(m, -2.96, .938 + .035 * i, 1.15, .126, china);
  m.rod([-3.18, 1.69, -.07], [-3.18, 1.69, .51], .019, .019, brass);
  for (let i = 0; i < 2; i++) {
    const z = .05 + .27 * i;
    m.tube([[-3.18,1.7,z],[-3.13,1.72,z],[-3.11,1.67,z],[-3.13,1.61,z]], .011, ebon);
    m.rod([-3.13,1.62,z],[-3.08,1.32,z],.015,.022,brass);
    m.oval([-3.07,1.28,z],[.034,.082,.07],metal,[.18,0,-.25]);
  }
  m.box([-1.73,.985,1.18],[.30,.054,.23],ebon,.015);
  for (const [i, ink] of [lacquer, brass].entries()) {
    const x=-1.79+i*.12;
    m.lathe([x,1.010,1.18], [[0,0],[.039,0],[.045,.015],[.045,.122],[.034,.143],[0,.143]], ink);
    m.rod([x,1.145,1.18],[x,1.178,1.18],.025,.024,china);
  }
  m.lathe([-3.032,.942,.93],[[0,0],[.071,0],[.081,.15],[.064,.16],[.058,.06],[0,.06]],cobalt);
  for (let i=0;i<7;i++) {
    const a=i*2.39;
    m.rod([-3.032+.043*Math.cos(a),1.02,.93+.04*Math.sin(a)],
      [-3.032+.084*Math.cos(a),1.33+(.017*(i%3)),.93+.075*Math.sin(a)],.008,.010,oak);
  }
  // Tile and brick joints continue through the open end of the service window.
  m.box([-1.61,1.245,-1.09],[1.97,1.98,.1],darkTimber,.015);
  const glazes: Surface[] = [celadon, {color:"#b6bdab",finish:"ceramic"}, {color:"#8ba497",finish:"ceramic"}];
  for (let row=0; row<4; row++) for (let col=0; col<7; col++) {
    m.box([-2.485+col*.291,1.055+row*.17,-1.022],[.282,.160,.047],glazes[(col+row*2)%3]!,.012);
  }
  m.box([-1.61,.787,-.804],[1.95,.98,.5],enamel,.03);
  m.box([-1.61,1.295,-.804],[2.01,.07,.56],metal,.021);
  for (let i=0;i<3;i++) {
    const x=-2.25+i*.635;
    m.box([x,.814,-.529],[.596,.79,.053],enamel,.02);
    m.box([x,1.13,-.49],[.25,.041,.055],brass,.012);
    m.box([x,.455,-.493],[.552,.05,.044],ebon,.008);
  }
  m.box([-1.78,1.356,-.76],[.61,.046,.32],oak,.02);
  for(let i=0;i<3;i++) {
    m.oval([-1.98+i*.084,1.403,-.76],[.038,.038,.055],china,[0,.14*i,0]);
  }
  for(let i=0;i<5;i++) {
    m.rod([-1.68+i*.026,1.388,-.80],[-1.66+i*.027,1.391,-.65],.016,.015,
      {color:i%2===0?"#6c9b4f":"#a2ba68",finish:"food"});
  }
  for (let j=0;j<2;j++) {
    const y=1.74+j*.316;
    m.box([-1.63,y,-.887],[1.8,.049,.30],oak,.012);
    for (const x of [-2.41,-.86]) {
      beam(m,[x,y-.15,-1.025],[x,y-.023,-.778],.036,.029,ebon);
    }
    const surfaceY=y+.028;
    for(let pile=0;pile<2;pile++) {
      const x=-2.28+pile*.34;
      for(let k=0;k<3;k++) crock(m,x,surfaceY+k*.032,-.858,.124,china);
    }
    for(let k=0;k<3;k++) {
      const x=-1.48+k*.212, h=.14+.042*((k+j)%3);
      const ink=[lacquer,celadon,enamel][(j+k)%3]!;
      m.lathe([x,surfaceY,-.88],[[0,0],[.06,0],[.071,.028],[.071,h-.029],[.047,h],[0,h]],ink);
      m.rod([x,surfaceY+h,-.88],[x,surfaceY+h+.028,-.88],.055,.055,timber);
    }
  }
  // An amber task bar lights the tiled food station.
  m.box([-1.72,2.295,-.96],[1.69,.065,.12],ebon,.017);
  m.box([-1.72,2.255,-.927],[1.53,.031,.075],lamp,.012);
}

function serviceSide(m: Sculpt) {
  // The sliding door occupies a real opening beside the tiled wall.
  m.box([-2.93,1.29,-1.148],[.64,2.07,.075],timber,.02);
  m.box([-2.93,.95,-1.197],[.52,1.05,.036],enamel,.018);
  m.box([-2.93,1.79,-1.195],[.48,.42,.023],{color:"#e8ad71",finish:"glass",glow:.28},.012);
  for (const x of [-3.09,-2.93,-2.77]) m.box([x,1.79,-1.218],[.028,.435,.027],darkTimber,.006);
  for (const y of [1.58,1.79,2.00]) m.box([-2.93,y,-1.219],[.5,.022,.027],darkTimber,.004);
  m.tube([[-2.702,1.02,-1.21],[-2.702,1.02,-1.262],[-2.702,1.26,-1.262],[-2.702,1.26,-1.21]],.018,brass);
  m.box([-2.94,.279,-1.255],[.74,.054,.33],ebon,.025);
  for (let i=0;i<8;i++) {
    m.box([-2.516+i*.256,1.24,-1.166],[.25,1.92,.048],i%3===0?enamel:darkTimber,.008);
  }
  m.box([-1.98,1.65,-1.265],[.74,.71,.19],enamel,.048);
  m.rod([-1.98,1.65,-1.325],[-1.98,1.65,-1.373],.28,.28,ebon);
  for (let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    m.oval([-1.98+.125*Math.cos(a),1.65+.125*Math.sin(a),-1.386],[.14,.061,.023],metal,[0,.22,a+.41]);
  }
  m.oval([-1.98,1.65,-1.418],[.069,.069,.035],brass);
  m.ring([-1.98,1.65,-1.416],[0,0,1],.271,.018,copper);
  m.ring([-1.98,1.65,-1.425],[0,0,1],.198,.010,metal);
  for(const y of [1.54,1.76]) m.rod([-2.22,y,-1.421],[-1.74,y,-1.421],.011,.011,metal);
  m.box([-.956,1.31,-1.242],[.37,.50,.14],metal,.026);
  m.box([-.956,1.416,-1.323],[.25,.11,.032],ebon,.01);
  m.box([-.974,1.416,-1.343],[.139,.029,.018],pilot,.005);
  m.tube([[-1.03,1.06,-1.25],[-1.03,.82,-1.25],[-1.16,.72,-1.25],[-1.16,.35,-1.25]],.025,ebon);
  m.tube([[-.87,1.06,-1.254],[-.87,.87,-1.254],[-.75,.76,-1.254],[-.75,.38,-1.254]],.021,copper);
  for (const x of [-2.43,-.69]) {
    m.box([x,2.135,-1.222],[.16,.11,.105],ebon,.015);
    m.box([x,2.125,-1.28],[.116,.043,.024],lamp,.008);
  }
  // A half wall leaves a sightline across the galley at the west end.
  m.box([-3.26,.692,-.03],[.10,.86,2.05],enamel,.018);
  m.box([-3.26,1.13,-.03],[.129,.071,2.13],oak,.012);
  for (const z of [-.899,-.522,-.146,.231,.607,.98]) {
    m.box([-3.317,.69,z],[.032,.79,.048],timber,.007);
  }
  for (const z of [-.86,-.53,-.20]) {
    m.box([-3.258,1.78,z],[.085,1.23,.047],timber,.009);
  }
  m.box([-3.261,1.97,-.53],[.093,.054,.75],timber,.008);
  m.box([-3.34,.697,.324],[.068,.42,.48],lacquer,.028);
  m.box([-3.386,.718,.324],[.03,.09,.36],china,.009);
}

export function buildKitchen(m: Sculpt): void {
  frame(m);
  roof(m);
  serviceSide(m);
  kitchen(m);
  noren(m);
}
