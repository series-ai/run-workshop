import { FIXTURE_SUPPORT_RULES as FIXTURE_RULES } from '../world/fixtureReservations';
import * as THREE from 'three';
import { createArchitecturalDetailGeometry, takeArchitecturalDetailGeometry, SKYRIVER_DETAIL_KIND } from './architecturalDetails';
import type { SkyriverCityLayout } from '../sim/derive';
import type { SkyriverBeamView, SkyriverMutableBeamRecord } from './atmosphere';
import { applySkyriverFog, SKYRIVER_OUTPUT_APPLY_GLSL, SKYRIVER_OUTPUT_PARS_GLSL, skyriverFogUniforms } from './atmosphere';
import { canyonHeading, unwarpCanyon, warpCanyon } from './canyonWarp';
import { createFixtureLightUniforms } from './fixtureLighting';
import { createAffineBox, readAffineBox } from '../world/affine';
import { createAffineContactHit, sweepSphereAffineBox } from '../world/affineContact';
import { skyriverDeclareStageRole } from './stageRoles';
import { SKYRIVER_TRANSIT_MAX_ROUTES } from './transitMotion';
import { deriveAvenueBoxRows, deriveCityMasses, deriveCityTrims, SKYRIVER_TRIM_GANTRY, SKYRIVER_TRIM_SKYBRIDGE, SKYRIVER_TRIM_CANTILEVER, SKYRIVER_TRIM_BALCONY } from '../world/cityGeometry';
import { deriveCitySolids } from '../world/solids';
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
  readonly vertexStart: number;
  readonly vertexCount: number;
}
interface FixtureSupport {
  readonly solid: SkyriverSolidComponent;
  readonly matrix: THREE.Matrix4;
  readonly size: THREE.Vector3;
  readonly canyonX: number;
  readonly heading: number;
}

const anchorsBySolids = new WeakMap<readonly SkyriverSolidComponent[], readonly SkyriverFixtureAnchor[]>();
const sealedFixtureAnchors = new Map<number, { readonly solidsDigest: string; readonly anchors: readonly SkyriverFixtureAnchor[] }>();

/** Installs precomputed light fixture anchors for a seed, bound to the active physical solids digest. */
export function installLightFixtureAnchors(
  seed: number,
  solidsDigest: string,
  anchors: readonly SkyriverFixtureAnchor[],
): void {
  if (!Number.isInteger(seed) || typeof solidsDigest !== 'string' || !/^[0-9a-f]{16}$/.test(solidsDigest)) {
    throw new Error('SKYRIVER_FIXTURE_ANCHORS_SEAL_INVALID');
  }
  sealedFixtureAnchors.set(seed, Object.freeze({ solidsDigest, anchors: Object.freeze([...anchors]) }));
}

