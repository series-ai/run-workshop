import { restoreHistoricalFarFacade } from './support/openCityFacadePolicy';
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import materialBaseline from './fixtures/r29b-material-baseline.json';
import { withoutR32RoofPolicy } from './support/r32RoofPolicy';
import { withoutR43EdgeLighting } from './support/r43EdgeLighting';
import { withoutR43bWindowCells, withoutR43bMaterialChroma, withoutR46bFarHaze, withoutR49BridgeLooks } from './support/r43bTowerSeparation';
import * as THREE from 'three';
// These external texture stubs permit real geometry construction. They do not supply an oracle.
vi.mock('../src/render/signAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signAtlas')>();
  return { ...original, createSignAtlas: () => ({ texture: new THREE.Texture(),
    vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const),
    horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) };
});
vi.mock('../src/render/interiorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/interiorAtlas')>();
  return { ...original, createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../src/render/impostorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/impostorAtlas')>();
  return { ...original, createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../src/render/signMedia', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signMedia')>();
  return { ...original, createSignMediaAtlas: () => ({ ...original.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) };
});
import { SkyriverCity, buildingSeedOf, deriveCityMasses, deriveFarTowers, deriveCityTrims, deriveCityAttachmentFamily, deriveHeroBlades, skyriverTrimBlocksHero, SKYRIVER_CITY_SHADER_SOURCE, SKYRIVER_TRIM_RAILING, SKYRIVER_TRIM_ROOF_PLANT } from '../src/render/city';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { SkyriverDistrictColourSwitch, deriveSkyriverDistrictModel, skyriverDistrictIdAt, SKYRIVER_DISTRICT_PLAN } from '../src/render/districts';
import { windowPaletteCode, windowPaletteCodeFromQ, windowPaletteHash, windowPaletteMean, windowPaletteUnit, recolourWindow, decodeWindowPalette, WINDOW_PALETTE_GLSL } from '../src/render/windowPalette';
import { normalizeFamilyMaterial, normalizeMaterial, STRUCTURE_MATERIAL_FAMILY_GAINS, STRUCTURE_MATERIAL_COMBINED_GAIN_RANGE, STRUCTURE_MATERIAL_BASE_GAIN } from '../src/render/structureMaterial';
import { SKYRIVER_INTERIOR_SCREEN_NEAR_SCALE } from '../src/render/interiorResponse';

const y = (rgb: readonly number[]) => rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
// T2 succeeds the R29 family-block oracle. These approved values are independent source data.
const t2Districts = [
  { name: 'ice-towers', family: 'cyan', rows: [0, 1, 2, 10], shades: ['ice-pale', 'ice-steel', 'azure', 'sodium'] },
  { name: 'market', family: 'magenta', rows: [6, 8, 7, 5], shades: ['magenta', 'rose', 'violet', 'teal'] },
  { name: 'mid-city', family: 'cyan', rows: [3, 2, 4, 8], shades: ['cyan', 'azure', 'aqua', 'rose'] },
  { name: 'dock', family: 'amber', rows: [9, 10, 11, 7], shades: ['amber', 'sodium', 'sand-pale', 'violet'] },
  { name: 'upper-city', family: 'cyan', rows: [5, 4, 3, 9], shades: ['teal', 'aqua', 'cyan', 'amber'] },
] as const;
const t2Sources = [
  [[0.84, 0.92, 1], [1, 0.6, 0.24], [0.22, 0.95, 1]],
  [[0.66, 0.8, 1], [0.22, 0.95, 1], [1, 0.24, 0.72]],
  [[0.34, 0.58, 1], [0.22, 0.95, 1], [1, 0.6, 0.24]],
  [[0.22, 0.86, 1], [1, 0.6, 0.24], [0.65, 0.34, 1]],
  [[0.2, 0.98, 0.84], [0.5, 0.68, 1], [1, 0.24, 0.72]],
  [[0.18, 1, 0.56], [0.5, 0.68, 1], [1, 0.6, 0.24]],
  [[1, 0.24, 0.72], [0.5, 0.68, 1], [1, 0.6, 0.24]],
  [[0.65, 0.34, 1], [1, 0.24, 0.72], [0.28, 1, 0.76]],
  [[1, 0.45, 0.55], [0.5, 0.68, 1], [0.22, 0.95, 1]],
  [[1, 0.6, 0.24], [0.28, 1, 0.76], [1, 0.24, 0.72]],
  [[1, 0.42, 0.1], [0.5, 0.68, 1], [0.28, 1, 0.76]],
  [[1, 0.78, 0.54], [1, 0.6, 0.24], [0.22, 0.95, 1]],
] as const;
const bits32 = (value: number): number => new Uint32Array(new Float32Array([value]).buffer)[0]!;
const ySteps32 = (before: readonly number[], after: readonly number[]): number =>
  Math.abs(bits32(y(before)) - bits32(y(after)));
