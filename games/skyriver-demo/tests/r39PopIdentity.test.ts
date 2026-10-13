import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Mesh, PerspectiveCamera, ShaderMaterial, ShaderLib, UniformsUtils, Vector3 } from 'three';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { TRAFFIC_APPEARANCE_PROFILES } from '../src/render/trafficAppearance';
import { trafficHullIgnNoise, trafficHullFragmentDiscarded } from '../src/render/trafficAppearanceModel';

type Position = [number, number, number];
interface StreakSample {
  carId: number;
  fade: number;
  hullFade: number;
  position: Position;
  profile: number;
  lod: [number, number];
  slot: number;
}
interface HullSample {
  mesh: string;
  slot: number;
  carId: number | null;
  matrix: number[];
  fade: number;
}
interface PopEvent {
  type: string;
  carId?: number | null;
  [field: string]: unknown;
}
interface Frame {
  streaks: StreakSample[];
  hulls: HullSample[];
}
interface Detector {
  compareStreakFrames(previous: StreakSample[], current: StreakSample[], project: (p: Position) => number[] | null): PopEvent[];
  compareHullFrames(previous: HullSample[], current: HullSample[], project: (p: Position) => number[] | null): PopEvent[];
}
const imported: unknown = createRequire(import.meta.url)('../tools/render-evidence/pop-continuity.cjs');
if (typeof imported !== 'object' || imported === null ||
  !('compareStreakFrames' in imported) || typeof imported.compareStreakFrames !== 'function' ||
  !('compareHullFrames' in imported) || typeof imported.compareHullFrames !== 'function') {
  throw new Error('R39_POP_HELPER_API_MISSING');
}
const detector = imported as Detector;
const proofDirectory = process.env.R39_POP_PROOF_DIR;
const loadedSourceHashes = {
  traffic: createHash('sha256').update(readFileSync(new URL('../src/render/traffic.ts', import.meta.url))).digest('hex'),
  appearance: createHash('sha256').update(readFileSync(new URL('../src/render/trafficAppearance.ts', import.meta.url))).digest('hex'),
  model: createHash('sha256').update(readFileSync(new URL('../src/render/trafficAppearanceModel.ts', import.meta.url))).digest('hex'),
  handover: createHash('sha256').update(readFileSync(new URL('../src/render/lightHandover.ts', import.meta.url))).digest('hex'),
  helper: createHash('sha256').update(readFileSync(new URL('../tools/render-evidence/pop-continuity.cjs', import.meta.url))).digest('hex'),
  test: createHash('sha256').update(readFileSync(new URL('./r39PopIdentity.test.ts', import.meta.url))).digest('hex'),
};
function receipt(name: string, value: Record<string, unknown>): void {
  if (!proofDirectory) return;
  mkdirSync(proofDirectory, { recursive: true });
  writeFileSync(proofDirectory + '/' + name + '.json', JSON.stringify({ ...value, sourceHashes: loadedSourceHashes }, null, 2) + '\n');
}
function camera(): PerspectiveCamera {
  const result = new PerspectiveCamera(62, 1280 / 720, 1, 10000);
  result.position.set(0, 1500, 0);
  result.lookAt(0, 1500, -1000);
  result.updateMatrixWorld(true);
  return result;
}
function projection(cam: PerspectiveCamera): (position: Position) => number[] | null {
  const p = new Vector3();
  return position => {
    p.fromArray(position).project(cam);
    return p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1
      ? [(p.x + 1) * 640, (1 - p.y) * 360] : null;
  };
}
function snapshot(traffic: ReturnType<typeof createSkyriverTraffic>): Frame {
  const streak = traffic.objects.find(o => o.name === 'skyriver.traffic.streaks');
  if (!(streak instanceof Mesh) || !(streak.geometry instanceof InstancedBufferGeometry)) throw new Error('R39_STREAK_BUFFER_MISSING');
  const g = streak.geometry, pos = g.getAttribute('aCarPos'), fade = g.getAttribute('aCarFade'), lod = g.getAttribute('aCarLod'), shape = g.getAttribute('aCarShape');
  const cpuStreaks: StreakSample[] = Array.from({ length: g.instanceCount }, (_, slot) => ({
    carId: lod.getZ(slot), fade: fade.getX(slot), hullFade: fade.getX(slot), position: [pos.getX(slot), pos.getY(slot), pos.getZ(slot)],
    profile: shape.getX(slot), lod: [lod.getX(slot), lod.getY(slot)], slot,
  }));
  const twinMesh = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
  if (!(twinMesh instanceof Mesh) || !(twinMesh.material instanceof ShaderMaterial)) throw Error('R39_NATIVE_TWIN_BUFFER_MISSING');
  const twinState = twinMesh.geometry.getAttribute('aTwinState'), twinPose = twinMesh.geometry.getAttribute('aTwinPose');
  const prefix: unknown = twinMesh.material.uniforms.uCpuTwinCount?.value;
  if (!(twinState instanceof InstancedBufferAttribute) || !(twinPose instanceof InstancedBufferAttribute)
    || typeof prefix !== 'number') throw Error('R39_NATIVE_TWIN_PREFIX_MISSING');
  const nativeCpuById = new Map(cpuStreaks.map(row => [row.carId, row]));
  const streaks: StreakSample[] = Array.from({ length: prefix }, (_, carId) => {
    const cpu = nativeCpuById.get(carId);
    if (twinState.getX(carId) > 0 && !cpu) throw Error('R39_POSITIVE_TWIN_HULL_SHARE_WITHOUT_CPU_ROW');
    const hullFade = cpu?.fade ?? 0;
    const matrixOffset = carId * 16;
    return { carId, hullFade, fade: hullFade + twinState.getY(carId),
      position: cpu?.position ?? [twinPose.array[matrixOffset + 12]!, twinPose.array[matrixOffset + 13]!, twinPose.array[matrixOffset + 14]!],
      profile: cpu?.profile ?? Math.floor(twinMesh.geometry.getAttribute('aAppearance').getX(carId)),
      lod: cpu?.lod ?? [0, 0], slot: cpu?.slot ?? prefix + carId };
  });
  const hulls: HullSample[] = [];
  const streakById = new Map<number, StreakSample>();
  for (const row of streaks) {
    if (streakById.has(row.carId)) throw Error('R39_REAL_CAR_IDS_NOT_UNIQUE');
    streakById.set(row.carId, row);
  }
  // Actual public ID-to-native-slot metadata accounts for hulls with no lamp row.
  const hullOwners = new Map<string, ReturnType<typeof traffic.carEvidence>>();
  const capacity = traffic.objects.reduce((sum, object) => sum + (object instanceof InstancedMesh ? object.instanceMatrix.count : 0), 0);
  for (let carId = 0; carId < capacity; carId += 1) {
    const evidence = traffic.carEvidence(carId);
    if (!evidence || evidence.hullMeshName === null || evidence.hullSlot < 0) continue;
    if (evidence.carId !== carId) throw Error('R39_NATIVE_ID_METADATA_MISMATCH');
    const key = evidence.hullMeshName + ':' + evidence.hullSlot;
    if (hullOwners.has(key)) throw Error('R39_NATIVE_SLOT_ID_AMBIGUOUS');
    hullOwners.set(key, evidence);
  }
  const matchedStreakIds = new Set<number>();
  for (const object of traffic.objects) {
    if (!(object instanceof InstancedMesh)) continue;
    const profile = TRAFFIC_APPEARANCE_PROFILES.findIndex(p => object.name === 'skyriver.traffic.' + p.name);
    const hullFade = object.geometry.getAttribute('aFade');
    if (hullFade.itemSize !== 1 || !(hullFade.array instanceof Float32Array)) throw new Error('R33_REAL_HULL_FADE_MISSING');
    for (let slot = 0; slot < object.count; slot += 1) {
      const owner = hullOwners.get(object.name + ':' + slot);
      if (!owner || owner.profileIndex !== profile) throw Error('R39_NATIVE_HULL_ID_MISSING');
      const matrix = Array.from(object.instanceMatrix.array.slice(slot * 16, slot * 16 + 16));
      if (owner.position.some((value, axis) => Math.abs(value - matrix[12 + axis]!) > 1e-4)) {
        throw Error('R39_NATIVE_OWNER_CENTRE_MISMATCH');
      }
      const row = streakById.get(owner.carId);
      if (row) {
        if (matchedStreakIds.has(row.carId)) throw Error('R39_STREAK_HULL_OWNER_AMBIGUOUS');
        matchedStreakIds.add(row.carId);
      }
      if (hullFade.getX(slot) > 0 && !row) throw Error('R39_POSITIVE_HULL_STREAK_ID_MISMATCH');
      if (row && (row.profile !== profile || row.position.some((v, axis) => Math.abs(v - matrix[12 + axis]!) > 1e-4))) {
        throw Error('R39_REAL_CAR_CENTRE_MISMATCH');
      }
      // Keep zero-F hulls and their raw relocation events. No raster discard inference.
      hulls.push({ mesh: object.name, slot, carId: owner.carId, matrix, fade: hullFade.getX(slot) });
    }
  }
  if (cpuStreaks.some(row => !matchedStreakIds.has(row.carId))) throw Error('R39_STREAK_HULL_OWNER_MISSING');
  if (new Set(streaks.map(s => s.carId)).size !== streaks.length) throw new Error('R39_REAL_CAR_IDS_NOT_UNIQUE');
  return { streaks, hulls };
}
/** Select an actual source whose100m fault stays in the detector's fixed view. */
function relocationFaultCar(frame: Frame, project: (p: Position) => number[] | null): StreakSample | undefined {
  return frame.streaks.find(row => {
    const before = project(row.position), after = project([row.position[0] + 100, row.position[1], row.position[2]]);
    return row.hullFade > 0.9 && before !== null && after !== null
      && Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!) > 60;
  });
}
function setup(seed = 424242) {
  const traffic = createSkyriverTraffic({ seed, quality: TRAFFIC_QUALITY_TIERS.high, maxImpostors: 0 });
  const cam = camera();
  traffic.setAnchor(0, 1500, 0, 0, 160, 0, 0);
  traffic.update(0, cam.position);
  traffic.update(12, cam.position);
  return { traffic, cam, project: projection(cam) };
}
function actualStreak(traffic: ReturnType<typeof createSkyriverTraffic>): InstancedBufferGeometry {
  const mesh = traffic.objects.find(o => o.name === 'skyriver.traffic.streaks');
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof InstancedBufferGeometry)) throw new Error('R39_STREAK_BUFFER_MISSING');
  return mesh.geometry;
}
function actualHull(traffic: ReturnType<typeof createSkyriverTraffic>, row: HullSample): InstancedMesh {
  const mesh = traffic.objects.find(o => o.name === row.mesh);
  if (!(mesh instanceof InstancedMesh)) throw new Error('R39_HULL_BUFFER_MISSING');
  return mesh;
}

