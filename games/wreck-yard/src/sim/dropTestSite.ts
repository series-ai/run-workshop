import { FLOOR_Y, VOXEL_SIZE } from './constants';
import type { ShellBox } from './setPieces';

export const DROP_DIMS = { x: 10, y: 10, z: 10 } as const;
const PAD_HEIGHT = 0.24;
export const DROP_PAD_SIZE = 1.55;
export const DROP_HEIGHT = 3.2;
export const DROP_REST_Y = FLOOR_Y + PAD_HEIGHT + DROP_DIMS.y * VOXEL_SIZE / 2;

export const DROP_LANES = [
  { material: 'steel', id: 'drop-ball-steel', x: -11.4, z: 16.65 },
  { material: 'rubber', id: 'drop-ball-rubber', x: -9.45, z: 16.65 },
] as const;

export const DROP_CONTROL = { base: [-10.425, FLOOR_Y, 14.75] as [number, number, number], label: 'DROP BALLS' };
export const DROP_SOLIDS: readonly ShellBox[] = DROP_LANES.map(({ material, x, z }) => ({
  id: `drop-pad-${material}`, center: [x, FLOOR_Y + PAD_HEIGHT / 2, z], size: [DROP_PAD_SIZE, PAD_HEIGHT, DROP_PAD_SIZE], material,
}));
