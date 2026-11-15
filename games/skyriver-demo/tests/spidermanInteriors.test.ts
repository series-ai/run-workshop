import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { SPIDERMAN_INTERIOR_SHADER_DELTAS, withoutSpidermanInteriors } from './support/spidermanInteriorShaderHistory';

describe('Spider-Man 3D interior mapping shader & 3-stage GPU LOD', () => {
  it('implements a 0/1/2-tap 3-stage GPU LOD in traceRoom with valid ascending smoothstep edges', () => {
    const frag = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;

    // Stage 2: 0-tap analytic shell returns before any interiorTap texture fetch.
    const stage2ReturnIdx = frag.indexOf('if ( fRatio <= 0.06 ) {\n    depth01 = p.z;\n    return shellRoom;\n  }');
    const firstTapIdx = frag.indexOf('interiorTap( room, p.xy,');
    const stage1ReturnIdx = frag.indexOf('if ( fRatio <= 0.34 ) {\n    return mix( shellRoom, stage1Room, smoothstep( 0.06, 0.28, fRatio ) );\n  }');
    const furnitureTapIdx = frag.indexOf('interiorTap( room, pf,');

    expect(stage2ReturnIdx).toBeGreaterThan(0);
    expect(firstTapIdx).toBeGreaterThan(stage2ReturnIdx);
    expect(stage1ReturnIdx).toBeGreaterThan(firstTapIdx);
    expect(furnitureTapIdx).toBeGreaterThan(stage1ReturnIdx);

    // Ensure the reversed-edge smoothsteps are gone and replaced by ascending 1.0 - smoothstep(...).
    expect(frag).not.toContain('smoothstep( 1.20 * uInteriorFade.y, 0.85 * uInteriorFade.x');
    expect(frag).not.toContain('smoothstep( 0.82 * uInteriorFade.y, 0.72 * uInteriorFade.x');
    expect(frag).not.toContain('smoothstep( 1.30 * uInteriorFade.x, 0.32 * uInteriorFade.x');
    // 80141c7a, "Interior detail ramps follow the fade band". Earlier pins: 1.12 (lod2), 0.55..0.72 (lod1), 0.35..1.15 (lod0).
    expect(frag).toContain('1.0 - smoothstep( 0.65 * uInteriorFade.x, 2.0 * uInteriorFade.y, viewDepth )');
    expect(frag).toContain('1.0 - smoothstep( uInteriorFade.x, 1.2 * uInteriorFade.y, viewDepth )');
    expect(frag).toContain('1.0 - smoothstep( uInteriorFade.x, uInteriorFade.y, viewDepth )');

    // Distant panes (r50InteriorChromaMix == 0) preserve the 0.48 sky-glow restraint while close rooms retain natural chroma.
    expect(frag).toContain('resolved = mix( resolved * 0.48, paletteHarmonizedInterior, r50InteriorChromaMix );');
  });

  it('reverses every Spider-Man interior block cleanly and rejects modified or duplicate slices', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const restored = withoutSpidermanInteriors(source, 'towerFragment');
    expect(withoutSpidermanInteriors(restored, 'towerFragment')).toBe(restored);

    for (const row of SPIDERMAN_INTERIOR_SHADER_DELTAS) {
      expect(source.split(row.approved)).toHaveLength(2);
      const err = `SPIDERMAN_INTERIOR_SHADER_DELTA_CHANGED:towerFragment:${row.id}`;
      expect(() => withoutSpidermanInteriors(source.replace(row.approved, ''), 'towerFragment')).toThrow(err);
      expect(() => withoutSpidermanInteriors(source.replace(row.approved, row.approved + row.approved), 'towerFragment')).toThrow(err);
    }

    expect(() => withoutSpidermanInteriors(`${source}\n// Spider-Man 3D interior LOD extra`, 'towerFragment'))
      .toThrow('SPIDERMAN_INTERIOR_SHADER_UNAPPROVED_BLOCK:towerFragment');
  });
});
