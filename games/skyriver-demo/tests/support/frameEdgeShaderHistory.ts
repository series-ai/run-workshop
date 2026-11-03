import { withoutBuildingNames } from './buildingNameShaderHistory';
import deltas from '../fixtures/frame-edge-shader-deltas.json';

/** Restore the exact edge-light change before the saved shader checks. */
export function withoutFrameEdges(source: string, key: string): string {
  if (key === 'towerFragment') source = withoutBuildingNames(source, key);
  const rows = key === 'towerFragment' ? deltas.towerFragment : [];
  for (const row of rows) {
    if (source.split(row.approved).length !== 2) throw new Error(`FRAME_EDGE_SHADER_DELTA_CHANGED:${key}`);
    source = source.replace(row.approved, row.original);
  }
  return source;
}
