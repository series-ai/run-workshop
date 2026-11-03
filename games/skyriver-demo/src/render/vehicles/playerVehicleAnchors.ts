import { vehicleDefinition } from './vehicleCatalog';

const player = vehicleDefinition('player');
export const SHUTTLE_NOZZLE_ROOTS_LOCAL = player.anchors.rearRoots;
export const SHUTTLE_NOZZLE_JOINTS_LOCAL = player.anchors.rearJoints;
export const SHUTTLE_WING_TIPS_LOCAL = player.anchors.wingTips;
