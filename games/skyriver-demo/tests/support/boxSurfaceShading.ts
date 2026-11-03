import { withoutBuildingNames } from './buildingNameShaderHistory';
import { createHash } from 'node:crypto';
import deltas from '../fixtures/box-surface-shader-deltas.json';

const receiptSha256 = 'b4a191c30e9ce5d39ab020d3264def2c77e1a957e2bc0fd030832e50b2d762c2';
const currentTokens = ['vBoxLocalM', 'vBoxHalfM', 'vBoxAxisX', 'vBoxAxisY', 'boxSurfaceNormal', 'boxSurfaceDiffuse'];

/** Restore the exact surface delta before the saved shader checks. */
export function withoutBoxSurfaceShading(source: string, key: string): string {
  source = withoutBuildingNames(source, key);
  if (deltas.schema !== 'box-surface-shader-deltas/v1'
    || createHash('sha256').update(JSON.stringify(deltas)).digest('hex') !== receiptSha256) {
    throw new Error('BOX_SURFACE_RECEIPT_CHANGED');
  }
  if (!currentTokens.some(token => source.includes(token))) return source;
  const rows = key === 'towerVertex' ? deltas.shaders.towerVertex
    : key === 'towerFragment' ? deltas.shaders.towerFragment
      : key === 'trimVertex' ? deltas.shaders.trimVertex
        : key === 'trimFragment' ? deltas.shaders.trimFragment : [];
  for (const row of rows) {
    if (source.split(row.approved).length !== 2) {
      const label = row.approved.includes('color += fixtureSurfaceLight(')
        ? 'FIXTURE_LIGHT_DELTA_CHANGED' : 'BOX_SURFACE_DELTA_CHANGED';
      throw new Error(`${label}:${key}:${row.id}`);
    }
  }
  for (const row of rows) source = source.replace(row.approved, row.original);
  if (currentTokens.some(token => source.includes(token))) throw new Error(`BOX_SURFACE_UNAPPROVED_BLOCK:${key}`);
  return source;
}
