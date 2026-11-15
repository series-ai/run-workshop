import { withoutSpidermanInteriors } from './spidermanInteriorShaderHistory';

interface NameShaderDelta {
  readonly id: string;
  readonly original: string;
  readonly approved: string;
}

const emissionAttribute = 'attribute float aEmissionAllowed; // R31: equipment has no self-emission\n';
const emissionVarying = 'flat varying float vEmissionAllowed;\n';
const emissionAssignment = '  vEmissionAllowed = aEmissionAllowed;\n';
const layerAttributeAnchor = 'attribute vec3 aSize;   // width, height, depth in metres\nattribute float aBuilding; // R16 per-building identity seed (interior culture)\n';
const layerVaryingAnchor = 'varying float vBuilding;\n';
const layerAssignmentAnchor = '  vBuilding = aBuilding;\n';
const faceOffset = '  // Per-face offset so opposite facades never mirror each other.\n';
const interiorStrength = '  float S = clamp( uInteriorStrength * interiorDepthMix * grazingFade * vIsSide * vEmissionAllowed, 0.0, 1.0 );\n';
const shellStrength = '  S = clamp( uInteriorStrength * lod2Shell * grazingFade * vIsSide * vEmissionAllowed, 0.0, 1.0 );\n';
const nameMask = `  // Reserve the whole intersecting pane cell, including its unresolved mean.
  float nameBayInteriorMask = 1.0;
  if ( abs( vNameBay.z ) > 0.001 ) {
    float nameFace = ( vNameBay.z > 0.0 ? 0.0 : 2.0 ) + ( vNameBay.w > 0.0 ? 0.0 : 1.0 );
    if ( abs( vFaceId - nameFace ) < 0.5 ) {
      vec2 nameHalf = abs( vNameBay.zw );
      vec2 paneMin = vSurf - pane.uv * pane.roomSize;
      vec2 paneMax = paneMin + pane.roomSize;
      float namePaneOverlap = step( paneMin.x, vNameBay.x + nameHalf.x )
        * step( vNameBay.x - nameHalf.x, paneMax.x )
        * step( paneMin.y, vNameBay.y + nameHalf.y )
        * step( vNameBay.y - nameHalf.y, paneMax.y );
      nameBayInteriorMask = 1.0 - namePaneOverlap;
      paneStepMask *= nameBayInteriorMask;
    }
  }
`;

