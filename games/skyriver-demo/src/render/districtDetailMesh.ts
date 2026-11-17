/**
 * @file districtDetailMesh.ts — the district detail rows as one instanced mesh.
 *
 * Draw-call budget: 1 (`skyriver.city.districtDetail`, opaque stage role).
 *
 * The mesh draws one unit box per row. The row data lives in the window (districtDetailWindow.ts),
 * which owns the typed arrays. This module wraps those arrays as instance attributes, so the GPU
 * reads the window's memory without a copy. A row's box is built in the vertex shader from its
 * centre, size and yaw. The instance matrix is not used.
 *
 * Atlas. The mesh reads the avenue sign atlas (signAtlas.ts) through one sampler, the texture that the
 * avenue sign material already holds. The window packs one atlas rectangle per row. A sign face and a
 * shopfront band sample that rectangle with textureGrad, so a far sign does not shimmer.
 */
import * as THREE from 'three';

import {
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
  SHOPFRONT_TONE_SPLIT,
  type DetailTier,
  type DetailWindowStats,
} from './districtDetailWindow';

/**
 * The linear level of a shopfront interior, before the shelves and the floor band. The T7u value was set by
 * the glass measurement in the evidence folder (display luminance of the glass mean, 0.10 to 0.22).
 */
const SHOPFRONT_GLASS_LEVEL = 0.04;
import { deriveSignAtlasLayout } from './signAtlas';
import { skyriverDeclareStageRole } from './stageRoles';

// T12h. The level of billboards (kind 3) and roof signs (kind 16) relative to their former level (1.0 and 1.05). Blade signs (2) keep 1.0.
const SIGN_BOARD_LEVEL_GAIN = 0.7;

export const SKYRIVER_DISTRICT_DETAIL_MESH_NAME = 'skyriver.city.districtDetail';

const SHADE_COUNT = DISTRICT_DETAIL_LOOK.shadeRgb.length;

