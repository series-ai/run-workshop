/**
 * @file districtDetailMesh.ts — the district detail rows as one instanced mesh.
 *
 * Draw-call budget: 1 (`skyriver.city.districtDetail`, opaque stage role).
 *
 * The mesh draws one unit box per row. The row data lives in the window (districtDetailWindow.ts),
 * which owns the typed arrays. This module wraps those arrays as instance attributes, so the GPU
 * reads the window's memory without a copy. A row's box is built in the vertex shader from its
 * centre, size and yaw. The instance matrix is not used.
 */
import * as THREE from 'three';

import {
  SKYRIVER_HASH_GLSL,
  SKYRIVER_OUTPUT_PARS_GLSL,
  applySkyriverFog,
  installSkyriverFogChunks,
  skyriverFogUniforms,
} from './atmosphere';
import {
  SKYRIVER_DISTRICT_COLOUR_GLSL,
  SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL,
  SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION,
  SKYRIVER_RENDER_DISTRICT_UNIT_HUE,
  type SkyriverDistrictColourSwitch,
} from './districts';
import {
  DISTRICT_DETAIL_FLOATS,
  DISTRICT_DETAIL_LOOK,
  DistrictDetailWindow,
  type DetailTier,
  type DetailWindowStats,
} from './districtDetailWindow';
import { skyriverDeclareStageRole } from './stageRoles';

export const SKYRIVER_DISTRICT_DETAIL_MESH_NAME = 'skyriver.city.districtDetail';

const SHADE_COUNT = DISTRICT_DETAIL_LOOK.shadeRgb.length;

const DETAIL_VERTEX = /* glsl */ `
attribute vec3 aDetailCentre;
attribute vec3 aDetailSize;
attribute vec4 aDetailMeta;
attribute vec4 aDetailLamp;
attribute float aDetailDistrict;

varying vec3 vLocal;
varying vec3 vNormalLocal;
varying vec3 vWorldPos;
varying vec3 vSizeM;
varying vec4 vMeta;
varying vec4 vLamp;
varying float vDistrict;

#include <fog_pars_vertex>

void main() {
  // Yaw p: the width axis is (cos p, -sin p) and the depth axis is (sin p, cos p) in x, z.
  float c = cos( aDetailMeta.x );
  float s = sin( aDetailMeta.x );
  vec3 local = position * aDetailSize;
  vec3 world = aDetailCentre + vec3( local.x * c + local.z * s, local.y, - local.x * s + local.z * c );

  vLocal = position;
  vNormalLocal = normal;
  vWorldPos = world;
  vSizeM = aDetailSize;
  vMeta = aDetailMeta;
  vLamp = aDetailLamp;
  vDistrict = aDetailDistrict;

  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  #ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vSkyFogHeight = world.y;
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`;

