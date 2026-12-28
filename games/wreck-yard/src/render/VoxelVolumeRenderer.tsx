import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeElements } from '@react-three/fiber';
import { buildMacroOccupancyVolume } from 'voxel-kit';
import { SCORCH_MATERIAL } from '../sim/constants';
import { COLD_AGE, HEAT_GLSL, type BodyHeatLook } from './heatLook';
import { ART_STYLE, YARD_LIGHTING } from './style/artStyle';
import { toonGlsl } from './style/toonGlsl';
import { isMobileDevice } from './DynamicDpr';
import type { PortalPlane4 } from '@series-inc/rundot-syncplay/physics/3d';
import { markPortalViewClipMaterial, type PortalViewClipUniforms } from './portalScene';
import { gravitySurfaceGlsl } from './gravitySurface';

type MeshSurfaceProps = Omit<ThreeElements['mesh'], 'args' | 'material' | 'position' | 'scale'>;
type VoxelDims = { x: number; y: number; z: number };

const DEFAULT_MATERIAL_PARAMS = new Uint8Array(256 * 4);
const PALETTE_TEX_CACHE = new WeakMap<Uint8Array, THREE.DataTexture>();
const MATERIAL_PARAMS_TEX_CACHE = new WeakMap<Uint8Array, THREE.DataTexture>();
const IDENTITY_MATRIX = new THREE.Matrix4();
let sharedUnitBoxGeometry: THREE.BoxGeometry | null = null;
let sharedEmptyWorldTexture: THREE.Data3DTexture | null = null;

interface SharedVolumeEntry {
  readonly key: string;
  readonly dims: VoxelDims;
  readonly voxels: Uint8Array;
  readonly voxelTex: THREE.Data3DTexture;
  readonly macroVoxelTex: THREE.Data3DTexture;
  readonly macroCellSize: number;
  refs: number;
}

const SHARED_VOLUME_CACHE = new Map<string, SharedVolumeEntry>();

function hashVoxelBytes(voxels: Uint8Array, dims: VoxelDims): string {
  // FNV-1a 32-bit hash + length + dims; verified with byte-equality check on cache hit.
  let h = 2166136261;
  for (let i = 0; i < voxels.length; i += 1) {
    h ^= voxels[i]!;
    h = Math.imul(h, 16777619);
  }
  return `${dims.x}x${dims.y}x${dims.z}:${voxels.length}:${h >>> 0}`;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function acquireSharedVolume(voxels: Uint8Array, dims: VoxelDims): SharedVolumeEntry | null {
  const key = hashVoxelBytes(voxels, dims);
  const existing = SHARED_VOLUME_CACHE.get(key);
  if (existing) {
    if (!bytesEqual(existing.voxels, voxels)) return null;
    existing.refs += 1;
    return existing;
  }
  const macroVolume = buildMacroOccupancyVolume(voxels, dims, 4);
  const copy = new Uint8Array(voxels.length);
  copy.set(voxels);
  const voxelTex = makeVoxel3DTextureFromOwned(copy, dims.x, dims.y, dims.z);
  const macroVoxelTex = makeVoxel3DTextureFromOwned(
    macroVolume.data,
    macroVolume.dims.x,
    macroVolume.dims.y,
    macroVolume.dims.z,
  );
  const entry: SharedVolumeEntry = {
    key,
    dims: { x: dims.x, y: dims.y, z: dims.z },
    voxels: copy,
    voxelTex,
    macroVoxelTex,
    macroCellSize: macroVolume.cellSize,
    refs: 1,
  };
  SHARED_VOLUME_CACHE.set(key, entry);
  return entry;
}

function releaseSharedVolume(entry: SharedVolumeEntry): void {
  entry.refs -= 1;
  if (entry.refs <= 0) {
    SHARED_VOLUME_CACHE.delete(entry.key);
    entry.voxelTex.dispose();
    entry.macroVoxelTex.dispose();
  }
}

function normalizeTextureBytes(data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (data.buffer instanceof ArrayBuffer) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }

  const normalized = new Uint8Array(data.byteLength);
  normalized.set(data);
  return normalized;
}

function getSharedUnitBox(): THREE.BoxGeometry {
  if (!sharedUnitBoxGeometry) sharedUnitBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
  return sharedUnitBoxGeometry;
}

function getSharedEmptyWorldTex(): THREE.Data3DTexture {
  if (!sharedEmptyWorldTexture) {
    const tex = new THREE.Data3DTexture(new Uint8Array([0]), 1, 1, 1);
    tex.format = THREE.RedFormat;
    tex.type = THREE.UnsignedByteType;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    sharedEmptyWorldTexture = tex;
  }
  return sharedEmptyWorldTexture;
}

function getCachedPaletteTex(palette: Uint8Array): THREE.DataTexture {
  let tex = PALETTE_TEX_CACHE.get(palette);
  if (!tex) {
    tex = new THREE.DataTexture(normalizeTextureBytes(palette), 256, 1, THREE.RGBAFormat);
    tex.type = THREE.UnsignedByteType;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    PALETTE_TEX_CACHE.set(palette, tex);
  }
  return tex;
}

function getCachedMaterialParamsTex(params: Uint8Array): THREE.DataTexture {
  let tex = MATERIAL_PARAMS_TEX_CACHE.get(params);
  if (!tex) {
    tex = new THREE.DataTexture(normalizeTextureBytes(params), 256, 1, THREE.RGBAFormat);
    tex.type = THREE.UnsignedByteType;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    MATERIAL_PARAMS_TEX_CACHE.set(params, tex);
  }
  return tex;
}

function makeVoxel3DTextureFromOwned(data: Uint8Array, dimX: number, dimY: number, dimZ: number): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(normalizeTextureBytes(data), dimX, dimY, dimZ);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function makeVoxel3DTexture(data: Uint8Array, dimX: number, dimY: number, dimZ: number): THREE.Data3DTexture {
  // Always own a mutable copy so future same-dimension updates can overwrite in place without mutating sim state.
  const copy = new Uint8Array(data.length);
  copy.set(data);
  return makeVoxel3DTextureFromOwned(copy, dimX, dimY, dimZ);
}

