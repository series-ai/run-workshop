import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { BackSide, BufferAttribute, BufferGeometry, Euler, Fog, FrontSide, IcosahedronGeometry, Matrix4, Quaternion, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import { PALETTE_REGION_U, PALETTE_REGIONS, type PaletteColors } from '@chisel/contracts/palette'
import { createPolyMaterial, setPolyMaterialSpecular } from '../avatar/polyMaterial'
import { apronMesh, cloudPuffs, type RouteAtmosphere, type StageFogSettings } from './stageAtmosphere'
import type { CloudLayer } from './stageLighting'

/** Below the floor tiles (and any millimeter coplanar-separation shifts), so the apron never fights a tile top. */
const APRON_HEIGHT = -0.035
/**
 * Shade ramp value of the apron (0 is dark, 1 is the bright value of a tile top). The rim light of the
 * palette shader makes a far ground plane bright at a low view angle. A middle value keeps the apron
 * below the sky value at the horizon.
 */
const APRON_SHADE = 0.4

/** The only writer of `scene.fog` on the stage. `null` removes the fog. */
export function StageFog({ fog }: { fog: StageFogSettings | null }) {
  const scene = useThree((state) => state.scene)
  const instance = useMemo(() => new Fog('#000000', 1, 2), [])
  const color = fog?.color
  const near = fog?.near
  const far = fog?.far
  useLayoutEffect(() => {
    if (color === undefined || near === undefined || far === undefined) return
    instance.color.set(color)
    instance.near = near
    instance.far = far
    scene.fog = instance
    return () => { scene.fog = null }
  }, [color, far, instance, near, scene])
  return null
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vSkyDirection;
  void main() {
    vSkyDirection = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
    // Put the sky on the far plane. Opaque geometry drawn before it hides it with the depth test.
    gl_Position.z = gl_Position.w;
  }
`

// The colors are sRGB and go to the output without tone mapping. Three.js mixes the fog color in the
// same way, so the fogged ground meets the horizon color exactly, while a soft solar scatter glow
// warms daylight skies around the sun direction.
const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  uniform vec3 uSun;
  varying vec3 vSkyDirection;
  void main() {
    vec3 dir = normalize(vSkyDirection);
    float height = clamp(dir.y, 0.0, 1.0);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.58, height));
    float horizonGlow = pow(1.0 - height, 3.2);
    float sunDot = max(dot(dir, uSun), 0.0);
    float sunHalo = pow(sunDot, 10.0) * 0.24 + pow(sunDot, 72.0) * 0.30;
    float dayFactor = smoothstep(0.22, 0.55, dot(uHorizon, vec3(0.2126, 0.7152, 0.0722)));
    sky += vec3(1.0, 0.89, 0.68) * (sunHalo + horizonGlow * (0.12 + 0.11 * sunDot)) * dayFactor;
    gl_FragColor = vec4(clamp(sky, 0.0, 1.0), 1.0);
  }
`

const srgb = (hex: string) => {
  const value = Number.parseInt(hex.slice(1), 16)
  return new Vector3((value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255)
}

/**
 * A gradient sky around the route camera: the fog color at the horizon and a darker backdrop
 * color at the zenith. It draws after the opaque geometry, so it shades only the open sky pixels.
 */
function RouteSky({ sky, sun }: { sky: RouteAtmosphere['sky']; sun: readonly [number, number, number] }) {
  const geometry = useMemo(() => new SphereGeometry(1, 16, 8), [])
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: { uHorizon: { value: new Vector3() }, uZenith: { value: new Vector3() }, uSun: { value: new Vector3(0, 1, 0) } },
    side: BackSide,
    depthWrite: false,
    fog: false,
  }), [])
  useLayoutEffect(() => {
    material.uniforms.uHorizon!.value.copy(srgb(sky.horizon))
    material.uniforms.uZenith!.value.copy(srgb(sky.zenith))
    material.uniforms.uSun!.value.set(...sun).normalize()
  }, [material, sky.horizon, sky.zenith, sun])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={1} />
}

/**
 * The ground past the layout edge. It uses the prop palette shader, so it gets the same lights as the
 * floor tiles and compiles no new shader program. The fog hides its outer edge.
 */