/** Exact inverse of the accepted name reservation changes. Old fixture data stays unchanged. */
export const BUILDING_NAME_SHADER_DELTAS: Readonly<Record<'towerVertex' | 'towerFragment', readonly NameShaderDelta[]>> = {
  towerVertex: [
    { id: 'unused-layer-attribute', original: layerAttributeAnchor.replace('attribute float aBuilding;', 'attribute float aLayer; // R15 far-city depth layer (0 = near city)\nattribute float aBuilding;'), approved: layerAttributeAnchor },
    { id: 'unused-layer-varying', original: 'varying float vLayer;\n' + layerVaryingAnchor, approved: layerVaryingAnchor },
    { id: 'unused-layer-assignment', original: '  vLayer = aLayer;\n' + layerAssignmentAnchor, approved: layerAssignmentAnchor },
    // Accepted at 0b60dc58 (street numbers share aNameBay for urban masses). Earlier text: BUILDING_NAME_SHADER_SUPERSEDED.
  { id: 'attribute', original: emissionAttribute, approved: emissionAttribute + `// aNameBay: centre U/Y and signed face half-extents of an avenue sign bay. An urban mass (aDistrict >= 4.5)
// has no name bay, so its slot carries the T5b street numbers instead: lots per side, alley, street and
// lamp spacing, metres. Zero for a stage box. See SkyriverCity.writeTowers.
attribute vec4 aNameBay;
` },
    { id: 'varying', original: emissionVarying, approved: emissionVarying + 'flat varying vec4 vNameBay;\n' },
    // Accepted at 0b60dc58 and 96d29439 (T5b and T5c name-bay split). Earlier text: BUILDING_NAME_SHADER_SUPERSEDED.
  { id: 'assignment', original: emissionAssignment, approved: emissionAssignment + `  // T5b: the split of aNameBay. Avenue masses keep their name bay. Urban masses hold street numbers.
  bool urbanMass = aDistrict >= 4.5;
  vNameBay = urbanMass ? vec4( 0.0 ) : aNameBay;
  // T5c: an urban instance packs its frame into the same slots. aNameBay.x = role * 1000 + lots * 100 + lamp
  // spacing (exact integers), aNameBay.yzw = alley, street and deck width, aStepEdges.zw = the deck centre.
  float urbanRole = urbanMass ? floor( aNameBay.x / 1000.0 ) : 0.0;
  vStreetGrid = urbanMass ? vec4( mod( floor( aNameBay.x / 100.0 ), 10.0 ), aNameBay.y, aNameBay.z, mod( aNameBay.x, 100.0 ) ) : vec4( 0.0 );
  vDeckFrame = urbanMass ? vec4( aStepEdges.zw, aNameBay.w, urbanRole ) : vec4( 0.0 );
` },
  ],
  towerFragment: [
    { id: 'unused-layer-varying', original: 'varying float vLayer;\n' + layerVaryingAnchor, approved: layerVaryingAnchor },
    { id: 'varying', original: emissionVarying, approved: emissionVarying + 'flat varying vec4 vNameBay;\n' },
    { id: 'pane-mask', original: faceOffset, approved: nameMask + faceOffset },
    { id: 'interior-strength', original: interiorStrength, approved: interiorStrength.replace('vEmissionAllowed,', 'vEmissionAllowed * nameBayInteriorMask,') },
    { id: 'shell-strength', original: shellStrength, approved: shellStrength.replace('vEmissionAllowed,', 'vEmissionAllowed * nameBayInteriorMask,') },
  ],
};

/**
 * Approved text that an accepted change replaced. Kept as history. The gate reads only the rows above.
 * 0b60dc58: the urban street numbers share the aNameBay attribute. 96d29439: the T5c frame packing.
 */
export const BUILDING_NAME_SHADER_SUPERSEDED: readonly { readonly id: string; readonly supersededBy: string; readonly approved: string }[] = [
  { id: 'attribute', supersededBy: '0b60dc58', approved: 'attribute vec4 aNameBay; // centre U/Y and signed face half-extents\n' },
  { id: 'assignment', supersededBy: '0b60dc58', approved: '  vNameBay = aNameBay;\n' },
];

const tokens = ['nameBayInteriorMask', 'aNameBay', 'vNameBay', 'nameAssigned', 'nameFaceMatch', 'namePaneOverlap', 'Reserve the whole intersecting pane cell'];

/** Restore names before older exact R50 and surface-block reversals run. */
export function withoutBuildingNames(source: string, key: string): string {
  if (key !== 'towerVertex' && key !== 'towerFragment') return source;
  source = withoutSpidermanInteriors(source, key);
  const rows = BUILDING_NAME_SHADER_DELTAS[key];
  const nameRows = rows.filter(row => !row.id.startsWith('unused-layer-'));
  if (!tokens.some(token => source.includes(token)) && !nameRows.some(row => source.includes(row.approved))) return source;
  if (source.includes('aLayer') || source.includes('vLayer')) throw new Error(`BUILDING_NAME_SHADER_UNUSED_LAYER_CHANGED:${key}`);
  for (const row of rows) {
    if (source.split(row.approved).length !== 2) {
      throw new Error(`BUILDING_NAME_SHADER_DELTA_CHANGED:${key}:${row.id}`);
    }
  }
  for (const row of rows) source = source.replace(row.approved, row.original);
  if (tokens.some(token => source.includes(token))) throw new Error(`BUILDING_NAME_SHADER_UNAPPROVED_BLOCK:${key}`);
  return source;
}
