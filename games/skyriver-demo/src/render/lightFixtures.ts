import * as THREE from 'three';
import type { SkyriverCityLayout } from '../sim/derive';
import type { SkyriverBeamView, SkyriverMutableBeamRecord } from './atmosphere';
import { applySkyriverFog, SKYRIVER_OUTPUT_APPLY_GLSL, SKYRIVER_OUTPUT_PARS_GLSL, skyriverFogUniforms } from './atmosphere';
import { canyonHeading, unwarpCanyon, warpCanyon } from './canyonWarp';
import { createFixtureLightUniforms } from './fixtureLighting';
import { createAffineBox, readAffineBox } from '../world/affine';
import { createAffineContactHit, sweepSphereAffineBox } from '../world/affineContact';
import { skyriverDeclareStageRole } from './stageRoles';
import { deriveCityMasses, deriveCityTrims, SKYRIVER_TRIM_GANTRY, SKYRIVER_TRIM_SKYBRIDGE, SKYRIVER_TRIM_CANTILEVER, SKYRIVER_TRIM_BALCONY } from '../world/cityGeometry';
import { skyriverSolidQueryFor, type SkyriverSolidComponent } from '../world/solidQuery';

export interface SkyriverFixtureAnchor {
  readonly slot: number;
  readonly type: 'mast' | 'wall' | 'gantry';
  readonly lens: THREE.Vector3;
  readonly root: THREE.Vector3;
  readonly heading: number;
  readonly side: number;
  readonly supportId: number;
  readonly outward: THREE.Vector3;
  readonly stem: THREE.Vector3;
}
interface FixturePart {
  readonly slot: number;
  readonly part: 'lens' | 'housing' | 'rim' | 'support' | 'foot';
  readonly index: number;
  readonly offset: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly moving: boolean;
}
interface FixtureSupport {
  readonly solid: SkyriverSolidComponent;
  readonly matrix: THREE.Matrix4;
  readonly size: THREE.Vector3;
  readonly canyonX: number;
  readonly heading: number;
}

const anchorsBySolids = new WeakMap<readonly SkyriverSolidComponent[], readonly SkyriverFixtureAnchor[]>();

