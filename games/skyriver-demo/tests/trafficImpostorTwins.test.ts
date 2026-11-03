import { describe, expect, it } from 'vitest';
import { InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Mesh, ShaderMaterial, Vector3 } from 'three';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { deriveImpostorAttributes } from '../src/render/trafficStreams';
import type { SkyriverTraffic } from '../src/render/trafficTypes';

const seed = 424242;
const capacity = 2400;

function factory(independentCount = 32): SkyriverTraffic {
  return createSkyriverTraffic({ seed, quality: { ...TRAFFIC_QUALITY_TIERS.high, impostors: capacity + independentCount },
    maxCarCount: capacity, maxThrusterBudget: capacity, maxImpostors: capacity + independentCount });
}

function field(traffic: SkyriverTraffic): { geometry: InstancedBufferGeometry; material: ShaderMaterial } {
  const object = traffic.objects.find(candidate => candidate.name === 'skyriver.traffic.impostors');
  if (!(object instanceof Mesh) || !(object.geometry instanceof InstancedBufferGeometry)
    || !(object.material instanceof ShaderMaterial)) throw Error('TWINS_NATIVE_FIELD_REQUIRED');
  return { geometry: object.geometry, material: object.material };
}

function attribute(geometry: InstancedBufferGeometry, name: string, size: number): InstancedBufferAttribute {
  const actual = geometry.getAttribute(name);
  if (!(actual instanceof InstancedBufferAttribute) || actual.itemSize !== size) throw Error('TWINS_NATIVE_ATTRIBUTE_REQUIRED:' + name);
  return actual;
}

function twin(traffic: SkyriverTraffic, id: number) {
  const { geometry } = field(traffic);
  const pose = attribute(geometry, 'aTwinPose', 16);
  const state = attribute(geometry, 'aTwinState', 4);
  const light = attribute(geometry, 'aTwinLight', 4);
  expect(state.getW(id)).toBe(id);
  return { matrix: Array.from(pose.array.slice(id * 16, id * 16 + 16)),
    hull: state.getX(id), twin: state.getY(id), sum: state.getZ(id),
    warmth: light.getX(id), bank: light.getY(id), thrust: light.getZ(id), brake: light.getW(id) };
}

function streak(traffic: SkyriverTraffic, id: number) {
  const object = traffic.objects.find(candidate => candidate.name === 'skyriver.traffic.streaks');
  if (!(object instanceof Mesh) || !(object.geometry instanceof InstancedBufferGeometry)) throw Error('TWINS_NATIVE_CPU_BATCH_REQUIRED');
  const geometry = object.geometry;
  const ids = attribute(geometry, 'aCarLod', 3);
  for (let slot = 0; slot < geometry.instanceCount; slot += 1) {
    if (ids.getZ(slot) !== id) continue;
    const fade = geometry.getAttribute('aCarFade'), shape = geometry.getAttribute('aCarShape');
    const position = geometry.getAttribute('aCarPos');
    const drive = attribute(geometry, 'aCarDrive', 2);
    return { thrust: drive.getX(slot), brake: drive.getY(slot), fade: fade.getX(slot), scale: fade.getY(slot), warmth: fade.getZ(slot),
      profile: shape.getX(slot), bank: shape.getY(slot),
      position: new Vector3(position.getX(slot), position.getY(slot), position.getZ(slot)) };
  }
  throw Error('TWINS_NATIVE_CPU_ID_REQUIRED:' + id);
}

function smooth(a: number, b: number, value: number): number {
  const fraction = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return fraction * fraction * (3 - 2 * fraction);
}

