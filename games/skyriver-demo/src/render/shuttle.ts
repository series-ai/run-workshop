/**
 * @file shuttle.ts — the red transit shuttle the chase cam follows (T6, reworked in T6R).
 *
 * T6R root cause (P0 "pink block with legs"): the T6 `appendBox` destructured each face as
 * `[a, b, c]`, which shadowed the blue-channel parameter `b`. Every vertex got its corner index
 * (0..7) as blue, so the dark-red hull rendered fuchsia/white. The fog chunk and the colour-space
 * path were checked in a GPU browser and are not involved. The hull builder below takes colours as
 * one tuple, so a channel can no longer be shadowed by a loop variable.
 *
 * Cost: exactly 2 draw calls.
 *   (1) Hull: one merged, vertex-coloured MeshBasicMaterial. Regions are colour ranges, not
 *       materials: dark-red paint with baked face shading, near-black glazing, and HDR emissive
 *       values (> 1) for the taillight strip and nozzle throats. ACES rolls the HDR values off into
 *       a hot, saturated red instead of a clipped white.
 *   (2) Plume: one additive ShaderMaterial holding twin axial core flames, throat flares, and two
 *       analytic world ribbons. It swells on boost.
 * Draw-call budget (plan R3 <= 16): 7 city/atmosphere + 4 traffic + 2 shuttle = 13.
 *
 * Unlit by design: the scene has no Light objects, so shading is baked per face from a fixed key
 * direction plus a cool rim from the overcast, like the city and the traffic.
 */
import * as THREE from 'three';
import { SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_WAKE_SAMPLE_COUNT } from './flightConstants';
export { SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_WAKE_SAMPLE_COUNT } from './flightConstants';

import { applySkyriverFog } from './atmosphere';
import type { WorldWakeSamples } from './flightPresentation';
import type { SkyriverLightSource, SkyriverTrimSourceTermId } from './city';
import {
  SKYRIVER_TRIM_SOURCE_COEFFICIENTS,
  skyriverLinearLuminance,
  skyriverScatterResponse,
} from './renderLightSet';
import {
  createSkyriverVolumetricEnvironment,
  SKYRIVER_VOLUMETRIC_SURFACE_GLSL,
  type SkyriverVolumetricEnvironment,
} from './volumetricLight';
import {
  createFixtureLightUniforms,
  SKYRIVER_FIXTURE_LIGHT_GLSL,
  type SkyriverFixtureLightUniforms,
} from './fixtureLighting';
import { SKYRIVER_STRUCTURED_LIGHT_GLSL } from './structuredLight';
import { SKYRIVER_DEPTH_FADE_GLSL, SkyriverDepthSnapshot } from './depthFade';
import { skyriverDeclareStageRole } from './stageRoles';
import {
  createCorridorProbeRing,
  CORRIDOR_PROBE_RING_GLSL,
  type CorridorProbeRing,
} from './structureMaterial.js';
import { getFrameTimeline } from '../diagnostics/frameTimeline';

export interface SkyriverShuttleUpdate {
  /** Shared 0..1 boost presentation value for the core plume and the world wake. */
  readonly boostVisual: number;
  /** Continuous time in seconds (tick + alpha) for the plume flicker phase. */
  readonly time: number;
  readonly districtAllowed?: boolean;
  /** Reused world wake buffer from flightPresentation.sampleWorldWake(). */
  readonly wake: WorldWakeSamples;
  readonly routeV?: number;
  readonly tier?: string;
}

/**
 * The merged hull's own local bounding box, as plain numbers.
 *
 * The camera framing fit needs a finite, conservative bound on the drawn craft. The hull has 4078
 * vertices, so the rig must never loop them, and the rig must not import this module at all: it sits
 * in the simulation closure and may load no Three and no canvas code. A box is the smallest honest
 * bound that answers both: its 8 corners contain every vertex.
 */
export interface SkyriverHullBound {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface SkyriverShuttle {
  readonly objects: readonly THREE.Object3D[];
  /** The hull and short core flames follow this pose. The world wake uses explicit samples. */
  setPose(x: number, y: number, z: number, yawTurns: number, pitchTurns: number, rollTurns?: number): void;
  /** The merged hull's local bounding box. Measured once at creation, never per frame. */
  readonly hullBound: SkyriverHullBound;
  /**
   * The farthest bound corner's distance from the hull origin, metres.
   *
   * The chase boom must stand outside this, or part of the craft sits at or behind the lens plane
   * and no bounded lens can frame it.
   */
  readonly hullReachM: number;
  /**
   * Writes the 8 world corners of `hullBound` into `out`, as x, y, z triples.
   *
   * The corners come from the hull's own drawn matrix, so they are the exact pose the frame draws.
   * Call this after `setPose`. Allocation-free.
   */
  writeHullCorners(out: number[]): void;
  update(update: SkyriverShuttleUpdate): void;
  dispose(): void;
}

type Rgb = readonly [number, number, number];
type Vec3 = readonly [number, number, number];

/** Linear-space paint. The hull is a deep lacquered red, never pink. */
const PAINT: Rgb = [0.12, 0.006, 0.008];
const PAINT_DARK: Rgb = [0.05, 0.003, 0.004];
const GLAZING: Rgb = [0.012, 0.016, 0.024];
const TRIM: Rgb = [0.018, 0.018, 0.022];
/** HDR emissive: ACES maps this to a saturated, hot red. */
/** T7: tuned for the bloom pass — above its threshold, so the strip glows without washing out. */
const TAILLIGHT: Rgb = [2.4, 0.0, 0.0];
const TAILLIGHT_SOFT: Rgb = [0.9, 0.01, 0.008];
const THROAT: Rgb = [1.5, 0.32, 0.07];
const MARKER: Rgb = [0.25, 1.6, 2.0];
/** T7-2: panel seams (true black) and the bevel catch-light along the canopy base. */
const SEAM: Rgb = [0.004, 0.0, 0.0];
const BEVEL: Rgb = [0.34, 0.03, 0.035];

/** Key light from above-front-right; a cool rim from the overcast on up-facing faces. */
const KEY: Vec3 = normalize3([0.35, 0.85, 0.4]);
const RIM: Rgb = [0.004, 0.005, 0.007];

function normalize3(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

interface HullBuild {
  readonly positions: number[];
  readonly colors: number[];
  readonly normals: number[];
  readonly surfaceNormals: number[];
  readonly glass: number[];
  readonly roofSmooth: number[];
}

interface IndexedHull {
  readonly positions: number[];
  readonly colors: number[];
  readonly normals: number[];
  readonly surfaceNormals: number[];
  readonly glass: number[];
  readonly indices: number[];
}

function indexHull(build: HullBuild): IndexedHull {
  const indexed: { positions: number[]; colors: number[]; normals: number[]; surfaceNormals: number[]; glass: number[]; indices: number[] } = {
    positions: [], colors: [], normals: [], surfaceNormals: [], glass: [], indices: [],
  };
  const slots = new Map<string, number>();
  for (let vertex = 0; vertex < build.positions.length / 3; vertex += 1) {
    const p = vertex * 3;
    const values = [
      build.positions[p]!, build.positions[p + 1]!, build.positions[p + 2]!,
      build.colors[p]!, build.colors[p + 1]!, build.colors[p + 2]!,
      build.normals[p]!, build.normals[p + 1]!, build.normals[p + 2]!,
      build.surfaceNormals[p]!, build.surfaceNormals[p + 1]!, build.surfaceNormals[p + 2]!,
      build.glass[vertex]!,
    ];
    const key = values.join(',');
    let slot = slots.get(key);
    if (slot === undefined) {
      slot = slots.size;
      slots.set(key, slot);
      indexed.positions.push(values[0]!, values[1]!, values[2]!);
      indexed.colors.push(values[3]!, values[4]!, values[5]!);
      indexed.normals.push(values[6]!, values[7]!, values[8]!);
      indexed.surfaceNormals.push(values[9]!, values[10]!, values[11]!);
      indexed.glass.push(values[12]!);
    }
    indexed.indices.push(slot);
  }
  return indexed;
}

/** One flat-shaded triangle. `emissive` colours skip the baked shading entirely. */
function pushTri(build: HullBuild, a: Vec3, b: Vec3, c: Vec3, color: Rgb, emissive: boolean, glass = 0, roofSmooth = 0): void {
  const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = normalize3([
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ]);
  let rgb: Rgb = color;
  if (!emissive) {
    // Double-sided material, so shade on |n·L| — winding cannot flip a face dark.
    const key = Math.abs(n[0] * KEY[0] + n[1] * KEY[1] + n[2] * KEY[2]);
    // T7 sculpted-metal gradient: lit from the overcast above, undersides fall to near-black.
    // Up/down is resolved from the face centre's height (the material is double-sided, so the
    // winding cannot be trusted for the sign of n.y).
    const centreY = (a[1] + b[1] + c[1]) / 3;
    const vertical = Math.abs(n[1]);
    const facesUp = centreY > -0.3;
    const gradient = vertical > 0.6 ? (facesUp ? 1.35 : 0.12) : 0.55 + 0.45 * Math.min(1, Math.max(0, (centreY + 0.8) / 1.8));
    const shade = (0.3 + 0.75 * key) * gradient;
    const up = facesUp ? vertical : 0;
    rgb = [
      color[0] * shade + RIM[0] * up,
      color[1] * shade + RIM[1] * up,
      color[2] * shade + RIM[2] * up,
    ];
  }
  for (const p of [a, b, c]) {
    build.positions.push(p[0], p[1], p[2]);
    build.colors.push(rgb[0], rgb[1], rgb[2]);
    build.normals.push(n[0], n[1], n[2]);
    build.surfaceNormals.push(n[0], n[1], n[2]);
    build.glass.push(glass);
    build.roofSmooth.push(roofSmooth);
  }
}

/** Give the canopy and clearcoat roof continuous reflection normals while keeping flat face normals. */
function smoothGlassNormals(build: HullBuild): void {
  for (const group of ['glass', 'roof'] as const) {
    const sums = new Map<string, [number, number, number]>();
    for (let vertex = 0; vertex < build.glass.length; vertex += 3) {
      const match = group === 'glass' ? build.glass[vertex] === 1 : build.roofSmooth[vertex] === 1;
      if (!match) continue;
      const p = vertex * 3;
      const n = build.normals;
      const ax = build.positions[p]!;
      const ay = build.positions[p + 1]!;
      const az = build.positions[p + 2]!;
      const e1x = build.positions[p + 3]! - ax;
      const e1y = build.positions[p + 4]! - ay;
      const e1z = build.positions[p + 5]! - az;
      const e2x = build.positions[p + 6]! - ax;
      const e2y = build.positions[p + 7]! - ay;
      const e2z = build.positions[p + 8]! - az;
      const faceArea = Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x) * 0.5;
      for (let corner = 0; corner < 3; corner += 1) {
        const at = p + corner * 3;
        const key = `${build.positions[at]},${build.positions[at + 1]},${build.positions[at + 2]}`;
        const sum = sums.get(key) ?? [0, 0, 0];
        sum[0] += n[p]! * faceArea;
        sum[1] += n[p + 1]! * faceArea;
        sum[2] += n[p + 2]! * faceArea;
        sums.set(key, sum);
      }
    }
    for (let vertex = 0; vertex < build.glass.length; vertex += 1) {
      const match = group === 'glass' ? build.glass[vertex] === 1 : build.roofSmooth[vertex] === 1;
      if (!match) continue;
      const p = vertex * 3;
      const key = `${build.positions[p]},${build.positions[p + 1]},${build.positions[p + 2]}`;
      const sum = sums.get(key)!;
      const length = Math.hypot(sum[0], sum[1], sum[2]) || 1;
      build.surfaceNormals[p] = sum[0] / length;
      build.surfaceNormals[p + 1] = sum[1] / length;
      build.surfaceNormals[p + 2] = sum[2] / length;
    }
  }
}

function pushQuad(build: HullBuild, a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Rgb, emissive = false, glass = 0, roofSmooth = 0): void {
  pushTri(build, a, b, c, color, emissive, glass, roofSmooth);
  pushTri(build, a, c, d, color, emissive, glass, roofSmooth);
}

/** Emits the same six flat box faces as the baseline shuttle lights. */
function pushBox(build: HullBuild, centre: Vec3, size: Vec3, color: Rgb, emissive = false): void {
  const [cx, cy, cz] = centre;
  const hx = size[0] / 2;
  const hy = size[1] / 2;
  const hz = size[2] / 2;
  const p = (sx: number, sy: number, sz: number): Vec3 => [cx + sx * hx, cy + sy * hy, cz + sz * hz];
  pushQuad(build, p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), color, emissive);
  pushQuad(build, p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), color, emissive);
  pushQuad(build, p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), color, emissive);
  pushQuad(build, p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1), color, emissive);
  pushQuad(build, p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), color, emissive);
  pushQuad(build, p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), color, emissive);
}

