import * as THREE from 'three';
import { vehicleDefaultPaint, VEHICLE_FINISH_MATERIALS } from './vehicleFinish';
import { VEHICLE_PART, VEHICLE_TEMPLATES, VEHICLE_TRIANGLE_BUDGETS, vehicleDefinition } from './vehicleCatalog';
import type { VehicleDefinition, VehicleDetail, VehicleId, VehiclePair as Pair, VehiclePoint as V, VehicleTemplate, VehicleBounds } from './vehicleTypes';

export interface VehicleTemplateModel { readonly geometry: THREE.BufferGeometry;readonly wingTips:Pair;readonly propulsion:{readonly rearRoots:Pair;readonly rearJoints:Pair;readonly sideRoots:Pair;readonly frontRoots:Pair} }
export interface VehicleModel extends VehicleTemplateModel { readonly definition:VehicleDefinition;readonly visualBounds:VehicleBounds }

export const PART = VEHICLE_PART;
type Station = { z: number; w: number; lo: number; hi: number; rx?: number; ry?: number };
type Cabin = { baseW: number; roofW: number; baseY: number; roofY: number; frontBase: number; frontRoof: number; rearBase: number; rearRoof: number; split: number;windowCount?:number };

class Surface {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly parts: number[] = [];
  private readonly engines: number[] = [];
  private readonly cabins: number[] = [];
  private cabinAssembly = 0;

  withCabin(draw: () => void): void {
    const previous=this.cabinAssembly;this.cabinAssembly=1;
    try { draw(); } finally { this.cabinAssembly=previous; }
  }

  tri(a: V, b: V, c: V, part: number, engine = 0): void {
    const u = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
    const v = new THREE.Vector3().fromArray(c).sub(new THREE.Vector3().fromArray(a));
    const normal = u.cross(v);
    if (normal.lengthSq() < 1e-15) return;
    normal.normalize();
    for (const point of [a, b, c]) {
      this.positions.push(...point);
      this.normals.push(normal.x, normal.y, normal.z);
      this.parts.push(part);
      this.engines.push(engine);
      this.cabins.push(this.cabinAssembly);
    }
  }

  quad(a: V, b: V, c: V, d: V, part: number, engine = 0): void {
    this.tri(a, b, c, part, engine);
    this.tri(a, c, d, part, engine);
  }

  face(points: readonly V[], part: number, direction: V, engine = 0): void {
    const order = [...points];
    const a = new THREE.Vector3().fromArray(order[1]!).sub(new THREE.Vector3().fromArray(order[0]!));
    const b = new THREE.Vector3().fromArray(order[2]!).sub(new THREE.Vector3().fromArray(order[0]!));
    if (a.cross(b).dot(new THREE.Vector3().fromArray(direction)) < 0) order.reverse();
    for (let i = 1; i < order.length - 1; i++) this.tri(order[0]!, order[i]!, order[i + 1]!, part, engine);
  }

  private ring(s: Station, cx: number): V[] {
    const rx = s.rx ?? .10;
    const ry = s.ry ?? Math.min(.09, (s.hi - s.lo) * .25);
    return [[cx - s.w + rx, s.lo, s.z], [cx + s.w - rx, s.lo, s.z], [cx + s.w, s.lo + ry, s.z],
      [cx + s.w, s.hi - ry, s.z], [cx + s.w - rx, s.hi, s.z], [cx - s.w + rx, s.hi, s.z],
      [cx - s.w, s.hi - ry, s.z], [cx - s.w, s.lo + ry, s.z]];
  }

  loft(stations: readonly Station[], part: number, cx = 0, engine = 0): void {
    for (let i = 0; i < stations.length - 1; i++) {
      const a = this.ring(stations[i]!, cx), b = this.ring(stations[i + 1]!, cx);
      for (let j = 0; j < 8; j++) this.quad(a[j]!, a[(j + 1) % 8]!, b[(j + 1) % 8]!, b[j]!, part, engine);
    }
    const first = this.ring(stations[0]!, cx), last = this.ring(stations.at(-1)!, cx);
    this.face(first, part, [0, 0, -1], engine);
    this.face(last, part, [0, 0, 1], engine);
  }

  box(x: number, y: number, z: number, width: number, height: number, depth: number, part: number, engine = 0, bevel = .025): void {
    this.loft([{ z: z - depth / 2, w: width / 2, lo: y - height / 2, hi: y + height / 2, rx: Math.min(bevel, width * .15), ry: Math.min(bevel, height * .15) },
      { z: z + depth / 2, w: width / 2, lo: y - height / 2, hi: y + height / 2, rx: Math.min(bevel, width * .15), ry: Math.min(bevel, height * .15) }], part, x, engine);
  }