export type VoxelVolumeRendererProps = MeshSurfaceProps & {
  dims: VoxelDims;
  voxels: Uint8Array;
  palette: Uint8Array;
  materialParams?: Uint8Array;
  voxelSize?: number;
  position?: [number, number, number];
  /** The body's last heat (heatLook.ts): its age in seconds and its voxel-space center. */
  heatRef?: { readonly current: BodyHeatLook };
  gravityRef?: { readonly current: { readonly held: boolean; readonly time: number } };
  worldOcclusion?: {
    texture: THREE.Data3DTexture;
    min: [number, number, number];
    max: [number, number, number];
    sunDirection?: [number, number, number];
  };
  /** Keep only the positive half-space of this plane while this body straddles a portal. */
  portalClipRef?: { readonly current: PortalPlane4 | null };
  /** A clipped copy at the linked end. Geometry and textures stay shared. */
  portalCopyRef?: { readonly current: VoxelPortalCopy | null };
  /** Hide the regular model outside a portal crossing. */
  portalStraddlerOnly?: boolean;
  /** Optional external frame-sync handle; when provided, skips registering a per-body R3F useFrame. */
  syncRef?: { current: (() => void) | null };
};

/** Fallback R3F frame driver mounted only when a voxel renderer is used without a parent frame registry. */
function StandaloneFrameTick({ tickRef }: { tickRef: { readonly current: (elapsed: number) => void } }) {
  useFrame(({ clock }) => tickRef.current(clock.elapsedTime));
  return null;
}

export interface VoxelPortalCopy {
  readonly transform: THREE.Matrix4;
  readonly clipPlane: PortalPlane4;
}

function setObjectClip(material: THREE.RawShaderMaterial, plane: PortalPlane4 | null): void {
  const uniforms = material.uniforms;
  const enabled = plane ? 1 : 0;
  const vector = uniforms.uObjectClipPlane!.value as THREE.Vector4;
  let changed = uniforms.uObjectClipEnabled!.value !== enabled;
  uniforms.uObjectClipEnabled!.value = enabled;
  if (plane) {
    changed ||= vector.x !== plane[0] || vector.y !== plane[1] || vector.z !== plane[2] || vector.w !== plane[3];
    vector.set(plane[0], plane[1], plane[2], plane[3]);
  }
  if (changed) material.uniformsNeedUpdate = true;
}

function setViewClip(material: THREE.RawShaderMaterial): PortalViewClipUniforms {
  const uniforms: PortalViewClipUniforms = {
    enabled: material.uniforms.uPortalViewClipEnabled!,
    plane: material.uniforms.uPortalViewClipPlane!,
  };
  markPortalViewClipMaterial(material, uniforms);
  return uniforms;
}

export function voxelContentKey(voxels: Uint8Array, dims: VoxelDims): string {
  return hashVoxelBytes(voxels, dims);
}

export function voxelBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return bytesEqual(a, b);
}

