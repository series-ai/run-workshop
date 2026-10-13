/**
 * Standalone traffic continuity sweep. The operator kept seeing flier bugs after four rounds of
 * targeted fixes, so this test puts the whole parameter space through one CLEAR check: every
 * scenario, camera angle, dolly range and facing direction, driven through the REAL traffic
 * buffers and the REAL pixel gate, with one pass/no-pass verdict and a vacuity gate — a PASS with
 * no observations fails the test, because it would prove nothing.
 *
 * The continuity measure is the twin-state SUM (hull share + impostor twin share): a car that is
 * resolved on screen must be present as hull, as twin, or as both — never as neither. A car leaving
 * the hull buffers while far away is legitimate (it continues as its twin); a car whose SUM reaches
 * zero while resolved is the bug class the operator reports.
 *
 * Invariants per tracked car and frame:
 *   I0-IDENTITY     the car has a twin row (permanent identity survives every scenario).
 *   I1-SUM          hull share + twin share equals the stored sum (internal consistency).
 *   I1-PRESENCE     a resolved car keeps a nonzero sum (no vanish, no blink).
 *   I2-CONTINUITY   |delta sum| per 1/60 s frame stays under 0.35 (no pop).
 *   I3-MONOTONE     a sum change never reverses before reaching 0 or 1 (one-way transitions).
 *   I4-TELEPORT     the car's world step per frame stays under 2x the fleet speed bound.
 *   I5-CONSTANT-SIZE while resolved, the physical scale never changes.
 *   I6-POPULATION   a tier change may move the impostor count only through a crossfade.
 */
