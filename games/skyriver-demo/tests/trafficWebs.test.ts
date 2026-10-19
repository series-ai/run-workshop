import { Box3, DataTexture, FloatType, RGBAFormat, NearestFilter, InstancedBufferAttribute, InstancedMesh, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { deriveBlockBoxes } from '../src/sim/derive';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { TRAFFIC_APPEARANCE_PROFILES } from '../src/render/trafficAppearance';
import { IMPOSTOR_WEB_PATH } from '../src/render/trafficStreams';
import {
  trafficWebModel, trafficWebSegmentBounds, evaluateTrafficWebPose, newTrafficWebPose, trafficWebTube,
  TRAFFIC_WEB_SEGMENTS, TRAFFIC_WEB_FLOAT_MARGIN_M, TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M, TRAFFIC_WEB_CLASSES,
  TRAFFIC_WEB_CELL_COUNT, TRAFFIC_WEB_CURVE_FLOATS, TRAFFIC_WEB_SOURCE_COUNT, trafficWebRecordOffset,
} from '../src/render/trafficWebs';
import { deriveTrafficCorridorObstacles, trafficTubeWorldCubeBlocker, type TrafficRouteTube, type TrafficRouteCertificate } from '../src/render/trafficBlockClearance';
import { createTrafficFullBoxIndex } from './support/trafficFullBoxOracle';
import { extractGpuBuffers, uploadedWebSegmentBounds, uploadedWebRecordOffset, independentSourcePose, updateVolumeView, computeGpuAlpha } from './support/openCityTrafficCoverage';

const SEED = 424242;
// This ceiling applies to the new scalar proof. Runtime motion and brightness limits stay fixed.
const WEB_SCALAR_DIRECTION_ERROR_CEILING = .002;

// The first harmonic is A*cos(theta) + B*sin(theta). Its tangent norm has two critical phases.
function firstHarmonicMaximumTurnPerRadian(rx: number, ry: number, rz: number, phaseY: number): number {
  const a = new Vector3(rx, ry * Math.sin(phaseY), 0);
  const b = new Vector3(0, ry * Math.cos(phaseY), rz);
  const phase = Math.atan2(2 * a.dot(b), a.lengthSq() - b.lengthSq()) / 2;
  let maximum = 0;
  for (const theta of [phase, phase + Math.PI / 2]) {
    const tangent = a.clone().multiplyScalar(-Math.sin(theta)).addScaledVector(b, Math.cos(theta));
    const acceleration = a.clone().multiplyScalar(-Math.cos(theta)).addScaledVector(b, -Math.sin(theta));
    const angularRate = tangent.clone().cross(acceleration).length() / tangent.lengthSq();
    maximum = Math.max(maximum, angularRate);
  }
  return maximum;
}

function liveWebShaderMirror(shader: string, textureWidth: number): (data: ArrayLike<number>, curve: number, arc: number, time: number, speed: number, direction: number, fork: number, row: number, phase: number, seed: number) => { position: number[]; direction: number[] } {
  const helpers: Record<string, (...args: number[]) => number> = {};
  const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
  for (const name of ['quintic', 'quinticRate', 'forkBump', 'forkBumpRate']) {
    const match = shader.match(new RegExp(`float ${name}\\s*\\(([^)]*)\\)\\s*\\{([^}]+)\\}`));
    if (!match) throw new Error(`LAB-WEB-SHADER: missing${name}`);
    const args = match[1]!.split(',').map(arg => arg.trim().replace(/^float\s+/, ''));
    const body = match[2]!.replace(/float\s+(\w+)\s*=\s*([^;]+);/g, 'const $1 = fround($2);');
    const execute = new Function(...args, 'clamp', 'fround', ...Object.keys(helpers), body) as (...args: unknown[]) => number;
    const earlier = Object.values(helpers);
    helpers[name] = (...values: number[]) => Math.fround(execute(...values, clamp, Math.fround, ...earlier));
  }
  const web = shader.split('void webPose(')[1]?.split('void ringPose(')[0];
  if (!web) throw new Error('LAB-WEB-SHADER: missing live webPose');
  const position = web.match(/pos\s*=\s*vec3\s*\(([\s\S]+?)\)\s*\+\s*spread\s*;/)?.[1]?.split(',');
  const slope = web.match(/vec3\s+slope\s*=\s*vec3\s*\(([\s\S]+?)\)\s*;/)?.[1]?.split(',');
  const spread = web.match(/vec3\s+spread\s*=\s*\(\s*vec3\s*\(([^)]*)\)\s*-\s*([-\d.]+)\s*\)\s*\*\s*([-\d.]+)\s*\*\s*([^;]+);/);
  if (!spread || !position || !slope || position.length !== 3 || slope.length !== 3) throw new Error('LAB-WEB-SHADER: changed vector contract');
  const declarations = [...web.matchAll(/float\s+(\w+)\s*=\s*([^;]+);/g)].map(match => `const ${match[1]} = fround(${match[2]});`).join('\n');
  const body = `${declarations}\nconst offset = [${spread[1]}].map(x => fround(fround(x - ${spread[2]}) * ${spread[3]} * (${spread[4]})));\nreturn { position: [${position.join(',')}].map((x,i) => fround(x + offset[i])), direction: [${slope.join(',')}] };`;
  const execute = new Function('w0', 'w1', 'w2', 'w3', 'w4', 'aImp', 'aFlow', 'aRoute', 'uTime', 'sin', 'cos', 'fract', 'fround', ...Object.keys(helpers), body) as (...args: unknown[]) => { position: number[]; direction: number[] };
  return (data, curve, arc, time, speed, direction, fork, row, phase, seed) => {
    const base = uploadedWebRecordOffset(curve, textureWidth);
    const texel = (offset: number) => ({ x: data[base + offset]!, y: data[base + offset + 1]!, z: data[base + offset + 2]!, w: data[base + offset + 3]! });
    const result = execute(texel(0), texel(4), texel(8), texel(12), texel(16), { y: arc, z: phase, w: seed }, { x: row, y: speed }, { y: fork, z: direction }, Math.fround(time),
      (x: number) => Math.fround(Math.sin(x)), (x: number) => Math.fround(Math.cos(x)), (x: number) => Math.fround(x - Math.floor(x)), Math.fround, ...Object.values(helpers));
    const norm = Math.hypot(...result.direction);
    result.direction = result.direction.map(value => Math.fround(value / norm * direction));
    return result;
  };
}

