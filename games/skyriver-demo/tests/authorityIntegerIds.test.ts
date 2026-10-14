// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { describe, expect, it } from 'vitest';
import { deriveCityLayout } from '../src/sim/derive';
import { packPhysicalAuthorityBytes } from '../src/world/authorityBytes';

const canonicalBoxes = deriveCityLayout(424242).boxes;
const row = {
  id: 0, sourceKind: 0, sourceIndex: 0,
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5, minZ: -0.5, maxZ: 0.5,
};

describe('Physical authority integer form', () => {
  it('accepts the canonical zero identifiers', () => {
    expect(canonicalBoxes.length, 'canonical authority boxes count').toBeGreaterThan(0);
    expect(packPhysicalAuthorityBytes([row]).byteLength, 'canonical authority packed byte length').toBe(166);
    expect(packPhysicalAuthorityBytes([row]).byteLength, 'canonical authority packed bytes floor').toBeGreaterThan(0);
    expect(() => packPhysicalAuthorityBytes([row])).not.toThrow();
  });

  // @lab-companion authorityIntegerIds.test.ts#accepts the canonical zero identifiers
  it.each(['id', 'sourceKind', 'sourceIndex'] as const)
    ('rejects negative zero for %s before its sign is lost', field => {
      expect(row.matrix.length, 'canonical authority matrix length').toBe(16);
      expect(row.matrix.length, 'authority matrix population').toBeGreaterThan(0);
      expect(Object.is(row[field], -0)).toBe(false);
      expect(() => packPhysicalAuthorityBytes([{ ...row, [field]: -0 }]))
        .toThrow(`SKYRIVER_AUTHORITY_INT_NEGATIVE_ZERO:0.${field}`);
    });
});