/** Place lamps on sealed surfaces. Each source keeps a separate seeded station. */
function fixtureAnchors(layout: SkyriverCityLayout): readonly SkyriverFixtureAnchor[] {
  const cached = anchorsBySolids.get(layout.boxes);
  if (cached) return cached;
  const trims = deriveCityTrims(layout), masses = deriveCityMasses(layout);
  const supports: FixtureSupport[] = [];
  const unwarped = { lateral: 0, v: 0, distanceM: 0, residualM: 0, converged: false };
  for (const solid of layout.boxes) {
    if (solid.maxY < 450 || solid.minY > 1700) continue;
    if (solid.sourceKind === 1) {
      const kind = trims.kind[solid.sourceIndex];
      if (kind !== SKYRIVER_TRIM_GANTRY && kind !== SKYRIVER_TRIM_SKYBRIDGE
        && kind !== SKYRIVER_TRIM_CANTILEVER && kind !== SKYRIVER_TRIM_BALCONY) continue;
    } else {
      const mass = masses[solid.sourceIndex];
      if (!mass || mass.artBacking || (mass.layer ?? 0) > 1 || solid.maxY < 1500) continue;
    }
    const matrix = new THREE.Matrix4().fromArray(solid.matrix);
    const size = new THREE.Vector3().setFromMatrixScale(matrix);
    if (size.x < 4.25 || size.z < 4.25) continue;
    unwarpCanyon(solid.matrix[12]!, solid.matrix[14]!, unwarped);
    if (Math.abs(unwarped.lateral) < 440 || Math.abs(unwarped.lateral) > 1400) continue;
    supports.push({ solid, matrix, size, canyonX: unwarped.lateral, heading: canyonHeading(unwarped.v) });
  }
  const types = ['wall', 'mast', 'gantry', 'mast', 'wall'] as const;
  const stations = [550, -900, 2800, -4000, 5400];
  const used = new Set<number>();
  const query = skyriverSolidQueryFor(layout.boxes);
  const neighbourBox = createAffineBox(), neighbourHit = createAffineContactHit();
  // Bound the whole part. The selected host has a separate contact check.
  const clearsNeighbours = (start: THREE.Vector3, end: THREE.Vector3, radius: number, hostId: number) => {
    const minX = Math.min(start.x, end.x) - radius, maxX = Math.max(start.x, end.x) + radius;
    const minY = Math.min(start.y, end.y) - radius, maxY = Math.max(start.y, end.y) + radius;
    const minZ = Math.min(start.z, end.z) - radius, maxZ = Math.max(start.z, end.z) + radius;
    for (const other of layout.boxes) {
      if (other.id === hostId || other.maxX < minX || other.minX > maxX
        || other.maxY < minY || other.minY > maxY || other.maxZ < minZ || other.minZ > maxZ) continue;
      readAffineBox(other.matrix, 0, neighbourBox);
      if (sweepSphereAffineBox(neighbourBox, start.x, start.y, start.z,
        end.x - start.x, end.y - start.y, end.z - start.z, radius, 1, neighbourHit)) return false;
    }
    return true;
  };
  const entryEye = new THREE.Vector3(80, 1360, 0);
  const entryForward = new THREE.Vector3(.3, .12, 1).normalize();
  const entryRight = new THREE.Vector3(1, 0, -.3).normalize();
  const entryUp = new THREE.Vector3().crossVectors(entryForward, entryRight).normalize();
  const anchors = types.map((type, slot) => {
    const side = slot % 2 === 0 ? 1 : -1;
    const jitter = (((Math.imul(layout.seed ^ (slot + 1), 1664525) >>> 0) % 251) - 125);
    const target = { x: 0, z: 0, heading: 0 };
    warpCanyon(side * 550, stations[slot]! + jitter, target);
    const candidates = supports.filter(row => {
      if (used.has(row.solid.id) || (slot !== 0 && Math.sign(row.canyonX) !== side)) return false;
      if (type === 'wall') return row.solid.sourceKind === 0 && row.solid.maxY <= 2100 && row.size.y > 120 && Math.min(row.size.x, row.size.z) > 24;
      if (row.solid.sourceKind !== 1 || row.size.y > 20) return false;
      const kind = trims.kind[row.solid.sourceIndex];
      return type === 'gantry' ? kind === SKYRIVER_TRIM_GANTRY || kind === SKYRIVER_TRIM_SKYBRIDGE
        : (kind === SKYRIVER_TRIM_CANTILEVER || kind === SKYRIVER_TRIM_BALCONY || kind === SKYRIVER_TRIM_GANTRY) && row.solid.maxY < 1650;
    });
    const score = (r: FixtureSupport) => Math.hypot(r.solid.matrix[12]! - target.x, r.solid.matrix[14]! - target.z)
      + Math.abs((type === 'wall' ? 1350 : r.solid.maxY) - 1150) * .8;
    candidates.sort((a, b) => score(a) - score(b) || a.solid.id - b.solid.id);
    for (const support of candidates) {
      const { solid, matrix, size, heading: canyonHeading } = support;
      const actualSide = Math.sign(support.canyonX);
      const inward = new THREE.Vector3(-side * Math.cos(canyonHeading), 0, side * Math.sin(canyonHeading));
      const local = new THREE.Vector3(0, type === 'gantry' ? -.5 : .5, 0);
      let outward = new THREE.Vector3(0, type === 'gantry' ? -1 : 1, 0);
      if (type === 'wall') {
        if (slot === 0) inward.set(entryEye.x - matrix.elements[12]!, 0, entryEye.z - matrix.elements[14]!).normalize();
        const xAxis = new THREE.Vector3().setFromMatrixColumn(matrix, 0).normalize();
        const zAxis = new THREE.Vector3().setFromMatrixColumn(matrix, 2).normalize();
        const alongX = Math.abs(xAxis.dot(inward)) >= Math.abs(zAxis.dot(inward));
        outward = (alongX ? xAxis : zAxis).multiplyScalar(Math.sign((alongX ? xAxis : zAxis).dot(inward)));
        local.set(alongX ? Math.sign(xAxis.dot(inward)) * .5 : 0,
          .5,
          alongX ? 0 : Math.sign(zAxis.dot(inward)) * .5);
      }
      const root = local.applyMatrix4(matrix);
      const footCentre = root.clone().addScaledVector(outward, 1.001);
      if (!clearsNeighbours(footCentre, footCentre, 3.01, solid.id)) continue;
      const stem = root.clone().addScaledVector(outward, type === 'wall' ? 32 : type === 'mast' ? 42 + slot * 2 : 34);
      const lens = type === 'wall' ? stem.clone() : stem.clone().addScaledVector(inward, 24 + slot * 2);
      if (type === 'wall') stem.addScaledVector(outward, -8).y += 7;
      if (slot === 0) {
        const view = lens.clone().sub(entryEye);
        const depth = view.dot(entryForward);
        if (depth < 100 || Math.abs(view.dot(entryRight)) > depth * .7 || Math.abs(view.dot(entryUp)) > depth * .45) continue;
        if (query.sweep(entryEye.x, entryEye.y, entryEye.z, lens.x, lens.y, lens.z, .5)) continue;
      }
      const armEnd = lens.clone().add(new THREE.Vector3(0, 7, 0));
      const stemStart = root.clone().addScaledVector(outward, 2);
      if (query.gap(lens.x, lens.y, lens.z) < 20) continue;
      if (query.sweep(stemStart.x, stemStart.y, stemStart.z, stem.x, stem.y, stem.z, 1.5)) continue;
      if (query.sweep(stem.x, stem.y, stem.z, armEnd.x, armEnd.y, armEnd.z, 1.5)) continue;
      if (!clearsNeighbours(stemStart, stem, 2.13, solid.id)
        || !clearsNeighbours(stem, armEnd, 2.13, solid.id)) continue;
      used.add(solid.id);
      const heading = type === 'wall' ? Math.atan2(outward.z * actualSide, -outward.x * actualSide) : canyonHeading;
      return { slot, type, lens, root, heading, side: actualSide, supportId: solid.id, outward, stem };
    }
    throw new Error(`SKYRIVER_FIXTURE_SUPPORT_MISSING:${layout.seed}:${slot}:${type}`);
  });
  anchorsBySolids.set(layout.boxes, anchors);
  return anchors;
}

