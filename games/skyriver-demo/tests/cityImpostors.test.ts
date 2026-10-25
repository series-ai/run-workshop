import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Mesh, ShaderMaterial } from 'three';
import { deriveCityLayout } from '../src/sim/derive';
import { createMassField } from '../src/render/clearance';
import { presentCityLayout } from '../src/render/presentationLayout';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import {
  deriveImpostorAttributes, impostorFlow, impostorPosition, newImpostorFlowReport,
  IMPOSTOR_PATHS, IMPOSTOR_PATH_COUNT, IMPOSTOR_RINGS, STREAMS,
} from '../src/render/trafficStreams';

const columns = ['streamArcPhaseSeed', 'row', 'flow', 'route', 'appearance'] as const;
const sizes = { streamArcPhaseSeed: 4, row: 1, flow: 4, route: 4, appearance: 1 } as const;
const population = 20000;
const records = [
  {
    "seed": 424242,
    "counts": [
      1543,
      856,
      1225,
      1146,
      872,
      1338,
      1120,
      1100,
      788,
      782,
      656,
      552,
      464,
      386,
      1270,
      1313,
      1260,
      1194,
      1162,
      973
    ],
    "hashes": {
      "streamArcPhaseSeed": "783545be87dbda9baea7d4627d754de58de64aa8bcd1fa248c3eb70828cb8fd3",
      "row": "88724d5856f15d643168f3f79660a5447a958aa87a3ab873567c6f910d332273",
      "flow": "52a7b2f98ccaef24fc9e8810e76e002abc2616ac66a32273e430b6063d607bc7",
      "route": "36d7c1567046406c5544310eacfbe3e1b452ba5e1466eabd3b6e01630cdbb74a",
      "appearance": "aad5e5fce2820f15336bec8de09ab40b6b05b3416e6b73dbf4ab50a5e0b8bd97"
    }
  },
  {
    "seed": 0,
    "counts": [
      1536,
      848,
      1170,
      1167,
      732,
      1325,
      1108,
      1121,
      803,
      714,
      583,
      584,
      504,
      395,
      1264,
      1431,
      1231,
      1218,
      1176,
      1090
    ],
    "hashes": {
      "streamArcPhaseSeed": "c151312eeabc46a05b6358392171930d60d584ae58e5b16a4c8314a20faa4456",
      "row": "37b6f97bbd489b20198e52b8f1f41967c81de1b9e0695f69edaceeec9394058f",
      "flow": "0e6a2ad02302972f66a15f5c1b3ae2fc97836db142144a551622cc686bc75ab7",
      "route": "f03d91c29b847d34df71ecc5a9f4e8795709dc803df06eb16d1fa97a5816ec0b",
      "appearance": "fae3e0c5a3b32279828e56686e7feeedec26538acc3b5bdbfdc8291e29c171f8"
    }
  },
  {
    "seed": 2147483647,
    "counts": [
      1563,
      800,
      1173,
      1225,
      773,
      1386,
      1086,
      1084,
      819,
      773,
      607,
      607,
      457,
      365,
      1217,
      1400,
      1207,
      1208,
      1225,
      1025
    ],
    "hashes": {
      "streamArcPhaseSeed": "81d24b3e3ed27e85ef4b5745c9684b3cd98078c47e77658671b5bb39819fe866",
      "row": "6ca26df3f27fa9377c586247bd498a4868005b4e37edfe6cbb1cf6fc0bd1ac13",
      "flow": "2fc11a30f576d8cec30e6b45bd3c8abb1177e54e66454923451cc1ed62dc2c59",
      "route": "fc65d65e56ce9c7b7385eb928f649b5a8d7c457a951947e8db14bdfbbd6a5152",
      "appearance": "e57602cc74aa286b2a2cbc6979b54b11e536bb5775a13228b234b24b93fdc559"
    }
  },
  {
    "seed": 4294967295,
    "counts": [
      1527,
      796,
      1194,
      1133,
      798,
      1363,
      1095,
      1133,
      798,
      829,
      690,
      567,
      479,
      383,
      1250,
      1420,
      1195,
      1283,
      1081,
      986
    ],
    "hashes": {
      "streamArcPhaseSeed": "29eb697ac2a1fe2b0901608411a939830eb79256c2662dc22e5fc498500400db",
      "row": "2fba128e29f25016adc80d56e745580f279b45f79defdc457e7ceb891311e530",
      "flow": "e22f81bcf3fd717c2ceaa5cb271caf0ee98a67b79db9034c1a5840b4af20b51e",
      "route": "a5f5c4c86d0ff3a00bf11a403d5ad781b49aa0b0bc8fceb20fcdb0e151e7e1d6",
      "appearance": "ddd58f22dd7eac766c97b4ae958ab5cc988745d8ce039e7647e83b2b67ac5787"
    }
  }
];

