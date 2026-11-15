import { deriveAvenueBoxRows } from '../src/world/cityGeometry';
// @lab-runtime labTrafficState.test.ts#observes admitted hull rows through tier changes
import { Box3, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { deriveBlockBoxes, deriveCitySolidQuery, deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveCityAttachmentFamily } from '../src/world/cityGeometry';
import { AFFINE_STRIDE, packAffineY } from '../src/world/affine';
import { createTrafficFullBoxIndex } from './support/trafficFullBoxOracle';
import { CANYON_LOOP_LENGTH_M, CANYON_TABLE_PITCH_M, canyonHeading, warpCanyon } from '../src/render/canyonWarp';
import { deriveImpostorAttributes, impostorPosition, renderTrafficModel, WARP_ROW, STREAM_PATH_STEP_M, STREAM_VARIANTS, FORK_STREAM_COUNT, pathOfBakedRow } from '../src/render/trafficStreams';
import { TRAFFIC_APPEARANCE_PROFILES } from '../src/render/trafficAppearance';
import { certifyTrafficRoutes, createTrafficEscortClearance, deriveTrafficCorridorObstacles,
  trafficPathTableTube, trafficWarpTube, type TrafficRouteTube } from '../src/render/trafficBlockClearance';

const seeds = [424242, 0, 2147483647, 4294967295, 20240917] as const;
// Checkpoint23881cef: original physical populations include 962 dark greeble boxes.
const counts = [22112, 22203, 22571, 22570, 22415] as const;
function fullBoxes(seed: number): Box3[] {
  return deriveBlockBoxes(seed).map(b => new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ)));
}
function product(a: readonly number[], b: readonly number[]): [number, number] {
  const values = a.flatMap(x => b.map(y => x * y));
  return [Math.min(...values), Math.max(...values)];
}
/** A normal follows the short angle arc. Component extrema are the axis directions. */
function angleRange(first: number, last: number, cosine: boolean): [number, number] {
  while (last - first > Math.PI) last -= 2 * Math.PI;
  while (last - first < -Math.PI) last += 2 * Math.PI;
  const lo = Math.min(first, last), hi = Math.max(first, last), points = [lo, hi];
  for (let k = Math.ceil(lo / (Math.PI / 2)); k <= Math.floor(hi / (Math.PI / 2)); k++) points.push(k * Math.PI / 2);
  const values = points.map(cosine ? Math.cos : Math.sin);
  return [Math.min(...values), Math.max(...values)];
}
function requireContains(tube: TrafficRouteTube, expected: readonly number[]): void {
  const values = [tube.minX, tube.maxX, tube.minY, tube.maxY, tube.minZ, tube.maxZ];
  const roundoff = 128 * Number.EPSILON * Math.max(1, ...values.map(Math.abs), ...expected.map(Math.abs));
  for (let axis = 0; axis < 3; axis++) {
    if (values[axis * 2]! > expected[axis * 2]! + roundoff || values[axis * 2 + 1]! < expected[axis * 2 + 1]! - roundoff)
      throw new Error(`TRAFFIC_INTERVAL_OMITS_AXIS:${axis}`);
  }
}
function expanded(tube: TrafficRouteTube): Box3 {
  const r = tube.reachM + 1;
  return new Box3(new Vector3(tube.minX - r, tube.minY - r, tube.minZ - r), new Vector3(tube.maxX + r, tube.maxY + r, tube.maxZ + r));
}
function cube(point: { x: number; y: number; z: number }, reach: number): Box3 {
  return new Box3(new Vector3(point.x - reach, point.y - reach, point.z - reach), new Vector3(point.x + reach, point.y + reach, point.z + reach));
}

const URBAN_ROWS: Record<number, number> = { 424242: 15509, 0: 14873, 2147483647: 15621, 4294967295: 15807, 20240917: 15790 };