/** Keep the outer panel. Move only the glass or port back into its frame. */
function pushHullRecess(build: HullBuild, corners: readonly [Vec3, Vec3, Vec3, Vec3], depth: number, glass: boolean, frame: Rgb, outward?: Vec3): void {
  const centre: Vec3 = [
    corners.reduce((sum, p) => sum + p[0] / 4, 0),
    corners.reduce((sum, p) => sum + p[1] / 4, 0),
    corners.reduce((sum, p) => sum + p[2] / 4, 0),
  ];
  const a = corners[0]!,
    b = corners[1]!,
    c = corners[2]!;
  const rawNormal: Vec3 = [
    (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
    (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
  ];
  const normalLength = Math.hypot(...rawNormal);
  if (!Number.isFinite(normalLength) || normalLength <= 1e-10) throw new Error('INVALID_SHUTTLE_PANEL_NORMAL');
  let n = normalize3(rawNormal);
  // The hull uses both face directions. Resolve the physical outside at the panel centre.
  if (outward) {
    const outwardLength = Math.hypot(...outward);
    if (!Number.isFinite(outwardLength) || outwardLength <= 1e-10) throw new Error('INVALID_SHUTTLE_PANEL_OUTWARD');
    n = outward;
  }
  else if (n[0] * centre[0] + n[1] * centre[1] < 0) n = [-n[0], -n[1], -n[2]];
  const share = glass ? 0.93 : 0.72;
  const inner = corners.map<Vec3>((p) => [
    centre[0] + (p[0] - centre[0]) * share,
    centre[1] + (p[1] - centre[1]) * share,
    centre[2] + (p[2] - centre[2]) * share,
  ]);
  const back = inner.map<Vec3>((p) => [p[0] - n[0] * depth, p[1] - n[1] * depth, p[2] - n[2] * depth]);
  for (let j = 0; j < 4; j += 1) {
    const k = (j + 1) % 4;
    pushQuad(build, corners[j]!, corners[k]!, inner[k]!, inner[j]!, frame);
    pushQuad(build, inner[j]!, inner[k]!, back[k]!, back[j]!, TRIM);
  }
  pushQuad(build, back[0]!, back[1]!, back[2]!, back[3]!, glass ? GLAZING : SEAM, false, glass ? 1 : 0);
}

/** Thicken a panel inside the established outline. */
function pushSolidHullPanel(build: HullBuild, corners: readonly [Vec3, Vec3, Vec3, Vec3], thickness: number, color: Rgb): void {
  const back = corners.map<Vec3>((p) => [p[0], p[1] - thickness, p[2]]);
  pushQuad(build, corners[0]!, corners[1]!, corners[2]!, corners[3]!, color);
  pushQuad(build, back[3]!, back[2]!, back[1]!, back[0]!, PAINT_DARK);
  for (let j = 0; j < 4; j += 1) {
    const k = (j + 1) % 4;
    pushQuad(build, corners[j]!, corners[k]!, back[k]!, back[j]!, TRIM);
  }
}
/**
 * A ring is a trapezoid cross-section at one z: half-widths at the floor and the roof line.
 * Consecutive rings are lofted into side, roof and floor panels.
 */
interface Ring {
  readonly z: number;
  readonly centerX?: number;
  readonly yLow: number;
  readonly yHigh: number;
  readonly halfLow: number;
  readonly halfHigh: number;
  /** T7-4: chamfer at the roof edges (and 55% of it at the floor edges), metres. 0 = sharp. */
  readonly round?: number;
}

type EdgeRole = 'floor' | 'side' | 'roof';

/** T7-4 rounded section: an octagon (two chamfers per side) so the hull stops reading as a slab. */
function ringOutline(r: Ring): { readonly points: readonly Vec3[]; readonly roles: readonly EdgeRole[] } {
  const c = r.round ?? 0;
  const cx = r.centerX ?? 0;
  if (c <= 0) {
    const [c0, c1, c2, c3] = ringCorners(r);
    return { points: [c0, c1, c2, c3], roles: ['floor', 'side', 'roof', 'side'] };
  }
  const cl = c * 0.55;
  return {
    points: [
      [cx - r.halfLow + cl, r.yLow, r.z],
      [cx + r.halfLow - cl, r.yLow, r.z],
      [cx + r.halfLow, r.yLow + cl, r.z],
      [cx + r.halfHigh, r.yHigh - c, r.z],
      [cx + r.halfHigh - c, r.yHigh, r.z],
      [cx - r.halfHigh + c, r.yHigh, r.z],
      [cx - r.halfHigh, r.yHigh - c, r.z],
      [cx - r.halfLow, r.yLow + cl, r.z],
    ],
    roles: ['floor', 'floor', 'side', 'roof', 'roof', 'roof', 'side', 'floor'],
  };
}

function ringCorners(r: Ring): readonly [Vec3, Vec3, Vec3, Vec3] {
  const cx = r.centerX ?? 0;
  return [
    [cx - r.halfLow, r.yLow, r.z],
    [cx + r.halfLow, r.yLow, r.z],
    [cx + r.halfHigh, r.yHigh, r.z],
    [cx - r.halfHigh, r.yHigh, r.z],
  ];
}

function loft(build: HullBuild, rings: readonly Ring[], side: Rgb, roof: Rgb, floor: Rgb, glass = 0, bellyChannels = false): void {
  if (rings.some((ring) => (ring.round ?? 0) > 0)) {
    for (let i = 0; i + 1 < rings.length; i += 1) {
      const a = ringOutline(rings[i]!);
      const b = ringOutline(rings[i + 1]!);
      const n = a.points.length;
      for (let j = 0; j < n; j += 1) {
        const k = (j + 1) % n;
        const role = a.roles[j]!;
        if (bellyChannels && j === 0 && i < 4) {
          const across = (ring: readonly Vec3[], t: number): Vec3 => [
            ring[0]![0] * (1 - t) + ring[1]![0] * t,
            ring[0]![1],
            ring[0]![2],
          ];
          const cuts = [0, 0.3, 0.4, 0.6, 0.7, 1];
          for (let strip = 0; strip + 1 < cuts.length; strip += 1) {
            const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
              across(a.points, cuts[strip]!),
              across(b.points, cuts[strip]!),
              across(b.points, cuts[strip + 1]!),
              across(a.points, cuts[strip + 1]!),
            ];
            if (strip === 1 || strip === 3) pushHullRecess(build, corners, 0.14, false, TRIM);
            else pushQuad(build, corners[0], corners[1], corners[2], corners[3], floor);
          }
        } else {
          const smoothRoof = glass === 0 ? 1 : 0;
          pushQuad(build, a.points[j]!, b.points[j]!, b.points[k]!, a.points[k]!, role === 'roof' ? roof : role === 'floor' ? floor : side, false, glass, smoothRoof);
        }
      }
    }
    return;
  }
  for (let i = 0; i + 1 < rings.length; i += 1) {
    const [a0, a1, a2, a3] = ringCorners(rings[i]!);
    const [b0, b1, b2, b3] = ringCorners(rings[i + 1]!);
    pushQuad(build, a1, b1, b2, a2, side, false, glass); // starboard
    pushQuad(build, a3, b3, b0, a0, side, false, glass); // port
    pushQuad(build, a2, b2, b3, a3, roof, false, glass); // roof
    pushQuad(build, a0, b0, b1, a1, floor, false, glass); // floor
  }
}

function capRing(build: HullBuild, ring: Ring, color: Rgb): void {
  const { points } = ringOutline(ring);
  const centre: Vec3 = [ring.centerX ?? 0, (ring.yLow + ring.yHigh) / 2, ring.z];
  for (let j = 0; j < points.length; j += 1) {
    pushTri(build, centre, points[j]!, points[(j + 1) % points.length]!, color, false);
  }
}

function capPoint(build: HullBuild, ring: Ring, tip: Vec3, color: Rgb): void {
  const { points } = ringOutline(ring);
  for (let i = 0; i < points.length; i += 1) {
    pushTri(build, points[i]!, points[(i + 1) % points.length]!, tip, color, false, 0, 1);
  }
}

interface CanopyStation {
  readonly z: number;
  readonly halfWidth: number;
  readonly baseY: number;
  readonly crownY: number;
}

function canopyArch(station: CanopyStation): Vec3[] {
  const points: Vec3[] = [];
  for (let i = 0; i <= 8; i += 1) {
    const angle = (Math.PI * i) / 8;
    points.push([
      station.halfWidth * Math.cos(angle),
      station.baseY + (station.crownY - station.baseY) * Math.sin(angle),
      station.z,
    ]);
  }
  return points;
}

function loftCanopy(build: HullBuild, stations: readonly CanopyStation[]): void {
  const arches = stations.map(canopyArch);
  const inner = stations.map((station) => canopyArch({ ...station, halfWidth: station.halfWidth * 0.985, crownY: station.crownY - 0.035 }));
  for (let i = 0; i + 1 < arches.length; i += 1) {
    const rear = inner[i]!,
      front = inner[i + 1]!;
    for (let j = 0; j + 1 < rear.length; j += 1) {
      pushQuad(build, rear[j]!, rear[j + 1]!, front[j + 1]!, front[j]!, GLAZING, false, 1);
    }
    for (const j of [0, 4, 8]) {
      const a = arches[i]![j]!,
        b = arches[i + 1]![j]!;
      pushSolidHullPanel(
        build,
        [
          [a[0] - 0.025, a[1], a[2]],
          [b[0] - 0.025, b[1], b[2]],
          [b[0] + 0.025, b[1], b[2]],
          [a[0] + 0.025, a[1], a[2]],
        ],
        0.045,
        BEVEL,
      );
    }
  }
  for (const station of [0, 2, 4, 6]) {
    const arch = arches[station]!;
    for (let j = 0; j + 1 < arch.length; j += 1) {
      const a = arch[j]!,
        b = arch[j + 1]!;
      pushSolidHullPanel(
        build,
        [
          [a[0], a[1], a[2] - 0.025],
          [b[0], b[1], b[2] - 0.025],
          [b[0], b[1], b[2] + 0.025],
          [a[0], a[1], a[2] + 0.025],
        ],
        0.045,
        BEVEL,
      );
    }
  }
  const rear = inner[0]!;
  const front = inner[inner.length - 1]!;
  const rearCentre: Vec3 = [0, stations[0]!.baseY + 0.02, stations[0]!.z];
  const frontCentre: Vec3 = [0, stations[stations.length - 1]!.baseY + 0.02, stations[stations.length - 1]!.z];
  for (let i = 0; i + 1 < rear.length; i += 1) {
    pushTri(build, rearCentre, rear[i + 1]!, rear[i]!, GLAZING, false, 1);
    pushTri(build, frontCentre, front[i]!, front[i + 1]!, GLAZING, false, 1);
  }
}
/** Tail at z = TAIL_Z; the strip and the nozzles sit just behind it. */
const TAIL_Z = -5.6;
/** T7-3: nozzles sit in the two engine pods (rear corners, under the deck). */
const NOZZLE_X = 2.05;
const NOZZLE_Y = -0.42;

function buildHull(): HullBuild {
  const build: HullBuild = { positions: [], colors: [], normals: [], surfaceNormals: [], glass: [], roofSmooth: [] };

  // Low wedge body: widest over the rear deck, pinching to a blade nose. Nose at +Z.
  // T7-4 rounded wedge: ~10% wider, chamfered roof and floor edges and a softened nose, so the
  // side and top views read as a sculpted craft (the reference's bulk) while the chase keeps the
  // passing-wedge profile.
  const body: Ring[] = [
    { z: TAIL_Z, yLow: -0.72, yHigh: 0.82, halfLow: 2.7, halfHigh: 2.55, round: 0.5 },
    { z: -2.4, yLow: -0.84, yHigh: 0.9, halfLow: 3.3, halfHigh: 2.95, round: 0.55 },
    { z: 1.6, yLow: -0.76, yHigh: 0.66, halfLow: 3.0, halfHigh: 2.5, round: 0.5 },
    { z: 4.4, yLow: -0.62, yHigh: 0.28, halfLow: 2.35, halfHigh: 1.75, round: 0.4 },
    { z: 5.9, yLow: -0.5, yHigh: 0.0, halfLow: 1.55, halfHigh: 1.05, round: 0.25 },
    { z: 6.5, yLow: -0.38, yHigh: -0.2, halfLow: 0.72, halfHigh: 0.5, round: 0.1 },
  ];
  loft(build, body, PAINT, PAINT, PAINT_DARK, 0, true);
  capRing(build, body[0]!, PAINT_DARK);
  capPoint(build, body[body.length - 1]!, [0, -0.24, 8.15], PAINT);

  // The canopy rises and falls across the hull as a continuous spine.
  const canopy: CanopyStation[] = [
    { z: -4.25, halfWidth: 1.88, baseY: 0.77, crownY: 0.86 },
    { z: -3.5, halfWidth: 2.18, baseY: 0.79, crownY: 1.24 },
    { z: -2.2, halfWidth: 2.2, baseY: 0.81, crownY: 1.53 },
    { z: -0.3, halfWidth: 2.0, baseY: 0.7, crownY: 1.72 },
    { z: 1.55, halfWidth: 1.68, baseY: 0.5, crownY: 1.49 },
    { z: 3.0, halfWidth: 1.28, baseY: 0.29, crownY: 0.92 },
    { z: 3.9, halfWidth: 0.82, baseY: 0.05, crownY: 0.25 },
  ];
  loftCanopy(build, canopy);

  // Continuous dark gasket collar frames the canopy glazing base along the spine.
  for (let i = 0; i + 1 < canopy.length; i += 1) {
    const a = canopy[i]!;
    const b = canopy[i + 1]!;
    for (const side of [-1, 1]) {
      pushQuad(build,
        [side * a.halfWidth, a.baseY + 0.008, a.z],
        [side * b.halfWidth, b.baseY + 0.008, b.z],
        [side * (b.halfWidth + 0.08), b.baseY - 0.05, b.z],
        [side * (a.halfWidth + 0.08), a.baseY - 0.05, a.z],
        TRIM, false);
    }
  }

  // Two low pods hang below the hull. Their centres are the exported plume roots.
  for (const side of [-1, 1]) {
    const pod: Ring[] = [
      { centerX: side * NOZZLE_X, z: -5.92, yLow: -1.04, yHigh: -0.36, halfLow: 0.5, halfHigh: 0.62, round: 0.16 },
      { centerX: side * NOZZLE_X, z: -5.4, yLow: -1.08, yHigh: -0.34, halfLow: 0.62, halfHigh: 0.68, round: 0.18 },
      { centerX: side * NOZZLE_X, z: -3.35, yLow: -1.02, yHigh: -0.3, halfLow: 0.68, halfHigh: 0.72, round: 0.18 },
      { centerX: side * NOZZLE_X, z: -1.25, yLow: -0.86, yHigh: -0.26, halfLow: 0.52, halfHigh: 0.56, round: 0.14 },
    ];
    loft(build, pod, PAINT_DARK, TRIM, PAINT_DARK);
    capRing(build, pod[pod.length - 1]!, PAINT_DARK);
  }

  // Angled fins grow from the shoulder and meet the rear pod fairings.
  for (const side of [-1, 1]) {
    pushSolidHullPanel(build,
      [[side * 2.85, 0.15, -2.45], [side * 4.15, -0.02, -4.3],
      [side * 4.0, -0.35, -5.15], [side * 2.7, -0.38, -4.62]], 0.09, PAINT_DARK);
  }

  // The belly channels are cut into the main loft. Separate canted mouths feed the pods.
  for (const side of [-1, 1]) {
    const x = side * 1.75;
    const mouth: readonly [Vec3, Vec3, Vec3, Vec3] = [
      [x - 0.32, -0.99, -0.9],
      [x + 0.32, -0.99, -0.9],
      [x + 0.32, -0.82, -1.07],
      [x - 0.32, -0.82, -1.07],
    ];
    pushHullRecess(build, mouth, 0.12, false, BEVEL, [0, Math.SQRT1_2, Math.SQRT1_2]);
    const back = mouth.map<Vec3>((p) => [p[0], p[1], -2.3]);
    for (let j = 0; j < 4; j += 1) {
      const k = (j + 1) % 4;
      pushQuad(build, mouth[j]!, mouth[k]!, back[k]!, back[j]!, PAINT_DARK);
    }
    pushBox(build, [side * 2.85, -0.02, -1.0], [0.16, 0.14, 0.44], TRIM);
  }

  // Keep the established three-bar signature. The upper bar gives the full-width tail a clear edge.
  pushBox(build, [0, 0.7, TAIL_Z - 0.09], [5.0, 0.11, 0.1], TAILLIGHT, true);
  pushBox(build, [0, 0.46, TAIL_Z - 0.08], [5.4, 0.3, 0.1], TAILLIGHT, true);
  pushBox(build, [0, 0.24, TAIL_Z - 0.06], [4.6, 0.08, 0.08], TAILLIGHT_SOFT, true);

  // The throat centres stay on the two public roots. The collars follow the pod chamfer.
  for (const nozzleRoot of SHUTTLE_NOZZLE_ROOTS_LOCAL) {
    const [x, y] = nozzleRoot;
    const ellipse = (rx: number, ry: number, z: number): Vec3[] => Array.from({ length: 12 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 12;
      return [x + Math.cos(angle) * rx, y + Math.sin(angle) * ry, z];
    });
    const rearOuter = ellipse(0.68, 0.34, nozzleRoot[2] - 0.01);
    const rearInner = ellipse(0.52, 0.26, nozzleRoot[2] - 0.01);
    for (let i = 0; i < rearOuter.length; i += 1) {
      const next = (i + 1) % rearOuter.length;
      pushQuad(build, rearOuter[i]!, rearOuter[next]!, rearInner[next]!, rearInner[i]!, TRIM);
    }
    const outer = ellipse(0.52, 0.26, TAIL_Z - 0.453);
    const inner = ellipse(0.34, 0.15, TAIL_Z - 0.458);
    for (let i = 0; i < outer.length; i += 1) {
      const next = (i + 1) % outer.length;
      pushQuad(build, outer[i]!, outer[next]!, inner[next]!, inner[i]!, PAINT_DARK);
    }
    const core = ellipse(0.28, 0.11, TAIL_Z - 0.463);
    for (let i = 0; i < inner.length; i += 1) {
      const next = (i + 1) % inner.length;
      pushQuad(build, inner[i]!, inner[next]!, core[next]!, core[i]!, TRIM);
    }
    const centre: Vec3 = [x, y, TAIL_Z - 0.463];
    for (let i = 0; i < core.length; i += 1) {
      pushTri(build, centre, core[i]!, core[(i + 1) % core.length]!, THROAT, true);
    }
  }

  // Keep the two cyan service lights. They sit on the canopy shoulders, inside the hull profile.
  for (const side of [-1, 1]) {
    pushBox(build, [side * 1.62, 1.08, -3.9], [0.12, 0.08, 0.8], MARKER, true);
  }

  smoothGlassNormals(build);
  return build;
}

// --- plume ------------------------------------------------------------------------------------------

/**
 * Three primitives share one draw call, selected by `aKind`:
 *   0 — flame: an axial billboard pinned to the nozzle axis (-Z in hull space) that spins about the
 *       axis to face the camera, tapered from the throat to a point.
 *   1 — flare: a camera-facing disc at the throat, the bright core the chase cam always sees, even
 *       when it looks straight down the flame axis.
 */
const PLUME_VERTEX = /* glsl */ `
attribute vec3 aNozzle;
attribute vec2 aTS;     // t along the flame 0..1, s across -1..1
attribute float aKind;
attribute vec3 aWakeCenter;
attribute vec3 aWakeTangent;

uniform float uLength;
uniform vec2 uStripSize;
uniform float uWidth;
uniform float uFlare;
uniform float uWakeRootWidth;
uniform float uWakeTailWidth;

varying vec2 vTS;
varying float vKind;
varying float vWakeDistance;

void main() {
  if ( aKind > 2.5 ) {
    vec3 centre = aWakeCenter;
    vec3 tangent = normalize( aWakeTangent );
    vec3 right = cross( cameraPosition - centre, tangent );
    float rightLength = length( right );
    if ( rightLength < 1e-4 ) {
      right = cross( vec3( 0.0, 1.0, 0.0 ), tangent );
      rightLength = length( right );
    }
    right = rightLength > 1e-4 ? right / rightLength : vec3( 1.0, 0.0, 0.0 );
    float t = clamp( aTS.x, 0.0, 1.0 );
    float halfWidth = 0.5 * mix( uWakeRootWidth * 0.14, uWakeTailWidth * 0.24, t );
    vec3 world = centre + right * ( aTS.y * halfWidth );
    vTS = vec2( t, aTS.y );
    vKind = aKind;
    vWakeDistance = length( cameraPosition - centre );
    gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
    return;
  }

  vec3 nozzle = ( modelMatrix * vec4( aNozzle, 1.0 ) ).xyz;
  vec3 axis = normalize( mat3( modelMatrix ) * vec3( 0.0, 0.0, -1.0 ) );
  vec3 toNozzleCam = normalize( cameraPosition - nozzle );
  vec3 world;
  if ( aKind < 0.5 ) {
    float t = aTS.x;
    // Bias the root towards the camera so the Mach cone clears the rear pod collar and deck overhang.
    float camBias = mix( 0.68, 0.14, smoothstep( 0.0, 0.42, t ) );
    vec3 centre = nozzle + axis * ( t * uLength ) + toNozzleCam * camBias;
    vec3 toCam = cameraPosition - centre;
    vec3 right = cross( axis, toCam );
    float len = length( right );
    right = len > 1e-4 ? right / len : vec3( 1.0, 0.0, 0.0 );
    // Full-width plasma expansion right from the nozzle throat tapering down the jet.
    float width = uWidth * ( 1.0 - t * 0.88 ) * ( 0.94 + 0.18 * exp( - t * 9.0 ) );
    world = centre + right * ( aTS.y * 0.5 * width );
  } else if ( aKind < 1.5 ) {
    vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toNozzleCam ) );
    vec3 up = cross( toNozzleCam, right );
    world = nozzle + toNozzleCam * 0.92 + ( right * aTS.x + up * aTS.y ) * ( uFlare * 1.15 );
  } else {
    // Strip glow: a bar in the tail plane, a little proud of the strip, sized past its ends.
    vec3 right = normalize( mat3( modelMatrix ) * vec3( 1.0, 0.0, 0.0 ) );
    vec3 up = normalize( mat3( modelMatrix ) * vec3( 0.0, 1.0, 0.0 ) );
    world = nozzle + toNozzleCam * 0.35 + right * ( aTS.x * uStripSize.x * 0.5 ) + up * ( aTS.y * uStripSize.y * 0.5 );
  }
  vTS = aTS;
  vKind = aKind;
  vWakeDistance = 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`;

const PLUME_FRAGMENT = /* glsl */ `
${SKYRIVER_STRUCTURED_LIGHT_GLSL}

uniform float uIntensity;
uniform float uTime;

${SKYRIVER_DEPTH_FADE_GLSL}

varying vec2 vTS;
varying float vKind;
varying float vWakeDistance;

void main() {
  vec3 outer = vec3( 0.18, 0.52, 1.0 );
  vec3 hot = vec3( 0.88, 0.96, 1.0 );
  vec3 afterburnerAmber = vec3( 1.0, 0.42, 0.12 );
  vec3 color;
  float outputIntensity = uIntensity;
  float outputAlpha = 1.0;
  if ( vKind < 0.5 ) {
    float t = vTS.x;
    float s = vTS.y;
    float sideFade = 1.0 - smoothstep( 0.68, 0.96, abs( s ) );
    float halo = exp( - s * s * 7.0 ) * sideFade;
    float rest = max( 1.0 - t, 0.0 );
    float core = exp( - s * s * 24.0 ) * pow( rest, 1.85 );
    float along = smoothstep( 0.0, 0.015, t ) * pow( rest, 1.15 );
    // Crisp supersonic Mach shock diamonds along the plasma core.
    float diamondWave = max( 0.0, cos( t * 44.0 - uTime * 68.0 ) );
    float diamonds = 0.78 + 0.42 * pow( diamondWave, 3.0 ) * exp( - s * s * 18.0 );
    // White-hot plasma throat transitioning from warm afterburner collar into electric cyan-blue.
    float throat = ( 1.0 - smoothstep( 0.0, 0.28, t ) ) * exp( - s * s * 4.5 );
    float rootCollar = ( 1.0 - smoothstep( 0.0, 0.14, t ) ) * exp( - s * s * 9.0 );
    color = ( outer * halo * along * 0.34 + hot * core * 1.65 ) * diamonds
      + vec3( 1.0, 0.98, 0.95 ) * throat * 1.35
      + afterburnerAmber * rootCollar * 0.55;
    color *= sideFade * smoothstep( 0.0, 0.025, t ) * ( 1.0 - smoothstep( 0.88, 0.98, t ) );
  } else if ( vKind < 1.5 ) {
    float r = length( vTS );
    float disc = exp( - r * r * 4.5 );
    float ring = exp( - pow( ( r - 0.32 ) * 6.5, 2.0 ) );
    float pin = exp( - r * r * 32.0 );
    color = ( outer * disc * 0.28 + afterburnerAmber * ring * 0.24 + hot * pin * 1.05 ) * ( 1.0 - smoothstep( 0.68, 0.96, r ) );
  } else if ( vKind < 2.5 ) {
    // Contoured twin-wing crimson atmospheric bloom around the recessed tail light blades.
    float ax = abs( vTS.x );
    float yCurve = vTS.y + 0.08 + max( 0.0, ax - 0.34 ) * 0.55;
    float across = exp( - yCurve * yCurve * 26.0 ) * ( 1.0 - smoothstep( 0.55, 0.92, abs( vTS.y ) ) );
    float centerSplit = smoothstep( 0.04, 0.12, ax );
    float wingTaper = 1.0 - smoothstep( 0.42, 0.58, ax );
    color = vec3( 0.82, 0.008, 0.032 ) * across * centerSplit * wingTaper * 0.055 / max( uIntensity, 0.001 );
  } else {
    float t = clamp( vTS.x, 0.0, 1.0 );
    float side = vTS.y;
    float sideFade = 1.0 - smoothstep( 0.65, 0.95, abs( side ) );
    float halo = exp( - side * side * 10.0 ) * pow( max( 1.0 - t, 0.0 ), 1.6 );
    float core = exp( - side * side * 18.0 ) * ( 1.0 - smoothstep( 0.12, 0.2, t ) );
    float tailFade = 1.0 - smoothstep( 0.86, 1.0, t );
    float distanceFade = 1.0 - smoothstep( 600.0, 3000.0, vWakeDistance );
    color = ( outer * halo * 0.12 + hot * core * 0.5 ) * sideFade;
    // Two ribbons overlap after the weld, so each carries half the shared brightness cap.
    outputIntensity = min( uIntensity * 0.16, 0.13 );
    outputAlpha = tailFade * distanceFade * smoothstep( 0.0, 0.035, t ) * ( 1.0 - smoothstep( 0.9, 0.98, t ) );
  }
  if ( vKind < 1.5 || vKind > 2.5 ) {
    color *= lightBreakup( vec3( vTS.x * 96.0, vTS.y * 48.0, uTime * 0.6 ), vKind + 0.31 );
  }
  // Only the long world-space wake ribbon (vKind > 2.5) uses the 60 m canyon depth fade.
  // Applying a 60 m soft-depth fade to the attached nozzle thrusters (vKind < 2.5) attenuated them
  // by 99% wherever the ship's own hull was 0.1..4.0 m behind the plume in uVisibilityDepth, making
  // the thrusters appear to draw under the hull mesh rather than over it.
  if ( vKind > 2.5 ) {
    outputIntensity *= skyriverVisibilityFade();
  }
  gl_FragColor = vec4( color * outputIntensity, outputAlpha );
}
`;

interface PlumeBuild {
  readonly geometry: THREE.BufferGeometry;
  readonly wakeStartVertices: readonly [number, number];
  readonly wakeCenters: Float32Array;
  readonly wakeTangents: Float32Array;
}

function buildPlumeGeometry(): PlumeBuild {
  const nozzle: number[] = [];
  const ts: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  let vertex = 0;
  const SEGMENTS = 10;

  for (const nozzleRoot of SHUTTLE_NOZZLE_ROOTS_LOCAL) {
    const nx = nozzleRoot[0];
    const ny = nozzleRoot[1];
    const nz = nozzleRoot[2];
    // Flame strip: SEGMENTS quads along t.
    const base = vertex;
    for (let i = 0; i <= SEGMENTS; i += 1) {
      for (const s of [-1, 1]) {
        nozzle.push(nx, ny, nz);
        ts.push(i / SEGMENTS, s);
        kind.push(0);
        vertex += 1;
      }
    }
    for (let i = 0; i < SEGMENTS; i += 1) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    // Throat flare quad.
    const flare = vertex;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      nozzle.push(nx, ny, nz);
      ts.push(u, v);
      kind.push(1);
      vertex += 1;
    }
    index.push(flare, flare + 1, flare + 2, flare, flare + 2, flare + 3);
  }
  // Strip glow bar, centred on the taillight strip just behind the tail.
  const strip = vertex;
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    nozzle.push(0, 0.42, TAIL_Z - 0.3);
    ts.push(u, v);
    kind.push(2);
    vertex += 1;
  }
  index.push(strip, strip + 1, strip + 2, strip, strip + 2, strip + 3);

  // Two world ribbons leave the exact nozzle roots and converge onto one path.
  const wakeStartVertices: [number, number] = [vertex, 0];
  for (let ribbon = 0; ribbon < 2; ribbon += 1) {
    wakeStartVertices[ribbon] = vertex;
    for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
      const t = i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
      for (const side of [-1, 1]) {
        nozzle.push(0, 0, 0);
        ts.push(t, side);
        kind.push(3);
        vertex += 1;
      }
    }
    for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT - 1; i += 1) {
      const a = wakeStartVertices[ribbon] + i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  // three requires a `position` attribute to size the draw; the shader builds positions itself.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(vertex * 3), 3));
  geometry.setAttribute('aNozzle', new THREE.Float32BufferAttribute(nozzle, 3));
  geometry.setAttribute('aTS', new THREE.Float32BufferAttribute(ts, 2));
  geometry.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  const wakeCenters = new Float32Array(vertex * 3);
  const wakeTangents = new Float32Array(vertex * 3);
  const wakeCenterAttribute = new THREE.BufferAttribute(wakeCenters, 3);
  const wakeTangentAttribute = new THREE.BufferAttribute(wakeTangents, 3);
  wakeCenterAttribute.setUsage(THREE.DynamicDrawUsage);
  wakeTangentAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aWakeCenter', wakeCenterAttribute);
  geometry.setAttribute('aWakeTangent', wakeTangentAttribute);
  geometry.setIndex(index);
  return { geometry, wakeStartVertices, wakeCenters, wakeTangents };
}

