export const KEY_YAW_LEFT: ReadonlySet<string> = new Set(['ArrowLeft', 'KeyA']);
export const KEY_YAW_RIGHT: ReadonlySet<string> = new Set(['ArrowRight', 'KeyD']);
export const KEY_PITCH_UP: ReadonlySet<string> = new Set(['ArrowUp', 'KeyW']);
export const KEY_PITCH_DOWN: ReadonlySet<string> = new Set(['ArrowDown', 'KeyS']);

/** Read the held keys as signed flight axes. */
export function keyboardSteerAxes(keys: Iterable<string>): { yaw: number; pitch: number } {
  let yaw = 0;
  let pitch = 0;
  for (const code of keys) {
    if (KEY_YAW_LEFT.has(code)) yaw += 1;
    if (KEY_YAW_RIGHT.has(code)) yaw -= 1;
    if (KEY_PITCH_UP.has(code)) pitch += 1;
    if (KEY_PITCH_DOWN.has(code)) pitch -= 1;
  }
  return { yaw: Math.sign(yaw), pitch: Math.sign(pitch) };
}

/** Read a pointer drag as signed flight axes. */
export function pointerSteerAxes(deltaX: number, deltaY: number, width: number, height: number): { yaw: number; pitch: number } {
  const span = Math.max(80, Math.min(width, height) * 0.35);
  return {
    yaw: Math.max(-1, Math.min(1, -deltaX / span)),
    pitch: Math.max(-1, Math.min(1, -deltaY / span)),
  };
}

/** Use the same yaw direction for orbit drag and keyboard input. */
export function pointerOrbitDelta(deltaX: number, deltaY: number): { x: number; y: number } {
  return { x: -deltaX, y: deltaY };
}

export type ControlPreset = 'mouse' | 'legacy' | 'touch' | 'controller';
export const CONTROL_PRESETS: readonly ControlPreset[] = ['mouse', 'legacy', 'touch', 'controller'];

export function nextControlPreset(preset: ControlPreset, direction = 1): ControlPreset {
  const index = CONTROL_PRESETS.indexOf(preset);
  const nextIndex = (index + direction + CONTROL_PRESETS.length) % CONTROL_PRESETS.length;
  return CONTROL_PRESETS[nextIndex]!;
}

export interface SteerAim { readonly yaw: number; readonly pitch: number; }
export interface ControlDemand extends SteerAim {
  readonly throttle: number;
  readonly boost: boolean;
  readonly strafe: number;
  readonly lift: number;
  readonly brake: boolean;
}

export interface VirtualStick {
  setDeflection(dx: number, dy: number, width: number, height: number): void;
  release(): void;
  reset(): void;
  step(dtSeconds: number): SteerAim;
}

/**
 * Make a virtual stick controller.
 * Drag distance calculates steering demand.
 * Releasing springs axes to zero.
 */
export function createVirtualStick(): VirtualStick {
  let held = false;
  let currentYaw = 0;
  let currentPitch = 0;
  const stickAim: { yaw: number; pitch: number } = { yaw: 0, pitch: 0 };

  return {
    setDeflection(dx: number, dy: number, width: number, height: number): void {
      held = true;
      const minViewport = Math.min(Math.max(1, width), Math.max(1, height));
      const boundRadius = Math.max(80, Math.min(160, minViewport * 0.22));
      const distance = Math.hypot(dx, dy);

      if (distance <= 0) {
        currentYaw = 0;
        currentPitch = 0;
        return;
      }

      const normalizedDist = Math.min(1, distance / boundRadius);
      const DEAD_ZONE = 0.08;

      if (normalizedDist <= DEAD_ZONE) {
        currentYaw = 0;
        currentPitch = 0;
        return;
      }

      const scaledDist = (normalizedDist - DEAD_ZONE) / (1 - DEAD_ZONE);
      const response = Math.pow(Math.min(1, Math.max(0, scaledDist)), 1.6);
      const dirX = dx / distance;
      const dirY = dy / distance;

      // Left drag produces positive yaw. Up drag produces positive pitch.
      currentYaw = -dirX * response;
      currentPitch = -dirY * response;
    },

    release(): void {
      held = false;
    },

    reset(): void {
      held = false;
      currentYaw = 0;
      currentPitch = 0;
    },

    step(dtSeconds: number): SteerAim {
      if (!held && dtSeconds > 0) {
        const decay = Math.exp(-dtSeconds / 0.16);
        currentYaw *= decay;
        currentPitch *= decay;
        if (Math.abs(currentYaw) < 0.001) currentYaw = 0;
        if (Math.abs(currentPitch) < 0.001) currentPitch = 0;
      }
      stickAim.yaw = currentYaw;
      stickAim.pitch = currentPitch;
      return stickAim;
    },
  };
}

