/**
 * @file streetGlow.ts — the street glow: one instanced box per urban ground deck, one draw call.
 *
 * Each box covers its deck footprint and reaches `STREET_GLOW_HEIGHT_M` above the deck top. The fragment
 * shader integrates the lamp light along the view ray inside the box (`streetGlowPathIntegral`). Only one
 * face of each box draws per pixel: the near face when the camera is outside, the far face when it is inside.
 * The opaque scene in front caps the ray (the volume depth snapshot), and the depth test of the box faces
 * removes the buildings in front on their own.
 *
 * Draw role: transparent, additive, depth test on, depth write off. Frustum culling off.
 */
import * as THREE from 'three';

import { SKYRIVER_DEPTH_FADE_GLSL, type SkyriverDepthSnapshot } from './depthFade';
import { skyriverDeclareStageRole } from './stageRoles';
import {
  STREET_GLOW_GAIN,
  STREET_GLOW_HEIGHT_M,
  STREET_GLOW_NEAR_FULL_M,
  STREET_GLOW_NEAR_START_M,
  STREET_GLOW_PATH_GLSL,
  type StreetGlowBox,
} from './streetGlowData';

export const SKYRIVER_STREET_GLOW_MESH_NAME = 'skyriver.city.streetGlow';

/** The glow instance count. One mesh, one draw call, at any count. */
export interface StreetGlowStats {
  readonly instances: number;
  readonly drawCalls: 1;
}

const VERTEX_GLSL = /* glsl */ `
attribute vec3 aCentre;
attribute vec2 aHalf;
attribute vec3 aColour;
attribute float aWeight;
attribute vec4 aOuter;
varying vec3 vWorld;
varying vec3 vBoxMin;
varying vec3 vBoxMax;
varying vec3 vColour;
varying float vWeight;
varying vec4 vOuter;
void main() {
  vec3 boxMin = aCentre - vec3( aHalf.x, 0.0, aHalf.y );
  vec3 boxMax = aCentre + vec3( aHalf.x, ${STREET_GLOW_HEIGHT_M.toFixed(1)}, aHalf.y );
  vec3 world = mix( boxMin, boxMax, position + 0.5 );
  vWorld = world;
  vBoxMin = boxMin;
  vBoxMax = boxMax;
  vColour = aColour;
  vWeight = aWeight;
  vOuter = aOuter;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`;

const FRAGMENT_GLSL = /* glsl */ `
${SKYRIVER_DEPTH_FADE_GLSL}
${STREET_GLOW_PATH_GLSL}
const float STREET_GLOW_LIGHT_GAIN = ${STREET_GLOW_GAIN.toExponential(6)};
varying vec3 vWorld;
varying vec3 vBoxMin;
varying vec3 vBoxMax;
varying vec3 vColour;
varying float vWeight;
varying vec4 vOuter;
void main() {
  vec3 origin = cameraPosition;
  vec3 toFrag = vWorld - origin;
  float tFrag = length( toFrag );
  vec3 dir = toFrag / max( tFrag, 1e-4 );
  bool inside = all( greaterThanEqual( origin, vBoxMin ) ) && all( lessThanEqual( origin, vBoxMax ) );
  // One face per pixel: the near face from outside (front facing), the far face from inside (back facing).
  if ( gl_FrontFacing == inside ) discard;
  // The opaque scene in front caps the ray. Ray distance = view depth x (ray length / view depth of the fragment).
  float tCap = 1e9;
  if ( uVisibilityFadeEnabled > 0.5 ) {
    float sceneDepth = texture2D( uVisibilityDepth, gl_FragCoord.xy / max( uVisibilityResolution, vec2( 1.0 ) ) ).r;
    if ( sceneDepth < 0.9999999 ) {
      float zFrag = skyriverLinearViewDepth( gl_FragCoord.z );
      float zOpaque = skyriverLinearViewDepth( sceneDepth );
      tCap = zOpaque * tFrag / max( zFrag, 1e-4 );
    }
  }
  float path = streetGlowPathIntegral( origin, dir, vBoxMin, vBoxMax, vOuter, tCap );
  // Near field: the near face of a box from outside is at tFrag. A camera inside a box sees none of it.
  float nearFade = inside ? 0.0 : smoothstep( ${STREET_GLOW_NEAR_START_M.toFixed(1)}, ${STREET_GLOW_NEAR_FULL_M.toFixed(1)}, tFrag );
  if ( path <= 0.0 || nearFade <= 0.0 ) discard;
  gl_FragColor = vec4( vColour * ( vWeight * STREET_GLOW_LIGHT_GAIN * nearFade * path ), 1.0 );
}
`;

/** The street glow mesh. Built once per seed from the glow boxes of its ground decks. */
export class SkyriverStreetGlow {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly count: number;
  private readonly depthFade: SkyriverDepthSnapshot;

  constructor(boxes: readonly StreetGlowBox[], depthFade: SkyriverDepthSnapshot) {
    if (boxes.length === 0) throw new Error('STREET_GLOW_NO_BOXES');
    this.count = boxes.length;
    this.depthFade = depthFade;

    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = unit.index;
    this.geometry.setAttribute('position', unit.getAttribute('position'));
    this.geometry.instanceCount = this.count;

    const centre = new Float32Array(this.count * 3);
    const half = new Float32Array(this.count * 2);
    const colour = new Float32Array(this.count * 3);
    const weight = new Float32Array(this.count);
    const outer = new Float32Array(this.count * 4);
    boxes.forEach((box, i) => {
      centre[i * 3] = box.centreX;
      centre[i * 3 + 1] = box.baseY;
      centre[i * 3 + 2] = box.centreZ;
      half[i * 2] = box.halfWidthX;
      half[i * 2 + 1] = box.halfDepthZ;
      colour[i * 3] = box.colour[0];
      colour[i * 3 + 1] = box.colour[1];
      colour[i * 3 + 2] = box.colour[2];
      weight[i] = box.weight;
      outer[i * 4] = box.outerSides.posX ? 1 : 0;
      outer[i * 4 + 1] = box.outerSides.negX ? 1 : 0;
      outer[i * 4 + 2] = box.outerSides.posZ ? 1 : 0;
      outer[i * 4 + 3] = box.outerSides.negZ ? 1 : 0;
    });
    this.geometry.setAttribute('aCentre', new THREE.InstancedBufferAttribute(centre, 3));
    this.geometry.setAttribute('aHalf', new THREE.InstancedBufferAttribute(half, 2));
    this.geometry.setAttribute('aColour', new THREE.InstancedBufferAttribute(colour, 3));
    this.geometry.setAttribute('aWeight', new THREE.InstancedBufferAttribute(weight, 1));
    this.geometry.setAttribute('aOuter', new THREE.InstancedBufferAttribute(outer, 4));
    unit.dispose();

    this.material = new THREE.ShaderMaterial({
      name: SKYRIVER_STREET_GLOW_MESH_NAME,
      vertexShader: VERTEX_GLSL,
      fragmentShader: FRAGMENT_GLSL,
      uniforms: { ...depthFade.uniforms },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = SKYRIVER_STREET_GLOW_MESH_NAME;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.onBeforeRender = (renderer) => this.depthFade.capture(renderer);
    skyriverDeclareStageRole(this.mesh, 'transparent');
  }

  stats(): StreetGlowStats {
    return { instances: this.count, drawCalls: 1 };
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