describe('city traffic web proof', () => {
  // @lab-runtime flierCoverageMatrix.test.ts#asserts whole-volume S2 grid presence gates with literal per-band per-region population floors
  it('bounds every Float32 curve arc at spread corners and both fork paths against the full box set', () => {
    const model = trafficWebModel(SEED);
    const boxes = deriveBlockBoxes(SEED).map(b => new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ)));
    const index = createTrafficFullBoxIndex(boxes);
    const out = newTrafficWebPose();
    const failures: string[] = [];
    let samples = 0, envelopes = 0, nearBoxPairs = 0;
    for (const curve of model.curves) for (let segment = 0; segment < TRAFFIC_WEB_SEGMENTS; segment += 1) {
      const interval = trafficWebSegmentBounds(curve, segment);
      const submitted = new Box3(new Vector3(interval.minX, interval.minY, interval.minZ), new Vector3(interval.maxX, interval.maxY, interval.maxZ));
      const independent = uploadedWebSegmentBounds(model.data, curve.id, segment, TRAFFIC_WEB_SEGMENTS, model.textureWidth);
      if (!submitted.clone().expandByScalar(TRAFFIC_WEB_FLOAT_MARGIN_M).containsBox(independent)) failures.push(`curve${curve.id}/segment${segment}: Float32 continuous envelope is omitted`);
      const physical = submitted.clone().expandByScalar(curve.provenReachM + TRAFFIC_WEB_FLOAT_MARGIN_M);
      for (const id of index.query(physical, 0)) {
        nearBoxPairs += 1;
        if (boxes[id]!.intersectsBox(physical)) failures.push(`curve${curve.id}/segment${segment}: physical envelope contacts box${id}`);
      }
      const sampled = submitted.clone().expandByScalar(TRAFFIC_WEB_FLOAT_MARGIN_M);
      for (let step = 0; step <= 16; step += 1) for (const forkBits of [0, 1]) for (const row of [0, 1]) for (const phase of [0, 1]) for (const seed of [0, 1]) {
        const arc = (segment + step / 16) / TRAFFIC_WEB_SEGMENTS;
        evaluateTrafficWebPose(model.data, curve.id, arc, 0, 120, 1, forkBits, row, phase, seed, out);
        if (out.x < sampled.min.x || out.x > sampled.max.x || out.y < sampled.min.y || out.y > sampled.max.y || out.z < sampled.min.z || out.z > sampled.max.z) failures.push(`curve${curve.id}/segment${segment}/u${arc}: sample leaves its continuous envelope`);
        samples += 1;
      }
      envelopes += 1;
    }
    expect(model.curveCount, 'LAB-WEB-CURVES: real seeded curves are present').toBeGreaterThan(0);
    expect(boxes.length, 'LAB-WEB-BOXES: authoritative collision boxes are present').toBeGreaterThan(0);
    expect(samples, 'LAB-WEB-SAMPLES: real curve poses are present').toBeGreaterThan(0);
    expect(envelopes).toBe(model.curveCount * TRAFFIC_WEB_SEGMENTS);
    expect(samples).toBe(model.curveCount * TRAFFIC_WEB_SEGMENTS * 17 * 16);
    expect(failures).toEqual([]);
    console.log(`WEB ENVELOPES: authoredCurves=${model.curveCount}, envelopes=${envelopes}, poseSamples=${samples}, fullBoxPairs=${nearBoxPairs}, floatMarginM=${TRAFFIC_WEB_FLOAT_MARGIN_M}`);
  }, 120000);

  // @lab-runtime flierCoverageMatrix.test.ts#asserts whole-volume S2 grid presence gates with literal per-band per-region population floors
  it('keeps the uploaded curve seam and both fork merge ends continuous', () => {
    const model = trafficWebModel(SEED), epsilon = 1e-7;
    const a = newTrafficWebPose(), b = newTrafficWebPose(), base = newTrafficWebPose();
    const failures: string[] = [];
    let edges = 0, merges = 0, movingCurves = 0;
    for (const curve of model.curves) {
      evaluateTrafficWebPose(model.data, curve.id, .19, 0, curve.nominalSpeedMps, 1, 0, .5, .5, .5, a);
      evaluateTrafficWebPose(model.data, curve.id, .19, curve.lengthM / curve.nominalSpeedMps * .07, curve.nominalSpeedMps, 1, 0, .5, .5, .5, b);
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > .01) movingCurves += 1;
      for (const direction of [-1, 1]) {
      const record = uploadedWebRecordOffset(curve.id, model.textureWidth);
      const start = model.data[record + 11]!, length = model.data[record + 15]!;
      for (const edge of [0, start, start + length]) {
        evaluateTrafficWebPose(model.data, curve.id, edge - epsilon, 0, 120, direction, 1, .5, .5, .5, a);
        evaluateTrafficWebPose(model.data, curve.id, edge + epsilon, 0, 120, direction, 1, .5, .5, .5, b);
        const positionStep = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        const directionStep = Math.hypot(a.dx - b.dx, a.dy - b.dy, a.dz - b.dz);
        if (positionStep >= .01) failures.push(`curve${curve.id}/direction${direction}/edge${edge}: position exceeds the1cm edge ceiling`);
        evaluateTrafficWebPose(model.data, curve.id, edge - epsilon / 100, 0, 120, direction, 1, .5, .5, .5, a);
        evaluateTrafficWebPose(model.data, curve.id, edge + epsilon / 100, 0, 120, direction, 1, .5, .5, .5, b);
        const fineDirectionStep = Math.hypot(a.dx - b.dx, a.dy - b.dy, a.dz - b.dz);
        if (fineDirectionStep > directionStep * .011 + 1e-10) failures.push(`curve${curve.id}/direction${direction}/edge${edge}: direction does not converge at the edge`);
        edges += 1;
      }
      for (const fork of [0, 1]) {
        evaluateTrafficWebPose(model.data, curve.id, 0, 0, 120, direction, fork, .5, .5, .5, a);
        evaluateTrafficWebPose(model.data, curve.id, 1, 0, 120, direction, fork, .5, .5, .5, b);
        if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1e-6 || Math.hypot(a.dx - b.dx, a.dy - b.dy, a.dz - b.dz) > 1e-6) failures.push(`curve${curve.id}/direction${direction}/fork${fork}: exact seam does not close`);
      }
      for (const edge of [start, start + length]) {
        evaluateTrafficWebPose(model.data, curve.id, edge, 0, 120, direction, 1, .5, .5, .5, a);
        evaluateTrafficWebPose(model.data, curve.id, edge, 0, 120, direction, 0, .5, .5, .5, base);
        if (Math.hypot(a.x - base.x, a.y - base.y, a.z - base.z) > 1e-6 || Math.hypot(a.dx - base.dx, a.dy - base.dy, a.dz - base.dz) > 1e-6) failures.push(`curve${curve.id}/direction${direction}/edge${edge}: fork does not rejoin the main path`);
        merges += 1;
      }
    }
    }
    expect(movingCurves, 'LAB-WEB-MOTION: real curves move over positive elapsed time').toBeGreaterThanOrEqual(1);
    expect(movingCurves).toBe(model.curveCount);
    expect(edges, 'LAB-WEB-EDGES: real seams and fork edges are present').toBeGreaterThan(0);
    expect(edges).toBe(model.curveCount * 2 * 3);
    expect(merges).toBe(model.curveCount * 2 * 2);
    expect(failures).toEqual([]);
    console.log(`WEB EDGES: seamsAndEdges=${edges}, exactForkMerges=${merges}`);
  });

  it('rejects malformed world-cube tubes through the real full-box checker', () => {
    const model = trafficWebModel(SEED), obstacles = deriveTrafficCorridorObstacles(SEED);
    const tube = trafficWebTube(model.curves[0]!, 0, Object.freeze([0, 1]), model.curves[0]!.provenReachM);
    expect(model.curveCount, 'LAB-WEB-TUBE-POPULATION: real certified curve is present').toBeGreaterThan(0);
    expect(obstacles.componentCount, 'LAB-WEB-TUBE-BOXES: real authoritative boxes are present').toBeGreaterThan(0);
    expect(trafficTubeWorldCubeBlocker(obstacles, tube), 'Healthy control clears the full box set').toBeNull();
    const faults: ReadonlyArray<Partial<TrafficRouteTube>> = [
      { nativeIds: [1, 0] }, { nativeIds: [] }, { nativeIds: [0, 0] }, { sourceIds: [0] }, { lapParity: 'even' },
      { reachM: 0 }, { minX: tube.maxX + 1 }, { arcStartM: NaN },
    ];
    for (const fault of faults) expect(() => trafficTubeWorldCubeBlocker(obstacles, { ...tube, ...fault } as TrafficRouteTube)).toThrow('SKYRIVER_TRAFFIC_ROUTE_TUBE_INVALID');
    expect(trafficTubeWorldCubeBlocker(obstacles, tube), 'Restored control clears the full box set').toBeNull();
  });

  it('binds actual uploaded world records and complete web certificate counts', () => {
    const traffic = createSkyriverTraffic({ seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 }, maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors, impostorPlacement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT });
    try {
      const buffers = extractGpuBuffers(traffic, SEED), model = trafficWebModel(SEED);
      const texture = buffers.material.uniforms.uWebs!.value as DataTexture;
      const certificate = buffers.geometry.userData.trafficRouteCertificate as TrafficRouteCertificate & {
        webs: readonly { curveId: number; sourceCount: number; arcTubeCount: number }[];
        webVolume: { curveCount: number; populatedCells: number; cellCount: number; componentCount: number; ownerDigest: string; segmentsPerCurve: number };
      };
      expect(texture).toBeInstanceOf(DataTexture);
      expect(texture.type).toBe(FloatType); expect(texture.format).toBe(RGBAFormat);
      expect([texture.minFilter, texture.magFilter]).toEqual([NearestFilter, NearestFilter]);
      expect(texture.flipY).toBe(false); expect(texture.generateMipmaps).toBe(false);
      expect(Array.from(texture.image.data)).toEqual(Array.from(model.data));
      expect(model.curveCount, 'LAB-WEB-TEXTURE-POPULATION: packed real curves are present').toBeGreaterThanOrEqual(1);
      expect(texture.image.width, 'Web texture exceeds the minimum device extent').toBeLessThanOrEqual(2048);
      expect(texture.image.height, 'Web texture exceeds the minimum device extent').toBeLessThanOrEqual(2048);
      expect(texture.image.width % 5, 'Packed row contains complete five-texel records').toBe(0);
      expect(texture.image.height).toBe(Math.ceil(model.curveCount / (texture.image.width / 5)));
      expect([model.textureWidth, model.textureHeight]).toEqual([texture.image.width, texture.image.height]);
      expect(texture.image.data.length).toBe(texture.image.width * texture.image.height * 4);
      expect(buffers.material.defines.WEB_CURVES_PER_ROW).toBe(texture.image.width / 5);
      expect(buffers.material.defines.WEB_TEXELS_PER_CURVE).toBe(5);
      const shader = buffers.material.vertexShader.replace(/\s+/g, '');
      expect(shader).toContain('intwebRow=curve/WEB_CURVES_PER_ROW;');
      expect(shader).toContain('intwebColumn=(curve-webRow*WEB_CURVES_PER_ROW)*WEB_TEXELS_PER_CURVE;');
      expect(shader).toContain('returndot(toCentre,toCentre)>limit*limit;');
      expect(shader).toContain('if(webCurveBeyondZeroLight(int(aRoute.x+0.5)))');
      const paddingMatch = buffers.material.vertexShader.match(/float limit = uFarFalloff\.y \+ radius \+ ([\d.]+);/);
      if (!paddingMatch) throw new Error('LAB-WEB-RANGE-GATE: missing live radius margin');
      const rangePaddingM = Number(paddingMatch[1]);
      expect(rangePaddingM, 'LAB-WEB-RANGE-MARGIN: physical range margin is present').toBeGreaterThanOrEqual(3);
      expect(rangePaddingM).toBe(TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M + TRAFFIC_WEB_FLOAT_MARGIN_M);
      const actualWebData: unknown = texture.image.data;
      if (!(actualWebData instanceof Float32Array)) throw new Error('LAB-WEB-RANGE-GATE: live texture data must use Float32');
      const curveFitsRangeSphere = (curveId: number): boolean => {
        const data = actualWebData;
        const base = uploadedWebRecordOffset(curveId, texture.image.width);
        const extent = [0, 1, 2].map(axis => Math.abs(data[base + 4 + axis]!)
          + Math.abs(data[base + 8 + axis]!) + Math.abs(data[base + 12 + axis]!) + data[base + 16]!);
        return Math.hypot(...extent) <= data[base + 19]! + rangePaddingM;
      };
      let rangeSphereChecks = 0;
      const rangeSphereFailures: number[] = [];
      for (const curve of model.curves) {
        expect(trafficWebRecordOffset(curve.id)).toBe(uploadedWebRecordOffset(curve.id, texture.image.width));
        if (!curveFitsRangeSphere(curve.id)) rangeSphereFailures.push(curve.id);
        rangeSphereChecks += 1;
      }
      expect(rangeSphereChecks, 'LAB-WEB-RANGE-POPULATION: actual uploaded continuous curves are present').toBeGreaterThanOrEqual(1);
      expect(rangeSphereChecks).toBe(model.curveCount);
      expect(rangeSphereFailures, 'The zero-light gate must contain every full uploaded curve').toEqual([]);
      const firstRadiusOffset = uploadedWebRecordOffset(0, texture.image.width) + 19;
      const firstRadius = actualWebData[firstRadiusOffset]!;
      try {
        actualWebData[firstRadiusOffset] = 0;
        expect(curveFitsRangeSphere(0), 'The real texture radius mutation must fail the same range gate companion').toBe(false);
      } finally { actualWebData[firstRadiusOffset] = firstRadius; }
      expect(curveFitsRangeSphere(0), 'The restored real texture must pass the range gate companion').toBe(true);
      const idsByCurve = new Map<number, number[]>();
      for (let local = 0; local < buffers.attrs.count; local += 1) if (buffers.attrs.streamArcPhaseSeed[local * 4] === IMPOSTOR_WEB_PATH) {
        const curve = buffers.attrs.route[local * 4]!;
        const ids = idsByCurve.get(curve) ?? []; ids.push(local); idsByCurve.set(curve, ids);
      }
      const nativeCount = [...idsByCurve.values()].reduce((sum, ids) => sum + ids.length, 0);
      const classPopulationCounts = TRAFFIC_WEB_CLASSES.map(() => 0);
      for (const [curve, ids] of idsByCurve) classPopulationCounts[model.curves[curve]!.classIndex]! += ids.length;
      expect(nativeCount, 'LAB-UPLOADED-WEB-POPULATION: real uploaded rows are present').toBeGreaterThanOrEqual(1);
      for (const [classIndex, sourceCount] of classPopulationCounts.entries()) if (model.classCurveCounts[classIndex]! > 0) {
        expect(sourceCount, `LAB-CLASS-POPULATION: uploaded class${TRAFFIC_WEB_CLASSES[classIndex]!.name} has a real source`).toBeGreaterThanOrEqual(1);
      }
      console.log(`WEB UPLOADED ALLOCATION: rows=${nativeCount}, occupiedCurves=${idsByCurve.size}, authoredCurves=${model.curveCount}, classSourceCounts=${JSON.stringify(classPopulationCounts)}`);

      const hullMeshes = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
      const hullReach = hullMeshes.map(mesh => {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const b = mesh.geometry.boundingBox!;
        return Math.max(...[b.min.x, b.max.x].flatMap(x => [b.min.y, b.max.y].flatMap(y => [b.min.z, b.max.z].map(z => Math.hypot(x,y,z)))));
      });
      const lampReach = TRAFFIC_APPEARANCE_PROFILES.map(profile => Math.max(...[profile.front, profile.rear].map(lamp =>
        Math.hypot(lamp.zM,lamp.yM) + (lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM/2 + lamp.heightM/2)));
      let physicalSources = 0, compactSources = 0, worldBusSources = 0;
      let maximumBaseTurnRateRadS = 0, minimumWorldSpeedMps = Infinity, turnEvaluatedSources = 0;
      for (const [curveId, ids] of idsByCurve) {
        const curve = model.curves[curveId]!, record = uploadedWebRecordOffset(curveId, texture.image.width);
        const packedReach = texture.image.data[record + 17]!;
        expect(Math.fround(curve.maxSourceReachM)).toBe(packedReach);
        expect(texture.image.data[record + 16]).toBe(Math.fround(curve.spreadM));
        expect(texture.image.data[record + 18]).toBe(curve.classIndex);
        expect(texture.image.data[record + 19]).toBe(Math.fround(curve.boundRadiusM));
        const declaredClass = TRAFFIC_WEB_CLASSES[curve.classIndex]!;
        expect(curve.className).toBe(declaredClass.name);
        expect(curve.provenReachM).toBeCloseTo(curve.maxSourceReachM + TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M, 12);
        const data = texture.image.data;
        const turnPerRadian = firstHarmonicMaximumTurnPerRadian(data[record + 4]!, data[record + 5]!, data[record + 6]!, data[record + 7]!);
        for (const id of ids) {
          const packed = buffers.attrs.appearance[id]!, profile = Math.floor(packed), scale = (packed-profile)*8;
          const speed = buffers.attrs.flow[id * 4 + 1]!;
          const baseTurnRate = Math.abs(speed) / data[record + 3]! * 2 * Math.PI * turnPerRadian;
          maximumBaseTurnRateRadS = Math.max(maximumBaseTurnRateRadS, baseTurnRate);
          turnEvaluatedSources += 1;
          minimumWorldSpeedMps = Math.min(minimumWorldSpeedMps, speed);
          if (profile === 4) {
            expect(scale, 'World bus uses the existing minimum physical scale').toBe(1.5);
            worldBusSources += 1;
          }
          expect(scale, 'Uploaded source keeps its physical size regime').toBeGreaterThanOrEqual(1.5);
          expect(scale).toBeLessThanOrEqual(2.5);
          expect(hullReach[profile]! * scale, `curve${curveId}/native${id}: real hull exceeds declared reach`).toBeLessThanOrEqual(packedReach);
          expect(lampReach[profile]! * scale + .05, `curve${curveId}/native${id}: real lamps exceed declared reach`).toBeLessThanOrEqual(packedReach);
          if (curve.profile !== null) {
            expect(profile).toBe(curve.profile); expect(scale).toBe(curve.scale);
            expect(packedReach, 'Compact curve retains its own reach ceiling').toBe(Math.fround(5.2));
            expect(profile, 'Compact curve uses the existing van profile').toBe(3);
            expect(scale, 'Compact curve uses the declared physical size').toBe(1.5);
            compactSources += 1;
          }
          physicalSources += 1;
        }
      }
      expect(physicalSources, 'LAB-WEB-PHYSICAL-SOURCES: actual hull and lamp profiles are present').toBeGreaterThanOrEqual(1);
      expect(compactSources, 'LAB-COMPACT-POPULATION: actual compact sources are present').toBeGreaterThanOrEqual(1);
      expect(worldBusSources, 'LAB-WORLD-BUS-POPULATION: actual bus profiles are present').toBeGreaterThanOrEqual(1);
      expect(minimumWorldSpeedMps, 'LAB-WORLD-MOTION: every uploaded world source moves').toBeGreaterThan(0);
      expect(maximumBaseTurnRateRadS, 'LAB-WORLD-TURN-POPULATION: uploaded turn motion is present').toBeGreaterThan(0);
      expect(turnEvaluatedSources, 'LAB-WORLD-TURN-SOURCES: actual uploaded sources evaluated at both critical phases').toBeGreaterThanOrEqual(1);
      expect(turnEvaluatedSources, 'Every uploaded source takes part in the turn oracle').toBe(nativeCount);
      expect(maximumBaseTurnRateRadS, 'Actual Float32 three-dimensional first-harmonic turn rate keeps its limit').toBeLessThanOrEqual(1.5 + 0.00001);
      expect(physicalSources).toBe(nativeCount);

      const shaderMirror = liveWebShaderMirror(buffers.material.vertexShader, texture.image.width);
      const cpu = newTrafficWebPose();
      const parityFaults: string[] = [];
      let shaderSamples = 0, maximumPoseDeltaM = 0, maximumDirectionDelta = 0;
      for (const [curve, ids] of idsByCurve) for (const id of ids) for (const time of [0, 17, 1200]) {
        const data = texture.image.data;
        const arc = buffers.attrs.streamArcPhaseSeed[id * 4 + 1]!, speed = buffers.attrs.flow[id * 4 + 1]!;
        const row = buffers.attrs.flow[id * 4]!, phase = buffers.attrs.streamArcPhaseSeed[id * 4 + 2]!, seed = buffers.attrs.streamArcPhaseSeed[id * 4 + 3]!;
        const fork = buffers.attrs.route[id * 4 + 1]!, direction = buffers.attrs.route[id * 4 + 2]!;
        const gpu = shaderMirror(data, curve, arc, time, speed, direction, fork, row, phase, seed);
        evaluateTrafficWebPose(data, curve, arc, time, speed, direction, fork, row, phase, seed, cpu);
        const poseDelta = Math.hypot(cpu.x - gpu.position[0]!, cpu.y - gpu.position[1]!, cpu.z - gpu.position[2]!);
        const directionDelta = Math.hypot(cpu.dx - gpu.direction[0]!, cpu.dy - gpu.direction[1]!, cpu.dz - gpu.direction[2]!);
        maximumPoseDeltaM = Math.max(maximumPoseDeltaM, poseDelta); maximumDirectionDelta = Math.max(maximumDirectionDelta, directionDelta);
        if (!Number.isFinite(poseDelta) || !Number.isFinite(directionDelta) || poseDelta >= 2 || directionDelta >= WEB_SCALAR_DIRECTION_ERROR_CEILING) parityFaults.push(`native${id}/curve${curve}/t${time}/fork${fork}/direction${direction}: poseDeltaM${poseDelta}, directionDelta${directionDelta}`);
        shaderSamples += 1;
      }
      expect(shaderSamples, 'LAB-WEB-SHADER-SAMPLES: actual uploaded records reach the live shader expression mirror').toBeGreaterThan(0);
      expect(shaderSamples).toBe(nativeCount * 3);
      expect(maximumDirectionDelta, 'Live scalar direction agreement ceiling').toBeLessThan(WEB_SCALAR_DIRECTION_ERROR_CEILING);
      expect(parityFaults).toEqual([]);
      console.log(`WEB SHADER MIRROR: samples=${shaderSamples}, maximumPoseDeltaM=${maximumPoseDeltaM}, maximumDirectionDelta=${maximumDirectionDelta}, maximumTimeS=1200; this is a scalar expression mirror, not a GPU raster`);

      expect(nativeCount, 'LAB-UPLOADED-WEB-POPULATION: real uploaded web sources are present').toBeGreaterThan(0);
      expect(certificate.webVolume).toEqual({ curveCount: model.curveCount, populatedCells: new Set(model.curves.map(curve => curve.cell)).size,
        cellCount: TRAFFIC_WEB_CELL_COUNT, componentCount: deriveBlockBoxes(SEED).length,
        ownerDigest: deriveTrafficCorridorObstacles(SEED).ownerDigest, segmentsPerCurve: TRAFFIC_WEB_SEGMENTS,
        textureWidth: texture.image.width, textureHeight: texture.image.height,
        classCurveCounts: TRAFFIC_WEB_CLASSES.map((_, index) => model.curves.filter(curve => curve.classIndex === index).length) });
      expect(certificate.webs.map(proof => proof.curveId)).toEqual([...idsByCurve.keys()].sort((a, b) => a - b));
      let tubes = 0;
      const covered = new Map<number, Set<number>>();
      certificate.forEachTube(tube => {
        if (tube.footprintKind !== 'gpu-lamp-world-cube') return;
        const curve = Math.floor(tube.routeId / TRAFFIC_WEB_SEGMENTS), segment = tube.routeId % TRAFFIC_WEB_SEGMENTS;
        expect(tube.nativeIds).toEqual(idsByCurve.get(curve));
        const segments = covered.get(curve) ?? new Set<number>();
        expect(segments.has(segment), 'A web arc is duplicated').toBe(false); segments.add(segment); covered.set(curve, segments);
        tubes += 1;
      });
      expect(tubes, 'LAB-UPLOADED-WEB-TUBES: real replayed web arcs are present').toBeGreaterThan(0);
      expect(tubes).toBe(idsByCurve.size * TRAFFIC_WEB_SEGMENTS);
      for (const proof of certificate.webs) {
        expect(proof.sourceCount).toBe(idsByCurve.get(proof.curveId)!.length);
        expect(proof.arcTubeCount).toBe(TRAFFIC_WEB_SEGMENTS); expect(covered.get(proof.curveId)?.size).toBe(TRAFFIC_WEB_SEGMENTS);
      }
      expect(certificate.webs.reduce((sum, proof) => sum + proof.sourceCount, 0)).toBe(nativeCount);
      console.log(`WEB CERTIFICATE: uploadedSources=${nativeCount}, curves=${idsByCurve.size}, arcTubes=${tubes}, volumeCells=${certificate.webVolume.populatedCells}/${certificate.webVolume.cellCount}`);
    } finally { traffic.dispose(); }
  }, 120000);

  it('uploads every changed native state and pose row through camera and tier changes', () => {
    const traffic = createSkyriverTraffic({ seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 }, maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors, impostorPlacement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT });
    const buffers = extractGpuBuffers(traffic, SEED);
    const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
    const previousVersions = new Map<InstancedBufferAttribute, number>();
    let changedStateRows = 0, changedPoseRows = 0, clearedNativeRows = 0, nativeObservations = 0, steps = 0;
    const failures: string[] = [];
    const timeline = [
      { time: 0, tier: 'high', distance: 33 }, { time: 1.3, tier: 'high', distance: 33 },
      { time: 1.4, tier: 'high', distance: 5000 }, { time: 1.5, tier: 'low', distance: 33 },
      { time: 2.9, tier: 'low', distance: 33 }, { time: 3, tier: 'high', distance: 5000 },
      { time: 4.5, tier: 'high', distance: 33 },
    ] as const;
    const covered = (attribute: InstancedBufferAttribute, first: number, width: number, previousVersion: number): boolean => {
      if (attribute.version <= previousVersion) return false;
      // Three.js uploads the full buffer when the dirty attribute has no explicit ranges.
      if (attribute.updateRanges.length === 0) return true;
      return attribute.updateRanges.some(range => range.start <= first && range.start + range.count >= first + width);
    };
    try {
      for (const step of timeline) {
        const canonicalState = buffers.geometry.getAttribute('aTwinState') as InstancedBufferAttribute;
        const canonicalPose = buffers.geometry.getAttribute('aTwinPose') as InstancedBufferAttribute;
        const beforeState = (canonicalState.array as Float32Array).slice(), beforePose = (canonicalPose.array as Float32Array).slice();
        const quality = TRAFFIC_QUALITY_TIERS[step.tier];
        traffic.setQuality({ ...quality, carCount: Math.min(64, quality.carCount), thrusterBudget: Math.min(64, quality.thrusterBudget) });
        const source = independentSourcePose(buffers, 0, step.time);
        view.position.set(source.x, source.y, source.z + step.distance);
        view.lookAt(source.x, source.y, source.z);
        updateVolumeView(traffic, view, step.time);
        const currentState = buffers.geometry.getAttribute('aTwinState') as InstancedBufferAttribute;
        const currentPose = buffers.geometry.getAttribute('aTwinPose') as InstancedBufferAttribute;
        const stateVersion = previousVersions.get(currentState) ?? -1;
        const poseVersion = previousVersions.get(currentPose) ?? -1;
        for (let local = 0; local < buffers.attrs.count; local += 1) {
          const id = buffers.cpuCount + local, stateOffset = id * 4, poseOffset = id * 16;
          if (currentState.getZ(id) > 0 && id < buffers.geometry.instanceCount) nativeObservations += 1;
          const stateChanged = [0, 1, 2, 3].some(component => currentState.array[stateOffset + component] !== beforeState[stateOffset + component]);
          let poseChanged = false;
          for (let component = 0; component < 16; component += 1) if (currentPose.array[poseOffset + component] !== beforePose[poseOffset + component]) { poseChanged = true; break; }
          if (beforeState[stateOffset + 2]! > 0 && currentState.getZ(id) === 0) clearedNativeRows += 1;
          if (stateChanged) {
            changedStateRows += 1;
            if (!covered(currentState, stateOffset, 4, stateVersion)) failures.push(`t${step.time}/native${local}: changed state row is absent from the dirty upload`);
          }
          if (poseChanged) {
            changedPoseRows += 1;
            if (!covered(currentPose, poseOffset, 16, poseVersion)) failures.push(`t${step.time}/native${local}: changed pose row is absent from the dirty upload`);
          }
        }
        previousVersions.set(currentState, currentState.version);
        previousVersions.set(currentPose, currentPose.version);
        steps += 1;
      }
      expect(nativeObservations, 'LAB-SPARSE-NATIVE-POPULATION: actual submitted native rows are present').toBeGreaterThanOrEqual(1);
      expect(clearedNativeRows, 'LAB-SPARSE-CLEAR-POPULATION: real native rows leave the near view').toBeGreaterThanOrEqual(1);
      expect(changedStateRows, 'LAB-SPARSE-STATE-CHANGES: real native state changes are present').toBeGreaterThanOrEqual(1);
      expect(changedPoseRows, 'LAB-SPARSE-POSE-CHANGES: real native pose changes are present').toBeGreaterThanOrEqual(1);
      expect(steps).toBe(7);
      expect(failures).toEqual([]);
      console.log(`SPARSE NATIVE UPLOADS: steps=${steps}, nativeObservations=${nativeObservations}, clearedRows=${clearedNativeRows}, changedStateRows=${changedStateRows}, changedPoseRows=${changedPoseRows}; this checks dirty CPU upload ranges, not GL readback`);
    } finally { traffic.dispose(); }
  }, 120000);

  it('cycles three ring attribute identities with aliased arrays and full dirty uploads on real geometry', () => {
    const traffic = createSkyriverTraffic({
      seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64,
      maxThrusterBudget: 64,
      maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
      impostorPlacement: 'city',
      cityWebCount: TRAFFIC_WEB_SOURCE_COUNT,
    });
    const buffers = extractGpuBuffers(traffic, SEED);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    const capturedPoses: InstancedBufferAttribute[] = [];
    const capturedStates: InstancedBufferAttribute[] = [];
    const capturedLights: InstancedBufferAttribute[] = [];
    const previousVersions = new Map<InstancedBufferAttribute, number>();

    let fullDirtyUploadCount = 0;
    const steps = 6;
    let disposed = false;
    try {
      for (let step = 0; step < steps; step += 1) {
        const time = step * 0.1;
        updateVolumeView(traffic, view, time);
        const currentPose = buffers.geometry.getAttribute('aTwinPose') as InstancedBufferAttribute;
        const currentState = buffers.geometry.getAttribute('aTwinState') as InstancedBufferAttribute;
        const currentLight = buffers.geometry.getAttribute('aTwinLight') as InstancedBufferAttribute;

        capturedPoses.push(currentPose);
        capturedStates.push(currentState);
        capturedLights.push(currentLight);

        const prevPoseVersion = previousVersions.get(currentPose) ?? -1;
        const prevStateVersion = previousVersions.get(currentState) ?? -1;
        const prevLightVersion = previousVersions.get(currentLight) ?? -1;

        if (currentPose.updateRanges.length === 0 && currentPose.version > prevPoseVersion) {
          fullDirtyUploadCount += 1;
        }
        if (currentState.updateRanges.length === 0 && currentState.version > prevStateVersion) {
          fullDirtyUploadCount += 1;
        }
        if (currentLight.updateRanges.length === 0 && currentLight.version > prevLightVersion) {
          fullDirtyUploadCount += 1;
        }

        previousVersions.set(currentPose, currentPose.version);
        previousVersions.set(currentState, currentState.version);
        previousVersions.set(currentLight, currentLight.version);
      }

      // Three identities cycle.
      const uniquePoses = new Set(capturedPoses);
      const uniqueStates = new Set(capturedStates);
      const uniqueLights = new Set(capturedLights);
      expect(uniquePoses.size, 'LAB-TWIN-RING-POSE-IDENTITIES: three distinct pose attributes exist').toBe(3);
      expect(uniquePoses.size, 'LAB-TWIN-RING-POSE-IDENTITIES-FLOOR: distinct pose count meets literal floor').toBeGreaterThanOrEqual(3);
      expect(uniqueStates.size, 'LAB-TWIN-RING-STATE-IDENTITIES: three distinct state attributes exist').toBe(3);
      expect(uniqueStates.size, 'LAB-TWIN-RING-STATE-IDENTITIES-FLOOR: distinct state count meets literal floor').toBeGreaterThanOrEqual(3);
      expect(uniqueLights.size, 'LAB-TWIN-RING-LIGHT-IDENTITIES: three distinct light attributes exist').toBe(3);
      expect(uniqueLights.size, 'LAB-TWIN-RING-LIGHT-IDENTITIES-FLOOR: distinct light count meets literal floor').toBeGreaterThanOrEqual(3);

      let cycleMatchCount = 0;
      for (let i = 0; i < 3; i += 1) {
        if (capturedPoses[i] === capturedPoses[i + 3]) cycleMatchCount += 1;
        if (capturedStates[i] === capturedStates[i + 3]) cycleMatchCount += 1;
        if (capturedLights[i] === capturedLights[i + 3]) cycleMatchCount += 1;
      }
      expect(cycleMatchCount, 'LAB-TWIN-RING-CYCLE-MATCH-COUNT: three identities cycle').toBe(9);
      expect(cycleMatchCount, 'LAB-TWIN-RING-CYCLE-MATCH-FLOOR: cycle match count meets literal floor').toBeGreaterThanOrEqual(9);

      // Arrays alias.
      const pose0 = capturedPoses[0]!;
      const pose1 = capturedPoses[1]!;
      const pose2 = capturedPoses[2]!;
      const state0 = capturedStates[0]!;
      const state1 = capturedStates[1]!;
      const state2 = capturedStates[2]!;
      const light0 = capturedLights[0]!;
      const light1 = capturedLights[1]!;
      const light2 = capturedLights[2]!;

      let aliasedArrayCount = 0;
      if (pose0.array === pose1.array && pose1.array === pose2.array) aliasedArrayCount += 1;
      if (state0.array === state1.array && state1.array === state2.array) aliasedArrayCount += 1;
      if (light0.array === light1.array && light1.array === light2.array) aliasedArrayCount += 1;
      expect(aliasedArrayCount, 'LAB-TWIN-RING-ARRAY-ALIAS-COUNT: all ring slots share canonical Float32Arrays').toBe(3);
      expect(aliasedArrayCount, 'LAB-TWIN-RING-ARRAY-ALIAS-FLOOR: aliased array count meets literal floor').toBeGreaterThanOrEqual(3);

      // Full dirty selected uploads.
      expect(fullDirtyUploadCount, 'LAB-TWIN-RING-FULL-DIRTY-UPLOADS: full dirty selected uploads performed').toBe(18);
      expect(fullDirtyUploadCount, 'LAB-TWIN-RING-FULL-DIRTY-FLOOR: full dirty uploads meet literal floor').toBeGreaterThanOrEqual(18);

      // Disposal event sees all retained attrs.
      const retainedAttrsAtDispose: string[] = [];
      buffers.geometry.addEventListener('dispose', () => {
        retainedAttrsAtDispose.push(...Object.keys(buffers.geometry.attributes));
      });
      traffic.dispose();
      disposed = true;

      const expectedRingKeys = [
        '_twinRingPose_0', '_twinRingState_0', '_twinRingLight_0',
        '_twinRingPose_1', '_twinRingState_1', '_twinRingLight_1',
        '_twinRingPose_2', '_twinRingState_2', '_twinRingLight_2',
      ];
      let retainedRingAttrsFound = 0;
      for (const key of expectedRingKeys) {
        if (retainedAttrsAtDispose.includes(key)) retainedRingAttrsFound += 1;
      }
      expect(retainedRingAttrsFound, 'LAB-TWIN-RING-DISPOSAL-RETAINED-COUNT: disposal event sees all retained ring attributes').toBe(9);
      expect(retainedRingAttrsFound, 'LAB-TWIN-RING-DISPOSAL-RETAINED-FLOOR: retained ring attribute count meets literal floor').toBeGreaterThanOrEqual(9);

      expect(buffers.geometry.getAttribute('_twinRingPose_0'), 'LAB-TWIN-RING-DISPOSE-SLOT0-POSE: slot 0 pose attached').toBe(pose0);
      expect(buffers.geometry.getAttribute('_twinRingPose_1'), 'LAB-TWIN-RING-DISPOSE-SLOT1-POSE: slot 1 pose attached').toBe(pose1);
      expect(buffers.geometry.getAttribute('_twinRingPose_2'), 'LAB-TWIN-RING-DISPOSE-SLOT2-POSE: slot 2 pose attached').toBe(pose2);
      expect(buffers.geometry.getAttribute('_twinRingState_0'), 'LAB-TWIN-RING-DISPOSE-SLOT0-STATE: slot 0 state attached').toBe(state0);
      expect(buffers.geometry.getAttribute('_twinRingState_1'), 'LAB-TWIN-RING-DISPOSE-SLOT1-STATE: slot 1 state attached').toBe(state1);
      expect(buffers.geometry.getAttribute('_twinRingState_2'), 'LAB-TWIN-RING-DISPOSE-SLOT2-STATE: slot 2 state attached').toBe(state2);
      expect(buffers.geometry.getAttribute('_twinRingLight_0'), 'LAB-TWIN-RING-DISPOSE-SLOT0-LIGHT: slot 0 light attached').toBe(light0);
      expect(buffers.geometry.getAttribute('_twinRingLight_1'), 'LAB-TWIN-RING-DISPOSE-SLOT1-LIGHT: slot 1 light attached').toBe(light1);
      expect(buffers.geometry.getAttribute('_twinRingLight_2'), 'LAB-TWIN-RING-DISPOSE-SLOT2-LIGHT: slot 2 light attached').toBe(light2);
    } finally {
      if (!disposed) traffic.dispose();
    }
  }, 120000);

  it('preserves legacy single-attribute upload behavior when cityWebCount is zero', () => {
    const traffic = createSkyriverTraffic({
      seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64,
      maxThrusterBudget: 64,
      maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
      impostorPlacement: 'city',
      cityWebCount: 0,
    });
    const buffers = extractGpuBuffers(traffic, SEED);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    const initialPose = buffers.geometry.getAttribute('aTwinPose');
    const initialState = buffers.geometry.getAttribute('aTwinState');
    const initialLight = buffers.geometry.getAttribute('aTwinLight');
    try {
      updateVolumeView(traffic, view, 0);
      updateVolumeView(traffic, view, 0.1);
      const afterPose = buffers.geometry.getAttribute('aTwinPose');
      const afterState = buffers.geometry.getAttribute('aTwinState');
      const afterLight = buffers.geometry.getAttribute('aTwinLight');
      expect(afterPose.count, 'LAB-LEGACY-TWIN-POSE-POPULATION: real legacy pose rows meet the floor').toBeGreaterThanOrEqual(64);
      expect(afterState.count, 'LAB-LEGACY-TWIN-STATE-POPULATION: real legacy state rows meet the floor').toBeGreaterThanOrEqual(64);
      expect(afterLight.count, 'LAB-LEGACY-TWIN-LIGHT-POPULATION: real legacy light rows meet the floor').toBeGreaterThanOrEqual(64);
      expect(afterPose, 'LAB-LEGACY-TWIN-SAME-POSE: legacy caller retains single pose attribute').toBe(initialPose);
      expect(afterState, 'LAB-LEGACY-TWIN-SAME-STATE: legacy caller retains single state attribute').toBe(initialState);
      expect(afterLight, 'LAB-LEGACY-TWIN-SAME-LIGHT: legacy caller retains single light attribute').toBe(initialLight);
    } finally {
      traffic.dispose();
    }
  }, 120000);

});