const DETAIL_FRAGMENT = /* glsl */ `
uniform vec3 uDetailShadeRgb[ ${SHADE_COUNT} ];

varying vec3 vLocal;
varying vec3 vNormalLocal;
varying vec3 vWorldPos;
varying vec3 vSizeM;
varying vec4 vMeta;
varying vec4 vLamp;
varying float vDistrict;

${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}
${SKYRIVER_DISTRICT_COLOUR_GLSL}
${SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL}
#include <fog_pars_fragment>

vec3 detailShade( float row ) {
  vec3 c = uDetailShadeRgb[ 0 ];
  for ( int i = 1; i < ${SHADE_COUNT}; i ++ ) {
    c = mix( c, uDetailShadeRgb[ i ], step( float( i ) - 0.5, row ) );
  }
  return c;
}

// One cell of a block-glyph grid. The mask is 1 inside a glyph block of an on cell. The hash picks
// on or off per cell, and salt varies it per row.
float glyphBlock( vec2 uvM, vec2 cellM, float salt, out float on ) {
  vec2 cell = floor( uvM / cellM );
  vec2 f = fract( uvM / cellM );
  on = step( 0.42, skyHash12( cell + vec2( salt * 61.7, salt * 17.3 ) ) );
  return step( 0.2, f.x ) * step( f.x, 0.8 ) * step( 0.22, f.y ) * step( f.y, 0.78 );
}

void main() {
  int kind = int( floor( vMeta.y + 0.5 ) );
  float shade = vMeta.z;
  float seedU = vMeta.w;
  vec3 S = vSizeM;
  vec3 an = abs( vNormalLocal );
  // The face axis: 0 is x, 1 is y, 2 is z. The thin axis is the smallest box size. A face on the
  // thin axis is a large face (a sign face or a panel); the others are thin edges.
  int axis = an.x > 0.5 ? 0 : ( an.y > 0.5 ? 1 : 2 );
  bool top = axis == 1 && vNormalLocal.y > 0.0;
  int thin = ( S.x <= S.y && S.x <= S.z ) ? 0 : ( S.y <= S.z ? 1 : 2 );
  bool large = axis == thin;

  vec2 faceSize;
  vec2 faceUv;
  if ( axis == 0 ) {
    faceSize = vec2( S.z, S.y );
    faceUv = vec2( vLocal.z * S.z, vLocal.y * S.y );
  } else if ( axis == 1 ) {
    faceSize = vec2( S.x, S.z );
    faceUv = vec2( vLocal.x * S.x, vLocal.z * S.z );
  } else {
    faceSize = vec2( S.x, S.y );
    faceUv = vec2( vLocal.x * S.x, vLocal.y * S.y );
  }
  // Metres from the face corner. Each component lies in 0 .. faceSize.
  vec2 corner = faceUv + faceSize * 0.5;
  // Approximate metres per pixel at this fragment.
  float pxM = max( 1e-3, length( fwidth( vWorldPos ) ) * 0.6 );

  float tone = 0.82 + 0.36 * seedU;
  vec3 concrete = vec3( 0.046, 0.048, 0.054 ) * tone * ( top ? 1.2 : 1.0 );
  vec3 metal = vec3( 0.034, 0.039, 0.047 ) * tone * ( top ? 1.2 : 1.0 );
  vec3 base = concrete;
  vec3 emission = vec3( 0.0 );
  vec3 lampAdd = vec3( 0.0 );
  bool structural = true;

  if ( kind == 0 ) {
    // Shopfront: a lit glass strip. Mullions every 2.6 m, a bright band at the top, and a warm inner
    // gradient mixed with the shade colour. Sub-pixel mullions fade to their average.
    structural = false;
    base = concrete * 0.8;
    if ( large ) {
      float md = min( mod( corner.x, 2.6 ), 2.6 - mod( corner.x, 2.6 ) );
      float mullion = 1.0 - smoothstep( 0.02, 0.06, md );
      mullion = mix( 0.035, mullion, smoothstep( 1.0, 1.5, 0.09 / pxM ) );
      float v = corner.y / max( faceSize.y, 0.01 );
      vec3 pal = detailShade( shade );
      vec3 inner = mix( vec3( 1.0, 0.56, 0.22 ), pal, 0.35 + 0.45 * v );
      float band = smoothstep( 0.72, 0.95, v );
      emission = skyriverDistrictTint( inner * ( 0.45 + 0.55 * band ) * ( 1.0 - 0.75 * mullion ) * 0.75, vDistrict, 0.6 );
    }
  } else if ( kind == 2 || kind == 3 || kind == 16 ) {
    // Blade sign (2), billboard (3) and roof sign (16): a colour field, a bright border tube and a
    // grid of block glyphs. A blade has a glyph every 1.75 m of height. A billboard and a roof sign
    // have one row of large glyphs. The roof sign is brighter.
    structural = false;
    base = concrete * 0.6;
    if ( large ) {
      vec3 pal = detailShade( shade );
      float e = min( min( corner.x, faceSize.x - corner.x ), min( corner.y, faceSize.y - corner.y ) );
      float tube = 1.0 - smoothstep( 0.10, 0.24, e );
      vec2 cellM = kind == 2 ? vec2( 1.25, 1.75 ) : vec2( 2.2, max( faceSize.y, 1.0 ) );
      float on;
      float block = glyphBlock( corner, cellM, seedU * 10.0 + float( kind ), on );
      float blockPx = 0.6 * min( cellM.x, cellM.y ) / pxM;
      float glyph = mix( 0.21, block * on, smoothstep( 1.0, 1.5, blockPx ) );
      vec3 field = pal * 0.18;
      vec3 hot = mix( pal, vec3( 1.0 ), 0.2 ) * 0.45;
      vec3 face = mix( field, hot, glyph );
      face = mix( face, pal * 0.5, tube );
      float gain = kind == 16 ? 1.05 : 1.0;
      emission = skyriverDistrictTint( face * gain, vDistrict, 0.8 );
    }
  } else if ( kind == 9 ) {
    // Terrace light: a small warm point at the face centre.
    structural = false;
    base = concrete * 0.6;
    vec2 q = ( corner - faceSize * 0.5 ) / max( faceSize * 0.5, vec2( 0.05 ) );
    float glow = exp( - 3.0 * dot( q, q ) );
    emission = vec3( 1.0, 0.7, 0.42 ) * glow * 1.6;
  } else if ( kind == 14 ) {
    // Beacon: a steady red point. It does not flash, and it keeps its red in every colour mode.
    structural = false;
    base = concrete * 0.6;
    emission = vec3( 1.2, 0.05, 0.04 ) * ( top ? 1.0 : 0.55 );
  } else if ( kind == 8 || kind == 18 ) {
    // Planter (8) and garden (18): dark green, lighter on top. They do not emit and take no lamp light.
    structural = false;
    base = vec3( 0.012, 0.050, 0.020 ) * tone * ( top ? 1.5 : 1.0 );
  } else if ( kind == 5 || kind == 6 || kind == 12 || kind == 13 || kind == 15 || kind == 17 || kind == 19 ) {
    // Duct (5), vent (6), water tank (12), antenna (13), helipad (15), crane (17), needle (19): metal.
    base = metal;
  }

  if ( structural ) {
    // Rows near the deck take the lamp colour of their district. The light is strongest at the deck
    // height and gone about 30 m above it.
    float lampK = 1.0 - smoothstep( 0.0, 30.0, vWorldPos.y - vLamp.w );
    vec3 lampCol = mix( vec3( 1.0 ), vLamp.rgb, uDistrictColour );
    lampAdd = lampCol * 0.05 * lampK * ( top ? 1.0 : 0.75 );
  }

  vec3 colour = base + emission + lampAdd;
  #ifdef USE_FOG
    colour = skyriverDistanceGrade( colour, vFogDepth, 0.0 );
  #endif
  gl_FragColor = vec4( colour, 1.0 );

  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <dithering_fragment>
}
`;

