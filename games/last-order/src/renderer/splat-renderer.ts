import * as THREE from "three";
import { createSorterState, sortSplatsBackToFront, type SorterState } from "../splat/splat-sort.js";
import type { SplatBuffers } from "../splat/types.js";

const SPLAT_VERTEX_SHADER = /* glsl */ `
precision highp float;

attribute vec3 aCenter;
attribute vec3 aScale;
attribute vec4 aQuat;
attribute vec4 aColor;
uniform vec3 uLampPositions[2];
uniform vec3 uLampColors[2];
attribute float aOpacity;

uniform vec2 uViewport;
uniform float uSplatScale;
uniform vec2 uLens;


varying vec2 vLocal;
varying vec3 vColor;
varying float vOpacity;

mat3 quatToMat3(vec4 q) {
  float x = q.x, y = q.y, z = q.z, w = q.w;
  float x2 = x + x, y2 = y + y, z2 = z + z;
  float xx = x * x2, xy = x * y2, xz = x * z2;
  float yy = y * y2, yz = y * z2, zz = z * z2;
  float wx = w * x2, wy = w * y2, wz = w * z2;
  return mat3(
    1.0 - (yy + zz), xy + wz,         xz - wy,
    xy - wz,         1.0 - (xx + zz), yz + wx,
    xz + wy,         yz - wx,         1.0 - (xx + yy)
  );
}

void main() {
  vec4 camPos4 = viewMatrix * vec4(aCenter, 1.0);
  vec3 camPos = camPos4.xyz;

  // Cull splats behind the near plane
  if (camPos.z > -0.2) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vLocal = vec2(0.0);
    vColor = vec3(0.0);
    vOpacity = 0.0;
    return;
  }

  // 3D Covariance: Sigma = R * S * S^T * R^T
  mat3 R = quatToMat3(aQuat);
  vec3 s = aScale * uSplatScale;
  mat3 M = mat3(R[0] * s.x, R[1] * s.y, R[2] * s.z);
  mat3 Sigma3D = M * transpose(M);

  // Focal lengths in render-target pixels
  float fx = projectionMatrix[0][0] * uViewport.x * 0.5;
  float fy = projectionMatrix[1][1] * uViewport.y * 0.5;

  float tz = -camPos.z;
  float limX = 1.3 * (uViewport.x * 0.5) / max(fx, 1.0);
  float limY = 1.3 * (uViewport.y * 0.5) / max(fy, 1.0);
  float tx = clamp(camPos.x, -limX * tz, limX * tz);
  float ty = clamp(camPos.y, -limY * tz, limY * tz);

  // EWA Splatting Jacobian J (GLSL column-major)
  float invTz = 1.0 / tz;
  float invTz2 = invTz * invTz;
  mat3 J = mat3(
    fx * invTz,        0.0,               0.0,
    0.0,               fy * invTz,        0.0,
    fx * tx * invTz2,  fy * ty * invTz2,  0.0
  );

  mat3 W = mat3(viewMatrix);
  mat3 T = J * W;
  mat3 cov = T * Sigma3D * transpose(T);

  // Add 0.16 px^2 low-pass filter so tiny splats remain crisp without mushy bloat
  float a = cov[0][0] + 0.16;
  float b = cov[0][1];
  float c = cov[1][1] + 0.16;

  float sourceDet = max(a*c-b*b,1e-6);
  float defocus = min(2.8, uLens.y * abs(1.0/tz - 1.0/max(.1,uLens.x)));
  a += defocus*defocus;
  c += defocus*defocus;
  float mid = 0.5 * (a + c);
  float det = max(a * c - b * b, 1e-6);
  float disc = sqrt(max(0.0, mid * mid - det));
  float lambda1 = max(0.08, mid + disc);
  float lambda2 = max(0.08, mid - disc);

  vec2 v1;
  if (abs(b) > 1e-5) {
    v1 = normalize(vec2(b, lambda1 - a));
  } else {
    v1 = (a >= c) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  }
  vec2 v2 = vec2(-v1.y, v1.x);

  // Clamp maximum splat radius in pixels to protect fill rate
  float r1 = min(sqrt(lambda1), 64.0);
  float r2 = min(sqrt(lambda2), 64.0);

  vec2 localSigma = position.xy * 2.4;
  vec2 pxOffset = v1 * (r1 * localSigma.x) + v2 * (r2 * localSigma.y);

  vec4 clipCenter = projectionMatrix * camPos4;
  vec2 ndcOffset = (pxOffset * 2.0) / uViewport;
  gl_Position = vec4(clipCenter.xy + ndcOffset * clipCenter.w, clipCenter.z, clipCenter.w);

  vLocal = localSigma;
  vColor = aColor.rgb;
  if (aColor.a > 0.0) {
    vec3 eye = normalize(cameraPosition - aCenter);
    for (int lamp = 0; lamp < 2; lamp++) {
      vec3 ray = uLampPositions[lamp] - aCenter;
      vec3 lightDir = normalize(ray);
      vec3 halfway = normalize(lightDir + eye);
      float spec = pow(max(dot(R[2], halfway), 0.0), 32.0);
      float grazing = 0.32 + 0.68 * pow(1.0 - abs(dot(R[2],eye)), 2.0);
      float gloss = (lamp == 0 ? mod(aColor.a, 256.0) : floor(aColor.a / 256.0)) / 255.0;
      vColor += uLampColors[lamp] * (gloss * spec * grazing / (0.34 + 0.15 * dot(ray,ray)));
    }
  }
  vOpacity = aOpacity * sqrt(sourceDet/det);
}
`;