describe('R39 independent real-buffer pop identity', () => {
  it.each([424242, 0, 2147483647])('keeps same-car fade continuous through three tier changes at seed %i', seed => {
    const { traffic, cam, project } = setup(seed);
    let prior: Frame | null = null;
    let initialIds: number[] = [];
    const initialOwners = new Map<number | null, string>();
    let packedRemaps = 0, invalidSlotFadeJumps = 0, maxSameIdFadeStep = 0, fadeEvents = 0, packedIdentityFaultEvents = 0;
    const rawHullEvents: unknown[] = [];
    const counts: Record<string, number> = {};
    const transitions: unknown[] = [];
    try {
      for (let frame = 0; frame <= 540; frame += 1) {
        const tier = frame === 60 ? 'low' : frame === 210 ? 'medium' : frame === 360 ? 'high' : null;
        if (tier) traffic.setQuality(TRAFFIC_QUALITY_TIERS[tier]);
        const time = 12 + frame / 60;
        traffic.update(time, cam.position);
        const current = snapshot(traffic);
        if (frame === 0) {
          initialIds = current.streaks.map(row => row.carId);
          for (const row of current.hulls) initialOwners.set(row.carId, row.mesh + ':' + row.slot);
        }
        expect(current.streaks).toHaveLength(2400);
        expect(current.hulls.length).toBeLessThanOrEqual(2400);
        expect(current.streaks.every((row, slot) => row.carId === initialIds[slot])).toBe(true);
        const twinMesh = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
        if (!(twinMesh instanceof Mesh)) throw Error('R39_NATIVE_TWIN_BUFFER_MISSING');
        const twinState = twinMesh.geometry.getAttribute('aTwinState');
        if (!(twinState instanceof InstancedBufferAttribute)) throw Error('R39_NATIVE_TWIN_STATE_MISSING');
        for (const row of current.streaks) {
          expect(twinState.getW(row.carId)).toBe(row.carId);
          expect(twinState.getX(row.carId)).toBe(row.hullFade);
          expect(row.fade).toBeCloseTo(twinState.getZ(row.carId), 6);
          expect(twinState.getZ(row.carId)).toBeGreaterThanOrEqual(0);
          expect(twinState.getZ(row.carId)).toBeLessThanOrEqual(1);
        }
        expect(current.hulls.every(row => row.carId !== null && row.fade === twinState.getX(row.carId))).toBe(true);
        if (tier) transitions.push({ frame, time, tier, actualCars: current.streaks.length });
        if (prior) {
          const sameCar = new Map(prior.streaks.map(row => [row.carId, row]));
          for (let slot = 0; slot < current.streaks.length; slot += 1) {
            const row = current.streaks[slot]!, oldSlot = prior.streaks[slot], oldCar = sameCar.get(row.carId);
            if (oldSlot && oldSlot.carId !== row.carId) {
              packedRemaps += 1;
              if (Math.abs(row.fade - oldSlot.fade) > 0.35 && project(row.position)) invalidSlotFadeJumps += 1;
            }
            if (oldCar) maxSameIdFadeStep = Math.max(maxSameIdFadeStep, Math.abs(row.fade - oldCar.fade));
          }
          const fade = detector.compareStreakFrames(prior.streaks, current.streaks, project);
          fadeEvents += fade.length;
          const priorSlots = prior.streaks.map(row => ({ ...row, carId: row.slot }));
          const currentSlots = current.streaks.map(row => ({ ...row, carId: row.slot }));
          packedIdentityFaultEvents += detector.compareStreakFrames(priorSlots, currentSlots, project).length;
          for (const event of detector.compareHullFrames(prior.hulls, current.hulls, project)) {
            counts[event.type] = (counts[event.type] ?? 0) + 1;
            const before = prior.streaks.find(s => s.carId === event.carId), after = current.streaks.find(s => s.carId === event.carId);
            rawHullEvents.push({ frame, rendererTimeSeconds: time, camera: { position: cam.position.toArray(), quaternion: cam.quaternion.toArray(), fov: cam.fov }, event, previousStreak: before ?? null, currentStreak: after ?? null });
          }
        }
        prior = current;
      }
      const result = { seed, frames: 541, transitions, packedRemaps, invalidSlotFadeJumps, maxSameIdFadeStep, unchangedFadeLimit: 0.35, actualIdFadeEvents: fadeEvents, packedIdentityFaultEvents, faultControl: 'The actual helper receives the same real values with packed slot IDs in place of stable car IDs.', rawHullCounts: counts, rawHullEvents, gpuReadback: false, pass: fadeEvents === 0 && maxSameIdFadeStep < 0.35 && packedRemaps === 0 && invalidSlotFadeJumps === 0 };
      receipt('seed-' + seed, result);
      expect(packedRemaps).toBe(0);
      expect(invalidSlotFadeJumps).toBe(0);
      expect(maxSameIdFadeStep).toBeLessThan(0.35);
      expect(fadeEvents).toBe(0);
      expect(packedIdentityFaultEvents).toBe(invalidSlotFadeJumps);
    } finally { traffic.dispose(); }
  });

  it('rejects packed-slot identity after a real-buffer repack fault', () => {
    const { traffic, project } = setup();
    try {
      const initial = snapshot(traffic);
      const visible = initial.streaks.filter(row => row.hullFade > 0.9 && project(row.position));
      const first = visible[0], second = visible[1];
      if (!first || !second) throw Error('R39_TWO_VISIBLE_REAL_CARS_REQUIRED');
      const geometry = actualStreak(traffic);
      geometry.getAttribute('aCarFade').setX(first.slot, 0.1);
      const before = snapshot(traffic);
      for (const name of ['aCarPos', 'aCarDir', 'aCarFade', 'aCarShape', 'aCarLod']) {
        const attribute = geometry.getAttribute(name);
        if (!(attribute instanceof InstancedBufferAttribute)) throw Error('R39_REAL_REPACK_ATTRIBUTE_MISSING');
        for (let axis = 0; axis < attribute.itemSize; axis += 1) {
          const a = first.slot * attribute.itemSize + axis, b = second.slot * attribute.itemSize + axis;
          const value = attribute.array[a]!;
          attribute.array[a] = attribute.array[b]!;
          attribute.array[b] = value;
        }
        attribute.needsUpdate = true;
      }
      const after = snapshot(traffic);
      const actualIdEvents = detector.compareStreakFrames(before.streaks, after.streaks, project);
      expect(actualIdEvents).toHaveLength(0);
      const wrongBefore = before.streaks.map(row => ({ ...row, carId: row.slot }));
      const wrongAfter = after.streaks.map(row => ({ ...row, carId: row.slot }));
      const faults = detector.compareStreakFrames(wrongBefore, wrongAfter, project);
      expect(faults).toHaveLength(2);
      expect(faults.every(event => event.type === 'fadeJump')).toBe(true);
      receipt('packed-identity-repack-fault', { firstCarId: first.carId, secondCarId: second.carId,
        actualBufferRepack: true, injectedFadeContrast: true, unchangedFadeLimit: 0.35,
        actualIdEvents, packedSlotEvents: faults, productionRemapClaim: false });
    } finally { traffic.dispose(); }
  });

  // @lab-companion r39PopIdentity.test.ts#rejects packed-slot identity after a real-buffer repack fault
  it.each([[0.3499, 0], [0.3501, 1]])('keeps the actual same-ID fade limit at step %f', (step, expected) => {
    const { traffic, project } = setup();
    try {
      const before = snapshot(traffic), car = before.streaks.find(row => row.hullFade > 0.9 && project(row.position));
      if (!car) throw new Error('R39_VISIBLE_REAL_CAR_MISSING');
      actualStreak(traffic).getAttribute('aCarFade').setX(car.slot, car.fade - step);
      const after = snapshot(traffic), events = detector.compareStreakFrames(before.streaks, after.streaks, project);
      receipt('fade-fault-' + step, { carId: car.carId, step, events, expected, actualBufferFault: true });
      expect(events).toHaveLength(expected);
      if (expected) expect(events[0]!.carId).toBe(car.carId);
    } finally { traffic.dispose(); }
  });

  it.each([[0.5001, 0], [0.4999, 1]])('keeps physical scale blink limits at scale ratio %f', (ratio, expected) => {
    const { traffic, project } = setup();
    try {
      const before = snapshot(traffic), car = before.streaks.find(row => row.hullFade > 0.9 && project(row.position)), hull = before.hulls.find(row => row.carId === car?.carId);
      if (!car || !hull) throw new Error('R39_VISIBLE_REAL_HULL_MISSING');
      const mesh = actualHull(traffic, hull);
      for (let k = 0; k < 12; k += 1) mesh.instanceMatrix.array[hull.slot * 16 + k] = hull.matrix[k]! * ratio;
      const after = snapshot(traffic), events = detector.compareHullFrames(before.hulls, after.hulls, project).filter(e => e.carId === car.carId);
      receipt('scale-fault-' + ratio, { carId: car.carId, ratio, events, expected, actualBufferFault: true });
      expect(events).toHaveLength(expected);
      if (expected) expect(events[0]!.type).toBe('blink');
    } finally { traffic.dispose(); }
  });

  it.each([0, 1e-6, 0.5, 1])('keeps raw same-ID relocation with aFade %f', fade => {
    const { traffic, cam, project } = setup();
    try {
      const before = snapshot(traffic), car = relocationFaultCar(before, project);
      const hull = before.hulls.find(row => row.carId === car?.carId);
      if (!car || !hull) throw new Error('R39_VISIBLE_REAL_HULL_MISSING');
      const mesh = actualHull(traffic, hull), streak = actualStreak(traffic);
      mesh.geometry.getAttribute('aFade').setX(hull.slot, fade);
      const prior = snapshot(traffic), movedX = car.position[0] + 100;
      mesh.instanceMatrix.array[hull.slot * 16 + 12] = movedX;
      streak.getAttribute('aCarPos').setX(car.slot, movedX);
      const after = snapshot(traffic), events = detector.compareHullFrames(prior.hulls, after.hulls, project).filter(e => e.carId === car.carId);
      expect(events).toHaveLength(1);
      const event = events[0]!;
      expect(event.type).toBe('teleport');
      expect(event.previousHullFade).toBeCloseTo(fade, 7);
      expect(event.currentHullFade).toBeCloseTo(fade, 7);
      expect(event).not.toHaveProperty('previousHullFullyDiscarded');
      expect(event).not.toHaveProperty('currentHullFullyDiscarded');
      expect(event).not.toHaveProperty('bayerMinimum');
      expect(after.streaks.find(row => row.carId === car.carId)!.fade).toBeGreaterThan(0.9);
      receipt('relocation-fade-' + fade, { event, previousStreak: car, currentStreak: after.streaks.find(row => row.carId === car.carId), actualBufferFault: true, lampInvisibilityClaim: false, rendererTimeSeconds: 12, seed: 424242, camera: { position: cam.position.toArray(), quaternion: cam.quaternion.toArray(), fov: cam.fov } });
    } finally { traffic.dispose(); }
  });

  it.each([
    ['CSS', 59.9, 0], ['CSS', 60.1, 1],
    ['metres', 24.99, 0], ['metres', 25.01, 1],
  ] as const)('keeps the relocation limit at %s %f', (unit, amount, expected) => {
    const { traffic, cam } = setup();
    try {
      let before = snapshot(traffic);
      const firstProjection = projection(cam);
      const car = before.streaks.find(row => row.hullFade > 0.9 && firstProjection(row.position));
      if (!car) throw new Error('R39_VISIBLE_REAL_CAR_MISSING');
      if (unit === 'metres') {
        cam.position.fromArray(car.position).add(new Vector3(0, 0, 150));
        cam.lookAt(new Vector3().fromArray(car.position));
        cam.updateMatrixWorld(true);
        traffic.update(12, cam.position);
        before = snapshot(traffic);
      }
      const row = before.streaks.find(r => r.carId === car.carId), hull = before.hulls.find(r => r.carId === car.carId);
      if (!row || !hull) throw new Error('R39_REAL_FAULT_CAR_MISSING');
      const project = projection(cam), p0 = project(row.position), p1 = project([row.position[0] + 1, row.position[1], row.position[2]]);
      if (!p0 || !p1) throw new Error('R39_REAL_FAULT_CAR_NOT_PROJECTED');
      const pixelsPerMetre = Math.abs(p1[0]! - p0[0]!);
      const move = unit === 'CSS' ? amount / pixelsPerMetre : amount;
      const mesh = actualHull(traffic, hull), streak = actualStreak(traffic), newX = row.position[0] + move;
      mesh.instanceMatrix.array[hull.slot * 16 + 12] = newX;
      streak.getAttribute('aCarPos').setX(row.slot, newX);
      const after = snapshot(traffic), afterRow = after.streaks.find(r => r.carId === row.carId)!;
      const p2 = project(afterRow.position);
      if (!p2) throw new Error('R39_REAL_FAULT_CAR_LEFT_VIEW');
      const actualWorldMove = Math.abs(afterRow.position[0] - row.position[0]), actualCssMove = Math.hypot(p2[0]! - p0[0]!, p2[1]! - p0[1]!);
      if (unit === 'CSS') expect(actualWorldMove).toBeGreaterThan(25);
      else expect(actualCssMove).toBeGreaterThan(60);
      const events = detector.compareHullFrames(before.hulls, after.hulls, project).filter(e => e.carId === row.carId);
      receipt('relocation-limit-' + unit + '-' + amount, { actualWorldMove, actualCssMove, expected, events, camera: { position: cam.position.toArray(), quaternion: cam.quaternion.toArray(), fov: cam.fov }, rendererTimeSeconds: 12, beforeStreak: row, afterStreak: afterRow, actualBufferFault: true });
      expect(events).toHaveLength(expected);
      if (expected) expect(events[0]!.type).toBe('teleport');
    } finally { traffic.dispose(); }
  });

  it.each(['previous', 'current', 'both'] as const)('keeps the raw relocation when %s identity is missing', missing => {
    const { traffic, cam, project } = setup();
    try {
      const before = snapshot(traffic), car = relocationFaultCar(before, project), hull = before.hulls.find(row => row.carId === car?.carId);
      if (!car || !hull) throw new Error('R39_VISIBLE_REAL_HULL_MISSING');
      const mesh = actualHull(traffic, hull), streak = actualStreak(traffic), movedX = car.position[0] + 100;
      mesh.instanceMatrix.array[hull.slot * 16 + 12] = movedX;
      streak.getAttribute('aCarPos').setX(car.slot, movedX);
      const after = snapshot(traffic);
      if (missing !== 'current') before.hulls.find(row => row.carId === car.carId)!.carId = null;
      if (missing !== 'previous') after.hulls.find(row => row.carId === car.carId)!.carId = null;
      const events = detector.compareHullFrames(before.hulls, after.hulls, project).filter(e => e.mesh === hull.mesh && e.i === hull.slot);
      receipt('missing-identity-' + missing, { events, expected: 1, carId: car.carId, actualGeometryBufferFault: true, removedMetadataAssociation: missing, rendererTimeSeconds: 12, seed: 424242, camera: { position: cam.position.toArray(), quaternion: cam.quaternion.toArray(), fov: cam.fov }, previousStreak: car, currentStreak: after.streaks.find(row => row.carId === car.carId) });
      expect(events).toHaveLength(1);
      expect(events[0]!.type).toBe('teleport');
      expect(events[0]!.identityKnown).toBe(false);
    } finally { traffic.dispose(); }
  });

  it('uses aFade and the strict IGN discard term in all six actual hull materials', () => {
    const { traffic } = setup();
    try {
      const meshes = traffic.objects.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
      expect(meshes).toHaveLength(6);
      const hooks: unknown[] = [];
      for (const mesh of meshes) {
        const shader = { uniforms: UniformsUtils.clone(ShaderLib.basic.uniforms), vertexShader: ShaderLib.basic.vertexShader, fragmentShader: ShaderLib.basic.fragmentShader };
        const material = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
        Reflect.apply(material.onBeforeCompile, material, [shader, undefined]);
        expect(shader.vertexShader).toContain('attribute float aFade;');
        expect(shader.vertexShader).toContain('vHullFade = aFade;');
        expect(mesh.geometry.getAttribute('aFade').itemSize).toBe(1);
        const expression = shader.fragmentShader.match(/return fract\(([\d.]+) \* fract\(dot\(p, vec2\(([\d.]+), ([\d.]+)\)\)\)\);/);
        const condition = shader.fragmentShader.match(/if \(skyriverIgn\(gl_FragCoord.xy\) ([<=>]+) vHullFade\) discard;/);
        if (!expression || !condition) throw new Error('R33_ACTUAL_IGN_TERM_MISSING');
        expect(expression.slice(1).map(Number)).toEqual([52.9829189, 0.06711056, 0.00583715]);
        expect(condition[1]).toBe('>');
        expect(shader.fragmentShader).toContain('if (vHullFade <= 0.0) discard;');
        const fract = (value: number) => value - Math.floor(value);
        const actual = (x: number, y: number) => fract(Number(expression[1]) * fract(x * Number(expression[2]) + y * Number(expression[3])));
        const samples = Array.from({ length: 1024 }, (_, i) => {
          const point: [number, number] = [i % 32 + 0.5, Math.floor(i / 32) + 0.5];
          const independent = fract(52.9829189 * fract(point[0] * 0.06711056 + point[1] * 0.00583715));
          expect(actual(...point)).toBe(independent);
          expect(trafficHullIgnNoise(point)).toBe(independent);
          for (const fade of [0, 1e-6, 0.5, 1]) expect(trafficHullFragmentDiscarded(fade, point)).toBe(independent > fade);
          expect(trafficHullFragmentDiscarded(independent, point)).toBe(false);
          expect(trafficHullFragmentDiscarded(independent - 1e-9, point)).toBe(true);
          return { point, noise: actual(...point) };
        });
        expect(actual(0, 0)).toBe(0);
        expect(trafficHullFragmentDiscarded(0, [0, 0])).toBe(true);
        expect(trafficHullFragmentDiscarded(1e-6, [0, 0])).toBe(false);
        const equalityPoint: [number, number] = [0.5, 0.5];
        const equalityFade = actual(...equalityPoint);
        expect(equalityFade).toBeGreaterThan(0);
        expect(trafficHullFragmentDiscarded(equalityFade, equalityPoint)).toBe(false);
        const fades = [0, 1e-6, 0.5, 1].map(fade => ({ fade, survivingSamples: samples.filter(s => !(s.noise > fade)).length }));
        expect(fades[2]!.survivingSamples).toBeGreaterThan(450);
        expect(fades[2]!.survivingSamples).toBeLessThan(575);
        expect(fades[3]!.survivingSamples).toBe(1024);
        hooks.push({ mesh: mesh.name, shaderSha256: createHash('sha256').update(shader.fragmentShader).digest('hex'), cacheKey: material.customProgramCacheKey(), condition: condition[0], actualExpression: expression[0], fades, samples });
      }
      receipt('actual-fragment-ign', { hooks, gpuReadback: false, precision: 'CPU scalar checks do not prove GPU rounding or visible hull area.', universalFullyDiscardedClaim: false, lampInvisibilityClaim: false });
    } finally { traffic.dispose(); }
  });
});
