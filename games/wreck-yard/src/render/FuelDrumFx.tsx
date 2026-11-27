import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { MAX_DROPPED_DRUMS } from '../sim/contraptions';
import { TICK_RATE } from '../sim/constants';
import { FUEL_DRUM } from '../sim/fuelDrum';
import type { YardRender } from './presentation';
import { glowTexture, smokeTexture } from './style/glowTexture';

/** Damage share from which an unlit drum glows red hot. */
const HOT_SHARE = 0.75;
/** Smoke puffs per second from a lit drum. */
const LIT_PUFFS_PER_SECOND = 18;
const PUFFS = 140;
const SPARKS = 160;
/** Top of the drum above its center (the drum is 0.96 m tall). */
const CAP = 0.5;

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

const particles = (count: number): Particle[] => Array.from({ length: count }, () => ({
  position: new THREE.Vector3(0, -100, 0), velocity: new THREE.Vector3(), life: 0, maxLife: 1,
}));

/**
 * Smoke means that the drum will explode: only a lit drum, whose fuse is
 * running, vents it. A damaged drum that is not lit does not smoke.
 */
export function drumSmokePerSecond({ lit }: { readonly lit: boolean }): number {
  return lit ? LIT_PUFFS_PER_SECOND : 0;
}

/**
 * How close each fuel drum is to going off (sim/fuelDrum.ts): a badly damaged
 * drum glows red hot, and a lit drum vents smoke, flashes faster as its fuse
 * runs out, and throws sparks from its cap.
 */
