import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import deltas from './fixtures/frame-edge-shader-deltas.json';
import { withoutFrameEdges } from './support/frameEdgeShaderHistory';

const hash = (source: string) => createHash('sha256').update(source).digest('hex');
// Saved at 23881cef. Re-recorded at 376d3c97 (the restored text keeps the later accepted commits; see evidence/t10a/diffs/PIN-*.diff). Superseded: b4e24646....
// Re-recorded at T5f (district air, on 217676ba): the shared volume density text gained the district deck scale
// (VOL_DECK_GAIN_BASE, volumeDensityDeck, and the deck and smog arguments of volumeDensityAt). The avenue value is unchanged. Superseded: bf8bd893....
// Re-recorded at t12a (T12a street light, not yet committed): the street light text of the tower shader changed. Superseded: a7e97428....
// Re-recorded at T12g (street glow and ground tint, on c2909f26): the street albedo now uses neutral asphalt, the deck
// side faces are dark concrete, and the shared volume density text gained the smog height rule. All are tower shader text
// outside the approved blocks. Superseded: 4ffd414dc0....
// Re-recorded at t12i (urban deck top: neutral street tint; no material chroma, family gain or material gain on the deck top; no chroma rotation). Superseded towerFragment: 6d915b5103....
// t12j: puddle mask reads the world position. Superseded: c2934e839306f1f1ac8d1f6f6a941df847507efdc3f2b9612cb56af6096e749a.
// t15a and t15e: lamp pools, wall wash, near walls. Superseded towerFragment: 69e45cc7c616c499ed99615c9c70684dd45f135eff127460423fcd7d6496a8dd.
const saved = 'c09d01a9b88b72be0d3eb8a6a036b763ae6e68871e88dfe6b26ee76ff2651640';

describe('frame edge shader history', () => {
  it('pins the added receipt without a historical fixture change', () => {
    expect(hash(readFileSync(new URL('./fixtures/frame-edge-shader-deltas.json', import.meta.url), 'utf8')))
      .toBe('8883ba7ed1a367f3d1eb75be84fe53208404c4f14b36ff7cf6e59b4c8824bb3b');
    expect(deltas.schema).toBe('frame-edge-shader-deltas/v1');
    expect(deltas.towerFragment).toHaveLength(1);
  });

  it('restores the actual saved pre-edge shader export', () => {
    expect(hash(withoutFrameEdges(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment'))).toBe(saved);
  });

  it('rejects changed, missing and duplicate edge blocks', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment, block = deltas.towerFragment[0]!.approved;
    expect(block.length).toBeGreaterThan(500);
    expect(source.split(block)).toHaveLength(2);
    for (const replacement of ['', block + block, block.replace('hazeEdgePixels', 'changedEdgePixels')]) {
      expect(() => withoutFrameEdges(source.replace(block, replacement), 'towerFragment')).toThrow('FRAME_EDGE_SHADER_DELTA_CHANGED');
    }
  });

  it('preserves shader changes outside the approved block', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const original = '  vec3 viewDir = normalize( cameraPosition - vWorldPos );';
    const changed = '  vec3 viewDir = normalize( cameraPosition - vWorldPos + vec3( 0.01 ) );';
    expect(source.split(original)).toHaveLength(2);
    const result = withoutFrameEdges(source.replace(original, changed), 'towerFragment');
    expect(result).toContain(changed);
    expect(hash(result)).not.toBe(saved);
  });

  it('leaves all other shader exports unchanged', () => {
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) {
      if (key !== 'towerFragment') expect(withoutFrameEdges(source, key)).toBe(source);
    }
  });
});
