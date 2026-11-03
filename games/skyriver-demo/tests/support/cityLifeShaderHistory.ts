import deltas from '../fixtures/city-life-shader-deltas.json';
import { withoutFrameEdges } from './frameEdgeShaderHistory';

/** Restore only the exact city activity changes before historical shader checks. */
export function withoutCityLife(source: string, key: string): string {
  source = withoutFrameEdges(source, key);
  const rows = key === 'towerFragment' ? deltas.towerFragment
    : key === 'trimVertex' ? deltas.trimVertex
      : key === 'trimFragment' ? deltas.trimFragment : [];
  for (const [index, row] of rows.entries()) {
    if (source.split(row.approved).length !== 2) {
      throw new Error(`CITY_LIFE_SHADER_DELTA_CHANGED:${key}:${index}`);
    }
    source = source.replace(row.approved, row.original);
  }
  return source;
}
