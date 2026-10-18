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

export type ControlPreset = 'mouse' | 'legacy' | 'controller';
export const CONTROL_PRESETS: readonly ControlPreset[] = ['mouse', 'legacy', 'controller'];

export function nextControlPreset(preset: ControlPreset, direction = 1): ControlPreset {
  return CONTROL_PRESETS[(CONTROL_PRESETS.indexOf(preset) + direction + CONTROL_PRESETS.length) % CONTROL_PRESETS.length]!;
}
export interface SteerAim { readonly yaw: number; readonly pitch: number; }
export interface ControlDemand extends SteerAim {
  readonly throttle: number;
  readonly boost: boolean;
  readonly strafe: number;
  readonly lift: number;
  readonly brake: boolean;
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
export function controlDemand(preset: ControlPreset, keys: ReadonlySet<string>, aim: SteerAim = { yaw: 0, pitch: 0 }): ControlDemand {
  if (preset === 'controller') return { yaw: 0, pitch: 0, throttle: 0, boost: false, strafe: 0, lift: 0, brake: false };
  const held = (...codes: string[]): boolean => codes.some(code => keys.has(code));
  const shift = held('ShiftLeft', 'ShiftRight');
  if (preset === 'legacy') {
    const keyboard = keyboardSteerAxes(keys);
    return {
      yaw: aim.yaw || keyboard.yaw, pitch: aim.pitch || keyboard.pitch,
      throttle: Number(shift) - Number(held('KeyZ')), boost: held('KeyB'),
      strafe: 0, lift: 0, brake: false,
    };
  }
  const brake = held('ControlLeft', 'ControlRight');
  return {
    ...aim,
    throttle: brake ? -1 : Number(held('KeyW')) - Number(held('KeyS')),
    boost: shift && !brake,
    strafe: Number(held('KeyD')) - Number(held('KeyA')),
    lift: Number(held('Space')) - Number(held('KeyC')),
    brake,
  };
}
