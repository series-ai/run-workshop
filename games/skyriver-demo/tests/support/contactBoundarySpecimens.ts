import * as THREE from 'three';
import { createInitialState, createSkyriverSimConfig, FLYER_COLLISION_RADIUS_M, SKYRIVER_FLIGHT_BOUNDS, type SkyriverState } from '../../src/sim/systems';
import { indexedDrawnBoxes, nearestDrawnBox, type WorldPoint } from './drawnMassOracle';

export const CONTACT_BOUNDARY_SEED = 424242;
export const boundaryQuantize = (value: number) => Math.round(value * 1e6) / 1e6;

export function boundaryState(start: WorldPoint, direction: THREE.Vector3, speed = 260): SkyriverState {
  const initial = createInitialState(createSkyriverSimConfig(CONTACT_BOUNDARY_SEED, 'freefly'));
  return { ...initial, flight: { ...initial.flight, x: boundaryQuantize(start.x), y: boundaryQuantize(start.y), z: boundaryQuantize(start.z),
    yaw: boundaryQuantize(Math.atan2(direction.x, direction.z) / (2 * Math.PI)),
    pitch: boundaryQuantize(Math.atan2(direction.y, Math.hypot(direction.x, direction.z)) / (2 * Math.PI)), speed } };
}

export function boundaryFaceSpecimen(kind: 'tower' | 'trim' = 'tower') {
  const boxes = indexedDrawnBoxes(CONTACT_BOUNDARY_SEED);
  for (const box of boxes.filter(box => box.sourceKind === kind && box.maxY - box.minY > 32 && (kind === 'trim' || box.crown !== undefined))) {
    for (const axis of [0, 2] as const) for (const sign of [-1, 1]) {
      const inverse = box.inverse.elements;
      const normal = new THREE.Vector3(inverse[axis]!, inverse[axis + 4]!, inverse[axis + 8]!).normalize().multiplyScalar(sign);
      const face = new THREE.Vector3(axis === 0 ? sign * 0.5 : 0, 0, axis === 2 ? sign * 0.5 : 0)
        .applyMatrix4(new THREE.Matrix4().fromArray(box.matrix));
      const start = face.clone().addScaledVector(normal, FLYER_COLLISION_RADIUS_M + 0.5);
      if (nearestDrawnBox(boxes, start).gapM < FLYER_COLLISION_RADIUS_M + 0.45) continue;
      return { box, face, normal, direction: normal.clone().negate() };
    }
  }
  throw new Error('UPLOADED_CONTACT_BOUNDARY_FACE_MISSING');
}

export function boundaryFaceById(id: number, airM: number) {
  const boxes = indexedDrawnBoxes(CONTACT_BOUNDARY_SEED), box = boxes.find(row => row.id === id);
  if (!box) throw new Error(`UPLOADED_CONTACT_COMPONENT_MISSING:${id}`);
  const y = Math.max(SKYRIVER_FLIGHT_BOUNDS.minY + 32, Math.min(700, box.maxY - 32));
  const localY = (y - box.matrix[13]!) / box.matrix[5]!;
  for (const axis of [0, 2] as const) for (const sign of [-1, 1]) {
    const inverse = box.inverse.elements;
    const normal = new THREE.Vector3(inverse[axis]!, inverse[axis + 4]!, inverse[axis + 8]!).normalize().multiplyScalar(sign);
    for (const across of [0, -0.2, 0.2]) {
      const face = new THREE.Vector3(axis === 0 ? sign * 0.5 : across, localY, axis === 2 ? sign * 0.5 : across)
        .applyMatrix4(new THREE.Matrix4().fromArray(box.matrix));
      const direction = normal.clone().negate(), state = boundaryState(face.clone().addScaledVector(normal, 14 + airM), direction);
      const clearanceM = nearestDrawnBox(boxes, state.flight).gapM - 14;
      if (clearanceM > 0 && clearanceM < 2e-6) return { box, face, normal, direction, state, clearanceM };
    }
  }
  throw new Error(`UPLOADED_LAWFUL_CLOSE_FACE_MISSING:${id}:${airM}`);
}