function GroundApron({ apron, specular }: { apron: RouteAtmosphere['apron']; specular: number }) {
  const { hole, reach, color } = apron
  const geometry = useMemo(() => {
    const { positions, indices } = apronMesh(hole, reach, APRON_HEIGHT)
    const count = positions.length / 3
    const result = new BufferGeometry()
    result.setAttribute('position', new BufferAttribute(positions, 3))
    result.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3))
    const u = PALETTE_REGION_U.primary
    const { uvMin, uvMax } = COLOR_DIRECTION.shade
    const v = uvMin + APRON_SHADE * (uvMax - uvMin)
    result.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2).map((_, i) => i % 2 === 0 ? u : v), 2))
    result.setIndex(new BufferAttribute(indices, 1))
    result.computeBoundingSphere()
    return result
  }, [hole, reach])
  const material = useMemo(() => {
    const palette = Object.fromEntries(PALETTE_REGIONS.map((region) => [region, color])) as PaletteColors
    return createPolyMaterial(palette)
  }, [color])
  useLayoutEffect(() => setPolyMaterialSpecular(material, specular), [material, specular])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])
  return <mesh geometry={geometry} material={material} receiveShadow />
}

const CLOUD_VERTEX = /* glsl */ `
  varying vec3 vCloudNormal;
  void main() {
    vCloudNormal = normal;
    gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
    // On the far plane, as the sky: the stage hides the clouds with the depth test.
    gl_Position.z = gl_Position.w;
  }
`

// Two tones and the facet normal give a faceted cumulus: the top and the sun side take the light
// color, the underside takes the shade color. The colors are sRGB, as the sky colors.
const CLOUD_FRAGMENT = /* glsl */ `
  uniform vec3 uLight;
  uniform vec3 uShade;
  uniform vec3 uSun;
  varying vec3 vCloudNormal;
  void main() {
    vec3 n = normalize(vCloudNormal);
    float lit = clamp(0.5 + 0.45 * n.y + 0.35 * dot(n, uSun), 0.0, 1.0);
    gl_FragColor = vec4(mix(uShade, uLight, lit), 1.0);
  }
`

/**
 * A ring of faceted low-poly clouds around the eye. All puffs are in one flat-shaded mesh, so the
 * clouds add one draw call and about 20 triangles per puff. They draw after the sky and before the halos.
 */
function RouteClouds({ layer, sun }: { layer: CloudLayer; sun: readonly [number, number, number] }) {
  const { count, elevation, seed } = layer
  const [low, high] = elevation
  const geometry = useMemo(() => {
    const transform = new Matrix4()
    const pieces = cloudPuffs({ count, elevation: [low, high], seed }).map(({ center, radii, turn }) => {
      const puff = new IcosahedronGeometry(1, 0)
      // Flatten cloud undersides cleanly for Synty-style sleek wind-swept cumulus silhouettes.
      const pos = puff.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < -0.24) pos.setY(i, -0.24)
      }
      pos.needsUpdate = true
      transform.compose(
        new Vector3(...center),
        new Quaternion().setFromEuler(new Euler(0, turn, 0)),
        new Vector3(radii[0] * 2.15, radii[1] * 0.72, radii[2] * 1.20),
      )
      return puff.applyMatrix4(transform)
    })
    const merged = mergeGeometries(pieces)
    pieces.forEach((piece) => piece.dispose())
    if (!merged) throw new Error('The cloud puffs did not merge into one mesh.')
    merged.computeVertexNormals()
    return merged
  }, [count, low, high, seed])
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: { uLight: { value: new Vector3() }, uShade: { value: new Vector3() }, uSun: { value: new Vector3() } },
    side: FrontSide,
    depthWrite: false,
    fog: false,
  }), [])
  useLayoutEffect(() => {
    material.uniforms.uLight!.value.copy(srgb(layer.light))
    material.uniforms.uShade!.value.copy(srgb(layer.shade))
    material.uniforms.uSun!.value.set(...sun).normalize()
  }, [layer.light, layer.shade, material, sun])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={1.5} />
}

/**
 * The eye-level atmosphere of a construction-kit layout: a ground apron, a gradient sky and, for a
 * day sky, a ring of clouds. Use it with the route fog. `sun` is the key light position, so the
 * clouds take the light from the same side as the stage.
 */
export function RouteAtmosphereSet({ atmosphere, specular, sun }: {
  atmosphere: RouteAtmosphere
  specular: number
  sun: readonly [number, number, number]
}) {
  return (
    <>
      <GroundApron apron={atmosphere.apron} specular={specular} />
      <RouteSky sky={atmosphere.sky} sun={sun} />
      {atmosphere.clouds && <RouteClouds layer={atmosphere.clouds} sun={sun} />}
    </>
  )
}
