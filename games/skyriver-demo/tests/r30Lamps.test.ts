import { afterAll, describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { projectTrafficLampKernel } from '../src/render/trafficAppearanceModel';

const names = ['cab', 'interceptor', 'commuter', 'van', 'bus', 'flatbed'] as const;
const traffic = createSkyriverTraffic({ seed: 424242, quality: TRAFFIC_QUALITY_TIERS.high, maxImpostors: 20000 });
afterAll(() => traffic.dispose());
function mesh(name: string): Mesh {
  const value = traffic.objects.find(object => object.name === name);
  if (!(value instanceof Mesh)) throw new Error(`R30_REAL_MESH_MISSING:${name}`);
  return value;
}
function material(name: string): ShaderMaterial {
  const value = mesh(name).material;
  if (!(value instanceof ShaderMaterial)) throw new Error(`R30_REAL_MATERIAL_MISSING:${name}`);
  return value;
}
function functionBody(source: string, name: string): string {
  const at = source.indexOf(`float ${name}(`);
  if (at < 0) throw new Error(`R30_INSTALLED_FUNCTION_MISSING:${name}`);
  const start = source.indexOf('{', at);
  let depth = 1;
  for (let i = start + 1; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}' && --depth === 0) return source.slice(start + 1, i).replace(/\/\/[^\n]*/g, '');
  }
  throw new Error(`R30_INSTALLED_FUNCTION_UNCLOSED:${name}`);
}
// This reads the installed expression. It does not execute a GPU program.
function installedCpuRay(source: string, output: 'toCam' | 'toTrailCam'): (delta: Vector3) => Vector3 {
  const expression = source.match(new RegExp(`vec3\\s+${output}\\s*=\\s*([^;]+);`))?.[1]?.trim();
  if (!expression) throw Error(`R30_CPU_RAY_MISSING:${output}`);
  const legacy = /^normalize\(\s*cameraPosition\s*-\s*(aCarPos|lamp)\s*\)$/.test(expression);
  const guarded = expression.match(/^(\w+)\s*>\s*0\.0\s*\?\s*normalize\(\s*(\w+)\s*\)\s*:\s*vec3\(\s*0\.0\s*\)$/);
  if (!legacy && !guarded) throw Error(`R30_CPU_RAY_UNSUPPORTED:${expression}`);
  if (guarded) {
    const distance = guarded[1]!, delta = guarded[2]!;
    if (!new RegExp(`float\\s+${distance}\\s*=\\s*length\\(\\s*${delta}\\s*\\);`).test(source)) throw Error('R30_CPU_RAY_DISTANCE_REQUIRED');
    const expectedOrigin = output === 'toCam' ? 'aCarPos' : 'lamp';
    if (!new RegExp(`vec3\\s+${delta}\\s*=\\s*cameraPosition\\s*-\\s*${expectedOrigin}\\s*;`).test(source)) throw Error('R30_CPU_RAY_ORIGIN_REQUIRED');
  }
  return delta => {
    const length = delta.length();
    if (guarded && length === 0) return new Vector3(0, 0, 0);
    return delta.clone().multiplyScalar(1 / length);
  };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function emissivePoints(geometry: BufferGeometry, head: boolean): Vector3[] {
  const positions = geometry.getAttribute('position'), colors = geometry.getAttribute('color'), index = geometry.getIndex();
  const rgb = head ? [2, 2.15, 2.3] : [4, 0.3, 0.2];
  const points: Vector3[] = [];
  for (let at = 0; at < (index?.count ?? positions.count); at += 3) {
    const ids = [0, 1, 2].map(k => index ? index.getX(at + k) : at + k);
    if (!ids.every(i => rgb.every((value, k) => Math.abs(value - colors.getComponent(i, k)) < 1e-5))) continue;
    for (const i of ids) points.push(new Vector3().fromBufferAttribute(positions, i));
  }
  if (!points.length) throw new Error('R30_INDEXED_EMISSIVE_TRIANGLES_MISSING');
  return points;
}

describe('R30 independent fixed lamp groups', () => {
  it.each(names)('keeps both %s groups at the measured indexed hull endpoints', name => {
    const shader = material('skyriver.traffic.impostors').vertexShader;
    const rows = [...shader.matchAll(/if\s*\(type\s*<\s*([\d.]+)\)\s*\{\s*if\s*\(front\)\s*return\s+TrafficLampShape\(vec4\(([^)]+)\),\s*([\d.-]+)\);\s*return\s+TrafficLampShape\(vec4\(([^)]+)\),\s*([\d.-]+)\);\s*\}/g)];
    expect(rows).toHaveLength(6);
    const type = names.indexOf(name), row = rows[type]!;
    expect(Number(row[1])).toBe(type + 0.5);
    for (const head of [true, false]) {
      const points = emissivePoints(mesh(`skyriver.traffic.${name}`).geometry, head);
      const shape = row[head ? 2 : 4]!.split(',').map(Number), y = Number(row[head ? 3 : 5]);
      const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
      const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
      const minZ = Math.min(...points.map(p => p.z)), maxZ = Math.max(...points.map(p => p.z));
      expect(shape[0]! * 2 + shape[1]!).toBeCloseTo(maxX - minX, 5);
      expect(shape[2]).toBeCloseTo(maxY - minY, 5);
      expect(shape[3]).toBeCloseTo((minZ + maxZ) / 2, 5);
      expect(y).toBeCloseTo((minY + maxY) / 2, 5);
      const measured = new Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
      for (const heading of [-Math.PI, -Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2, Math.PI]) {
        const forward = new Vector3(Math.sin(heading), 0, Math.cos(heading)), up = new Vector3(0, 1, 0);
        const expected = forward.clone().multiplyScalar(measured.z).addScaledVector(up, measured.y);
        const actual = forward.clone().multiplyScalar(shape[3]!).addScaledVector(up, y);
        expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
        const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
        view.position.set(110, 430, 80); view.lookAt(0, 0, 0); view.updateMatrixWorld(true);
        const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
        const projection = projectTrafficLampKernel({ position: [0, 0, 0], direction: forward.toArray() as [number, number, number],
          bankRadians: 0, typeIndex: type, physicalScale: 1, side: head ? 'head' : 'tail', clampPitch: false,
          camera: { position: view.position.toArray() as [number, number, number], viewMatrix: view.matrixWorldInverse.elements,
            projectionMatrix: view.projectionMatrix.elements, pixelAngleBuffer: angle, pixelAngleCss: angle,
            bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
        expect(new Vector3(...projection.lampWorld).distanceTo(expected), 'Physical projection stays at the measured indexed emitter endpoint').toBeLessThan(1e-6);
        // Indexed mesh coordinates are Float32. Keep the existing one-micrometre endpoint allowance.
        const measuredProjection = expected.clone().project(view);
        expect(projection.centerNdc[0], 'Physical lamp endpoint keeps its measured horizontal projection').toBeCloseTo(measuredProjection.x, 8);
        expect(projection.centerNdc[1], 'Physical lamp endpoint keeps its measured vertical projection').toBeCloseTo(measuredProjection.y, 8);
      }
    }
    const main = shader.slice(shader.lastIndexOf('void main()'));
    expect(main).toMatch(/bool\s+head\s*=\s*aLamp\s*<\s*0\.5/);
    expect(main).toMatch(/trafficLampKernel\(pos,\s*dir,\s*bank,\s*type,\s*scale,\s*head\s*,/);
    expect(main).toMatch(/float\s+bank\s*=\s*isTwin\s*\|\|\s*hasNearPose\s*\?\s*aTwinLight\.y\s*:\s*0\.0/);
    expect(main).not.toContain('frontMix');
    expect(shader).toMatch(/bool\s+front,\s*float\s+lampSide/);
    expect(shader).toContain('TrafficLampShape profile = trafficLampProfile(type, front);');
    expect(shader).toContain('vec3 group = pos + scale * (forward * shape.w + upW * profile.y);');
    expect(main).toMatch(/vWarm\s*=\s*isTwin\s*\|\|\s*hasNearPose\s*\?\s*aTwinLight\.x\s*:\s*0\.0/);
    expect(main).toMatch(/vHead\s*=\s*head\s*\?\s*1\.0\s*:\s*0\.0/);
    expect(main).toMatch(/if\s*\(\s*!head\s*\)\s*vIntensity\s*\*=\s*0\.32\s*\+\s*1\.03\s*\*\s*\(\(isTwin\s*\|\|\s*hasNearPose\)\s*\?\s*aTwinLight\.w\s*:\s*0\.0\)/);
    const fragment = material('skyriver.traffic.impostors').fragmentShader;
    const colors = fragment.match(/vec3 headColor = mix\(vec3\(([^)]+)\), vec3\(([^)]+)\), vWarm\);/);
    if (!colors) throw Error('R30_NATIVE_HEAD_COLORS_REQUIRED');
    expect(colors[1]!.split(',').map(Number)).toEqual([1, 0.97, 0.93]);
    expect(fragment).toContain('vec3 lampColor = mix(tailColor, headColor, vHead);');
    expect(fragment).toContain('vec3 tailColor = vec3(1.000, 0.070, 0.045);');
  });

  it('uses the existing CPU facing curves in both actual materials at side and quarter views', () => {
    const sources = [material('skyriver.traffic.streaks').vertexShader, material('skyriver.traffic.impostors').vertexShader];
    const bodies = sources.map(source => functionBody(source, 'trafficLampFacingGain'));
    expect(bodies[0]).toBe(bodies[1]);
    for (const source of sources) {
      const run = new Function('facing', 'head', 'smoothstep', functionBody(source, 'trafficLampFacingGain')) as
        (facing: number, head: boolean, smooth: typeof smoothstep) => number;
      for (const degrees of [-180, -135, -100, -90, -80, -45, 0, 45, 80, 90, 100, 135, 180]) {
        const facing = Math.cos(degrees * Math.PI / 180);
        expect(run(facing, true, smoothstep)).toBeCloseTo(smoothstep(0.1, 0.7, facing), 12);
        expect(run(facing, false, smoothstep)).toBeCloseTo(smoothstep(-0.85, 0.3, -facing), 12);
      }
      const main = source.slice(source.lastIndexOf('void main()'));
      if (main.includes('bool head = aLamp')) {
        expect(main).toMatch(/vec3\s+toCar\s*=\s*cameraPosition\s*-\s*pos/);
        expect(main).toMatch(/float\s+facing\s*=\s*dot\(dir,\s*toCar\s*\//);
      } else {
        expect(main).toMatch(/vec3\s+toCar\s*=\s*cameraPosition\s*-\s*aCarPos/);
        expect(main).toMatch(/float\s+carDistance\s*=\s*length\(\s*toCar\s*\)/);
        expect(main).toMatch(/vec3\s+toCam\s*=\s*carDistance\s*>\s*0\.0\s*\?\s*normalize\(\s*toCar\s*\)\s*:\s*vec3\(\s*0\.0\s*\)/);
        expect(main).toMatch(/vec3\s+toTrail\s*=\s*cameraPosition\s*-\s*lamp/);
        expect(main).toMatch(/float\s+trailDistance\s*=\s*length\(\s*toTrail\s*\)/);
        expect(main).toMatch(/vec3\s+toTrailCam\s*=\s*trailDistance\s*>\s*0\.0\s*\?\s*normalize\(\s*toTrail\s*\)\s*:\s*vec3\(\s*0\.0\s*\)/);
        expect(main).toMatch(/vWarm\s*=\s*0\.0\s*;\s*vIntensity\s*=\s*aCarFade\.x\s*\*\s*aCarFade\.w\s*\*\s*accelThrust\s*;/);
        expect(main).toMatch(/float\s+facing\s*=\s*dot\(\s*dir,\s*toCam\s*\)\s*;/);
      }
      expect(main).toMatch(/trafficLampFacingGain\(\s*facing\s*,\s*head\s*\)/);
    }
  });

  it('keeps zero CPU camera rays finite for an actual submitted emitter and preserves nearby normalization', () => {
    // Captured active production row: source 1999, streak slot 16, source time 0.1 s.
    const row = {
      position: [577.4122924804688, 771.2616577148438, 767.8829956054688] as const,
      direction: [.9456677436828613, -.1417141556739807, .32513460516929626, 63.314693450927734] as const,
      fade: [.9910078048706055, 1.9776296615600586, 0, 1] as const,
      shape: [0, .38027167320251465] as const,
    };
    const shader = material('skyriver.traffic.streaks').vertexShader;
    const main = shader.slice(shader.lastIndexOf('void main()'));
    const emitterRay = installedCpuRay(main, 'toCam'), trailRay = installedCpuRay(main, 'toTrailCam');
    expect(main).toMatch(/float\s+facing\s*=\s*dot\(\s*dir,\s*toCam\s*\)/);
    expect(main).toMatch(/vIntensity\s*=\s*aCarFade\.x\s*\*\s*trafficLampFacingGain\(\s*facing,\s*head\s*\)/);
    expect(main).toMatch(/vWarm\s*=\s*0\.0\s*;\s*vIntensity\s*=\s*aCarFade\.x\s*\*\s*aCarFade\.w\s*\*\s*accelThrust\s*;/);
    expect(main).toMatch(/if\s*\(\s*!head\s*&&\s*!isTrail\s*\)\s*vIntensity\s*\*=\s*0\.32\s*\+\s*1\.03\s*\*\s*aCarDrive\.y\s*;/);
    const gain = new Function('facing', 'head', 'smoothstep', functionBody(shader, 'trafficLampFacingGain')) as
      (facing: number, head: boolean, smooth: typeof smoothstep) => number;
    const position = new Vector3(...row.position);
    const forward = new Vector3(row.direction[0], Math.max(-.35, Math.min(.35, row.direction[1])), row.direction[2]).normalize();
    const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
    const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
    const project = (camera: Vector3) => {
      view.position.copy(camera);
      view.lookAt(camera.clone().addScaledVector(forward, -1));
      view.updateMatrixWorld(true);
      return projectTrafficLampKernel({ position: row.position, direction: [row.direction[0], row.direction[1], row.direction[2]],
        bankRadians: row.shape[1], typeIndex: row.shape[0], physicalScale: row.fade[1], side: 'tail',
        facingLengthFloorM: 0, clampPitch: true,
        camera: { position: camera.toArray() as [number, number, number], viewMatrix: view.matrixWorldInverse.elements,
          projectionMatrix: view.projectionMatrix.elements, pixelAngleBuffer: angle, pixelAngleCss: angle,
          bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
    };
    const center = project(position), lamp = new Vector3(...center.lampWorld);
    const activeRows = row.fade[0] > 0 && row.fade[3] > 0 ? 1 : 0;
    const visibleLamps = center.inView && center.cameraDepthM > .1 && center.facingGain * row.fade[0] > 0 ? 1 : 0;
    expect(activeRows, 'R30_ZERO_RAY_ACTIVE_UPLOADED_ROW_FLOOR').toBeGreaterThanOrEqual(1);
    expect(visibleLamps, 'R30_ZERO_RAY_VISIBLE_PHYSICAL_LAMP_FLOOR').toBeGreaterThanOrEqual(1);
    expect(lamp.distanceTo(position), 'The visible physical lamp remains separate from the zero car ray').toBeGreaterThan(.1);
    let rays = 0, nonzeroControls = 0, modelPairs = 0;
    const offsets = [0, -.0001, .0001, -.5, .5, -1, 1, -25, 25];
    for (const [origin, run] of [[position, emitterRay], [lamp, trailRay]] as const) {
      for (const distance of offsets) {
        const camera = origin.clone().addScaledVector(forward, distance), delta = camera.clone().sub(origin);
        const actual = run(delta);
        expect(actual.toArray().every(Number.isFinite), `Finite installed CPU ray at ${distance} m`).toBe(true);
        if (distance === 0) expect(actual.toArray()).toEqual([0, 0, 0]);
        else {
          // Compare the actual nonzero delta. World-space subtraction can change its length.
          const expected = delta.clone().multiplyScalar(1 / delta.length());
          expect(actual.distanceTo(expected), 'Nonzero rays retain builtin normalize without a length floor').toBeLessThan(1e-12);
          expect(actual.length()).toBeCloseTo(1, 12);
          nonzeroControls += 1;
        }
        if (origin === position) {
          const model = project(camera), facing = forward.dot(actual);
          expect(facing).toBeCloseTo(model.facing, 12);
          expect(row.fade[0] * gain(facing, false, smoothstep)).toBeCloseTo(row.fade[0] * model.facingGain, 12);
          expect(model.lampWorld).toEqual(center.lampWorld);
          modelPairs += 1;
        }
        rays += 1;
      }
    }
    expect(rays, 'R30_ZERO_RAY_INSTALLED_EXPRESSION_FLOOR').toBeGreaterThanOrEqual(18);
    expect(nonzeroControls, 'R30_ZERO_RAY_NONZERO_NORMALIZATION_FLOOR').toBeGreaterThanOrEqual(16);
    expect(modelPairs, 'R30_ZERO_RAY_CPU_MODEL_PAIR_FLOOR').toBeGreaterThanOrEqual(9);
  });

  it('keeps each indexed quad selector constant and all dynamic data at logical car capacity', () => {
    const geometry = mesh('skyriver.traffic.impostors').geometry;
    const selector = geometry.getAttribute('aLamp');
    expect(selector).toBeInstanceOf(BufferAttribute);
    expect(selector).not.toBeInstanceOf(InstancedBufferAttribute);
    expect(Array.from(selector.array)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect(geometry.getIndex()!.count).toBe(12);
    const groups: number[] = [];
    for (let at = 0; at < 12; at += 3) {
      const values = [0, 1, 2].map(k => selector.getX(geometry.getIndex()!.getX(at + k)));
      expect(values).toEqual([values[0], values[0], values[0]]);
      groups.push(values[0]!);
    }
    expect(groups).toEqual([0, 0, 1, 1]);
    for (const name of ['aImp', 'aFlow', 'aRoute', 'aAppearance', 'aFromAlpha']) {
      const attribute = geometry.getAttribute(name);
      expect(attribute).toBeInstanceOf(InstancedBufferAttribute);
      expect(attribute.count).toBe(20000);
    }
  });

  it.each([{ prefix: 600, allocated: 2000 }, { prefix: 2400, allocated: 4400 }])(
    'preserves odd counts and interrupted alpha with $prefix twin rows', ({ prefix: expectedPrefix, allocated }) => {
    const actual = createSkyriverTraffic({ seed: 424242, quality: TRAFFIC_QUALITY_TIERS.low, maxCarCount: expectedPrefix, maxImpostors: 20000 });
    try {
      const gpu = actual.objects.find(o => o.name === 'skyriver.traffic.impostors') as Mesh;
      const geometry = gpu.geometry as InstancedBufferGeometry, shader = gpu.material as ShaderMaterial;
      const camera = { x: 0, y: 1500, z: 0 };
      actual.update(0, camera); actual.setImpostorCount(5); actual.update(0, camera); actual.update(0.3, camera);
      actual.setImpostorCount(3); actual.update(0.3, camera);
      const alpha = geometry.getAttribute('aFromAlpha');
      const prefix = shader.uniforms.uCpuTwinCount!.value;
      expect(prefix).toBe(expectedPrefix);
      expect(shader.uniforms.uTargetCount!.value).toBe(3);
      expect(geometry.instanceCount).toBe(allocated);
      for (let car = 5; car < allocated - prefix; car += 1) expect(alpha.getX(prefix + car)).toBe(0);
      for (let car = 0; car < 5; car += 1) expect(alpha.getX(prefix + car)).toBeCloseTo(0.25, 6);
      actual.update(1.5, camera);
      expect(geometry.instanceCount).toBe(prefix + 3); expect(actual.stats().impostors).toBe(prefix + 3);
      actual.setImpostorCount(1); actual.update(1.5, camera); actual.update(2.7, camera);
      expect(geometry.instanceCount).toBe(prefix + 1); expect(actual.stats().impostors).toBe(prefix + 1);
      expect(geometry.getIndex()!.count / 3 * geometry.instanceCount).toBe(4 * (prefix + 1));
      expect(shader.vertexShader).toMatch(/float\s+localID\s*=\s*float\(\s*gl_InstanceID\s*\)\s*-\s*uCpuTwinCount/);
      // T8e: the alpha rule has two cohorts. Web rows are present below uTargetCount - uTourTarget and
      // tour rows below uTourTarget, so the old single-prefix line became the rowPresent pair.
      expect(shader.vertexShader).toMatch(/bool\s+rowPresent\s*=\s*localID\s*<\s*uWebCohortCount\s*\?\s*localID\s*<\s*uTargetCount\s*-\s*uTourTarget\s*:\s*localID\s*-\s*uWebCohortCount\s*<\s*uTourTarget/);
      expect(shader.vertexShader).toMatch(/float\s+toAlpha\s*=\s*rowPresent\s*\?\s*1\.0\s*:\s*0\.0/);
      const twins = geometry.getAttribute('aTwinState');
      for (let car = 0; car < prefix; car += 1) {
        expect(twins.getW(car)).toBe(car);
        expect(twins.getX(car) + twins.getY(car)).toBeCloseTo(twins.getZ(car), 6);
      }
    } finally { actual.dispose(); }
  });
});