/** One opaque trim draw contains all mounts, housings, bezels, and lenses. */
export class SkyriverLightFixtures {
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  readonly anchors: readonly SkyriverFixtureAnchor[];
  readonly rows: readonly FixturePart[];
  readonly uniforms = createFixtureLightUniforms();
  readonly power = this.uniforms.uFixturePower;
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly centre = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(0, 0, 1);
  private readonly beam: SkyriverMutableBeamRecord = { slot: 0, start: [0, 0, 0], axis: [0, 0, 1], colorLinear: [0, 0, 0], lengthM: 1, widthStartM: 1, widthEndM: 1, seed: 0, intensity: 0, softness: 1, fadeStart: 1 };

  constructor(layout: SkyriverCityLayout) {
    this.anchors = fixtureAnchors(layout);
    const rows: FixturePart[] = [];
    const add = (slot: number, part: FixturePart['part'], offset: FixturePart['offset'], size: FixturePart['size'], moving: boolean) => rows.push({ slot, part, offset, size, moving, index: rows.length });
    for (const a of this.anchors) {
      add(a.slot, 'lens', [0, 0, 0], [16, 16, .4], true);
      add(a.slot, 'housing', [0, 0, -6], [24, 22, 10], true);
      add(a.slot, 'rim', [0, 0, -1.5], [19, 19, 2], true);
      add(a.slot, 'rim', [0, 0, -12], [15, 15, 3], true);
      add(a.slot, 'rim', [-13, 0, -6], [2, 10, 8], true);
      add(a.slot, 'rim', [13, 0, -6], [2, 10, 8], true);
      add(a.slot, 'foot', [0, 0, 0], [4, 4, 2], false);
      add(a.slot, 'support', [0, 0, 0], [3, 3, 1], false);
      add(a.slot, 'support', [0, 0, 0], [3, 3, 1], false);
    }
    this.rows = rows;
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.setAttribute('aFixtureSlot', new THREE.InstancedBufferAttribute(Float32Array.from(rows, r => r.slot), 1));
    geometry.setAttribute('aFixtureLens', new THREE.InstancedBufferAttribute(Float32Array.from(rows, r => r.part === 'lens' ? 1 : 0), 1));
    const material = new THREE.ShaderMaterial({
      name: 'skyriver.light-fixtures',
      uniforms: { ...this.uniforms, ...skyriverFogUniforms() },
      vertexShader: /* glsl */ `
attribute float aFixtureSlot;
attribute float aFixtureLens;
varying float vSlot;
varying float vLens;
varying vec3 vFixtureNormal;
varying vec3 vLocal;
#include <fog_pars_vertex>
void main() {
  vSlot = aFixtureSlot;
  vLens = aFixtureLens;
  vLocal = position;
  vFixtureNormal = normalize( mat3( instanceMatrix ) * normal );
  vec3 transformed = position;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( transformed, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uFixtureColor[5];
uniform float uFixturePower;
varying float vSlot;
varying float vLens;
varying vec3 vFixtureNormal;
varying vec3 vLocal;
#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
void main() {
  vec3 source = vec3( 0.0 );
  for ( int i = 0; i < 5; i++ ) if ( abs( vSlot - float( i ) ) < 0.5 ) source = uFixtureColor[i];
  float metal = 0.008 + 0.018 * max( dot( normalize( vFixtureNormal ), normalize( vec3( 0.4, 1.0, 0.3 ) ) ), 0.0 );
  float grille = mix( 0.75, 1.0, step( 0.08, abs( fract( vLocal.x * 4.0 ) - 0.5 ) ) );
  float front = step( 0.49, vLocal.z );
  vec3 lens = source * ( uFixturePower * 2.0 ) * grille * mix( 0.06, 1.0, front );
  gl_FragColor = vec4( mix( vec3( metal ), lens, vLens ), 1.0 );
  ${SKYRIVER_OUTPUT_APPLY_GLSL}
  #include <fog_fragment>
}`,
      fog: true,
      depthTest: true,
      depthWrite: true,
    });
    applySkyriverFog(material);
    this.mesh = new THREE.InstancedMesh(geometry, material, rows.length);
    this.mesh.name = 'skyriver.light-fixtures';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    skyriverDeclareStageRole(this.mesh, 'opaque');
    for (const a of this.anchors) {
      const parts = rows.filter(r => r.slot === a.slot);
      const foot = parts.find(r => r.part === 'foot')!;
      this.axis.copy(a.outward);
      this.rotation.setFromUnitVectors(this.forward, this.axis);
      this.centre.copy(a.root).addScaledVector(a.outward, 1.001);
      this.writeMatrix(foot.index, this.centre, foot.size);
      const support = parts.filter(r => r.part === 'support');
      this.writeStrut(support[0]!.index, a.root.clone().addScaledVector(a.outward, 2), a.stem);
      // The arm ends inside the rear housing. It stays clear of the lens aperture.
      this.writeStrut(support[1]!.index, a.stem, a.lens.clone().add(new THREE.Vector3(0, 7, 0)));
    }
  }