/** Attached nozzle flames stay short; the world ribbon carries the long exhaust trail. */
// T7: intensities halved for the bloom pass, which now supplies the glow the raw values used to fake.
const PLUME_CRUISE = Object.freeze({ length: 8, width: 0.85, flare: 0.7, intensity: 0.55 });
// R13: boost glare capped (cycle-6: the boost plume bloomed into a white blob over the craft).
const PLUME_BOOST = Object.freeze({ length: 15, width: 1.1, flare: 0.85, intensity: 0.8 });

export interface SkyriverShuttleTrafficLamps {
  readonly count: number;
  readonly posScale: Float32Array;
  readonly dirWarm: Float32Array;
  readonly brakeGain: Float32Array;
}

interface ShuttlePickupCandidate {
  readonly source: SkyriverLightSource;
  readonly order: number;
  readonly litAreaM2: number;
  readonly halfLengthM: number;
  readonly emission: readonly [number, number, number];
  readonly legacyEmission: readonly [number, number, number];
  readonly peakLuminance: number;
  readonly legacyLuminance: number;
  distance: number;
  score: number;
  visitStamp: number;
}

const SHUTTLE_BUCKET_SPAN_M = 256;

function buildShuttlePickupCandidate(source: SkyriverLightSource, order: number): ShuttlePickupCandidate {
  const [sx, sy, sz] = source.sizeM;
  if (source.role === 'hero-sign' || source.role === 'ordinary-sign') {
    const litAreaM2 = Math.max(1e-3, sx * sy);
    const emission = source.emission as readonly [number, number, number];
    const legacyEmission = source.legacyEmission as readonly [number, number, number];
    return {
      source,
      order,
      litAreaM2,
      halfLengthM: Math.max(sx, sy) * 0.5,
      emission,
      legacyEmission,
      peakLuminance: skyriverLinearLuminance(emission),
      legacyLuminance: skyriverLinearLuminance(legacyEmission),
      distance: Infinity,
      score: 0,
      visitStamp: 0,
    };
  }
  const termId = source.role as SkyriverTrimSourceTermId;
  const coefficients = SKYRIVER_TRIM_SOURCE_COEFFICIENTS[termId];
  const sizeBoost = coefficients !== undefined && coefficients.sizeBoostAboveM !== null && sy >= coefficients.sizeBoostAboveM ? 1.5 : 1;
  const gain = coefficients !== undefined ? coefficients.gain * coefficients.pulseMean * sizeBoost : 1;
  const faceDuty = coefficients !== undefined ? coefficients.faceDuty : 0.35;
  const surfaceM2 = 2 * (sx * sy + sy * sz + sx * sz);
  const litAreaM2 = Math.max(1e-3, surfaceM2 * faceDuty);
  const emission: readonly [number, number, number] = [source.emission[0] * gain, source.emission[1] * gain, source.emission[2] * gain];
  const legacyEmission: readonly [number, number, number] = [source.legacyEmission[0] * gain, source.legacyEmission[1] * gain, source.legacyEmission[2] * gain];
  return {
    source,
    order,
    litAreaM2,
    halfLengthM: Math.max(sx, sy, sz) * 0.5,
    emission,
    legacyEmission,
    peakLuminance: skyriverLinearLuminance(emission),
    legacyLuminance: skyriverLinearLuminance(legacyEmission),
    distance: Infinity,
    score: 0,
    visitStamp: 0,
  };
}