export function FuelDrumFx({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  const glows = useRef<(THREE.Sprite | null)[]>([]);
  const puffMesh = useRef<THREE.InstancedMesh>(null);
  const sparkMesh = useRef<THREE.InstancedMesh>(null);
  const puffs = useMemo(() => particles(PUFFS), []);
  const sparks = useMemo(() => particles(SPARKS), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const heading = useMemo(() => new THREE.Vector3(), []);
  const owed = useRef({ puffs: 0, sparks: 0 });
  const clock = useRef(0);
  const puffsDirty = useRef(true);
  const sparksDirty = useRef(true);
  const sparkColor = useMemo(() => new THREE.Color(2.4, 1.2, 0.35), []);

  useFrame(({ camera }, delta) => {
    clock.current += delta;
    const render = renderRef.current;
    const drums = render?.contraptions.drums ?? [];
    const venting: { x: number; y: number; z: number }[] = [];
    const lit: { x: number; y: number; z: number }[] = [];
    let glowSlot = 0;

    // Inspect every drum (road barrels, hazard drums, and dropped drums) so drums past index 7 still glow, smoke, and spark.
    for (let index = 0; index < drums.length; index += 1) {
      const drum = drums[index]!;
      const pose = render?.poses.get(drum.bodyId);
      if (!pose || !render) continue;
      const share = drum.damage / FUEL_DRUM.maxDamage;
      const isLit = drum.detonateAt !== null;
      if (drumSmokePerSecond({ lit: isLit }) > 0) venting.push({ x: pose.position[0], y: pose.position[1], z: pose.position[2] });
      if (isLit) lit.push({ x: pose.position[0], y: pose.position[1], z: pose.position[2] });
      if (!isLit && share < HOT_SHARE) continue;
      const sprite = glows.current[glowSlot];
      if (!sprite) continue;
      glowSlot += 1;
      // Lit: the pulse speeds up from 3 Hz to 15 Hz as the fuse runs out.
      const fuseLeft = isLit ? Math.max(0, (drum.detonateAt! - render.frame) / TICK_RATE) : 0;
      const hertz = isLit ? 3 + 12 * (1 - Math.min(1, fuseLeft / (FUEL_DRUM.fuseTicks / TICK_RATE))) : 1.2;
      const pulse = 0.5 + 0.5 * Math.sin(clock.current * hertz * Math.PI * 2);
      sprite.visible = true;
      sprite.position.set(pose.position[0], pose.position[1], pose.position[2]);
      sprite.scale.setScalar(isLit ? 1.5 + pulse * 0.6 : 1.3);
      sprite.material.opacity = isLit ? 0.45 + 0.55 * pulse : 0.25 + 0.2 * pulse;
    }
    for (let index = glowSlot; index < MAX_DROPPED_DRUMS; index += 1) {
      const sprite = glows.current[index];
      if (sprite) sprite.visible = false;
    }

    owed.current.puffs += venting.length * LIT_PUFFS_PER_SECOND * delta;
    owed.current.sparks += lit.length * 70 * delta;
    if (venting.length > 0 && owed.current.puffs >= 1) puffsDirty.current = true;
    if (lit.length > 0 && owed.current.sparks >= 1) sparksDirty.current = true;

    const puffMeshNow = puffMesh.current;
    if (puffMeshNow && puffsDirty.current) {
      let alive = 0;
      for (let index = 0; index < PUFFS; index += 1) {
        const puff = puffs[index]!;
        if (puff.life <= 0 && owed.current.puffs >= 1 && venting.length > 0) {
          owed.current.puffs -= 1;
          const source = venting[Math.floor(Math.random() * venting.length)]!;
          puff.maxLife = 1.2 + Math.random() * 0.8;
          puff.life = puff.maxLife;
          puff.position.set(source.x + (Math.random() - 0.5) * 0.3, source.y + CAP, source.z + (Math.random() - 0.5) * 0.3);
          puff.velocity.set((Math.random() - 0.5) * 0.4, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4);
        }
        if (puff.life > 0) {
          puff.life -= delta;
          if (puff.life > 0) {
            alive += 1;
            puff.position.addScaledVector(puff.velocity, delta);
            const t = 1 - Math.max(0, puff.life / puff.maxLife);
            dummy.position.copy(puff.position);
            dummy.quaternion.copy(camera.quaternion);
            dummy.scale.setScalar(0.18 + t * 0.6);
          } else {
            dummy.position.set(0, -100, 0);
            dummy.scale.setScalar(0);
          }
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.setScalar(0);
        }
        dummy.updateMatrix();
        puffMeshNow.setMatrixAt(index, dummy.matrix);
      }
      puffMeshNow.visible = alive > 0;
      puffMeshNow.instanceMatrix.needsUpdate = true;
      puffsDirty.current = alive > 0;
    }
    owed.current.puffs = Math.min(owed.current.puffs, 4);

    const sparkMeshNow = sparkMesh.current;
    if (sparkMeshNow && sparksDirty.current) {
      let alive = 0;
      for (let index = 0; index < SPARKS; index += 1) {
        const spark = sparks[index]!;
        if (spark.life <= 0 && owed.current.sparks >= 1 && lit.length > 0) {
          owed.current.sparks -= 1;
          const source = lit[Math.floor(Math.random() * lit.length)]!;
          spark.maxLife = 0.35 + Math.random() * 0.35;
          spark.life = spark.maxLife;
          spark.position.set(source.x, source.y + CAP, source.z);
          spark.velocity.set((Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.5) * 3);
        }
        if (spark.life > 0) {
          spark.life -= delta;
          if (spark.life > 0) {
            alive += 1;
            spark.position.addScaledVector(spark.velocity, delta);
            spark.velocity.y -= 12 * delta;
            const size = 0.05 * Math.max(0.2, spark.life / spark.maxLife);
            dummy.position.copy(spark.position);
            dummy.quaternion.setFromUnitVectors(up, spark.velocity.lengthSq() > 1e-6 ? heading.copy(spark.velocity).normalize() : up);
            dummy.scale.set(size, size * 3, size);
          } else {
            dummy.position.set(0, -100, 0);
            dummy.scale.setScalar(0);
          }
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.setScalar(0);
        }
        dummy.updateMatrix();
        sparkMeshNow.setMatrixAt(index, dummy.matrix);
      }
      sparkMeshNow.visible = alive > 0;
      sparkMeshNow.instanceMatrix.needsUpdate = true;
      sparksDirty.current = alive > 0;
    }
    owed.current.sparks = Math.min(owed.current.sparks, 6);
  });

  return (
    <group>
      {Array.from({ length: MAX_DROPPED_DRUMS }, (_, index) => (
        <sprite key={index} ref={(sprite) => { glows.current[index] = sprite; }} visible={false} renderOrder={12}>
          <spriteMaterial map={glowTexture()} color={new THREE.Color(2.4, 0.55, 0.18)} transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </sprite>
      ))}
      <instancedMesh ref={puffMesh} args={[undefined, undefined, PUFFS]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={smokeTexture()} color="#a39c95" transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={sparkMesh} args={[undefined, undefined, SPARKS]} frustumCulled={false}>
        <coneGeometry args={[0.3, 1, 4]} />
        <meshBasicMaterial color={sparkColor} toneMapped={false} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}
