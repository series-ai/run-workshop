export const PLAY_TOOL_DETAILS = {
  hand: { name: 'Gravity Gun', shortName: 'Gravity', action: 'Grab' },
  torch: { name: 'Plasma Torch', shortName: 'Torch', action: 'Cut' },
  hammer: { name: 'Sledgehammer', shortName: 'Hammer', action: 'Bash' },
  spray: { name: 'Spray Can', shortName: 'Spray', action: 'Spray' },
} as const;

export type PlayTool = keyof typeof PLAY_TOOL_DETAILS;
export type UiTool = PlayTool | 'orbit';
export const PLAY_TOOLS = Object.keys(PLAY_TOOL_DETAILS) as readonly PlayTool[];

/**
 * Keys that fire the thruster. On a Mac keyboard, the key labeled "delete"
 * sends `Backspace`; forward delete sends `Delete`.
 */
const THRUSTER_KEYS: readonly string[] = ['Space', 'Backspace', 'Delete'];
const PLAY_TOOL_KEYS: Readonly<Record<string, PlayTool>> = Object.fromEntries(
  PLAY_TOOLS.map((tool, index) => [`Digit${index + 1}`, tool]),
);
const ORBIT_TOGGLE_KEY = 'KeyO';

export function toolKeyLabel(tool: UiTool): string {
  return tool === 'orbit' ? 'O' : String(PLAY_TOOLS.indexOf(tool) + 1);
}

export function cyclePlayTool(tool: PlayTool, direction: -1 | 1): PlayTool {
  return PLAY_TOOLS[(PLAY_TOOLS.indexOf(tool) + direction + PLAY_TOOLS.length) % PLAY_TOOLS.length]!;
}

export function isThrusterHeld(keys: ReadonlySet<string>): boolean {
  return THRUSTER_KEYS.some((code) => keys.has(code));
}

/** Keys the browser must not act on while the canvas has control (Backspace can navigate). */
export function isGameKey(code: string): boolean {
  return THRUSTER_KEYS.includes(code);
}

/**
 * Returns the tool after a key press, or null when the key does not change tools.
 * The orbit key toggles: from orbit it returns to the last play tool.
 */
export function toolForKey(code: string, current: UiTool, lastPlayTool: PlayTool): UiTool | null {
  const playTool = PLAY_TOOL_KEYS[code];
  if (playTool) return playTool;
  if (code === ORBIT_TOGGLE_KEY) return current === 'orbit' ? lastPlayTool : 'orbit';
  return null;
}
