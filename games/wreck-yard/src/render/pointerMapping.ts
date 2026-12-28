import { LOOK_PITCH_LIMIT, type YardInput } from '../sim/input';

export interface LookAngles {
  readonly yaw: number;
  readonly pitch: number;
}

/** Most movement (pixels) on one axis that one mouse event can carry from a hand. */
export const LOOK_SPIKE_PX = 400;

/**
 * Chromium can report a very large movementX/Y on the first mouse events after
 * a pointer lock starts, most of all while the window enters fullscreen. One
 * such event turns the view to the pitch limit. The filter drops the first
 * movement after each lock change and any event larger than LOOK_SPIKE_PX.
 */
export function createLookFilter() {
  let skipNext = false;
  return {
    lockChanged(): void { skipNext = true; },
    accept(movementX: number, movementY: number): boolean {
      if (skipNext) {
        skipNext = false;
        return false;
      }
      return Math.abs(movementX) <= LOOK_SPIKE_PX && Math.abs(movementY) <= LOOK_SPIKE_PX;
    },
  };
}

/** Turns the view by a mouse motion (pixels × radians per pixel). */
export function applyLook(view: LookAngles, movementX: number, movementY: number, sensitivity: number): LookAngles {
  return {
    yaw: view.yaw - movementX * sensitivity,
    pitch: Math.min(LOOK_PITCH_LIMIT, Math.max(-LOOK_PITCH_LIMIT, view.pitch - movementY * sensitivity)),
  };
}

/**
 * The tool buttons. A press that started a capture (the click on the canvas
 * after orbit) must not fire the tool, so it is ignored until its release.
 */
export interface ButtonTracker {
  readonly primary: boolean;
  readonly punt: boolean;
  readonly ignorePrimary: boolean;
  readonly ignorePunt: boolean;
}

export const BUTTONS_UP: ButtonTracker = { primary: false, punt: false, ignorePrimary: false, ignorePunt: false };

/** Mouse button 0 is the tool, 2 is punt; others do nothing. */
export function pressButton(tracker: ButtonTracker, button: number, pressed: boolean): ButtonTracker {
  if (button === 0) {
    if (!pressed) return { ...tracker, primary: false, ignorePrimary: false };
    return tracker.ignorePrimary ? tracker : { ...tracker, primary: true };
  }
  if (button === 2) {
    if (!pressed) return { ...tracker, punt: false, ignorePunt: false };
    return tracker.ignorePunt ? tracker : { ...tracker, punt: true };
  }
  return tracker;
}

export function ignoreUntilRelease(tracker: ButtonTracker, button: number): ButtonTracker {
  if (button === 0) return { ...tracker, primary: false, ignorePrimary: true };
  if (button === 2) return { ...tracker, punt: false, ignorePunt: true };
  return tracker;
}

/**
 * The input while the gate or the pause menu shows. A room keeps running, so
 * the view and the tool stay (the avatar does not snap for other players);
 * nothing moves, fires, or thrusts, and a held body is let go.
 */
export function pausedInput(input: YardInput): YardInput {
  return { ...input, attraction: 0, pressed: false, secondary: false, drop: false, use: false, jetpack: false, moveX: 0, moveZ: 0 };
}