  tube(a: V, b: V, ra: number, rb: number, part: number, engine = 0, segments = 20): void {
    const start = new THREE.Vector3().fromArray(a), end = new THREE.Vector3().fromArray(b);
    const axis = end.clone().sub(start).normalize();
    const tangent = new THREE.Vector3(Math.abs(axis.y) < .9 ? 0 : 1, Math.abs(axis.y) < .9 ? 1 : 0, 0).cross(axis).normalize();
    const bitangent = axis.clone().cross(tangent).normalize();
    const point = (origin: THREE.Vector3, r: number, angle: number): V => origin.clone()
      .addScaledVector(tangent, Math.cos(angle) * r).addScaledVector(bitangent, Math.sin(angle) * r).toArray() as [number, number, number];
    for (let i = 0; i < segments; i++) {
      const u = i * Math.PI * 2 / segments, v = (i + 1) * Math.PI * 2 / segments;
      this.quad(point(start, ra, u), point(start, ra, v), point(end, rb, v), point(end, rb, u), part, engine);
    }
  }

  ringXY(x: number, y: number, z: number, outer: number, inner: number, part: number, engine = 0, segments = 24): void {
    for (let i = 0; i < segments; i++) {
      const a = i * Math.PI * 2 / segments, b = (i + 1) * Math.PI * 2 / segments;
      this.quad([x + outer * Math.cos(a), y + outer * Math.sin(a), z], [x + inner * Math.cos(a), y + inner * Math.sin(a), z],
        [x + inner * Math.cos(b), y + inner * Math.sin(b), z], [x + outer * Math.cos(b), y + outer * Math.sin(b), z], part, engine);
    }
  }

  patch(face: readonly [V, V, V, V], u0: number, u1: number, v0: number, v1: number, offset: number, part: number, normal: V): void {
    const bilinear = (u: number, v: number): V => {
      const a = new THREE.Vector3().fromArray(face[0]).lerp(new THREE.Vector3().fromArray(face[3]), u);
      const b = new THREE.Vector3().fromArray(face[1]).lerp(new THREE.Vector3().fromArray(face[2]), u);
      return a.lerp(b, v).addScaledVector(new THREE.Vector3().fromArray(normal), offset).toArray() as [number, number, number];
    };
    this.face([bilinear(u0, v0), bilinear(u0, v1), bilinear(u1, v1), bilinear(u1, v0)], part, normal);
  }

  panel(points: readonly V[], normal: V, part: number, depth = .045): void {
    const center = points.reduce((sum, p) => sum.add(new THREE.Vector3().fromArray(p)), new THREE.Vector3()).divideScalar(points.length);
    const direction = new THREE.Vector3().fromArray(normal);
    const inside = points.map(p => new THREE.Vector3().fromArray(p).lerp(center, .025).addScaledVector(direction, .018).toArray() as [number, number, number]);
    const back = points.map(p => new THREE.Vector3().fromArray(p).addScaledVector(direction, -depth).toArray() as [number, number, number]);
    this.face(points, PART.recess, normal);
    this.face(inside, part, normal);
    for (let i = 0; i < points.length; i++) {
      const next = (i + 1) % points.length;
      this.quad(points[i]!, inside[i]!, inside[next]!, points[next]!, part);
      this.quad(points[i]!, back[i]!, back[next]!, points[next]!, PART.recess);
    }
  }

