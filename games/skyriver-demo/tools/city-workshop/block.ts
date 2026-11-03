import * as THREE from 'three';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import industrialFontData from 'three/examples/fonts/helvetiker_bold.typeface.json';
import residentialFontData from 'three/examples/fonts/optimer_bold.typeface.json';
import transitFontData from 'three/examples/fonts/droid/droid_sans_mono_regular.typeface.json';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createWorkshopArt, type ArtRect } from './art';
import type { StudyBlock, StudyLayer, StudyVariant, Point3 } from './types';

type Layer = StudyLayer | 'structures';
type Surface = THREE.MeshStandardMaterial;
const fontLoader = new FontLoader();
const buildingNames = [
  { text: 'WARDEN', strokeOffset: 0.008, font: fontLoader.parse(industrialFontData), face: 0xe0cba1, side: 0x756855, light: 0xf0d6a1 },
  { text: 'VELA', strokeOffset: 0.006, font: fontLoader.parse(residentialFontData), face: 0xd6dfd7, side: 0x667570, light: 0xd5e5df },
  { text: 'MERIDIAN', strokeOffset: 0.024, font: fontLoader.parse(transitFontData), face: 0xd6c299, side: 0x746349, light: 0xf0c88d },
] as const;
interface NamePlacement { readonly identity: 0 | 1 | 2; readonly width: number; readonly position: Point3; readonly yaw?: number; }


interface Batch { readonly parent: THREE.Group; readonly material: THREE.Material; readonly geometry: THREE.BufferGeometry[]; }

class GuideCurve extends THREE.Curve<THREE.Vector3> {
  private readonly path = new THREE.Path();
  private readonly point = new THREE.Vector2();
  private readonly before = new THREE.Vector2();
  private readonly after = new THREE.Vector2();
  constructor() {
    super();
    this.path.moveTo(-108, 48);
    this.path.lineTo(108, 48);
    this.path.absarc(108, 70, 22, -Math.PI / 2, 0, false);
    this.path.lineTo(130, 126);
    this.path.absarc(108, 126, 22, 0, Math.PI / 2, false);
    this.path.lineTo(-108, 148);
    this.path.absarc(-108, 126, 22, Math.PI / 2, Math.PI, false);
    this.path.lineTo(-130, 70);
    this.path.absarc(-108, 70, 22, Math.PI, Math.PI * 1.5, false);
  }
  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    this.path.getPoint(((t % 1) + 1) % 1, this.point);
    return target.set(this.point.x, 27, this.point.y);
  }
  override getTangent(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    this.path.getPoint(((t - 0.0001) % 1 + 1) % 1, this.before);
    this.path.getPoint(((t + 0.0001) % 1 + 1) % 1, this.after);
    return target.set(this.after.x - this.before.x, 0, this.after.y - this.before.y).normalize();
  }
}