describe('R44b actual same-car impostor field', () => {
  it('joins all admitted native CPU rows to one fixed permanent twin row', () => {
    const traffic = factory();
    try {
      traffic.update(10, { x: 0, y: 1500, z: 0 });
      const { geometry } = field(traffic);
      const appearances = geometry.getAttribute('aAppearance');
      let joined = 0;
      for (let id = 0; id < capacity; id += 1) {
        const evidence = traffic.carEvidence(id);
        if (!evidence?.drawn) continue;
        const actual = twin(traffic, id), cpu = streak(traffic, id);
        expect(actual.matrix.slice(12, 15)).toEqual(cpu.position.toArray());
        expect(actual.warmth).toBe(cpu.warmth);
        expect(actual.bank).toBe(cpu.bank);
        expect(actual.thrust).toBe(cpu.thrust);
        expect(actual.brake).toBe(cpu.brake);
        expect(actual.thrust).toBeGreaterThanOrEqual(0);
        expect(actual.thrust).toBeLessThanOrEqual(1);
        expect(actual.brake).toBeGreaterThanOrEqual(0);
        expect(actual.brake).toBeLessThanOrEqual(1);
        expect(actual.thrust * actual.brake).toBe(0);
        const packedAppearance = appearances.getX(id);
        expect(Math.floor(packedAppearance)).toBe(cpu.profile);
        expect((packedAppearance - Math.floor(packedAppearance)) * 8).toBeCloseTo(cpu.scale, 5);
        expect(actual.hull).toBe(cpu.fade);
        expect(actual.hull + actual.twin).toBeCloseTo(actual.sum, 6);
        for (const column of [0, 4, 8]) expect(Math.hypot(...actual.matrix.slice(column, column + 3))).toBeCloseTo(cpu.scale, 5);
        const nativeHull = traffic.objects.find(object => object.name === evidence.hullMeshName);
        if (!(nativeHull instanceof InstancedMesh)) throw Error('TWINS_NATIVE_HULL_REQUIRED');
        const hullDrive = nativeHull.geometry.getAttribute('aDrive');
        if (!(hullDrive instanceof InstancedBufferAttribute) || hullDrive.itemSize !== 2) throw Error('TWINS_NATIVE_HULL_DRIVE_REQUIRED');
        expect([hullDrive.getX(evidence.hullSlot), hullDrive.getY(evidence.hullSlot)]).toEqual([actual.thrust, actual.brake]);
        expect(evidence.motion).toBeDefined();
        expect([Math.fround(evidence.motion!.thrust), Math.fround(evidence.motion!.brake)]).toEqual([actual.thrust, actual.brake]);
        expect(actual.matrix).toEqual(Array.from(nativeHull.instanceMatrix.array.slice(evidence.hullSlot * 16, evidence.hullSlot * 16 + 16)));
        joined += 1;
      }
      expect(joined).toBeGreaterThan(100);
    } finally { traffic.dispose(); }
  });

  it('keeps the independent GPU sequence local after the fixed CPU prefix', () => {
    const traffic = factory();
    try {
      traffic.update(10, { x: 0, y: 1500, z: 0 });
      const { geometry } = field(traffic), reference = deriveImpostorAttributes(seed, 32, undefined, 'city');
      for (const [nativeName, expected, size] of [
        ['aImp', reference.streamArcPhaseSeed, 4], ['aFlow', reference.flow, 4],
        ['aRoute', reference.route, 4], ['aAppearance', reference.appearance, 1],
      ] as const) {
        const actual = attribute(geometry, nativeName, size);
        expect(Array.from(actual.array.slice(capacity * size, (capacity + 32) * size))).toEqual(Array.from(expected));
      }
      expect(geometry.instanceCount).toBe(capacity + 32);
    } finally { traffic.dispose(); }
  });

  it.each(['receding', 'approaching'] as const)('keeps one native identity and complementary coverage when %s', direction => {
    const traffic = factory();
    try {
      traffic.update(10, { x: 0, y: 1500, z: 0 });
      const evidence = traffic.carEvidence(1000);
      if (!evidence?.admitted) throw Error('TWINS_PERMANENT_CAR_REQUIRED');
      const position = new Vector3(...evidence.position);
      traffic.update(10, position.clone().add(new Vector3(0, 0, 200)));
      const cpu = streak(traffic, 1000);
      const distances = Array.from({ length: 651 }, (_, index) => 200 + index * 10);
      if (direction === 'approaching') distances.reverse();
      let previous: ReturnType<typeof twin> | undefined;
      for (const distance of distances) {
        traffic.update(10, cpu.position.clone().add(new Vector3(0, 0, distance)));
        const actual = twin(traffic, 1000);
        expect(actual.matrix.slice(12, 15)).toEqual(cpu.position.toArray());
        expect(actual.sum).toBeCloseTo(1 - smooth(2500, 6500, distance), 6);
        expect(actual.hull + actual.twin).toBeCloseTo(actual.sum, 6);
        expect(actual.hull).toBeGreaterThanOrEqual(0);
        expect(actual.twin).toBeGreaterThanOrEqual(0);
        if (distance < 1080) expect(actual.hull).toBe(1);
        if (distance >= 1300) expect(actual.hull).toBe(0);
        if (previous) {
          expect(Math.abs(actual.sum - previous.sum)).toBeLessThan(0.004);
          expect(Math.abs(actual.hull - previous.hull)).toBeLessThan(0.069);
          expect(direction === 'receding' ? actual.sum <= previous.sum : actual.sum >= previous.sum).toBe(true);
        }
        previous = actual;
      }
    } finally { traffic.dispose(); }
  });

  it('keeps a visible twin through interrupted and zero independent counts', () => {
    const traffic = factory();
    try {
      traffic.update(10, { x: 0, y: 1500, z: 0 });
      const evidence = traffic.carEvidence(1000);
      if (!evidence?.admitted) throw Error('TWINS_PERMANENT_CAR_REQUIRED');
      let position = new Vector3(...evidence.position);
      const { geometry } = field(traffic);
      for (let frame = 0; frame <= 180; frame += 1) {
        if (frame === 10) traffic.setQuality({ ...TRAFFIC_QUALITY_TIERS.low, impostors: 0 });
        if (frame === 30) traffic.setQuality({ ...TRAFFIC_QUALITY_TIERS.medium, impostors: 16 });
        if (frame === 50) traffic.setImpostorCount(0);
        const time = 10 + frame / 60;
        traffic.update(time, position.clone().add(new Vector3(0, 0, 1500)));
        const actual = twin(traffic, 1000);
        position = new Vector3(...actual.matrix.slice(12, 15) as [number, number, number]);
        expect(actual.sum).toBe(1);
        expect(actual.hull).toBe(0);
        expect(actual.twin).toBe(1);
        expect(geometry.instanceCount).toBeGreaterThanOrEqual(capacity);
      }
      expect(geometry.instanceCount).toBe(capacity);
    } finally { traffic.dispose(); }
  });

  it('uses the existing batch and fits the guaranteed native attribute budget', () => {
    const traffic = factory();
    try {
      traffic.update(10, { x: 0, y: 1500, z: 0 });
      const { geometry } = field(traffic);
      const locations = Object.values(geometry.attributes).reduce((sum, attribute) => sum + Math.ceil(attribute.itemSize / 4), 0);
      expect(locations).toBeLessThanOrEqual(16);
      const hulls = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
      expect(hulls).toHaveLength(6);
      for (const hull of hulls) {
        const vertexLocations = Object.values(hull.geometry.attributes)
          .reduce((sum, attribute) => sum + Math.ceil(attribute.itemSize / 4), 0);
        const nativeLocations = vertexLocations + 4 + (hull.instanceColor ? 1 : 0);
        expect(nativeLocations, hull.name + ' complete attribute budget').toBeLessThanOrEqual(16);
        expect(hull.geometry.getAttribute('aCabin').itemSize).toBe(1);
        expect(hull.geometry.getAttribute('aCabin').count).toBe(hull.geometry.getAttribute('position').count);
      }
      expect(traffic.objects.filter(object => object.name === 'skyriver.traffic.impostors')).toHaveLength(1);
      expect(traffic.stats().drawCalls).toBeLessThanOrEqual(31);
      expect(traffic.objects).toHaveLength(traffic.stats().drawCalls);
    } finally { traffic.dispose(); }
  });
});