  cabin(c: Cabin): void {
    this.withCabin(() => {
    const lf: V = [-c.baseW, c.baseY, c.frontBase], rf: V = [c.baseW, c.baseY, c.frontBase];
    const lft: V = [-c.roofW, c.roofY, c.frontRoof], rft: V = [c.roofW, c.roofY, c.frontRoof];
    const lr: V = [-c.baseW, c.baseY, c.rearBase], rr: V = [c.baseW, c.baseY, c.rearBase];
    const lrt: V = [-c.roofW, c.roofY, c.rearRoof], rrt: V = [c.roofW, c.roofY, c.rearRoof];
    this.face([lft, rft, rrt, lrt], PART.body, [0, 1, 0]);
    const front: readonly [V, V, V, V] = [lf, lft, rft, rf];
    const rear: readonly [V, V, V, V] = [rr, rrt, lrt, lr];
    for (const [face, normal] of [[front, [0, 0, 1]], [rear, [0, 0, -1]]] as const) {
      this.face(face, PART.body, normal);
      this.patch(face, .06, .94, .09, .91, .018, PART.recess, normal);
      this.patch(face, .10, .90, .14, .86, .026, PART.glass, normal);
    }
    for (const side of [-1, 1]) {
      const face: readonly [V, V, V, V] = side < 0 ? [lf, lft, lrt, lr] : [rf, rft, rrt, rr];
      const normal: V = [side, 0, 0];
      this.face(face, PART.body, normal);
      this.patch(face, .035, .965, .08, .95, .018, PART.recess, normal);
      if(c.windowCount!==undefined){
        for(let i=0;i<c.windowCount;i++){const u=.075+i*.85/c.windowCount;this.patch(face,u,u+.85/c.windowCount-.025,.14,.87,.029,PART.glass,normal);}
      }else{
        this.patch(face, .075, c.split - .025, .14, .87, .029, PART.glass, normal);
        this.patch(face, c.split + .025, .925, .14, .87, .029, PART.glass, normal);
      }
    }
    });
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(this.parts, 1));
    geometry.setAttribute('aEngine', new THREE.Float32BufferAttribute(this.engines, 1));
    geometry.setAttribute('aCabin', new THREE.Float32BufferAttribute(this.cabins, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function paired(x: number, y: number, z: number): Pair { return [[-x, y, z], [x, y, z]]; }

function sidePoint(stations: readonly Station[], side: number, z: number, y: number, offset = .025): V {
  let segment = 0;
  while (segment < stations.length - 2 && z > stations[segment + 1]!.z) segment++;
  const a = stations[segment]!, b = stations[segment + 1]!;
  const w = a.w + (b.w - a.w) * (z - a.z) / (b.z - a.z);
  return [side * (w + offset), y, z];
}

function winglets(s: Surface, outline: readonly [V, V, V, V], thickness = .075): Pair {
  for (const side of [-1, 1]) {
    const rim = outline.map(p => [side * p[0], p[1], p[2]] as V);
    const center = rim.reduce((sum, p) => sum.add(new THREE.Vector3().fromArray(p)), new THREE.Vector3()).divideScalar(4);
    const upper = rim.map(p => {
      const v = new THREE.Vector3().fromArray(p).lerp(center, .04);
      return [v.x, p[1] + thickness / 2, v.z] as V;
    });
    const lower = upper.map(p => [p[0], p[1] - thickness, p[2]] as V);
    s.face(upper, PART.body, [0, 1, 0]);
    s.face(lower, PART.recess, [0, -1, 0]);
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      const direction: V = [(rim[i]![0] + rim[next]![0]) / 2 - center.x, 0, (rim[i]![2] + rim[next]![2]) / 2 - center.z];
      s.face([upper[i]!, upper[next]!, rim[next]!, rim[i]!], PART.body, direction);
      s.face([rim[i]!, rim[next]!, lower[next]!, lower[i]!], PART.recess, direction);
    }
  }
  const [, , outerTrail] = outline;
  return paired(outerTrail[0], outerTrail[1], outerTrail[2]);
}

function engineModules(s: Surface, x: number, y: number, rootZ: number, radius: number): { rearRoots: Pair; rearJoints: Pair } {
  const rearRoots = paired(x, y, rootZ), rearJoints = paired(x, y, rootZ + .55);
  s.box(0, y + radius * 1.15, rootZ + .23, x * 2 + radius * 2.6, .10, .31, PART.recess, 0, .04);
  s.box(0, y - radius * 1.15, rootZ + .23, x * 2 + radius * 2.6, .10, .31, PART.recess, 0, .04);
  s.box(0, y, rootZ + .31, (x - radius * 1.30) * 2, radius * 1.85, .28, PART.recess, 0, .06);
  for (const side of [-1, 1]) {
    const cx = x * side;
    for (const edge of [-1, 1]) {
      s.loft([{ z: rootZ + .045, w: .035, lo: y - radius * 1.10, hi: y + radius * 1.10, rx: .01, ry: .035 },
        { z: rootZ + .46, w: .075, lo: y - radius * 1.18, hi: y + radius * 1.32, rx: .02, ry: .06 }], PART.recess, cx + edge * radius * 1.17);
      s.box(cx, y + edge * radius * 1.10, rootZ + .09, radius * 2.35, .055, .15, PART.recess, 0, .018);
    }
    s.loft([{ z: rootZ + .09, w: radius * 1.27, lo: y + radius * .98, hi: y + radius * 1.21, rx: .05, ry: .025 },
      { z: rootZ + .57, w: radius * 1.62, lo: y + radius * 1.08, hi: y + radius * 1.55, rx: .09, ry: .035 }], PART.body, cx);
    s.tube([cx, y, rootZ + .36], [cx, y, rootZ], radius * .97, radius, PART.metal, side, 24);
    s.ringXY(cx, y, rootZ, radius, radius * .74, PART.metal, side);
    s.tube([cx, y, rootZ], [cx, y, rootZ + .32], radius * .74, radius * .55, PART.recess, side, 24);
    s.ringXY(cx, y, rootZ + .32, radius * .55, .015, PART.core, side);
    for (let rib = 0; rib < 8; rib++) {
      const a = rib * Math.PI / 4;
      const rx = Math.cos(a) * radius * 1.02, ry = Math.sin(a) * radius * 1.02;
      s.tube([cx + rx, y + ry, rootZ + .29], [cx + rx, y + ry, rootZ + .06], .018, .018, PART.recess, side, 6);
    }
    s.tube([cx * .76, y - .08, rootZ + .61], [cx * .58, y - .31, rootZ + .52], .07, .07, PART.metal, 0, 10);
    s.tube([cx * .58, y - .31, rootZ + .52], [cx * .18, y - .31, rootZ + .52], .07, .07, PART.metal, 0, 10);
    s.box(cx, y - radius * 1.10, rootZ + .40, .075, .075, .52, PART.metal);
  }
  for (let i = 0; i < 7; i++) s.box(-.32 + i * .107, y, rootZ + .145, .028, radius * 1.38, .045, PART.metal);
  return { rearRoots, rearJoints };
}

function controlPorts(s: Surface, sideRoots: Pair, frontRoots: Pair): void {
  for (const root of sideRoots) {
    const side = Math.sign(root[0]);
    s.box(root[0] - side * .20, root[1], root[2], .30, .38, .62, PART.recess, 0, .04);
    s.tube([root[0] - side * .16, root[1], root[2]], root, .17, .18, PART.metal, 0, 16);
    s.tube(root, [root[0] - side * .11, root[1], root[2]], .13, .10, PART.recess, 0, 16);
  }
  for (const root of frontRoots) {
    s.box(root[0], root[1], root[2] - .20, .46, .36, .25, PART.recess, 0, .04);
    s.tube([root[0], root[1], root[2] - .16], root, .15, .16, PART.metal, 0, 16);
    s.tube(root, [root[0], root[1], root[2] - .12], .115, .09, PART.recess, 0, 16);
  }
}

function sport(): VehicleTemplateModel {
  const template=VEHICLE_TEMPLATES.sport;
  const s = new Surface();
  const hull=template.hull;
  s.loft(hull, PART.body);
  s.loft([{ z: -4.85, w: 2.62, lo: -.66, hi: -.30 }, { z: -3.7, w: 2.80, lo: -.68, hi: -.27 },
    { z: -3.5, w: 2.78, lo: -.68, hi: -.27 }, { z: -.8, w: 2.63, lo: -.61, hi: -.26 },
    { z: 1.7, w: 2.39, lo: -.54, hi: -.25 }, { z: 4.55, w: 2.23, lo: -.44, hi: -.23 },
    { z: 5.35, w: 2.04, lo: -.40, hi: -.22 }], PART.recess);
  s.loft([{ z: -2.98, w: 1.96, lo: .34, hi: .69 }, { z: 3.13, w: 1.94, lo: .22, hi: .69 },
    { z: 3.80, w: 1.68, lo: .19, hi: .34 }], PART.body);
  s.cabin(template.cabin);
  for (const side of [-1, 1]) {
    s.loft([{ z: -4.80, w: .38, lo: .65, hi: .87 }, { z: -3.0, w: .46, lo: .69, hi: .94 },
      { z: -1.15, w: .32, lo: .60, hi: .75 }], PART.body, side * 2.22);
    const point = (z: number, y: number, offset = .035): V => sidePoint(hull, side, z, y, offset);
    s.panel([point(-4.72, .46), point(-3.70, .56), point(-3.70, -.34), point(-4.72, -.29)],
      [side, 0, 0], PART.body);
    s.panel([point(-3.70, .56), point(-1.53, .43), point(-1.40, .10), point(-2.12, -.29), point(-3.70, -.34)],
      [side, 0, 0], PART.body);
    s.panel([point(-1.25, .35), point(1.33, .23), point(1.31, -.16), point(-.91, -.25)], [side, 0, 0], PART.body);
    s.panel([point(-1.25, .32, .081), point(-.76, .42, .081), point(.53, .26, .081),
      point(.36, .10, .081), point(-1.07, .02, .081)], [side, 0, 0], PART.recess, .06);
    for (let i = 0; i < 4; i++) {
      const z = -.79 + i * .27, at = point(z, .22, .112);
      s.box(at[0], at[1], at[2], .045, .20, .042, PART.metal, 0, .007);
    }
    s.box(side * 2.36, -.52, .10, .20, .15, 4.25, PART.metal, 0, .03);
    s.box(side * 2.26, .51, -.25, .12, .065, .42, PART.recess, 0, .01);
    s.panel([[side * 1.87, .906, -4.45], [side * 2.48, .906, -4.45], [side * 2.48, .945, -3.13],
      [side * 1.87, .945, -3.13]], [0, 1, 0], PART.body, .04);
  }
  s.panel([[-1.55, .312, 3.86], [1.55, .312, 3.86], [1.70, .257, 4.55], [1.71, .195, 5.19],
    [-1.71, .195, 5.19], [-1.70, .257, 4.55]], [0, 1, 0], PART.body, .035);
  s.tube([-1.88, -.60, -5.22], [1.88, -.60, -5.22], .045, .045, PART.metal, 0, 10);
  for (const side of [-1, 1]) {
    s.tube([side * 1.98, -.43, -4.96], [side * .72, -.62, -5.29], .055, .055, PART.metal, 0, 10);
    s.tube([side * .72, -.62, -5.29], [side * .31, -.55, -5.30], .055, .055, PART.metal, 0, 10);
  }
  for (let i = 0; i < 8; i++) {
    const z = -4.72 + i * .22;
    s.box(0, .845 - i * .005, z, 3.54, .065, .095, PART.recess, 0, .01);
  }
  for (const side of [-1, 1]) s.box(side * 1.86, 1.02, -4.43, .11, .58, .30, PART.metal, 0, .02);
  s.loft([{ z: -4.80, w: 2.49, lo: 1.24, hi: 1.36, rx: .08, ry: .03 },
    { z: -4.38, w: 2.50, lo: 1.25, hi: 1.31, rx: .08, ry: .02 }], PART.body);
  lampPatches(s,template.id);
  const root=template.anchors.rearRoots[1];
  const engines=engineModules(s,root[0],root[1],root[2],template.engineRadius);
  const {sideRoots,frontRoots}=template.anchors;
  controlPorts(s, sideRoots, frontRoots);
  const wingTips = winglets(s, template.wingOutline);
  return { geometry: s.geometry(), wingTips, propulsion: { ...engines, sideRoots, frontRoots } };
}

function sedan(): VehicleTemplateModel {
  const template=VEHICLE_TEMPLATES.sedan;
  const s = new Surface();
  const hull=template.hull;
  s.loft(hull, PART.body);
  s.loft([{ z: -5.36, w: 2.27, lo: -.66, hi: -.28 }, { z: -3.6, w: 2.43, lo: -.72, hi: -.25 },
    { z: 3.5, w: 2.31, lo: -.64, hi: -.25 }, { z: 5.34, w: 2.14, lo: -.54, hi: -.25 }], PART.recess);
  s.loft([{ z: -3.22, w: 1.99, lo: .62, hi: .99 }, { z: 3.40, w: 1.99, lo: .61, hi: .99 }], PART.body);
  s.cabin(template.cabin);
  for (const side of [-1, 1]) {
    const point = (z: number, y: number, offset = .028): V => sidePoint(hull, side, z, y, offset);
    for (const [rear, front] of [[-3.10, -.24], [-.08, 3.10]]) {
      s.panel([point(rear, .86), point(front, .85), point(front - .10, -.22), point(rear + .08, -.25)],
        [side, 0, 0], PART.body);
    }
    for (const [rear, front] of [[-3.64, -.20], [-.20, 3.45]]) {
      s.panel([point(rear, .47, .078), point(front, .47, .078), point(front, .30, .078), point(rear, .30, .078)],
        [side, 0, 0], PART.recess, .04);
    }
    s.box(side * 2.37, -.34, -.12, .14, .14, 7.90, PART.recess, 0, .02);
    for (const z of [-1.78, 1.33]) {
      const at = point(z, .73, .094);
      s.box(at[0], at[1], at[2], .10, .08, .48, PART.metal, 0, .015);
    }
    for (const z of [-3.17, -.16, 3.15]) {
      const at = point(z, .33, .020);
      s.box(at[0], at[1], at[2], .028, 1.13, .038, PART.recess, 0, .005);
    }
    s.box(side * 2.12, .98, 2.34, .42, .22, .46, PART.recess, 0, .045);
    s.box(side * 2.20, .99, 2.38, .37, .12, .34, PART.body, 0, .035);
    s.box(side * 1.83, .92, -4.27, .055, .035, 1.18, PART.recess, 0, .008);
    for (let i = 0; i < 4; i++) s.box(side * 1.90, -.26, -3.66 + i * .20, .55, .11, .08, PART.metal, 0, .015);
  }
  s.box(0, .935, -4.53, 3.72, .055, .06, PART.recess, 0, .01);
  s.box(0, .93, 4.02, .045, .025, 1.35, PART.recess, 0, .005);
  s.box(0, -.11, -5.40, 1.02, .29, .09, PART.recess, 0, .025);
  lampPatches(s,template.id);
  const root=template.anchors.rearRoots[1];
  const engines=engineModules(s,root[0],root[1],root[2],template.engineRadius);
  const {sideRoots,frontRoots}=template.anchors;
  controlPorts(s, sideRoots, frontRoots);
  const wingTips = winglets(s, template.wingOutline);
  return { geometry: s.geometry(), wingTips, propulsion: { ...engines, sideRoots, frontRoots } };
}

function utility(): VehicleTemplateModel {
  const template=VEHICLE_TEMPLATES.utility;
  const s = new Surface();
  s.loft(template.hull,PART.body);
  s.loft([{ z: -5.38, w: 2.40, lo: .54, hi: 3.22, rx: .14, ry: .15 },
    { z: .52, w: 2.42, lo: .54, hi: 3.22, rx: .14, ry: .15 },
    { z: .91, w: 2.28, lo: .54, hi: 3.05, rx: .12, ry: .14 }], PART.body);
  s.cabin(template.cabin);
  s.loft([{ z: -5.51, w: 2.48, lo: -.76, hi: -.25 }, { z: .85, w: 2.49, lo: -.78, hi: -.23 },
    { z: 5.37, w: 2.19, lo: -.55, hi: -.17 }], PART.recess);
  s.box(0, -.04, -5.58, 4.98, .16, .23, PART.recess, 0, .035);
  s.box(0, -.16, 5.51, 4.47, .39, .24, PART.recess, 0, .05);
  for (const side of [-1, 1]) {
    s.box(side * 2.47, .34, -2.27, .14, .16, 6.10, PART.recess, 0, .025);
    s.box(side * 2.48, 2.78, -2.32, .09, .065, 5.83, PART.recess, 0, .015);
    s.box(side * 2.47, 1.56, -2.34, .042, 2.00, 5.56, PART.cowl, 0, .008);
    for (let i = 0; i < 5; i++) s.box(side * 2.51, 1.62, -4.83 + i * 1.12, .10, 2.12, .075, PART.metal, 0, .015);
    s.box(side * 2.50, -.31, -2.33, .22, .19, 6.24, PART.metal, 0, .035);
    s.box(side * 2.47, 1.33, 1.08, .14, .72, .13, PART.recess, 0, .02);
    s.box(side * 2.26, .43, 2.36, .08, .12, 2.49, PART.recess, 0, .012);
    s.box(side * 2.19, .89, 2.45, .09, .08, .52, PART.metal, 0, .01);
    s.box(side * 2.23, 1.61, 3.90, .33, .24, .42, PART.recess, 0, .04);
    s.box(side * 2.30, 1.62, 3.91, .26, .15, .31, PART.body, 0, .035);
    for (const z of [-4.78, -2.20, .28]) s.box(side * 2.29, 3.27, z, .19, .14, .14, PART.metal, 0, .025);
  }
  for (const side of [-1, 1]) {
    s.box(side * 1.12, 1.84, -5.435, 2.15, 2.32, .085, PART.cowl, 0, .06);
    for (const y of [.84, 1.77, 2.75]) s.box(side * 2.22, y, -5.51, .28, .14, .10, PART.metal, 0, .025);
    s.box(side * .13, 1.53, -5.52, .09, .64, .11, PART.metal, 0, .018);
    s.box(side * .27, 1.54, -5.56, .34, .065, .095, PART.recess, 0, .015);
    s.box(side * 2.13, 2.96, -5.49, .16, .08, .055, PART.cowl, 0, .008);
  }
  for (let i = 0; i < 6; i++) s.box(0, 3.245, -4.78 + i * .94, 4.29, .065, .08, PART.recess, 0, .012);
  lampPatches(s,template.id);
  s.box(0, .91, 5.12, 3.74, .055, .055, PART.recess, 0, .008);
  const root=template.anchors.rearRoots[1];
  const engines=engineModules(s,root[0],root[1],root[2],template.engineRadius);
  const {sideRoots,frontRoots}=template.anchors;
  controlPorts(s, sideRoots, frontRoots);
  const wingTips = winglets(s, template.wingOutline);
  return { geometry: s.geometry(), wingTips, propulsion: { ...engines, sideRoots, frontRoots } };
}


class TrafficSurface extends Surface {
  override box(x:number,y:number,z:number,width:number,height:number,depth:number,part:number,engine=0):void {
    const a=x-width/2,b=x+width/2,c=y-height/2,d=y+height/2,e=z-depth/2,f=z+depth/2;
    this.face([[a,c,e],[a,d,e],[b,d,e],[b,c,e]],part,[0,0,-1],engine);
    this.face([[a,c,f],[b,c,f],[b,d,f],[a,d,f]],part,[0,0,1],engine);
    this.face([[a,c,e],[a,c,f],[a,d,f],[a,d,e]],part,[-1,0,0],engine);
    this.face([[b,c,e],[b,d,e],[b,d,f],[b,c,f]],part,[1,0,0],engine);
    this.face([[a,d,e],[a,d,f],[b,d,f],[b,d,e]],part,[0,1,0],engine);
    this.face([[a,c,e],[b,c,e],[b,c,f],[a,c,f]],part,[0,-1,0],engine);
  }
}

function lampPatches(s:Surface,template:VehicleTemplate):void {
  const data=VEHICLE_TEMPLATES[template];
  for(const side of ['front','rear'] as const){
    const lamp=data.lamps[side],direction:V=[0,0,side==='front'?1:-1];
    const width=lamp.kind==='pair'?lamp.centreXM*2+lamp.widthM:lamp.widthM;
    s.box(0,lamp.yM,lamp.zM-direction[2]*.082,width+.12,lamp.heightM+.12,.14,PART.recess);
    for(const center of lamp.kind==='pair'?[-lamp.centreXM,lamp.centreXM]:[0])for(const strip of lamp.strips){
      const x0=center-lamp.widthM/2,x1=center+lamp.widthM/2,y=lamp.yM+strip.offsetYM,h=strip.heightM/2;
      s.face([[x0,y-h,lamp.zM],[x1,y-h,lamp.zM],[x1,y+h,lamp.zM],[x0,y+h,lamp.zM]],side==='front'?PART.front:PART.lamp,direction);
    }
  }
}

function simpleEngines(s:Surface,template:VehicleTemplate,detail:VehicleDetail):void {
  const data=VEHICLE_TEMPLATES[template],segments=detail==='traffic'?8:24,r=data.engineRadius;
  for(let i=0;i<2;i++){
    const root=data.anchors.rearRoots[i]!,side=i===0?-1:1;
    s.tube([root[0],root[1],root[2]+.32],root,r*.94,r,PART.metal,side,segments);
    s.ringXY(root[0],root[1],root[2],r,r*.66,PART.metal,side,segments);
    s.tube(root,[root[0],root[1],root[2]+.23],r*.66,r*.42,PART.recess,side,segments);
    s.box(root[0],root[1]+r,root[2]+.22,r*2.35,.08,.44,PART.body);
  }
  s.box(0,data.anchors.rearRoots[0][1],data.anchors.rearRoots[0][2]+.26,Math.abs(data.anchors.rearRoots[0][0])*2-r*2.5,r*1.9,.24,PART.recess);
}

function simplePorts(s:Surface,template:VehicleTemplate):void {
  const data=VEHICLE_TEMPLATES[template];
  for(const root of data.anchors.sideRoots){
    const x=root[0],side=Math.sign(x);
    s.box(x-side*.10,root[1],root[2],.18,.30,.51,PART.recess);
    s.face([[x,root[1]-.12,root[2]-.22],[x,root[1]+.12,root[2]-.22],[x,root[1]+.12,root[2]+.22],[x,root[1]-.12,root[2]+.22]],PART.recess,[side,0,0]);
  }
  for(const root of data.anchors.frontRoots){
    s.box(root[0],root[1],root[2]-.10,.30,.26,.18,PART.recess);
    s.face([[root[0]-.12,root[1]-.10,root[2]],[root[0]+.12,root[1]-.10,root[2]],[root[0]+.12,root[1]+.10,root[2]],[root[0]-.12,root[1]+.10,root[2]]],PART.recess,[0,0,1]);
  }
}

function reducedModel(template:VehicleTemplate,detail:VehicleDetail):VehicleTemplateModel {
  const s=detail==='traffic'?new TrafficSurface():new Surface(),data=VEHICLE_TEMPLATES[template],c=data.cabin;
  const rear=data.bounds.min[2]+.32,front=data.bounds.max[2]-.12;
  const width=Math.max(c.baseW+.20,data.wingOutline[0][0]-.05);
  const sport=template==='sport',flatbed=template==='flatbed',bus=template==='bus',utility=template==='utility';
  const belt=sport?.62:flatbed?.56:utility?.63:.84;
  s.loft(data.hull,PART.body);
  s.loft(data.hull.map(v=>({...v,w:v.w+.015,lo:v.lo-.02,hi:v.lo+.24})),PART.recess);
  s.cabin(c);
  if(utility){
    s.loft([{z:rear+.18,w:width*.99,lo:.54,hi:3.18},{z:.62,w:width*.99,lo:.54,hi:3.18}],PART.body);
    for(const side of [-1,1])s.box(side*width,1.70,-2.6,.045,1.9,4.5,PART.cowl);
    for(const side of [-1,1])s.box(side*1.08,1.78,rear-.01,2.05,2.18,.035,PART.cowl);
    s.box(0,1.74,rear-.04,.06,1.8,.04,PART.recess);
  }
  if(bus){
    s.box(0,data.bounds.max[1]-.13,-2.8,3.25,.18,2.8,PART.recess);
  }
  if(flatbed){
    s.box(0,.55,-3.25,width*1.95,.20,7.55,PART.cowl);
    for(const side of [-1,1]){
      s.box(side*width,.93,-3.25,.10,.66,7.55,PART.metal);
      s.box(side*width,1.30,-3.25,.12,.10,7.55,PART.recess);
    }
    for(let z=-6.2;z<.5;z+=1.6)s.box(0,.67,z,width*1.82,.04,.045,PART.recess);
  }
  if(sport){
    for(const side of [-1,1])s.box(side*1.82,.99,-4.35,.08,.42,.20,PART.metal);
    s.box(0,1.24,-4.52,4.7,.09,.32,PART.body);
    for(let i=0;i<4;i++)s.box(0,.845,-4.65+i*.37,3.2,.035,.07,PART.recess);
  }
  for(const side of [-1,1])s.box(side*(width+.02),belt-.15,(rear+front)/2,.055,.12,(front-rear)*.82,PART.recess);
  simpleEngines(s,template,detail);simplePorts(s,template);lampPatches(s,template);
  const wingTips=winglets(s,data.wingOutline);
  return {geometry:s.geometry(),wingTips,propulsion:{rearRoots:data.anchors.rearRoots,rearJoints:data.anchors.rearJoints,sideRoots:data.anchors.sideRoots,frontRoots:data.anchors.frontRoots}};
}

export function createVehicleTemplate(template:VehicleTemplate,detail:VehicleDetail='hero'):VehicleTemplateModel {
  if(detail==='traffic')return reducedModel(template,detail);
  switch(template){
    case 'sport':return sport();
    case 'sedan':return sedan();
    case 'utility':return utility();
    case 'commuter':case 'bus':case 'flatbed':return reducedModel(template,detail);
  }
}

export function vehicleSurfaceColor(part:number,id:string='player'):V {
  switch(part){
    case PART.body:return vehicleDefaultPaint(id);
    case PART.recess:return VEHICLE_FINISH_MATERIALS.recess;
    case PART.glass:return VEHICLE_FINISH_MATERIALS.glass;
    case PART.cowl:return VEHICLE_FINISH_MATERIALS.polymer;
    case PART.lamp:return [4,.30,.20];
    case PART.metal:return VEHICLE_FINISH_MATERIALS.metal;
    case PART.core:return [.10,.34,.62];
    case PART.front:return [2,2.15,2.3];
    case PART.sign:return [1,.72,.20];
    default:throw new Error('SKYRIVER_VEHICLE_PART_UNKNOWN:'+String(part));
  }
}

export function createVehicleModel(input:VehicleId|VehicleDefinition,detail:VehicleDetail='traffic'):VehicleModel {
  const definition=typeof input==='string'?vehicleDefinition(input):input,id=definition.id,raw=createVehicleTemplate(definition.template,detail);let geometry=raw.geometry;
  const {scale,offset}=definition.placement;
  if(definition.taxiSign){
    const sign=detail==='traffic'?new TrafficSurface():new Surface();
    const layout=VEHICLE_TEMPLATES[definition.template].taxiSignLayout;
    sign.withCabin(() => sign.box(...layout.center,...layout.size,PART.sign));
    const extra=sign.geometry(),merged=new THREE.BufferGeometry();
    for(const name of ['position','normal','aPart','aEngine','aCabin']){
      const a=geometry.getAttribute(name),b=extra.getAttribute(name),array=new Float32Array(a.array.length+b.array.length);
      array.set(a.array);array.set(b.array,a.array.length);merged.setAttribute(name,new THREE.BufferAttribute(array,a.itemSize));
    }
    geometry.dispose();extra.dispose();geometry=merged;
  }
  const output=geometry;output.scale(scale,scale,scale);output.translate(...offset);
  const position=output.getAttribute('position'),normal=output.getAttribute('normal'),parts=output.getAttribute('aPart');
  const colors=new Float32Array(position.count*3),glass=new Float32Array(position.count);
  for(let i=0;i<position.count;i++){
    const part=parts.getX(i),color=vehicleSurfaceColor(part,id),shade=part===PART.lamp||part===PART.front||part===PART.sign?1:.70+.18*Math.max(0,normal.getY(i))+.08*Math.max(0,normal.getZ(i));
    colors[i*3]=color[0]*shade;colors[i*3+1]=color[1]*shade;colors[i*3+2]=color[2]*shade;glass[i]=part===PART.glass?1:0;
  }
  output.setAttribute('color',new THREE.BufferAttribute(colors,3));output.setAttribute('aGlass',new THREE.BufferAttribute(glass,1));output.setAttribute('aSurfaceNormal',normal.clone());
  output.computeBoundingBox();output.computeBoundingSphere();
  const b=output.boundingBox!;const visualBounds:VehicleBounds={min:[b.min.x,b.min.y,b.min.z],max:[b.max.x,b.max.y,b.max.z]};
  const triangleCount=(output.index?.count??position.count)/3;
  if(triangleCount>VEHICLE_TRIANGLE_BUDGETS[detail])throw new Error('SKYRIVER_VEHICLE_OVER_BUDGET:'+id+':'+detail+':'+String(triangleCount));
  return {geometry:output,definition,visualBounds,wingTips:definition.anchors.wingTips,
    propulsion:{rearRoots:definition.anchors.rearRoots,rearJoints:definition.anchors.rearJoints,sideRoots:definition.anchors.sideRoots,frontRoots:definition.anchors.frontRoots}};
}