function hash(array: Float32Array): string {
  return createHash('sha256').update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
}

describe('City impostor placement', () => {
  it.each(records)('keeps exact seeded paths and attributes for seed $seed', record => {
    const attrs = deriveImpostorAttributes(record.seed, population);
    const repeated = deriveImpostorAttributes(record.seed, population);
    const counts = new Array<number>(IMPOSTOR_PATH_COUNT).fill(0);
    let ringCount = 0;
    for (let i = 0; i < population; i += 1) {
      const path = attrs.streamArcPhaseSeed[i * 4]!;
      expect(Number.isInteger(path)).toBe(true);
      expect(path).toBeGreaterThanOrEqual(0);
      if (path >= IMPOSTOR_PATHS.length) ringCount += 1;
      counts[path] += 1;
    }
    expect(ringCount).toBe(record.counts.slice(IMPOSTOR_PATHS.length).reduce((sum, n) => sum + n, 0));
    expect(counts).toEqual(record.counts);
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(population);
    for (const column of columns) {
      expect(hash(attrs[column])).toBe(record.hashes[column]);
      expect(hash(repeated[column])).toBe(hash(attrs[column]));
    }
    for (const count of [0, 1, 17, 600, 1400, 2000, 17600]) {
      const prefix = deriveImpostorAttributes(record.seed, count);
      for (const column of columns) {
        expect(hash(prefix[column])).toBe(hash(attrs[column].subarray(0, count * sizes[column])));
      }
    }
  });

  it('keeps every existing city car and each reassigned car seed channel', () => {
    const sky = deriveImpostorAttributes(424242, 2000);
    const city = deriveImpostorAttributes(424242, 2000, undefined, 'city');
    const report = newImpostorFlowReport();
    let moved = 0;
    for (let i = 0; i < city.count; i += 1) {
      expect(city.streamArcPhaseSeed[i * 4 + 2]).toBe(sky.streamArcPhaseSeed[i * 4 + 2]);
      expect(city.streamArcPhaseSeed[i * 4 + 3]).toBe(sky.streamArcPhaseSeed[i * 4 + 3]);
      expect(city.row[i]).toBe(sky.row[i]);
      if (sky.streamArcPhaseSeed[i * 4]! < IMPOSTOR_PATHS.length) {
        for (const column of columns) {
          const start = i * sizes[column];
          expect(city[column].subarray(start, start + sizes[column]))
            .toEqual(sky[column].subarray(start, start + sizes[column]));
        }
      } else {
        moved += 1;
        expect(city.streamArcPhaseSeed[i * 4]!).toBeLessThan(STREAMS.length);
        impostorFlow(city, i, 2, report);
        expect(report.path).toBe(city.streamArcPhaseSeed[i * 4]);
        expect(report.kind).not.toBe('ring');
        expect(report.traits.bakedRowA).toBe(city.route[i * 4]);
      }
    }
    expect(moved).toBe(705);
  });

  it('keeps all city samples outside drawn masses and within usable altitude', () => {
    const field = createMassField(presentCityLayout(deriveCityLayout(424242)));
    const attrs = deriveImpostorAttributes(424242, 4000, undefined, 'city');
    const pose = { x: 0, y: 0, z: 0, dx: 0, dz: 0, dy: 0 };
    let samples = 0;
    let collisions = 0;
    let outsideAltitude = 0;
    let invalidPoses = 0;
    for (let i = 0; i < attrs.count; i += 1) {
      for (let time = 0; time < 120; time += 4) {
        impostorPosition(attrs, i, time, pose);
        if (!Object.values(pose).every(Number.isFinite)) invalidPoses += 1;
        if (field.gap(pose.x, pose.y, pose.z) < 0) collisions += 1;
        if (Math.abs(pose.y - 850) >= 6500) outsideAltitude += 1;
        samples += 1;
      }
    }
    expect(samples).toBe(120000);
    expect(invalidPoses).toBe(0);
    expect(collisions).toBe(0);
    expect(outsideAltitude).toBe(0);
  });

  it('keeps the seeded ring identity in the source and the flow report', () => {
    const attrs = deriveImpostorAttributes(424242, 2000);
    const report = newImpostorFlowReport();
    let rings = 0;
    for (let i = 0; i < attrs.count; i += 1) {
      impostorFlow(attrs, i, 2, report);
      expect(report.path).toBe(attrs.streamArcPhaseSeed[i * 4]);
      if (report.path >= IMPOSTOR_PATHS.length) {
        rings += 1;
        expect(report.kind).toBe('ring');
      } else {
        expect(report.kind).not.toBe('ring');
        expect(report.traits.bakedRowA).toBe(attrs.route[i * 4]);
      }
    }
    expect(rings).toBe(705);
  });

  it('binds the canyon and upper ring altitude records and clears drawn masses', () => {
    const field = createMassField(presentCityLayout(deriveCityLayout(424242)));
    const attrs = deriveImpostorAttributes(424242, 4000);
    const pose = { x: 0, y: 0, z: 0, dx: 0, dz: 0, dy: 0 };
    let samples = 0;
    let collisions = 0;
    const extrema = { canyon: [Infinity, -Infinity], ring: [Infinity, -Infinity] };
    let outsideRingBand = 0;
    let invalidPoses = 0;
    for (let i = 0; i < attrs.count; i += 1) {
      for (let time = 0; time < 120; time += 4) {
        impostorPosition(attrs, i, time, pose);
        if (!Object.values(pose).every(Number.isFinite)) invalidPoses += 1;
        if (field.gap(pose.x, pose.y, pose.z) < 0) collisions += 1;
        const path = attrs.streamArcPhaseSeed[i * 4]!;
        const kind = path < IMPOSTOR_PATHS.length ? 'canyon' : 'ring';
        extrema[kind][0] = Math.min(extrema[kind][0]!, pose.y);
        extrema[kind][1] = Math.max(extrema[kind][1]!, pose.y);
        if (kind === 'ring') {
          const ring = IMPOSTOR_RINGS[path - IMPOSTOR_PATHS.length]!;
          const low = ring[1]! - ring[7]! - 12 - 15 - 6;
          const high = ring[1]! + ring[7]! + 12 + 15 + 6;
          if (pose.y < low || pose.y > high) outsideRingBand += 1;
        }
        samples += 1;
      }
    }
    expect(samples).toBe(120000);
    expect(invalidPoses).toBe(0);
    expect(collisions).toBe(0);
    expect(outsideRingBand).toBe(0);
    expect(extrema).toEqual({"canyon": [167.29369372551864, 3457.2179113533384], "ring": [9988.176991410059, 11930.343021847599]});
  });

  it('keeps exact nearby population at fixed times and cameras', () => {
    const attrs = deriveImpostorAttributes(424242, 2000);
    const pose = { x: 0, y: 0, z: 0, dx: 0, dz: 0, dy: 0 };
    const counts: number[] = [];
    for (const cameraX of [0, 1000, -1000]) {
      for (const time of [0, 2, 10, 30, 60, 90]) {
        let nearby = 0;
        for (let i = 0; i < attrs.count; i += 1) {
          impostorPosition(attrs, i, time, pose);
          if (Math.hypot(pose.x - cameraX, pose.y - 850, pose.z) < 1500) nearby += 1;
        }
        counts.push(nearby);
      }
    }
    expect(Math.min(...counts)).toBeGreaterThan(0);
    // This record contains low city paths and upper rings.
    expect(counts).toEqual([221, 225, 216, 219, 220, 206, 220, 225, 195, 208, 216, 222, 135, 127, 120, 148, 152, 119]);
  });

  it('keeps positive lamp intensity and uses equal fog source heights', () => {
    const traffic = createSkyriverTraffic({ seed: 424242, quality: TRAFFIC_QUALITY_TIERS.high });
    try {
      const shaders: Record<string, string> = {};
      for (const name of ['skyriver.traffic.impostors', 'skyriver.traffic.streaks']) {
        const object = traffic.objects.find(candidate => candidate.name === name);
        if (!(object instanceof Mesh) || !(object.material instanceof ShaderMaterial)) {
          throw new Error('CITY_TRAFFIC_SHADER_REQUIRED:' + name);
        }
        shaders[name] = object.material.vertexShader;
        expect(object.material.vertexShader).toMatch(/vSkyFogHeight\s*=\s*lamp\.y\s*;/);
      }
      const impostor = shaders['skyriver.traffic.impostors']!;
      const cutoffs = [...impostor.matchAll(/vIntensity\s*<=\s*([\d.]+)/g)].map(match => Number(match[1]));
      expect(cutoffs).toEqual([0, 0]);
    } finally {
      traffic.dispose();
    }
  });
});
