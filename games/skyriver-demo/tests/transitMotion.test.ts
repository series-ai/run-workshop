import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeCityGraph } from '../src/render/citySnapshotCodec';
import { parseCitySnapshot } from '../src/render/citySnapshotSchema';
import { deriveTransitRoutes, sampleTransitPose, type TransitRoute } from '../src/render/transitMotion';

const envelope = JSON.parse(gunzipSync(readFileSync(new URL('../src/data/node/city-snapshot-424242.json.gz', import.meta.url))).toString());
const sites = parseCitySnapshot(decodeCityGraph(envelope.payload)).attachments.sites;
const routes = deriveTransitRoutes(sites, []);
const pose = (route: TransitRoute, time: number) => sampleTransitPose(route, time,
  { distanceM: 0, speedMps: 0, direction: 1, dwell: 0 });

describe('source-time transit motion', () => {
  it('serves all eight real links with bounded train lengths', () => {
    expect(routes).toHaveLength(8);
    expect(routes.map(route => route.siteId)).toEqual(sites.map(site => site.id));
    expect(new Set(routes.map(route => route.slot)).size).toBe(8);
    for (const route of routes) {
      const site = sites.find(site => site.id === route.siteId)!;
      expect(route.totalLengthM + 2 * route.travelHalfM).toBeLessThan(site.lengthM);
      expect(route.carCount).toBeGreaterThanOrEqual(2);
      expect(route.carCount).toBeLessThanOrEqual(3);
    }
  });

  it('wraps negative time and gives the same pose in any sampling order', () => {
    for (const route of routes) {
      const moments = [-10000, -route.periodSeconds, -0.3, 0, 7.25, 10000];
      const expected = moments.map(time => pose(route, time));
      for (const index of [5, 0, 4, 1, 3, 2]) {
        expect(pose(route, moments[index]!)).toEqual(expected[index]);
        const shifted = pose(route, moments[index]! + route.periodSeconds);
        expect(shifted.distanceM).toBeCloseTo(expected[index]!.distanceM, 8);
        expect(shifted.speedMps).toBeCloseTo(expected[index]!.speedMps, 8);
        expect(shifted.direction).toBe(expected[index]!.direction);
      }
    }
  });

  it('stops at both ends and has continuous position, velocity and acceleration', () => {
    const epsilon = 0.001;
    for (const route of routes) {
      const dwell = route.dwellSeconds, trip = route.travelSeconds;
      for (const local of [0, dwell, dwell + trip, 2 * dwell + trip]) {
        const t = local - route.phaseSeconds;
        const a = pose(route, t - epsilon), b = pose(route, t), c = pose(route, t + epsilon);
        expect(Math.abs(a.distanceM - b.distanceM)).toBeLessThan(1e-6);
        expect(Math.abs(c.distanceM - b.distanceM)).toBeLessThan(1e-6);
        expect(Math.abs(b.speedMps)).toBeLessThan(1e-8);
        expect(Math.abs(a.speedMps)).toBeLessThan(1e-4);
        expect(Math.abs(c.speedMps)).toBeLessThan(1e-4);
        const acceleration = (c.distanceM - 2 * b.distanceM + a.distanceM) / epsilon ** 2;
        expect(Math.abs(acceleration)).toBeLessThan(0.02);
        if (a.direction !== c.direction) expect(Math.max(Math.abs(a.speedMps), Math.abs(c.speedMps))).toBeLessThan(1e-4);
      }
      const first = pose(route, dwell / 2 - route.phaseSeconds);
      const last = pose(route, dwell + trip + dwell / 2 - route.phaseSeconds);
      expect(first.distanceM).toBeCloseTo(-route.travelHalfM, 10);
      expect(last.distanceM).toBeCloseTo(route.travelHalfM, 10);
      expect(first.speedMps).toBe(0);
      expect(last.speedMps).toBe(0);
      expect(first.direction).not.toBe(last.direction);
      expect(first.dwell).toBeGreaterThan(0);
      expect(last.dwell).toBeGreaterThan(0);
    }
  });

  it('has bounded speed and its reported velocity matches measured motion', () => {
    for (const route of routes) {
      for (let i = 0; i < 500; i += 1) {
        const t = route.periodSeconds * (i + 0.31) / 500 - route.phaseSeconds;
        const p = pose(route, t), before = pose(route, t - 0.0001), after = pose(route, t + 0.0001);
        expect(Math.abs(p.distanceM)).toBeLessThanOrEqual(route.travelHalfM + 1e-8);
        expect(Math.abs(p.speedMps)).toBeLessThanOrEqual(18.00001);
        expect(p.speedMps).toBeCloseTo((after.distanceM - before.distanceM) / 0.0002, 4);
        if (Math.abs(p.speedMps) > 0.001) expect(Math.sign(p.speedMps)).toBe(p.direction);
      }
    }
  });

  it('respects an explicit audited exclusion without changing other route poses', () => {
    const excluded = deriveTransitRoutes(sites, [{ siteId: sites[0]!.id, reason: 'Independent clearance check failed' }]);
    expect(excluded).toHaveLength(7);
    expect(excluded.some(route => route.siteId === sites[0]!.id)).toBe(false);
    for (const route of excluded) {
      const original = routes.find(item => item.siteId === route.siteId)!;
      expect(pose(route, 15)).toEqual(pose(original, 15));
    }
  });
});
