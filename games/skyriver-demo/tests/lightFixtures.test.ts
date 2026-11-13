import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SkyriverAtmosphere, skyriverBeamRecord } from '../src/render/atmosphere';
import { SkyriverDepthSnapshot } from '../src/render/depthFade';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { presentCityLayout } from '../src/render/presentationLayout';
import type { SkyriverQualitySettings, SkyriverQualityTier } from '../src/render/scene';
import { deriveCityLayout } from '../src/sim/derive';
import { createArchitecturalDetailGeometry } from '../src/render/architecturalDetails';
import { SkyriverLightFixtures } from '../src/render/lightFixtures';
import { deriveCityAttachmentFamily, deriveCityTerraceFamily, SKYRIVER_COMPONENT_TRIM } from '../src/world/cityGeometry';

function atmosphereScene(seed = 424242) {
  // This renderer boundary supplies depth uniforms. It does not claim GPU output.
  const renderer = { capabilities: { isWebGL2: false }, getContext: () => ({}) } as unknown as THREE.WebGLRenderer;
  const depthFade = new SkyriverDepthSnapshot(renderer, []);
  const quality: SkyriverQualitySettings = { tier: 'low' as SkyriverQualityTier.Low, cars: 600, godRays: false, rainStreaks: false, dpr: 1, bloom: 'off', interiors: 'off' };
  const layout = presentCityLayout(deriveCityLayout(seed));
  const atmosphere = new SkyriverAtmosphere({ layout, quality, depthFade, colourSwitch: new SkyriverDistrictColourSwitch(true) });
  return { atmosphere, depthFade, quality, layout };
}

type FixtureMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

function fixtureBatch(atmosphere: SkyriverAtmosphere): FixtureMesh {
  const batch = atmosphere.group.getObjectByName('skyriver.light-fixtures');
  expect(atmosphere.beamView().searchlightCount, 'live searchlight population').toBeGreaterThanOrEqual(5);
  expect(batch, 'real fixture batch').toBeInstanceOf(THREE.Mesh);
  expect(batch).not.toBeInstanceOf(THREE.InstancedMesh);
  if (!(batch instanceof THREE.Mesh) || !(batch.material instanceof THREE.ShaderMaterial)) {
    throw new Error('LIGHT_FIXTURE_BATCH_MISSING');
  }
  return batch as FixtureMesh;
}

/** Reconstruct a box from the actual vertex data, without a stored transform. */
function uploadedBox(mesh: FixtureMesh, start: number, count: number): THREE.Matrix4 {
  const local = mesh.geometry.getAttribute('aDetailLocal');
  const position = mesh.geometry.getAttribute('position');
  const corner = (x: number, y: number, z: number): THREE.Vector3 => {
    for (let i = start; i < start + count; i++) {
      if (local.getX(i) === x && local.getY(i) === y && local.getZ(i) === z) {
        return new THREE.Vector3().fromBufferAttribute(position, i);
      }
    }
    throw new Error('LIGHT_FIXTURE_CORNER_MISSING');
  };
  const base = corner(-0.5, -0.5, -0.5);
  const x = corner(0.5, -0.5, -0.5).sub(base);
  const y = corner(-0.5, 0.5, -0.5).sub(base);
  const z = corner(-0.5, -0.5, 0.5).sub(base);
  const centre = base.clone().addScaledVector(x, 0.5).addScaledVector(y, 0.5).addScaledVector(z, 0.5);
  const matrix = new THREE.Matrix4().makeBasis(x, y, z).setPosition(centre);
  for (let i = start; i < start + count; i++) {
    const predicted = new THREE.Vector3().fromBufferAttribute(local, i).applyMatrix4(matrix);
    expect(predicted.distanceTo(new THREE.Vector3().fromBufferAttribute(position, i)), 'actual part remains one affine box').toBeLessThanOrEqual(0.002);
  }
  return matrix.premultiply(mesh.matrixWorld);
}

function uploadedPart(atmosphere: SkyriverAtmosphere, mesh: FixtureMesh, slot: number, part: 'lens' | 'housing' | 'foot'): THREE.Matrix4 {
  const rows = atmosphere.fixtures.rows.filter(row => row.slot === slot && row.part === part);
  expect(rows.length, 'uploaded part population').toBeGreaterThanOrEqual(1);
  if (!rows[0]) throw new Error('LIGHT_FIXTURE_PART_MISSING');
  return uploadedBox(mesh, rows[0].vertexStart, rows[0].vertexCount);
}

function boxSize(matrix: THREE.Matrix4): THREE.Vector3 {
  return new THREE.Vector3(new THREE.Vector3().setFromMatrixColumn(matrix, 0).length(),
    new THREE.Vector3().setFromMatrixColumn(matrix, 1).length(),
    new THREE.Vector3().setFromMatrixColumn(matrix, 2).length());
}

function pointOutsideBoxM(point: THREE.Vector3, matrix: THREE.Matrix4): number {
  const local = point.clone().applyMatrix4(matrix.clone().invert());
  const size = boxSize(matrix);
  return Math.max(0, (Math.abs(local.x) - 0.5) * size.x,
    (Math.abs(local.y) - 0.5) * size.y, (Math.abs(local.z) - 0.5) * size.z);
}

