import { describe, expect, it } from 'vitest';
import { DataTexture, NoBlending, ShaderMaterial } from 'three';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { deriveSignMediaLayout, type SignMediaAtlas } from '../src/render/signMedia';
import * as signs from '../src/render/signShaders';

// This CPU test uses a real texture and atlas addresses. Browser checks measure pixels.
function material() {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const atlas: SignMediaAtlas = {
    ...deriveSignMediaLayout(), texture,
    prepareResolution: async () => { throw new Error('CPU_TEST_HAS_NO_CANVAS'); },
    dispose: () => texture.dispose(),
  };
  const source = new ShaderMaterial({
    vertexShader: SKYRIVER_CITY_SHADER_SOURCE.signVertex,
    fragmentShader: SKYRIVER_CITY_SHADER_SOURCE.signFragment,
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 } },
    transparent: true, depthWrite: false,
  });
  signs.applySignDesignMaterial(source, new Float32Array([0, 6, 14, 40.7, 0, 0, 0.25, 0.0625]), atlas);
  return source;
}

function compile(source: ShaderMaterial) {
  const shader = { vertexShader: source.vertexShader, fragmentShader: source.fragmentShader, uniforms: source.uniforms };
  source.onBeforeCompile(shader as Parameters<ShaderMaterial['onBeforeCompile']>[0], undefined as never);
  return shader;
}

function scalar(expression: string, names: string[], values: number[]) {
  const step = (edge: number, x: number) => x < edge ? 0 : 1;
  return Function(...names, 'step', 'mod', 'floor', `return (${expression});`)(
    ...values, step, (a: number, b: number) => a - b * Math.floor(a / b), Math.floor,
  ) as number;
}

describe('sign animation and late depth materials', () => {
  it('keeps every phase moving at all three quality tiers', () => {
    const source = material();
    try {
      const fragment = compile(source).fragmentShader;
      const gains = [...fragment.matchAll(/float animG = ([^;]+);/g)].map(match => match[1]!);
      expect(gains.length).toBeGreaterThanOrEqual(4);
      for (const gain of gains) for (let tier = 0; tier < 3; tier++) for (let i = 0; i < 128; i++) {
        const phase = i / 128;
        const speed = scalar(gain, ['uQualityTier', 'phase', 'phaseRank'], [tier, phase, phase]);
        expect(speed).toBeGreaterThanOrEqual(0.65);
        expect(speed).toBeLessThanOrEqual(1);
      }
    } finally { source.dispose(); }
  });

  it('keeps actual screen frame addresses inside each authored campaign', () => {
    const source = material();
    try {
      const fragment = compile(source).fragmentShader;
      const screen = fragment.split('} else if ( mediaType < 1.5 ) {')[1]!;
      const expression = screen.match(/float cutFrame = ([\s\S]*?);/)![1]!;
      const gain = screen.match(/float animG = ([^;]+);/)![1]!;
      const speed = screen.match(/float cutSpeed = ([^;]+);/)![1]!;
      for (const ad of deriveSignMediaLayout().horizontalAds) for (let tier = 0; tier < 3; tier++) {
        const visited = new Set<number>();
        for (let frame = 0; frame < 1200; frame++) {
          const time = frame / 30;
          const animG = scalar(gain, ['uQualityTier', 'phase'], [tier, 0.91]);
          const cutSpeed = scalar(speed, ['uQualityTier'], [tier]);
          const index = scalar(expression, ['motionClass', 'uTime', 'cutSpeed', 'animG', 'phase', 'frameCount'],
            [4, time, cutSpeed, animG, 0.91, ad.frameCount]);
          expect(Number.isInteger(index)).toBe(true);
          expect(index).toBeGreaterThanOrEqual(0);
          expect(index).toBeLessThan(ad.frames.length);
          visited.add(index);
        }
        expect(visited.size).toBe(ad.frameCount);
      }
    } finally { source.dispose(); }
  });

  it('shares live animation uniforms and vertex motion with a depth-only material', () => {
    const source = material();
    try {
      expect(typeof signs.createSignDepthMaterial).toBe('function');
      const depth = signs.createSignDepthMaterial(source);
      try {
        expect(depth.uniforms).toBe(source.uniforms);
        expect(depth.onBeforeRender).toBe(source.onBeforeRender);
        expect(depth.colorWrite).toBe(false);
        expect(depth.depthWrite).toBe(true);
        expect(depth.depthTest).toBe(true);
        expect(depth.transparent).toBe(false);
        expect(depth.blending).toBe(NoBlending);
        expect(depth.defines.SKYRIVER_SIGN_DEPTH_PASS).toBe(1);
        expect(depth.customProgramCacheKey()).not.toBe(source.customProgramCacheKey());
        const colorShader = compile(source), depthShader = compile(depth);
        expect(depthShader.vertexShader).toBe(colorShader.vertexShader);
        expect(depthShader.fragmentShader).toBe(colorShader.fragmentShader);
        expect(depthShader.fragmentShader).toContain('if ( depthCoverage < depthThreshold ) discard;');
        expect(depthShader.fragmentShader).toContain('if ( inside < 0.5 ) discard;');
        for (const time of [0, 0.5, 1.5, 7]) {
          source.uniforms.uTime!.value = time;
          expect(depthShader.uniforms.uTime!.value).toBe(time);
        }
      } finally { depth.dispose(); }
    } finally { source.dispose(); }
  });
});
