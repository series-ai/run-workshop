// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
/**
 * @file derive.test.ts — seeded derivation sanity for the Skyriver sim (plan T2).
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   Design "Sim ↔ render split" — city layout and traffic params are presentation-derived,
 *     pure f(seed), cached at boot and never evaluated inside step().
 *   Design "Identity & session config" — the seed drives every derive* function, so any
 *     peer or replay reproduces the same city and traffic.
 *   R3/R4 — seeded brutalist canyon; traffic in Fifth Element altitude bands.
 *
 * API anchors: dist/index.d.ts root entry exports DeterministicRandom, fbm2D, createDeterministicMath;
 *   derive.ts must stay node-testable, so it holds plain data and no three.js import.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import * as ts from 'typescript';

import {
  MAX_CITY_TOWERS,
  TRAFFIC_ARCHETYPE_COUNT,
  TRAFFIC_BAND_COUNT,
  TRAFFIC_MAX_ALTITUDE_M,
  TRAFFIC_MAX_CARS,
  TRAFFIC_MIN_ALTITUDE_M,
  deriveCityLayout,
  deriveTrafficParams,
} from '../src/sim/derive';
import { SKYRIVER_VISUAL_CORRIDOR } from '../src/world/corridor';
import { decodeCityGraph, encodeCityGraph } from '../src/render/citySnapshotCodec';

function rendererImports(source: string): string[] {
  const file = ts.createSourceFile('derive.ts', source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const record = (node: ts.Node | undefined) => {
    if (node && ts.isStringLiteral(node) && /^three(?:\/|$)/u.test(node.text)) found.push(node.text);
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) record(node.moduleSpecifier);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) record(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function nonPlainCityValues(root: unknown): string[] {
  const failures: string[] = [], seen = new Set<object>();
  const stack: { value: unknown; path: string }[] = [{ value: root, path: 'layout' }];
  while (stack.length) {
    const { value, path } = stack.pop()!;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') continue;
    if (typeof value === 'number' && Number.isFinite(value)) continue;
    if (typeof value !== 'object') { failures.push(path); continue; }
    if (seen.has(value)) continue;
    seen.add(value);
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) {
      failures.push(path); continue;
    }
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if (typeof key !== 'string' || !('value' in descriptor)) { failures.push(path); continue; }
      stack.push({ value: descriptor.value, path: `${path}.${key}` });
    }
  }
  return failures;
}

describe('deriveCityLayout', () => {
  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('is pure: the same seed gives a structurally identical layout', () => {
    const layout = deriveCityLayout(4242);
    expect(layout.towers.length, 'LAB-LAYOUT-POPULATION: layout towers present').toBeGreaterThan(0);
    expect(layout).toStrictEqual(deriveCityLayout(4242));
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('varies with the seed', () => {
    const a = deriveCityLayout(4242);
    const b = deriveCityLayout(4243);
    expect(a.towers.length, 'LAB-LAYOUT-POPULATION: layout towers present').toBeGreaterThan(0);
    expect(b.towers.length, 'LAB-LAYOUT-POPULATION: layout towers present').toBeGreaterThan(0);
    expect(a).not.toStrictEqual(b);
  });

  it('stays bounded and finite', () => {
    const layout = deriveCityLayout(7);

    expect(layout.towers.length).toBeGreaterThan(32);
    expect(layout.towers.length).toBeLessThanOrEqual(MAX_CITY_TOWERS);
    for (const tower of layout.towers) {
      for (const value of [tower.x, tower.z, tower.width, tower.depth, tower.height]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(tower.width).toBeGreaterThan(0);
      expect(tower.depth).toBeGreaterThan(0);
      expect(tower.height).toBeGreaterThan(0);
      expect(Number.isInteger(tower.tint)).toBe(true);
      expect(tower.tint).toBeGreaterThanOrEqual(0);
      expect(tower.tint).toBeLessThanOrEqual(0xffffff);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('keeps the raw lot corridor clear in source coordinates', () => {
    const layout = deriveCityLayout(7);
    expect(layout.towers.length, 'LAB-LAYOUT-POPULATION: layout towers present').toBeGreaterThan(0);
    expect(SKYRIVER_VISUAL_CORRIDOR.maxX).toBe(364);

    for (const tower of layout.towers) {
      const nearestX = Math.abs(tower.x) - tower.width / 2;
      expect(nearestX, `source tower at x=${tower.x} intrudes into the lot corridor`)
        .toBeGreaterThanOrEqual(SKYRIVER_VISUAL_CORRIDOR.maxX);
    }
  });

  it('enforces block-box clearance over the volume (D2 successor to corridor-clear)', () => {
    const layout = deriveCityLayout(7);
    expect(layout.boxes).toBeDefined();
    expect(layout.boxes!.length).toBeGreaterThan(20);
    for (const box of layout.boxes!) {
      const nearSpawnX = 0 >= box.minX - 25 && 0 <= box.maxX + 25;
      const nearSpawnY = 1007 >= box.minY - 25 && 1007 <= box.maxY + 25;
      const nearSpawnZ = 209 >= box.minZ - 25 && 209 <= box.maxZ + 25;
      expect(nearSpawnX && nearSpawnY && nearSpawnZ, 'box ' + box.id + ' must not intrude spawn').toBe(false);
    }
  });

  it('produces kilometre-scale towers that read as a canyon wall', () => {
    const layout = deriveCityLayout(7);
    const tallest = layout.towers.reduce((max, tower) => Math.max(max, tower.height), 0);

    expect(tallest).toBeGreaterThan(800);
    expect(tallest).toBeLessThanOrEqual(layout.maxHeight);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('holds plain data only, with no renderer types', () => {
    const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'sim', 'derive.ts'), 'utf8');

    expect(rendererImports(source)).toEqual([]);
    const layout = deriveCityLayout(7);
    expect(layout.towers.length, 'LAB-LAYOUT-POPULATION: layout towers present').toBeGreaterThan(0);
    expect(nonPlainCityValues(layout)).toEqual([]);
    // The sealed graph preserves signed zero in the physical matrix words.
    expect(decodeCityGraph(encodeCityGraph(layout))).toStrictEqual(layout);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('rejects renderer imports and non-data values without reading accessors', () => {
    expect(rendererImports('// three things\nconst label = "three";')).toEqual([]);
    expect(rendererImports('import { Vector3 } from "three";')).toEqual(['three']);
    expect(rendererImports('export { Matrix4 } from "three";')).toEqual(['three']);
    expect(rendererImports('const load = () => import("three/webgpu");')).toEqual(['three/webgpu']);
    expect(rendererImports('const load = require("three");')).toEqual(['three']);
    expect(nonPlainCityValues({ value: new Date(0) })).toEqual(['layout.value']);
    expect(nonPlainCityValues({ value: Infinity })).toEqual(['layout.value']);
    let reads = 0;
    const accessor = Object.defineProperty({}, 'value', { get() { reads++; return 1; } });
    expect(nonPlainCityValues(accessor)).toEqual(['layout']);
    expect(reads).toBe(0);
  });
});

describe('deriveTrafficParams', () => {
  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('is pure: the same seed and count give identical arrays', () => {
    const left = deriveTrafficParams(99, 2400);
    const right = deriveTrafficParams(99, 2400);
    expect(left.count, 'LAB-TRAFFIC-POPULATION: traffic count present').toBeGreaterThan(0);

    expect([...left.lane]).toStrictEqual([...right.lane]);
    expect([...left.speed]).toStrictEqual([...right.speed]);
    expect([...left.phase]).toStrictEqual([...right.phase]);
    expect([...left.altitude]).toStrictEqual([...right.altitude]);
    expect([...left.band]).toStrictEqual([...right.band]);
    expect([...left.archetype]).toStrictEqual([...right.archetype]);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('varies with the seed', () => {
    const left = deriveTrafficParams(99, 512);
    const right = deriveTrafficParams(100, 512);
    expect(left.count, 'LAB-TRAFFIC-POPULATION: traffic count present').toBeGreaterThan(0);
    expect([...left.phase]).not.toStrictEqual([...right.phase]);
  });

  it('is typed-array backed and exactly `count` long', () => {
    const traffic = deriveTrafficParams(99, 2400);

    expect(traffic.count).toBe(2400);
    expect(traffic.lane).toBeInstanceOf(Float32Array);
    expect(traffic.speed).toBeInstanceOf(Float32Array);
    expect(traffic.phase).toBeInstanceOf(Float32Array);
    expect(traffic.altitude).toBeInstanceOf(Float32Array);
    expect(traffic.band).toBeInstanceOf(Uint8Array);
    expect(traffic.archetype).toBeInstanceOf(Uint8Array);
    for (const array of [traffic.lane, traffic.speed, traffic.phase, traffic.altitude, traffic.band, traffic.archetype]) {
      expect(array).toHaveLength(2400);
    }
  });

  it('bands altitudes across the 200..1600 m stack', () => {
    const traffic = deriveTrafficParams(99, 2400);
    const bandsSeen = new Set<number>();

    for (let car = 0; car < traffic.count; car += 1) {
      const altitude = traffic.altitude[car]!;
      const band = traffic.band[car]!;
      expect(altitude).toBeGreaterThanOrEqual(TRAFFIC_MIN_ALTITUDE_M);
      expect(altitude).toBeLessThanOrEqual(TRAFFIC_MAX_ALTITUDE_M);
      expect(band).toBeLessThan(TRAFFIC_BAND_COUNT);
      expect(traffic.archetype[car]!).toBeLessThan(TRAFFIC_ARCHETYPE_COUNT);
      expect(Number.isFinite(traffic.speed[car]!)).toBe(true);
      expect(traffic.speed[car]!).not.toBe(0);
      expect(traffic.phase[car]!).toBeGreaterThanOrEqual(0);
      expect(traffic.phase[car]!).toBeLessThan(1);
      bandsSeen.add(band);
    }

    expect(bandsSeen.size).toBe(TRAFFIC_BAND_COUNT);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('uses all three archetypes', () => {
    const traffic = deriveTrafficParams(99, 2400);
    expect(traffic.count, 'LAB-TRAFFIC-POPULATION: traffic count present').toBeGreaterThan(0);

    expect(new Set(traffic.archetype).size).toBe(TRAFFIC_ARCHETYPE_COUNT);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('rejects an out-of-contract car count loudly', () => {
    expect(() => deriveTrafficParams(99, 0)).toThrow(/SKYRIVER_TRAFFIC_COUNT_INVALID/u);
    expect(() => deriveTrafficParams(99, 1.5)).toThrow(/SKYRIVER_TRAFFIC_COUNT_INVALID/u);
    expect(() => deriveTrafficParams(99, TRAFFIC_MAX_CARS + 1)).toThrow(/SKYRIVER_TRAFFIC_COUNT_INVALID/u);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('rejects a seed that is not a 32-bit integer', () => {
    expect(() => deriveTrafficParams(1.5, 10)).toThrow(/SKYRIVER_SEED_INVALID/u);
    expect(() => deriveCityLayout(-1)).toThrow(/SKYRIVER_SEED_INVALID/u);
  });
});
