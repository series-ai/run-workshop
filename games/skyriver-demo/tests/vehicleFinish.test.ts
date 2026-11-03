import { Color, Matrix4, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { packTrafficAppearance, trafficIndividuality, TRAFFIC_APPEARANCE_PROFILES, TRAFFIC_IDENTITY_GLSL } from '../src/render/trafficAppearance';
import { VEHICLE_FINISH_GLSL, VEHICLE_PALETTE_GLSL, VEHICLE_PAINTS } from '../src/render/vehicles/vehicleFinish';
import { VEHICLE_PART, TRAFFIC_VEHICLE_IDS, vehicleDefinition } from '../src/render/vehicles/vehicleCatalog';
import { createVehicleModel } from '../src/render/vehicles/vehicleGeometry';

function functionBody(source: string, name: string): string {
  const start = source.indexOf(name + '(');
  if (start < 0) throw new Error('FINISH_SHADER_FUNCTION_MISSING:' + name);
  const open = source.indexOf('{', start);
  let depth = 1;
  for (let at = open + 1; at < source.length; at++) {
    if (source[at] === '{') depth++;
    if (source[at] === '}' && --depth === 0) return source.slice(open + 1, at);
  }
  throw new Error('FINISH_SHADER_FUNCTION_UNCLOSED:' + name);
}

function scalarBody(body: string): string {
  return body.replace(/\bfloat\s+(\w+)\s*=/g, 'let $1 =').replace(/packed\.x/g, 'packed[0]').replace(/packed\.y/g, 'packed[1]');
}

const channel = new Function('packed', 'channel', 'min', 'floor', 'fract', 'mod',
  scalarBody(functionBody(TRAFFIC_IDENTITY_GLSL, 'trafficIdentityChannel'))) as
  (packed: readonly number[], index: number, min: typeof Math.min, floor: typeof Math.floor,
    fract: (n: number) => number, mod: (n: number, d: number) => number) => number;
const actualChannel = (packed: readonly number[], index: number): number => channel(packed, index, Math.min, Math.floor,
  n => n - Math.floor(n), (n, d) => n % d);
const special = new Function('packed', 'floor', 'trafficIdentityChannel',
  scalarBody(functionBody(TRAFFIC_IDENTITY_GLSL, 'trafficIdentitySpecial'))) as
  (packed: readonly number[], floor: typeof Math.floor, channel: typeof actualChannel) => number;
const palette = (source: string, name: string): ((family: number) => number[]) => new Function('family',
  functionBody(source, name).replace(/vec3\(([^)]+)\)/g, '[$1]')) as (family: number) => number[];
const actualPalette = palette(TRAFFIC_IDENTITY_GLSL, 'vehiclePaintPalette');
const workshopPalette = palette(VEHICLE_PALETTE_GLSL, 'vehiclePaintPalette');
const bodySource = scalarBody(functionBody(TRAFFIC_IDENTITY_GLSL, 'trafficIdentityBody'));
if (!/return\s+vehiclePaintPalette\(family\)\s*\*\s*value\s*;/.test(bodySource)) {
  throw new Error('FINISH_ACTUAL_PAINT_EXPRESSION_CHANGED');
}
const body = new Function('packed', 'floor', 'trafficIdentityChannel', 'trafficIdentitySpecial', 'vehiclePaintPalette',
  bodySource.replace(/return\s+vehiclePaintPalette\(family\)\s*\*\s*value\s*;/,
    'return vehiclePaintPalette(family).map(component => component * value);')) as
  (packed: readonly number[], floor: typeof Math.floor, channel: typeof actualChannel,
    special: (packed: readonly number[]) => number, palette: typeof actualPalette) => number[];

const repeatBody = scalarBody(functionBody(VEHICLE_FINISH_GLSL, 'vehicleFinishRepeat'));
const repeat = new Function('phase', 'width', 'fwidth', 'max', 'abs', 'fract', 'smoothstep', 'mix', repeatBody) as
  (phase: number, width: number, fwidth: (phase: number) => number, max: typeof Math.max, abs: typeof Math.abs,
    fract: (phase: number) => number, smoothstep: (lo: number, hi: number, phase: number) => number,
    mix: (a: number, b: number, t: number) => number) => number;
function repeatedLine(phase: number, width: number, footprint: number): number {
  return repeat(phase, width, () => footprint, Math.max, Math.abs, n => n - Math.floor(n), (lo, hi, value) => {
    const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
  }, (a, b, t) => a + (b - a) * t);
}

