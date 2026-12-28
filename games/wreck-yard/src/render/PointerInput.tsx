import { perfActive, perfCount } from '../perf/recorder';
import { recordInputEvent } from '../perf/localInput';
import { elevatorPanelWithinReach, type AttractionRequest, type AttractionCommand } from '../sim/attractions';
import { queueAttraction } from '../ui/AttractionControls';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls as OrbitControlsImpl } from 'three/examples/jsm/controls/OrbitControls.js';
import { CAMERA_BASE, CAMERA_LOOK_AT } from './viewConstants';
import { normalizeYardInput, TOOL, type Tool, type YardInput } from '../sim/input';
import type { MatchController } from '../game/match';
import type { YardControllerInput } from '../ui/useControllerInput';
import type { YardBody } from '../sim/state';
import type { YardRender } from './presentation';
import { bodyGeometryChanged, quantizeAngle, wrapYaw } from './inputPresentation';
import { CHASE_FOLLOW_RATE, chaseCameraPose, recenterChaseView } from './chaseCamera';
import { updateReturnsCameraNear } from './portalScene';
import {
  cyclePlayTool,
  isGameKey,
  isThrusterHeld,
  shouldBlockTabDuringPlay,
  shouldYieldSpaceToButton,
  toolForKey,
  type PlayTool,
  type UiTool,
} from './keyBindings';
import { engageCall, inputLive } from '../game/playGate';
import type { PlayGateApi } from '../ui/usePlayGate';
import { applyLook, BUTTONS_UP, createLookFilter, ignoreUntilRelease, pausedInput, pressButton } from './pointerMapping';
import { clearTouchInput, consumeTouchSample, syncTouchWeapon, touchPrimary, TOUCH_LOOK_SENSITIVITY, type TouchInput } from '../ui/touchInput';
import { frameClockMs } from './frameClock';

/** Radians per pixel: captured mouse look, and drag-to-look. */
const LOOK_SENSITIVITY = 0.0022;
const DRAG_SENSITIVITY = 0.003;

function toSimTool(tool: UiTool): Tool {
  return tool === 'orbit' ? TOOL.none : TOOL[tool];
}

function blurFocusedButton(): void {
  if (document.activeElement instanceof HTMLButtonElement) {
    document.activeElement.blur();
  }
}

/**
 * Runs first in the scene each frame: reads keyboard and mouse look in first
 * person, drives the first-person camera or orbit camera, feeds inputs to the
 * runner, pumps the simulation, and refreshes the shared render ref. Mouse
 * capture belongs to the play gate (src/ui/usePlayGate.ts): while the host owns
 * the lock, look and buttons come from its pointer stream, not DOM events.
 */