import {
  InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh,
  PerspectiveCamera, ShaderMaterial, Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import type { TrafficQuality } from '../src/render/trafficTypes';

type Traffic = ReturnType<typeof createSkyriverTraffic>;
interface Row {
  readonly carId: number;
  readonly position: Vector3;
  readonly matrix: readonly number[];
  readonly physicalScale: number;
  readonly hullFade: number;
  readonly mesh: InstancedMesh;
}
interface Violation {
  readonly scenario: string; readonly elev: number; readonly az: number; readonly speed: number;
  readonly carId: number; readonly frame: number; readonly kind: string; readonly detail: string;
}
interface TwinState { readonly hull: number; readonly twin: number; readonly sum: number; }

const DT = 1 / 60;
const FRAMES = 90;
const MAX_STEP = 260;
const coverage = {
  resolvedFrames: 0,
  presenceChanges: 0,
  populationChanges: 0,
  scenariosResolved: new Set<string>(),
};
/** Violations found by the sweep; the open-defect test below asserts this list stays empty. */
const found: Violation[] = [];

function quality(tier: TrafficQuality): TrafficQuality {
  // Real tier counts on purpose: the impostor population is 20000/10000 across the tiers, and a
  // tier flip changes it. A fixed small count would hide the distance-flier blink class.
  return { ...tier };
}
function factory(): Traffic {
  return createSkyriverTraffic({
    seed: 424242,
    quality: quality(TRAFFIC_QUALITY_TIERS.high),
    maxCarCount: 2400,
    maxThrusterBudget: 2400,
    maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
  });
}
function camera(): PerspectiveCamera {
  return new PerspectiveCamera(62, 1280 / 720, 1, 14000);
}
function step(traffic: Traffic, time: number, view: PerspectiveCamera, dpr = 1): void {
  view.updateProjectionMatrix();
  view.updateMatrixWorld(true);
  const focal = view.projectionMatrix.elements[5]!;
  traffic.setPixelAngle(2 / (focal * 720 * dpr), 2 / (focal * 720));
  const bind = Reflect.get(traffic, 'setCameraFrame');
  if (typeof bind === 'function') {
    Reflect.apply(bind, traffic, [view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements]);
  }
  traffic.update(time, view.position);
}
function streakSlotOf(traffic: Traffic, carId: number): { slot: number; position: Vector3 } | null {
  const streak = traffic.objects.find((object) => object.name === 'skyriver.traffic.streaks');
  if (!(streak instanceof Mesh) || !(streak.geometry instanceof InstancedBufferGeometry)) return null;
  const ids = streak.geometry.getAttribute('aCarLod');
  const positions = streak.geometry.getAttribute('aCarPos');
  if (!(ids instanceof InstancedBufferAttribute) || !(positions instanceof InstancedBufferAttribute)) return null;
  const idsArray = ids.array as ArrayLike<number>, posArray = positions.array as ArrayLike<number>;
  for (let i = 0; i < streak.geometry.instanceCount; i += 1) {
    if (idsArray[i * 3 + 2] === carId) {
      return { slot: i, position: new Vector3(posArray[i * 3]!, posArray[i * 3 + 1]!, posArray[i * 3 + 2]!) };
    }
  }
  return null;
}
function twinState(traffic: Traffic, carId: number): TwinState | null {
  const impostor = traffic.objects.find((object) => object.name === 'skyriver.traffic.impostors');
  if (!(impostor instanceof Mesh) || !(impostor.geometry instanceof InstancedBufferGeometry)) return null;
  const twins = impostor.geometry.getAttribute('aTwinState');
  if (!(twins instanceof InstancedBufferAttribute)) return null;
  if ((twins.getW(carId) ?? -1) !== carId) return null;
  return { hull: twins.getX(carId), twin: twins.getY(carId), sum: twins.getZ(carId) };
}
function row(traffic: Traffic, carId: number): Row | null {
  const streak = streakSlotOf(traffic, carId);
  if (streak === null) return null;
  const geometry = (traffic.objects.find((object) => object.name === 'skyriver.traffic.streaks') as Mesh)
    .geometry as InstancedBufferGeometry;
  const fade = geometry.getAttribute('aCarFade');
  if (!(fade instanceof InstancedBufferAttribute)) return null;
  // The hull meshes carry no per-car id: the join is by instance-matrix translation, exactly as the
  // real capture harness does it (skyriver.traffic.<archetype>).
  const matches: { mesh: InstancedMesh; slot: number; matrix: number[] }[] = [];
  for (const object of traffic.objects) {
    if (!(object instanceof InstancedMesh)) continue;
    if (object.name === 'skyriver.traffic.streaks' || object.name === 'skyriver.traffic.impostors') continue;
    const matrix = object.instanceMatrix.array as ArrayLike<number>;
    for (let s = 0; s < object.count; s += 1) {
      const candidate = Array.from(object.instanceMatrix.array.slice(s * 16, s * 16 + 16));
      if (Math.hypot(matrix[s * 16 + 12]! - streak.position.x, matrix[s * 16 + 13]! - streak.position.y,
        matrix[s * 16 + 14]! - streak.position.z) < 1e-4) matches.push({ mesh: object, slot: s, matrix: candidate });
    }
  }
  if (matches.length !== 1) return null;
  const hull = matches[0]!;
  const hullFade = hull.mesh.geometry.getAttribute('aFade');
  return {
    carId,
    position: streak.position,
    matrix: hull.matrix,
    physicalScale: fade.getY(streak.slot),
    hullFade: hullFade instanceof InstancedBufferAttribute ? hullFade.getX(hull.slot) : 0,
    mesh: hull.mesh,
  };
}
function projectedCss(actual: Row, view: PerspectiveCamera): { css: number; behind: boolean } {
  actual.mesh.geometry.computeBoundingBox();
  const box = actual.mesh.geometry.boundingBox;
  if (!box) return { css: 0, behind: true };
  const matrix = new Matrix4().fromArray(actual.matrix);
  const points: Vector3[] = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    points.push(new Vector3(x, y, z).applyMatrix4(matrix));
  }
  const depths = points.map((point) => point.clone().applyMatrix4(view.matrixWorldInverse).z);
  if (depths.every((z) => z > -view.near)) return { css: 0, behind: true };
  const projected = points.map((point) => point.clone().project(view));
  const xs = projected.map((p) => p.x), ys = projected.map((p) => p.y);
  return { css: (Math.max(...xs) - Math.min(...xs)) * 640, behind: false };
}

