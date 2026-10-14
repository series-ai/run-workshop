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
