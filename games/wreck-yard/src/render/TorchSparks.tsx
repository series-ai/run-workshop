import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { UiTool } from './keyBindings';
import type { YardRender } from './presentation';
import { FLOOR_Y } from '../sim/constants';
import { isTorchFiring } from './toolFeedback';

const SPARK_COUNT = 160;

export function TorchSparks({
  tool,
  renderRef,
}: {
  tool: UiTool;
  renderRef: React.MutableRefObject<YardRender | null>;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Particle state arrays
  const particles = useMemo(() => {
    return Array.from({ length: SPARK_COUNT }, () => ({
      pos: new THREE.Vector3(0, -100, 0),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 1,
      scale: 0.02,
    }));
  }, []);

  const sparkColorHot = useMemo(() => new THREE.Color(2.4, 2.3, 1.8), []);
  const sparkColorOrange = useMemo(() => new THREE.Color(1.8, 0.8, 0.2), []);
  const sparkColorRed = useMemo(() => new THREE.Color('#dc2626'), []);
  const scratch = useMemo(() => ({
    up: new THREE.Vector3(0, 1, 0),
    dir: new THREE.Vector3(),
    spawnOrigin: new THREE.Vector3(),
    spawnDir: new THREE.Vector3(),
  }), []);
  const hadActiveRef = useRef(false);

  // Allocate instanceColor buffer before warmSceneShaders so first torch cut never triggers a shader recompile.
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.setColorAt(0, sparkColorHot);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = false;
  }, [sparkColorHot]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const render = renderRef.current;
    const localPlayer = render?.players?.find((p) => p.slot === render?.localSlot);
    const feedback = localPlayer?.feedback ?? null;
    const firing = tool === 'torch' && render !== null && isTorchFiring(feedback, render.frame);
    // Full sparks while cutting, a thinner spray off surfaces the torch cannot cut, none in open air.
    const sparksPerFrame = !firing || !feedback ? 0 : feedback.result === 'cut' ? 8 : feedback.result === 'scorch' ? 4 : 0;

    if (sparksPerFrame === 0 && !hadActiveRef.current) {
      if (mesh.visible) mesh.visible = false;
      return;
    }

    let canSpawn = false;
    if (sparksPerFrame > 0 && localPlayer && feedback) {
      const cy = Math.cos(localPlayer.pitch);
      const fx = -Math.sin(localPlayer.yaw) * cy;
      const fy = Math.sin(localPlayer.pitch);
      const fz = -Math.cos(localPlayer.yaw) * cy;
      scratch.spawnOrigin.set(feedback.point[0], feedback.point[1], feedback.point[2]);
      scratch.spawnDir.set(-fx, -fy, -fz); // Sparks spray back out of the hit surface
      canSpawn = true;
    }

    let nextSpawnIdx = 0;
    let activeCount = 0;

    for (let i = 0; i < SPARK_COUNT; i++) {
      const p = particles[i]!;

      if (p.life > 0) {
        p.life -= delta;
        p.pos.addScaledVector(p.vel, delta);
        p.vel.y -= 14.0 * delta; // Gravity
        p.vel.multiplyScalar(0.97); // Air drag

        // Floor bounce
        if (p.pos.y < FLOOR_Y + 0.02) {
          p.pos.y = FLOOR_Y + 0.02;
          p.vel.y = -p.vel.y * 0.45;
          p.vel.x *= 0.7;
          p.vel.z *= 0.7;
        }

        const t = Math.max(0, p.life / p.maxLife);
        const currentScale = p.scale * (0.3 + t * 0.7);
        const speed = p.vel.length();

        dummy.position.copy(p.pos);
        dummy.scale.set(currentScale, currentScale * (1.0 + speed * 0.15), currentScale);
        if (speed > 1e-5) {
          scratch.dir.copy(p.vel).divideScalar(speed);
          dummy.quaternion.setFromUnitVectors(scratch.up, scratch.dir);
        }
        dummy.updateMatrix();

        mesh.setMatrixAt(i, dummy.matrix);

        // Color transitions from white-hot to red to dead
        const color = t > 0.7 ? sparkColorHot : t > 0.3 ? sparkColorOrange : sparkColorRed;
        mesh.setColorAt(i, color);
        if (p.life > 0) activeCount += 1;
      } else if (canSpawn && nextSpawnIdx < sparksPerFrame) {
        // Spawn fresh spark
        nextSpawnIdx++;
        p.pos.set(
          scratch.spawnOrigin.x + (Math.random() - 0.5) * 0.15,
          scratch.spawnOrigin.y + (Math.random() - 0.5) * 0.15,
          scratch.spawnOrigin.z + (Math.random() - 0.5) * 0.15,
        );
        // High-velocity cone spray
        const speed = 4.0 + Math.random() * 8.0;
        p.vel.set(
          scratch.spawnDir.x * speed + (Math.random() - 0.5) * 6.0,
          scratch.spawnDir.y * speed + Math.random() * 5.0 + 1.0,
          scratch.spawnDir.z * speed + (Math.random() - 0.5) * 6.0,
        );
        p.maxLife = 0.25 + Math.random() * 0.45;
        p.life = p.maxLife;
        p.scale = 0.025 + Math.random() * 0.025;
        activeCount += 1;
      } else {
        // Inactive: hide away
        dummy.position.set(0, -100, 0);
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
    }

    hadActiveRef.current = activeCount > 0;
    mesh.visible = activeCount > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, SPARK_COUNT]} frustumCulled={false}>
      <coneGeometry args={[0.015, 0.06, 4]} />
      <meshBasicMaterial toneMapped={false} depthWrite={false} />
    </instancedMesh>
  );
}
