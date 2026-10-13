import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Mesh, ShaderMaterial } from 'three';
import { deriveCityLayout } from '../src/sim/derive';
import { createMassField } from '../src/render/clearance';
import { presentCityLayout } from '../src/render/presentationLayout';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import {
  deriveImpostorAttributes, impostorFlow, impostorPosition, newImpostorFlowReport,
  IMPOSTOR_PATHS, STREAMS,
} from '../src/render/trafficStreams';

const columns = ['streamArcPhaseSeed', 'row', 'flow', 'route', 'appearance'] as const;
const sizes = { streamArcPhaseSeed: 4, row: 1, flow: 4, route: 4, appearance: 1 } as const;
const population = 20000;
const records = [
  {
    seed: 424242,
    counts: [2813, 1500, 2113, 2111, 1533, 2381, 1966, 1955, 788, 782, 656, 552, 464, 386],
    hashes: {
      streamArcPhaseSeed: '64a1bdac8de3b1277c99e9ae45ac9ac6f99cf9be207a99b1088580c8d1031d4c',
      row: '88724d5856f15d643168f3f79660a5447a958aa87a3ab873567c6f910d332273',
      flow: '11c01d1f646f4fa17647c8660532817b1276f0622c13fb117d94e1a5cfa208b8',
      route: '980d6e8360d8115e9e2b9ab18947dd05f4370b80108808105cc4e7f17d930330',
      appearance: 'c84a5b54b0baa20f608407a2c211a5d3863cc927a43d90afa27440f9f497601d',
    },
  },
  {
    seed: 0,
    counts: [2800, 1534, 2120, 2112, 1368, 2435, 1990, 2058, 803, 714, 583, 584, 504, 395],
    hashes: {
      streamArcPhaseSeed: 'd2f3112194d92079237f71433206551b71614295dabb66e78401441e4a3547db',
      row: '37b6f97bbd489b20198e52b8f1f41967c81de1b9e0695f69edaceeec9394058f',
      flow: 'd8092ad21b0a544708418867d85bd67d4f573008e060768d4cb0397929994c1f',
      route: '2d3abecc449775650ff1a56fcdc46f19a9af76eb32f4733892bc0179cf58cde8',
      appearance: '4b88c48bdc435fedda6e46121ae643022fd7ab59010472703512e03950c55492',
    },
  },
  {
    seed: 2147483647,
    counts: [2780, 1438, 2148, 2159, 1404, 2483, 2002, 1958, 819, 773, 607, 607, 457, 365],
    hashes: {
      streamArcPhaseSeed: '5f5a4c6a68c4f1e3ed6941a08d42bf42293f29b85a94ef1cc9955de5a64629d9',
      row: '6ca26df3f27fa9377c586247bd498a4868005b4e37edfe6cbb1cf6fc0bd1ac13',
      flow: '92942eb1036acd973431bff0296abd66ee8b4cfb36bc056db6ebac7ed275648f',
      route: '9d6743e58ecf6806045eb64ca6a4d10ffb90003077a93ceabce775da9cf127f5',
      appearance: 'f0a402a58d42b50115e4a25fef570be35aff74ff7e75f2cb8be95d6394672f19',
    },
  },
  {
    seed: 4294967295,
    counts: [2777, 1467, 2153, 2056, 1454, 2449, 1927, 1971, 798, 829, 690, 567, 479, 383],
    hashes: {
      streamArcPhaseSeed: 'cd954c5e01fe2d20e27c3a5989989f524a3c5de19285c8311c72473ab0d46b59',
      row: '2fba128e29f25016adc80d56e745580f279b45f79defdc457e7ceb891311e530',
      flow: 'c0eeea3606e9e7edfbe79ee037dc321449f0f4f73459e24e3f59d559f72fc4bb',
      route: 'c263c6a7beeca4ca3cdc5fe598d8ca0f20123bd9a6f2e18d277ade626087a579',
      appearance: '7a76f5942835ef865a5eef48bc1011be8bfacb33b52572ba9edc0004d1998e10',
    },
  },
];

function hash(array: Float32Array): string {
  return createHash('sha256').update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
}

describe('City impostor placement', () => {
  it.each(records)('keeps exact seeded paths and attributes for seed $seed', record => {
    const attrs = deriveImpostorAttributes(record.seed, population, undefined, 'city');
    const repeated = deriveImpostorAttributes(record.seed, population, undefined, 'city');
    const counts = new Array<number>(IMPOSTOR_PATHS.length).fill(0);
    let ringCount = 0;
    for (let i = 0; i < population; i += 1) {
      const path = attrs.streamArcPhaseSeed[i * 4]!;
      expect(Number.isInteger(path)).toBe(true);
      expect(path).toBeGreaterThanOrEqual(0);
      if (path >= IMPOSTOR_PATHS.length) ringCount += 1;
      else counts[path] += 1;
    }
    expect(attrs.placement).toBe('city');
    expect(ringCount).toBe(0);
    expect(counts).toEqual(record.counts);
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(population);
    for (const column of columns) {
      expect(hash(attrs[column])).toBe(record.hashes[column]);
      expect(hash(repeated[column])).toBe(hash(attrs[column]));
    }
    for (const count of [0, 1, 17, 600, 1400, 2000, 17600]) {
      const prefix = deriveImpostorAttributes(record.seed, count, undefined, 'city');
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

  it('keeps exact nearby population at fixed times and cameras', () => {
    const attrs = deriveImpostorAttributes(424242, 2000, undefined, 'city');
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
    // These fixed counts include the rise above authoritative box roofs.
    expect(counts).toEqual([341, 363, 334, 339, 355, 351, 278, 261, 316, 305, 236, 251, 122, 136, 121, 98, 134, 143]);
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
