/** Shared sports hull, city surface light, and one additive effect batch. */
import * as THREE from 'three';
import { SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_NOZZLE_JOINTS_LOCAL, SHUTTLE_WING_TIPS_LOCAL } from './vehicles/playerVehicleAnchors';
import { SHUTTLE_WAKE_SAMPLE_COUNT } from './flightConstants';
import { createVehicleModel } from './vehicles/vehicleGeometry';
import { vehicleDefinition, VEHICLE_PART } from './vehicles/vehicleCatalog';
import { VEHICLE_FINISH_GLSL, vehicleFinishFrame } from './vehicles/vehicleFinish';
export { SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_WING_TIPS_LOCAL } from './vehicles/playerVehicleAnchors';
export { SHUTTLE_WAKE_SAMPLE_COUNT } from './flightConstants';

import { applySkyriverFog } from './atmosphere';
import type { WorldWakeSamples } from './flightPresentation';
import type { SkyriverLightSource, SkyriverTrimSourceTermId } from './city';
import {
  SKYRIVER_TRIM_SOURCE_COEFFICIENTS,
  skyriverLinearLuminance,
  skyriverScatterResponse,
} from './renderLightSet';
import {
  createSkyriverVolumetricEnvironment,
  SKYRIVER_VOLUMETRIC_SURFACE_GLSL,
  type SkyriverVolumetricEnvironment,
} from './volumetricLight';
import {
  createFixtureLightUniforms,
  SKYRIVER_FIXTURE_LIGHT_GLSL,
  type SkyriverFixtureLightUniforms,
} from './fixtureLighting';
import { SKYRIVER_STRUCTURED_LIGHT_GLSL } from './structuredLight';
import { SKYRIVER_DEPTH_FADE_GLSL, SkyriverDepthSnapshot } from './depthFade';
import { skyriverDeclareStageRole } from './stageRoles';
import {
  createCorridorProbeRing,
  CORRIDOR_PROBE_RING_GLSL,
  type CorridorProbeRing,
} from './structureMaterial.js';
import { getFrameTimeline } from '../diagnostics/frameTimeline';
import type { ThrustControl } from './thrustControl';

export interface SkyriverShuttleUpdate {
  /** Shared 0..1 boost presentation value for the core plume and the world wake. */
  readonly boostVisual: number;
  /** Continuous time in seconds (tick + alpha) for the plume flicker phase. */
  readonly time: number;
  readonly districtAllowed?: boolean;
  /** Reused world wake buffer from flightPresentation.sampleWorldWake(). */
  readonly wake: WorldWakeSamples;
  readonly routeV?: number;
  readonly tier?: string;
  readonly control?: Readonly<ThrustControl>;
  readonly accelerationVisual?: number;
  readonly brakeVisual?: number;
}

/**
 * The merged hull's own local bounding box, as plain numbers.
 *
 * The camera framing fit needs a finite, conservative bound on the drawn craft. The rig reads
 * eight corners instead of all vertices, and the rig must not import this module at all: it sits
 * in the simulation closure and may load no Three and no canvas code. A box is the smallest honest
 * bound that answers both: its 8 corners contain every vertex.
 */
