import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SignalFrame } from './cadence';
import { applySkyriverFog } from '../atmosphere';
import { skyriverDeclareStageRole, type SkyriverStageRole } from '../stageRoles';
import { signSignalStrength, signSignalRegion } from './marquee';

type SourceId = 'figure-rear-left' | 'figure-rear-right' | 'figure-front-left' | 'figure-front-right' | 'sign-left' | 'sign-center' | 'sign-right';
type Source = { id: SourceId; position: readonly [number, number, number]; target: readonly [number, number, number]; kind: 'figure' | 'sign'; length: number; size: number; supportY: number; headingRad?: number };
const SOURCES: readonly Source[] = [
  { id: 'figure-rear-left', position: [-10.5, 8.14, -1], target: [0, 29, 6], kind: 'figure', length: 13, size: 1, supportY: 8 },
  { id: 'figure-rear-right', position: [10.5, 8.14, -1], target: [0, 29, 6], kind: 'figure', length: 13, size: 1, supportY: 8 },
  { id: 'figure-front-left', position: [-10.5, 8.14, 11.5], target: [0, 32, 6], kind: 'figure', length: 14, size: 1, supportY: 8 },
  { id: 'figure-front-right', position: [10.5, 8.14, 11.5], target: [0, 32, 6], kind: 'figure', length: 14, size: 1, supportY: 8 },
  { id: 'sign-left', position: [-44, 22.7125, 4], target: [-43, 35.2, 11.7], kind: 'sign', length: 13.0, size: 1.5, supportY: 22.525 },
  { id: 'sign-center', position: [-38.5, 22.7125, 4], target: [-32.5, 35.2, 11.7], kind: 'sign', length: 14.0, size: 1.5, supportY: 22.525 },
  { id: 'sign-right', position: [-33, 22.7125, 4], target: [-19.5, 35.2, 11.7], kind: 'sign', length: 18.0, size: 1.5, supportY: 22.525 },
];

export interface ProjectorFloorFixture {
  readonly id: string;
  /** Floor contact in the projector group's local frame. */
  readonly position: readonly [number, number, number];
  readonly headingRad: number;
  readonly size: number;
}
export type ProjectorOptions = { targetTransforms?: Readonly<Record<'figure' | 'sign', THREE.Matrix4>> } & (
  { support?: 'stepped' | 'flat' } | { support: 'floor'; fixtures: readonly ProjectorFloorFixture[] }
);

