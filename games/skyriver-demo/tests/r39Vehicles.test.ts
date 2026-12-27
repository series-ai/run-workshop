import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { BufferGeometry, Color, InstancedBufferGeometry, InstancedMesh, Frustum, Matrix4, Mesh, PerspectiveCamera, Ray, Sphere, Vector3 } from 'three';
import { deriveTrafficParams } from '../src/sim/derive';
import { carTrafficPlan, createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { createSkyriverShuttle, SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_WING_TIPS_LOCAL, SHUTTLE_WAKE_SAMPLE_COUNT } from '../src/render/shuttle';
import { TRAFFIC_APPEARANCE_PROFILES, trafficRenderProfile, unpackTrafficAppearance } from '../src/render/trafficAppearance';
import { deriveImpostorAttributes, impostorFlow, newImpostorFlowReport, STREAMS } from '../src/render/trafficStreams';

import { VEHICLE_PART, VEHICLE_TEMPLATES, vehicleDefinition } from '../src/render/vehicles/vehicleCatalog';
import fleetGeometry from './fixtures/fleet-vehicle-geometry.json';
import fleetMeshes from './fixtures/fleet-vehicle-meshes.json';

const names = ['cab', 'interceptor', 'commuter', 'van', 'bus', 'flatbed'] as const;
const traffic = createSkyriverTraffic({ seed: 424242, quality: TRAFFIC_QUALITY_TIERS.high, maxImpostors: 20000 });
const shuttle = createSkyriverShuttle();
afterAll(() => {
  traffic.dispose();
  shuttle.dispose();
});
function geometry(name: string): BufferGeometry {
  const object = [...traffic.objects, ...shuttle.objects].find((o) => o.name === name);
  if (!(object instanceof Mesh)) throw new Error('R39_REAL_MESH_MISSING:' + name);
  return object.geometry;
}
function triangles(g: BufferGeometry) {
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    c = g.getAttribute('color'),
    index = g.index;
  return Array.from({ length: (index?.count ?? p.count) / 3 }, (_, t) => {
    const ids = [0, 1, 2].map((k) => index ? index.getX(t * 3 + k) : t * 3 + k);
    const points = ids.map((i) => new Vector3().fromBufferAttribute(p, i));
    const color = ids.map((i) => [c.getX(i), c.getY(i), c.getZ(i)]);
    const normal = new Vector3().fromBufferAttribute(n, ids[0]!);
    const part = g.getAttribute('aPart').getX(ids[0]!);
    const area = points[1]!.clone().sub(points[0]!).cross(points[2]!.clone().sub(points[0]!)).length() * 0.5;
    return { ids, points, color, normal, area, part };
  });
}
function bodyHit(g: BufferGeometry, ray: Ray, frontOnly = false, omitGlass = false, onlyPart?: number): number | undefined {
  const point = new Vector3();
  let distance = Infinity;
  for (const face of triangles(g)) {
    if (face.color.some((rgb) => Math.max(...rgb) > 0.9) || (omitGlass && face.part === VEHICLE_PART.glass) || (onlyPart !== undefined && face.part !== onlyPart)) continue;
    if (ray.intersectTriangle(face.points[0]!, face.points[1]!, face.points[2]!, frontOnly, point)) {
      distance = Math.min(distance, ray.origin.distanceTo(point));
    }
  }
  return Number.isFinite(distance) ? distance : undefined;
}

describe('R39 independent physical vehicle output', () => {
  it.each(names)('%s keeps formed panels and authored paint, dark trim, and metal', (name) => {
    const faces = triangles(geometry('skyriver.traffic.' + name)).filter((face) => face.color.every((rgb) => Math.max(...rgb) < 0.9));
    const area = faces.reduce((sum, face) => sum + face.area, 0);
    const canted = faces
      .filter((face) => face.normal.toArray().filter((v) => Math.abs(v) > 0.35 && Math.abs(v) < 0.94).length >= 2)
      .reduce((sum, face) => sum + face.area, 0);
    // Upright cargo and bus bodies keep more vertical area than passenger wedges.
    // The complete frozen mesh below also pins these approved role silhouettes.
    const minimum = { cab: .12, interceptor: .12, commuter: .12, van: .06, bus: .02, flatbed: .06 }[name];
    expect(canted / area).toBeGreaterThan(minimum);
    const paintHex = { cab: '#d49b35', interceptor: '#bc1f5a', commuter: '#1f2f5a', van: '#d98a3a', bus: '#2a5a3a', flatbed: '#2b3447' }[name];
    for (const [part, hex] of [
      [VEHICLE_PART.body, paintHex], [VEHICLE_PART.recess, '#16202c'], [VEHICLE_PART.metal, '#6a717c'],
      [VEHICLE_PART.glass, '#172236'], [VEHICLE_PART.cowl, '#1e2026'],
    ] as const) {
      const materialFaces = faces.filter(face => face.part === part), expected = new Color(hex).toArray();
      if (part !== VEHICLE_PART.cowl) expect(materialFaces.length).toBeGreaterThan(5);
      for (const face of materialFaces) {
        const shade = .70 + .18 * Math.max(0, face.normal.y) + .08 * Math.max(0, face.normal.z);
        for (const rgb of face.color) for (let component = 0; component < 3; component++) {
          expect(rgb[component]).toBeCloseTo(expected[component]! * shade, 7);
        }
      }
    }
  });

  it.each(names)('%s uses valid faces within the 800 triangle cap', (name) => {
    const g = geometry('skyriver.traffic.' + name),
      p = g.getAttribute('position');
    const frozen = fleetGeometry[names.indexOf(name)]!;
    expect(p.count).toBe(frozen.vertices);
    expect(g.index !== null).toBe(frozen.indexed);
    for (const [attribute, expected] of Object.entries(frozen.attributes)) {
      // The paint test checks the current colors. This record holds the original mesh.
      if (attribute === 'color') continue;
      const a = g.getAttribute(attribute), bytes = Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength);
      expect({ itemSize: a.itemSize, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }).toEqual(expected);
    }
    expect((g.index?.count ?? p.count) / 3).toBeLessThanOrEqual(800);
    expect((g.index?.count ?? p.count) / 3).toBeGreaterThan(300);
    for (const face of triangles(g)) {
      expect(face.area).toBeGreaterThan(1e-8);
      const cross = face.points[1]!.clone().sub(face.points[0]!).cross(face.points[2]!.clone().sub(face.points[0]!)).normalize();
      expect(cross.dot(face.normal)).toBeGreaterThan(0.9999);
      for (const id of face.ids) expect(id).toBeLessThan(p.count);
    }
  });

  it.each(names)('%s assigns the pane flag only to dark framed glazing faces', (name) => {
    const g = geometry('skyriver.traffic.' + name), panes = g.getAttribute('aGlass');
    expect(panes.count).toBe(g.getAttribute('position').count);
    expect(Array.from(panes.array).filter(v => v === 1).length).toBeGreaterThan(12);
    for (const face of triangles(g)) {
      const flags = face.ids.map(id => panes.getX(id));
      expect(flags.every(v => v === 0 || v === 1)).toBe(true);
      expect(new Set(flags).size).toBe(1);
      if (flags[0] === 1) expect(face.color.every(rgb => Math.max(...rgb) < 0.1 && rgb[2]! > rgb[1]! && rgb[1]! > rgb[0]!)).toBe(true);
      if (face.color.some(rgb => Math.max(...rgb) > 0.9)) expect(flags[0]).toBe(0);
    }
  });

  it.each(names)('%s has dark glazing with a complete physical frame and backing', (name) => {
    const g = geometry('skyriver.traffic.' + name), definition = vehicleDefinition(name);
    const panes = triangles(g).filter(face => face.part === VEHICLE_PART.glass);
    expect(panes.length).toBeGreaterThanOrEqual(12);
    for (const pane of panes) {
      expect(pane.color.every(rgb => rgb[2]! > rgb[1]! && rgb[1]! > rgb[0]!)).toBe(true);
      const centre = pane.points.reduce((sum, p) => sum.addScaledVector(p, 1 / 3), new Vector3());
      // Inset the edge probes to avoid an ambiguous Float32 triangle boundary.
      for (const point of [...pane.points.map(point => point.clone().lerp(centre, .001)), centre]) {
        const standOff = .08 * definition.placement.scale;
        const ray = new Ray(point.clone().addScaledVector(pane.normal, standOff), pane.normal.clone().negate());
        expect(bodyHit(g, ray)).toBeCloseTo(standOff, 5);
        const backing = bodyHit(g, ray, false, true);
        expect(backing).toBeDefined();
        expect(backing!).toBeGreaterThan(standOff);
        expect(backing!).toBeLessThan(standOff + .04 * definition.placement.scale);
      }
    }
  });

  it.each(names)('%s supports every physical lamp corner on its body', (name) => {
    const type = names.indexOf(name),
      g = geometry('skyriver.traffic.' + name),
      profile = TRAFFIC_APPEARANCE_PROFILES[type]!;
    for (const [lamp, end] of [
      [profile.front, 1],
      [profile.rear, -1],
    ] as const) {
      for (const x of lamp.kind === 'pair' ? [-lamp.centreXM, lamp.centreXM] : [0]) {
        for (const sx of [-0.499, 0, 0.499])
          for (const sy of [-0.499, 0, 0.499]) {
            const point = new Vector3(x + sx * lamp.widthM, lamp.yM + sy * lamp.heightM, lamp.zM + end * 0.02);
            const distance = bodyHit(g, new Ray(point, new Vector3(0, 0, -end)));
            expect(distance, `${name} ${end} ${sx} ${sy}`).toBeDefined();
            expect(distance!).toBeGreaterThanOrEqual(0.02 - 1e-5);
            expect(distance!).toBeLessThan(0.2);
          }
      }
    }
  });

  it.each(names)('%s places both side and front control panels at their effect roots', (name) => {
    const g = geometry('skyriver.traffic.' + name), { anchors, placement } = vehicleDefinition(name);
    for (const [roots, direction] of [[anchors.sideRoots, 'side'], [anchors.frontRoots, 'front']] as const) {
      for (const root of roots) {
        const normal = direction === 'side' ? new Vector3(Math.sign(root[0]), 0, 0) : new Vector3(0, 0, 1);
        const standOff = .08 * placement.scale;
        const origin = new Vector3(...root).addScaledVector(normal, standOff);
        const ray = new Ray(origin, normal.clone().negate());
        expect(bodyHit(g, ray, false, false, VEHICLE_PART.recess)).toBeCloseTo(standOff, 5);
        expect(Math.abs(bodyHit(g, ray)! - standOff)).toBeLessThan(.001);
      }
    }
  });

  it.each(names)('%s has an open annular engine mouth and real inner wall depth', (name) => {
    const g = geometry('skyriver.traffic.' + name), definition = vehicleDefinition(name);
    const radius = VEHICLE_TEMPLATES[definition.template].engineRadius * definition.placement.scale;
    for (const root of definition.anchors.rearRoots) {
      const standOff = .08 * definition.placement.scale;
      for (const side of [-1, 1]) {
        const rim = new Vector3(root[0] + side * radius * .85, root[1], root[2] - standOff);
        expect(bodyHit(g, new Ray(rim, new Vector3(0, 0, 1)))).toBeCloseTo(standOff, 5);
        const inner = new Vector3(root[0] + side * radius * .5, root[1], root[2] - standOff);
        const depth = bodyHit(g, new Ray(inner, new Vector3(0, 0, 1)));
        expect(depth).toBeDefined();
        expect(depth!).toBeGreaterThan(standOff + .04 * definition.placement.scale);
        expect(depth!).toBeLessThan(standOff + .23 * definition.placement.scale);
      }
    }
  });

  it('closes every bus window backing at its body and roof edges', () => {
    const g = geometry('skyriver.traffic.bus'), scale = vehicleDefinition('bus').placement.scale;
    const panes = triangles(g).filter(face => face.part === VEHICLE_PART.glass && Math.abs(face.normal.x) > .9);
    expect(panes).toHaveLength(24);
    for (const pane of panes) for (const point of pane.points) {
      const standOff = .08 * scale;
      const hit = bodyHit(g, new Ray(point.clone().addScaledVector(pane.normal, standOff), pane.normal.clone().negate()), true, true);
      expect(hit).toBeDefined();
      expect(hit!).toBeGreaterThan(standOff);
      expect(hit!).toBeLessThan(standOff + .04 * scale);
    }
  });

  it('closes the bus belt and roof side joints from both outside directions', () => {
    const definition = vehicleDefinition('bus'), c = VEHICLE_TEMPLATES.bus.cabin, g = geometry('skyriver.traffic.bus');
    const { scale, offset } = definition.placement;
    for (const side of [-1, 1]) for (const z of [-8.8, -6, -3, 0, 3, 6, 8.4]) {
      for (const y of [c.baseY - .02, c.baseY + .02, c.roofY - .02]) {
        const outside = (definition.sourceBounds.max[0] + .08) * scale;
        const origin = new Vector3(side * outside, y * scale + offset[1], z * scale + offset[2]);
        const hit = bodyHit(g, new Ray(origin, new Vector3(-side, 0, 0)), true);
        expect(hit, `side${side} z${z} y${y}`).toBeDefined();
        expect(hit!).toBeGreaterThan(0);
        expect(hit!).toBeLessThan(outside);
      }
    }
  });

  it('keeps both bus cabin roof triangles visible from above', () => {
    const g = geometry('skyriver.traffic.bus'), definition = vehicleDefinition('bus');
    const roofY = VEHICLE_TEMPLATES.bus.cabin.roofY * definition.placement.scale + definition.placement.offset[1];
    const roof = triangles(g).filter(face => face.part === VEHICLE_PART.body && face.normal.y > .999 && face.points.every(p => Math.abs(p.y - roofY) < 1e-5));
    expect(roof).toHaveLength(2);
    for (const face of roof) {
      const target = face.points.reduce((sum, p) => sum.addScaledVector(p, 1 / 3), new Vector3());
      const outside = new Vector3(0, .08 * definition.placement.scale, 0);
      expect(bodyHit(g, new Ray(target.clone().add(outside), outside.clone().normalize().negate()), true)).toBeCloseTo(outside.length(), 5);
    }
  });

  it('closes the bus front glazing and roof lip with real surfaces', () => {
    const g = geometry('skyriver.traffic.bus'), definition = vehicleDefinition('bus'), c = VEHICLE_TEMPLATES.bus.cabin;
    const { scale, offset } = definition.placement;
    for (const u of [-.9, -.45, 0, .45, .9]) for (const v of [.05, .35, .65, .95]) {
      const width = c.baseW + (c.roofW - c.baseW) * v;
      const target = new Vector3(width * u * scale, (c.baseY + (c.roofY - c.baseY) * v) * scale + offset[1],
        (c.frontBase + (c.frontRoof - c.frontBase) * v) * scale + offset[2]);
      const standOff = .2 * scale;
      const hit = bodyHit(g, new Ray(target.add(new Vector3(0, 0, standOff)), new Vector3(0, 0, -1)));
      expect(hit).toBeDefined();
      expect(hit!).toBeGreaterThan(.14 * scale);
      expect(hit!).toBeLessThanOrEqual(standOff + 1e-5);
    }
  });

  it('keeps six true instance batches and eight traffic draws', () => {
    expect(TRAFFIC_APPEARANCE_PROFILES.map((profile) => profile.name)).toEqual(names);
    expect(traffic.objects.filter((o) => o instanceof InstancedMesh)).toHaveLength(6);
    expect(traffic.objects).toHaveLength(8);
    expect(traffic.stats().drawCalls).toBe(8);
  });

  it('uses the required primary, variant, and freight routes for all simulation classes', () => {
    expect([0, 1, 2].map((a) => trafficRenderProfile(a, false, false))).toEqual([0, 1, 2]);
    expect([0, 1, 2].map((a) => trafficRenderProfile(a, true, false))).toEqual([3, 2, 4]);
    for (const a of [0, 1, 2]) for (const variant of [false, true]) expect(trafficRenderProfile(a, variant, true)).toBe(5);
  });

  it.each([0, 424242, 2147483647, 4294967295])('routes every logical CPU car and allocates the exact visible hull and lamp partition for seed %i', (seed) => {
    const params = deriveTrafficParams(seed, 2400);
    for (const mode of ['view-frame', 'sphere-compatibility'] as const) {
      const actual = createSkyriverTraffic({ seed, quality: TRAFFIC_QUALITY_TIERS.high, maxImpostors: 0 });
      const camera = new PerspectiveCamera(62, 1280 / 720, 1, 14000);
      camera.position.set(0, 1500, 0); camera.lookAt(0, 1500, -1000); camera.updateMatrixWorld(true);
      const cssAngle = mode === 'view-frame' ? 2 / (camera.projectionMatrix.elements[5]! * 720) : 0.0012;
      try {
        actual.setAnchor(0, 1500, 0, 0, 160, 0, 0);
        if (mode === 'view-frame') {
          actual.setPixelAngle(cssAngle, cssAngle);
          actual.setCameraFrame(camera.matrixWorldInverse.elements, camera.near, camera.projectionMatrix.elements);
        }
        actual.update(12, camera.position);
        const streak = actual.objects.find(object => object.name === 'skyriver.traffic.streaks');
        if (!(streak instanceof Mesh) || !(streak.geometry instanceof InstancedBufferGeometry)) throw Error('R39_NATIVE_STREAK_REQUIRED');
        const lod = streak.geometry.getAttribute('aCarLod'), shape = streak.geometry.getAttribute('aCarShape');
        const position = streak.geometry.getAttribute('aCarPos'), lampFade = streak.geometry.getAttribute('aCarFade');
        const lampSlots = new Map<number, number>();
        for (let slot = 0; slot < streak.geometry.instanceCount; slot += 1) {
          const id = lod.getZ(slot); expect(lampSlots.has(id)).toBe(false); lampSlots.set(id, slot);
        }
        const hulls = actual.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
        const nativeCount = hulls.reduce((sum, mesh) => sum + mesh.count, 0);
        const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        let culledCount = 0;
        const ownedSlots = new Set<string>(), expectedLampIds = new Set<number>();
        const smooth = (start: number, end: number, value: number) => {
          const x = Math.max(0, Math.min(1, (value - start) / (end - start))); return x * x * (3 - 2 * x);
        };
        for (let id = 0; id < 2400; id += 1) {
          const owner = actual.carEvidence(id); if (!owner) throw Error('R39_NATIVE_ID_EVIDENCE_REQUIRED');
          expect(owner.carId).toBe(id); expect(owner.admitted).toBe(true); expect(owner.requested).toBe(true);
          const type = owner.profileIndex;
          const mesh = hulls.find(hull => hull.name === 'skyriver.traffic.' + names[type]);
          if (!mesh) throw Error('R39_LOGICAL_PROFILE_MISSING');
          expect(owner.poseEvaluated).toBe(true);
          if (!owner.prospectiveHullMatrix) throw Error('R39_PROSPECTIVE_MATRIX_MISSING');
          if (owner.drawn) {
            expect(owner.hullMeshName).toBe(mesh.name);
            expect(owner.hullSlot).toBeGreaterThanOrEqual(0); expect(owner.hullSlot).toBeLessThan(mesh.count);
            const key = mesh.name + ':' + owner.hullSlot; expect(ownedSlots.has(key)).toBe(false); ownedSlots.add(key);
          } else {
            expect(owner.hullMeshName).toBeNull(); expect(owner.hullSlot).toBe(-1); expect(owner.streakSlot).toBe(-1);
            culledCount += 1;
          }
          expect(type).toBeGreaterThanOrEqual(0); expect(owner.profileIndex).toBe(type);
          const role: { role: import('../src/render/traffic').CarRole; stream: number } = { role: 'free', stream: 255 };
          carTrafficPlan(seed, id, role);
          if (role.role === 'stream' && STREAMS[role.stream]![5]! <= 70) expect(type).toBe(5);
          else expect([[0, 3], [1, 2], [2, 4]][params.archetype[id]!]!).toContain(type);
          const matrix = new Matrix4().fromArray(owner.prospectiveHullMatrix);
          if (owner.drawn) expect(Array.from(mesh.instanceMatrix.array.slice(owner.hullSlot * 16, owner.hullSlot * 16 + 16))).toEqual(owner.prospectiveHullMatrix);
          const center = new Vector3().setFromMatrixPosition(matrix), distance = center.distanceTo(camera.position);
          mesh.geometry.computeBoundingBox(); const box = mesh.geometry.boundingBox;
          if (!box) throw Error('R39_NATIVE_BODY_BOUNDS_REQUIRED');
          const points = [];
          for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
            points.push(new Vector3(x, y, z).applyMatrix4(matrix));
          }
          const depths = points.map(point => point.clone().applyMatrix4(camera.matrixWorldInverse).z);
          const behind = mode === 'view-frame' && depths.every(z => z > -camera.near);
          const crossing = mode === 'view-frame' && !behind && depths.some(z => z > -camera.near);
          const projected = points.map(point => point.clone().project(camera));
          const scale = Math.hypot(matrix.elements[0]!, matrix.elements[1]!, matrix.elements[2]!);
          const extent = mode === 'sphere-compatibility' ? box.getSize(new Vector3()).length() * scale / (distance * cssAngle)
            : behind ? 0 : crossing ? 6 : Math.max(
              (Math.max(...projected.map(point => point.x)) - Math.min(...projected.map(point => point.x))) * 640,
              (Math.max(...projected.map(point => point.y)) - Math.min(...projected.map(point => point.y))) * 360);
          const outside = mode === 'view-frame'
            ? !frustum.intersectsSphere(new Sphere(center, owner.envelopeRadiusM))
            : false;
          const expected = behind || outside ? 0 : smooth(0.125, 0.5, extent) * (1 - smooth(1080, 1300, distance));
          expect(owner.prospectiveVisibility).toBeCloseTo(expected, 5);
          if (mode === 'view-frame') expect(owner.envelopeOutside).toBe(outside);
          const mustDraw = expected > 0 && !outside;
          expect(owner.drawn).toBe(mustDraw);
          const slot = lampSlots.get(id);
          if (mustDraw) {
            expect(mesh.geometry.getAttribute('aFade').getX(owner.hullSlot)).toBeCloseTo(expected, 5);
            expectedLampIds.add(id); expect(slot).toBeDefined();
          } else { expect(owner.visibility).toBe(0); expect(slot).toBeUndefined(); }
          if (slot !== undefined) {
            expect(shape.getX(slot)).toBe(type); expect(lod.getX(slot)).toBe(1); expect(lod.getY(slot)).toBe(0);
            expect(lampFade.getX(slot)).toBeCloseTo(expected, 5);
            expect(Math.abs(scale - lampFade.getY(slot))).toBeLessThanOrEqual(1e-5);
            expect(new Vector3(position.getX(slot), position.getY(slot), position.getZ(slot)).distanceTo(center)).toBeLessThan(1e-4);
          }
        }
        expect(ownedSlots.size).toBe(nativeCount);
        expect(nativeCount + culledCount).toBe(2400);
        expect(new Set(lampSlots.keys())).toEqual(expectedLampIds);
        expect(lampSlots.size + (2400 - expectedLampIds.size)).toBe(2400);
      } finally { actual.dispose(); }
    }
  });

  it.each([0, 424242, 2147483647, 4294967295])('keeps every far freight car in flatbed with unchanged route data for seed %i', (seed) => {
    const attrs = deriveImpostorAttributes(seed, 20000),
      flow = newImpostorFlowReport();
    for (let car = 0; car < 20000; car += 1) {
      const type = unpackTrafficAppearance(attrs.appearance[car]!).type;
      impostorFlow(attrs, car, 0, flow);
      expect(TRAFFIC_APPEARANCE_PROFILES[type]).toBeDefined();
      if (flow.kind === 'freight') expect(type).toBe(5);
    }
  });

  it('keeps the approved player body, separate effect anchors, and stacked rear strips', () => {
    const g = geometry('skyriver.shuttle.hull'), frozen = fleetMeshes.find(mesh => mesh.name === 'skyriver.shuttle.hull')!;
    g.computeBoundingBox();
    expect([...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()]).toEqual(frozen.bounds);
    expect(g.getAttribute('position').count).toBe(frozen.vertices);
    expect((g.index?.count ?? g.getAttribute('position').count) / 3).toBe(frozen.triangles);
    expect(frozen.triangles).toBeLessThanOrEqual(3602);
    expect(g.index !== null).toBe(frozen.indexed);
    expect(SHUTTLE_WAKE_SAMPLE_COUNT).toBe(32);
    expect(SHUTTLE_NOZZLE_ROOTS_LOCAL).toEqual(vehicleDefinition('player').anchors.rearRoots);
    expect(SHUTTLE_WING_TIPS_LOCAL).toEqual(vehicleDefinition('player').anchors.wingTips);
    for (let i = 0; i < 2; i++) expect(new Vector3(...SHUTTLE_NOZZLE_ROOTS_LOCAL[i]!).distanceTo(new Vector3(...SHUTTLE_WING_TIPS_LOCAL[i]!))).toBeGreaterThan(1);
    const lamps = triangles(g).filter(face => face.part === VEHICLE_PART.lamp);
    expect(lamps).toHaveLength(6);
    expect(new Set(lamps.flatMap(face => face.points.map(point => point.y))).size).toBe(6);
  });

  it('gives player fins volume and keeps neutral glass behind its upper frame', () => {
    const g = geometry('skyriver.shuttle.hull'),
      faces = triangles(g),
      glass = g.getAttribute('aGlass');
    const fins = faces.filter((face) => face.points.some((p) => Math.abs(p.x) > 3.8));
    expect(fins.length).toBeGreaterThanOrEqual(16);
    expect(fins.some((face) => Math.abs(face.normal.y) < 0.7)).toBe(true);
    const pane = faces.find((face) => face.ids.every((i) => glass.getX(i) === 1) && face.normal.y > 0.8);
    expect(pane).toBeDefined();
    const glassHeight = Math.max(
      ...Array.from({ length: glass.count }, (_, i) => (glass.getX(i) === 1 ? g.getAttribute('position').getY(i) : -Infinity)),
    );
    expect(g.boundingBox!.max.y - glassHeight).toBeGreaterThan(0.03);
  });
});
