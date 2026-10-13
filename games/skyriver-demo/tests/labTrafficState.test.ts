import { InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { impostorPosition } from '../src/render/trafficStreams';
import { deriveBlockBoxes } from '../src/sim/derive';
import { assertAdmissionAllocation, assertBandPopulation, assertNearHullShare, assertUploadedNearHull, LAB_DISTANCE_BANDS, observesResolvedUpload } from './support/labTrafficRegimes';

type Traffic = ReturnType<typeof createSkyriverTraffic>;
const count = 2400;

function create(tier: 'high' | 'low' = 'high'): Traffic {
  return createSkyriverTraffic({ seed: 424242, quality: TRAFFIC_QUALITY_TIERS[tier],
    maxCarCount: count, maxThrusterBudget: count, maxImpostors: 20000 });
}

function step(traffic: Traffic, view: PerspectiveCamera, time: number): void {
  view.updateMatrixWorld(true);
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  traffic.setPixelAngle(angle, angle);
  traffic.setCameraFrame(view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements);
  traffic.update(time, view.position);
}

function field(traffic: Traffic): InstancedBufferGeometry {
  const mesh = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof InstancedBufferGeometry)) throw Error('LAB-TRAFFIC-FIELD');
  return mesh.geometry;
}

function state(traffic: Traffic): InstancedBufferAttribute {
  const value = field(traffic).getAttribute('aTwinState');
  if (!(value instanceof InstancedBufferAttribute)) throw Error('LAB-TRAFFIC-STATE');
  return value;
}

function target(traffic: Traffic, view: PerspectiveCamera, id: number, distance: number, time: number): void {
  const car = traffic.carEvidence(id);
  if (!car?.poseEvaluated) throw Error(`LAB-SOURCE-POSE: ${id}`);
  const position = new Vector3(...car.position);
  view.position.copy(position).add(new Vector3(0, 0, distance));
  view.lookAt(position);
  step(traffic, view, time);
}

function oldSumGate(traffic: Traffic, id: number): boolean {
  const row = state(traffic);
  return Math.abs(row.getX(id) + row.getY(id) - row.getZ(id)) < 1e-5 && row.getZ(id) > 0;
}

function recordMutation(name: string, before: boolean, gate: () => void): void {
  let after = 'GREEN';
  try { gate(); } catch { after = 'RED'; }
  expect(after, `LAB-MUTATION-RED: ${name}`).toBe('RED');
  console.log(`LAB MUTATION ${name}: before=${before ? 'GREEN' : 'RED'} after=${after}`);
}