const SPLAT_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec2 vLocal;
varying vec3 vColor;
varying float vOpacity;

void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 > 5.76) discard;

  // Crisp sculpted Gaussian surfel kernel
  float gauss = exp(-1.12 * r2);
  float alpha = min(0.99, gauss * vOpacity * 1.42);
  if (alpha < (vOpacity < .15 ? .0035 : .018)) discard;

  gl_FragColor = vec4(vColor * alpha, alpha);
}
`;

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BRIGHT_PASS_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tInput;
uniform float uThreshold;
varying vec2 vUv;

void main() {
  vec3 c = texture2D(tInput, vUv).rgb;
  float luma = max(c.r, max(c.g, c.b));
  float knee = smoothstep(uThreshold * 0.72, uThreshold * 1.45, luma);
  gl_FragColor = vec4(c * knee, 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tInput;
uniform vec2 uStep;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
  sum += texture2D(tInput, vUv + uStep * 1.384615).rgb * 0.316216;
  sum += texture2D(tInput, vUv - uStep * 1.384615).rgb * 0.316216;
  sum += texture2D(tInput, vUv + uStep * 3.230769).rgb * 0.070270;
  sum += texture2D(tInput, vUv - uStep * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uGridRes;
uniform float uBloomStrength;
uniform float uMoonlight;
varying vec2 vUv;

vec3 acesFilm(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  // Snap UVs strictly to the low-res virtual pixel grid for crisp pixel-art edges
  vec2 snappedUv = (floor(vUv * uGridRes) + 0.5) / uGridRes;

  vec3 base = texture2D(tScene, snappedUv).rgb;
  // Pixel-locked selective bloom preserves sharp pixels while giving neon & lanterns lush halation
  vec3 bloomPixel = texture2D(tBloom, snappedUv).rgb;
  vec3 hdr = base + bloomPixel * uBloomStrength;

  // Only feather the extreme horizontal outer edges into pure void (NO keyhole porthole mask!)
  float edgeX = abs(snappedUv.x * 2.0 - 1.0);
  float sideFade = 1.0 - smoothstep(0.84, 1.02, edgeX);
  hdr *= mix(sideFade, 1.0, uMoonlight);

  // Rich filmic contrast (velvety deep shadows + punchy neon highlights)
  // Keep the dim walls in shadow while the shop lights hold their exposure.
  float lightLevel = max(hdr.r, max(hdr.g, hdr.b));
  float nightExposure = mix(.81, 1.0, smoothstep(.045, .24, lightLevel));
  vec3 mapped = acesFilm(hdr * 1.12 * mix(1.0, nightExposure, uMoonlight));
  if(uMoonlight>0.5) {
    // Blue light remains in the shadows. The warm window retains its own colour.
    float luminance=dot(mapped,vec3(.2126,.7152,.0722));
    vec3 cooled=mix(vec3(luminance),mapped,.84)*vec3(.87,.94,1.04);
    vec2 pos=(snappedUv-.5)*2.0;
    float surround=smoothstep(.53,1.26,length(pos*vec2(.94,.84)));
    vec3 midnight=vec3(.00068,.00104,.00286);
    mapped=mix(midnight,cooled+midnight*.30,1.0-.73*surround);
  }
  mapped = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(mapped, 1.0);
}
`;