export interface SkyriverHullBound {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface SkyriverShuttle {
  readonly objects: readonly THREE.Object3D[];
  /** The hull and short core flames follow this pose. The world wake uses explicit samples. */
  setPose(x: number, y: number, z: number, yawTurns: number, pitchTurns: number, rollTurns?: number): void;
  /** The merged hull's local bounding box. Measured once at creation, never per frame. */
  readonly hullBound: SkyriverHullBound;
  /**
   * The farthest bound corner's distance from the hull origin, metres.
   *
   * The chase boom must stand outside this, or part of the craft sits at or behind the lens plane
   * and no bounded lens can frame it.
   */
  readonly hullReachM: number;
  /**
   * Writes the 8 world corners of `hullBound` into `out`, as x, y, z triples.
   *
   * The corners come from the hull's own drawn matrix, so they are the exact pose the frame draws.
   * Call this after `setPose`. Allocation-free.
   */
  writeHullCorners(out: number[]): void;
  update(update: SkyriverShuttleUpdate): void;
  dispose(): void;
}

type Rgb = readonly [number, number, number];

const PLAYER_DEFINITION = vehicleDefinition('player');
const NOZZLE_CONTROL_GLSL = /* glsl */ `
mat3 playerNozzleRotation(vec2 demand) {
  float yaw = -atan(demand.x), pitch = atan(demand.y);
  float cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
  return mat3(cy,0.0,-sy,0.0,1.0,0.0,sy,0.0,cy) * mat3(1.0,0.0,0.0,0.0,cp,sp,0.0,-sp,cp);
}
`;

const PLUME_VERTEX = /* glsl */ `
attribute vec3 aNozzle;
attribute vec2 aTS;     // t along the flame 0..1, s across -1..1
attribute float aKind;
attribute vec3 aWakeCenter;
attribute vec3 aWakeTangent;

uniform float uLength;
uniform vec2 uStripSize;
uniform float uWidth;
uniform float uFlare;
uniform float uWakeRootWidth;
uniform float uWakeTailWidth;
uniform vec2 uThrustVector;
uniform vec3 uNozzleJoints[2];
uniform float uAccelerationVisual;
uniform float uBrakeVisual;
uniform float uTurnDemand;
uniform float uWakeEnabled;

varying vec2 vTS;
varying float vKind;
varying float vWakeDistance;
varying float vEngineGain;

${NOZZLE_CONTROL_GLSL}

void main() {
  vEngineGain = 1.0;
  vKind = aKind;
  if ( aKind > 2.5 && aKind < 3.5 ) {
    if ( uWakeEnabled < 0.5 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
    vec3 centre = aWakeCenter;
    vec3 tangent = normalize( aWakeTangent );
    vec3 right = cross( cameraPosition - centre, tangent );
    float rightLength = length( right );
    if ( rightLength < 1e-4 ) {
      right = cross( vec3( 0.0, 1.0, 0.0 ), tangent );
      rightLength = length( right );
    }
    right = rightLength > 1e-4 ? right / rightLength : vec3( 1.0, 0.0, 0.0 );
    float t = clamp( aTS.x, 0.0, 1.0 );
    float halfWidth = 0.5 * mix( uWakeRootWidth * 0.045, uWakeTailWidth * 0.06, t );
    vec3 world = centre + right * ( aTS.y * halfWidth );
    vTS = vec2( t, aTS.y );
    vKind = aKind;
    vWakeDistance = length( cameraPosition - centre );
    gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
    return;
  }

  vec3 root = aNozzle;
  vec3 localAxis = vec3(0.0,0.0,-1.0);
  bool rear = aKind < 1.5 || (aKind > 3.5 && aKind < 4.5);
  if (rear) {
    vec3 joint = aNozzle.x < 0.0 ? uNozzleJoints[0] : uNozzleJoints[1];
    mat3 rotation = playerNozzleRotation(uThrustVector);
    root = joint + rotation * (root-joint);
    localAxis = rotation * localAxis;
    vEngineGain = 1.0-sign(aNozzle.x)*uTurnDemand*.5;
  } else if (aKind > 4.5 && aKind < 5.5) {
    localAxis = vec3(0.0,0.0,1.0);vEngineGain=uBrakeVisual;
  } else if (aKind > 5.5) {
    localAxis = vec3(sign(aNozzle.x),0.0,0.0);vEngineGain=max(0.0,-sign(aNozzle.x)*uTurnDemand);
  }
  if ((aKind>3.5&&aKind<4.5&&uAccelerationVisual<.001)||(aKind>4.5&&vEngineGain<.001)) {
    gl_Position=vec4(2.0,2.0,2.0,1.0);return;
  }
  vec3 nozzle = (modelMatrix*vec4(root,1.0)).xyz;
  vec3 axis = normalize(mat3(modelMatrix)*localAxis);
  vec3 toNozzleCam = normalize(cameraPosition-nozzle);
  vec3 world;
  if (aKind>.5&&aKind<1.5) {
    vec3 right=normalize(cross(vec3(0.0,1.0,0.0),toNozzleCam)+vec3(.000001));
    vec3 up=cross(toNozzleCam,right);
    world=nozzle+toNozzleCam*.04+(right*aTS.x+up*aTS.y)*uFlare;
  } else {
    float lengthM=aKind>4.5?1.6:uLength;
    if(aKind>3.5&&aKind<4.5)lengthM*=1.55;
    float widthM=aKind>4.5?.25:uWidth;
    if(aKind>3.5&&aKind<4.5)widthM*=.42;
    vec3 centre=nozzle+axis*aTS.x*lengthM;
    vec3 right=normalize(cross(axis,cameraPosition-centre)+vec3(.000001));
    world=centre+right*aTS.y*.5*widthM*(1.0-aTS.x*.85);
  }
  vTS = aTS;
  vKind = aKind;
  vWakeDistance = 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`;

const PLUME_FRAGMENT = /* glsl */ `
${SKYRIVER_STRUCTURED_LIGHT_GLSL}

uniform float uIntensity;
uniform float uTime;
uniform float uAccelerationVisual;

${SKYRIVER_DEPTH_FADE_GLSL}

varying vec2 vTS;
varying float vKind;
varying float vWakeDistance;
varying float vEngineGain;

void main() {
  vec3 outer = vec3( 0.18, 0.52, 1.0 );
  vec3 hot = vec3( 0.12, 0.38, 1.0 );
  vec3 color;
  float outputIntensity = uIntensity;
  float outputAlpha = 1.0;
  if (vKind>3.5) {
    float rest=max(0.0,1.0-vTS.x),side=exp(-vTS.y*vTS.y*8.0);
    vec3 rgb=vKind<4.5?vec3(1.0,.018,.006):vec3(.10,.44,.90);
    color=rgb*side*pow(rest,1.5)*smoothstep(0.0,.025,vTS.x);
    outputIntensity*=vEngineGain*(vKind<4.5?uAccelerationVisual*.95:.55);
  } else if ( vKind < 0.5 ) {
    outputIntensity *= vEngineGain;
    float t = vTS.x;
    float s = vTS.y;
    float sideFade = 1.0 - smoothstep( 0.68, 0.96, abs( s ) );
    float halo = exp( - s * s * 7.0 ) * sideFade;
    float rest = max( 1.0 - t, 0.0 );
    float core = exp( - s * s * 24.0 ) * pow( rest, 1.85 );
    float along = smoothstep( 0.0, 0.015, t ) * pow( rest, 1.15 );
    // Crisp supersonic Mach shock diamonds along the plasma core.
    float diamondWave = max( 0.0, cos( t * 44.0 - uTime * 68.0 ) );
    float diamonds = 0.78 + 0.42 * pow( diamondWave, 3.0 ) * exp( - s * s * 18.0 );
    // White-hot plasma throat transitioning from warm afterburner collar into electric cyan-blue.
    float throat = ( 1.0 - smoothstep( 0.0, 0.28, t ) ) * exp( - s * s * 4.5 );
    float rootCollar = ( 1.0 - smoothstep( 0.0, 0.14, t ) ) * exp( - s * s * 9.0 );
    color = ( outer * halo * along * 0.34 + hot * core * 1.65 ) * diamonds
      + vec3( .12, .38, .90 ) * throat * .55
      + outer * rootCollar * .12;
    color *= sideFade * smoothstep( 0.0, 0.025, t ) * ( 1.0 - smoothstep( 0.88, 0.98, t ) );
  } else if ( vKind < 1.5 ) {
    outputIntensity *= vEngineGain;
    float r = length( vTS );
    float disc = exp( - r * r * 4.5 );
    float ring = exp( - pow( ( r - 0.32 ) * 6.5, 2.0 ) );
    float pin = exp( - r * r * 32.0 );
    color = ( outer * disc * 0.28 + outer * ring * 0.12 + hot * pin * 1.05 ) * ( 1.0 - smoothstep( 0.68, 0.96, r ) );
  } else {
    float t = clamp( vTS.x, 0.0, 1.0 );
    float side = vTS.y;
    float sideFade = 1.0 - smoothstep( 0.65, 0.95, abs( side ) );
    float halo = exp( - side * side * 10.0 ) * pow( max( 1.0 - t, 0.0 ), 1.6 );
    float core = exp( - side * side * 18.0 ) * ( 1.0 - smoothstep( 0.12, 0.2, t ) );
    float tailFade = 1.0 - smoothstep( 0.86, 1.0, t );
    float distanceFade = 1.0 - smoothstep( 600.0, 3000.0, vWakeDistance );
    color = ( vec3(.45,.62,.70) * halo * .65 + vec3(.62,.74,.80) * core * .30 ) * sideFade;
    outputIntensity = min( uIntensity * 0.16, 0.13 );
    outputAlpha = tailFade * distanceFade * smoothstep( 0.0, 0.035, t ) * ( 1.0 - smoothstep( 0.9, 0.98, t ) );
  }
  if ( vKind < 1.5 || vKind > 2.5 ) {
    color *= lightBreakup( vec3( vTS.x * 96.0, vTS.y * 48.0, uTime * 0.6 ), vKind + 0.31 );
  }
  // Only the long world-space wake ribbon (vKind > 2.5) uses the 60 m canyon depth fade.
  // Applying a 60 m soft-depth fade to the attached nozzle thrusters (vKind < 2.5) attenuated them
  // by 99% wherever the ship's own hull was 0.1..4.0 m behind the plume in uVisibilityDepth, making
  // the thrusters appear to draw under the hull mesh rather than over it.
  if ( vKind > 2.5 && vKind < 3.5 ) {
    outputIntensity *= skyriverVisibilityFade();
  }
  gl_FragColor = vec4( color * outputIntensity, outputAlpha );
}
`;

interface PlumeBuild {
  readonly geometry: THREE.BufferGeometry;
  readonly wakeStartVertices: readonly [number, number];
  readonly wakeCenters: Float32Array;
  readonly wakeTangents: Float32Array;
}

function buildPlumeGeometry(): PlumeBuild {
  const nozzle: number[] = [];
  const ts: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  let vertex = 0;
  const SEGMENTS = 10;

  for (const nozzleRoot of SHUTTLE_NOZZLE_ROOTS_LOCAL) {
    const nx = nozzleRoot[0];
    const ny = nozzleRoot[1];
    const nz = nozzleRoot[2];
    // Flame strip: SEGMENTS quads along t.
    const base = vertex;
    for (let i = 0; i <= SEGMENTS; i += 1) {
      for (const s of [-1, 1]) {
        nozzle.push(nx, ny, nz);
        ts.push(i / SEGMENTS, s);
        kind.push(0);
        vertex += 1;
      }
    }
    for (let i = 0; i < SEGMENTS; i += 1) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    // Throat flare quad.
    const flare = vertex;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      nozzle.push(nx, ny, nz);
      ts.push(u, v);
      kind.push(1);
      vertex += 1;
    }
    index.push(flare, flare + 1, flare + 2, flare, flare + 2, flare + 3);
  }
  for (const [roots, effect] of [[SHUTTLE_NOZZLE_ROOTS_LOCAL,4],[PLAYER_DEFINITION.anchors.frontRoots,5],[PLAYER_DEFINITION.anchors.sideRoots,6]] as const) {
    for (const point of roots) {
      const base=vertex;
      for(let i=0;i<=SEGMENTS;i+=1)for(const edge of [-1,1]){
        nozzle.push(...point);ts.push(i/SEGMENTS,edge);kind.push(effect);vertex+=1;
      }
      for(let i=0;i<SEGMENTS;i+=1){const at=base+i*2;index.push(at,at+1,at+3,at,at+3,at+2);}
    }
  }

