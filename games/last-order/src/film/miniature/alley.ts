import { Sculpt, type Surface, type V } from "./sculpt";

const iron: Surface = { color: "#354350", finish: "iron" };
const brass: Surface = { color: "#aa7745", finish: "brass" };
const jade: Surface = { color: "#809cc6", finish: "light", glow: .50 };
const ivory: Surface = { color: "#ffe7b3", finish: "ceramic" };
const wire: Surface = { color: "#242c3b", finish: "iron" };

function roofVent(m:Sculpt) {
  const x=-2.74,z=.12;
  const duct:Surface={color:"#55808b",finish:"iron"};
  m.rod([x,2.82,z],[x,3.27,z],.178,.177,duct);
  m.ring([x,3.14,z],[0,1,0],.18,.022,brass);
  m.lathe([x,3.28,z],[[.16,0],[.27,.04],[.30,.10],[.26,.114],[.20,.16],[.06,.19],[0,.19]],duct);
  for(let i=0;i<9;i++){
    const a=i*2*Math.PI/9;
    m.rod([x+.18*Math.cos(a),3.23,z+.18*Math.sin(a)],[x+.26*Math.cos(a),3.37,z+.26*Math.sin(a)],.012,.015,iron);
  }
}

function paperLantern(m:Sculpt, x:number, y:number, z:number, r:number) {
  const h = r*1.65;
  const paper:Surface={color:"#ffad86",finish:"paper",glow:.55};
  m.oval([x,y,z],[r,h,r],paper);
  for(let i=-5;i<=5;i++){
    const v=i/6, rad=r*Math.sqrt(1-v*v);
    m.ring([x,y+h*v,z],[0,1,0],rad,.010,{color:"#98412c",finish:"wood"});
  }
  for(const s of [-1,1]) m.rod([x,y+s*h-.018,z],[x,y+s*h+.018,z],r*.45,r*.45,iron);
  m.tube([[x-r*.3,y+h,z],[x,y+h+.15,z],[x+r*.3,y+h,z]],.011,brass);
}

function neonSign(m:Sculpt) {
  const x=-3.48, z=.69, y=3.48;
  m.rod([x,2.5,z], [x,3.58,z], .036,.036, brass);
  m.rod([x,3.50,z],[-3.03,3.50,z],.038,.038,iron);
  m.box([x,y-.39,z],[.38,.98,.13],iron,.07);
  const glyphs: number[][][] = [
    [[.20,.14,.78,.14],[.12,.39,.81,.39,.68,.66,.30,.9]],
    [[.18,.52,.82,.47]],
    [[.76,.12,.59,.52,.25,.88],[.24,.3,.76,.72]],
    [[.2,.18,.45,.35],[.2,.86,.56,.69,.83,.25]]
  ];
  for(const sign of [-1,1]) {
    glyphs.forEach((strokes,row)=>{
      for(const line of strokes) for(let j=0;j+3<line.length;j+=2) {
        const pt=(k:number):V=>[x+(line[k]!-.5)*.302*sign,y-.035-row*.209-line[k+1]!* .172,z+sign*.080];
        m.rod(pt(j),pt(j+2),.012,.012,jade);
      }
    });
  }
}

export function buildAlley(m:Sculpt) {
  // The timber counter stands on the shop threshold.
  m.box([-2.35,.12,-.02],[3.75,.23,2.97],{color:"#41414c",finish:"stone",density:.6},.022);
  // Insulators, a street light and a pair of slack overhead feeds.
  const post:V=[2.95,0,-1.72];
  m.rod(post,[post[0],3.74,post[2]],.083,.057,iron);
  m.rod([2.93,3.59,-2.14],[2.93,3.59,-1.26],.049,.049,brass);
  for(const z of [-2.02,-1.38]){
    m.rod([2.93,3.59,z],[2.93,3.80,z],.034,.034,iron);
    for(let j=0;j<3;j++)m.ring([2.93,3.64+j*.045,z],[0,1,0],.052,.014,ivory);
    m.tube([[2.93,3.8,z],[1.25,3.5,z-.09],[-.72,3.55,z+.10],[-2.96,3.94,z+.32]],.013,wire);
  }
  m.rod([-2.96,.20,-1.5],[-2.96,4.00,-1.5],.056,.042,iron);
  m.tube([[2.95,3.24,-1.72],[2.91,3.38,-1.54],[2.54,3.38,-1.38],[2.40,3.30,-1.35]],.031,iron);
  m.lathe([2.40,3.17,-1.35],[[0,.14],[.07,.13],[.18,.035],[.18,0],[.14,-.013],[0,.045]],iron);
  m.oval([2.40,3.17,-1.35],[.137,.037,.137],jade);
  // Cable box, curb drain, and its section of heavy pipe.
  m.box([2.92,1.31,-1.65],[.30,.44,.24],{color:"#286563",finish:"paint"},.025);
  for(let j=0;j<5;j++)m.box([2.92,1.42-j*.044,-1.52],[.19,.011,.018],wire);
  for(const z of [-1.0,-.28,.43]) {
    m.rod([-3.59,.35,z],[-3.59,.35,z+.64],.079,.079,iron);
    m.ring([-3.59,.35,z],[0,0,1],.082,.021,brass);
  }
  m.tube([[-3.59,.35,1.02],[-3.58,.35,1.27],[-3.52,.25,1.42],[-3.5,.18,1.45]],.079,iron);
  m.ring([-3.50,.18,1.45],[0,1,0],.075,.013,brass);
  roofVent(m); neonSign(m);
  m.tube([[-3.06,2.85,1.2],[-3.05,2.89,1.49],[-3.00,2.81,1.62]],.027,iron);
  paperLantern(m,-3.00,2.28,1.62,.206);
}
