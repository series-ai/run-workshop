import { describe, expect, it } from 'vitest';
import { renderTrafficModel, WARP_ROW } from '../src/render/trafficStreams';
import { deriveTrafficCorridorObstacles, trafficPathTableTube, trafficTubeWorldCubeBlocker } from '../src/render/trafficBlockClearance';

const model = renderTrafficModel(424242);
const obstacles = deriveTrafficCorridorObstacles(424242);
const kinds = ['accessor', 'inherited', 'mutable', 'frozen-data'] as const;
const sides = ['source', 'native', 'world'] as const;

// @lab-runtime flierCoverageMatrix.test.ts#asserts whole-volume S2 grid presence gates with literal per-band per-region population floors
describe('traffic ID validation cache boundary', () => {
  for (const kind of kinds) for (const side of sides) {
    it(`checks ${kind} IDs through repeated ${side} calls`, () => {
      const ids = Array.from({ length: 4096 }, (_, index) => index);
      expect(model.table.data.length, 'packed route table population').toBeGreaterThan(0);
      expect(obstacles.components.length, 'authoritative obstacle population').toBeGreaterThan(0);
      expect(ids.length, 'validation input population').toBe(4096);
      let backing = 100;
      if (kind === 'accessor') {
        Object.defineProperty(ids, '100', { get: () => backing, enumerable: true });
      } else if (kind === 'inherited') {
        delete ids[100];
        const prototype = Object.create(Array.prototype);
        Object.defineProperty(prototype, '100', { get: () => backing, enumerable: true });
        Object.setPrototypeOf(ids, prototype);
      }
      if (kind !== 'mutable') Object.freeze(ids);
      const check = () => side === 'world'
        ? trafficTubeWorldCubeBlocker(obstacles, {
          routeClass: 'validation-control', footprintKind: 'gpu-lamp-world-cube', routeId: 0,
          sourceIds: [], nativeIds: ids, arcStartM: 0, arcEndM: 1,
          minX: 0, maxX: 1, minY: 20000, maxY: 20001, minZ: 0, maxZ: 1, reachM: 1,
        })
        : trafficPathTableTube(model.table.data, model.table.width, WARP_ROW, 0, [0],
          -4, 4, -3, 3, 12, 'validation-control', 0, 0, 1,
          side === 'source' ? ids : [], side === 'native' ? ids : []);
      expect(check).not.toThrow();
      backing = -1;
      if (kind === 'mutable') ids[100] = -1;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (kind === 'frozen-data') expect(check).not.toThrow();
        else expect(check).toThrow(/SKYRIVER_TRAFFIC_(TABLE_TUBE_INPUT_INVALID|ROUTE_TUBE_INVALID)/);
      }
    });
  }
});