function createVoxelShaderMaterial({
  instanced,
  paletteTex,
  materialParamsTex,
  emptyWorldTex,
  worldOcclusion,
}: {
  instanced: boolean;
  paletteTex: THREE.DataTexture;
  materialParamsTex: THREE.DataTexture;
  emptyWorldTex: THREE.Data3DTexture;
  worldOcclusion?: VoxelVolumeRendererProps['worldOcclusion'];
}): THREE.RawShaderMaterial {
  const vertexShader = instanced
    ? /* glsl */ `
    precision highp float;
    in vec3 position;
    in mat4 instanceMatrix;
    in vec4 aHeat;
    in vec2 aGravity;
    in vec4 aObjectClip;

    uniform mat4 modelMatrix;
    uniform mat4 viewMatrix;
    uniform mat4 projectionMatrix;
    uniform vec3 cameraPosition;

    out vec3 vRayOriginLS;
    out vec3 vRayDirLS;
    flat out vec3 vM0;
    flat out vec3 vM1;
    flat out vec3 vM2;
    flat out vec3 vM3;
    flat out vec3 vRotCol0;
    flat out vec3 vRotCol1;
    flat out vec3 vRotCol2;
    flat out vec4 vHeat;
    flat out vec2 vGravity;
    flat out vec4 vObjectClip;

    void main() {
      mat4 worldMat = modelMatrix * instanceMatrix;
      vec3 c0 = worldMat[0].xyz;
      vec3 c1 = worldMat[1].xyz;
      vec3 c2 = worldMat[2].xyz;
      vec3 camDelta = cameraPosition - worldMat[3].xyz;
      // Analytical inverse for orthogonal rigid + axis-aligned box scale (avoids 4x4 cofactor inversion).
      vec3 originLS = vec3(
        dot(c0, camDelta) / dot(c0, c0),
        dot(c1, camDelta) / dot(c1, c1),
        dot(c2, camDelta) / dot(c2, c2)
      );
      vRayOriginLS = originLS;
      vRayDirLS = position - originLS;
      vM0 = c0;
      vM1 = c1;
      vM2 = c2;
      vM3 = worldMat[3].xyz;
      vRotCol0 = normalize(c0);
      vRotCol1 = normalize(c1);
      vRotCol2 = normalize(c2);
      vHeat = aHeat;
      vGravity = aGravity;
      vObjectClip = aObjectClip;
      gl_Position = projectionMatrix * viewMatrix * worldMat * vec4(position, 1.0);
    }
    `
    : /* glsl */ `
    precision highp float;
    in vec3 position;

    uniform mat4 modelMatrix;
    uniform mat4 viewMatrix;
    uniform mat4 projectionMatrix;
    uniform vec3 cameraPosition;

    out vec3 vRayOriginLS;
    out vec3 vRayDirLS;
    out vec3 vRotCol0;
    out vec3 vRotCol1;
    out vec3 vRotCol2;

    void main() {
      vec3 c0 = modelMatrix[0].xyz;
      vec3 c1 = modelMatrix[1].xyz;
      vec3 c2 = modelMatrix[2].xyz;
      vec3 camDelta = cameraPosition - modelMatrix[3].xyz;
      vec3 originLS = vec3(
        dot(c0, camDelta) / dot(c0, c0),
        dot(c1, camDelta) / dot(c1, c1),
        dot(c2, camDelta) / dot(c2, c2)
      );
      vRayOriginLS = originLS;
      vRayDirLS = position - originLS;
      vRotCol0 = normalize(c0);
      vRotCol1 = normalize(c1);
      vRotCol2 = normalize(c2);
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    }
    `;

  const fragmentShader = /* glsl */ `
    precision highp float;
    precision highp sampler3D;

    in vec3 vRayOriginLS;
    in vec3 vRayDirLS;
    ${instanced ? `
    flat in vec3 vM0;
    flat in vec3 vM1;
    flat in vec3 vM2;
    flat in vec3 vM3;
    flat in vec3 vRotCol0;
    flat in vec3 vRotCol1;
    flat in vec3 vRotCol2;
    flat in vec4 vHeat;
    flat in vec2 vGravity;
    flat in vec4 vObjectClip;
    ` : `
    in vec3 vRotCol0;
    in vec3 vRotCol1;
    in vec3 vRotCol2;
    uniform float uGravityHeld;
    uniform float uGravityTime;
    uniform float uHeatAge;
    uniform vec3 uHeatCenter;
    uniform float uObjectClipEnabled;
    uniform vec4 uObjectClipPlane;
    uniform mat4 modelMatrix;
    `}

    uniform sampler3D uVoxels;
    uniform sampler3D uMacroOcc;
    uniform sampler2D uPalette;
    uniform sampler2D uMaterialParams;
    uniform sampler3D uWorldOcc;
    uniform vec3 uDims;
    uniform float uMacroCellSize;
    uniform vec3 uWorldMin;
    uniform vec3 uWorldMax;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;
    uniform vec3 uGroundColor;
    uniform vec3 uFogColor;
    uniform float uHasWorldOcc;
    uniform float uIsMobile;
    uniform float uOutputSRGB;
    uniform int uHeatMaterial;
    uniform vec3 uBurntColor;
    uniform float uPortalViewClipEnabled;
    uniform vec4 uPortalViewClipPlane;
    uniform vec3 cameraPosition;
    uniform mat4 viewMatrix;
    uniform mat4 projectionMatrix;

    #include <colorspace_pars_fragment>

    ${toonGlsl}
    ${HEAT_GLSL}
    ${gravitySurfaceGlsl}

    out vec4 outColor;

    vec3 localToWorldPoint(vec3 p) {
      ${instanced ? 'return vM0 * p.x + vM1 * p.y + vM2 * p.z + vM3;' : 'return (modelMatrix * vec4(p, 1.0)).xyz;'}
    }

    vec3 localToWorldDir(vec3 d) {
      ${instanced ? 'return vM0 * d.x + vM1 * d.y + vM2 * d.z;' : 'return mat3(modelMatrix) * d;'}
    }

    vec3 defaultSurfaceNormal(vec3 rd) {
      vec3 absDir = abs(rd);
      if (absDir.x > absDir.y && absDir.x > absDir.z) {
        return vec3(-sign(rd.x), 0.0, 0.0);
      }
      if (absDir.y > absDir.z) {
        return vec3(0.0, -sign(rd.y), 0.0);
      }
      return vec3(0.0, 0.0, -sign(rd.z));
    }

    bool hitBox(vec3 ro, vec3 rd, out float tMin, out float tMax, out vec3 entryNormal) {
      vec3 safeDir = mix(vec3(1e-7), rd, greaterThan(abs(rd), vec3(1e-7)));
      vec3 inv = 1.0 / safeDir;
      vec3 t0s = (-0.5 - ro) * inv;
      vec3 t1s = ( 0.5 - ro) * inv;
      vec3 tsmaller = min(t0s, t1s);
      vec3 tbigger = max(t0s, t1s);
      tMin = max(max(tsmaller.x, tsmaller.y), tsmaller.z);
      tMax = min(min(tbigger.x, tbigger.y), tbigger.z);
      if (tMax < max(tMin, 0.0)) {
        return false;
      }
      if (tsmaller.x > tsmaller.y && tsmaller.x > tsmaller.z) {
        entryNormal = vec3(-sign(rd.x), 0.0, 0.0);
      } else if (tsmaller.y > tsmaller.z) {
        entryNormal = vec3(0.0, -sign(rd.y), 0.0);
      } else {
        entryNormal = vec3(0.0, 0.0, -sign(rd.z));
      }
      return true;
    }

    bool clipRayInterval(inout float tStart, inout float tEnd, vec3 ro, vec3 rd, vec4 plane) {
      vec3 worldOrigin = localToWorldPoint(ro);
      vec3 worldDirection = localToWorldDir(rd);
      float originDistance = dot(plane.xyz, worldOrigin) + plane.w;
      float directionDistance = dot(plane.xyz, worldDirection);
      if (abs(directionDistance) < 1e-7) return originDistance >= 0.0;
      float planeHit = -originDistance / directionDistance;
      if (directionDistance > 0.0) {
        tStart = max(tStart, planeHit);
      } else {
        tEnd = min(tEnd, planeHit);
      }
      return tStart <= tEnd;
    }

    bool isMacroEmpty(ivec3 cell) {
      ivec3 macroCell = cell / int(uMacroCellSize);
      return texelFetch(uMacroOcc, macroCell, 0).r < 0.01;
    }

    int voxelAt(ivec3 c) {
      return int(round(texelFetch(uVoxels, c, 0).r * 255.0));
    }

    float shadowAlongSun(vec3 worldPos, vec3 worldNormal) {
      if (uHasWorldOcc < 0.5) {
        return 1.0;
      }

      vec3 start = worldPos + worldNormal * 0.18 + uSunDir * 0.12;
      vec3 invSize = 1.0 / max(uWorldMax - uWorldMin, vec3(1e-4));
      vec3 startUvw = (start - uWorldMin) * invSize;
      if (startUvw.x > 1.0 || startUvw.y > 1.0 || startUvw.z > 1.0) {
        return 1.0;
      }
      float shadow = 1.0;
      int maxProbes = uIsMobile > 0.5 ? 3 : 7;
      float stepDist = uIsMobile > 0.5 ? 0.72 : 0.40;
      vec3 probeStep = uSunDir * stepDist * invSize;
      vec3 uvw = startUvw + uSunDir * (0.12 * invSize);
      for (int i = 0; i < 7; i++) {
        if (i >= maxProbes) break;
        if (!any(lessThan(uvw, vec3(0.0))) && !any(greaterThan(uvw, vec3(1.0)))) {
          float occ = texture(uWorldOcc, uvw).r;
          if (occ > 0.02) {
            shadow = min(shadow, clamp(1.0 - occ * 0.85, 0.36, 1.0));
            if (shadow <= 0.36) break;
          }
        }
        uvw += probeStep;
      }
      return shadow;
    }

    void main() {
      vec3 ro = vRayOriginLS;
      vec3 rd = normalize(vRayDirLS);

      float tEntry;
      float tExit;
      vec3 entryNormal;
      if (!hitBox(ro, rd, tEntry, tExit, entryNormal)) {
        discard;
      }

      float tStart = max(0.0, tEntry);
      float tEnd = tExit;
      ${instanced
        ? 'if (dot(vObjectClip.xyz, vObjectClip.xyz) > 0.5 && !clipRayInterval(tStart, tEnd, ro, rd, vObjectClip)) { discard; }'
        : 'if (uObjectClipEnabled > 0.5 && !clipRayInterval(tStart, tEnd, ro, rd, uObjectClipPlane)) { discard; }'}
      if (uPortalViewClipEnabled > 0.5 && !clipRayInterval(tStart, tEnd, ro, rd, uPortalViewClipPlane)) {
        discard;
      }
      if (tStart > tEnd) discard;

      vec3 roVox = (ro + 0.5) * uDims;
      vec3 rdVox = rd * uDims;
      vec3 p = roVox + rdVox * (tStart + 1e-5);
      ivec3 cell = ivec3(clamp(floor(p), vec3(0.0), uDims - vec3(1.0)));
      vec3 faceNormal = tEntry >= 0.0 ? entryNormal : defaultSurfaceNormal(rd);

      vec3 stepDir = sign(rdVox);
      vec3 invRdVox = 1.0 / max(abs(rdVox), vec3(1e-7));
      vec3 tDelta = invRdVox;
      vec3 nextBoundary = mix(vec3(cell), vec3(cell + 1), step(vec3(0.0), rdVox));
      vec3 tMax = (nextBoundary - roVox) * stepDir * invRdVox;

      tMax = mix(vec3(1e20), tMax, greaterThan(abs(rdVox), vec3(1e-7)));

      vec3 lightDir = normalize(uSunDir);
      vec3 heatCenter = ${instanced ? 'vHeat.xyz' : 'uHeatCenter'};
      float heatAgeVal = ${instanced ? 'vHeat.w' : 'uHeatAge'};
      float gravityHeldVal = ${instanced ? 'vGravity.x' : 'uGravityHeld'};
      float gravityTimeVal = ${instanced ? 'vGravity.y' : 'uGravityTime'};

      float tHit = tStart;
      int maxSteps = uIsMobile > 0.5 ? 56 : 96;
      for (int i = 0; i < 96; i++) {
        if (i >= maxSteps || tHit > tEnd + 1e-5) break;
        if (isMacroEmpty(cell)) {
          ivec3 macroIdx = cell / int(uMacroCellSize);
          vec3 nextMacroBoundary = mix(vec3(macroIdx) * uMacroCellSize, vec3(macroIdx + 1) * uMacroCellSize, step(vec3(0.0), rdVox));
          vec3 tMacroExit = (nextMacroBoundary - roVox) * stepDir * invRdVox;
          tMacroExit = mix(vec3(1e20), tMacroExit, greaterThan(abs(rdVox), vec3(1e-7)));
          float tSkip = min(min(tMacroExit.x, tMacroExit.y), tMacroExit.z);
          if (tSkip > tHit + 1e-4) {
            tHit = tSkip;
            if (tMacroExit.x <= tMacroExit.y && tMacroExit.x <= tMacroExit.z) {
              faceNormal = vec3(-stepDir.x, 0.0, 0.0);
            } else if (tMacroExit.y <= tMacroExit.z) {
              faceNormal = vec3(0.0, -stepDir.y, 0.0);
            } else {
              faceNormal = vec3(0.0, 0.0, -stepDir.z);
            }
            vec3 newP = roVox + rdVox * (tHit + 1e-5);
            cell = ivec3(floor(newP));
            if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, ivec3(uDims)))) {
              break;
            }
            nextBoundary = mix(vec3(cell), vec3(cell + 1), step(vec3(0.0), rdVox));
            tMax = (nextBoundary - roVox) * stepDir * invRdVox;
            tMax = mix(vec3(1e20), tMax, greaterThan(abs(rdVox), vec3(1e-7)));
            continue;
          }
        }

        int materialId = voxelAt(cell);
        if (materialId != 0) {
          float u = (float(materialId) + 0.5) / 256.0;
          vec4 albedo = texture(uPalette, vec2(u, 0.5));
          bool heated = materialId == uHeatMaterial;
          float heatCells = 0.0;
          float voxelHeatAge = 0.0;
          if (heated) {
            heatCells = distance(vec3(cell), heatCenter);
            voxelHeatAge = heatAgeAt(heatAgeVal, heatCells);
            albedo.rgb = heatAlbedo(voxelHeatAge, uBurntColor);
          }

          vec3 hitLS = ro + rd * tHit;
          vec3 worldPos = localToWorldPoint(hitLS);
          vec3 worldNormal = mat3(vRotCol0, vRotCol1, vRotCol2) * faceNormal;
          vec3 viewDir = normalize(cameraPosition - worldPos);
          vec4 materialInfo = texture(uMaterialParams, vec2(u, 0.5));
          float metalness = materialInfo.g;
          float emissive = materialInfo.b;
          float shadow = shadowAlongSun(worldPos, worldNormal);

          vec3 shaded = albedo.rgb;

          float vHash = fract(sin(dot(vec3(cell), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float speckle = (vHash - 0.5) * 0.08;
          vec3 gritAlbedo = albedo.rgb * (1.0 + speckle);

          float visibility = smoothstep(0.36, 1.0, shadow);
          shaded = gritAlbedo * yardDiffuse(worldNormal, lightDir, visibility);
          shaded += yardMetal(worldNormal, viewDir, lightDir, metalness, visibility);

          if (heated) {
            shaded += heatEmission(voxelHeatAge, heatCells);
          } else if (emissive > 0.01) {
            vec3 moltenOrange = vec3(1.0, 0.32, 0.02);
            vec3 moltenGold = vec3(1.0, 0.85, 0.22);
            vec3 emissiveColor = mix(moltenOrange, moltenGold, smoothstep(0.2, 0.85, emissive)) * (emissive * 2.6);
            shaded += emissiveColor;
          }

          shaded += gravitySurfaceLight(hitLS, worldNormal, viewDir, gravityHeldVal, gravityTimeVal);

          shaded = mix(shaded, uFogColor, yardFog(worldPos, cameraPosition, -0.86));
          outColor = vec4(yardShoulder(shaded), 1.0);
          if (uOutputSRGB > 0.5) outColor = sRGBTransferOETF(outColor);

          vec4 clip = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
          float ndc = clip.z / clip.w;
          gl_FragDepth = ndc * 0.5 + 0.5;
          return;
        }

        if (tMax.x < tMax.y) {
          if (tMax.x < tMax.z) {
            tHit = tMax.x;
            cell.x += int(stepDir.x);
            tMax.x += tDelta.x;
            faceNormal = vec3(-stepDir.x, 0.0, 0.0);
          } else {
            tHit = tMax.z;
            cell.z += int(stepDir.z);
            tMax.z += tDelta.z;
            faceNormal = vec3(0.0, 0.0, -stepDir.z);
          }
        } else {
          if (tMax.y < tMax.z) {
            tHit = tMax.y;
            cell.y += int(stepDir.y);
            tMax.y += tDelta.y;
            faceNormal = vec3(0.0, -stepDir.y, 0.0);
          } else {
            tHit = tMax.z;
            cell.z += int(stepDir.z);
            tMax.z += tDelta.z;
            faceNormal = vec3(0.0, 0.0, -stepDir.z);
          }
        }

        if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, ivec3(uDims)))) {
          break;
        }
      }

      discard;
    }
  `;

  const uniforms: Record<string, THREE.IUniform> = {
    uVoxels: { value: emptyWorldTex },
    uMacroOcc: { value: emptyWorldTex },
    uPalette: { value: paletteTex },
    uMaterialParams: { value: materialParamsTex },
    uWorldOcc: { value: worldOcclusion?.texture ?? emptyWorldTex },
    uDims: { value: new THREE.Vector3(1, 1, 1) },
    uMacroCellSize: { value: 4 },
    uWorldMin: { value: new THREE.Vector3(...(worldOcclusion?.min ?? [0, 0, 0])) },
    uWorldMax: { value: new THREE.Vector3(...(worldOcclusion?.max ?? [1, 1, 1])) },
    uSunDir: {
      value: new THREE.Vector3(...(worldOcclusion?.sunDirection ?? [0.55, 0.82, 0.25])).normalize(),
    },
    uRampEdges: { value: new THREE.Vector2(ART_STYLE.ramp.edges[0], ART_STYLE.ramp.edges[1]) },
    uHalfLevel: { value: ART_STYLE.ramp.halfLevel },
    uAmbientFloor: { value: new THREE.Color(...YARD_LIGHTING.ambientFloor) },
    uSunColor: { value: new THREE.Color(...YARD_LIGHTING.sun) },
    uSkyColor: { value: new THREE.Color(...YARD_LIGHTING.sky) },
    uGroundColor: { value: new THREE.Color(...YARD_LIGHTING.ground) },
    uFogColor: { value: new THREE.Color(ART_STYLE.palette.haze) },
    uHasWorldOcc: { value: worldOcclusion ? 1 : 0 },
    uIsMobile: { value: isMobileDevice() ? 1.0 : 0.0 },
    uOutputSRGB: { value: 1 },
    uHeatMaterial: { value: SCORCH_MATERIAL },
    uBurntColor: { value: new THREE.Color(ART_STYLE.palette.burnt) },
    uPortalViewClipEnabled: { value: 0 },
    uPortalViewClipPlane: { value: new THREE.Vector4() },
  };
  if (!instanced) {
    uniforms.uGravityHeld = { value: 0 };
    uniforms.uGravityTime = { value: 0 };
    uniforms.uHeatAge = { value: COLD_AGE };
    uniforms.uHeatCenter = { value: new THREE.Vector3() };
    uniforms.uObjectClipEnabled = { value: 0 };
    uniforms.uObjectClipPlane = { value: new THREE.Vector4() };
  }

  const shaderMaterial = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    uniforms,
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: true,
  });

  shaderMaterial.onBeforeRender = (renderer) => {
    const outputSRGB = renderer.getRenderTarget() === null ? 1 : 0;
    if (shaderMaterial.uniforms.uOutputSRGB!.value !== outputSRGB) {
      shaderMaterial.uniforms.uOutputSRGB!.value = outputSRGB;
      shaderMaterial.uniformsNeedUpdate = true;
    }
  };
  setViewClip(shaderMaterial);
  return shaderMaterial;
}