function boxPenetrationDepthM(first: THREE.Matrix4, second: THREE.Matrix4): number {
  const edges = (matrix: THREE.Matrix4) => [0, 1, 2].map(column => new THREE.Vector3().setFromMatrixColumn(matrix, column));
  const corners = (matrix: THREE.Matrix4) => [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => new THREE.Vector3(x, y, z).applyMatrix4(matrix))));
  const firstEdges = edges(first), secondEdges = edges(second);
  const firstCorners = corners(first), secondCorners = corners(second);
  const faceNormals = (columns: THREE.Vector3[]) => [columns[0]!.clone().cross(columns[1]!), columns[1]!.clone().cross(columns[2]!), columns[2]!.clone().cross(columns[0]!)];
  const axes = [...faceNormals(firstEdges), ...faceNormals(secondEdges), ...firstEdges.flatMap(a => secondEdges.map(b => a.clone().cross(b)))];
  let penetrationM = Infinity;
  for (const axis of axes) {
    if (axis.lengthSq() < 1e-16) continue;
    axis.normalize();
    const firstProjection = firstCorners.map(corner => corner.dot(axis));
    const secondProjection = secondCorners.map(corner => corner.dot(axis));
    const overlapM = Math.min(Math.max(...firstProjection), Math.max(...secondProjection)) - Math.max(Math.min(...firstProjection), Math.min(...secondProjection));
    if (overlapM <= 0) return 0;
    penetrationM = Math.min(penetrationM, overlapM);
  }
  return penetrationM;
}

function updateAt(scene: ReturnType<typeof atmosphereScene>, time: number, camera: THREE.PerspectiveCamera) {
  scene.atmosphere.update({ tick: time * 30, alpha: 0, time, dt: 1 / 30, projection: null, routeV: 0, camera, quality: scene.quality });
  scene.atmosphere.group.updateMatrixWorld(true);
}

