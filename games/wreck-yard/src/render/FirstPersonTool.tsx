import { usePortalViewGroup } from './portalScene';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeColoredStaticGeometries, type StaticGeometrySpec } from './staticBatch';
import { Toon } from './style/toonMaterial';
import type { UiTool } from './keyBindings';
import { feedbackEffect, torchVisual } from './toolFeedback';
import type { YardRender } from './presentation';
import { lerpAngle } from '../sim/math';
import { HammerModel, paintColor, SprayCanModel } from './ToolModels';
import { smokeTexture } from './style/glowTexture';

const HAMMER_SWING_SECONDS = 0.3;
const SPRAY_PUFF_SECONDS = 0.14;

interface ToolGeometries {
  readonly handChassisToon: THREE.BufferGeometry;
  readonly handDisplayBasic: THREE.BufferGeometry;
  readonly handClawTopToon: THREE.BufferGeometry;
  readonly handClawSideToon: THREE.BufferGeometry;
  readonly handEmitterTip: THREE.BufferGeometry;
  readonly handRotorRing: THREE.BufferGeometry;
  readonly torchBodyToon: THREE.BufferGeometry;
}

function mergeColorParts(
  parts: readonly (Omit<StaticGeometrySpec, 'castShadow' | 'receiveShadow'>)[],
  disposeInputs: readonly THREE.BufferGeometry[],
): THREE.BufferGeometry {
  const batches = mergeColoredStaticGeometries(
    parts.map((part) => ({ ...part, castShadow: false, receiveShadow: false })),
  );
  for (const geom of disposeInputs) geom.dispose();
  return batches[0]!.geometry;
}

let cachedToolGeometries: ToolGeometries | null = null;