export function createProjectors(fogDensity: number, options: ProjectorOptions = {}) {
  const supportedSources: readonly Source[] = options.support === 'floor' ? SOURCES.map(source => {
    const fixture = options.fixtures.find(row => row.id === source.id);
    if (options.fixtures.length !== SOURCES.length || !fixture || options.fixtures.filter(row => row.id === source.id).length !== 1) {
      throw new Error(`SKYRIVER_PROJECTOR_FLOOR_FIXTURE:${source.id}`);
    }
    const position: Source['position'] = [fixture.position[0], fixture.position[1] + .125 * fixture.size, fixture.position[2]];
    const target = new THREE.Vector3(...source.target);
    const distance = target.distanceTo(new THREE.Vector3(...position));
    const priorDistance = target.distanceTo(new THREE.Vector3(...source.position));
    return { ...source, position, size: fixture.size, supportY: fixture.position[1], headingRad: fixture.headingRad,
      length: source.length * distance / priorDistance };
  }) : options.support === 'flat' ? SOURCES.map(source => {
    if (source.kind === 'figure') return source;
    const position: Source['position'] = [source.position[0], source.position[1] - 14.525, source.position[2]];
    const target = new THREE.Vector3(...source.target);
    const priorDistance = target.distanceTo(new THREE.Vector3(...source.position));
    const distance = target.distanceTo(new THREE.Vector3(...position));
    return { ...source, position, supportY: 8, length: source.length * distance / priorDistance };
  }) : SOURCES;
  const targetTransforms = options.targetTransforms;
  const sources: readonly Source[] = targetTransforms ? supportedSources.map(source => {
    const position = new THREE.Vector3(...source.position), priorTarget = new THREE.Vector3(...source.target);
    const target = priorTarget.clone().applyMatrix4(targetTransforms[source.kind]);
    return { ...source, target: target.toArray(), length: source.length * position.distanceTo(target) / position.distanceTo(priorTarget) };
  }) : supportedSources;
  const group = new THREE.Group(); group.name = 'afterhours.projectorFixtures';
  const body: THREE.BufferGeometry[] = [], blue: THREE.BufferGeometry[] = [], amber: THREE.BufferGeometry[] = [], beams: THREE.BufferGeometry[] = [];
  const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  const fixturePositions = sources.map(source => ({
    id: source.id, kind: source.kind, position: source.position, target: source.target,
    size: source.size, supportY: source.supportY,
    footBottomY: source.position[1] - .125 * source.size,
    footprintCorners: [-1, 1].flatMap(x => [-1, 1].map(z => new THREE.Vector3(x * .95 * source.size, 0, z * source.size)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), source.headingRad ?? 0)
      .add(new THREE.Vector3(source.position[0], source.supportY, source.position[2])).toArray())),
    footprint: { minX: source.position[0] - .95 * source.size, maxX: source.position[0] + .95 * source.size, minZ: source.position[2] - source.size, maxZ: source.position[2] + source.size },
  }));
  function add(parts: THREE.BufferGeometry[], geometry: THREE.BufferGeometry, color: THREE.Color, transform: THREE.Matrix4) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.applyMatrix4(transform);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); parts.push(g);
  }
  function lens(parts: THREE.BufferGeometry[], geometry: THREE.BufferGeometry, color: THREE.Color, transform: THREE.Matrix4, index: number) {
    geometry.setAttribute('projectorSource', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(index), 1));
    add(parts, geometry, color, transform);
  }
  const up = new THREE.Vector3(0, 1, 0);
  const metal = new THREE.Color(0x34424b), dark = new THREE.Color(0x101d27), bronze = new THREE.Color(0x6b5039);
  let signIndex = 0;
  for (const source of sources) {
    const size = source.size, base = new THREE.Vector3(...source.position), aim = new THREE.Vector3(...source.target);
    const direction = aim.sub(base).normalize(), rotation = new THREE.Quaternion().setFromUnitVectors(up, direction);
    const center = base.clone().add(new THREE.Vector3(0, .7 * size, 0));
    const fixtureScale = new THREE.Vector3(size, size, size);
    const transform = (offset: number) => new THREE.Matrix4().compose(center.clone().addScaledVector(direction, offset * size), rotation, fixtureScale);
    add(body, new THREE.BoxGeometry(1.9 * size, .25 * size, 2.0 * size), dark, (source.headingRad === undefined ? new THREE.Matrix4().makeTranslation(base.x, base.y, base.z)
      : new THREE.Matrix4().makeRotationY(source.headingRad).setPosition(base)));
    for (const side of [-.68, .68]) add(body, new THREE.BoxGeometry(.24 * size, .95 * size, 1.3 * size), metal, (source.headingRad === undefined ? new THREE.Matrix4().makeTranslation(base.x + side * size, base.y + .5 * size, base.z)
      : new THREE.Matrix4().makeRotationY(source.headingRad).setPosition(base).multiply(new THREE.Matrix4().makeTranslation(side * size, .5 * size, 0))));
    add(body, new THREE.CylinderGeometry(.69, .82, .86, 12), metal, transform(0));
    add(body, new THREE.CylinderGeometry(.76, .69, .18, 12), bronze, transform(.49));
    add(body, new THREE.CylinderGeometry(.60, .60, .10, 12), dark, transform(.60));
    const isSign = source.kind === 'sign', index = isSign ? signIndex++ : -1;
    const lights = isSign ? amber : blue;
    const light = isSign ? new THREE.Color(2.5, .78, .12) : new THREE.Color(.045, .65, 2.5);
    lens(lights, new THREE.CylinderGeometry(.48, .48, .045, 16), light, transform(.665), index);
    lens(lights, new THREE.CylinderGeometry(.19, .19, .05, 12), light.clone().multiplyScalar(2.2), transform(.70), index);
    const cone = new THREE.CylinderGeometry(1.5 * size, .44 * size, source.length, 12, 1, true);
    const position = cone.getAttribute('position'), t = new Float32Array(position.count), kind = new Float32Array(position.count), sourceIndex = new Float32Array(position.count);
    for (let i = 0; i < position.count; i++) { t[i] = (position.getY(i) + source.length / 2) / source.length; kind[i] = isSign ? 1 : 0; sourceIndex[i] = index; }
    cone.setAttribute('beamT', new THREE.BufferAttribute(t, 1)); cone.setAttribute('sourceKind', new THREE.BufferAttribute(kind, 1)); cone.setAttribute('projectorSource', new THREE.BufferAttribute(sourceIndex, 1));
    const beamCenter = center.clone().addScaledVector(direction, .72 * size + source.length / 2);
    add(beams, cone, light, new THREE.Matrix4().compose(beamCenter, rotation, new THREE.Vector3(1, 1, 1)));
  }
  function batch(name: string, parts: THREE.BufferGeometry[], material: THREE.Material, role: SkyriverStageRole = 'transparent') {
    applySkyriverFog(material);
    const geometry = mergeGeometries(parts, false); parts.forEach(g => g.dispose());
    if (!geometry) throw new Error('Projector geometry could not merge.');
    geometry.computeBoundingSphere(); const mesh = new THREE.Mesh(geometry, material); mesh.name = name; skyriverDeclareStageRole(mesh, role); group.add(mesh); geometries.push(geometry); materials.push(material); return mesh;
  }
  const housings = batch('projectors.housings', body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .47, metalness: .48 }), 'opaque');
  const figureLenses = batch('projectors.figureLenses', blue, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const signalUniforms = { uSignAmount: { value: 0 }, uSignRegion: { value: 0 } };
  const signMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  signMaterial.onBeforeCompile = shader => {
    function inject(source: string, anchor: string, replacement: string): string {
      if (!source.includes(anchor)) throw new Error(`Sign projector shader anchor is missing: ${anchor}`);
      return source.replace(anchor, replacement);
    }
    Object.assign(shader.uniforms, signalUniforms);
    shader.vertexShader = inject(shader.vertexShader, '#include <common>', '#include <common>\nattribute float projectorSource;varying float vProjectorSource;');
    shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvProjectorSource=projectorSource;');
    shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', '#include <common>\nuniform float uSignAmount;uniform float uSignRegion;varying float vProjectorSource;');
    shader.fragmentShader = inject(shader.fragmentShader, '#include <opaque_fragment>', 'float selected=1.0-step(.1,abs(vProjectorSource-uSignRegion));outgoingLight*=1.0-uSignAmount*(.035+.285*selected);\n#include <opaque_fragment>');
  };
  signMaterial.customProgramCacheKey = () => 'afterhours.signProjectorSignal.v1';
  const signLenses = batch('projectors.signLenses', amber, signMaterial);
  const beamMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: true,
    uniforms: { uFigure: { value: 1 }, fogDensity: { value: fogDensity }, ...signalUniforms },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float beamT;
      attribute float sourceKind;
      attribute float projectorSource;
      attribute vec3 color;
      varying float vT;
      varying float vKind;
      varying float vSource;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vEye;
      void main() {
        vT = beamT; vKind = sourceKind; vSource = projectorSource; vColor = color;
        vec4 eye = modelViewMatrix * vec4(position, 1.0);
        vEye = -eye.xyz;
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * eye;
        #ifdef USE_FOG
          vFogDepth = -eye.z;
          vSkyFogHeight = (modelMatrix * vec4(position, 1.0)).y;
        #endif
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uFigure;
      uniform float uSignAmount;
      uniform float uSignRegion;
      varying float vT;
      varying float vKind;
      varying float vSource;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vEye;
      void main() {
        float edge = pow(abs(dot(normalize(vNormal), normalize(vEye))), 2.0);
        float selected = 1.0 - step(.1, abs(vSource - uSignRegion));
        float signGain = 1.0 - uSignAmount * (.035 + .285 * selected);
        float alpha = .12 * edge * pow(1.0 - vT, 1.7) * smoothstep(0.0, .04, vT) * mix(uFigure, signGain, vKind);
        #ifdef USE_FOG
          alpha *= 1.0 - skyriverFogFactor();
        #endif
        gl_FragColor = vec4(vColor * .55, alpha);
      }`,
  });
  const beamMesh = batch('projectors.beams', beams, beamMaterial); beamMesh.renderOrder = 1;
  let triangles = 0; for (const geometry of geometries) triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
  let amount = 0, region = 0;
  const signLensGains = [1, 1, 1];
  const metrics = { sources: sources.length, figureSources: 4, signSources: signIndex, draws: 4, triangles, fixturePositions };
  group.userData.metrics = metrics;
  return {
    group, metrics, housings,
    update(frame: SignalFrame) {
      amount = signSignalStrength(frame); region = signSignalRegion(frame);
      signalUniforms.uSignAmount.value = amount; signalUniforms.uSignRegion.value = region;
      for (let i = 0; i < signLensGains.length; i++) signLensGains[i] = 1 - amount * (i === region ? .32 : .035);
    },
    read() { return { figureLenses: figureLenses.visible, signLenses: signLenses.visible, beams: beamMesh.visible, signSources: signIndex, signSignal: 1 - .32 * amount, signSignalStrength: amount, signSignalSource: region, signLensGains, fixturePositions }; },
    setPresentation(figureVisible: boolean, mist: boolean) { figureLenses.visible = figureVisible; beamMaterial.uniforms.uFigure!.value = figureVisible ? 1 : 0; beamMesh.visible = mist; },
    dispose() { group.removeFromParent(); geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); },
  };
}
