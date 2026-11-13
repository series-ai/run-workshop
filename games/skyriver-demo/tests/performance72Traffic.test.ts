import { InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { createTrafficForecast, newTrafficForecastSample } from '../src/world/trafficForecast';
import { idlePlayerEvasion } from '../src/sim/playerEvasion';

function fixture() {
  const quality = { ...TRAFFIC_QUALITY_TIERS.high, impostors: 8 };
  return createSkyriverTraffic({ seed: 424242, quality, maxCarCount: 2400,
    maxThrusterBudget: 2400, maxImpostors: 8, cityWebCount: 0 });
}

describe('traffic performance contracts', () => {
  it('keeps canonical idle positions on the real forecast through time reversal', () => {
    const traffic = fixture(), forecast = createTrafficForecast(424242, { webCount: 0, tourCount: 0 });
    const expected = newTrafficForecastSample();
    try {
      for (const time of [24, 24 + 1 / 60, 24.5, 23.75, 24]) {
        traffic.setEvasion(idlePlayerEvasion(), forecast, time);
        traffic.update(time, { x: 0, y: 1500, z: 0 });
        for (const id of [0, 3, 100, 500, 2399]) {
          forecast.sample(id, time, expected);
          const actual = traffic.carEvidence(id);
          expect(actual?.poseEvaluated).toBe(true);
          expect(Math.hypot(actual!.position[0] - expected.x, actual!.position[1] - expected.y,
            actual!.position[2] - expected.z)).toBeLessThanOrEqual(expected.errorM + 0.001);
        }
      }
    } finally { traffic.dispose(); }
  }, 120000);

  it('projects deferred offscreen evidence with the view used for that update', () => {
    const traffic = fixture(), forecast = createTrafficForecast(424242, { webCount: 0, tourCount: 0 });
    const source = newTrafficForecastSample(), time = 24, id = 100;
    forecast.sample(id, time, source);
    const view = new PerspectiveCamera(68, 16 / 9, 1, 14000);
    view.position.set(source.x + 3000, source.y, source.z + 150);
    view.updateMatrixWorld(true);
    const oldView = view.matrixWorldInverse.clone(), oldProjection = view.projectionMatrix.clone();
    try {
      traffic.setAnchor(0, 1500, 0, 0, 200);
      traffic.setEvasion(idlePlayerEvasion(), forecast, time);
      traffic.setPixelAngle(2 / (oldProjection.elements[5]! * 900), 2 / (oldProjection.elements[5]! * 720));
      traffic.setCameraFrame(oldView.elements, view.near, oldProjection.elements);
      traffic.update(time, view.position);
      view.fov = 25; view.near = 25; view.rotation.y += Math.PI / 2;
      view.updateProjectionMatrix(); view.updateMatrixWorld(true);
      traffic.setCameraFrame(view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements);
      traffic.setPixelAngle(0.001, 0.001);
      const actual = traffic.carEvidence(id)!;
      expect(actual.poseEvaluated).toBe(true);
      expect(actual.envelopeOutside).toBe(true);
      const hulls = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
      const geometry = hulls[actual.profileIndex]!.geometry;
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const matrix = new Matrix4().fromArray(actual.prospectiveHullMatrix!);
      const points: Vector3[] = [];
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          points.push(new Vector3(x, y, z).applyMatrix4(matrix).applyMatrix4(oldView));
        }
      }
      expect(points.every(point => point.z < -1)).toBe(true);
      for (const point of points) point.applyMatrix4(oldProjection);
      const xs = points.map(point => point.x), ys = points.map(point => point.y);
      const extent = Math.max((Math.max(...xs) - Math.min(...xs)) * 640,
        (Math.max(...ys) - Math.min(...ys)) * 360);
      expect(actual.projectedExtentCssPx).toBeCloseTo(extent, 5);
      expect(traffic.carEvidence(id)).toEqual(actual);
    } finally { traffic.dispose(); }
  }, 120000);
});