  // Two world ribbons follow the accepted wing-tip paths.
  const wakeStartVertices: [number, number] = [vertex, 0];
  for (let ribbon = 0; ribbon < 2; ribbon += 1) {
    wakeStartVertices[ribbon] = vertex;
    for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
      const t = i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
      for (const side of [-1, 1]) {
        nozzle.push(0, 0, 0);
        ts.push(t, side);
        kind.push(3);
        vertex += 1;
      }
    }
    for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT - 1; i += 1) {
      const a = wakeStartVertices[ribbon] + i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  // three requires a `position` attribute to size the draw; the shader builds positions itself.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(vertex * 3), 3));
  geometry.setAttribute('aNozzle', new THREE.Float32BufferAttribute(nozzle, 3));
  geometry.setAttribute('aTS', new THREE.Float32BufferAttribute(ts, 2));
  geometry.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  const wakeCenters = new Float32Array(vertex * 3);
  const wakeTangents = new Float32Array(vertex * 3);
  const wakeCenterAttribute = new THREE.BufferAttribute(wakeCenters, 3);
  const wakeTangentAttribute = new THREE.BufferAttribute(wakeTangents, 3);
  wakeCenterAttribute.setUsage(THREE.DynamicDrawUsage);
  wakeTangentAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aWakeCenter', wakeCenterAttribute);
  geometry.setAttribute('aWakeTangent', wakeTangentAttribute);
  geometry.setIndex(index);
  return { geometry, wakeStartVertices, wakeCenters, wakeTangents };
}

/** Short engine jets and long wing streams share one additive batch. */
// T7: intensities halved for the bloom pass, which now supplies the glow the raw values used to fake.
const PLUME_CRUISE = Object.freeze({ length: 8, width: 0.85, flare: 0.7, intensity: 0.55 });
// R13: boost glare capped (cycle-6: the boost plume bloomed into a white blob over the craft).
const PLUME_BOOST = Object.freeze({ length: 15, width: 1.1, flare: 0.85, intensity: 0.8 });

export interface SkyriverShuttleTrafficLamps {
  readonly count: number;
  readonly posScale: Float32Array;
  readonly dirWarm: Float32Array;
  readonly brakeGain: Float32Array;
}

interface ShuttlePickupCandidate {
  readonly source: SkyriverLightSource;
  readonly order: number;
  readonly litAreaM2: number;
  readonly halfLengthM: number;
  readonly emission: readonly [number, number, number];
  readonly legacyEmission: readonly [number, number, number];
  readonly peakLuminance: number;
  readonly legacyLuminance: number;
  distance: number;
  score: number;
  visitStamp: number;
}

const SHUTTLE_BUCKET_SPAN_M = 256;

function buildShuttlePickupCandidate(source: SkyriverLightSource, order: number): ShuttlePickupCandidate {
  const [sx, sy, sz] = source.sizeM;
  if (source.role === 'hero-sign' || source.role === 'ordinary-sign') {
    const litAreaM2 = Math.max(1e-3, sx * sy);
    const emission = source.emission as readonly [number, number, number];
    const legacyEmission = source.legacyEmission as readonly [number, number, number];
    return {
      source,
      order,
      litAreaM2,
      halfLengthM: Math.max(sx, sy) * 0.5,
      emission,
      legacyEmission,
      peakLuminance: skyriverLinearLuminance(emission),
      legacyLuminance: skyriverLinearLuminance(legacyEmission),
      distance: Infinity,
      score: 0,
      visitStamp: 0,
    };
  }
  const termId = source.role as SkyriverTrimSourceTermId;
  const coefficients = SKYRIVER_TRIM_SOURCE_COEFFICIENTS[termId];
  const sizeBoost = coefficients !== undefined && coefficients.sizeBoostAboveM !== null && sy >= coefficients.sizeBoostAboveM ? 1.5 : 1;
  const gain = coefficients !== undefined ? coefficients.gain * coefficients.pulseMean * sizeBoost : 1;
  const faceDuty = coefficients !== undefined ? coefficients.faceDuty : 0.35;
  const surfaceM2 = 2 * (sx * sy + sy * sz + sx * sz);
  const litAreaM2 = Math.max(1e-3, surfaceM2 * faceDuty);
  const emission: readonly [number, number, number] = [source.emission[0] * gain, source.emission[1] * gain, source.emission[2] * gain];
  const legacyEmission: readonly [number, number, number] = [source.legacyEmission[0] * gain, source.legacyEmission[1] * gain, source.legacyEmission[2] * gain];
  return {
    source,
    order,
    litAreaM2,
    halfLengthM: Math.max(sx, sy, sz) * 0.5,
    emission,
    legacyEmission,
    peakLuminance: skyriverLinearLuminance(emission),
    legacyLuminance: skyriverLinearLuminance(legacyEmission),
    distance: Infinity,
    score: 0,
    visitStamp: 0,
  };
}

export interface SkyriverShuttleOptions {
  readonly depthFade?: SkyriverDepthSnapshot;
  readonly lights?: readonly SkyriverLightSource[];
  readonly fixtureLights?: SkyriverFixtureLightUniforms;
  readonly trafficLamps?: SkyriverShuttleTrafficLamps;
  readonly volumetricEnv?: SkyriverVolumetricEnvironment;
  readonly probeRing?: CorridorProbeRing;
  readonly seed?: number;
}