describe('volumetric light fixtures', () => {
  it('uploads a visible fixture batch for every live searchlight', () => {
    const { atmosphere, depthFade } = atmosphereScene();
    try {
      const batch = fixtureBatch(atmosphere);
      expect(atmosphere.fixtures.anchors.length, 'grounded fixture population').toBeGreaterThanOrEqual(5);
      expect(atmosphere.fixtures.anchors.map(anchor => anchor.type).sort()).toEqual(['gantry', 'mast', 'mast', 'wall', 'wall']);
      expect(atmosphere.fixtures.rows.length, 'exact fixture part baseline').toBe(45);
      expect(atmosphere.fixtures.rows.filter(row => row.moving)).toHaveLength(30);
      expect(atmosphere.fixtures.uniforms.uFixtureNearRadius.value.length, 'exact fixture near-radius uniform allocation').toBe(5);
      expect(batch.geometry.getAttribute('position').count, 'expanded fixture vertex count').toBe(1620);
      expect(batch.geometry.getAttribute('position').array.length).toBe(4860);
      expect(batch.geometry.index).toBeNull();
      expect(batch.geometry.groups).toEqual([]);
      expect(Object.keys(batch.geometry.attributes).sort()).toEqual([
        'position', 'normal', 'aDetailLocal', 'aDetailKind', 'aDetailSlot', 'aDetailLens', 'aDetailColor', 'aDetailGlow', 'aDetailStroke',
      ].sort());
      for (const row of atmosphere.fixtures.rows) {
        expect(row.vertexStart).toBe(row.index * 36);
        expect(row.vertexCount).toBe(36);
        for (let i = row.vertexStart; i < row.vertexStart + row.vertexCount; i++) {
          expect(batch.geometry.getAttribute('aDetailKind').getX(i)).toBe(0);
          expect(batch.geometry.getAttribute('aDetailSlot').getX(i)).toBe(row.slot);
          expect(batch.geometry.getAttribute('aDetailLens').getX(i)).toBe(row.part === 'lens' ? 1 : 0);
        }
      }
      expect(batch.visible).toBe(true);
      expect(batch).toBe(atmosphere.fixtures.mesh);
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it('keeps every uploaded lens and housing aligned with its live beam at four simulation times', () => {
    const scene = atmosphereScene();
    const { atmosphere, depthFade } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      const view = atmosphere.beamView();
      const beam = skyriverBeamRecord();
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      expect(atmosphere.fixtures.anchors.length, 'coherent fixture population').toBeGreaterThanOrEqual(5);
      let samples = 0, maximumOriginErrorM = 0, maximumAimErrorDegrees = 0;
      for (const time of [0, 7, 23, 46]) {
        updateAt(scene, time, camera);
        for (let slot = 0; slot < view.searchlightCount; slot += 1) {
          view.read(slot, beam);
          const origin = new THREE.Vector3(...beam.start);
          const axis = new THREE.Vector3(...beam.axis).normalize();
          const lens = uploadedPart(atmosphere, mesh, slot, 'lens');
          const housing = uploadedPart(atmosphere, mesh, slot, 'housing');
          const lensSize = boxSize(lens);
          const centre = new THREE.Vector3().setFromMatrixPosition(lens);
          const aim = new THREE.Vector3().setFromMatrixColumn(housing, 2).normalize();
          const lensAim = new THREE.Vector3().setFromMatrixColumn(lens, 2).normalize();
          samples += 1;
          maximumOriginErrorM = Math.max(maximumOriginErrorM, origin.distanceTo(centre));
          maximumAimErrorDegrees = Math.max(maximumAimErrorDegrees, THREE.MathUtils.radToDeg(axis.angleTo(aim)), THREE.MathUtils.radToDeg(axis.angleTo(lensAim)));
          expect(origin.distanceTo(centre), `slot ${slot} time ${time}: lens centre in metres`).toBeLessThanOrEqual(0.002);
          expect(THREE.MathUtils.radToDeg(axis.angleTo(aim)), `slot ${slot} time ${time}: housing angle in degrees`).toBeLessThanOrEqual(0.05);
          expect(THREE.MathUtils.radToDeg(axis.angleTo(lensAim)), `slot ${slot} time ${time}: lens angle in degrees`).toBeLessThanOrEqual(0.05);
          expect(beam.widthStartM, `slot ${slot}: beam aperture population`).toBeGreaterThanOrEqual(10);
          expect(atmosphere.fixtures.uniforms.uFixtureNearRadius.value[slot], `slot ${slot}: actual surface pool near radius`).toBe(beam.widthStartM * 0.5);
          expect(beam.widthStartM, `slot ${slot}: lens width`).toBeLessThanOrEqual(lensSize.x + 0.002);
          expect(beam.widthStartM, `slot ${slot}: lens height`).toBeLessThanOrEqual(lensSize.y + 0.002);
        }
      }
      expect(samples, 'uploaded beam and fixture samples').toBeGreaterThanOrEqual(20);
      if (process.env.FIXTURE_METRICS === '1') console.info(JSON.stringify({ samples, maximumOriginErrorM, maximumAimErrorDegrees }));
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it('keeps mount supports clear of the first twenty metres of every live beam', () => {
    const scene = atmosphereScene();
    const { atmosphere, depthFade } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      const view = atmosphere.beamView();
      const beam = skyriverBeamRecord();
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      const unitBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
      let samples = 0;
      for (const time of [0, 7, 23, 46]) {
        updateAt(scene, time, camera);
        for (let slot = 0; slot < view.searchlightCount; slot += 1) {
          view.read(slot, beam);
          const origin = new THREE.Vector3(...beam.start);
          const ray = new THREE.Ray(origin, new THREE.Vector3(...beam.axis).normalize());
          const supports = atmosphere.fixtures.rows.filter(row => row.slot === slot && (row.part === 'support' || row.part === 'foot'));
          expect(supports.length, 'uploaded mount obstruction population').toBeGreaterThanOrEqual(3);
          samples += 1;
          for (const row of supports) {
            const matrix = uploadedBox(mesh, row.vertexStart, row.vertexCount);
            const localRay = ray.clone().applyMatrix4(matrix.clone().invert());
            const hit = localRay.intersectBox(unitBox, new THREE.Vector3());
            if (hit === null) continue;
            const hitDistanceM = hit.applyMatrix4(matrix).distanceTo(origin);
            expect(hitDistanceM, `slot ${slot} time ${time} ${row.part}: beam centreline clearance`).toBeGreaterThan(20);
          }
        }
      }
      expect(samples, 'live beam mount clearance samples').toBeGreaterThanOrEqual(20);
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it('uses the same source power for the lens and all live beam records', () => {
    const scene = atmosphereScene();
    const { atmosphere, depthFade } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      if (!(mesh.material instanceof THREE.ShaderMaterial)) throw new Error('LIGHT_FIXTURE_SHADER_MISSING');
      const material = mesh.material;
      const beam = skyriverBeamRecord();
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      expect(atmosphere.fixtures.anchors.length, 'powered fixture population').toBeGreaterThanOrEqual(5);
      expect(atmosphere.fixtures.power.value, 'initial lens power').toBe(1.5);
      for (const power of [1.5, 0.75, 0, 1.5]) {
        atmosphere.fixtures.power.value = power;
        updateAt(scene, 7, camera);
        expect(material.uniforms.uFixturePower!.value, 'actual bound lens power').toBe(power);
        for (let slot = 0; slot < atmosphere.beamView().searchlightCount; slot += 1) {
          atmosphere.beamView().read(slot, beam);
          expect(beam.intensity, `slot ${slot}: source power ${power}`).toBeCloseTo(power / 200, 7);
          if (power === 1.5) expect(beam.intensity, 'positive live beam intensity').toBeGreaterThanOrEqual(0.0074);
        }
      }
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it('keeps front lens emission above full bloom pickup before fog', () => {
    const scene = atmosphereScene();
    const { atmosphere, depthFade } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      if (!(mesh.material instanceof THREE.ShaderMaterial)) throw new Error('LIGHT_FIXTURE_SHADER_MISSING');
      const material = mesh.material;
      const emission = /vec3\s+lens\s*=\s*source\s*\*\s*(?:\(\s*uFixturePower\s*\*\s*([0-9.]+)\s*\)|uFixturePower)\s*\*\s*grille\s*\*\s*mix\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*front\s*\)\s*;/.exec(material.fragmentShader);
      const grille = /float\s+grille\s*=\s*mix\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,/.exec(material.fragmentShader);
      if (!emission || !grille) throw new Error('LIGHT_FIXTURE_EMISSION_EXPRESSION_CHANGED');
      const gain = Number(emission[1] ?? 1);
      const frontScale = Number(emission[3]);
      const minimumGrille = Math.min(Number(grille[1]), Number(grille[2]));
      expect(atmosphere.fixtures.anchors.length, 'bloom lens population').toBeGreaterThanOrEqual(5);
      expect(material.fragmentShader).toContain('float front = step( 0.49, vLocal.z );');
      expect(material.fragmentShader).toContain('mix( vec3( metal ), lens, vLens )');
      expect(material.vertexShader).toContain('vLens = aDetailLens;');
      expect(material.uniforms.uFixtureColor).toBe(atmosphere.fixtures.uniforms.uFixtureColor);
      expect(material.uniforms.uFixturePower).toBe(atmosphere.fixtures.power);
      const weights = new THREE.Vector3();
      THREE.ColorManagement.getLuminanceCoefficients(weights);
      const luminances: number[] = [];
      const slotAttribute = mesh.geometry.getAttribute('aDetailSlot');
      const lensAttribute = mesh.geometry.getAttribute('aDetailLens');
      for (const anchor of atmosphere.fixtures.anchors) {
        const row = atmosphere.fixtures.rows.find(part => part.slot === anchor.slot && part.part === 'lens');
        if (!row) throw new Error('LIGHT_FIXTURE_LENS_MISSING');
        expect(lensAttribute.getX(row.vertexStart), 'uploaded emissive lens flag').toBe(1);
        expect(slotAttribute.getX(row.vertexStart)).toBe(anchor.slot);
        const source = atmosphere.fixtures.uniforms.uFixtureColor.value[anchor.slot]!;
        luminances.push(source.dot(weights) * atmosphere.fixtures.power.value * gain * minimumGrille * frontScale);
      }
      const minimumFrontLuminance = Math.min(...luminances);
      // This checks source radiance before fog. The GPU capture checks the drawn halo.
      expect(minimumFrontLuminance, 'front grille radiance exceeds threshold 1.2 plus pickup width 0.2').toBeGreaterThan(1.4);
      atmosphere.fixtures.power.value = 0;
      updateAt(scene, 0, new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000));
      expect(material.uniforms.uFixturePower!.value, 'zero bound lens power').toBe(0);
      for (const source of atmosphere.fixtures.uniforms.uFixtureColor.value) {
        expect(source.dot(weights) * atmosphere.fixtures.power.value * gain * minimumGrille * frontScale, 'zero lens emission before fog').toBe(0);
      }
      if (process.env.FIXTURE_METRICS === '1') console.info(JSON.stringify({ minimumFrontLuminance, gain, minimumGrille, fullBloomPickup: 1.4, zeroPowerEmission: 0 }));
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it('shows at least one uploaded lens in the fixed initial pilot camera', () => {
    const scene = atmosphereScene();
    const { atmosphere, depthFade } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      const camera = new THREE.PerspectiveCamera(66.71270559066896, 16 / 9, 1, 14000);
      camera.position.set(87.9405787352, 1363.4105192882016, -2.163218042709115);
      camera.quaternion.set(0.06772231286848455, 0.9844332210342053, -0.056656076642713646, -0.15197042687120918);
      camera.updateMatrixWorld(true);
      updateAt(scene, 0, camera);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const unitBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
      let visible = 0;
      for (const anchor of atmosphere.fixtures.anchors) {
        const lens = uploadedPart(atmosphere, mesh, anchor.slot, 'lens');
        const centre = new THREE.Vector3().setFromMatrixPosition(lens);
        if (!frustum.containsPoint(centre)) continue;
        const projectedCorners = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => new THREE.Vector3(x, y, z).applyMatrix4(lens).project(camera))));
        const widthPixels = (Math.max(...projectedCorners.map(point => point.x)) - Math.min(...projectedCorners.map(point => point.x))) * 900 * camera.aspect * 0.5;
        const heightPixels = (Math.max(...projectedCorners.map(point => point.y)) - Math.min(...projectedCorners.map(point => point.y))) * 900 * 0.5;
        if (Math.max(widthPixels, heightPixels) < 3) continue;
        const distanceM = centre.distanceTo(camera.position);
        const ray = new THREE.Ray(camera.position.clone(), centre.clone().sub(camera.position).normalize());
        let occluded = false;
        for (const solid of scene.layout.boxes) {
          const matrix = new THREE.Matrix4().fromArray(solid.matrix);
          const localRay = ray.clone().applyMatrix4(matrix.clone().invert());
          const hit = localRay.intersectBox(unitBox, new THREE.Vector3());
          if (hit !== null && hit.applyMatrix4(matrix).distanceTo(camera.position) < distanceM - 20) {
            occluded = true;
            break;
          }
        }
        if (!occluded) visible += 1;
      }
      expect(visible, 'resolved unoccluded fixture lenses in the initial pilot field of view').toBeGreaterThanOrEqual(1);
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it('shows at least one resolved lens in the close fixture inspection camera', () => {
    const scene = atmosphereScene();
    const { atmosphere, depthFade } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      const beam = skyriverBeamRecord();
      atmosphere.beamView().read(0, beam);
      const centre = new THREE.Vector3(...beam.start);
      const axis = new THREE.Vector3(...beam.axis).normalize();
      // The close camera is 180 m down the beam. It faces the emitting lens.
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      camera.position.copy(centre).addScaledVector(axis, 180);
      camera.lookAt(centre);
      camera.updateMatrixWorld(true);
      updateAt(scene, 0, camera);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      let visible = 0;
      for (const anchor of atmosphere.fixtures.anchors) {
        const lens = uploadedPart(atmosphere, mesh, anchor.slot, 'lens');
        const point = new THREE.Vector3().setFromMatrixPosition(lens);
        const width = boxSize(lens).x;
        const distance = point.distanceTo(camera.position);
        const pixels = width / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * distance) * 900;
        if (frustum.containsPoint(point) && pixels >= 2) visible += 1;
      }
      expect(visible, 'resolved fixture lenses in the close camera').toBeGreaterThanOrEqual(1);
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });

  it.each([424242, 0, 4294967295])('preserves all five original fixture placements after structural additions at seed %i', seed => {
    const layout = presentCityLayout(deriveCityLayout(seed));
    const attachments = deriveCityAttachmentFamily(layout);
    const terraces = deriveCityTerraceFamily(layout);
    const originalBoxes = Object.freeze(layout.boxes.filter(solid => solid.sourceKind !== SKYRIVER_COMPONENT_TRIM
      || solid.sourceIndex < attachments.sourceStart));
    const addedBoxes = layout.boxes.filter(solid => solid.sourceKind === SKYRIVER_COMPONENT_TRIM
      && solid.sourceIndex >= attachments.sourceStart);
    expect(originalBoxes.length, 'complete original physical population').toBeGreaterThan(22000);
    expect(attachments.parts.length, 'real structural addition population').toBeGreaterThan(0);
    expect(addedBoxes.map(solid => solid.sourceIndex)).toEqual([
      ...attachments.parts.map(part => part.sourceIndex),
      ...terraces.parts.map(part => part.sourceIndex),
    ]);
    expect(originalBoxes.length + addedBoxes.length).toBe(layout.boxes.length);
    let original: SkyriverLightFixtures | undefined;
    let complete: SkyriverLightFixtures | undefined;
    try {
      original = new SkyriverLightFixtures({ ...layout, boxes: originalBoxes });
      complete = new SkyriverLightFixtures(layout);
      expect(original.anchors.map(anchor => anchor.slot), 'all original fixture slots').toEqual([0, 1, 2, 3, 4]);
      expect(complete.anchors.map(anchor => anchor.slot), 'all current fixture slots').toEqual([0, 1, 2, 3, 4]);
      for (const expected of original.anchors) {
        const actual = complete.anchors[expected.slot]!;
        const label = `seed ${seed}, slot ${expected.slot}`;
        expect(actual.supportId, `${label}: original support`).toBe(expected.supportId);
        expect(actual.root.toArray(), `${label}: original root`).toEqual(expected.root.toArray());
        expect(actual.lens.toArray(), `${label}: original lens`).toEqual(expected.lens.toArray());
        expect(actual, `${label}: complete original anchor`).toEqual(expected);
      }
    } finally { complete?.dispose(); original?.dispose(); }
  }, 180000);

  it.each([424242, 0, 4294967295])('attaches every mount to a real sealed support at seed %i', seed => {
    const scene = atmosphereScene(seed);
    const { atmosphere, depthFade, layout } = scene;
    try {
      const mesh = fixtureBatch(atmosphere);
      atmosphere.group.updateMatrixWorld(true);
      expect(atmosphere.fixtures.anchors.length, 'attached fixture population').toBeGreaterThanOrEqual(5);
      const penetrations: { slot: number; part: string; solidId: number; depthM: number }[] = [];
      for (const anchor of atmosphere.fixtures.anchors) {
        const solid = layout.boxes.find(box => box.id === anchor.supportId);
        if (!solid) throw new Error('LIGHT_FIXTURE_SUPPORT_MISSING');
        const support = new THREE.Matrix4().fromArray(solid.matrix);
        const local = anchor.root.clone().applyMatrix4(support.clone().invert());
        const size = boxSize(support);
        expect(pointOutsideBoxM(anchor.root, support), `slot ${anchor.slot}: support contact`).toBeLessThanOrEqual(0.002);
        const faceGap = anchor.type === 'mast' ? Math.abs(local.y - 0.5) * size.y
          : anchor.type === 'gantry' ? Math.abs(local.y + 0.5) * size.y
          : Math.min(Math.abs(Math.abs(local.x) - 0.5) * size.x, Math.abs(Math.abs(local.z) - 0.5) * size.z);
        expect(faceGap, `slot ${anchor.slot}: correct mount face`).toBeLessThanOrEqual(0.002);
        if (anchor.type === 'wall') {
          expect(Math.abs(anchor.root.y - solid.maxY), `slot ${anchor.slot}: wall root on host top edge`).toBeLessThanOrEqual(0.002);
          const foot = uploadedPart(atmosphere, mesh, anchor.slot, 'foot');
          const endpoints = [-0.5, 0.5].map(x => new THREE.Vector3(x, 0, -0.5).applyMatrix4(foot));
          expect(endpoints[0]!.distanceTo(endpoints[1]!), 'finite wall ledge contact span in metres').toBeGreaterThanOrEqual(3.9);
          for (const endpoint of endpoints) {
            expect(pointOutsideBoxM(endpoint, support), `slot ${anchor.slot}: finite host edge contains foot endpoint`).toBeLessThanOrEqual(0.002);
            expect(Math.abs(endpoint.y - solid.maxY), `slot ${anchor.slot}: foot endpoint on host top edge`).toBeLessThanOrEqual(0.002);
          }
        }
        for (const row of atmosphere.fixtures.rows.filter(part => part.slot === anchor.slot)) {
          const part = uploadedBox(mesh, row.vertexStart, row.vertexCount);
          expect(boxPenetrationDepthM(part, support), `slot ${anchor.slot} ${row.part}: host penetration`).toBe(0);
          const corners = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => new THREE.Vector3(x, y, z).applyMatrix4(part))));
          const bounds = new THREE.Box3().setFromPoints(corners);
          for (const candidate of layout.boxes) {
            if (bounds.max.x <= candidate.minX || bounds.min.x >= candidate.maxX
              || bounds.max.y <= candidate.minY || bounds.min.y >= candidate.maxY
              || bounds.max.z <= candidate.minZ || bounds.min.z >= candidate.maxZ) continue;
            const depthM = boxPenetrationDepthM(part, new THREE.Matrix4().fromArray(candidate.matrix));
            if (depthM > 0) penetrations.push({ slot: anchor.slot, part: row.part, solidId: candidate.id, depthM });
          }
        }
        expect(pointOutsideBoxM(anchor.root, uploadedPart(atmosphere, mesh, anchor.slot, 'foot')),
          `slot ${anchor.slot}: uploaded foot reaches support`).toBeLessThanOrEqual(0.002);
      }
      expect(penetrations, 'fixture parts have no positive penetration into any sealed solid').toEqual([]);
    } finally { atmosphere.dispose(); depthFade.dispose(); }
  });
});


type RealFixtureRow = SkyriverLightFixtures['rows'][number];

/** Copy real parts into a dense prefix. Keep their actual slot identities. */
function repackRealFixtures(
  fixtures: SkyriverLightFixtures,
  storageSlots: readonly number[],
  anchorSlots: readonly number[],
  splitMovingSlot?: number,
) {
  const source = fixtures.mesh.geometry;
  const anchors = fixtures.anchors;
  const originalRows = fixtures.rows;
  const ordered = storageSlots.flatMap(slot => {
    const group = originalRows.filter(row => row.slot === slot);
    if (slot !== splitMovingSlot) return group;
    const moving = group.filter(row => row.moving), fixed = group.filter(row => !row.moving);
    return [moving[0]!, moving[1]!, fixed[0]!, ...moving.slice(2), ...fixed.slice(1)];
  });
  const tail = originalRows.find(row => !storageSlots.includes(row.slot) && row.part === 'foot')!;
  const prefixVertices = ordered.reduce((sum, row) => sum + row.vertexCount, 0);
  const geometry = createArchitecturalDetailGeometry(prefixVertices + tail.vertexCount);
  const copyPart = (row: RealFixtureRow, vertexStart: number) => {
    for (const [name, attribute] of Object.entries(source.attributes)) {
      if (!(attribute instanceof THREE.BufferAttribute)) throw new Error('REAL_FIXTURE_ATTRIBUTE_REQUIRED');
      const target = geometry.getAttribute(name) as THREE.BufferAttribute;
      target.setUsage(attribute.usage);
      target.array.set(attribute.array.subarray(row.vertexStart * attribute.itemSize,
        (row.vertexStart + row.vertexCount) * attribute.itemSize), vertexStart * attribute.itemSize);
    }
  };
  let vertexStart = 0;
  const mapping = ordered.map((original, index) => {
    const row = { ...original, index, vertexStart };
    copyPart(original, vertexStart);
    vertexStart += original.vertexCount;
    return { original, row };
  });
  copyPart(tail, prefixVertices);
  fixtures.mesh.geometry = geometry;
  source.dispose();
  Object.defineProperties(fixtures, {
    rows: { value: Object.freeze(mapping.map(item => item.row)) },
    anchors: { value: Object.freeze(anchorSlots.map(slot => anchors.find(anchor => anchor.slot === slot)!)) },
  });
  return { mapping, prefixVertices };
}

describe('shared opaque fixture and static detail geometry', () => {
  it('transfers static vertices and updates only moving fixture ranges', () => {
    const scene = atmosphereScene();
    try {
      const mesh = fixtureBatch(scene.atmosphere);
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      updateAt(scene, 0, camera);
      const firstGeometry = mesh.geometry;
      const original = new Float32Array(mesh.geometry.getAttribute('position').array);
      const detail = createArchitecturalDetailGeometry(3);
      detail.getAttribute('position').setXYZ(0, 10, 20, 30);
      detail.getAttribute('position').setXYZ(1, 11, 20, 30);
      detail.getAttribute('position').setXYZ(2, 10, 21, 30);
      for (let vertex = 0; vertex < 3; vertex++) {
        detail.getAttribute('normal').setXYZ(vertex, 0, 0, 1);
        detail.getAttribute('aDetailKind').setX(vertex, 1);
        detail.getAttribute('aDetailColor').setXYZ(vertex, 0.3, 0.2, 0.1);
        detail.getAttribute('aDetailGlow').setXYZ(vertex, 3.5, 2.8, 2.1);
        detail.getAttribute('aDetailStroke').setX(vertex, 0.5);
      }
      const staticPositions = new Float32Array(detail.getAttribute('position').array);
      let inputDisposals = 0, prefixDisposals = 0;
      detail.addEventListener('dispose', () => inputDisposals++);
      firstGeometry.addEventListener('dispose', () => prefixDisposals++);
      scene.atmosphere.fixtures.takeDetailGeometry(detail);
      expect(inputDisposals).toBe(1);
      expect(prefixDisposals).toBe(1);
      expect(mesh.geometry.index).toBeNull();
      expect(mesh.geometry.groups).toEqual([]);
      expect(mesh.geometry.getAttribute('position').count).toBe(1623);
      expect(new Float32Array(mesh.geometry.getAttribute('position').array).slice(0, original.length)).toEqual(original);
      updateAt(scene, 23, camera);
      const positions = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const normals = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
      expect(new Float32Array(positions.array).slice(1620 * 3)).toEqual(staticPositions);
      let changed = 0;
      for (const row of scene.atmosphere.fixtures.rows) {
        const start = row.vertexStart * 3, end = start + row.vertexCount * 3;
        const same = original.slice(start, end).every((value, index) => value === positions.array[start + index]);
        if (!same) { expect(row.moving).toBe(true);changed++; }
      }
      expect(changed, 'beam motion reaches actual vertex data').toBeGreaterThan(0);
      const expected = scene.atmosphere.fixtures.anchors.map(anchor => ({ start: anchor.slot * 9 * 36 * 3, count: 6 * 36 * 3 }));
      expect(positions.updateRanges).toEqual(expected);
      expect(normals.updateRanges).toEqual(expected);
      expect(positions.updateRanges.every(range => range.start + range.count <= 1620 * 3)).toBe(true);
      scene.atmosphere.fixtures.setProjectionScale(850);
      expect(mesh.material.uniforms.uDetailProjectionScale!.value).toBe(850);
      expect(mesh.material.uniforms.uFixturePower).toBe(scene.atmosphere.fixtures.power);
    } finally { scene.atmosphere.dispose();scene.depthFade.dispose(); }
  });

  it('updates only actual moving vertices in a sparse reordered real fixture prefix', () => {
    const scene = atmosphereScene();
    const fixtures = new SkyriverLightFixtures(scene.layout);
    try {
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      updateAt(scene, 0, camera);
      fixtures.update(scene.atmosphere.beamView());
      const packed = repackRealFixtures(fixtures, [4, 1, 3], [1, 3, 4]);
      expect(fixtures.anchors.map(anchor => anchor.slot), 'real sparse anchor order').toEqual([1, 3, 4]);
      expect(fixtures.rows).toHaveLength(27);
      expect(fixtures.rows.filter(row => row.moving), 'actual moving part population').toHaveLength(18);
      const geometry = fixtures.mesh.geometry;
      const before = Object.fromEntries(Object.entries(geometry.attributes).map(([name, attribute]) =>
        [name, new Float32Array(attribute.array)]));
      updateAt(scene, 23, camera);
      fixtures.update(scene.atmosphere.beamView());
      const control = scene.atmosphere.fixtures.mesh.geometry;
      for (const { row, original } of packed.mapping) {
        for (const [name, attribute] of Object.entries(geometry.attributes)) {
          const size = attribute.itemSize;
          expect(Array.from(attribute.array.slice(row.vertexStart * size, (row.vertexStart + row.vertexCount) * size)),
            `slot ${row.slot}, ${row.part}, ${name}: actual atmosphere control`)
            .toEqual(Array.from(control.getAttribute(name).array.slice(original.vertexStart * size,
              (original.vertexStart + original.vertexCount) * size)));
        }
      }
      const moving = new Uint8Array(geometry.getAttribute('position').count);
      for (const row of fixtures.rows) if (row.moving) moving.fill(1, row.vertexStart, row.vertexStart + row.vertexCount);
      let changed = 0;
      for (const name of ['position', 'normal']) {
        const attribute = geometry.getAttribute(name) as THREE.BufferAttribute;
        const covered = new Uint8Array(attribute.array.length);
        expect(attribute.updateRanges, `${name}: one span per real active slot`).toHaveLength(3);
        for (const range of attribute.updateRanges) {
          expect(Number.isInteger(range.start) && Number.isInteger(range.count)).toBe(true);
          expect(range.start % 3).toBe(0);
          expect(range.count % 3).toBe(0);
          expect(range.start).toBeGreaterThanOrEqual(0);
          expect(range.start + range.count).toBeLessThanOrEqual(packed.prefixVertices * 3);
          for (let index = range.start; index < range.start + range.count; index++) covered[index]! += 1;
        }
        const expected = Array.from(moving).flatMap(value => [value, value, value]);
        expect(Array.from(covered), `${name}: exact moving coverage with no static or duplicate upload`).toEqual(expected);
        for (let index = 0; index < attribute.array.length; index++) {
          if (attribute.array[index] !== before[name]![index]) changed += 1;
        }
      }
      expect(changed, 'real beam motion changes actual uploaded vertices').toBeGreaterThan(0);
      for (const [name, attribute] of Object.entries(geometry.attributes)) {
        const staticValues = (values: ArrayLike<number>) => {
          const result: number[] = [];
          for (let vertex = 0; vertex < moving.length; vertex++) if (!moving[vertex]) {
            for (let axis = 0; axis < attribute.itemSize; axis++) result.push(values[vertex * attribute.itemSize + axis]!);
          }
          return result;
        };
        expect(staticValues(attribute.array), `${name}: real static parts and suffix remain unchanged`)
          .toEqual(staticValues(before[name]!));
        if (name !== 'position' && name !== 'normal') expect(Array.from(attribute.array)).toEqual(Array.from(before[name]!));
      }
      for (const anchor of fixtures.anchors) {
        expect(fixtures.uniforms.uFixtureOrigin.value[anchor.slot]!.toArray())
          .toEqual(scene.atmosphere.fixtures.uniforms.uFixtureOrigin.value[anchor.slot]!.toArray());
        expect(fixtures.uniforms.uFixtureAxis.value[anchor.slot]!.toArray())
          .toEqual(scene.atmosphere.fixtures.uniforms.uFixtureAxis.value[anchor.slot]!.toArray());
      }
    } finally { fixtures.dispose(); scene.atmosphere.dispose(); scene.depthFade.dispose(); }
  }, 180000);

  it('rejects a real static foot inside noncontiguous moving fixture metadata', () => {
    const scene = atmosphereScene();
    const fixtures = new SkyriverLightFixtures(scene.layout);
    try {
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      updateAt(scene, 23, camera);
      fixtures.update(scene.atmosphere.beamView());
      repackRealFixtures(fixtures, [4, 1, 3], [4, 1, 3], 4);
      expect(fixtures.rows).toHaveLength(27);
      expect(fixtures.rows[2]!.part, 'real foot separates the first moving group').toBe('foot');
      expect(fixtures.rows[2]!.moving).toBe(false);
      expect(() => fixtures.update(scene.atmosphere.beamView())).toThrow(TypeError);
      expect(() => fixtures.update(scene.atmosphere.beamView())).toThrow('SKYRIVER_FIXTURE_MOVING_RANGE_NONCONTIGUOUS');
    } finally { fixtures.dispose(); scene.atmosphere.dispose(); scene.depthFade.dispose(); }
  }, 180000);

  it('rejects an actual fixture anchor with no moving part metadata', () => {
    const scene = atmosphereScene();
    const fixtures = new SkyriverLightFixtures(scene.layout);
    try {
      const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
      updateAt(scene, 23, camera);
      fixtures.update(scene.atmosphere.beamView());
      repackRealFixtures(fixtures, [4, 1, 3], [4, 1, 3]);
      Object.defineProperty(fixtures, 'rows', {
        value: Object.freeze(fixtures.rows.filter(row => row.slot !== 4 || !row.moving)),
      });
      expect(fixtures.rows, 'real static and other-slot parts remain present').toHaveLength(21);
      expect(fixtures.rows.filter(row => row.slot === 4)).toHaveLength(3);
      expect(() => fixtures.update(scene.atmosphere.beamView())).toThrow(TypeError);
      expect(() => fixtures.update(scene.atmosphere.beamView())).toThrow('SKYRIVER_FIXTURE_MOVING_RANGE_EMPTY');
    } finally { fixtures.dispose(); scene.atmosphere.dispose(); scene.depthFade.dispose(); }
  }, 180000);

  it('rejects an incomplete transfer without disposing either owner', () => {
    const scene = atmosphereScene();
    const detail = new THREE.BufferGeometry();
    try {
      const mesh = fixtureBatch(scene.atmosphere);
      const original = mesh.geometry;
      let inputDisposals = 0, prefixDisposals = 0;
      detail.addEventListener('dispose', () => inputDisposals++);
      original.addEventListener('dispose', () => prefixDisposals++);
      expect(() => scene.atmosphere.fixtures.takeDetailGeometry(detail)).toThrow('SKYRIVER_DETAIL_GEOMETRY_TRIANGLES');
      expect(mesh.geometry).toBe(original);
      expect(inputDisposals).toBe(0);
      expect(prefixDisposals).toBe(0);
    } finally { detail.dispose();scene.atmosphere.dispose();scene.depthFade.dispose(); }
  });
});
