import { FLOOR_Y } from './constants';
import { ofMaterial, type ShellBox } from './setPieces';

export const PICKUP_X = -15;
export const BIN_X = -10.2;
export const TRACK_Z = -6;
export const RAIL_Y = FLOOR_Y + 4.35;
export const MAGNET_RADIUS = 0.37;
export const MAGNET_HALF_HEIGHT = 0.14;

export const CRANE = {
  pickupX: PICKUP_X, binX: BIN_X, trackZ: TRACK_Z, railY: RAIL_Y,
  magnetRadius: MAGNET_RADIUS, magnetHalfHeight: MAGNET_HALF_HEIGHT,
  magnetId: 'crane-magnet', anchorId: 'crane-hoist-anchor',
} as const;

export const CRANE_CONTROL = { base: [-12.1, FLOOR_Y, -8.25] as [number, number, number], label: 'CRANE' };

export const CRANE_SOLIDS: readonly ShellBox[] = ofMaterial('steel', [
  { id: 'scrap-crane-post-west', center: [-16.9, FLOOR_Y + 2.1, TRACK_Z], size: [0.48, 4.2, 0.54] },
  { id: 'scrap-crane-post-east', center: [-8.4, FLOOR_Y + 2.1, TRACK_Z], size: [0.48, 4.2, 0.54] },
  { id: 'scrap-crane-rail', center: [-12.325, RAIL_Y + 0.09, TRACK_Z], size: [9.63, 0.48, 0.6] },
  { id: 'scrap-crane-bin-base', center: [BIN_X, FLOOR_Y + 0.07, TRACK_Z], size: [3.6, 0.14, 3.4] },
  ...[-1, 1].flatMap((sign) => [
    { id: `scrap-crane-bin-x${sign}`, center: [BIN_X + sign * 1.73, FLOOR_Y + 0.37, TRACK_Z] as [number, number, number], size: [0.14, 0.6, 3.4] as [number, number, number] },
    { id: `scrap-crane-bin-z${sign}`, center: [BIN_X, FLOOR_Y + 0.37, TRACK_Z + sign * 1.63] as [number, number, number], size: [3.45, 0.6, 0.14] as [number, number, number] },
  ]),
]);
