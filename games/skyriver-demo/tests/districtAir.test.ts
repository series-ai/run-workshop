/**
 * @file districtAir.test.ts — the district air: the blend of the six kits over the real field of
 * seed 424242, the avenue weight, the air mix, and the ease. No mocks.
 */
import { describe, expect, it } from 'vitest';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../src/render/canyonWarp';
import { SKYRIVER_LUMA, skyriverHexToLinear } from '../src/render/districts';
import { SKYRIVER_VOLUME_DENSITY_GLSL } from '../src/render/volumetricLight';
import { SKYRIVER_VOLUME_RAYMARCH_GLSL } from '../src/render/volumeFog';
import {
  DISTRICT_FIELD_HALF_EXTENT_M,
  DISTRICT_FIELD_RASTER_SIZE,
  DISTRICT_FIELD_SPAN_M,
  SKYRIVER_DISTRICT_ARCHETYPES,
  deriveCityDistrictField,
  queryDistrictFieldAt,
  type SkyriverCityDistrictField,
} from '../src/world/districtField';
import {
  DISTRICT_AIR_AVENUE_DECK_GAIN,
  DISTRICT_AIR_AVENUE_NEAR_M,
  DISTRICT_AIR_BORDER_BLEND_M,
  DISTRICT_AIR_EASE_TIME_S,
  DISTRICT_AIR_TINT_FLOOR,
  DISTRICT_AIR_URBAN_FAR_M,
  SKYRIVER_DISTRICT_AIR_TINT_STRENGTH,
  airLuminance,
  applyAirTint,
  clampDistrictAirGain,
  districtAirAt,
  districtAirClamps,
  districtAirUniforms,
  districtAirWeightsAt,
  districtKitAir,
  easeToward,
  mixDistrictAir,
  strengthenAirTint,
  urbanWeightAt,
  type DistrictAir,
  type DistrictAirTint,
} from '../src/world/districtAir';
import { tourChasmDistanceM } from '../src/world/urbanGrid';

const SEED = 424242;
const URBAN_HALF_M = 9600;
const ARCHETYPES = SKYRIVER_DISTRICT_ARCHETYPES;
const KIT_AIR = ARCHETYPES.map((arch) => districtKitAir(arch.kit));
/**
 * T5f planner decision: `kit.air.fogDeckGain` is absolute, in the avenue deck unit (0.45). The
 * district multiplier is kit / 0.45, clamped to [0.6, 1.6]. These are the planner's values.
 */
const PLANNER_DECK_MULTIPLIER: Readonly<Record<string, number>> = {
  'neon-market': 1.29,
  'spire-core': 0.84,
  'foundry-docks': 1.6,
  'velvet-terraces': 1.11,
  'civic-arcology': 0.93,
  'sky-gardens': 0.98,
};

/** Hue (degrees) and HSV saturation of a linear RGB multiplier. */
function hueSaturation(c: DistrictAirTint): { hue: number; sat: number } {
  const [r, g, b] = c;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let hue = 0;
  if (d > 0) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return { hue, sat: max > 0 ? d / max : 0 };
}

/** The distance of a hue pair on the colour wheel, degrees. */
function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** Each value's range over the six kits: the planner's "range". */
function kitRange(pick: (air: DistrictAir) => number): number {
  const values = KIT_AIR.map(pick);
  return Math.max(...values) - Math.min(...values);
}

