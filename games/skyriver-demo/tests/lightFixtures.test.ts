import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SkyriverAtmosphere, skyriverBeamRecord } from '../src/render/atmosphere';
import { SkyriverDepthSnapshot } from '../src/render/depthFade';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { presentCityLayout } from '../src/render/presentationLayout';
import type { SkyriverQualitySettings, SkyriverQualityTier } from '../src/render/scene';
import { deriveCityLayout } from '../src/sim/derive';

function atmosphereScene(seed = 424242) {
  // This renderer boundary supplies depth uniforms. It does not claim GPU output.
  const renderer = { capabilities: { isWebGL2: false }, getContext: () => ({}) } as unknown as THREE.WebGLRenderer;
  const depthFade = new SkyriverDepthSnapshot(renderer, []);
  const quality: SkyriverQualitySettings = { tier: 'low' as SkyriverQualityTier.Low, cars: 600, godRays: false, rainStreaks: false, dpr: 1, bloom: 'off', interiors: 'off' };
  const layout = presentCityLayout(deriveCityLayout(seed));
  const atmosphere = new SkyriverAtmosphere({ layout, quality, depthFade, colourSwitch: new SkyriverDistrictColourSwitch(true) });
  return { atmosphere, depthFade, quality, layout };
}

function fixtureBatch(atmosphere: SkyriverAtmosphere): THREE.InstancedMesh {
  const batch = atmosphere.group.getObjectByName('skyriver.light-fixtures');
  expect(atmosphere.beamView().searchlightCount, 'live searchlight population').toBeGreaterThanOrEqual(5);
  expect(batch, 'real fixture batch').toBeInstanceOf(THREE.InstancedMesh);
  if (!(batch instanceof THREE.InstancedMesh)) throw new Error('LIGHT_FIXTURE_BATCH_MISSING');
  return batch;
}

function uploadedPart(atmosphere: SkyriverAtmosphere, mesh: THREE.InstancedMesh, slot: number, part: 'lens' | 'housing' | 'foot'): THREE.Matrix4 {
  const rows = atmosphere.fixtures.rows.filter(row => row.slot === slot && row.part === part);
  expect(rows.length, 'uploaded part population').toBeGreaterThanOrEqual(1);
  if (!rows[0]) throw new Error('LIGHT_FIXTURE_PART_MISSING');
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(rows[0].index, matrix);
  return matrix.premultiply(mesh.matrixWorld);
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
      expect(batch.count, 'uploaded fixture trim population').toBeGreaterThanOrEqual(25);
      expect(batch.count, 'exact fixture instance baseline').toBe(45);
      expect(atmosphere.fixtures.rows.length, 'exact fixture part baseline').toBe(45);
      expect(batch.instanceMatrix.count, 'exact fixture matrix capacity').toBe(45);
      expect(batch.instanceMatrix.array.length, 'exact fixture matrix float allocation').toBe(720);
      expect(atmosphere.fixtures.uniforms.uFixtureNearRadius.value.length, 'exact fixture near-radius uniform allocation').toBe(5);
      expect(batch.geometry.getAttribute('position').count, 'exact fixture vertex baseline').toBe(24);
      expect(batch.geometry.index!.count, 'exact fixture index baseline').toBe(36);
      for (const name of ['aFixtureSlot', 'aFixtureLens']) {
        const attribute = batch.geometry.getAttribute(name);
        expect(attribute.count, `${name}: exact fixture attribute capacity`).toBe(45);
        expect(attribute.array.length, `${name}: exact fixture float allocation`).toBe(45);
        expect(attribute.itemSize, `${name}: exact fixture component count`).toBe(1);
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
            const matrix = new THREE.Matrix4();
            mesh.getMatrixAt(row.index, matrix);
            matrix.premultiply(mesh.matrixWorld);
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
      expect(material.vertexShader).toContain('vLens = aFixtureLens;');
      expect(material.uniforms.uFixtureColor).toBe(atmosphere.fixtures.uniforms.uFixtureColor);
      expect(material.uniforms.uFixturePower).toBe(atmosphere.fixtures.power);
      const weights = new THREE.Vector3();
      THREE.ColorManagement.getLuminanceCoefficients(weights);
      const luminances: number[] = [];
      const slotAttribute = mesh.geometry.getAttribute('aFixtureSlot');
      const lensAttribute = mesh.geometry.getAttribute('aFixtureLens');
      for (const anchor of atmosphere.fixtures.anchors) {
        const row = atmosphere.fixtures.rows.find(part => part.slot === anchor.slot && part.part === 'lens');
        if (!row) throw new Error('LIGHT_FIXTURE_LENS_MISSING');
        expect(lensAttribute.getX(row.index), 'uploaded emissive lens flag').toBe(1);
        expect(slotAttribute.getX(row.index)).toBe(anchor.slot);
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
          const part = new THREE.Matrix4();
          mesh.getMatrixAt(row.index, part);
          part.premultiply(mesh.matrixWorld);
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