export function createSkyriverShuttle(options: SkyriverShuttleOptions = {}): SkyriverShuttle {
  const vehicle = createVehicleModel('player','hero');
  const hullGeometry = vehicle.geometry;
  const bound = hullGeometry.boundingBox!.clone();
  const positions=hullGeometry.getAttribute('position'),engines=hullGeometry.getAttribute('aEngine');
  const joint=new THREE.Vector3();
  const engineRadii=[0,0];
  for(let vertex=0;vertex<positions.count;vertex+=1){
    const engine=engines.getX(vertex);if(Math.abs(engine)<.5)continue;
    const index=engine<0?0:1;joint.fromArray(SHUTTLE_NOZZLE_JOINTS_LOCAL[index]);
    engineRadii[index]=Math.max(engineRadii[index]!,Math.hypot(positions.getX(vertex)-joint.x,positions.getY(vertex)-joint.y,positions.getZ(vertex)-joint.z));
  }
  for(let index=0;index<2;index+=1){
    joint.fromArray(SHUTTLE_NOZZLE_JOINTS_LOCAL[index]!);const radius=engineRadii[index]!;
    bound.expandByPoint(new THREE.Vector3(joint.x-radius,joint.y-radius,joint.z-radius));
    bound.expandByPoint(new THREE.Vector3(joint.x+radius,joint.y+radius,joint.z+radius));
  }
  const hullBound=Object.freeze({minX:bound.min.x,minY:bound.min.y,minZ:bound.min.z,maxX:bound.max.x,maxY:bound.max.y,maxZ:bound.max.z});
  const hullReachM = (() => {
    let worst = 0;
    for (const x of [hullBound.minX, hullBound.maxX]) {
      for (const y of [hullBound.minY, hullBound.maxY]) {
        for (const z of [hullBound.minZ, hullBound.maxZ]) {
          const d = Math.sqrt(x * x + y * y + z * z);
          if (d > worst) worst = d;
        }
      }
    }
    return worst;
  })();
  const hullCornerScratch = new THREE.Vector3();
  const hullMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide });
  hullMaterial.name = 'skyriver.shuttle.hull';
  const pickupOrder: ShuttlePickupCandidate[] = (options.lights ?? []).map((s, i) => buildShuttlePickupCandidate(s, i));
  let bucketMinZ = 0;
  let bucketMaxZ = 0;
  let bucketCount = 0;
  const buckets: ShuttlePickupCandidate[][] = [];
  const unboundedCandidates: ShuttlePickupCandidate[] = [];
  const bucketIndexOf = (z: number): number =>
    Math.max(0, Math.min(bucketCount - 1, Math.floor((z - bucketMinZ) / SHUTTLE_BUCKET_SPAN_M)));
  if (pickupOrder.length > 0) {
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pickupOrder.length; i += 1) {
      const row = pickupOrder[i]!;
      const z0 = row.source.z - row.halfLengthM;
      const z1 = row.source.z + row.halfLengthM;
      if (z0 < minZ) minZ = z0;
      if (z1 > maxZ) maxZ = z1;
    }
    bucketMinZ = minZ;
    bucketMaxZ = maxZ;
    bucketCount = Math.max(1, Math.floor((bucketMaxZ - bucketMinZ) / SHUTTLE_BUCKET_SPAN_M) + 1);
    for (let b = 0; b < bucketCount; b += 1) buckets.push([]);
    for (let i = 0; i < pickupOrder.length; i += 1) {
      const row = pickupOrder[i]!;
      if (row.halfLengthM > 512) {
        unboundedCandidates.push(row);
        continue;
      }
      const lo = bucketIndexOf(row.source.z - row.halfLengthM);
      const hi = bucketIndexOf(row.source.z + row.halfLengthM);
      for (let b = lo; b <= hi; b += 1) {
        buckets[b]!.push(row);
      }
    }
  }
  let queryStamp = 0;
  let evalHx = 0;
  let evalHy = 0;
  let evalHz = 0;
  let evalFadeStartM = 350;
  let evalRadiusM = 780;
  let evalDistrictAllowed = true;
  const pickupPosition = Array.from({ length: 8 }, () => new THREE.Vector4());
  const pickupAxis = Array.from({ length: 8 }, () => new THREE.Vector4());
  const pickupColor = Array.from({ length: 8 }, () => new THREE.Vector3());
  const pickupCount = { value: 0 };
  const topNine: ShuttlePickupCandidate[] = [];
  const evalCandidate = (row: ShuttlePickupCandidate): void => {
    if (row.visitStamp === queryStamp) return;
    row.visitStamp = queryStamp;
    const source = row.source;
    const dx = evalHx - source.x, dy = evalHy - source.y, dz = evalHz - source.z;
    const half = row.halfLengthM;
    const along = Math.max(-half, Math.min(half, dx * source.axis[0] + dy * source.axis[1] + dz * source.axis[2]));
    const distance = Math.hypot(dx - source.axis[0] * along, dy - source.axis[1] * along, dz - source.axis[2] * along);
    row.distance = distance;
    if (distance >= evalRadiusM) {
      row.score = 0;
      return;
    }
    const rangeWeight = 1 - THREE.MathUtils.smoothstep(distance, evalFadeStartM, evalRadiusM);
    const lum = evalDistrictAllowed ? row.peakLuminance : row.legacyLuminance;
    const score = skyriverScatterResponse(row.litAreaM2, distance) * rangeWeight * lum;
    row.score = score;
    if (score <= 1e-6) return;
    const last = topNine[topNine.length - 1];
    if (topNine.length < 9 || score > last!.score || (score === last!.score && row.order < last!.order)) {
      let insertAt = topNine.length;
      while (
        insertAt > 0
        && (score > topNine[insertAt - 1]!.score
          || (score === topNine[insertAt - 1]!.score && row.order < topNine[insertAt - 1]!.order))
      ) {
        insertAt -= 1;
      }
      if (topNine.length < 9) topNine.push(row);
      for (let move = topNine.length - 1; move > insertAt; move -= 1) {
        topNine[move] = topNine[move - 1]!;
      }
      topNine[insertAt] = row;
    }
  };

  const probeRing = options.probeRing ?? createCorridorProbeRing(options.seed ?? 424242);
  const probeL0 = { value: new THREE.Vector3(probeRing.globalL0[0], probeRing.globalL0[1], probeRing.globalL0[2]) };
  const probeL1 = { value: new THREE.Vector3(probeRing.globalL1[0], probeRing.globalL1[1], probeRing.globalL1[2]) };
  const probeTier = { value: 2.0 };
  const hullBoost = { value: 0.0 };
  const hullTime = { value: 0.0 };
  const hullSize = { value: new THREE.Vector3(hullBound.maxX-hullBound.minX,hullBound.maxY-hullBound.minY,hullBound.maxZ-hullBound.minZ) };
  const finishFrame=vehicleFinishFrame(PLAYER_DEFINITION);
  const hullCenter = { value: new THREE.Vector3(...finishFrame.center) };
  const finishSize = { value: new THREE.Vector3(...finishFrame.size) };
  const rearLampZ = { value: PLAYER_DEFINITION.lamps.rear.zM };
  const accelerationVisual = { value: 0.0 };
  const brakeVisual = { value: 0.0 };
  const nozzleVector = { value: new THREE.Vector2() };
  const nozzleJoints = { value: SHUTTLE_NOZZLE_JOINTS_LOCAL.map(p=>new THREE.Vector3().fromArray(p)) };
  const trafficLampCount = { value: 0 };
  const trafficLampPos = Array.from({ length: 4 }, () => new THREE.Vector4());
  const trafficLampDir = Array.from({ length: 4 }, () => new THREE.Vector4());
  const trafficLampBrakeGain = new Float32Array(4);
  const fixtureLights = options.fixtureLights ?? createFixtureLightUniforms();
  const volumetricEnv = options.volumetricEnv ?? createSkyriverVolumetricEnvironment();
  function syncTrafficLamps(lamps: SkyriverShuttleTrafficLamps | undefined): void {
    const count = lamps === undefined ? 0 : Math.min(4, Math.max(0, lamps.count));
    trafficLampCount.value = count;
    if (lamps === undefined) return;
    for (let i = 0; i < count; i += 1) {
      const b = i * 4;
      trafficLampPos[i]!.set(lamps.posScale[b]!, lamps.posScale[b + 1]!, lamps.posScale[b + 2]!, lamps.posScale[b + 3]!);
      trafficLampDir[i]!.set(lamps.dirWarm[b]!, lamps.dirWarm[b + 1]!, lamps.dirWarm[b + 2]!, lamps.dirWarm[b + 3]!);
      trafficLampBrakeGain[i] = lamps.brakeGain[i]!;
    }
  }
  hullMaterial.userData = { probeL0, probeL1, probeTier, hullBoost, hullTime, trafficLampCount, trafficLampPos, trafficLampDir, trafficLampBrakeGain, syncTrafficLamps, fixtureLights, volumetricEnv, accelerationVisual, brakeVisual, nozzleVector, nozzleJoints };

  hullMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uPickupCount = pickupCount;
    shader.uniforms.uPickupPosition = { value: pickupPosition };
    shader.uniforms.uPickupAxis = { value: pickupAxis };
    shader.uniforms.uPickupColor = { value: pickupColor };
    shader.uniforms.uProbeL0 = probeL0;
    shader.uniforms.uProbeL1 = probeL1;
    shader.uniforms.uProbeTier = probeTier;
    shader.uniforms.uHullBoost = hullBoost;
    shader.uniforms.uHullTime = hullTime;
    shader.uniforms.uHullSize = hullSize;
    shader.uniforms.uHullCenter = hullCenter;
    shader.uniforms.uFinishSize = finishSize;
    shader.uniforms.uRearLampZ = rearLampZ;
    shader.uniforms.uBrakeVisual = brakeVisual;
    shader.uniforms.uThrustVector = nozzleVector;
    shader.uniforms.uNozzleJoints = nozzleJoints;
    shader.uniforms.uTrafficLampCount = trafficLampCount;
    shader.uniforms.uTrafficLampPos = { value: trafficLampPos };
    shader.uniforms.uTrafficLampDir = { value: trafficLampDir };
    shader.uniforms.uTrafficLampBrakeGain = { value: trafficLampBrakeGain };
    Object.assign(shader.uniforms, fixtureLights);
    Object.assign(shader.uniforms, volumetricEnv.uniforms);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute vec3 aSurfaceNormal;\nattribute float aGlass;\nattribute float aPart;\nattribute float aEngine;\nuniform vec2 uThrustVector;\nuniform vec3 uNozzleJoints[2];\nvarying float vVehiclePart;\nvarying vec3 vGlassNormal;\nvarying vec3 vGlassWorldPosition;\nvarying vec3 vHullLocal;\nvarying vec3 vHullForward;\nvarying vec3 vHullRight;\nvarying vec3 vHullUp;\nvarying float vGlass;',
    );
    shader.vertexShader = NOZZLE_CONTROL_GLSL + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
