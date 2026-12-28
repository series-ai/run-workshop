import { FLOOR_Y } from './constants';
import { LOST_PROPERTY_BELT } from './lostProperty';
import type { ShellBox } from './setPieces';

export type SortLane = 'open' | 'north' | 'south';

const BELT_TOP = LOST_PROPERTY_BELT.center[1] + LOST_PROPERTY_BELT.size[1] / 2;
const BELT_Z = LOST_PROPERTY_BELT.center[2];
export const SORT_GATE = { id: 'sort-diverter', x: -7.15, z: BELT_Z, size: [2.32, 0.5, 0.14] as const };
export const GATE_UP = FLOOR_Y + 1.6;
export const GATE_DOWN = BELT_TOP + SORT_GATE.size[1] / 2 - 0.012;
export const FEED_RACK: ShellBox = { id: 'sort-feed-rack', center: [-10.75, FLOOR_Y + 0.13, 19], size: [1.9, 0.26, 0.72], material: 'steel' };

export const SORT_BINS = [
  { lane: 'north', title: 'NORTH', x: -6.95, z: BELT_Z - 1.66, side: -1 },
  { lane: 'south', title: 'SOUTH', x: -6.95, z: BELT_Z + 1.66, side: 1 },
] as const;
const BIN_WIDTH = 2.3;
const BIN_DEPTH = 1.45;
export const SORT_SOLIDS: readonly ShellBox[] = [FEED_RACK, ...SORT_BINS.flatMap(({ lane, x, z, side }): ShellBox[] => [
  { id: `sort-bin-${lane}`, center: [x, FLOOR_Y + 0.03, z], size: [BIN_WIDTH, 0.06, BIN_DEPTH], material: 'steel' },
  { id: `sort-bin-${lane}-back`, center: [x, FLOOR_Y + 0.18, z + side * BIN_DEPTH / 2], size: [BIN_WIDTH, 0.36, 0.1], material: 'steel' },
  ...[-1, 1].map((end): ShellBox => ({ id: `sort-bin-${lane}-${end}`, center: [x + end * BIN_WIDTH / 2, FLOOR_Y + 0.18, z], size: [0.1, 0.36, BIN_DEPTH], material: 'steel' })),
])];

export const SORT_CONTROL = { base: [-8.2, FLOOR_Y, 17.9] as [number, number, number], label: 'SWITCH GATE' };
export const SORT_NEXT: Record<SortLane, SortLane> = { open: 'north', north: 'south', south: 'open' };
export const GATE_ANGLE: Record<SortLane, number> = { open: 0, north: Math.PI / 4, south: -Math.PI / 4 };