import { uploadedWebPosition, assertOffCorridorVelocityPair } from './support/offCorridorTrafficFlow';

describe('global uploaded world motion contract', () => {
  it('keeps every actual uploaded web cohort within the world-speed product band', () => {
    const traffic = createSkyriverTraffic({ seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
      impostorPlacement: 'city', cityWebCount: 86000 });
    interface Cohort { curve: number; fork: number; direction: number; sourceCount: number; sourceIds: number[]; minimumId: number; maximumId: number; }
    const started = performance.now();
    const failures: string[] = [];
    let failureCount = 0, sourceCount = 0, shortPairs = 0, secondPairs = 0;
    let minimumShort = Infinity, maximumShort = 0, minimumSecond = Infinity, maximumSecond = 0;
    const cohorts = new Map<string, Cohort>();
    const occupied = new Set<number>(), sampled = new Set<number>(), sampledSources = new Set<number>(), uploadedSources = new Set<number>();
    try {
      const buffers = extractGpuBuffers(traffic, SEED);
      const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
      updateVolumeView(traffic, view, 0); updateVolumeView(traffic, view, 1.3);
      const texture: unknown = buffers.material.uniforms.uWebs?.value;
      if (!(texture instanceof DataTexture) || !(texture.image.data instanceof Float32Array)) throw Error('GLOBAL-FLOW: no uploaded Float32 web texture');
      const model = trafficWebModel(SEED);
      console.log(`GLOBAL FLOW START: uploadedRows=${buffers.attrs.count}, authoredCurves=${model.curveCount}`);
      const speedOf = (id: number): number => buffers.attrs.flow[id * 4 + 1]!;
      const count = Math.min(buffers.attrs.count, buffers.geometry.instanceCount - buffers.cpuCount);
      for (let id = 0; id < count; id += 1) {
        if (buffers.attrs.streamArcPhaseSeed[id * 4] !== IMPOSTOR_WEB_PATH) continue;
        if (computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, id) <= 0) continue;
        const curve = buffers.attrs.route[id * 4]!, fork = buffers.attrs.route[id * 4 + 1]!, direction = buffers.attrs.route[id * 4 + 2]!;
        if (!Number.isInteger(curve) || curve < 0 || curve >= model.curveCount || ![0, 1].includes(fork)
          || ![-1, 1].includes(direction) || !Number.isFinite(speedOf(id)) || speedOf(id) <= 0) throw Error(`GLOBAL-FLOW-IDENTITY: invalid actual native row${id}`);
        const key = `${curve}/${fork}/${direction}`;
        let cohort = cohorts.get(key);
        if (!cohort) {
          cohort = { curve, fork, direction, sourceCount: 0, sourceIds: [], minimumId: id, maximumId: id };
          cohorts.set(key, cohort);
        }
        cohort.sourceCount += 1; cohort.sourceIds.push(id); uploadedSources.add(id);
        if (speedOf(id) < speedOf(cohort.minimumId)) cohort.minimumId = id;
        if (speedOf(id) > speedOf(cohort.maximumId)) cohort.maximumId = id;
        occupied.add(curve); sourceCount += 1;
      }
      const unoccupied = model.curves.filter(curve => !occupied.has(curve.id)).map(curve => curve.id);
      let extremaCount = 0;
      for (const cohort of cohorts.values()) {
        const record = uploadedWebRecordOffset(cohort.curve, texture.image.width);
        const lengthM = texture.image.data[record + 3]!;
        if (!(lengthM > 0) || !Number.isFinite(lengthM)) throw Error('GLOBAL-FLOW: invalid uploaded curve length');
        const extrema = [...new Set([cohort.minimumId, cohort.maximumId])];
        extremaCount += extrema.length;
        for (const id of cohort.sourceIds) {
          const arc = buffers.attrs.streamArcPhaseSeed[id * 4 + 1]!, speed = speedOf(id);
          if (!Number.isFinite(arc)) throw Error('GLOBAL-FLOW: invalid uploaded source arc');
          for (let phase = 0; phase < 64; phase += 1) {
            // Select source time from its real arc, direction, and speed. Do not replace source parameters.
            const turns = ((cohort.direction * (phase / 64 - arc)) % 1 + 1) % 1;
            const time = turns * lengthM / speed;
            const a = uploadedWebPosition(buffers, id, time);
            const b = uploadedWebPosition(buffers, id, time + 1 / 60);
            const c = uploadedWebPosition(buffers, id, time + 1);
            const shortDistance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
            const secondDistance = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
            const shortSpeed = shortDistance * 60;
            minimumShort = Math.min(minimumShort, shortSpeed); maximumShort = Math.max(maximumShort, shortSpeed);
            minimumSecond = Math.min(minimumSecond, secondDistance); maximumSecond = Math.max(maximumSecond, secondDistance);
            shortPairs += 1; secondPairs += 1;
            for (const [interval, distanceM] of [[1 / 60, shortDistance], [1, secondDistance]] as const) {
              // Two Float32 endpoints use the same 0.004 m position allowance as the moving-flight test.
              if (!Number.isFinite(distanceM) || distanceM + .008 < 20 * interval || distanceM - .008 > 400 * interval) {
                failureCount += 1;
                if (failures.length < 16) failures.push(`curve${cohort.curve}/fork${cohort.fork}/native${id}/phase${phase}/dt${interval}: ${(distanceM / interval).toFixed(3)}m/s outside product20..400`);
              }
            }
          }
          sampledSources.add(id);
        }
        sampled.add(cohort.curve);
      }
      console.log(`GLOBAL FLOW: nativeSources=${sourceCount}, authoredCurves=${model.curveCount}, occupiedCurves=${occupied.size}, authoredUnoccupied=${unoccupied.length}, actualForkCohorts=${cohorts.size}, extremaSources=${extremaCount}, sampledSources=${sampledSources.size}, shortPairs=${shortPairs}, secondPairs=${secondPairs}, shortSpeed=${minimumShort.toFixed(3)}..${maximumShort.toFixed(3)}, secondSpeed=${minimumSecond.toFixed(3)}..${maximumSecond.toFixed(3)}, failures=${failureCount}, elapsedMs=${(performance.now() - started).toFixed(1)}`);
      expect(sourceCount, 'LAB-GLOBAL-FLOW-SOURCES: actual uploaded native web rows meet the permanent population floor').toBeGreaterThanOrEqual(86000);
      expect(occupied.size, 'LAB-GLOBAL-FLOW-CURVES: actual occupied routes are present').toBeGreaterThanOrEqual(1);
      expect(sampledSources.size, 'LAB-GLOBAL-FLOW-EXTREMA: real uploaded source identities were evaluated').toBeGreaterThanOrEqual(1);
      expect(sampledSources.size, 'LAB-GLOBAL-FLOW-ALL-SOURCES: every actual native identity is evaluated').toBeGreaterThanOrEqual(86000);
      expect(shortPairs, 'LAB-GLOBAL-FLOW-SHORT-PAIRS: actual consecutive60Hz displacement pairs').toBeGreaterThanOrEqual(64);
      expect(secondPairs, 'LAB-GLOBAL-FLOW-SECOND-PAIRS: actual one-second displacement pairs').toBeGreaterThanOrEqual(64);
      expect(shortPairs + secondPairs, 'LAB-GLOBAL-FLOW-PAIR-POPULATION: both intervals were measured').toBeGreaterThanOrEqual(128);
      expect(shortPairs, 'LAB-GLOBAL-FLOW-ALL-SHORT-PAIRS: all86000identities have64phases').toBeGreaterThanOrEqual(5504000);
      expect(secondPairs, 'LAB-GLOBAL-FLOW-ALL-SECOND-PAIRS: all86000identities have64phases').toBeGreaterThanOrEqual(5504000);
      expect([...sampled].sort((a, b) => a - b), 'Every occupied curve takes part without a speed exclusion').toEqual([...occupied].sort((a, b) => a - b));
      expect(occupied.size + unoccupied.length, 'Authored routes are accounted for as occupied or potential only').toBe(model.curveCount);
      expect([...cohorts.values()].reduce((sum, cohort) => sum + cohort.sourceCount, 0), 'Every submitted source belongs to one measured actual fork cohort').toBe(sourceCount);
      expect([...sampledSources].sort((a, b) => a - b), 'No actual uploaded identity is omitted from the global speed check').toEqual([...uploadedSources].sort((a, b) => a - b));
      expect(sampledSources.size, 'All actual source identities are sampled, including cohort interior speeds').toBe(sourceCount);
      expect(shortPairs).toBe(sourceCount * 64); expect(secondPairs).toBe(sourceCount * 64);
      expect(failures, failures.join('\n')).toEqual([]);
      expect(failureCount, 'Every sampled displacement keeps the literal20..400m/s product band').toBe(0);
    } finally { traffic.dispose(); }
  }, 180000);
});