export interface RenderStats {
  readonly splatCount: number;
  readonly sortMs: number;
  readonly gridSize: number;
}

export class GaussianSplatRenderer {
  readonly webgl: THREE.WebGLRenderer;
  private readonly splatScene: THREE.Scene;
  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly postQuad: THREE.Mesh;

  private readonly capacity: number;
  private readonly sorterState: SorterState;
  private readonly sortedIndices: Uint32Array;

  private readonly instGeometry: THREE.InstancedBufferGeometry;
  private readonly aCenter: THREE.InstancedBufferAttribute;
  private readonly aScale: THREE.InstancedBufferAttribute;
  private readonly aQuat: THREE.InstancedBufferAttribute;
  private readonly aColor: THREE.InstancedBufferAttribute;
  private readonly aOpacity: THREE.InstancedBufferAttribute;
  private readonly splatMaterial: THREE.ShaderMaterial;

  private readonly brightMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;

  private gridSize: number;
  private sceneTarget: THREE.WebGLRenderTarget;
  private bloomTargetA: THREE.WebGLRenderTarget;
  private bloomTargetB: THREE.WebGLRenderTarget;

  constructor(canvas: HTMLCanvasElement, capacity: number, initialGridSize = 288, lamps: readonly {position:THREE.Vector3;color:THREE.Vector3}[] = []) {
    this.capacity = capacity;
    this.gridSize = initialGridSize;

    this.webgl = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.setClearColor(new THREE.Color(0x020308), 1);

    const gl = this.webgl.getContext();
    const isWebGL2 =
      typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    if (!isWebGL2) {
      throw new Error("GaussianSplatRenderer requires WebGL2");
    }

    this.sorterState = createSorterState(capacity);
    this.sortedIndices = new Uint32Array(capacity);

    // Instanced unit quad [-1, 1]^2
    const baseQuad = new THREE.PlaneGeometry(2, 2);
    this.instGeometry = new THREE.InstancedBufferGeometry();
    this.instGeometry.index = baseQuad.index;
    this.instGeometry.setAttribute("position", baseQuad.getAttribute("position"));

    this.aCenter = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.aScale = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.aQuat = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.aOpacity = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);

    this.aCenter.setUsage(THREE.DynamicDrawUsage);
    this.aScale.setUsage(THREE.DynamicDrawUsage);
    this.aQuat.setUsage(THREE.DynamicDrawUsage);
    this.aColor.setUsage(THREE.DynamicDrawUsage);
    this.aOpacity.setUsage(THREE.DynamicDrawUsage);

    this.instGeometry.setAttribute("aCenter", this.aCenter);
    this.instGeometry.setAttribute("aScale", this.aScale);
    this.instGeometry.setAttribute("aQuat", this.aQuat);
    this.instGeometry.setAttribute("aColor", this.aColor);
    this.instGeometry.setAttribute("aOpacity", this.aOpacity);

