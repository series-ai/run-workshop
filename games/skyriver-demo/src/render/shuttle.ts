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
import type { SkyriverLightSource } from './city';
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
/** T6R-2: the clearcoat catching the city — a narrow hot highlight along each shoulder line. */
const CLEARCOAT: Rgb = [0.8, 0.3, 0.33];

/** Key light from above-front-right; a cool rim from the overcast on up-facing faces. */
const KEY: Vec3 = normalize3([0.35, 0.85, 0.4]);
const RIM: Rgb = [0.012, 0.022, 0.04];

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

  // Fine red bevels follow the outer shoulder of the hull.
  for (let i = 0; i + 1 < body.length; i += 1) {
    const a = body[i]!;
    const b = body[i + 1]!;
    for (const side of [-1, 1]) {
      // On the rounded shoulder: where the roof meets its chamfer.
      const inset = 0.08;
      const ra = a.round ?? 0;
      const rb = b.round ?? 0;
      pushQuad(
        build,
        [side * (a.halfHigh - ra - inset), a.yHigh + 0.015, a.z],
        [side * (b.halfHigh - rb - inset), b.yHigh + 0.015, b.z],
        [side * (b.halfHigh - rb - inset - 0.14), b.yHigh + 0.02, b.z],
        [side * (a.halfHigh - ra - inset - 0.14), a.yHigh + 0.02, a.z],
        CLEARCOAT,
        true,
      );
    }
  }

  // Panel seams follow the side plates and the pointed nose.
  for (let i = 0; i + 1 < body.length; i += 1) {
    const a = body[i]!;
    const b = body[i + 1]!;
    for (const side of [-1, 1]) {
      const at = (r: Ring, k: number): Vec3 => {
        const y = r.yLow + (r.yHigh - r.yLow) * k;
        const half = r.halfLow + (r.halfHigh - r.halfLow) * k;
        return [side * (half + 0.025), y, r.z];
      };
      pushQuad(build, at(a, 0.52), at(b, 0.52), at(b, 0.58), at(a, 0.58), SEAM, true);
    }
  }
  pushQuad(build, [-1.45, 0.29, 4.12], [1.45, 0.29, 4.12], [1.45, 0.27, 4.26], [-1.45, 0.27, 4.26], SEAM, true);
  for (let i = 0; i + 1 < canopy.length; i += 1) {
    const a = canopy[i]!;
    const b = canopy[i + 1]!;
    for (const side of [-1, 1]) {
      pushQuad(build,
        [side * a.halfWidth, a.baseY + 0.01, a.z],
        [side * b.halfWidth, b.baseY + 0.01, b.z],
        [side * (b.halfWidth + 0.1), b.baseY - 0.07, b.z],
        [side * (a.halfWidth + 0.1), a.baseY - 0.07, a.z],
        BEVEL, true);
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
    for (let k = 0; k < 4; k += 1) {
      const z = -4.95 + k * 0.38;
      pushQuad(build,
        [side * NOZZLE_X - 0.38, -0.3, z], [side * NOZZLE_X + 0.38, -0.3, z],
        [side * NOZZLE_X + 0.38, -0.24, z + 0.06], [side * NOZZLE_X - 0.38, -0.24, z + 0.06],
        k === 0 ? BEVEL : SEAM, k === 0);
    }
  }

  // Angled fins grow from the shoulder and meet the rear pod fairings.
  for (const side of [-1, 1]) {
    pushSolidHullPanel(build,
      [[side * 2.85, 0.15, -2.45], [side * 4.15, -0.02, -4.3],
      [side * 4.0, -0.35, -5.15], [side * 2.7, -0.38, -4.62]], 0.09, PAINT_DARK);
    pushQuad(build,
      [side * 2.9, 0.18, -2.5], [side * 3.42, 0.22, -3.7],
      [side * 3.28, 0.18, -4.22], [side * 2.8, 0.13, -3.65], BEVEL, true);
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
    for (const z of [-3.1, -2.3]) pushBox(build, [side * 2.8, 0.42, z], [0.18, 0.08, 0.12], SEAM);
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
    float halfWidth = 0.5 * mix( uWakeRootWidth * 0.24, uWakeTailWidth * 0.3, t );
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
    // The taillight strip's bloom: a hot red bar fading out vertically and at the ends.
    float across = exp( - vTS.y * vTS.y * 7.0 ) * ( 1.0 - smoothstep( 0.65, 0.95, abs( vTS.y ) ) );
    float ends = 1.0 - smoothstep( 0.65, 0.95, abs( vTS.x ) );
    color = vec3( 1.0, 0.04, 0.03 ) * across * ends * 0.3 / max( uIntensity, 0.001 );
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
    outputAlpha = tailFade * distanceFade * smoothstep( 0.01, 0.2, t ) * ( 1.0 - smoothstep( 0.9, 0.98, t ) );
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
}

export interface SkyriverShuttleOptions {
  readonly depthFade?: SkyriverDepthSnapshot;
  readonly lights?: readonly SkyriverLightSource[];
  readonly fixtureLights?: SkyriverFixtureLightUniforms;
  readonly trafficLamps?: SkyriverShuttleTrafficLamps;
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
  const pickupSources = (options.lights ?? []).filter(source => source.role === 'hero-sign' || source.role === 'ordinary-sign');
  const pickupPosition = Array.from({ length: 8 }, () => new THREE.Vector4());
  const pickupAxis = Array.from({ length: 8 }, () => new THREE.Vector4());
  const pickupColor = Array.from({ length: 8 }, () => new THREE.Vector3());
  const pickupCount = { value: 0 };
  const pickupOrder: { source: SkyriverLightSource; distance: number }[] = pickupSources.map(source => ({ source, distance: Infinity }));
  const topNine: { source: SkyriverLightSource; distance: number }[] = [];

  const probeRing = options.probeRing ?? createCorridorProbeRing(options.seed ?? 424242);
  const probeL0 = { value: new THREE.Vector3(probeRing.globalL0[0], probeRing.globalL0[1], probeRing.globalL0[2]) };
  const probeL1 = { value: new THREE.Vector3(probeRing.globalL1[0], probeRing.globalL1[1], probeRing.globalL1[2]) };
  const probeTier = { value: 2.0 };
  const hullBoost = { value: 0.0 };
  const hullTime = { value: 0.0 };
  const trafficLampCount = { value: 0 };
  const trafficLampPos = Array.from({ length: 4 }, () => new THREE.Vector4());
  const trafficLampDir = Array.from({ length: 4 }, () => new THREE.Vector4());
  const fixtureLights = options.fixtureLights ?? createFixtureLightUniforms();
  function syncTrafficLamps(lamps: SkyriverShuttleTrafficLamps | undefined): void {
    const count = lamps === undefined ? 0 : Math.min(4, Math.max(0, lamps.count));
    trafficLampCount.value = count;
    if (lamps === undefined) return;
    for (let i = 0; i < count; i += 1) {
      const b = i * 4;
      trafficLampPos[i]!.set(lamps.posScale[b]!, lamps.posScale[b + 1]!, lamps.posScale[b + 2]!, lamps.posScale[b + 3]!);
      trafficLampDir[i]!.set(lamps.dirWarm[b]!, lamps.dirWarm[b + 1]!, lamps.dirWarm[b + 2]!, lamps.dirWarm[b + 3]!);
    }
  }
  hullMaterial.userData = { probeL0, probeL1, probeTier, hullBoost, hullTime, trafficLampCount, trafficLampPos, trafficLampDir, syncTrafficLamps, fixtureLights };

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
    Object.assign(shader.uniforms, fixtureLights);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute vec3 aSurfaceNormal;\nattribute float aGlass;\nvarying vec3 vGlassNormal;\nvarying vec3 vGlassWorldPosition;\nvarying vec3 vHullLocal;\nvarying vec3 vHullForward;\nvarying vec3 vHullRight;\nvarying vec3 vHullUp;\nvarying float vGlass;',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvGlassNormal = normalize( mat3( modelMatrix ) * aSurfaceNormal );\nvGlassWorldPosition = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvHullLocal = transformed;\nvHullForward = normalize( mat3( modelMatrix ) * vec3( 0.0, 0.0, 1.0 ) );\nvHullRight = normalize( mat3( modelMatrix ) * vec3( 1.0, 0.0, 0.0 ) );\nvHullUp = normalize( mat3( modelMatrix ) * vec3( 0.0, 1.0, 0.0 ) );\nvGlass = aGlass;',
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
varying vec3 vGlassNormal;
varying vec3 vGlassWorldPosition;
varying vec3 vHullLocal;
varying vec3 vHullForward;
varying vec3 vHullRight;
varying vec3 vHullUp;
varying float vGlass;
${SKYRIVER_STRUCTURED_LIGHT_GLSL}
${CORRIDOR_PROBE_RING_GLSL}
${SKYRIVER_FIXTURE_LIGHT_GLSL}`,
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
  float sideSurface = 1.0 - abs( glassNormal.y );

  // 1. Precision-machined aerospace panel seams (screen-space fwidth anti-aliased 1.5px grooves)
  float dz1 = z + 4.82;
  float dz2 = z + 3.42;
  float dz3 = z + 1.82;
  float dz4 = z + 0.22;
  float dz5 = z - 1.58;
  float dz6 = z - 3.38;
  float dz7 = z - 4.88;
  float minSeamZ = min( min( min( abs( dz1 ), abs( dz2 ) ), min( abs( dz3 ), abs( dz4 ) ) ), min( min( abs( dz5 ), abs( dz6 ) ), abs( dz7 ) ) );

  float canopyEdge = mix( 2.02, 1.12, clamp( ( z + 3.8 ) / 7.5, 0.0, 1.0 ) );
  float dxShoulder = ax - ( canopyEdge + 0.08 );
  float dxOuter = ax - ( canopyEdge + 0.48 );
  // Diagonal chine panel break and wing root structural seam
  float dxChine = ( ax - 2.38 ) - ( z + 3.6 ) * 0.19;
  float dxWing = ( ax - 3.18 ) - ( z + 3.8 ) * 0.22;
  // Staggered cross-joints inside the chine panels so it reads as interlocked armor plates, not a grid
  float plateStagger = step( 0.0, dxShoulder ) * ( 1.0 - step( 0.0, dxOuter ) ) * abs( z + 1.05 );
  float minSeamX = min( min( abs( dxShoulder ), abs( dxOuter ) ), min( abs( dxChine ), abs( dxWing ) ) );
  float minSeam = min( minSeamZ, minSeamX );
  if ( plateStagger > 0.001 ) minSeam = min( minSeam, plateStagger );
  float seamFw = clamp( fwidth( minSeam ), 0.004, 0.028 );
  panelGroove = ( 1.0 - smoothstep( 0.011, 0.022 + seamFw, minSeam ) ) * 0.92;

  // Recessed latch / fastener pockets along the primary panel seams
  float latchAlongZ = abs( fract( ( z + 5.0 ) * 1.25 ) - 0.5 );
  float latchPocket = ( 1.0 - smoothstep( 0.03, 0.06, abs( abs( dxOuter ) - 0.06 ) ) )
    * ( 1.0 - smoothstep( 0.04, 0.08, latchAlongZ ) ) * topSurface;
  panelGroove = max( panelGroove, latchPocket * 0.88 );

  // Smooth C1 bevel derivative x * exp(-k * x^2) for crisp physical catch-lights along panel edges
  float gradZ = (
    dz1 * exp( -dz1 * dz1 * 240.0 ) +
    dz2 * exp( -dz2 * dz2 * 240.0 ) +
    dz3 * exp( -dz3 * dz3 * 240.0 ) +
    dz4 * exp( -dz4 * dz4 * 240.0 ) +
    dz5 * exp( -dz5 * dz5 * 240.0 ) +
    dz6 * exp( -dz6 * dz6 * 240.0 ) +
    dz7 * exp( -dz7 * dz7 * 240.0 )
  ) * 1.15;
  float sideSign = smoothstep( -0.04, 0.04, vHullLocal.x ) * 2.0 - 1.0;
  float gradX = (
    dxShoulder * exp( -dxShoulder * dxShoulder * 260.0 ) +
    dxOuter * exp( -dxOuter * dxOuter * 260.0 ) +
    dxChine * exp( -dxChine * dxChine * 220.0 ) * 0.85 +
    dxWing * exp( -dxWing * dxWing * 220.0 ) * 0.85
  ) * sideSign * 1.05;

  // 2. Twin rear dorsal engine-shroud heat-exchanger bays with glowing internal thermal cores
  float bayZ = smoothstep( -5.48, -5.36, z ) * ( 1.0 - smoothstep( -2.55, -2.42, z ) );
  float bayX = smoothstep( 0.52, 0.60, ax ) * ( 1.0 - smoothstep( 1.52, 1.60, ax ) );
  float engineShroudBay = bayZ * bayX * topSurface;
  float louverCoord = ( z + 5.42 ) * 3.8;
  float louverCell = fract( louverCoord );
  float louverFw = clamp( fwidth( louverCoord ), 0.02, 0.18 );
  float louverSlot = smoothstep( 0.22 - louverFw, 0.28 + louverFw, louverCell )
    * ( 1.0 - smoothstep( 0.72 - louverFw, 0.78 + louverFw, louverCell ) );
  float louverRib = 1.0 - louverSlot;
  float louverWindowZ = smoothstep( -5.28, -5.18, z ) * ( 1.0 - smoothstep( -3.65, -3.55, z ) );
  float louverWindowX = smoothstep( 0.68, 0.74, ax ) * ( 1.0 - smoothstep( 1.34, 1.40, ax ) );
  louverVentMask = louverWindowZ * louverWindowX * topSurface * louverSlot;
  gradZ += louverWindowZ * louverWindowX * topSurface * sin( louverCell * 6.2831853 ) * 0.14;
  panelGroove = max( panelGroove, louverVentMask * 0.92 );

  // 3. Multi-material cyberpunk aerospace armor zoning (Stealth Carbon + Titanium + Lacquered Crimson)
  // Forward nose avionics radome & dorsal spine cap in matte stealth-carbon
  float radomeEdge = ( z - 4.45 ) - ax * 0.45;
  float radomeFw = clamp( fwidth( radomeEdge ), 0.008, 0.04 );
  float noseRadomeMask = smoothstep( -radomeFw, radomeFw, radomeEdge ) * topSurface;
  float noseSpineMask = smoothstep( 3.2, 3.35, z ) * ( 1.0 - smoothstep( 4.6, 4.75, z ) )
    * ( 1.0 - smoothstep( 0.44 - seamFw, 0.48 + seamFw, ax ) ) * topSurface;
  float stealthCarbonMask = clamp( noseRadomeMask + noseSpineMask + engineShroudBay * ( 1.0 - louverVentMask ), 0.0, 1.0 );

  // Crisp geometric chine & wingtip interceptor livery blocks (fwidth anti-aliased, zero blurry sine waves)
  float shoulderChineZone = smoothstep( -4.78 - seamFw, -4.72 + seamFw, z )
    * ( 1.0 - smoothstep( 3.32 - seamFw, 3.38 + seamFw, z ) ) * topSurface;
  float chinePlateMask = smoothstep( -seamFw, seamFw, dxShoulder )
    * ( 1.0 - smoothstep( -seamFw, seamFw, dxOuter ) ) * shoulderChineZone;
  // Break the chine plate at panel joints into clean architectural armor segments
  float chineBreak = ( 1.0 - smoothstep( 0.04, 0.08, abs( dz3 ) ) ) + ( 1.0 - smoothstep( 0.04, 0.08, abs( dz5 ) ) );
  chinePlateMask *= clamp( 1.0 - chineBreak, 0.0, 1.0 );

  // Precision crimson-copper anodized accent trim along the inner shoulder edge and wing root
  float innerTrimDist = abs( dxShoulder - 0.055 );
  float innerTrimMask = ( 1.0 - smoothstep( 0.022 - seamFw, 0.032 + seamFw, innerTrimDist ) ) * shoulderChineZone;

  // Swept wingtip geometric interceptor block with crisp angled leading edge
  float wingLeading = ( z + 3.95 ) + ( ax - 2.75 ) * 0.72;
  float wingFw = clamp( fwidth( wingLeading ), 0.008, 0.04 );
  float wingBlockZone = smoothstep( 2.72 - seamFw, 2.78 + seamFw, ax )
    * ( 1.0 - smoothstep( 3.96 - seamFw, 4.02 + seamFw, ax ) )
    * smoothstep( -5.05, -4.95, z ) * ( 1.0 - smoothstep( -2.65, -2.55, z ) ) * topSurface;
  float wingTitaniumBlock = smoothstep( -0.32 - wingFw, -0.28 + wingFw, wingLeading )
    * ( 1.0 - smoothstep( 0.12 - wingFw, 0.16 + wingFw, wingLeading ) ) * wingBlockZone;
  float wingAccentBar = smoothstep( 0.22 - wingFw, 0.26 + wingFw, wingLeading )
    * ( 1.0 - smoothstep( 0.36 - wingFw, 0.40 + wingFw, wingLeading ) ) * wingBlockZone;

  glassNormal = normalize( glassNormal + hullFwd * gradZ + hullRt * gradX );
  float bumpDeltaKey = dot( glassNormal, keyDir ) - dot( unperturbedNormal, keyDir );
  float bumpDeltaRim = dot( glassNormal, rimDir ) - dot( unperturbedNormal, rimDir );
  float bumpHighlight = clamp( bumpDeltaKey * 0.95 + bumpDeltaRim * 0.65, 0.0, 0.26 );
  float bumpShadow = clamp( -bumpDeltaKey * 1.05 - bumpDeltaRim * 0.65, 0.0, 0.42 );

  float titaniumMask = clamp( chinePlateMask * 0.65 + wingTitaniumBlock, 0.0, 1.0 ) * ( 1.0 - panelGroove * 0.9 );
  float copperTrimMask = clamp( innerTrimMask + wingAccentBar, 0.0, 1.0 ) * ( 1.0 - panelGroove * 0.9 );
  liveryAccent = clamp( titaniumMask + copperTrimMask + stealthCarbonMask * 0.5, 0.0, 1.0 );

  // Modulate existing baked face-shaded hull color so every armor zone preserves 3D directional shading
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.38 + vec3( 0.004, 0.005, 0.007 ), stealthCarbonMask * 0.78 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.003, 0.004, 0.006 ), louverVentMask * 0.92 );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3( 0.018, 0.021, 0.027 ), titaniumMask * 0.72 );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.45 + vec3( 0.055, 0.005, 0.004 ), copperTrimMask * 0.75 );
  // Crisp physical bevel catch-light and deep panel seam occlusion
  diffuseColor.rgb += mix( vec3( 0.16, 0.028, 0.036 ), vec3( 0.07, 0.095, 0.13 ), stealthCarbonMask + titaniumMask * 0.5 ) * bumpHighlight;
  diffuseColor.rgb *= 1.0 - clamp( panelGroove * 0.76 + bumpShadow * 0.52, 0.0, 0.88 );
}
float glassGrazing = pow( 1.0 - abs( dot( glassNormal, glassView ) ), 2.0 );
vec3 pickup = vec3(0.0);
vec3 pickupNormal = gl_FrontFacing ? glassNormal : -glassNormal;
vec3 reflectedView = reflect( -glassView, pickupNormal );
float roofMask = smoothstep( 0.04, 0.62, pickupNormal.y );
float specExp = mix( mix( 26.0, 48.0, liveryAccent ), 72.0, vGlass ) * ( 1.0 - panelGroove * 0.55 );
for ( int i = 0; i < 8; i++ ) {
  if ( i >= uPickupCount ) break;
  vec3 delta = vGlassWorldPosition - uPickupPosition[i].xyz;
  vec3 axis = uPickupAxis[i].xyz;
  float along = clamp( dot(delta, axis), -uPickupAxis[i].w, uPickupAxis[i].w );
  vec3 toLight = axis * along - delta;
  float distanceM = length(toLight);
  vec3 lightDir = toLight / max(distanceM, 1e-4);
  float facing = max( dot(pickupNormal, lightDir), 0.0 );
  float streak = pow( max(dot(reflectedView, lightDir), 0.0), specExp );
  float clearcoatRibbon = pow( max(dot(reflectedView, lightDir), 0.0), 14.0 ) * roofMask * ( 1.0 - vGlass * 0.5 );
  float response = localAreaLight( uPickupPosition[i].w, distanceM );
  pickup += uPickupColor[i] * response * detail * ( facing * 0.06 + streak * (0.18 + glassGrazing * 0.45) + clearcoatRibbon * (0.14 + glassGrazing * 0.28) );
}
diffuseColor.rgb += pickup;
vec3 probeAmbient = corridorProbeAmbient( uProbeL0, uProbeL1, pickupNormal.y, uProbeTier );
diffuseColor.rgb += probeAmbient * 0.45 + diffuseColor.rgb * probeAmbient;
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

// Glossy dark canopy gets strong reflections; crimson painted roof gets a refined clearcoat sheen that preserves the dark red paint
float clearcoatGain = mix( 0.18 + liveryAccent * 0.08, 0.56, vGlass * ( 1.0 - canopyArchMask * 0.75 ) );
float fresnelGain = glassGrazing * mix( 0.36, 0.88, vGlass );
vec3 roofEnv = ( envSky + canyonWallEnv ) * ( 1.0 - panelGroove * 0.68 ) * max( roofMask, vGlass * 0.85 ) * ( clearcoatGain + fresnelGain );
float rearDeck = smoothstep( -1.2, -5.4, vHullLocal.z ) * roofMask;
vec3 tailBounce = ( vec3( 0.24, 0.012, 0.016 ) + vec3( 0.14, 0.38, 0.85 ) * uHullBoost ) * rearDeck * ( 0.18 + glassGrazing * 0.32 );
vec3 fixturePool = fixtureSurfaceLight( vGlassWorldPosition, pickupNormal ) * ( 1.0 + roofMask * ( 0.65 + glassGrazing * 0.85 ) );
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
  float headSpec = pow( max( dot( reflectedView, headDir ), 0.0 ), mix( 16.0, 48.0, vGlass ) );
  float headFalloff = clamp( carScale * 18.0 / ( 24.0 + headDist * headDist * 0.045 ), 0.0, 1.2 );
  vec3 headRgb = mix( vec3( 1.0, 0.96, 0.9 ), vec3( 1.0, 0.68, 0.28 ), carWarm );
  vec3 toTail = tailPos - vGlassWorldPosition;
  float tailDist = length( toTail );
  vec3 tailDir = toTail / max( tailDist, 1e-4 );
  float tailBeam = smoothstep( -0.25, 0.55, dot( -carDir, -tailDir ) );
  float tailSpec = pow( max( dot( reflectedView, tailDir ), 0.0 ), mix( 14.0, 42.0, vGlass ) );
  float tailFalloff = clamp( carScale * 16.0 / ( 24.0 + tailDist * tailDist * 0.045 ), 0.0, 1.2 );
  vec3 tailRgb = vec3( 1.0, 0.05, 0.035 );
  float sweepMask = max( roofMask, vGlass ) * ( 0.24 + glassGrazing * 0.62 );
  trafficSweep += ( headRgb * headSpec * headBeam * headFalloff + tailRgb * tailSpec * tailBeam * tailFalloff ) * sweepMask;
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
  float microSpark = beadMask * beadRibbon * ( 0.25 + 0.55 * glassGrazing );
  vec3 glintSource = clamp( pickup * 1.4 + fixturePool * 1.2 + trafficSweep * 1.5 + gantryColor * 0.35, vec3( 0.02, 0.05, 0.08 ), vec3( 0.32, 0.38, 0.45 ) );
  rainGlint = glintSource * microSpark * 0.38;
}
diffuseColor.rgb += roofEnv + tailBounce + fixturePool + trafficSweep + rainGlint;`,
    );
  };
  hullMaterial.customProgramCacheKey = () => 'skyriver-shuttle-hull-world-glass-v9';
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
      // Pure function of the arguments: select the nearest 9 sources without sorting the full array.
      topNine.length = 0;
      const hx = hull.position.x, hy = hull.position.y, hz = hull.position.z;
      for (let s = 0; s < pickupOrder.length; s += 1) {
        const row = pickupOrder[s]!;
        const source = row.source;
        const dx = hx - source.x, dy = hy - source.y, dz = hz - source.z;
        const half = Math.max(source.sizeM[0], source.sizeM[1]) * 0.5;
        const along = Math.max(-half, Math.min(half, dx * source.axis[0] + dy * source.axis[1] + dz * source.axis[2]));
        const distance = Math.hypot(dx - source.axis[0] * along, dy - source.axis[1] * along, dz - source.axis[2] * along);
        row.distance = distance;
        if (topNine.length < 9 || distance < topNine[topNine.length - 1]!.distance) {
          let insertAt = topNine.length;
          while (insertAt > 0 && distance < topNine[insertAt - 1]!.distance) {
            insertAt -= 1;
          }
          if (topNine.length < 9) topNine.push(row);
          for (let move = topNine.length - 1; move > insertAt; move -= 1) {
            topNine[move] = topNine[move - 1]!;
          }
          topNine[insertAt] = row;
        }
      }
      const cutoff = topNine[8]?.distance ?? Infinity;
      pickupCount.value = Math.min(8, topNine.length);
      for (let i = 0; i < pickupCount.value; i++) {
        const row = topNine[i]!, source = row.source;
        const weight = Number.isFinite(cutoff) ? 1 - THREE.MathUtils.smoothstep(row.distance, cutoff * 0.7, cutoff) : 1;
        pickupPosition[i]!.set(source.x, source.y, source.z, source.sizeM[0] * source.sizeM[1]);
        pickupAxis[i]!.set(...source.axis, Math.max(source.sizeM[0], source.sizeM[1]) * 0.5);
        const color = districtAllowed ? source.emission : source.legacyEmission;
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

      for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
        const source = i * 3;
        for (let ribbon = 0; ribbon < 2; ribbon += 1) {
          const ribbonCenters = ribbon === 0 ? wake.leftCenters : wake.rightCenters;
          const ribbonTangents = ribbon === 0 ? wake.leftTangents : wake.rightTangents;
          const left = (plumeBuild.wakeStartVertices[ribbon] + i * 2) * 3;
          const right = left + 3;
          for (let axis = 0; axis < 3; axis += 1) {
            const center = ribbonCenters[source + axis]!;
            const tangent = ribbonTangents[source + axis]!;
            plumeBuild.wakeCenters[left + axis] = center;
            plumeBuild.wakeCenters[right + axis] = center;
            plumeBuild.wakeTangents[left + axis] = tangent;
            plumeBuild.wakeTangents[right + axis] = tangent;
          }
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
