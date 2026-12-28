import { usePortalViewGroup } from './portalScene';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import type { YardRender, PlayerRenderPose } from './presentation';
import { showsLocalAvatar } from './chaseCamera';
import type { UiTool } from './keyBindings';
import { ROBOT_DESIGNS, type RobotPose } from './avatars/robots';
import { PLAYER_RADIUS, TICK_RATE } from '../sim/constants';

/**
 * Simulation stores `player.position[1]` at the bottom capsule sphere center (`feetY + PLAYER_RADIUS`),
 * whereas every robot model in `avatars/robots.tsx` stands with its feet/wheel/tracks at local `y = 0`.
 */
export function avatarFootY(playerY: number): number {
  return playerY - PLAYER_RADIUS;
}

function PlayerAvatar({ player, renderRef, tool }: { player: PlayerRenderPose; renderRef: MutableRefObject<YardRender | null>; tool: UiTool }) {
  const { group: root, ref: portalGroupRef } = usePortalViewGroup();
  const seat = useRef<THREE.Group>(null);
  const contactShadow = useRef<THREE.Mesh>(null);
  const travel = useRef(0);
  const lastPosition = useRef(new THREE.Vector3(...player.position));
  const forwardCorrection = useMemo(() => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), []);
  const design = ROBOT_DESIGNS[player.slot]!;
  // Pose getters read the current frame without a React update on each frame.
  const pose = useMemo<RobotPose>(() => {
    const current = () => renderRef.current?.players.find(p => p.slot === player.slot) ?? player;
    return {
      get time() { return (renderRef.current?.frame ?? 0) / TICK_RATE; },
      get jet() { return current().jetpackActive && !current().ridingVehicle; },
      get tool() {
        const active = current().activeTool;
        return active === 'torch' || active === 'hammer' || active === 'spray' ? active : 'hand';
      },
      get pitch() { return current().pitch; },
      get driving() { return current().ridingVehicle; },
      get grounded() { return current().grounded ?? true; },
      get travel() { return travel.current; },
    };
  }, [player, renderRef]);

  useFrame(() => {
    if (!root.current || !seat.current) return;
    const render = renderRef.current;
    const current = render?.players.find(p => p.slot === player.slot);
    root.current.visible = Boolean(current && (current.slot !== render?.localSlot || showsLocalAvatar(tool, current.ridingVehicle)));
    root.current.userData.portalLocalAvatar = current?.slot === render?.localSlot;
    if (!current) return;

    const previous = lastPosition.current;
    const dx = current.position[0] - previous.x;
    const dz = current.position[2] - previous.z;
    // A respawn does not spin the wheel or tracks across the arena.
    if (!current.ridingVehicle && Math.hypot(dx, dz) < 1) {
      travel.current += dx * -Math.sin(current.yaw) + dz * -Math.cos(current.yaw);
    }
    previous.set(...current.position);

    const chassis = current.ridingVehicle ? render?.poses.get('vehicle-chassis') : undefined;
    if (chassis) {
      root.current.position.set(...chassis.position);
      root.current.quaternion.set(...chassis.rotation).multiply(forwardCorrection);
      seat.current.position.set(0, design.seatOffsetY, 0);
      seat.current.scale.setScalar(0.6);
      if (contactShadow.current) contactShadow.current.visible = false;
    } else {
      root.current.position.set(current.position[0], avatarFootY(current.position[1]), current.position[2]);
      root.current.rotation.set(0, current.yaw + Math.PI, 0);
      seat.current.position.set(0, 0, 0);
      seat.current.scale.setScalar(1);
      if (contactShadow.current) contactShadow.current.visible = Boolean(current.grounded ?? true);
    }
  });

  return (
    <group
      ref={portalGroupRef}
      visible={false}
      position={[player.position[0], avatarFootY(player.position[1]), player.position[2]]}
      name={`player-robot-${player.slot}`}
      userData={{ slot: player.slot, robot: design.id }}
    >
      {design.id !== 'hover' ? (
        <mesh ref={contactShadow} position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
          <circleGeometry args={[0.42, 24]} />
          <meshBasicMaterial color="#18212b" transparent opacity={0.26} depthWrite={false} />
        </mesh>
      ) : null}
      <group ref={seat} name="robot-seat">
        <design.Component colors={design.colors} pose={pose} number={player.slot + 1} />
      </group>
    </group>
  );
}

function rosterKey(render: YardRender | null): string {
  if (!render || render.players.length === 0) return '';
  let key = '';
  for (let i = 0; i < render.players.length; i += 1) {
    const p = render.players[i]!;
    if (i > 0) key += '|';
    key += `${p.slot}:${p.controlEpoch ?? 'solo'}`;
  }
  return key;
}

export function PlayerAvatars({ renderRef, tool }: { renderRef: MutableRefObject<YardRender | null>; tool: UiTool }) {
  const [roster, setRoster] = useState<string>(() => rosterKey(renderRef.current));
  const rosterRef = useRef(roster);
  useFrame(() => {
    const next = rosterKey(renderRef.current);
    if (next !== rosterRef.current) {
      rosterRef.current = next;
      setRoster(next);
    }
  });
  const render = renderRef.current;
  if (!render || roster === '') return null;
  return <>{render.players.map(player => <PlayerAvatar key={`${player.slot}:${player.controlEpoch ?? 'solo'}`} player={player} renderRef={renderRef} tool={tool} />)}</>;
}