vec3 surfaceNormal=aSurfaceNormal;
if(abs(aEngine)>.5){vec3 joint=aEngine<0.0?uNozzleJoints[0]:uNozzleJoints[1];mat3 rotation=playerNozzleRotation(uThrustVector);transformed=joint+rotation*(transformed-joint);surfaceNormal=rotation*surfaceNormal;}
vGlassNormal=normalize(mat3(modelMatrix)*surfaceNormal);
vGlassWorldPosition=(modelMatrix*vec4(transformed,1.0)).xyz;
vHullLocal=transformed;
vHullForward=normalize(mat3(modelMatrix)*vec3(0.0,0.0,1.0));
vHullRight=normalize(mat3(modelMatrix)*vec3(1.0,0.0,0.0));
vHullUp=normalize(mat3(modelMatrix)*vec3(0.0,1.0,0.0));
vGlass=aGlass;vVehiclePart=aPart;`);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform int uPickupCount;
uniform vec4 uPickupPosition[8];
uniform vec4 uPickupAxis[8];
uniform vec3 uPickupColor[8];
uniform vec3 uProbeL0;
uniform vec3 uProbeL1;
uniform float uProbeTier;
uniform float uHullBoost;
uniform float uHullTime;
uniform vec3 uHullSize;
uniform vec3 uHullCenter;
uniform vec3 uFinishSize;
uniform float uRearLampZ;
uniform float uBrakeVisual;
varying float vVehiclePart;
uniform int uTrafficLampCount;
uniform vec4 uTrafficLampPos[4];
uniform vec4 uTrafficLampDir[4];
uniform float uTrafficLampBrakeGain[4];
varying vec3 vGlassNormal;
varying vec3 vGlassWorldPosition;
varying vec3 vHullLocal;
varying vec3 vHullForward;
varying vec3 vHullRight;
varying vec3 vHullUp;
varying float vGlass;
${SKYRIVER_STRUCTURED_LIGHT_GLSL}
${CORRIDOR_PROBE_RING_GLSL}
${SKYRIVER_FIXTURE_LIGHT_GLSL}
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}
${VEHICLE_FINISH_GLSL}`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
vec3 glassNormal = normalize( vGlassNormal );
vec3 glassView = normalize( cameraPosition - vGlassWorldPosition );
vec3 hullFwd = normalize( vHullForward );
vec3 hullRt = normalize( vHullRight );
vec3 hullUpDir = normalize( vHullUp );
float detail = 0.86 + 0.14 * wetMicrodetail( vHullLocal * 0.9, 1.7 );
float isRearLamp=1.0-step(.5,abs(vVehiclePart-${VEHICLE_PART.lamp.toFixed(1)}));
float isCore=1.0-step(.5,abs(vVehiclePart-${VEHICLE_PART.core.toFixed(1)}));
float isFrontLamp=1.0-step(.5,abs(vVehiclePart-${VEHICLE_PART.front.toFixed(1)}));
float hullEmissive=clamp(isRearLamp+isCore+isFrontLamp,0.0,1.0);
vec3 finishPoint=(vHullLocal-uHullCenter)/max(uFinishSize*.5,vec3(.001));
vec3 localFinishNormal=vec3(dot(glassNormal,hullRt),dot(glassNormal,hullUpDir),dot(glassNormal,hullFwd));
VehicleFinishSample finish=vehicleFinish(finishPoint,localFinishNormal,0.0,vVehiclePart,1.0,0.0);
float panelGroove=max(finish.seam,finish.vent);
float liveryAccent=max(finish.accent,finish.fastener);
float rearGlass=vGlass*smoothstep(.22,.5,-localFinishNormal.z);
float heaterLine=vehicleFinishRepeat(finishPoint.y*10.0,.075)*rearGlass;
vec3 originalSurfaceNormal=glassNormal;
glassNormal=vehicleFinishNormal(glassNormal,vGlassWorldPosition,finish.height);
diffuseColor.rgb=vehicleFinishAlbedo(diffuseColor.rgb,finish)*detail;
vec3 bevelKey=normalize(hullUpDir*.75+hullFwd*.35+hullRt*.25);
float bevelCatch=dot(glassNormal-originalSurfaceNormal,bevelKey);
diffuseColor.rgb*=1.0-clamp(-bevelCatch*.65,0.0,.30);
diffuseColor.rgb+=diffuseColor.rgb*max(bevelCatch,0.0)*.85;
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.040,.022,.009),heaterLine*.70);
vec3 surfaceAlbedo = diffuseColor.rgb;
diffuseColor.rgb *= mix(vehicleSurfaceIllumination(glassNormal),vec3(1.0),max(vGlass,hullEmissive));
float glassFresnel = vehicleGlassFresnel(glassNormal,glassView);
float glassGrazing = (glassFresnel-.04)/.96;
vec3 pickup = vec3(0.0);
vec3 pickupNormal = gl_FrontFacing ? glassNormal : -glassNormal;
vec3 reflectedView = reflect( -glassView, pickupNormal );
float roofMask = smoothstep( 0.08, 0.66, pickupNormal.y );
float chineSilMask = smoothstep( 0.25, 0.88, abs( pickupNormal.x ) ) * smoothstep( -0.35, 0.55, pickupNormal.y );
float wingSpanMask = smoothstep( uHullSize.x*.30, uHullSize.x*.50, abs( vHullLocal.x ) );
float surfaceOcclusion = 1.0 - panelGroove * 0.65;
float specExp = mix( mix( 22.0, 32.0, liveryAccent ), 92.0, vGlass ) * ( 1.0 - panelGroove * 0.55 );
float camDistM = length( cameraPosition - vGlassWorldPosition );
for ( int i = 0; i < 8; i++ ) {
  if ( i >= uPickupCount ) break;
  vec3 delta = vGlassWorldPosition - uPickupPosition[i].xyz;
  vec3 axis = uPickupAxis[i].xyz;
  float along = clamp( dot(delta, axis), -uPickupAxis[i].w, uPickupAxis[i].w );
  vec3 toLight = axis * along - delta;
  float distanceM = length(toLight);
  vec3 lightDir = toLight / max(distanceM, 1e-4);
  float nDotL = dot(pickupNormal, lightDir);
  float facing = max( nDotL, 0.0 );
  // Volumetric atmospheric wrap: haze-scattered light wraps softly around chines, winglets, and canopy shoulders
  float volWrap = clamp( ( nDotL + 0.48 ) / 1.48, 0.0, 1.0 );
  float volWrapSquared = volWrap * volWrap;
  // Forward-scatter silhouette rim when a volumetric light source sits behind or beside the craft
  float hgPhase = clamp( skyriverSurfacePhaseHG( dot( glassView, -lightDir ) ) * 0.38, 0.45, 1.55 );
  float forwardEdge = smoothstep( -0.55, 0.45, dot( -glassView, lightDir ) ) * hgPhase;
  float volRim = glassGrazing * ( 0.35 + 0.65 * forwardEdge ) * ( 0.30 + 0.70 * volWrap ) * ( 1.0 + wingSpanMask * 0.45 + chineSilMask * 0.35 );
  float streak = pow( max(dot(reflectedView, lightDir), 0.0), specExp );
  float clearcoatRibbon = pow( max(dot(reflectedView, lightDir), 0.0), 16.0 ) * max( roofMask, chineSilMask * 0.75 ) * ( 1.0 - vGlass * 0.4 );
  float response = localAreaLight( uPickupPosition[i].w, distanceM );
  float volArea = skyriverVolumetricAreaResponse( uPickupPosition[i].w, distanceM );
  // Blend direct close-range area response with the volumetric haze scatter envelope
  float effectiveResponse = max( response, pow( max( volArea, 0.0 ), 0.62 ) * 0.28 );
  float specWeight = mix(0.028+liveryAccent*.012,glassFresnel,vGlass);
  float diffuseTerm = (facing*.085+volWrapSquared*.075+volRim*.14)*(1.0-vGlass);
  float specTerm = ( streak * specWeight + clearcoatRibbon * 0.018 ) * surfaceOcclusion;
  vec3 hazeShiftedColor = skyriverSurfaceHazeColor( uPickupColor[i], distanceM * 2.5, camDistM );
  // Diffuse light takes the paint colour. Reflections keep the source colour.
  vec3 hullTintMix = hazeShiftedColor * surfaceAlbedo;
  pickup += ( hullTintMix * diffuseTerm + hazeShiftedColor * specTerm ) * effectiveResponse * detail * ( 1.0 - hullEmissive * 0.85 );
}
diffuseColor.rgb += pickup;
vec3 probeAmbient = corridorProbeAmbient( uProbeL0, uProbeL1, pickupNormal.y, uProbeTier );
float hazeRim = glassGrazing * ( 0.22 + 0.28 * roofMask + 0.18 * wingSpanMask );
vec3 volumetricProbeWrap = ( uProbeL0 * ( 0.22 + 0.42 * clamp( pickupNormal.y * 0.5 + 0.5, 0.0, 1.0 ) ) + uProbeL1 * 0.25 ) * hazeRim;
diffuseColor.rgb += surfaceAlbedo * ( probeAmbient * 0.65 + volumetricProbeWrap ) * ( 1.0 - hullEmissive );
vec3 environment = vehicleEnvironment(reflectedView,uProbeL0);
vec3 paintReflection = vehicleClearcoat(reflectedView,glassGrazing,uProbeL0,vVehiclePart);
vec3 roofEnv = mix(paintReflection*(1.0+liveryAccent*.35),environment*glassFresnel,vGlass)
  * (1.0-panelGroove*.68);
