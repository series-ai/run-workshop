/**
 * @file districtTexture.ts — render-only GPU DataTexture wrapper for the 2D multi-district field.
 *
 * Intentionally outside SKYRIVER_SIM_MODULE_PATHS so sim modules remain 100% free of THREE imports.
 */
import * as THREE from 'three';
import {
  DISTRICT_FIELD_HALF_EXTENT_M,
  DISTRICT_FIELD_SPAN_M,
  type SkyriverCityDistrictField,
} from '../world/districtField';

export interface SkyriverDistrictTextureBundle {
  readonly field: SkyriverCityDistrictField;
  /** Primary RGBA8 weights texture (`uDistrictMap`): R=w0, G=w1, B=w2, A=w3 with LinearFilter. */
  readonly mapTexture: THREE.DataTexture;
  /** Auxiliary RGBA8 texture (`uDistrictMapAux`): R=w4, G=w5, B=borderProximity, A=trenchRatio. */
  readonly auxTexture: THREE.DataTexture;
  readonly domainMinX: number;
  readonly domainMinZ: number;
  readonly domainSpanInv: number;
  dispose(): void;
}

function buildRgbaTexture(data: Uint8Array<ArrayBuffer>, size: number, name: string): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = name;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates the LinearFilter WebGL2 textures (`uDistrictMap`, `uDistrictMapAux`) backed by the pure
 * 256 x 256 RGBA8 buffers of `SkyriverCityDistrictField`.
 */
export function createSkyriverDistrictDataTexture(
  field: SkyriverCityDistrictField,
): SkyriverDistrictTextureBundle {
  const mapTexture = buildRgbaTexture(field.raster, field.rasterSize, 'skyriver.districtMap');
  const auxTexture = buildRgbaTexture(field.auxRaster, field.rasterSize, 'skyriver.districtMapAux');
  return {
    field,
    mapTexture,
    auxTexture,
    domainMinX: -DISTRICT_FIELD_HALF_EXTENT_M,
    domainMinZ: -DISTRICT_FIELD_HALF_EXTENT_M,
    domainSpanInv: 1 / DISTRICT_FIELD_SPAN_M,
    dispose() {
      mapTexture.dispose();
      auxTexture.dispose();
    },
  };
}
