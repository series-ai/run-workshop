import { describe, expect, it } from 'vitest';
import { InstancedBufferGeometry, Mesh } from 'three';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import type { SkyriverTraffic } from '../src/render/trafficTypes';

function getImpostorMesh(traffic: SkyriverTraffic): Mesh {
  const mesh = traffic.objects.find(obj => obj.name === 'skyriver.traffic.impostors');
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof InstancedBufferGeometry)) {
    throw new Error('Impostor mesh missing or invalid');
  }
  return mesh;
}

describe('tierImpostorScaling (Task T3)', () => {
  it('scales active impostor instance counts across quality steps with constant buffer capacity', () => {
    const traffic = createSkyriverTraffic({
      seed: 424242,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, totalImpostors: 106000 },
      maxCarCount: 2400,
      maxThrusterBudget: 2400,
      maxImpostors: 106000,
      cityWebCount: 0,
    });

    const mesh = getImpostorMesh(traffic);
    const geom = mesh.geometry as InstancedBufferGeometry;
    const poseAttr = geom.getAttribute('aTwinPose');
    const initialPoseBuffer = poseAttr.array.buffer;
    expect(poseAttr.count).toBe(106000);

    const steps = [
      { step: 'high', total: 106000 },
      { step: 'high-balanced', total: 60000 },
      { step: 'medium-high', total: 50000 },
      { step: 'medium', total: 40000 },
      { step: 'low-plus', total: 28000 },
      { step: 'low', total: 18000 },
    ];

    let t = 10;
    const dummyCam = { x: 0, y: 1500, z: 0 };

    for (const { total } of steps) {
      traffic.setQuality({ ...TRAFFIC_QUALITY_TIERS.high, totalImpostors: total });
      // Impostor crossfade duration is 1.2s (IMPOSTOR_TIER_FADE_S).
      // Advance by 1.3s and run 2 frames to settle the transition.
      t += 0.05;
      traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
      t += 1.3;
      traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);

      // After transition settles, drawn impostors match target
      expect(geom.instanceCount).toBe(total);
      expect(traffic.stats().impostors).toBe(total);
      // Buffer array was never re-allocated
      expect(geom.getAttribute('aTwinPose').array.buffer).toBe(initialPoseBuffer);
    }

    // Verify fallback when totalImpostors is undefined
    traffic.setQuality(TRAFFIC_QUALITY_TIERS.low);
    t += 0.05;
    traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
    t += 1.3;
    traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
    expect(geom.instanceCount).toBe(2400 + TRAFFIC_QUALITY_TIERS.low.impostors);

    // Verify setImpostorCount override takes precedence
    traffic.setImpostorCount(5000);
    t += 0.05;
    traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
    t += 1.3;
    traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
    expect(geom.instanceCount).toBe(5000);

    // Clear override restores quality tier count
    traffic.setImpostorCount(null);
    t += 0.05;
    traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
    t += 1.3;
    traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
    expect(geom.instanceCount).toBe(2400 + TRAFFIC_QUALITY_TIERS.low.impostors);

    // Rejection of invalid totalImpostors
    expect(() => traffic.setQuality({ ...TRAFFIC_QUALITY_TIERS.low, totalImpostors: -5 })).toThrow();
    expect(() => traffic.setQuality({ ...TRAFFIC_QUALITY_TIERS.low, totalImpostors: NaN })).toThrow();

    traffic.dispose();
  });

  it('matches production evasion forecast capacity across cityWebCount and all 6 quality steps', async () => {
    const { SKYRIVER_DEMO_SEED, SKYRIVER_QUALITY_STEPS, skyriverAppTrafficOptions, trafficQualityForStep } = await import('../src/main');
    const { createSkyriverSimConfig } = await import('../src/sim/systems');
    const { createEvasionEvidenceForecast } = await import('../src/sim/evasionEvidence');
    const { idlePlayerEvasion } = await import('../src/sim/playerEvasion');

    const bootSimConfig = createSkyriverSimConfig(SKYRIVER_DEMO_SEED, 'autopilot');
    const ambientForecast = createEvasionEvidenceForecast(bootSimConfig, 'ambient');
    const headOnForecast = createEvasionEvidenceForecast(bootSimConfig, 'head-on');

    const defaultOptions = skyriverAppTrafficOptions(SKYRIVER_DEMO_SEED);
    const overrideOptions = skyriverAppTrafficOptions(SKYRIVER_DEMO_SEED, 120000);
    expect(overrideOptions.maxImpostors).toBe(defaultOptions.maxImpostors);
    expect((defaultOptions.maxImpostors ?? 0) + (defaultOptions.cityWebCount ?? 0)).toBe(ambientForecast.count);

    const traffic = createSkyriverTraffic(defaultOptions);
    try {
      const mesh = getImpostorMesh(traffic);
      const geom = mesh.geometry as InstancedBufferGeometry;
      const poseAttr = geom.getAttribute('aTwinPose');
      expect(() => traffic.setEvasion(idlePlayerEvasion(), ambientForecast, 1 / 30)).not.toThrow();
      expect(() => traffic.setEvasion(idlePlayerEvasion(), headOnForecast, 1 / 30)).not.toThrow();
      expect(poseAttr.count).toBe(ambientForecast.count);
      traffic.setEvasion(idlePlayerEvasion(), ambientForecast, 1 / 30);

      let t = 10;
      const dummyCam = { x: 0, y: 1500, z: 0 };
      for (const step of SKYRIVER_QUALITY_STEPS) {
        traffic.setQuality(trafficQualityForStep(step));
        t += 0.05;
        traffic.setEvasion(idlePlayerEvasion(), ambientForecast, t);
        traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
        t += 1.3;
        traffic.setEvasion(idlePlayerEvasion(), ambientForecast, t);
        traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
        // T8e: the draw covers the highest present row. The web block (86,000 rows) comes first, so a
        // step with tour rows draws all of it: 2,400 CPU twins + 86,000 web + the step's tour rows.
        // Before T8e this pin was step.totalImpostors (60,000 at low, 75,000 at low-plus, 90,000 at
        // medium, 100,000 at medium-high). Only the steps below 106,000 change; high steps are unchanged.
        // T8n lowered the tour rows of the four lower steps, so the drawn count follows them:
        // low 96,400 -> 93,400 (tour 8,000 -> 5,000); low-plus 98,400 -> 95,900 (10,000 -> 7,500);
        // medium 100,400 -> 98,400 (12,000 -> 10,000); medium-high 103,400 -> 102,400 (15,000 -> 14,000).
        // high-balanced and high stay at 106,000 (tour 17,600).
        expect(geom.instanceCount).toBe(2400 + 86000 + step.tourImpostors);
      }

      traffic.setImpostorCount(120000);
      t += 0.05;
      traffic.setEvasion(idlePlayerEvasion(), ambientForecast, t);
      traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
      t += 1.3;
      traffic.setEvasion(idlePlayerEvasion(), ambientForecast, t);
      traffic.update({ tick: Math.floor(t * 30), alpha: 0 }, dummyCam);
      expect(geom.instanceCount).toBe(ambientForecast.count);
      traffic.setImpostorCount(null);
    } finally {
      traffic.dispose();
    }
  }, 180000);
});