const shape = new Function('packed', 'trafficIdentityChannel',
  functionBody(TRAFFIC_IDENTITY_GLSL, 'trafficIdentityShape').replace(/return\s+vec3\(([\s\S]+)\);/, 'return [$1];')) as
  (packed: readonly number[], channel: typeof actualChannel) => number[];
const deformationSource = scalarBody(functionBody(TRAFFIC_IDENTITY_GLSL, 'trafficIdentityDeform'))
  .replace(/local\.([xyz])/g, (_, axis: string) => 'local[' + 'xyz'.indexOf(axis) + ']');
const deformationReturn = /return\s+local\s*\*\s*mix\(vec3\(1\.0\),\s*trafficIdentityShape\(packed\),\s*interior\s*\*\s*\(1\.0\s*-\s*lamp\)\);/;
if (!deformationReturn.test(deformationSource)) throw new Error('FINISH_ACTUAL_DEFORMATION_EXPRESSION_CHANGED');
const deform = new Function('packed', 'local', 'lamp', 'cabin', 'floor', 'abs', 'smoothstep', 'trafficIdentityShape',
  deformationSource.replace(deformationReturn,
    'return local.map((component, axis) => component * (1 + (trafficIdentityShape(packed)[axis] - 1) * interior * (1 - lamp)));')) as
  (packed: readonly number[], local: readonly number[], lamp: number, cabin: number, floor: typeof Math.floor, abs: typeof Math.abs,
    smoothstep: (lo: number, hi: number, value: number) => number, shape: (packed: readonly number[]) => number[]) => number[];
function actualDeform(packed: number, seed: number, point: Vector3, part: number, cabin: number): Vector3 {
  const fixed = part === VEHICLE_PART.lamp || part === VEHICLE_PART.front ? 1 : 0;
  const values = deform([packed, seed], point.toArray(), fixed, cabin, Math.floor, Math.abs, (lo, hi, value) => {
    const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
  }, value => shape(value, actualChannel));
  return new Vector3(values[0], values[1], values[2]);
}

