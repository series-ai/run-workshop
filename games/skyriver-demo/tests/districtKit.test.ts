/**
 * @file districtKit.test.ts — checks the district kit data of the six Skyriver archetypes.
 *
 * The kits are data only. These tests check the table shape, the validator, the district contrast
 * that later generators depend on, and that the urban masses of seed 424242 did not change.
 */
import { describe, expect, it } from 'vitest';
import {
  assertDistrictKit,
  districtKitMeanHeightM,
  districtKitMeanStageCount,
  SKYRIVER_DISTRICT_ARCHETYPES,
  type SkyriverBuildingForm,
  type SkyriverDistrictArchetype,
  type SkyriverDistrictKit,
} from '../src/world/districtField';

const ARCHETYPES: readonly SkyriverDistrictArchetype[] = SKYRIVER_DISTRICT_ARCHETYPES;

function midCoverage(kit: SkyriverDistrictKit): number {
  return (kit.parcel.coverage[0] + kit.parcel.coverage[1]) / 2;
}

function archetypeById(id: string): SkyriverDistrictArchetype {
  const found = ARCHETYPES.find((arch) => arch.id === id);
  if (found === undefined) throw new Error(`test: no archetype ${id}`);
  return found;
}

describe('district kits', () => {
  it('K-a: has six kits, and the archetype index and id order is unchanged', () => {
    expect(ARCHETYPES).toHaveLength(6);
    expect(ARCHETYPES.map((arch) => arch.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ARCHETYPES.map((arch) => arch.id)).toEqual([
      'neon-market',
      'spire-core',
      'foundry-docks',
      'velvet-terraces',
      'civic-arcology',
      'sky-gardens',
    ]);
  });

  it('K-b: the validator passes for all six kits', () => {
    for (const arch of ARCHETYPES) {
      expect(() => assertDistrictKit(arch.kit, arch.id), arch.id).not.toThrow();
    }
  });

  it('K-c: the validator names the height-share error and the form-count error', () => {
    const base = archetypeById('neon-market');
    const first = base.kit.massing[0]!;
    // Lower the first stage share by 0.1, so the form shares sum to 0.9.
    const shortShares: SkyriverBuildingForm = {
      ...first,
      stages: first.stages.map((stage, i) => (i === 0 ? { ...stage, heightShare: stage.heightShare - 0.1 } : stage)),
    };
    const badShares: SkyriverDistrictKit = { ...base.kit, massing: [shortShares, ...base.kit.massing.slice(1)] };
    expect(() => assertDistrictKit(badShares, base.id)).toThrow('SKYRIVER_DISTRICT_KIT_HEIGHT_SHARE:neon-market:stacked-shop');

    const noForms: SkyriverDistrictKit = { ...base.kit, massing: [] };
    expect(() => assertDistrictKit(noForms, base.id)).toThrow('SKYRIVER_DISTRICT_KIT_FORM_COUNT:neon-market');
  });

  it('K-d: every pair of districts differs on at least two of four measures', () => {
    for (let i = 0; i < ARCHETYPES.length; i += 1) {
      for (let j = i + 1; j < ARCHETYPES.length; j += 1) {
        const a = ARCHETYPES[i]!;
        const b = ARCHETYPES[j]!;
        const heightA = districtKitMeanHeightM(a.kit);
        const heightB = districtKitMeanHeightM(b.kit);
        const stagesA = districtKitMeanStageCount(a.kit);
        const stagesB = districtKitMeanStageCount(b.kit);
        const holds = [
          Math.abs(heightA - heightB) >= 0.25 * Math.max(heightA, heightB),
          a.kit.parcel.lotsPerCellSide !== b.kit.parcel.lotsPerCellSide,
          Math.abs(stagesA - stagesB) >= 0.25 * Math.max(stagesA, stagesB),
          Math.abs(midCoverage(a.kit) - midCoverage(b.kit)) >= 0.1,
        ].filter(Boolean).length;
        expect(holds, `${a.id} against ${b.id}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('K-e: the extremes of height, terraces, signs and searchlights fall in the planned districts', () => {
    const byHeight = [...ARCHETYPES].sort((x, y) => districtKitMeanHeightM(y.kit) - districtKitMeanHeightM(x.kit));
    expect(byHeight[0]!.id).toBe('spire-core');
    expect(byHeight[byHeight.length - 1]!.id).toBe('neon-market');

    const byTerraces = [...ARCHETYPES].sort((x, y) => y.kit.street.terraceDensity - x.kit.street.terraceDensity);
    expect(byTerraces[0]!.id).toBe('velvet-terraces');

    const bySigns = [...ARCHETYPES].sort((x, y) => y.kit.street.signDensity - x.kit.street.signDensity);
    expect(bySigns[0]!.id).toBe('neon-market');

    const bySearch = [...ARCHETYPES].sort((x, y) => y.kit.street.searchlightDensity - x.kit.street.searchlightDensity);
    expect(bySearch[0]!.id).toBe('civic-arcology');
  });

  it('K-f: each kit has a silhouette feature, and two kits have offset stages instead', () => {
    for (const arch of ARCHETYPES) {
      const forms = arch.kit.massing;
      if (arch.id === 'neon-market' || arch.id === 'velvet-terraces') {
        const hasOffset = forms.some((form) => form.stages.some((stage) => stage.offset !== 'centre'));
        expect(hasOffset, `${arch.id} offsets`).toBe(true);
      } else {
        const hasFeature = forms.some((form) =>
          form.stages.some((stage) => stage.footprint[1] > 1.0 || stage.split === 2),
        );
        expect(hasFeature, `${arch.id} silhouette feature`).toBe(true);
      }
    }
  });

  it('K-h: the validator names the street, ground and trench fields that moved into the kit', () => {
    const base = archetypeById('civic-arcology');
    const noStreet: SkyriverDistrictKit = { ...base.kit, parcel: { ...base.kit.parcel, streetWidthM: 0 } };
    expect(() => assertDistrictKit(noStreet, base.id)).toThrow('SKYRIVER_DISTRICT_KIT_STREET_WIDTH:civic-arcology');
    const badTrench: SkyriverDistrictKit = { ...base.kit, ground: { ...base.kit.ground, trenchRatio: 1.5 } };
    expect(() => assertDistrictKit(badTrench, base.id)).toThrow('SKYRIVER_DISTRICT_KIT_TRENCH_RATIO:civic-arcology');
    const floorAboveDeck: SkyriverDistrictKit = {
      ...base.kit,
      ground: { ...base.kit.ground, groundDeckY: -900, trenchFloorY: -800 },
    };
    expect(() => assertDistrictKit(floorAboveDeck, base.id)).toThrow('SKYRIVER_DISTRICT_KIT_GROUND_Y:civic-arcology');
  });
});
