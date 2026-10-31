import { withoutBoxSurfaceShading } from './boxSurfaceShading';
import { createHash } from 'node:crypto';
import deleted from '../fixtures/open-city-facade-deletion.json';
import workGuards from '../fixtures/facade-work-guards.json';

const removedSha256 = '88ce5eb53e41ca77113d50921d98fedd7634fbaf57bd68c631358b6ecb1b7273';
const commonStart = '  vec3 viewDir = normalize( cameraPosition - vWorldPos );\n\n'
  + '  // Both cell dimensions must resolve before pane and room detail appears.\n';


const workGuardPins = [
  {
    "id": "hero-light-breakup",
    "originalSha256": "437682c25e8b52bb73a9f105eefa417317a33e246224c7693d39ece25e18f5cc",
    "guardedSha256": "e99dbf9f53a3e86b44f623c851ca9b377ef9138ccaae0d0cd22123cb555157bf"
  },
{
    "id": "pristine-material-fill",
    "originalSha256": "c2551ce25d8cdc0c2cf0ddba31331a698181336fec2ea15ed605daa35d5e7545",
    "guardedSha256": "2b831edfb9211e0d97b2761168a45d91e04c59ecebb70dd4eb3dbc5babf5d43b"
}
] as const;

/** Restore only the selected work guard. */
export function restoreHistoricalFacadeWork(source: string, key: string): string {
  source = withoutBoxSurfaceShading(source, key);
  if (key !== 'towerFragment') return source;
  if (workGuards.schema !== 'facade-work-guards/v1' || workGuards.blocks.length !== 2) {
    throw new Error('FACADE_WORK_GUARD_RECEIPT_CHANGED');
  }
  let restored = source;
  for (const [index, pin] of workGuardPins.entries()) {
    const block = workGuards.blocks[index]!;
    if (block.id !== pin.id || block.originalSha256 !== pin.originalSha256 || block.guardedSha256 !== pin.guardedSha256
      || createHash('sha256').update(block.original).digest('hex') !== pin.originalSha256
      || createHash('sha256').update(block.guarded).digest('hex') !== pin.guardedSha256) {
      throw new Error('FACADE_WORK_GUARD_RECEIPT_CHANGED');
    }
    const guardedCount = restored.split(block.guarded).length - 1;
    const originalCount = restored.split(block.original).length - 1;
    if (guardedCount === 1 && originalCount === 0) restored = restored.replace(block.guarded, block.original);
    else if (guardedCount !== 0 || originalCount !== 1) throw new Error(`FACADE_WORK_GUARD_DELTA_CHANGED:${pin.id}`);
  }
  return restored;
}

/** Restore only the removed static layer branch for historical shader comparisons. */
export function restoreHistoricalFarFacade(source: string, key: string): string {
  if (key !== 'towerFragment') return source;
  source = restoreHistoricalFacadeWork(source, key);
  if (deleted.schema !== 'open-city-facade-deletion/v1'
    || deleted.removedSha256 !== removedSha256
    || createHash('sha256').update(deleted.towerFragment).digest('hex') !== removedSha256) {
    throw new Error('OPEN_CITY_FACADE_DELETION_RECEIPT_CHANGED');
  }
  if (source.includes('  // R15 far-city layers:') || source.includes('if ( vLayer > 0.5 )')
    || source.includes('vec3 farWindow =') || source.includes('farColor = mix( farColor, skyriverDepthBridgeColor()')) {
    throw new Error('OPEN_CITY_FACADE_STATIC_LAYER_BRANCH_PRESENT');
  }
  if (source.split(commonStart).length !== 2) throw new Error('OPEN_CITY_FACADE_COMMON_SEAM_CHANGED');
  return source.replace(commonStart, deleted.towerFragment + commonStart);
}