export function PointerInput({
  controller,
  tool,
  onToolChange,
  renderRef,
  onBodiesChange,
  gate,
  touchInput,
  attractionInput,
  controllerInput,
}: {
  controllerInput?: YardControllerInput;
  attractionInput?: MutableRefObject<AttractionRequest>;
  touchInput?: MutableRefObject<TouchInput>;
  controller: MatchController;
  tool: UiTool;
  onToolChange?: (tool: UiTool) => void;
  renderRef: MutableRefObject<YardRender | null>;
  onBodiesChange: (bodies: readonly YardBody[]) => void;
  gate: PlayGateApi;
}) {
  const gateRef = useRef(gate);
  gateRef.current = gate;
  const toolRef = useRef<UiTool>(tool);
  toolRef.current = tool;
  const controllerInputRef = useRef(controllerInput);
  controllerInputRef.current = controllerInput;
  const touchInputRef = useRef(touchInput);
  touchInputRef.current = touchInput;
  const attractionInputRef = useRef(attractionInput);
  attractionInputRef.current = attractionInput;
  const { camera, gl } = useThree();
  const defaultNear = useMemo(() => camera instanceof THREE.PerspectiveCamera ? camera.near : 0.1, [camera]);
  const lastBodies = useRef<readonly YardBody[] | null>(null);

  const yaw = useRef(0);
  const pitch = useRef(0);
  const buttons = useRef(BUTTONS_UP);
  /** E or F held: use (buttons, the buggy). The right mouse button is the punt. */
  const keyUse = useRef(false);
  const keyUseQueued = useRef(false);
  const lastPortalCounter = useRef<number | undefined>(undefined);
  const lastBuggyYaw = useRef<number | null>(null);
  /** performance.now() of the last mouse look, so the chase camera does not fight the player. */
  const lastLookMs = useRef(-Infinity);
  const keys = useRef<Set<string>>(new Set());
  const lastPlayTool = useRef<PlayTool>(tool === 'orbit' ? 'hand' : tool);
  if (tool !== 'orbit') lastPlayTool.current = tool;

  const controls = useMemo(() => {
    const next = new OrbitControlsImpl(camera, gl.domElement);
    next.enablePan = false;
    next.enableDamping = true;
    next.dampingFactor = 0.08;
    next.minDistance = 5.4;
    next.maxDistance = 28.0;
    next.minPolarAngle = 0.2;
    next.maxPolarAngle = 1.45;
    next.target.set(CAMERA_LOOK_AT[0], CAMERA_LOOK_AT[1], CAMERA_LOOK_AT[2]);
    next.enabled = false;
    return next;
  }, [camera, gl]);

  useEffect(() => () => controls.dispose(), [controls]);

  const { setOrbit } = gate;
  useEffect(() => {
    controls.enabled = tool === 'orbit';
    // Orbit needs a free cursor; the gate releases the capture without the pause menu.
    setOrbit(tool === 'orbit');
    if (tool === 'orbit') {
      camera.position.set(CAMERA_BASE[0], CAMERA_BASE[1] + 2, CAMERA_BASE[2] + 4);
      controls.update();
    } else {
      blurFocusedButton();
    }
  }, [camera, controls, tool, setOrbit]);

  // While the host owns the lock, look and buttons arrive here.
  const { port, onClearInput } = gate;
  useEffect(() => {
    if (!port.onPointer) return undefined;
    const lookFilter = createLookFilter();
    let capturing = false;
    return port.onPointer((input) => {
      const state = gateRef.current.state;
      const live = state.view === 'playing' && state.look === 'capture';
      // A new capture is a new lock: its first movement can be a spike.
      if (live && !capturing) lookFilter.lockChanged();
      capturing = live;
      if (!live) return;
      if (input.type === 'move') {
        if (!lookFilter.accept(input.movementX, input.movementY)) return;
        if (input.movementX !== 0 || input.movementY !== 0) lastLookMs.current = performance.now();
        const view = applyLook({ yaw: yaw.current, pitch: pitch.current }, input.movementX, input.movementY, LOOK_SENSITIVITY);
        yaw.current = view.yaw;
        pitch.current = view.pitch;
      } else {
        buttons.current = pressButton(buttons.current, input.button, input.pressed);
      }
    });
  }, [port]);

  // Pointer lock & Mouse / Keyboard handlers
  useEffect(() => {
    const dom = gl.domElement;

    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    const lookFilter = createLookFilter();
    const onLockChange = () => {
      lookFilter.lockChanged();
      if (document.pointerLockElement === dom) blurFocusedButton();
    };
    document.addEventListener('pointerlockchange', onLockChange);

    const onPointerDown = (event: MouseEvent) => {
      recordInputEvent();
      blurFocusedButton();
      const current = gateRef.current;
      if (tool !== 'orbit' && current.state.view === 'free-cursor' && engageCall(current.state) !== 'none') {
        // "Click to look" after orbit: this click captures; it must not also fire the tool.
        buttons.current = ignoreUntilRelease(buttons.current, event.button);
        void current.engage();
        return;
      }
      if (tool !== 'orbit' && current.state.look === 'drag') {
        isDragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
      }
      buttons.current = pressButton(buttons.current, event.button, true);
    };

    const onPointerUp = (event: MouseEvent) => {
      recordInputEvent();
      isDragging = false;
      buttons.current = pressButton(buttons.current, event.button, false);
    };

    const onMouseMove = (event: MouseEvent) => {
      recordInputEvent();
      if (tool === 'orbit') return;
      if (document.pointerLockElement === dom) {
        if (!lookFilter.accept(event.movementX, event.movementY)) return;
        if (event.movementX !== 0 || event.movementY !== 0) lastLookMs.current = performance.now();
        const view = applyLook({ yaw: yaw.current, pitch: pitch.current }, event.movementX, event.movementY, LOOK_SENSITIVITY);
        yaw.current = view.yaw;
        pitch.current = view.pitch;
      } else if (isDragging) {
        const dx = event.movementX || (event.clientX - lastX);
        const dy = event.movementY || (event.clientY - lastY);
        lastX = event.clientX;
        lastY = event.clientY;
        if (dx !== 0 || dy !== 0) lastLookMs.current = performance.now();
        const view = applyLook({ yaw: yaw.current, pitch: pitch.current }, dx, dy, DRAG_SENSITIVITY);
        yaw.current = view.yaw;
        pitch.current = view.pitch;
      }
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      recordInputEvent();
      if (event.code === 'Escape' && !event.repeat && gateRef.current.state.look === 'drag') {
        gateRef.current.pause();
        return;
      }
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const live = inputLive(gateRef.current.state);
      if (shouldBlockTabDuringPlay(event.code, live, gateRef.current.state.view, gateRef.current.state.look)) {
        event.preventDefault();
        return;
      }
      if (shouldYieldSpaceToButton(event.code, event.target instanceof HTMLButtonElement, live)) return;
      if (live && event.target instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter')) {
        event.preventDefault();
        event.target.blur();
      }
      if (isGameKey(event.code)) event.preventDefault();
      keys.current.add(event.code);
      if (event.code === 'KeyE' || event.code === 'KeyF') {
        keyUse.current = true;
        if (!event.repeat && live) keyUseQueued.current = true;
      }
      // Behind the gate or the pause menu the tool does not change (no "resume with orbit on").
      if (event.repeat || !live) return;
      const render = renderRef.current;
      const player = render?.players.find((p) => p.slot === render.localSlot);
      if (attractionInput && player && render && !player.ridingVehicle) {
        const floorKeys = ['KeyG', 'Digit1', 'Digit2', 'Digit3'];
        const floor = floorKeys.indexOf(event.code);
        if (floor >= 0 && elevatorPanelWithinReach(player.position, render.attractions.elevator.y)) {
          event.preventDefault();
          queueAttraction(attractionInput.current, (floor + 1) as AttractionCommand);
          return;
        }
      }
      const nextTool = toolForKey(event.code, tool, lastPlayTool.current, Boolean(player?.ridingVehicle));
      if (nextTool) {
        blurFocusedButton();
        onToolChange?.(nextTool);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      recordInputEvent();
      keys.current.delete(event.code);
      if (event.code === 'KeyE' || event.code === 'KeyF') {
        keyUse.current = false;
      }
    };

    const clearInput = () => {
      keys.current.clear();
      buttons.current = BUTTONS_UP;
      keyUse.current = false;
      keyUseQueued.current = false;
      if (attractionInput) attractionInput.current.command = 0;
      isDragging = false;
      if (touchInput) clearTouchInput(touchInput.current);
    };
    const preventTouchMouse = (event: PointerEvent) => {
      if (event.pointerType === 'touch') event.preventDefault();
    };
    const stopClear = onClearInput(clearInput);
    const onVisibility = () => { if (document.hidden) clearInput(); };
    dom.addEventListener('mousedown', onPointerDown);
    dom.addEventListener('pointerdown', preventTouchMouse);
    window.addEventListener('blur', clearInput);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('mouseup', onPointerUp);
    document.addEventListener('mousemove', onMouseMove);
    dom.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      stopClear();
      dom.removeEventListener('mousedown', onPointerDown);
      dom.removeEventListener('pointerdown', preventTouchMouse);
      window.removeEventListener('blur', clearInput);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('mouseup', onPointerUp);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onLockChange);
      dom.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [gl, tool, onToolChange, onClearInput, touchInput]);

  const euler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const buggyQuat = useMemo(() => new THREE.Quaternion(), []);
  const chaseFollowing = useRef(false);
  const chaseFocus = useMemo(() => new THREE.Vector3(), []);
  /** Chassis position last frame and smoothed forward speed (m/s), for chase recentering. */
  const lastChassisPosition = useRef<readonly [number, number, number] | null>(null);
  const chassisForwardSpeed = useRef(0);
  const controllerOrbit = useMemo(() => new THREE.Spherical(), []);
  const controllerOffset = useMemo(() => new THREE.Vector3(), []);

  const updateCamera = (render: YardRender | null, deltaSeconds: number) => {
    const localPlayer = render?.players?.find((p) => p.slot === render?.localSlot);
    const isRiding = Boolean(localPlayer?.ridingVehicle);
    if (localPlayer && lastPortalCounter.current !== localPlayer.portalTeleports) {
      chaseFollowing.current = false;
      lastChassisPosition.current = null;
      chassisForwardSpeed.current = 0;
      lastBuggyYaw.current = null;
      lastPortalCounter.current = localPlayer.portalTeleports;
    }
    const buggyPose = render?.poses.get('vehicle-chassis');

    // Turn camera yaw smoothly with buggy chassis rotation when driving
    if (isRiding && buggyPose) {
      const q = buggyPose.rotation;
      euler.setFromQuaternion(buggyQuat.set(q[0], q[1], q[2], q[3]), 'YXZ');
      const chassisYaw = euler.y;
      if (Number.isFinite(chassisYaw)) {
        if (lastBuggyYaw.current === null) {
          yaw.current = chassisYaw;
        } else if (Number.isFinite(lastBuggyYaw.current)) {
          const deltaYaw = Math.atan2(
            Math.sin(chassisYaw - lastBuggyYaw.current),
            Math.cos(chassisYaw - lastBuggyYaw.current),
          );
          if (Number.isFinite(deltaYaw)) {
            yaw.current += deltaYaw;
          }
        }
        lastBuggyYaw.current = chassisYaw;

        // Chase yaw 0 looks along -Z, like the sim; the chassis heading uses the same convention.
        const previous = lastChassisPosition.current;
        const position = buggyPose.position;
        if (previous && deltaSeconds > 0) {
          const forward = ((position[0] - previous[0]) * -Math.sin(chassisYaw) + (position[2] - previous[2]) * -Math.cos(chassisYaw)) / deltaSeconds;
          // Smooth the speed estimate before camera recentering.
          chassisForwardSpeed.current += (forward - chassisForwardSpeed.current) * (1 - Math.exp(-7 * deltaSeconds));
        }
        lastChassisPosition.current = [position[0], position[1], position[2]];
        const view = recenterChaseView(
          { yaw: yaw.current, pitch: pitch.current },
          chassisYaw,
          chassisForwardSpeed.current,
          (performance.now() - lastLookMs.current) / 1000,
          deltaSeconds,
        );
        yaw.current = view.yaw;
        pitch.current = view.pitch;
      }
    } else {
      lastBuggyYaw.current = null;
      chaseFollowing.current = false;
      lastChassisPosition.current = null;
      chassisForwardSpeed.current = 0;
    }

    if (!Number.isFinite(yaw.current)) yaw.current = 0;
    if (!Number.isFinite(pitch.current)) pitch.current = 0;
    yaw.current = wrapYaw(yaw.current);

    if (tool === 'orbit') {
      controls.update();
    } else {
      if (localPlayer) {
        if (isRiding && buggyPose) {
          // Smooth the focus vertically so suspension bumps do not shake the view, while tracking
          // horizontal position tightly so camera position and lookAt stay aligned through turns
          // instead of lagging across the turn chord and making the buggy look sideways.
          if (!chaseFollowing.current) {
            chaseFocus.set(buggyPose.position[0], buggyPose.position[1], buggyPose.position[2]);
          } else {
            const followY = 1 - Math.exp(-CHASE_FOLLOW_RATE * deltaSeconds);
            chaseFocus.x = buggyPose.position[0];
            chaseFocus.y += (buggyPose.position[1] - chaseFocus.y) * followY;
            chaseFocus.z = buggyPose.position[2];
          }
          const chase = chaseCameraPose([chaseFocus.x, chaseFocus.y, chaseFocus.z], yaw.current, pitch.current);
          camera.position.set(chase.position[0], chase.position[1], chase.position[2]);
          camera.lookAt(chase.lookAt[0], chase.lookAt[1], chase.lookAt[2]);
          chaseFollowing.current = true;
          return;
        }
        camera.position.set(localPlayer.position[0], localPlayer.position[1] + 1.55, localPlayer.position[2]);
      }
      euler.set(pitch.current, yaw.current, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler);
    }

  };

  const buildTickInput = (): YardInput => {
    const frameTool = toolRef.current;
    const pad = controllerInputRef.current?.state.frame;
    const touch = touchInputRef.current?.current;
    const attraction = attractionInputRef.current?.current;
    const shot = frameTool === 'hand' && touch && !touch.secondaryRearm && !touch.dropQueued ? touch.shots[0] : undefined;
    const aim = shot?.aim ?? { yaw: yaw.current, pitch: pitch.current };
    const moveX = THREE.MathUtils.clamp((pad?.moveX ?? 0) + (touch?.moveX ?? 0) + (keys.current.has('KeyD') || keys.current.has('ArrowRight') ? 1 : 0) -
                  (keys.current.has('KeyA') || keys.current.has('ArrowLeft') ? 1 : 0), -1, 1);
    const moveZ = THREE.MathUtils.clamp((pad?.moveZ ?? 0) + (touch?.moveZ ?? 0) + (keys.current.has('KeyW') || keys.current.has('ArrowUp') ? 1 : 0) -
                  (keys.current.has('KeyS') || keys.current.has('ArrowDown') ? 1 : 0), -1, 1);
    const jetpack = isThrusterHeld(keys.current) || Boolean(touch?.jetpack) || Boolean(pad?.jetpack);
    const simTool = toSimTool(frameTool);
    const playInput: YardInput = {
      attraction: attraction?.command ?? 0,
      attractionRequest: attraction?.sequence ?? 0,
      tool: simTool,
      pressed: frameTool !== 'orbit' && (buttons.current.primary || Boolean(pad?.primary) || Boolean(touch && touchPrimary(touch, simTool))),
      secondary: frameTool === 'hand' && (buttons.current.punt || Boolean(pad?.secondary) || Boolean(shot)),
      drop: Boolean(touch?.dropQueued || pad?.drop),
      use: keyUse.current || keyUseQueued.current || Boolean(touch?.use || touch?.useQueued || pad?.use),
      jetpack: frameTool !== 'orbit' && jetpack,
      moveX: frameTool !== 'orbit' ? moveX : 0,
      moveZ: frameTool !== 'orbit' ? moveZ : 0,
      yaw: quantizeAngle(wrapYaw(aim.yaw)),
      pitch: quantizeAngle(aim.pitch),
    };
    // Behind the gate or the pause menu: keep the view and tool, stop the rest.
    return normalizeYardInput(inputLive(gateRef.current.state) ? playInput : pausedInput(playInput));
  };

  const sampleInputForTick = (frame: number): YardInput => {
    const input = buildTickInput();
    keyUseQueued.current = false;
    controllerInputRef.current?.state.consume();
    const touch = touchInputRef.current?.current;
    if (touch) consumeTouchSample(touch, input, frame);
    return input;
  };
  const sampleInputRef = useRef(sampleInputForTick);
  sampleInputRef.current = sampleInputForTick;

  useEffect(() => {
    controller.setInputSampler((frame) => sampleInputRef.current(frame));
    return () => { controller.setInputSampler(null); };
  }, [controller]);

  useFrame((_, deltaSeconds) => {
    controllerInput?.poll(performance.now());
    const pad = controllerInput?.state.frame;
    const playing = inputLive(gateRef.current.state);
    let frameTool = tool;
    if (pad?.tool && playing) {
      frameTool = pad.tool === 'orbit'
        ? tool === 'orbit' ? lastPlayTool.current : 'orbit'
        : cyclePlayTool(tool === 'orbit' ? lastPlayTool.current : tool, pad.tool === 'next' ? 1 : -1);
      onToolChange?.(frameTool);
    }
    toolRef.current = frameTool;
    if (pad && playing) {
      const dt = Math.min(Math.max(deltaSeconds, 0), 0.05);
      if (pad.lookX || pad.lookY) lastLookMs.current = performance.now();
      if (frameTool === 'orbit') {
        if (pad.lookX || pad.lookY || pad.moveZ) {
          controllerOrbit.setFromVector3(controllerOffset.copy(camera.position).sub(controls.target));
          controllerOrbit.theta -= pad.lookX * dt * 2.4;
          controllerOrbit.phi = THREE.MathUtils.clamp(controllerOrbit.phi + pad.lookY * dt * 2.0, controls.minPolarAngle, controls.maxPolarAngle);
          controllerOrbit.radius = THREE.MathUtils.clamp(controllerOrbit.radius * Math.exp(-pad.moveZ * dt), controls.minDistance, controls.maxDistance);
          camera.position.copy(controls.target).add(controllerOffset.setFromSpherical(controllerOrbit));
        }
      } else {
        const view = applyLook({ yaw: yaw.current, pitch: pitch.current }, pad.lookX, pad.lookY, dt * 2.4);
        yaw.current = view.yaw;
        pitch.current = view.pitch;
      }
      const render = renderRef.current;
      const player = render?.players.find(candidate => candidate.slot === render.localSlot);
      if (attractionInput && player && render && !player.ridingVehicle) {
        if (pad.floor !== null && elevatorPanelWithinReach(player.position, render.attractions.elevator.y)) {
          queueAttraction(attractionInput.current, (pad.floor + 1) as AttractionCommand);
        }
      }
    }
    const touch = touchInput?.current;
    if (touch && inputLive(gateRef.current.state) && frameTool !== 'orbit') {
      if (touch.lookX !== 0 || touch.lookY !== 0) lastLookMs.current = performance.now();
      const view = applyLook({ yaw: yaw.current, pitch: pitch.current }, touch.lookX, touch.lookY, TOUCH_LOOK_SENSITIVITY);
      yaw.current = view.yaw;
      pitch.current = view.pitch;
    }
    if (touch) { touch.lookX = 0; touch.lookY = 0; touch.view = { yaw: yaw.current, pitch: pitch.current }; }

    controller.pump(frameClockMs());
    const nextRender = controller.getRender();
    if (perfActive()) {
      const recorded = controller.sampledInput?.input ?? buildTickInput();
      perfCount('input.primary', Number(recorded.pressed));
      perfCount('input.moveX', Math.abs(recorded.moveX));
      perfCount('input.moveZ', Math.abs(recorded.moveZ));
    }
    if (touch && nextRender) syncTouchWeapon(touch, nextRender.frame,
      nextRender.players.find((player) => player.slot === nextRender.localSlot));
    renderRef.current = nextRender;
    updateCamera(nextRender, deltaSeconds);
    if (camera instanceof THREE.PerspectiveCamera) updateReturnsCameraNear(camera, defaultNear);
    if (nextRender && nextRender.bodies !== lastBodies.current) {
      const prev = lastBodies.current;
      lastBodies.current = nextRender.bodies;
      const changed = bodyGeometryChanged(prev, nextRender.bodies);
      if (changed) {
        onBodiesChange(nextRender.bodies);
      }
    }
  });

  return null;
}