export interface SkyriverShuttleOptions {
  readonly depthFade?: SkyriverDepthSnapshot;
  readonly lights?: readonly SkyriverLightSource[];
  readonly fixtureLights?: SkyriverFixtureLightUniforms;
  readonly trafficLamps?: SkyriverShuttleTrafficLamps;
  readonly volumetricEnv?: SkyriverVolumetricEnvironment;
  readonly probeRing?: CorridorProbeRing;
  readonly seed?: number;
}

export function createSkyriverShuttle(options: SkyriverShuttleOptions = {}): SkyriverShuttle {
  const build = buildHull();
  const indexedHull = indexHull(build);
  const hullGeometry = new THREE.BufferGeometry();
  hullGeometry.setAttribute('position', new THREE.Float32BufferAttribute(indexedHull.positions, 3));
  hullGeometry.setAttribute('color', new THREE.Float32BufferAttribute(indexedHull.colors, 3));
  hullGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(indexedHull.normals, 3));
  hullGeometry.setAttribute('aSurfaceNormal', new THREE.Float32BufferAttribute(indexedHull.surfaceNormals, 3));
  hullGeometry.setAttribute('aGlass', new THREE.Float32BufferAttribute(indexedHull.glass, 1));
  hullGeometry.setIndex(indexedHull.indices);
  hullGeometry.computeBoundingSphere();
  // The local bound, measured once over the merged positions. The camera reads this, not the mesh.
  const hullBound = (() => {
    const p = indexedHull.positions;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i + 2 < p.length; i += 3) {
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (!Number.isFinite(minX)) throw new Error('SKYRIVER_SHUTTLE_HULL_BOUND_EMPTY');
    return Object.freeze({ minX, minY, minZ, maxX, maxY, maxZ });
  })();
  const hullReachM = (() => {
    let worst = 0;
    for (const x of [hullBound.minX, hullBound.maxX]) {
      for (const y of [hullBound.minY, hullBound.maxY]) {
        for (const z of [hullBound.minZ, hullBound.maxZ]) {
          const d = Math.sqrt(x * x + y * y + z * z);
          if (d > worst) worst = d;
        }
      }
    }
    return worst;
  })();
  const hullCornerScratch = new THREE.Vector3();
  const hullMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide });
  hullMaterial.name = 'skyriver.shuttle.hull';
  const pickupOrder: ShuttlePickupCandidate[] = (options.lights ?? []).map((s, i) => buildShuttlePickupCandidate(s, i));
  let bucketMinZ = 0;
  let bucketMaxZ = 0;
  let bucketCount = 0;
  const buckets: ShuttlePickupCandidate[][] = [];
  const unboundedCandidates: ShuttlePickupCandidate[] = [];
  const bucketIndexOf = (z: number): number =>
    Math.max(0, Math.min(bucketCount - 1, Math.floor((z - bucketMinZ) / SHUTTLE_BUCKET_SPAN_M)));
  if (pickupOrder.length > 0) {
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pickupOrder.length; i += 1) {
      const row = pickupOrder[i]!;
      const z0 = row.source.z - row.halfLengthM;
      const z1 = row.source.z + row.halfLengthM;
      if (z0 < minZ) minZ = z0;
      if (z1 > maxZ) maxZ = z1;
    }
    bucketMinZ = minZ;
    bucketMaxZ = maxZ;
    bucketCount = Math.max(1, Math.floor((bucketMaxZ - bucketMinZ) / SHUTTLE_BUCKET_SPAN_M) + 1);
    for (let b = 0; b < bucketCount; b += 1) buckets.push([]);
    for (let i = 0; i < pickupOrder.length; i += 1) {
      const row = pickupOrder[i]!;
      if (row.halfLengthM > 512) {
        unboundedCandidates.push(row);
        continue;
      }
      const lo = bucketIndexOf(row.source.z - row.halfLengthM);
      const hi = bucketIndexOf(row.source.z + row.halfLengthM);
      for (let b = lo; b <= hi; b += 1) {
        buckets[b]!.push(row);
      }
    }
  }
  let queryStamp = 0;
  let evalHx = 0;
  let evalHy = 0;
  let evalHz = 0;
  let evalFadeStartM = 350;
  let evalRadiusM = 780;
  let evalDistrictAllowed = true;
  const pickupPosition = Array.from({ length: 8 }, () => new THREE.Vector4());
  const pickupAxis = Array.from({ length: 8 }, () => new THREE.Vector4());
  const pickupColor = Array.from({ length: 8 }, () => new THREE.Vector3());
  const pickupCount = { value: 0 };
  const topNine: ShuttlePickupCandidate[] = [];
  const evalCandidate = (row: ShuttlePickupCandidate): void => {
    if (row.visitStamp === queryStamp) return;
    row.visitStamp = queryStamp;
    const source = row.source;
    const dx = evalHx - source.x, dy = evalHy - source.y, dz = evalHz - source.z;
    const half = row.halfLengthM;
    const along = Math.max(-half, Math.min(half, dx * source.axis[0] + dy * source.axis[1] + dz * source.axis[2]));
    const distance = Math.hypot(dx - source.axis[0] * along, dy - source.axis[1] * along, dz - source.axis[2] * along);
    row.distance = distance;
    if (distance >= evalRadiusM) {
      row.score = 0;
      return;
    }
    const rangeWeight = 1 - THREE.MathUtils.smoothstep(distance, evalFadeStartM, evalRadiusM);
    const lum = evalDistrictAllowed ? row.peakLuminance : row.legacyLuminance;
    const score = skyriverScatterResponse(row.litAreaM2, distance) * rangeWeight * lum;
    row.score = score;
    if (score <= 1e-6) return;
    const last = topNine[topNine.length - 1];
    if (topNine.length < 9 || score > last!.score || (score === last!.score && row.order < last!.order)) {
      let insertAt = topNine.length;
      while (
        insertAt > 0
        && (score > topNine[insertAt - 1]!.score
          || (score === topNine[insertAt - 1]!.score && row.order < topNine[insertAt - 1]!.order))
      ) {
        insertAt -= 1;
      }
      if (topNine.length < 9) topNine.push(row);
      for (let move = topNine.length - 1; move > insertAt; move -= 1) {
        topNine[move] = topNine[move - 1]!;
      }
      topNine[insertAt] = row;
    }
  };

  const probeRing = options.probeRing ?? createCorridorProbeRing(options.seed ?? 424242);
  const probeL0 = { value: new THREE.Vector3(probeRing.globalL0[0], probeRing.globalL0[1], probeRing.globalL0[2]) };
  const probeL1 = { value: new THREE.Vector3(probeRing.globalL1[0], probeRing.globalL1[1], probeRing.globalL1[2]) };
  const probeTier = { value: 2.0 };
  const hullBoost = { value: 0.0 };
  const hullTime = { value: 0.0 };
  const trafficLampCount = { value: 0 };
  const trafficLampPos = Array.from({ length: 4 }, () => new THREE.Vector4());
  const trafficLampDir = Array.from({ length: 4 }, () => new THREE.Vector4());
  const trafficLampBrakeGain = new Float32Array(4);
  const fixtureLights = options.fixtureLights ?? createFixtureLightUniforms();
  const volumetricEnv = options.volumetricEnv ?? createSkyriverVolumetricEnvironment();
  function syncTrafficLamps(lamps: SkyriverShuttleTrafficLamps | undefined): void {
    const count = lamps === undefined ? 0 : Math.min(4, Math.max(0, lamps.count));
    trafficLampCount.value = count;
    if (lamps === undefined) return;
    for (let i = 0; i < count; i += 1) {
      const b = i * 4;
      trafficLampPos[i]!.set(lamps.posScale[b]!, lamps.posScale[b + 1]!, lamps.posScale[b + 2]!, lamps.posScale[b + 3]!);
      trafficLampDir[i]!.set(lamps.dirWarm[b]!, lamps.dirWarm[b + 1]!, lamps.dirWarm[b + 2]!, lamps.dirWarm[b + 3]!);
      trafficLampBrakeGain[i] = lamps.brakeGain[i]!;
    }
  }
  hullMaterial.userData = { probeL0, probeL1, probeTier, hullBoost, hullTime, trafficLampCount, trafficLampPos, trafficLampDir, trafficLampBrakeGain, syncTrafficLamps, fixtureLights, volumetricEnv };

  hullMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uPickupCount = pickupCount;
    shader.uniforms.uPickupPosition = { value: pickupPosition };
    shader.uniforms.uPickupAxis = { value: pickupAxis };
    shader.uniforms.uPickupColor = { value: pickupColor };
    shader.uniforms.uProbeL0 = probeL0;
    shader.uniforms.uProbeL1 = probeL1;
    shader.uniforms.uProbeTier = probeTier;
    shader.uniforms.uHullBoost = hullBoost;
    shader.uniforms.uHullTime = hullTime;
    shader.uniforms.uTrafficLampCount = trafficLampCount;
    shader.uniforms.uTrafficLampPos = { value: trafficLampPos };
    shader.uniforms.uTrafficLampDir = { value: trafficLampDir };
    shader.uniforms.uTrafficLampBrakeGain = { value: trafficLampBrakeGain };
    Object.assign(shader.uniforms, fixtureLights);
    Object.assign(shader.uniforms, volumetricEnv.uniforms);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute vec3 aSurfaceNormal;\nattribute float aGlass;\nvarying vec3 vGlassNormal;\nvarying vec3 vGlassWorldPosition;\nvarying vec3 vHullLocal;\nvarying vec3 vHullForward;\nvarying vec3 vHullRight;\nvarying vec3 vHullUp;\nvarying float vGlass;',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nif ( transformed.z < -5.61 && transformed.y > 0.15 ) {\n  transformed.x *= 0.68;\n  transformed.z = -5.54;\n}\nvGlassNormal = normalize( mat3( modelMatrix ) * aSurfaceNormal );\nvGlassWorldPosition = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvHullLocal = transformed;\nvHullForward = normalize( mat3( modelMatrix ) * vec3( 0.0, 0.0, 1.0 ) );\nvHullRight = normalize( mat3( modelMatrix ) * vec3( 1.0, 0.0, 0.0 ) );\nvHullUp = normalize( mat3( modelMatrix ) * vec3( 0.0, 1.0, 0.0 ) );\nvGlass = aGlass;',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform int uPickupCount;