/** Build one bounded district. All dimensions use metres. */
export function createStudyBlock(variant: StudyVariant): StudyBlock {
  const root = new THREE.Group(); root.name = `study.${variant}`;
  const structures = new THREE.Group(); structures.name = 'study.structures'; root.add(structures);
  const layers = Object.fromEntries((['platforms', 'bridges', 'transit', 'names', 'ads', 'details'] as const).map(name => {
    const group = new THREE.Group(); group.name = `study.${name}`; root.add(group); return [name, group];
  })) as Record<StudyLayer, THREE.Group>;
  const art = createWorkshopArt();
  const nameBays: THREE.Box3[] = [];
  const namePlacements: readonly NamePlacement[] = variant === 'district' ? [
    { identity: 0, width: 38, position: [-111, 186, -23.5] },
    { identity: 1, width: 72, position: [80, 113, -15.5] },
    { identity: 2, width: 55, position: [42, 46, 141.5] },
    { identity: 0, width: 37, position: [-111, 205, -92.3], yaw: Math.PI },
    { identity: 1, width: 43, position: [92, 190, -103.3], yaw: Math.PI },
    { identity: 2, width: 33, position: [-10, 129, 79.7], yaw: Math.PI },
  ] : [
    { identity: 0, width: 90, position: [-82, 130, -0.7] },
    { identity: 1, width: 80, position: [80, 130, -4.5] },
    { identity: 2, width: 95, position: [25, 100, 147.5] },
  ];
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const cache = new Map<string, THREE.BufferGeometry>();
  const batches = new Map<string, Batch>();
  const emission: { readonly material: Surface; readonly level: number }[] = [];
  let parts = 0, windows = 0, night = true;

  function material(color: number, roughness = 0.72, metalness = 0.15, glow?: number, intensity = 0): Surface {
    const value = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: glow ?? 0x000000, emissiveIntensity: intensity });
    materials.push(value);
    if (intensity) emission.push({ material: value, level: intensity });
    return value;
  }
  const concrete = material(0x354047, 0.88, 0.08);
  const pale = material(0x737872, 0.83, 0.08);
  const steel = material(0x182930, 0.48, 0.54);
  const warmSteel = material(0x5c4c3b, 0.62, 0.4);
  const glass = material(0x152c38, 0.22, 0.52);
  const amber = material(0xd2a46a, 0.46, 0.04, 0xe9ad63, 1.35);
  const ivory = material(0xd5d4b8, 0.44, 0.03, 0xf0d8a1, 1.05);
  const teal = material(0x4c7779, 0.5, 0.25, 0x467b79, 0.42);
  const soil = material(0x342f26, 0.98, 0);
  const leaves = material(0x3b5944, 0.92, 0);
  const status = material(0x9d522a, 0.4, 0.1, 0xf19a43, 1.7);
  const namePixels = new Uint8Array(3 * 2 * 4);
  for (let i = 0; i < buildingNames.length; i++) {
    namePixels[i * 4 + 3] = 255;
    const offset = (i + 3) * 4, color = buildingNames[i]!.light;
    namePixels[offset] = color >> 16 & 255;
    namePixels[offset + 1] = color >> 8 & 255;
    namePixels[offset + 2] = color & 255;
    namePixels[offset + 3] = 255;
  }
  const nameGlow = new THREE.DataTexture(namePixels, 3, 2);
  nameGlow.colorSpace = THREE.SRGBColorSpace;
  nameGlow.minFilter = THREE.NearestFilter; nameGlow.magFilter = THREE.NearestFilter;
  nameGlow.needsUpdate = true;
  const nameMat = material(0xffffff, 0.52, 0.25, 0xffffff, 3.5);
  nameMat.vertexColors = true; nameMat.emissiveMap = nameGlow;
  const adMat = material(0xffffff, 0.72, 0, 0xffffff, 0.42);
  adMat.map = art.ads; adMat.emissiveMap = art.ads;

  const groupOf = (layer: Layer): THREE.Group => layer === 'structures' ? structures : layers[layer];
  function add(layer: Layer, mat: THREE.Material, geometry: THREE.BufferGeometry): void {
    const key = `${layer}:${mat.id}`;
    let batch = batches.get(key);
    if (!batch) { batch = { parent: groupOf(layer), material: mat, geometry: [] }; batches.set(key, batch); }
    batch.geometry.push(geometry.index ? geometry.toNonIndexed() : geometry);
    if (geometry.index) geometry.dispose();
    parts += 1;
  }
  function box(layer: Layer, mat: THREE.Material, size: Point3, pos: Point3, bevel = 0, yaw = 0): void {
    const key = `${size.join(':')}:${bevel}`;
    let base = cache.get(key);
    if (!base) {
      base = bevel > 0 ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, bevel) : new THREE.BoxGeometry(...size);
      cache.set(key, base);
    }
    add(layer, mat, base.clone().rotateY(yaw).translate(...pos));
  }
  function rod(layer: Layer, mat: THREE.Material, a: Point3, b: Point3, radius: number): void {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), delta = to.clone().sub(from);
    const geometry = new THREE.CylinderGeometry(radius, radius, delta.length(), 8);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
    geometry.translate(...from.add(to).multiplyScalar(0.5).toArray() as [number, number, number]);
    add(layer, mat, geometry);
  }
  function plane(layer: Layer, mat: THREE.Material, rect: ArtRect, size: readonly [number, number], pos: Point3, yaw = 0): void {
    const geometry = new THREE.PlaneGeometry(...size);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, THREE.MathUtils.lerp(rect.u0, rect.u1, uv.getX(i)), THREE.MathUtils.lerp(rect.v0, rect.v1, uv.getY(i)));
    geometry.rotateY(yaw); geometry.translate(...pos); add(layer, mat, geometry);
  }
  function name(index: 0 | 1 | 2, width: number, pos: Point3, yaw = 0): void {
    const label = buildingNames[index]!;
    const geometry = new TextGeometry(label.text, {
      font: label.font, size: 1, depth: 0.12, curveSegments: 3, steps: 1,
      bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelOffset: label.strokeOffset, bevelSegments: 1,
    });
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    const scale = width * 0.72 / (bounds.max.x - bounds.min.x);
    const depth = bounds.max.z - bounds.min.z;
    const front = new THREE.Color(label.face), side = new THREE.Color(label.side);
    const colors = new Float32Array(geometry.getAttribute('position').count * 3);
    const uv = geometry.getAttribute('uv'), normals = geometry.getAttribute('normal');
    for (const group of geometry.groups) {
      const color = group.materialIndex === 0 ? front : side;
      for (let i = group.start; i < group.start + group.count; i++) {
        color.toArray(colors, i * 3);
        uv.setXY(i, (index + 0.5) / 3, group.materialIndex === 0 && normals.getZ(i) > 0.9 ? 0.75 : 0.25);
      }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.clearGroups();
    geometry.translate(-(bounds.min.x + bounds.max.x) / 2, -(bounds.min.y + bounds.max.y) / 2, -bounds.max.z);
    geometry.scale(scale, scale, 0.5 / depth);
    geometry.rotateY(yaw).translate(...pos);
    geometry.computeBoundingBox();
    nameBays.push(geometry.boundingBox!.clone().expandByVector(new THREE.Vector3(3, 2.5, 2.5)));
    add('names', nameMat, geometry);
  }
  function poster(index: number, width: number, pos: Point3, yaw = 0): void {
    const height = width * 2;
    box('ads', steel, [width + 0.8, height + 0.8, 0.48], pos, 0.12, yaw);
    const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    plane('ads', adMat, art.adRects[index]!, [width, height], [pos[0] + normal.x * 0.26, pos[1], pos[2] + normal.z * 0.26], yaw);
  }
  function inNameBay(size: Point3, pos: Point3): boolean {
    return nameBays.some(bay => pos[0] + size[0] / 2 >= bay.min.x && pos[0] - size[0] / 2 <= bay.max.x
      && pos[1] + size[1] / 2 >= bay.min.y && pos[1] - size[1] / 2 <= bay.max.y
      && pos[2] + size[2] / 2 >= bay.min.z && pos[2] - size[2] / 2 <= bay.max.z);
  }
  function facadeTrim(size: Point3, pos: Point3): void {
    let pieces = [{ x0: pos[0] - size[0] / 2, x1: pos[0] + size[0] / 2, y0: pos[1] - size[1] / 2, y1: pos[1] + size[1] / 2 }];
    for (const bay of nameBays) {
      if (pos[2] + size[2] / 2 < bay.min.z || pos[2] - size[2] / 2 > bay.max.z) continue;
      pieces = pieces.flatMap(piece => {
        const x0 = Math.max(piece.x0, bay.min.x), x1 = Math.min(piece.x1, bay.max.x);
        const y0 = Math.max(piece.y0, bay.min.y), y1 = Math.min(piece.y1, bay.max.y);
        if (x0 >= x1 || y0 >= y1) return [piece];
        return [
          { x0: piece.x0, x1: x0, y0: piece.y0, y1: piece.y1 },
          { x0: x1, x1: piece.x1, y0: piece.y0, y1: piece.y1 },
          { x0, x1, y0: piece.y0, y1: y0 },
          { x0, x1, y0: y1, y1: piece.y1 },
        ].filter(part => part.x1 - part.x0 > 0.01 && part.y1 - part.y0 > 0.01);
      });
    }
    for (const piece of pieces) box('structures', steel, [piece.x1 - piece.x0, piece.y1 - piece.y0, size[2]], [(piece.x0 + piece.x1) / 2, (piece.y0 + piece.y1) / 2, pos[2]]);
  }
  function facade(cx: number, cz: number, width: number, depth: number, bottom: number, top: number, seed: number): void {
    const h = top - bottom;
    for (const side of [-1, 1]) {
      const z = cz + side * (depth / 2 + 0.16);
      for (let x = -width / 2 + 2; x <= width / 2 - 1; x += 10) facadeTrim([0.7, h - 1, 1.1], [cx + x, (top + bottom) / 2, z]);
      for (let floor = 0; floor < Math.floor(h / 6.2) - 1; floor += 1) {
        const y = bottom + 4.2 + floor * 6.2;
        if (floor % 4 === 0) facadeTrim([width, 0.55, 1.4], [cx, y - 1.8, z]);
        for (let col = 0; col < Math.floor(width / 5.2) - 1; col += 1) {
          const run = Math.floor(col / 3);
          const hash = Math.sin((Math.floor(floor / 2) * 13.7 + run * 31.9 + seed * 23.3 + side) * 7.13) * 43758.5453;
          if (hash - Math.floor(hash) < 0.66) continue;
          const x = cx - width / 2 + 5 + col * 5.2;
          if (inNameBay([3.8, 2.6, 0.17], [x, y, z + side * 0.52])) continue;
          box('structures', (floor + run + seed) % 4 === 0 ? ivory : amber, [3.8, 2.6, 0.17], [x, y, z + side * 0.52]);
          windows += 1;
        }
      }
    }
    for (const side of [-1, 1]) {
      const x = cx + side * (width / 2 + 0.12);
      for (let floor = 0; floor < Math.floor(h / 7) - 1; floor += 1) {
        if ((floor + seed) % 4 > 1) continue;
        if (inNameBay([0.29, 3.3, depth * 0.62], [x, bottom + 5 + floor * 7, cz])) continue;
        box('structures', glass, [0.25, 3.3, depth * 0.62], [x, bottom + 5 + floor * 7, cz]);
        if (floor % 3 === 0) box('structures', ivory, [0.29, 1.7, depth * 0.32], [x + side * 0.1, bottom + 5 + floor * 7, cz - depth * 0.18]);
      }
    }
  }
  function mass(cx: number, cz: number, width: number, depth: number, bottom: number, top: number, mat: Surface, seed: number): void {
    box('structures', mat, [width, top - bottom, depth], [cx, (bottom + top) / 2, cz], 0.38);
    facade(cx, cz, width, depth, bottom, top, seed);
    box('structures', steel, [width + 0.7, 1.1, depth + 0.7], [cx, top - 1, cz], 0.14);
  }
  function rail(layer: Layer, a: Point3, b: Point3): void {
    rod(layer, steel, [a[0], a[1] + 1.35, a[2]], [b[0], b[1] + 1.35, b[2]], 0.095);
    rod(layer, steel, [a[0], a[1] + 0.65, a[2]], [b[0], b[1] + 0.65, b[2]], 0.06);
    const distance = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.ceil(distance / 3.4));
    for (let i = 0; i <= n; i += 1) {
      const t = i / n; box(layer, steel, [0.16, 1.4, 0.16], [a[0] + (b[0] - a[0]) * t, a[1] + 0.7, a[2] + (b[2] - a[2]) * t]);
    }
  }
  function door(layer: Layer, x: number, y: number, z: number, width = 3.8): void {
    box(layer, steel, [width + 1.2, 6.3, 0.8], [x, y + 3.15, z]);
    box(layer, glass, [width, 5.4, 0.3], [x, y + 2.8, z + 0.46]);
    box(layer, ivory, [width - 0.3, 0.28, 0.32], [x, y + 5.4, z + 0.65]);
    box(layer, steel, [0.1, 5, 0.37], [x, y + 2.6, z + 0.68]);
  }
  function planter(layer: Layer, x: number, y: number, z: number): void {
    box(layer, warmSteel, [4.8, 1.1, 2.8], [x, y + 0.55, z], 0.12);
    box(layer, soil, [4.4, 0.12, 2.4], [x, y + 1.1, z]);
    for (let i = 0; i < 3; i += 1) {
      const g = new THREE.SphereGeometry(1.25, 10, 7); g.scale(0.6, 1.1, 0.55); g.translate(x - 1.4 + i * 1.3, y + 1.9, z);
      add(layer, leaves, g);
    }
  }
  function person(layer: Layer, x: number, y: number, z: number): void {
    box(layer, warmSteel, [0.46, 0.8, 0.32], [x, y + 1.13, z], 0.08);
    const head = new THREE.SphereGeometry(0.19, 8, 6); head.translate(x, y + 1.74, z); add(layer, pale, head);
    box(layer, steel, [0.16, 0.75, 0.19], [x - 0.13, y + 0.39, z]);
    box(layer, steel, [0.16, 0.75, 0.19], [x + 0.13, y + 0.39, z]);
  }
  function terrace(cx: number, cz: number, width: number, depth: number, y: number, openings: Partial<Record<'left' | 'right' | 'front' | 'back', readonly [number, number]>> = {}): void {
    box('platforms', concrete, [width, 1.4, depth], [cx, y - 0.7, cz], 0.18);
    box('platforms', steel, [width - 1, 1.8, 0.9], [cx, y - 2, cz + depth / 2 - 0.8]);
    for (let x = cx - width / 2 + 7; x < cx + width / 2; x += 12) box('platforms', steel, [0.7, 2.5, depth - 1], [x, y - 2.2, cz]);
    for (const side of [-1, 1] as const) {
      const x = cx + side * width / 2;
      const gap = openings[side < 0 ? 'left' : 'right'];
      if (gap) {
        rail('platforms', [x, y, cz - depth / 2], [x, y, gap[0]]);
        rail('platforms', [x, y, gap[1]], [x, y, cz + depth / 2]);
      } else rail('platforms', [x, y, cz - depth / 2], [x, y, cz + depth / 2]);
    }
    const frontGap = openings.front;
    if (frontGap) {
      rail('platforms', [cx - width / 2, y, cz + depth / 2], [frontGap[0], y, cz + depth / 2]);
      rail('platforms', [frontGap[1], y, cz + depth / 2], [cx + width / 2, y, cz + depth / 2]);
    } else rail('platforms', [cx - width / 2, y, cz + depth / 2], [cx + width / 2, y, cz + depth / 2]);
    if (openings.back) {
      rail('platforms', [cx - width / 2, y, cz - depth / 2], [openings.back[0], y, cz - depth / 2]);
      rail('platforms', [openings.back[1], y, cz - depth / 2], [cx + width / 2, y, cz - depth / 2]);
    }
    for (const side of [-1, 1]) {
      planter('platforms', cx + side * (width / 2 - 5), y, cz + depth / 2 - 5);
    }
    for (let i = 0; i < 4; i += 1) person('platforms', cx - width * 0.24 + i * 8, y, cz - depth / 2 + Math.min(depth - 3, 5 + i % 2 * 3));
  }
  function bridge(a: Point3, b: Point3, width: number): void {
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz), cx = (a[0] + b[0]) / 2, cz = (a[2] + b[2]) / 2, y = a[1];
    box('bridges', concrete, [width, 1.2, length + 0.4], [cx, y - 0.6, cz], 0.12, yaw);
    for (const side of [-1, 1]) {
      const ox = Math.cos(yaw) * width / 2 * side, oz = -Math.sin(yaw) * width / 2 * side;
      rail('bridges', [a[0] + ox, y, a[2] + oz], [b[0] + ox, y, b[2] + oz]);
      rod('bridges', steel, [a[0] + ox, y - 1.8, a[2] + oz], [b[0] + ox, y - 1.8, b[2] + oz], 0.36);
      for (let i = 0; i < Math.ceil(length / 10); i += 1) {
        const t = (i + 0.3) / Math.ceil(length / 10), u = Math.min(1, t + 8 / length);
        rod('bridges', steel, [a[0] + dx * t + ox, y - 1.8, a[2] + dz * t + oz], [a[0] + dx * u + ox, y - 0.55, a[2] + dz * u + oz], 0.13);
      }
    }
  }

  for (const placement of namePlacements) name(placement.identity, placement.width, placement.position, placement.yaw);
  root.userData.identityBays = nameBays.map(bay => ({ min: bay.min.toArray(), max: bay.max.toArray() }));

  box('structures', concrete, [356, 5, 330], [0, -2.5, 0], 0.6);
  box('structures', steel, [358, 1, 332], [0, -5.1, 0], 0.3);
  for (const [x, z, w, d] of [[-82, -58, 126, 112], [80, -60, 114, 108], [25, 100, 148, 92]]) {
    box('structures', concrete, [w!, 16, d!], [x!, 8, z!], 0.38);
  }
  if (variant === 'slabs') {
    mass(-82, -58, 126, 112, 16, 240, concrete, 1);
    mass(80, -60, 114, 108, 16, 205, pale, 2);
    mass(25, 100, 148, 92, 16, 145, steel, 3);
  } else {
    mass(-111, -58, 40, 66, 16, 240, concrete, 1);
    mass(-55, -75, 42, 52, 16, 211, concrete, 2);
    mass(-84, -33, 100, 64, 16, 78, concrete, 3);
    box('structures', steel, [26, 12, 33], [-82, 155, -69], 0.25);
    box('structures', concrete, [27, 8, 37], [-82, 169, -69], 0.3);
    mass(80, -60, 92, 86, 16, 140, pale, 4);
    mass(83, -69, 72, 65, 140, 178, pale, 5);
    mass(92, -79, 48, 46, 178, 205, concrete, 6);
    mass(-10, 104, 38, 46, 16, 145, concrete, 7);
    mass(60, 99, 78, 82, 16, 54, concrete, 8);
    box('structures', steel, [39, 9, 47], [-10, 129, 104], 0.3);
    box('structures', pale, [34, 4, 42], [-10, 146, 104], 0.3);

    terrace(-80, 17, 100, 40, 42, { right: [4.5, 13.5] });
    terrace(73, 5.5, 82, 45, 42, { left: [4.5, 13.5] });
    rail('platforms', [-34, 42, -3], [-30, 42, -3]);
    rail('platforms', [32, 42, -17], [34, 42, -17]);
    terrace(-85, 16, 90, 42, 68, { front: [-72, -48] });
    terrace(15, 82, 112, 26, 68, { back: [3, 27] });
    bridge([-30, 42, 9], [32, 42, 9], 8);
    bridge([-60, 68, 37], [15, 68, 69], 9);
    // Vertical cores carry the upper galleries down to the podium.
    box('platforms', steel, [10, 76, 13], [-125, 38, 0], 0.24);
    box('platforms', steel, [10, 76, 13], [-35, 38, 76], 0.24);
    for (const y of [42, 68]) door('platforms', -125, y, 6.8);
    door('platforms', -35, 68, 82.8);
    door('platforms', 58, 42, -16.9); door('platforms', -72, 42, -0.3);
    // The residential terraces remain part of the platform layer.
    terrace(80, -11, 91, 12, 140);
    terrace(83, -32, 71, 10, 178);
  }

  if (variant === 'district') {
    poster(0, 12, [-109, 23, 0.7]);
    poster(1, 16, [98, 73, -15.5]);
    poster(2, 5, [85, 47, 141.5]);
    poster(0, 11, [-111, 170, -92.3], Math.PI);
    poster(1, 10, [92, 163, -103.3], Math.PI);
  } else {
    poster(0, 14, [-105, 70, -0.7]);
    poster(1, 16, [98, 65, -4.5]);
    poster(2, 11, [85, 70, 147.5]);
  }

  if (variant === 'district') {
    for (const [x, y, z, w, d] of [[-111, 240, -58, 40, 66], [-55, 211, -75, 42, 52], [92, 205, -79, 48, 46], [-10, 148, 104, 34, 42]]) {
      box('details', steel, [w! * 0.55, 5, d! * 0.45], [x!, y! + 2.5, z!], 0.2);
      for (let i = 0; i < 4; i += 1) box('details', pale, [w! * 0.42, 0.7, 0.6], [x!, y! + 5.2, z! - d! * 0.16 + i * 2]);
      rod('details', steel, [x! - 9, y! + 5, z!], [x! - 9, y! + 13, z!], 0.16);
      box('details', status, [0.55, 0.55, 0.55], [x! - 9, y! + 13, z!], 0.12);
    }
    for (let y = 90; y < 225; y += 28) {
      box('details', steel, [3, 8, 2.3], [-132.2, y, -49]);
      box('details', warmSteel, [2.8, 0.3, 2.6], [-132.3, y + 3, -49]);
    }
    for (let i = 0; i < 5; i += 1) {
      box('details', steel, [7, 8, 6], [32 + i * 12, 58, 108], 0.18);
      for (let fin = 0; fin < 4; fin += 1) box('details', pale, [6.3, 0.25, 6.2], [32 + i * 12, 55 + fin * 1.4, 108]);
    }
    door('details', 43, 29, 140.65, 5);
    door('details', 57, 29, 140.65, 5);
  }

  const curve = new GuideCurve(); curve.arcLengthDivisions = 400; curve.updateArcLengths();
  const trainRoot = new THREE.Group(); trainRoot.name = 'study.train'; layers.transit.add(trainRoot);
  const trainMeshes: THREE.InstancedMesh[] = [];
  const trainPose = new THREE.Vector3(), trainDirection = new THREE.Vector3();
  const trainQuaternion = new THREE.Quaternion(), trainMatrix = new THREE.Matrix4();
  const forward = new THREE.Vector3(0, 0, 1), unit = new THREE.Vector3(1, 1, 1);
  const length = curve.getLength();
  if (variant === 'district') {
    const spine = new THREE.TubeGeometry(curve, 240, 2, 8, true); spine.translate(0, -2, 0); add('transit', concrete, spine);
    const runningRail = new THREE.TubeGeometry(curve, 240, 0.25, 6, true); runningRail.translate(0, 0.15, 0); add('transit', steel, runningRail);
    for (let i = 0; i < 32; i += 1) {
      curve.getPointAt(i / 32, trainPose);
      box('transit', concrete, [2.3, 24.5, 2.3], [trainPose.x, 12.25, trainPose.z], 0.18);
      box('transit', steel, [5.8, 1.2, 4.5], [trainPose.x, 24.5, trainPose.z], 0.12);
    }
    box('transit', concrete, [102, 1.2, 18.9], [43, 28.4, 135.45], 0.15);
    rail('transit', [-8, 29, 126], [94, 29, 126]);
    for (let x = -88; x <= 92; x += 12) {
      for (const z of [141, 155]) box('transit', steel, [0.55, 12, 0.55], [x, 33, z]);
      box('transit', steel, [0.55, 0.75, 14.6], [x, 39, 148]);
    }
    box('transit', steel, [181, 0.6, 15], [2, 39.4, 148], 0.18);
    box('transit', teal, [179, 0.22, 0.35], [2, 38.8, 155.1]);
    for (const x of [16, 25, 34, 72, 81]) person('transit', x, 29, 141.7);

    const pieces: THREE.BufferGeometry[] = [];
    const carPart = (size: Point3, pos: Point3, color: number, bevel = 0): void => {
      let g: THREE.BufferGeometry = bevel ? new RoundedBoxGeometry(...size, 2, bevel) : new THREE.BoxGeometry(...size);
      if (g.index) { const old = g; g = old.toNonIndexed(); old.dispose(); }
      g.translate(...pos);
      const c = new THREE.Color(color), colors = new Float32Array(g.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3) { colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); pieces.push(g);
    };
    carPart([5.5, 3.6, 16.4], [0, 3.1, 0], 0xb36b3d, 0.35);
    carPart([5.15, 0.4, 15.7], [0, 5, 0], 0x263840, 0.14);
    carPart([5.65, 0.5, 15.2], [0, 1.4, 0], 0x23353c, 0.12);
    carPart([4.8, 0.8, 3.1], [0, 0.8, -5.2], 0x172b34, 0.1);
    carPart([4.8, 0.8, 3.1], [0, 0.8, 5.2], 0x172b34, 0.1);
    carPart([4.4, 1.6, 0.18], [0, 3.5, 8.24], 0x152b39, 0.04);
    const carGeometry = mergeGeometries(pieces, false)!; pieces.forEach(g => g.dispose());
    const bodyMat = material(0xffffff, 0.45, 0.42); bodyMat.vertexColors = true;
    const body = new THREE.InstancedMesh(carGeometry, bodyMat, 3); body.name = 'study.train.body'; trainRoot.add(body); trainMeshes.push(body); geometries.push(carGeometry);
    const glassPieces: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) for (let window = 0; window < 5; window += 1) {
      const g = new THREE.BoxGeometry(0.08, 1.25, 1.8).toNonIndexed(); g.translate(side * 2.77, 3.5, -5.6 + window * 2.8); glassPieces.push(g);
    }
    const carWindows = mergeGeometries(glassPieces, false)!; glassPieces.forEach(g => g.dispose());
    const windowsMesh = new THREE.InstancedMesh(carWindows, ivory, 3); windowsMesh.name = 'study.train.windows'; trainRoot.add(windowsMesh); trainMeshes.push(windowsMesh); geometries.push(carWindows);
    windows += 30;
    for (const mesh of trainMeshes) { mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  }

  for (const [key, batch] of batches) {
    const geometry = mergeGeometries(batch.geometry, false);
    batch.geometry.forEach(g => g.dispose());
    if (!geometry) throw new Error(`Cannot merge workshop geometry ${key}.`);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, batch.material); mesh.name = `study.batch.${key}`;
    mesh.castShadow = (batch.parent === structures && [concrete, pale, steel].includes(batch.material as Surface))
      || ([layers.platforms, layers.bridges, layers.transit].includes(batch.parent) && batch.material === concrete);
    mesh.receiveShadow = true; batch.parent.add(mesh);
  }
  for (const geometry of cache.values()) geometry.dispose(); cache.clear();
  function update(timeSeconds: number): void {
    for (let car = 0; car < 3 && trainMeshes.length > 0; car += 1) {
      const u = ((timeSeconds * 11 - car * 18.5) / length % 1 + 1) % 1;
      curve.getPointAt(u, trainPose); curve.getTangentAt(u, trainDirection);
      trainQuaternion.setFromUnitVectors(forward, trainDirection);
      trainMatrix.compose(trainPose, trainQuaternion, unit);
      for (let mesh = 0; mesh < trainMeshes.length; mesh += 1) trainMeshes[mesh]!.setMatrixAt(car, trainMatrix);
    }
    for (let mesh = 0; mesh < trainMeshes.length; mesh += 1) trainMeshes[mesh]!.instanceMatrix.needsUpdate = true;
    status.emissiveIntensity = (night ? 1.7 : 0.35) * (0.35 + 0.65 * Math.max(0, Math.sin(timeSeconds * 1.8)));
  }
  const block: StudyBlock = {
    root, layers,
    views: {
      arrival: { position: [335, 194, 340], target: [0, 87, 12] },
      public: { position: [55, 105, 65], target: [-35, 53, 12] },
      transit: { position: [181, 43, 214], target: [35, 29, 140] },
      aerial: { position: [258, 332, 302], target: [0, 69, 3] },
    },
    metrics: { buildings: 3, bridges: variant === 'district' ? 2 : 0, parts, windows },
    update,
    setNight(value) { night = value; for (const item of emission) item.material.emissiveIntensity = item.level * (value ? 1 : 0.13); },
    dispose() { for (const mesh of trainMeshes) mesh.dispose(); for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); art.dispose(); nameGlow.dispose(); root.clear(); },
  };
  update(0);
  return block;
}