export function VoxelVolumeRenderer({
  dims,
  voxels,
  palette,
  materialParams,
  voxelSize = 0.08,
  position = [0, 0, 0],
  heatRef,
  gravityRef,
  worldOcclusion,
  portalClipRef,
  portalCopyRef,
  portalStraddlerOnly = false,
  syncRef,
  ...meshProps
}: VoxelVolumeRendererProps) {
  const isWebGL2 = useThree((state) => state.gl.capabilities.isWebGL2);
  const geometry = getSharedUnitBox();
  const emptyWorldTex = getSharedEmptyWorldTex();
  const paletteTex = getCachedPaletteTex(palette);
  const materialParamsTex = getCachedMaterialParamsTex(materialParams ?? DEFAULT_MATERIAL_PARAMS);

  const { material, portalMaterial } = useMemo(() => {
    if (!isWebGL2) {
      throw new Error('VoxelVolumeRenderer requires WebGL2 for Data3DTexture support.');
    }
    const shaderMaterial = createVoxelShaderMaterial({
      instanced: false,
      paletteTex,
      materialParamsTex,
      emptyWorldTex,
      worldOcclusion,
    });
    const portalMaterial = shaderMaterial.clone() as THREE.RawShaderMaterial;
    for (const [name, uniform] of Object.entries(shaderMaterial.uniforms)) {
      if (uniform.value instanceof THREE.Texture) portalMaterial.uniforms[name]!.value = uniform.value;
    }
    portalMaterial.onBeforeRender = (renderer) => {
      const outputSRGB = renderer.getRenderTarget() === null ? 1 : 0;
      if (portalMaterial.uniforms.uOutputSRGB!.value !== outputSRGB) {
        portalMaterial.uniforms.uOutputSRGB!.value = outputSRGB;
        portalMaterial.uniformsNeedUpdate = true;
      }
    };
    setViewClip(portalMaterial);

    return { material: shaderMaterial, portalMaterial };
  }, [isWebGL2, worldOcclusion]);

  // Keep palette/materialParams uniforms bound without rebuilding materials.
  useLayoutEffect(() => {
    for (const target of [material, portalMaterial]) {
      if (target.uniforms.uPalette!.value !== paletteTex) {
        target.uniforms.uPalette!.value = paletteTex;
        target.uniformsNeedUpdate = true;
      }
      if (target.uniforms.uMaterialParams!.value !== materialParamsTex) {
        target.uniforms.uMaterialParams!.value = materialParamsTex;
        target.uniformsNeedUpdate = true;
      }
    }
  }, [material, portalMaterial, paletteTex, materialParamsTex]);

  // Share immutable 3D voxel + macro occupancy textures across identical presets, and update
  // privately-owned textures in place when a body is carved/eroded with unchanged dims.
  const volumeState = useRef<{
    shared: SharedVolumeEntry | null;
    voxelTex: THREE.Data3DTexture;
    macroVoxelTex: THREE.Data3DTexture;
    dimX: number;
    dimY: number;
    dimZ: number;
    voxels: Uint8Array | null;
    material: THREE.RawShaderMaterial | null;
  } | null>(null);

  useLayoutEffect(() => {
    const current = volumeState.current;
    if (
      current
      && current.voxels === voxels
      && current.dimX === dims.x
      && current.dimY === dims.y
      && current.dimZ === dims.z
      && current.material === material
    ) {
      return;
    }

    let nextShared: SharedVolumeEntry | null = null;
    let voxelTex: THREE.Data3DTexture;
    let macroVoxelTex: THREE.Data3DTexture;
    let macroCellSize = 4;
    let oldShared: SharedVolumeEntry | null = null;
    let oldVoxelTex: THREE.Data3DTexture | null = null;
    let oldMacroTex: THREE.Data3DTexture | null = null;

    // Fast in-place update when a body already owns a private texture of the same dims (e.g. active carving/erosion).
    if (
      current
      && current.shared === null
      && current.dimX === dims.x
      && current.dimY === dims.y
      && current.dimZ === dims.z
    ) {
      const macroVolume = buildMacroOccupancyVolume(voxels, dims, 4);
      voxelTex = current.voxelTex;
      macroVoxelTex = current.macroVoxelTex;
      macroCellSize = macroVolume.cellSize;
      (voxelTex.image.data as Uint8Array).set(voxels);
      voxelTex.needsUpdate = true;
      (macroVoxelTex.image.data as Uint8Array).set(macroVolume.data);
      macroVoxelTex.needsUpdate = true;
    } else {
      if (current) {
        if (current.shared) oldShared = current.shared;
        else {
          oldVoxelTex = current.voxelTex;
          oldMacroTex = current.macroVoxelTex;
        }
      }
      // On initial mount (or dims change), share immutable preset textures via content-addressed cache.
      // If a body mutates with the same dims from a shared texture (e.g. lava erosion), give it a private
      // mutable texture so subsequent edits update in place without churning cache entries.
      const mutatedSameDims = Boolean(current && current.dimX === dims.x && current.dimY === dims.y && current.dimZ === dims.z);
      nextShared = mutatedSameDims ? null : acquireSharedVolume(voxels, dims);
      if (nextShared) {
        voxelTex = nextShared.voxelTex;
        macroVoxelTex = nextShared.macroVoxelTex;
        macroCellSize = nextShared.macroCellSize;
      } else {
        const macroVolume = buildMacroOccupancyVolume(voxels, dims, 4);
        voxelTex = makeVoxel3DTexture(voxels, dims.x, dims.y, dims.z);
        macroVoxelTex = makeVoxel3DTextureFromOwned(
          macroVolume.data,
          macroVolume.dims.x,
          macroVolume.dims.y,
          macroVolume.dims.z,
        );
        macroCellSize = macroVolume.cellSize;
      }
    }

    material.uniforms.uVoxels!.value = voxelTex;
    material.uniforms.uMacroOcc!.value = macroVoxelTex;
    (material.uniforms.uDims!.value as THREE.Vector3).set(dims.x, dims.y, dims.z);
    material.uniforms.uMacroCellSize!.value = macroCellSize;
    material.uniformsNeedUpdate = true;

    portalMaterial.uniforms.uVoxels!.value = voxelTex;
    portalMaterial.uniforms.uMacroOcc!.value = macroVoxelTex;
    (portalMaterial.uniforms.uDims!.value as THREE.Vector3).set(dims.x, dims.y, dims.z);
    portalMaterial.uniforms.uMacroCellSize!.value = macroCellSize;
    portalMaterial.uniformsNeedUpdate = true;

    volumeState.current = {
      shared: nextShared,
      voxelTex,
      macroVoxelTex,
      dimX: dims.x,
      dimY: dims.y,
      dimZ: dims.z,
      voxels,
      material,
    };

    if (oldShared) releaseSharedVolume(oldShared);
    oldVoxelTex?.dispose();
    oldMacroTex?.dispose();
  }, [dims.x, dims.y, dims.z, voxels, material, portalMaterial]);

  const scale = useMemo(
    () => new THREE.Vector3(dims.x * voxelSize, dims.y * voxelSize, dims.z * voxelSize),
    [dims.x, dims.y, dims.z, voxelSize],
  );
  const lastFrameState = useRef({
    held: 0,
    gTime: 0,
    heatAge: COLD_AGE,
    heatX: 0,
    heatY: 0,
    heatZ: 0,
    clip: null as PortalPlane4 | null,
    copy: null as VoxelPortalCopy | null,
  });

  const syncFrame = () => {
    const prev = lastFrameState.current;
    const held = gravityRef?.current.held ? 1 : 0;
    const gTime = held ? (gravityRef?.current.time ?? 0) : 0;
    const heat = heatRef?.current;
    const heatAgeVal = heat?.age ?? COLD_AGE;
    const clip = portalClipRef?.current ?? null;
    const copy = portalCopyRef?.current ?? null;

    if (held !== prev.held || gTime !== prev.gTime) {
      prev.held = held;
      prev.gTime = gTime;
      material.uniforms.uGravityHeld!.value = held;
      material.uniforms.uGravityTime!.value = gTime;
      portalMaterial.uniforms.uGravityHeld!.value = held;
      portalMaterial.uniforms.uGravityTime!.value = gTime;
    }

    if (heatAgeVal !== prev.heatAge) {
      prev.heatAge = heatAgeVal;
      material.uniforms.uHeatAge!.value = heatAgeVal;
      portalMaterial.uniforms.uHeatAge!.value = heatAgeVal;
    }
    if (heat && (heat.at[0] !== prev.heatX || heat.at[1] !== prev.heatY || heat.at[2] !== prev.heatZ)) {
      prev.heatX = heat.at[0];
      prev.heatY = heat.at[1];
      prev.heatZ = heat.at[2];
      (material.uniforms.uHeatCenter!.value as THREE.Vector3).set(prev.heatX, prev.heatY, prev.heatZ);
      (portalMaterial.uniforms.uHeatCenter!.value as THREE.Vector3).set(prev.heatX, prev.heatY, prev.heatZ);
    }

    if (clip !== prev.clip) {
      prev.clip = clip;
      setObjectClip(material, clip);
    }

    const copyMesh = portalCopyMesh.current;
    const baseMesh = baseMeshRef.current;
    if (copyMesh && baseMesh && (copy !== null || prev.copy !== null)) {
      if (copy !== prev.copy) {
        prev.copy = copy;
        copyMesh.visible = Boolean(copy);
        setObjectClip(portalMaterial, copy?.clipPlane ?? null);
      }
      if (copy) {
        baseMesh.updateWorldMatrix(true, false);
        copyMesh.matrix.copy(baseMesh.parent?.matrixWorld ?? IDENTITY_MATRIX).invert()
          .multiply(copy.transform)
          .multiply(baseMesh.matrixWorld);
      }
    }
    if (portalStraddlerOnly && baseMesh) {
      baseMesh.visible = (meshProps.visible ?? true) && Boolean(clip);
    }
  };
  const syncFrameRef = useRef<(elapsed: number) => void>(syncFrame);
  syncFrameRef.current = syncFrame;

  useLayoutEffect(() => {
    if (!syncRef) return;
    syncRef.current = () => syncFrameRef.current(0);
    return () => { syncRef.current = null; };
  }, [syncRef]);

  useEffect(() => {
    return () => {
      material.dispose();
      portalMaterial.dispose();
    };
  }, [material, portalMaterial]);

  useEffect(() => {
    return () => {
      const state = volumeState.current;
      if (!state) return;
      if (state.shared) releaseSharedVolume(state.shared);
      else {
        state.voxelTex.dispose();
        state.macroVoxelTex.dispose();
      }
      volumeState.current = null;
    };
  }, []);

  const baseMeshRef = useMemo(() => ({ current: null as THREE.Mesh | null }), []);
  const portalCopyMesh = useMemo(() => ({ current: null as THREE.Mesh | null }), []);
  const visible = (meshProps.visible ?? true) && (!portalStraddlerOnly || Boolean(portalClipRef?.current));

  return (
    <>
      {!syncRef && <StandaloneFrameTick tickRef={syncFrameRef} />}
      <mesh ref={baseMeshRef} geometry={geometry} material={material} scale={scale} position={position} {...meshProps} visible={visible} />
      <mesh
        ref={portalCopyMesh}
        geometry={geometry}
        material={portalMaterial}
        matrixAutoUpdate={false}
        frustumCulled={false}
        visible={false}
      />
    </>
  );
}

