import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { captureFacadeParity, validateFacadeEvidence } = require('./support/facade-parity-capture.cjs');
const labUrl = process.env.SKYRIVER_LAB_URL;
const reportPath = process.env.SKYRIVER_FACADE_PARITY_REPORT;
const MAX_MATCHED_WEIGHT_ERROR = 0.002;

interface Row {
  tier: string; stationIndex: number; depthM: number; layer: number;
  sourceIndex: number; referenceSourceIndex: number; selectionStateIndex: number;
  branch: string; detail: number | null; fineDetail: number | null;
  interiorWeight: number | null; emissionAllowed: number; pixelSamples: number;
  logicalSignature: string; footprintPx: number[]; instanceMatrix: number[];
  viewDepth: number; cellPixels: number;
}
interface Selection {
  tier: string; stationIndex: number; depthM: number; farMode: string;
  drawnCount: number; updateCalled: boolean;
  classSources: { sourceIndex: number; slot: number; layer: number; emissionAllowed: number }[];
}
interface Report {
  population: { byLayer: Record<string, number> };
  stations: { id: number; x: number; z: number; lateral: number }[];
  rows: Row[]; selectionStates: Selection[]; logicalSignature: string;
  tierSettings: { tier: string; farMode: string; interiorStrength: number; interiorFade: number[] }[];
  errors: unknown[]; glError: number; defaultFarMode: string;
}

function readReport(wrapper: unknown): Report {
  assert(wrapper && typeof wrapper === 'object' && 'gpu' in wrapper, 'LAB_LOD_REAL_GPU_REPORT');
  assert('errors' in wrapper && Array.isArray(wrapper.errors), 'LAB_LOD_OUTER_ERRORS_ARRAY');
  assert.deepEqual(wrapper.errors, [], 'LAB_LOD_BROWSER_CONSOLE_ERRORS');
  assert(!('failure' in wrapper), 'LAB_LOD_BROWSER_CAPTURE_FAILURE');
  const value: unknown = wrapper.gpu;
  assert(value && typeof value === 'object', 'LAB_LOD_GPU_REPORT_OBJECT');
  for (const key of ['rows', 'stations', 'tierSettings', 'selectionStates', 'errors']) {
    assert(key in value && Array.isArray(Reflect.get(value, key)), `LAB_LOD_REPORT_ARRAY:${key}`);
  }
  return value as Report;
}

