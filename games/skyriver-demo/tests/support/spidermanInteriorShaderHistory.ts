export interface SpidermanInteriorShaderDelta {
  readonly id: string;
  readonly original: string;
  readonly approved: string;
}

export const SPIDERMAN_INTERIOR_SHADER_DELTAS: readonly SpidermanInteriorShaderDelta[] = [
  {
    id: 'stage2-analytic-shell',
    original: '  vec3 p = o + r * t;\n',
    approved: `  vec3 p = o + r * t;
  // Spider-Man 3D interior LOD: Stage 2 analytic 3D room shell (0 texture fetches)
  float cornerSeam = min( min( p.x, 1.0 - p.x ), min( p.y, 1.0 - p.y ) );
  float roomCornerAo = mix( 0.70, 1.0, smoothstep( 0.0, 0.14, cornerSeam ) ) * mix( 0.78, 1.0, smoothstep( 0.0, 0.16, 1.0 - p.z ) );
  vec2 sillInner = min( ( o + r * 0.07 ).xy, 1.0 - ( o + r * 0.07 ).xy );
  float frameShadow = mix( 0.72, 1.0, smoothstep( 0.0, 0.09, min( sillInner.x, sillInner.y ) ) );
  vec3 shellRoom;
  {
    float shellDepth = mix( 1.0, 0.46, p.z ) * roomCornerAo * frameShadow;
    vec3 shellTone = mix( vec3( 0.19, 0.15, 0.11 ), vec3( 0.14, 0.16, 0.19 ), clamp( ( room - 8.0 ) / 18.0, 0.0, 1.0 ) );
    float ceilFix = 0.0;
    float shellPlane;
    if ( tAxis.z <= tAxis.x && tAxis.z <= tAxis.y ) {
      float wallPanel = 0.86 + 0.14 * step( 0.08, fract( p.x * 3.0 ) );
      shellPlane = 1.0 * wallPanel;
    } else if ( tAxis.x <= tAxis.y ) {
      shellPlane = 0.66;
    } else if ( r.y < 0.0 ) {
      shellPlane = 0.50;
    } else {
      shellPlane = 0.92;
      float isPrist = step( 21.5, room ) * ( 1.0 - step( 31.5, room ) );
      float pristLines = 1.0 - smoothstep( 0.015, 0.045, min( abs( p.x - 0.25 ), abs( p.x - 0.75 ) ) );
      float midTroffer = ( 1.0 - smoothstep( 0.14, 0.20, abs( p.x - 0.5 ) ) ) * ( 1.0 - smoothstep( 0.08, 0.14, abs( p.z - 0.46 ) ) );
      ceilFix = mix( midTroffer, pristLines, isPrist ) * 0.65;
    }
    shellRoom = shellTone * ( shellPlane * shellDepth ) + vec3( 0.95, 0.92, 0.86 ) * ( ceilFix * frameShadow );
    float tfShell = 0.5 / r.z;
    if ( tfShell < t ) {
      vec2 pfShell = ( o + r * tfShell ).xy;
      float deskMask = step( 0.16, pfShell.x ) * step( pfShell.x, 0.84 ) * step( 0.0, pfShell.y ) * ( 1.0 - smoothstep( 0.24, 0.30, pfShell.y ) );
      shellRoom = mix( shellRoom, shellTone * 0.15, deskMask * 0.84 );
    }
  }
  if ( fRatio <= 0.06 ) {
    depth01 = p.z;
    return shellRoom;
  }
  // Spider-Man 3D interior LOD end.
`,
  },
  {
    id: 'stage1-wall-atlas-silhouette',
    original: '  vec3 detailedWall = c * planeDepthShade;\n',
    approved: `  vec3 detailedWall = c * planeDepthShade;
  // Spider-Man 3D interior LOD: Stage 1 wall/ceiling atlas + analytic mid-room silhouette (1 texture fetch)
  detailedWall *= roomCornerAo * frameShadow;
  vec3 stage1Room = detailedWall;
  {
    float tfMid = 0.5 / r.z;
    if ( tfMid < t ) {
      vec2 pfMid = ( o + r * tfMid ).xy;
      float deskMid = step( 0.16, pfMid.x ) * step( pfMid.x, 0.84 ) * step( 0.0, pfMid.y ) * ( 1.0 - smoothstep( 0.24, 0.30, pfMid.y ) );
      stage1Room = mix( detailedWall, detailedWall * 0.14, deskMid * 0.85 );
    }
  }
  if ( fRatio <= 0.34 ) {
    return mix( shellRoom, stage1Room, smoothstep( 0.06, 0.28, fRatio ) );
  }
  // Spider-Man 3D interior LOD end.
`,
  },
  {
    id: 'stage0-furniture-blend',
    original: `  float lodWallMix = smoothstep( 0.08, 0.52, fRatio );
  float lodSilhouetteMix = smoothstep( 0.18, 0.65, fRatio );
  float lodFurnitureMix = smoothstep( 0.45, 1.0, fRatio );
  vec3 midLodRoom = mix( mix( coarseWall, detailedWall, lodWallMix ), coarseRoom, 0.55 * lodSilhouetteMix );
  coarseRoom = mix( coarseWall, midLodRoom, smoothstep( 0.0, 0.45, fRatio ) );
  fRatio = lodFurnitureMix;\n`,
    approved: `  detailedRoom += max( detailedRoom - detailedWall * 0.85, vec3( 0.0 ) ) * 0.70;
  coarseRoom = stage1Room;
  fRatio = smoothstep( 0.34, 0.72, fRatio );\n`,
  },
  {
    id: 'lod2-shell-curve',
    original: `  float lod2ShellDepth = smoothstep( 1.20 * uInteriorFade.y, 0.85 * uInteriorFade.x, viewDepth );
  float lod2ShellPixels = smoothstep( 1.3, 4.8, cellPixels );
  float lod2Shell = pow( lod2ShellDepth * lod2ShellPixels, 1.35 );\n`,
    // Accepted at 80141c7a: the interior ramps follow the fade band. Earlier text: SPIDERMAN_INTERIOR_SHADER_SUPERSEDED.
    approved: `  float lod2ShellDepth = 1.0 - smoothstep( 0.65 * uInteriorFade.x, 2.0 * uInteriorFade.y, viewDepth );
  float lod2ShellPixels = smoothstep( 1.1, 3.2, cellPixels );
  float lod2Shell = lod2ShellDepth * lod2ShellPixels;\n`,
  },
  {
    id: 'lod1-lod0-curves',
    original: `  float lod1MidDepth = smoothstep( 0.82 * uInteriorFade.y, 0.72 * uInteriorFade.x, viewDepth );
  float lod1MidPixels = smoothstep( 2.2, 6.2, cellPixels );
  float lod1Mid = lod1MidDepth * lod1MidPixels;
  float lod0NearDepth = smoothstep( 1.30 * uInteriorFade.x, 0.32 * uInteriorFade.x, viewDepth );
  float lod0NearPixels = smoothstep( 3.6, 10.5, cellPixels );
  float lod0Near = lod0NearDepth * lod0NearPixels;
  fRatio = clamp( 0.45 * lod1Mid + 0.55 * lod0Near, 0.0, 1.0 );\n`,
    // Accepted at 80141c7a: the interior ramps follow the fade band. Earlier text: SPIDERMAN_INTERIOR_SHADER_SUPERSEDED.
    approved: `  float lod1MidDepth = 1.0 - smoothstep( uInteriorFade.x, 1.2 * uInteriorFade.y, viewDepth );
  float lod1MidPixels = smoothstep( 1.8, 4.4, cellPixels );
  float lod1Mid = lod1MidDepth * lod1MidPixels;
  float lod0NearDepth = 1.0 - smoothstep( uInteriorFade.x, uInteriorFade.y, viewDepth );
  float lod0NearPixels = smoothstep( 2.6, 6.8, cellPixels );
  float lod0Near = lod0NearDepth * lod0NearPixels;
  fRatio = clamp( 0.34 * lod1Mid + 0.66 * lod0Near, 0.0, 1.0 );
  vec3 r50InteriorNatural = vec3( 0.0 );
  float r50InteriorChromaMix = 0.0;\n`,
  },
  {
    id: 'closeup-room-chroma',
    original: '    resolved = mix( resolved, resolvedInterior, S );\n',
    approved: `    resolved = mix( resolved, resolvedInterior, S );
    // Spider-Man 3D interior LOD: close-up room presence, task-lit bays, and true room chroma
    float closeRoomLod = clamp( 0.42 * lod1Mid + 0.58 * lod0Near, 0.0, 1.0 );
    float litFloor = mix( brightness, max( brightness, 0.62 ), closeRoomLod );
    float nightShift = ( 1.0 - lit ) * ( 1.0 - dim ) * blockLive * step( 0.44, skyHash11( roomHash * 79.0 + 5.0 ) );
    float tempPick = skyHash11( roomHash * 43.0 + floorIndex * 0.17 );
    vec3 warmBulb = vec3( 1.0, 0.75, 0.45 );
    vec3 coolTube = vec3( 0.74, 0.88, 1.0 );
    vec3 taskHue = tempPick < 0.58 ? warmBulb : ( tempPick < 0.86 ? coolTube : vec3( 0.45, 0.82, 1.0 ) );
    vec3 liveRoomLight = mix( warmBulb, coolTube, step( 0.55, tempPick ) ) * ( lit * blockLive * litFloor * 3.8 )
      + mix( warmBulb * 0.72, screenSource * 2.4, screenActive ) * ( dim * 1.65 )
      + taskHue * ( nightShift * closeRoomLod * 0.95 )
      + vec3( 0.28, 0.36, 0.52 ) * ( closeRoomLod * ( 0.78 + 0.55 * fresnel ) );
    vec3 richRoom = roomColor * liveRoomLight * mix( vec3( 1.0 ), glassTint, 0.42 );
    vec3 glassSkyRefl = mix( vec3( 0.010, 0.018, 0.032 ), vec3( 0.036, 0.058, 0.095 ), clamp( d.y * 0.5 + 0.5, 0.0, 1.0 ) );
    richRoom += glassSkyRefl * ( 0.18 + 0.82 * fresnel ) * closeRoomLod + sheen * fresnel * 0.12;
    r50InteriorNatural = ( richRoom * glassRaw + paneColor * ( lit * blockLive * brightness ) * halo * 0.08 ) * ( 1.0 - heroShadow );
    r50InteriorChromaMix = S * clamp( 0.32 + 0.68 * closeRoomLod, 0.0, 1.0 );
    // Spider-Man 3D interior LOD end.
`,
  },
  {
    id: 'palette-harmonized-blend',
    original: '  resolved *= 0.48;\n',
    approved: `  vec3 districtAnchoredInterior = mix(
    r50InteriorNatural,
    skyriverDistrictTint( r50InteriorNatural, vDistrict, DISTRICT_PANE_SATURATION ),
    0.30
  );
  vec3 paletteHarmonizedInterior = mix( districtAnchoredInterior, resolved * 0.92, 0.20 );
  resolved = mix( resolved * 0.48, paletteHarmonizedInterior, r50InteriorChromaMix );\n`,
  },
];