export interface InstancedVoxelEntry {
  readonly id: string;
  readonly dims: VoxelDims;
}

export interface InstancedVoxelSlotData {
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number, number];
  readonly heatAge: number;
  readonly heatAt: readonly [number, number, number];
  readonly held: boolean;
  readonly gravityTime: number;
  readonly clipPlane: PortalPlane4 | null;
  readonly portalCopy: VoxelPortalCopy | null;
}

export interface InstancedVoxelVolumeRendererProps {
  readonly dims: VoxelDims;
  readonly voxels: Uint8Array;
  readonly palette: Uint8Array;
  readonly materialParams?: Uint8Array;
  readonly voxelSize?: number;
  readonly capacity: number;
  readonly worldOcclusion?: VoxelVolumeRendererProps['worldOcclusion'];
  /** Optional parent frame registry; avoids registering one R3F useFrame per instanced group. */
  readonly frameRegistry?: Set<(elapsed: number) => void>;
  /** Called each frame; returns the number of active instances written, or -1 if unchanged. */
  readonly fillFrame: (
    write: (
      slot: number,
      pos: readonly [number, number, number],
      rot: readonly [number, number, number, number],
      heatX: number,
      heatY: number,
      heatZ: number,
      heatAge: number,
      held: number,
      gravityTime: number,
      clip: PortalPlane4 | null,
      portalTransform: THREE.Matrix4 | null,
    ) => void,
    clockElapsed: number,
  ) => number;
}

