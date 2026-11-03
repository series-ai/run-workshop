import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SkyriverSignOrder, readSignDesignRows } from '../src/render/signOrder';
import { createSignDepthMaterial } from '../src/render/signShaders';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { SIGN_PRESENTATION_GLSL, signPresentationCentreY } from '../src/render/signPresentation';

interface CapturedAttribute { readonly itemSize: number; readonly count: number; readonly array: readonly number[] }
interface Capture {
  readonly attributes: Readonly<Record<string, CapturedAttribute>>;
  readonly design: { readonly width: number; readonly height: number; readonly data: readonly number[] };
}
// Actual WebGL-bound rows from seed 424242 before sorting was added.
// Capture source: c08efe7046e355cef600d7d815b66c777108cf1d2e759aff64734a41a620289e.
// Input file SHA256: a8f58b7064ee427273597e6484f24bfcd732ab9547da99797d212889ddc8afbe.
// Compressed data keeps this check independent of ignored local evidence files.
const capturedBytes = gunzipSync(Buffer.from(`
H4sIAAAAAAAC/+19yZIkOZLdv9TZ3QX70jfKkCeK8DK8UeZQM12cKZGebkp1NSnkSP8731OFmcEMMA+LzIzMqMroaM+s9LAFUOjydAH0P3748ddff/n5n//2
609//eEP//HD//rLX3/+9ee//Jn//fOvP/37P/78/3764Q/+9sO//OVvf/71hz9Ed/vhx19++fH//vCH/3E3j3iTz237L/nyvn17P36NP2wx8r9so4sx+3x7
6beh2Mr/ee+Cy7Xwutl34733z7n55UG/ZszX3/p5Iz4d0/2l337JIb9igV4a8v1VY/4s1njVqNvQn/DNZyzv50z3E8bU5PeT1/YLz/TZgO4v/PILDvf6urww
3Ptrxvs57PCaEX+6Pn4+oSuS8Ska9RmPXmDuT1U/nyI0n6vVXiLwyS//6e+3H/72v/fG202Nt7lZ+YGVbn+2vx915B9js3xVnYvW12Rf86W96bumT7721fSp
+tyTcXzqqxZafN6Up0/+oO/XoG/Py3b9Mdt8um/M+mMpOD/+w49//ekf//bL//zxX366gn/N7eTnUaKIpfMl2BJz/fj64+vf09dRv7a2OlPdl/s2qaCXYnKF
UftC3579+UbvU1Xy059//eVUi3hnNzXio60PE22OuVgXb6CJeWSD/8ZjnXx1d9a7BxSdC8lUn+PNReMepoaaTTae1xQTH8lCG6blQXdbagRGKI5K0ha5rdhH
DTlHX03CNSnnR8LKOszBhFQAPr1P6eFLynoHhvMIyaWQQgl8NXCG8AUucxajwS3OBf+wtgRTnI7G+oBJVG/q+lWs4ZFwnwvBBnn53VW8KuK96+tqcXhQxn2x
zQsDeyRjUwnLN5gXbsvJuGUWzuLRJWBWAcYi8UE2JczUxWpgItp9rjr78MkrUSPHjOtLSIk3lVuo6eGCjfjCm4Lx8lUlPMj/xmerpL+XAoqE7EyIpYIm5RYj
KLYnia2xPmrNYHDfVhEPfhhfsfilVqHBLdV8pAmuArALIZi6zOWeXH1gaQuoUEPEZG4FN+JVmIuuLd6YnQc7OixVjUpwz7tcST7rVzdXysMbX7wHZlQe4WIb
iyEGLHIBOW/3AK7BQ6wJmJESGI9xeDgmvNyIWTywRtXi1zWnmPA6LFTwoFPUJb9hWBE4FQwUTcbyZe8xO1fzDWv+CAacZB10AIh0Kxm0z+CDkIXHgUBiwdAM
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
FnFUsawBAA==
`, 'base64'));
const capture = JSON.parse(capturedBytes.toString()) as Capture;
const CAPTURE_SHA = 'def4a9893c9073ab16beb8bb45cd6a3d39e6afa0fdd52ee674c4b743c0ecc1f7';