/**
 * Approved text that an accepted change replaced. Kept as history. The gate reads only the rows above.
 * 80141c7a, "Interior detail ramps follow the fade band": the lod2 shell ramp, and the lod1 and lod0 ramps.
 * Stated effect: on/off difference at 300 m, 7.1 before and 16.0 after (commit message).
 */
export const SPIDERMAN_INTERIOR_SHADER_SUPERSEDED: readonly { readonly id: string; readonly supersededBy: string; readonly approved: string }[] = [
  {
    id: 'lod2-shell-curve',
    supersededBy: '80141c7a',
    approved: `  float lod2ShellDepth = 1.0 - smoothstep( 0.65 * uInteriorFade.x, 1.12 * uInteriorFade.y, viewDepth );
  float lod2ShellPixels = smoothstep( 1.1, 3.2, cellPixels );
  float lod2Shell = lod2ShellDepth * lod2ShellPixels;\n`,
  },
  {
    id: 'lod1-lod0-curves',
    supersededBy: '80141c7a',
    approved: `  float lod1MidDepth = 1.0 - smoothstep( 0.55 * uInteriorFade.x, 0.72 * uInteriorFade.y, viewDepth );
  float lod1MidPixels = smoothstep( 1.8, 4.4, cellPixels );
  float lod1Mid = lod1MidDepth * lod1MidPixels;
  float lod0NearDepth = 1.0 - smoothstep( 0.35 * uInteriorFade.x, 1.15 * uInteriorFade.x, viewDepth );
  float lod0NearPixels = smoothstep( 2.6, 6.8, cellPixels );
  float lod0Near = lod0NearDepth * lod0NearPixels;
  fRatio = clamp( 0.34 * lod1Mid + 0.66 * lod0Near, 0.0, 1.0 );
  vec3 r50InteriorNatural = vec3( 0.0 );
  float r50InteriorChromaMix = 0.0;\n`,
  },
];

const spidermanTokens = [
  'Spider-Man 3D interior LOD',
  'shellRoom',
  'stage1Room',
  'r50InteriorNatural',
  'r50InteriorChromaMix',
  'paletteHarmonizedInterior',
];

/** Reverse the Spider-Man 3D interior LOD deltas before earlier historical shader checks run. */
export function withoutSpidermanInteriors(source: string, key: string): string {
  if (key !== 'towerFragment') return source;
  if (!spidermanTokens.some(token => source.includes(token))) return source;
  for (const row of SPIDERMAN_INTERIOR_SHADER_DELTAS) {
    if (source.split(row.approved).length !== 2) {
      throw new Error(`SPIDERMAN_INTERIOR_SHADER_DELTA_CHANGED:${key}:${row.id}`);
    }
  }
  for (const row of SPIDERMAN_INTERIOR_SHADER_DELTAS) {
    source = source.replace(row.approved, row.original);
  }
  if (spidermanTokens.some(token => source.includes(token))) {
    throw new Error(`SPIDERMAN_INTERIOR_SHADER_UNAPPROVED_BLOCK:${key}`);
  }
  return source;
}
