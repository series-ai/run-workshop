import { makeEmptyVoxelField, stampBox } from 'voxel-kit';
import { FLOOR_Y, VOXEL_SIZE } from './constants';
import { IDENTITY_QUAT, type Vec3 } from './math';
import { addPhysicsBodies, makePhysicsBody, removePhysicsBodies, type OpenYardPhysicsWorld } from './physics';
import type { Spawn } from './presets';
import { PROP_COLOR } from './props';
import type { YardBody } from './state';

const TOWER_LABEL = 'Load Test Tower';
const LOAD_LABEL = 'Load Test Weight';
const TOWER_HEIGHT = 40;
const TOWER_CENTER = [-16, 0] as const;

export function loadTestSpawns(): Spawn[] {
  const dims = { x: 24, y: TOWER_HEIGHT, z: 20 };
  const voxels = makeEmptyVoxelField(dims);
  const stamp = (x: number, y: number, z: number, xx: number, yy: number, zz: number, color: number) =>
    stampBox(voxels, dims, { x, y, z }, { x: xx, y: yy, z: zz }, color);
  const { metal, orange, mustard, teal, ink } = PROP_COLOR;
  stamp(0, 36, 0, 23, 39, 19, metal);
  for (const [x, mark] of [[2, orange], [18, teal]] as const) {
    stamp(x, 0, 1, x + 3, 9, 4, metal);
    stamp(x + 1, 9, 2, x + 2, 14, 3, mark);
    stamp(x, 14, 1, x + 3, 35, 4, metal);
  }
  stamp(10, 0, 15, 13, 9, 18, metal);
  stamp(11, 9, 16, 12, 14, 17, mustard);
  stamp(10, 14, 15, 13, 35, 18, metal);
  const tower: YardBody = {
    id: 'destructible-tower', label: TOWER_LABEL, material: 'steel', dims, voxels,
    motion: 'dynamic', buoyancy: 0.15, anchorFaces: [], impactCooldownUntil: 0, heat: null,
  };
  const loadDims = { x: 16, y: 10, z: 14 };
  const load: YardBody = {
    ...tower, id: 'load-test-weight', label: LOAD_LABEL, material: 'concrete', dims: loadDims,
    voxels: makeEmptyVoxelField(loadDims).fill(ink),
  };
  const [x, z] = TOWER_CENTER;
  return [
    { body: tower, position: [x, FLOOR_Y + TOWER_HEIGHT * VOXEL_SIZE / 2 + 0.01, z], rotation: IDENTITY_QUAT },
    { body: load, position: [x, FLOOR_Y + (TOWER_HEIGHT + loadDims.y / 2) * VOXEL_SIZE + 0.025, z + 0.22], rotation: IDENTITY_QUAT },
  ];
}

/** Replace only the parts and fragments of this fixture. */
export function resetLoadTest(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[]) {
  const isFixture = (body: YardBody) => body.label === TOWER_LABEL || body.label === LOAD_LABEL;
  const replacedIds = new Set(bodies.filter(isFixture).map((body) => body.id));
  removePhysicsBodies(physics, [...replacedIds]);
  const fixtures = loadTestSpawns();
  const still: Vec3 = [0, 0, 0];
  addPhysicsBodies(physics, fixtures.map(({ body, position, rotation }) => makePhysicsBody(body, {
    position, rotation, linearVelocity: still, angularVelocity: still,
  })));
  return { bodies: [...bodies.filter((body) => !replacedIds.has(body.id)), ...fixtures.map(({ body }) => body)], replacedIds };
}