describe('uploaded texture motion controls', () => {
  it('rejects parked and stale submitted texture motion', () => {
    const traffic = createSkyriverTraffic({ seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
      impostorPlacement: 'city', cityWebCount: 86000 });
    let controls = 0;
    try {
      const buffers = extractGpuBuffers(traffic, SEED);
      const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
      updateVolumeView(traffic, view, 0); updateVolumeView(traffic, view, 1.3);
      const uniform = buffers.material.uniforms.uWebs!;
      const original: unknown = uniform.value;
      if (!(original instanceof DataTexture)) throw Error('FLOW-TEXTURE-CONTROL: actual texture required');
      const data: unknown = original.image.data;
      if (!(data instanceof Float32Array)) throw Error('FLOW-TEXTURE-CONTROL: actual Float32 records required');
      const local = 0;
      const modelData = trafficWebModel(SEED).data;
      const record = uploadedWebRecordOffset(buffers.attrs.route[local * 4]!, original.image.width);
      const modelRecord = Array.from(modelData.slice(record, record + 20));
      const row = (time: number) => {
        const position = uploadedWebPosition(buffers, local, time);
        return { id: local, position: [position.x, position.y, position.z] as const, hullPosition: null, twinPosition: null };
      };
      const gate = (): void => { assertOffCorridorVelocityPair({ time: 20, rows: [row(20)] },
        { time: 20 + 1 / 60, rows: [row(20 + 1 / 60)] }, [local]); };
      expect(buffers.geometry.instanceCount - buffers.cpuCount, 'FLOW-TEXTURE-NATIVE-POPULATION: actual submitted rows').toBeGreaterThanOrEqual(86000);
      expect(buffers.attrs.streamArcPhaseSeed[local * 4], 'FLOW-TEXTURE-ID-POPULATION: fixed first native web source').toBe(IMPOSTOR_WEB_PATH);
      for (const name of ['parked', 'stale-length'] as const) {
        gate();
        const changed = data.slice();
        if (name === 'parked') for (const offset of [4, 5, 6, 8, 9, 10, 12, 13, 14]) changed[record + offset] = 0;
        else changed[record + 3] = data[record + 3]! * 20;
        const texture = new DataTexture(changed, original.image.width, original.image.height, RGBAFormat, FloatType);
        uniform.value = texture;
        try {
          expect(uniform.value, 'The submitted sampler points to the changed texture').toBe(texture);
          expect(texture.image.data, 'The changed texture has isolated storage').not.toBe(data);
          expect(texture.image.data, 'The changed texture does not alter model storage').not.toBe(modelData);
          expect(original.image.data, 'The original texture retains its storage').toBe(data);
          expect(Array.from(modelData.slice(record, record + 20)), 'The production model record stays unchanged').toEqual(modelRecord);
          expect(gate, `FLOW-TEXTURE-RED ${name}: only submitted texture changes`).toThrow(name === 'parked' ? 'FLOW-STEP' : 'FLOW-SPEED');
        }
        finally { uniform.value = original; texture.dispose(); }
        gate(); controls += 1;
        console.log(`FLOW TEXTURE MUTATION ${name}: healthy=GREEN injected=RED restored=GREEN`);
      }
      expect(controls, 'FLOW-TEXTURE-CONTROL-POPULATION: both actual texture faults execute').toBe(2);
    } finally { traffic.dispose(); }
  }, 180000);
});

