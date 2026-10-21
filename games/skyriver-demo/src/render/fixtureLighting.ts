import * as THREE from 'three';

/** One source scale drives the lens, the beam, and the surface pool. */
export const SKYRIVER_FIXTURE_RADIANCE = 1.5;
export const SKYRIVER_FIXTURE_BEAM_RATIO = 1 / 200;
export const SKYRIVER_FIXTURE_COUNT = 5;

export function createFixtureLightUniforms() {
  return {
    uFixtureOrigin: { value: Array.from({ length: SKYRIVER_FIXTURE_COUNT }, () => new THREE.Vector4()) },
    uFixtureAxis: { value: Array.from({ length: SKYRIVER_FIXTURE_COUNT }, () => new THREE.Vector4()) },
    uFixtureNearRadius: { value: new Float32Array(SKYRIVER_FIXTURE_COUNT) },
    uFixtureColor: { value: Array.from({ length: SKYRIVER_FIXTURE_COUNT }, () => new THREE.Vector3()) },
    uFixturePower: { value: SKYRIVER_FIXTURE_RADIANCE },
  };
}

export type SkyriverFixtureLightUniforms = ReturnType<typeof createFixtureLightUniforms>;

/** Soft pools use the same cones as the fog. Surface normals reject back faces. */
export const SKYRIVER_FIXTURE_LIGHT_GLSL = /* glsl */ `
uniform vec4 uFixtureOrigin[${SKYRIVER_FIXTURE_COUNT}];
uniform vec4 uFixtureAxis[${SKYRIVER_FIXTURE_COUNT}];
uniform vec3 uFixtureColor[${SKYRIVER_FIXTURE_COUNT}];
uniform float uFixturePower;
uniform float uFixtureNearRadius[${SKYRIVER_FIXTURE_COUNT}];

vec3 fixtureSurfaceLight( vec3 world, vec3 normalW ) {
  vec3 light = vec3( 0.0 );
  for ( int i = 0; i < ${SKYRIVER_FIXTURE_COUNT}; i++ ) {
    vec3 delta = world - uFixtureOrigin[i].xyz;
    float along = dot( delta, uFixtureAxis[i].xyz );
    float lengthM = max( uFixtureOrigin[i].w, 1.0 );
    float t = clamp( along / lengthM, 0.0, 1.0 );
    float radius = mix( uFixtureNearRadius[i], uFixtureAxis[i].w, t );
    float radial = length( delta - uFixtureAxis[i].xyz * along ) / max( radius, 1.0 );
    float pool = exp( -3.0 * radial * radial ) * ( 1.0 - smoothstep( 0.7, 1.0, radial ) );
    float reach = step( 1.0, uFixtureOrigin[i].w ) * step( 0.0, along ) * ( 1.0 - smoothstep( 0.45, 1.0, t ) );
    float facing = max( dot( normalize( normalW ), -normalize( delta + vec3( 0.0, 1e-5, 0.0 ) ) ), 0.0 );
    float falloff = 64.0 / max( radius * radius, 64.0 );
    light += uFixtureColor[i] * ( uFixturePower * 0.30 * pool * reach * facing * falloff );
  }
  return light;
}
`;
