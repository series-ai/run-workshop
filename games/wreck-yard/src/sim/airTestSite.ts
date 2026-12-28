import { FLOOR_Y } from './constants';
import { ofMaterial, type ShellBox } from './setPieces';

export const FAN_CONTROL: { base: [number, number, number]; label: string } = {
  base: [-12.9, FLOOR_Y, 6.6],
  label: 'FAN SPEED',
};
export const AIR_TEST = {
  x: -15.45,
  z: 6.6,
  baseHeight: 0.26,
  grilleY: FLOOR_Y + 0.26,
  fieldRadius: 1.5,
  fieldHeight: 4.6,
  ringY: FLOOR_Y + 2.75,
  ringRadius: 0.92,
  ballId: 'air-test-foam',
  blockId: 'air-test-steel',
} as const;

export const FAN_SOLIDS: readonly ShellBox[] = ofMaterial('steel', [{
  id: 'air-test-plinth',
  center: [AIR_TEST.x, FLOOR_Y + AIR_TEST.baseHeight / 2, AIR_TEST.z],
  size: [2.65, AIR_TEST.baseHeight, 2.65],
}]);