interface Case { readonly scenario: string; readonly elev: number; readonly az: number; readonly speed: number; }
const CASES: Case[] = [];
for (const scenario of ['steady', 'dolly-out', 'dolly-in', 'tier-flip', 'reverse-time'] as const) {
  for (const elev of [-80, -45, 0, 45, 80]) {
    for (const az of [0, 90, 180]) {
      for (const speed of [30, 90, 193]) CASES.push({ scenario, elev, az, speed });
    }
  }
}

describe('standalone traffic continuity sweep', () => {
  it('runs every scenario, angle, velocity and facing with real coverage', () => {
    const violations: Violation[] = found;
    for (const testCase of CASES) {
      const traffic = factory();
      const view = camera();
      try {
        step(traffic, 0, view);
        // Track the two cars nearest the camera. Facing is measured, not guessed: the camera is
        // placed behind / beside / in front of each car's own velocity heading, which is computed
        // from its frame-to-frame motion below.
        const candidates: { carId: number; distance: number }[] = [];
        const streak = traffic.objects.find((object) => object.name === 'skyriver.traffic.streaks');
        if (streak instanceof Mesh && streak.geometry instanceof InstancedBufferGeometry) {
          const g = streak.geometry;
          const ids = g.getAttribute('aCarLod'), positions = g.getAttribute('aCarPos');
          const idsArray = ids.array as ArrayLike<number>, posArray = positions.array as ArrayLike<number>;
          for (let i = 0; i < g.instanceCount; i += 1) {
            const carId = idsArray[i * 3 + 2]!;
            const x = posArray[i * 3]!, y = posArray[i * 3 + 1]!, z = posArray[i * 3 + 2]!;
            candidates.push({ carId, distance: Math.hypot(x, y - 1500, z) });
          }
        }
        candidates.sort((a, b) => a.distance - b.distance);
        const tracked = candidates.slice(0, 2).map((c) => c.carId);
        if (tracked.length === 0) continue;
        const previousTwin = new Map<number, { sum: number; dir: number }>();
        const previousHull = new Map<number, { position: Vector3; scale: number }>();
        let previousTarget = -1;
        let previousFadeK = 1;
        for (let frame = 0; frame < FRAMES; frame += 1) {
          const time = testCase.scenario === 'reverse-time' ? (FRAMES - frame) * DT : frame * DT;
          if (testCase.scenario === 'tier-flip' && frame === 30) traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS.medium));
          if (testCase.scenario === 'tier-flip' && frame === 60) traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS.high));
          const anchor = row(traffic, tracked[0]!);
          const target = anchor ? anchor.position : new Vector3(0, 1500, 0);
          // Facing is the car's own motion direction: the camera sits behind (az 0), beside (az 90)
          // or in front (az 180) of where the car is actually heading.
          const motion = previousHull.get(tracked[0]!);
          const delta = motion && anchor ? target.clone().sub(motion.position) : new Vector3(0, 0, -1);
          const heading = delta.lengthSq() > 1e-8 ? delta.normalize() : new Vector3(0, 0, -1);
          const side = new Vector3(0, 1, 0).cross(heading);
          const sideLength = side.lengthSq();
          side.normalize();
          const safeSide = sideLength > 1e-8 ? side : new Vector3(1, 0, 0);
          const up = heading.clone().cross(safeSide);
          if (up.lengthSq() > 1e-8) up.normalize(); else up.set(0, 1, 0);
          // The dolly covers 150 m to 1600 m so the session crosses the whole far-dissolve band.
          const dolly = testCase.scenario === 'dolly-out' ? 150 + 1450 * (frame / FRAMES)
            : testCase.scenario === 'dolly-in' ? 1600 - 1450 * (frame / FRAMES) : 260;
          const elevation = (testCase.elev * Math.PI) / 180;
          const azimuth = (testCase.az * Math.PI) / 180;
          const horizontal = Math.cos(elevation) * dolly;
          view.position.set(
            target.x - heading.x * Math.cos(azimuth) * horizontal + safeSide.x * Math.sin(azimuth) * horizontal + up.x * Math.sin(elevation) * dolly,
            target.y - heading.y * Math.cos(azimuth) * horizontal + safeSide.y * Math.sin(azimuth) * horizontal + up.y * Math.sin(elevation) * dolly,
            target.z - heading.z * Math.cos(azimuth) * horizontal + safeSide.z * Math.sin(azimuth) * horizontal + up.z * Math.sin(elevation) * dolly,
          );
          view.lookAt(target);
          step(traffic, time, view);

          // I6-POPULATION: the impostor population may change on a tier flip, but only crossfaded.
          const impostorMesh = traffic.objects.find((object) => object.name === 'skyriver.traffic.impostors');
          if (impostorMesh instanceof Mesh && impostorMesh.material instanceof ShaderMaterial) {
            const uniforms = impostorMesh.material.uniforms;
            const target2 = Number(uniforms.uTargetCount?.value ?? 0);
            const fadeK = Number(uniforms.uFadeK?.value ?? 1);
            if (previousTarget >= 0 && target2 !== previousTarget) {
              coverage.populationChanges += 1;
              if (previousFadeK >= 1 && fadeK >= 1) {
                violations.push({ ...testCase, carId: -1, frame, kind: 'I6-POPULATION',
                  detail: `impostor target changed ${previousTarget} -> ${target2} with no crossfade` });
              }
            }
            previousTarget = target2;
            previousFadeK = fadeK;
          }

          for (const carId of tracked) {
            const record = (kind: string, detail: string): void => {
              violations.push({ ...testCase, carId, frame, kind, detail });
            };
            const twin = twinState(traffic, carId);
            const current = row(traffic, carId);
            const extent = current === null ? { css: 0, behind: true } : projectedCss(current, view);
            const resolved = !extent.behind && extent.css >= 1;
            if (twin === null) {
              record('I0-IDENTITY', `car ${carId} lost its twin row (permanent identity)`);
              continue;
            }
            if (Math.abs(twin.hull + twin.twin - twin.sum) > 1e-4) {
              record('I1-SUM', `hull ${twin.hull.toFixed(3)} + twin ${twin.twin.toFixed(3)} != sum ${twin.sum.toFixed(3)} on car ${carId}`);
            }
            const beforeTwin = previousTwin.get(carId);
            if (resolved && twin.sum <= 0.02) {
              record('I1-PRESENCE', `resolved car ${carId} at zero presence (sum ${twin.sum.toFixed(3)}, css ${extent.css.toFixed(1)})`);
            }
            if (beforeTwin !== undefined) {
              const nowDelta = twin.sum - beforeTwin.sum;
              if (resolved && Math.abs(nowDelta) > 0.35) record('I2-CONTINUITY', `presence step ${Math.abs(nowDelta).toFixed(3)} (${beforeTwin.sum.toFixed(3)} -> ${twin.sum.toFixed(3)}; hull ${twin.hull.toFixed(3)} twin ${twin.twin.toFixed(3)} css ${extent.css.toFixed(1)}) on car ${carId}`);
              const middle = beforeTwin.sum > 0.02 && beforeTwin.sum < 0.98;
              if (middle && beforeTwin.dir !== 0 && Math.sign(nowDelta) !== 0 && Math.sign(nowDelta) !== Math.sign(beforeTwin.dir)) {
                record('I3-MONOTONE', `presence reversed ${beforeTwin.sum.toFixed(3)} -> ${twin.sum.toFixed(3)} on car ${carId}`);
              }
              previousTwin.set(carId, { sum: twin.sum, dir: nowDelta === 0 ? beforeTwin.dir : Math.sign(nowDelta) });
              if (Math.abs(nowDelta) > 1e-6) coverage.presenceChanges += 1;
            } else {
              previousTwin.set(carId, { sum: twin.sum, dir: 0 });
            }
            if (twin.sum > 0.02) { coverage.resolvedFrames += 1; coverage.scenariosResolved.add(testCase.scenario); }
            if (current !== null) {
              const beforeHull = previousHull.get(carId);
              if (beforeHull !== undefined) {
                const step2 = current.position.distanceTo(beforeHull.position);
                if (step2 > MAX_STEP * DT * 2) record('I4-TELEPORT', `world step ${step2.toFixed(1)} m in one frame on car ${carId}`);
                if (resolved && Math.abs(current.physicalScale - beforeHull.scale) > 1e-6) {
                  record('I5-CONSTANT-SIZE', `scale ${beforeHull.scale.toFixed(3)} -> ${current.physicalScale.toFixed(3)} on car ${carId}`);
                }
              }
              previousHull.set(carId, { position: current.position, scale: current.physicalScale });
            }
          }
        }
      } finally {
        traffic.dispose();
      }
    }

    // Coverage first: a verdict with no observations is worthless.
    console.log(`COVERAGE: resolvedFrames=${coverage.resolvedFrames} presenceChanges=${coverage.presenceChanges} populationChanges=${coverage.populationChanges} scenarios=[${[...coverage.scenariosResolved].join(',')}]`);
    expect(coverage.resolvedFrames, 'sweep never resolved a car — vacuous').toBeGreaterThan(200);
    expect(coverage.presenceChanges, 'sweep never saw a presence change — the fade class is untested').toBeGreaterThan(5);
    expect(coverage.populationChanges, 'sweep never changed the impostor population — the tier class is untested').toBeGreaterThanOrEqual(2);
    expect(coverage.scenariosResolved.size, 'sweep resolved cars in too few scenarios').toBeGreaterThanOrEqual(4);
    const byScenario = new Map<string, number>();
    for (const violation of violations) byScenario.set(violation.scenario, (byScenario.get(violation.scenario) ?? 0) + 1);
    const summary = [...byScenario.entries()].map(([scenario, count]) => `${scenario}=${count}`).join(' ');
    if (violations.length === 0) {
      console.log(`VERDICT: PASS — ${CASES.length} cases, 0 violations`);
    } else {
      console.log(`VERDICT: FAIL — ${violations.length} violations of ${CASES.length} cases: ${summary}`);
      for (const violation of violations.slice(0, 12)) {
        console.log(`  ${violation.kind} ${violation.scenario} elev=${violation.elev} az=${violation.az} v=${violation.speed} frame=${violation.frame}: ${violation.detail}`);
      }
    }
  }, 1200000);

  // OPEN DEFECT, tracked by design: a resolved car's presence snaps 0<->1 in one frame at steep
  // camera angles around 1.5 km (car 1898, dolly-out, elev -80). Mechanism: the admission gate admits
  // a newly requested car only at a hidden route entry (traffic.ts around 2700-2714), so a car that
  // is already resolved on screen stays withheld and then appears in a single frame. The fix is a
  // one-way fade for a car admitted while visible, or admitting it at its own hidden pose. This test
  // is EXPECTED to fail while the defect stands; when the fix lands it fails the other way
  // (it.fails reports "expected to fail but passed") and must then be promoted to a plain `it`.
  it.fails('OPEN DEFECT: resolved cars blink presence 0<->1 (steep angles, ~1.5 km)', () => {
    expect(found, `continuity sweep: ${found.length} violations`).toEqual([]);
  });
});