// This oracle uses the public contract integers. It does not call the implementation codec.
function expectedCode(seed: number, district: number): number {
  const q = Math.floor(Math.min(Math.max(Math.fround(seed), 0), 1 - 1 / 65536) * 65536);
  const pick = ((q * 73 + district * 139 + 19) % 65521) % 100;
  const choice = pick < 50 ? 0 : pick < 70 ? 1 : pick < 90 ? 2 : 3;
  const accent = ((q * 151 + district * 197 + 73) % 65521) % 2;
  return q * 32 + t2Districts[district]!.rows[choice]! + accent * 12;
}
function actualMesh(city: SkyriverCity, name: string): THREE.InstancedMesh {
  const object = city.group.getObjectByName(name);
  expect(object).toBeInstanceOf(THREE.InstancedMesh);
  return object as THREE.InstancedMesh;
}

describe('R29 independent building palette and value controls', () => {
  it('uses the approved T2 district quartets and exact owner packing for all owners', () => {
    expect(SKYRIVER_DISTRICT_PLAN.map(d => ({ name: d.name, family: d.primary, shades: d.windowShades })))
      .toEqual(t2Districts.map(({ name, family, shades }) => ({ name, family, shades })));
    expect(new Set(t2Districts.map(d => d.rows[0])).size).toBe(5);
    for (let q = 0; q <= 65535; q += 1) for (let d = 0; d < 5; d += 1) {
      const expected = expectedCode((q + 0.5) / 65536, d), actual = windowPaletteCodeFromQ(q, d);
      if (actual !== expected || Math.fround(actual) !== actual) throw new Error(`T2_OWNER_CODE:${q}:${d}:${actual}:${expected}`);
      const identity = decodeWindowPalette(actual);
      if (identity.ownerQ !== q || identity.variant !== expected % 32 % 12
        || identity.accentCount !== (expected % 32 >= 12 ? 2 : 1)) throw new Error(`T2_OWNER_DECODE:${q}:${d}`);
    }
  });

  it('matches every approved T2 room colour and accent boundary independently', () => {
    for (let row = 0; row < 12; row += 1) for (let q = 0; q < 7; q += 1) for (const second of [0, 1]) {
      const code = q * 32 + row + second * 12, mainWeight = second ? 0.82 : 0.86;
      const cases = [[0, 0], [mainWeight - 1e-10, 0], [mainWeight, 1], [0.94 - 1e-10, 1], [0.94, second ? 2 : 1], [0.999, second ? 2 : 1]];
      for (const [key, slot] of cases) {
        const rgb = t2Sources[row]![slot!]!, saturation = slot === 0 ? 0.45 + q * 0.02 : 0.62;
        const expected = rgb.map(c => 1 + (c / y(rgb) - 1) * saturation);
        windowPaletteUnit(code, key!).forEach((c, i) => expect(c, `${row}:${q}:${second}:${key}:${i}`).toBeCloseTo(expected[i]!, 12));
      }
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('keeps actual Float32 recoloured emission Y within one Float32 step', () => {
    const emissions = [[0, 0, 0], [0.22, 0.05, 0.008], [0.017, 0.029, 0.1], [0.04, 0.012, 0.006],
      [1, 0.42, 0.1], [0.86, 0.72, 0.56], [8, 0.125, 2], [1e-6, 3e-6, 2e-6]] as const;
    for (let row = 0; row < 12; row += 1) for (let q = 0; q < 7; q += 1) for (const second of [0, 1]) {
      const code = q * 32 + row + second * 12;
      const hues = [windowPaletteUnit(code, 0.4), windowPaletteUnit(code, 0.9), windowPaletteUnit(code, 0.99), windowPaletteMean(code)];
      for (const emission of emissions) for (const [slot, hue] of hues.entries()) for (const enabled of [0, 0.1, 0.5, 1]) {
        const before = emission.map(Math.fround) as [number, number, number];
        const after = recolourWindow(before, hue, enabled).map(Math.fround);
        expect(ySteps32(before, after), `${code}:${slot}:${enabled}:${before}:${after}`).toBeLessThanOrEqual(1);
        if (enabled === 0) expect(after.map(bits32)).toEqual(before.map(bits32));
      }
    }
  });

  // The module is external, as in tools/render-evidence. No browser dependency is added.
  it.skipIf(!process.env.PLAYWRIGHT_MODULE)('keeps actual shared GLSL RGB and dot Y within one Float32 step', async () => {
    const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE!);
    const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    try {
      const page = await browser.newPage();
      const result = await page.evaluate(({ chunk, districts, palette }: { chunk: string; districts: typeof t2Districts; palette: typeof t2Sources }) => {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) throw new Error('T2_WEBGL2_REQUIRED');
        const vertex = `#version 300 es
precision highp float;
in vec4 aInput;
in vec3 aEmission;
out float probeCode;
out vec3 probeRgb;
out float probeBeforeY;
out float probeAfterY;
${chunk}
void main() {
  probeCode = windowPaletteCodeFromQ(aInput.x, aInput.y);
  vec3 hue = aInput.z < 0.0 ? windowPaletteMean(probeCode) : windowPaletteUnit(probeCode, aInput.z);
  probeRgb = recolourWindow(aEmission, hue, aInput.w);
  probeBeforeY = dot(aEmission, vec3(0.2126, 0.7152, 0.0722));
  probeAfterY = dot(probeRgb, vec3(0.2126, 0.7152, 0.0722));
  gl_Position = vec4(0.0);
}`;
        const compile = (kind: number, source: string) => {
          const shader = gl.createShader(kind)!;
          gl.shaderSource(shader, source); gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
          return shader;
        };
        const vs = compile(gl.VERTEX_SHADER, vertex);
        const fs = compile(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main(){color=vec4(0.0);}');
        const program = gl.createProgram()!;
        gl.attachShader(program, vs); gl.attachShader(program, fs);
        gl.transformFeedbackVaryings(program, ['probeCode', 'probeRgb', 'probeBeforeY', 'probeAfterY'], gl.INTERLEAVED_ATTRIBS);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
        gl.useProgram(program);
        const inputs: number[] = [], emissions: number[] = [], labels: string[] = [];
        const sources = [[0, 0, 0], [0.22, 0.05, 0.008], [0.017, 0.029, 0.1], [0.04, 0.012, 0.006],
          [1, 0.42, 0.1], [0.86, 0.72, 0.56], [8, 0.125, 2], [1e-6, 3e-6, 2e-6]];
        for (let q = 0; q <= 65535; q += 257) for (let d = 0; d < 5; d += 1)
          for (const key of [0.4, 0.9, 0.99, -1]) for (const enabled of [0, 0.25, 0.5, 1]) for (const source of sources) {
            inputs.push(q, d, key, enabled); emissions.push(...source);
            labels.push(`${q}:${d}:${key}:${enabled}:${source}`);
          }
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const buffers: WebGLBuffer[] = [];
        for (const [name, size, values] of [['aInput', 4, inputs], ['aEmission', 3, emissions]] as const) {
          const buffer = gl.createBuffer()!; buffers.push(buffer); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
          const location = gl.getAttribLocation(program, name);
          gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
        }
        const output = new Float32Array(labels.length * 6), buffer = gl.createBuffer()!;
        buffers.push(buffer); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, buffer);
        gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, output.byteLength, gl.STREAM_READ);
        const feedback = gl.createTransformFeedback(); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, buffer);
        gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, labels.length); gl.endTransformFeedback();
        gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, output);
        const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0]!;
        const luminance = (rgb: readonly number[]) => rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
        let maxRgbYSteps = 0, maxDotYSteps = 0, rgbYFailures = 0, dotYFailures = 0;
        const failures: { label: string; before: number[]; after: number[]; rgbYSteps: number; dotYSteps: number; gpuY: number[] }[] = [];
        let worstRgb: (typeof failures)[number] | null = null, worstDot: (typeof failures)[number] | null = null;
        for (let i = 0; i < labels.length; i += 1) {
          const q = inputs[i * 4]!, d = inputs[i * 4 + 1]!;
          const pick = ((q * 73 + d * 139 + 19) % 65521) % 100;
          const choice = pick < 50 ? 0 : pick < 70 ? 1 : pick < 90 ? 2 : 3;
          const expectedCode = q * 32 + districts[d]!.rows[choice]! + (((q * 151 + d * 197 + 73) % 65521) % 2) * 12;
          if (output[i * 6] !== expectedCode) throw new Error(`T2_GPU_CODE:${labels[i]}:${output[i * 6]}:${expectedCode}`);
          const before = emissions.slice(i * 3, i * 3 + 3).map(Math.fround), after = Array.from(output.slice(i * 6 + 1, i * 6 + 4));
          const style = expectedCode % 32, weights = style >= 12 ? [0.82, 0.12, 0.06] : [0.86, 0.14, 0];
          const hues = palette[style % 12]!.map((rgb, slot) => {
            const saturation = slot === 0 ? 0.45 + 0.02 * (q % 7) : 0.62;
            return rgb.map(c => 1 + (c / luminance(rgb) - 1) * saturation);
          });
          const key = Math.fround(inputs[i * 4 + 2]!);
          const hue = key < 0 ? [0, 1, 2].map(c => hues.reduce((sum, rgb, slot) => sum + rgb[c]! * weights[slot]!, 0))
            : hues[key < weights[0]! ? 0 : key < weights[0]! + weights[1]! ? 1 : 2]!;
          const enabled = inputs[i * 4 + 3]!;
          const expectedRgb = before.map((c, channel) => c + (hue[channel]! * luminance(before) - c) * enabled);
          for (let c = 0; c < 3; c += 1) {
            if (Math.abs(after[c]! - expectedRgb[c]!) > 1e-6 * Math.max(1e-6, Math.abs(expectedRgb[c]!)))
              throw new Error(`T2_GPU_COLOUR:${labels[i]}:${c}:${after[c]}:${expectedRgb[c]}`);
            if (inputs[i * 4 + 3] === 0 && word(after[c]!) !== word(before[c]!))
              throw new Error(`T2_GPU_DISABLED:${labels[i]}:${c}`);
          }
          const rgbYSteps = Math.abs(word(luminance(before)) - word(luminance(after)));
          const dotYSteps = Math.abs(word(output[i * 6 + 4]!) - word(output[i * 6 + 5]!));
          const sample = { label: labels[i]!, before, after, rgbYSteps, dotYSteps, gpuY: Array.from(output.slice(i * 6 + 4, i * 6 + 6)) };
          if (rgbYSteps > 1) rgbYFailures += 1;
          if (dotYSteps > 1) dotYFailures += 1;
          if (rgbYSteps > maxRgbYSteps) worstRgb = sample;
          if (dotYSteps > maxDotYSteps) worstDot = sample;
          maxRgbYSteps = Math.max(maxRgbYSteps, rgbYSteps); maxDotYSteps = Math.max(maxDotYSteps, dotYSteps);
          if ((rgbYSteps > 1 || dotYSteps > 1) && failures.length < 8) failures.push(sample);
        }
        const error = gl.getError();
        gl.disable(gl.RASTERIZER_DISCARD); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
        gl.deleteTransformFeedback(feedback); buffers.forEach(b => gl.deleteBuffer(b));
        gl.deleteVertexArray(vao); gl.deleteProgram(program); gl.deleteShader(vs); gl.deleteShader(fs);
        return { count: labels.length, maxRgbYSteps, maxDotYSteps, rgbYFailures, dotYFailures, worstRgb, worstDot, failures, error };
      }, { chunk: WINDOW_PALETTE_GLSL, districts: t2Districts, palette: t2Sources });
      expect(result.error).toBe(0);
      expect(result.count).toBe(163840);
      const evidence = JSON.stringify({ count: result.count, maxRgbYSteps: result.maxRgbYSteps,
        maxDotYSteps: result.maxDotYSteps, rgbYFailures: result.rgbYFailures, dotYFailures: result.dotYFailures,
        worstRgb: result.worstRgb, worstDot: result.worstDot, samples: result.failures });
      expect.soft(result.maxRgbYSteps, evidence).toBeLessThanOrEqual(1);
      expect.soft(result.maxDotYSteps, evidence).toBeLessThanOrEqual(1);
    } finally { await browser.close(); }
  }, 30000);

  it('allows only the exact far haze lines before the frozen shader checks', () => {
    const source = restoreHistoricalFarFacade(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment');
    const approved = '    #ifdef USE_FOG\n'
      + '      farColor = mix( farColor, skyriverDepthBridgeColor(), step( 3.5, vLayer ) );\n'
      + '    #endif\n';
    expect(source.split(approved)).toHaveLength(2);
    const original = source.replace(approved, '');
    expect(withoutR46bFarHaze(source, 'towerFragment')).toBe(original);
    for (const changed of [
      original,
      source.replace(approved, approved + approved),
      source.replace(approved, approved.replace('3.5', '2.5')),
      source.replace(approved, approved.replace('USE_FOG', 'USE_COLOR')),
      source.replace(approved, approved.replace('skyriverDepthBridgeColor()', 'vec3( 0.0 )')),
      approved + original,
    ]) expect(() => withoutR46bFarHaze(changed, 'towerFragment')).toThrow('R46B_FAR_HAZE_DELTA_CHANGED');
    expect(withoutR46bFarHaze(SKYRIVER_CITY_SHADER_SOURCE.towerVertex, 'towerVertex')).toBe(SKYRIVER_CITY_SHADER_SOURCE.towerVertex);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('keeps the material oracle outside the R31 and R32 roof policies with the approved R38 lighting', () => {
    for (const file of ['windowPalette.ts'] as const) {
      expect(createHash('sha256').update(readFileSync(new URL('../src/render/' + file, import.meta.url))).digest('hex')).toBe(materialBaseline.sourceHashes[file]);
    }
    const withoutBaseGain = (source: string) => source.replaceAll('(structureFamilyGain(family) * 0.65)', 'structureFamilyGain(family)');
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) {
      expect(createHash('sha256').update(withoutBaseGain(withoutR32RoofPolicy(withoutR43EdgeLighting(withoutR43bWindowCells(withoutR43bMaterialChroma(restoreHistoricalFarFacade(withoutR49BridgeLooks(source, key), key), key), key), key), key))).digest('hex'), key).toBe(materialBaseline.shaderHashes[key as keyof typeof materialBaseline.shaderHashes]);
    }
    const city = new SkyriverCity({ layout: presentCityLayout(deriveCityLayout(424242)), quality: skyriverQualityFor(SkyriverQualityTier.High), colourSwitch: new SkyriverDistrictColourSwitch(true) });
    try {
      for (const [name, prefix] of [['towers', 'tower'], ['trim', 'trim'], ['impostors', 'impostor']] as const) {
        const mesh = actualMesh(city, 'skyriver.city.' + name), material = mesh.material;
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        const shader = material as THREE.ShaderMaterial;
        expect(shader.vertexShader).toBe(SKYRIVER_CITY_SHADER_SOURCE[`${prefix}Vertex`]);
        expect(shader.fragmentShader).toBe(SKYRIVER_CITY_SHADER_SOURCE[`${prefix}Fragment`]);
      }
    } finally { city.dispose(); }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('dims non-emissive RGB by thirty-five percent and preserves every family separation ratio', () => {
    const nominal = [0.4, 0.9, 2.1, 0.6];
    for (const c0 of [[0.2, 0.4, 0.6], [0.03, 0.012, 0.007], [0.8, 0.02, 0.01]] as const) {
      for (const proposed of [[0.8, 0.05, 0.01], [0.01, 0.06, 0.9]] as const) for (const b of [-1, 0, 1]) for (const w of [-1, 0, 1]) for (const f of [-1, 0, 1]) {
        const residualGain = Math.max(0.82, Math.min(1.18, 1 + 0.12 * b + 0.04 * w + 0.02 * f));
        const values = nominal.map((gain, family) => {
          const result = normalizeFamilyMaterial(c0, proposed, b, w, f, family);
          result.forEach((channel, i) => expect(channel).toBeCloseTo(proposed[i]! * y(c0) * residualGain / y(proposed) * gain * 0.65, 12));
          return y(result);
        });
        for (let a = 0; a < 4; a += 1) for (let b = 0; b < 4; b += 1) expect(values[a]! / values[b]!).toBeCloseTo(nominal[a]! / nominal[b]!, 12);
      }
    }
  });

  it.each([424242, 0, 2147483647, 4294967295])('uses real uploaded owners for room, far-box and card identities, seed %i', seed => {
    const layout = presentCityLayout(deriveCityLayout(seed)), model = deriveSkyriverDistrictModel(seed);
    const city = new SkyriverCity({ layout, quality: skyriverQualityFor(SkyriverQualityTier.High), colourSwitch: new SkyriverDistrictColourSwitch(true) });
    try {
      city.setFarMode('geometry');
      const mesh = actualMesh(city, 'skyriver.city.towers');
      const owner = mesh.geometry.getAttribute('aMaterial'), district = mesh.geometry.getAttribute('aDistrict');
      const occupancy = mesh.geometry.getAttribute('aBuilding');
      const masses = deriveCityMasses(layout);
      // 376d3c97: the tower mesh appends the urban boxes (aDistrict >= 4.5) after the avenue masses. The avenue count is
      // unchanged (same value at 9bab0b75). The urban count is a second assertion. Superseded: expect(mesh.count).toBe(masses.length).
      const avenueMasses: Record<number, number> = { 424242: 6519, 0: 6496, 2147483647: 6707, 4294967295: 6677 };
      const urbanBoxes: Record<number, number> = { 424242: 15509, 0: 14873, 2147483647: 15621, 4294967295: 15807 };
      expect(masses.length, 'avenue masses').toBe(avenueMasses[seed]);
      expect(mesh.count - masses.length, 'urban boxes').toBe(urbanBoxes[seed]);
      const variantsByDistrict = Array.from({ length: 5 }, () => new Map<number, number>());
      const ownerCodes = new Map<string, number>();
      // Avenue rows only: the urban rows have district ids 5 and above, outside the five avenue variant slots.
      for (let i = 0; i < masses.length; i += 1) {
        const m = masses[i]!, expectedOwner = Math.fround(m.materialOwner ?? m.building ?? buildingSeedOf(m.x, m.z));
        expect(owner.getX(i)).toBe(expectedOwner);
        expect(district.getX(i)).toBe(skyriverDistrictIdAt(model, m.anchorV ?? m.z));
        expect(occupancy.getX(i)).toBe(Math.fround(m.building ?? buildingSeedOf(m.x, m.z)));
        const d = district.getX(i), code = expectedCode(expectedOwner, d);
        expect(windowPaletteCode(owner.getX(i), d)).toBe(code);
        expect(windowPaletteHash(code)).toBe(code);
        const identity = `${expectedOwner}:${d}`;
        if (!ownerCodes.has(identity)) {
          ownerCodes.set(identity, code);
          const variant = (code % 32) % 12;
          const counts = variantsByDistrict[d]!; counts.set(variant, (counts.get(variant) ?? 0) + 1);
        } else expect(code).toBe(ownerCodes.get(identity));
      }
      for (let d = 0; d < 5; d += 1) {
        const counts = variantsByDistrict[d]!;
        expect(counts.size).toBe(4);
        const total = [...counts.values()].reduce((a, b) => a + b, 0);
        const dominant = t2Districts[d]!.rows.slice(0, 3).reduce<number>((sum, v) => sum + (counts.get(v) ?? 0), 0);
        expect(dominant / total).toBeGreaterThan(0.75);
      }
      const cardMesh = actualMesh(city, 'skyriver.city.impostors'), cards = cardMesh.geometry.getAttribute('aCard');
      const far = deriveFarTowers(layout).filter(f => f.layer >= 2);
      expect(cardMesh.count).toBe(far.length);
      for (let i = 0; i < far.length; i += 1) {
        const f = far[i]!, packed = cards.getX(i), q = Math.floor((packed - Math.floor(packed)) * 65536);
        const d = cards.getW(i), seed32 = Math.fround(buildingSeedOf(f.x, f.v));
        const code = expectedCode(seed32, d);
        expect(q).toBe(Math.floor(seed32 * 65536));
        expect(windowPaletteCodeFromQ(q, d)).toBe(code);
        const siblings = masses.map((m, slot) => ({ m, slot })).filter(({ m }) => m.x === f.x && m.z === f.v && m.layer === f.layer);
        expect(siblings.length).toBeGreaterThan(0);
        for (const { slot } of siblings) {
          expect(expectedCode(owner.getX(slot), district.getX(slot))).toBe(code);
          expect(windowPaletteHash(windowPaletteCode(owner.getX(slot), district.getX(slot)))).toBe(code);
        }
      }
      const trim = actualMesh(city, 'skyriver.city.trim'), trims = deriveCityTrims(layout);
      const trimOwner = trim.geometry.getAttribute('aMaterial');
      expect(trimOwner).toBeDefined();
      const heroes = deriveHeroBlades(layout);
      const detail = city.getRoofDetailEvidence();
      const prefixIds = Array.from({ length: detail.oldTrimCount }, (_, i) => i).filter(i => !skyriverTrimBlocksHero(trims, i, heroes));
      const suffixRows = detail.records.filter(r => r.drawState === 'drawn').sort((a, b) => a.drawIndex! - b.drawIndex!);
      const sourceIds = [...prefixIds, ...suffixRows.map(r => r.trimIndex),
        ...Array.from({ length: trims.count - detail.totalTrimCount }, (_, i) => detail.totalTrimCount + i)
          .filter(row => !skyriverTrimBlocksHero(trims, row, heroes))];
      for (const [i, row] of suffixRows.entries()) expect(row.drawIndex).toBe(prefixIds.length + i);
      const family = deriveCityAttachmentFamily(layout), uploadedIds = city.signMountEvidence().trims;
      expect(trim.count).toBe(sourceIds.length + family.parts.length);
      expect(uploadedIds.slice(0, sourceIds.length)).toEqual(sourceIds);
      expect(uploadedIds.slice(sourceIds.length)).toEqual(family.parts.map(part => part.sourceIndex));
      for (let i = 0; i < sourceIds.length; i += 1) {
        const sourceId = sourceIds[i]!, owner = trims.owner[sourceId]!;
        expect(trim.geometry.getAttribute('aSeed').getX(i)).toBe(trims.seedValue[sourceId]);
        expect(trimOwner.getX(i)).toBe(Math.fround(owner.materialOwner ?? buildingSeedOf(owner.x, owner.z)));
      }
      const authority = new Map(layout.boxes.map(row => [row.id, row]));
      const matrices = Array.from(trim.instanceMatrix.array).slice(0, trim.count * 16);
      for (const [index, part] of family.parts.entries()) {
        const slot = sourceIds.length + index, host = trims.owner[part.hostId >>> 1]!;
        const row = authority.get(part.sourceIndex * 2 + 1);
        if (!row) throw new Error('R29_PALETTE_ATTACHMENT_AUTHORITY');
        expect([row.sourceKind, row.sourceIndex]).toEqual([1, part.sourceIndex]);
        expect(matrices.slice(slot * 16, (slot + 1) * 16)).toEqual(row.matrix);
        expect(trim.geometry.getAttribute('aSeed').getX(slot)).toBe(Math.fround(part.seedValue / 0x100000000));
        expect(trimOwner.getX(slot)).toBe(Math.fround(part.materialOwner));
        expect(trimOwner.getX(slot)).toBe(Math.fround(host.materialOwner ?? buildingSeedOf(host.x, host.z)));
        expect(trim.geometry.getAttribute('aDistrict').getX(slot)).toBe(skyriverDistrictIdAt(model, part.anchorV));
        expect(trim.geometry.getAttribute('aKind').getX(slot)).toBe(part.role === 'rail' ? SKYRIVER_TRIM_RAILING : SKYRIVER_TRIM_ROOF_PLANT);
      }
    } finally { city.dispose(); }
  }, 20000);

  it('matches independent palette source fixtures and keeps visible building colour diversity', () => {
    const cases = [
      { q: 0, d: 0, rgb: [0.84, 0.92, 1] },
      { q: 1000, d: 1, rgb: [1, 0.24, 0.72] },
      { q: 0, d: 3, rgb: [1, 0.6, 0.24] },
    ];
    for (const { q, d, rgb } of cases) {
      const code = expectedCode((q + 0.5) / 65536, d);
      const saturation = 0.45 + 0.02 * (q % 7);
      const expected = rgb.map(value => 1 + (value / y(rgb) - 1) * saturation);
      windowPaletteUnit(code, 0.4).forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 12));
    }
    for (let d = 0; d < 5; d += 1) {
      const means = Array.from({ length: 20 }, (_, i) => windowPaletteMean(expectedCode((i * 3200 + 0.5) / 65536, d)));
      const colours = new Set(means.map(rgb => rgb.map(channel => channel.toFixed(3)).join(',')));
      expect(colours.size).toBeGreaterThanOrEqual(4);
      const spread = Math.max(...means.map(rgb => rgb[2] - rgb[0])) - Math.min(...means.map(rgb => rgb[2] - rgb[0]));
      expect(spread).toBeGreaterThan(0.15);
    }
  });

  it('uses the weighted mean of the actual room choices and keeps final Y through every stage', () => {
    for (let q = 0; q <= 65535; q += 257) for (let d = 0; d < 5; d += 1) {
      const code = expectedCode((q + 0.5) / 65536, d);
      expect(windowPaletteCode((q + 0.5) / 65536, d)).toBe(code);
      const identity = decodeWindowPalette(code);
      const weights = identity.accentCount === 2 ? [0.82, 0.12, 0.06] : [0.86, 0.14, 0];
      const samples = [windowPaletteUnit(code, 0.4), windowPaletteUnit(code, 0.9), windowPaletteUnit(code, 0.99)];
      const mean = [0, 1, 2].map(channel => samples.reduce((sum, rgb, i) => sum + rgb[channel]! * weights[i]!, 0));
      expect(windowPaletteMean(code)).toEqual(mean);
      for (const unit of [...samples, mean]) expect(y(unit)).toBeCloseTo(1, 12);
      const pane = [0.22, 0.05, 0.008] as const, silhouette = [0.017, 0.029, 0.1] as const, detail = [0.04, 0.012, 0.006] as const;
      for (const s of [0, 0.1, 0.5, 1]) for (const f of [0, s / 2, s]) {
        const emission = [0, 1, 2].map(i => pane[i]! * (1 - s) + silhouette[i]! * (s - f) + detail[i]! * f) as [number, number, number];
        const colour = recolourWindow(emission, samples[0]!);
        expect(y(colour)).toBeCloseTo(y(emission), 12);
        colour.forEach((channel, i) => expect(channel / y(colour)).toBeCloseTo(samples[0]![i]!, 12));
        expect(recolourWindow(emission, samples[0]!, 0)).toEqual(emission);
      }
    }
  });

  it('wires one owner code to all shader stages and keeps the screen darkening setting', () => {
    const { towerVertex: v, towerFragment: f, impostorVertex: cv, impostorFragment: cf } = SKYRIVER_CITY_SHADER_SOURCE;
    expect(v).toContain('float ownerQ = floor(clamp(aMaterial, 0.0, 1.0 - 1.0 / 65536.0) * 65536.0);');
    expect(v).toContain('vWindowPalette = windowPaletteCodeFromQ(ownerQ, aDistrict);');
    expect(v).toContain('vBuilding = aBuilding;');
    expect(f).toContain('recolourWindow(resolved, windowPaletteUnit(vWindowPalette, roomHash), uDistrictColour)');
    expect(f).toContain('averaged = recolourWindow(averaged, windowPaletteMean(vWindowPalette), uDistrictColour);');
    expect(f.indexOf('resolved = recolourWindow')).toBeGreaterThan(f.indexOf('resolved = mix( resolved, resolvedInterior, S )'));
    expect(cv).toContain('vVariant = aCard.x;');
    expect(cf).toContain('windowPaletteCodeFromQ(cardQ, vCardDistrict)');
    expect(cf).toContain('windowPaletteMean(cardPalette)');
    expect(SKYRIVER_INTERIOR_SCREEN_NEAR_SCALE).toBe(1 / 3);
  });

  it('keeps the old residual value guard and bounds the declared family prototype separately', () => {
    expect(STRUCTURE_MATERIAL_FAMILY_GAINS).toEqual([0.4, 0.9, 2.1, 0.6]);
    expect(STRUCTURE_MATERIAL_BASE_GAIN).toBe(0.65);
    expect(STRUCTURE_MATERIAL_COMBINED_GAIN_RANGE[0]).toBeCloseTo(0.2132, 12);
    expect(STRUCTURE_MATERIAL_COMBINED_GAIN_RANGE[1]).toBeCloseTo(1.6107, 12);
    for (const b of [-1, 0, 1]) for (const w of [-1, 0, 1]) for (const f of [-1, 0, 1]) for (let family = 0; family < 4; family += 1) {
      const c0 = [0.2, 0.4, 0.6] as const, proposed = [0.8, 0.05, 0.01] as const;
      const residual = y(normalizeMaterial(c0, proposed, b, w, f)) / y(c0);
      expect(residual).toBeGreaterThanOrEqual(0.82 - 1e-12); expect(residual).toBeLessThanOrEqual(1.18 + 1e-12);
      const combined = y(normalizeFamilyMaterial(c0, proposed, b, w, f, family)) / y(c0);
      expect(combined).toBeCloseTo(residual * [0.4, 0.9, 2.1, 0.6][family]! * 0.65, 12);
      expect(combined).toBeGreaterThanOrEqual(0.2132 - 1e-12); expect(combined).toBeLessThanOrEqual(1.6107 + 1e-12);
    }
  });
});