/** The row limit of the largest tier (High). The buffers are allocated for it once. */
export const SKYRIVER_DETAIL_MAX_CAPACITY = 48000;

export interface SkyriverDistrictDetailMeshOptions {
  readonly seed: number;
  /** The row limit the buffers are allocated for. It must be the largest tier capacity. */
  readonly maxCapacity: number;
  readonly tier: DetailTier;
  readonly colourSwitch: SkyriverDistrictColourSwitch;
}

export class SkyriverDistrictDetailMesh {
  readonly window: DistrictDetailWindow;
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  private readonly attributes: readonly THREE.InstancedBufferAttribute[];
  private booted = false;

  constructor({ seed, maxCapacity, tier, colourSwitch }: SkyriverDistrictDetailMeshOptions) {
    installSkyriverFogChunks();
    this.window = new DistrictDetailWindow({ seed, maxCapacity, tier });
    const b = this.window.buffers;

    const box = new THREE.BoxGeometry(1, 1, 1);
    const centre = new THREE.InstancedBufferAttribute(b.centre, DISTRICT_DETAIL_FLOATS.centre);
    const size = new THREE.InstancedBufferAttribute(b.size, DISTRICT_DETAIL_FLOATS.size);
    const meta = new THREE.InstancedBufferAttribute(b.meta, DISTRICT_DETAIL_FLOATS.meta);
    const lamp = new THREE.InstancedBufferAttribute(b.lamp, DISTRICT_DETAIL_FLOATS.lamp);
    const district = new THREE.InstancedBufferAttribute(b.district, DISTRICT_DETAIL_FLOATS.district);
    box.setAttribute('aDetailCentre', centre);
    box.setAttribute('aDetailSize', size);
    box.setAttribute('aDetailMeta', meta);
    box.setAttribute('aDetailLamp', lamp);
    box.setAttribute('aDetailDistrict', district);
    this.attributes = Object.freeze([centre, size, meta, lamp, district]);

    const shadeRgb = DISTRICT_DETAIL_LOOK.shadeRgb.map((c) => new THREE.Vector3(c[0], c[1], c[2]));
    this.material = new THREE.ShaderMaterial({
      name: SKYRIVER_DISTRICT_DETAIL_MESH_NAME,
      vertexShader: DETAIL_VERTEX,
      fragmentShader: DETAIL_FRAGMENT,
      uniforms: {
        uDistrictColour: { value: colourSwitch.allowed ? 1 : 0 },
        uDistrictUnitHue: { value: SKYRIVER_RENDER_DISTRICT_UNIT_HUE.map((hue) => new THREE.Vector3(hue[0], hue[1], hue[2])) },
        uDistrictLampSaturation: { value: SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION.slice() },
        uDetailShadeRgb: { value: shadeRgb },
        ...skyriverFogUniforms(),
      },
      fog: true,
      dithering: true,
      depthTest: true,
      depthWrite: true,
      transparent: false,
    });
    applySkyriverFog(this.material);
    colourSwitch.onChange((allowed) => {
      this.material.uniforms.uDistrictColour!.value = allowed ? 1 : 0;
    });

    this.mesh = new THREE.InstancedMesh(box, this.material, b.capacity);
    this.mesh.name = SKYRIVER_DISTRICT_DETAIL_MESH_NAME;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    skyriverDeclareStageRole(this.mesh, 'opaque');
  }

  /**
   * The first call fills the window completely for the camera, so the first frame draws the full
   * window. Later calls move the window by at most one cell.
   */
  update(cameraX: number, cameraZ: number): void {
    if (this.booted) {
      this.window.update(cameraX, cameraZ);
    } else {
      this.window.fillNow(cameraX, cameraZ);
      this.booted = true;
    }
    this.syncBuffers();
  }

  /** A step change. The window clears and refills, one cell per update. */
  setTier(tier: DetailTier): void {
    this.window.setTier(tier);
    this.syncBuffers();
  }

  stats(): DetailWindowStats {
    return this.window.stats();
  }

  /** Uploads the changed rows, and sets the mesh count to the rows in use. */
  private syncBuffers(): void {
    const range = this.window.takeDirtyRange();
    if (range !== null) {
      for (const attribute of this.attributes) {
        attribute.addUpdateRange(range.start * attribute.itemSize, (range.end - range.start) * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
    this.mesh.count = this.window.rowsInUse();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