float rearDeck = (1.0-smoothstep(uRearLampZ,-uHullSize.z*.08,vHullLocal.z)) * roofMask;
vec3 tailBounce = ( vec3( 0.24, 0.012, 0.016 ) + vec3( 0.14, 0.38, 0.85 ) * uHullBoost ) * rearDeck * ( 0.08 + glassGrazing * 0.14 );
vec3 fixturePool = fixtureSurfaceLight( vGlassWorldPosition, pickupNormal ) * surfaceAlbedo * uEnvBeamGain * ( 0.52 + roofMask * ( 0.22 + glassGrazing * 0.25 ) );
for ( int f = 0; f < 5; f++ ) {
  vec3 fDelta = vGlassWorldPosition - uFixtureOrigin[f].xyz;
  float fDistToEmitter = length( fDelta );
  float fAlong = dot( fDelta, uFixtureAxis[f].xyz );
  float fLen = max( uFixtureOrigin[f].w, 1.0 );
  float fT = clamp( fAlong / fLen, 0.0, 1.0 );
  float fRadius = mix( uFixtureNearRadius[f], uFixtureAxis[f].w, fT );
  float fRadial = length( fDelta - uFixtureAxis[f].xyz * fAlong ) / max( fRadius, 1.0 );
  float fHalo = exp( -0.42 * fRadial * fRadial ) * ( 1.0 - smoothstep( 1.6, 3.2, fRadial ) );
  float fReach = step( 1.0, uFixtureOrigin[f].w ) * smoothstep( -40.0, 80.0, fAlong ) * ( 1.0 - smoothstep( 0.65, 1.0, fT ) );
  vec3 fLightDir = -normalize( fDelta + vec3( 0.0, 1e-5, 0.0 ) );
  float fWrap = clamp( ( dot( pickupNormal, fLightDir ) + 0.55 ) / 1.55, 0.0, 1.0 );
  float fSpec = pow( max( dot( reflectedView, fLightDir ), 0.0 ), mix( 26.0, 72.0, vGlass ) );
  float fHg = clamp( skyriverSurfacePhaseHG( dot( glassView, -fLightDir ) ) * 0.35, 0.50, 1.60 );
  float fRim = glassGrazing * ( 0.40 + 0.60 * fWrap ) * fHg;
  vec3 fBeamColor = skyriverSurfaceHazeColor( uFixtureColor[f], fDistToEmitter, length( cameraPosition - vGlassWorldPosition ) );
  fixturePool += fBeamColor * ( uFixturePower * uEnvBeamGain * fHalo * fReach * ( surfaceAlbedo * fWrap * 0.09 + vec3( fSpec * mix(.035,glassFresnel,vGlass) + fRim * 0.045 ) ) ) * surfaceOcclusion;
}
vec3 trafficSweep = vec3( 0.0 );
for ( int k = 0; k < 4; k++ ) {
  if ( k >= uTrafficLampCount ) break;
  vec3 carPos = uTrafficLampPos[k].xyz;
  float carScale = uTrafficLampPos[k].w;
  vec3 carDir = normalize( uTrafficLampDir[k].xyz );
  float carWarm = uTrafficLampDir[k].w;
  vec3 headPos = carPos + carDir * 2.4;
  vec3 tailPos = carPos - carDir * 2.4;
  vec3 toHead = headPos - vGlassWorldPosition;
  float headDist = length( toHead );
  vec3 headDir = toHead / max( headDist, 1e-4 );
  float headBeam = smoothstep( -0.15, 0.65, dot( carDir, -headDir ) );
  float headSpec = pow( max( dot( reflectedView, headDir ), 0.0 ), mix( 28.0, 64.0, vGlass ) );
  float headFalloff = clamp( carScale * 18.0 / ( 24.0 + headDist * headDist * 0.045 ), 0.0, 1.0 );
  vec3 headRgb = mix( vec3( 1.0, 0.96, 0.9 ), vec3( 1.0, 0.68, 0.28 ), carWarm );
  vec3 toTail = tailPos - vGlassWorldPosition;
  float tailDist = length( toTail );
  vec3 tailDir = toTail / max( tailDist, 1e-4 );
  float tailBeam = smoothstep( -0.25, 0.55, dot( -carDir, -tailDir ) );
  float tailSpec = pow( max( dot( reflectedView, tailDir ), 0.0 ), mix( 24.0, 56.0, vGlass ) );
  float tailFalloff = clamp( carScale * 16.0 / ( 24.0 + tailDist * tailDist * 0.045 ), 0.0, 1.0 );
  vec3 tailRgb = vec3( 1.0, 0.05, 0.035 );
  float sweepMask = max( roofMask * 0.35, vGlass * 0.85 ) * ( 0.10 + glassGrazing * 0.22 );
  trafficSweep += ( headRgb * headSpec * headBeam * headFalloff + tailRgb * tailSpec * tailBeam * tailFalloff * uTrafficLampBrakeGain[k] ) * sweepMask;
}
diffuseColor.rgb += roofEnv + tailBounce + fixturePool + trafficSweep;