// @lab-runtime cityLodSpatialLaw.test.ts#keeps facade LOD equal across authored classes along moving S2 paths
// @lab-companion cityLodSpatialLaw.test.ts#keeps facade LOD equal across authored classes along moving S2 paths
it.skipIf(!labUrl && !reportPath)('keeps facade LOD equal across authored classes along moving S2 paths', async () => {
  const envelope: unknown = labUrl
    ? await captureFacadeParity(labUrl, reportPath)
    : validateFacadeEvidence(JSON.parse(readFileSync(reportPath!, 'utf8')));
  const report = readReport(envelope);
  const rows = report.rows;
  expect(report.errors, 'LAB_LOD_RUNTIME_ERRORS').toEqual([]);
  expect(report.glError, 'LAB_LOD_GL_ERROR').toBe(0);
  expect(report.defaultFarMode, 'LAB_LOD_DEFAULT_GEOMETRY').toBe('geometry');
  expect(report.population.byLayer['0'], 'LAB_LOD_REAL_CLASS_0_POPULATION').toBeGreaterThanOrEqual(100);
  expect(report.population.byLayer['1'], 'LAB_LOD_REAL_CLASS_1_POPULATION').toBeGreaterThanOrEqual(32);
  expect(report.population.byLayer['2'], 'LAB_LOD_REAL_CLASS_2_POPULATION').toBeGreaterThanOrEqual(32);
  expect(report.population.byLayer['3'], 'LAB_LOD_REAL_CLASS_3_POPULATION').toBeGreaterThanOrEqual(32);
  expect(report.population.byLayer['4'], 'LAB_LOD_REAL_CLASS_4_POPULATION').toBeGreaterThanOrEqual(128);
  expect(report.stations.length, 'LAB_LOD_MOVING_STATION_POPULATION').toBeGreaterThanOrEqual(80);
  expect(new Set(report.stations.map(p => `${p.x}:${p.z}`)).size, 'LAB_LOD_DISTINCT_WORLD_POSITIONS').toBeGreaterThanOrEqual(80);
  expect(report.stations.filter(p => p.lateral === 0).length, 'LAB_LOD_CORRIDOR_STATION_POPULATION').toBeGreaterThanOrEqual(16);
  expect(report.stations.filter(p => Math.abs(p.lateral) >= 2600).length, 'LAB_LOD_OFF_CORRIDOR_STATION_POPULATION').toBeGreaterThanOrEqual(64);
  expect(new Set(rows.map(r => r.tier)).size, 'LAB_LOD_TIER_POPULATION').toBeGreaterThanOrEqual(3);
  expect(new Set(rows.map(r => r.depthM)).size, 'LAB_LOD_DISTANCE_REGIME_POPULATION').toBeGreaterThanOrEqual(4);
  expect(rows.length, 'LAB_LOD_ACTUAL_GPU_OBSERVATION_POPULATION').toBeGreaterThanOrEqual(4800);
  expect(Math.min(...rows.map(r => r.pixelSamples)), 'LAB_LOD_ACTUAL_PIXEL_READ_POPULATION').toBeGreaterThanOrEqual(1);
  expect(report.selectionStates.length, 'LAB_LOD_REAL_SELECTION_UPDATE_POPULATION').toBeGreaterThanOrEqual(960);
  for (const state of report.selectionStates) {
    expect(state.updateCalled, 'LAB_LOD_REAL_PER_FRAME_CITY_UPDATE').toBe(true);
    expect(state.farMode, 'LAB_LOD_MOVING_DEFAULT_GEOMETRY').toBe('geometry');
    expect(state.drawnCount, 'LAB_LOD_DRAWN_SOURCE_POPULATION').toBeGreaterThanOrEqual(100);
    expect(state.classSources.length, 'LAB_LOD_CURRENT_CLASS_SELECTION_POPULATION').toBe(5);
    expect(Math.min(...state.classSources.map(s => s.slot)), 'LAB_LOD_CURRENT_SOURCE_IN_DRAW').toBeGreaterThanOrEqual(0);
    expect(Math.max(...state.classSources.map(s => s.slot)), 'LAB_LOD_CURRENT_SOURCE_WITHIN_DRAW_COUNT').toBeLessThan(state.drawnCount);
  }
  for (const tier of report.tierSettings) {
    expect(tier.farMode, 'LAB_LOD_TIER_DEFAULT_GEOMETRY').toBe('geometry');
    expect(tier.interiorStrength, 'LAB_LOD_ACTUAL_TIER_INTERIOR_STRENGTH').toBe(tier.tier === 'low' ? 0 : 1);
    expect(tier.interiorFade, 'LAB_LOD_ACTUAL_TIER_INTERIOR_FADE').toEqual(tier.tier === 'medium' ? [120, 600] : [300, 900]);
  }
  const near = rows.filter(r => r.layer === 0 && r.depthM === 150);
  const far = rows.filter(r => r.layer === 0 && r.depthM === 1800);
  expect(near.length, 'LAB_LOD_NEAR_CONTROL_POPULATION').toBeGreaterThanOrEqual(240);
  expect(far.length, 'LAB_LOD_FAR_CONTROL_POPULATION').toBeGreaterThanOrEqual(240);
  expect(Math.min(...near.map(r => r.detail ?? -1)), 'LAB_LOD_NEAR_DETAIL_POSITIVE_CONTROL').toBeGreaterThan(0.9);
  expect(Math.min(...near.filter(r => r.tier !== 'low').map(r => r.interiorWeight ?? -1)), 'LAB_LOD_NEAR_INTERIOR_POSITIVE_CONTROL').toBeGreaterThan(0.9);
  expect(Math.max(...rows.filter(r => r.layer === 0 && r.tier === 'low').map(r => Math.abs(r.interiorWeight ?? 1))), 'LAB_LOD_LOW_INTERIOR_OFF_CONTROL').toBeLessThan(1e-6);
  expect(Math.min(...near.map(r => r.detail ?? -1)) - Math.max(...far.map(r => r.detail ?? 1)), 'LAB_LOD_DETAIL_DISTANCE_FADE_POSITIVE_CONTROL').toBeGreaterThan(0.2);
  expect(Math.max(...far.map(r => Math.abs(r.interiorWeight ?? 1))), 'LAB_LOD_FAR_INTERIOR_FADE_CONTROL').toBeLessThan(1e-6);
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.tier}:${row.stationIndex}:${row.depthM}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  let branchMismatches = 0, permissionMismatches = 0, locationBranchMismatches = 0, maxWeightError = 0, maxLocationWeightError = 0, maxDepthError = 0;
  const locationControls = new Map<string, Row>();
  for (const group of groups.values()) {
    expect(new Set(group.map(r => r.layer)), 'LAB_LOD_MATCHED_AUTHORED_CLASSES').toEqual(new Set([0, 1, 2, 3, 4]));
    const reference = group.find(r => r.layer === 0)!;
    for (const row of group) {
      expect(row.logicalSignature, 'LAB_LOD_MATCHED_TRUE_SURFACE_INPUTS').toBe(report.logicalSignature);
      expect(row.instanceMatrix, 'LAB_LOD_MATCHED_SURFACE_MATRIX').toEqual(reference.instanceMatrix);
      expect(row.footprintPx, 'LAB_LOD_MATCHED_PROJECTED_FOOTPRINT').toEqual(reference.footprintPx);
      expect(row.selectionStateIndex, 'LAB_LOD_MATCHED_SELECTION_STATE').toBe(reference.selectionStateIndex);
      maxDepthError = Math.max(maxDepthError, Math.abs(row.viewDepth - row.depthM));
      const locationKey = `${row.tier}:${row.depthM}:${row.layer}`;
      const locationControl = locationControls.get(locationKey);
      if (!locationControl) locationControls.set(locationKey, row);
      else {
        if (row.branch !== locationControl.branch) locationBranchMismatches++;
        for (const field of ['detail', 'fineDetail', 'interiorWeight'] as const) {
          if (row[field] !== null && locationControl[field] !== null) maxLocationWeightError = Math.max(maxLocationWeightError, Math.abs(row[field]! - locationControl[field]!));
        }
      }
      if (row.branch !== reference.branch) branchMismatches++;
      if (row.emissionAllowed !== 1) permissionMismatches++;
      for (const field of ['detail', 'fineDetail', 'interiorWeight'] as const) maxWeightError = Math.max(maxWeightError,
        row[field] === null || reference[field] === null ? 1 : Math.abs(row[field]! - reference[field]!));
    }
  }
  expect(maxDepthError, 'LAB_LOD_ACTUAL_GPU_VIEW_DEPTH').toBeLessThan(0.05);
  console.log('LAB LOD SPATIAL ' + JSON.stringify({ rows: rows.length, stations: report.stations.length, branchMismatches, permissionMismatches, locationBranchMismatches, maxWeightError, maxLocationWeightError, maxDepthError }));
  expect(branchMismatches, 'LAB_LOD_AUTHORED_CLASS_BRANCH_PARITY').toBe(0);
  expect(permissionMismatches, 'LAB_LOD_APPROACHABLE_FACADE_EMISSION_PARITY').toBe(0);
  expect(maxWeightError, 'LAB_LOD_MATCHED_DETAIL_INTERIOR_PARITY').toBeLessThan(MAX_MATCHED_WEIGHT_ERROR);
  expect(locationBranchMismatches, 'LAB_LOD_CORRIDOR_OFF_CORRIDOR_BRANCH_PARITY').toBe(0);
  expect(maxLocationWeightError, 'LAB_LOD_CORRIDOR_OFF_CORRIDOR_WEIGHT_PARITY').toBeLessThan(MAX_MATCHED_WEIGHT_ERROR);
}, 420000);
