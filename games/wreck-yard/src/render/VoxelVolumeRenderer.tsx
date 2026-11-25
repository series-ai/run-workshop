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
let sharedUnitBoxGeometry: THREE.BoxGeometry | null = null;
let sharedEmptyWorldTexture: THREE.Data3DTexture | null = null;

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

function makeVoxel3DTexture(data: Uint8Array, dimX: number, dimY: number, dimZ: number): THREE.Data3DTexture {
  // Always own a mutable copy so future same-dimension updates can overwrite in place without mutating sim state.
  const copy = new Uint8Array(data.length);
  copy.set(data);
  const tex = new THREE.Data3DTexture(copy, dimX, dimY, dimZ);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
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
};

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

    const vertexShader = /* glsl */ `
    precision highp float;
    in vec3 position;

    uniform mat4 modelMatrix;
    uniform mat4 viewMatrix;
    uniform mat4 projectionMatrix;
    uniform vec3 cameraPosition;

    out vec3 vRayOriginLS;
    out vec3 vRayDirLS;

    void main() {
      mat4 invModel = inverse(modelMatrix);
      vec3 originLS = (invModel * vec4(cameraPosition, 1.0)).xyz;
      vRayOriginLS = originLS;
      vRayDirLS = position - originLS;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    }
    `;

    const fragmentShader = /* glsl */ `
    precision highp float;
    precision highp sampler3D;

    in vec3 vRayOriginLS;
    in vec3 vRayDirLS;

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
    uniform float uGravityHeld;
    uniform float uGravityTime;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;
    uniform vec3 uGroundColor;
    uniform vec3 uFogColor;
    uniform float uFogNear;
    uniform float uFogFar;
    uniform float uHasWorldOcc;
    uniform float uIsMobile;
    uniform float uOutputSRGB;
    uniform int uHeatMaterial;
    uniform float uHeatAge;
    uniform vec3 uHeatCenter;
    uniform vec3 uBurntColor;
    uniform float uObjectClipEnabled;
    uniform vec4 uObjectClipPlane;
    uniform float uPortalViewClipEnabled;
    uniform vec4 uPortalViewClipPlane;
    uniform vec3 cameraPosition;
    uniform mat4 modelMatrix;
    uniform mat4 viewMatrix;
    uniform mat4 projectionMatrix;

    #include <colorspace_pars_fragment>

    ${toonGlsl}
    ${HEAT_GLSL}
    ${gravitySurfaceGlsl}

    out vec4 outColor;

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
      vec3 worldOrigin = (modelMatrix * vec4(ro, 1.0)).xyz;
      vec3 worldDirection = mat3(modelMatrix) * rd;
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

    int safeVoxelAt(ivec3 c) {
      if (any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, ivec3(uDims)))) {
        return 0;
      }
      return voxelAt(c);
    }

    float surfaceExposure(ivec3 cell, vec3 faceNormal) {
      ivec3 faceDir = ivec3(round(faceNormal));
      ivec3 tangentA;
      ivec3 tangentB;

      if (abs(faceNormal.x) > 0.5) {
        tangentA = ivec3(0, 1, 0);
        tangentB = ivec3(0, 0, 1);
      } else if (abs(faceNormal.y) > 0.5) {
        tangentA = ivec3(1, 0, 0);
        tangentB = ivec3(0, 0, 1);
      } else {
        tangentA = ivec3(1, 0, 0);
        tangentB = ivec3(0, 1, 0);
      }

      float filled = 0.0;
      filled += float(safeVoxelAt(cell - faceDir) != 0);
      filled += float(safeVoxelAt(cell + tangentA) != 0);
      filled += float(safeVoxelAt(cell - tangentA) != 0);
      filled += float(safeVoxelAt(cell + tangentB) != 0);
      filled += float(safeVoxelAt(cell - tangentB) != 0);
      return clamp(1.0 - filled / 5.0, 0.0, 1.0);
    }

    float worldOccAt(vec3 worldPos) {
      if (uHasWorldOcc < 0.5) {
        return 0.0;
      }

      vec3 uvw = (worldPos - uWorldMin) / max(uWorldMax - uWorldMin, vec3(1e-4));
      if (any(lessThan(uvw, vec3(0.0))) || any(greaterThan(uvw, vec3(1.0)))) {
        return 0.0;
      }
      return texture(uWorldOcc, uvw).r;
    }

    float shadowAlongSun(vec3 worldPos, vec3 worldNormal) {
      if (uHasWorldOcc < 0.5) {
        return 1.0;
      }

      vec3 start = worldPos + worldNormal * 0.18 + uSunDir * 0.12;
      float shadow = 1.0;
      int maxProbes = uIsMobile > 0.5 ? 4 : 7;
      float stepDist = uIsMobile > 0.5 ? 0.60 : 0.40;
      for (int i = 0; i < 7; i++) {
        if (i >= maxProbes) break;
        vec3 probe = start + uSunDir * (0.12 + float(i) * stepDist);
        float occ = worldOccAt(probe);
        if (occ > 0.02) {
          shadow = min(shadow, clamp(1.0 - occ * 0.85, 0.36, 1.0));
          if (shadow <= 0.36) break;
        }
      }
      return shadow;
    }

    float ambientOcclusion(vec3 worldPos, vec3 worldNormal) {
      if (uHasWorldOcc < 0.5) {
        return 1.0;
      }

      float occ = 0.0;
      for (int i = 1; i <= 4; i++) {
        occ += worldOccAt(worldPos + worldNormal * (0.12 * float(i)));
      }
      return clamp(1.0 - occ * 0.18, 0.45, 1.0);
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
      if (uObjectClipEnabled > 0.5 && !clipRayInterval(tStart, tEnd, ro, rd, uObjectClipPlane)) {
        discard;
      }
      if (uPortalViewClipEnabled > 0.5 && !clipRayInterval(tStart, tEnd, ro, rd, uPortalViewClipPlane)) {
        discard;
      }
      if (tStart > tEnd) discard;

      // Clip the raw voxel ray before DDA because this shader writes depth.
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
      mat3 rotMat = mat3(
        normalize(modelMatrix[0].xyz),
        normalize(modelMatrix[1].xyz),
        normalize(modelMatrix[2].xyz)
      );

      float tHit = tStart;
      const int MAX_STEPS = 96;
      for (int i = 0; i < MAX_STEPS; i++) {
        if (tHit > tEnd + 1e-5) break;
        // Hierarchical macro-occupancy acceleration: leapfrog empty 4x4x4 voxel void blocks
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
          float heatCells = distance(vec3(cell), uHeatCenter);
          float voxelHeatAge = heatAgeAt(uHeatAge, heatCells);
          if (heated) albedo.rgb = heatAlbedo(voxelHeatAge, uBurntColor);

          vec3 hitLS = ro + rd * tHit;
          vec3 worldPos = (modelMatrix * vec4(hitLS, 1.0)).xyz;
          vec3 worldNormal = rotMat * faceNormal;
          vec3 viewDir = normalize(cameraPosition - worldPos);
          vec4 materialInfo = texture(uMaterialParams, vec2(u, 0.5));
          float metalness = materialInfo.g;
          float emissive = materialInfo.b;
          float shadow = shadowAlongSun(worldPos, worldNormal);
          float NdotL = max(dot(worldNormal, lightDir), 0.0);

          vec3 shaded = albedo.rgb;

          // Keep texture variation fixed to each voxel as the camera moves.
          float vHash = fract(sin(dot(vec3(cell), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float speckle = (vHash - 0.5) * 0.08;
          vec3 gritAlbedo = albedo.rgb * (1.0 + speckle);

          // Astra Teardown Pass: Dual-Hemisphere Ambient Diffuse + Smooth Shadow Response
          float visibility = smoothstep(0.36, 1.0, shadow);
          shaded = gritAlbedo * yardDiffuse(worldNormal, lightDir, visibility);

          // Astra Teardown Specular Glint & Glancing Fresnel Rim
          shaded += yardMetal(worldNormal, viewDir, lightDir, metalness, visibility);

          // Torch and blast heat: a red glow that cools (heatLook.ts).
          if (heated) {
            shaded += heatEmission(voxelHeatAge, heatCells);
          } else if (emissive > 0.01) {
            vec3 moltenOrange = vec3(1.0, 0.32, 0.02);
            vec3 moltenGold = vec3(1.0, 0.85, 0.22);
            vec3 emissiveColor = mix(moltenOrange, moltenGold, smoothstep(0.2, 0.85, emissive)) * (emissive * 2.6);
            shaded += emissiveColor;
          }

          shaded += gravitySurfaceLight(hitLS, worldNormal, viewDir, uGravityHeld, uGravityTime);

          // Astra Teardown Height Fog (Industrial Ground Dust Haze)
          shaded = mix(shaded, uFogColor, yardFog(worldPos, cameraPosition, -0.86));
          // Linear into the ink composer's target; sRGB only straight to the screen.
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

    const shaderMaterial = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: {
        uVoxels: { value: emptyWorldTex },
        uMacroOcc: { value: emptyWorldTex },
        uPalette: { value: paletteTex },
        uMaterialParams: { value: materialParamsTex },
        uWorldOcc: { value: worldOcclusion?.texture ?? emptyWorldTex },
        uDims: { value: new THREE.Vector3(1, 1, 1) },
        uMacroCellSize: { value: 4 },
        uWorldMin: { value: new THREE.Vector3(...(worldOcclusion?.min ?? [0, 0, 0])) },
        uWorldMax: { value: new THREE.Vector3(...(worldOcclusion?.max ?? [1, 1, 1])) },
        uGravityHeld: { value: 0 },
        uGravityTime: { value: 0 },
        uSunDir: {
          value: new THREE.Vector3(...(worldOcclusion?.sunDirection ?? [0.55, 0.82, 0.25])).normalize(),
        },
        uRampEdges: { value: new THREE.Vector2(ART_STYLE.ramp.edges[0], ART_STYLE.ramp.edges[1]) },
        uShadeTint: { value: new THREE.Vector3(...ART_STYLE.ramp.shadeTint) },
        uLitTint: { value: new THREE.Vector3(...ART_STYLE.ramp.litTint) },
        uHalfLevel: { value: ART_STYLE.ramp.halfLevel },
        uAmbientFloor: { value: new THREE.Color(...YARD_LIGHTING.ambientFloor) },
        uSunColor: { value: new THREE.Color(...YARD_LIGHTING.sun) }, // Astra warm tungsten sun
        uSkyColor: { value: new THREE.Color(...YARD_LIGHTING.sky) }, // Astra cool blue-slate sky fill
        uGroundColor: { value: new THREE.Color(...YARD_LIGHTING.ground) }, // Astra warm concrete ground bounce
        uFogColor: { value: new THREE.Color(ART_STYLE.palette.haze) },
        uFogNear: { value: 35.0 },
        uFogFar: { value: 110.0 },
        uHasWorldOcc: { value: worldOcclusion ? 1 : 0 },
        uIsMobile: { value: isMobileDevice() ? 1.0 : 0.0 },
        uOutputSRGB: { value: 1 },
        uHeatMaterial: { value: SCORCH_MATERIAL },
        uHeatAge: { value: COLD_AGE },
        uHeatCenter: { value: new THREE.Vector3() },
        uBurntColor: { value: new THREE.Color(ART_STYLE.palette.burnt) },
        uObjectClipEnabled: { value: 0 },
        uObjectClipPlane: { value: new THREE.Vector4() },
        uPortalViewClipEnabled: { value: 0 },
        uPortalViewClipPlane: { value: new THREE.Vector4() },
      },
      side: THREE.BackSide,
      depthTest: true,
      depthWrite: true,
    });

    // Three.js encodes sRGB only for the default framebuffer. This raw shader must match it.
    const updateOutputColorSpace = (target: THREE.RawShaderMaterial, renderer: THREE.WebGLRenderer) => {
      const outputSRGB = renderer.getRenderTarget() === null ? 1 : 0;
      if (target.uniforms.uOutputSRGB!.value !== outputSRGB) {
        target.uniforms.uOutputSRGB!.value = outputSRGB;
        target.uniformsNeedUpdate = true;
      }
    };
    shaderMaterial.onBeforeRender = (renderer) => updateOutputColorSpace(shaderMaterial, renderer);
    setViewClip(shaderMaterial);

    const portalMaterial = shaderMaterial.clone() as THREE.RawShaderMaterial;
    // The two views share textures. Each view keeps its own scalar and clip uniforms.
    for (const [name, uniform] of Object.entries(shaderMaterial.uniforms)) {
      if (uniform.value instanceof THREE.Texture) portalMaterial.uniforms[name]!.value = uniform.value;
    }
    portalMaterial.onBeforeRender = (renderer) => updateOutputColorSpace(portalMaterial, renderer);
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

  // Update 3D voxel + macro occupancy textures in place when dims are unchanged; only reallocate when dims change.
  const volumeState = useRef<{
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

    const macroVolume = buildMacroOccupancyVolume(voxels, dims, 4);
    let voxelTex: THREE.Data3DTexture;
    let macroVoxelTex: THREE.Data3DTexture;
    let oldVoxelTex: THREE.Data3DTexture | null = null;
    let oldMacroTex: THREE.Data3DTexture | null = null;

    if (
      current
      && current.dimX === dims.x
      && current.dimY === dims.y
      && current.dimZ === dims.z
    ) {
      voxelTex = current.voxelTex;
      macroVoxelTex = current.macroVoxelTex;
      (voxelTex.image.data as Uint8Array).set(voxels);
      voxelTex.needsUpdate = true;
      (macroVoxelTex.image.data as Uint8Array).set(macroVolume.data);
      macroVoxelTex.needsUpdate = true;
    } else {
      if (current) {
        oldVoxelTex = current.voxelTex;
        oldMacroTex = current.macroVoxelTex;
      }
      voxelTex = makeVoxel3DTexture(voxels, dims.x, dims.y, dims.z);
      macroVoxelTex = makeVoxel3DTexture(
        macroVolume.data,
        macroVolume.dims.x,
        macroVolume.dims.y,
        macroVolume.dims.z,
      );
    }

    material.uniforms.uVoxels!.value = voxelTex;
    material.uniforms.uMacroOcc!.value = macroVoxelTex;
    (material.uniforms.uDims!.value as THREE.Vector3).set(dims.x, dims.y, dims.z);
    material.uniforms.uMacroCellSize!.value = macroVolume.cellSize;
    material.uniformsNeedUpdate = true;

    portalMaterial.uniforms.uVoxels!.value = voxelTex;
    portalMaterial.uniforms.uMacroOcc!.value = macroVoxelTex;
    (portalMaterial.uniforms.uDims!.value as THREE.Vector3).set(dims.x, dims.y, dims.z);
    portalMaterial.uniforms.uMacroCellSize!.value = macroVolume.cellSize;
    portalMaterial.uniformsNeedUpdate = true;

    volumeState.current = {
      voxelTex,
      macroVoxelTex,
      dimX: dims.x,
      dimY: dims.y,
      dimZ: dims.z,
      voxels,
      material,
    };

    oldVoxelTex?.dispose();
    oldMacroTex?.dispose();
  }, [dims.x, dims.y, dims.z, voxels, material, portalMaterial]);

  const scale = useMemo(
    () => new THREE.Vector3(dims.x * voxelSize, dims.y * voxelSize, dims.z * voxelSize),
    [dims.x, dims.y, dims.z, voxelSize],
  );

  useFrame(() => {
    const held = gravityRef?.current.held ? 1 : 0;
    const gTime = gravityRef?.current.time ?? 0;
    material.uniforms.uGravityHeld!.value = held;
    material.uniforms.uGravityTime!.value = gTime;
    portalMaterial.uniforms.uGravityHeld!.value = held;
    portalMaterial.uniforms.uGravityTime!.value = gTime;

    const heat = heatRef?.current;
    const heatAgeVal = heat?.age ?? COLD_AGE;
    material.uniforms.uHeatAge!.value = heatAgeVal;
    portalMaterial.uniforms.uHeatAge!.value = heatAgeVal;
    if (heat) {
      (material.uniforms.uHeatCenter!.value as THREE.Vector3).set(heat.at[0], heat.at[1], heat.at[2]);
      (portalMaterial.uniforms.uHeatCenter!.value as THREE.Vector3).set(heat.at[0], heat.at[1], heat.at[2]);
    }
    setObjectClip(material, portalClipRef?.current ?? null);

    const copyMesh = portalCopyMesh.current;
    const baseMesh = baseMeshRef.current;
    const copy = portalCopyRef?.current ?? null;
    if (copyMesh && baseMesh) {
      copyMesh.visible = Boolean(copy);
      setObjectClip(portalMaterial, copy?.clipPlane ?? null);
      if (copy) {
        baseMesh.updateWorldMatrix(true, false);
        copyMesh.matrix.copy(baseMesh.parent?.matrixWorld ?? new THREE.Matrix4()).invert()
          .multiply(copy.transform)
          .multiply(baseMesh.matrixWorld);
      }
    }
    if (portalStraddlerOnly && baseMesh) {
      baseMesh.visible = (meshProps.visible ?? true) && Boolean(portalClipRef?.current);
    }
  });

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
      state.voxelTex.dispose();
      state.macroVoxelTex.dispose();
      volumeState.current = null;
    };
  }, []);

  const baseMeshRef = useMemo(() => ({ current: null as THREE.Mesh | null }), []);
  const portalCopyMesh = useMemo(() => ({ current: null as THREE.Mesh | null }), []);
  const visible = (meshProps.visible ?? true) && (!portalStraddlerOnly || Boolean(portalClipRef?.current));

  return (
    <>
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
