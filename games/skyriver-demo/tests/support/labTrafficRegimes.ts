import { InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import type { SkyriverTraffic, TrafficCarEvidence } from '../../src/render/trafficTypes';

export const LAB_DISTANCE_BANDS = [
  { name: 'hull', min: 0, max: 50, populationFloor: 1 },
  { name: 'hull-twin', min: 50, max: 300, populationFloor: 1 },
  { name: 'twin-impostor', min: 300, max: 1200, populationFloor: 1 },
  { name: 'takeover', min: 1200, max: 1500, populationFloor: 1 },
  { name: 'far', min: 1500, max: 3000, populationFloor: 1 },
] as const;

export function assertNearHullShare(distanceM: number, hull: number): void {
  const floor = distanceM < 50 ? 0.9 : distanceM < 250 ? 0.5 : 0;
  if (!Number.isFinite(hull) || hull < floor) {
    throw new Error(`LAB-HULL-REGIME: ${distanceM.toFixed(2)} m requires ${floor}; found ${hull}`);
  }
}

/** Check the submitted row as well as the diagnostic share. */
export function assertUploadedNearHull(traffic: SkyriverTraffic, car: TrafficCarEvidence, view: PerspectiveCamera): void {
  const distance = new Vector3(...car.position).distanceTo(view.position);
  assertNearHullShare(distance, car.cpu?.hullShare ?? 0);
  if (distance >= 250) return;
  const mesh = traffic.objects.find(object => object.name === car.hullMeshName);
  if (!(mesh instanceof InstancedMesh) || !mesh.visible || car.hullSlot < 0 || car.hullSlot >= mesh.count) {
    throw new Error(`LAB-HULL-ALLOCATION: car ${car.carId} has no submitted hull row`);
  }
  const fade = mesh.geometry.getAttribute('aFade');
  if (!fade || fade.getX(car.hullSlot) < (distance < 50 ? 0.9 : 0.5)) {
    throw new Error(`LAB-HULL-UPLOAD: car ${car.carId} has no opaque uploaded hull`);
  }
  const matrix = new Matrix4();
  mesh.getMatrixAt(car.hullSlot, matrix);
  const scale = new Vector3().setFromMatrixScale(matrix);
  mesh.geometry.computeBoundingBox();
  const size = mesh.geometry.boundingBox?.getSize(new Vector3());
  if (!size || Math.min(size.x * scale.x, size.y * scale.y, size.z * scale.z) <= 0.1) {
    throw new Error(`LAB-HULL-SHAPE: car ${car.carId} has no physical volume`);
  }
  if (new Vector3().setFromMatrixPosition(matrix).distanceTo(new Vector3(...car.position)) > 0.01) {
    throw new Error(`LAB-HULL-OWNER: car ${car.carId} has a different uploaded position`);
  }
}

export function assertBandPopulation(name: string, resolvedCarIds: ReadonlySet<number>, floor: number): void {
  if (!Number.isInteger(floor) || floor < 1 || resolvedCarIds.size < floor) {
    throw new Error(`LAB-BAND-POPULATION: ${name} requires ${floor} distinct resolved cars; found ${resolvedCarIds.size}`);
  }
}

export function observesResolvedUpload(traffic: SkyriverTraffic, id: number): boolean {
  const field = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
  if (!(field instanceof Mesh) || !field.visible || !(field.geometry instanceof InstancedBufferGeometry) || id >= field.geometry.instanceCount) return false;
  const state = field.geometry.getAttribute('aTwinState');
  const car = traffic.carEvidence(id);
  return !!state && state.getW(id) === id && state.getZ(id) > 0 && !!car?.poseEvaluated
    && !car.allBehindNear && car.projectedExtentCssPx >= 1;
}

export function assertAdmissionAllocation(traffic: SkyriverTraffic, view: PerspectiveCamera, count: number): number {
  let admitted = 0;
  let allocated = 0;
  for (let id = 0; id < count; id += 1) {
    const car = traffic.carEvidence(id);
    if (!car) continue;
    if (!car.admitted && (car.cpu?.hullShare ?? 0) > 0) {
      throw new Error(`LAB-ADMISSION-REJECTION: unadmitted car ${id} has submitted hull coverage`);
    }
    if (!car.admitted || !car.poseEvaluated) continue;
    admitted += 1;
    if ((car.cpu?.hullShare ?? 0) <= 0) continue;
    const mesh = traffic.objects.find(object => object.name === car.hullMeshName);
    if (!(mesh instanceof InstancedMesh) || car.hullSlot < 0 || car.hullSlot >= mesh.count || !mesh.visible) {
      throw new Error(`LAB-ADMISSION-ALLOCATION: admitted car ${id} has no submitted hull row`);
    }
    const fade = mesh.geometry.getAttribute('aFade');
    if (!fade || fade.getX(car.hullSlot) <= 0) throw new Error(`LAB-ADMISSION-FADE: admitted car ${id} is dark`);
    allocated += 1;
    assertUploadedNearHull(traffic, car, view);
  }
  if (admitted < 1 || allocated < 1) throw new Error('LAB-ADMISSION-POPULATION: no admitted hull population');
  return allocated;
}