export type FlightAction = 'yawLeft' | 'yawRight' | 'pitchUp' | 'pitchDown'
  | 'throttleUp' | 'throttleDown' | 'strafeLeft' | 'strafeRight'
  | 'liftUp' | 'liftDown' | 'boost' | 'brake';
export type ActionBindings = Readonly<Record<FlightAction, readonly string[]>>;
export const DEFAULT_KEY_BINDINGS: ActionBindings = Object.freeze({
  yawLeft: ['ArrowLeft'], yawRight: ['ArrowRight'], pitchUp: ['ArrowUp'], pitchDown: ['ArrowDown'],
  throttleUp: ['KeyW'], throttleDown: ['KeyS'], strafeLeft: ['KeyA'], strafeRight: ['KeyD'],
  liftUp: ['Space'], liftDown: ['KeyC'], boost: ['ShiftLeft', 'ShiftRight'],
  brake: ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight'],
});
export const LEGACY_KEY_BINDINGS: ActionBindings = Object.freeze({
  yawLeft: ['KeyA', 'ArrowLeft'], yawRight: ['KeyD', 'ArrowRight'],
  pitchUp: ['KeyW', 'ArrowUp'], pitchDown: ['KeyS', 'ArrowDown'],
  throttleUp: ['ShiftLeft', 'ShiftRight'], throttleDown: ['KeyZ'], boost: ['KeyB'],
  strafeLeft: [], strafeRight: [], liftUp: [], liftDown: [], brake: [],
});
export const ACTION_LABELS: Readonly<Record<FlightAction, string>> = Object.freeze({
  yawLeft: 'Turn left', yawRight: 'Turn right', pitchUp: 'Pitch up', pitchDown: 'Pitch down',
  throttleUp: 'Throttle up', throttleDown: 'Throttle down', strafeLeft: 'Strafe left',
  strafeRight: 'Strafe right', liftUp: 'Climb thrust', liftDown: 'Dive thrust', boost: 'Boost', brake: 'Brake',
});
export const FLIGHT_ACTIONS = Object.keys(ACTION_LABELS) as FlightAction[];

/** Keep mode, debug, browser, and menu keys separate from flight bindings. */
export function isFlightBindingCode(code: string): boolean {
  return /^(Key[A-Z]|Digit[0-9]|Arrow(Left|Right|Up|Down)|Space|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right))$/.test(code)
    && code !== 'KeyM';
}

/** Parse binding data once at the input boundary. */
export function validateActionBindings(raw: unknown, defaults = DEFAULT_KEY_BINDINGS): ActionBindings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return defaults;
  const result = { ...defaults };
  for (const action of FLIGHT_ACTIONS) {
    const value: unknown = Reflect.get(raw, action);
    if (Array.isArray(value) && value.length <= 8 && value.every((code: unknown) => typeof code === 'string' && isFlightBindingCode(code))) {
      result[action] = [...new Set<string>(value)];
    }
  }
  return result;
}

/** Edge aim has an 8 percent dead zone and reaches full rate at 80 percent. */
export function mouseAimAxes(x: number, y: number, width: number, height: number): SteerAim {
  const axis = (offset: number): number => {
    if (Math.abs(offset) <= 0.08 + Number.EPSILON) return 0;
    const magnitude = Math.max(0, Math.min(1, (Math.abs(offset) - 0.08) / 0.72));
    return Math.sign(offset) * magnitude;
  };
  return { yaw: axis(1 - 2 * x / Math.max(1, width)), pitch: axis(1 - 2 * y / Math.max(1, height)) };
}

/** Map each preset at the device boundary. The simulation receives only demands. */
export function controlDemand(
  preset: ControlPreset,
  keys: ReadonlySet<string>,
  aim: SteerAim = { yaw: 0, pitch: 0 },
  bindings: ActionBindings = preset === 'legacy' ? LEGACY_KEY_BINDINGS : DEFAULT_KEY_BINDINGS,
): ControlDemand {
  if (preset === 'controller') return { yaw: 0, pitch: 0, throttle: 0, boost: false, strafe: 0, lift: 0, brake: false };
  const held = (action: FlightAction): boolean => bindings[action].some(code => keys.has(code));
  const brake = held('brake');
  return {
    yaw: aim.yaw || Number(held('yawLeft')) - Number(held('yawRight')),
    pitch: aim.pitch || Number(held('pitchUp')) - Number(held('pitchDown')),
    throttle: brake ? -1 : Number(held('throttleUp')) - Number(held('throttleDown')),
    boost: held('boost') && !brake,
    strafe: Number(held('strafeRight')) - Number(held('strafeLeft')),
    lift: Number(held('liftUp')) - Number(held('liftDown')),
    brake,
  };
}
