import { expect, it } from 'vitest';
import * as THREE from 'three';
import { LAMP_HOUSING, MAST_LENSES_GEOM } from './Floodlights';
import { MAST_LAMP_HEIGHT } from '../sim/setPieces';

it('puts every lamp lens at least 4 mm in front of its housing face, so they do not z-fight', () => {
  const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(1, 0, 0), LAMP_HOUSING.tilt);
  const position = MAST_LENSES_GEOM.getAttribute('position');
  // One plane (4 vertices) per housing, in build order: columns, then rows.
  const housings = LAMP_HOUSING.columns.flatMap((x) => LAMP_HOUSING.rows.map((y) => new THREE.Vector3(x, MAST_LAMP_HEIGHT + y, LAMP_HOUSING.z)));
  expect(position.count).toBe(housings.length * 4);
  const vertex = new THREE.Vector3();
  let nearest = Infinity;
  for (let index = 0; index < position.count; index += 1) {
    const faceCenter = housings[Math.floor(index / 4)]!.clone().addScaledVector(normal, LAMP_HOUSING.size[2] / 2);
    nearest = Math.min(nearest, vertex.fromBufferAttribute(position, index).sub(faceCenter).dot(normal));
  }
  expect(nearest).toBeGreaterThan(0.004);
});
