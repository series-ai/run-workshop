/**
 * @file sandboxCity.ts — Single-draw open-city sandbox architecture, abyss megastructure floor,
 *                        outer-ring infill monoliths, outer-block greebles/signs, 16 discoverable
 *                        Rooftop Landing Pads, and 12 Aerial Sky-Gates.
 *
 * Draw-call budget: 1 (`skyriver.city.sandbox`, opaque stage role).
 * Authority boundary: pure presentation layer built deterministically from `SkyriverCityLayout`
 * (the avenue rows of `layout.boxes` + `layout.seed`) without mutating sealed collision authority or `SkyriverCity`.
 * Every Rooftop Landing Pad sits on an actual unobstructed `SKYRIVER_COMPONENT_TOWER` solid top,
 * and every Sky-Gate sits in verified open airspace (`airQuery.gap >= 72 m`, over every solid).
 */
import * as THREE from 'three';

import type { SkyriverCityLayout } from '../sim/derive';
import type { SkyriverLightSource } from './city';
import type { SkyriverFrame } from './scene';
import {
  SKYRIVER_EMISSIVE_GAIN,
  SKYRIVER_HASH_GLSL,
  SKYRIVER_OUTPUT_PARS_GLSL,
  applySkyriverFog,
  installSkyriverFogChunks,
  skyriverFogUniforms,
} from './atmosphere';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from './canyonWarp';
import {
  SKYRIVER_DISTRICT_COLOUR_GLSL,
  SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL,
  SKYRIVER_DISTRICT_SATURATION,
  SKYRIVER_DISTRICT_UNIT_HUE,
  SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION,
  SKYRIVER_RENDER_DISTRICT_UNIT_HUE,
  SkyriverDistrictColourSwitch,
  deriveSkyriverDistrictModel,
  skyriverAltitudeStratumAt,
  skyriverLinearY,
  skyriverRecolorPreservingY,
  skyriverSpatialDistrictAt,
  type SkyriverDistrictHue,
  type SkyriverDistrictModel,
  type SkyriverLinearRgb,
} from './districts';
import { skyriverDeclareStageRole } from './stageRoles';
import { SKYRIVER_COMPONENT_TOWER } from '../world/componentKind';
import { deriveCitySolids } from '../world/solids';
import { skyMath } from '../world/pinnedMath';
import { skyriverSolidQueryFor, type SkyriverSolidComponent } from '../world/solidQuery';
import { deriveAvenueBoxRows } from '../world/cityGeometry';
import { SKYRIVER_FLIGHT_BOUNDS } from '../world/flightBounds';
import { URBAN_GRID_RIM_EXTENT_M } from '../world/urbanGrid';

export const SKYRIVER_SANDBOX_PAD_COUNT = 16;
export const SKYRIVER_SANDBOX_GATE_COUNT = 12;

export const SANDBOX_KIND_ABYSS_DECK = 0;
export const SANDBOX_KIND_INFILL_TOWER = 1;
export const SANDBOX_KIND_OUTER_BAND = 2;
export const SANDBOX_KIND_OUTER_CROWN = 3;
export const SANDBOX_KIND_OUTER_BRIDGE = 4;
export const SANDBOX_KIND_OUTER_SIGN = 5;
export const SANDBOX_KIND_LANDING_PAD = 6;
export const SANDBOX_KIND_PAD_PYLON = 7;
export const SANDBOX_KIND_SKY_GATE = 8;

/**
 * Scenery kinds 1 to 5 have no collision. A player can fly into them, so an instance of these kinds
 * is emitted only when its box lies outside the reachable region. Kinds 0, 6, 7 and 8 are not
 * affected.
 */
export const SANDBOX_SCENERY_KIND_MIN = SANDBOX_KIND_INFILL_TOWER;
export const SANDBOX_SCENERY_KIND_MAX = SANDBOX_KIND_OUTER_SIGN;
/** Clearance between a scenery box and the flight bounds, metres. */
export const SANDBOX_SCENERY_FLIGHT_CLEARANCE_M = 200;

export interface SkyriverLandingPad {
  readonly index: number;
  readonly id: string;
  readonly label: string;
  readonly districtLabel: string;
  readonly stratumLabel: string;
  readonly primary: SkyriverDistrictHue;
  readonly paletteId: number;
  readonly x: number;
  /** Exact top Y of the host collision tower; shuttle hull radius 14 m touches down near roofY + 14. */
  readonly roofY: number;
  readonly z: number;
  readonly radiusM: number;
  readonly headingRad: number;
}

export interface SkyriverSkyGate {
  readonly index: number;
  readonly id: string;
  readonly label: string;
  readonly districtLabel: string;
  readonly stratumLabel: string;
  readonly primary: SkyriverDistrictHue;
  readonly paletteId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly headingRad: number;
  /** Capture radius from gate centre for pass-through registration, metres. */
  readonly triggerRadiusM: number;
}

export interface SkyriverSandboxInstance {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly headingRad: number;
  readonly kind: number;
  readonly paletteId: number;
  readonly seed: number;
  readonly landmarkIndex: number;
  readonly rgb: SkyriverLinearRgb;
}

export interface SkyriverSandboxCityPlan {
  readonly seed: number;
  readonly instances: readonly SkyriverSandboxInstance[];
  readonly landingPads: readonly SkyriverLandingPad[];
  readonly skyGates: readonly SkyriverSkyGate[];
  readonly lightSources: readonly SkyriverLightSource[];
  /**
   * `abyssDecks`, `infillTowers`, `outerGreebles` and `outerSigns` count the scenery generated
   * before the reachable-region filter. `removedSceneryInstances` counts the instances the filter
   * dropped. `totalInstances` counts the instances emitted.
   */
  readonly counts: {
    readonly abyssDecks: number;
    readonly infillTowers: number;
    readonly outerGreebles: number;
    readonly outerSigns: number;
    readonly landingPads: number;
    readonly skyGates: number;
    readonly totalInstances: number;
    readonly removedSceneryInstances: number;
  };
}

function hash1(n: number): number {
  const s = skyMath.sin(n * 127.1) * 43758.5453123;
  return s - Math.floor(s);
}

function hueBaseColor(primary: SkyriverDistrictHue, variant: number): SkyriverLinearRgb {
  if (primary === 'magenta') {
    return variant > 0.82 ? [0.18, 0.92, 0.98] : [1.0, 0.16, 0.64];
  }
  if (primary === 'amber') {
    return variant > 0.84 ? [0.22, 0.96, 0.44] : [1.0, 0.56, 0.14];
  }
  return variant > 0.84 ? [0.96, 0.24, 0.68] : [0.16, 0.88, 1.0];
}

