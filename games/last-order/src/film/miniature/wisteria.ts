import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from "three";
import { createRng } from "../../scene/prng";
import type { Sculpt, Surface, V } from "./sculpt";

const bark: Surface = { color: "#403946", finish: "wood" };
const leaves: Surface[] = ["#3a415c", "#485a70", "#63728b"].map(color => ({ color, finish: "cloth", glow: .065 }));
const flowers: Surface[] = [
  { color: "#736082", finish: "cloth", glow: .080 },
  { color: "#ad89c1", finish: "cloth", glow: .24 },
  { color: "#c9afdc", finish: "cloth", glow: .30 },
  { color: "#d5cfe0", finish: "cloth", glow: .36 },
];
const up = new Vector3(0, 1, 0);
const vector = (p: V) => new Vector3(...p);

// Keep each material in one mesh. The bake can sample one connected spray at a time.
export function buildWisteria(m: Sculpt) {
  const rng = createRng(11973);
  const triangles = new Map<Surface, number[]>();

  function triangle(mat: Surface, a: Vector3, b: Vector3, c: Vector3) {
    let batch = triangles.get(mat);
    if (!batch) { batch = []; triangles.set(mat, batch); }
    batch.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }

  function stem(points: Vector3[], radius: number) {
    const curve = new CatmullRomCurve3(points);
    const rings = Math.max(5, points.length * 4);
    const frames = curve.computeFrenetFrames(rings, false);
    let last: Vector3[] = [];
    for (let i = 0; i <= rings; i++) {
      const u = i/rings, center = curve.getPointAt(u), r = radius * (1 - .66*u);
      const ring: Vector3[] = [];
      for (let j = 0; j < 5; j++) {
        const a = j*2*Math.PI/5;
        ring.push(center.clone().addScaledVector(frames.normals[i]!, r*Math.cos(a))
          .addScaledVector(frames.binormals[i]!, r*Math.sin(a)));
      }
      if (i) for (let j = 0; j < 5; j++) {
        const next = (j+1)%5;
        triangle(bark,last[j]!,last[next]!,ring[j]!);
        triangle(bark,last[next]!,ring[next]!,ring[j]!);
      }
      last = ring;
    }
    return curve;
  }

  // Two faces meet at a raised midrib. The underside stays visible from the back of the alley.
  function blade(root: Vector3, end: Vector3, span: Vector3, broadAt: number, fold: number, mat: Surface) {
    const axis = end.clone().sub(root);
    const normal = span.clone().cross(axis).normalize();
    const middle = root.clone().addScaledVector(axis,broadAt);
    const left = middle.clone().sub(span), right = middle.clone().add(span);
    const ridge = middle.clone().addScaledVector(normal,fold);
    const under = middle.clone().addScaledVector(normal,-fold*.30);
    for(const [a,b] of [[root,left],[left,end],[end,right],[right,root]] as const) {
      triangle(mat,a,ridge,b);
      triangle(mat,a,b,under);
    }
  }

  function leafSpray(start: Vector3, fall: Vector3) {
    const bend = start.clone().addScaledVector(fall,.56).addScaledVector(up,.084);
    const branch = stem([start,bend,start.clone().add(fall)],.008);
    const transverse = up.clone().cross(fall).normalize();
    const n = 5;
    for(let j=0;j<n;j++) for(const side of [-1,1]) {
      const u = .13+j*.168+(side<0?.038:0);
      const root = branch.getPointAt(u);
      const extent = (.26+.079*Math.sin(u*Math.PI))*(1-.41*u)*rng.range(.86,1.18);
      const direction = transverse.clone().multiplyScalar(side).addScaledVector(fall,.57)
        .addScaledVector(up,-rng.range(.18,.72)).normalize();
      const span = new Vector3(-direction.z,.24,direction.x).normalize().multiplyScalar(extent*.245);
      blade(root,root.clone().addScaledVector(direction,extent),span,.43,extent*.067,leaves[rng.next()<.13?2:j%2]!);
    }
  }

  function raceme(start: Vector3, length: number) {
    const sway = rng.signed(.15), twist=rng.range(0,2*Math.PI);
    const drop = stem([start,start.clone().add(new Vector3(sway,-length*.38,.06)),
      start.clone().add(new Vector3(sway*.25,-length*.79,.075)),
      start.clone().add(new Vector3(-sway*.38,-length,.05))],.006);
    const count=Math.round(29*length);
    for(let j=0;j<count;j++){
      const u=(j+.3)/count, root=drop.getPointAt(u);
      const a=twist+j*2.39996+rng.signed(.27);
      const out=new Vector3(Math.cos(a),0,Math.sin(a)),side=new Vector3(-out.z,0,out.x);
      const size=(.163*(1-u*.71)+.041*Math.sin(u*Math.PI))*rng.range(.90,1.14);
      const face=root.clone().addScaledVector(out,size*.83).addScaledVector(up,-size*.28);
      const tint=u>.89 && j%3===0?3:(u>.54 || (u<.35 && Math.sin(a)>.62))?2:1;
      blade(root,face.clone().addScaledVector(up,size*.58),side.clone().multiplyScalar(size*.54),
        .72,size*.13,flowers[tint]!);
      const lip=face.clone().addScaledVector(up,-size*.53);
      for(const s of [-1,1]){
        const base=root.clone().addScaledVector(side,s*size*.12);
        const tip=lip.clone().addScaledVector(side,s*size*.27);
        blade(base,tip,side.clone().multiplyScalar(size*.21),.63,size*.10,flowers[tint-1]!);
      }
    }
  }

  function vine(path: V[], drops: readonly number[], side: number) {
    const runner=stem(path.map(vector),.027);
    for(let i=0;i<drops.length;i++){
      const root=runner.getPointAt((i+.55)/drops.length);
      const reach=new Vector3(side*rng.range(.13,.29),rng.range(.04,.16),rng.range(.08,.30));
      const fork=stem([root,root.clone().addScaledVector(reach,.45).addScaledVector(up,.04),root.clone().add(reach)],.014);
      leafSpray(fork.getPointAt(.36),new Vector3(-side*rng.range(.23,.37),-.13,rng.range(.18,.37)));
      leafSpray(fork.getPointAt(.73),new Vector3(side*rng.range(.28,.44),-.15,rng.signed(.35)));
      raceme(fork.getPointAt(1),drops[i]!);
    }
  }

  // The long runner spills over the front-left eave. The rear runner catches the colder street light.
  vine([[-3.71,3.18,.67],[-3.66,4.27,.91],[-3.19,4.39,1.03],[-2.78,4.06,1.12],
    [-2.44,3.67,1.18],[-1.79,3.56,1.14]], [.46,.68,1.04,1.15,.73,.92,.52],1);
  vine([[-3.80,3.80,.62],[-3.67,4.46,.21],[-3.52,4.60,-.46],[-3.03,4.44,-1.10]],
    [.59,.88,.63,.45],1);
  vine([[3.49,3.02,-1.26],[3.45,3.76,-1.14],[3.24,4.09,-1.14],[3.30,4.57,-1.28],[2.71,4.74,-1.34]],
    [.38,.65,.94,.68,.35],-1);
  for(const [surface,positions] of triangles){
    const g=new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(positions,3));
    g.computeVertexNormals();
    m.mesh(g,surface);
  }
}
