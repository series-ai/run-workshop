import { mouseAimAxes, type ControlDemand } from './controls';

const BUTTON_NAMES = ['a', 'b', 'x', 'y', 'leftTrigger', 'rightTrigger', 'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight'] as const;
type ControllerButton = typeof BUTTON_NAMES[number];
interface Button { readonly pressed: boolean; readonly value: number; }
interface ControllerPad {
  readonly index: number;
  readonly id: string;
  readonly axes: { readonly leftX: number; readonly leftY: number; readonly rightX: number; readonly rightY: number };
  readonly buttons: Partial<Record<ControllerButton, Button>>;
}
export interface ControllerInput {
  readonly identity: string | null;
  readonly demand: ControlDemand;
  readonly look: { readonly yaw: number; readonly pitch: number };
  readonly down: ReadonlySet<ControllerButton>;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function axis(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1;
}

/** Validate each SDK snapshot before it can own input. */
function parsePad(value: unknown): ControllerPad | null {
  if (!record(value) || value.connected !== true || !Number.isInteger(value.index) || typeof value.index !== 'number' || value.index < 0 || typeof value.id !== 'string') return null;
  const axes = value.axes, buttons = value.buttons;
  if (!record(axes) || !axis(axes.leftX) || !axis(axes.leftY) || !axis(axes.rightX) || !axis(axes.rightY) || !record(buttons)) return null;
  const parsed: Partial<Record<ControllerButton, Button>> = {};
  for (const name of BUTTON_NAMES) {
    const button = buttons[name];
    if (button === undefined) continue;
    if (!record(button) || typeof button.pressed !== 'boolean' || !axis(button.value) || button.value < 0) return null;
    parsed[name] = { pressed: button.pressed, value: button.value };
  }
  return { index: value.index, id: value.id, axes: { leftX: axes.leftX, leftY: axes.leftY, rightX: axes.rightX, rightY: axes.rightY }, buttons: parsed };
}

/** Use the first valid connected pad, as in the platform reference reader. */
export function resolveControllerInput(raw: unknown): ControllerInput {
  const pad = Array.isArray(raw) ? raw.map(parsePad).find(candidate => candidate !== null) : undefined;
  const down = new Set<ControllerButton>();
  if (!pad) return { identity: null, demand: { yaw: 0, pitch: 0, throttle: 0, boost: false, strafe: 0, lift: 0, brake: false }, look: { yaw: 0, pitch: 0 }, down };
  for (const name of BUTTON_NAMES) if (pad.buttons[name]?.pressed) down.add(name);
  const trigger = (name: 'leftTrigger' | 'rightTrigger'): boolean => down.has(name) || (pad.buttons[name]?.value ?? 0) > 0.1;
  const brake = down.has('b') || trigger('leftTrigger');
  return {
    identity: `${pad.index}:${pad.id}`,
    demand: { ...mouseAimAxes((pad.axes.leftX + 1) / 2, (pad.axes.leftY + 1) / 2, 1, 1),
      throttle: brake ? -1 : Number(trigger('rightTrigger')), boost: down.has('a') && !brake, strafe: 0, lift: 0, brake },
    look: mouseAimAxes((pad.axes.rightX + 1) / 2, (pad.axes.rightY + 1) / 2, 1, 1), down,
  };
}

interface PlatformGamepad {
  ready(): Promise<unknown>;
  isSupported(): boolean;
  getGamepads(): unknown;
}
function isPlatformGamepad(value: unknown): value is PlatformGamepad {
  return record(value) && typeof value.ready === 'function' && typeof value.isSupported === 'function' && typeof value.getGamepads === 'function';
}
let platformReady: Promise<PlatformGamepad | null> | null = null;

/** Import the browser SDK only at app startup. Older hosts remain usable. */
export function prepareControllerReader(): Promise<PlatformGamepad | null> {
  platformReady ??= import('@series-inc/rundot-game-sdk/api').then(async ({ default: api }) => {
    const gamepad: unknown = Reflect.get(api, 'gamepad');
    if (!isPlatformGamepad(gamepad)) return null;
    await gamepad.ready();
    return gamepad;
  }).catch(() => null);
  return platformReady;
}

/** The SDK owns the input tier. There is no browser API fallback. */
export function readController(reader: PlatformGamepad | null): ControllerInput {
  try { return resolveControllerInput(reader?.isSupported() ? reader.getGamepads() : []); }
  catch { return resolveControllerInput([]); }
}