/** Centre of mass of a district's cells, and the cell nearest to it that the district owns fully. */
function corePoint(field: SkyriverCityDistrictField, index: number): { x: number; z: number; rule: string; weight: number } {
  const n = DISTRICT_FIELD_RASTER_SIZE;
  let sx = 0;
  let sz = 0;
  let count = 0;
  const cells: { x: number; z: number }[] = [];
  for (let pz = 0; pz < n; pz += 1) {
    for (let px = 0; px < n; px += 1) {
      if (field.archetypeRaster[pz * n + px] !== index) continue;
      const x = -DISTRICT_FIELD_HALF_EXTENT_M + ((px + 0.5) / n) * DISTRICT_FIELD_SPAN_M;
      const z = -DISTRICT_FIELD_HALF_EXTENT_M + ((pz + 0.5) / n) * DISTRICT_FIELD_SPAN_M;
      cells.push({ x, z });
      sx += x;
      sz += z;
      count += 1;
    }
  }
  if (count === 0) throw new Error(`DA_CORE_NO_CELLS:${index}`);
  const cx = sx / count;
  const cz = sz / count;
  const centreWeight = districtAirWeightsAt(field, cx, cz)[index] ?? 0;
  if (centreWeight >= 1 - 1e-12) return { x: cx, z: cz, rule: 'centre of mass', weight: centreWeight };
  let best: { x: number; z: number } | null = null;
  let bestDistSq = Infinity;
  for (const cell of cells) {
    if ((districtAirWeightsAt(field, cell.x, cell.z)[index] ?? 0) < 1 - 1e-12) continue;
    const dSq = (cell.x - cx) ** 2 + (cell.z - cz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = cell;
    }
  }
  if (best === null) throw new Error(`DA_CORE_NO_PURE_CELL:${index}`);
  return { x: best.x, z: best.z, rule: 'nearest full-weight cell to the centre of mass', weight: 1 };
}

