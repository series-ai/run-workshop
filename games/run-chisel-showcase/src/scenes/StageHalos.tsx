import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  AddEquation, Color, CustomBlending, InstancedBufferAttribute, OneFactor, ZeroFactor, Object3D, PlaneGeometry, ShaderMaterial, SRGBColorSpace, UniformsLib, UniformsUtils,
  type InstancedMesh, type RGB,
} from 'three'
import type { HaloKind } from '@chisel/contracts/lightMap'
import type { HaloInstance } from './stageLightMap'

/**
 * A glow halo moves toward the camera by this share of its radius, so it does not cut into the wall
 * or the lamp body behind it. The move is at most half the distance to the camera.
 */
const GLOW_PULL = 0.5
/** A floor or wall pool stands this far off its surface, so it does not flicker against the surface. */
const POOL_LIFT = 0.015

const HALO_VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aHalo;
  varying vec2 vHaloUv;
  varying vec4 vHalo;
  void main() {
    vHaloUv = position.xy;
    vHalo = aHalo;
    vec4 mvPosition;
    if (aHalo.a < 0.0) {
      // A glow halo: a camera-facing quad at the instance center, with the instance scale as its radius.
      vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float radius = length((modelMatrix * instanceMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
      mvPosition = viewMatrix * vec4(center, 1.0);
      vec3 toCamera = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-mvPosition.xyz);
      float pull = isOrthographic ? radius * ${GLOW_PULL.toFixed(2)} : min(radius * ${GLOW_PULL.toFixed(2)}, 0.5 * length(mvPosition.xyz));
      mvPosition.xyz += toCamera * pull;
      mvPosition.xy += position.xy * radius;
    } else {
      mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

// The halo adds its sRGB color to the output. The falloff and its slope are zero at the rim, so the
// halo has no visible edge. The fog fades the halo, as it fades the lit surfaces.
const HALO_FRAGMENT = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying vec2 vHaloUv;
  varying vec4 vHalo;
  void main() {
    float d2 = dot(vHaloUv, vHaloUv);
    if (d2 >= 1.0) discard;
    float falloff = (1.0 - d2) * (1.0 - d2);
    // A glow halo has a brighter core than a pool of light.
    falloff *= vHalo.a < 0.0 ? mix(0.55, 1.0, (1.0 - sqrt(d2)) * (1.0 - sqrt(d2))) : 1.0;
    float fade = 1.0;
    #ifdef USE_FOG
      fade = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor = vec4(vHalo.rgb * abs(vHalo.a) * falloff * fade, 1.0);
  }
`

function createHaloMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    name: 'Stage_Halo_Mat',
    vertexShader: HALO_VERTEX,
    fragmentShader: HALO_FRAGMENT,
    uniforms: UniformsUtils.clone(UniformsLib.fog),
    // Add the halo color but keep the destination alpha. Plain additive blending writes alpha 1, which
    // stamps a dark disc wherever a halo covers the transparent page behind the overview.
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    fog: true,
  })
}

/** Rotates and moves the instance transform for the halo kind. */
function orient(transform: Object3D, kind: HaloKind, rotationY: number) {
  switch (kind) {
    case 'glow':
      transform.rotation.set(0, 0, 0)
      return
    case 'floor':
      // Lay the XY quad flat, facing up, then turn it with the placement.
      transform.rotation.set(-Math.PI / 2, rotationY, 0, 'YXZ')
      transform.position.y += POOL_LIFT
      return
    case 'wall':
      transform.rotation.set(0, rotationY, 0)
      transform.position.x += Math.sin(rotationY) * POOL_LIFT
      transform.position.z += Math.cos(rotationY) * POOL_LIFT
      return
    default:
      throw new Error(`Unknown halo kind ${JSON.stringify(kind satisfies never)}.`)
  }
}

/**
 * All light halos of one diorama in one instanced draw call. Each instance carries its color and
 * strength in `aHalo`: sRGB rgb, and a signed strength that is negative for a glow halo and positive
 * for a floor or wall pool.
 */
export function StageHalos({ halos }: { halos: readonly HaloInstance[] }) {
  return halos.length > 0 ? <HaloBatch halos={halos} /> : null
}

function HaloBatch({ halos }: { halos: readonly HaloInstance[] }) {
  const material = useMemo(createHaloMaterial, [])
  useEffect(() => () => material.dispose(), [material])
  const geometry = useMemo(() => {
    const quad = new PlaneGeometry(2, 2)
    quad.setAttribute('aHalo', new InstancedBufferAttribute(new Float32Array(halos.length * 4), 4))
    return quad
  }, [halos.length])
  useEffect(() => () => geometry.dispose(), [geometry])
  const mesh = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    const instances = mesh.current!
    const attribute = geometry.getAttribute('aHalo') as InstancedBufferAttribute
    const transform = new Object3D()
    const color = new Color()
    const rgb: RGB = { r: 0, g: 0, b: 0 }
    halos.forEach((halo, index) => {
      transform.position.set(...halo.position)
      transform.scale.setScalar(halo.radius)
      orient(transform, halo.kind, halo.rotationY)
      transform.updateMatrix()
      instances.setMatrixAt(index, transform.matrix)
      // The output buffer holds sRGB values, so the halo adds the sRGB color of its hex value.
      color.setStyle(halo.color).getRGB(rgb, SRGBColorSpace)
      attribute.setXYZW(index, rgb.r, rgb.g, rgb.b, halo.kind === 'glow' ? -halo.intensity : halo.intensity)
    })
    attribute.needsUpdate = true
    instances.instanceMatrix.needsUpdate = true
  }, [geometry, halos])

  // Draw after the opaque stage and the route sky, so the halos add light on top of both. A glow
  // halo moves in the vertex shader, so the mesh skips frustum culling.
  return <instancedMesh ref={mesh} args={[geometry, material, halos.length]} renderOrder={2} frustumCulled={false} />
}