function fixture() {
  const geometry = new THREE.InstancedBufferGeometry(); geometry.instanceCount = 321;
  const canonical = new Map<string, Float32Array>();
  for (const [name, row] of Object.entries(capture.attributes)) {
    const values = new Float32Array(row.array);
    geometry.setAttribute(name, row.count === 321
      ? new THREE.InstancedBufferAttribute(values, row.itemSize) : new THREE.BufferAttribute(values, row.itemSize));
    canonical.set(name, values.slice());
  }
  const design = new Float32Array(capture.design.data);
  const texture = new THREE.DataTexture(design, capture.design.width, capture.design.height, THREE.RGBAFormat, THREE.FloatType);
  const material = new THREE.ShaderMaterial({ vertexShader: SKYRIVER_CITY_SHADER_SOURCE.signVertex,
    fragmentShader: SKYRIVER_CITY_SHADER_SOURCE.signFragment,
    uniforms: { uSignDesign: { value: texture }, uTime: { value: 0 } }, transparent: true, depthWrite: false });
  return { geometry, texture, material, canonical, originalDesign: design.slice(),
    dispose() {
      const textures = new Set<THREE.Texture>([texture]);
      for (const uniform of Object.values(material.uniforms)) if (uniform.value instanceof THREE.Texture) textures.add(uniform.value);
      for (const owned of textures) owned.dispose();
      geometry.dispose(); material.dispose();
    } };
}
type Fixture = ReturnType<typeof fixture>;
function camera(position: readonly [number, number, number], target: readonly [number, number, number]) {
  const view = new THREE.PerspectiveCamera(62, 16 / 9, 1, 14000);
  view.position.set(...position); view.lookAt(...target); view.updateMatrixWorld(true); return view;
}
// These expressions come from the real shader source. The browser drive checks GPU output.
const heightBody = SIGN_PRESENTATION_GLSL.match(/float signDisplayHeight\([^]*?\) \{([^]*?)\n\}/)![1]!
  .replaceAll('size.x', 'width').replaceAll('size.y', 'height');
const shaderHeight = Function('width', 'height', 'species', 'min', heightBody) as
  (width: number, height: number, species: number, min: typeof Math.min) => number;
const driftBody = SIGN_PRESENTATION_GLSL.match(/float signHologramDrift\([^]*?\) \{([^]*?)\n\}/)![1]!;
const shaderDrift = Function('mediaCode', 'phase', 'timeS', 'sin', driftBody) as
  (mediaCode: number, phase: number, timeS: number, sin: typeof Math.sin) => number;
function shaderCentre(f: Fixture, source: number, time: number): THREE.Vector3 {
  const centres = f.canonical.get('aCentre')!, sizes = f.canonical.get('aSize')!, design = f.originalDesign;
  const height = shaderHeight(sizes[source * 2]!, sizes[source * 2 + 1]!, design[source * 8]!, Math.min);
  const y = centres[source * 3 + 1]! + (height - sizes[source * 2 + 1]!) * 0.5
    + shaderDrift(design[source * 8 + 2]!, design[source * 8 + 3]!, time, Math.sin);
  return new THREE.Vector3(centres[source * 3], y, centres[source * 3 + 2]);
}
function words(array: THREE.TypedArray): Uint8Array { return new Uint8Array(array.buffer, array.byteOffset, array.byteLength); }
function expectMappedRows(f: Fixture, order: SkyriverSignOrder) {
  expect([...order.sourceIds].sort((a, b) => a - b)).toEqual(Array.from({ length: 321 }, (_, i) => i));
  for (const [name, canonical] of f.canonical) {
    const attribute = f.geometry.getAttribute(name);
    if (!(attribute instanceof THREE.InstancedBufferAttribute)) { expect(words(attribute.array)).toEqual(words(canonical)); continue; }
    expect(words(order.canonicalAttribute(name)), `canonical:${name}`).toEqual(words(canonical));
    const size = attribute.itemSize * 4, target = words(attribute.array), original = words(canonical);
    for (let slot = 0; slot < 321; slot += 1) {
      const source = order.sourceIds[slot]!;
      expect(target.subarray(slot * size, (slot + 1) * size), `${name}:${slot}->${source}`)
        .toEqual(original.subarray(source * size, (source + 1) * size));
    }
  }
  const target = words(readSignDesignRows(f.texture, 321)), original = words(f.originalDesign), size = 32;
  for (let slot = 0; slot < 321; slot += 1) {
    const source = order.sourceIds[slot]!;
    expect(target.subarray(slot * size, (slot + 1) * size), `design:${slot}->${source}`)
      .toEqual(original.subarray(source * size, (source + 1) * size));
  }
}
function expectDepthOrder(f: Fixture, order: SkyriverSignOrder, view: THREE.Camera, time: number) {
  let previousDepth = Infinity, previousId = -1;
  for (const source of order.sourceIds) {
    const depth = Math.floor(-shaderCentre(f, source, time).applyMatrix4(view.matrixWorldInverse).z / 0.02);
    expect(depth).toBeLessThanOrEqual(previousDepth);
    if (depth === previousDepth) expect(source).toBeGreaterThan(previousId);
    previousDepth = depth; previousId = source;
  }
}