  private writeMatrix(index: number, centre: THREE.Vector3, size: readonly [number, number, number]): void {
    this.scale.set(...size);
    this.matrix.compose(centre, this.rotation, this.scale);
    this.mesh.setMatrixAt(index, this.matrix);
  }

  private writeStrut(index: number, start: THREE.Vector3, end: THREE.Vector3): void {
    this.axis.subVectors(end, start);
    const length = this.axis.length();
    this.rotation.setFromUnitVectors(this.forward, this.axis.normalize());
    this.centre.addVectors(start, end).multiplyScalar(.5);
    this.writeMatrix(index, this.centre, [3, 3, Math.max(length, .1)]);
  }

  update(view: SkyriverBeamView): void {
    for (const anchor of this.anchors) {
      const b = view.read(anchor.slot, this.beam);
      this.uniforms.uFixtureOrigin.value[anchor.slot]!.set(...b.start, b.lengthM);
      this.uniforms.uFixtureAxis.value[anchor.slot]!.set(...b.axis, b.widthEndM * .5);
      this.uniforms.uFixtureColor.value[anchor.slot]!.set(...b.colorLinear);
      this.uniforms.uFixtureNearRadius.value[anchor.slot] = b.widthStartM * .5;
      this.axis.set(...b.axis).normalize();
      this.rotation.setFromUnitVectors(this.forward, this.axis);
      for (const row of this.rows) {
        if (row.slot !== anchor.slot || !row.moving) continue;
        this.centre.set(...row.offset).applyQuaternion(this.rotation).add(anchor.lens);
        this.writeMatrix(row.index, this.centre, row.size);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