function getToolGeometries(): ToolGeometries {
  if (cachedToolGeometries) return cachedToolGeometries;

  // --- Gravity Gun static Toon chassis (14 meshes -> 1 draw call) ---
  const receiver = new THREE.BoxGeometry(0.096, 0.115, 0.34);
  const fin = new THREE.BoxGeometry(0.088, 0.012, 0.018);
  const sidePlate = new THREE.BoxGeometry(0.004, 0.07, 0.22);
  const grip = new THREE.CylinderGeometry(0.022, 0.026, 0.15, 16);
  const trigger = new THREE.BoxGeometry(0.008, 0.032, 0.012);
  const triggerGuard = new THREE.TorusGeometry(0.028, 0.004, 8, 16, Math.PI);
  const displayFrame = new THREE.BoxGeometry(0.065, 0.038, 0.008);
  const coil = new THREE.CylinderGeometry(0.046, 0.046, 0.11, 20);
  const handChassisToon = mergeColorParts(
    [
      { geometry: receiver, color: '#1e242b', position: [0, 0.01, -0.09] },
      ...([-0.14, -0.10, -0.06, -0.02, 0.02] as const).map((z) => ({
        geometry: fin, color: '#334155', position: [0, 0.072, z] as const,
      })),
      { geometry: sidePlate, color: '#ea580c', position: [0.05, 0.02, -0.08] },
      { geometry: sidePlate, color: '#ea580c', position: [-0.05, 0.02, -0.08] },
      { geometry: grip, color: '#0a0a0a', position: [0, -0.10, 0.05], rotation: [-0.26, 0, 0] },
      { geometry: trigger, color: '#94a3b8', position: [0, -0.065, 0.01], rotation: [-0.3, 0, 0] },
      { geometry: triggerGuard, color: '#1e293b', position: [0, -0.085, 0.0] },
      { geometry: displayFrame, color: '#09090b', position: [0, 0.045, 0.082], rotation: [-0.2, 0, 0] },
      { geometry: coil, color: '#b45309', position: [0, -0.015, -0.03], rotation: [0, 0, Math.PI / 2] },
      { geometry: coil, color: '#b45309', position: [0, -0.015, -0.15], rotation: [0, 0, Math.PI / 2] },
    ],
    [receiver, fin, sidePlate, grip, trigger, triggerGuard, displayFrame, coil],
  );

  // --- Gravity Gun static Basic display (3 meshes -> 1 draw call) ---
  const screen = new THREE.PlaneGeometry(0.055, 0.028);
  const led = new THREE.SphereGeometry(0.003, 8, 8);
  const handDisplayBasic = mergeColorParts(
    [
      { geometry: screen, color: '#f59e0b', position: [0, 0, 0.005] },
      { geometry: led, color: '#22c55e', position: [-0.022, 0.012, 0.006] },
      { geometry: led, color: '#ea580c', position: [0.022, 0.012, 0.006] },
    ],
    [screen, led],
  );

  // --- Gravity Gun claws (3 parts per claw -> 1 draw call each) ---
  const piston = new THREE.CylinderGeometry(0.008, 0.008, 0.08, 12);
  const knuckle = new THREE.SphereGeometry(0.014, 12, 12);
  const talon = new THREE.BoxGeometry(0.024, 0.028, 0.12);
  const handClawTopToon = mergeColorParts(
    [
      { geometry: piston, color: '#475569', position: [0, 0.02, -0.04] },
      { geometry: knuckle, color: '#94a3b8', position: [0, 0.025, -0.08] },
      { geometry: talon, color: '#1e293b', position: [0, 0.02, -0.13], rotation: [-0.15, 0, 0] },
    ],
    [],
  );
  const handClawSideToon = mergeColorParts(
    [
      { geometry: piston, color: '#475569', position: [0, 0.015, -0.04] },
      { geometry: knuckle, color: '#94a3b8', position: [0, 0.02, -0.08] },
      { geometry: talon, color: '#1e242b', position: [0, 0.015, -0.13], rotation: [-0.15, 0, 0] },
    ],
    [piston, knuckle, talon],
  );
  const handEmitterTip = new THREE.SphereGeometry(0.010, 10, 10);
  const handRotorRing = new THREE.TorusGeometry(0.048, 0.005, 12, 24);

  // --- Oxy-Acetylene Torch static Toon body (15 meshes -> 1 draw call) ---
  const brassHandle = new THREE.CylinderGeometry(0.022, 0.025, 0.28, 24);
  const coupling = new THREE.CylinderGeometry(0.027, 0.027, 0.03, 6);
  const gaugeBody = new THREE.CylinderGeometry(0.022, 0.022, 0.014, 20);
  const dialFace = new THREE.CircleGeometry(0.018, 16);
  const dialNeedle = new THREE.BoxGeometry(0.014, 0.002, 0.001);
  const valve = new THREE.CylinderGeometry(0.017, 0.017, 0.026, 16);
  const hose = new THREE.CylinderGeometry(0.013, 0.013, 0.26, 12);
  const neck = new THREE.CylinderGeometry(0.013, 0.017, 0.26, 20);
  const temper1 = new THREE.CylinderGeometry(0.0145, 0.0145, 0.03, 16);
  const temper2 = new THREE.CylinderGeometry(0.015, 0.015, 0.03, 16);
  const gaugeMat = new THREE.Matrix4().makeTranslation(0, 0.015, 0.02)
    .multiply(new THREE.Matrix4().makeRotationX(-0.35));
  const bakedGaugeParts = ([-0.035, 0.035] as const).flatMap((gx, idx) => {
    const localBase = new THREE.Matrix4().makeTranslation(gx, 0, 0);
    const toWorld = new THREE.Matrix4().multiplyMatrices(gaugeMat, localBase);
    const bake = (src: THREE.BufferGeometry, pos: [number, number, number], rot: [number, number, number]) => {
      const g = src.clone();
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ')));
      g.translate(pos[0], pos[1], pos[2]);
      g.applyMatrix4(toWorld);
      return g;
    };
    return [
      { geometry: bake(gaugeBody, [0, 0, 0], [Math.PI / 2, 0, 0]), color: '#b45309' },
      { geometry: bake(dialFace, [0, 0.008, 0], [-Math.PI / 2, 0, 0]), color: '#f8fafc' },
      { geometry: bake(dialNeedle, [0.004, 0.009, 0], [0, 0, idx === 0 ? 0.8 : 1.4]), color: idx === 0 ? '#dc2626' : '#0f172a' },
    ];
  });
  const torchBodyToon = mergeColorParts(
    [
      { geometry: brassHandle, color: '#d97706', position: [0, -0.02, 0.02], rotation: [Math.PI / 2, 0, 0] },
      { geometry: coupling, color: '#b45309', position: [0, -0.02, 0.15], rotation: [Math.PI / 2, 0, 0] },
      { geometry: coupling, color: '#b45309', position: [0, -0.02, -0.11], rotation: [Math.PI / 2, 0, 0] },
      ...bakedGaugeParts,
      { geometry: valve, color: '#dc2626', position: [-0.042, -0.02, 0.09], rotation: [0, 0, Math.PI / 2] },
      { geometry: valve, color: '#16a34a', position: [0.042, -0.02, 0.09], rotation: [0, 0, -Math.PI / 2] },
      { geometry: hose, color: '#991b1b', position: [-0.018, -0.15, 0.18], rotation: [0.38, 0, 0.12] },
      { geometry: hose, color: '#15803d', position: [0.018, -0.15, 0.18], rotation: [0.38, 0, -0.12] },
      { geometry: neck, color: '#64748b', position: [0, -0.01, -0.20], rotation: [Math.PI / 2 - 0.08, 0, 0] },
      { geometry: temper1, color: '#3b82f6', position: [0, 0.005, -0.28], rotation: [Math.PI / 2 - 0.08, 0, 0] },
      { geometry: temper2, color: '#8b5cf6', position: [0, 0.008, -0.31], rotation: [Math.PI / 2 - 0.08, 0, 0] },
    ],
    [
      brassHandle, coupling, gaugeBody, dialFace, dialNeedle, valve, hose, neck, temper1, temper2,
      ...bakedGaugeParts.map((part) => part.geometry),
    ],
  );

  cachedToolGeometries = {
    handChassisToon,
    handDisplayBasic,
    handClawTopToon,
    handClawSideToon,
    handEmitterTip,
    handRotorRing,
    torchBodyToon,
  };
  return cachedToolGeometries;
}