interface ParsedTowerSolid {
  readonly component: SkyriverSolidComponent;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly topY: number;
  readonly headingRad: number;
}

function parseTowerSolid(component: SkyriverSolidComponent): ParsedTowerSolid | null {
  if (component.sourceKind !== SKYRIVER_COMPONENT_TOWER) return null;
  const m = component.matrix;
  const sx = skyMath.hypot(m[0]!, m[2]!);
  const sy = m[5]!;
  const sz = skyMath.hypot(m[8]!, m[10]!);
  if (!(sx > 8 && sy > 20 && sz > 8)) return null;
  const x = m[12]!;
  const y = m[13]!;
  const z = m[14]!;
  const headingRad = skyMath.atan2(m[8]!, m[10]!);
  return {
    component,
    x,
    y,
    z,
    sx,
    sy,
    sz,
    topY: y + sy * 0.5,
    headingRad,
  };
}

/**
 * True when a scenery box lies outside the reachable region. The box is the footprint of a
 * `sx` by `sz` rectangle at (x, z), turned by `headingRad` about Y, and its axis-aligned bound is
 * used. The reachable region is the flight bounds grown by the clearance, in x and z, together with
 * the urban rim square of half-size `URBAN_GRID_RIM_EXTENT_M` about the origin. A box is clear when
 * it does not overlap that region.
 */
export function sandboxSceneryBoxClearsReachable(
  x: number,
  z: number,
  sx: number,
  sz: number,
  headingRad: number,
): boolean {
  const c = Math.abs(skyMath.cos(headingRad));
  const s = Math.abs(skyMath.sin(headingRad));
  const halfX = 0.5 * (c * sx + s * sz);
  const halfZ = 0.5 * (s * sx + c * sz);
  const minX = x - halfX;
  const maxX = x + halfX;
  const minZ = z - halfZ;
  const maxZ = z + halfZ;
  const m = SANDBOX_SCENERY_FLIGHT_CLEARANCE_M;
  const b = SKYRIVER_FLIGHT_BOUNDS;
  const clearOfFlight = minX >= b.maxX + m || maxX <= b.minX - m || minZ >= b.maxZ + m || maxZ <= b.minZ - m;
  const r = URBAN_GRID_RIM_EXTENT_M;
  const clearOfRim = minX >= r || maxX <= -r || minZ >= r || maxZ <= -r;
  return clearOfFlight && clearOfRim;
}

const planCache = new Map<number, SkyriverSandboxCityPlan>();

/**
 * Deterministically builds the open-city sandbox architecture, abyss floor, outer infill ring,
 * outer-block signs/greebles, 16 Rooftop Landing Pads, and 12 Sky-Gates for a layout.
 */