uniform vec4 uPickupPosition[8];
uniform vec4 uPickupAxis[8];
uniform vec3 uPickupColor[8];
uniform vec3 uProbeL0;
uniform vec3 uProbeL1;
uniform float uProbeTier;
uniform float uHullBoost;
uniform float uHullTime;
uniform int uTrafficLampCount;
uniform vec4 uTrafficLampPos[4];
uniform vec4 uTrafficLampDir[4];
uniform float uTrafficLampBrakeGain[4];
varying vec3 vGlassNormal;
varying vec3 vGlassWorldPosition;
varying vec3 vHullLocal;
varying vec3 vHullForward;
varying vec3 vHullRight;
varying vec3 vHullUp;
varying float vGlass;
${SKYRIVER_STRUCTURED_LIGHT_GLSL}
${CORRIDOR_PROBE_RING_GLSL}
${SKYRIVER_FIXTURE_LIGHT_GLSL}
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
vec3 glassNormal = normalize( vGlassNormal );
vec3 glassView = normalize( cameraPosition - vGlassWorldPosition );
vec3 hullFwd = normalize( vHullForward );
vec3 hullRt = normalize( vHullRight );
vec3 hullUpDir = normalize( vHullUp );
float detail = 0.86 + 0.14 * wetMicrodetail( vHullLocal * 0.9, 1.7 );
float hullEmissive = step( 0.85, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) );
float panelGroove = 0.0;
float liveryAccent = 0.0;
float canopyArchMask = 0.0;
float louverVentMask = 0.0;
vec3 keyDir = normalize( hullUpDir * 0.75 + hullFwd * 0.35 + hullRt * 0.25 );
vec3 rimDir = normalize( hullUpDir * 0.52 - hullFwd * 0.48 - hullRt * 0.30 );
vec3 unperturbedNormal = glassNormal;

if ( vGlass > 0.5 ) {
  float arch1 = abs( vHullLocal.z + 2.35 );
  float arch2 = abs( vHullLocal.z + 0.35 );
  float arch3 = abs( vHullLocal.z - 1.55 );
  float spineRib = abs( vHullLocal.x ) * 1.35;
  float minArch = min( min( arch1, arch2 ), min( arch3, spineRib ) );
  float archFw = clamp( fwidth( minArch ), 0.003, 0.025 );
  canopyArchMask = ( 1.0 - smoothstep( 0.038 - archFw, 0.048 + archFw, minArch ) ) * smoothstep( -3.85, -3.2, vHullLocal.z ) * ( 1.0 - smoothstep( 3.2, 3.85, vHullLocal.z ) );
  float archGroove = ( 1.0 - smoothstep( 0.012, 0.024 + archFw, minArch ) ) * canopyArchMask;
  float archGradZ = ( ( vHullLocal.z + 2.35 ) * exp( -arch1 * arch1 * 220.0 ) + ( vHullLocal.z + 0.35 ) * exp( -arch2 * arch2 * 220.0 ) + ( vHullLocal.z - 1.55 ) * exp( -arch3 * arch3 * 220.0 ) ) * 0.9;
  float archGradX = vHullLocal.x * exp( -spineRib * spineRib * 240.0 ) * 0.8;
  glassNormal = normalize( glassNormal + hullFwd * archGradZ + hullRt * archGradX );
  panelGroove = archGroove;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.015, 0.019, 0.026 ), canopyArchMask * 0.92 );
  diffuseColor.rgb *= 1.0 - archGroove * 0.65;
}