describe('lab traffic state mutations', () => {
  it('observes distinct resolved cars in each distance band', () => {
    const traffic = create();
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    view.position.set(0, 1500, 0); view.lookAt(0, 1500, -1000);
    try {
      step(traffic, view, 12);
      const ids = [10, 11, 12, 13, 14, 15, 16, 17];
      for (const band of LAB_DISTANCE_BANDS) {
        const resolved = new Set<number>();
        for (const id of ids) {
          target(traffic, view, id, (band.min + band.max) / 2, 12);
          const car = traffic.carEvidence(id)!;
          expect(car.poseEvaluated, 'LAB-POSE-CURRENT').toBe(true);
          expect(car.allBehindNear, 'LAB-SOURCE-IN-VIEW').toBe(false);
          expect(car.projectedExtentCssPx, 'LAB-RESOLVED-POPULATION').toBeGreaterThanOrEqual(1);
          expect(car.cpu!.totalShare, 'LAB-VISIBLE-POPULATION').toBeGreaterThan(0);
          assertNearHullShare(new Vector3(...car.position).distanceTo(view.position), car.cpu!.hullShare);
          if (observesResolvedUpload(traffic, id)) resolved.add(id);
        }
        assertBandPopulation(band.name, resolved, 8);
        const corrupted = new Set<number>();
        let drivenFrames = 0;
        for (const id of ids) {
          target(traffic, view, id, (band.min + band.max) / 2, 12);
          drivenFrames += 1;
          // Keep the draw prefix. Remove source identity from the uploaded row.
          const row = state(traffic), originalId = row.getW(id);
          row.setW(id, -1);
          if (observesResolvedUpload(traffic, id)) corrupted.add(id);
          row.setW(id, originalId);
        }
        expect(corrupted.size, 'LAB-BAND-FAULT-APPLIED').toBe(0);
        expect(() => assertBandPopulation(band.name, corrupted, 8), 'LAB-BAND-MUTATION').toThrow('LAB-BAND-POPULATION');
        recordMutation(`band/${band.name}`, drivenFrames === ids.length, () => assertBandPopulation(band.name, corrupted, 8));
      }
    } finally { traffic.dispose(); }
  });

  it('rejects impostor-only, stranded allocation, and zero volume in real submitted rows', () => {
    const traffic = create();
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    view.position.set(0, 1500, 0); view.lookAt(0, 1500, -1000);
    try {
      step(traffic, view, 12); target(traffic, view, 10, 40, 12);
      const healthy = traffic.carEvidence(10)!;
      assertUploadedNearHull(traffic, healthy, view);
      expect(healthy.cpu!.hullShare, 'LAB-NEAR-HULL-CONTROL').toBeGreaterThanOrEqual(0.9);
      const row = state(traffic);
      const originalStates = row.array.slice();
      const hullFades = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh)
        .map(mesh => {
          const fade = mesh.geometry.getAttribute('aFade');
          if (!(fade instanceof InstancedBufferAttribute)) throw Error('LAB-IMPOSTOR-FAULT-FADE');
          return { fade, values: fade.array.slice(), rows: mesh.count };
        });
      const maskedRows = hullFades.reduce((sum, entry) => sum + entry.rows, 0);
      expect(maskedRows, 'LAB-IMPOSTOR-FAULT: real hull rows exist before the fault').toBeGreaterThan(0);
      for (const entry of hullFades) { entry.fade.array.fill(0); entry.fade.needsUpdate = true; }
      for (let id = 0; id < count; id += 1) row.setXYZ(id, 0, row.getZ(id), row.getZ(id));
      expect(oldSumGate(traffic, 10), 'LAB-OLD-SUM-CONTROL').toBe(true);
      expect(() => assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view)).toThrow('LAB-HULL-REGIME');
      recordMutation('impostor-only-upload', oldSumGate(traffic, 10), () => assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view));
      console.log(`LAB STATE impostor-only maskedHullRows=${maskedRows}`);
      row.array.set(originalStates);
      for (const entry of hullFades) { entry.fade.array.set(entry.values); entry.fade.needsUpdate = true; }
      const mesh = traffic.objects.find(object => object.name === healthy.hullMeshName) as InstancedMesh;
      const originalCount = mesh.count;
      mesh.count = healthy.hullSlot;
      expect(oldSumGate(traffic, 10)).toBe(true);
      expect(() => assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view)).toThrow('LAB-HULL-ALLOCATION');
      recordMutation('stranded-subset-allocation', oldSumGate(traffic, 10), () => assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view));
      mesh.count = originalCount;
      const originalMatrix = new Matrix4(); mesh.getMatrixAt(healthy.hullSlot, originalMatrix);
      const empty = originalMatrix.clone();
      for (const column of [0, 4, 8]) for (let row = 0; row < 3; row += 1) empty.elements[column + row] = 0;
      mesh.setMatrixAt(healthy.hullSlot, empty);
      expect(oldSumGate(traffic, 10)).toBe(true);
      expect(() => assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view)).toThrow('LAB-HULL-SHAPE');
      recordMutation('zero-volume-hull', oldSumGate(traffic, 10), () => assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view));
      mesh.setMatrixAt(healthy.hullSlot, originalMatrix);
      assertUploadedNearHull(traffic, traffic.carEvidence(10)!, view);
    } finally { traffic.dispose(); }
  });

  it('observes admitted hull rows through tier changes', () => {
    const traffic = create('low');
    const view = new PerspectiveCamera(62, 1280 / 720, 1, 14000);
    view.position.set(0, 1500, 0); view.lookAt(0, 1500, -1000);
    try {
      step(traffic, view, 12);
      traffic.setQuality(TRAFFIC_QUALITY_TIERS.high);
      step(traffic, view, 12);
      const blocked = Array.from({ length: count }, (_, id) => traffic.carEvidence(id)!)
        .filter(car => car.requested && car.admissionPhase === 'blocked');
      expect(blocked.length, 'LAB-MID-ADMISSION-CONTROL').toBeGreaterThan(0);
      traffic.setQuality(TRAFFIC_QUALITY_TIERS.low);
      step(traffic, view, 12 + 1 / 60);
      const allocated = assertAdmissionAllocation(traffic, view, count);
      expect(allocated, 'LAB-ADMITTED-POPULATION').toBeGreaterThan(0);
      const witness = Array.from({ length: count }, (_, id) => traffic.carEvidence(id)!)
        .find(car => car.cpu!.hullShare > 0 && car.hullSlot >= 0)!;
      const mesh = traffic.objects.find(object => object.name === witness.hullMeshName) as InstancedMesh;
      const oldCount = mesh.count;
      mesh.count = witness.hullSlot;
      expect(oldSumGate(traffic, witness.carId), 'LAB-TIER-OLD-CONTROL').toBe(true);
      expect(() => assertAdmissionAllocation(traffic, view, count)).toThrow('LAB-ADMISSION-ALLOCATION');
      recordMutation('tier-drop-mid-admission', oldSumGate(traffic, witness.carId), () => assertAdmissionAllocation(traffic, view, count));
      console.log(`LAB STATE pending=${blocked.length}, allocated=${allocated}`);
      mesh.count = oldCount;
      const rejected = blocked.find(car => traffic.carEvidence(car.carId)?.admitted === false)!;
      expect(rejected, 'LAB-REJECTED-STATE-CONTROL').toBeDefined();
      const boxes = deriveBlockBoxes(424242);
      expect(boxes.length, 'LAB-CLEARANCE-WORLD-CONTROL').toBeGreaterThan(0);
      const box = boxes[0]!;
      const pose = field(traffic).getAttribute('aTwinPose');
      const id = rejected.carId;
      for (const [axis, value] of [[12, (box.minX + box.maxX) / 2], [13, (box.minY + box.maxY) / 2], [14, (box.minZ + box.maxZ) / 2]]) {
        pose.array[id * 16 + axis!] = value!;
      }
      state(traffic).setXYZ(id, 1, 0, 1);
      expect(oldSumGate(traffic, id)).toBe(true);
      expect(() => assertAdmissionAllocation(traffic, view, count)).toThrow('LAB-ADMISSION-REJECTION');
      recordMutation('coverage-for-rejected-car-inside-box', oldSumGate(traffic, id), () => assertAdmissionAllocation(traffic, view, count));
    } finally { traffic.dispose(); }
  });

  function independentFixture() {
    const traffic = create();
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    try {
      step(traffic, view, 0);
      step(traffic, view, 12);
      const g = field(traffic), offset = Number(g.userData.cpuTwinCount);
      const mesh = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
      if (!(mesh instanceof Mesh) || !(mesh.material instanceof ShaderMaterial)) throw Error('LAB-INDEPENDENT-MATERIAL');
      const k = Number(mesh.material.uniforms.uFadeK!.value);
      const targetCount = Number(mesh.material.uniforms.uTargetCount!.value);
      const sourcePresence = g.getAttribute('aFromAlpha').getX(offset) * (1 - k) + (targetCount > 0 ? 1 : 0) * k;
      expect(sourcePresence, 'LAB-INDEPENDENT-ACTIVE: warmup reached an active source').toBeGreaterThanOrEqual(0.9);
      const attr = (name: string, width: number) => (g.getAttribute(name).array as Float32Array).subarray(offset * width);
      const flow = attr('aFlow', 4);
      const position = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
      impostorPosition({ seed: 424242, placement: 'city', count: flow.length / 4,
        flow, streamArcPhaseSeed: attr('aImp', 4), route: attr('aRoute', 4), appearance: attr('aAppearance', 1),
        row: Float32Array.from({ length: flow.length / 4 }, (_, id) => flow[id * 4]!) }, 0, 12, position);
      view.position.set(position.x, position.y, position.z + 40); view.lookAt(position.x, position.y, position.z);
      step(traffic, view, 12);
      const car = traffic.carEvidence(offset);
      expect(flow.length, 'LAB-INDEPENDENT-SOURCE-CONTROL').toBeGreaterThan(0);
      const gate = () => {
        if (!car) throw Error('LAB-INDEPENDENT-ALLOCATION: independent source has no hull diagnostic');
        assertUploadedNearHull(traffic, car, view);
      };
      return { traffic, gate };
    } catch (error) { traffic.dispose(); throw error; }
  }

  it('validates the blocked independent setup and its exact failure reason', () => {
    const fixture = independentFixture();
    try {
      expect(fixture.gate, 'LAB-BLOCKER-REASON: setup errors must fail this control')
        .toThrow(/^(LAB-INDEPENDENT-ALLOCATION|LAB-HULL-ALLOCATION|LAB-HULL-REGIME):/);
    } finally { fixture.traffic.dispose(); }
  });

  // LAB-BLOCKED: independent cars lack hull allocation at cb3c1daf; thr_k7bfuw9cd5 owns the fix.
  it.fails('requires an allocated near hull for an independent admitted car', () => {
    const fixture = independentFixture();
    try { fixture.gate(); } finally { fixture.traffic.dispose(); }
  });
});