/** Place lamps on sealed surfaces. Each source keeps a separate seeded station. */
export function deriveLightFixtureAnchors(layout: SkyriverCityLayout): readonly SkyriverFixtureAnchor[] {
  const cached = anchorsBySolids.get(layout.boxes);
  if (cached) return cached;
  const sealed = sealedFixtureAnchors.get(layout.seed);
  if (sealed !== undefined) {
    const solids = deriveCitySolids(layout.seed);
    if (sealed.solidsDigest === solids.digest && layout.boxes === solids.components) {
      anchorsBySolids.set(layout.boxes, sealed.anchors);
      return sealed.anchors;
    }
  }
  const trims = deriveCityTrims(layout), masses = deriveCityMasses(layout);
  const avenueRows = deriveAvenueBoxRows(layout);
  const supports: FixtureSupport[] = [];
  const unwarped = { lateral: 0, v: 0, distanceM: 0, residualM: 0, converged: false };
  for (const solid of avenueRows) {
    if (solid.maxY < FIXTURE_RULES.minY || solid.minY > FIXTURE_RULES.maxY) continue;
    if (solid.sourceKind === 1) {
      const kind = trims.kind[solid.sourceIndex];
      if (kind !== SKYRIVER_TRIM_GANTRY && kind !== SKYRIVER_TRIM_SKYBRIDGE
        && kind !== SKYRIVER_TRIM_CANTILEVER && kind !== SKYRIVER_TRIM_BALCONY) continue;
    } else {
      const mass = masses[solid.sourceIndex];
      if (!mass || mass.artBacking || (mass.layer ?? 0) > 1 || solid.maxY < FIXTURE_RULES.wallMinTopY) continue;
    }
    const matrix = new THREE.Matrix4().fromArray(solid.matrix);
    const size = new THREE.Vector3().setFromMatrixScale(matrix);
    if (size.x < FIXTURE_RULES.minSideM || size.z < FIXTURE_RULES.minSideM) continue;
    unwarpCanyon(solid.matrix[12]!, solid.matrix[14]!, unwarped);
    if (Math.abs(unwarped.lateral) < 440 || Math.abs(unwarped.lateral) > 1400) continue;
    supports.push({ solid, matrix, size, canyonX: unwarped.lateral, heading: canyonHeading(unwarped.v) });
  }
  const types = ['wall', 'mast', 'gantry', 'mast', 'wall'] as const;
  const stations = [550, -900, 2800, -4000, 5400];
  const used = new Set<number>();
  const query = skyriverSolidQueryFor(avenueRows);
  const neighbourBox = createAffineBox(), neighbourHit = createAffineContactHit();
  // Bound the whole part. The selected host has a separate contact check.
  const clearsNeighbours = (start: THREE.Vector3, end: THREE.Vector3, radius: number, hostId: number) => {
    const minX = Math.min(start.x, end.x) - radius, maxX = Math.max(start.x, end.x) + radius;
    const minY = Math.min(start.y, end.y) - radius, maxY = Math.max(start.y, end.y) + radius;
    const minZ = Math.min(start.z, end.z) - radius, maxZ = Math.max(start.z, end.z) + radius;
    for (const other of avenueRows) {
      if (other.id === hostId || other.maxX < minX || other.minX > maxX
        || other.maxY < minY || other.minY > maxY || other.maxZ < minZ || other.minZ > maxZ) continue;
      readAffineBox(other.matrix, 0, neighbourBox);
      if (sweepSphereAffineBox(neighbourBox, start.x, start.y, start.z,
        end.x - start.x, end.y - start.y, end.z - start.z, radius, 1, neighbourHit)) return false;
    }
    return true;
  };
  const entryEye = new THREE.Vector3(...FIXTURE_RULES.entryEye);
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
      if (type === 'wall') return row.solid.sourceKind === 0 && row.solid.maxY <= FIXTURE_RULES.wallMaxTopY && row.size.y > FIXTURE_RULES.wallMinHeightM && Math.min(row.size.x, row.size.z) > FIXTURE_RULES.wallMinSideM;
      if (row.solid.sourceKind !== 1 || row.size.y > FIXTURE_RULES.floorMaxHeightM) return false;
      const kind = trims.kind[row.solid.sourceIndex];
      return type === 'gantry' ? kind === SKYRIVER_TRIM_GANTRY || kind === SKYRIVER_TRIM_SKYBRIDGE
        : (kind === SKYRIVER_TRIM_CANTILEVER || kind === SKYRIVER_TRIM_BALCONY || kind === SKYRIVER_TRIM_GANTRY) && row.solid.maxY < FIXTURE_RULES.mastMaxTopY;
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
      const footCentre = root.clone().addScaledVector(outward, FIXTURE_RULES.footOffsetM);
      if (!clearsNeighbours(footCentre, footCentre, FIXTURE_RULES.footProbeM, solid.id)) continue;
      const stem = root.clone().addScaledVector(outward, type === 'wall' ? FIXTURE_RULES.wallReachM : type === 'mast' ? FIXTURE_RULES.mastRiseM + slot * FIXTURE_RULES.mastRisePerSlotM : FIXTURE_RULES.gantryDropM);
      const lens = type === 'wall' ? stem.clone() : stem.clone().addScaledVector(inward, FIXTURE_RULES.armReachM + slot * FIXTURE_RULES.armReachPerSlotM);
      if (type === 'wall') stem.addScaledVector(outward, -FIXTURE_RULES.wallStemBackM).y += FIXTURE_RULES.wallStemRiseM;
      if (slot === 0) {
        const view = lens.clone().sub(entryEye);
        const depth = view.dot(entryForward);
        if (depth < 100 || Math.abs(view.dot(entryRight)) > depth * .7 || Math.abs(view.dot(entryUp)) > depth * .45) continue;
        if (query.sweep(entryEye.x, entryEye.y, entryEye.z, lens.x, lens.y, lens.z, FIXTURE_RULES.entrySightRadiusM)) continue;
      }
      const armEnd = lens.clone().add(new THREE.Vector3(0, FIXTURE_RULES.armEndRiseM, 0));
      const stemStart = root.clone().addScaledVector(outward, FIXTURE_RULES.stemOffsetM);
      if (query.gap(lens.x, lens.y, lens.z) < FIXTURE_RULES.lensGapM) continue;
      if (query.sweep(stemStart.x, stemStart.y, stemStart.z, stem.x, stem.y, stem.z, FIXTURE_RULES.stemProbeM)) continue;
      if (query.sweep(stem.x, stem.y, stem.z, armEnd.x, armEnd.y, armEnd.z, FIXTURE_RULES.stemProbeM)) continue;
      if (!clearsNeighbours(stemStart, stem, FIXTURE_RULES.neighbourProbeM, solid.id)
        || !clearsNeighbours(stem, armEnd, FIXTURE_RULES.neighbourProbeM, solid.id)) continue;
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
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly anchors: readonly SkyriverFixtureAnchor[];
  readonly rows: readonly FixturePart[];
  readonly uniforms = createFixtureLightUniforms();
  readonly power = this.uniforms.uFixturePower;
  private readonly matrix = new THREE.Matrix4();
  private readonly packedMatrix = new Float32Array(16);
  private readonly normalMatrix = new THREE.Matrix3();
  private readonly vertex = new THREE.Vector3();
  private readonly vertexNormal = new THREE.Vector3();
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  private readonly projectionScale = { value: 1 };
  private readonly transitOffsets = { value: Array.from({ length: SKYRIVER_TRANSIT_MAX_ROUTES }, () => new THREE.Vector4()) };
  private readonly transitDwell: { value: Float32Array } = { value: new Float32Array(SKYRIVER_TRANSIT_MAX_ROUTES) };
  private readonly rotation = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly centre = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(0, 0, 1);
  private readonly beam: SkyriverMutableBeamRecord = { slot: 0, start: [0, 0, 0], axis: [0, 0, 1], colorLinear: [0, 0, 0], lengthM: 1, widthStartM: 1, widthEndM: 1, seed: 0, intensity: 0, softness: 1, fadeStart: 1 };

  constructor(layout: SkyriverCityLayout) {
    this.anchors = deriveLightFixtureAnchors(layout);
    const rows: FixturePart[] = [];
    const add = (slot: number, part: FixturePart['part'], offset: FixturePart['offset'], size: FixturePart['size'], moving: boolean) => rows.push({ slot, part, offset, size, moving, index: rows.length, vertexStart: rows.length * 36, vertexCount: 36 });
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
    const geometry = createArchitecturalDetailGeometry(rows.length * 36);
    const local = geometry.getAttribute('aDetailLocal');
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const slot = geometry.getAttribute('aDetailSlot');
    const lens = geometry.getAttribute('aDetailLens');
    const sourcePosition = this.unitBox.getAttribute('position');
    const sourceNormal = this.unitBox.getAttribute('normal');
    for (const row of rows) {
      for (let i = 0; i < row.vertexCount; i++) {
        const vertex = row.vertexStart + i;
        local.setXYZ(vertex, sourcePosition.getX(i), sourcePosition.getY(i), sourcePosition.getZ(i));
        position.setXYZ(vertex, sourcePosition.getX(i), sourcePosition.getY(i), sourcePosition.getZ(i));
        normal.setXYZ(vertex, sourceNormal.getX(i), sourceNormal.getY(i), sourceNormal.getZ(i));
        slot.setX(vertex, row.slot);
        lens.setX(vertex, row.part === 'lens' ? 1 : 0);
      }
    }
    position.setUsage(THREE.DynamicDrawUsage);
    normal.setUsage(THREE.DynamicDrawUsage);
    const material = new THREE.ShaderMaterial({
      name: 'skyriver.light-fixtures',
      uniforms: { ...this.uniforms, uDetailProjectionScale: this.projectionScale,
        uTransitOffset: this.transitOffsets, uTransitDwell: this.transitDwell, ...skyriverFogUniforms() },
      vertexShader: /* glsl */ `
attribute vec3 aDetailLocal;
attribute float aDetailKind;
attribute float aDetailSlot;
attribute float aDetailLens;
attribute vec3 aDetailColor;
attribute vec3 aDetailGlow;
attribute float aDetailStroke;
uniform float uDetailProjectionScale;
uniform vec4 uTransitOffset[${SKYRIVER_TRANSIT_MAX_ROUTES}];
uniform float uTransitDwell[${SKYRIVER_TRANSIT_MAX_ROUTES}];
varying float vDetailKind;
varying vec3 vDetailColor;
varying vec3 vDetailGlow;
varying float vDetailStrokePixels;
varying float vSlot;
varying float vLens;
varying vec3 vFixtureNormal;
varying vec3 vLocal;
#include <fog_pars_vertex>
void main() {
  vSlot = aDetailSlot;
  vLens = aDetailLens;
  vLocal = aDetailLocal;
  vDetailKind = aDetailKind;
  vDetailColor = aDetailColor;
  vDetailGlow = aDetailGlow;
  vFixtureNormal = normalize( normal );
  vec3 transformed = position;
  if ( aDetailKind == ${SKYRIVER_DETAIL_KIND.transit}.0 && aDetailSlot >= 0.0 ) {
    vec4 transitOffset = vec4( 0.0 );
    float transitDwell = 0.0;
    for ( int i = 0; i < ${SKYRIVER_TRANSIT_MAX_ROUTES}; i++ ) {
      if ( abs( aDetailSlot - float( i ) ) < 0.5 ) {
        transitOffset = uTransitOffset[i];
        transitDwell = uTransitDwell[i];
      }
    }
    transformed += transitOffset.xyz;
    vDetailGlow *= 0.85 + 0.15 * transitDwell;
    if ( abs( aDetailLens ) > 0.5 ) {
      float lampGain = max( aDetailGlow.r, max( aDetailGlow.g, aDetailGlow.b ) );
      vec3 lampColor = aDetailLens * transitOffset.w > 0.0
        ? vec3( 0.90, 0.70, 0.41 ) : vec3( 0.80, 0.018, 0.007 );
      vDetailGlow = lampColor * lampGain;
    }
  }
  vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
  vDetailStrokePixels = aDetailStroke * uDetailProjectionScale / max( -mvPosition.z, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uFixtureColor[5];
uniform float uFixturePower;
varying float vDetailKind;
varying vec3 vDetailColor;
varying vec3 vDetailGlow;
varying float vDetailStrokePixels;
varying float vSlot;
varying float vLens;
varying vec3 vFixtureNormal;
varying vec3 vLocal;
#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
void main() {
  if ( vDetailKind < 0.5 ) {
  vec3 source = vec3( 0.0 );
  for ( int i = 0; i < 5; i++ ) if ( abs( vSlot - float( i ) ) < 0.5 ) source = uFixtureColor[i];
  float metal = 0.008 + 0.018 * max( dot( normalize( vFixtureNormal ), normalize( vec3( 0.4, 1.0, 0.3 ) ) ), 0.0 );
  float grille = mix( 0.75, 1.0, step( 0.08, abs( fract( vLocal.x * 4.0 ) - 0.5 ) ) );
  float front = step( 0.49, vLocal.z );
  vec3 lens = source * ( uFixturePower * 2.0 ) * grille * mix( 0.06, 1.0, front );
  gl_FragColor = vec4( mix( vec3( metal ), lens, vLens ), 1.0 );
  } else {
    float surface = 0.22 + 0.78 * max( dot( normalize( vFixtureNormal ), normalize( vec3( 0.4, 1.0, 0.3 ) ) ), 0.0 );
    float glowFade = smoothstep( 0.75, 2.0, vDetailStrokePixels );
    gl_FragColor = vec4( vDetailColor * surface + vDetailGlow * glowFade, 1.0 );
  }
  ${SKYRIVER_OUTPUT_APPLY_GLSL}
  #include <fog_fragment>
}`,
      fog: true,
      depthTest: true,
      depthWrite: true,
    });
    applySkyriverFog(material);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'skyriver.light-fixtures';
    this.mesh.frustumCulled = false;

    skyriverDeclareStageRole(this.mesh, 'opaque');
    for (const a of this.anchors) {
      const parts = rows.filter(r => r.slot === a.slot);
      const foot = parts.find(r => r.part === 'foot')!;
      this.axis.copy(a.outward);
      this.rotation.setFromUnitVectors(this.forward, this.axis);
      this.centre.copy(a.root).addScaledVector(a.outward, 1.001);
      this.writeMatrix(foot.index, this.centre, foot.size);
      const support = parts.filter(r => r.part === 'support');
      this.writeStrut(support[0]!.index, a.root.clone().addScaledVector(a.outward, FIXTURE_RULES.stemOffsetM), a.stem);
      // The arm ends inside the rear housing. It stays clear of the lens aperture.
      this.writeStrut(support[1]!.index, a.stem, a.lens.clone().add(new THREE.Vector3(0, FIXTURE_RULES.armEndRiseM, 0)));
    }
  }

  private writeMatrix(index: number, centre: THREE.Vector3, size: readonly [number, number, number]): void {
    this.scale.set(...size);
    this.matrix.compose(centre, this.rotation, this.scale);
    this.packedMatrix.set(this.matrix.elements);
    this.matrix.fromArray(this.packedMatrix);
    this.normalMatrix.setFromMatrix4(this.matrix);
    const row = this.rows[index]!;
    const positions = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const local = this.unitBox.getAttribute('position');
    const normal = this.unitBox.getAttribute('normal');
    for (let i = 0; i < row.vertexCount; i++) {
      this.vertex.fromBufferAttribute(local, i).applyMatrix4(this.matrix);
      this.vertexNormal.fromBufferAttribute(normal, i).applyMatrix3(this.normalMatrix).normalize();
      positions.setXYZ(row.vertexStart + i, this.vertex.x, this.vertex.y, this.vertex.z);
      normals.setXYZ(row.vertexStart + i, this.vertexNormal.x, this.vertexNormal.y, this.vertexNormal.z);
    }
  }

  private writeStrut(index: number, start: THREE.Vector3, end: THREE.Vector3): void {
    this.axis.subVectors(end, start);
    const length = this.axis.length();
    this.rotation.setFromUnitVectors(this.forward, this.axis.normalize());
    this.centre.addVectors(start, end).multiplyScalar(.5);
    this.writeMatrix(index, this.centre, [3, 3, Math.max(length, .1)]);
  }

  /** The input becomes owned by this draw and is disposed after its vertices are copied. */
  takeDetailGeometry(geometry: THREE.BufferGeometry): void {
    this.mesh.geometry = takeArchitecturalDetailGeometry(this.mesh.geometry, geometry);
  }

  bindTransit(offsets: THREE.Vector4[], dwell: Float32Array): void {
    if (offsets.length !== SKYRIVER_TRANSIT_MAX_ROUTES || dwell.length !== SKYRIVER_TRANSIT_MAX_ROUTES) {
      throw new RangeError('SKYRIVER_TRANSIT_UNIFORM_COUNT');
    }
    this.transitOffsets.value = offsets;
    this.transitDwell.value = dwell;
  }

  setProjectionScale(value: number): void {
    if (!Number.isFinite(value) || value <= 0) throw new Error('SKYRIVER_DETAIL_PROJECTION_SCALE');
    this.projectionScale.value = value;
  }

  update(view: SkyriverBeamView): void {
    const positions = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    positions.clearUpdateRanges();
    normals.clearUpdateRanges();
    for (const anchor of this.anchors) {
      const b = view.read(anchor.slot, this.beam);
      this.uniforms.uFixtureOrigin.value[anchor.slot]!.set(...b.start, b.lengthM);
      this.uniforms.uFixtureAxis.value[anchor.slot]!.set(...b.axis, b.widthEndM * .5);
      this.uniforms.uFixtureColor.value[anchor.slot]!.set(...b.colorLinear);
      this.uniforms.uFixtureNearRadius.value[anchor.slot] = b.widthStartM * .5;
      this.axis.set(...b.axis).normalize();
      this.rotation.setFromUnitVectors(this.forward, this.axis);
      let firstVertex = -1;
      let endVertex = -1;
      for (const row of this.rows) {
        if (row.slot !== anchor.slot || !row.moving) continue;
        if (firstVertex < 0) firstVertex = endVertex = row.vertexStart;
        if (row.vertexStart !== endVertex) throw new TypeError('SKYRIVER_FIXTURE_MOVING_RANGE_NONCONTIGUOUS');
        endVertex += row.vertexCount;
        this.centre.set(...row.offset).applyQuaternion(this.rotation).add(anchor.lens);
        this.writeMatrix(row.index, this.centre, row.size);
      }
      if (firstVertex < 0) throw new TypeError('SKYRIVER_FIXTURE_MOVING_RANGE_EMPTY');
      positions.addUpdateRange(firstVertex * 3, (endVertex - firstVertex) * 3);
      normals.addUpdateRange(firstVertex * 3, (endVertex - firstVertex) * 3);
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.unitBox.dispose();
  }
}