export function FirstPersonTool({
  tool,
  renderRef,
}: {
  tool: UiTool;
  renderRef: React.MutableRefObject<YardRender | null>;
}) {
  const { camera } = useThree();
  const { group: root, ref: portalGroupRef } = usePortalViewGroup();
  const toolGeom = useMemo(getToolGeometries, []);

  // Gravity Gun Refs
  const coreInnerRef = useRef<THREE.Mesh>(null);
  const coreOuterRef = useRef<THREE.Mesh>(null);
  const rotorRing1 = useRef<THREE.Group>(null);
  const rotorRing2 = useRef<THREE.Group>(null);
  const prongGroup = useRef<THREE.Group>(null);
  const clawTop = useRef<THREE.Group>(null);
  const clawLeft = useRef<THREE.Group>(null);
  const clawRight = useRef<THREE.Group>(null);

  // Torch Refs
  const pilotFlameRef = useRef<THREE.Mesh>(null);
  const nozzleGlowRef = useRef<THREE.Mesh>(null);
  const hammer = useRef<THREE.Group>(null);
  const sprayPuff = useRef<THREE.Sprite>(null);
  const hammerAge = useRef(HAMMER_SWING_SECONDS);
  const sprayAge = useRef(SPRAY_PUFF_SECONDS);

  // Dynamic animation states
  const recoil = useRef(0);
  const lastKickFrame = useRef(-1);
  const bobTime = useRef(0);
  const moveBlend = useRef(0);
  const swayX = useRef(0);
  const swayY = useRef(0);
  const prevCameraRot = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const curCameraRot = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const hasPrevCameraRot = useRef(false);
  const prevPlayerPos = useRef(new THREE.Vector3());

  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const up = useRef(new THREE.Vector3());
  const toolPos = useRef(new THREE.Vector3());

  useFrame((state, delta) => {
    if (!root.current || tool === 'orbit') return;

    const render = renderRef.current;
    const localPlayer = render?.players?.find((p) => p.slot === render?.localSlot);
    const isGrabbing = Boolean(localPlayer?.grabbing);
    const isRiding = Boolean(localPlayer?.ridingVehicle);
    root.current.visible = !isRiding;
    const safeDelta = Math.min(Math.max(delta, 0), 0.1);
    const follow = 1 - Math.exp(-12 * safeDelta);
    const recover = 1 - Math.exp(-14 * safeDelta);

    // Calculate rotational camera velocity in YXZ order (matching PointerInput) so turning past
    // ±90° yaw never triggers an XYZ Euler gimbal flip that jolts the viewmodel.
    curCameraRot.current.setFromQuaternion(camera.quaternion, 'YXZ');
    let rotDeltaX = 0;
    let rotDeltaY = 0;
    if (hasPrevCameraRot.current) {
      rotDeltaX = THREE.MathUtils.clamp(
        lerpAngle(prevCameraRot.current.y, curCameraRot.current.y, 1) - prevCameraRot.current.y,
        -0.35,
        0.35,
      );
      rotDeltaY = THREE.MathUtils.clamp(
        lerpAngle(prevCameraRot.current.x, curCameraRot.current.x, 1) - prevCameraRot.current.x,
        -0.35,
        0.35,
      );
    } else {
      hasPrevCameraRot.current = true;
    }
    prevCameraRot.current.copy(curCameraRot.current);

    swayX.current = THREE.MathUtils.lerp(swayX.current, -rotDeltaX * 0.14, follow);
    swayY.current = THREE.MathUtils.lerp(swayY.current, rotDeltaY * 0.14, follow);

    // Walking / flying bob using velocity (with smoothed blend so bob amplitude never snaps
    // between idle and walking across display frames).
    let speedMps = 0;
    if (localPlayer) {
      const velSpeed = localPlayer.velocity
        ? Math.hypot(localPlayer.velocity[0], localPlayer.velocity[2])
        : 0;
      const dx = localPlayer.position[0] - prevPlayerPos.current.x;
      const dz = localPlayer.position[2] - prevPlayerPos.current.z;
      const dispSpeed = safeDelta > 1e-4 ? Math.hypot(dx, dz) / safeDelta : 0;
      speedMps = Math.max(velSpeed, dispSpeed);
      prevPlayerPos.current.set(localPlayer.position[0], localPlayer.position[1], localPlayer.position[2]);
    }
    const movingTarget = speedMps > 0.35 || Boolean(localPlayer?.jetpackActive) ? 1 : 0;
    moveBlend.current = THREE.MathUtils.lerp(moveBlend.current, movingTarget, 1 - Math.exp(-10 * safeDelta));
    bobTime.current += safeDelta * THREE.MathUtils.lerp(2.5, 10, moveBlend.current);

    // Natural figure-8 weapon bob
    const bobX = Math.sin(bobTime.current * 0.5) * THREE.MathUtils.lerp(0.0015, 0.007, moveBlend.current);
    const bobY = Math.abs(Math.cos(bobTime.current)) * THREE.MathUtils.lerp(0.002, 0.009, moveBlend.current);

    // Kick the viewmodel once per new tool result; punts and throws kick hardest.
    const feedback = localPlayer?.feedback;
    if (feedback && feedback.frame !== lastKickFrame.current) {
      lastKickFrame.current = feedback.frame;
      if (tool !== 'spray') recoil.current = Math.max(recoil.current, feedbackEffect(feedback.result).recoil);
      const refused = feedback.result === 'miss' || feedback.result === 'blocked';
      if (tool === 'hammer' && localPlayer.activeTool === 'hammer' && (feedback.result === 'bash' || refused)) hammerAge.current = 0;
      if (tool === 'spray' && localPlayer.activeTool === 'spray' && (feedback.result === 'paint' || refused) && sprayAge.current >= SPRAY_PUFF_SECONDS) {
        sprayAge.current = 0;
      }
    }
    // Spring recoil recovery
    recoil.current = THREE.MathUtils.lerp(recoil.current, 0, recover);

    // Compute viewmodel world position: offset relative to camera
    camera.getWorldDirection(forward.current);
    right.current.crossVectors(forward.current, camera.up).normalize();
    up.current.crossVectors(right.current, forward.current).normalize();

    // Natural first-person stance: offset slightly lower-right
    const compact = tool === 'hammer' || tool === 'spray';
    const aspect = state.size.width / state.size.height;
    const stanceX = isRiding ? 0 : (compact ? 0.17 * Math.min(1, aspect) : 0.24) + bobX + swayX.current;
    const stanceY = isRiding ? -0.16 : (tool === 'spray' ? -0.16 : -0.20) - bobY + swayY.current;
    const stanceZ = isRiding ? 0.28 : (compact ? 0.53 : 0.44) - recoil.current;

    toolPos.current
      .copy(camera.position)
      .addScaledVector(right.current, stanceX)
      .addScaledVector(up.current, stanceY)
      .addScaledVector(forward.current, stanceZ);

    root.current.position.copy(toolPos.current);
    root.current.quaternion.copy(camera.quaternion);

    if (hammer.current && hammerAge.current < HAMMER_SWING_SECONDS) {
      hammerAge.current = Math.min(HAMMER_SWING_SECONDS, hammerAge.current + delta);
      const progress = hammerAge.current / HAMMER_SWING_SECONDS;
      const lift = Math.sin(Math.PI * Math.min(1, progress * 3));
      const strike = Math.sin(Math.PI * THREE.MathUtils.clamp((progress - 0.23) / 0.77, 0, 1));
      hammer.current.rotation.set(-0.2 + lift * 0.45 - strike, 0.12, -0.26 + strike * 0.62);
    }
    if (sprayPuff.current) {
      const progress = sprayAge.current / SPRAY_PUFF_SECONDS;
      const spraying = progress < 1;
      sprayPuff.current.visible = spraying;
      if (spraying) {
        sprayPuff.current.position.set(0, 0.124, -0.05 - progress * 0.16);
        sprayPuff.current.scale.setScalar(0.08 + progress * 0.16);
        const material = sprayPuff.current.material as THREE.SpriteMaterial;
        material.color.set(paintColor(render?.localSlot ?? 0));
        material.opacity = (1 - progress) * 0.8;
        sprayAge.current = Math.min(SPRAY_PUFF_SECONDS, sprayAge.current + delta);
      }
    }

    // =========================================================================
    // GRAVITY GUN DYNAMICS
    // =========================================================================
    if (tool === 'hand') {
      const spinRate = isGrabbing ? 14 : 3.5;
      if (rotorRing1.current) rotorRing1.current.rotation.z += delta * spinRate;
      if (rotorRing2.current) rotorRing2.current.rotation.z -= delta * spinRate * 1.25;

      // Plasma Core Pulsing
      const time = state.clock.elapsedTime;
      if (coreInnerRef.current) {
        const pulse = isGrabbing ? 1.25 : 1.0 + Math.sin(time * 6) * 0.08;
        coreInnerRef.current.scale.set(pulse, pulse, pulse);
      }
      if (coreOuterRef.current) {
        const pulseOuter = isGrabbing ? 1.35 : 1.05 + Math.cos(time * 4) * 0.06;
        coreOuterRef.current.scale.set(pulseOuter, pulseOuter, pulseOuter);
      }

      // Claw articulators: flare open when tractor lock engages
      const clawTarget = isGrabbing ? 1.35 : 1.0;
      if (clawTop.current) {
        clawTop.current.rotation.x = THREE.MathUtils.lerp(clawTop.current.rotation.x, isGrabbing ? -0.38 : -0.16, follow);
      }
      if (clawLeft.current) {
        clawLeft.current.rotation.z = THREE.MathUtils.lerp(clawLeft.current.rotation.z, isGrabbing ? -0.52 : -0.28, follow);
      }
      if (clawRight.current) {
        clawRight.current.rotation.z = THREE.MathUtils.lerp(clawRight.current.rotation.z, isGrabbing ? 0.52 : 0.28, follow);
      }
      if (prongGroup.current) {
        prongGroup.current.scale.setScalar(THREE.MathUtils.lerp(prongGroup.current.scale.x, clawTarget, follow));
      }
    }

    // =========================================================================
    // OXY-ACETYLENE TORCH DYNAMICS
    // =========================================================================
    if (tool === 'torch') {
      // A stream increases the nozzle glow. A fizzle makes it flash.
      const visual = render !== null ? torchVisual(localPlayer?.feedback ?? null, render.frame) : null;
      const sputter = visual === 'fizzle' && Math.random() < 0.6;
      if (pilotFlameRef.current) {
        const pilotPulse = 0.9 + Math.sin(state.clock.elapsedTime * 15) * 0.15;
        pilotFlameRef.current.scale.set(pilotPulse, pilotPulse, pilotPulse);
      }
      if (nozzleGlowRef.current) {
        // High heat emissive surge
        const mat = nozzleGlowRef.current.material as THREE.MeshBasicMaterial;
        mat.color.set(visual === 'stream' ? '#fff1ca' : sputter ? '#ffb347' : '#ea580c');
      }
    }

  });

  if (tool === 'orbit') return null;
  if (tool === 'hammer' || tool === 'spray') {
    return (
      <group ref={portalGroupRef} name="first-person-tool" userData={{ portalViewHidden: true }}>
        {tool === 'hammer' ? (
          <group name="first-person-hammer" ref={hammer} rotation={[-0.2, 0.12, -0.26]}>
            <HammerModel />
          </group>
        ) : (
          <group name="first-person-spray" rotation={[0.16, -0.18, -0.18]}>
            <SprayCanModel color={paintColor(renderRef.current?.localSlot ?? 0)} />
            <sprite ref={sprayPuff} visible={false}>
              <spriteMaterial map={smokeTexture()} transparent depthWrite={false} toneMapped={false} />
            </sprite>
          </group>
        )}
      </group>
    );
  }

  return (
    <group ref={portalGroupRef} name="first-person-tool" userData={{ portalViewHidden: true }}>
      {tool === 'hand' ? (
        // =========================================================================
        // AAA TEARDOWN HEAVY INDUSTRIAL GRAVITY TRACTOR (GRAVITY GUN)
        // =========================================================================
        <group rotation={[0.07, -0.06, 0]}>
          {/* Merged Milled Titanium Chassis, Cooling Fins, Plates, Grip, Trigger, Coils */}
          <mesh castShadow geometry={toolGeom.handChassisToon}>
            <Toon color="#ffffff" vertexColors />
          </mesh>

          {/* Merged Rear Digital Diagnostic Nixie Screen & LEDs */}
          <mesh position={[0, 0.045, 0.082]} rotation={[-0.2, 0, 0]} geometry={toolGeom.handDisplayBasic}>
            <meshBasicMaterial color="#ffffff" vertexColors toneMapped={false} />
          </mesh>

          {/* Toughened Quartz Glass Containment Chamber Tube */}
          <mesh position={[0, 0.01, -0.12]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.042, 0.042, 0.12, 20]} />
            <meshBasicMaterial
              color="#e0f2fe"
              transparent
              opacity={0.35}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>

          {/* Dual Counter-Rotating Magnetic Resonance Rings */}
          <group ref={rotorRing1} position={[0, 0.01, -0.08]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} geometry={toolGeom.handRotorRing}>
              <meshBasicMaterial color="#f97316" toneMapped={false} />
            </mesh>
          </group>
          <group ref={rotorRing2} position={[0, 0.01, -0.16]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} geometry={toolGeom.handRotorRing}>
              <meshBasicMaterial color="#fef08a" toneMapped={false} />
            </mesh>
          </group>

          {/* Concentric Dual-Stage Glowing Plasma Core */}
          <mesh ref={coreInnerRef} position={[0, 0.01, -0.12]}>
            <sphereGeometry args={[0.024, 20, 20]} />
            <meshBasicMaterial color="#38bdf8" toneMapped={false} />
          </mesh>
          <mesh ref={coreOuterRef} position={[0, 0.01, -0.12]}>
            <sphereGeometry args={[0.038, 20, 20]} />
            <meshBasicMaterial
              color="#ea580c"
              transparent
              opacity={0.8}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>

          {/* 3 Heavy Articulating Industrial Claws with Hydraulic Cylinders */}
          <group ref={prongGroup} position={[0, 0.01, -0.27]}>
            <group ref={clawTop} position={[0, 0.045, 0]} rotation={[-0.18, 0, 0]}>
              <mesh geometry={toolGeom.handClawTopToon}>
                <Toon color="#ffffff" vertexColors />
              </mesh>
              <mesh position={[0, 0.028, -0.19]} geometry={toolGeom.handEmitterTip}>
                <meshBasicMaterial color="#f59e0b" toneMapped={false} />
              </mesh>
            </group>

            <group ref={clawLeft} position={[-0.042, -0.035, 0]} rotation={[0.15, -0.15, -0.32]}>
              <mesh geometry={toolGeom.handClawSideToon}>
                <Toon color="#ffffff" vertexColors />
              </mesh>
              <mesh position={[0, 0.022, -0.19]} geometry={toolGeom.handEmitterTip}>
                <meshBasicMaterial color="#f59e0b" toneMapped={false} />
              </mesh>
            </group>

            <group ref={clawRight} position={[0.042, -0.035, 0]} rotation={[0.15, 0.15, 0.32]}>
              <mesh geometry={toolGeom.handClawSideToon}>
                <Toon color="#ffffff" vertexColors />
              </mesh>
              <mesh position={[0, 0.022, -0.19]} geometry={toolGeom.handEmitterTip}>
                <meshBasicMaterial color="#f59e0b" toneMapped={false} />
              </mesh>
            </group>
          </group>
        </group>
      ) : (
        // =========================================================================
        // AAA TEARDOWN HEAVY OXY-ACETYLENE CUTTING TORCH
        // =========================================================================
        <group rotation={[0.06, -0.08, 0]}>
          {/* Merged Brass Handle, Couplings, Dual Gauges, Valves, Hoses, Neck & Temper Rings */}
          <mesh castShadow geometry={toolGeom.torchBodyToon}>
            <Toon color="#ffffff" vertexColors />
          </mesh>

          {/* Incandescent Ceramic Nozzle Collar (White/Cherry Red Heat) */}
          <mesh ref={nozzleGlowRef} position={[0, 0.014, -0.35]}>
            <cylinderGeometry args={[0.017, 0.022, 0.055, 20]} />
            <meshBasicMaterial color="#ea580c" toneMapped={false} />
          </mesh>

          {/* Idle Pilot Flame (Soft Blue Glow Bead) */}
          <mesh ref={pilotFlameRef} position={[0, 0.014, -0.40]}>
            <sphereGeometry args={[0.008, 10, 10]} />
            <meshBasicMaterial color="#38bdf8" toneMapped={false} />
          </mesh>

          {/* The cutting flame is drawn in world space by TorchJet, as long as the torch reaches. */}
        </group>
      )}
    </group>
  );
}
