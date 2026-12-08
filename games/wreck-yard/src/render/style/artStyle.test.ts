import { SKYLINE_LAYERS } from './skylineShapes';
import { describe, expect, it } from 'vitest';
import {
  ART_STYLE,
  KEY_LIGHT_POSITION,
  type PaletteKey,
} from './artStyle';
import { WORLD_SUN_DIRECTION } from '../viewConstants';
import { InkShader } from './inkShader';
import { AmbientOcclusionShader } from './postShaders';

describe('ART_STYLE definitions & invariants', () => {
  it('enforces toon ramp invariants', () => {
    const { ramp } = ART_STYLE;
    expect(ramp.edges[0]).toBeGreaterThan(0);
    expect(ramp.edges[1]).toBeGreaterThan(ramp.edges[0]);
    expect(ramp.edges[1]).toBeLessThan(1);

    expect(ramp.halfLevel).toBeGreaterThan(0);
    expect(ramp.halfLevel).toBeLessThan(1);
  });

  it('keeps stacked south-facing crates out of the shadow band under small forward tilts', () => {
    const [sx, sy, sz] = WORLD_SUN_DIRECTION;
    const len = Math.hypot(sx, sy, sz);
    const ly = sy / len;
    const lz = sz / len;
    // Pitching a +Z face forward by 10 degrees as support slides out below it must stay lit.
    const tilt = (10 * Math.PI) / 180;
    const tiltedDotNL = -Math.sin(tilt) * ly + Math.cos(tilt) * lz;
    expect(tiltedDotNL).toBeGreaterThan(ART_STYLE.ramp.edges[0] + 0.025);
  });

  it('enforces silhouetteFade[1] is less than the nearest skyline distance', () => {
    const { ink } = ART_STYLE;
    const NEAREST_SKYLINE_DISTANCE = Math.min(...SKYLINE_LAYERS.map((layer) => layer.distance));
    expect(ink.silhouetteFade[0]).toBeLessThan(ink.silhouetteFade[1]);
    expect(ink.silhouetteFade[1]).toBeLessThan(NEAREST_SKYLINE_DISTANCE);
  });

  it('imports keyDirection from WORLD_SUN_DIRECTION', () => {
    expect(ART_STYLE.keyDirection).toEqual(WORLD_SUN_DIRECTION);
  });

  it('contains all required palette swatch keys', () => {
    const requiredKeys: PaletteKey[] = [
      'skyZenith',
      'skyBand',
      'skyLow',
      'skyline',
      'signalOrange',
      'orangeShade',
      'concreteLit',
      'concreteShade',
      'floor',
      'teal',
      'mustard',
      'rust',
      'metal',
      'dangerRed',
      'waterDeep',
      'waterShallow',
      'waterFoam',
      'spark',
      'glow',
      'ink',
    ];

    requiredKeys.forEach((key) => {
      expect(ART_STYLE.palette[key]).toBeDefined();
      expect(ART_STYLE.palette[key]).toMatch(/^#[0-9a-fA-F]{6}$/);
    });
  });

  it('enforces cavity parameter invariants', () => {
    const { cavity } = ART_STYLE;
    expect(cavity.strength).toBeGreaterThan(0);
    expect(cavity.strength).toBeLessThanOrEqual(1.0);
    expect(cavity.width).toBeGreaterThan(0);
    expect(cavity.width).toBeLessThan(1.0);
    expect(cavity.maxNeighborDistance).toBeGreaterThan(0);
    expect(cavity.fade[0]).toBeLessThan(cavity.fade[1]);
  });

  it('aligns KEY_LIGHT_POSITION with ART_STYLE.keyDirection', () => {
    expect(KEY_LIGHT_POSITION[0] / 40).toBeCloseTo(ART_STYLE.keyDirection[0], 4);
    expect(KEY_LIGHT_POSITION[1] / 40).toBeCloseTo(ART_STYLE.keyDirection[1], 4);
    expect(KEY_LIGHT_POSITION[2] / 40).toBeCloseTo(ART_STYLE.keyDirection[2], 4);
  });

  it('keeps highp float and sampler2D precision in depth-sampling post shaders for mobile Mali/PowerVR GPUs', () => {
    for (const shader of [InkShader, AmbientOcclusionShader]) {
      expect(shader.vertexShader).toMatch(/\bprecision\s+highp\s+float\s*;/);
      expect(shader.fragmentShader).toMatch(/\bprecision\s+highp\s+float\s*;/);
      expect(shader.fragmentShader).toMatch(/\bprecision\s+highp\s+sampler2D\s*;/);
    }
  });
});
