import { InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { impostorPosition, type ImpostorAttributes } from '../../src/render/trafficStreams';
import type { SkyriverTraffic } from '../../src/render/trafficTypes';
import { assertUploadedNearHull } from './labTrafficRegimes';

export interface SubmittedIdentity {
  readonly sourceId: number;
  readonly hullAppearance: number;
  readonly twinAppearance: number;
  readonly hullSeed: number;
  readonly twinSeed: number;
  readonly streakAppearance?: number;
  readonly streakSeed?: number;
  readonly colour: readonly [number, number, number];
}

export interface IndividualityPopulation {
  readonly ids: ReadonlySet<number>;
  readonly signatures: ReadonlySet<string>;
  readonly packedAppearances: ReadonlySet<number>;
  readonly paintSignatures: ReadonlySet<string>;
  readonly hueFamilies: ReadonlySet<number>;
  readonly specialCount: number;
  readonly rows: readonly SubmittedIdentity[];
}

export type IdentityClassifier = (appearance: number, seed: number) => { readonly special: boolean };

function hueFamily([red, green, blue]: readonly [number, number, number]): number {
  const hi = Math.max(red, green, blue), lo = Math.min(red, green, blue), span = hi - lo;
  if (span / hi < 0.15) return -1;
  const sector = hi === red ? (green - blue) / span : hi === green ? 2 + (blue - red) / span : 4 + (red - green) / span;
  return Math.floor((((sector / 6) % 1 + 1) % 1) * 12);
}

function update(traffic: SkyriverTraffic, view: PerspectiveCamera, time = 12): void {
  view.updateMatrixWorld(true);
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  traffic.setPixelAngle(angle, angle);
  traffic.setCameraFrame(view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements);
  traffic.update(time, view.position);
}

/** Read each source after the real allocator submits its near hull. */
export function observeTrafficIndividuality(traffic: SkyriverTraffic, classify: IdentityClassifier,
  collapse = false): { readonly cpu: IndividualityPopulation; readonly independent: IndividualityPopulation;
    readonly fixedScale: IndividualityPopulation } {
  const field = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
  if (!(field instanceof Mesh) || !(field.geometry instanceof InstancedBufferGeometry)
    || !(field.material instanceof ShaderMaterial)) throw Error('LAB-IDENTITY-FIELD');
  const geometry = field.geometry;
  const streak = traffic.objects.find(object => object.name === 'skyriver.traffic.streaks');
  if (!(streak instanceof Mesh) || !(streak.geometry instanceof InstancedBufferGeometry)) throw Error('LAB-IDENTITY-STREAK-FIELD');
  const cpuCount = Number(geometry.userData.cpuTwinCount);
  const appearance = geometry.getAttribute('aAppearance');
  const source = geometry.getAttribute('aImp');
  const attribute = (name: string, width: number): Float32Array => {
    const value = geometry.getAttribute(name);
    if (!(value instanceof InstancedBufferAttribute) || !(value.array instanceof Float32Array)) throw Error(`LAB-IDENTITY-ATTRIBUTE: ${name}`);
    return value.array.subarray(cpuCount * width);
  };
  const flow = attribute('aFlow', 4);
  const attrs: ImpostorAttributes = { seed: 424242, placement: 'city', count: flow.length / 4,
    flow, streamArcPhaseSeed: attribute('aImp', 4), route: attribute('aRoute', 4),
    appearance: attribute('aAppearance', 1), row: Float32Array.from({ length: flow.length / 4 }, (_, id) => flow[id * 4]!) };
  const fixedGroups = new Map<number, number[]>();
  const webCount = Number(geometry.userData.webCohortCount);
  for (let local = 0; local < webCount; local += 1) {
    const packed = appearance.getX(cpuCount + local);
    const members = fixedGroups.get(packed) ?? [];
    members.push(local);
    fixedGroups.set(packed, members);
  }
  const fixedSources = [...fixedGroups.values()].sort((a, b) => b.length - a.length)[0]?.slice(0, 128);
  if (!fixedSources || fixedSources.length < 128) throw Error('LAB-IDENTITY-FIXED-SCALE-POPULATION');
  const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
  const point = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  if (Number(field.material.uniforms.uTime!.value) === 0) update(traffic, view, 0);
  update(traffic, view);
  if (Number(field.material.uniforms.uFadeK!.value) !== 1) throw Error('LAB-IDENTITY-FADE-SETTLED');
  let collapsedAppearance: number | undefined;
  let collapsedSeed: number | undefined;
  let collapsedColour: readonly [number, number, number] | undefined;
  const observe = (independent: boolean,
    sources = Array.from({ length: independent ? 128 : Math.min(128, cpuCount) }, (_, id) => id)): IndividualityPopulation => {
    const rows: SubmittedIdentity[] = [];
    for (const local of sources) {
      const sourceId = independent ? cpuCount + local : local;
      if (independent) impostorPosition(attrs, local, 12, point);
      else {
        const car = traffic.carEvidence(sourceId);
        if (!car?.poseEvaluated) throw Error(`LAB-IDENTITY-POSE: ${sourceId}`);
        [point.x, point.y, point.z] = car.position;
      }
      view.position.set(point.x, point.y, point.z + 40);
      view.lookAt(point.x, point.y, point.z);
      update(traffic, view);
      const car = traffic.carEvidence(sourceId);
      if (!car) throw Error(`LAB-IDENTITY-POSE: ${sourceId}`);
      assertUploadedNearHull(traffic, car, view);
      const hull = traffic.objects.find(object => object.name === car.hullMeshName);
      if (!(hull instanceof InstancedMesh) || !hull.instanceColor) throw Error('LAB-IDENTITY-HULL');
      const identity = hull.geometry.getAttribute('aAppearance');
      if (!(identity instanceof InstancedBufferAttribute) || identity.itemSize !== 2) throw Error('LAB-IDENTITY-HULL-ATTRIBUTE');
      const state = geometry.getAttribute('aTwinState');
      if (sourceId >= geometry.instanceCount || state.getW(sourceId) !== sourceId || state.getZ(sourceId) <= 0) {
        throw Error('LAB-IDENTITY-SUBMITTED-POPULATION');
      }
      const matrix = new Matrix4();
      hull.getMatrixAt(car.hullSlot, matrix);
      if (Math.min(...new Vector3().setFromMatrixScale(matrix).toArray()) <= 0) throw Error('LAB-IDENTITY-HULL-VOLUME');
      const originalHull = identity.getX(car.hullSlot), originalTwin = appearance.getX(sourceId);
      const originalHullSeed = identity.getY(car.hullSlot), originalTwinSeed = source.getW(sourceId);
      const streakIdentity = independent ? undefined : streak.geometry.getAttribute('aCarAppearance');
      if (!independent && (!(streakIdentity instanceof InstancedBufferAttribute) || streakIdentity.itemSize !== 2 || car.streakSlot < 0
        || car.streakSlot >= streak.geometry.instanceCount)) throw Error('LAB-IDENTITY-STREAK-POPULATION');
      const originalStreak = streakIdentity?.getX(car.streakSlot);
      const originalStreakSeed = streakIdentity?.getY(car.streakSlot);
      const originalColour = [hull.instanceColor.getX(car.hullSlot), hull.instanceColor.getY(car.hullSlot), hull.instanceColor.getZ(car.hullSlot)] as const;
      collapsedAppearance ??= originalHull;
      collapsedSeed ??= originalHullSeed;
      collapsedColour ??= originalColour;
      if (collapse) {
        identity.setXY(car.hullSlot, collapsedAppearance, collapsedSeed);
        appearance.setX(sourceId, collapsedAppearance);
        source.setW(sourceId, collapsedSeed);
        streakIdentity?.setXY(car.streakSlot, collapsedAppearance, collapsedSeed);
        hull.instanceColor.setXYZ(car.hullSlot, ...collapsedColour);
      }
      try {
        const hullAppearance = identity.getX(car.hullSlot), twinAppearance = appearance.getX(sourceId);
        const hullSeed = identity.getY(car.hullSlot), twinSeed = source.getW(sourceId);
        if (!Number.isFinite(hullAppearance) || !Number.isFinite(hullSeed)
          || hullAppearance !== twinAppearance || hullSeed !== twinSeed) throw Error('LAB-IDENTITY-SAME-CAR');
        const streakAppearance = streakIdentity?.getX(car.streakSlot);
        const streakSeed = streakIdentity?.getY(car.streakSlot);
        if (!independent && (streakAppearance !== hullAppearance || streakSeed !== hullSeed)) throw Error('LAB-IDENTITY-STREAK');
        const colour = [hull.instanceColor.getX(car.hullSlot), hull.instanceColor.getY(car.hullSlot), hull.instanceColor.getZ(car.hullSlot)] as const;
        if (!colour.every(value => Number.isFinite(value) && value > 0)) throw Error('LAB-IDENTITY-COLOUR-POPULATION');
        rows.push({ sourceId, hullAppearance, twinAppearance, hullSeed, twinSeed, streakAppearance, streakSeed, colour });
      } finally {
        identity.setXY(car.hullSlot, originalHull, originalHullSeed);
        appearance.setX(sourceId, originalTwin);
        source.setW(sourceId, originalTwinSeed);
        if (originalStreak !== undefined && originalStreakSeed !== undefined) streakIdentity?.setXY(car.streakSlot, originalStreak, originalStreakSeed);
        hull.instanceColor.setXYZ(car.hullSlot, ...originalColour);
      }
    }
    return { ids: new Set(rows.map(row => row.sourceId)), signatures: new Set(rows.map(row => `${row.hullAppearance}:${row.hullSeed}`)),
      packedAppearances: new Set(rows.map(row => row.hullAppearance)),
      paintSignatures: new Set(rows.map(row => row.colour.map(value => value.toFixed(3)).join(':'))),
      hueFamilies: new Set(rows.map(row => hueFamily(row.colour)).filter(family => family >= 0)),
      specialCount: rows.filter(row => classify(row.hullAppearance, row.hullSeed).special).length, rows };
  };
  return { cpu: observe(false), independent: observe(true), fixedScale: observe(true, fixedSources) };
}

export function assertIndividualityDistribution(population: IndividualityPopulation): void {
  if (population.ids.size < 64) throw Error('LAB-IDENTITY-POPULATION');
  if (population.signatures.size < 32 || population.paintSignatures.size < 32 || population.hueFamilies.size < 6) throw Error('LAB-IDENTITY-DISTRIBUTION');
  if (population.specialCount < 1 || population.specialCount / population.ids.size > 0.15) throw Error('LAB-IDENTITY-RARE-SHARE');
}