if ( vGlass < 0.5 && hullEmissive < 0.5 ) {
  float ax = abs( vHullLocal.x );
  float z = vHullLocal.z;
  float topSurface = smoothstep( 0.08, 0.48, glassNormal.y );

  // 1. Clean structural station seams aligned with the hull loft rings (z = -2.4, +1.6, +4.4)
  float dzAft = z + 2.40;
  float dzMid = z - 1.60;
  float dzNose = ( z - 4.40 ) - ax * 0.32;
  float minSeamZ = min( abs( dzAft ), min( abs( dzMid ), abs( dzNose ) ) );

  // Longitudinal chine seams that follow the sculpted canopy-to-nose taper continuously
  float canopyEdge = mix( 2.12, 0.88, clamp( ( z + 3.8 ) / 7.8, 0.0, 1.0 ) );
  float dxShoulder = ax - ( canopyEdge + 0.06 );
  float dxOuter = ax - ( canopyEdge + 0.38 );
  float minSeamX = min( abs( dxShoulder ), abs( dxOuter ) );
  float minSeam = min( minSeamZ, minSeamX );
  float seamFw = clamp( fwidth( minSeam ), 0.004, 0.026 );
  panelGroove = ( 1.0 - smoothstep( 0.010, 0.020 + seamFw, minSeam ) ) * 0.85;

  // Smooth C1 bevel derivative along the primary structural seams
  float gradZ = (
    dzAft * exp( -dzAft * dzAft * 240.0 ) +
    dzMid * exp( -dzMid * dzMid * 240.0 ) +
    dzNose * exp( -dzNose * dzNose * 240.0 )
  ) * 0.95;
  float sideSign = smoothstep( -0.04, 0.04, vHullLocal.x ) * 2.0 - 1.0;
  float gradX = (
    dxShoulder * exp( -dxShoulder * dxShoulder * 260.0 ) +
    dxOuter * exp( -dxOuter * dxOuter * 260.0 )
  ) * sideSign * 0.95;

  // 2. Twin rear dorsal engine heat-exchanger louver bays behind the canopy shoulders
  float bayZ = smoothstep( -5.42, -5.30, z ) * ( 1.0 - smoothstep( -2.55, -2.42, z ) );
  float bayX = smoothstep( 0.58, 0.66, ax ) * ( 1.0 - smoothstep( 1.44, 1.52, ax ) );
  float engineShroudBay = bayZ * bayX * topSurface;
  float louverCoord = ( z + 5.38 ) * 3.6;
  float louverCell = fract( louverCoord );
  float louverFw = clamp( fwidth( louverCoord ), 0.02, 0.18 );
  float louverSlot = smoothstep( 0.24 - louverFw, 0.30 + louverFw, louverCell )
    * ( 1.0 - smoothstep( 0.70 - louverFw, 0.76 + louverFw, louverCell ) );
  float louverWindowZ = smoothstep( -5.22, -5.12, z ) * ( 1.0 - smoothstep( -3.55, -3.45, z ) );
  float louverWindowX = smoothstep( 0.72, 0.78, ax ) * ( 1.0 - smoothstep( 1.30, 1.36, ax ) );
  louverVentMask = louverWindowZ * louverWindowX * topSurface * louverSlot;
  gradZ += louverWindowZ * louverWindowX * topSurface * sin( louverCell * 6.2831853 ) * 0.12;
  panelGroove = max( panelGroove, louverVentMask * 0.90 );

  // 3. Cohesive aerospace livery: chevron stealth-carbon nose cone + continuous twin shoulder fairings
  float radomeFw = clamp( fwidth( dzNose ), 0.008, 0.036 );
  float noseRadomeMask = smoothstep( -radomeFw, radomeFw, dzNose ) * topSurface;
  float stealthCarbonMask = clamp( noseRadomeMask + engineShroudBay * ( 1.0 - louverVentMask ), 0.0, 1.0 );

  float shoulderSpanZ = smoothstep( -4.85 - seamFw, -4.75 + seamFw, z )
    * ( 1.0 - smoothstep( 3.85 - seamFw, 3.95 + seamFw, z ) ) * topSurface;
  float chinePlateMask = smoothstep( -seamFw, seamFw, dxShoulder )
    * ( 1.0 - smoothstep( -seamFw, seamFw, dxOuter ) ) * shoulderSpanZ;

  // Continuous anodized crimson-copper pinstripe bordering the outer shoulder fairing
  float outerTrimDist = abs( dxOuter - 0.045 );
  float copperStripeMask = ( 1.0 - smoothstep( 0.018 - seamFw, 0.028 + seamFw, outerTrimDist ) ) * shoulderSpanZ;

  glassNormal = normalize( glassNormal + hullFwd * gradZ + hullRt * gradX );
  float bumpDeltaKey = dot( glassNormal, keyDir ) - dot( unperturbedNormal, keyDir );
  float bumpDeltaRim = dot( glassNormal, rimDir ) - dot( unperturbedNormal, rimDir );
  float bumpHighlight = clamp( bumpDeltaKey * 0.55 + bumpDeltaRim * 0.35, 0.0, 0.10 );
  float bumpShadow = clamp( -bumpDeltaKey * 0.95 - bumpDeltaRim * 0.60, 0.0, 0.38 );

  float titaniumMask = chinePlateMask * 0.62 * ( 1.0 - panelGroove * 0.9 );
  float copperTrimMask = copperStripeMask * ( 1.0 - panelGroove * 0.9 );
  liveryAccent = clamp( titaniumMask + copperTrimMask + stealthCarbonMask * 0.5, 0.0, 1.0 );

  // Modulate existing baked face-shaded hull color so every armor zone preserves 3D directional shading
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.38 + vec3( 0.004, 0.005, 0.007 ), stealthCarbonMask * 0.78 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.003, 0.004, 0.006 ), louverVentMask * 0.92 );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3( 0.018, 0.021, 0.027 ), titaniumMask * 0.72 );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.32 + vec3( 0.042, 0.004, 0.003 ), copperTrimMask * 0.72 );
  // Restrained satin bevel catch-light and deep panel seam occlusion
  diffuseColor.rgb += mix( vec3( 0.10, 0.018, 0.022 ), vec3( 0.045, 0.06, 0.085 ), stealthCarbonMask + titaniumMask * 0.5 ) * bumpHighlight;
  diffuseColor.rgb *= 1.0 - clamp( panelGroove * 0.76 + bumpShadow * 0.52, 0.0, 0.88 );
}
vec3 surfaceAlbedo = diffuseColor.rgb;
float glassGrazing = pow( 1.0 - abs( dot( glassNormal, glassView ) ), 5.0 );
vec3 pickup = vec3(0.0);
vec3 pickupNormal = gl_FrontFacing ? glassNormal : -glassNormal;
vec3 reflectedView = reflect( -glassView, pickupNormal );
float roofMask = smoothstep( 0.08, 0.66, pickupNormal.y );
float chineSilMask = smoothstep( 0.25, 0.88, abs( pickupNormal.x ) ) * smoothstep( -0.35, 0.55, pickupNormal.y );
float wingSpanMask = smoothstep( 2.25, 4.15, abs( vHullLocal.x ) );
float surfaceOcclusion = 1.0 - panelGroove * 0.65;
float specExp = mix( mix( 22.0, 32.0, liveryAccent ), 92.0, vGlass ) * ( 1.0 - panelGroove * 0.55 );
float camDistM = length( cameraPosition - vGlassWorldPosition );
for ( int i = 0; i < 8; i++ ) {
  if ( i >= uPickupCount ) break;
  vec3 delta = vGlassWorldPosition - uPickupPosition[i].xyz;
  vec3 axis = uPickupAxis[i].xyz;
  float along = clamp( dot(delta, axis), -uPickupAxis[i].w, uPickupAxis[i].w );
  vec3 toLight = axis * along - delta;
  float distanceM = length(toLight);
  vec3 lightDir = toLight / max(distanceM, 1e-4);
  float nDotL = dot(pickupNormal, lightDir);
  float facing = max( nDotL, 0.0 );
  // Volumetric atmospheric wrap: haze-scattered light wraps softly around chines, winglets, and canopy shoulders
  float volWrap = clamp( ( nDotL + 0.48 ) / 1.48, 0.0, 1.0 );
  float volWrapSquared = volWrap * volWrap;
  // Forward-scatter silhouette rim when a volumetric light source sits behind or beside the craft
  float hgPhase = clamp( skyriverSurfacePhaseHG( dot( glassView, -lightDir ) ) * 0.38, 0.45, 1.55 );
  float forwardEdge = smoothstep( -0.55, 0.45, dot( -glassView, lightDir ) ) * hgPhase;
  float volRim = glassGrazing * ( 0.35 + 0.65 * forwardEdge ) * ( 0.30 + 0.70 * volWrap ) * ( 1.0 + wingSpanMask * 0.45 + chineSilMask * 0.35 );
  float streak = pow( max(dot(reflectedView, lightDir), 0.0), specExp );
  float clearcoatRibbon = pow( max(dot(reflectedView, lightDir), 0.0), 16.0 ) * max( roofMask, chineSilMask * 0.75 ) * ( 1.0 - vGlass * 0.4 );
  float response = localAreaLight( uPickupPosition[i].w, distanceM );
  float volArea = skyriverVolumetricAreaResponse( uPickupPosition[i].w, distanceM );
  // Blend direct close-range area response with the volumetric haze scatter envelope
  float effectiveResponse = max( response, pow( max( volArea, 0.0 ), 0.62 ) * 0.28 );
  float specWeight = mix( 0.028 + liveryAccent * 0.012, 0.18, vGlass ) * ( 1.0 + glassGrazing * 0.85 );
  float diffuseTerm = facing * 0.085 + volWrapSquared * 0.075 + volRim * mix( 0.14, 0.28, vGlass );
  float specTerm = ( streak * specWeight + clearcoatRibbon * 0.018 ) * surfaceOcclusion;
  vec3 hazeShiftedColor = skyriverSurfaceHazeColor( uPickupColor[i], distanceM * 2.5, camDistM );
  // Diffuse light takes the paint colour. Reflections keep the source colour.
  vec3 hullTintMix = hazeShiftedColor * surfaceAlbedo;
  pickup += ( hullTintMix * diffuseTerm + hazeShiftedColor * specTerm ) * effectiveResponse * detail * ( 1.0 - hullEmissive * 0.85 );
}
diffuseColor.rgb += pickup;
vec3 probeAmbient = corridorProbeAmbient( uProbeL0, uProbeL1, pickupNormal.y, uProbeTier );
float hazeRim = glassGrazing * ( 0.22 + 0.28 * roofMask + 0.18 * wingSpanMask );
vec3 volumetricProbeWrap = ( uProbeL0 * ( 0.22 + 0.42 * clamp( pickupNormal.y * 0.5 + 0.5, 0.0, 1.0 ) ) + uProbeL1 * 0.25 ) * hazeRim;
diffuseColor.rgb += surfaceAlbedo * ( probeAmbient * 0.65 + volumetricProbeWrap ) * ( 1.0 - hullEmissive );
vec2 horizFwd = normalize( vec2( hullFwd.x, hullFwd.z ) + vec2( 1e-5, 0.0 ) );
vec2 horizRight = vec2( horizFwd.y, -horizFwd.x );
float bankSignal = clamp( hullRt.y * 1.45, -0.65, 0.65 );
float reflAcross = dot( reflectedView.xz, horizRight ) + bankSignal * 0.42;
float reflAlong = dot( reflectedView.xz, horizFwd );
float reflUp = max( reflectedView.y, 0.0 );
float wallAperture = smoothstep( 0.08, 0.48, abs( reflAcross ) );
float skySlit = 1.0 - smoothstep( 0.24, 0.68, abs( reflAcross ) );
float wallHitDist = 145.0 / sqrt( reflAcross * reflAcross + 0.14 );
float wallCoordZ = dot( vGlassWorldPosition.xz, horizFwd ) + reflAlong * wallHitDist;
float wallCoordY = vGlassWorldPosition.y + reflectedView.y * wallHitDist + bankSignal * 42.0;
float tierBands = smoothstep( 0.28, 0.86, 0.5 + 0.5 * sin( wallCoordY * 0.032 + sin( wallCoordZ * 0.008 ) * 1.2 ) );
float bayColumns = smoothstep( 0.22, 0.82, 0.5 + 0.5 * cos( wallCoordZ * 0.024 ) );
float neonStreak = smoothstep( 0.60, 0.94, 0.5 + 0.5 * sin( wallCoordY * 0.016 - wallCoordZ * 0.011 ) );
vec3 gantryColor = mix( vec3( 0.07, 0.28, 0.44 ), max( uProbeL0 * 3.2, vec3( 0.28, 0.09, 0.20 ) ), neonStreak );
vec3 canyonWallEnv = ( vec3( 0.010, 0.016, 0.028 ) + gantryColor * ( tierBands * bayColumns * 0.34 + neonStreak * 0.22 ) * detail ) * ( 0.28 + 0.72 * wallAperture );

