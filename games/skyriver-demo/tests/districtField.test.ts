/**
 * @file districtField.test.ts — Verification suite for pure 2D 6-archetype, 18-basin district field.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CANYON_LOOP_LENGTH_M, warpCanyon } from '../src/render/canyonWarp';
import { createSkyriverDistrictDataTexture } from '../src/render/districtTexture';
import {
  DISTRICT_FIELD_HALF_EXTENT_M,
  DISTRICT_FIELD_RASTER_SIZE,
  SKYRIVER_DISTRICT_ARCHETYPES,
  SKYRIVER_DISTRICT_BASIN_COUNT,
  deriveCityDistrictField,
  queryDistrictFieldAt,
  sampleCityDistrictField,
  sampleDistrictRasterArchetype,
} from '../src/world/districtField';

describe('T1 pure 2D multi-district basin field', () => {
  it('partitions the metropolis into 18 basins across 6 archetypes with >= 8% area each', () => {
    const field = deriveCityDistrictField(424242);
    expect(field.archetypes).toHaveLength(6);
    expect(field.basins).toHaveLength(SKYRIVER_DISTRICT_BASIN_COUNT);
    expect(field.rasterSize).toBe(DISTRICT_FIELD_RASTER_SIZE);
    expect(field.raster.byteLength).toBe(DISTRICT_FIELD_RASTER_SIZE * DISTRICT_FIELD_RASTER_SIZE * 4);
    expect(field.auxRaster.byteLength).toBe(DISTRICT_FIELD_RASTER_SIZE * DISTRICT_FIELD_RASTER_SIZE * 4);

    for (let i = 0; i < 6; i += 1) {
      const share = field.archetypeAreaShares[i]!;
      expect(share, `archetype ${SKYRIVER_DISTRICT_ARCHETYPES[i]!.id} share`).toBeGreaterThanOrEqual(0.08);
      expect(share).toBeLessThanOrEqual(0.32);
    }
    const totalShare = field.archetypeAreaShares.reduce((sum, s) => sum + s, 0);
    expect(totalShare).toBeCloseTo(1, 9);
  });

  it('crosses all 6 district archetypes along the 12.8 km tour loop', () => {
    const field = deriveCityDistrictField(424242);
    const seen = new Set<string>();
    const warp = { x: 0, z: 0, heading: 0 };
    for (let v = 0; v < CANYON_LOOP_LENGTH_M; v += 40) {
      warpCanyon(0, v, warp);
      const sample = queryDistrictFieldAt(field, warp.x, warp.z);
      seen.add(sample.archetypeId);
    }
    expect(seen.size).toBe(6);
  });

  it('produces identical fields per seed and varies across distinct seeds', () => {
    const a = deriveCityDistrictField(424242);
    const b = deriveCityDistrictField(424242);
    const other = deriveCityDistrictField(1337);
    expect(a).toBe(b);
    expect(a.basins).not.toEqual(other.basins);
    expect(sampleCityDistrictField(a, 3400, -5200)).toEqual(sampleCityDistrictField(b, 3400, -5200));
  });

  it('maintains partition-of-unity weights and domain-bounds coverage on the RGBA8 raster', () => {
    const field = deriveCityDistrictField(424242);
    for (let i = 0; i < DISTRICT_FIELD_RASTER_SIZE * DISTRICT_FIELD_RASTER_SIZE; i += 17) {
      const b4 = i * 4;
      const sum =
        field.raster[b4]! +
        field.raster[b4 + 1]! +
        field.raster[b4 + 2]! +
        field.raster[b4 + 3]! +
        field.auxRaster[b4]! +
        field.auxRaster[b4 + 1]!;
      expect(sum).toBeGreaterThanOrEqual(253);
      expect(sum).toBeLessThanOrEqual(257);
    }
    const corner = sampleDistrictRasterArchetype(field, -DISTRICT_FIELD_HALF_EXTENT_M, DISTRICT_FIELD_HALF_EXTENT_M);
    expect(corner).toBeGreaterThanOrEqual(0);
    expect(corner).toBeLessThan(6);
  });

  it('wraps the raster cleanly into LinearFilter Three DataTextures in render-only districtTexture', () => {
    const field = deriveCityDistrictField(424242);
    const texBundle = createSkyriverDistrictDataTexture(field);
    try {
      expect(texBundle.mapTexture).toBeInstanceOf(THREE.DataTexture);
      expect(texBundle.auxTexture).toBeInstanceOf(THREE.DataTexture);
      expect(texBundle.mapTexture.minFilter).toBe(THREE.LinearFilter);
      expect(texBundle.mapTexture.magFilter).toBe(THREE.LinearFilter);
      expect(texBundle.mapTexture.image.width).toBe(256);
      expect(texBundle.mapTexture.image.height).toBe(256);
    } finally {
      texBundle.dispose();
    }
  });
});