const DETAIL_VERTEX = /* glsl */ `
attribute vec3 aDetailCentre;
attribute vec3 aDetailSize;
attribute vec4 aDetailMeta;
attribute vec4 aDetailLamp;
attribute vec4 aDetailSign;
attribute vec2 aDetailDistrict;

varying vec3 vLocal;
varying vec3 vNormalLocal;
varying vec3 vWorldPos;
varying vec3 vSizeM;
varying vec4 vMeta;
varying vec4 vLamp;
varying vec4 vSign;
varying float vDistrict;
varying float vDark;
varying float vThinCover;

uniform float uDrawingH;

#include <fog_pars_vertex>

// T15g. The minimum width of a thin lit row, in pixels, by kind. It is 0 when the row is not thin lit. A balcony strip
// (kind 7) is at least 1.3 px, and a crown row (kind 22) 1.2 px. A crown beacon (kind 14 with the cold ice shade, row 0) is at least 2 px. The others keep 1.2 px.
float thinMinPx( float kindIndex, float shadeRow ) {
  if ( kindIndex > 22.5 && ( abs( kindIndex - 23.0 ) < 0.5 || abs( kindIndex - 24.0 ) < 0.5
    || abs( kindIndex - 27.0 ) < 0.5 || abs( kindIndex - 37.0 ) < 0.5 || abs( kindIndex - 38.0 ) < 0.5 ) ) return 1.2;
  if ( abs( kindIndex - 7.0 ) < 0.5 ) return 1.3;
  if ( abs( kindIndex - 22.0 ) < 0.5 ) return 1.2;
  if ( abs( kindIndex - 14.0 ) < 0.5 && shadeRow < 0.5 ) return 2.0;
  return 0.0;
}

/**
 * T12c. A thin lit row (a rail, a roof edge light, a lantern string, a terrace post, a garden uplight) keeps a width
 * of at least 1.2 px on screen. Its thin axes grow about the centre when it would be thinner. It stays a line of
 * light at a distance, and it does not flicker. The projected width is the minimum size times the pixels per metre.
 */
vec3 thinGrownSize( vec3 size, vec4 viewCentre, float kindIndex, float shadeRow ) {
  float minPx = thinMinPx( kindIndex, shadeRow );
  if ( minPx <= 0.0 ) return size;
  float minDim = min( min( size.x, size.y ), size.z );
  float dist = max( - viewCentre.z, 1.0 );
  float pxPerM = projectionMatrix[ 1 ][ 1 ] * uDrawingH * 0.5 / dist;
  float grow = max( 1.0, minPx / max( minDim * pxPerM, 1e-4 ) );
  vec3 thinAxes = step( size, vec3( minDim + 1e-4 ) );
  return size * mix( vec3( 1.0 ), vec3( grow ), thinAxes );
}

/**
 * T12i. The share of a thin lit row's true light that its grown box holds. A row grown to its minimum width emits its level
 * times (true width / grown width), so the light of a far row fades to its average and does not stack into a sharp line.
 * It is 1 when the row is not grown. T15g: a balcony strip and a crown beacon keep their level (coverage 1).
 */
float thinCoverage( vec3 size, vec4 viewCentre, float kindIndex, float shadeRow ) {
  float minPx = thinMinPx( kindIndex, shadeRow );
  if ( minPx <= 0.0 ) return 1.0;
  if ( abs( kindIndex - 7.0 ) < 0.5 || abs( kindIndex - 14.0 ) < 0.5 ) return 1.0;
  float minDim = min( min( size.x, size.y ), size.z );
  float dist = max( - viewCentre.z, 1.0 );
  float pxPerM = projectionMatrix[ 1 ][ 1 ] * uDrawingH * 0.5 / dist;
  return clamp( minDim * pxPerM / minPx, 1e-3, 1.0 );
}

void main() {
  // Yaw p: the width axis is (cos p, -sin p) and the depth axis is (sin p, cos p) in x, z.
  float c = cos( aDetailMeta.x );
  float s = sin( aDetailMeta.x );
  vec4 viewCentre = viewMatrix * vec4( aDetailCentre, 1.0 );
  vec3 sizeM = thinGrownSize( aDetailSize, viewCentre, aDetailMeta.y, aDetailMeta.z );
  vThinCover = thinCoverage( aDetailSize, viewCentre, aDetailMeta.y, aDetailMeta.z );
  vec3 local = position * sizeM;
  // T15g. A plume leans downwind: its top moves a quarter of its height along the width axis.
  if ( abs( aDetailMeta.y - 46.0 ) < 0.5 ) local.x += ( position.y + 0.5 ) * sizeM.y * 0.25;
  vec3 world = aDetailCentre + vec3( local.x * c + local.z * s, local.y, - local.x * s + local.z * c );

  vLocal = position;
  vNormalLocal = normal;
  vWorldPos = world;
  vSizeM = sizeM;
  vMeta = aDetailMeta;
  vLamp = aDetailLamp;
  vSign = aDetailSign;
  vDistrict = aDetailDistrict.x;
  vDark = aDetailDistrict.y;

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
uniform sampler2D uSignAtlas;

varying vec3 vLocal;
varying vec3 vNormalLocal;
varying vec3 vWorldPos;
varying vec3 vSizeM;
varying vec4 vMeta;
varying vec4 vLamp;
varying vec4 vSign;
varying float vDistrict;
varying float vDark;
varying float vThinCover;

${SKYRIVER_OUTPUT_PARS_GLSL}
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

// A sign or a lamp head takes the colour of its own row, not the district hue. The luminance is kept, and the
// colour switch still mixes the colour to grey.
vec3 detailRowEmission( vec3 c ) {
  return mix( vec3( skyriverLinearY( c ) ), c, uDistrictColour );
}

// The atlas art of a face. uvFace runs 0 .. 1 across the face. rect is the atlas cell (u0, v0, u1, v1).
// The gradient of the atlas coordinate is the cell span times the gradient of uvFace, so a far face
// takes a blurred mip and does not shimmer. Returns .r for the lit lettering and .g for the accent.
vec2 atlasArt( vec2 uvFace, vec4 rect ) {
  vec2 span = rect.zw - rect.xy;
  vec2 cuv = mix( rect.xy, rect.zw, clamp( uvFace, 0.0, 1.0 ) );
  vec4 px = textureGrad( uSignAtlas, cuv, dFdx( uvFace ) * span, dFdy( uvFace ) * span );
  return px.rg;
}

// The soft light round the strokes: the same cell read at four times the gradient, so a coarser mip. It is
// the glow of a tube, the way the avenue sign halo spreads past its glyphs. Returns .r for the lettering.
float atlasGlow( vec2 uvFace, vec4 rect ) {
  vec2 span = rect.zw - rect.xy;
  vec2 cuv = mix( rect.xy, rect.zw, clamp( uvFace, 0.0, 1.0 ) );
  vec4 px = textureGrad( uSignAtlas, cuv, 4.0 * dFdx( uvFace ) * span, 4.0 * dFdy( uvFace ) * span );
  return px.r;
}

// T15b. A hash and a value noise in 3-D. They give the irregular outline of a tree canopy. No texture is read.
// The sine hash has a mean near 0.5. A product hash has a mean near 0.25, and it carved every canopy face away.
float detailHash3( vec3 p ) {
  return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 );
}

float canopyNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  float n00 = mix( detailHash3( i ), detailHash3( i + vec3( 1.0, 0.0, 0.0 ) ), f.x );
  float n10 = mix( detailHash3( i + vec3( 0.0, 1.0, 0.0 ) ), detailHash3( i + vec3( 1.0, 1.0, 0.0 ) ), f.x );
  float n01 = mix( detailHash3( i + vec3( 0.0, 0.0, 1.0 ) ), detailHash3( i + vec3( 1.0, 0.0, 1.0 ) ), f.x );
  float n11 = mix( detailHash3( i + vec3( 0.0, 1.0, 1.0 ) ), detailHash3( i + vec3( 1.0, 1.0, 1.0 ) ), f.x );
  return mix( mix( n00, n10, f.y ), mix( n01, n11, f.y ), f.z );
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
  vec2 uvFace = corner / max( faceSize, vec2( 0.01 ) );
  // T12h. The atlas u runs along local +z on an x face and along local +x on a z face, on both sides of the box.
  // A viewer in front of a face reads along up x n (n is the outward normal). Where the local u runs against that,
  // the art is flipped, so the lettering reads the right way from both sides of a sign.
  float artFlip = axis == 0 ? step( 0.5, vNormalLocal.x ) : ( axis == 2 ? step( vNormalLocal.z, -0.5 ) : 0.0 );
  vec2 artUv = vec2( mix( uvFace.x, 1.0 - uvFace.x, artFlip ), uvFace.y );
  // Metres from the nearest face edge.
  float edgeM = min( min( corner.x, faceSize.x - corner.x ), min( corner.y, faceSize.y - corner.y ) );
  // Approximate metres per pixel at this fragment.
  float pxM = max( 1e-3, length( fwidth( vWorldPos ) ) * 0.6 );

  float tone = 0.82 + 0.36 * seedU;
  // Structural rows are dark steel and concrete with no emission. The albedo is about 0.012 linear: it reads
  // as a dark frame. (T7t: it was 0.040 and 0.030, which showed as mid grey on a black street.)
  vec3 concrete = vec3( 0.012, 0.0125, 0.014 ) * tone;
  vec3 metal = vec3( 0.009, 0.010, 0.012 ) * tone * ( top ? 1.2 : 1.0 );
  vec3 base = concrete;
  vec3 emission = vec3( 0.0 );
  vec3 lampAdd = vec3( 0.0 );
  bool structural = true;

  if ( kind == 0 ) {
    // Shopfront: a lit glass strip with mullions every 2.6 m. The top fifth is a sign band that shows a
    // horizontal atlas cell in the shade colour. Sub-pixel mullions fade to their average.
    structural = false;
    base = concrete * 0.8;
    if ( large ) {
      float md = min( mod( corner.x, 2.6 ), 2.6 - mod( corner.x, 2.6 ) );
      float mullion = 1.0 - smoothstep( 0.02, 0.06, md );
      mullion = mix( 0.035, mullion, smoothstep( 1.0, 1.5, 0.09 / pxM ) );
      float v = corner.y / max( faceSize.y, 0.01 );
      vec3 pal = detailShade( shade );
      // The lit interior. Its tone comes from the row seed, one third each: a warm white, a cool white (hue about
      // 205 degrees), or the district shade at low level (SHOPFRONT_TONE_SPLIT in the TypeScript table). The level
      // is low, so the warm tone survives the filmic tone curve (T7u: the glass mean is about 0.15 display luminance).
      // It is brighter near the ceiling, has two dark shelves, and a dark floor band.
      vec3 glassTone = seedU < ${SHOPFRONT_TONE_SPLIT.warmBelow} ? vec3( 1.0, 0.66, 0.36 )
        : ( seedU < ${SHOPFRONT_TONE_SPLIT.coolBelow} ? vec3( 0.80, 0.91, 1.0 ) : pal * 0.6 );
      float ceilingLift = mix( 0.45, 1.0, smoothstep( 0.45, 0.95, v ) );
      float shelf = max( 1.0 - smoothstep( 0.012, 0.03, abs( v - 0.36 ) ), 1.0 - smoothstep( 0.012, 0.03, abs( v - 0.62 ) ) );
      float floorBand = mix( 0.15, 1.0, smoothstep( 0.08, 0.14, v ) );
      // T12f. A shopfront in the frontage band (its glass from the deck to 6 m) is dimmer: the bays are darker than the signs.
      float bandDim = ( vWorldPos.y - vLamp.w ) < 6.0 ? 0.6 : 1.0;
      vec3 interior = glassTone * ${SHOPFRONT_GLASS_LEVEL} * ceilingLift * ( 1.0 - 0.8 * shelf ) * floorBand * bandDim;
      // Dark tinted glass: a faint sheen, and no light on the mullions.
      emission = detailRowEmission( interior * ( 1.0 - mullion ) + vec3( 0.004, 0.005, 0.006 ) * ( 1.0 - mullion ) );
      if ( vSign.z > vSign.x ) {
        float signBand = smoothstep( 0.79, 0.81, v );
        vec2 uvBand = vec2( artUv.x, clamp( ( v - 0.8 ) / 0.18, 0.0, 1.0 ) );
        vec2 art = atlasArt( uvBand, vSign );
        vec3 signCol = mix( pal * 0.03, pal * ( 0.36 + 0.14 * art.g ), art.r );
        emission = mix( emission, detailRowEmission( signCol ), signBand );
      }
    }
  } else if ( kind == 2 || kind == 3 || kind == 16 ) {
    // Blade sign (2), billboard (3) and roof sign (16): a sign face with real lettering from the atlas.
    // A dark case runs round the rim, then a thin lit border, then the art. A dark sign is off: its
    // field is black and its border is faint. The roof sign is a little brighter.
    structural = false;
    base = concrete * 0.6;
    if ( large ) {
      vec3 pal = detailShade( shade );
      vec2 art = atlasArt( artUv, vSign );
      float glow = atlasGlow( artUv, vSign );
      float on = 1.0 - vDark;
      float caseM = smoothstep( 0.05, 0.07, edgeM );
      float borderM = caseM * ( 1.0 - smoothstep( 0.12, 0.15, edgeM ) );
      float artM = smoothstep( 0.13, 0.16, edgeM );
      // Light on dark. The shade hue is kept at unit luminance, so each lit part has the same luminance:
      // the field 0.004 (near black), the tube border 0.45, the strokes 0.48, and a glow of 0.20 round them.
      // The lower gain keeps the strokes in their hue after the tone map, where a bright tube turns white.
      vec3 tube = pal / max( skyriverLinearY( pal ), 1e-3 );
      vec3 caseCol = vec3( 0.004, 0.004, 0.005 );
      vec3 borderCol = tube * mix( 0.06, 0.45, on );
      vec3 field = tube * 0.004;
      vec3 lit = tube * ( 0.48 * art.r + 0.20 * glow ) * on;
      vec3 face = field + lit;
      face = mix( face, tube * 0.01, vDark );
      vec3 col = mix( caseCol, borderCol, borderM );
      col = mix( col, face, artM );
      float gain = kind == 2 ? 1.0 : ( kind == 16 ? 1.05 : 1.0 ) * ${SIGN_BOARD_LEVEL_GAIN.toFixed(2)};
      emission = detailRowEmission( col * gain );
    }
  } else if ( kind == 1 ) {
    // T12i. Awning: a dark canopy over its shopfront. Its front lip is a thin band (0.06 m) at the foot of the outward
    // face, lit in the district lamp colour. The underside takes a soft light: the light that falls on the wall below.
    // A lip under 1.5 px fades to its average (the band is 0.2 of the 0.3 m face).
    structural = false;
    base = concrete * 0.5;
    bool awningFront = axis == 2 && vNormalLocal.z > 0.0;
    float lipVis = smoothstep( 1.0, 1.5, 0.06 / pxM );
    float lipBand = awningFront ? 1.0 - smoothstep( 0.03, 0.06, corner.y ) : 0.0;
    emission = detailRowEmission( vLamp.rgb * 0.5 ) * mix( 0.2, lipBand, lipVis );
    // The soft light is brightest at the wall (local -z, the back of the canopy) and falls toward the outer edge.
    float fromWall = ( vLocal.z + 0.5 ) * S.z;
    float wallLight = 0.004 + 0.010 * ( 1.0 - smoothstep( 0.0, S.z, fromWall ) );
    if ( axis == 1 && vNormalLocal.y < 0.0 ) emission += detailRowEmission( vLamp.rgb * wallLight );
  } else if ( kind == 7 ) {
    // Balcony slab: a warm rail light along the outer edge. The outer face is lit, and so is a strip on the
    // top edge. Local +z is outward, because the depth axis points along the facade normal.
    float outerM = ( 0.5 - vLocal.z ) * S.z;
    float outerFace = axis == 2 && vNormalLocal.z > 0.0 ? 1.0 : 0.0;
    float topEdge = top ? 1.0 - smoothstep( 0.06, 0.12, outerM ) : 0.0;
    // T15g. A warm rose strip under the outer edge (0.3 to 0.5 display), at least 1.3 px (see thinMinPx).
    emission = vec3( 1.0, 0.42, 0.55 ) * max( outerFace, topEdge ) * 1.0;
  } else if ( kind == 9 ) {
    // Terrace light: a small warm point at the face centre.
    structural = false;
    base = concrete * 0.6;
    vec2 q = ( corner - faceSize * 0.5 ) / max( faceSize * 0.5, vec2( 0.05 ) );
    float glow = exp( - 3.0 * dot( q, q ) );
    emission = vec3( 1.0, 0.7, 0.42 ) * glow * 1.6;
  } else if ( kind == 14 ) {
    // Beacon: a steady point. It does not flash. A red beacon (rose shade) keeps its red in every colour mode. T15b: a
    // crown beacon has the cold white shade (row 0), and it is white.
    structural = false;
    base = concrete * 0.6;
    float coldBeacon = step( shade, 0.5 );
    vec3 beaconCol = mix( vec3( 1.2, 0.05, 0.04 ), vec3( 0.9, 0.95, 1.0 ) * 1.6, coldBeacon );
    emission = beaconCol * ( top ? 1.0 : 0.55 );
  } else if ( kind == 8 ) {
    // Planter: dark green, darker than the street. It takes no lamp light.
    structural = false;
    base = vec3( 0.006, 0.024, 0.010 ) * tone * ( top ? 1.4 : 1.0 );
  } else if ( kind == 18 ) {
    // Garden: dark green. Its low planter top carries three small warm path lights, placed from the row seed.
    structural = false;
    base = vec3( 0.006, 0.024, 0.010 ) * tone * ( top ? 1.4 : 1.0 );
    if ( top && S.y < 1.5 ) {
      float lights = 0.0;
      for ( int i = 0; i < 3; i ++ ) {
        float fi = float( i );
        vec2 p = vec2( fract( seedU * ( 7.31 + 3.17 * fi ) ), fract( seedU * ( 11.9 + 5.43 * fi ) ) );
        vec2 d = ( uvFace - p ) * faceSize;
        lights += exp( - dot( d, d ) / 0.02 );
      }
      emission = vec3( 1.0, 0.66, 0.36 ) * lights * 1.2;
    }
  } else if ( kind == 20 ) {
    // Lamp post: a dark steel pole. It stands in the light of its pool, so it takes the lamp light.
    base = metal;
  } else if ( kind == 21 ) {
    // Lamp head: a small box on the pole top. An off lamp has shade 255 and gives no light.
    structural = false;
    base = metal * 1.5;
    if ( shade < 127.5 ) {
      vec3 pal = detailShade( shade );
      emission = detailRowEmission( pal );
    }
  } else if ( kind == 17 ) {
    // Crane: dark steel. A red warning tip sits on the mast top (a top face of a tall mast) and on the jib
    // end (an end face of a long jib). The tip is a small disc on its face, so it does not need a row.
    base = metal * 0.9;
    float tip = 0.0;
    if ( top && S.y > 5.0 ) tip = 1.0;
    if ( axis == 0 && abs( vLocal.x ) > 0.49 && S.x > 5.0 ) tip = 1.0;
    float tipM = length( corner - faceSize * 0.5 );
    emission = vec3( 1.2, 0.05, 0.04 ) * tip * ( 1.0 - smoothstep( 0.2, 0.45, tipM ) );
  } else if ( kind == 5 || kind == 6 || kind == 12 || kind == 13 || kind == 15 || kind == 19 ) {
    // Duct (5), vent (6), water tank (12), antenna (13), helipad (15), needle (19): metal.
    base = metal;
  }

  // T12c signature parts (kinds 22 to 38). A dark part is structural, or it has no lamp ambient. A lit part takes
  // its own shade: a sign shade, or the lamp row of its district (see the shade rule in world/districtDetail.ts).
  if ( kind >= 22 ) {
    vec3 palT = detailShade( shade );
    vec3 tubeT = palT / max( skyriverLinearY( palT ), 1e-3 );
    vec3 lampCol = vLamp.rgb;
    float yM = ( vLocal.y + 0.5 ) * S.y;
    bool sideFace = axis != 1;
    if ( kind == 22 ) {
      // Needle crown: dark steel, with a cold light strip on the two faces that face along x (the district lamp colour).
      base = metal * 1.2;
      float strip = sideFace && axis == 0 ? 1.0 - smoothstep( 0.22, 0.32, abs( vLocal.z ) * S.z ) : 0.0;
      // T15g. A fin is a 1 m square row on a tier corner (see placeNeedleCrown), and the needle is 1 m square too. Both are
      // cold white at 0.5. The tiers are dark steel.
      bool fin = S.x < 1.2 && S.z < 1.2;
      emission = lampCol * 0.90 * strip + ( fin ? vec3( 0.8, 0.9, 1.0 ) * 0.5 : vec3( 0.0 ) );
    } else if ( kind == 23 ) {
      // Terrace rail: a thin rose or violet line. Its level is between the lamp pools and the sign strokes.
      structural = false;
      base = concrete * 0.6;
      emission = detailRowEmission( tubeT * 0.30 );
    } else if ( kind == 24 ) {
      // Terrace lamp: a small warm point on a setback.
      structural = false;
      base = concrete * 0.6;
      emission = detailRowEmission( tubeT * 0.90 );
    } else if ( kind == 25 || kind == 48 ) {
      // Garden edge (25) and green roof (48, T15b): a dark planter, mottled by 3-D noise so it reads as foliage.
      structural = false;
      float leaf = canopyNoise( vec3( corner * 0.7, seedU * 13.0 ) );
      base = vec3( 0.006, 0.030, 0.012 ) * tone * ( top ? 1.4 : 1.0 ) * ( 0.6 + 0.8 * leaf );
    } else if ( kind == 26 || kind == 44 ) {
      // T15g. Tree canopy: garden canopies (26) and street trees (44). A canopy is a closed box: no face loses its
      // border, so the faces meet and the scene does not show through the mass. The upper edge of a side face is
      // ragged only when the camera is below that fragment: then the top face is not in view, and the cut shows the
      // sky behind it as a lumpy outline. A cluster of canopies of different sizes gives the lumps from above. A
      // street tree also has a trunk row under 1 m wide. The canopy is mottled deep green. Its lower edge takes a teal light from below
      // (the district lamp colour), and its garden canopy has 3 to 8 small warm lights on its side faces.
      structural = false;
      if ( kind == 44 && S.x < 1.0 ) {
        base = vec3( 0.020, 0.014, 0.010 ) * tone;
      } else {
        // The upper edge of a side face: a fragment above a noisy line is cut, only when the camera is below it.
        float topN = canopyNoise( vLocal * 2.2 + vec3( seedU * 4.0, 1.0, 2.0 ) );
        bool cameraBelow = cameraPosition.y < vWorldPos.y;
        if ( ! top && cameraBelow && yM > S.y * ( 0.80 + 0.40 * ( topN - 0.5 ) ) ) discard;
        float mottle = 0.70 + 0.60 * canopyNoise( vLocal * 4.5 + vec3( seedU * 3.0 ) );
        // T15g. The canopy is deep green at night: about 0.05 to 0.12 display on its lit side (measured).
        base = vec3( 0.002, 0.009, 0.004 ) * tone * mottle * ( top ? 1.3 : 1.0 );
        float lampLow = kind == 44 ? 0.06 : 0.12;
        emission = lampCol * 0.03 * exp( - yM / 2.5 ) + lampCol * lampLow * exp( - yM / 0.7 );
        if ( kind == 26 && ! top && axis != 1 ) {
          float nL = 3.0 + floor( fract( seedU * 17.3 ) * 6.0 );
          float rM = max( 0.35, 0.65 * pxM );
          for ( int i = 0; i < 8; i ++ ) {
            float fi = float( i );
            if ( fi < nL ) {
              vec2 p = vec2( 0.15 + 0.7 * fract( seedU * ( 7.31 + 3.17 * fi ) ), 0.15 + 0.7 * fract( seedU * ( 11.9 + 5.43 * fi ) ) );
              vec2 d = ( uvFace - p ) * faceSize;
              emission += vec3( 1.0, 0.66, 0.36 ) * 0.9 * exp( - dot( d, d ) / ( rM * rM ) );
            }
          }
        }
      }
    } else if ( kind == 27 ) {
      // Garden uplight: a small teal point at a tree foot.
      structural = false;
      base = concrete * 0.6;
      emission = detailRowEmission( tubeT * 0.90 );
    } else if ( kind == 28 ) {
      // T15g. Vine: a dark green curtain on a facade, with lighter leaf speckle. Its lower end is ragged: a fragment
      // within 1.5 m of the foot is discarded where the noise is low.
      structural = false;
      float ragged = 1.5 * canopyNoise( vec3( corner.x * 0.8, 0.0, seedU * 7.0 ) );
      if ( corner.y < ragged ) discard;
      float speck = canopyNoise( vec3( corner * 2.2, seedU * 5.0 ) );
      // T15g. The vine curtain is 0.04 to 0.09 display (measured), with lighter leaves (the speckle).
      base = vec3( 0.0025, 0.012, 0.0045 ) * tone * ( 0.55 + 0.9 * speck );
    } else if ( kind == 29 ) {
      // T15g. Stack: dark steel with three rings of red warning lights, at 30, 55 and 80 % of its height. A ring is at least
      // 1.5 px tall (its half width grows with the pixel size). A sodium rim lights the top 1.5 m and the vertical corners.
      base = metal * 1.2;
      float rw = max( 0.4, 0.8 * pxM );
      float ring = 0.0;
      for ( int i = 0; i < 3; i ++ ) {
        float fi = float( i );
        float yk = S.y * ( 0.30 + 0.25 * fi );
        ring += 1.0 - smoothstep( rw, rw + 0.25, abs( yM - yk ) );
      }
      ring *= sideFace ? 1.0 : 0.0;
      float mouth = max( axis == 1 && top ? 1.0 : 0.0, sideFace && yM > S.y - 1.5 ? 1.0 : 0.0 );
      float cornerLit = sideFace ? 1.0 - smoothstep( 0.25, 0.45, min( corner.x, faceSize.x - corner.x ) ) : 0.0;
      emission = vec3( 1.2, 0.05, 0.04 ) * 0.75 * ring + lampCol * ( 0.35 * mouth + 0.30 * cornerLit );
    } else if ( kind == 30 ) {
      // T15g. Gantry: dark steel. A boom (S.x over 20 m) is a truss: a diagonal lattice on its side faces, 4 m per cell.
      // A work light hangs under the boom every 10 m (at least 1.3 px). The legs carry amber hazard stripes on their sides.
      float along = ( vLocal.x + 0.5 ) * S.x;
      bool boom = S.x > 20.0;
      float yBoom = ( vLocal.y + 0.5 ) * S.y;
      float lattice = 1.0 - smoothstep( 0.04, 0.10, abs( fract( ( along + yBoom ) / 4.0 + 0.5 ) - 0.5 ) );
      base = metal * ( boom && axis == 2 ? 1.0 + 1.2 * lattice : 1.1 );
      float rL = max( 0.3, 0.65 * pxM );
      float dd = abs( fract( along / 10.0 + 0.5 ) - 0.5 ) * 10.0;
      float zc = vLocal.z * S.z;
      float work = boom && axis == 1 && vNormalLocal.y < 0.0 ? exp( - ( dd * dd + zc * zc ) / ( rL * rL ) ) : 0.0;
      float legEdge = S.y > 10.0 && sideFace ? 1.0 - smoothstep( 0.25, 0.45, min( corner.x, faceSize.x - corner.x ) ) : 0.0;
      float hazard = S.y > 10.0 && sideFace && ! boom ? step( 0.5, fract( ( yM + corner.x ) / 1.5 ) ) : 0.0;
      emission = lampCol * 0.90 * 0.7 * work + lampCol * 0.30 * legEdge + vec3( 0.9, 0.6, 0.05 ) * 0.25 * hazard;
    } else if ( kind == 31 ) {
      // Pipe: dark steel, with a flange every 6 m (a lighter collar) and a continuous sodium rim on its underside.
      float alongM = S.x > S.z ? ( vLocal.x + 0.5 ) * S.x : ( vLocal.z + 0.5 ) * S.z;
      float dFl = abs( fract( alongM / 6.0 + 0.5 ) - 0.5 ) * 6.0;
      float flange = 1.0 - smoothstep( 0.2, 0.3, dFl );
      base = metal * ( 1.2 + 1.2 * flange );
      emission = ( axis == 1 && vNormalLocal.y < 0.0 ) ? lampCol * 0.45 : vec3( 0.0 );
    } else if ( kind == 32 ) {
      // T15b. Atrium band (civic-arcology): a glazed atrium at night. The front face is a warm interior that is brighter
      // near the bottom and darker toward the top. Vertical mullions run every 5 m, and two floor slabs cross the face.
      // A dark frame of 0.3 m runs along the top and the bottom. Sub-pixel mullions and slabs fade to their average.
      // The side faces keep the faint fin pattern (every 1.5 m).
      structural = false;
      float fins = sideFace ? 0.88 + 0.12 * smoothstep( 0.30, 0.45, abs( fract( ( vLocal.x + 0.5 ) * S.x / 1.5 ) - 0.5 ) ) : 0.0;
      float detailVis = smoothstep( 1.0, 1.5, 0.12 / pxM );
      float edgeV = min( corner.y, faceSize.y - corner.y );
      float frameMask = large ? smoothstep( 0.27, 0.33, edgeV ) : 0.0;
      float mullionDist = abs( fract( corner.x / 5.0 + 0.5 ) - 0.5 ) * 5.0;
      // A mullion is 0.1 m in 5 m, and a slab is 0.08 m in 6 m to 9 m: the faded level is their average.
      float mullion = mix( 0.98, smoothstep( 0.05, 0.10, mullionDist ), detailVis );
      float slabDist = min( abs( corner.y - faceSize.y / 3.0 ), abs( corner.y - 2.0 * faceSize.y / 3.0 ) );
      float slab = mix( 0.97, smoothstep( 0.04, 0.08, slabDist ), detailVis );
      float height01 = clamp( corner.y / max( faceSize.y, 0.01 ), 0.0, 1.0 );
      float warmth = mix( 0.40, 1.0, 1.0 - smoothstep( 0.0, 1.0, height01 ) );
      vec3 warm = vec3( 1.0, 0.74, 0.46 );
      float faceLevel = 0.050 * warmth * mullion * slab * frameMask;
      emission = large ? detailRowEmission( warm * faceLevel ) : detailRowEmission( tubeT * 0.22 * fins );
    } else if ( kind == 33 ) {
      // Portal: a lit frame of the district lamp row.
      structural = false;
      emission = detailRowEmission( tubeT * 0.30 );
    } else if ( kind == 34 ) {
      // Colonnade pillar: dark stone, with a warm uplight at its foot.
      base = vec3( 0.022, 0.022, 0.024 ) * tone;
      emission = lampCol * 0.25 * exp( - yM / 3.0 );
    } else if ( kind == 35 ) {
      // Stall: a dark booth with a faint warm front.
      structural = false;
      base = concrete * 0.8;
      emission = lampCol * 0.10 * ( sideFace ? 1.0 : 0.0 );
    } else if ( kind == 36 ) {
      // Lantern: a warm sign-shade point under a stall canopy.
      structural = false;
      base = concrete * 0.6;
      emission = detailRowEmission( tubeT * 0.90 );
    } else if ( kind == 37 ) {
      // Lantern string: a thin wire with a light point every 2 m along its length.
      structural = false;
      float along = ( vLocal.x + 0.5 ) * S.x;
      float dd = abs( fract( along / 2.0 + 0.5 ) - 0.5 ) * 2.0;
      float dot2 = 1.0 - smoothstep( 0.10, 0.35, dd );
      emission = detailRowEmission( tubeT * ( 0.10 + 0.80 * dot2 ) );
    } else if ( kind == 38 ) {
      // Roof edge light: a thin dim line of the district lamp row.
      structural = false;
      emission = detailRowEmission( tubeT * 0.18 );
    } else if ( kind == 45 ) {
      // T15b. Terrace rail post or bar: dark steel.
      structural = true;
      base = metal * 1.2;
    } else if ( kind == 46 ) {
      // T15g. Plume above a stack: a soft card 30 to 60 m wide and 80 to 200 m tall. Its edges fade to zero at the quad edge
      // (the fraction of the card, not metres). It is lit orange from below, and brightest at its foot. It is mottled by 3-D noise.
      structural = false;
      base = vec3( 0.0 );
      float yy = clamp( vLocal.y + 0.5, 0.0, 1.0 );
      vec2 edgeF = min( uvFace, 1.0 - uvFace );
      float soft = smoothstep( 0.0, 0.3, min( edgeF.x, edgeF.y ) );
      float mottleS = 0.55 + 0.45 * canopyNoise( vec3( vLocal * 4.0 + vec3( seedU * 5.0 ) ) );
      // This mesh is opaque and writes depth, so a plume cannot use alpha. Its coverage comes from a screen-door
      // discard: a fragment stays when the coverage is above an interleaved gradient noise threshold. Zero coverage
      // at the quad edge keeps the scene behind the plume and writes no depth there.
      float cover = soft * mottleS * ( 1.0 - 0.6 * yy );
      float door = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      if ( cover <= door ) discard;
      emission = vec3( 1.0, 0.45, 0.15 ) * 0.10 * ( 1.0 - 0.75 * yy );
    } else if ( kind == 47 ) {
      // T15b. Warning light on a stack top: a steady red point, as a beacon.
      structural = false;
      base = concrete * 0.6;
      emission = vec3( 1.2, 0.05, 0.04 ) * 1.2;
    } else if ( kind == 39 ) {
      // T12i. Entrance: a recess darker than its lit frame. The frame is a band of about 0.3 m at the edge of the front
      // face. A soft pool of the shade colour lies on the lower front face, where the light falls on the ground in front.
      // A frame under 1.5 px fades to its average (about 0.03 over the face).
      structural = false;
      base = concrete * 0.5;
      float frameVis = smoothstep( 1.0, 1.5, 0.1 / pxM );
      float frameM = large ? 1.0 - smoothstep( 0.22, 0.32, edgeM ) : 0.0;
      float recess = large ? 0.006 : 0.0;
      float entrancePool = ( large && axis == 2 && vNormalLocal.z > 0.0 ) ? exp( - corner.y * corner.y / 0.25 ) : 0.0;
      emission = detailRowEmission( tubeT * ( recess + 0.3 * mix( 0.032, frameM, frameVis ) + 0.10 * entrancePool ) );
    } else if ( kind == 40 ) {
      // T12i. Shutter: dark steel slats 0.3 m high (a faint light and dark rhythm), a thin frame at the edges, and a thin
      // lit line at the foot in the district lamp colour. A slat or a line under 1.5 px fades to its average.
      structural = false;
      float slatVis = smoothstep( 1.0, 1.5, 0.3 / pxM );
      float slatPhase = fract( corner.y / 0.3 );
      float slat = mix( 0.915, 0.83 + 0.17 * abs( 2.0 * slatPhase - 1.0 ), slatVis );
      float shutterFrame = large ? 1.0 - smoothstep( 0.05, 0.09, edgeM ) : 0.0;
      base = vec3( 0.010, 0.011, 0.013 ) * tone * slat * ( 1.0 + 0.8 * shutterFrame );
      float footVis = smoothstep( 1.0, 1.5, 0.1 / pxM );
      float foot = large ? 1.0 - smoothstep( 0.06, 0.10, corner.y ) : 0.0;
      emission = lampCol * 0.55 * mix( 0.022, foot, footVis );
    } else if ( kind == 41 ) {
      // T12i. Loading door: five dark panels of 0.84 m, a frame of dim amber warning stripes at the two sides, and a small
      // lamp above the door with a short pool of its light on the door. Panels and stripes under 1.5 px fade to their average.
      structural = false;
      float panelVis = smoothstep( 1.0, 1.5, 0.84 / pxM );
      float panelPhase = fract( corner.y / 0.84 );
      float seam = 1.0 - smoothstep( 0.0, 0.04, min( panelPhase, 1.0 - panelPhase ) * 0.84 );
      float panelShade = mix( 0.97, 1.0 - 0.35 * seam, panelVis );
      base = vec3( 0.012, 0.013, 0.015 ) * tone * panelShade;
      float sideM = large ? min( corner.x, faceSize.x - corner.x ) : 1.0;
      float side = large ? 1.0 - smoothstep( 0.18, 0.22, sideM ) : 0.0;
      float stripeVis = smoothstep( 1.0, 1.5, 0.25 / pxM );
      float stripe = step( 0.5, fract( ( corner.x + corner.y ) / 0.25 ) );
      vec3 amber = vec3( 1.0, 0.55, 0.14 ) * 0.10 * mix( 0.11, stripe, stripeVis ) * side;
      float lampY = faceSize.y - 0.12;
      vec2 lp = corner - vec2( faceSize.x * 0.5, lampY );
      float lampSpot = large ? exp( - dot( lp, lp ) / 0.01 ) : 0.0;
      vec2 pp = vec2( corner.x - faceSize.x * 0.5, max( lampY - corner.y, 0.0 ) );
      float pool = large ? exp( - pp.x * pp.x / 0.36 - pp.y * pp.y / 1.0 ) : 0.0;
      emission = lampCol * ( 0.9 * lampSpot + 0.10 * pool ) + amber;
    } else if ( kind == 42 ) {
      // T12f. Utility box: a dark metal cabinet. One in three has a small status light on its front face (seed below 1/3).
      base = metal * 1.6;
      vec2 sp = corner - vec2( faceSize.x * 0.8, faceSize.y * 0.7 );
      float status = ( large && seedU < 0.34 ) ? exp( - dot( sp, sp ) / 0.02 ) : 0.0;
      emission = lampCol * 1.5 * status;
    } else if ( kind == 43 ) {
      // T12f. Parked flier: a dark body with two small lights on each end face. Most have red tail lights (seed below
      // 0.67); the others have two dim white headlights.
      base = vec3( 0.011, 0.012, 0.014 ) * tone;
      float lightsOn = 0.0;
      if ( axis == 0 ) {
        vec2 l1 = corner - vec2( faceSize.x * 0.22, faceSize.y * 0.45 );
        vec2 l2 = corner - vec2( faceSize.x * 0.78, faceSize.y * 0.45 );
        lightsOn = exp( - dot( l1, l1 ) / 0.012 ) + exp( - dot( l2, l2 ) / 0.012 );
      }
      vec3 lightCol = seedU < 0.67 ? vec3( 1.2, 0.05, 0.04 ) : vec3( 0.9, 0.95, 1.0 ) * 0.9;
      emission = lightCol * 0.8 * lightsOn;
    }
  }

  // Roof units, water tanks and helipads: a faint rim of the district lamp colour on the top face, so each one reads
  // from above (the roofs of the districts were flat black boxes without it).
  if ( kind == 11 || kind == 12 || kind == 15 ) {
    float rim = top ? 1.0 - smoothstep( 0.2, 0.5, edgeM ) : 0.0;
    emission += vLamp.rgb * 0.05 * rim;
  }

  if ( structural ) {
    // Rows near the deck take the lamp colour of their district. The light is strongest at the deck
    // height and gone about 30 m above it.
    float lampK = 1.0 - smoothstep( 0.0, 30.0, vWorldPos.y - vLamp.w );
    vec3 lampCol = mix( vec3( 1.0 ), vLamp.rgb, uDistrictColour );
    lampAdd = lampCol * 0.035 * lampK * ( top ? 0.6 : 0.75 );
  }

  // T12i. A thin lit row grown to 1.2 px keeps its true share of the light (see thinCoverage in the vertex stage).
  if ( kind == 23 || kind == 24 || kind == 27 || kind == 37 || kind == 38 ) emission *= vThinCover;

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
export const SKYRIVER_DETAIL_MAX_CAPACITY = 120000;

export interface SkyriverDistrictDetailMeshOptions {
  readonly seed: number;
  /** The row limit the buffers are allocated for. It must be the largest tier capacity. */
  readonly maxCapacity: number;
  readonly tier: DetailTier;
  readonly colourSwitch: SkyriverDistrictColourSwitch;
  /**
   * The avenue sign atlas texture, the one the avenue sign material samples. The mesh reads it and does
   * not own it: the caller disposes it.
   */
  readonly atlas: THREE.Texture;
}

export class SkyriverDistrictDetailMesh {
  readonly window: DistrictDetailWindow;
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  private readonly attributes: readonly THREE.InstancedBufferAttribute[];
  private booted = false;
  private readonly drawingSize = new THREE.Vector2();

  constructor({ seed, maxCapacity, tier, colourSwitch, atlas }: SkyriverDistrictDetailMeshOptions) {
    installSkyriverFogChunks();
    this.window = new DistrictDetailWindow({ seed, maxCapacity, tier, signLayout: deriveSignAtlasLayout() });
    const b = this.window.buffers;

    const box = new THREE.BoxGeometry(1, 1, 1);
    const centre = new THREE.InstancedBufferAttribute(b.centre, DISTRICT_DETAIL_FLOATS.centre);
    const size = new THREE.InstancedBufferAttribute(b.size, DISTRICT_DETAIL_FLOATS.size);
    const meta = new THREE.InstancedBufferAttribute(b.meta, DISTRICT_DETAIL_FLOATS.meta);
    const lamp = new THREE.InstancedBufferAttribute(b.lamp, DISTRICT_DETAIL_FLOATS.lamp);
    const sign = new THREE.InstancedBufferAttribute(b.sign, DISTRICT_DETAIL_FLOATS.sign);
    const district = new THREE.InstancedBufferAttribute(b.district, DISTRICT_DETAIL_FLOATS.district);
    box.setAttribute('aDetailCentre', centre);
    box.setAttribute('aDetailSize', size);
    box.setAttribute('aDetailMeta', meta);
    box.setAttribute('aDetailLamp', lamp);
    box.setAttribute('aDetailSign', sign);
    box.setAttribute('aDetailDistrict', district);
    this.attributes = Object.freeze([centre, size, meta, lamp, sign, district]);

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
        uSignAtlas: { value: atlas },
        uDrawingH: { value: 1080 },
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
    // The drawing buffer height, for the 1.2 px rule of the thin lit rows. The renderer is read at draw time.
    this.mesh.onBeforeRender = (renderer: THREE.WebGLRenderer) => {
      renderer.getDrawingBufferSize(this.drawingSize);
      this.material.uniforms.uDrawingH!.value = this.drawingSize.y;
    };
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

  /** Frees the geometry and the material. The atlas texture belongs to the caller and is not freed here. */
  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