const noRaycast = () => null;

/**
 * Renders multiple identical intact voxel bodies sharing the same 3D voxel texture & palette in a
 * single instanced draw call (including any portal exit copies for straddling bodies).
 */
export function InstancedVoxelVolumeRenderer({
  dims,
  voxels,
  palette,
  materialParams,
  voxelSize = 0.08,
  capacity,
  worldOcclusion,
  frameRegistry,
  fillFrame,
}: InstancedVoxelVolumeRendererProps) {
  const isWebGL2 = useThree((state) => state.gl.capabilities.isWebGL2);
  const emptyWorldTex = getSharedEmptyWorldTex();
  const paletteTex = getCachedPaletteTex(palette);
  const materialParamsTex = getCachedMaterialParamsTex(materialParams ?? DEFAULT_MATERIAL_PARAMS);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const maxInstances = Math.max(1, capacity);

  const { geometry, heatAttr, gravityAttr, clipAttr } = useMemo(() => {
    const geom = getSharedUnitBox().clone();
    const heatArray = new Float32Array(maxInstances * 4);
    for (let i = 0; i < maxInstances; i += 1) heatArray[i * 4 + 3] = COLD_AGE;
    const gravityArray = new Float32Array(maxInstances * 2);
    const clipArray = new Float32Array(maxInstances * 4);
    const heatAttr = new THREE.InstancedBufferAttribute(heatArray, 4);
    const gravityAttr = new THREE.InstancedBufferAttribute(gravityArray, 2);
    const clipAttr = new THREE.InstancedBufferAttribute(clipArray, 4);
    heatAttr.setUsage(THREE.DynamicDrawUsage);
    gravityAttr.setUsage(THREE.DynamicDrawUsage);
    clipAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('aHeat', heatAttr);
    geom.setAttribute('aGravity', gravityAttr);
    geom.setAttribute('aObjectClip', clipAttr);
    return { geometry: geom, heatAttr, gravityAttr, clipAttr };
  }, [maxInstances]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const material = useMemo(() => {
    if (!isWebGL2) {
      throw new Error('InstancedVoxelVolumeRenderer requires WebGL2 for Data3DTexture support.');
    }
    return createVoxelShaderMaterial({
      instanced: true,
      paletteTex,
      materialParamsTex,
      emptyWorldTex,
      worldOcclusion,
    });
  }, [isWebGL2, worldOcclusion]);

  useEffect(() => () => material.dispose(), [material]);

  useLayoutEffect(() => {
    if (material.uniforms.uPalette!.value !== paletteTex) {
      material.uniforms.uPalette!.value = paletteTex;
      material.uniformsNeedUpdate = true;
    }
    if (material.uniforms.uMaterialParams!.value !== materialParamsTex) {
      material.uniforms.uMaterialParams!.value = materialParamsTex;
      material.uniformsNeedUpdate = true;
    }
  }, [material, paletteTex, materialParamsTex]);

  const sharedRef = useRef<SharedVolumeEntry | null>(null);
  const privateTexRef = useRef<{ voxelTex: THREE.Data3DTexture; macroTex: THREE.Data3DTexture } | null>(null);

  useLayoutEffect(() => {
    const oldShared = sharedRef.current;
    const oldPrivate = privateTexRef.current;
    const acquired = acquireSharedVolume(voxels, dims);
    let voxelTex: THREE.Data3DTexture;
    let macroTex: THREE.Data3DTexture;
    let macroCellSize = 4;
    if (acquired) {
      sharedRef.current = acquired;
      privateTexRef.current = null;
      voxelTex = acquired.voxelTex;
      macroTex = acquired.macroVoxelTex;
      macroCellSize = acquired.macroCellSize;
    } else {
      const macroVolume = buildMacroOccupancyVolume(voxels, dims, 4);
      voxelTex = makeVoxel3DTexture(voxels, dims.x, dims.y, dims.z);
      macroTex = makeVoxel3DTextureFromOwned(
        macroVolume.data,
        macroVolume.dims.x,
        macroVolume.dims.y,
        macroVolume.dims.z,
      );
      macroCellSize = macroVolume.cellSize;
      sharedRef.current = null;
      privateTexRef.current = { voxelTex, macroTex };
    }
    material.uniforms.uVoxels!.value = voxelTex;
    material.uniforms.uMacroOcc!.value = macroTex;
    (material.uniforms.uDims!.value as THREE.Vector3).set(dims.x, dims.y, dims.z);
    material.uniforms.uMacroCellSize!.value = macroCellSize;
    material.uniformsNeedUpdate = true;

    if (oldShared) releaseSharedVolume(oldShared);
    if (oldPrivate) {
      oldPrivate.voxelTex.dispose();
      oldPrivate.macroTex.dispose();
    }
  }, [dims.x, dims.y, dims.z, voxels, material]);

  useEffect(() => () => {
    if (sharedRef.current) {
      releaseSharedVolume(sharedRef.current);
      sharedRef.current = null;
    }
    if (privateTexRef.current) {
      privateTexRef.current.voxelTex.dispose();
      privateTexRef.current.macroTex.dispose();
      privateTexRef.current = null;
    }
  }, []);

  const scratch = useMemo(() => ({
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    scale: new THREE.Vector3(dims.x * voxelSize, dims.y * voxelSize, dims.z * voxelSize),
    mat: new THREE.Matrix4(),
  }), [dims.x, dims.y, dims.z, voxelSize]);

  useLayoutEffect(() => {
    meshRef.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }, [maxInstances]);

  const tickFrame = (elapsed: number) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const write = (
      slot: number,
      pos: readonly [number, number, number],
      rot: readonly [number, number, number, number],
      heatX: number,
      heatY: number,
      heatZ: number,
      heatAge: number,
      held: number,
      gravityTime: number,
      clip: PortalPlane4 | null,
      portalTransform: THREE.Matrix4 | null,
    ) => {
      scratch.pos.set(pos[0], pos[1], pos[2]);
      scratch.quat.set(rot[0], rot[1], rot[2], rot[3]);
      scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
      if (portalTransform) scratch.mat.premultiply(portalTransform);
      mesh.setMatrixAt(slot, scratch.mat);
      heatAttr.setXYZW(slot, heatX, heatY, heatZ, heatAge);
      gravityAttr.setXY(slot, held, gravityTime);
      if (clip) clipAttr.setXYZW(slot, clip[0], clip[1], clip[2], clip[3]);
      else clipAttr.setXYZW(slot, 0, 0, 0, 0);
    };
    const written = fillFrame(write, elapsed);
    if (written >= 0) {
      mesh.count = written;
      mesh.visible = written > 0;
      if (written > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        heatAttr.needsUpdate = true;
        gravityAttr.needsUpdate = true;
        clipAttr.needsUpdate = true;
      }
    }
  };
  const tickFrameRef = useRef(tickFrame);
  tickFrameRef.current = tickFrame;

  useLayoutEffect(() => {
    if (!frameRegistry) return;
    const runner = (elapsed: number) => tickFrameRef.current(elapsed);
    frameRegistry.add(runner);
    return () => { frameRegistry.delete(runner); };
  }, [frameRegistry]);

  return (
    <>
      {!frameRegistry && <StandaloneFrameTick tickRef={tickFrameRef} />}
      <instancedMesh
        ref={meshRef}
        args={[geometry, material, maxInstances]}
        count={0}
        frustumCulled={false}
        raycast={noRaycast}
      />
    </>
  );
}