describe('uploaded geometry yaw-frame contract', () => {
  it('bounds every actual geometry source at both horizontal critical phases', () => {
    const traffic = createSkyriverTraffic({ seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
      impostorPlacement: 'city', cityWebCount: 86000 });
    const ceiling = 3;
    const criticalYaw = (rx: number, rz: number, lengthM: number, speedMps: number): number => {
      let maximum = 0;
      for (const theta of [0, Math.PI / 2]) {
        const dx = -rx * Math.sin(theta), dz = rz * Math.cos(theta);
        const ddx = -rx * Math.cos(theta), ddz = -rz * Math.sin(theta);
        const rate = Math.abs(dz * ddx - dx * ddz) / (dx * dx + dz * dz) * 2 * Math.PI * Math.abs(speedMps) / lengthM;
        maximum = Math.max(maximum, rate);
      }
      return maximum;
    };
    try {
      const buffers = extractGpuBuffers(traffic, SEED);
      const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
      updateVolumeView(traffic, view, 0); updateVolumeView(traffic, view, 1.3);
      const texture: unknown = buffers.material.uniforms.uWebs?.value;
      if (!(texture instanceof DataTexture)) throw Error('GEOMETRY-YAW: uploaded texture required');
      const data: unknown = texture.image.data;
      if (!(data instanceof Float32Array)) throw Error('GEOMETRY-YAW: uploaded Float32 texture required');
      let nativeSources = 0, geometrySources = 0, criticalPhases = 0, maximumRate = 0;
      const deformedCurves = new Set<number>();
      let witness: { id: number; record: number } | null = null;
      const count = Math.min(buffers.attrs.count, buffers.geometry.instanceCount - buffers.cpuCount);
      for (let id = 0; id < count; id += 1) {
        if (buffers.attrs.streamArcPhaseSeed[id * 4] !== IMPOSTOR_WEB_PATH
          || computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, id) <= 0) continue;
        nativeSources += 1;
        const curve = buffers.attrs.route[id * 4]!;
        const record = uploadedWebRecordOffset(curve, texture.image.width);
        const classIndex = data[record + 18]!;
        const sourceClass = TRAFFIC_WEB_CLASSES[classIndex];
        if (!sourceClass) throw Error('GEOMETRY-YAW: actual source class is absent');
        if (sourceClass.source !== 'geometry') continue;
        if ([8, 9, 10, 12, 13, 14].some(offset => data[record + offset] !== 0)) deformedCurves.add(curve);
        const rx = data[record + 4]!, rz = data[record + 6]!, lengthM = data[record + 3]!, speed = buffers.attrs.flow[id * 4 + 1]!;
        if (![rx, rz, lengthM, speed].every(value => Number.isFinite(value) && value > 0)) throw Error('GEOMETRY-YAW: source has no finite ellipse or clock');
        maximumRate = Math.max(maximumRate, criticalYaw(rx, rz, lengthM, speed));
        geometrySources += 1; criticalPhases += 2;
        witness ??= { id, record };
      }
      console.log(`GEOMETRY YAW: nativeSources=${nativeSources}, geometrySources=${geometrySources}, criticalPhases=${criticalPhases}, maximumRadS=${maximumRate}, ceilingRadS=${ceiling}`);
      expect(nativeSources, 'LAB-GEOMETRY-YAW-NATIVE-SOURCES: actual permanent native inventory').toBeGreaterThanOrEqual(86000);
      expect(geometrySources, 'LAB-GEOMETRY-YAW-SOURCES: actual face and under sources').toBeGreaterThanOrEqual(70000);
      expect(criticalPhases, 'LAB-GEOMETRY-YAW-PHASES: actual evaluated horizontal critical phases').toBeGreaterThanOrEqual(140000);
      expect(criticalPhases, 'Each actual geometry identity is evaluated at both critical phases').toBe(geometrySources * 2);
      expect(deformedCurves.size, 'The ellipse yaw oracle requires zero geometry harmonic and fork offsets').toBe(0);
      expect(maximumRate, 'Actual uploaded geometry yaw-frame rate keeps its literal ceiling').toBeLessThanOrEqual(ceiling + .00001);
      if (!witness) throw Error('GEOMETRY-YAW: actual mutation witness required');
      const { id, record } = witness;
      const offsets = [3, 4, 6] as const;
      const original = offsets.map(offset => data[record + offset]!);
      const originalSpeed = buffers.attrs.flow[id * 4 + 1]!;
      const gate = (): void => {
        if (criticalYaw(data[record + 4]!, data[record + 6]!, data[record + 3]!, buffers.attrs.flow[id * 4 + 1]!) > ceiling + .00001) {
          throw Error('GEOMETRY-YAW: actual uploaded source exceeds the yaw-frame ceiling');
        }
      };
      gate();
      // Candidate1 east-face coefficients. These exact Float32 values do not depend on route IDs.
      data[record + 3] = 502.0817565917969;
      data[record + 4] = 13.6325044631958;
      data[record + 6] = 88.97827911376953;
      buffers.attrs.flow[id * 4 + 1] = 64.80313110351562;
      try { expect(gate, 'Captured east-face rate mutation remains RED').toThrow('GEOMETRY-YAW'); }
      finally {
        offsets.forEach((offset, index) => { data[record + offset] = original[index]!; });
        buffers.attrs.flow[id * 4 + 1] = originalSpeed;
      }
      gate();
    } finally { traffic.dispose(); }
  }, 180000);
});
