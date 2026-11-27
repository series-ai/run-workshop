import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ROBOT_SLOTS } from './avatars/robotSlots';
import { Toon } from './style/toonMaterial';

/**
 * The head runs along z, the plane of the swing: the swing turns the hammer about x, so a
 * striking face (the steel plates at each end) leads into the target, not the flat side.
 */
const HAMMER_HEAD = new RoundedBoxGeometry(0.105, 0.103, 0.214, 2, 0.012);

export function paintColor(slot: number): string {
  return ROBOT_SLOTS[slot]?.colors.paint ?? ROBOT_SLOTS[0].colors.paint;
}

export function HammerModel() {
  return (
    <>
      <mesh position={[0, -0.062, 0]}>
        <cylinderGeometry args={[0.017, 0.021, 0.39, 10]} />
        <Toon color="#a95e29" />
      </mesh>
      <mesh position={[0, -0.184, 0]}>
        <cylinderGeometry args={[0.021, 0.025, 0.16, 10]} />
        <Toon color="#22272c" />
      </mesh>
      {[-0.23, -0.14].map(y => (
        <mesh key={y} position={[0, y, 0]}>
          <cylinderGeometry args={[0.024, 0.024, 0.008, 10]} />
          <Toon color="#d69b46" />
        </mesh>
      ))}
      <mesh position={[0, 0.145, 0]} geometry={HAMMER_HEAD}>
        <Toon color="#4d5b66" />
      </mesh>
      {[-0.105, 0.105].map(z => (
        <mesh key={z} position={[0, 0.145, z]}>
          <boxGeometry args={[0.077, 0.076, 0.008]} />
          <Toon color="#9cabb2" />
        </mesh>
      ))}
    </>
  );
}

export function SprayCanModel({ color }: { color: string }) {
  return (
    <>
      <mesh>
        <cylinderGeometry args={[0.057, 0.057, 0.183, 20]} />
        <Toon color={color} />
      </mesh>
      <mesh position={[0, -0.044, 0]}>
        <cylinderGeometry args={[0.058, 0.058, 0.027, 20]} />
        <Toon color="#eee0c1" />
      </mesh>
      <mesh position={[0, -0.092, 0]}>
        <cylinderGeometry args={[0.059, 0.059, 0.014, 20]} />
        <Toon color="#7d8990" />
      </mesh>
      <mesh position={[0, 0.098, 0]}>
        <cylinderGeometry args={[0.029, 0.058, 0.024, 20]} />
        <Toon color="#aeb9bc" />
      </mesh>
      <mesh position={[0, 0.126, 0]}>
        <cylinderGeometry args={[0.020, 0.021, 0.038, 14]} />
        <Toon color="#eee0c1" />
      </mesh>
      <mesh position={[0, 0.124, -0.021]} rotation={[0, Math.PI, 0]}>
        <circleGeometry args={[0.008, 10]} />
        <meshBasicMaterial color="#252a30" toneMapped={false} />
      </mesh>
    </>
  );
}
