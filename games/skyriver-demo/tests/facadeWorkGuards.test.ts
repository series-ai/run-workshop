// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import receipt from './fixtures/facade-work-guards.json';
import { restoreHistoricalFacadeWork, restoreHistoricalFarFacade } from './support/openCityFacadePolicy';
import { withoutR49BridgeLooks } from './support/r43bTowerSeparation';

const hash = (source: string) => createHash('sha256').update(source).digest('hex');
// Saved at 5c5e8a30. Re-recorded at 376d3c97 (the restored text keeps the later accepted commits; see evidence/t10a/diffs/PIN-*.diff). Superseded: 9954721a....
// Re-recorded at t12a (T12a street light, not yet committed): the street light text of the tower shader changed. Superseded: 36f7a8f1....
// Re-recorded at T12g (street glow and ground tint, on c2909f26): the street albedo, the deck side text and the shared
// volume density text (the smog height rule) of the tower shader changed outside the approved blocks. Superseded: 9a1efd6b....
// Re-recorded at t12i (urban deck top: neutral street tint; no material chroma, family gain or material gain on the deck top; no chroma rotation). Superseded towerFragment: 23c3bfef93....
// t12j: puddle mask reads the world position. Superseded towerFragment: 199a8c2080500d9bea885b03642d65c558c9401a3a2c65090709ddea6e3bc9d3.
// t15a and t15e: lamp pools, wall wash, near walls. Superseded towerFragment: 69dd981cf4451b1e3cad13606ffab6b904f5f8c3016733af12837de91a7c2fd6.
const historicalFragmentSha256 = '3f47ebc264a59dec254b65010344ac6896f991dda59bb3d3f08a9a1b5e443f3d';
const pins = [
  ['hero-light-breakup', '437682c25e8b52bb73a9f105eefa417317a33e246224c7693d39ece25e18f5cc', 'e99dbf9f53a3e86b44f623c851ca9b377ef9138ccaae0d0cd22123cb555157bf'],
  ['pristine-material-fill', 'c2551ce25d8cdc0c2cf0ddba31331a698181336fec2ea15ed605daa35d5e7545', '2b831edfb9211e0d97b2761168a45d91e04c59ecebb70dd4eb3dbc5babf5d43b'],
] as const;