describe('current vehicle linear paint agreement', () => {
  it('filters repeated detail from continuous phase without a false wrap line', () => {
    expect(repeatBody).toContain('fwidth(phase)');
    expect(repeatBody).not.toMatch(/fwidth\([^)]*fract/);
    for (const width of [.075, .12, .15]) {
      for (const footprint of [.001, .01, .05]) {
        for (const phase of [-1.00001, -.00001, .00001, .99999, 1.00001]) {
          expect(repeatedLine(phase, width, footprint)).toBe(0);
        }
        expect(repeatedLine(.5, width, footprint)).toBe(1);
      }
      for (const footprint of [.7, 1, 2]) for (const phase of [-1, -.25, 0, .25, .5, .99999, 1]) {
        expect(repeatedLine(phase, width, footprint)).toBeCloseTo(width * 2, 12);
      }
      let integral = 0;
      for (let sample = 0; sample < 4096; sample++) integral += repeatedLine((sample + .5) / 4096, width, .01) / 4096;
      expect(integral).toBeCloseTo(width * 2, 6);
    }
  });

  it('matches the authored dark swatches through independent Three color conversion', () => {
    const authored = ['#781020', '#173852', '#154535', '#30363d', '#451725', '#694128', '#154552', '#91601d'];
    expect(VEHICLE_PAINTS).toHaveLength(authored.length);
    for (const [family, hex] of authored.entries()) {
      const expected = new Color(hex).toArray();
      for (let component = 0; component < 3; component++) {
        // Three uses rounded sRGB conversion constants.
        expect(VEHICLE_PAINTS[family]!.rgb[component]).toBeCloseTo(expected[component]!, 9);
        expect(Math.abs(actualPalette(family)[component]! - expected[component]!)).toBeLessThanOrEqual(5e-9);
        expect(Math.abs(workshopPalette(family)[component]! - expected[component]!)).toBeLessThanOrEqual(5e-9);
      }
    }
  });

  it('matches CPU paint to the actual GLSL channel, rare-family, and brightness expressions', () => {
    const rareIds = new Set<number>();
    let samples = 0;
    for (let type = 0; type < 6; type++) for (const scale of [1, 2, 6]) for (let index = 0; index < 128; index++) {
      const packed = packTrafficAppearance(type, scale), seed = Math.fround(index / 128);
      const identity = trafficIndividuality(packed, seed);
      const rgb = body([packed, seed], Math.floor, actualChannel,
        value => special(value, Math.floor, actualChannel), actualPalette);
      for (let component = 0; component < 3; component++) {
        expect(Math.abs(rgb[component]! - identity.bodyRgb[component]!)).toBeLessThan(1e-8);
      }
      rareIds.add(identity.special);
      samples++;
    }
    expect(samples).toBe(2304);
    expect([...rareIds].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('actual vehicle cabin layer deformation', () => {
  it('keeps explicit cabin layers affine, other points on the prior warp, and panes ahead of backing', () => {
    let checkedPanes = 0, movedSign = false;
    for (const [type, id] of TRAFFIC_VEHICLE_IDS.entries()) {
      const model = createVehicleModel(id, 'traffic'), g = model.geometry;
      try {
        const position = g.getAttribute('position'), parts = g.getAttribute('aPart'), cabins = g.getAttribute('aCabin'), engines = g.getAttribute('aEngine'), index = g.index;
        expect(cabins.count).toBe(position.count);
        for (let vertex = 0; vertex < position.count; vertex++) {
          expect([0, 1]).toContain(cabins.getX(vertex));
          if (Math.abs(engines.getX(vertex)) > .5) expect(cabins.getX(vertex)).toBe(0);
        }
        const faces = Array.from({ length: (index?.count ?? position.count) / 3 }, (_, triangle) => {
          const ids = [0, 1, 2].map(corner => index ? index.getX(triangle * 3 + corner) : triangle * 3 + corner);
          expect(new Set(ids.map(vertex => cabins.getX(vertex))).size).toBe(1);
          const part = parts.getX(ids[0]!), cabin = cabins.getX(ids[0]!);
          if (part === VEHICLE_PART.glass || part === VEHICLE_PART.sign) expect(cabin).toBe(1);
          return { part, cabin, points: ids.map(vertex => new Vector3().fromBufferAttribute(position, vertex)) };
        });
        expect(faces.filter(face => face.part === VEHICLE_PART.glass).length).toBeGreaterThanOrEqual(12);
        for (const scale of [1, 2, 6]) for (const seed of [0, 0.37, 0.999]) {
          const packed = packTrafficAppearance(type, scale), identitySeed = Math.fround(seed);
          const identity = trafficIndividuality(packed, identitySeed);
          const affine = new Matrix4().makeScale(...identity.silhouette);
          const transformed = faces.map(face => ({ part: face.part,
            points: face.points.map(point => actualDeform(packed, identitySeed, point, face.part, face.cabin)) }));
          for (const [faceIndex, face] of faces.entries()) for (const [corner, point] of face.points.entries()) {
            const fixedLamp = face.part === VEHICLE_PART.lamp || face.part === VEHICLE_PART.front;
            const profile = TRAFFIC_APPEARANCE_PROFILES[type]!;
            const end = point.z > 0 ? profile.front.zM : -profile.rear.zM;
            const t = Math.max(0, Math.min(1, (Math.abs(point.z) / end - .55) / (.92 - .55)));
            const share = fixedLamp ? 0 : face.cabin ? 1 : 1 - t * t * (3 - 2 * t);
            const expected = face.cabin && !fixedLamp ? point.clone().applyMatrix4(affine)
              : point.clone().multiply(new Vector3(1, 1, 1).lerp(new Vector3(...identity.silhouette), share));
            const actual = transformed[faceIndex]!.points[corner]!;
            expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
            if (face.part === VEHICLE_PART.sign && actual.distanceTo(point) > 1e-8) movedSign = true;
          }
          const ray = new Ray(), hit = new Vector3();
          for (const pane of transformed.filter(face => face.part === VEHICLE_PART.glass)) {
            const [a, b, c] = pane.points;
            const normal = b!.clone().sub(a!).cross(c!.clone().sub(a!)).normalize();
            const center = a!.clone().add(b!).add(c!).multiplyScalar(1 / 3);
            const standOff = .08 * vehicleDefinition(id).placement.scale;
            ray.set(center.clone().addScaledVector(normal, standOff), normal.clone().negate());
            let nearest = Infinity, firstPart = -1;
            for (const face of transformed) {
              if (!ray.intersectTriangle(face.points[0]!, face.points[1]!, face.points[2]!, false, hit)) continue;
              const distance = hit.distanceTo(ray.origin);
              if (distance < nearest) { nearest = distance; firstPart = face.part; }
            }
            expect(firstPart, id + ' first transformed pane hit').toBe(VEHICLE_PART.glass);
            expect(nearest).toBeCloseTo(standOff, 5);
            checkedPanes++;
          }
        }
      } finally { g.dispose(); }
    }
    expect(checkedPanes).toBe(792);
    expect(movedSign).toBe(true);
  });
});