// Smooth, non-flickering overhead skybridge arches & canyon-rim light ribbons across the top of the craft
float archPhase = dot( vGlassWorldPosition.xz, horizFwd ) * 0.018 + reflAlong * 1.6;
float skybridgeArch = pow( 0.5 + 0.5 * cos( archPhase * 6.2831853 ), 3.0 ) * smoothstep( 0.68, 0.10, abs( reflAcross ) );
float rimRibbon = exp( -pow( ( abs( reflAcross ) - 0.20 ) * 6.5, 2.0 ) ) + exp( -pow( reflAcross * 5.5, 2.0 ) ) * 0.45;
float skyHorizon = exp( -10.0 * pow( reflUp - 0.20, 2.0 ) );
float skyZenith = smoothstep( 0.05, 0.85, reflUp );
vec3 envSky = (
  vec3( 0.024, 0.046, 0.082 ) * skyZenith +
  ( vec3( 0.048, 0.088, 0.145 ) + uProbeL0 * 1.6 ) * ( skyHorizon * 0.75 + rimRibbon * 0.65 ) +
  vec3( 0.08, 0.20, 0.32 ) * skybridgeArch * 0.55
) * skySlit;

// Satin matte hull paint with subtle smoked-glass canopy reflections
float clearcoatGain = mix( 0.018 + liveryAccent * 0.008, 0.075, vGlass * ( 1.0 - canopyArchMask * 0.75 ) );
float fresnelGain = glassGrazing * mix( 0.12, 0.48, vGlass );
vec3 roofEnv = ( envSky + canyonWallEnv ) * ( 1.0 - panelGroove * 0.68 ) * max( roofMask, vGlass * 0.85 ) * ( clearcoatGain + fresnelGain );
float rearDeck = smoothstep( -1.2, -5.4, vHullLocal.z ) * roofMask;
vec3 tailBounce = ( vec3( 0.24, 0.012, 0.016 ) + vec3( 0.14, 0.38, 0.85 ) * uHullBoost ) * rearDeck * ( 0.08 + glassGrazing * 0.14 );
vec3 fixturePool = fixtureSurfaceLight( vGlassWorldPosition, pickupNormal ) * surfaceAlbedo * uEnvBeamGain * ( 0.52 + roofMask * ( 0.22 + glassGrazing * 0.25 ) );
for ( int f = 0; f < 5; f++ ) {
  vec3 fDelta = vGlassWorldPosition - uFixtureOrigin[f].xyz;
  float fDistToEmitter = length( fDelta );
  float fAlong = dot( fDelta, uFixtureAxis[f].xyz );
  float fLen = max( uFixtureOrigin[f].w, 1.0 );
  float fT = clamp( fAlong / fLen, 0.0, 1.0 );
  float fRadius = mix( uFixtureNearRadius[f], uFixtureAxis[f].w, fT );
  float fRadial = length( fDelta - uFixtureAxis[f].xyz * fAlong ) / max( fRadius, 1.0 );
  float fHalo = exp( -0.42 * fRadial * fRadial ) * ( 1.0 - smoothstep( 1.6, 3.2, fRadial ) );
  float fReach = step( 1.0, uFixtureOrigin[f].w ) * smoothstep( -40.0, 80.0, fAlong ) * ( 1.0 - smoothstep( 0.65, 1.0, fT ) );
  vec3 fLightDir = -normalize( fDelta + vec3( 0.0, 1e-5, 0.0 ) );
  float fWrap = clamp( ( dot( pickupNormal, fLightDir ) + 0.55 ) / 1.55, 0.0, 1.0 );
  float fSpec = pow( max( dot( reflectedView, fLightDir ), 0.0 ), mix( 26.0, 72.0, vGlass ) );
  float fHg = clamp( skyriverSurfacePhaseHG( dot( glassView, -fLightDir ) ) * 0.35, 0.50, 1.60 );
  float fRim = glassGrazing * ( 0.40 + 0.60 * fWrap ) * fHg;
  vec3 fBeamColor = skyriverSurfaceHazeColor( uFixtureColor[f], fDistToEmitter, length( cameraPosition - vGlassWorldPosition ) );
  fixturePool += fBeamColor * ( uFixturePower * uEnvBeamGain * fHalo * fReach * ( surfaceAlbedo * fWrap * 0.09 + vec3( fSpec * mix( 0.035, 0.20, vGlass ) + fRim * 0.045 ) ) ) * surfaceOcclusion;
}
vec3 trafficSweep = vec3( 0.0 );
for ( int k = 0; k < 4; k++ ) {
  if ( k >= uTrafficLampCount ) break;
  vec3 carPos = uTrafficLampPos[k].xyz;
  float carScale = uTrafficLampPos[k].w;
  vec3 carDir = normalize( uTrafficLampDir[k].xyz );
  float carWarm = uTrafficLampDir[k].w;
  vec3 headPos = carPos + carDir * 2.4;
  vec3 tailPos = carPos - carDir * 2.4;
  vec3 toHead = headPos - vGlassWorldPosition;
  float headDist = length( toHead );
  vec3 headDir = toHead / max( headDist, 1e-4 );
  float headBeam = smoothstep( -0.15, 0.65, dot( carDir, -headDir ) );
  float headSpec = pow( max( dot( reflectedView, headDir ), 0.0 ), mix( 28.0, 64.0, vGlass ) );
  float headFalloff = clamp( carScale * 18.0 / ( 24.0 + headDist * headDist * 0.045 ), 0.0, 1.0 );
  vec3 headRgb = mix( vec3( 1.0, 0.96, 0.9 ), vec3( 1.0, 0.68, 0.28 ), carWarm );
  vec3 toTail = tailPos - vGlassWorldPosition;
  float tailDist = length( toTail );
  vec3 tailDir = toTail / max( tailDist, 1e-4 );
  float tailBeam = smoothstep( -0.25, 0.55, dot( -carDir, -tailDir ) );
  float tailSpec = pow( max( dot( reflectedView, tailDir ), 0.0 ), mix( 24.0, 56.0, vGlass ) );
  float tailFalloff = clamp( carScale * 16.0 / ( 24.0 + tailDist * tailDist * 0.045 ), 0.0, 1.0 );
  vec3 tailRgb = vec3( 1.0, 0.05, 0.035 );
  float sweepMask = max( roofMask * 0.35, vGlass * 0.85 ) * ( 0.10 + glassGrazing * 0.22 );
  trafficSweep += ( headRgb * headSpec * headBeam * headFalloff + tailRgb * tailSpec * tailBeam * tailFalloff * uTrafficLampBrakeGain[k] ) * sweepMask;
}
vec3 rainGlint = vec3( 0.0 );
if ( vGlass > 0.5 ) {
  float speedFlow = uHullTime * ( 3.2 + uHullBoost * 2.4 );
  vec2 streakUv = vec2( vHullLocal.x * 7.5, vHullLocal.z * 1.8 + speedFlow );
  vec2 cell = floor( streakUv );
  vec2 localUv = fract( streakUv ) - vec2( 0.5 );
  float cellSeed = fract( sin( dot( cell, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
  float beadMask = step( 0.68, cellSeed );
  float beadRibbon = exp( -localUv.x * localUv.x * 28.0 ) * smoothstep( -0.45, 0.30, localUv.y ) * ( 1.0 - smoothstep( 0.30, 0.48, localUv.y ) );
  float microSpark = beadMask * beadRibbon * ( 0.20 + 0.35 * glassGrazing );
  vec3 glintSource = clamp( pickup * 1.2 + fixturePool * 1.0 + trafficSweep * 1.2 + gantryColor * 0.25, vec3( 0.02, 0.05, 0.08 ), vec3( 0.24, 0.28, 0.34 ) );
  rainGlint = glintSource * microSpark * 0.14;
}
diffuseColor.rgb += roofEnv + tailBounce + fixturePool + trafficSweep + rainGlint;

// 4. Sculpted 3D recessed rear transom bay & gull-wing crimson laser-optic tail assembly
if ( vHullLocal.z < -5.58 && vHullLocal.y > -0.15 ) {
  float ax = abs( vHullLocal.x );
  float y = vHullLocal.y;
  // Exact octagonal distance inward from the chamfered rear hull edge (body[0])
  float dTop = 0.82 - y;
  float dUpperChamfer = ( 2.55 - ax + 0.32 - y ) * 0.70710678;
  float dSide = ( 2.55 + ( 0.32 - y ) * 0.196 ) - ax;
  float dBottom = y - 0.08;
  float dSpine = ax - ( 0.15 + max( 0.0, 0.44 - y ) * 0.18 );
  float bayOuterDist = min( min( dTop, dUpperChamfer ), min( dSide, dBottom ) );
  float chamberDist = min( bayOuterDist - 0.11, dSpine );
  float chamberFw = clamp( fwidth( chamberDist ), 0.004, 0.022 );
  float inChamber = smoothstep( -chamberFw, chamberFw, chamberDist );

  // 3D beveled cowl lip & recessed matte carbon-titanium diffuser housing
  float rimBevel = exp( -pow( chamberDist / 0.028, 2.0 ) );
  float lipHighlight = rimBevel * clamp( ( y - 0.38 ) * -1.4 + ( ax - 1.2 ) * 0.25, -0.5, 0.7 );
  float cavityAo = 0.32 + 0.68 * smoothstep( 0.0, 0.14, max( chamberDist, 0.0 ) );
  float finCoord = ( ax * 11.5 - y * 3.8 );
  float finWave = sin( finCoord * 6.2831853 );
  float finShade = 0.5 + 0.5 * finWave;
  vec3 cowlBase = ( vec3( 0.005, 0.006, 0.010 ) + vec3( 0.010, 0.013, 0.020 ) * finShade * 0.45 + pickup * 0.18 + probeAmbient * 0.06 ) * cavityAo;

  // Swept gull-wing crimson light-blade following the upper deck and 45-degree outer chamfer
  float wingKnee = max( 0.0, ax - 1.76 );
  float yBlade = 0.50 - 0.04 * smoothstep( 0.28, 1.76, ax ) - 0.82 * wingKnee;
  float bladeSlope = -0.82 * step( 1.76, ax );
  float dBlade = abs( y - yBlade ) / sqrt( 1.0 + bladeSlope * bladeSlope );
  float bladeSpan = smoothstep( 0.22, 0.36, ax ) * smoothstep( 0.06, 0.20, bayOuterDist - 0.11 );

  // Precision optical prism ribs & smooth cylindrical lens falloff (never a flat orange box)
  float prismRibs = 0.84 + 0.16 * sin( ax * 38.0 );
  float rubyHalo = exp( -dBlade * dBlade * 520.0 ) * bladeSpan;
  float rubyLens = exp( -dBlade * dBlade * 3400.0 ) * bladeSpan * prismRibs;
  float rubyCore = exp( -dBlade * dBlade * 16500.0 ) * bladeSpan * ( 0.90 + 0.10 * prismRibs );

  // Secondary lower micro-telemetry louver slits inside the recessed bay
  float dSubRail = abs( y - 0.23 );
  float subSpan = smoothstep( 0.36, 0.48, ax ) * ( 1.0 - smoothstep( 1.68, 1.82, ax ) ) * inChamber;
  float subTicks = smoothstep( 0.15, 0.55, sin( ax * 28.0 ) );
  float subGlow = exp( -dSubRail * dSubRail * 5200.0 ) * subSpan * subTicks;

  vec3 tailOptic =
    vec3( 0.16, 0.002, 0.008 ) * rubyHalo +
    vec3( 0.68, 0.006, 0.026 ) * rubyLens +
    vec3( 1.18, 0.016, 0.045 ) * ( rubyCore + subGlow * 0.42 );

  vec3 sculptedCowl = cowlBase + tailOptic;
  diffuseColor.rgb = mix( diffuseColor.rgb, sculptedCowl, inChamber );
  diffuseColor.rgb += vec3( 0.045, 0.012, 0.018 ) * max( lipHighlight, 0.0 ) * ( 1.0 - inChamber * 0.5 );
  diffuseColor.rgb *= 1.0 - 0.55 * rimBevel * max( -lipHighlight, 0.0 );
} else if ( hullEmissive > 0.5 && vHullLocal.y < -0.1 ) {
  // Sculpted plasma thruster throat aperture matching the supersonic blue plume
  float nx = abs( vHullLocal.x ) - 2.05;
  float ny = ( vHullLocal.y + 0.42 ) * 2.2;
  float rSq = nx * nx + ny * ny;
  float coreHot = exp( -rSq * 26.0 );
  float ringGlow = exp( -rSq * 9.0 );
  diffuseColor.rgb = vec3( 0.08, 0.26, 0.62 ) * ringGlow + vec3( 0.78, 0.92, 1.15 ) * coreHot;
}`,
    );
  };
  hullMaterial.customProgramCacheKey = () => 'skyriver-shuttle-hull-world-glass-v12';
  applySkyriverFog(hullMaterial);
  const hull = new THREE.Mesh(hullGeometry, hullMaterial);
  hull.name = 'skyriver.shuttle.hull';
  hull.rotation.order = 'YXZ';
  hull.frustumCulled = false;
  // R23 draw role: the player hull is opaque and depth-writing.
  skyriverDeclareStageRole(hull, 'opaque');

  const plumeBuild = buildPlumeGeometry();
  const plumeGeometry = plumeBuild.geometry;
  const wakeCenterAttribute = plumeGeometry.getAttribute('aWakeCenter') as THREE.BufferAttribute;
  const wakeTangentAttribute = plumeGeometry.getAttribute('aWakeTangent') as THREE.BufferAttribute;
  const fallbackVisibilityDepth = options.depthFade === undefined
    ? new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat)
    : null;
  if (fallbackVisibilityDepth !== null) {
    fallbackVisibilityDepth.minFilter = THREE.NearestFilter;
    fallbackVisibilityDepth.magFilter = THREE.NearestFilter;
    fallbackVisibilityDepth.generateMipmaps = false;
    fallbackVisibilityDepth.needsUpdate = true;
  }
  const visibilityUniforms = options.depthFade?.uniforms ?? {
    uVisibilityDepth: { value: fallbackVisibilityDepth },
    uVisibilityResolution: { value: new THREE.Vector2(1, 1) },
    uVisibilityCameraRange: { value: new THREE.Vector2(1, 14000) },
    uVisibilityFadeEnabled: { value: 0 },
  };
  const plumeMaterial = new THREE.ShaderMaterial({
    name: 'skyriver.shuttle.plume',
    vertexShader: PLUME_VERTEX,
    fragmentShader: PLUME_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    uniforms: {
      uLength: { value: PLUME_CRUISE.length },
      uWidth: { value: PLUME_CRUISE.width },
      uFlare: { value: PLUME_CRUISE.flare },
      uIntensity: { value: PLUME_CRUISE.intensity },
      uWakeRootWidth: { value: 2.5 },
      uWakeTailWidth: { value: 0.5 },
      uTime: { value: 0 },
      uStripSize: { value: new THREE.Vector2(8.6, 2.4) },
      ...visibilityUniforms,
    },
  });
  // The plume is parented to the hull, so the hull's pose is its pose — no copy per frame.
  const plume = new THREE.Mesh(plumeGeometry, plumeMaterial);
  plume.name = 'skyriver.shuttle.plume';
  plume.frustumCulled = false;
  plume.renderOrder = 12;
  // R23 draw role: transparent additive, depthWrite false. The plume is a CHILD of the opaque hull,
  // which is why the stages select by camera layer rather than by `visible`.
  skyriverDeclareStageRole(plume, 'transparent');
  if (options.depthFade !== undefined) {
    plume.onBeforeRender = (renderer) => options.depthFade!.capture(renderer);
  }
  hull.add(plume);

  return {
    objects: [hull],
    setPose(x: number, y: number, z: number, yawTurns: number, pitchTurns: number, rollTurns = 0): void {
      hull.position.set(x, y, z);
      hull.rotation.set(-pitchTurns * Math.PI * 2, yawTurns * Math.PI * 2, rollTurns * Math.PI * 2);
    },
    hullBound,
    hullReachM,
    writeHullCorners(out: number[]): void {
      // The drawn matrix itself, so the corners cannot drift from the pose the frame renders.
      hull.updateMatrixWorld(true);
      let slot = 0;
      for (const x of [hullBound.minX, hullBound.maxX]) {
        for (const y of [hullBound.minY, hullBound.maxY]) {
          for (const z of [hullBound.minZ, hullBound.maxZ]) {
            hullCornerScratch.set(x, y, z).applyMatrix4(hull.matrixWorld);
            out[slot] = hullCornerScratch.x;
            out[slot + 1] = hullCornerScratch.y;
            out[slot + 2] = hullCornerScratch.z;
            slot += 3;
          }
        }
      }
    },
    update({ boostVisual, time, districtAllowed = true, wake, routeV, tier }: SkyriverShuttleUpdate): void {
      const timeline = getFrameTimeline();
      const timingEnabled = timeline.isEnabled();
      const lightingStart = timingEnabled ? performance.now() : 0;

      if (routeV !== undefined) {
        const { L0, L1 } = probeRing.sampleL0L1(routeV, tier);
        probeL0.value.set(L0[0], L0[1], L0[2]);
        probeL1.value.set(L1[0], L1[1], L1[2]);
      }
      if (tier !== undefined) {
        probeTier.value = tier === 'low' ? 0.0 : tier === 'medium' ? 1.0 : 2.0;
      }
      // Select the top 9 static light sources via the Z-bucket spatial index.
      topNine.length = 0;
      const hx = hull.position.x, hy = hull.position.y, hz = hull.position.z;
      const rangeUniform = volumetricEnv.uniforms.uEnvLightRange.value;
      const fadeStartM = rangeUniform.x;
      const radiusM = rangeUniform.y;
      if (bucketCount > 0) {
        queryStamp += 1;
        evalHx = hx;
        evalHy = hy;
        evalHz = hz;
        evalFadeStartM = fadeStartM;
        evalRadiusM = radiusM;
        evalDistrictAllowed = districtAllowed;
        for (let u = 0; u < unboundedCandidates.length; u += 1) {
          evalCandidate(unboundedCandidates[u]!);
        }
        if (hz + radiusM + 1 >= bucketMinZ && hz - radiusM - 1 <= bucketMaxZ) {
          const lo = bucketIndexOf(hz - radiusM - 1);
          const hi = bucketIndexOf(hz + radiusM + 1);
          for (let b = lo; b <= hi; b += 1) {
            const bucket = buckets[b]!;
            for (let k = 0; k < bucket.length; k += 1) {
              evalCandidate(bucket[k]!);
            }
          }
        }
      }
      const boundaryScore = topNine.length > 8 ? topNine[8]!.score : 0;
      pickupCount.value = Math.min(8, topNine.length);
      for (let i = 0; i < pickupCount.value; i++) {
        const row = topNine[i]!, source = row.source;
        const weight = boundaryScore > 0
          ? THREE.MathUtils.smoothstep(row.score, boundaryScore, boundaryScore * 1.5)
          : 1;
        pickupPosition[i]!.set(source.x, source.y, source.z, row.litAreaM2);
        pickupAxis[i]!.set(...source.axis, row.halfLengthM);
        const color = districtAllowed ? row.emission : row.legacyEmission;
        pickupColor[i]!.set(color[0] * weight, color[1] * weight, color[2] * weight);
      }
      if (timingEnabled) {
        const lightingCost = performance.now() - lightingStart;
        timeline.addPhaseCost('shuttleLightingCostMs', lightingCost);
      }
      const boost = Math.min(1, Math.max(0, boostVisual));
      hullBoost.value = boost;
      hullTime.value = time;
      syncTrafficLamps(options.trafficLamps);
      const flicker = 0.92 + 0.08 * Math.sin(time * 37.0) * Math.sin(time * 11.0);
      const u = plumeMaterial.uniforms;
      u.uLength!.value = THREE.MathUtils.lerp(PLUME_CRUISE.length, PLUME_BOOST.length, boost) * (0.95 + 0.05 * flicker);
      u.uWidth!.value = THREE.MathUtils.lerp(PLUME_CRUISE.width, PLUME_BOOST.width, boost);
      u.uFlare!.value = THREE.MathUtils.lerp(PLUME_CRUISE.flare, PLUME_BOOST.flare, boost) * flicker;
      u.uIntensity!.value = THREE.MathUtils.lerp(PLUME_CRUISE.intensity, PLUME_BOOST.intensity, boost) * flicker;
      u.uWakeRootWidth!.value = wake.rootWidthM;
      u.uWakeTailWidth!.value = wake.tailWidthM;
      u.uTime!.value = time;

      hull.updateMatrixWorld(true);
      const m = hull.matrixWorld.elements;
      let fwdX = m[8]!;
      let fwdY = m[9]!;
      let fwdZ = m[10]!;
      const fwdLen = Math.hypot(fwdX, fwdY, fwdZ);
      if (fwdLen > 1e-4) {
        fwdX /= fwdLen;
        fwdY /= fwdLen;
        fwdZ /= fwdLen;
      } else {
        fwdX = 0;
        fwdY = 0;
        fwdZ = 1;
      }
      for (let ribbon = 0; ribbon < 2; ribbon += 1) {
        const side = ribbon === 0 ? -1 : 1;
        hullCornerScratch.set(side * 4.0, -0.35, -5.15).applyMatrix4(hull.matrixWorld);
        const tipX = hullCornerScratch.x;
        const tipY = hullCornerScratch.y;
        const tipZ = hullCornerScratch.z;
        for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
          const t = i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
          const distance = wake.lengthM * t;
          const cx = tipX - fwdX * distance;
          const cy = tipY - fwdY * distance;
          const cz = tipZ - fwdZ * distance;
          const left = (plumeBuild.wakeStartVertices[ribbon] + i * 2) * 3;
          const right = left + 3;
          plumeBuild.wakeCenters[left] = cx;
          plumeBuild.wakeCenters[left + 1] = cy;
          plumeBuild.wakeCenters[left + 2] = cz;
          plumeBuild.wakeCenters[right] = cx;
          plumeBuild.wakeCenters[right + 1] = cy;
          plumeBuild.wakeCenters[right + 2] = cz;
          plumeBuild.wakeTangents[left] = fwdX;
          plumeBuild.wakeTangents[left + 1] = fwdY;
          plumeBuild.wakeTangents[left + 2] = fwdZ;
          plumeBuild.wakeTangents[right] = fwdX;
          plumeBuild.wakeTangents[right + 1] = fwdY;
          plumeBuild.wakeTangents[right + 2] = fwdZ;
        }
      }
      wakeCenterAttribute.needsUpdate = true;
      wakeTangentAttribute.needsUpdate = true;
    },
    dispose(): void {
      hullGeometry.dispose();
      hullMaterial.dispose();
      plumeGeometry.dispose();
      plumeMaterial.dispose();
      fallbackVisibilityDepth?.dispose();
    },
  };
}