describe('actual sign rows remain atomic through draw ordering', () => {
  it('uses the complete captured city population and design rows', () => {
    expect(createHash('sha256').update(capturedBytes).digest('hex')).toBe(CAPTURE_SHA);
    expect(capture.attributes.aCentre!.count).toBe(321); expect(capture.design.width).toBe(642);
    expect(capture.design.data).toHaveLength(321 * 8);
    expect(capture.design.data.filter((_, i) => i % 8 === 2).filter(value => value >= 20)).toHaveLength(8);
  });
  it('maps every attribute and both texels after camera changes and hologram motion', () => {
    const f = fixture(), order = new SkyriverSignOrder(f.geometry, f.material);
    const views = [camera([0, 1300, 0], [0, 1300, 2000]), camera([2300, 1400, -3600], [1590, 1010, -3200]),
      camera([0, 800, 1500], [1000, 1000, 0])];
    try {
      for (const view of views) for (const time of [0, 0.25, 1.5, 17, 90]) {
        order.update(view, time); expectMappedRows(f, order); expectDepthOrder(f, order, view, time);
        expect(order.evidence().uploadBytes).toBeLessThanOrEqual(65536);
      }
    } finally { f.dispose(); }
  });
  it('skips held-camera uploads and restores a previously sampled moment', () => {
    const f = fixture(), order = new SkyriverSignOrder(f.geometry, f.material);
    const a = camera([2300, 1400, -3600], [1590, 1010, -3200]), b = camera([-1100, 900, 3500], [0, 1200, 0]);
    try {
      order.update(a, 7.25);
      const ids = [...order.sourceIds], design = readSignDesignRows(f.texture, 321).slice();
      const versions = Object.entries(f.geometry.attributes).map(([name, attribute]) => [name, (attribute as THREE.BufferAttribute).version]);
      const textureVersion = f.texture.version, changes = order.evidence().changes;
      order.update(a, 7.25); expect(order.evidence().changes).toBe(changes); expect(order.evidence().uploadBytes).toBe(0);
      expect(f.texture.version).toBe(textureVersion);
      expect(Object.entries(f.geometry.attributes).map(([name, attribute]) => [name, (attribute as THREE.BufferAttribute).version])).toEqual(versions);
      order.update(b, 100); order.update(a, 7.25);
      expect([...order.sourceIds]).toEqual(ids); expect(words(readSignDesignRows(f.texture, 321))).toEqual(words(design)); expectMappedRows(f, order);
    } finally { f.dispose(); }
  });
  it('uses canonical IDs for actual boards at the same camera depth', () => {
    const f = fixture(), order = new SkyriverSignOrder(f.geometry, f.material), centres = f.canonical.get('aCentre')!;
    const first = new THREE.Vector3().fromArray(centres, 0), second = new THREE.Vector3().fromArray(centres, 3);
    const midpoint = first.clone().add(second).multiplyScalar(0.5); midpoint.y = 1000;
    const direction = new THREE.Vector3(second.z - first.z, 0, first.x - second.x).normalize();
    const position = midpoint.clone().addScaledVector(direction, -1000.01);
    const view = camera(position.toArray() as [number, number, number], midpoint.toArray() as [number, number, number]);
    try {
      expect(Math.floor(-shaderCentre(f, 0, 0).applyMatrix4(view.matrixWorldInverse).z / 0.02))
        .toBe(Math.floor(-shaderCentre(f, 1, 0).applyMatrix4(view.matrixWorldInverse).z / 0.02));
      for (const nudge of [-0.001, 0, 0.001, 0, -0.001]) {
        view.position.copy(position).addScaledVector(direction, nudge); view.updateMatrixWorld(true); order.update(view, 0);
        expect([...order.sourceIds].indexOf(0)).toBeLessThan([...order.sourceIds].indexOf(1)); expectDepthOrder(f, order, view, 0);
      }
    } finally { f.dispose(); }
  });
  it('keeps late depth attached to the same reordered design texture', () => {
    const f = fixture(), depth = createSignDepthMaterial(f.material), order = new SkyriverSignOrder(f.geometry, f.material);
    try {
      expect(depth.uniforms).toBe(f.material.uniforms); expect(depth.uniforms.uSignDesign!.value).toBe(f.texture);
      order.update(camera([0, 1300, 0], [0, 1300, 2000]), 0);
      expect(readSignDesignRows(depth.uniforms.uSignDesign!.value, 321)).toBe(readSignDesignRows(f.texture, 321));
      expect(depth.colorWrite).toBe(false); expect(depth.depthWrite).toBe(true); expect(depth.blending).toBe(THREE.NoBlending);
    } finally { depth.dispose(); f.dispose(); }
  });
  it('matches CPU centre adjustment and drift to actual shader expressions', () => {
    const f = fixture(), centres = f.canonical.get('aCentre')!, sizes = f.canonical.get('aSize')!, design = f.originalDesign;
    try {
      for (let source = 0; source < 321; source += 1) for (const time of [-20, 0, 0.1, 1, 30, 150]) {
        expect(signPresentationCentreY(centres[source * 3 + 1]!, sizes[source * 2]!, sizes[source * 2 + 1]!,
          design[source * 8]!, design[source * 8 + 2]!, design[source * 8 + 3]!, time)).toBeCloseTo(shaderCentre(f, source, time).y, 10);
      }
    } finally { f.dispose(); }
  });
  it('restores live mutations to canonical IDs without exposing a mutable view', () => {
    const f = fixture(), order = new SkyriverSignOrder(f.geometry, f.material);
    try {
      order.update(camera([2300, 1400, -3600], [1590, 1010, -3200]), 7.25);
      const source = order.sourceIds[0]!, seed = f.geometry.getAttribute('aSeed');
      seed.setX(0, seed.getX(0) + 0.125);
      const canonical = order.canonicalAttribute('aSeed');
      expect(canonical[source]).toBe(seed.getX(0));
      expect(canonical[source]).not.toBe(f.canonical.get('aSeed')![source]);
      canonical.fill(0);
      expect(order.canonicalAttribute('aSeed')[source]).toBe(seed.getX(0));
      expect(() => order.canonicalAttribute('not-an-attribute')).toThrow(TypeError);
    } finally { f.dispose(); }
  });
  it('rejects late row replacement, addition, removal, and unknown row textures', () => {
    for (const change of ['add', 'replace', 'remove', 'texture', 'sampler'] as const) {
      const f = fixture(), order = new SkyriverSignOrder(f.geometry, f.material);
      try {
        if (change === 'add') f.geometry.setAttribute('aUnexpected', f.geometry.getAttribute('aSeed').clone());
        if (change === 'replace') f.geometry.setAttribute('aSeed', f.geometry.getAttribute('aSeed').clone());
        if (change === 'remove') f.geometry.deleteAttribute('aColor');
        if (change === 'texture') f.material.uniforms.uSignDesign!.value = new THREE.DataTexture(
          f.originalDesign.slice(), 642, 1, THREE.RGBAFormat, THREE.FloatType);
        if (change === 'sampler') f.material.uniforms.uUnexpectedRows = { value: new THREE.DataTexture(f.originalDesign.slice(), 642, 1, THREE.RGBAFormat, THREE.FloatType) };
        expect(() => order.update(camera([0, 1300, 0], [0, 1300, 2000]), 0)).toThrow(TypeError);
        expect(() => order.update(camera([0, 1300, 0], [0, 1300, 2000]), 0)).toThrow(/SKYRIVER_SIGN_ORDER_/);
      } finally { f.dispose(); }
    }
  });
  it('rejects incompatible row counts, grouping, interleaving, and texture bounds', () => {
    for (const change of ['count', 'group', 'interleave', 'texture', 'sampler'] as const) {
      const f = fixture();
      try {
        if (change === 'count') f.geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(f.canonical.get('aColor')!.slice(3), 3));
        if (change === 'group') (f.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute).meshPerAttribute = 2;
        if (change === 'interleave') {
          const data = new THREE.InstancedInterleavedBuffer(f.canonical.get('aCentre')!.slice(), 3);
          f.geometry.setAttribute('aCentre', new THREE.InterleavedBufferAttribute(data, 3, 0));
        }
        if (change === 'texture') f.texture.image.width += 1;
        if (change === 'sampler') f.material.uniforms.uUnexpectedRows = { value: new THREE.DataTexture(f.originalDesign.slice(), 642, 1, THREE.RGBAFormat, THREE.FloatType) };
        expect(() => new SkyriverSignOrder(f.geometry, f.material)).toThrow(TypeError);
      } finally { f.dispose(); }
    }
  });
});