export function deriveSandboxCityPlan(layout: SkyriverCityLayout): SkyriverSandboxCityPlan {
  const cached = planCache.get(layout.seed);
  if (cached !== undefined) return cached;

  const seed = layout.seed;
  const districts: SkyriverDistrictModel = deriveSkyriverDistrictModel(seed);
  const avenueRows = deriveAvenueBoxRows(layout);
  // Scenery (the infill ring) clears the avenue. Scenery kinds 1 to 5 also have no collision, so
  // pushInstance drops every one that stands in the reachable region. Pads and sky-gates are flight
  // contact, so they clear every solid, urban boxes included.
  const avenueQuery = skyriverSolidQueryFor(avenueRows);
  const airQuery = skyriverSolidQueryFor(layout.boxes);
  const instances: SkyriverSandboxInstance[] = [];
  const lightSources: SkyriverLightSource[] = [];

  let abyssDecks = 0;
  let infillTowers = 0;
  let outerGreebles = 0;
  let outerSigns = 0;
  let signLightsGenerated = 0;
  let removedSceneryInstances = 0;
  // The one push point for every instance. Scenery kinds that have no collision are dropped when
  // they stand in the reachable region. The counters above count what was generated, so the
  // emitted set is the generated set minus the removed instances.
  const pushInstance = (inst: SkyriverSandboxInstance): void => {
    if (inst.kind >= SANDBOX_SCENERY_KIND_MIN && inst.kind <= SANDBOX_SCENERY_KIND_MAX
      && !sandboxSceneryBoxClearsReachable(inst.x, inst.z, inst.sx, inst.sz, inst.headingRad)) {
      removedSceneryInstances += 1;
      return;
    }
    instances.push(inst);
  };

  // 1. City-wide Abyss Industrial Megastructure Floor (y = -2825 .. -2585 m) grounding -2600 m tower roots.
  const gridCells = 16;
  const gridSpanM = 29600;
  const cellStepM = gridSpanM / gridCells;
  for (let gx = 0; gx < gridCells; gx += 1) {
    for (let gz = 0; gz < gridCells; gz += 1) {
      const idx = gx * gridCells + gz;
      const h = hash1(seed * 0.017 + idx * 3.71);
      const cx = -gridSpanM * 0.5 + (gx + 0.5) * cellStepM;
      const cz = -gridSpanM * 0.5 + (gz + 0.5) * cellStepM;
      const spatial = skyriverSpatialDistrictAt(districts, cx, cz);
      const deckTopY = -2584 - h * 14;
      const deckHeight = 230;
      pushInstance({
        x: cx,
        y: deckTopY - deckHeight * 0.5,
        z: cz,
        sx: cellStepM * 0.965,
        sy: deckHeight,
        sz: cellStepM * 0.965,
        headingRad: 0,
        kind: SANDBOX_KIND_ABYSS_DECK,
        paletteId: spatial.paletteId,
        seed: h,
        landmarkIndex: -1,
        rgb: hueBaseColor(spatial.primary, h),
      });
      abyssDecks += 1;

      // Illuminated abyss conduit superstructure ribs every third cell.
      if ((gx + gz) % 3 === 0) {
        const ribAlongX = h > 0.5;
        pushInstance({
          x: cx + (hash1(idx * 5.13 + 1.7) - 0.5) * 280,
          y: -2558,
          z: cz + (hash1(idx * 7.91 + 2.3) - 0.5) * 280,
          sx: ribAlongX ? cellStepM * 0.88 : 110,
          sy: 52,
          sz: ribAlongX ? 110 : cellStepM * 0.88,
          headingRad: 0,
          kind: SANDBOX_KIND_ABYSS_DECK,
          paletteId: spatial.paletteId,
          seed: hash1(idx * 11.3 + 0.4),
          landmarkIndex: -1,
          rgb: hueBaseColor(spatial.primary, 0.2),
        });
        abyssDecks += 1;
      }
    }
  }

  // Compute loop centroid for radial infill and outer landmark distribution.
  const loopWarp: WarpOut = { x: 0, z: 0, heading: 0 };
  let centroidX = 0;
  let centroidZ = 0;
  for (let s = 0; s < 64; s += 1) {
    warpCanyon(0, (s * CANYON_LOOP_LENGTH_M) / 64, loopWarp);
    centroidX += loopWarp.x;
    centroidZ += loopWarp.z;
  }
  centroidX /= 64;
  centroidZ /= 64;

  // 2. Outer-Ring Infill Monoliths bridging the 4.8-8.3 km radial gap.
  const infillCandidates = 520;
  for (let i = 0; i < infillCandidates && infillTowers < 240; i += 1) {
    const b = seed * 0.031 + i * 13.37;
    const angle = hash1(b + 1.1) * Math.PI * 2;
    const radius = 5200 + hash1(b + 2.7) * 4400;
    const x = centroidX + skyMath.sin(angle) * radius;
    const z = centroidZ + skyMath.cos(angle) * radius;
    if (Math.abs(x) > 13800 || Math.abs(z) > 13800) continue;
    const spatial = skyriverSpatialDistrictAt(districts, x, z);
    if (spatial.corridorDistanceM < 4750 || spatial.corridorDistanceM > 8400) continue;
    if (avenueQuery.gap(x, 600, z) < 185) continue;

    const width = 130 + hash1(b + 4.3) * 150;
    const depth = 130 + hash1(b + 5.9) * 150;
    const topY = 780 + hash1(b + 7.1) * 1950;
    const baseY = -2600;
    const sy = topY - baseY;
    const heading = (hash1(b + 9.4) - 0.5) * 0.45;
    const sVal = hash1(b + 11.8);
    pushInstance({
      x,
      y: baseY + sy * 0.5,
      z,
      sx: width,
      sy,
      sz: depth,
      headingRad: heading,
      kind: SANDBOX_KIND_INFILL_TOWER,
      paletteId: spatial.paletteId,
      seed: sVal,
      landmarkIndex: -1,
      rgb: hueBaseColor(spatial.primary, sVal),
    });
    infillTowers += 1;

    // Stepped upper crown tier on taller infill monoliths.
    if (topY > 1550) {
      const crownH = 220 + hash1(b + 15.2) * 320;
      pushInstance({
        x,
        y: topY + crownH * 0.5 - 8,
        z,
        sx: width * 0.64,
        sy: crownH,
        sz: depth * 0.64,
        headingRad: heading,
        kind: SANDBOX_KIND_INFILL_TOWER,
        paletteId: spatial.paletteId,
        seed: hash1(b + 17.6),
        landmarkIndex: -1,
        rgb: hueBaseColor(spatial.primary, sVal),
      });
      infillTowers += 1;
    }
  }

  // Parse outer solid towers for architectural greebles, outer signs, and rooftop landing pads.
  const outerTowers: (ParsedTowerSolid & {
    readonly corridorDistanceM: number;
    readonly districtLabel: string;
    readonly primary: SkyriverDistrictHue;
    readonly paletteId: number;
  })[] = [];
  const corridorTowers: (ParsedTowerSolid & {
    readonly corridorDistanceM: number;
    readonly districtLabel: string;
    readonly primary: SkyriverDistrictHue;
    readonly paletteId: number;
  })[] = [];

  for (let i = 0; i < avenueRows.length; i += 1) {
    const parsed = parseTowerSolid(avenueRows[i]!);
    if (parsed === null) continue;
    const spatial = skyriverSpatialDistrictAt(districts, parsed.x, parsed.z);
    const enriched = {
      ...parsed,
      corridorDistanceM: spatial.corridorDistanceM,
      districtLabel: spatial.label,
      primary: spatial.primary,
      paletteId: spatial.paletteId,
    };
    if (spatial.corridorDistanceM > 560) {
      outerTowers.push(enriched);
    } else {
      corridorTowers.push(enriched);
    }
  }

  // 3. Outer-Block Greebles & 4. Outer-District Neon Sign Blades.
  const outerStride = Math.max(1, Math.floor(outerTowers.length / 720));
  const selectedOuterForBridges: typeof outerTowers = [];
  for (let idx = 0; idx < outerTowers.length; idx += outerStride) {
    const tower = outerTowers[idx]!;
    if (tower.sx < 34 || tower.sz < 34 || tower.topY < -200) continue;
    const h = hash1(seed * 0.053 + tower.component.id * 1.91);
    const baseHue = hueBaseColor(tower.primary, h);

    // Illuminated setback collar band near upper third.
    if (tower.sy > 320 && outerGreebles < 1350) {
      const bandY = tower.topY - Math.min(tower.sy * 0.22, 240);
      pushInstance({
        x: tower.x,
        y: bandY,
        z: tower.z,
        sx: tower.sx + 5.5,
        sy: 11,
        sz: tower.sz + 5.5,
        headingRad: tower.headingRad,
        kind: SANDBOX_KIND_OUTER_BAND,
        paletteId: tower.paletteId,
        seed: h,
        landmarkIndex: -1,
        rgb: baseHue,
      });
      outerGreebles += 1;
    }

    // Rooftop mechanical penthouse + aviation beacon spire on non-pad towers (filtered below if needed,
    // so keep penthouse offset to one corner to leave central pads clear, or skip towers eligible for pads).
    if (h > 0.42 && tower.topY < 3500 && outerGreebles < 1350 && (tower.sx < 58 || h > 0.72)) {
      const phH = 22 + hash1(h * 41.3) * 34;
      const c = skyMath.cos(tower.headingRad);
      const s = skyMath.sin(tower.headingRad);
      const ox = tower.sx * 0.22;
      const oz = tower.sz * 0.22;
      const wx = tower.x + ox * c + oz * s;
      const wz = tower.z - ox * s + oz * c;
      pushInstance({
        x: wx,
        y: tower.topY + phH * 0.5 - 1,
        z: wz,
        sx: tower.sx * 0.34,
        sy: phH,
        sz: tower.sz * 0.34,
        headingRad: tower.headingRad,
        kind: SANDBOX_KIND_OUTER_CROWN,
        paletteId: tower.paletteId,
        seed: hash1(h * 19.7),
        landmarkIndex: -1,
        rgb: baseHue,
      });
      // Red warning beacon mast above penthouse.
      const spireH = 38 + hash1(h * 73.1) * 58;
      pushInstance({
        x: wx,
        y: tower.topY + phH + spireH * 0.5 - 2,
        z: wz,
        sx: 2.6,
        sy: spireH,
        sz: 2.6,
        headingRad: tower.headingRad,
        kind: SANDBOX_KIND_OUTER_CROWN,
        paletteId: tower.paletteId,
        seed: 0.95,
        landmarkIndex: -1,
        rgb: [2.4, 0.24, 0.18],
      });
      outerGreebles += 2;
    }

    if (selectedOuterForBridges.length < 360) selectedOuterForBridges.push(tower);

    // Outer-district facade neon sign blade.
    if (tower.corridorDistanceM > 640 && tower.sy > 380 && outerSigns < 340 && hash1(h * 29.3 + 0.7) > 0.34) {
      const vertical = hash1(h * 61.7) > 0.35;
      const signW = vertical ? 14 + hash1(h * 13.1) * 14 : Math.min(tower.sx * 0.74, 62);
      const signH = vertical ? Math.min(tower.sy * 0.26, 135) : 16 + hash1(h * 17.9) * 14;
      const signY = tower.topY - signH * 0.65 - 28 - hash1(h * 23.7) * Math.min(420, tower.sy * 0.35);
      const faceSign = hash1(h * 31.1) > 0.5 ? 1 : -1;
      const fwdX = skyMath.sin(tower.headingRad) * faceSign;
      const fwdZ = skyMath.cos(tower.headingRad) * faceSign;
      const standoff = tower.sz * 0.5 + 1.1;
      const sxPos = tower.x + fwdX * standoff;
      const szPos = tower.z + fwdZ * standoff;
      const signRgb = hueBaseColor(tower.primary, hash1(h * 89.3));

      pushInstance({
        x: sxPos,
        y: signY,
        z: szPos,
        sx: signW,
        sy: signH,
        sz: 1.4,
        headingRad: tower.headingRad,
        kind: SANDBOX_KIND_OUTER_SIGN,
        paletteId: tower.paletteId,
        seed: h,
        landmarkIndex: -1,
        rgb: signRgb,
      });
      outerSigns += 1;

      // Register brightest outer signs into the volumetric light source pool. The cap counts the
      // signs generated, and a light is kept only with its sign, so no light outlives its sign.
      const signLightGenerated = signLightsGenerated < 180;
      if (signLightGenerated) signLightsGenerated += 1;
      if (signLightGenerated && sandboxSceneryBoxClearsReachable(sxPos, szPos, signW, 1.4, tower.headingRad)) {
        const unitHue = SKYRIVER_DISTRICT_UNIT_HUE[tower.primary];
        const legacy: SkyriverLinearRgb = [
          signRgb[0] * 1.35 * SKYRIVER_EMISSIVE_GAIN,
          signRgb[1] * 1.35 * SKYRIVER_EMISSIVE_GAIN,
          signRgb[2] * 1.35 * SKYRIVER_EMISSIVE_GAIN,
        ];
        const emission = skyriverRecolorPreservingY(legacy, unitHue, SKYRIVER_DISTRICT_SATURATION.sign);
        lightSources.push({
          id: `sandbox-sign:${tower.component.id}:${outerSigns}`,
          role: 'ordinary-sign',
          districtId: tower.paletteId,
          x: sxPos,
          y: signY,
          z: szPos,
          sizeM: [signW, signH, 0],
          axis: vertical ? [0, 1, 0] : [skyMath.cos(tower.headingRad), 0, -skyMath.sin(tower.headingRad)],
          emission,
          legacyEmission: legacy,
        });
      }
    }
  }

  // Outer-block elevated skybridges connecting neighbouring outer towers.
  let bridgesBuilt = 0;
  for (let i = 0; i < selectedOuterForBridges.length && bridgesBuilt < 140; i += 1) {
    const a = selectedOuterForBridges[i]!;
    for (let j = i + 1; j < selectedOuterForBridges.length; j += 1) {
      const b = selectedOuterForBridges[j]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = skyMath.hypot(dx, dz);
      if (dist < 110 || dist > 290) continue;
      const sharedTop = Math.min(a.topY, b.topY);
      if (sharedTop < 260) continue;
      const bridgeY = sharedTop - 90 - hash1(a.component.id * 3.1 + b.component.id) * 180;
      const heading = skyMath.atan2(dx, dz);
      pushInstance({
        x: (a.x + b.x) * 0.5,
        y: bridgeY,
        z: (a.z + b.z) * 0.5,
        sx: 16,
        sy: 11,
        sz: dist,
        headingRad: heading,
        kind: SANDBOX_KIND_OUTER_BRIDGE,
        paletteId: a.paletteId,
        seed: hash1(a.component.id * 0.77 + j),
        landmarkIndex: -1,
        rgb: hueBaseColor(a.primary, 0.35),
      });
      bridgesBuilt += 1;
      outerGreebles += 1;
      break;
    }
  }

  // 5. 16 Discoverable Rooftop Landing Pads on real unobstructed solid tower roofs.
  const landingPads: SkyriverLandingPad[] = [];
  const padMinSepSq = 1050 * 1050;
  const padPool = [...corridorTowers, ...outerTowers]
    .filter((t) => t.sx >= 56 && t.sz >= 56 && t.topY >= 140 && t.topY <= 3260
      && Math.abs(t.x) <= 13200 && Math.abs(t.z) <= 13200)
    .sort((a, b) => hash1(seed * 0.113 + a.component.id * 7.3) - hash1(seed * 0.113 + b.component.id * 7.3));

  const trySelectPads = (wantOuter: boolean, limit: number): void => {
    for (const candidate of padPool) {
      if (landingPads.length >= limit) break;
      const isOuter = candidate.corridorDistanceM > 900;
      if (isOuter !== wantOuter) continue;
      let tooClose = false;
      for (const existing of landingPads) {
        const dx = candidate.x - existing.x;
        const dz = candidate.z - existing.z;
        if (dx * dx + dz * dz < padMinSepSq) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      // Ensure clear vertical approach column above the rooftop (no upper setback tier or overhang).
      if (airQuery.gap(candidate.x, candidate.topY + 28, candidate.z) < 25) continue;
      if (airQuery.gap(candidate.x, candidate.topY + 72, candidate.z) < 48) continue;

      const index = landingPads.length;
      const stratum = skyriverAltitudeStratumAt(candidate.topY);
      const code = `PAD-${String(index + 1).padStart(2, '0')}`;
      const pad: SkyriverLandingPad = Object.freeze({
        index,
        id: `pad-${index + 1}`,
        label: `${code} ${candidate.districtLabel}`,
        districtLabel: candidate.districtLabel,
        stratumLabel: stratum.label,
        primary: candidate.primary,
        paletteId: candidate.paletteId,
        x: candidate.x,
        roofY: candidate.topY,
        z: candidate.z,
        radiusM: 28,
        headingRad: candidate.headingRad,
      });
      landingPads.push(pad);

      // Visual landing deck flush on the tower roof + 4 corner beacon pylons.
      const deckSize = Math.min(50, Math.min(candidate.sx, candidate.sz) * 0.82);
      const padColor = hueBaseColor(candidate.primary, 0.1);
      pushInstance({
        x: pad.x,
        y: pad.roofY + 0.9,
        z: pad.z,
        sx: deckSize,
        sy: 1.8,
        sz: deckSize,
        headingRad: pad.headingRad,
        kind: SANDBOX_KIND_LANDING_PAD,
        paletteId: pad.paletteId,
        seed: index / SKYRIVER_SANDBOX_PAD_COUNT,
        landmarkIndex: index,
        rgb: padColor,
      });

      const cornerOffset = deckSize * 0.45;
      const c = skyMath.cos(pad.headingRad);
      const s = skyMath.sin(pad.headingRad);
      for (const [cxOff, czOff] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const lx = cxOff * cornerOffset;
        const lz = czOff * cornerOffset;
        pushInstance({
          x: pad.x + lx * c + lz * s,
          y: pad.roofY + 6.5,
          z: pad.z - lx * s + lz * c,
          sx: 2.4,
          sy: 12,
          sz: 2.4,
          headingRad: pad.headingRad,
          kind: SANDBOX_KIND_PAD_PYLON,
          paletteId: pad.paletteId,
          seed: (index + 1) * 0.13,
          landmarkIndex: index,
          rgb: padColor,
        });
      }

      // Volumetric light source so the landing pad illuminates surrounding mist and towers.
      const unitHue = SKYRIVER_DISTRICT_UNIT_HUE[pad.primary];
      const legacy: SkyriverLinearRgb = [0.75, 0.88, 1.05];
      const emission = skyriverRecolorPreservingY(legacy, unitHue, SKYRIVER_DISTRICT_SATURATION.trimLarge);
      lightSources.push({
        id: `sandbox-pad:${pad.id}`,
        role: 'trim-flood',
        districtId: pad.paletteId,
        x: pad.x,
        y: pad.roofY + 4,
        z: pad.z,
        sizeM: [deckSize, 8, deckSize],
        axis: [0, 1, 0],
        emission,
        legacyEmission: legacy,
      });
    }
  };

  // 5 corridor rooftop pads + 11 outer 2D metropolitan rooftop pads = 16 total.
  trySelectPads(false, 5);
  trySelectPads(true, SKYRIVER_SANDBOX_PAD_COUNT);
  if (landingPads.length < SKYRIVER_SANDBOX_PAD_COUNT) {
    trySelectPads(false, SKYRIVER_SANDBOX_PAD_COUNT);
  }

  // 6. 12 Discoverable Aerial Sky-Gates in verified clear airspace across all vertical strata & districts.
  const skyGates: SkyriverSkyGate[] = [];
  const gateMinSepSq = 1150 * 1150;
  const gateAltBands: readonly [number, number][] = [
    [820, 1480],    // Mid-city skyway gates
    [260, 720],     // Low canyon avenue gates
    [1850, 2950],   // High spire / Cloud Crown gates
    [-2150, -950],  // Abyss / Deep Trench dive gates
  ];

  let slotAttempts = 0;
  for (let attempt = 0; attempt < 1600 && skyGates.length < SKYRIVER_SANDBOX_GATE_COUNT; attempt += 1) {
    slotAttempts += 1;
    const b = seed * 0.089 + attempt * 17.63;
    const bandIdx = (skyGates.length + Math.floor(slotAttempts / 120)) % gateAltBands.length;
    const band = gateAltBands[bandIdx]!;
    const y = band[0] + hash1(b + 1.9) * (band[1] - band[0]);
    let x = 0;
    let z = 0;
    let heading = 0;
    // First 3 gates weave along the main corridor; remaining 9 span the outer 2D metropolitan sectors and abyss ring.
    if (skyGates.length < 3 && band[0] >= 0) {
      const routeV = ((skyGates.length + 0.25) / 3) * CANYON_LOOP_LENGTH_M + (hash1(b + 3.1) - 0.5) * 1400;
      const lateral = (hash1(b + 4.7) - 0.5) * 520;
      warpCanyon(lateral, routeV, loopWarp);
      x = loopWarp.x;
      z = loopWarp.z;
      heading = loopWarp.heading;
    } else {
      const sectorAngle = ((skyGates.length - 3) / 9) * Math.PI * 2 + (hash1(b + 5.3) - 0.5) * 0.85;
      const minR = band[0] < 0 ? 4800 : 2400;
      const spanR = band[0] < 0 ? 4600 : 6400;
      const radius = minR + hash1(b + 6.9) * spanR;
      x = centroidX + skyMath.sin(sectorAngle) * radius;
      z = centroidZ + skyMath.cos(sectorAngle) * radius;
      heading = sectorAngle + Math.PI * 0.5;
    }
    if (Math.abs(x) > 13000 || Math.abs(z) > 13000) continue;
    if (airQuery.gap(x, y, z) < 76) continue;

    let tooClose = false;
    for (const existing of skyGates) {
      const dx = x - existing.x;
      const dz = z - existing.z;
      if (dx * dx + dz * dz < gateMinSepSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const index = skyGates.length;
    const spatial = skyriverSpatialDistrictAt(districts, x, z);
    const stratum = skyriverAltitudeStratumAt(y);
    const code = `GATE-${String(index + 1).padStart(2, '0')}`;
    const gate: SkyriverSkyGate = Object.freeze({
      index,
      id: `gate-${index + 1}`,
      label: `${code} ${spatial.label}`,
      districtLabel: spatial.label,
      stratumLabel: stratum.label,
      primary: spatial.primary,
      paletteId: spatial.paletteId,
      x,
      y,
      z,
      headingRad: heading,
      triggerRadiusM: 38,
    });
    skyGates.push(gate);
    slotAttempts = 0;

    // Build 4-bar monumental glowing portal frame (66 m x 66 m clear opening).
    const span = 68;
    const barThick = 4.6;
    const barDepth = 8.5;
    const half = span * 0.5;
    const c = skyMath.cos(heading);
    const s = skyMath.sin(heading);
    const gateRgb = hueBaseColor(spatial.primary, 0.05);

    // Left and right vertical pylons in the gate plane (right vector = (cos h, 0, -sin h)).
    for (const side of [-1, 1] as const) {
      pushInstance({
        x: x + side * half * c,
        y,
        z: z - side * half * s,
        sx: barThick,
        sy: span + barThick,
        sz: barDepth,
        headingRad: heading,
        kind: SANDBOX_KIND_SKY_GATE,
        paletteId: spatial.paletteId,
        seed: (index + 1) * 0.17,
        landmarkIndex: index,
        rgb: gateRgb,
      });
    }
    // Top and bottom crossbars.
    for (const vert of [-1, 1] as const) {
      pushInstance({
        x,
        y: y + vert * half,
        z,
        sx: span + barThick,
        sy: barThick,
        sz: barDepth,
        headingRad: heading,
        kind: SANDBOX_KIND_SKY_GATE,
        paletteId: spatial.paletteId,
        seed: (index + 1) * 0.17 + 0.5,
        landmarkIndex: index,
        rgb: gateRgb,
      });
    }
  }

  const plan: SkyriverSandboxCityPlan = Object.freeze({
    seed,
    instances: Object.freeze(instances),
    landingPads: Object.freeze(landingPads),
    skyGates: Object.freeze(skyGates),
    lightSources: Object.freeze(lightSources),
    counts: Object.freeze({
      abyssDecks,
      infillTowers,
      outerGreebles,
      outerSigns,
      landingPads: landingPads.length,
      skyGates: skyGates.length,
      totalInstances: instances.length,
      removedSceneryInstances,
    }),
  });
  planCache.set(seed, plan);
  return plan;
}

/** Installs a precomputed SkyriverSandboxCityPlan for a seed, bound to the physical solids digest. */
export function installSandboxCityPlan(
  seed: number,
  solidsDigest: string,
  plan: SkyriverSandboxCityPlan,
): SkyriverSandboxCityPlan {
  if (!Number.isInteger(seed) || plan.seed !== seed || !/^[0-9a-f]{16}$/.test(solidsDigest)) {
    throw new Error('SKYRIVER_SANDBOX_PLAN_SEAL_INVALID');
  }
  const solids = deriveCitySolids(seed);
  if (solidsDigest !== solids.digest) {
    throw new Error(`SKYRIVER_SANDBOX_PLAN_SEAL_SOLIDS:${seed}:${solidsDigest}:${solids.digest}`);
  }
  const frozen: SkyriverSandboxCityPlan = Object.freeze({
    seed: plan.seed,
    instances: Object.freeze(plan.instances),
    landingPads: Object.freeze(plan.landingPads),
    skyGates: Object.freeze(plan.skyGates),
    lightSources: Object.freeze(plan.lightSources),
    counts: Object.freeze({ ...plan.counts }),
  });
  planCache.set(seed, frozen);
  return frozen;
}

const SANDBOX_VERTEX = /* glsl */ `
attribute vec4 aSandboxMeta; // x: kind, y: paletteId, z: seed, w: landmarkIndex
attribute vec3 aSandboxColor;
attribute vec3 aSandboxScale;

varying vec3 vLocalPos;
varying vec3 vNormalLocal;
varying vec3 vWorldPos;
varying vec3 vScaleM;
varying vec4 vMeta;
varying vec3 vBaseColor;

#include <fog_pars_vertex>

void main() {
  vLocalPos = position;
  vNormalLocal = normal;
  vScaleM = aSandboxScale;
  vMeta = aSandboxMeta;
  vBaseColor = aSandboxColor;

  vec4 world = modelMatrix * instanceMatrix * vec4( position, 1.0 );
  vWorldPos = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  #ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vSkyFogHeight = world.y;
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`;

const SANDBOX_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uEmissiveGain;
uniform float uPadVisited[ ${SKYRIVER_SANDBOX_PAD_COUNT} ];
uniform float uGateCleared[ ${SKYRIVER_SANDBOX_GATE_COUNT} ];

varying vec3 vLocalPos;
varying vec3 vNormalLocal;
varying vec3 vWorldPos;
varying vec3 vScaleM;
varying vec4 vMeta;
varying vec3 vBaseColor;

${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}
${SKYRIVER_DISTRICT_COLOUR_GLSL}
${SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL}
#include <fog_pars_fragment>

float lookupPadVisited( float idx ) {
  if ( idx < -0.5 ) return 0.0;
  float state = uPadVisited[ 0 ];
  for ( int i = 1; i < ${SKYRIVER_SANDBOX_PAD_COUNT}; i ++ ) {
    state = mix( state, uPadVisited[ i ], step( float( i ) - 0.5, idx ) );
  }
  return state;
}

float lookupGateCleared( float idx ) {
  if ( idx < -0.5 ) return 0.0;
  float state = uGateCleared[ 0 ];
  for ( int i = 1; i < ${SKYRIVER_SANDBOX_GATE_COUNT}; i ++ ) {
    state = mix( state, uGateCleared[ i ], step( float( i ) - 0.5, idx ) );
  }
  return state;
}

void main() {
  float kind = vMeta.x;
  float district = vMeta.y;
  float seed = vMeta.z;
  float landmarkIdx = vMeta.w;

  float upFace = step( 0.5, vNormalLocal.y );
  float downFace = step( 0.5, -vNormalLocal.y );
  float sideFace = 1.0 - max( upFace, downFace );

  // Dark wet Brutalist concrete base matching SkyriverCity.
  vec3 concrete = vec3( 0.0055, 0.0068, 0.0095 ) * ( 0.75 + 0.45 * upFace );
  vec3 emission = vec3( 0.0 );

  if ( kind < 0.5 ) {
    // Kind 0: Abyss industrial megastructure floor deck & reactor conduits.
    vec2 deckGrid = fract( vWorldPos.xz / 92.0 );
    float seamX = smoothstep( 0.035, 0.0, abs( deckGrid.x - 0.5 ) );
    float seamZ = smoothstep( 0.035, 0.0, abs( deckGrid.y - 0.5 ) );
    float cellHash = skyHash12( floor( vWorldPos.xz / 92.0 ) + seed * 17.0 );
    float ventLit = step( 0.68, cellHash ) * max( seamX, seamZ ) * upFace;
    float sideSlit = sideFace * step( 0.72, fract( vWorldPos.y / 18.0 ) ) * step( 0.55, cellHash );
    vec3 abyssWarm = mix( vec3( 1.0, 0.48, 0.14 ), vBaseColor, 0.45 );
    emission = skyriverDistrictTint( abyssWarm * ( ventLit * 0.75 + sideSlit * 0.55 ) * uEmissiveGain, district, DISTRICT_TRIM_LARGE_SATURATION );
    concrete *= 0.85 + 0.35 * skyValueNoise( vWorldPos.xz * 0.015 );
  } else if ( kind < 1.5 ) {
    // Kind 1: Outer-ring infill monoliths with procedural lit window bands.
    float uCoord = abs( vNormalLocal.x ) > 0.5 ? ( vLocalPos.z + 0.5 ) * vScaleM.z : ( vLocalPos.x + 0.5 ) * vScaleM.x;
    float vCoord = vWorldPos.y;
    vec2 cell = floor( vec2( uCoord / 6.5, vCoord / 4.2 ) );
    vec2 local = fract( vec2( uCoord / 6.5, vCoord / 4.2 ) );
    float frame = step( 0.18, local.x ) * step( local.x, 0.82 ) * step( 0.22, local.y ) * step( local.y, 0.80 );
    float roomOn = step( 0.74, skyHash12( cell + seed * 31.7 ) );
    float floorSkip = step( 0.18, fract( cell.y * 0.11 + seed ) );
    vec3 pane = mix( vec3( 1.0, 0.64, 0.28 ), vBaseColor, 0.38 );
    emission = skyriverDistrictTint( pane * ( sideFace * frame * roomOn * floorSkip * 0.52 * uEmissiveGain ), district, DISTRICT_PANE_SATURATION );
  } else if ( kind < 2.5 ) {
    // Kind 2: Outer-block illuminated setback collar band.
    float strip = sideFace * smoothstep( 0.42, 0.12, abs( vLocalPos.y ) );
    float seg = step( 0.22, fract( ( vWorldPos.x + vWorldPos.z ) / 18.0 + seed ) );
    emission = skyriverDistrictTint( vBaseColor * ( strip * seg * 1.15 * uEmissiveGain ), district, DISTRICT_TRIM_LARGE_SATURATION );
  } else if ( kind < 3.5 ) {
    // Kind 3: Outer-block rooftop penthouse or red aviation beacon mast.
    if ( seed > 0.9 ) {
      float tip = smoothstep( 0.22, 0.48, vLocalPos.y );
      float blink = 0.55 + 0.45 * sin( uTime * 3.4 + vWorldPos.x * 0.02 );
      emission = vec3( 2.6, 0.26, 0.18 ) * tip * blink * uEmissiveGain;
    } else {
      float louver = sideFace * step( 0.62, fract( ( vLocalPos.y + 0.5 ) * 5.0 ) );
      emission = skyriverDistrictTint( vBaseColor * ( louver * 0.38 * uEmissiveGain ), district, DISTRICT_PANE_SATURATION );
    }
  } else if ( kind < 4.5 ) {
    // Kind 4: Outer-block elevated skybridge with side transit ribbon & blue underlight.
    float ribbon = sideFace * smoothstep( 0.26, 0.06, abs( vLocalPos.y ) ) * step( 0.28, fract( ( vLocalPos.z + 0.5 ) * vScaleM.z / 9.0 ) );
    vec3 sideGlow = skyriverDistrictTint( vBaseColor * ( ribbon * 1.05 * uEmissiveGain ), district, DISTRICT_TRIM_LARGE_SATURATION );
    vec3 underGlow = vec3( 0.28, 0.62, 1.0 ) * ( downFace * 0.45 * uEmissiveGain );
    emission = sideGlow + underGlow;
  } else if ( kind < 5.5 ) {
    // Kind 5: Outer-district glowing facade neon sign blade.
    vec2 uvSign = vLocalPos.xy + 0.5;
    float border = smoothstep( 0.0, 0.07, min( min( uvSign.x, 1.0 - uvSign.x ), min( uvSign.y, 1.0 - uvSign.y ) ) );
    float glyphRows = vScaleM.y > vScaleM.x ? 7.0 : 2.0;
    float glyphCols = vScaleM.y > vScaleM.x ? 2.0 : 8.0;
    vec2 gCell = floor( uvSign * vec2( glyphCols, glyphRows ) );
    vec2 gLocal = fract( uvSign * vec2( glyphCols, glyphRows ) );
    float glyphBar = step( 0.18, gLocal.x ) * step( gLocal.x, 0.82 ) * step( 0.2, gLocal.y ) * step( gLocal.y, 0.8 );
    float glyphOn = step( 0.28, skyHash12( gCell + seed * 53.1 ) );
    float rim = ( 1.0 - smoothstep( 0.04, 0.11, min( min( uvSign.x, 1.0 - uvSign.x ), min( uvSign.y, 1.0 - uvSign.y ) ) ) ) * border;
    float mask = clamp( glyphBar * glyphOn * border * 0.95 + rim * 0.85, 0.0, 1.0 );
    float pulse = 0.94 + 0.06 * sin( uTime * 2.3 + seed * 19.0 );
    vec3 hot = mix( vBaseColor * vBaseColor * 1.35 + vBaseColor * 0.55, vec3( 1.0 ), 0.12 * mask );
    emission = skyriverDistrictTint( hot * ( ( 0.22 + 1.55 * mask ) * pulse * uEmissiveGain ), district, 0.92 );
  } else if ( kind < 6.5 ) {
    // Kind 6: Discoverable Rooftop Landing Pad deck with concentric beacon rings and H-cross.
    float visited = lookupPadVisited( landmarkIdx );
    vec2 p = vLocalPos.xz * 2.0; // -1 .. 1
    float r = length( p );
    float outerRing = smoothstep( 0.08, 0.02, abs( r - 0.84 ) );
    float innerRing = smoothstep( 0.07, 0.015, abs( r - 0.50 ) );
    float hLeft = step( abs( p.x + 0.20 ), 0.055 ) * step( abs( p.y ), 0.28 );
    float hRight = step( abs( p.x - 0.20 ), 0.055 ) * step( abs( p.y ), 0.28 );
    float hCross = step( abs( p.x ), 0.22 ) * step( abs( p.y ), 0.055 );
    float hGlyph = max( max( hLeft, hRight ), hCross );
    float sweep = 0.72 + 0.28 * sin( uTime * 3.2 - r * 6.0 + landmarkIdx );
    vec3 unvisitedHue = mix( vec3( 1.0, 0.62, 0.14 ), vBaseColor, 0.5 );
    vec3 visitedHue = vec3( 0.22, 1.0, 0.66 );
    vec3 padHue = mix( unvisitedHue, visitedHue, visited );
    float pattern = upFace * ( outerRing * 1.35 + innerRing * 1.05 * sweep + hGlyph * 1.45 ) + sideFace * 0.55;
    emission = padHue * ( pattern * 1.45 * uEmissiveGain );
  } else if ( kind < 7.5 ) {
    // Kind 7: Landing Pad corner approach beacon pylon.
    float visited = lookupPadVisited( landmarkIdx );
    float cap = smoothstep( 0.05, 0.45, vLocalPos.y );
    float pulse = 0.65 + 0.35 * sin( uTime * 4.2 + landmarkIdx * 1.7 );
    vec3 padHue = mix( vec3( 1.0, 0.58, 0.16 ), vec3( 0.22, 1.0, 0.66 ), visited );
    emission = padHue * ( cap * pulse * 2.1 * uEmissiveGain );
  } else {
    // Kind 8: Discoverable Aerial Sky-Gate portal frame bar.
    float cleared = lookupGateCleared( landmarkIdx );
    float chevron = 0.65 + 0.35 * sin( ( vLocalPos.x * vScaleM.x + vLocalPos.y * vScaleM.y ) * 0.35 - uTime * 4.5 );
    float core = smoothstep( 0.52, 0.08, abs( vLocalPos.z ) );
    vec3 activeHue = mix( vec3( 1.0, 0.24, 0.72 ), vBaseColor, 0.45 );
    vec3 clearedHue = vec3( 0.24, 1.0, 0.74 );
    vec3 gateHue = mix( activeHue, clearedHue, cleared );
    emission = gateHue * ( ( 0.65 + 1.15 * core * chevron ) * 1.55 * uEmissiveGain );
  }

  vec3 colour = concrete + emission;
  #ifdef USE_FOG
    colour = skyriverDistanceGrade( colour, vFogDepth, 0.0 );
  #endif
  gl_FragColor = vec4( colour, 1.0 );

  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <dithering_fragment>
}
`;

export interface SkyriverSandboxCityOptions {
  readonly layout: SkyriverCityLayout;
  readonly colourSwitch: SkyriverDistrictColourSwitch;
}

export class SkyriverSandboxCity {
  readonly plan: SkyriverSandboxCityPlan;
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;

  private readonly padVisitedUniform = new Float32Array(SKYRIVER_SANDBOX_PAD_COUNT);
  private readonly gateClearedUniform = new Float32Array(SKYRIVER_SANDBOX_GATE_COUNT);
  private readonly districts: SkyriverDistrictModel;

  constructor({ layout, colourSwitch }: SkyriverSandboxCityOptions) {
    installSkyriverFogChunks();
    this.districts = deriveSkyriverDistrictModel(layout.seed);
    this.plan = deriveSandboxCityPlan(layout);

    const count = Math.max(1, this.plan.instances.length);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const meta = new Float32Array(count * 4);
    const color = new Float32Array(count * 3);
    const scale = new Float32Array(count * 3);

    // The same eleven renderer districts as city.ts, so the shared shader arrays have every entry.
    const districtUnitHues = SKYRIVER_RENDER_DISTRICT_UNIT_HUE.map((hue) => new THREE.Vector3(hue[0], hue[1], hue[2]));
    const districtLampSaturations = SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION.slice();

    this.material = new THREE.ShaderMaterial({
      name: 'skyriver.city.sandbox',
      vertexShader: SANDBOX_VERTEX,
      fragmentShader: SANDBOX_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uEmissiveGain: { value: SKYRIVER_EMISSIVE_GAIN },
        uDistrictColour: { value: colourSwitch.allowed ? 1 : 0 },
        uDistrictUnitHue: { value: districtUnitHues },
        uDistrictLampSaturation: { value: districtLampSaturations },
        uPadVisited: { value: this.padVisitedUniform },
        uGateCleared: { value: this.gateClearedUniform },
        ...skyriverFogUniforms(),
      },
      fog: true,
      dithering: true,
      depthTest: true,
      depthWrite: true,
      transparent: false,
    });
    applySkyriverFog(this.material);

    colourSwitch.onChange((allowed) => {
      this.material.uniforms.uDistrictColour!.value = allowed ? 1 : 0;
    });

    this.mesh = new THREE.InstancedMesh(box, this.material, count);
    this.mesh.name = 'skyriver.city.sandbox';
    this.mesh.frustumCulled = false;
    skyriverDeclareStageRole(this.mesh, 'opaque');

    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.plan.instances.length; i += 1) {
      const inst = this.plan.instances[i]!;
      dummy.position.set(inst.x, inst.y, inst.z);
      dummy.rotation.set(0, inst.headingRad, 0);
      dummy.scale.set(inst.sx, inst.sy, inst.sz);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);

      meta[i * 4] = inst.kind;
      meta[i * 4 + 1] = inst.paletteId;
      meta[i * 4 + 2] = inst.seed;
      meta[i * 4 + 3] = inst.landmarkIndex;

      color[i * 3] = inst.rgb[0];
      color[i * 3 + 1] = inst.rgb[1];
      color[i * 3 + 2] = inst.rgb[2];

      scale[i * 3] = inst.sx;
      scale[i * 3 + 1] = inst.sy;
      scale[i * 3 + 2] = inst.sz;
    }
    this.mesh.count = this.plan.instances.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    box.setAttribute('aSandboxMeta', new THREE.InstancedBufferAttribute(meta, 4));
    box.setAttribute('aSandboxColor', new THREE.InstancedBufferAttribute(color, 3));
    box.setAttribute('aSandboxScale', new THREE.InstancedBufferAttribute(scale, 3));
  }

  get landingPads(): readonly SkyriverLandingPad[] {
    return this.plan.landingPads;
  }

  get skyGates(): readonly SkyriverSkyGate[] {
    return this.plan.skyGates;
  }

  lightSources(): readonly SkyriverLightSource[] {
    return this.plan.lightSources;
  }

  setVisible(visible: boolean): void {
    this.mesh.visible = visible && this.plan.instances.length > 0;
  }

  setPadVisited(index: number, visited: boolean): void {
    if (index >= 0 && index < SKYRIVER_SANDBOX_PAD_COUNT) {
      this.padVisitedUniform[index] = visited ? 1 : 0;
    }
  }

  setGateCleared(index: number, cleared: boolean): void {
    if (index >= 0 && index < SKYRIVER_SANDBOX_GATE_COUNT) {
      this.gateClearedUniform[index] = cleared ? 1 : 0;
    }
  }

  resetDiscovery(): void {
    this.padVisitedUniform.fill(0);
    this.gateClearedUniform.fill(0);
  }

  update(frame: SkyriverFrame): void {
    this.material.uniforms.uTime!.value = frame.time;
  }

  stats(): SkyriverSandboxCityPlan['counts'] & { readonly visible: boolean; readonly peakLightLuminance: number } {
    let peak = 0;
    for (const src of this.plan.lightSources) {
      peak = Math.max(peak, skyriverLinearY(src.emission));
    }
    return {
      ...this.plan.counts,
      visible: this.mesh.visible,
      peakLightLuminance: peak,
    };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