describe('facade work receipt', () => {
  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('pins the selected original and guarded shader blocks independently', () => {
    expect(receipt.blocks.length, 'LAB-FACADE-WORK-RECEIPT-BLOCK-FLOOR').toBeGreaterThanOrEqual(2);
    expect(receipt.blocks.length).toBe(2);
    expect(receipt.schema).toBe('facade-work-guards/v1');
    for (const [index, [id, originalSha256, guardedSha256]] of pins.entries()) {
      const block = receipt.blocks[index]!;
      expect(block.original.length, 'LAB-FACADE-WORK-ORIGINAL-BYTE-FLOOR').toBeGreaterThanOrEqual(100);
      expect(block.guarded.length, 'LAB-FACADE-WORK-GUARDED-BYTE-FLOOR').toBeGreaterThanOrEqual(100);
      expect(block.id).toBe(id);
      expect(hash(block.original)).toBe(originalSha256);
      expect(hash(block.guarded)).toBe(guardedSha256);
      expect(block.originalSha256).toBe(originalSha256);
      expect(block.guardedSha256).toBe(guardedSha256);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('retains the selected exact guard in the actual common facade shader', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source.length, 'LAB-FACADE-WORK-ACTUAL-SHADER-BYTE-FLOOR').toBeGreaterThanOrEqual(10000);
    let guardedBlocks = 0;
    for (const block of receipt.blocks) {
      expect(source.split(block.guarded)).toHaveLength(2);
      expect(source).not.toContain(block.original);
      guardedBlocks += 1;
    }
    expect(guardedBlocks, 'LAB-FACADE-WORK-ACTUAL-GUARD-FLOOR').toBeGreaterThanOrEqual(2);
    expect(hash(restoreHistoricalFarFacade(withoutR49BridgeLooks(source, 'towerFragment'), 'towerFragment'))).toBe(historicalFragmentSha256);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('restores only the selected exact approved delta in each combination', () => {
    const original = restoreHistoricalFacadeWork(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment');
    const combinations = [0, 1, 2, 3];
    expect(combinations.length, 'LAB-FACADE-WORK-APPROVED-COMBINATION-FLOOR').toBeGreaterThanOrEqual(4);
    expect(original.length, 'LAB-FACADE-WORK-CONTROL-SHADER-BYTE-FLOOR').toBeGreaterThanOrEqual(10000);
    for (const combination of combinations) {
      let candidate = original;
      for (const [index, block] of receipt.blocks.entries()) {
        if (combination & (1 << index)) candidate = candidate.replace(block.original, block.guarded);
      }
      expect(restoreHistoricalFacadeWork(candidate, 'towerFragment')).toBe(original);
      expect(hash(restoreHistoricalFarFacade(withoutR49BridgeLooks(candidate, 'towerFragment'), 'towerFragment'))).toBe(historicalFragmentSha256);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it.each([
    ['hero-light-breakup', 'if ( response > 0.0 )', 'if ( response > 0.001 )'],
    ['hero-light-breakup', 'response * lightBreakup( vWorldPos, blade.x * 0.01 + blade.z * 0.007 )', 'response * 0.99 * lightBreakup( vWorldPos, blade.x * 0.01 + blade.z * 0.007 )'],
    ['pristine-material-fill', 'mix( 0.5, 1.0, detail )', 'mix( 0.6, 1.0, detail )'],
    ['pristine-material-fill', 'mix( 0.5, 1.0, detail )', 'mix( 0.5, 1.0, fineDetail )'],
  ] as const)('rejects an unapproved guard change in %s', (id, from, to) => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source.length, 'LAB-FACADE-WORK-NEGATIVE-CONTROL-SOURCE-FLOOR').toBeGreaterThanOrEqual(10000);
    expect(source.split(from).length - 1, 'LAB-FACADE-WORK-NEGATIVE-CONTROL-GUARD-FLOOR').toBeGreaterThanOrEqual(1);
    expect(source.split(from)).toHaveLength(2);
    const changed = source.replace(from, to);
    expect(() => restoreHistoricalFarFacade(changed, 'towerFragment')).toThrow(`FACADE_WORK_GUARD_DELTA_CHANGED:${id}`);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it.each(['hero-light-breakup', 'pristine-material-fill'] as const)(
    'rejects a missing or duplicate exact block for %s', id => {
      const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
      const block = receipt.blocks.find(candidate => candidate.id === id)!;
      expect(source.length, 'LAB-FACADE-WORK-BLOCK-CONTROL-SOURCE-FLOOR').toBeGreaterThanOrEqual(10000);
      expect(block.guarded.length, 'LAB-FACADE-WORK-BLOCK-CONTROL-BYTE-FLOOR').toBeGreaterThanOrEqual(100);
      expect(source.split(block.guarded)).toHaveLength(2);
      const missing = source.replace(block.guarded, '');
      const duplicate = source.replace(block.guarded, block.guarded + block.guarded);
      expect(() => restoreHistoricalFarFacade(missing, 'towerFragment')).toThrow(`FACADE_WORK_GUARD_DELTA_CHANGED:${id}`);
      expect(() => restoreHistoricalFarFacade(duplicate, 'towerFragment')).toThrow(`FACADE_WORK_GUARD_DELTA_CHANGED:${id}`);
    });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('preserves common shader mutations outside the approved blocks', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const controls = [
      ['float detail = smoothstep( 1.1, 4.5, cellPixels );', 'float detail = smoothstep( 1.2, 4.5, cellPixels );'],
      ['float interiorDepthMix = interiorDepthWeight( viewDepth, uInteriorFade );', 'float interiorDepthMix = 1.0;'],
    ] as const;
    expect(controls.length, 'LAB-FACADE-WORK-UNAPPROVED-CONTROL-FLOOR').toBeGreaterThanOrEqual(2);
    for (const [from, to] of controls) {
      expect(source.split(from)).toHaveLength(2);
      const restored = restoreHistoricalFarFacade(source.replace(from, to), 'towerFragment');
      expect(restored).toContain(to);
      expect(hash(restored)).not.toBe(historicalFragmentSha256);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('keeps the unselected guard visible to the historical hash rejection', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const original = "  float wet = mix( 0.42, smoothstep( 0.58, 1.0, runnel ), fineDetail )\n    * mix( 1.0, wetMicrodetail( vWorldPos, vSeed ), fineDetail )\n    * ( 0.3 + 0.7 * ( 1.0 - smoothstep( 0.0, 0.45, vUp ) ) );\n";
    const guarded = "  float wet = mix( 0.42, smoothstep( 0.58, 1.0, runnel ), fineDetail )\n    * ( fineDetail > 0.0 ? mix( 1.0, wetMicrodetail( vWorldPos, vSeed ), fineDetail ) : 1.0 )\n    * ( 0.3 + 0.7 * ( 1.0 - smoothstep( 0.0, 0.45, vUp ) ) );\n";
    expect(source.length, 'LAB-FACADE-WORK-UNSELECTED-SOURCE-FLOOR').toBeGreaterThanOrEqual(10000);
    expect(source.split(original).length - 1, 'LAB-FACADE-WORK-UNSELECTED-BLOCK-FLOOR').toBeGreaterThanOrEqual(1);
    expect(source.split(original)).toHaveLength(2);
    const restored = restoreHistoricalFarFacade(source.replace(original, guarded), 'towerFragment');
    expect(restored).toContain(guarded);
    expect(hash(restored)).not.toBe(historicalFragmentSha256);
  });
});
