import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { createTrafficForecast, newTrafficForecastSample } from '../src/world/trafficForecast';
import { idlePlayerEvasion } from '../src/sim/playerEvasion';

describe('trafficCpuFastPath (Task T2)', () => {
  it('preserves valid 4x4 hull matrices, twin poses, and lazy evidence reconstruction across 180 frames and all tiers', () => {
    const forecast = createTrafficForecast(424242, { webCount: 0, tourCount: 0 });
    const sample = newTrafficForecastSample();
    const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);

    const traffic = createSkyriverTraffic({
      seed: 424242,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, impostors: 64 },
      maxCarCount: 2400,
      maxThrusterBudget: 2400,
      maxImpostors: 128,
      cityWebCount: 0,
    });

    const tiers = [
      { ...TRAFFIC_QUALITY_TIERS.high, impostors: 64 },
      { ...TRAFFIC_QUALITY_TIERS.medium, impostors: 32 },
      { ...TRAFFIC_QUALITY_TIERS.low, impostors: 16 },
    ];

    let invalidMatrixCount = 0;
    let sampledEvidenceCount = 0;
    let culledEvidenceCount = 0;
    let visibleEvidenceCount = 0;

    for (let frame = 0; frame < 180; frame++) {
      if (frame === 60) traffic.setQuality(tiers[1]!);
      if (frame === 120) traffic.setQuality(tiers[2]!);

      const t = 10 + frame / 60;
      forecast.sample(100, t, sample);
      const player = { x: sample.x + 25, y: sample.y, z: sample.z };
      const velocity = { x: sample.vx, y: sample.vy, z: sample.vz };
      const yaw = Math.atan2(velocity.x, velocity.z) / (2 * Math.PI);

      camera.position.set(player.x + Math.sin(frame * 0.1) * 100, player.y + 15, player.z + 120);
      camera.lookAt(player.x, player.y, player.z);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);

      traffic.setAnchor(player.x, player.y, player.z, yaw, Math.hypot(velocity.x, velocity.y, velocity.z));
      traffic.setPlayerMotion({ timeS: t, position: player, velocity, radiusM: 14 });
      traffic.setEvasion(idlePlayerEvasion(), forecast, t);
      traffic.setPixelAngle(2 / (camera.projectionMatrix.elements[5]! * 900), 2 / (camera.projectionMatrix.elements[5]! * 720));
      traffic.setCameraFrame(camera.matrixWorldInverse.elements, camera.near, camera.projectionMatrix.elements);

      const tick = Math.floor(t * 30);
      const alpha = t * 30 - tick;
      traffic.update({ tick, alpha }, camera.position);

      // Verify meshes have valid instance matrices
      for (const obj of traffic.objects) {
        if ('isInstancedMesh' in obj && (obj as THREE.InstancedMesh).isInstancedMesh) {
          const mesh = obj as THREE.InstancedMesh;
          if (mesh.count > 0) {
            const arr = mesh.instanceMatrix.array as Float32Array;
            for (let c = 0; c < mesh.count; c++) {
              const base = c * 16;
              const m15 = arr[base + 15]!;
              if (Math.abs(m15 - 1.0) > 1e-3 || !Number.isFinite(arr[base + 12]!) || !Number.isFinite(arr[base + 13]!) || !Number.isFinite(arr[base + 14]!)) {
                invalidMatrixCount++;
              }
            }
          }
        }
      }

      // Sample a spread of cars, both visible and culled, verifying lazy materialization
      if (frame % 10 === 0) {
        for (let car = 0; car < 2400; car += 47) {
          const ev = traffic.carEvidence(car);
          if (!ev) continue;
          sampledEvidenceCount++;
          if (ev.envelopeOutside) culledEvidenceCount++;
          else visibleEvidenceCount++;

          if (ev.cpu && ev.cpu.twinPose) {
            const pose = ev.cpu.twinPose;
            if (pose.length !== 16 || Math.abs(pose[15]! - 1.0) > 1e-3 ||
                Math.abs(pose[12]! - ev.position[0]) > 0.05 ||
                Math.abs(pose[13]! - ev.position[1]) > 0.05 ||
                Math.abs(pose[14]! - ev.position[2]) > 0.05) {
              invalidMatrixCount++;
            }
          }
        }
      }
    }

    expect(invalidMatrixCount).toBe(0);
    expect(sampledEvidenceCount).toBeGreaterThan(0);
    expect(culledEvidenceCount).toBeGreaterThan(0);
    expect(visibleEvidenceCount).toBeGreaterThan(0);

    traffic.dispose();
  });
});