describe('complete source route certificate successor', () => {
  it.each(seeds)('retains every full owner and every touched index cell at seed %i', seed => {
    const actual = deriveTrafficCorridorObstacles(seed), source = deriveBlockBoxes(seed), index = actual.index;
    expect(source.length, 'block boxes population floor').toBeGreaterThan(0);
    const originalCount = counts[seeds.indexOf(seed)]!;
    const layout = presentCityLayout(deriveCityLayout(seed));
    const family = deriveCityAttachmentFamily(layout);
    const urbanRows = layout.boxes.length - deriveAvenueBoxRows(layout).length;
    expect(urbanRows, 'urban rows').toBe(URBAN_ROWS[seed]);
    expect(source.length - urbanRows, 'avenue rows').toBe(originalCount + family.parts.length);
    expect(source.slice(0, originalCount).every(row => row.sourceKind === 0 || row.sourceIndex < family.sourceStart)).toBe(true);
    const added = source.slice(originalCount, originalCount + family.parts.length);
    expect(added.map(row => row.sourceIndex)).toEqual(family.parts.map(part => part.sourceIndex));
    for (const [offset, row] of added.entries()) {
      const part = family.parts[offset]!;
      expect([row.id, row.sourceKind, row.sourceIndex]).toEqual([part.sourceIndex * 2 + 1, 1, part.sourceIndex]);
      const packed = new Float32Array(AFFINE_STRIDE);
      packAffineY(packed, 0, part.x, part.y, part.z, part.sx, part.sy, part.sz, part.headingRad);
      expect(row.matrix).toEqual(Array.from(packed));
    }
    expect(actual.components).toBe(source);
    expect(actual.componentCount).toBe(source.length);
    expect(actual.accounting).toEqual({ eligible: source.length });
    expect(actual.ownerIds).toEqual(source.map(b => b.id));
    expect(new Set(actual.ownerIds).size).toBe(source.length);
    expect(actual.ownerDigest).toMatch(/^[0-9a-f]{8}$/);
    expect(index.cellSizeM).toBe(256);
    let assignments = 0;
    for (const [id, box] of source.entries()) {
      for (let z = Math.floor((box.minZ - index.originZ) / index.cellSizeM); z <= Math.floor((box.maxZ - index.originZ) / index.cellSizeM); z++)
        for (let x = Math.floor((box.minX - index.originX) / index.cellSizeM); x <= Math.floor((box.maxX - index.originX) / index.cellSizeM); x++) {
          const cell = z * index.cellsX + x;
          expect(index.cellItems.subarray(index.cellStart[cell], index.cellStart[cell + 1]).includes(id), `missing owner ${seed}/${id}/${x}/${z}`).toBe(true);
          assignments++;
        }
    }
    expect(index.cellItems.length).toBe(assignments);
    expect(index.cellStart[index.cellStart.length - 1]).toBe(assignments);
    console.log(`FULL ROUTE OWNERS seed=${seed} owners=${source.length} cells=${index.cellsX * index.cellsZ} assignments=${assignments} digest=${actual.ownerDigest}`);
  }, 120000);

  it('bounds all packed row intervals from normal angle extrema and complete phase envelopes', () => {
    const model = renderTrafficModel(424242), { data, width } = model.table;
    let intervals = 0;
    for (let row = 0; row < WARP_ROW; row++) {
      const stream = model.streams[pathOfBakedRow(row)]!;
      const lateral = stream.widthM / 2 + stream.widthM / Math.max(1, stream.rows - 1) * .3 + 12 + 3;
      for (let interval = 0; interval + 1 < width; interval++) {
        const a = (WARP_ROW * width + interval) * 4, b = a + 4, pa = (row * width + interval) * 4, pb = pa + 4;
        const cos = angleRange(Math.atan2(data[a + 3]!, data[a + 2]!), Math.atan2(data[b + 3]!, data[b + 2]!), true);
        const sin = angleRange(Math.atan2(data[a + 3]!, data[a + 2]!), Math.atan2(data[b + 3]!, data[b + 2]!), false);
        const clamp = (x: number) => Math.max(-340, Math.min(340, x));
        const lat = [clamp(Math.min(data[pa]!, data[pb]!) - lateral), clamp(Math.max(data[pa]!, data[pb]!) + lateral)];
        const dx = product(lat, cos), dz = product(lat, sin);
        const expected = [Math.min(data[a]!, data[b]!) + dx[0], Math.max(data[a]!, data[b]!) + dx[1],
          Math.min(data[pa + 1]!, data[pb + 1]!) - 8, Math.max(data[pa + 1]!, data[pb + 1]!) + 8,
          Math.min(data[a + 1]!, data[b + 1]!) - dz[1], Math.max(data[a + 1]!, data[b + 1]!) - dz[0]];
        const tube = trafficPathTableTube(data, width, WARP_ROW, interval, [row], -lateral, lateral, -8, 8, 0, 'center-bound-audit', row);
        requireContains(tube, expected);
        if (interval === 0 && row === 0) expect(() => requireContains({ ...tube, maxX: expected[1]! - 1 }, expected)).toThrow('TRAFFIC_INTERVAL_OMITS_AXIS');
        intervals++;
      }
    }
    expect(intervals, 'packed row intervals count floor').toBeGreaterThan(0);
    expect(intervals).toBe(WARP_ROW * (width - 1));
    expect(WARP_ROW).toBe(FORK_STREAM_COUNT * STREAM_VARIANTS + 6);
    console.log(`FULL PACKED INTERVALS count=${intervals} rows=${WARP_ROW} step=${STREAM_PATH_STEP_M}`);
  });

  it('bounds every uploaded physical lamp Box3 and rejects the named patch-sphere control', () => {
    const attrs = deriveImpostorAttributes(424242, 19872), pose = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
    let corners = 0, controlExcess = -Infinity;
    for (let id = 0; id < attrs.count; id++) {
      impostorPosition(attrs, id, 15, pose);
      const packed = attrs.appearance[id]!, profile = TRAFFIC_APPEARANCE_PROFILES[Math.floor(packed)]!, scale = (packed - Math.floor(packed)) * 8;
      const origin = new Vector3(pose.x, pose.y, pose.z), forward = new Vector3(pose.dx, pose.dy, pose.dz).normalize();
      const right = new Vector3(0, 1, 0).cross(forward).normalize(), up = forward.clone().cross(right).normalize();
      expect([forward.length(), right.length(), up.length()]).toEqual(expect.arrayContaining([
        expect.closeTo(1, 12), expect.closeTo(1, 12), expect.closeTo(1, 12)]));
      const boundsRadius = Math.max(...[profile.front, profile.rear].map(lamp =>
        (Math.hypot(lamp.zM, lamp.yM) + (lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM / 2 + lamp.heightM / 2) * scale + .05));
      const patchRadius = Math.max(...[profile.front, profile.rear].map(lamp =>
        Math.hypot((lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM / 2,
          Math.abs(lamp.yM) + lamp.heightM / 2, Math.abs(lamp.zM) + .05) * scale));
      for (const lamp of [profile.front, profile.rear]) {
        const centre = origin.clone().addScaledVector(forward, lamp.zM * scale).addScaledVector(up, lamp.yM * scale);
        const hw = ((lamp.kind === 'pair' ? lamp.centreXM : 0) + lamp.widthM / 2) * scale, hh = lamp.heightM / 2 * scale;
        const extent = new Vector3(Math.abs(right.x) * hw + Math.abs(up.x) * hh + Math.abs(forward.x) * .05,
          Math.abs(right.y) * hw + Math.abs(up.y) * hh + Math.abs(forward.y) * .05,
          Math.abs(right.z) * hw + Math.abs(up.z) * hh + Math.abs(forward.z) * .05);
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const corner = centre.clone().add(new Vector3(sx * extent.x, sy * extent.y, sz * extent.z));
          const distance = corner.distanceTo(origin), roundoff = 128 * Number.EPSILON * Math.max(1, ...corner.toArray().map(Math.abs));
          expect(distance, `Native full Box3 corner ${id}`).toBeLessThanOrEqual(boundsRadius + roundoff);
          if (id === 14663) controlExcess = Math.max(controlExcess, distance - patchRadius - 1);
          corners++;
        }
      }
    }
    expect(corners, 'traffic native lamp corners count floor').toBeGreaterThan(0);
    expect(corners).toBe(317952);
    expect(controlExcess, 'The old patch sphere misses the current full lamp Box3').toBeGreaterThan(0);
    console.log(`FULL NATIVE LAMP BOXES cars=${attrs.count} corners=${corners} controlExcess=${controlExcess}`);
  });

  it('bounds valid intervals clamped wholly to either corridor edge', () => {
    const { data, width } = renderTrafficModel(424242).table;
    expect(width, 'traffic table width floor').toBeGreaterThan(0);
    const a = WARP_ROW * width * 4, b = a + 4;
    const cos = angleRange(Math.atan2(data[a + 3]!, data[a + 2]!), Math.atan2(data[b + 3]!, data[b + 2]!), true);
    const sin = angleRange(Math.atan2(data[a + 3]!, data[a + 2]!), Math.atan2(data[b + 3]!, data[b + 2]!), false);
    for (const offset of [-1000, 1000]) {
      const edge = offset < 0 ? -340 : 340, dx = product([edge], cos), dz = product([edge], sin);
      const expected = [Math.min(data[a]!, data[b]!) + dx[0], Math.max(data[a]!, data[b]!) + dx[1],
        Math.min(data[1]!, data[5]!), Math.max(data[1]!, data[5]!),
        Math.min(data[a + 1]!, data[b + 1]!) - dz[1], Math.max(data[a + 1]!, data[b + 1]!) - dz[0]];
      requireContains(trafficPathTableTube(data, width, WARP_ROW, 0, [0], offset, offset, 0, 0, 0, 'clamped-center-audit', 0), expected);
    }
  });

  it('bounds every actual carrier interval with all knot and angle extrema, including the seam', () => {
    const point = { x: 0, z: 0, heading: 0 };
    let intervals = 0;
    for (let start = 0; start < CANYON_LOOP_LENGTH_M; start += 8) {
      const end = start + 8, nodes = [start, end];
      for (let knot = Math.floor(start / CANYON_TABLE_PITCH_M) + 1; knot * CANYON_TABLE_PITCH_M < end; knot++) nodes.push(knot * CANYON_TABLE_PITCH_M);
      nodes.sort((a, b) => a - b);
      const xs: number[] = [], zs: number[] = [], cs: number[] = [], ss: number[] = [];
      for (let i = 0; i < nodes.length; i++) {
        warpCanyon(0, nodes[i]!, point); xs.push(point.x); zs.push(point.z);
        if (i + 1 < nodes.length) {
          cs.push(...angleRange(canyonHeading(nodes[i]!), canyonHeading(nodes[i + 1]!), true));
          ss.push(...angleRange(canyonHeading(nodes[i]!), canyonHeading(nodes[i + 1]!), false));
        }
      }
      const dx = product([-340, 340], [Math.min(...cs), Math.max(...cs)]), dz = product([-340, 340], [Math.min(...ss), Math.max(...ss)]);
      const expected = [Math.min(...xs) + dx[0], Math.max(...xs) + dx[1], 80, 3500, Math.min(...zs) - dz[1], Math.max(...zs) - dz[0]];
      requireContains(trafficWarpTube(start, end, -340, 340, 80, 3500, 0, 'center-carrier-audit', 0), expected);
      intervals++;
    }
    expect(intervals, 'actual carrier interval count floor').toBeGreaterThan(0);
    expect(intervals).toBe(1600);
    console.log(`FULL ACTUAL CARRIER intervals=${intervals} knots=4096 seam=12800`);
  });

  it('replays exact complete pairs and rejects a real component contact', () => {
    const obstacles = deriveTrafficCorridorObstacles(424242), boxes = fullBoxes(424242), index = createTrafficFullBoxIndex(boxes);
    expect(boxes.length, 'traffic full boxes count floor').toBeGreaterThan(0);
    const air = trafficWarpTube(0, 8, -10, 10, 1490, 1510, 12, 'oracle-air', 0);
    const certificate = certifyTrafficRoutes(obstacles, () => [air]);
    let visits = 0, pairs = 0;
    certificate.forEachTube((tube, candidatePairs) => {
      const bounds = expanded(tube), ids = index.query(bounds, 0);
      expect(candidatePairs).toBe(ids.length);
      for (const id of ids) expect(boxes[id]!.intersectsBox(bounds)).toBe(false);
      visits++; pairs += ids.length;
    });
    expect(visits).toBe(1);
    expect(certificate.tubeCount).toBe(visits);
    expect(certificate.candidatePairCount).toBe(pairs);
    expect(certificate.excludedPairCount).toBe(boxes.length - pairs);
    expect(certificate.overlapPairCount).toBe(0);
    const real = deriveBlockBoxes(424242)[3]!;
    const contact: TrafficRouteTube = { ...air, minX: real.minX, maxX: real.minX, minY: 200, maxY: 200,
      minZ: real.minZ, maxZ: real.minZ, reachM: 0, routeClass: 'actual-contact' };
    expect(() => certifyTrafficRoutes(obstacles, () => [contact])).toThrow(`SKYRIVER_TRAFFIC_ROUTE_BLOCKED:actual-contact:0:${real.id}`);
  }, 120000);

  it('places and sweeps a complete escort cube at the lawful rotated-corner anchor', () => {
    const anchor = { x: 3359.4136905670166, y: 200, z: -2935.427501678467 };
    expect(deriveCitySolidQuery(424242).gap(anchor.x, anchor.y, anchor.z)).toBeGreaterThan(14);
    const boxes = fullBoxes(424242), index = createTrafficFullBoxIndex(boxes), guard = createTrafficEscortClearance(424242);
    expect(boxes.length, 'traffic escort box count floor').toBeGreaterThan(0);
    let checks = 0;
    for (const reach of [.5, 12, 40.5]) {
      const from = guard.place(anchor.x, anchor.y, anchor.z, reach, { x: 0, y: 0, z: 0 });
      expect(new Vector3(from.x, from.y, from.z).distanceTo(new Vector3(anchor.x, anchor.y, anchor.z))).toBeLessThan(240);
      expect([from.x, from.y, from.z].map(Math.fround)).toEqual([from.x, from.y, from.z]);
      for (const id of index.query(cube(from, reach + 1), 0)) expect(boxes[id]!.intersectsBox(cube(from, reach + 1))).toBe(false);
      for (let frame = 0; frame < 30; frame++) {
        const goal = { x: anchor.x + 4.5 * (frame + 1), y: anchor.y, z: anchor.z };
        const next = guard.follow(from, goal, reach, 6, { x: 0, y: 0, z: 0 });
        const a = new Vector3(from.x, from.y, from.z), b = new Vector3(next.x, next.y, next.z), delta = b.clone().sub(a);
        const distance = delta.length(), swept = cube(from, reach + 1).union(cube(next, reach + 1));
        expect([next.x, next.y, next.z].map(Math.fround)).toEqual([next.x, next.y, next.z]);
        expect(distance).toBeLessThanOrEqual(6);
        for (const id of index.query(swept, 0)) {
          expect(boxes[id]!.intersectsBox(cube(next, reach + 1))).toBe(false);
          if (distance > 0) {
            const hit = new Ray(a, delta.clone().normalize()).intersectBox(boxes[id]!.clone().expandByScalar(reach + 1), new Vector3());
            expect(hit === null || a.distanceTo(hit) > distance, `escort cube sweep hits ${id}`).toBe(true);
          }
        }
        from.x = next.x; from.y = next.y; from.z = next.z; checks++;
      }
    }
    expect(checks).toBe(90);
  }, 120000);
  it('keeps rounded escort endpoints and complete sweeps clear at the measured car2 contact', () => {
    const boxes = fullBoxes(424242), index = createTrafficFullBoxIndex(boxes), guard = createTrafficEscortClearance(424242);
    expect(boxes.length, 'traffic escort box count floor').toBeGreaterThan(0);
    const reach = 5.907124, goal = { x: 978.154236, y: 1808.033203, z: 441.278015 };
    const control = { x: Math.fround(goal.x), y: Math.fround(goal.y), z: Math.fround(goal.z) };
    const componentIndex = deriveBlockBoxes(424242).findIndex(box => box.id === 6099);
    expect(componentIndex).toBeGreaterThanOrEqual(0);
    expect(boxes[componentIndex]!.intersectsBox(cube(control, reach + 1)), 'The measured rounded control lost its full-box contact').toBe(true);
    const from = guard.place(goal.x, goal.y + 16, goal.z, reach, { x: 0, y: 0, z: 0 });
    let checks = 0;
    for (const step of [6, 1 / 16, .001, 0]) for (let frame = 0; frame < 8; frame++) {
      const next = guard.follow(from, goal, reach, step, { x: 0, y: 0, z: 0 });
      expect([next.x, next.y, next.z].map(Math.fround)).toEqual([next.x, next.y, next.z]);
      const a = new Vector3(from.x, from.y, from.z), b = new Vector3(next.x, next.y, next.z), delta = b.clone().sub(a), distance = delta.length();
      expect(distance).toBeLessThanOrEqual(step);
      const swept = cube(from, reach + 1).union(cube(next, reach + 1));
      for (const id of index.query(swept, 0)) {
        expect(boxes[id]!.intersectsBox(cube(next, reach + 1))).toBe(false);
        if (distance > 0) {
          const hit = new Ray(a, delta.clone().normalize()).intersectBox(boxes[id]!.clone().expandByScalar(reach + 1), new Vector3());
          expect(hit === null || a.distanceTo(hit) > distance, `Rounded measured sweep hits ${id}`).toBe(true);
        }
      }
      Object.assign(from, next); checks++;
    }
    expect(checks).toBe(32);
  }, 120000);

});