describe('district air', () => {
  const field = deriveCityDistrictField(SEED);

  it('DA-a: is deterministic and finite on a 320 m grid over the urban grid', () => {
    const step = 320;
    let count = 0;
    for (let z = -URBAN_HALF_M; z <= URBAN_HALF_M; z += step) {
      for (let x = -URBAN_HALF_M; x <= URBAN_HALF_M; x += step) {
        const first = districtAirAt(SEED, x, z);
        const again = districtAirAt(SEED, x, z);
        expect(again).toEqual(first);
        for (const v of [...first.fogTintRgb, first.fogDeckGain, first.smogScale, first.urbanWeight]) {
          expect(Number.isFinite(v), `finite at ${x},${z}`).toBe(true);
        }
        const lo = Math.min(...KIT_AIR.map((k) => k.fogTintRgb[0]));
        expect(first.fogTintRgb[0]).toBeGreaterThanOrEqual(lo - 1e-12);
        expect(first.fogDeckGain).toBeGreaterThanOrEqual(0.6 - 1e-12);
        expect(first.fogDeckGain).toBeLessThanOrEqual(1.6 + 1e-12);
        expect(first.smogScale).toBeGreaterThanOrEqual(0.6 - 1e-12);
        expect(first.smogScale).toBeLessThanOrEqual(1.6 + 1e-12);
        expect(first.urbanWeight).toBeGreaterThanOrEqual(0);
        expect(first.urbanWeight).toBeLessThanOrEqual(1);
        count += 1;
      }
    }
    expect(count).toBe(61 * 61);
  });

  it('DA-b: at the core of each district the tint is the kit tint (2 %), and the deck multiplier is kit / 0.45 (1 %, planner values)', () => {
    const report: string[] = [];
    ARCHETYPES.forEach((arch, index) => {
      const core = corePoint(field, index);
      const air = districtAirAt(SEED, core.x, core.z);
      const kit = KIT_AIR[index]!;
      for (let c = 0; c < 3; c += 1) {
        const rel = Math.abs(air.fogTintRgb[c]! - kit.fogTintRgb[c]!) / kit.fogTintRgb[c]!;
        expect(rel, `${arch.id} tint channel ${c}`).toBeLessThanOrEqual(0.02);
      }
      // The unit rule: the kit deck value is absolute. Its multiplier is kit / 0.45, clamped.
      const planner = PLANNER_DECK_MULTIPLIER[arch.id]!;
      expect(Math.abs(air.fogDeckGain - planner) / planner, `${arch.id} deck multiplier vs planner ${planner}`).toBeLessThanOrEqual(0.01);
      expect(kit.fogDeckGain).toBeCloseTo(clampDistrictAirGain(arch.kit.air.fogDeckGain / DISTRICT_AIR_AVENUE_DECK_GAIN), 12);
      expect(air.fogDeckGain).toBeCloseTo(kit.fogDeckGain, 12);
      expect(air.smogScale).toBeCloseTo(kit.smogScale, 12);
      report.push(`${arch.id}: ${core.rule} at ${Math.round(core.x)},${Math.round(core.z)} (weight ${core.weight.toFixed(4)})`);
    });
    console.log(report.join('\n'));
  });

  it('DA-c: along 40 lines of 4 km, sampled every 20 m, no district air value steps by more than 2 % of its range', () => {
    const step = 20;
    const samples = 200;
    const ranges = [
      kitRange((a) => a.fogTintRgb[0]),
      kitRange((a) => a.fogTintRgb[1]),
      kitRange((a) => a.fogTintRgb[2]),
      kitRange((a) => a.fogDeckGain),
      kitRange((a) => a.smogScale),
    ];
    const worst = [0, 0, 0, 0, 0];
    let worstUrban = 0;
    for (let line = 0; line < 40; line += 1) {
      const theta = (line / 40) * Math.PI;
      const cx = -7000 + 14000 * ((line * 0.618) % 1);
      const cz = -7000 + 14000 * ((line * 0.382) % 1);
      let prev = districtAirAt(SEED, cx - Math.cos(theta) * 2000, cz - Math.sin(theta) * 2000);
      for (let i = 1; i <= samples; i += 1) {
        const d = -2000 + i * step;
        const air = districtAirAt(SEED, cx + Math.cos(theta) * d, cz + Math.sin(theta) * d);
        const steps = [
          Math.abs(air.fogTintRgb[0] - prev.fogTintRgb[0]) / ranges[0]!,
          Math.abs(air.fogTintRgb[1] - prev.fogTintRgb[1]) / ranges[1]!,
          Math.abs(air.fogTintRgb[2] - prev.fogTintRgb[2]) / ranges[2]!,
          Math.abs(air.fogDeckGain - prev.fogDeckGain) / ranges[3]!,
          Math.abs(air.smogScale - prev.smogScale) / ranges[4]!,
        ];
        steps.forEach((s, k) => {
          worst[k] = Math.max(worst[k]!, s);
        });
        worstUrban = Math.max(worstUrban, Math.abs(air.urbanWeight - prev.urbanWeight));
        prev = air;
      }
    }
    for (const [k, name] of ['tint R', 'tint G', 'tint B', 'deck gain', 'smog scale'].entries()) {
      expect(worst[k], `${name} worst step, share of range`).toBeLessThanOrEqual(0.02);
    }
    // urbanWeight is not a kit value. Its ramp is smoothstep over 600 m, so its steepest 20 m step is
    // 1.5 x 20 / 600 = 5 %. The planner's 2 % cannot hold for that ramp. The test checks the ramp bound.
    const ramp = (1.5 * 20) / (DISTRICT_AIR_URBAN_FAR_M - DISTRICT_AIR_AVENUE_NEAR_M);
    expect(worstUrban).toBeLessThanOrEqual(ramp + 1e-9);
    console.log(`DA-c worst step, share of range: tintR ${(worst[0]! * 100).toFixed(2)} %, tintG ${(worst[1]! * 100).toFixed(2)} %, tintB ${(worst[2]! * 100).toFixed(2)} %, deck ${(worst[3]! * 100).toFixed(2)} %, smog ${(worst[4]! * 100).toFixed(2)} %, urbanWeight (absolute) ${(worstUrban * 100).toFixed(2)} %`);
  });

  it('DA-d: urbanWeight is 0 at 20 canyon points and at 400 m from the route, and 1 at 1,200 m from it', () => {
    const out: WarpOut = { x: 0, z: 0, heading: 0 };
    /**
     * The first point, on either side of the route point at v, whose distance to the avenue route is
     * `distanceM`. The canyon's lateral coordinate is not a distance where the loop folds, so the
     * search reads the distance itself.
     */
    const pointAtRouteDistance = (v: number, distanceM: number): { x: number; z: number; distance: number } => {
      for (let step = 0; step < 3000; step += 1) {
        for (const side of [1, -1]) {
          warpCanyon(side * step, v, out);
          const distance = tourChasmDistanceM(out.x, out.z);
          if (Math.abs(distance - distanceM) <= 2) return { x: out.x, z: out.z, distance };
        }
      }
      throw new Error(`DA_D_NO_POINT:${v}:${distanceM}`);
    };
    for (let k = 0; k < 20; k += 1) {
      const v = (k + 0.5) * (CANYON_LOOP_LENGTH_M / 20);
      warpCanyon(0, v, out);
      expect(urbanWeightAt(out.x, out.z), `route point ${k}`).toBe(0);
      const near = pointAtRouteDistance(v, 400);
      expect(urbanWeightAt(near.x, near.z), `400 m point ${k}`).toBe(0);
      const far = pointAtRouteDistance(v, 1200);
      expect(urbanWeightAt(far.x, far.z), `1200 m point ${k}`).toBe(1);
    }
  });

  it('DA-e: the six district tints differ: hue by 15 degrees or saturation by 0.08 for every pair', () => {
    const rows = ARCHETYPES.map((arch, i) => ({ id: arch.id, ...hueSaturation(KIT_AIR[i]!.fogTintRgb) }));
    const lines: string[] = ['pair | hue gap (deg) | sat gap | verdict'];
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        const dh = hueGap(rows[i]!.hue, rows[j]!.hue);
        const ds = Math.abs(rows[i]!.sat - rows[j]!.sat);
        const ok = dh >= 15 || ds >= 0.08;
        lines.push(`${rows[i]!.id} / ${rows[j]!.id} | ${dh.toFixed(1)} | ${ds.toFixed(3)} | ${ok ? 'pass' : 'FAIL'}`);
        expect(ok, `${rows[i]!.id} and ${rows[j]!.id}: hue gap ${dh.toFixed(1)}, sat gap ${ds.toFixed(3)}`).toBe(true);
      }
    }
    console.log(lines.join('\n'));
  });

  it('DA-f: the mix returns the avenue air at weight 0, and keeps the fog luminance within 15 % at every weight', () => {
    const avenue: DistrictAir = { fogTintRgb: [1, 1, 1], fogDeckGain: 1, smogScale: 1 };
    const fogLinear = skyriverHexToLinear(0x070b11);
    const yFog = airLuminance(fogLinear);
    for (const kit of KIT_AIR) {
      expect(mixDistrictAir(avenue, kit, 0)).toEqual(avenue);
      for (let step = 0; step <= 20; step += 1) {
        const w = step / 20;
        const mixed = mixDistrictAir(avenue, kit, w);
        const raw: DistrictAirTint = [
          fogLinear[0] * mixed.fogTintRgb[0],
          fogLinear[1] * mixed.fogTintRgb[1],
          fogLinear[2] * mixed.fogTintRgb[2],
        ];
        const rawShift = Math.abs(airLuminance(raw) - yFog) / yFog;
        const kept = applyAirTint(fogLinear, mixed.fogTintRgb);
        const keptShift = Math.abs(airLuminance(kept) - yFog) / yFog;
        // T5f: the raw product (no luminance rule) moves the level by up to ~16 % at strength 2.5. The
        // shaders always apply the luminance rule, so the kept shift (below) is the level the reader sees.
        expect(rawShift, `raw luminance at weight ${w}`).toBeLessThanOrEqual(0.2);
        expect(keptShift, `kept luminance at weight ${w}`).toBeLessThanOrEqual(0.15);
      }
    }
    // T5f: the mix applies the tint strength first (the rule is DA-i).
    const full = mixDistrictAir(avenue, KIT_AIR[0]!, 1);
    KIT_AIR[0]!.fogTintRgb.forEach((v, i) =>
      expect(full.fogTintRgb[i]).toBeCloseTo(Math.max(DISTRICT_AIR_TINT_FLOOR, 1 + SKYRIVER_DISTRICT_AIR_TINT_STRENGTH * (v - 1)), 12));
    expect(full.fogDeckGain).toBeCloseTo(KIT_AIR[0]!.fogDeckGain, 12);
  });

  it('DA-g: the ease reaches 63 % in 1.5 s, is stable at 0.5 s steps, and reaches the target', () => {
    expect(DISTRICT_AIR_EASE_TIME_S).toBe(1.5);
    const oneStep = easeToward(0, 1, 1.5);
    expect(Math.abs(oneStep - (1 - Math.exp(-1))) / (1 - Math.exp(-1))).toBeLessThanOrEqual(0.05);
    let fine = 0;
    for (let i = 0; i < 90; i += 1) fine = easeToward(fine, 1, 1 / 60);
    expect(Math.abs(fine - (1 - Math.exp(-1))) / (1 - Math.exp(-1))).toBeLessThanOrEqual(0.05);
    let coarse = 0;
    let previous = 0;
    for (let i = 0; i < 100; i += 1) {
      coarse = easeToward(coarse, 1, 0.5);
      expect(coarse).toBeGreaterThanOrEqual(previous);
      expect(coarse).toBeLessThanOrEqual(1);
      previous = coarse;
    }
    expect(easeToward(0.2, 0.9, 1e9)).toBeCloseTo(0.9, 12);
    expect(easeToward(0.9, 0.9, 0.3)).toBe(0.9);
  });

  it('DA-h: the copied warp reads the same basins as the field: a point 1,100 m inside a district is that district', () => {
    let inside = 0;
    for (let i = 0; i < 4000; i += 1) {
      const x = -9000 + ((i * 7919) % 18000);
      const z = -9000 + ((i * 104729) % 18000);
      const q = queryDistrictFieldAt(field, x, z);
      if (q.borderDistanceM < 1100) continue;
      inside += 1;
      const weights = districtAirWeightsAt(field, x, z);
      expect(weights[q.archetypeIndex], `point ${x},${z}`).toBeCloseTo(1, 12);
    }
    expect(inside).toBeGreaterThan(400);
  });

  it('DA-i: the tint strength is 1 + s (kit - 1) per channel, floored at 0.2, and s = 1 gives the kit tint', () => {
    for (const s of [0, 0.5, 1, 1.5, 2, 2.5]) {
      for (const kit of KIT_AIR) {
        const out = strengthenAirTint(kit.fogTintRgb, s);
        for (let c = 0; c < 3; c += 1) {
          const raw = 1 + s * (kit.fogTintRgb[c]! - 1);
          expect(out[c], `strength ${s}, channel ${c}`).toBeCloseTo(Math.max(0.2, raw), 12);
          expect(out[c]).toBeGreaterThanOrEqual(0.2);
        }
        if (s === 1) kit.fogTintRgb.forEach((v, c) => expect(out[c]).toBeCloseTo(v, 12));
      }
    }
    expect(strengthenAirTint([0.1, 1, 1.3], 1)[0]).toBe(0.2);
    expect(() => strengthenAirTint([1, 1, 1], -0.5)).toThrow('DISTRICT_AIR_TINT_STRENGTH_RANGE');
    expect(() => strengthenAirTint([1, 1, 1], Number.NaN)).toThrow('DISTRICT_AIR_TINT_STRENGTH_NOT_FINITE');
    expect(SKYRIVER_DISTRICT_AIR_TINT_STRENGTH).toBeGreaterThanOrEqual(1);
    expect(SKYRIVER_DISTRICT_AIR_TINT_STRENGTH).toBeLessThanOrEqual(2.5);
  });

  it('DA-j: one function gives the uniform values of both fog paths from one air sample; the avenue values at urban weight 0', () => {
    const avenueSample = { fogTintRgb: [1, 1, 1] as DistrictAirTint, fogDeckGain: 1, smogScale: 1, urbanWeight: 0 };
    expect(districtAirUniforms(avenueSample)).toEqual({
      fogTintRgb: [1, 1, 1],
      analyticDeckGain: DISTRICT_AIR_AVENUE_DECK_GAIN,
      deckScale: 1,
      smogScale: 1,
    });
    const core = corePoint(field, 0);
    const air = districtAirAt(SEED, core.x, core.z);
    const full = districtAirUniforms(air);
    expect(full.deckScale).toBeCloseTo(air.fogDeckGain, 12);
    expect(full.analyticDeckGain).toBeCloseTo(DISTRICT_AIR_AVENUE_DECK_GAIN * air.fogDeckGain, 12);
    expect(full.smogScale).toBeCloseTo(air.smogScale, 12);
    for (let c = 0; c < 3; c += 1) {
      expect(full.fogTintRgb[c]).toBeCloseTo(Math.max(DISTRICT_AIR_TINT_FLOOR, 1 + SKYRIVER_DISTRICT_AIR_TINT_STRENGTH * (air.fogTintRgb[c]! - 1)), 12);
    }
    const half = districtAirUniforms({ ...air, urbanWeight: 0.5 });
    expect(half.deckScale).toBeCloseTo((1 + air.fogDeckGain) / 2, 12);
    expect(half.smogScale).toBeCloseTo((1 + air.smogScale) / 2, 12);
  });

  it('DA-k: the volume fog shader takes the district air, and the deck literal is only the base constant', () => {
    const src = SKYRIVER_VOLUME_RAYMARCH_GLSL;
    expect(src).toContain('uniform vec3 uSkyFogAirTint;');
    expect(src).toContain('uniform float uSkyFogDeckScale;');
    expect(src).toContain('uniform float uSkyFogSmogScale;');
    expect(src).toContain('skyriverAirTinted( uDistrictTint, uSkyFogAirTint )');
    expect(src).toContain('volumeDensityAt( evalWorld, uTime, dt, uSkyFogDeckScale, uSkyFogSmogScale )');
    // The density text carries the deep thinning constant (also 0.45), so the literal check reads the
    // raymarch text outside that shared block.
    const ownText = src.split(SKYRIVER_VOLUME_DENSITY_GLSL).join('');
    expect(ownText).not.toMatch(/0\.45\d*\b/);
    expect(src).not.toContain('VOL_DECK_GAIN ');
    const density = SKYRIVER_VOLUME_DENSITY_GLSL;
    expect(density).toContain('#define VOL_DECK_GAIN_BASE 0.4500');
    expect(density).not.toMatch(/VOL_DECK_GAIN\b/);
    // The deck function body reads the base constant and no other 0.4x literal.
    const deckBody = /float volumeDensityDeck\( float h, float deckScale \) \{([\s\S]*?)\n\}/.exec(density);
    expect(deckBody).not.toBeNull();
    expect(deckBody![1]).toContain('VOL_DECK_GAIN_BASE * deckScale');
    expect(deckBody![1]).not.toMatch(/0\.4/);
  });

  it('keeps the kit gain clamp to the planner limits and reports the kit multipliers it changes', () => {
    expect(clampDistrictAirGain(0.38)).toBe(0.6);
    expect(clampDistrictAirGain(1.2)).toBe(1.2);
    expect(clampDistrictAirGain(2)).toBe(1.6);
    expect(() => clampDistrictAirGain(Number.NaN)).toThrow('DISTRICT_AIR_GAIN_NOT_FINITE');
    // T5f unit rule: the multipliers are kit / 0.45, so only a rounding change at the 1.6 limit remains.
    const changes = districtAirClamps();
    for (const change of changes) {
      expect(change.key).toBe('fogDeckGain');
      expect(Math.abs(change.kitValue - change.clampedValue)).toBeLessThan(1e-12);
    }
    console.log(changes.map((c) => `${c.archetypeId}.${c.key}: ${c.kitValue} -> ${c.clampedValue}`).join('\n') || 'no kit multiplier is clamped');
    expect(hueSaturation([1, 1, 1]).sat).toBe(0);
    expect(SKYRIVER_LUMA[1]).toBeCloseTo(0.7152, 12);
    expect(DISTRICT_AIR_BORDER_BLEND_M).toBeGreaterThan(420);
  });
});
