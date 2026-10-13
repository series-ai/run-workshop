// @lab-runtime postChain.test.ts#binds the source emission exactly once, with the lit area as the shape
// The state case binds positive source energy to the real volume pass. Its renderer substitute does not prove GPU pixels.
import { describe, expect, it } from 'vitest';
import {
  CORRIDOR_PROBE_CONSTANTS,
  createCorridorProbeRing,
  evaluateAnalyticSkyTerm,
  evaluateGroundBounceTerm,
  evaluateProbeStation,
  CORRIDOR_PROBE_RING_GLSL,
} from '../src/render/structureMaterial';
import { deriveSkyriverDistrictModel } from '../src/render/districts';

describe('1-D corridor probe ring and lighting contracts', () => {
  it('defines 64 stations evenly spaced along the 12.8 km route loop', () => {
    expect(CORRIDOR_PROBE_CONSTANTS.stationCount).toBe(64);
    expect(CORRIDOR_PROBE_CONSTANTS.loopLengthM).toBe(12800);
    expect(CORRIDOR_PROBE_CONSTANTS.stationSpacingM).toBe(200);

    const ring = createCorridorProbeRing(424242);
    expect(ring.stations).toHaveLength(64);
    expect(ring.stationCount).toBe(64);
    expect(ring.stationSpacingM).toBe(200);

    for (let i = 0; i < 64; i += 1) {
      expect(ring.stations[i]!.routeV).toBe(i * 200);
      expect(ring.stations[i]!.L0.every(Number.isFinite)).toBe(true);
      expect(ring.stations[i]!.L1.every(Number.isFinite)).toBe(true);
    }
  });

  it('projects sky gradient to positive cool zonal constants for tops of hulls', () => {
    const unitCyan: readonly [number, number, number] = [0.34, 1.76, 1.86];
    const sky = evaluateAnalyticSkyTerm(unitCyan, 0.5);
    expect(sky[0]).toBeGreaterThan(0);
    expect(sky[1]).toBeGreaterThan(0);
    expect(sky[2]).toBeGreaterThan(sky[0]); // blue dominant
  });

  // @lab-companion postChain.test.ts#binds the source emission exactly once, with the lit area as the shape
  it('evaluates ground bounce tracking district primary hue', () => {
    const unitCyan: readonly [number, number, number] = [0.34, 1.76, 1.86];
    const unitMagenta: readonly [number, number, number] = [2.22, 0.41, 1.57];
    const unitAmber: readonly [number, number, number] = [1.74, 1.21, 0.41];

    const bounceCyan = evaluateGroundBounceTerm(unitCyan, 0.5);
    const bounceMagenta = evaluateGroundBounceTerm(unitMagenta, 0.85);
    const bounceAmber = evaluateGroundBounceTerm(unitAmber, 0.65);

    // Cyan has higher blue/green than red
    expect(bounceCyan[2]).toBeGreaterThan(bounceCyan[0]);
    // Magenta has higher red and blue than green
    expect(bounceMagenta[0]).toBeGreaterThan(bounceMagenta[1]);
    expect(bounceMagenta[2]).toBeGreaterThan(bounceMagenta[1]);
    // Amber has higher red and green than blue
    expect(bounceAmber[0]).toBeGreaterThan(bounceAmber[2]);
  });

  // @lab-companion postChain.test.ts#binds the source emission exactly once, with the lit area as the shape
  it('maintains toroidal continuity across loop wrap at 0 and 12800 m', () => {
    const ring = createCorridorProbeRing(424242);
    const sample0 = ring.sample(0, 0, 'high');
    const sampleWrap = ring.sample(12800, 0, 'high');
    const sampleNegWrap = ring.sample(-12800, 0, 'high');

    for (let c = 0; c < 3; c += 1) {
      expect(sampleWrap[c]).toBeCloseTo(sample0[c]!, 6);
      expect(sampleNegWrap[c]).toBeCloseTo(sample0[c]!, 6);
    }

    const sampleNearSeamA = ring.sample(12799.9, 0, 'high');
    const sampleNearSeamB = ring.sample(0.1, 0, 'high');
    for (let c = 0; c < 3; c += 1) {
      expect(Math.abs(sampleNearSeamA[c]! - sampleNearSeamB[c]!)).toBeLessThan(0.001);
    }
  });

  // @lab-companion postChain.test.ts#binds the source emission exactly once, with the lit area as the shape
  it('tracks district bounce change across district boundary', () => {
    const ring = createCorridorProbeRing(424242);
    // Boundary 1 is near 3400 m (ice-towers cyan -> market magenta)
    const undersidesCyan = ring.sample(3000, -1, 'high');
    const undersidesMagenta = ring.sample(3800, -1, 'high');

    // Market has distinctly higher red bounce on undersides than ice-towers
    expect(undersidesMagenta[0]).toBeGreaterThan(undersidesCyan[0]);
  });

  // @lab-companion postChain.test.ts#binds the source emission exactly once, with the lit area as the shape
  it('collapses low tier to single global ambient without lifting negative normal bounce', () => {
    const ring = createCorridorProbeRing(424242);
    const low0 = ring.sample(1000, 0, 'low');
    const low1 = ring.sample(8000, 0, 'low');

    for (let c = 0; c < 3; c += 1) {
      expect(low0[c]).toBe(low1[c]);
    }

    // Negative normalY (underside / shadowed surfaces) must not get positive bounce lift on low
    const lowUnderside = ring.sample(1000, -1, 'low');
    const lowHorizontal = ring.sample(1000, 0, 'low');
    for (let c = 0; c < 3; c += 1) {
      expect(lowUnderside[c]).toBeLessThanOrEqual(lowHorizontal[c]!);
    }
  });

  it('mirrors TS evaluation constants in generated GLSL source', () => {
    const glsl = CORRIDOR_PROBE_RING_GLSL;
    expect(glsl).toContain('const float PROBE_LOOP_M = 12800.0;');
    expect(glsl).toContain('const float PROBE_STATIONS = 64.0;');
    expect(glsl).toContain('vec3 corridorProbeSky(');
    expect(glsl).toContain('vec3 corridorProbeBounce(');
    expect(glsl).toContain('vec3 corridorProbeAmbient(');
  });
});