if(isRearLamp>.5)diffuseColor.rgb=vec3(.38,.003,.008)*(1.0+uBrakeVisual*3.2);
if(isCore>.5)diffuseColor.rgb=vec3(.045,.19,.46)*(.65+uHullBoost*.5);
if(isFrontLamp>.5)diffuseColor.rgb=vec3(.78,.50,.20);
`,
    );
  };
  hullMaterial.customProgramCacheKey = () => 'skyriver-shuttle-planar-finish-v3';
  applySkyriverFog(hullMaterial);
  const hull = new THREE.Mesh(hullGeometry, hullMaterial);
  hull.name = 'skyriver.shuttle.hull';
  hull.userData.vehicleDefinition=vehicle.definition;
  hull.userData.visualBounds=vehicle.visualBounds;
  hull.rotation.order = 'YXZ';
  hull.frustumCulled = false;
  // R23 draw role: the player hull is opaque and depth-writing.
  skyriverDeclareStageRole(hull, 'opaque');

  const plumeBuild = buildPlumeGeometry();
  const plumeGeometry = plumeBuild.geometry;
  const wakeCenterAttribute = plumeGeometry.getAttribute('aWakeCenter') as THREE.BufferAttribute;
  const wakeTangentAttribute = plumeGeometry.getAttribute('aWakeTangent') as THREE.BufferAttribute;
  const fallbackVisibilityDepth = options.depthFade === undefined
    ? new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat)
    : null;
  if (fallbackVisibilityDepth !== null) {
    fallbackVisibilityDepth.minFilter = THREE.NearestFilter;
    fallbackVisibilityDepth.magFilter = THREE.NearestFilter;
    fallbackVisibilityDepth.generateMipmaps = false;
    fallbackVisibilityDepth.needsUpdate = true;
  }
  const visibilityUniforms = options.depthFade?.uniforms ?? {
    uVisibilityDepth: { value: fallbackVisibilityDepth },
    uVisibilityResolution: { value: new THREE.Vector2(1, 1) },
    uVisibilityCameraRange: { value: new THREE.Vector2(1, 14000) },
    uVisibilityFadeEnabled: { value: 0 },
  };
  const plumeMaterial = new THREE.ShaderMaterial({
    name: 'skyriver.shuttle.plume',
    vertexShader: PLUME_VERTEX,
    fragmentShader: PLUME_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    uniforms: {
      uLength: { value: PLUME_CRUISE.length },
      uWidth: { value: PLUME_CRUISE.width },
      uFlare: { value: PLUME_CRUISE.flare },
      uIntensity: { value: PLUME_CRUISE.intensity },
      uWakeRootWidth: { value: 2.5 },
      uWakeTailWidth: { value: 0.5 },
      uTime: { value: 0 },
      uThrustVector: nozzleVector,
      uNozzleJoints: nozzleJoints,
      uAccelerationVisual: accelerationVisual,
      uBrakeVisual: brakeVisual,
      uTurnDemand: { value: 0 },
      uWakeEnabled: { value: 1 },
      uStripSize: { value: new THREE.Vector2(8.6, 2.4) },
      ...visibilityUniforms,
    },
  });
  // The plume is parented to the hull, so the hull's pose is its pose — no copy per frame.
  const plume = new THREE.Mesh(plumeGeometry, plumeMaterial);
  plume.name = 'skyriver.shuttle.plume';
  plume.frustumCulled = false;
  plume.renderOrder = 12;
  // R23 draw role: transparent additive, depthWrite false. The plume is a CHILD of the opaque hull,
  // which is why the stages select by camera layer rather than by `visible`.
  skyriverDeclareStageRole(plume, 'transparent');
  if (options.depthFade !== undefined) {
    plume.onBeforeRender = (renderer) => options.depthFade!.capture(renderer);
  }
  hull.add(plume);

  return {
    objects: [hull],
    setPose(x: number, y: number, z: number, yawTurns: number, pitchTurns: number, rollTurns = 0): void {
      hull.position.set(x, y, z);
      hull.rotation.set(-pitchTurns * Math.PI * 2, yawTurns * Math.PI * 2, rollTurns * Math.PI * 2);
    },
    hullBound,
    hullReachM,
    writeHullCorners(out: number[]): void {
      // The drawn matrix itself, so the corners cannot drift from the pose the frame renders.
      hull.updateMatrixWorld(true);
      let slot = 0;
      for (const x of [hullBound.minX, hullBound.maxX]) {
        for (const y of [hullBound.minY, hullBound.maxY]) {
          for (const z of [hullBound.minZ, hullBound.maxZ]) {
            hullCornerScratch.set(x, y, z).applyMatrix4(hull.matrixWorld);
            out[slot] = hullCornerScratch.x;
            out[slot + 1] = hullCornerScratch.y;
            out[slot + 2] = hullCornerScratch.z;
            slot += 3;
          }
        }
      }
    },
    update({ boostVisual, time, districtAllowed = true, wake, routeV, tier, control, accelerationVisual: acceleration = 0, brakeVisual: brake = 0 }: SkyriverShuttleUpdate): void {
      const timeline = getFrameTimeline();
      const timingEnabled = timeline.isEnabled();
      const lightingStart = timingEnabled ? performance.now() : 0;

      if (routeV !== undefined) {
        const { L0, L1 } = probeRing.sampleL0L1(routeV, tier);
        probeL0.value.set(L0[0], L0[1], L0[2]);
        probeL1.value.set(L1[0], L1[1], L1[2]);
      }
      if (tier !== undefined) {
        probeTier.value = tier === 'low' ? 0.0 : tier === 'medium' ? 1.0 : 2.0;
      }
      // Select the top 9 static light sources via the Z-bucket spatial index.
      topNine.length = 0;
      const hx = hull.position.x, hy = hull.position.y, hz = hull.position.z;
      const rangeUniform = volumetricEnv.uniforms.uEnvLightRange.value;
      const fadeStartM = rangeUniform.x;
      const radiusM = rangeUniform.y;
      if (bucketCount > 0) {
        queryStamp += 1;
        evalHx = hx;
        evalHy = hy;
        evalHz = hz;
        evalFadeStartM = fadeStartM;
        evalRadiusM = radiusM;
        evalDistrictAllowed = districtAllowed;
        for (let u = 0; u < unboundedCandidates.length; u += 1) {
          evalCandidate(unboundedCandidates[u]!);
        }
        if (hz + radiusM + 1 >= bucketMinZ && hz - radiusM - 1 <= bucketMaxZ) {
          const lo = bucketIndexOf(hz - radiusM - 1);
          const hi = bucketIndexOf(hz + radiusM + 1);
          for (let b = lo; b <= hi; b += 1) {
            const bucket = buckets[b]!;
            for (let k = 0; k < bucket.length; k += 1) {
              evalCandidate(bucket[k]!);
            }
          }
        }
      }
      const boundaryScore = topNine.length > 8 ? topNine[8]!.score : 0;
      pickupCount.value = Math.min(8, topNine.length);
      for (let i = 0; i < pickupCount.value; i++) {
        const row = topNine[i]!, source = row.source;
        const weight = boundaryScore > 0
          ? THREE.MathUtils.smoothstep(row.score, boundaryScore, boundaryScore * 1.5)
          : 1;
        pickupPosition[i]!.set(source.x, source.y, source.z, row.litAreaM2);
        pickupAxis[i]!.set(...source.axis, row.halfLengthM);
        const color = districtAllowed ? row.emission : row.legacyEmission;
        pickupColor[i]!.set(color[0] * weight, color[1] * weight, color[2] * weight);
      }
      if (timingEnabled) {
        const lightingCost = performance.now() - lightingStart;
        timeline.addPhaseCost('shuttleLightingCostMs', lightingCost);
      }
      const boost = Math.min(1, Math.max(0, boostVisual));
      hullBoost.value = boost;
      accelerationVisual.value=Math.max(0,Math.min(1,acceleration));
      brakeVisual.value=Math.max(0,Math.min(1,brake));
      hullTime.value = time;
      syncTrafficLamps(options.trafficLamps);
      const flicker = 0.92 + 0.08 * Math.sin(time * 37.0) * Math.sin(time * 11.0);
      const u = plumeMaterial.uniforms;
      u.uLength!.value = THREE.MathUtils.lerp(PLUME_CRUISE.length, PLUME_BOOST.length, boost) * (0.95 + 0.05 * flicker);
      u.uWidth!.value = THREE.MathUtils.lerp(PLUME_CRUISE.width, PLUME_BOOST.width, boost);
      u.uFlare!.value = THREE.MathUtils.lerp(PLUME_CRUISE.flare, PLUME_BOOST.flare, boost) * flicker;
      u.uIntensity!.value = THREE.MathUtils.lerp(PLUME_CRUISE.intensity, PLUME_BOOST.intensity, boost) * flicker;
      u.uWakeRootWidth!.value = wake.rootWidthM;
      u.uWakeTailWidth!.value = wake.tailWidthM;
      u.uTime!.value = time;
      (u.uThrustVector!.value as THREE.Vector2).set(
        (control?.yaw ?? 0) * Math.tan(8 * Math.PI / 180),
        (control?.pitch ?? 0) * Math.tan(8 * Math.PI / 180),
      );
      u.uTurnDemand!.value = control?.yaw ?? 0;
      u.uWakeEnabled!.value = wake.lengthM > 0.1 ? 1 : 0;

      let wakeChanged=false;
      for (let ribbon = 0; ribbon < 2; ribbon += 1) {
        const centers = ribbon === 0 ? wake.leftCenters : wake.rightCenters;
        const tangents = ribbon === 0 ? wake.leftTangents : wake.rightTangents;
        for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
          const left = (plumeBuild.wakeStartVertices[ribbon] + i * 2) * 3;
          const right = left + 3;
          for (let axis = 0; axis < 3; axis += 1) {
            if(plumeBuild.wakeCenters[left+axis]!==centers[i*3+axis]||plumeBuild.wakeTangents[left+axis]!==tangents[i*3+axis])wakeChanged=true;
            plumeBuild.wakeCenters[left + axis] = plumeBuild.wakeCenters[right + axis] = centers[i * 3 + axis]!;
            plumeBuild.wakeTangents[left + axis] = plumeBuild.wakeTangents[right + axis] = tangents[i * 3 + axis]!;
          }
        }
      }
      if(wakeChanged){wakeCenterAttribute.needsUpdate=true;wakeTangentAttribute.needsUpdate=true;}
    },
    dispose(): void {
      hullGeometry.dispose();
      hullMaterial.dispose();
      plumeGeometry.dispose();
      plumeMaterial.dispose();
      fallbackVisibilityDepth?.dispose();
    },
  };
}