    this.splatMaterial = new THREE.ShaderMaterial({
      vertexShader: SPLAT_VERTEX_SHADER,
      fragmentShader: SPLAT_FRAGMENT_SHADER,
      uniforms: {
        uViewport: { value: new THREE.Vector2(initialGridSize, initialGridSize) },
        uLampPositions: {value: [0,1].map(i=>lamps[i]?.position ?? new THREE.Vector3())},
        uLampColors: {value: [0,1].map(i=>lamps[i]?.color ?? new THREE.Vector3())},
        uLens: {value:new THREE.Vector2(1,0)},
        uSplatScale: { value: 0.78 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });

    const mesh = new THREE.Mesh(this.instGeometry, this.splatMaterial);
    mesh.frustumCulled = false;
    this.splatScene = new THREE.Scene();
    this.splatScene.add(mesh);

    // Post-processing quad
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postScene = new THREE.Scene();

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BRIGHT_PASS_FRAG,
      uniforms: {
        tInput: { value: null },
        uThreshold: { value: 1.28 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tInput: { value: null },
        uStep: { value: new THREE.Vector2(1 / initialGridSize, 0) },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uGridRes: { value: new THREE.Vector2(initialGridSize, initialGridSize) },
        uMoonlight: {value:0},
        uBloomStrength: { value: 0.34 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compositeMat);
    this.postQuad.frustumCulled = false;
    this.postScene.add(this.postQuad);

    this.sceneTarget = this.createTarget(initialGridSize, THREE.NearestFilter);
    this.bloomTargetA = this.createTarget(Math.max(64, Math.floor(initialGridSize * 0.5)), THREE.LinearFilter);
    this.bloomTargetB = this.createTarget(Math.max(64, Math.floor(initialGridSize * 0.5)), THREE.LinearFilter);
  }

  private createTarget(
    size: number,
    filter: THREE.MagnificationTextureFilter,
    height = size,
  ): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(size, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: filter,
      magFilter: filter,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  setFocus(distance:number,aperture:number) {
    (this.splatMaterial.uniforms.uLens!.value as THREE.Vector2).set(distance,aperture);
  }

  setMoonlight() {
    this.compositeMat.uniforms.uMoonlight!.value=1;
    this.compositeMat.uniforms.uBloomStrength!.value=.54;
    this.brightMat.uniforms.uThreshold!.value=.56;
  }

  setGridSize(size: number, height = size): void {
    const width = Math.max(128, Math.min(512, Math.round(size)));
    const rows = Math.max(96, Math.min(512, Math.round(height)));
    if (width === this.sceneTarget.width && rows === this.sceneTarget.height) return;
    this.gridSize = width;
    this.sceneTarget.setSize(width, rows);
    this.bloomTargetA.setSize(Math.ceil(width / 2), Math.ceil(rows / 2));
    this.bloomTargetB.setSize(this.bloomTargetA.width, this.bloomTargetA.height);
    (this.splatMaterial.uniforms.uViewport!.value as THREE.Vector2).set(width, rows);
    (this.compositeMat.uniforms.uGridRes!.value as THREE.Vector2).set(width, rows);
  }

  setCanvasSize(px: number, dpr = 1): void {
    this.webgl.setPixelRatio(dpr);
    this.webgl.setSize(px, px, true);
  }

  render(splats: SplatBuffers, camera: THREE.PerspectiveCamera, gloss?: Uint16Array): RenderStats {
    const count = splats.count;
    if (count > this.capacity) {
      throw new Error(`Splat count (${count}) exceeds renderer capacity (${this.capacity})`);
    }

    camera.updateMatrixWorld();

    const t0 = performance.now();
    sortSplatsBackToFront(
      splats.positions,
      count,
      camera.matrixWorldInverse.elements,
      this.sortedIndices,
      this.sorterState,
    );
    const sortMs = performance.now() - t0;

    // Gather sorted splat attributes into GPU buffers
    const dstC = this.aCenter.array as Float32Array;
    const dstS = this.aScale.array as Float32Array;
    const dstQ = this.aQuat.array as Float32Array;
    const dstCol = this.aColor.array as Float32Array;
    const dstOp = this.aOpacity.array as Float32Array;

    const srcC = splats.positions;
    const srcS = splats.scales;
    const srcQ = splats.quaternions;
    const srcCol = splats.colors;
    const srcOp = splats.opacities;
    const order = this.sortedIndices;

    for (let i = 0; i < count; i++) {
      const idx = order[i]!;
      const i3 = i * 3;
      const s3 = idx * 3;
      dstC[i3] = srcC[s3]!;
      dstC[i3 + 1] = srcC[s3 + 1]!;
      dstC[i3 + 2] = srcC[s3 + 2]!;

      dstS[i3] = srcS[s3]!;
      dstS[i3 + 1] = srcS[s3 + 1]!;
      dstS[i3 + 2] = srcS[s3 + 2]!;

      const i4 = i * 4;
      const s4 = idx * 4;
      dstQ[i4] = srcQ[s4]!;
      dstQ[i4 + 1] = srcQ[s4 + 1]!;
      dstQ[i4 + 2] = srcQ[s4 + 2]!;
      dstQ[i4 + 3] = srcQ[s4 + 3]!;

      dstCol[i4] = srcCol[s3]!;
      dstCol[i4 + 1] = srcCol[s3 + 1]!;
      dstCol[i4 + 2] = srcCol[s3 + 2]!;
      dstCol[i4 + 3] = gloss?.[idx] ?? 0;

      dstOp[i] = srcOp[idx]!;
    }

    this.instGeometry.instanceCount = count;
    this.aCenter.clearUpdateRanges();
    this.aCenter.addUpdateRange(0, count * 3);
    this.aCenter.needsUpdate = true;
    this.aScale.clearUpdateRanges();
    this.aScale.addUpdateRange(0, count * 3);
    this.aScale.needsUpdate = true;
    this.aQuat.clearUpdateRanges();
    this.aQuat.addUpdateRange(0, count * 4);
    this.aQuat.needsUpdate = true;
    this.aColor.clearUpdateRanges();
    this.aColor.addUpdateRange(0, count * 4);
    this.aColor.needsUpdate = true;
    this.aOpacity.clearUpdateRanges();
    this.aOpacity.addUpdateRange(0, count);
    this.aOpacity.needsUpdate = true;

    // Pass 1: Render 3D Gaussian Splats into low-res HDR target
    this.webgl.setRenderTarget(this.sceneTarget);
    this.webgl.clear();
    this.webgl.render(this.splatScene, camera);

    // Pass 2: Extract HDR bright emissive highlights
    this.brightMat.uniforms.tInput!.value = this.sceneTarget.texture;
    this.postQuad.material = this.brightMat;
    this.webgl.setRenderTarget(this.bloomTargetA);
    this.webgl.render(this.postScene, this.postCamera);

    // Pass 3 & 4: Two iterations of separable Gaussian bloom blur
    const bloomRes = this.bloomTargetA.width;
    const stepVec = this.blurMat.uniforms.uStep!.value as THREE.Vector2;
    this.postQuad.material = this.blurMat;

    for (let pass = 0; pass < 2; pass++) {
      const radius = (pass === 0 ? 0.85 : 1.5)*(this.compositeMat.uniforms.uMoonlight!.value?1.8:1);
      stepVec.set(radius / bloomRes, 0);
      this.blurMat.uniforms.tInput!.value = this.bloomTargetA.texture;
      this.webgl.setRenderTarget(this.bloomTargetB);
      this.webgl.render(this.postScene, this.postCamera);

      stepVec.set(0, radius / this.bloomTargetA.height);
      this.blurMat.uniforms.tInput!.value = this.bloomTargetB.texture;
      this.webgl.setRenderTarget(this.bloomTargetA);
      this.webgl.render(this.postScene, this.postCamera);
    }

    // Pass 5: Crisp pixel-grid composite + bloom + tone mapping to screen
    this.compositeMat.uniforms.tScene!.value = this.sceneTarget.texture;
    this.compositeMat.uniforms.tBloom!.value = this.bloomTargetA.texture;
    this.postQuad.material = this.compositeMat;
    this.webgl.setRenderTarget(null);
    this.webgl.render(this.postScene, this.postCamera);

    return {
      splatCount: count,
      sortMs,
      gridSize: this.gridSize,
    };
  }
}
